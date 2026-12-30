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
import {
  categorize,
  detectCity,
  inferScopeWithReason,
  normalizeMerchantKey,
} from "@/lib/categorizer";
import { inferPaymentMethod } from "@/lib/finance/payment-method";
import { resolveScopeFields } from "@/lib/finance/scope";
import { detectReconciliation } from "@/lib/import/reconcile";
import { computeCreditCardReconciliation } from "@/lib/import/credit-card-reconciliation";
import { sanitizeDescription } from "@/lib/sanitizer";
import { AccountPepperUnavailableError } from "@/lib/accounts/privacy";
import {
  extractRubricCode,
  transactionCleanFingerprint,
  type ImportDiffItem,
  type ImportResolutionAction,
} from "@/lib/import/diff";
import { defaultResolutionForDiffItem } from "@/lib/import/diff-resolution";
import { buildStoredImportMetadata, sanitizeLegacyImportMetadata } from "@/lib/import/metadata";
import { getServerLocale } from "@/lib/i18n/server";
import {
  addAuditLog,
  buildImportDiffPreview,
  createDebt,
  createImportBatch,
  createTransaction,
  getCategories,
  getDebts,
  getMerchantRules,
  getPayslips,
  importPayslip,
  reconcileCrossAccountTransfers,
  reconcileExistingUserDuplicates,
  reconcilePayslipBankTransactions,
  replaceImportedTransaction,
  resolveImportAccount,
  syncEntitiesFromImport,
  updateDebt,
  upsertMerchantRule,
  type ImportSyncResult,
  type PayslipImportResult,
  type ResolvedImportAccount,
} from "@/lib/repository";
import {
  MAX_IMPORT_BYTES,
  MAX_IMPORT_ROWS,
  firstError,
  importBatchSchema,
} from "@/lib/validators";
import { rebuildMonthlySnapshots } from "@/lib/monthly-snapshots";
import { revalidateFinancialPaths } from "@/lib/revalidate";
import type {
  DocumentMetadata,
  PayslipMetadata,
  PayslipRubricItem,
} from "@/lib/import/types";
import type {
  Category,
  PayslipItem,
  SanitizedRow,
  TransactionScope,
  TransactionType,
} from "@/lib/types";

export const dynamic = "force-dynamic";

type RouteResolution = {
  rowIndex: number;
  action: ImportResolutionAction;
  existingTransactionId?: string;
  expectedUpdatedAt?: string;
  overwriteManualFields?: boolean;
};

function sameVersionTimestamp(expected?: string | null, current?: string | null): boolean {
  if (!expected) return true;
  if (!current) return false;
  const expectedMs = Date.parse(expected);
  const currentMs = Date.parse(current);
  if (Number.isFinite(expectedMs) && Number.isFinite(currentMs)) {
    return expectedMs === currentMs;
  }
  return expected === current;
}

