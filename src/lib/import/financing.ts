import { extractFinancingContractRef } from "@/lib/import/contract-ref";
import {
  extractFirstDate,
  extractLabeledInteger,
  extractLabeledMoney,
  extractLabeledRate,
} from "@/lib/import/parse";
import type {
  DocumentMetadata,
  FinancingMetadata,
  ParserContext,
  ParserOutput,
  RawRow,
} from "@/lib/import/types";

function detectSystem(text: string): "PRICE" | "SAC" | null {
  const upper = text.toUpperCase();
  if (/\bSAC\b/.test(upper)) return "SAC";
  if (/\bPRICE\b/.test(upper)) return "PRICE";
  return null;
}

export function parseFinancing(
  context: ParserContext,
  kind: "FINANCING_VEHICLE" | "FINANCING_REAL_ESTATE",
): ParserOutput {
  const text = context.text;
  const warnings: string[] = [];

  const installment =
    extractLabeledMoney(text, [
      /valor da parcela/,
      /parcela mensal/,
      /valor da prestacao/,
      /prestacao mensal/,
      /valor mensal/,
    ]) ??
    context.rows.find((row) => /parcela|prestacao|financiamento/i.test(row.description))?.amount ??
    null;

  const monthlyRate =
    extractLabeledRate(text, [/taxa de juros/, /juros mensais/, /taxa mensal/, /a\.m\./, /cet mensal/]) ??
    null;
  const annualRate =
    extractLabeledRate(text, [/taxa anual/, /juros anuais/, /a\.a\./, /cet anual/]) ?? null;

  const cetMonthly =
    extractLabeledRate(text, [/cet mensal/, /custo efetivo total mensal/]) ?? monthlyRate;
  const cetAnnual =
    extractLabeledRate(text, [/cet anual/, /custo efetivo total anual/]) ?? annualRate;

  const progress = text.match(/(\d{1,3})\s*(?:\/|de)\s*(\d{1,3})\s*(?:parcelas?)?/i);
  const totalInstallments =
    extractLabeledInteger(text, [/total de parcelas/, /prazo total/, /numero de parcelas/]) ??
    (progress ? Number(progress[2]) : null);
  const paidInstallments =
    extractLabeledInteger(text, [/parcelas pagas/, /parcelas quitadas/]) ??
    (progress ? Number(progress[1]) : null);

  const payoffBalance = extractLabeledMoney(text, [
    /saldo devedor/,
    /valor para quitacao/,
    /saldo para quitacao/,
    /quitacao antecipada/,
    /saldo atual/,
  ]);
  const onTimeBalance = extractLabeledMoney(text, [
    /saldo a prazo/,
    /total a pagar/,
    /saldo final/,
    /valor total do contrato/,
  ]);

  const remaining =
    totalInstallments !== null && paidInstallments !== null
      ? Math.max(0, totalInstallments - paidInstallments)
      : null;

  let savings: number | null = null;
  if (payoffBalance !== null && onTimeBalance !== null) {
    savings = Number(Math.max(0, onTimeBalance - payoffBalance).toFixed(2));
  } else if (
    payoffBalance !== null &&
    installment !== null &&
    remaining !== null &&
    monthlyRate !== null
  ) {
    const scheduled = remaining * installment;
    savings = Number(Math.max(0, scheduled - payoffBalance).toFixed(2));
  }

  if (installment === null) warnings.push("Valor da parcela não encontrado.");
  if (monthlyRate === null) warnings.push("Taxa de juros mensal (CET) não encontrada.");
  if (totalInstallments === null) warnings.push("Total de parcelas não encontrado.");

  const rows: RawRow[] = [];
  if (installment !== null && installment > 0) {
    const existing = context.rows.find((row) => /parcela|prestacao|financiamento/i.test(row.description));
    rows.push({
      date: existing?.date ?? extractFirstDate(text),
      description:
        existing?.description ??
        (kind === "FINANCING_REAL_ESTATE"
          ? "Parcela financiamento imobiliário"
          : "Parcela financiamento veicular"),
      amount: installment,
      direction: "debit",
      kind: "INSTALLMENT",
    });
  }

  const metadata: FinancingMetadata = {
    system: detectSystem(text),
    installment,
    monthlyRate,
    annualRate,
    cetMonthly,
    cetAnnual,
    totalInstallments,
    paidInstallments,
    payoffBalance,
    onTimeBalance,
    savings,
    externalRef: extractFinancingContractRef(text),
  };

  const documentMetadata: DocumentMetadata = {
    documentType: kind,
    financing: metadata,
    totals: {
      total: installment ?? 0,
      income: 0,
      expenses: installment ?? 0,
      reimbursable: 0,
      installments: ((installment ?? 0) * (remaining ?? 0)) || 0,
    },
  };

  return { rows, metadata: documentMetadata, warnings };
}
