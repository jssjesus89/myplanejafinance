import { apiError, clientIpHash, guardRequest, json, readJson, requireApiUser } from "@/lib/api";
import {
  addAuditLog,
  deleteTransaction,
  getCategories,
  getTransactions,
  updateTransaction,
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

  if (parsed.data.categoryId) {
    const categories = await getCategories(auth.user.id);
    if (!categories.some((c) => c.id === parsed.data.categoryId)) {
      return apiError("Categoria inválida.", 422, "INVALID_CATEGORY");
    }
  }

  const existing = await getTransactions(auth.user.id, { limit: 1000 });
  if (!existing.some((t) => t.id === id)) {
    return apiError("Lançamento não encontrado.", 404, "NOT_FOUND");
  }

  const transaction = await updateTransaction(auth.user.id, id, parsed.data);
  await addAuditLog({
    userId: auth.user.id,
    action: "transaction.update",
    ipHash: clientIpHash(request),
    metadata: { id },
  });
  revalidateFinancialPaths();

  return json({ ok: true, transaction });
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
