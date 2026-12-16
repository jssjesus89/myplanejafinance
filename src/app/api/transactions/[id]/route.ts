import { apiError, clientIpHash, guardRequest, json, readJson, requireApiUser } from "@/lib/api";
import { normalizeMerchantKey } from "@/lib/categorizer";
import { rebuildMonthlySnapshots } from "@/lib/monthly-snapshots";
import {
  addAuditLog,
  deleteTransaction,
  findCardStatementMatchForTransaction,
  getCategories,
  getTransactions,
  updateTransaction,
  upsertMerchantRule,
} from "@/lib/repository";
import { revalidateFinancialPaths } from "@/lib/revalidate";
import { firstError, transactionUpdateSchema } from "@/lib/validators";

export const dynamic = "force-dynamic";

export async function PATCH(request: Request, context: { params: Promise<{ id: string }> }) {
  const guard = guardRequest(request);
  if (guard) return guard;

  const auth = await requireApiUser();
  if (auth.response) return auth.response;

  const { id } = await context.params;
  const body = await readJson(request);
  if (!body) return apiError("Corpo da requisição inválido.", 400);

  const parsed = transactionUpdateSchema.safeParse(body);
  if (!parsed.success) return apiError(firstError(parsed.error), 422, "VALIDATION_ERROR");

  const { memorizeRule, ...updates } = parsed.data;
  const categories =
    updates.categoryId || memorizeRule ? await getCategories(auth.user.id) : [];

  if (updates.categoryId) {
    if (!categories.some((c) => c.id === updates.categoryId)) {
      return apiError("Categoria inválida.", 422, "INVALID_CATEGORY");
    }
  }

  const existing = await getTransactions(auth.user.id, { limit: 1000 });
  const existingTx = existing.find((t) => t.id === id);
  if (!existingTx) {
    return apiError("Lançamento não encontrado.", 404, "NOT_FOUND");
  }

  // Ação manual "Conciliar como pagamento de fatura" (PATCH { type: "TRANSFER" }):
  // vincula automaticamente à fatura compatível quando houver match de data/valor.
  let matchedStatementId: string | null = null;
  if (updates.type === "TRANSFER" && existingTx.type === "EXPENSE" && !existingTx.statementId) {
    const match = await findCardStatementMatchForTransaction(auth.user.id, existingTx);
    if (match) matchedStatementId = match.statementId;
  }

  const transaction = await updateTransaction(auth.user.id, id, {
    ...updates,
    ...(matchedStatementId ? { statementId: matchedStatementId } : {}),
    ...(updates.type === "TRANSFER"
      ? { isReimbursable: false, reimbursementStatus: "NONE" as const }
      : {}),
  });

  let ruleSaved = false;
  if (transaction && memorizeRule) {
    const category = categories.find((c) => c.id === transaction.categoryId);
    const merchantKey = normalizeMerchantKey(transaction.merchant || transaction.description);
    if (category && merchantKey.length >= 2) {
      await upsertMerchantRule(auth.user.id, {
        merchantKey,
        categorySlug: category.slug,
        reimbursable: transaction.isReimbursable,
      });
      ruleSaved = true;
    }
  }

  if (updates.type !== undefined) {
    await rebuildMonthlySnapshots(auth.user.id).catch((error) => {
      console.warn("[transactions] snapshots", error);
    });
  }

  await addAuditLog({
    userId: auth.user.id,
    action: "transaction.update",
    ipHash: clientIpHash(request),
    metadata: {
      id,
      categoryId: updates.categoryId ?? null,
      memorizeRule: Boolean(memorizeRule),
      ruleSaved,
      type: updates.type ?? null,
      statementId: matchedStatementId,
    },
  });
  revalidateFinancialPaths();

  return json({ ok: true, transaction, ruleSaved });
}

export async function DELETE(request: Request, context: { params: Promise<{ id: string }> }) {
  const guard = guardRequest(request);
  if (guard) return guard;

  const auth = await requireApiUser();
  if (auth.response) return auth.response;

  const { id } = await context.params;
  const existing = await getTransactions(auth.user.id, { limit: 1000 });
  if (!existing.some((t) => t.id === id)) {
    return apiError("Lançamento não encontrado.", 404, "NOT_FOUND");
  }

  await deleteTransaction(auth.user.id, id);
  await addAuditLog({
    userId: auth.user.id,
    action: "transaction.delete",
    ipHash: clientIpHash(request),
    metadata: { id },
  });
  revalidateFinancialPaths();

  return json({ ok: true });
}