export async function POST(request: Request) {
  const guard = await guardRequest(request);
  if (guard) return guard;

  const auth = await requireApiUser();
  if (auth.response) return auth.response;

  const limit = await rateLimit(`import:${auth.user.id}`, 10, 5 * 60 * 1000);
  if (!limit.success) {
    return rateLimitError(
      limit,
      `Limite de importações atingido. Aguarde ${formatRetryAfterPtBr(limit.retryAfterSeconds)}.`,
      "RATE_LIMITED",
    );
  }

  const bodyResult = await readJsonLimited<Record<string, unknown>>(request, MAX_IMPORT_BYTES);
  if (!bodyResult.ok) {
    return apiError(bodyResult.message, bodyResult.status, bodyResult.code);
  }
  const body = bodyResult.data;

  // Limite de linhas antes do Zod para responder 400 PAYLOAD_TOO_LARGE de
  // forma consistente (o schema também impõe .max(5000)).
  if (
    body &&
    typeof body === "object" &&
    Array.isArray((body as { rows?: unknown }).rows) &&
    ((body as { rows: unknown[] }).rows.length > MAX_IMPORT_ROWS)
  ) {
    return apiError(
      `Limite de ${MAX_IMPORT_ROWS} linhas por importação excedido.`,
      400,
      "PAYLOAD_TOO_LARGE",
    );
  }

  // `.strict()` garante que campos desconhecidos (arquivo, CPF, conta etc.)
  // sejam rejeitados em vez de silenciosamente persistidos.
  const parsed = importBatchSchema.safeParse(body);
  if (!parsed.success) return apiError(firstError(parsed.error), 422, "VALIDATION_ERROR");
  const safeMetadata = parsed.data.metadata
    ? (sanitizeLegacyImportMetadata(
        parsed.data.metadata as Record<string, unknown>,
      ) as DocumentMetadata)
    : undefined;

  // Resolução anônima da conta alvo (BANK_STATEMENT): o token efêmero
  // `accountMatchKey` é usado apenas para o HMAC-SHA256 com pepper e descartado.
  let resolvedAccount: ResolvedImportAccount | null = null;
  try {
    resolvedAccount = await resolveImportAccount(auth.user.id, {
      documentType: parsed.data.documentType ?? null,
      metadata: safeMetadata ?? null,
      targetAccount: parsed.data.targetAccount ?? null,
      accountMatchKey: parsed.data.accountMatchKey ?? null,
    });
  } catch (error) {
    if (error instanceof AccountPepperUnavailableError) {
      logFailure("error", "import.account_pepper_unavailable", new Error("unavailable"));
      return apiError(
        "Serviço de importação temporariamente indisponível. Tente novamente em instantes.",
        503,
        "ACCOUNT_PEPPER_UNAVAILABLE",
      );
    }
    const code = (error as Error & { code?: string })?.code;
    if (code === "ACCOUNT_NOT_FOUND") {
      return apiError("Conta selecionada não encontrada.", 422, "ACCOUNT_NOT_FOUND");
    }
    if (code === "ACCOUNT_INACTIVE") {
      return apiError(
        "A conta selecionada está arquivada. Reative a conta antes de importar.",
        422,
        "ACCOUNT_INACTIVE",
      );
    }
    throw error;
  }
  const targetAccountId = resolvedAccount?.id ?? null;
  const documentType = parsed.data.documentType ?? null;
  const contentHash = parsed.data.contentHash ?? null;
  const replaceMetadataRequested = parsed.data.replaceDocumentMetadata !== false;
  const confirmReversePocket = parsed.data.confirmReversePocket === true;
  const allowDuplicate = parsed.data.allowDuplicate === true;

  // Snapshot de diff recalculado no servidor (nunca confia em preview do cliente).
  const preview = await buildImportDiffPreview(auth.user.id, {
    documentType,
    metadata: safeMetadata ?? null,
    contracts: (parsed.data.contracts ?? []).map((contract) => ({
      mode: contract.mode,
      debtId: contract.debtId,
    })),
    rows: parsed.data.rows.map((row) => ({
      date: row.date,
      description: row.description,
      amount: row.amount,
      type: row.type,
      manualAmountOverride: row.manualAmountOverride === true,
      manualTypeOverride: row.manualTypeOverride === true,
      installmentCurrent: row.installmentCurrent ?? null,
      installmentTotal: row.installmentTotal ?? null,
      paymentMethod: row.paymentMethod ?? null,
    })),
    contentHash,
    targetAccountId,
    targetAccountIsNew: parsed.data.targetAccount?.mode === "NEW",
  });
  const previewItemByRow = new Map<number, ImportDiffItem>(
    preview.items.map((item) => [item.rowIndex, item]),
  );

  const resolutionByRow = new Map<number, RouteResolution>();
  for (const resolution of parsed.data.resolutions ?? []) {
    if (resolutionByRow.has(resolution.rowIndex)) {
      return apiError(
        "Resolução duplicada para a mesma linha.",
        422,
        "VALIDATION_ERROR",
      );
    }
    if (resolution.rowIndex >= parsed.data.rows.length) {
      return apiError(
        "Resolução referencia uma linha inexistente.",
        422,
        "VALIDATION_ERROR",
      );
    }
    resolutionByRow.set(resolution.rowIndex, resolution);
  }

  // Pré-validação anti-TOCTOU / anti-IDOR / cofre antes de qualquer mutação.
  let pocketConfirmationRequired = false;
  let pocketImpactForConflict: ImportDiffItem["refundPocketImpact"] = null;
  for (const resolution of resolutionByRow.values()) {
    const item = previewItemByRow.get(resolution.rowIndex);
    if (!item) {
      if (resolution.action !== "KEEP_EXISTING") {
        return apiError(
          "A linha selecionada não possui correspondência válida no documento.",
          409,
          "IMPORT_CONFLICT",
          { reason: "ROW_NOT_CORRELATED" },
        );
      }
      continue;
    }
    if (item.provisionalBlocked && resolution.action !== "KEEP_EXISTING") {
      return apiError(
        "Um holerite provisório não pode sobrescrever um demonstrativo definitivo da mesma competência.",
        409,
        "PROVISIONAL_BLOCKED",
      );
    }
    if (
      item.status === "NEW" &&
      item.isDuplicateSuspect === true &&
      resolution.action === "REPLACE"
    ) {
      return apiError(
        "A linha suspeita de duplicidade não possui correspondência existente para substituição.",
        409,
        "IMPORT_CONFLICT",
        { reason: "ROW_NOT_CORRELATED" },
      );
    }
    if (resolution.action === "REPLACE" && item.status === "DIFF_FOUND") {
      if (
        resolution.existingTransactionId &&
        resolution.existingTransactionId !== item.existingTransactionId
      ) {
        return apiError(
          "O lançamento selecionado não corresponde ao conflito atual.",
          409,
          "IMPORT_CONFLICT",
          { reason: "EXISTING_TRANSACTION_MISMATCH" },
        );
      }
      if (
        resolution.expectedUpdatedAt &&
        !sameVersionTimestamp(resolution.expectedUpdatedAt, item.expectedUpdatedAt)
      ) {
        return apiError(
          "O lançamento foi alterado por outra aba ou sessão. Recarregue a comparação e tente novamente.",
          409,
          "IMPORT_CONFLICT",
          { reason: "EXPECTED_UPDATED_AT_MISMATCH" },
        );
      }
      if (item.affectsRefundPocket) {
        pocketConfirmationRequired = true;
        pocketImpactForConflict = item.refundPocketImpact ?? null;
      }
    }
  }
  if (pocketConfirmationRequired && !confirmReversePocket) {
    return apiError(
      "Esta substituição altera uma despesa profissional já recebida e exige confirmação explícita do ajuste no cofre blindado.",
      409,
      "CONFIRM_REVERSE_POCKET_REQUIRED",
      pocketImpactForConflict
        ? {
            previousAmount: pocketImpactForConflict.previousAmount,
            newAmount: pocketImpactForConflict.newAmount,
            delta: pocketImpactForConflict.delta,
            currentPocketBalance: pocketImpactForConflict.currentPocketBalance,
            projectedPocketBalance: pocketImpactForConflict.projectedPocketBalance,
          }
        : undefined,
    );
  }

  const [categories, rules, debts] = await Promise.all([
    getCategories(auth.user.id),
    getMerchantRules(auth.user.id),
    getDebts(auth.user.id),
  ]);

  const bySlug = new Map(categories.map((c) => [c.slug, c]));

  let imported = 0;
  let incomeImported = 0;
  let expenseImported = 0;
  let skipped = 0;
  let reconciled = 0;
  let contractsSaved = 0;
  let createdCount = 0;
  let replacedCount = 0;
  let keptCount = 0;
  let skippedIdenticalCount = 0;
  let skippedDuplicateCount = 0;
  let duplicateOverrideCount = 0;
  let personalCount = 0;
  let professionalCount = 0;
  let personalExpenseTotal = 0;
  let professionalExpenseTotal = 0;
  let professionalIncomeTotal = 0;
  const learned = new Map<string, { slug: string; reimbursable: boolean }>();
  const errors: string[] = [];

  const accumulateScopeTotals = (
    txType: TransactionType,
    txAmount: number,
    txScope: TransactionScope | undefined,
  ) => {
    if (txType === "TRANSFER") return;
    if (txScope === "PROFESSIONAL") {
      professionalCount += 1;
      if (txType === "EXPENSE") professionalExpenseTotal += txAmount;
      else if (txType === "INCOME") professionalIncomeTotal += txAmount;
    } else {
      personalCount += 1;
      if (txType === "EXPENSE") personalExpenseTotal += txAmount;
    }
  };

  // Holerite estruturado: rubricas, bases, FGTS, consignados e competência x
  // data de caixa são persistidos em Payslip/PayslipItem/PayslipLoan. O diff
  // preserva a regra definitivo > provisório e respeita resoluções por rubrica.
  const rawPayslip = safeMetadata?.payslip;
  const structuredPayslip = Boolean(
    documentType === "PAYSLIP" &&
      rawPayslip &&
      Array.isArray(rawPayslip.items) &&
      rawPayslip.items.length > 0 &&
      rawPayslip.payDate,
  );

  let payslipResult: PayslipImportResult | null = null;
  let payslipBlockedDoc = false;
  if (structuredPayslip && rawPayslip) {
    const originalPayslipItems = rawPayslip.items ?? [];
    const rawKind = rawPayslip.kind === "VACATION" ? "VACATION" : "MONTHLY";
    const rawPayDate =
      rawPayslip.payDate && /^\d{4}-\d{2}-\d{2}$/.test(rawPayslip.payDate)
        ? rawPayslip.payDate
        : new Date().toISOString().slice(0, 10);
    const rawReferenceMonth =
      rawPayslip.referenceMonth && /^\d{4}-\d{2}$/.test(rawPayslip.referenceMonth)
        ? rawPayslip.referenceMonth
        : rawPayDate.slice(0, 7);
    const payslipList = await getPayslips(auth.user.id, 240);
    const existingPayslip =
      payslipList.find(
        (payslip) =>
          payslip.referenceMonth === rawReferenceMonth && payslip.kind === rawKind,
      ) ?? null;
    const newIsProvisional = Boolean(rawPayslip.isProvisional);
    payslipBlockedDoc = Boolean(
      existingPayslip && !existingPayslip.isProvisional && newIsProvisional,
    );
    // Definitivo sobre provisório da mesma competência: o definitivo substitui
    // o provisório por padrão (regra legada "definitivo > provisório"), salvo
    // resolução explícita em contrário.
    const payslipUpgrade = Boolean(existingPayslip?.isProvisional && !newIsProvisional);

    const previewQueues = new Map<string, ImportDiffItem[]>();
    for (const item of preview.items) {
      const code = extractRubricCode(item.after.description) ?? "";
      const queue = previewQueues.get(code) ?? [];
      queue.push(item);
      previewQueues.set(code, queue);
    }
    const counts = { created: 0, replaced: 0, kept: 0, unchanged: 0 };
    for (const item of preview.items) {
      if (payslipBlockedDoc) {
        if (item.status === "UNCHANGED") counts.unchanged += 1;
        else if (item.status === "DIFF_FOUND") counts.kept += 1;
        continue;
      }
      if (item.status === "UNCHANGED") counts.unchanged += 1;
      else if (item.status === "NEW") counts.created += 1;
      else {
        const action =
          resolutionByRow.get(item.rowIndex)?.action ??
          defaultResolutionForDiffItem(item, { provisionalUpgrade: payslipUpgrade });
        if (action === "REPLACE") counts.replaced += 1;
        else if (action === "CREATE_NEW") counts.created += 1;
        else counts.kept += 1;
      }
    }

    const existingItemsByCode = new Map<string, PayslipItem>();
    if (existingPayslip) {
      for (const oldItem of existingPayslip.items) {
        if (!existingItemsByCode.has(oldItem.code)) {
          existingItemsByCode.set(oldItem.code, oldItem);
        }
      }
    }
    let effectiveItems: PayslipRubricItem[] = originalPayslipItems.map((item) => ({
      code: item.code,
      description: item.description,
      amount: item.amount,
      quantity: item.quantity ?? null,
      kind: item.kind,
    }));
    if (existingPayslip && !payslipBlockedDoc) {
      const nextItems: PayslipRubricItem[] = [];
      for (const item of originalPayslipItems) {
        const queue = previewQueues.get(item.code);
        const itemPreview = queue?.shift();
        if (item.kind === "INFO" || !itemPreview) {
          nextItems.push({
            code: item.code,
            description: item.description,
            amount: item.amount,
            quantity: item.quantity ?? null,
            kind: item.kind,
          });
          continue;
        }
        const action =
          resolutionByRow.get(itemPreview.rowIndex)?.action ??
          defaultResolutionForDiffItem(itemPreview, { provisionalUpgrade: payslipUpgrade });
        const old = existingItemsByCode.get(item.code);
        if (itemPreview.status === "DIFF_FOUND") {
          if (action === "KEEP_EXISTING" && old) {
            nextItems.push({
              code: old.code,
              description: old.description,
              amount: old.amount,
              quantity: old.quantity ?? null,
              kind: old.kind,
            });
            continue;
          }
          if (action === "CREATE_NEW") {
            if (old) {
              nextItems.push({
                code: old.code,
                description: old.description,
                amount: old.amount,
                quantity: old.quantity ?? null,
                kind: old.kind,
              });
            }
            nextItems.push({
              code: item.code,
              description: item.description,
              amount: item.amount,
              quantity: item.quantity ?? null,
              kind: item.kind,
            });
            continue;
          }
          nextItems.push({
            code: item.code,
            description: item.description,
            amount: item.amount,
            quantity: item.quantity ?? null,
            kind: item.kind,
          });
          continue;
        }
        nextItems.push({
          code: item.code,
          description: item.description,
          amount: item.amount,
          quantity: item.quantity ?? null,
          kind: item.kind,
        });
      }
      effectiveItems = nextItems;
    }

    const hasPayslipMutations = counts.replaced > 0 || counts.created > 0;
    const metadataNeedsPayslipWrite = replaceMetadataRequested && preview.hasMetadataDiff;
    const shouldImportPayslip = Boolean(
      payslipBlockedDoc ||
        !existingPayslip ||
        payslipUpgrade ||
        hasPayslipMutations ||
        metadataNeedsPayslipWrite,
    );

    if (shouldImportPayslip) {
      const effectiveRawPayslip =
        existingPayslip && !payslipBlockedDoc
          ? { ...rawPayslip, items: effectiveItems }
          : rawPayslip;
      // Em reimportação de holerite já existente, o usuário pode substituir
      // rubricas mantendo os metadados atuais (`replaceDocumentMetadata:false`):
      // nesse caso totais, bases, FGTS e consignados salvos são preservados
      // (a promoção provisório → definitivo sempre aplica o documento novo).
      const keepSavedHeader = Boolean(
        existingPayslip && !payslipBlockedDoc && !payslipUpgrade && !replaceMetadataRequested,
      );
      const savedHeader = keepSavedHeader ? existingPayslip : null;
      const payslipInput: PayslipMetadata = {
        baseSalary: effectiveRawPayslip.baseSalary ?? null,
        advance: effectiveRawPayslip.advance ?? null,
        inss: effectiveRawPayslip.inss ?? null,
        irrf: effectiveRawPayslip.irrf ?? null,
        payrollLoans: effectiveRawPayslip.payrollLoans ?? null,
        netRealIncome: effectiveRawPayslip.netRealIncome ?? null,
        referenceMonth: effectiveRawPayslip.referenceMonth ?? null,
        referenceLabel: effectiveRawPayslip.referenceLabel ?? null,
        payDate: effectiveRawPayslip.payDate ?? null,
        kind: effectiveRawPayslip.kind,
        isProvisional: effectiveRawPayslip.isProvisional ?? false,
        grossTotal: savedHeader ? savedHeader.grossTotal : effectiveRawPayslip.grossTotal ?? null,
        deductionsTotal: savedHeader
          ? savedHeader.deductionsTotal
          : effectiveRawPayslip.deductionsTotal ?? null,
        netTotal: savedHeader ? savedHeader.netTotal : effectiveRawPayslip.netTotal ?? null,
        fgtsMonth: savedHeader ? savedHeader.fgtsMonth : effectiveRawPayslip.fgtsMonth ?? null,
        fgts13: savedHeader ? savedHeader.fgts13 : effectiveRawPayslip.fgts13 ?? null,
        fgtsBase: savedHeader ? savedHeader.fgtsBase : effectiveRawPayslip.fgtsBase ?? null,
        fgts13Base: savedHeader ? savedHeader.fgts13Base : effectiveRawPayslip.fgts13Base ?? null,
        inssBase: savedHeader ? savedHeader.inssBase : effectiveRawPayslip.inssBase ?? null,
        irBase: savedHeader ? savedHeader.irBase : effectiveRawPayslip.irBase ?? null,
        inssTotal: savedHeader ? savedHeader.inssTotal : effectiveRawPayslip.inssTotal ?? null,
        irrfTotal: savedHeader ? savedHeader.irrfTotal : effectiveRawPayslip.irrfTotal ?? null,
        consignadoTotal: savedHeader
          ? savedHeader.consignadoTotal
          : effectiveRawPayslip.consignadoTotal ?? null,
        items: (effectiveRawPayslip.items ?? []).map((item) => ({
          code: item.code,
          description: item.description,
          amount: item.amount,
          quantity: item.quantity ?? null,
          kind: item.kind,
        })),
        loans: (savedHeader ? savedHeader.loans : effectiveRawPayslip.loans ?? []).map((loan) => ({
          bank: loan.bank,
          contractRef: loan.contractRef,
          totalAmount: loan.totalAmount,
          discountedAmount: loan.discountedAmount,
          outstandingReported: loan.outstandingReported,
        })),
      };
      payslipResult = await importPayslip(auth.user.id, {
        metadata: payslipInput,
        source: parsed.data.source,
      });
      if (!existingPayslip) {
        counts.created = payslipResult.imported;
      } else if (payslipUpgrade && !payslipBlockedDoc) {
        counts.replaced = payslipResult.imported;
        counts.unchanged = 0;
        counts.kept = 0;
      }
      createdCount = payslipBlockedDoc ? 0 : counts.created;
      replacedCount = payslipBlockedDoc ? 0 : counts.replaced;
      keptCount = counts.kept;
      skippedIdenticalCount = counts.unchanged;
      imported = createdCount + replacedCount;
      incomeImported = payslipResult.incomeImported ?? 0;
      expenseImported = payslipResult.expenseImported ?? 0;
      skipped = skippedIdenticalCount + keptCount;
    } else {
      createdCount = counts.created;
      replacedCount = counts.replaced;
      keptCount = counts.kept;
      skippedIdenticalCount = counts.unchanged;
      imported = 0;
      skipped = skippedIdenticalCount + keptCount;
    }
  }

  // Contratos importados (financiamento/empréstimo) confirmados na revisão.
  const contractInputs = parsed.data.contracts ?? [];
  const debtIds = new Set(debts.map((debt) => debt.id));
  if (
    contractInputs.some(
      (contract) => contract.mode === "UPDATE" && !debtIds.has(contract.debtId!),
    )
  ) {
    return apiError(
      "O contrato selecionado para atualização não pertence à sua conta.",
      422,
      "VALIDATION_ERROR",
    );
  }

  for (const contract of contractInputs) {
    try {
      const payload = {
        name: contract.name,
        kind: contract.kind,
        outstandingBalance: contract.outstandingBalance,
        payoffBalance: contract.payoffBalance ?? null,
        onTimeBalance: contract.onTimeBalance ?? null,
        installmentAmount: contract.installmentAmount ?? null,
        monthlyRate: contract.monthlyRate,
        totalInstallments: contract.totalInstallments ?? null,
        paidInstallments: contract.paidInstallments ?? 0,
        creditLimit: contract.creditLimit ?? null,
        amortizationSystem: contract.amortizationSystem ?? null,
        cetMonthly: contract.cetMonthly ?? null,
        cetAnnual: contract.cetAnnual ?? null,
        externalRef: contract.externalRef ?? null,
      };
      if (contract.mode === "UPDATE") {
        const updated = await updateDebt(auth.user.id, contract.debtId!, payload);
        if (updated) contractsSaved += 1;
      } else {
        await createDebt(auth.user.id, payload);
        contractsSaved += 1;
      }
    } catch (error) {
      errors.push("Falha ao salvar contrato importado.");
      logFailure("error", "import.contract_save_failed", error);
    }
  }

  const rowsToProcess = structuredPayslip ? [] : parsed.data.rows;
  for (const [index, row] of rowsToProcess.entries()) {
    const sanitized = sanitizeDescription(row.description, { transactionContext: true });
    if (!sanitized.text) {
      skipped += 1;
      errors.push(`Linha ${index + 1}: descrição vazia após sanitização.`);
      continue;
    }

    const previewItem = previewItemByRow.get(index) ?? null;
    if (previewItem?.status === "UNCHANGED") {
      skippedIdenticalCount += 1;
      skipped += 1;
      continue;
    }
    const resolution = resolutionByRow.get(index);
    const action: ImportResolutionAction = resolution?.action ?? "KEEP_EXISTING";
    if (previewItem?.status === "DIFF_FOUND" && action === "KEEP_EXISTING") {
      keptCount += 1;
      skipped += 1;
      continue;
    }

    // Duplicidade suspeita por data + valor + instituição (inclusive intra-lote
    // ou legado sem conta): NUNCA inserir silenciosamente. O padrão seguro é
    // SKIP_DUPLICATE; exige CREATE_NEW na linha ou allowDuplicate explícito.
    const duplicateSuspect = previewItem?.status === "NEW" && previewItem.isDuplicateSuspect === true;
    if (duplicateSuspect) {
      const explicitlyAllowed = action === "CREATE_NEW" || allowDuplicate;
      if (!explicitlyAllowed) {
        skippedDuplicateCount += 1;
        skipped += 1;
        continue;
      }
    }

    // Reconciliação cruzada: pagamento de fatura/parcela já cadastrada vira
    // TRANSFER para não duplicar despesa no fluxo de caixa. Quando o usuário
    // alterou o tipo manualmente na pré-visualização, nenhuma regra automática
    // (dívida, holerite, fatura ou transferência entre contas) sobrescreve a
    // escolha explícita.
    const manualTypeOverride = row.manualTypeOverride === true;
    const manualAmountOverride = row.manualAmountOverride === true;
    const reconciliation = manualTypeOverride
      ? null
      : row.reconciliationKind
        ? { kind: row.reconciliationKind, label: "Lançamento conciliado com dívida cadastrada" }
        : detectReconciliation({ description: sanitized.text, amount: row.amount }, debts);

    let type: TransactionType = row.type ?? "EXPENSE";
    if (!manualTypeOverride && reconciliation) {
      type = "TRANSFER";
    }

    const categorization = categorize({
      description: sanitized.text,
      amount: row.amount,
      merchantRules: rules,
      categories,
      type: type === "INCOME" ? "INCOME" : "EXPENSE",
    });

    // Isolamento contábil: Receitas usam apenas categorias INCOME (fallback
    // Outras Receitas); Despesas usam apenas categorias de saída (fallback Outros).
    const requested = row.categorySlug ? bySlug.get(row.categorySlug) : undefined;
    const categorized = bySlug.get(categorization.categorySlug);
    const isIncomeKind = (item: Category | undefined | null) => item?.kind === "INCOME";
    const isExpenseKind = (item: Category | undefined | null) =>
      Boolean(item) && item?.kind !== "INCOME";
    let category: Category | null = null;
    if (type === "INCOME") {
      category =
        (requested && isIncomeKind(requested) ? requested : null) ??
        (categorized && isIncomeKind(categorized) ? categorized : null) ??
        bySlug.get("outras-receitas") ??
        bySlug.get("salario") ??
        categories.find((item) => item.kind === "INCOME") ??
        null;
    } else if (type === "EXPENSE" || type === "REFUND") {
      category =
        (requested && isExpenseKind(requested) ? requested : null) ??
        (categorized && isExpenseKind(categorized) ? categorized : null) ??
        bySlug.get("outros") ??
        bySlug.get("compras-outros") ??
        categories.find((item) => item.kind !== "INCOME") ??
        null;
    }
    const chosenSlug = category?.slug ?? categorization.categorySlug;

    const occurredAt = new Date(`${row.date}T12:00:00.000Z`).toISOString();
    const cleanFingerprint = transactionCleanFingerprint({
      date: row.date,
      amount: row.amount,
      description: sanitized.text,
    });

    const inferredPaymentMethod =
      documentType === "PAYSLIP"
        ? "PAYROLL"
        : documentType === "CREDIT_CARD"
          ? "CREDIT_CARD"
          : row.paymentMethod ??
            inferPaymentMethod({ documentType, description: sanitized.text });

    // Escopo aplicado no servidor: `scope` explícito da linha > `isReimbursable`
    // legado (apenas EXPENSE) > inferência unificada (MerchantRule > viagem/
    // mobilidade > crédito corporativo > pessoal). TRANSFER é sempre neutro.
    const merchantKey = normalizeMerchantKey(sanitized.text);
    const compatibleRules = rules.filter((rule) => {
      const ruleCategory = bySlug.get(rule.categorySlug);
      if (!ruleCategory) return false;
      return type === "INCOME"
        ? ruleCategory.kind === "INCOME"
        : ruleCategory.kind !== "INCOME";
    });
    const scopeInference = inferScopeWithReason({
      type,
      description: sanitized.text,
      merchant: merchantKey,
      categorySlug: chosenSlug,
      paymentMethod: inferredPaymentMethod,
      merchantRules: compatibleRules,
    });
    const explicitScope: TransactionScope | null =
      row.scope ??
      (type === "EXPENSE" && typeof row.isReimbursable === "boolean"
        ? row.isReimbursable
          ? "PROFESSIONAL"
          : "PERSONAL"
        : null);
    const scopeFields = resolveScopeFields({
      type,
      scope: explicitScope ?? scopeInference.scope,
      existingType: type,
    });

    if (previewItem?.status === "DIFF_FOUND" && action === "REPLACE") {
      if (!previewItem.existingTransactionId) {
        return apiError(
          "O lançamento selecionado não possui correspondência existente para substituição.",
          409,
          "IMPORT_CONFLICT",
          { reason: "EXISTING_TRANSACTION_MISSING" },
        );
      }
      const replacement = await replaceImportedTransaction(auth.user.id, {
        transactionId: previewItem.existingTransactionId,
        expectedUpdatedAt:
          resolution?.expectedUpdatedAt ?? previewItem.expectedUpdatedAt ?? null,
        occurredAt,
        amount: row.amount,
        description: sanitized.text,
        type,
        installmentCurrent: row.installmentCurrent ?? null,
        installmentTotal: row.installmentTotal ?? null,
        paymentMethod: inferredPaymentMethod,
        cleanFingerprint,
        overwriteManualFields: resolution?.overwriteManualFields === true,
        manualAmountOverride,
        manualTypeOverride,
        curation: {
          categoryId: category?.id ?? null,
          merchant: merchantKey || null,
          scope: scopeFields.scope,
          isReimbursable: scopeFields.isReimbursable,
        },
        confirmReversePocket,
      });
      if (!replacement.ok) {
        if (replacement.code === "CONFIRM_REVERSE_POCKET_REQUIRED") {
          return apiError(
            "Esta substituição altera uma despesa profissional já recebida e exige confirmação explícita do ajuste no cofre blindado.",
            409,
            "CONFIRM_REVERSE_POCKET_REQUIRED",
            replacement.refundPocketImpact
              ? {
                  previousAmount: replacement.refundPocketImpact.previousAmount,
                  newAmount: replacement.refundPocketImpact.newAmount,
                  delta: replacement.refundPocketImpact.delta,
                  currentPocketBalance: replacement.refundPocketImpact.currentPocketBalance,
                  projectedPocketBalance: replacement.refundPocketImpact.projectedPocketBalance,
                }
              : undefined,
          );
        }
        if (replacement.code === "EXPECTED_UPDATED_AT_MISMATCH") {
          return apiError(
            "O lançamento foi alterado por outra aba ou sessão. Recarregue a comparação e tente novamente.",
            409,
            "IMPORT_CONFLICT",
            { reason: "EXPECTED_UPDATED_AT_MISMATCH" },
          );
        }
        return apiError(
          "O lançamento selecionado não foi encontrado.",
          409,
          "IMPORT_CONFLICT",
          { reason: "NOT_FOUND" },
        );
      }
      const replacedTx = replacement.transaction;
      replacedCount += 1;
      imported += 1;
      if (replacedTx.type === "INCOME") incomeImported += 1;
      else if (replacedTx.type === "EXPENSE") expenseImported += 1;
      accumulateScopeTotals(
        replacedTx.type,
        replacedTx.amount,
        replacedTx.scope ?? scopeFields.scope,
      );
      continue;
    }

    try {
      await createTransaction(auth.user.id, {
        type,
        description: sanitized.text,
        merchant: merchantKey || null,
        amount: row.amount,
        occurredAt,
        categoryId: category?.id ?? null,
        scope: scopeFields.scope,
        isReimbursable: scopeFields.isReimbursable,
        reimbursementStatus: scopeFields.reimbursementStatus,
        installmentCurrent: row.installmentCurrent ?? null,
        installmentTotal: row.installmentTotal ?? null,
        source: row.source,
        paymentMethod: inferredPaymentMethod,
        accountId: targetAccountId,
        city: detectCity(sanitized.text),
        notes: reconciliation ? reconciliation.label : null,
        manualAmountOverride,
        manualTypeOverride,
      });
      if (reconciliation) reconciled += 1;
      createdCount += 1;
      imported += 1;
      if (duplicateSuspect) duplicateOverrideCount += 1;
      if (type === "INCOME") incomeImported += 1;
      else if (type === "EXPENSE") expenseImported += 1;

      // Contadores agregados (sem texto livre/PII): apenas escopo e totais.
      accumulateScopeTotals(type, row.amount, scopeFields.scope);

      if (
        type === "EXPENSE" &&
        merchantKey &&
        merchantKey.length >= 3 &&
        categorization.matchedBy !== "fallback" &&
        category
      ) {
        learned.set(merchantKey, {
          slug: chosenSlug,
          reimbursable: scopeFields.scope === "PROFESSIONAL",
        });
      }
    } catch (error) {
      skipped += 1;
      errors.push(`Linha ${index + 1}: falha ao gravar.`);
      logFailure("error", "import.row_save_failed", error, { rowIndex: index });
    }
  }

  const scopeSummary = {
    personalCount,
    professionalCount,
    personalExpenseTotal: Number(personalExpenseTotal.toFixed(2)),
    professionalExpenseTotal: Number(professionalExpenseTotal.toFixed(2)),
    professionalIncomeTotal: Number(professionalIncomeTotal.toFixed(2)),
  };

  for (const [key, rule] of learned) {
    await upsertMerchantRule(
      auth.user.id,
      {
        merchantKey: key,
        categorySlug: rule.slug,
        reimbursable: rule.reimbursable,
      },
      { ipHash: clientIpHash(request) },
    );
  }

  const payslipKeptDefinitive = Boolean(payslipResult?.keptDefinitive);
  const metadataAllowed =
    replaceMetadataRequested &&
    !payslipBlockedDoc &&
    !(payslipKeptDefinitive && structuredPayslip);
  const shouldSyncMetadata =
    metadataAllowed && preview.documentStatus !== "IDENTICAL_DOCUMENT";
  const metadataReplaced = Boolean(
    shouldSyncMetadata && preview.hasMetadataDiff && parsed.data.replaceDocumentMetadata !== false,
  );

  // Sincroniza conta, dívidas e recorrências a partir dos metadados do
  // documento (saldo do extrato, fatura do cartão, financiamento, consignado).
  // Se o usuário recusou atualizar metadados no diff, apenas os lançamentos e
  // reconciliações são processados.
  const syncBase = await syncEntitiesFromImport(auth.user.id, {
    documentType,
    metadata: safeMetadata ?? null,
    rows: structuredPayslip
      ? []
      : parsed.data.rows.map((row) => ({
          description: row.description,
          amount: row.amount,
          type: row.type,
          date: row.date,
        })),
    skipFinancingDebt: contractInputs.length > 0,
    accountId: targetAccountId,
    updateMetadata: shouldSyncMetadata,
  });

  // Saneamento retroativo idempotente de pagamentos de fatura duplicados
  // (também cobre importações anteriores ao deploy desta reconciliação).
  let cardDuplicatesReconciled = 0;
  try {
    cardDuplicatesReconciled = await reconcileExistingUserDuplicates(auth.user.id);
  } catch (error) {
    logFailure("warn", "import.card_reconcile_failed", error);
  }

  // Reconciliação Holerite ↔ Extrato: TEDs salariais (adiantamento, líquido e
  // 1ª parcela do 13º) viram TRANSFER para não duplicar receitas.
  let bankReconciled = 0;
  if (
    !payslipKeptDefinitive &&
    (documentType === "PAYSLIP" || documentType === "BANK_STATEMENT" || documentType === null)
  ) {
    try {
      bankReconciled = await reconcilePayslipBankTransactions(auth.user.id);
    } catch (error) {
      logFailure("warn", "import.payslip_reconcile_failed", error);
    }
  }
  const sync: ImportSyncResult = {
    ...syncBase,
    payslipId: payslipResult?.payslipId ?? null,
    payslipReplaced: payslipResult?.replacedProvisional ?? false,
    payslipKeptDefinitive,
    payslipBankReconciled: bankReconciled,
    payslipLoansClosed: payslipResult?.loansClosed ?? 0,
  };

  // Reconciliação cross-account: PIX/TED_DOC entre contas próprias (ambas as
  // pontas viram TRANSFER com o mesmo transferGroupId; snapshots reconstruídos).
  let crossAccountPairs = 0;
  try {
    crossAccountPairs = await reconcileCrossAccountTransfers(auth.user.id);
  } catch (error) {
    logFailure("warn", "import.cross_account_reconcile_failed", error);
  }
  const cardReconciledTotal = (sync.cardPaymentsReconciled ?? 0) + cardDuplicatesReconciled;
  const crossAccountConverted = crossAccountPairs * 2;
  const reconciledTotal =
    reconciled + bankReconciled + cardReconciledTotal + crossAccountConverted;

  const payslipChanged = Boolean(
    payslipResult &&
      !payslipKeptDefinitive &&
      (payslipResult.replacedProvisional ||
        createdCount > 0 ||
        replacedCount > 0 ||
        (structuredPayslip && metadataReplaced)),
  );

  const batchChanged =
    createdCount > 0 ||
    replacedCount > 0 ||
    payslipChanged ||
    contractsSaved > 0 ||
    metadataReplaced ||
    shouldSyncMetadata &&
      (sync.accountUpdated ||
        sync.recurringUpserted > 0 ||
        sync.debtsCreated > 0 ||
        sync.debtsUpdated > 0) ||
    crossAccountPairs > 0;

  if (batchChanged) {
    await createImportBatch(auth.user.id, {
      rows: imported,
      source: parsed.data.source,
      documentType,
      accountId: targetAccountId,
      contentHash,
      // Metadados fechados: sem bankCode/profileId/adapterId; accountId é o
      // id opaco resolvido no servidor e scopeSummary é recalculado aqui.
      metadata: buildStoredImportMetadata({
        metadata: safeMetadata ?? null,
        scopeSummary,
        accountId: targetAccountId,
      }),
    });
    await rebuildMonthlySnapshots(auth.user.id).catch((error) => {
      logFailure("warn", "import.snapshots_failed", error);
    });
  }

  revalidateFinancialPaths();

  // Auditoria de duplicidades: apenas contadores agregados (sem descrições,
  // valores individuais ou PII). Eventos separados preservam o contrato de
  // `import.confirmed` da v1.7/v1.8.
  if (preview.duplicateSummary && preview.duplicateSummary.total > 0) {
    await addAuditLog({
      userId: auth.user.id,
      action: "transaction.duplicate_detected",
      ipHash: clientIpHash(request),
      metadata: {
        source: "import",
        groupsFound: preview.duplicateSummary.total,
        highCount: preview.duplicateSummary.highCount,
        mediumCount: preview.duplicateSummary.mediumCount,
        sanitizedCollisionCount: preview.duplicateSummary.sanitizedCollisionCount,
        intraBatchCount: preview.duplicateSummary.intraBatchCount,
        skippedDuplicateCount,
        duplicateOverrideCount,
      },
    });
  }
  if (duplicateOverrideCount > 0) {
    await addAuditLog({
      userId: auth.user.id,
      action: "transaction.duplicate_override",
      ipHash: clientIpHash(request),
      metadata: {
        source: "import",
        duplicateOverride: true,
        createdCount: duplicateOverrideCount,
      },
    });
  }

  // Auditoria import.confirmed: apenas contadores numéricos e flags booleanas
  // (nunca descrições before/after, valores individuais, linhas ignoradas ou
  // nome de arquivo). A divergência de fechamento é recalculada no servidor.
  const manualAmountOverrideCount = rowsToProcess.filter(
    (row) => row.manualAmountOverride === true,
  ).length;
  const manualTypeOverrideCount = rowsToProcess.filter(
    (row) => row.manualTypeOverride === true,
  ).length;
  const reconciliationMismatchIgnored =
    documentType === "CREDIT_CARD" &&
    computeCreditCardReconciliation({
      rows: rowsToProcess.map((row) => ({
        amount: row.amount,
        type: row.type ?? "EXPENSE",
        statementCharge: row.statementCharge === true,
      })),
      metadata: safeMetadata ?? null,
    }).mismatchBeyondTolerance;
  await addAuditLog({
    userId: auth.user.id,
    action: "import.confirmed",
    ipHash: clientIpHash(request),
    metadata: {
      documentAlreadyImported: preview.documentAlreadyImported,
      skippedIdenticalCount,
      replacedCount,
      keptCount,
      createdCount,
      replacedMetadata: metadataReplaced,
      // Contadores anônimos de revisão manual só aparecem quando relevantes,
      // preservando o contrato histórico de `import.confirmed` em lotes normais.
      ...(manualAmountOverrideCount > 0 ||
      manualTypeOverrideCount > 0 ||
      reconciliationMismatchIgnored
        ? {
            manualAmountOverrideCount,
            manualTypeOverrideCount,
            reconciliationMismatchIgnored,
          }
        : {}),
    },
  });

  const locale = await getServerLocale();
  const message =
    locale === "en-US"
      ? payslipKeptDefinitive
        ? "Provisional payslip ignored: the definitive one for this period was already imported."
        : `${imported} transaction(s) imported, ${skipped} skipped, ${reconciledTotal} reconciled${
            contractsSaved ? `, ${contractsSaved} contract(s) saved` : ""
          }${payslipResult?.replacedProvisional ? ", provisional replaced by definitive" : ""}.`
      : payslipKeptDefinitive
        ? "Demonstrativo provisório ignorado: o definitivo desta competência já foi importado."
        : `${imported} lançamento(s) importado(s), ${skipped} ignorado(s), ${reconciledTotal} conciliado(s)${
            contractsSaved ? `, ${contractsSaved} contrato(s) salvo(s)` : ""
          }${payslipResult?.replacedProvisional ? ", provisório substituído pelo definitivo" : ""}.`;

  return json({
    ok: true,
    imported,
    incomeImported,
    expenseImported,
    skipped,
    reconciled: reconciledTotal,
    contractsSaved,
    sync,
    accountId: targetAccountId,
    accountDisplayAlias: resolvedAccount?.displayAlias ?? null,
    crossAccountPairs,
    documentStatus: preview.documentStatus,
    documentAlreadyImported: preview.documentAlreadyImported,
    previousImportAt: preview.previousImportAt,
    skippedIdenticalCount,
    skippedDuplicateCount,
    duplicateOverrideCount,
    replacedCount,
    keptCount,
    createdCount,
    replacedMetadata: metadataReplaced,
    payslip: payslipResult
      ? {
          id: payslipResult.payslipId,
          replacedProvisional: payslipResult.replacedProvisional,
          keptDefinitive: payslipResult.keptDefinitive,
          loansCreated: payslipResult.loansCreated,
          loansUpdated: payslipResult.loansUpdated,
          loansClosed: payslipResult.loansClosed,
          bankReconciled,
        }
      : undefined,
    rulesLearned: learned.size,
    scopeSummary,
    documentType,
    errors: errors.slice(0, 10),
    message,
  });
}

export type ImportResponseRow = SanitizedRow;
