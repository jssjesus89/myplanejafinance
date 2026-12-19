import {
  AUTH_SERVICE_UNAVAILABLE_MESSAGE,
  apiError,
  clientIpHash,
  guardRequest,
  json,
  rateLimitError,
  readJson,
  requireApiUser,
} from "@/lib/api";
import { rateLimit } from "@/lib/auth/rate-limit";
import { formatRetryAfterPtBr } from "@/lib/retry-after";
import { verifyPassword } from "@/lib/auth/password";
import { addAuditLog, findUserById, issueRecoveryCodes } from "@/lib/repository";
import { firstError, recoveryCodesSchema } from "@/lib/validators";

export async function POST(request: Request) {
  const guard = await guardRequest(request);
  if (guard) return guard;

  const auth = await requireApiUser();
  if (auth.response) return auth.response;

  const limit = await rateLimit(`recovery-codes:${auth.user.id}`, 5, 15 * 60 * 1000);
  if (!limit.success) {
    return rateLimitError(
      limit,
      `Muitas solicitações. Aguarde ${formatRetryAfterPtBr(limit.retryAfterSeconds)}.`,
      "RATE_LIMITED",
      undefined,
      { unavailableMessage: AUTH_SERVICE_UNAVAILABLE_MESSAGE },
    );
  }

  const body = await readJson(request);
  if (!body) return apiError("Corpo da requisição inválido.", 400);

  const parsed = recoveryCodesSchema.safeParse(body);
  if (!parsed.success) return apiError(firstError(parsed.error), 422, "VALIDATION_ERROR");

  const user = await findUserById(auth.user.id);
  if (!user) return apiError("Conta não encontrada.", 404);

  const ok = await verifyPassword(parsed.data.password, user.passwordHash);
  if (!ok) return apiError("Senha atual incorreta.", 401, "INVALID_PASSWORD");

  // Substitui todos os códigos não utilizados; os antigos deixam de valer.
  const recoveryCodes = await issueRecoveryCodes(user.id, 10);
  await addAuditLog({
    userId: user.id,
    action: "security.recovery_codes_regenerated",
    ipHash: clientIpHash(request),
    metadata: { count: recoveryCodes.length },
  });

  return json({
    ok: true,
    recoveryCodes,
    recoveryCodesRemaining: recoveryCodes.length,
    message: "Novos códigos gerados. Os códigos anteriores foram invalidados.",
  });
}
