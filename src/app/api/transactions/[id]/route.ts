import { logFailure } from "@/lib/logger";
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
import { formatRetryAfterPtBr } from "@/lib/retry-after";
import { normalizeMerchantKey } from "@/lib/categorizer";
import {
  categoryKindForTransactionType,
  findFallbackCategory,
  isCategoryKindCompatible,
  isTypeFlowChange,
} from "@/lib/finance/type-change";
import { needsPocketReversal } from "@/lib/finance/scope";
import { rebuildMonthlySnapshots } from "@/lib/monthly-snapshots";
import { transactionTypeLinkKinds } from "@/lib/reconciliation-display";
import {
  addAuditLog,
  createDuplicateDismissals,
  deleteTransactionWithPocket,
  findActiveAccountForUser,
  findCardStatementMatchForTransaction,
  findTransactionDuplicateMatches,
  getCategories,
  getRefundPocket,
  getTransactionById,
  getTransactionUnlinkContext,
  mergeDuplicateCandidateWithPatch,
  updateTransactionAtomic,
  upsertMerchantRule,
} from "@/lib/repository";
import { revalidateFinancialPaths } from "@/lib/revalidate";
import {
  deleteTransactionSchema,
  firstError,
  transactionUpdateSchema,
} from "@/lib/validators";
import type { TransactionType } from "@/lib/types";

export const dynamic = "force-dynamic";

