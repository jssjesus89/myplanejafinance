import { apiError, clientIpHash, guardRequest, json, readJson, requireApiUser } from "@/lib/api";
import { decryptSensitive, encryptSensitive } from "@/lib/crypto";
import { generateTotpSecret, totpUri, verifyTotp } from "@/lib/auth/totp";
import { verifyPassword } from "@/lib/auth/password";
import {
  addAuditLog,
  countUnusedRecoveryCodes,
  findUserById,
  setTwoFactor,
} from "@/lib/repository";

type Body = {
  action?: "start" | "enable" | "disable";
  code?: string;
  password?: string;
};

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

  const body = await readJson<Body>(request);
  if (!body?.action) return apiError("Ação obrigatória.", 400);

  const user = await findUserById(auth.user.id);
  if (!user) return apiError("Conta não encontrada.", 404);

  if (body.action === "start") {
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
    if (!body.password) return apiError("Informe sua senha para desativar o 2FA.", 400);
    const ok = await verifyPassword(body.password, user.passwordHash);
    if (!ok) return apiError("Senha incorreta.", 401, "INVALID_PASSWORD");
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
