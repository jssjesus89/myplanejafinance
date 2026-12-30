import { logFailure } from "@/lib/logger";
import {
  AUTH_SERVICE_UNAVAILABLE_MESSAGE,
  apiError,
  clientIpHash,
  clientRateLimitIdentity,
  getClientIp,
  guardRequest,
  json,
  rateLimitError,
  readJson,
} from "@/lib/api";
import { rateLimit, resetRateLimit } from "@/lib/auth/rate-limit";
import { resetEmailRateLimitKey, resetIpRateLimitKey } from "@/lib/auth/rate-limit-keys";
import { formatRetryAfterPtBr } from "@/lib/retry-after";
import { isTurnstileConfigured, verifyTurnstileToken } from "@/lib/auth/turnstile";
import { resetPasswordWithProof } from "@/lib/auth/reset-password";
import { firstError, resetPasswordSchema } from "@/lib/validators";

const RESET_IP_LIMIT = 5;
const RESET_IP_WINDOW_MS = 15 * 60 * 1000;
const RESET_EMAIL_LIMIT = 5;
const RESET_EMAIL_WINDOW_MS = 60 * 60 * 1000;

export async function POST(request: Request) {
  const guard = await guardRequest(request);
  if (guard) return guard;

  const ip = getClientIp(request);
  const ipHash = clientIpHash(request);
  const ipLimit = await rateLimit(
    resetIpRateLimitKey(clientRateLimitIdentity(request)),
    RESET_IP_LIMIT,
    RESET_IP_WINDOW_MS,
  );
  if (!ipLimit.success) {
    return rateLimitError(
      ipLimit,
      `Muitas tentativas. Aguarde ${formatRetryAfterPtBr(ipLimit.retryAfterSeconds)}.`,
      "RATE_LIMITED",
      undefined,
      { unavailableMessage: AUTH_SERVICE_UNAVAILABLE_MESSAGE },
    );
  }

  const body = await readJson(request);
  if (!body) return apiError("Corpo da requisição inválido.", 400);

  const parsed = resetPasswordSchema.safeParse(body);
  if (!parsed.success) return apiError(firstError(parsed.error), 422, "VALIDATION_ERROR");

  const email = parsed.data.email.trim().toLowerCase();
  const emailKey = resetEmailRateLimitKey(email);
  // Rate limit duplo: além do IP, limita falhas por e-mail normalizado mesmo
  // com IPs rotativos (força bruta distribuída de TOTP/códigos de recuperação).
  const emailLimit = await rateLimit(emailKey, RESET_EMAIL_LIMIT, RESET_EMAIL_WINDOW_MS);
  if (!emailLimit.success) {
    return rateLimitError(
      emailLimit,
      `Muitas tentativas para este e-mail. Aguarde ${formatRetryAfterPtBr(emailLimit.retryAfterSeconds)}.`,
      "RATE_LIMITED",
      undefined,
      { unavailableMessage: AUTH_SERVICE_UNAVAILABLE_MESSAGE },
    );
  }

  if (isTurnstileConfigured()) {
    const captcha = await verifyTurnstileToken(
      parsed.data.turnstileToken ?? parsed.data.captchaToken,
      { remoteIp: ip },
    );
    if (!captcha.ok) {
      return apiError(
        "Verificação anti-bot inválida ou ausente. Tente novamente.",
        403,
        "CAPTCHA_FAILED",
        { requiresCaptcha: true },
      );
    }
  }

  try {
    const result = await resetPasswordWithProof({
      method: parsed.data.method,
      email,
      code: parsed.data.code,
      password: parsed.data.password,
      ipHash,
    });

    if (!result.ok) {
      return apiError(result.message, result.status, result.code, {
        ...(result.issues ? { issues: result.issues } : {}),
      });
    }

    // Sucesso zera o contador de falhas por e-mail (o lock por par também é
    // limpo em updateUserPassword).
    await resetRateLimit(emailKey);

    return json({
      ok: true,
      message: "Senha redefinida. Todas as sessões anteriores foram invalidadas.",
      redirect: "/login?reset=1",
    });
  } catch (error) {
    logFailure("error", "auth.reset_password_failed", error);
    return apiError("Não foi possível redefinir a senha agora.", 500, "INTERNAL_ERROR");
  }
}
