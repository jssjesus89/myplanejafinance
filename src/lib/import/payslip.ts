import { extractFirstDate, extractLabeledMoney } from "@/lib/import/parse";
import type { DocumentMetadata, ParserContext, ParserOutput, RawRow } from "@/lib/import/types";

export function parsePayslip(context: ParserContext): ParserOutput {
  const text = context.text;
  const warnings: string[] = [];

  const baseSalary = extractLabeledMoney(text, [
    /salario base/,
    /salario contratual/,
    /vencimento/,
    /salario bruto/,
  ]);
  const advance = extractLabeledMoney(text, [
    /adiantamento/,
    /vale salario/,
    /vale quinzenal/,
    /adiantamento quinzenal/,
  ]);
  const inss = extractLabeledMoney(text, [/inss/, /previdencia/]);
  const irrf = extractLabeledMoney(text, [/irrf/, /imposto de renda/]);
  const payrollLoans = extractLabeledMoney(text, [
    /consignado/,
    /emprestimo consignado/,
    /desconto emprestimo/,
    /desconto consignado/,
  ]);
  const net = extractLabeledMoney(text, [
    /valor liquido/,
    /liquido a receber/,
    /total liquido/,
    /liquido/,
  ]);

  const netRealIncome =
    net !== null
      ? Number((net + (advance ?? 0)).toFixed(2))
      : baseSalary !== null
        ? Number(
            (baseSalary + (advance ?? 0) - (inss ?? 0) - (irrf ?? 0) - (payrollLoans ?? 0)).toFixed(2),
          )
        : null;

  if (baseSalary === null) warnings.push("Salário base não encontrado no holerite.");
  if (netRealIncome === null) warnings.push("Renda líquida real não pôde ser calculada.");

  const rows: RawRow[] = [];
  if (netRealIncome !== null && netRealIncome > 0) {
    rows.push({
      date: extractFirstDate(text),
      description: "Renda líquida real — holerite",
      amount: netRealIncome,
      direction: "credit",
    });
  }

  const metadata: DocumentMetadata = {
    documentType: "PAYSLIP",
    payslip: {
      baseSalary,
      advance,
      inss,
      irrf,
      payrollLoans,
      netRealIncome,
    },
    totals: {
      total: netRealIncome ?? 0,
      income: netRealIncome ?? 0,
      expenses: 0,
      reimbursable: 0,
      installments: 0,
    },
  };

  return { rows, metadata, warnings };
}
