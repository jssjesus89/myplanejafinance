import { describe, expect, it } from "vitest";
import {
  buildEvolutionReport,
  buildFinancialTips,
  buildMonthlySeries,
  FINANCIAL_BEST_PRACTICES,
} from "@/lib/finance/evolution";
import type {
  Account,
  Debt,
  Investment,
  MonthlySnapshot,
  Transaction,
} from "@/lib/types";

const now = new Date("2026-03-15T12:00:00.000Z");

const transaction = (overrides: Partial<Transaction>): Transaction => ({
  id: `t-${Math.random()}`,
  type: "EXPENSE",
  description: "Teste",
  merchant: null,
  amount: 100,
  occurredAt: "2026-03-10T12:00:00.000Z",
  categoryId: null,
  category: null,
  isReimbursable: false,
  reimbursementStatus: "NONE",
  installmentCurrent: null,
  installmentTotal: null,
  source: "MANUAL",
  createdAt: "2026-03-10T12:00:00.000Z",
  ...overrides,
});

const debt = (overrides: Partial<Debt>): Debt => ({
  id: `d-${Math.random()}`,
  name: "Dívida",
  kind: "OTHER",
  outstandingBalance: 10_000,
  payoffBalance: 10_000,
  onTimeBalance: 12_000,
  installmentAmount: 500,
  monthlyRate: 0.02,
  totalInstallments: 24,
  paidInstallments: 12,
  creditLimit: null,
  isActive: true,
  cetMonthly: 0.02,
  ...overrides,
});

const account: Account = {
  id: "a1",
  name: "Conta",
  kind: "checking",
  balance: 2_000,
  overdraftLimit: 5_000,
  monthlyRate: 0.08,
};

const investment = (overrides: Partial<Investment>): Investment => ({
  id: `inv-${Math.random()}`,
  name: "Tesouro",
  kind: "TESOURO",
  principal: 10_000,
  currentValue: 11_000,
  monthlyContribution: 500,
  startedAt: "2025-01-01T12:00:00.000Z",
  isActive: true,
  ...overrides,
});

const snapshot = (overrides: Partial<MonthlySnapshot>): MonthlySnapshot => ({
  month: "2026-01",
  income: 8_000,
  expenses: 5_000,
  freeCashFlow: 3_000,
  savingsRate: 0.375,
  debtBalance: 120_000,
  debtPayments: 2_500,
  investmentBalance: 20_000,
  netWorth: 50_000,
  reserveMonths: 4,
  ...overrides,
});

