import { apiError, clientIpHash, guardRequest, json, rateLimitError, readJson } from "@/lib/api";
import { rateLimit } from "@/lib/auth/rate-limit";
import { formatRetryAfterPtBr } from "@/lib/retry-after";
import { getAuthStatus, setSessionCookie, signSession } from "@/lib/auth/session";
import { evaluatePassword, hashPassword, isPasswordReused, verifyPassword } from "@/lib/auth/password";
import {
  addAuditLog,
  findUserById,
  getRecentPasswordHashes,
  updateUserPassword,
} from "@/lib/repository";
import { changePasswordSchema, firstError } from "@/lib/validators";

export async function POST(request: Request) {
  const guard = await guardRequest(request);
  if (guard) return guard;

  const auth = await getAuthStatus();
  if (auth.status === "unauthenticated") {
    return apiError("Não autenticado.", 401, "UNAUTHENTICATED");
  }

  const limit = await rateLimit(`change-password:${auth.user.id}`, 5, 15 * 60 * 1000);
  if (!limit.success) {
    return rateLimitError(
      limit,
      `Muitas tentativas de alteração de senha. Aguarde ${formatRetryAfterPtBr(limit.retryAfterSeconds)}.`,
      "RATE_LIMITED",
    );
  }

  const body = await readJson(request);
  if (!body) return apiError("Corpo da requisição inválido.", 400);

  const parsed = changePasswordSchema.safeParse(body);
  if (!parsed.success) return apiError(firstError(parsed.error), 422, "VALIDATION_ERROR");

  const user = await findUserById(auth.user.id);
  if (!user) return apiError("Conta não encontrada.", 404);

  const currentOk = await verifyPassword(parsed.data.currentPassword, user.passwordHash);
  if (!currentOk) {
    return apiError("Senha atual incorreta.", 401, "INVALID_CURRENT_PASSWORD");
  }

  const strength = evaluatePassword(parsed.data.newPassword);
  if (!strength.ok) {
    return apiError("Senha fraca. " + strength.issues.join(" "), 422, "WEAK_PASSWORD", {
      issues: strength.issues,
    });
  }

  const previous = await getRecentPasswordHashes(user.id, 3);
  if (await isPasswordReused(parsed.data.newPassword, previous)) {
    return apiError(
      "A nova senha não pode ser igual às 3 últimas senhas utilizadas.",
      422,
      "PASSWORD_REUSED",
    );
  }

  await updateUserPassword(user.id, await hashPassword(parsed.data.newPassword));
  await addAuditLog({
    userId: user.id,
    action: "auth.password_changed",
    ipHash: clientIpHash(request),
    metadata: { sessionsInvalidated: true },
  });
  const updated = await findUserById(user.id);
  if (updated) {
    await setSessionCookie(await signSession(updated));
  }

  return json({
    ok: true,
    message: "Senha renovada. Sessões antigas foram invalidadas.",
    redirect: "/dashboard",
  });
}
