import { apiError, clientIpHash, guardRequest, json, readJson } from "@/lib/api";
import { rateLimit } from "@/lib/auth/rate-limit";
import { evaluatePassword, hashPassword, isPasswordReused } from "@/lib/auth/password";
import { otpHash } from "@/lib/auth/tokens";
import {
  addAuditLog,
  consumeEmailOtp,
  consumeEmailToken,
  findUserByEmail,
  findUserById,
  getRecentPasswordHashes,
  updateUserPassword,
} from "@/lib/repository";
import { firstError, resetPasswordSchema } from "@/lib/validators";

export async function POST(request: Request) {
  const guard = guardRequest(request);
  if (guard) return guard;

  const limit = await rateLimit(`reset:${clientIpHash(request)}`, 10, 15 * 60 * 1000);
  if (!limit.success) {
    return apiError("Muitas tentativas. Aguarde 15 minutos.", 429, "RATE_LIMITED");
  }

  const body = await readJson(request);
  if (!body) return apiError("Corpo da requisição inválido.", 400);

  const parsed = resetPasswordSchema.safeParse(body);
  if (!parsed.success) return apiError(firstError(parsed.error), 422, "VALIDATION_ERROR");

  const strength = evaluatePassword(parsed.data.password);
  if (!strength.ok) {
    return apiError("Senha fraca. " + strength.issues.join(" "), 422, "WEAK_PASSWORD", {
      issues: strength.issues,
    });
  }

  try {
    let userId: string | null = null;

    if (parsed.data.token) {
      const consumed = await consumeEmailToken(parsed.data.token, "RESET_PASSWORD");
      userId = consumed?.userId ?? null;
    } else if (parsed.data.otp && parsed.data.email) {
      const user = await findUserByEmail(parsed.data.email);
      if (user) {
        const valid = await consumeEmailOtp(user.id, otpHash(parsed.data.otp), "RESET_PASSWORD");
        userId = valid ? user.id : null;
      }
    }

    if (!userId) {
      return apiError("Link ou código inválido, expirado ou já utilizado.", 400, "INVALID_TOKEN");
    }

    const user = await findUserById(userId);
    if (!user) return apiError("Conta não encontrada.", 404);

    const previous = await getRecentPasswordHashes(userId, 3);
    if (await isPasswordReused(parsed.data.password, previous)) {
      return apiError(
        "A nova senha não pode ser igual às 3 últimas senhas utilizadas.",
        422,
        "PASSWORD_REUSED",
      );
    }

    await updateUserPassword(userId, await hashPassword(parsed.data.password));
    await addAuditLog({
      userId,
      action: "auth.password_reset",
      ipHash: clientIpHash(request),
    });

    return json({
      ok: true,
      message: "Senha redefinida. Todas as sessões anteriores foram invalidadas.",
      redirect: "/login?reset=1",
    });
  } catch (error) {
    console.error("[reset-password]", error);
    return apiError("Não foi possível redefinir a senha agora.", 500, "INTERNAL_ERROR");
  }
}
