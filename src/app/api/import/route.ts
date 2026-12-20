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
import { sanitizeDescription } from "@/lib/sanitizer";
import { fingerprint } from "@/lib/crypto";
import { AccountPepperUnavailableError } from "@/lib/accounts/privacy";
import { buildStoredImportMetadata } from "@/lib/import/metadata";
import { getServerLocale } from "@/lib/i18n/server";
import {
  addAuditLog,
  createDebt,
  createImportBatch,
  createTransaction,
  getCategories,
  getDebts,
  getMerchantRules,
  getTransactions,
  importPayslip,
  reconcileCrossAccountTransfers,
  reconcileExistingUserDuplicates,
  reconcilePayslipBankTransactions,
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
import type { DocumentMetadata, PayslipMetadata } from "@/lib/import/types";
import type {
  Category,
  SanitizedRow,
  TransactionScope,
  TransactionType,
} from "@/lib/types";

export const dynamic = "force-dynamic";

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

  // Resolução anônima da conta alvo (BANK_STATEMENT): o token efêmero
  // `accountMatchKey` é usado apenas para o HMAC-SHA256 com pepper e descartado.
  let resolvedAccount: ResolvedImportAccount | null = null;
  try {
    resolvedAccount = await resolveImportAccount(auth.user.id, {
      documentType: parsed.data.documentType ?? null,
      metadata: (parsed.data.metadata as DocumentMetadata | undefined) ?? null,
      targetAccount: parsed.data.targetAccount ?? null,
      accountMatchKey: parsed.data.accountMatchKey ?? null,
    });
  } catch (error) {
    if (error instanceof AccountPepperUnavailableError) {
      console.error("[import] account pepper unavailable");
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

  const [categories, existing, rules, debts] = await Promise.all([
    getCategories(auth.user.id),
    getTransactions(auth.user.id, { limit: 1000 }),
    getMerchantRules(auth.user.id),
    getDebts(auth.user.id),
  ]);

  const bySlug = new Map(categories.map((c) => [c.slug, c]));
  const existingPrints = new Set(
    existing.map((t) => fingerprint([t.occurredAt.slice(0, 10), t.amount.toFixed(2), t.description])),
  );
  const existingLoose = new Set(
    existing.map((t) => `${t.occurredAt.slice(0, 10)}|${t.amount.toFixed(2)}|${t.description.toLowerCase()}`),
  );

  let imported = 0;
  let incomeImported = 0;
  let expenseImported = 0;
  let skipped = 0;
  let reconciled = 0;
  let contractsSaved = 0;
  let personalCount = 0;
  let professionalCount = 0;
  let personalExpenseTotal = 0;
  let professionalExpenseTotal = 0;
  let professionalIncomeTotal = 0;
  const learned = new Map<string, { slug: string; reimbursable: boolean }>();
  const errors: string[] = [];
  const documentType = parsed.data.documentType ?? null;

  // Holerite estruturado: rubricas, bases, FGTS, consignados e competência x
  // data de caixa são persistidos em Payslip/PayslipItem/PayslipLoan com
  // substituição automática de provisório por definitivo.
  const rawPayslip = parsed.data.metadata?.payslip;
  const structuredPayslip =
    documentType === "PAYSLIP" &&
    rawPayslip &&
    Array.isArray(rawPayslip.items) &&
    rawPayslip.items.length > 0 &&
    Boolean(rawPayslip.payDate);

  let payslipResult: PayslipImportResult | null = null;
  if (structuredPayslip && rawPayslip) {
    const payslipInput: PayslipMetadata = {
      baseSalary: rawPayslip.baseSalary ?? null,
      advance: rawPayslip.advance ?? null,
      inss: rawPayslip.inss ?? null,
      irrf: rawPayslip.irrf ?? null,
      payrollLoans: rawPayslip.payrollLoans ?? null,
      netRealIncome: rawPayslip.netRealIncome ?? null,
      referenceMonth: rawPayslip.referenceMonth ?? null,
      referenceLabel: rawPayslip.referenceLabel ?? null,
      payDate: rawPayslip.payDate ?? null,
      kind: rawPayslip.kind,
      isProvisional: rawPayslip.isProvisional ?? false,
      grossTotal: rawPayslip.grossTotal ?? null,
      deductionsTotal: rawPayslip.deductionsTotal ?? null,
      netTotal: rawPayslip.netTotal ?? null,
      fgtsMonth: rawPayslip.fgtsMonth ?? null,
      fgts13: rawPayslip.fgts13 ?? null,
      fgtsBase: rawPayslip.fgtsBase ?? null,
      fgts13Base: rawPayslip.fgts13Base ?? null,
      inssBase: rawPayslip.inssBase ?? null,
      irBase: rawPayslip.irBase ?? null,
      inssTotal: rawPayslip.inssTotal ?? null,
      irrfTotal: rawPayslip.irrfTotal ?? null,
      consignadoTotal: rawPayslip.consignadoTotal ?? null,
      items: (rawPayslip.items ?? []).map((item) => ({
        code: item.code,
        description: item.description,
        amount: item.amount,
        quantity: item.quantity ?? null,
        kind: item.kind,
      })),
      loans: (rawPayslip.loans ?? []).map((loan) => ({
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
    imported = payslipResult.imported;
    incomeImported = payslipResult.incomeImported;
    expenseImported = payslipResult.expenseImported;
    skipped = payslipResult.skipped;
  }

  // Contratos importados (financiamento/empréstimo) confirmados na revisão.
  const contractInputs = parsed.data.contracts ?? [];
  const debtIds = new Set(debts.map((debt) => debt.id));
  if (contractInputs.some((contract) => contract.mode === "UPDATE" && !debtIds.has(contract.debtId!))) {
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
      console.error("[import] contract", error);
    }
  }

  for (const [index, row] of (structuredPayslip ? [] : parsed.data.rows).entries()) {
    const sanitized = sanitizeDescription(row.description, { transactionContext: true });
    if (!sanitized.text) {
      skipped += 1;
      errors.push(`Linha ${index + 1}: descrição vazia após sanitização.`);
      continue;
    }

    // Reconciliação cruzada: pagamento de fatura/parcela já cadastrada vira
    // TRANSFER para não duplicar despesa no fluxo de caixa.
    const reconciliation = row.reconciliationKind
      ? { kind: row.reconciliationKind, label: "Lançamento conciliado com dívida cadastrada" }
      : detectReconciliation({ description: sanitized.text, amount: row.amount }, debts);

    let type: TransactionType = row.type ?? "EXPENSE";
    if (reconciliation) {
      type = "TRANSFER";
      reconciled += 1;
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

    const occurredAt = new Date(`${row.date}T12:00:00`).toISOString();
    const print = fingerprint([row.date, row.amount.toFixed(2), sanitized.text]);
    const loose = `${row.date}|${row.amount.toFixed(2)}|${sanitized.text.toLowerCase()}`;
    if (existingPrints.has(print) || existingLoose.has(loose)) {
      skipped += 1;
      continue;
    }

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
      return type === "INCOME" ? ruleCategory.kind === "INCOME" : ruleCategory.kind !== "INCOME";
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
      });
      existingPrints.add(print);
      existingLoose.add(loose);
      imported += 1;
      if (type === "INCOME") incomeImported += 1;
      else if (type === "EXPENSE") expenseImported += 1;

      // Contadores agregados (sem texto livre/PII): apenas escopo e totais.
      if (type !== "TRANSFER") {
        if (scopeFields.scope === "PROFESSIONAL") {
          professionalCount += 1;
          if (type === "EXPENSE") professionalExpenseTotal += row.amount;
          else if (type === "INCOME") professionalIncomeTotal += row.amount;
        } else {
          personalCount += 1;
          if (type === "EXPENSE") personalExpenseTotal += row.amount;
        }
      }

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
      console.error("[import] linha", index, error);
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

  // Sincroniza conta, dívidas e recorrências a partir dos metadados do
  // documento (saldo do extrato, fatura do cartão, financiamento, consignado).
  const syncBase = await syncEntitiesFromImport(auth.user.id, {
    documentType,
    metadata: (parsed.data.metadata as DocumentMetadata | undefined) ?? null,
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
  });

  // Saneamento retroativo idempotente de pagamentos de fatura duplicados
  // (também cobre importações anteriores ao deploy desta reconciliação).
  let cardDuplicatesReconciled = 0;
  try {
    cardDuplicatesReconciled = await reconcileExistingUserDuplicates(auth.user.id);
  } catch (error) {
    console.warn("[import] reconciliacao fatura", error);
  }

  // Reconciliação Holerite ↔ Extrato: TEDs salariais (adiantamento, líquido e
  // 1ª parcela do 13º) viram TRANSFER para não duplicar receitas.
  let bankReconciled = 0;
  const payslipKeptDefinitive = Boolean(payslipResult?.keptDefinitive);
  if (
    !payslipKeptDefinitive &&
    (documentType === "PAYSLIP" || documentType === "BANK_STATEMENT" || documentType === null)
  ) {
    try {
      bankReconciled = await reconcilePayslipBankTransactions(auth.user.id);
    } catch (error) {
      console.warn("[import] reconciliacao holerite/extrato", error);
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
    console.warn("[import] reconciliacao entre contas", error);
  }
  const cardReconciledTotal = (sync.cardPaymentsReconciled ?? 0) + cardDuplicatesReconciled;
  const crossAccountConverted = crossAccountPairs * 2;
  const reconciledTotal =
    reconciled + bankReconciled + cardReconciledTotal + crossAccountConverted;
  const payslipChanged = Boolean(
    payslipResult &&
      !payslipKeptDefinitive &&
      (payslipResult.imported > 0 ||
        payslipResult.loansCreated + payslipResult.loansUpdated + payslipResult.loansClosed > 0),
  );

  const batchChanged =
    imported > 0 ||
    payslipChanged ||
    contractsSaved > 0 ||
    sync.accountUpdated ||
    sync.recurringUpserted > 0 ||
    sync.debtsCreated > 0 ||
    sync.debtsUpdated > 0 ||
    crossAccountPairs > 0;

  if (batchChanged) {
    await createImportBatch(auth.user.id, {
      rows: imported,
      source: parsed.data.source,
      documentType,
      accountId: targetAccountId,
      // Metadados fechados: sem bankCode/profileId/adapterId; accountId é o
      // id opaco resolvido no servidor e scopeSummary é recalculado aqui.
      metadata: buildStoredImportMetadata({
        metadata: (parsed.data.metadata as Record<string, unknown> | undefined) ?? null,
        scopeSummary,
        accountId: targetAccountId,
      }),
    });
    await rebuildMonthlySnapshots(auth.user.id).catch((error) => {
      console.warn("[import] snapshots", error);
    });
  }

  revalidateFinancialPaths();

  await addAuditLog({
    userId: auth.user.id,
    action: "import.batch",
    ipHash: clientIpHash(request),
    metadata: {
      imported,
      incomeImported,
      expenseImported,
      skipped,
      reconciled: reconciledTotal,
      contractsSaved,
      accountUpdated: sync.accountUpdated,
      debtsCreated: sync.debtsCreated,
      debtsUpdated: sync.debtsUpdated,
      recurringUpserted: sync.recurringUpserted,
      cardPaymentsReconciled: cardReconciledTotal,
      crossAccountPairs,
      accountId: targetAccountId,
      accountDisplayAlias: resolvedAccount?.displayAlias ?? null,
      payslipId: sync.payslipId ?? null,
      payslipReplaced: sync.payslipReplaced ?? false,
      payslipKeptDefinitive,
      payslipBankReconciled: bankReconciled,
      payslipLoansClosed: sync.payslipLoansClosed ?? 0,
      source: parsed.data.source,
      documentType,
      rulesLearned: learned.size,
      personalCount: scopeSummary.personalCount,
      professionalCount: scopeSummary.professionalCount,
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
