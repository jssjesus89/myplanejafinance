import { cookies } from "next/headers";
import { apiError, clientIpHash, getClientIp, guardRequest, json, readJson } from "@/lib/api";
import { LOCALE_COOKIE_NAME, isSupportedLocale, normalizeLocale } from "@/lib/i18n/config";
import { rateLimit } from "@/lib/auth/rate-limit";
import { evaluatePassword, hashPassword } from "@/lib/auth/password";
import { setSessionCookie, signSession } from "@/lib/auth/session";
import { addAuditLog, createUser, findUserByEmail, issueRecoveryCodes, provisionUserData } from "@/lib/repository";
import { firstError, registerSchema } from "@/lib/validators";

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
    let preferredLocale: string | undefined;
    try {
      const cookieLocale = (await cookies()).get(LOCALE_COOKIE_NAME)?.value;
      if (isSupportedLocale(cookieLocale)) preferredLocale = normalizeLocale(cookieLocale);
    } catch {
      preferredLocale = undefined;
    }
    const user = await createUser({
      firstName: parsed.data.firstName,
      email: parsed.data.email,
      passwordHash: await hashPassword(parsed.data.password),
      locale: preferredLocale,
    });

    await provisionUserData(user.id);

    // 10 códigos mestres de uso único; apenas os hashes SHA-256 são persistidos.
    const recoveryCodes = await issueRecoveryCodes(user.id, 10);

    await addAuditLog({
      userId: user.id,
      action: "auth.register",
      ipHash: clientIpHash(request),
      metadata: {
        emailVerified: true,
        emailVerification: "disabled",
        recoveryCodes: recoveryCodes.length,
      },
    });

    const token = await signSession(user);
    await setSessionCookie(token);

    return json(
      {
        ok: true,
        email: user.email,
        redirect: "/dashboard",
        recoveryCodes,
        message:
          "Conta criada. Guarde os códigos de recuperação exibidos agora — eles não serão mostrados novamente.",
      },
      { status: 201 },
    );
  } catch (error) {
    console.error("[register]", error);
    return apiError("Não foi possível concluir o cadastro agora.", 500, "INTERNAL_ERROR");
  }
}
