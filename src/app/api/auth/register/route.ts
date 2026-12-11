import { apiError, clientIpHash, getClientIp, guardRequest, json, readJson } from "@/lib/api";
import { rateLimit } from "@/lib/auth/rate-limit";
import { evaluatePassword, hashPassword } from "@/lib/auth/password";
import { sendVerificationEmail } from "@/lib/auth/email";
import { issueEmailToken } from "@/lib/auth/tokens";
import { addAuditLog, createUser, findUserByEmail } from "@/lib/repository";
import { firstError, registerSchema } from "@/lib/validators";
import { EMAIL_TOKEN_TTL_HOURS } from "@/lib/constants";

export async function POST(request: Request) {
  const guard = guardRequest(request);
  if (guard) return guard;

  const ip = getClientIp(request);
  const limit = await rateLimit(`register:${ip}`, 5, 60 * 60 * 1000);
  if (!limit.success) {
    return apiError("Muitas tentativas de cadastro. Tente novamente mais tarde.", 429, "RATE_LIMITED", {
      retryAfter: limit.retryAfterSeconds,
    });
  }

  const body = await readJson(request);
  if (!body) return apiError("Corpo da requisição inválido.", 400);

  const parsed = registerSchema.safeParse(body);
  if (!parsed.success) return apiError(firstError(parsed.error), 422, "VALIDATION_ERROR");

  const strength = evaluatePassword(parsed.data.password);
  if (!strength.ok) {
    return apiError("Senha fraca. " + strength.issues.join(" "), 422, "WEAK_PASSWORD", {
      issues: strength.issues,
    });
  }

  const existing = await findUserByEmail(parsed.data.email);
  if (existing) {
    return apiError(
      "Este e-mail já está cadastrado. Faça login ou recupere sua senha.",
      409,
      "EMAIL_IN_USE",
    );
  }

  try {
    const user = await createUser({
      firstName: parsed.data.firstName,
      email: parsed.data.email,
      passwordHash: await hashPassword(parsed.data.password),
    });

    const { token, otp } = await issueEmailToken(user.id, "VERIFY_EMAIL");
    const delivery = await sendVerificationEmail({
      to: user.email,
      firstName: user.firstName,
      token,
      otp,
    });

    await addAuditLog({
      userId: user.id,
      action: "auth.register",
      ipHash: clientIpHash(request),
      metadata: { emailVerified: false },
    });

    return json(
      {
        ok: true,
        email: user.email,
        delivered: delivery.delivered,
        expiresInHours: EMAIL_TOKEN_TTL_HOURS,
        ...(delivery.devToken ? { devToken: delivery.devToken, devOtp: delivery.devOtp } : {}),
        message:
          "Conta criada. Confirme seu e-mail para liberar o acesso. Nenhuma rota é liberada antes da validação.",
      },
      { status: 201 },
    );
  } catch (error) {
    console.error("[register]", error);
    return apiError("Não foi possível concluir o cadastro agora.", 500, "INTERNAL_ERROR");
  }
}
