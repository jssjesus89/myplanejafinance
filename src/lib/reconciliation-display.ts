/**
 * Rótulos e filtros de lançamentos conciliados (Transferências neutras).
 * Módulo puro, seguro para cliente e servidor.
 */
import { normalizePaymentMethod } from "@/lib/finance/payment-method";
import type { Transaction } from "@/lib/types";
import { normalizeText } from "@/lib/utils";

export const CARD_RECONCILED_BADGE =
  "Fatura conciliada (Transferência — não somada nas despesas)";
export const SALARY_RECONCILED_BADGE =
  "Adiantamento / Salário conciliado (Transferência — neutro)";
export const SALARY_RECONCILED_NOTE = "Adiantamento / Salário conciliado (Transferência neutra)";
export const CROSS_ACCOUNT_TRANSFER_NOTE = "Transferência entre contas próprias (neutra)";
export const CROSS_ACCOUNT_RECONCILED_BADGE = "Transferência entre contas próprias";

export type TransactionTypeLinkKind = "cross-account" | "card" | "salary";

/**
 * Vínculos ativos de conciliação de um lançamento. São eles que exigem
 * confirmação explícita (`confirmUnlink`) antes de alterar o `type`.
 */
export function transactionTypeLinkKinds(
  transaction: Pick<Transaction, "transferGroupId" | "statementId" | "payslipId"> & {
    notes?: string | null;
  },
): TransactionTypeLinkKind[] {
  const kinds: TransactionTypeLinkKind[] = [];
  if (transaction.transferGroupId) kinds.push("cross-account");
  if (transaction.statementId) kinds.push("card");
  if (transaction.payslipId || (transaction.notes ?? "").includes(SALARY_RECONCILED_NOTE)) {
    kinds.push("salary");
  }
  return kinds;
}

export function hasActiveTypeLinks(
  transaction: Pick<Transaction, "transferGroupId" | "statementId" | "payslipId"> & {
    notes?: string | null;
  },
): boolean {
  return transactionTypeLinkKinds(transaction).length > 0;
}

/** `true` quando o texto é uma anotação automática de conciliação (não PII). */
export function isAutomatedReconciliationNote(text: string | null | undefined): boolean {
  if (!text) return false;
  return (
    text.includes(SALARY_RECONCILED_NOTE) || text.includes(CROSS_ACCOUNT_TRANSFER_NOTE)
  );
}

const SALARY_TRANSFER_HINTS =
  /\b(salario|remuneracao|folha|adiantamento|decimo|13|ferias|vencimento)\b|ted recebida|pix recebido|cnpj removido|pessoa removida/;

type BadgeInput = Pick<
  Transaction,
  "type" | "description" | "payslipId" | "statementId" | "paymentMethod" | "transferGroupId"
> & { notes?: string | null };

export function isCrossAccountReconciledTransfer(
  transaction: Pick<Transaction, "type" | "transferGroupId">,
) {
  return transaction.type === "TRANSFER" && Boolean(transaction.transferGroupId);
}

export function isCardReconciledTransfer(transaction: Pick<Transaction, "type" | "statementId">) {
  return transaction.type === "TRANSFER" && Boolean(transaction.statementId);
}

export function isSalaryReconciledTransfer(transaction: BadgeInput): boolean {
  if (transaction.type !== "TRANSFER" || transaction.statementId || transaction.transferGroupId) return false;
  if (transaction.payslipId) return true;
  if ((transaction.notes ?? "").includes(SALARY_RECONCILED_NOTE)) return true;
  const method = normalizePaymentMethod(transaction.paymentMethod);
  const salaryMethod =
    method === "PIX" || method === "TED_DOC" || method === "PAYROLL" || method === null;
  return salaryMethod && SALARY_TRANSFER_HINTS.test(normalizeText(transaction.description));
}

export function reconciliationBadge(
  transaction: BadgeInput,
): { kind: "cross-account" | "card" | "salary"; label: string } | null {
  if (isCrossAccountReconciledTransfer(transaction)) {
    return { kind: "cross-account", label: CROSS_ACCOUNT_RECONCILED_BADGE };
  }
  if (isCardReconciledTransfer(transaction)) {
    return { kind: "card", label: CARD_RECONCILED_BADGE };
  }
  if (isSalaryReconciledTransfer(transaction)) {
    return { kind: "salary", label: SALARY_RECONCILED_BADGE };
  }
  return null;
}

export type LedgerFilter = "ALL" | "BANK" | "CARD" | "RECONCILED";

export const LEDGER_FILTERS: Array<{ value: LedgerFilter; label: string }> = [
  { value: "ALL", label: "Todas" },
  { value: "BANK", label: "Conta Corrente (Extrato)" },
  { value: "CARD", label: "Cartão de Crédito" },
  { value: "RECONCILED", label: "Transferências Conciliadas" },
];

export function isCreditCardPurchase(
  transaction: Pick<Transaction, "type" | "paymentMethod">,
): boolean {
  return (
    transaction.type === "EXPENSE" &&
    normalizePaymentMethod(transaction.paymentMethod) === "CREDIT_CARD"
  );
}

export function matchesLedgerFilter(transaction: BadgeInput, filter: LedgerFilter): boolean {
  if (filter === "ALL") return true;
  if (filter === "CARD") return isCreditCardPurchase(transaction);
  if (filter === "RECONCILED") {
    return Boolean(reconciliationBadge(transaction));
  }
  // Conta Corrente (Extrato): exclui compras do cartão e transferências conciliadas.
  if (isCreditCardPurchase(transaction)) return false;
  return !reconciliationBadge(transaction);
}

const CARD_PAYMENT_ACTION_METHODS = new Set(["BOLETO", "AUTO_DEBIT", "PIX", "TED_DOC"]);

/** Botão rápido "Conciliar como pagamento de fatura" para despesas do extrato. */
export function canReconcileAsCardPayment(
  transaction: Pick<Transaction, "type" | "paymentMethod">,
): boolean {
  if (transaction.type !== "EXPENSE") return false;
  const method = normalizePaymentMethod(transaction.paymentMethod);
  return Boolean(method && CARD_PAYMENT_ACTION_METHODS.has(method));
}

export function transactionTypeLabel(type: Transaction["type"]): string {
  switch (type) {
    case "INCOME":
      return "Entrada";
    case "EXPENSE":
      return "Saída";
    case "REFUND":
      return "Estorno";
    case "TRANSFER":
      return "Transferência";
    default:
      return type;
  }
}