describe("evolução mensal", () => {
  it("monta 12 meses com receitas, despesas, fluxo e poupança", () => {
    const series = buildMonthlySeries({
      transactions: [
        transaction({ type: "INCOME", amount: 8_000, occurredAt: "2026-03-05T12:00:00.000Z" }),
        transaction({ type: "EXPENSE", amount: 5_000, occurredAt: "2026-03-08T12:00:00.000Z" }),
        transaction({ type: "INCOME", amount: 7_500, occurredAt: "2026-02-05T12:00:00.000Z" }),
        transaction({ type: "EXPENSE", amount: 5_500, occurredAt: "2026-02-08T12:00:00.000Z" }),
      ],
      debts: [debt({})],
      accounts: [account],
      refundPocket: 9_000,
      investments: [investment({})],
      snapshots: [],
      months: 12,
      now,
    });

    expect(series).toHaveLength(12);
    const february = series.find((month) => month.month === "2026-02")!;
    const march = series.find((month) => month.month === "2026-03")!;

    expect(february.income).toBe(7_500);
    expect(february.expenses).toBe(5_500);
    expect(february.freeCashFlow).toBe(2_000);
    expect(february.savingsRate).toBeCloseTo(2_000 / 7_500, 4);
    expect(march.income).toBe(8_000);
    expect(march.freeCashFlow).toBe(3_000);
    expect(march.deltas.income.direction).toBe("up");
    expect(march.deltas.expenses.direction).toBe("down");
    expect(march.debtBalance).toBe(10_000);
    expect(march.investmentBalance).toBe(11_000);
    expect(march.hasSnapshot).toBe(false);
  });

  it("usa snapshots para saldos históricos e não inventa meses sem dados", () => {
    const series = buildMonthlySeries({
      transactions: [],
      debts: [],
      accounts: [],
      refundPocket: 0,
      investments: [],
      snapshots: [snapshot({ month: "2026-01" })],
      months: 6,
      now,
    });

    const january = series.find((month) => month.month === "2026-01")!;
    const february = series.find((month) => month.month === "2026-02")!;

    expect(january.hasSnapshot).toBe(true);
    expect(january.debtBalance).toBe(120_000);
    expect(january.investmentBalance).toBe(20_000);
    expect(february.hasSnapshot).toBe(false);
    expect(february.debtBalance).toBeNull();
    expect(february.hasData).toBe(false);
    expect(february.status).toBe("ATENCAO");
  });

  it("exclui TRANSFER, REFUND e lançamentos futuros do fluxo", () => {
    const series = buildMonthlySeries({
      transactions: [
        transaction({ type: "INCOME", amount: 5_000, occurredAt: "2026-03-05T12:00:00.000Z" }),
        transaction({ type: "EXPENSE", amount: 1_000, occurredAt: "2026-03-06T12:00:00.000Z" }),
        transaction({ type: "TRANSFER", amount: 2_000, occurredAt: "2026-03-07T12:00:00.000Z" }),
        transaction({ type: "REFUND", amount: 300, occurredAt: "2026-03-08T12:00:00.000Z" }),
        transaction({ type: "EXPENSE", amount: 4_000, occurredAt: "2026-03-20T12:00:00.000Z" }),
      ],
      debts: [debt({ payoffBalance: 10_000 })],
      accounts: [account],
      refundPocket: 9_000,
      investments: [investment({ currentValue: 11_000 })],
      snapshots: [],
      now,
    });

    const current = series.at(-1)!;
    expect(current.income).toBe(5_000);
    expect(current.expenses).toBe(1_000);
    expect(current.freeCashFlow).toBe(4_000);
    expect(current.savingsRate).toBeCloseTo(0.8, 4);
    // conta + cofre + investimentos - dívidas
    expect(current.netWorth).toBe(2_000 + 9_000 + 11_000 - 10_000);
  });

  it("classifica mês saudável e mês crítico", () => {
    const healthy = buildMonthlySeries({
      transactions: [
        transaction({ type: "INCOME", amount: 10_000, occurredAt: "2026-03-05T12:00:00.000Z" }),
        transaction({ type: "EXPENSE", amount: 4_000, occurredAt: "2026-03-08T12:00:00.000Z" }),
      ],
      debts: [debt({ payoffBalance: 5_000, installmentAmount: 500, cetMonthly: 0.01 })],
      accounts: [account],
      refundPocket: 30_000,
      investments: [investment({})],
      snapshots: [],
      now,
    });
    expect(healthy.at(-1)?.status).toBe("SAUDAVEL");

    const critical = buildMonthlySeries({
      transactions: [
        transaction({ type: "INCOME", amount: 3_000, occurredAt: "2026-03-05T12:00:00.000Z" }),
        transaction({ type: "EXPENSE", amount: 5_000, occurredAt: "2026-03-08T12:00:00.000Z" }),
      ],
      debts: [debt({ payoffBalance: 60_000, installmentAmount: 2_000 })],
      accounts: [{ ...account, balance: -3_000 }],
      refundPocket: 0,
      investments: [],
      snapshots: [],
      now,
    });
    expect(critical.at(-1)?.status).toBe("CRITICO");
  });

  it("gera relatório com status geral, comparações e dicas", () => {
    const report = buildEvolutionReport({
      transactions: [
        transaction({ type: "INCOME", amount: 3_000, occurredAt: "2026-03-05T12:00:00.000Z" }),
        transaction({ type: "EXPENSE", amount: 4_800, occurredAt: "2026-03-08T12:00:00.000Z" }),
      ],
      debts: [debt({ cetMonthly: 0.09, installmentAmount: 2_000 })],
      accounts: [account],
      refundPocket: 1_000,
      investments: [],
      snapshots: [],
      months: 6,
      now,
    });

    expect(report.months).toHaveLength(6);
    expect(report.overall.status).toBe("CRITICO");
    expect(report.comparisons.last3.income.absolute).not.toBeUndefined();
    expect(report.tips.some((tip) => tip.id === "toxic-debt")).toBe(true);
    expect(report.tips.some((tip) => tip.id === "low-savings")).toBe(true);
    expect(report.tips.some((tip) => tip.id === "low-reserve")).toBe(true);
  });

  it("usa a biblioteca de boas práticas quando faltam dados", () => {
    const tips = buildFinancialTips({ series: [], debts: [], investments: [] });
    expect(tips[0].id).toBe("start-import");
    expect(tips.length).toBeGreaterThanOrEqual(3);
    expect(FINANCIAL_BEST_PRACTICES.length).toBeGreaterThanOrEqual(8);
  });
});
