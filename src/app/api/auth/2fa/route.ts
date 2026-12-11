import { apiError, guardRequest, json, readJson, requireApiUser } from "@/lib/api";
import { decryptSensitive, encryptSensitive } from "@/lib/crypto";
import { generateTotpSecret, totpUri, verifyTotp } from "@/lib/auth/totp";
import { generateRecoveryCodes, hashRecoveryCode } from "@/lib/auth/recovery";
import { verifyPassword } from "@/lib/auth/password";
import {
  addAuditLog,
  clearRecoveryCodes,
  countUnusedRecoveryCodes,
  findUserById,
  replaceRecoveryCodes,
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
  const guard = guardRequest(request);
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

    const recoveryCodes = generateRecoveryCodes(10);
    const hashes = recoveryCodes.map((code) => hashRecoveryCode(user.id, code));
    await setTwoFactor(user.id, true, user.twoFactorSecret);
    await replaceRecoveryCodes(user.id, hashes);
    await addAuditLog({ userId: user.id, action: "security.2fa_enabled" });

    return json({
      ok: true,
      message: "Autenticação em dois fatores ativada. Guarde os códigos de recuperação.",
      recoveryCodes,
      recoveryCodesRemaining: recoveryCodes.length,
    });
  }

  if (body.action === "disable") {
    if (!body.password) return apiError("Informe sua senha para desativar o 2FA.", 400);
    const ok = await verifyPassword(body.password, user.passwordHash);
    if (!ok) return apiError("Senha incorreta.", 401, "INVALID_PASSWORD");
    await setTwoFactor(user.id, false, null);
    await clearRecoveryCodes(user.id);
    await addAuditLog({ userId: user.id, action: "security.2fa_disabled" });
    return json({ ok: true, message: "2FA desativado e códigos de recuperação invalidados." });
  }

  return apiError("Ação inválida.", 400);
}
