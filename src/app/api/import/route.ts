import { apiError, clientIpHash, guardRequest, json, readJson, requireApiUser } from "@/lib/api";
import { rateLimit } from "@/lib/auth/rate-limit";
import { categorize, detectCity, normalizeMerchantKey } from "@/lib/categorizer";
import { detectReconciliation } from "@/lib/import/reconcile";
import { sanitizeDescription } from "@/lib/sanitizer";
import { fingerprint } from "@/lib/crypto";
import {
  addAuditLog,
  createDebt,
  createImportBatch,
  createTransaction,
  getCategories,
  getDebts,
  getMerchantRules,
  getTransactions,
  syncEntitiesFromImport,
  updateDebt,
  upsertMerchantRule,
} from "@/lib/repository";
import { firstError, importBatchSchema } from "@/lib/validators";
import { rebuildMonthlySnapshots } from "@/lib/monthly-snapshots";
import { revalidateFinancialPaths } from "@/lib/revalidate";
import type { DocumentMetadata } from "@/lib/import/types";
import type { SanitizedRow, TransactionType } from "@/lib/types";

export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  const guard = guardRequest(request);
  if (guard) return guard;

  const auth = await requireApiUser();
  if (auth.response) return auth.response;

  const limit = await rateLimit(`import:${auth.user.id}`, 10, 5 * 60 * 1000);
  if (!limit.success) {
    return apiError("Limite de importações atingido. Aguarde alguns minutos.", 429, "RATE_LIMITED");
  }

  const body = await readJson(request);
  if (!body) return apiError("Corpo da requisição inválido.", 400);

  // `.strict()` garante que campos desconhecidos (arquivo, CPF, conta etc.)
  // sejam rejeitados em vez de silenciosamente persistidos.
  const parsed = importBatchSchema.safeParse(body);
  if (!parsed.success) return apiError(firstError(parsed.error), 422, "VALIDATION_ERROR");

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
  const learned = new Map<string, { slug: string; reimbursable: boolean }>();
  const errors: string[] = [];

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

  for (const [index, row] of parsed.data.rows.entries()) {
    const sanitized = sanitizeDescription(row.description, { transactionContext: true });
    if (!sanitized.text) {
      skipped += 1;
      errors.push(`Linha ${index + 1}: descrição vazia após sanitização.`);
      continue;
    }

    const categorization = categorize({
      description: sanitized.text,
      amount: row.amount,
      merchantRules: rules,
    });

    // Reconciliação cruzada: pagamento de fatura/parcela já cadastrada vira
    // TRANSFER para não duplicar despesa no fluxo de caixa.
    const reconciliation = row.reconciliationKind
      ? { kind: row.reconciliationKind, label: "Lançamento conciliado com dívida cadastrada" }
      : detectReconciliation({ description: sanitized.text, amount: row.amount }, debts);

    const chosenSlug = row.categorySlug && bySlug.has(row.categorySlug)
      ? row.categorySlug
      : categorization.categorySlug;
    const category = bySlug.get(chosenSlug) ?? bySlug.get("compras-outros") ?? categories[0];
    const reimbursable = row.isReimbursable ?? categorization.isReimbursable;

    let type: TransactionType = row.type ?? "EXPENSE";
    if (reconciliation) {
      type = "TRANSFER";
      reconciled += 1;
    }

    const occurredAt = new Date(`${row.date}T12:00:00`).toISOString();
    const print = fingerprint([row.date, row.amount.toFixed(2), sanitized.text]);
    const loose = `${row.date}|${row.amount.toFixed(2)}|${sanitized.text.toLowerCase()}`;
    if (existingPrints.has(print) || existingLoose.has(loose)) {
      skipped += 1;
      continue;
    }

    try {
      await createTransaction(auth.user.id, {
        type,
        description: sanitized.text,
        merchant: normalizeMerchantKey(sanitized.text) || null,
        amount: row.amount,
        occurredAt,
        categoryId: type === "INCOME" ? bySlug.get("salario")?.id ?? category?.id ?? null : category?.id ?? null,
        isReimbursable: type === "EXPENSE" ? reimbursable : false,
        reimbursementStatus: type === "EXPENSE" && reimbursable ? "PENDING" : "NONE",
        installmentCurrent: row.installmentCurrent ?? null,
        installmentTotal: row.installmentTotal ?? null,
        source: row.source,
        paymentMethod: parsed.data.documentType === "CREDIT_CARD" ? "CREDIT_CARD" : null,
        city: detectCity(sanitized.text),
        notes: reconciliation ? reconciliation.label : null,
      });
      existingPrints.add(print);
      existingLoose.add(loose);
      imported += 1;
      if (type === "INCOME") incomeImported += 1;
      else if (type === "EXPENSE") expenseImported += 1;

      const key = normalizeMerchantKey(sanitized.text);
      if (type === "EXPENSE" && key && key.length >= 3 && categorization.matchedBy !== "fallback") {
        learned.set(key, { slug: chosenSlug, reimbursable });
      }
    } catch (error) {
      skipped += 1;
      errors.push(`Linha ${index + 1}: falha ao gravar.`);
      console.error("[import] linha", index, error);
    }
  }

  for (const [key, rule] of learned) {
    await upsertMerchantRule(auth.user.id, {
      merchantKey: key,
      categorySlug: rule.slug,
      reimbursable: rule.reimbursable,
    });
  }

  // Sincroniza conta, dívidas e recorrências a partir dos metadados do
  // documento (saldo do extrato, fatura do cartão, financiamento, consignado).
  const sync = await syncEntitiesFromImport(auth.user.id, {
    documentType: parsed.data.documentType ?? null,
    metadata: (parsed.data.metadata as DocumentMetadata | undefined) ?? null,
    rows: parsed.data.rows.map((row) => ({
      description: row.description,
      amount: row.amount,
      type: row.type,
    })),
    skipFinancingDebt: contractInputs.length > 0,
  });

  const batchChanged =
    imported > 0 ||
    contractsSaved > 0 ||
    sync.accountUpdated ||
    sync.recurringUpserted > 0 ||
    sync.debtsCreated > 0 ||
    sync.debtsUpdated > 0;

  if (batchChanged) {
    await createImportBatch(auth.user.id, {
      rows: imported,
      source: parsed.data.source,
      documentType: parsed.data.documentType ?? null,
      metadata: (parsed.data.metadata as Record<string, unknown> | undefined) ?? null,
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
      reconciled,
      contractsSaved,
      accountUpdated: sync.accountUpdated,
      debtsCreated: sync.debtsCreated,
      debtsUpdated: sync.debtsUpdated,
      recurringUpserted: sync.recurringUpserted,
      cardPaymentsReconciled: sync.cardPaymentsReconciled,
      source: parsed.data.source,
      documentType: parsed.data.documentType ?? null,
      rulesLearned: learned.size,
    },
  });

  return json({
    ok: true,
    imported,
    incomeImported,
    expenseImported,
    skipped,
    reconciled,
    contractsSaved,
    sync,
    rulesLearned: learned.size,
    documentType: parsed.data.documentType ?? null,
    errors: errors.slice(0, 10),
    message: `${imported} lançamento(s) importado(s), ${skipped} ignorado(s), ${reconciled} conciliado(s)${
      contractsSaved ? `, ${contractsSaved} contrato(s) salvo(s)` : ""
    }.`,
  });
}

export type ImportResponseRow = SanitizedRow;
