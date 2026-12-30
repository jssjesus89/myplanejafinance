import { cookies } from "next/headers";
import {
  AUTH_SERVICE_UNAVAILABLE_MESSAGE,
  apiError,
  clientIpHash,
  clientRateLimitIdentity,
  getClientIp,
  guardRequest,
  json,
  rateLimitError,
  readJson,
} from "@/lib/api";
import { LOCALE_COOKIE_NAME, isSupportedLocale, normalizeLocale } from "@/lib/i18n/config";
import { rateLimit, type RateLimitResult } from "@/lib/auth/rate-limit";
import {
  hashRateLimitEmail,
  loginEmailRateLimitKey,
  loginIpRateLimitKey,
} from "@/lib/auth/rate-limit-keys";
import {
  GLOBAL_LOCK_MS,
  LOGIN_GLOBAL_FAILURE_THRESHOLD,
  LOGIN_GLOBAL_FAILURE_WINDOW_MS,
  LOGIN_HARD_CAP_MS,
  LOGIN_WINDOW_MS,
  MAX_LOGIN_ATTEMPTS,
  evaluateLockDeadline,
  lockMessageFromSeconds,
} from "@/lib/auth/login-lock";
import { formatRetryAfterPtBr, retryAfterSecondsFromMs } from "@/lib/retry-after";
import { hashPassword, verifyPassword } from "@/lib/auth/password";
import { setSessionCookie, signSession } from "@/lib/auth/session";
import { decryptSensitive } from "@/lib/crypto";
import { verifyTotpCounter } from "@/lib/auth/totp";
import { hashRecoveryCode } from "@/lib/auth/recovery";
import { isTurnstileConfigured, verifyTurnstileToken } from "@/lib/auth/turnstile";
import { passwordAgeDays } from "@/lib/finance";
import { PASSWORD_MAX_AGE_DAYS } from "@/lib/constants";
import { recordSecurityAudit } from "@/lib/security/audit";
import {
  addAuditLog,
  clearLoginFailures,
  clearLoginFailuresForEmail,
  consumeRecoveryCode,
  consumeTotpCounter,
  findUserByEmail,
  getGlobalLoginFailureStats,
  markLoginPairFailure,
  provisionUserData,
  resolveLoginPairFailure,
  updateUserLocale,
  type UserRecord,
} from "@/lib/repository";
import { firstError, loginSchema } from "@/lib/validators";

let dummyHash: string | null = null;
async function getDummyHash() {
  if (!dummyHash) dummyHash = await hashPassword("dummy-password-for-timing-equalization");
  return dummyHash;
}

type AuthLogEvent =
  | "auth.rate_limited"
  | "auth.lockout_active"
  | "auth.lockout_hard_cap"
  | "auth.limiter_backend_error";

/** Logs estruturados de autenticação — nunca incluem e-mail/IP bruto/senha. */
function logAuthEvent(
  event: AuthLogEvent,
  fields: Record<string, unknown>,
  level: "warn" | "error" = "warn",
) {
  const payload = JSON.stringify({ level, event, ...fields });
  if (level === "error") console.error(payload);
  else console.warn(payload);
}

function lockoutResult(retryAfterSeconds: number, limit: number): RateLimitResult {
  return {
    success: false,
    remaining: 0,
    retryAfterSeconds,
    limit,
    backend: "memory",
  };
}

/**
 * Resposta 429 de bloqueio com tempo real: `Retry-After` em segundos inteiros,
 * `retryAfterSeconds` no JSON e mensagem dinâmica coerente (segundos/minutos/horas).
 */
function lockoutResponse(input: {
  now: number;
  remainingMs: number;
  limit: number;
  message: string;
  extra?: Record<string, unknown>;
}) {
  const retryAfterSeconds = retryAfterSecondsFromMs(input.remainingMs);
  const lockedUntil = new Date(input.now + Math.max(0, input.remainingMs)).toISOString();
  return rateLimitError(
    lockoutResult(retryAfterSeconds, input.limit),
    input.message,
    "ACCOUNT_LOCKED",
    {
      retryAfterSeconds,
      lockedUntil,
      minutesRemaining: Math.max(1, Math.ceil(retryAfterSeconds / 60)),
      attemptsRemaining: 0,
      ...(input.extra ?? {}),
    },
  );
}

