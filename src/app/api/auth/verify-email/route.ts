import { apiError, clientIpHash, guardRequest, json, readJson } from "@/lib/api";
import { rateLimit } from "@/lib/auth/rate-limit";
import { otpHash } from "@/lib/auth/tokens";
import {
  addAuditLog,
  consumeEmailOtp,
  consumeEmailToken,
  findUserByEmail,
  findUserById,
  provisionUserData,
  verifyUserEmail,
} from "@/lib/repository";
import { firstError, verifyEmailSchema } from "@/lib/validators";

export async function POST(request: Request) {
  const guard = guardRequest(request);
  if (guard) return guard;

  const limit = await rateLimit(`verify:${clientIpHash(request)}`, 10, 15 * 60 * 1000);
  if (!limit.success) {
    return apiError("Muitas tentativas. Aguarde alguns minutos.", 429, "RATE_LIMITED");
  }

  const body = await readJson(request);
  if (!body) return apiError("Corpo da requisição inválido.", 400);

  const parsed = verifyEmailSchema.safeParse(body);
  if (!parsed.success) return apiError(firstError(parsed.error), 422, "VALIDATION_ERROR");

  try {
    let userId: string | null = null;

    if (parsed.data.token) {
      const consumed = await consumeEmailToken(parsed.data.token, "VERIFY_EMAIL");
      userId = consumed?.userId ?? null;
    } else if (parsed.data.otp && parsed.data.email) {
      const user = await findUserByEmail(parsed.data.email);
      if (user) {
        const valid = await consumeEmailOtp(user.id, otpHash(parsed.data.otp), "VERIFY_EMAIL");
        userId = valid ? user.id : null;
      }
    }

    if (!userId) {
      return apiError("Código inválido, expirado ou já utilizado.", 400, "INVALID_TOKEN");
    }

    const user = await findUserById(userId);
    if (!user) return apiError("Conta não encontrada.", 404);

    await verifyUserEmail(userId);
    await provisionUserData(userId);

    await addAuditLog({
      userId,
      action: "auth.email_verified",
      metadata: { via: parsed.data.token ? "token" : "otp" },
    });

    return json({ ok: true, message: "E-mail confirmado. Faça login para continuar.", redirect: "/login?verified=1" });
  } catch (error) {
    console.error("[verify-email]", error);
    return apiError("Não foi possível validar o e-mail agora.", 500, "INTERNAL_ERROR");
  }
}
