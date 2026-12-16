/**
 * Regras puras do holerite: classificação do adiantamento quinzenal como
 * transferência neutra, resumo de rubricas e fechamento contábil.
 */
import type { PayslipItemKind } from "@/lib/types";

const round2 = (value: number) => Number(value.toFixed(2));

/** Códigos correlatos de adiantamento salarial/quinzenal/13º. */
export const ADVANCE_CODES = new Set(["2821", "2820", "2822", "2823", "2824", "2825"]);

/** Descrição normalizada (sem acentos): adiantamento quinzenal/salarial/13º. */
export const ADVANCE_DESCRIPTION_PATTERN = /adiant(amento|\.)?\s*(quinzenal|salarial|salario|13|decimo)/i;

export function normalizePayslipText(value: string): string {
  return String(value ?? "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .trim();
}

export function isAdvanceDescription(description: string): boolean {
  return ADVANCE_DESCRIPTION_PATTERN.test(normalizePayslipText(description));
}

export function isAdvanceRubric(item: { code?: string | null; description?: string | null }): boolean {
  const code = String(item.code ?? "").trim();
  if (ADVANCE_CODES.has(code)) return true;
  return isAdvanceDescription(item.description ?? "");
}

export function summarizePayslipItems(
  items: Array<{ kind: PayslipItemKind; amount: number }>,
) {
  let earnings = 0;
  let deductions = 0;
  let transfers = 0;
  let info = 0;
  for (const item of items) {
    if (item.kind === "EARNING") earnings += item.amount;
    else if (item.kind === "DEDUCTION") deductions += item.amount;
    else if (item.kind === "TRANSFER") transfers += item.amount;
    else info += item.amount;
  }
  return {
    earnings: round2(earnings),
    effectiveDeductions: round2(deductions),
    advanceTotal: round2(transfers),
    info: round2(info),
  };
}

/**
 * Fechamento contábil:
 * Vencimentos (INCOME) - Descontos Efetivos (EXPENSE) - Adiantamento (TRANSFER) = Líquido.
 */
export function payslipClosureCheck(input: {
  grossTotal: number;
  effectiveDeductions: number;
  advanceTotal: number;
  netTotal: number;
  tolerance?: number;
}) {
  const expectedNet = round2(input.grossTotal - input.effectiveDeductions - input.advanceTotal);
  const difference = round2(input.grossTotal - input.effectiveDeductions - input.advanceTotal - input.netTotal);
  return {
    expectedNet,
    difference,
    balanced: Math.abs(difference) <= (input.tolerance ?? 0.02),
  };
}
