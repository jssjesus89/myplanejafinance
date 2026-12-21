import { normalizeImportText } from "@/lib/import/parse";
import { normalizePaymentMethod } from "@/lib/finance/payment-method";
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

/** Padrões normalizados de pagamento de fatura de cartão no extrato bancário. */
export const CARD_PAYMENT_PATTERNS = [
  "pagto cartao",
  "pagto fatura",
  "pagamento fatura",
  "pagamento de fatura",
  "pagamento cartao",
  "pagamento de cartao",
  "pagamento fatura cartao",
  "fatura cartao",
  "fatura de cartao",
  "fatura cartao de credito",
  "pgto cartao",
  "pgto fatura",
  "pgt cartao",
  "pag fatura",
  "itau uniclass",
  "int pag tit",
  "debito automatico cartao",
  "debito automatico fatura",
  "cartoes itau",
  "cartao itau",
  "nubank",
  "bradesco cartoes",
  "cartao bradesco",
  "santander cartao",
  "cartoes santander",
  "bb cartao",
  "cartao bb",
  "xp cartao",
  "cartao xp",
  "c6 cartao",
  "cartao c6",
  "cartao de credito",
  "cartao credito",
];

const CARD_HINTS = CARD_PAYMENT_PATTERNS;
const LOAN_HINTS = [
  "parcela",
  "prestacao",
  "financiamento",
  "consignado",
  "emprestimo",
  "amortizacao",
];

export function isCardPaymentDescription(description: string): boolean {
  const text = normalizeImportText(description);
  if (!text) return false;
  return CARD_PAYMENT_PATTERNS.some((pattern) => text.includes(pattern));
}

/**
 * Candidato a pagamento de fatura: EXPENSE do extrato (nunca compra
 * `CREDIT_CARD`) com descrição compatível com pagamento de fatura.
 */
export function isCardPaymentCandidate(input: {
  description: string;
  type?: string | null;
  paymentMethod?: string | null;
}): boolean {
  if ((input.type ?? "EXPENSE") !== "EXPENSE") return false;
  if (normalizePaymentMethod(input.paymentMethod) === "CREDIT_CARD") return false;
  return isCardPaymentDescription(input.description);
}

export type CardStatementPaymentCandidate = {
  id: string;
  referenceMonth: string;
  closingDate: string;
  dueDate: string;
  totalAmount: number;
  linkedTransactionsTotal?: number;
  linkedTransactionsCount?: number;
};

export type CardPaymentStatementMatch = {
  statementId: string;
  referenceMonth: string;
  matchedBy: "total" | "linked-sum" | "partial";
  label: string;
  reason: string;
};

export const CARD_PAYMENT_WINDOW_BEFORE_DAYS = 7;
export const CARD_PAYMENT_WINDOW_AFTER_DAYS = 15;

function dateOnlyMs(value: string): number | null {
  const match = String(value ?? "").match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (!match) return null;
  return Date.UTC(Number(match[1]), Number(match[2]) - 1, Number(match[3]));
}

function diffDays(target: string, base: string): number | null {
  const targetMs = dateOnlyMs(target);
  const baseMs = dateOnlyMs(base);
  if (targetMs === null || baseMs === null) return null;
  return Math.round((targetMs - baseMs) / 86_400_000);
}

function inStatementWindow(statementDate: string, paymentDate: string): number | null {
  const diff = diffDays(statementDate, paymentDate);
  if (diff === null) return null;
  if (diff < -CARD_PAYMENT_WINDOW_BEFORE_DAYS || diff > CARD_PAYMENT_WINDOW_AFTER_DAYS) {
    return null;
  }
  return diff;
}

/** Tolerância de até R$ 1,00 ou 2% para encargos/IOF. */
export function amountsMatchWithinTolerance(amount: number, expected: number): boolean {
  if (!Number.isFinite(amount) || !Number.isFinite(expected) || expected <= 0) return false;
  return Math.abs(amount - expected) <= Math.max(1, expected * 0.02) + 1e-9;
}

/**
 * Casa um pagamento do extrato com a fatura do cartão:
 * 1) `totalAmount` da fatura (tolerância R$ 1,00 ou 2%);
 * 2) soma das compras já vinculadas (`statementId`);
 * 3) pagamento parcial explícito quando já existem compras importadas do ciclo.
 * A fatura precisa ter vencimento ou fechamento entre -7 e +15 dias do pagamento.
 */