export async function PATCH(request: Request, context: { params: Promise<{ id: string }> }) {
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

  const { id } = await context.params;
  const bodyResult = await readJsonLimited<Record<string, unknown>>(request);
  if (!bodyResult.ok) {
    return apiError(bodyResult.message, bodyResult.status, bodyResult.code);
  }

  const parsed = transactionUpdateSchema.safeParse(bodyResult.data);
  if (!parsed.success) return apiError(firstError(parsed.error), 422, "VALIDATION_ERROR");

  const {
    memorizeRule,
    memorizeScopeRule,
    confirmReversePocket,
    confirmUnlink,
    allowDuplicate,
    dismissDuplicatePairs,
    ...updates
  } = parsed.data;

  const existingTx = await getTransactionById(auth.user.id, id);
  if (!existingTx) {
    return apiError("Lançamento não encontrado.", 404, "NOT_FOUND");
  }

  if (typeof updates.accountId === "string") {
    const account = await findActiveAccountForUser(auth.user.id, updates.accountId);
    if (!account) {
      return apiError("Conta selecionada não encontrada ou arquivada.", 422, "INVALID_ACCOUNT");
    }
  }

  const nextType = (updates.type ?? existingTx.type) as TransactionType;
  const typeChanged = updates.type !== undefined && updates.type !== existingTx.type;
  const amountChanged =
    updates.amount !== undefined &&
    Math.round(Number(updates.amount) * 100) !== Math.round(existingTx.amount * 100);
  const needsCategories = Boolean(
    updates.categoryId !== undefined ||
      updates.type !== undefined ||
      memorizeRule ||
      memorizeScopeRule,
  );
  const categories = needsCategories ? await getCategories(auth.user.id) : [];

  // -------------------------------------------------------------------------
  // Isolamento contábil Transaction.type × Category.kind com remapeamento
  // automático para a categoria fallback quando o tipo muda de fluxo.
  // -------------------------------------------------------------------------
  let resolvedCategoryId: string | null | undefined = updates.categoryId;
  let categoryAutoMapped = false;

  if (typeof updates.categoryId === "string") {
    const category = categories.find((item) => item.id === updates.categoryId);
    if (!category) {
      return apiError("Categoria inválida.", 422, "INVALID_CATEGORY");
    }
    if (!isCategoryKindCompatible(nextType, category.kind)) {
      const expectedKind = categoryKindForTransactionType(nextType);
      return apiError(
        nextType === "INCOME"
          ? "A categoria selecionada é de saída/despesa e não é compatível com uma entrada (receita)."
          : "A categoria selecionada é de entrada/receita e não é compatível com uma saída/estorno.",
        422,
        "CATEGORY_KIND_MISMATCH",
        { expectedKind, categoryKind: category.kind, type: nextType },
      );
    }
  } else if (nextType !== "TRANSFER") {
    const flowChanged = isTypeFlowChange(existingTx.type, nextType);
    const currentCategory = existingTx.categoryId
      ? categories.find((item) => item.id === existingTx.categoryId) ?? null
      : null;
    const currentCompatible = Boolean(
      currentCategory && isCategoryKindCompatible(nextType, currentCategory.kind),
    );
    if (updates.categoryId === null) {
      if (typeChanged && flowChanged) {
        // Trocou de fluxo sem informar categoria compatível: aplica fallback.
        const fallback = findFallbackCategory(categories, nextType);
        resolvedCategoryId = fallback?.id ?? null;
        categoryAutoMapped = Boolean(fallback);
      }
      // Sem troca de fluxo: null explícito limpa a categoria (comportamento legado).
    } else if (flowChanged && !currentCompatible) {
      const fallback = findFallbackCategory(categories, nextType);
      resolvedCategoryId = fallback?.id ?? null;
      categoryAutoMapped = Boolean(fallback);
    }
  }

  // -------------------------------------------------------------------------
  // Desvinculação de conciliação ao alterar o tipo de lançamento vinculado.
  // -------------------------------------------------------------------------
  const linkKindsBefore = transactionTypeLinkKinds(existingTx);
  const requiresUnlink = typeChanged && linkKindsBefore.length > 0;
  let unlinkContext: Awaited<ReturnType<typeof getTransactionUnlinkContext>> | null = null;
  if (requiresUnlink) {
    unlinkContext = await getTransactionUnlinkContext(auth.user.id, existingTx);
    if (confirmUnlink !== true) {
      return apiError(
        "Este lançamento está vinculado a uma conciliação automática. Confirme a desvinculação para alterar o tipo.",
        409,
        "CONFIRM_UNLINK_REQUIRED",
        { unlinkContext },
      );
    }
  }

  // Estorno atômico do cofre: sair de Profissional RECEIVED (inclusive por
  // mudança de tipo) exige confirmação explícita no payload.
  const reversalNeeded = needsPocketReversal(existingTx, {
    type: updates.type,
    scope: updates.scope,
    isReimbursable: updates.isReimbursable,
  });
  if (reversalNeeded && confirmReversePocket !== true) {
    return apiError(
      "Confirme a reversão do valor no cofre de reembolsos antes de alterar o escopo ou o tipo.",
      409,
      "CONFIRM_REVERSE_POCKET_REQUIRED",
    );
  }

  // Checagem ativa de duplicidade ao editar campos que alteram a identidade
  // (data/valor/conta/tipo). Ignora o próprio id e pares já dispensados.
  const existingDate = new Date(existingTx.occurredAt).toISOString().slice(0, 10);
  const nextOccurred = updates.occurredAt ? new Date(updates.occurredAt) : null;
  const nextDate = nextOccurred ? nextOccurred.toISOString().slice(0, 10) : existingDate;
  const duplicateRelevantChange =
    amountChanged ||
    (nextOccurred !== null && nextDate !== existingDate) ||
    (updates.type !== undefined && updates.type !== existingTx.type) ||
    (updates.accountId !== undefined &&
      (updates.accountId ?? null) !== (existingTx.accountId ?? null));
  let duplicateOverrideUsed = false;
  let duplicateDismissedCount = 0;
  if (duplicateRelevantChange) {
    const candidate = {
      ...mergeDuplicateCandidateWithPatch(existingTx, updates),
      id: existingTx.id,
    };
    const duplicateCheck = await findTransactionDuplicateMatches(auth.user.id, candidate, {
      excludeId: existingTx.id,
    });
    if (duplicateCheck && allowDuplicate !== true) {
      await addAuditLog({
        userId: auth.user.id,
        action: "transaction.duplicate_detected",
        ipHash,
        metadata: {
          mode: "update",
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
    if (duplicateCheck && allowDuplicate === true) {
      duplicateOverrideUsed = true;
      if (dismissDuplicatePairs === true) {
        duplicateDismissedCount = await createDuplicateDismissals(
          auth.user.id,
          duplicateCheck.rawMatches.map((match) => ({ a: existingTx.id, b: match.id })),
          "USER_CONFIRMED",
        );
      }
    }
  }

  // Ação manual "Conciliar como pagamento de fatura" (PATCH { type: "TRANSFER" }):
  // vincula automaticamente à fatura compatível quando houver match de data/valor.
  let matchedStatementId: string | null = null;
  if (updates.type === "TRANSFER" && existingTx.type === "EXPENSE" && !existingTx.statementId) {
    const match = await findCardStatementMatchForTransaction(auth.user.id, existingTx);
    if (match) matchedStatementId = match.statementId;
  }

  let outcome: Awaited<ReturnType<typeof updateTransactionAtomic>>;
  try {
    outcome = await updateTransactionAtomic(
      auth.user.id,
      id,
      {
        ...updates,
        ...(resolvedCategoryId !== undefined ? { categoryId: resolvedCategoryId } : {}),
        ...(matchedStatementId ? { statementId: matchedStatementId } : {}),
        ...(updates.type === "TRANSFER"
          ? { isReimbursable: false, reimbursementStatus: "NONE" as const }
          : {}),
      },
      {
        reversePocket: confirmReversePocket === true,
        setManualTypeOverride: typeChanged,
        unlink: requiresUnlink && confirmUnlink === true ? {} : null,
      },
    );
  } catch (error) {
    const code = (error as Error)?.message;
    if (code === "CONFIRM_REVERSE_POCKET_REQUIRED") {
      return apiError(
        "Confirme a reversão do valor no cofre de reembolsos antes de alterar o escopo ou o tipo.",
        409,
        "CONFIRM_REVERSE_POCKET_REQUIRED",
      );
    }
    if (code === "CONFIRM_UNLINK_REQUIRED" && unlinkContext) {
      return apiError(
        "Este lançamento está vinculado a uma conciliação automática. Confirme a desvinculação para alterar o tipo.",
        409,
        "CONFIRM_UNLINK_REQUIRED",
        { unlinkContext },
      );
    }
    throw error;
  }
  const transaction = outcome.transaction;

  let ruleSaved = false;
  if (transaction && (memorizeRule || memorizeScopeRule)) {
    const category = categories.find((c) => c.id === transaction.categoryId);
    const merchantKey = normalizeMerchantKey(transaction.merchant || transaction.description);
    if (category && merchantKey.length >= 2) {
      const reimbursable = memorizeScopeRule
        ? transaction.scope === "PROFESSIONAL"
        : Boolean(transaction.isReimbursable);
      await upsertMerchantRule(
        auth.user.id,
        {
          merchantKey,
          categorySlug: category.slug,
          reimbursable,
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
        mode: "update",
        duplicateOverride: true,
        dismissedCount: duplicateDismissedCount,
      },
    });
  }
  if (duplicateDismissedCount > 0) {
    await addAuditLog({
      userId: auth.user.id,
      action: "transaction.duplicate_dismissed",
      ipHash,
      metadata: { mode: "update", dismissedCount: duplicateDismissedCount },
    });
  }

  if (
    typeChanged ||
    amountChanged ||
    updates.occurredAt !== undefined ||
    outcome.pocketReversed ||
    outcome.pocketCredited
  ) {
    await rebuildMonthlySnapshots(auth.user.id).catch((error) => {
      logFailure("warn", "transactions.snapshots_failed", error);
    });
  }

  const pocketBalance = outcome.pocketBalance ?? (await getRefundPocket(auth.user.id));
  const appliedCategoryId =
    transaction?.categoryId ?? (resolvedCategoryId !== undefined ? resolvedCategoryId : null);
  const appliedCategory = transaction?.category ?? null;
  const unlinkedKinds = requiresUnlink && confirmUnlink === true ? linkKindsBefore : [];

  await addAuditLog({
    userId: auth.user.id,
    action: "transaction.update",
    ipHash,
    metadata: {
      id,
      categoryId: appliedCategoryId,
      categoryAutoMapped,
      scope: transaction?.scope ?? null,
      isReimbursable: transaction?.isReimbursable ?? null,
      reimbursementStatus: transaction?.reimbursementStatus ?? null,
      memorizeRule: Boolean(memorizeRule),
      memorizeScopeRule: Boolean(memorizeScopeRule),
      ruleSaved,
      type: updates.type ?? null,
      appliedType: transaction?.type ?? null,
      typeChanged,
      amountChanged,
      manualTypeOverride: Boolean(transaction?.manualTypeOverride),
      manualAmountOverride: Boolean(transaction?.manualAmountOverride),
      unlinkedKinds,
      unlinkedOppositeTransactionId: outcome.unlinkedOppositeId ?? null,
      pocketReversed: outcome.pocketReversed,
      pocketCredited: outcome.pocketCredited,
      statementId: matchedStatementId,
      ...(duplicateOverrideUsed ? { duplicateOverride: true } : {}),
    },
  });
  revalidateFinancialPaths();

  return json({
    ok: true,
    transaction,
    appliedCategory,
    appliedCategoryId,
    categoryAutoMapped,
    typeChanged,
    amountChanged,
    manualTypeOverride: Boolean(transaction?.manualTypeOverride),
    manualAmountOverride: Boolean(transaction?.manualAmountOverride),
    unlinkedKinds,
    unlinkedOppositeTransactionId: outcome.unlinkedOppositeId ?? null,
    ruleSaved,
    pocketReversed: outcome.pocketReversed,
    pocketCredited: outcome.pocketCredited,
    pocketBalance,
  });
}

export async function DELETE(request: Request, context: { params: Promise<{ id: string }> }) {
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

  const { id } = await context.params;

  // Confirmação aceita via query string (?confirmReversePocket=true) e/ou
  // corpo JSON validado por Zod `.strict()` (clientes HTTP podem omitir body).
  const url = new URL(request.url);
  let confirmReversePocket = url.searchParams.get("confirmReversePocket") === "true";
  let rawBody = "";
  const declaredLength = Number(request.headers.get("content-length") ?? 0);
  if (Number.isFinite(declaredLength) && declaredLength > 16_384) {
    return apiError("Payload excede o limite permitido.", 413, "PAYLOAD_TOO_LARGE");
  }
  try {
    rawBody = await request.text();
  } catch {
    rawBody = "";
  }
  if (new TextEncoder().encode(rawBody).length > 16_384) {
    return apiError("Payload excede o limite permitido.", 413, "PAYLOAD_TOO_LARGE");
  }
  if (rawBody.trim().length > 0) {
    let parsedBody: unknown;
    try {
      parsedBody = JSON.parse(rawBody);
    } catch {
      return apiError("Corpo da requisição inválido.", 400);
    }
    const parsedDelete = deleteTransactionSchema.safeParse(parsedBody);
    if (!parsedDelete.success) {
      return apiError(firstError(parsedDelete.error), 422, "VALIDATION_ERROR");
    }
    if (typeof parsedDelete.data.confirmReversePocket === "boolean") {
      confirmReversePocket = parsedDelete.data.confirmReversePocket;
    }
  }

  const existing = await getTransactionById(auth.user.id, id);
  if (!existing) {
    return apiError("Lançamento não encontrado.", 404, "NOT_FOUND");
  }

  const result = await deleteTransactionWithPocket(auth.user.id, id, {
    confirmReversePocket,
  });
  if (!result.ok) {
    if (result.code === "CONFIRM_REVERSE_POCKET_REQUIRED") {
      return apiError(
        "Confirme a reversão do valor no cofre de reembolsos antes de excluir.",
        409,
        "CONFIRM_REVERSE_POCKET_REQUIRED",
      );
    }
    return apiError("Lançamento não encontrado.", 404, "NOT_FOUND");
  }

  await addAuditLog({
    userId: auth.user.id,
    action: "transaction.delete",
    ipHash: clientIpHash(request),
    metadata: { id, pocketReversed: result.reversedPocketAmount > 0 },
  });
  revalidateFinancialPaths();

  return json({
    ok: true,
    reversedPocketAmount: result.reversedPocketAmount,
    pocketBalance: result.pocketBalance,
  });
}
