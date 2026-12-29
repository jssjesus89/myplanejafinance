import { categorize } from "@/lib/categorizer";
import { deriveCycleOpeningDate } from "@/lib/date";
import {
  auditRowAnomalies,
  extractConsolidated,
  extractInstallment,
  extractLabeledDate,
  extractLabeledMoney,
  normalizeImportText,
  parseRate,
} from "@/lib/import/parse";
import type { DocumentMetadata, ParserContext, ParserOutput, RawRow } from "@/lib/import/types";

const PAYMENT_HINTS = ["pagamento", "pgto", "pagto", "pagamento de fatura", "liquidacao"];
const REVERSAL_HINTS = ["estorno", "devolucao", "cancelamento", "credito de compra"];

function deriveOpeningDate(closingDate: string): string | null {
  return deriveCycleOpeningDate(closingDate);
}

/** Extrai CET mensal/anual de linhas como "CET: 16,12% am - 515,92% aa". */
function extractCet(text: string) {
  const line = text
    .split(/\r?\n/)
    .find((candidate) => /\bcet\b/i.test(candidate));
  if (!line) return { monthly: null as number | null, annual: null as number | null };
  const cetIndex = line.search(/\bcet\b/i);
  const cetPart = cetIndex >= 0 ? line.slice(cetIndex) : line;
  const percents = cetPart.match(/-?\d+(?:[.,]\d+)?\s*%/g) ?? [];
  const values = percents
    .map((value) => parseRate(value))
    .filter((value): value is number => value !== null);
  if (values.length === 0) return { monthly: null, annual: null };
  const annualLabel = /\ba\.?\s*a\b|ao ano/i.test(cetPart);
  const monthly = annualLabel && values.length === 1 ? null : values[0];
  const annual =
    values.length >= 2
      ? values[1]
      : monthly !== null
        ? Number((Math.pow(1 + monthly, 12) - 1).toFixed(6))
        : values[0];
  return {
    monthly:
      monthly ??
      (annual !== null ? Number((Math.pow(1 + annual, 1 / 12) - 1).toFixed(6)) : null),
    annual,
  };
}

const REVERSAL_STOP_WORDS =
  /\b(estornos?|devolucoes?|devolucao|cancelamentos?|credito de compra|credito|compra|cancelad[ao]s?|reembolsos?|referente|de|do|da|dos|das|a|o)\b/g;

