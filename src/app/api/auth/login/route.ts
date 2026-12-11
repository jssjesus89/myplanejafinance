import { apiError, clientIpHash, getClientIp, guardRequest, json, readJson } from "@/lib/api";
import { rateLimit } from "@/lib/auth/rate-limit";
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
    return apiError("Muitas tentativas. Aguarde 15 minutos.", 429, "RATE_LIMITED", {
      retryAfter: ipLimit.retryAfterSeconds,
    });
  }

  const body = await readJson(request);
  if (!body) return apiError("Corpo da requisição inválido.", 400);

  const parsed = loginSchema.safeParse(body);
  if (!parsed.success) return apiError(firstError(parsed.error), 422, "VALIDATION_ERROR");

  const emailLimit = await rateLimit(`login-email:${parsed.data.email}`, 10, 15 * 60 * 1000);
  if (!emailLimit.success) {
    return apiError("Muitas tentativas para este e-mail. Aguarde 15 minutos.", 429, "RATE_LIMITED", {
      retryAfter: emailLimit.retryAfterSeconds,
    });
  }

  const user = await findUserByEmail(parsed.data.email);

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
      if (lock.lockedUntil) {
        return apiError(
          "Conta temporariamente bloqueada após 5 tentativas. Tente novamente em 15 minutos.",
          429,
          "ACCOUNT_LOCKED",
          { retryAfter: 900 },
        );
      }
      return apiError("E-mail ou senha inválidos.", 401, "INVALID_CREDENTIALS", {
        attemptsRemaining: Math.max(0, 5 - lock.attempts),
      });
    }
    return apiError("E-mail ou senha inválidos.", 401, "INVALID_CREDENTIALS");
  }

  if (user.lockedUntil && new Date(user.lockedUntil).getTime() > Date.now()) {
    return apiError(
      "Conta temporariamente bloqueada. Tente novamente mais tarde.",
      429,
      "ACCOUNT_LOCKED",
      { retryAfter: Math.ceil((new Date(user.lockedUntil).getTime() - Date.now()) / 1000) },
    );
  }

  if (!user.emailVerified) {
    return apiError(
      "Confirme seu e-mail antes de acessar. Verifique sua caixa de entrada.",
      403,
      "EMAIL_UNVERIFIED",
      { email: user.email, redirect: `/verificar-email?email=${encodeURIComponent(user.email)}` },
    );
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
