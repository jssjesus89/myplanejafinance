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
import { addAuditLog, resolveDuplicateAction } from "@/lib/repository";
import { revalidateFinancialPaths } from "@/lib/revalidate";
import { duplicateResolveSchema, firstError } from "@/lib/validators";

export const dynamic = "force-dynamic";

/**
 * POST /api/transactions/duplicates/resolve
 *
 * Decisões explícitas por grupo: KEEP_AND_DELETE_OTHERS (com optimistic
 * locking, proteção do RefundPocket e desvinculação de conciliação),
 * DISMISS_GROUP e UNDISMISS_GROUP. Sempre preserva ao menos 1 registro do
 * grupo e registra no AuditLog apenas códigos/contadores agregados.
 */
export async function POST(request: Request) {
  const guard = await guardRequest(request);
  if (guard) return guard;

  const auth = await requireApiUser();
  if (auth.response) return auth.response;

  const limit = await rateLimit(`duplicates-resolve:${auth.user.id}`, 20, 5 * 60 * 1000);
  if (!limit.success) {
    return rateLimitError(
      limit,
      `Limite de resoluções de duplicidade atingido. Aguarde ${formatRetryAfterPtBr(limit.retryAfterSeconds)}.`,
      "RATE_LIMITED",
    );
  }

  const bodyResult = await readJsonLimited<Record<string, unknown>>(request, MAX_BODY_BYTES);
  if (!bodyResult.ok) {
    return apiError(bodyResult.message, bodyResult.status, bodyResult.code);
  }
  const parsed = duplicateResolveSchema.safeParse(bodyResult.data);
  if (!parsed.success) return apiError(firstError(parsed.error), 422, "VALIDATION_ERROR");

  const result = await resolveDuplicateAction(auth.user.id, parsed.data);
  if (!result.ok) {
    if (result.code === "NOT_FOUND") {
      return apiError("Lançamento não encontrado.", 404, "NOT_FOUND");
    }
    if (result.code === "GROUP_INVALID") {
      return apiError(
        "Operação inválida: o grupo precisa manter ao menos um lançamento ativo.",
        409,
        "GROUP_INVALID",
      );
    }
    if (result.code === "DUPLICATE_CONFLICT") {
      return apiError(
        "Um dos lançamentos foi alterado por outra aba ou sessão. Recarregue a revisão e tente novamente.",
        409,
        "DUPLICATE_CONFLICT",
        {
          ...(result.conflictingIds ? { conflictingIds: result.conflictingIds } : {}),
          ...(result.expectedUpdatedAt ? { expectedUpdatedAt: result.expectedUpdatedAt } : {}),
        },
      );
    }
    if (result.code === "CONFIRM_REVERSE_POCKET_REQUIRED") {
      return apiError(
        "A exclusão afeta despesa profissional já recebida. Confirme o estorno do cofre de reembolsos para continuar.",
        409,
        "CONFIRM_REVERSE_POCKET_REQUIRED",
        result.pocketImpact ? { pocketImpact: result.pocketImpact } : undefined,
      );
    }
    return apiError(
      "A exclusão remove lançamento vinculado a conciliação. Confirme a desvinculação para continuar.",
      409,
      "CONFIRM_UNLINK_REQUIRED",
      result.unlinkImpact ? { unlinkImpact: result.unlinkImpact } : undefined,
    );
  }

  const ipHash = clientIpHash(request);
  if (result.action === "KEEP_AND_DELETE_OTHERS") {
    await addAuditLog({
      userId: auth.user.id,
      action: "transaction.duplicate_resolved",
      ipHash,
      metadata: {
        action: "KEEP_AND_DELETE_OTHERS",
        deletedCount: result.deletedCount,
        keepPreserved: true,
        pocketReversed: result.reversedPocketAmount > 0,
        unlinkedCount: result.unlinkedOppositeIds.length,
        reconciledCrossAccountPairs: result.reconciledCrossAccountPairs,
        reconciledPayslipTransactions: result.reconciledPayslipTransactions,
        snapshotsRebuilt: result.snapshotsRebuilt,
      },
    });
    revalidateFinancialPaths();
    return json(result);
  }

  if (result.action === "DISMISS_GROUP") {
    await addAuditLog({
      userId: auth.user.id,
      action: "transaction.duplicate_dismissed",
      ipHash,
      metadata: { action: "DISMISS_GROUP", dismissedCount: result.dismissedCount },
    });
  } else {
    await addAuditLog({
      userId: auth.user.id,
      action: "transaction.duplicate_resolved",
      ipHash,
      metadata: { action: "UNDISMISS_GROUP", dismissedCount: result.dismissedCount },
    });
  }
  return json(result);
}