/** Responde 429 RATE_LIMITED ou 503 SERVICE_UNAVAILABLE (falha do backend). */
function rateLimitFailureResponse(
  limit: RateLimitResult,
  scope: "ip" | "email",
  message: string,
) {
  if (limit.backend === "unavailable") {
    logAuthEvent(
      "auth.limiter_backend_error",
      { scope, backend: limit.backend, limit: limit.limit },
      "error",
    );
    return rateLimitError(limit, message, "RATE_LIMITED", undefined, {
      unavailableMessage: AUTH_SERVICE_UNAVAILABLE_MESSAGE,
    });
  }
  logAuthEvent("auth.rate_limited", {
    scope,
    backend: limit.backend,
    limit: limit.limit,
    retryAfterSeconds: Math.max(1, Math.ceil(limit.retryAfterSeconds)),
  });
  return rateLimitError(limit, message, "RATE_LIMITED", undefined, {
    unavailableMessage: AUTH_SERVICE_UNAVAILABLE_MESSAGE,
  });
}

/** Monta a resposta de bloqueio ativo do par (aplicando hard cap) e audita o evento. */
function activePairLockoutResponse(
  failure: { attempts: number; lockedUntil: string | null },
  now: number,
  phase: "existing" | "new",
) {
  if (!failure.lockedUntil) return null;
  const evaluation = evaluateLockDeadline(new Date(failure.lockedUntil), now, LOGIN_HARD_CAP_MS);
  if (!evaluation.active) return null;
  const retryAfterSeconds = retryAfterSecondsFromMs(evaluation.remainingMs);
  if (evaluation.hardCapApplied) {
    logAuthEvent("auth.lockout_hard_cap", {
      scope: "pair",
      rawRemainingSeconds: Math.ceil(evaluation.rawRemainingMs / 1000),
      capSeconds: Math.round(LOGIN_HARD_CAP_MS / 1000),
    });
  }
  logAuthEvent("auth.lockout_active", {
    scope: "pair",
    phase,
    retryAfterSeconds,
    hardCapApplied: evaluation.hardCapApplied,
  });
  return lockoutResponse({
    now,
    remainingMs: evaluation.remainingMs,
    limit: MAX_LOGIN_ATTEMPTS,
    message: lockMessageFromSeconds(retryAfterSeconds),
    extra: {
      lockedUntil: evaluation.effectiveLockedUntil.toISOString(),
      hardCapApplied: evaluation.hardCapApplied,
    },
  });
}

