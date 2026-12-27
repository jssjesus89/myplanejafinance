/**
 * Serviço server-side de snapshots mensais.
 *
 * Consolida o mês corrente após importações/reset e reconstrói o histórico
 * apenas para meses sem snapshot, sem inventar saldos de dívida/investimento.
 */
import { computeMetrics, debtInstallments, isFutureTransaction, sum } from "@/lib/finance";
import { monthKey } from "@/lib/utils";
import {
  getAccounts,
  getDebts,
  getInvestments,
  getMonthlySnapshots,
  getRecurring,
  getRefundPocket,
  getTransactions,
  upsertMonthlySnapshot,
} from "@/lib/repository";
import type { MonthlySnapshot, Transaction } from "@/lib/types";

function cashFlowForMonth(transactions: Transaction[], month: string, now: Date) {
  const rows = transactions.filter(
    (transaction) =>
      monthKey(transaction.occurredAt) === month &&
      !isFutureTransaction(transaction.occurredAt, now),
  );
  const income = sum(rows.filter((row) => row.type === "INCOME").map((row) => row.amount));
  const expenses = sum(rows.filter((row) => row.type === "EXPENSE").map((row) => row.amount));
  const freeCashFlow = income - expenses;
  return {
    income: Number(income.toFixed(2)),
    expenses: Number(expenses.toFixed(2)),
    freeCashFlow: Number(freeCashFlow.toFixed(2)),
    savingsRate: income > 0 ? Number((freeCashFlow / income).toFixed(6)) : 0,
  };
}

export async function syncCurrentSnapshot(userId: string, now = new Date()): Promise<MonthlySnapshot> {
  const [transactions, debts, accounts, recurring, refundPocket, investments] = await Promise.all([
    getTransactions(userId, { limit: 5000 }),
    getDebts(userId),
    getAccounts(userId),
    getRecurring(userId),
    getRefundPocket(userId),
    getInvestments(userId),
  ]);

  const month = monthKey(now);
  const flow = cashFlowForMonth(transactions, month, now);
  const metrics = computeMetrics({
    transactions,
    debts,
    accounts,
    recurring,
    refundPocket,
    investments,
    now,
  });
  const investmentBalance = Number(
    sum(investments.filter((investment) => investment.isActive).map((investment) => investment.currentValue)).toFixed(2),
  );

  const snapshot: MonthlySnapshot = {
    month,
    ...flow,
    debtBalance: Number(metrics.totalDebt.toFixed(2)),
    debtPayments: Number(debtInstallments(debts).toFixed(2)),
    investmentBalance,
    netWorth: Number(metrics.netWorth.toFixed(2)),
    reserveMonths:
      flow.expenses > 0 ? Number((refundPocket / flow.expenses).toFixed(2)) : null,
  };

  await upsertMonthlySnapshot(userId, snapshot);
  return snapshot;
}

export async function rebuildMonthlySnapshots(userId: string, now = new Date()) {
  const [transactions, debts, accounts, recurring, refundPocket, investments, existing] =
    await Promise.all([
      getTransactions(userId, { limit: 5000 }),
      getDebts(userId),
      getAccounts(userId),
      getRecurring(userId),
      getRefundPocket(userId),
      getInvestments(userId),
      getMonthlySnapshots(userId, 120),
    ]);

  const existingByMonth = new Map(existing.map((snapshot) => [snapshot.month, snapshot]));
  const months = new Set<string>([monthKey(now)]);
  // Meses que já possuem snapshot também entram na reconstrução: ao mover um
  // lançamento para outro mês (edição de data), o mês de origem precisa ter o
  // fluxo de caixa zerado/recalculado em vez de manter valores obsoletos.
  for (const snapshot of existing) months.add(snapshot.month);
  for (const transaction of transactions) {
    if (isFutureTransaction(transaction.occurredAt, now)) continue;
    months.add(monthKey(transaction.occurredAt));
  }

  const ordered = Array.from(months).sort().slice(-36);
  const currentMonth = monthKey(now);
  const metrics = computeMetrics({
    transactions,
    debts,
    accounts,
    recurring,
    refundPocket,
    investments,
    now,
  });
  const investmentBalance = Number(
    sum(investments.filter((investment) => investment.isActive).map((investment) => investment.currentValue)).toFixed(2),
  );

  for (const month of ordered) {
    const flow = cashFlowForMonth(transactions, month, now);
    const isCurrent = month === currentMonth;
    const previous = existingByMonth.get(month);

    if (previous && !isCurrent) {
      // Preserva saldos históricos (dívida, investimentos, patrimônio e
      // reserva) e atualiza somente o fluxo de caixa quando uma conciliação
      // retroativa (ex.: pagamento de fatura EXPENSE → TRANSFER) muda o mês.
      const unchanged =
        Math.abs(previous.income - flow.income) < 0.005 &&
        Math.abs(previous.expenses - flow.expenses) < 0.005 &&
        Math.abs(previous.freeCashFlow - flow.freeCashFlow) < 0.005 &&
        Math.abs(previous.savingsRate - flow.savingsRate) < 0.000001;
      if (unchanged) continue;
      await upsertMonthlySnapshot(userId, { ...previous, ...flow });
      continue;
    }

    await upsertMonthlySnapshot(userId, {
      month,
      ...flow,
      debtBalance: isCurrent ? Number(metrics.totalDebt.toFixed(2)) : null,
      debtPayments: isCurrent ? Number(debtInstallments(debts).toFixed(2)) : null,
      investmentBalance: isCurrent ? investmentBalance : null,
      netWorth: isCurrent ? Number(metrics.netWorth.toFixed(2)) : null,
      reserveMonths:
        isCurrent && flow.expenses > 0
          ? Number((refundPocket / flow.expenses).toFixed(2))
          : null,
    });
  }
}
