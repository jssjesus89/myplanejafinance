import { apiError, clientIpHash, guardRequest, json, readJson, requireApiUser } from "@/lib/api";
import { normalizeMerchantKey } from "@/lib/categorizer";
import {
  addAuditLog,
  getCategories,
  updateTransactionsCategory,
  upsertMerchantRule,
} from "@/lib/repository";
import { revalidateFinancialPaths } from "@/lib/revalidate";
import { bulkCategorySchema, firstError } from "@/lib/validators";

export const dynamic = "force-dynamic";

export async function PATCH(request: Request) {
  const guard = await guardRequest(request);
  if (guard) return guard;

  const auth = await requireApiUser();
  if (auth.response) return auth.response;

  const body = await readJson(request);
  if (!body) return apiError("Corpo da requisição inválido.", 400);

  const parsed = bulkCategorySchema.safeParse(body);
  if (!parsed.success) return apiError(firstError(parsed.error), 422, "VALIDATION_ERROR");

  const categories = await getCategories(auth.user.id);
  const category = categories.find((item) => item.id === parsed.data.categoryId);
  if (!category) return apiError("Categoria inválida.", 422, "INVALID_CATEGORY");

  const result = await updateTransactionsCategory(
    auth.user.id,
    parsed.data.transactionIds,
    category.id,
  );
  if (!result.ok) {
    if (result.code === "INVALID_CATEGORY") {
      return apiError("Categoria inválida.", 422, "INVALID_CATEGORY");
    }
    return apiError(
      "Um ou mais lançamentos não pertencem à sua conta.",
      404,
      "NOT_FOUND",
    );
  }

  let rulesSaved = 0;
  if (parsed.data.memorizeRules) {
    const seen = new Set<string>();
    for (const transaction of result.transactions) {
      const merchantKey = normalizeMerchantKey(transaction.merchant || transaction.description);
      if (merchantKey.length < 2) continue;
      const dedupe = `${merchantKey}|${transaction.isReimbursable ? "1" : "0"}`;
      if (seen.has(dedupe)) continue;
      seen.add(dedupe);
      await upsertMerchantRule(
        auth.user.id,
        {
          merchantKey,
          categorySlug: category.slug,
          reimbursable: transaction.isReimbursable,
        },
        { ipHash: clientIpHash(request) },
      );
      rulesSaved += 1;
    }
  }

  await addAuditLog({
    userId: auth.user.id,
    action: "transaction.bulk_category",
    ipHash: clientIpHash(request),
    metadata: {
      categoryId: category.id,
      categorySlug: category.slug,
      count: result.updated,
      memorizeRules: Boolean(parsed.data.memorizeRules),
      rulesSaved,
    },
  });
  revalidateFinancialPaths();

  return json({
    ok: true,
    updated: result.updated,
    category,
    rulesSaved,
    transactions: result.transactions,
  });
}
