import {
  apiError,
  clientIpHash,
  guardRequest,
  json,
  rateLimitError,
  readJson,
  requireApiUser,
} from "@/lib/api";
import { verifyPassword } from "@/lib/auth/password";
import { rateLimit } from "@/lib/auth/rate-limit";
import { logFailure } from "@/lib/logger";
import { formatRetryAfterPtBr } from "@/lib/retry-after";
import { addAuditLog, exportUserData, findUserById } from "@/lib/repository";
import { exportAccountSchema, firstError } from "@/lib/validators";

export const dynamic = "force-dynamic";

/**
 * Exportação completa LGPD com step-up: exige senha atual no corpo JSON
 * (nunca em URL/query string), CSRF/Origin e rate limit fail-closed 5/15min.
 */
export async function POST(request: Request) {
  const guard = await guardRequest(request);
  if (guard) return guard;

  const auth = await requireApiUser();
  if (auth.response) return auth.response;

  const limit = await rateLimit(`account-export:${auth.user.id}`, 5, 15 * 60 * 1000);
  if (!limit.success) {
    return rateLimitError(
      limit,
      `Muitas tentativas de exportação. Aguarde ${formatRetryAfterPtBr(limit.retryAfterSeconds)}.`,
      "RATE_LIMITED",
    );
  }

  const body = await readJson(request);
  if (!body) return apiError("Corpo da requisição inválido.", 400);

  const parsed = exportAccountSchema.safeParse(body);
  if (!parsed.success) return apiError(firstError(parsed.error), 422, "VALIDATION_ERROR");

  const user = await findUserById(auth.user.id);
  if (!user) return apiError("Conta não encontrada.", 404);

  const passwordOk = await verifyPassword(parsed.data.password, user.passwordHash);
  if (!passwordOk) {
    await addAuditLog({
      userId: user.id,
      action: "privacy.account_export_denied",
      ipHash: clientIpHash(request),
      metadata: { reason: "invalid_password" },
    });
    return apiError("Senha incorreta.", 401, "INVALID_PASSWORD");
  }

  try {
    const data = await exportUserData(user.id);
    await addAuditLog({
      userId: user.id,
      action: "privacy.account_exported",
      ipHash: clientIpHash(request),
      metadata: { formatVersion: 3, selfService: true, reauthenticated: true },
    });
    const stamp = new Date().toISOString().slice(0, 10);
    return json(data, {
      headers: {
        "Content-Disposition": `attachment; filename="consultor-financeiro-dados-${stamp}.json"`,
      },
    });
  } catch (error) {
    logFailure("error", "account.export_failed", error);
    return apiError("Não foi possível exportar os dados agora.", 500, "EXPORT_FAILED");
  }
}