export function matchCardPaymentToStatement(
  payment: {
    description: string;
    amount: number;
    occurredAt: string;
    type?: string | null;
    paymentMethod?: string | null;
  },
  statements: CardStatementPaymentCandidate[],
  options?: { requirePattern?: boolean; acceptTransfer?: boolean },
): CardPaymentStatementMatch | null {
  const requirePattern = options?.requirePattern ?? true;
  const acceptTransfer = options?.acceptTransfer ?? false;
  const type = payment.type ?? "EXPENSE";
  if (type !== "EXPENSE" && !(acceptTransfer && type === "TRANSFER")) return null;
  if (normalizePaymentMethod(payment.paymentMethod) === "CREDIT_CARD") return null;
  if (requirePattern && !isCardPaymentDescription(payment.description)) return null;
  if (!Number.isFinite(payment.amount) || payment.amount <= 0) return null;

  type Ranked = {
    statement: CardStatementPaymentCandidate;
    matchedBy: CardPaymentStatementMatch["matchedBy"];
    rank: number;
    distance: number;
  };
  let best: Ranked | null = null;

  for (const statement of statements) {
    const dueDiff = inStatementWindow(statement.dueDate, payment.occurredAt);
    const closeDiff = inStatementWindow(statement.closingDate, payment.occurredAt);
    if (dueDiff === null && closeDiff === null) continue;
    const distance = Math.min(
      dueDiff === null ? Number.POSITIVE_INFINITY : Math.abs(dueDiff),
      closeDiff === null ? Number.POSITIVE_INFINITY : Math.abs(closeDiff),
    );

    const linkedTotal = statement.linkedTransactionsTotal ?? 0;
    const hasLinked =
      (statement.linkedTransactionsCount ?? 0) > 0 || linkedTotal > 0.005;

    let matchedBy: CardPaymentStatementMatch["matchedBy"] | null = null;
    let rank = 0;
    if (amountsMatchWithinTolerance(payment.amount, statement.totalAmount)) {
      matchedBy = "total";
      rank = 3;
    } else if (hasLinked && amountsMatchWithinTolerance(payment.amount, linkedTotal)) {
      matchedBy = "linked-sum";
      rank = 2;
    } else if (
      hasLinked &&
      payment.amount <= statement.totalAmount + Math.max(1, statement.totalAmount * 0.02)
    ) {
      matchedBy = "partial";
      rank = 1;
    }
    if (!matchedBy) continue;

    if (
      !best ||
      rank > best.rank ||
      (rank === best.rank && distance < best.distance) ||
      (rank === best.rank &&
        distance === best.distance &&
        statement.totalAmount > best.statement.totalAmount)
    ) {
      best = { statement, matchedBy, rank, distance };
    }
  }

  if (!best) return null;
  const reason =
    best.matchedBy === "total"
      ? "Valor coincide com o total da fatura (tolerância de encargos/IOF)."
      : best.matchedBy === "linked-sum"
        ? "Valor coincide com a soma das compras vinculadas à fatura."
        : "Pagamento explícito de fatura com compras já importadas no ciclo.";
  return {
    statementId: best.statement.id,
    referenceMonth: best.statement.referenceMonth,
    matchedBy: best.matchedBy,
    label: "Fatura conciliada (Transferência — não somada nas despesas)",
    reason,
  };
}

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

// ---------------------------------------------------------------------------
// Reconciliação cross-account (transferências entre contas próprias)
// ---------------------------------------------------------------------------

export const CROSS_ACCOUNT_TRANSFER_BADGE = "Transferência entre contas próprias";
export { CROSS_ACCOUNT_TRANSFER_NOTE } from "@/lib/reconciliation-display";
export const CROSS_ACCOUNT_TRANSFER_WINDOW_DAYS = 1;

export type CrossAccountTransferCandidate = {
  id: string;
  type: string;
  amount: number;
  occurredAt: string;
  paymentMethod?: string | null;
  accountId?: string | null;
  transferGroupId?: string | null;
  /** Override manual do usuário: nunca é convertido automaticamente. */
  manualTypeOverride?: boolean | null;
};

