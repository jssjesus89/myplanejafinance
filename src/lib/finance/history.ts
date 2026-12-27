/**
 * Histórico de meses do Dashboard (seletor "Meses anteriores").
 *
 * Funções puras: combinam transações, faturas de cartão, holerites e
 * MonthlySnapshots para montar o farol de saúde financeira, a variação MoM e
 * o saldo acumulado até o fim de um mês retroativo.
 */
import { civilDateInBrazil } from "@/lib/date";
import { isFutureTransaction } from "@/lib/finance";
import { normalizePaymentMethod } from "@/lib/finance/payment-method";
import { periodTransactions, resolveBankPeriod, summarizeTransactions } from "@/lib/finance/periods";
import type {
  CreditCardStatement,
  DashboardMonthHistory,
  DashboardPeriodComparison,
  MonthlySnapshot,
  Payslip,
  SnapshotHealthStatus,
  Transaction,
} from "@/lib/types";
import { addMonths, monthKey } from "@/lib/utils";

const round2 = (value: number) => Number(value.toFixed(2));

const MONTHS_FULL = [
  "Janeiro",
  "Fevereiro",
  "Março",
  "Abril",
  "Maio",
  "Junho",
  "Julho",
  "Agosto",
  "Setembro",
  "Outubro",
  "Novembro",
  "Dezembro",
];

const MONTHS_SHORT = [
  "Jan",
  "Fev",
  "Mar",
  "Abr",
  "Mai",
  "Jun",
  "Jul",
  "Ago",
  "Set",
  "Out",
  "Nov",
  "Dez",
];

export function monthFullLabel(month: string): string {
  const [year, monthNumber] = month.split("-").map(Number);
  const name = MONTHS_FULL[monthNumber - 1] ?? month;
  return `${name}/${year}`;
}

export function monthShortLabel(month: string): string {
  const [year, monthNumber] = month.split("-").map(Number);
  const name = MONTHS_SHORT[monthNumber - 1] ?? month;
  return `${name}/${year}`;
}

export function monthShortName(monthNumber: number): string {
  return MONTHS_SHORT[monthNumber - 1] ?? String(monthNumber);
}

export function shiftMonth(month: string, delta: number): string {
  const [year, monthNumber] = month.split("-").map(Number);
  const base = new Date(year, monthNumber - 1, 1, 12);
  return monthKey(addMonths(base, delta));
}

export function isRetroactiveMonth(month: string | null | undefined, now = new Date()): boolean {
  if (!month) return false;
  return month < monthKey(now);
}

/** Farol objetivo derivado do MonthlySnapshot (ou do fluxo do mês). */
export function snapshotHealthStatus(input: {
  income: number;
  expenses: number;
  freeCashFlow: number;
  savingsRate: number;
}): SnapshotHealthStatus {
  if (input.freeCashFlow < -0.005) return "CRITICO";
  if (input.income <= 0 && input.expenses <= 0) return "SAUDAVEL";
  if (input.income > 0 && input.savingsRate >= 0.2) return "SAUDAVEL";
  return "ATENCAO";
}

