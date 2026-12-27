import {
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
import { normalizeMerchantKey } from "@/lib/categorizer";
import {
  addAuditLog,
  bulkUpdateTransactionScope,
  getCategories,
  getRefundPocket,
  upsertMerchantRule,
} from "@/lib/repository";
import { revalidateFinancialPaths } from "@/lib/revalidate";
import { bulkScopeSchema, firstError } from "@/lib/validators";

export const dynamic = "force-dynamic";

export async function PATCH(request: Request) {
  const guard = await guardRequest(request);
  if (guard) return guard;

  const auth = await requireApiUser();
  if (auth.response) return auth.response;

  const limit = await rateLimit(`transaction-bulk:${auth.user.id}`, 60, 5 * 60 * 1000);
  if (!limit.success) {
    return rateLimitError(
      limit,
      `Limite de operações em lote atingido. Aguarde ${formatRetryAfterPtBr(limit.retryAfterSeconds)}.`,
      "RATE_LIMITED",
    );
  }

  const body = await readJson(request);
  if (!body) return apiError("Corpo da requisição inválido.", 400);

  const parsed = bulkScopeSchema.safeParse(body);
  if (!parsed.success) return apiError(firstError(parsed.error), 422, "VALIDATION_ERROR");

  const result = await bulkUpdateTransactionScope(auth.user.id, {
    transactionIds: parsed.data.transactionIds,
    scope: parsed.data.scope,
    confirmReversePocket: parsed.data.confirmReversePocket,
  });

  if (!result.ok) {
    if (result.code === "CONFIRM_REVERSE_POCKET_REQUIRED") {
      return apiError(
        "Confirme a reversão do valor no cofre de reembolsos antes de alterar o escopo.",
        409,
        "CONFIRM_REVERSE_POCKET_REQUIRED",
      );
    }
    return apiError(
      "Um ou mais lançamentos não pertencem à sua conta.",
      404,
      "NOT_FOUND",
    );
  }

  let rulesSaved = 0;
  if (parsed.data.memorizeRules) {
    const categories = await getCategories(auth.user.id);
    const seen = new Set<string>();
    for (const transaction of result.transactions) {
      if (transaction.type === "TRANSFER") continue;
      const merchantKey = normalizeMerchantKey(transaction.merchant || transaction.description);
      if (merchantKey.length < 2) continue;
      if (seen.has(merchantKey)) continue;
      seen.add(merchantKey);
      const category = categories.find((item) => item.id === transaction.categoryId);
      if (!category) continue;
      await upsertMerchantRule(
        auth.user.id,
        {
          merchantKey,
          categorySlug: category.slug,
          reimbursable: parsed.data.scope === "PROFESSIONAL",
        },
        { ipHash: clientIpHash(request) },
      );
      rulesSaved += 1;
    }
  }

  const pocketBalance =
    result.reversedCount > 0
      ? result.pocketBalance
      : await getRefundPocket(auth.user.id);

  await addAuditLog({
    userId: auth.user.id,
    action: "transaction.bulk_scope",
    ipHash: clientIpHash(request),
    metadata: {
      scope: parsed.data.scope,
      requestedCount: parsed.data.transactionIds.length,
      updated: result.updated,
      reversedCount: result.reversedCount,
      memorizeRules: Boolean(parsed.data.memorizeRules),
      rulesSaved,
    },
  });
  revalidateFinancialPaths();

  return json({
    ok: true,
    updated: result.updated,
    scope: parsed.data.scope,
    rulesSaved,
    reversedCount: result.reversedCount,
    reversedTotal: result.reversedTotal,
    pocketBalance,
    transactions: result.transactions,
  });
}
