import { apiError, guardRequest, json, readJson } from "@/lib/api";
import { rateLimit } from "@/lib/auth/rate-limit";
import { emailConfigured, sendPasswordResetEmail } from "@/lib/auth/email";
import { issueEmailToken } from "@/lib/auth/tokens";
import { addAuditLog, findUserByEmail } from "@/lib/repository";
import { firstError, forgotPasswordSchema } from "@/lib/validators";

export async function POST(request: Request) {
  const guard = guardRequest(request);
  if (guard) return guard;

  const body = await readJson(request);
  if (!body) return apiError("Corpo da requisição inválido.", 400);

  if (!emailConfigured()) {
    return apiError(
      "A recuperação por e-mail está desativada neste ambiente. Use os códigos de recuperação do 2FA ou contate o administrador.",
      503,
      "EMAIL_DISABLED",
    );
  }

  const parsed = forgotPasswordSchema.safeParse(body);
  if (!parsed.success) return apiError(firstError(parsed.error), 422, "VALIDATION_ERROR");

  const limit = await rateLimit(`forgot:${parsed.data.email}`, 3, 15 * 60 * 1000);
  if (!limit.success) {
    return apiError("Limite de solicitações atingido. Aguarde 15 minutos.", 429, "RATE_LIMITED", {
      retryAfter: limit.retryAfterSeconds,
    });
  }

  const generic = {
    ok: true,
    delivered: false,
    message: "Se este e-mail estiver cadastrado, enviaremos as instruções de recuperação.",
  };

  try {
    const user = await findUserByEmail(parsed.data.email);
    if (!user) return json(generic);

    const { token, otp } = await issueEmailToken(user.id, "RESET_PASSWORD");
    const delivery = await sendPasswordResetEmail({
      to: user.email,
      firstName: user.firstName,
      token,
      otp,
    });

    await addAuditLog({ userId: user.id, action: "auth.password_reset_requested" });

    return json({
      ...generic,
      delivered: delivery.delivered,
      ...(delivery.devToken ? { devToken: delivery.devToken, devOtp: delivery.devOtp } : {}),
    });
  } catch (error) {
    console.error("[forgot-password]", error);
    return json(generic);
  }
}
