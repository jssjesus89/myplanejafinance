import { normalizeImportText } from "@/lib/import/parse";
import type { Debt, ReconciliationKind } from "@/lib/types";

export type ReconciliableDebt = Pick<
  Debt,
  "id" | "name" | "kind" | "installmentAmount" | "isActive"
>;

export type ReconciliationResult = {
  kind: ReconciliationKind;
  label: string;
  debtId: string;
};

const CARD_HINTS = ["fatura", "pagamento cartao", "pgto cartao", "pagto cartao", "cartao de credito"];
const LOAN_HINTS = [
  "parcela",
  "prestacao",
  "financiamento",
  "consignado",
  "emprestimo",
  "amortizacao",
];

function amountMatches(amount: number, installment: number | null) {
  if (!installment || installment <= 0) return false;
  return Math.abs(amount - installment) / installment <= 0.1;
}

function nameMatches(description: string, name: string) {
  const tokens = normalizeImportText(name)
    .replace(/[^a-z0-9\s]/g, " ")
    .split(/\s+/)
    .filter((token) => token.length >= 4);
  return tokens.some((token) => description.includes(token));
}

/**
 * Reconciliação cruzada: identifica pagamentos de fatura e parcelas de
 * financiamento que já existem como dívida cadastrada. Esses lançamentos
 * viram TRANSFER no fluxo de caixa para não duplicar despesas.
 */
export function detectReconciliation(
  input: { description: string; amount: number },
  debts: ReconciliableDebt[],
): ReconciliationResult | null {
  const description = normalizeImportText(input.description);
  const active = debts.filter((debt) => debt.isActive);

  const isCardPayment = CARD_HINTS.some((hint) => description.includes(hint));
  if (isCardPayment) {
    const card = active.find((debt) => debt.kind === "CREDIT_CARD");
    if (card) {
      return {
        kind: "CARD_PAYMENT",
        label: "Pagamento de fatura vinculado à dívida de cartão já cadastrada",
        debtId: card.id,
      };
    }
  }

  const isLoanInstallment = LOAN_HINTS.some((hint) => description.includes(hint));
  if (isLoanInstallment) {
    const candidates = active.filter((debt) =>
      ["VEHICLE", "PAYROLL_LOAN", "REAL_ESTATE", "OTHER"].includes(debt.kind),
    );
    const match =
      candidates.find((debt) => amountMatches(input.amount, debt.installmentAmount)) ??
      candidates.find((debt) => nameMatches(description, debt.name));
    if (match) {
      return {
        kind: "LOAN_INSTALLMENT",
        label: "Parcela vinculada a financiamento/empréstimo já cadastrado",
        debtId: match.id,
      };
    }
  }

  return null;
}

export function applyReconciliation<T extends { description: string; amount: number }>(
  rows: T[],
  debts: ReconciliableDebt[],
): Array<T & { reconciliation: ReconciliationResult | null }> {
  return rows.map((row) => ({
    ...row,
    reconciliation: detectReconciliation(row, debts),
  }));
}