function normalizeReversalCore(text: string): string {
  return normalizeImportText(text)
    .replace(/[^a-z0-9\s]/g, " ")
    .replace(REVERSAL_STOP_WORDS, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function reversalMatchesCharge(reversalDescription: string, chargeDescription: string): boolean {
  const reversalCore = normalizeReversalCore(reversalDescription);
  if (!reversalCore) return false;
  const chargeNormalized = normalizeImportText(chargeDescription)
    .replace(/[^a-z0-9\s]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  const chargeCore = normalizeReversalCore(chargeDescription);
  if (chargeCore && (chargeCore === reversalCore || chargeCore.includes(reversalCore) || reversalCore.includes(chargeCore))) {
    return true;
  }
  const reversalTokens = reversalCore.split(" ").filter((token) => token.length >= 3);
  if (!reversalTokens.length) return false;
  const chargeTokens = new Set(chargeNormalized.split(" "));
  return reversalTokens.every((token) => chargeTokens.has(token));
}

type CardChargeEntry = {
  row: RawRow;
  remaining: number;
  isReimbursable: boolean;
  installmentCurrent: number | null;
  installmentTotal: number | null;
};

function round2(value: number) {
  return Number(value.toFixed(2));
}

export function parseCreditCard(context: ParserContext): ParserOutput {
  const warnings: string[] = [];
  const chargeEntries: CardChargeEntry[] = [];
  const reversals: Array<{ description: string; amount: number }> = [];
  let reversed = 0;

  for (const row of context.rows) {
    const description = normalizeImportText(row.description);

    if (PAYMENT_HINTS.some((hint) => description.includes(hint))) {
      // Pagamento da fatura é transferência/amortização, não despesa nova.
      continue;
    }

    // Toda compra em fatura BRL exige vírgula decimal (`,XX`). Valor inteiro
    // (ou resíduo de centavos/dígitos) nunca é aceito silenciosamente: fica
    // marcado como suspeito e entra em "A revisar" no wizard.
    const anomaly = auditRowAnomalies({
      description: row.description,
      amountFormat: row.amountFormat,
      hadDecimalSeparator: row.hadDecimalSeparator,
    });
    const parseWarnings = Array.from(
      new Set([...(row.parseWarnings ?? []), ...anomaly.warnings]),
    );
    const amountSuspect = Boolean(
      row.amountSuspect || anomaly.amountSuspect || parseWarnings.length > 0,
    );
    const reviewedFlags = amountSuspect
      ? {
          amountSuspect: true,
          needsReview: true,
          reviewKind: "AMOUNT" as const,
          parseWarnings,
        }
      : {};

    if (REVERSAL_HINTS.some((hint) => description.includes(hint))) {
      reversed += row.amount;
      reversals.push({ description: row.description, amount: row.amount });
      if (amountSuspect) {
        warnings.push(
          `Estorno com possível valor fragmentado (${parseWarnings[0] ?? "confira o valor"}).`,
        );
      }
      continue;
    }

    const installment = extractInstallment(row.description);
    const categorization = categorize({ description: row.description, amount: row.amount });
    chargeEntries.push({
      row: {
        ...row,
        ...reviewedFlags,
        direction: "debit",
        kind: installment.total ? "INSTALLMENT" : "CHARGE",
      },
      remaining: round2(row.amount),
      isReimbursable: categorization.isReimbursable,
      installmentCurrent: installment.current,
      installmentTotal: installment.total,
    });
  }

  // Abate cada estorno da compra correspondente (prioriza descrição; se o
  // estorno não nomeia a compra, aceita valor idêntico quando existe um único
  // candidato). O que sobrar reduz o total líquido de compras da fatura.
  let unmatchedReversed = 0;
  for (const reversal of reversals) {
    const amount = Math.max(0, round2(reversal.amount));
    if (amount <= 0.005) continue;
    let remaining = amount;
    const candidates = chargeEntries.filter((entry) => entry.remaining > 0.005);
    const byDescription = candidates.filter((entry) =>
      reversalMatchesCharge(reversal.description, entry.row.description),
    );
    let match: CardChargeEntry | undefined;
    if (byDescription.length) {
      match =
        byDescription.find((entry) => Math.abs(entry.remaining - amount) <= 0.01) ??
        byDescription[byDescription.length - 1];
    } else {
      const sameAmount = candidates.filter((entry) => Math.abs(entry.remaining - amount) <= 0.01);
      if (sameAmount.length === 1) match = sameAmount[0];
    }
    if (match) {
      const applied = Math.min(match.remaining, remaining);
      match.remaining = round2(match.remaining - applied);
      remaining = round2(remaining - applied);
    }
    if (remaining > 0.005) unmatchedReversed = round2(unmatchedReversed + remaining);
  }

  const rows: RawRow[] = [];
  let purchasesSum = 0;
  let installmentTotal = 0;
  let futureCommitted = 0;
  let reimbursableTotal = 0;
  let installmentCount = 0;
  for (const entry of chargeEntries) {
    if (entry.remaining <= 0.005) continue;
    const amount = round2(entry.remaining);
    rows.push({ ...entry.row, amount });
    purchasesSum = round2(purchasesSum + amount);
    if (entry.isReimbursable) reimbursableTotal += amount;
    if (entry.installmentTotal) {
      installmentTotal += amount;
      installmentCount += 1;
      const remainingInstallments = Math.max(
        0,
        entry.installmentTotal - (entry.installmentCurrent ?? 1),
      );
      futureCommitted += amount * remainingInstallments;
    }
  }

  const purchasesTotal = round2(Math.max(0, purchasesSum - unmatchedReversed));
  const declaredInvoice = extractLabeledMoney(context.text, [
    /total desta fatura/,
    /total da fatura atual/,
    /valor total da fatura/,
    /total a pagar/,
    /\btotal da fatura\b(?! anterior)/,
  ]);
  const declaredInvoiceTotal =
    declaredInvoice !== null && Number.isFinite(declaredInvoice) && declaredInvoice > 0
      ? round2(declaredInvoice)
      : null;
  let invoiceTotal = purchasesTotal;

  if (declaredInvoiceTotal !== null) {
    invoiceTotal = declaredInvoiceTotal;
  }

  // Quadro consolidado: limite total, CET do rotativo/parcelamento e compras
  // parceladas das próximas faturas.
  const consolidated = extractConsolidated(context.text);
  const cet = extractCet(context.text);
  const closingDate = extractLabeledDate(context.text, [/postagem/, /data de fechamento/]);
  const nextClosingDate = extractLabeledDate(context.text, [/previs/]);
  const dueDate = extractLabeledDate(context.text, [/vencimento/]);
  const openingDate = closingDate ? deriveOpeningDate(closingDate) : null;
  const creditLimitTotal = consolidated.creditLimit;
  const creditLimitUsed = extractLabeledMoney(context.text, [
    /limite total utilizado/,
    /limite utilizado/,
    /limite usado/,
  ]);
  const creditLimitAvailable = extractLabeledMoney(context.text, [
    /limite dispon/,
    /limite livre/,
  ]);
  const futureInstallmentsTotal =
    extractLabeledMoney(context.text, [
      /total para pr/,
      /total para pr[oó]ximas faturas/,
      /total para pr[oó]xima fatura/,
    ]) ??
    (context.futureRows?.reduce((acc, row) => acc + row.amount, 0) || futureCommitted);
  // Encargos só contam quando declarados explicitamente no documento. O
  // resíduo `totalDeclarado − comprasExtraídas` NUNCA é transformado em
  // encargos: isso mascararia linhas ausentes na prova de fechamento.
  const declaredCharges = extractLabeledMoney(context.text, [
    /total de encargos/,
    /encargos \(financiamento/,
    /encargos cobrados/,
    /total de juros e encargos/,
  ]);
  const chargesAmount =
    declaredCharges !== null && Number.isFinite(declaredCharges) && declaredCharges > 0
      ? round2(declaredCharges)
      : 0;

  if (chargeEntries.length === 0 && reversals.length === 0) {
    warnings.push("Nenhum lançamento de compra encontrado na fatura.");
  }
  if (chargeEntries.some((entry) => entry.row.amountSuspect)) {
    warnings.push(
      "Há lançamento(s) com possível valor fragmentado; revise os alertas em vermelho antes de importar.",
    );
  }
  if (reversed > 0) {
    warnings.push("Estornos abatidos das compras correspondentes e do total da fatura.");
  }
  if (context.futureRows?.length) {
    warnings.push(
      `${context.futureRows.length} lançamento(s) futuro(s)/agendado(s) separado(s) das compras efetivadas.`,
    );
  }

  const metadata: DocumentMetadata = {
    documentType: "CREDIT_CARD",
    creditCard: {
      invoiceTotal: round2(invoiceTotal),
      declaredInvoiceTotal,
      totalPurchasesAmount: purchasesTotal,
      chargesAmount: round2(chargesAmount),
      installmentTotal: round2(installmentTotal),
      futureCommitted: round2(futureCommitted),
      reversed: round2(reversed),
      reimbursableTotal: round2(reimbursableTotal),
      installmentCount,
      openingDate,
      closingDate,
      nextClosingDate,
      dueDate,
      creditLimit: creditLimitTotal,
      creditLimitTotal,
      creditLimitUsed,
      creditLimitAvailable,
      cetMonthly: cet.monthly ?? consolidated.cetMonthly,
      cetAnnual: cet.annual ?? consolidated.cetAnnual,
      futureInstallmentsTotal: round2(futureInstallmentsTotal),
    },
    totals: {
      total: round2(invoiceTotal),
      income: 0,
      expenses: round2(invoiceTotal),
      reimbursable: round2(reimbursableTotal),
      installments: round2(futureCommitted),
    },
  };

  return { rows, metadata, warnings };
}
