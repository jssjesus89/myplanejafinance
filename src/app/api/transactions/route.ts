import {
  apiError,
  clientIpHash,
  guardRequest,
  json,
  rateLimitError,
  readJsonLimited,
  requireApiUser,
} from "@/lib/api";
import { rateLimit } from "@/lib/auth/rate-limit";
import { normalizeMerchantKey } from "@/lib/categorizer";
import { formatRetryAfterPtBr } from "@/lib/retry-after";
import {
  addAuditLog,
  buildDuplicateCandidateFromInput,
  createDuplicateDismissals,
  createTransaction,
  findActiveAccountForUser,
  findTransactionDuplicateMatches,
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

  const limit = await rateLimit(`transaction-write:${auth.user.id}`, 240, 5 * 60 * 1000);
  if (!limit.success) {
    return rateLimitError(
      limit,
      `Limite de operações em lançamentos atingido. Aguarde ${formatRetryAfterPtBr(limit.retryAfterSeconds)}.`,
      "RATE_LIMITED",
    );
  }
  const ipHash = clientIpHash(request);

  const bodyResult = await readJsonLimited<Record<string, unknown>>(request);
  if (!bodyResult.ok) {
    return apiError(bodyResult.message, bodyResult.status, bodyResult.code);
  }

  const parsed = transactionCreateSchema.safeParse(bodyResult.data);
  if (!parsed.success) return apiError(firstError(parsed.error), 422, "VALIDATION_ERROR");

  const {
    memorizeScopeRule,
    confirmReversePocket: _confirmReversePocket,
    allowDuplicate,
    dismissDuplicatePairs,
    ...input
  } = parsed.data;
  void _confirmReversePocket;

  if (typeof input.accountId === "string") {
    const account = await findActiveAccountForUser(auth.user.id, input.accountId);
    if (!account) {
      return apiError("Conta selecionada não encontrada ou arquivada.", 422, "INVALID_ACCOUNT");
    }
  }

  const needsCategories = Boolean(input.categoryId) || Boolean(memorizeScopeRule);
  const categories = needsCategories ? await getCategories(auth.user.id) : [];

  if (input.categoryId && !categories.some((c) => c.id === input.categoryId)) {
    return apiError("Categoria inválida.", 422, "INVALID_CATEGORY");
  }

  // Checagem ativa de duplicidade (data + valor + instituição) antes de gravar.
  // Contas diferentes preenchidas nunca bloqueiam; legado/sem conta bloqueia
  // como suspeita até confirmação explícita ("Lançar mesmo assim").
  const candidate = buildDuplicateCandidateFromInput({
    id: "__new_candidate__",
    type: input.type,
    description: input.description,
    amount: Number(input.amount),
    occurredAt: input.occurredAt ?? new Date(),
    accountId: input.accountId ?? null,
    categoryId: input.categoryId ?? null,
    paymentMethod: input.paymentMethod ?? null,
    scope: input.scope ?? null,
    isReimbursable: input.isReimbursable ?? false,
    reimbursementStatus: input.reimbursementStatus ?? null,
    source: input.source ?? "MANUAL",
    installmentCurrent: input.installmentCurrent ?? null,
    installmentTotal: input.installmentTotal ?? null,
  });
  const duplicateCheck = await findTransactionDuplicateMatches(auth.user.id, candidate);
  if (duplicateCheck && allowDuplicate !== true) {
    await addAuditLog({
      userId: auth.user.id,
      action: "transaction.duplicate_detected",
      ipHash,
      metadata: {
        mode: "create",
        matchesCount: duplicateCheck.matches.length,
        confidence: duplicateCheck.confidence,
      },
    });
    return apiError(
      "Possível lançamento em duplicidade: já existe lançamento com a mesma data, valor e instituição/conta.",
      409,
      "DUPLICATE_DETECTED",
      {
        matches: duplicateCheck.matches,
        confidence: duplicateCheck.confidence,
      },
    );
  }

  const transaction = await createTransaction(auth.user.id, input);
  const duplicateOverrideUsed = Boolean(duplicateCheck && allowDuplicate === true);
  let dismissedCount = 0;
  if (duplicateOverrideUsed && dismissDuplicatePairs === true && duplicateCheck) {
    dismissedCount = await createDuplicateDismissals(
      auth.user.id,
      duplicateCheck.rawMatches.map((match) => ({ a: transaction.id, b: match.id })),
      "USER_CONFIRMED",
    );
  }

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
        { ipHash },
      );
      ruleSaved = true;
    }
  }

  if (duplicateOverrideUsed) {
    await addAuditLog({
      userId: auth.user.id,
      action: "transaction.duplicate_override",
      ipHash,
      metadata: {
        mode: "create",
        duplicateOverride: true,
        matchesCount: duplicateCheck?.matches.length ?? 0,
        dismissedCount,
      },
    });
  }
  if (dismissedCount > 0) {
    await addAuditLog({
      userId: auth.user.id,
      action: "transaction.duplicate_dismissed",
      ipHash,
      metadata: { mode: "create", dismissedCount },
    });
  }

  await addAuditLog({
    userId: auth.user.id,
    action: "transaction.create",
    ipHash,
    metadata: {
      type: transaction.type,
      scope: transaction.scope ?? null,
      isReimbursable: transaction.isReimbursable,
      memorizeScopeRule: Boolean(memorizeScopeRule),
      ruleSaved,
      ...(duplicateOverrideUsed ? { duplicateOverride: true } : {}),
    },
  });
  revalidateFinancialPaths();

  return json({ ok: true, transaction, ruleSaved }, { status: 201 });
}