export async function POST(request: Request) {
  const guard = await guardRequest(request);
  if (guard) return guard;

  const ip = getClientIp(request);
  const ipHash = clientIpHash(request);
  const ipIdentity = clientRateLimitIdentity(request);
  const ipLimit = await rateLimit(loginIpRateLimitKey(ipIdentity), 20, LOGIN_WINDOW_MS);
  if (!ipLimit.success) {
    return rateLimitFailureResponse(
      ipLimit,
      "ip",
      `Muitas tentativas. Aguarde ${formatRetryAfterPtBr(ipLimit.retryAfterSeconds)}.`,
    );
  }

  const body = await readJson(request);
  if (!body) return apiError("Corpo da requisição inválido.", 400);

  const parsed = loginSchema.safeParse(body);
  if (!parsed.success) return apiError(firstError(parsed.error), 422, "VALIDATION_ERROR");

  const email = parsed.data.email;
  const emailLimit = await rateLimit(loginEmailRateLimitKey(email), 10, LOGIN_WINDOW_MS);
  if (!emailLimit.success) {
    return rateLimitFailureResponse(
      emailLimit,
      "email",
      `Muitas tentativas para este e-mail. Aguarde ${formatRetryAfterPtBr(emailLimit.retryAfterSeconds)}.`,
    );
  }

  const now = Date.now();

  // 1) Lockout escopado ao par (email, ipHash): falhas de outro IP não bloqueiam o dono.
  // `resolveLoginPairFailure` expira bloqueios vencidos, reinicia janelas expiradas
  // e aplica hard cap em registros corrompidos ANTES de validar a senha.
  const pair = await resolveLoginPairFailure(email, ipHash, now);
  if (pair.hardCapApplied) {
    logAuthEvent("auth.lockout_hard_cap", {
      scope: "pair",
      rawRemainingSeconds: Math.ceil((pair.rawRemainingMs ?? 0) / 1000),
      capSeconds: Math.round(LOGIN_HARD_CAP_MS / 1000),
    });
  }
  if (pair.activeLock) {
    const retryAfterSeconds = retryAfterSecondsFromMs(pair.remainingMs);
    logAuthEvent("auth.lockout_active", {
      scope: "pair",
      phase: "existing",
      retryAfterSeconds,
      hardCapApplied: pair.hardCapApplied,
    });
    return lockoutResponse({
      now,
      remainingMs: pair.remainingMs,
      limit: MAX_LOGIN_ATTEMPTS,
      message: lockMessageFromSeconds(retryAfterSeconds),
      extra: {
        lockedUntil: pair.lockedUntil ?? new Date(now + pair.remainingMs).toISOString(),
        hardCapApplied: pair.hardCapApplied,
      },
    });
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
    (pair.attempts >= 2 || globalStats.count >= LOGIN_GLOBAL_FAILURE_THRESHOLD);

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
    const parsedLatest = globalStats.latestFailedAt
      ? new Date(globalStats.latestFailedAt).getTime()
      : now;
    const latestMs = Number.isFinite(parsedLatest) ? parsedLatest : now;
    const brakeUntilMs = latestMs + GLOBAL_LOCK_MS;
    if (brakeUntilMs > now) {
      const rawRemainingMs = brakeUntilMs - now;
      const remainingMs = Math.min(rawRemainingMs, GLOBAL_LOCK_MS);
      const hardCapApplied = rawRemainingMs > GLOBAL_LOCK_MS;
      const retryAfterSeconds = retryAfterSecondsFromMs(remainingMs);
      if (hardCapApplied) {
        logAuthEvent("auth.lockout_hard_cap", {
          scope: "global",
          rawRemainingSeconds: Math.ceil(rawRemainingMs / 1000),
          capSeconds: Math.round(GLOBAL_LOCK_MS / 1000),
        });
      }
      logAuthEvent("auth.lockout_active", {
        scope: "global",
        phase: "existing",
        retryAfterSeconds,
        hardCapApplied,
      });
      await recordSecurityAudit({
        action: "security.login_global_throttle",
        ipHash,
        metadata: {
          retryAfterSeconds,
          minutesRemaining: Math.max(1, Math.ceil(retryAfterSeconds / 60)),
          threshold: LOGIN_GLOBAL_FAILURE_THRESHOLD,
          hardCapApplied,
        },
        throttleKey: `login-global-throttle:${hashRateLimitEmail(email)}`,
      });
      return lockoutResponse({
        now,
        remainingMs,
        limit: LOGIN_GLOBAL_FAILURE_THRESHOLD,
        message: `Muitas tentativas para esta conta. Aguarde ${formatRetryAfterPtBr(retryAfterSeconds)}.`,
        extra: { requiresCaptcha: turnstileEnabled },
      });
    }
  }

  const user = await findUserByEmail(email);

  const recordPairFailure = async (targetUser: UserRecord | null) => {
    const failureNow = Date.now();
    const failure = await markLoginPairFailure(email, ipHash, failureNow);
    await addAuditLog({
      userId: targetUser?.id ?? null,
      action: "auth.login_failed",
      ipHash,
      metadata: { attempts: failure.attempts, locked: Boolean(failure.lockedUntil) },
    });
    return { failure, failureNow };
  };

  const failureResponse = async (targetUser: UserRecord | null) => {
    const { failure, failureNow } = await recordPairFailure(targetUser);
    const lockedResponse = activePairLockoutResponse(failure, failureNow, "new");
    if (lockedResponse) return lockedResponse;
    const captchaRequiredAfterFailure = isTurnstileConfigured() && failure.attempts >= 2;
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
    // Anti-replay atômico: o mesmo contador TOTP de 30s não pode ser reutilizado
    // (mesma garantia já aplicada ao reset de senha via consumeTotpCounter).
    const totpCounter =
      parsed.data.totp && user.twoFactorSecret
        ? verifyTotpCounter(decryptSensitive(user.twoFactorSecret), parsed.data.totp)
        : null;
    const totpFresh =
      totpCounter !== null &&
      (user.totpLastUsedCounter == null || totpCounter > user.totpLastUsedCounter);
    const totpOk = totpFresh ? await consumeTotpCounter(user.id, totpCounter!) : false;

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
        const { failure, failureNow } = await recordPairFailure(user);
        const lockedResponse = activePairLockoutResponse(failure, failureNow, "new");
        if (lockedResponse) return lockedResponse;
        return apiError("Código 2FA inválido.", 401, "TOTP_INVALID", {
          attemptsRemaining: Math.max(0, MAX_LOGIN_ATTEMPTS - failure.attempts),
        });
      }
    }
  }

  // Sucesso: limpa imediatamente as falhas do par/e-mail (freio global) e o lockout legado.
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
