import { cookies } from "next/headers";
import {
  apiError,
  clientIpHash,
  getClientIp,
  guardRequest,
  json,
  rateLimitError,
  readJson,
} from "@/lib/api";
import { LOCALE_COOKIE_NAME, isSupportedLocale, normalizeLocale } from "@/lib/i18n/config";
import { rateLimit } from "@/lib/auth/rate-limit";
import {
  MAX_LOGIN_ATTEMPTS,
  isLockActive,
  lockMessage,
  lockRemainingMinutes,
} from "@/lib/auth/login-lock";
import { hashPassword, verifyPassword } from "@/lib/auth/password";
import { setSessionCookie, signSession } from "@/lib/auth/session";
import { decryptSensitive } from "@/lib/crypto";
import { verifyTotp } from "@/lib/auth/totp";
import { hashRecoveryCode } from "@/lib/auth/recovery";
import { isTurnstileConfigured, verifyTurnstileToken } from "@/lib/auth/turnstile";
import { passwordAgeDays } from "@/lib/finance";
import { PASSWORD_MAX_AGE_DAYS } from "@/lib/constants";
import { recordSecurityAudit } from "@/lib/security/audit";
import {
  LOGIN_GLOBAL_BACKOFF_MS,
  LOGIN_GLOBAL_FAILURE_THRESHOLD,
  LOGIN_GLOBAL_FAILURE_WINDOW_MS,
  addAuditLog,
  clearLoginFailures,
  clearLoginFailuresForEmail,
  consumeRecoveryCode,
  findUserByEmail,
  getGlobalLoginFailureStats,
  getLoginPairFailure,
  markLoginPairFailure,
  provisionUserData,
  updateUserLocale,
  type UserRecord,
} from "@/lib/repository";
import { firstError, loginSchema } from "@/lib/validators";

let dummyHash: string | null = null;
async function getDummyHash() {
  if (!dummyHash) dummyHash = await hashPassword("dummy-password-for-timing-equalization");
  return dummyHash;
}

function rateLimitedResult(retryAfterSeconds: number, limit: number) {
  return {
    success: false,
    remaining: 0,
    retryAfterSeconds: Math.max(1, retryAfterSeconds),
    limit,
    backend: "memory" as const,
  };
}

function lockedUntilResponse(lockedUntil: Date, now = Date.now()) {
  const minutes = lockRemainingMinutes(lockedUntil, now);
  const retryAfter = Math.max(1, Math.ceil((lockedUntil.getTime() - now) / 1000));
  return rateLimitError(
    rateLimitedResult(retryAfter, MAX_LOGIN_ATTEMPTS),
    lockMessage(lockedUntil, now),
    "ACCOUNT_LOCKED",
    {
      minutesRemaining: minutes,
      lockedUntil: lockedUntil.toISOString(),
      attemptsRemaining: 0,
    },
  );
}

