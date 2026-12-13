import { apiError, clientIpHash, guardRequest, json, readJson, requireApiUser } from "@/lib/api";
import { addAuditLog, createTransaction, getCategories, getTransactions } from "@/lib/repository";
import { revalidateFinancialPaths } from "@/lib/revalidate";
import { firstError, transactionSchema } from "@/lib/validators";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  const auth = await requireApiUser();
  if (auth.response) return auth.response;

  const url = new URL(request.url);
  const limit = Math.min(1000, Math.max(1, Number(url.searchParams.get("limit") ?? 200)));

  const [transactions, categories] = await Promise.all([
    getTransactions(auth.user.id, { limit }),
    getCategories(auth.user.id),
  ]);

  return json({ ok: true, transactions, categories });
}

export async function POST(request: Request) {
  const guard = guardRequest(request);
  if (guard) return guard;

  const auth = await requireApiUser();
  if (auth.response) return auth.response;

  const body = await readJson(request);
  if (!body) return apiError("Corpo da requisição inválido.", 400);

  const parsed = transactionSchema.safeParse(body);
  if (!parsed.success) return apiError(firstError(parsed.error), 422, "VALIDATION_ERROR");

  if (parsed.data.categoryId) {
    const categories = await getCategories(auth.user.id);
    if (!categories.some((c) => c.id === parsed.data.categoryId)) {
      return apiError("Categoria inválida.", 422, "INVALID_CATEGORY");
    }
  }

  const transaction = await createTransaction(auth.user.id, parsed.data);
  await addAuditLog({
    userId: auth.user.id,
    action: "transaction.create",
    ipHash: clientIpHash(request),
    metadata: { type: transaction.type, amount: transaction.amount },
  });
  revalidateFinancialPaths();

  return json({ ok: true, transaction }, { status: 201 });
}
