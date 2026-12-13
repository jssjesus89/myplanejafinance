import { categorize } from "@/lib/categorizer";
import {
  extractConsolidated,
  extractInstallment,
  extractLabeledMoney,
  normalizeImportText,
} from "@/lib/import/parse";
import type { DocumentMetadata, ParserContext, ParserOutput, RawRow } from "@/lib/import/types";

const PAYMENT_HINTS = ["pagamento", "pgto", "pagto", "pagamento de fatura", "liquidacao"];
const REVERSAL_HINTS = ["estorno", "devolucao", "cancelamento", "credito de compra"];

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

  const declaredInvoice = extractLabeledMoney(context.text, [
    /total da fatura/,
    /total desta fatura/,
    /valor total da fatura/,
    /total a pagar/,
  ]);

  if (declaredInvoice !== null && declaredInvoice > 0) {
    invoiceTotal = declaredInvoice;
  }

  // Quadro consolidado: limite total, CET do rotativo/parcelamento e compras
  // parceladas das próximas faturas.
  const consolidated = extractConsolidated(context.text);

  if (rows.length === 0) warnings.push("Nenhum lançamento de compra encontrado na fatura.");
  if (reversed > 0) warnings.push("Estornos compensados foram ignorados e não geram despesa.");
  if (context.futureRows?.length) {
    warnings.push(
      `${context.futureRows.length} lançamento(s) futuro(s)/agendado(s) separado(s) das compras efetivadas.`,
    );
  }

  const futureInstallmentsTotal = context.futureRows?.reduce((acc, row) => acc + row.amount, 0) ?? 0;

  const metadata: DocumentMetadata = {
    documentType: "CREDIT_CARD",
    creditCard: {
      invoiceTotal: Number(invoiceTotal.toFixed(2)),
      installmentTotal: Number(installmentTotal.toFixed(2)),
      futureCommitted: Number(futureCommitted.toFixed(2)),
      reversed: Number(reversed.toFixed(2)),
      reimbursableTotal: Number(reimbursableTotal.toFixed(2)),
      installmentCount,
      creditLimit: consolidated.creditLimit,
      cetMonthly: consolidated.cetMonthly,
      cetAnnual: consolidated.cetAnnual,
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
