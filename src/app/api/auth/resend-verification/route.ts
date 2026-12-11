import { apiError, guardRequest, json, readJson } from "@/lib/api";
import { rateLimit } from "@/lib/auth/rate-limit";
import { sendVerificationEmail } from "@/lib/auth/email";
import { issueEmailToken } from "@/lib/auth/tokens";
import { addAuditLog, findUserByEmail } from "@/lib/repository";
import { EMAIL_TOKEN_TTL_HOURS } from "@/lib/constants";
import { firstError, resendVerificationSchema } from "@/lib/validators";

export async function POST(request: Request) {
  const guard = guardRequest(request);
  if (guard) return guard;

  const body = await readJson(request);
  if (!body) return apiError("Corpo da requisição inválido.", 400);

  const parsed = resendVerificationSchema.safeParse(body);
  if (!parsed.success) return apiError(firstError(parsed.error), 422, "VALIDATION_ERROR");

  const byEmail = await rateLimit(`resend:${parsed.data.email}`, 3, 15 * 60 * 1000);
  if (!byEmail.success) {
    return apiError(
      "Limite de reenvios atingido. Aguarde 15 minutos.",
      429,
      "RATE_LIMITED",
      { retryAfter: byEmail.retryAfterSeconds },
    );
  }

  // Resposta genérica: não revela existência de conta.
  const generic = {
    ok: true,
    delivered: false,
    expiresInHours: EMAIL_TOKEN_TTL_HOURS,
    message: "Se houver uma conta pendente para este e-mail, enviamos um novo código.",
  };

  try {
    const user = await findUserByEmail(parsed.data.email);
    if (!user || user.emailVerified) return json(generic);

    const { token, otp } = await issueEmailToken(user.id, "VERIFY_EMAIL");
    const delivery = await sendVerificationEmail({
      to: user.email,
      firstName: user.firstName,
      token,
      otp,
    });

    await addAuditLog({ userId: user.id, action: "auth.verification_resent" });

    return json({
      ...generic,
      delivered: delivery.delivered,
      ...(delivery.devToken ? { devToken: delivery.devToken, devOtp: delivery.devOtp } : {}),
    });
  } catch (error) {
    console.error("[resend-verification]", error);
    return json(generic);
  }
}
