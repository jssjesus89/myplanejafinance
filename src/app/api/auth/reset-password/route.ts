import { apiError, clientIpHash, guardRequest, json, readJson } from "@/lib/api";
import { rateLimit } from "@/lib/auth/rate-limit";
import { resetPasswordWithProof } from "@/lib/auth/reset-password";
import { firstError, resetPasswordSchema } from "@/lib/validators";

export async function POST(request: Request) {
  const guard = guardRequest(request);
  if (guard) return guard;

  const ipHash = clientIpHash(request);
  const limit = await rateLimit(`reset:${ipHash}`, 5, 15 * 60 * 1000);
  if (!limit.success) {
    const minutes = Math.max(1, Math.ceil(limit.retryAfterSeconds / 60));
    return apiError(`Muitas tentativas. Aguarde ${minutes} minuto(s).`, 429, "RATE_LIMITED", {
      retryAfter: limit.retryAfterSeconds,
      minutesRemaining: minutes,
    });
  }

  const body = await readJson(request);
  if (!body) return apiError("Corpo da requisição inválido.", 400);

  const parsed = resetPasswordSchema.safeParse(body);
  if (!parsed.success) return apiError(firstError(parsed.error), 422, "VALIDATION_ERROR");

  try {
    const result = await resetPasswordWithProof({
      method: parsed.data.method,
      email: parsed.data.email,
      code: parsed.data.code,
      password: parsed.data.password,
      ipHash,
    });

    if (!result.ok) {
      return apiError(result.message, result.status, result.code, {
        ...(result.issues ? { issues: result.issues } : {}),
      });
    }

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
