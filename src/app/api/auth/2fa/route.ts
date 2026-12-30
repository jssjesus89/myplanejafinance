import { z } from "zod";
import {
  apiError,
  clientIpHash,
  guardRequest,
  json,
  rateLimitError,
  readJsonLimited,
  requireApiUser,
} from "@/lib/api";
import { rateLimit } from "@/lib/auth/rate-limit";
import { formatRetryAfterPtBr } from "@/lib/retry-after";
import { decryptSensitive, encryptSensitive } from "@/lib/crypto";
import { generateTotpSecret, totpUri, verifyTotp } from "@/lib/auth/totp";
import { verifyPassword } from "@/lib/auth/password";
import {
  addAuditLog,
  countUnusedRecoveryCodes,
  findUserById,
  setTwoFactor,
} from "@/lib/repository";
import { firstError } from "@/lib/validators";

const twoFactorActionSchema = z
  .object({
    action: z.enum(["start", "enable", "disable"]),
    code: z.string().trim().min(6).max(12).optional(),
    password: z.string().min(1).max(128).optional(),
  })
  .strict();

export async function GET() {
  const auth = await requireApiUser();
  if (auth.response) return auth.response;

  const [user, recoveryCodesRemaining] = await Promise.all([
    findUserById(auth.user.id),
    countUnusedRecoveryCodes(auth.user.id),
  ]);
  if (!user) return apiError("Conta não encontrada.", 404);

  return json({
    ok: true,
    twoFactorEnabled: user.twoFactorEnabled,
    recoveryCodesRemaining,
  });
}

export async function POST(request: Request) {
  const guard = await guardRequest(request);
  if (guard) return guard;

  const auth = await requireApiUser();
  if (auth.response) return auth.response;

  const limit = await rateLimit(`two-factor:${auth.user.id}`, 10, 15 * 60 * 1000);
  if (!limit.success) {
    return rateLimitError(
      limit,
      `Muitas tentativas de segurança. Aguarde ${formatRetryAfterPtBr(limit.retryAfterSeconds)}.`,
      "RATE_LIMITED",
    );
  }

  const bodyResult = await readJsonLimited<Record<string, unknown>>(request);
  if (!bodyResult.ok) {
    return apiError(bodyResult.message, bodyResult.status, bodyResult.code);
  }
  const parsed = twoFactorActionSchema.safeParse(bodyResult.data);
  if (!parsed.success) {
    return apiError(firstError(parsed.error), 422, "VALIDATION_ERROR");
  }
  const body = parsed.data;

  const user = await findUserById(auth.user.id);
  if (!user) return apiError("Conta não encontrada.", 404);

  // Step-up: iniciar/habilitar/desativar 2FA exige confirmação da senha atual.
  if (!body.password) {
    return apiError(
      body.action === "disable"
        ? "Informe sua senha para desativar o 2FA."
        : "Informe sua senha atual para continuar.",
      400,
      "PASSWORD_REQUIRED",
    );
  }
  const passwordOk = await verifyPassword(body.password, user.passwordHash);
  if (!passwordOk) return apiError("Senha incorreta.", 401, "INVALID_PASSWORD");

  if (body.action === "start") {
    if (user.twoFactorEnabled) {
      return apiError(
        "Desative o 2FA com sua senha antes de iniciar uma nova configuração.",
        409,
        "TWO_FACTOR_ALREADY_ENABLED",
      );
    }
    const secret = generateTotpSecret();
    const encrypted = encryptSensitive(secret);
    await setTwoFactor(user.id, false, encrypted);
    return json({
      ok: true,
      secret,
      uri: totpUri(secret, user.email),
      message: "Escaneie o código no autenticador e confirme com o código de 6 dígitos.",
    });
  }

  if (body.action === "enable") {
    if (!user.twoFactorSecret) return apiError("Inicie a configuração do 2FA primeiro.", 400);
    const secret = decryptSensitive(user.twoFactorSecret);
    if (!body.code || !verifyTotp(secret, body.code)) {
      return apiError("Código inválido. Tente novamente.", 422, "TOTP_INVALID");
    }

    const recoveryCodesRemaining = await countUnusedRecoveryCodes(user.id);
    await setTwoFactor(user.id, true, user.twoFactorSecret);
    await addAuditLog({
      userId: user.id,
      action: "security.2fa_enabled",
      ipHash: clientIpHash(request),
    });

    return json({
      ok: true,
      twoFactorEnabled: true,
      message:
        "Autenticação em dois fatores ativada. Seus códigos de recuperação continuam válidos.",
      recoveryCodesRemaining,
    });
  }

  if (body.action === "disable") {
    await setTwoFactor(user.id, false, null);
    await addAuditLog({
      userId: user.id,
      action: "security.2fa_disabled",
      ipHash: clientIpHash(request),
    });
    const recoveryCodesRemaining = await countUnusedRecoveryCodes(user.id);
    return json({
      ok: true,
      twoFactorEnabled: false,
      recoveryCodesRemaining,
      message: "2FA desativado. Seus códigos de recuperação foram preservados.",
    });
  }

  return apiError("Ação inválida.", 400);
}
