import { apiError, clientIpHash, guardRequest, json, readJson, requireApiUser } from "@/lib/api";
import { normalizeMerchantKey } from "@/lib/categorizer";
import {
  addAuditLog,
  createTransaction,
  getCategories,
  getTransactions,
  upsertMerchantRule,
} from "@/lib/repository";
import { revalidateFinancialPaths } from "@/lib/revalidate";
import { firstError, transactionCreateSchema } from "@/lib/validators";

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
  const guard = await guardRequest(request);
  if (guard) return guard;

  const auth = await requireApiUser();
  if (auth.response) return auth.response;

  const body = await readJson(request);
  if (!body) return apiError("Corpo da requisição inválido.", 400);

  const parsed = transactionCreateSchema.safeParse(body);
  if (!parsed.success) return apiError(firstError(parsed.error), 422, "VALIDATION_ERROR");

  const { memorizeScopeRule, confirmReversePocket: _confirmReversePocket, ...input } = parsed.data;
  void _confirmReversePocket;

  const needsCategories = Boolean(input.categoryId) || Boolean(memorizeScopeRule);
  const categories = needsCategories ? await getCategories(auth.user.id) : [];

  if (input.categoryId && !categories.some((c) => c.id === input.categoryId)) {
    return apiError("Categoria inválida.", 422, "INVALID_CATEGORY");
  }

  const transaction = await createTransaction(auth.user.id, input);

  let ruleSaved = false;
  if (memorizeScopeRule) {
    const category = categories.find((c) => c.id === transaction.categoryId);
    const merchantKey = normalizeMerchantKey(transaction.merchant || transaction.description);
    if (category && merchantKey.length >= 2) {
      await upsertMerchantRule(
        auth.user.id,
        {
          merchantKey,
          categorySlug: category.slug,
          reimbursable: transaction.scope === "PROFESSIONAL",
        },
        { ipHash: clientIpHash(request) },
      );
      ruleSaved = true;
    }
  }

  await addAuditLog({
    userId: auth.user.id,
    action: "transaction.create",
    ipHash: clientIpHash(request),
    metadata: {
      type: transaction.type,
      scope: transaction.scope ?? null,
      isReimbursable: transaction.isReimbursable,
      memorizeScopeRule: Boolean(memorizeScopeRule),
      ruleSaved,
    },
  });
  revalidateFinancialPaths();

  return json({ ok: true, transaction, ruleSaved }, { status: 201 });
}