export function buildMonthHistory(input: {
  transactions: Transaction[];
  statements: CreditCardStatement[];
  payslips: Payslip[];
  snapshots: MonthlySnapshot[];
  referenceMonth: string;
  now?: Date;
}): DashboardMonthHistory[] {
  const now = input.now ?? new Date();
  const currentMonth = monthKey(now);
  const snapshotByMonth = new Map(input.snapshots.map((snapshot) => [snapshot.month, snapshot]));
  const months = new Set<string>([currentMonth, input.referenceMonth]);
  const bankMonths = new Set<string>();
  const cardMonths = new Set<string>();
  const payslipMonths = new Set<string>();
  const flowByMonth = new Map<string, { income: number; expenses: number }>();

  for (const transaction of input.transactions) {
    const when = new Date(transaction.occurredAt);
    if (Number.isNaN(when.getTime()) || isFutureTransaction(transaction.occurredAt, now)) continue;
    const month = monthKey(when);
    months.add(month);
    const flow = flowByMonth.get(month) ?? { income: 0, expenses: 0 };
    if (transaction.type === "INCOME") flow.income += transaction.amount;
    else if (transaction.type === "EXPENSE") flow.expenses += transaction.amount;
    flowByMonth.set(month, flow);

    const method = normalizePaymentMethod(transaction.paymentMethod);
    if (!transaction.payslipId && method !== "CREDIT_CARD" && method !== "PAYROLL") {
      bankMonths.add(month);
    }
    if (transaction.type === "EXPENSE" && method === "CREDIT_CARD") {
      cardMonths.add(month);
    }
  }

  for (const statement of input.statements) {
    if (statement.referenceMonth) {
      months.add(statement.referenceMonth);
      cardMonths.add(statement.referenceMonth);
    }
    const dueMonth = monthKey(statement.dueDate);
    if (dueMonth) {
      months.add(dueMonth);
      cardMonths.add(dueMonth);
    }
  }

  for (const payslip of input.payslips) {
    if (payslip.referenceMonth) {
      months.add(payslip.referenceMonth);
      payslipMonths.add(payslip.referenceMonth);
    }
    const payMonth = monthKey(payslip.payDate);
    if (payMonth) {
      months.add(payMonth);
      payslipMonths.add(payMonth);
    }
  }

  for (const snapshot of input.snapshots) months.add(snapshot.month);

  return Array.from(months)
    .filter((month) => /^\d{4}-\d{2}$/.test(month) && month <= currentMonth)
    .sort((a, b) => b.localeCompare(a))
    .map((month) => {
      const snapshot = snapshotByMonth.get(month);
      const flow = flowByMonth.get(month) ?? { income: 0, expenses: 0 };
      let status: SnapshotHealthStatus | null = null;
      if (snapshot) {
        status = snapshotHealthStatus(snapshot);
      } else if (flow.income > 0 || flow.expenses > 0) {
        const freeCashFlow = round2(flow.income - flow.expenses);
        status = snapshotHealthStatus({
          income: round2(flow.income),
          expenses: round2(flow.expenses),
          freeCashFlow,
          savingsRate: flow.income > 0 ? freeCashFlow / flow.income : 0,
        });
      }
      return {
        month,
        hasBank: bankMonths.has(month),
        hasCard: cardMonths.has(month),
        hasPayslip: payslipMonths.has(month),
        hasSnapshot: Boolean(snapshot),
        status,
      };
    });
}

export function buildPeriodComparison(input: {
  period: { month?: string; start: string; end: string };
  current: { income: number; expenses: number };
  transactions: Transaction[];
  now?: Date;
}): DashboardPeriodComparison | null {
  if (!input.period.month) return null;
  const now = input.now ?? new Date();
  const previousMonth = shiftMonth(input.period.month, -1);
  const previousPeriod = resolveBankPeriod({ month: previousMonth }, now);
  const previousRows = periodTransactions(input.transactions, previousPeriod, now);
  const previous = summarizeTransactions(previousRows);

  const delta = (currentValue: number, previousValue: number) => {
    const absolute = round2(currentValue - previousValue);
    const percent =
      previousValue === 0 ? null : Number((absolute / Math.abs(previousValue)).toFixed(4));
    return { previous: round2(previousValue), absolute, percent };
  };

  return {
    previousMonth,
    previousLabel: monthFullLabel(previousMonth),
    hasPreviousData: previousRows.length > 0,
    income: delta(input.current.income, previous.income),
    expenses: delta(input.current.expenses, previous.expenses),
  };
}

/**
 * Saldo acumulado até o último dia do período: parte do saldo atual da conta
 * e desconta o fluxo líquido (entradas - saídas) posterior ao fechamento.
 */
export function accumulatedBalanceUntil(input: {
  transactions: Transaction[];
  currentBalance: number;
  periodEnd: string;
  now?: Date;
}): number {
  const now = input.now ?? new Date();
  const periodEnd = input.periodEnd.slice(0, 10);
  let netAfter = 0;
  for (const transaction of input.transactions) {
    const day = civilDateInBrazil(transaction.occurredAt);
    if (!day || day <= periodEnd || isFutureTransaction(transaction.occurredAt, now)) continue;
    if (transaction.type === "INCOME") netAfter += transaction.amount;
    else if (transaction.type === "EXPENSE") netAfter -= transaction.amount;
  }
  return round2(input.currentBalance - netAfter);
}
