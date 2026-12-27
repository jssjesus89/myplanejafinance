/**
 * Períodos de análise do Dashboard (conta corrente e cartão).
 * Funções puras, usadas no servidor e nos testes.
 */
import type { Transaction } from "@/lib/types";
import { civilDateInBrazil } from "@/lib/date";
import { isFutureTransaction } from "@/lib/finance";
import { addMonths, monthKey, monthLabel } from "@/lib/utils";

export const DAY_WINDOWS = [15, 30, 45, 60, 75, 90, 105, 120, 135, 150, 165, 180] as const;
export type DayWindow = (typeof DAY_WINDOWS)[number];

export type DatePeriod = {
  key: string;
  start: string; // YYYY-MM-DD
  end: string; // YYYY-MM-DD
  label: string;
  month?: string;
  days?: number;
  range?: "current" | "last";
};

export type BankPeriodInput = {
  month?: string;
  range?: "current" | "last";
  days?: number;
};

const iso = (date: Date) =>
  `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;

const monthLabelFull = (month: string) => {
  const [year, monthNumber] = month.split("-").map(Number);
  return new Intl.DateTimeFormat("pt-BR", { month: "long", year: "numeric" }).format(
    new Date(year, monthNumber - 1, 1, 12),
  );
};

export function resolveBankPeriod(input?: BankPeriodInput, now = new Date()): DatePeriod {
  const days = input?.days;
  if (days && (DAY_WINDOWS as readonly number[]).includes(days)) {
    const end = new Date(now.getFullYear(), now.getMonth(), now.getDate(), 23, 59, 59, 999);
    const start = new Date(end);
    start.setDate(start.getDate() - (days - 1));
    start.setHours(0, 0, 0, 0);
    return {
      key: `days-${days}`,
      start: iso(start),
      end: iso(end),
      label: `Últimos ${days} dias`,
      days,
    };
  }

  if (input?.range === "last" || input?.range === "current") {
    const offset = input.range === "last" ? -1 : 0;
    const base = addMonths(now, offset);
    const start = new Date(base.getFullYear(), base.getMonth(), 1);
    const end = new Date(base.getFullYear(), base.getMonth() + 1, 0, 23, 59, 59, 999);
    const month = monthKey(start);
    return {
      key: input.range,
      start: iso(start),
      end: iso(end),
      label: monthLabelFull(month),
      month,
      range: input.range,
    };
  }

  const selected =
    input?.month && /^\d{4}-\d{2}$/.test(input.month) ? input.month : monthKey(now);
  const [year, monthNumber] = selected.split("-").map(Number);
  const start = new Date(year, monthNumber - 1, 1);
  const end = new Date(year, monthNumber, 0, 23, 59, 59, 999);
  return {
    key: selected,
    start: iso(start),
    end: iso(end),
    label: monthLabelFull(selected),
    month: selected,
  };
}

export function isWithinPeriod(date: string | Date, period: { start: string; end: string }) {
  const day = civilDateInBrazil(date);
  if (!day) return false;
  const start = period.start.slice(0, 10);
  const end = period.end.slice(0, 10);
  return day >= start && day <= end;
}

export function periodTransactions(
  transactions: Transaction[],
  period: { start: string; end: string },
  now = new Date(),
) {
  return transactions
    .filter(
      (transaction) =>
        (transaction.type === "INCOME" || transaction.type === "EXPENSE") &&
        isWithinPeriod(transaction.occurredAt, period) &&
        !isFutureTransaction(transaction.occurredAt, now),
    )
    .sort((a, b) => b.occurredAt.localeCompare(a.occurredAt));
}

/**
 * Lançamentos do período para a tabela detalhada (inclui TRANSFER/REFUND
 * para exibir conciliações). Resumos e gráficos continuam usando apenas
 * INCOME/EXPENSE via `summarizeTransactions`/`buildPeriodCashflow`.
 */
export function periodActivityTransactions(
  transactions: Transaction[],
  period: { start: string; end: string },
  now = new Date(),
) {
  return transactions
    .filter(
      (transaction) =>
        (transaction.type === "INCOME" ||
          transaction.type === "EXPENSE" ||
          transaction.type === "TRANSFER" ||
          transaction.type === "REFUND") &&
        isWithinPeriod(transaction.occurredAt, period) &&
        !isFutureTransaction(transaction.occurredAt, now),
    )
    .sort((a, b) => b.occurredAt.localeCompare(a.occurredAt));
}

export function summarizeTransactions(transactions: Transaction[]) {
  // Somas em centavos inteiros: mesma precisão do drill-down e dos cards.
  let incomeCents = 0;
  let expensesCents = 0;
  for (const transaction of transactions) {
    const cents = Number.isFinite(transaction.amount) ? Math.round(transaction.amount * 100) : 0;
    if (transaction.type === "INCOME") incomeCents += cents;
    else if (transaction.type === "EXPENSE") expensesCents += cents;
  }
  return {
    income: incomeCents / 100,
    expenses: expensesCents / 100,
    net: (incomeCents - expensesCents) / 100,
  };
}

/** Fluxo mensal restrito ao período filtrado (não usa os últimos 6 meses fixos). */
export function buildPeriodCashflow(transactions: Transaction[]) {
  const buckets = new Map<string, { receitas: number; despesas: number; trabalho: number }>();
  for (const transaction of transactions) {
    const key = monthKey(transaction.occurredAt);
    const bucket = buckets.get(key) ?? { receitas: 0, despesas: 0, trabalho: 0 };
    if (transaction.type === "INCOME") bucket.receitas += transaction.amount;
    if (transaction.type === "EXPENSE") {
      bucket.despesas += transaction.amount;
      if (transaction.isReimbursable) bucket.trabalho += transaction.amount;
    }
    buckets.set(key, bucket);
  }
  return Array.from(buckets.entries())
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([key, value]) => ({
      month: monthLabel(key),
      monthKey: key,
      receitas: Number(value.receitas.toFixed(2)),
      despesas: Number(value.despesas.toFixed(2)),
      trabalho: Number(value.trabalho.toFixed(2)),
    }));
}
