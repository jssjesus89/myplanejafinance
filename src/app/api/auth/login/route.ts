import { cookies } from "next/headers";
import { apiError, clientIpHash, getClientIp, guardRequest, json, readJson } from "@/lib/api";
import { LOCALE_COOKIE_NAME, isSupportedLocale, normalizeLocale } from "@/lib/i18n/config";
import { rateLimit } from "@/lib/auth/rate-limit";
import { isLockActive, lockMessage, lockRemainingMinutes } from "@/lib/auth/login-lock";
import { hashPassword, verifyPassword } from "@/lib/auth/password";
import { setSessionCookie, signSession } from "@/lib/auth/session";
import { decryptSensitive } from "@/lib/crypto";
import { verifyTotp } from "@/lib/auth/totp";
import { hashRecoveryCode } from "@/lib/auth/recovery";
import { passwordAgeDays } from "@/lib/finance";
import { PASSWORD_MAX_AGE_DAYS } from "@/lib/constants";
import {
  addAuditLog,
  clearLoginFailures,
  consumeRecoveryCode,
  findUserByEmail,
  markLoginFailure,
  provisionUserData,
  updateUserLocale,
} from "@/lib/repository";
import { firstError, loginSchema } from "@/lib/validators";

let dummyHash: string | null = null;
async function getDummyHash() {
  if (!dummyHash) dummyHash = await hashPassword("dummy-password-for-timing-equalization");
  return dummyHash;
}

export async function POST(request: Request) {
  const guard = guardRequest(request);
  if (guard) return guard;

  const ip = getClientIp(request);
  const ipLimit = await rateLimit(`login-ip:${ip}`, 20, 15 * 60 * 1000);
  if (!ipLimit.success) {
    const minutes = Math.max(1, Math.ceil(ipLimit.retryAfterSeconds / 60));
    return apiError(`Muitas tentativas. Aguarde ${minutes} minuto(s).`, 429, "RATE_LIMITED", {
      retryAfter: ipLimit.retryAfterSeconds,
      minutesRemaining: minutes,
    });
  }

  const body = await readJson(request);
  if (!body) return apiError("Corpo da requisição inválido.", 400);

  const parsed = loginSchema.safeParse(body);
  if (!parsed.success) return apiError(firstError(parsed.error), 422, "VALIDATION_ERROR");

  const emailLimit = await rateLimit(`login-email:${parsed.data.email}`, 10, 15 * 60 * 1000);
  if (!emailLimit.success) {
    const minutes = Math.max(1, Math.ceil(emailLimit.retryAfterSeconds / 60));
    return apiError(`Muitas tentativas para este e-mail. Aguarde ${minutes} minuto(s).`, 429, "RATE_LIMITED", {
      retryAfter: emailLimit.retryAfterSeconds,
      minutesRemaining: minutes,
    });
  }

  const user = await findUserByEmail(parsed.data.email);
  const now = Date.now();
  const lockedUntil = user?.lockedUntil ? new Date(user.lockedUntil) : null;

  // 1) Bloqueio ativo: rejeita sem validar a senha e sem estender a janela.
  if (user && isLockActive(lockedUntil, now)) {
    const minutes = lockRemainingMinutes(lockedUntil!, now);
    return apiError(lockMessage(lockedUntil!, now), 429, "ACCOUNT_LOCKED", {
      retryAfter: Math.ceil((lockedUntil!.getTime() - now) / 1000),
      minutesRemaining: minutes,
      lockedUntil: lockedUntil!.toISOString(),
    });
  }

  // 2) Bloqueio vencido: zera o contador antes da nova tentativa.
  if (user && lockedUntil) {
    await clearLoginFailures(user.id);
  }

  // Comparação dummy para equalizar tempo de resposta e reduzir enumeração.
  const passwordOk = await verifyPassword(
    parsed.data.password,
    user?.passwordHash ?? (await getDummyHash()),
  );

  if (!user || !passwordOk) {
    if (user) {
      const lock = await markLoginFailure(user.id);
      await addAuditLog({
        userId: user.id,
        action: "auth.login_failed",
        ipHash: clientIpHash(request),
        metadata: { attempts: lock.attempts },
      });
      const failureLock = lock.lockedUntil ? new Date(lock.lockedUntil) : null;
      if (isLockActive(failureLock)) {
        return apiError(lockMessage(failureLock!), 429, "ACCOUNT_LOCKED", {
          retryAfter: Math.ceil((failureLock!.getTime() - Date.now()) / 1000),
          minutesRemaining: lockRemainingMinutes(failureLock!),
          lockedUntil: failureLock!.toISOString(),
        });
      }
      return apiError("E-mail ou senha inválidos.", 401, "INVALID_CREDENTIALS", {
        attemptsRemaining: Math.max(0, 5 - lock.attempts),
      });
    }
    return apiError("E-mail ou senha inválidos.", 401, "INVALID_CREDENTIALS");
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
            ipHash: clientIpHash(request),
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
        await markLoginFailure(user.id);
        return apiError("Código 2FA inválido.", 401, "TOTP_INVALID");
      }
    }
  }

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
    ipHash: clientIpHash(request),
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
