import {
  apiError,
  clientIpHash,
  guardRequest,
  json,
  MAX_BODY_BYTES,
  rateLimitError,
  readJsonLimited,
  requireApiUser,
} from "@/lib/api";
import { rateLimit } from "@/lib/auth/rate-limit";
import { formatRetryAfterPtBr } from "@/lib/retry-after";
import { addAuditLog, scanDuplicateGroups } from "@/lib/repository";
import { duplicateScanSchema, firstError } from "@/lib/validators";

export const dynamic = "force-dynamic";

/**
 * POST /api/transactions/duplicates/scan
 *
 * Varredura completa (ou filtrada) de duplicidades suspeitas. Retorna apenas
 * DTOs anonimizados (alias da conta, sem accountId bruto/notas/fingerprint/
 * nomes de banco) e contadores agregados. Nunca grava valores no AuditLog.
 */
export async function POST(request: Request) {
  const guard = await guardRequest(request);
  if (guard) return guard;

  const auth = await requireApiUser();
  if (auth.response) return auth.response;

  const limit = await rateLimit(`duplicates-scan:${auth.user.id}`, 20, 5 * 60 * 1000);
  if (!limit.success) {
    return rateLimitError(
      limit,
      `Limite de varreduras de duplicidade atingido. Aguarde ${formatRetryAfterPtBr(limit.retryAfterSeconds)}.`,
      "RATE_LIMITED",
    );
  }

  const bodyResult = await readJsonLimited<Record<string, unknown>>(request, MAX_BODY_BYTES);
  if (!bodyResult.ok) {
    return apiError(bodyResult.message, bodyResult.status, bodyResult.code);
  }
  const parsed = duplicateScanSchema.safeParse(bodyResult.data);
  if (!parsed.success) return apiError(firstError(parsed.error), 422, "VALIDATION_ERROR");

  const result = await scanDuplicateGroups(auth.user.id, {
    includeDismissed: parsed.data.includeDismissed,
    month: parsed.data.month,
    accountId: parsed.data.accountId,
    minConfidence: parsed.data.minConfidence,
  });

  await addAuditLog({
    userId: auth.user.id,
    action: "transaction.duplicate_scan",
    ipHash: clientIpHash(request),
    metadata: {
      groupsFound: result.summary.totalGroups,
      highCount: result.summary.highCount,
      mediumCount: result.summary.mediumCount,
      sanitizedCollisionCount: result.summary.sanitizedCollisionCount,
      scannedCount: result.scannedCount,
    },
  });

  return json({
    ok: true,
    groups: result.groups,
    summary: result.summary,
    scannedCount: result.scannedCount,
  });
}
