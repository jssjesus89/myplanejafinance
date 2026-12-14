import { categorize } from "@/lib/categorizer";
import {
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
  const date = new Date(`${closingDate}T12:00:00`);
  if (Number.isNaN(date.getTime())) return null;
  const day = date.getDate();
  date.setMonth(date.getMonth() - 1);
  date.setDate(day + 1);
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const dayOfMonth = String(date.getDate()).padStart(2, "0");
  return `${year}-${month}-${dayOfMonth}`;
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

export function parseCreditCard(context: ParserContext): ParserOutput {
  const warnings: string[] = [];
  const rows: RawRow[] = [];

  let invoiceTotal = 0;
  let installmentTotal = 0;
  let futureCommitted = 0;
  let reversed = 0;
  let reimbursableTotal = 0;
  let installmentCount = 0;

  for (const row of context.rows) {
    const description = normalizeImportText(row.description);

    if (PAYMENT_HINTS.some((hint) => description.includes(hint))) {
      // Pagamento da fatura é transferência/amortização, não despesa nova.
      continue;
    }

    if (REVERSAL_HINTS.some((hint) => description.includes(hint))) {
      reversed += row.amount;
      continue;
    }

    const installment = extractInstallment(row.description);
    const categorization = categorize({ description: row.description, amount: row.amount });
    const isReimbursable = categorization.isReimbursable;
    if (isReimbursable) reimbursableTotal += row.amount;

    invoiceTotal += row.amount;

    if (installment.total) {
      installmentTotal += row.amount;
      installmentCount += 1;
      const remaining = Math.max(0, installment.total - (installment.current ?? 1));
      futureCommitted += row.amount * remaining;
    }

    rows.push({
      ...row,
      direction: "debit",
      kind: installment.total ? "INSTALLMENT" : "CHARGE",
    });
  }

  const purchasesTotal = Number(invoiceTotal.toFixed(2));
  const declaredInvoice = extractLabeledMoney(context.text, [
    /total desta fatura/,
    /total da fatura atual/,
    /valor total da fatura/,
    /total a pagar/,
    /\btotal da fatura\b(?! anterior)/,
  ]);

  if (declaredInvoice !== null && declaredInvoice > 0) {
    invoiceTotal = declaredInvoice;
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
  const chargesAmount =
    extractLabeledMoney(context.text, [/total de encargos/, /encargos \(financiamento/]) ??
    Math.max(0, Number((invoiceTotal - purchasesTotal).toFixed(2)));

  if (rows.length === 0) warnings.push("Nenhum lançamento de compra encontrado na fatura.");
  if (reversed > 0) warnings.push("Estornos compensados foram ignorados e não geram despesa.");
  if (context.futureRows?.length) {
    warnings.push(
      `${context.futureRows.length} lançamento(s) futuro(s)/agendado(s) separado(s) das compras efetivadas.`,
    );
  }

  const metadata: DocumentMetadata = {
    documentType: "CREDIT_CARD",
    creditCard: {
      invoiceTotal: Number(invoiceTotal.toFixed(2)),
      totalPurchasesAmount: purchasesTotal,
      chargesAmount: Number(chargesAmount.toFixed(2)),
      installmentTotal: Number(installmentTotal.toFixed(2)),
      futureCommitted: Number(futureCommitted.toFixed(2)),
      reversed: Number(reversed.toFixed(2)),
      reimbursableTotal: Number(reimbursableTotal.toFixed(2)),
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
      futureInstallmentsTotal: Number(futureInstallmentsTotal.toFixed(2)),
    },
    totals: {
      total: Number(invoiceTotal.toFixed(2)),
      income: 0,
      expenses: Number(invoiceTotal.toFixed(2)),
      reimbursable: Number(reimbursableTotal.toFixed(2)),
      installments: Number(futureCommitted.toFixed(2)),
    },
  };

  return { rows, metadata, warnings };
}