export async function POST(request: Request) {
  const guard = await guardRequest(request);
  if (guard) return guard;

  const ip = getClientIp(request);
  const ipHash = clientIpHash(request);
  const ipLimit = await rateLimit(`login-ip:${ip}`, 20, 15 * 60 * 1000);
  if (!ipLimit.success) {
    const minutes = Math.max(1, Math.ceil(ipLimit.retryAfterSeconds / 60));
    return rateLimitError(
      ipLimit,
      `Muitas tentativas. Aguarde ${minutes} minuto(s).`,
      "RATE_LIMITED",
    );
  }

  const body = await readJson(request);
  if (!body) return apiError("Corpo da requisição inválido.", 400);

  const parsed = loginSchema.safeParse(body);
  if (!parsed.success) return apiError(firstError(parsed.error), 422, "VALIDATION_ERROR");

  const email = parsed.data.email;
  const emailLimit = await rateLimit(`login-email:${email}`, 10, 15 * 60 * 1000);
  if (!emailLimit.success) {
    const minutes = Math.max(1, Math.ceil(emailLimit.retryAfterSeconds / 60));
    return rateLimitError(
      emailLimit,
      `Muitas tentativas para este e-mail. Aguarde ${minutes} minuto(s).`,
      "RATE_LIMITED",
    );
  }

  const now = Date.now();

  // 1) Lockout escopado ao par (email, ipHash): falhas de outro IP não bloqueiam o dono.
  const pair = await getLoginPairFailure(email, ipHash);
  const pairLockedUntil = pair?.lockedUntil ? new Date(pair.lockedUntil) : null;
  if (pair && isLockActive(pairLockedUntil, now)) {
    return lockedUntilResponse(pairLockedUntil!, now);
  }

  // 2) Freio secundário distribuído por conta (múltiplos IPs): backoff curto ou Turnstile.
  const globalStats = await getGlobalLoginFailureStats(
    email,
    now,
    LOGIN_GLOBAL_FAILURE_WINDOW_MS,
  );
  const captchaToken = parsed.data.turnstileToken ?? parsed.data.captchaToken;
  const turnstileEnabled = isTurnstileConfigured();
  const requiresCaptcha =
    turnstileEnabled &&
    ((pair?.attempts ?? 0) >= 2 || globalStats.count >= LOGIN_GLOBAL_FAILURE_THRESHOLD);

  if (requiresCaptcha) {
    const captcha = await verifyTurnstileToken(captchaToken, { remoteIp: ip });
    if (!captcha.ok) {
      return apiError(
        "Verificação anti-bot inválida ou ausente. Tente novamente.",
        403,
        "CAPTCHA_FAILED",
        { requiresCaptcha: true },
      );
    }
  } else if (globalStats.count >= LOGIN_GLOBAL_FAILURE_THRESHOLD) {
    const latestMs = globalStats.latestFailedAt
      ? new Date(globalStats.latestFailedAt).getTime()
      : now;
    const brakeUntilMs = latestMs + LOGIN_GLOBAL_BACKOFF_MS;
    if (brakeUntilMs > now) {
      const retryAfter = Math.max(1, Math.ceil((brakeUntilMs - now) / 1000));
      const minutes = Math.max(1, Math.ceil(retryAfter / 60));
      await recordSecurityAudit({
        action: "security.login_global_throttle",
        ipHash,
        metadata: { minutesRemaining: minutes, threshold: LOGIN_GLOBAL_FAILURE_THRESHOLD },
        throttleKey: `login-global-throttle:${email}`,
      });
      return rateLimitError(
        rateLimitedResult(retryAfter, LOGIN_GLOBAL_FAILURE_THRESHOLD),
        `Muitas tentativas para esta conta. Aguarde ${minutes} minuto(s).`,
        "ACCOUNT_LOCKED",
        { minutesRemaining: minutes, attemptsRemaining: 0, requiresCaptcha: turnstileEnabled },
      );
    }
  }

  const user = await findUserByEmail(email);

  const recordPairFailure = async (targetUser: UserRecord | null) => {
    const failure = await markLoginPairFailure(email, ipHash, now);
    await addAuditLog({
      userId: targetUser?.id ?? null,
      action: "auth.login_failed",
      ipHash,
      metadata: { attempts: failure.attempts, locked: Boolean(failure.lockedUntil) },
    });
    return failure;
  };

  const failureResponse = async (targetUser: UserRecord | null) => {
    const failure = await recordPairFailure(targetUser);
    const failureLock = failure.lockedUntil ? new Date(failure.lockedUntil) : null;
    if (failureLock && isLockActive(failureLock, now)) {
      return lockedUntilResponse(failureLock, now);
    }
    const captchaRequiredAfterFailure =
      isTurnstileConfigured() && failure.attempts >= 2;
    return apiError("E-mail ou senha inválidos.", 401, "INVALID_CREDENTIALS", {
      attemptsRemaining: Math.max(0, MAX_LOGIN_ATTEMPTS - failure.attempts),
      ...(captchaRequiredAfterFailure ? { requiresCaptcha: true } : {}),
    });
  };

  // Comparação dummy para equalizar tempo de resposta e reduzir enumeração.
  const passwordOk = await verifyPassword(
    parsed.data.password,
    user?.passwordHash ?? (await getDummyHash()),
  );

  if (!user || !passwordOk) {
    return failureResponse(user);
  }

  let usedRecoveryCode = false;
  if (user.twoFactorEnabled) {
    const totpOk = Boolean(
      parsed.data.totp &&
        user.twoFactorSecret &&
        verifyTotp(decryptSensitive(user.twoFactorSecret), parsed.data.totp),
    );

    if (!totpOk) {
      if (parsed.data.recoveryCode) {
        usedRecoveryCode = await consumeRecoveryCode(
          user.id,
          hashRecoveryCode(user.id, parsed.data.recoveryCode),
        );
        if (usedRecoveryCode) {
          await addAuditLog({
            userId: user.id,
            action: "auth.recovery_code_used",
            ipHash,
          });
        }
      }

      if (!usedRecoveryCode) {
        if (!parsed.data.totp && !parsed.data.recoveryCode) {
          return apiError(
            "Informe o código de 6 dígitos do autenticador ou um código de recuperação.",
            401,
            "TOTP_REQUIRED",
          );
        }
        const failure = await recordPairFailure(user);
        const failureLock = failure.lockedUntil ? new Date(failure.lockedUntil) : null;
        if (failureLock && isLockActive(failureLock, now)) {
          return lockedUntilResponse(failureLock, now);
        }
        return apiError("Código 2FA inválido.", 401, "TOTP_INVALID", {
          attemptsRemaining: Math.max(0, MAX_LOGIN_ATTEMPTS - failure.attempts),
        });
      }
    }
  }

  // Sucesso: limpa falhas do par, do e-mail (freio global) e o lockout legado.
  await clearLoginFailuresForEmail(email);
  await clearLoginFailures(user.id);
  await provisionUserData(user.id);

  // Se o visitante escolheu um idioma na tela de login (cookie cf_locale),
  // sincroniza a preferência persistida do usuário.
  try {
    const cookieLocale = (await cookies()).get(LOCALE_COOKIE_NAME)?.value;
    if (isSupportedLocale(cookieLocale)) {
      const normalized = normalizeLocale(cookieLocale);
      if (normalized !== user.locale) await updateUserLocale(user.id, normalized);
    }
  } catch {
    // Sem cookies disponíveis.
  }

  const token = await signSession(user);
  await setSessionCookie(token);

  const expired = passwordAgeDays(user.passwordUpdatedAt) >= PASSWORD_MAX_AGE_DAYS;

  await addAuditLog({
    userId: user.id,
    action: expired ? "auth.login_password_expired" : "auth.login_success",
    ipHash,
    metadata: { twoFactor: user.twoFactorEnabled, recoveryCode: usedRecoveryCode },
  });

  return json({
    ok: true,
    redirect: expired ? "/renovar-senha?expired=1" : "/dashboard",
    passwordExpired: expired,
    message: expired
      ? "Sua senha completou 15 dias. Renove-a para continuar."
      : "Login realizado com sucesso.",
  });
}