export type CrossAccountTransferPair = {
  outId: string;
  inId: string;
  accountOutId: string;
  accountInId: string;
  amount: number;
};

const CROSS_ACCOUNT_METHODS = new Set(["PIX", "TED_DOC"]);

function dayEpoch(occurredAt: string): number | null {
  const match = String(occurredAt ?? "").match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (match) {
    return Date.UTC(Number(match[1]), Number(match[2]) - 1, Number(match[3])) / 86_400_000;
  }
  const parsed = Date.parse(String(occurredAt ?? ""));
  if (!Number.isFinite(parsed)) return null;
  return Math.floor(parsed / 86_400_000);
}

/**
 * Encontra pares únicos e não ambíguos de transferência entre contas próprias:
 * saída EXPENSE (PIX/TED_DOC) na conta A ↔ entrada INCOME (PIX/TED_DOC) na
 * conta B ≠ A, mesmo valor exato (tolerância R$ 0,00) e data a até ±1 dia.
 * Só converte quando cada ponta possui exatamente um candidato correspondente.
 *
 * Regras de segurança contra falsos positivos:
 * - ambas as pontas precisam de `accountId` não vazio e **diferente** (o par
 *   nunca casa duas transações da mesma conta/extrato);
 * - lançamentos com `manualTypeOverride` são ignorados;
 * - `transferGroupId` existente e ambiguidades (mais de um candidato) também
 *   impedem a conversão.
 */
export function findCrossAccountTransferPairs(
  transactions: CrossAccountTransferCandidate[],
): CrossAccountTransferPair[] {
  const eligible = transactions.filter((tx) => {
    if (typeof tx.accountId !== "string" || tx.accountId.trim().length === 0) return false;
    if (tx.manualTypeOverride) return false;
    if (tx.transferGroupId) return false;
    if (tx.type !== "EXPENSE" && tx.type !== "INCOME") return false;
    const method = normalizePaymentMethod(tx.paymentMethod);
    if (!method || !CROSS_ACCOUNT_METHODS.has(method)) return false;
    if (!Number.isFinite(tx.amount) || tx.amount <= 0) return false;
    return dayEpoch(tx.occurredAt) !== null;
  });

  const outs = eligible.filter((tx) => tx.type === "EXPENSE");
  const ins = eligible.filter((tx) => tx.type === "INCOME");
  if (outs.length === 0 || ins.length === 0) return [];

  const matches = (out: CrossAccountTransferCandidate, incoming: CrossAccountTransferCandidate) => {
    if (out.accountId === incoming.accountId) return false;
    if (Math.round(out.amount * 100) !== Math.round(incoming.amount * 100)) return false;
    const outDay = dayEpoch(out.occurredAt)!;
    const inDay = dayEpoch(incoming.occurredAt)!;
    return Math.abs(outDay - inDay) <= CROSS_ACCOUNT_TRANSFER_WINDOW_DAYS;
  };

  const outCandidates = new Map<string, CrossAccountTransferCandidate[]>();
  const inCandidates = new Map<string, CrossAccountTransferCandidate[]>();
  for (const out of outs) {
    const list = ins.filter((incoming) => matches(out, incoming));
    outCandidates.set(out.id, list);
  }
  for (const incoming of ins) {
    const list = outs.filter((out) => matches(out, incoming));
    inCandidates.set(incoming.id, list);
  }

  const usedOut = new Set<string>();
  const usedIn = new Set<string>();
  const pairs: CrossAccountTransferPair[] = [];
  const sortedOuts = outs.slice().sort((a, b) =>
    `${a.occurredAt}|${a.id}`.localeCompare(`${b.occurredAt}|${b.id}`),
  );
  for (const out of sortedOuts) {
    if (usedOut.has(out.id)) continue;
    const candidates = outCandidates.get(out.id) ?? [];
    if (candidates.length !== 1) continue;
    const incoming = candidates[0]!;
    if (usedIn.has(incoming.id)) continue;
    const reverse = inCandidates.get(incoming.id) ?? [];
    if (reverse.length !== 1) continue;
    usedOut.add(out.id);
    usedIn.add(incoming.id);
    pairs.push({
      outId: out.id,
      inId: incoming.id,
      accountOutId: out.accountId!,
      accountInId: incoming.accountId!,
      amount: Number(out.amount.toFixed(2)),
    });
  }
  return pairs;
}
