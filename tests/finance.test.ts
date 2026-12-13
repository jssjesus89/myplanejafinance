import { describe, expect, it } from "vitest";
import {
  computeMetrics,
  parseAmount,
  passwordAgeDays,
  sum,
  totalOutstanding,
} from "@/lib/finance";
import type { Account, Debt, RecurringExpense, Transaction } from "@/lib/types";

const now = new Date("2026-01-15T12:00:00.000Z");

const transaction = (overrides: Partial<Transaction>): Transaction => ({
  id: "t1",
  type: "EXPENSE",
  description: "Teste",
  merchant: null,
  amount: 100,
  occurredAt: "2026-01-10T12:00:00.000Z",
  categoryId: null,
  category: null,
  isReimbursable: false,
  reimbursementStatus: "NONE",
  installmentCurrent: null,
  installmentTotal: null,
  source: "MANUAL",
  createdAt: "2026-01-10T12:00:00.000Z",
  ...overrides,
});

const debt = (overrides: Partial<Debt>): Debt => ({
  id: "d1",
  name: "Financiamento",
  kind: "VEHICLE",
  outstandingBalance: 10_000,
  payoffBalance: 9_500,
  onTimeBalance: 10_000,
  installmentAmount: 500,
  monthlyRate: 0.01,
  totalInstallments: 24,
  paidInstallments: 12,
  creditLimit: null,
  isActive: true,
  ...overrides,
});

describe("motor financeiro", () => {
  it("soma valores", () => {
    expect(sum([1, 2, 3.5])).toBe(6.5);
    expect(sum([])).toBe(0);
  });

  it("calcula saldo devedor ativo", () => {
    expect(totalOutstanding([debt({}), debt({ id: "d2", isActive: false })])).toBe(9_500);
  });

  it("calcula métricas do mês corrente", () => {
    const transactions: Transaction[] = [
      transaction({ id: "i1", type: "INCOME", amount: 10_000 }),
      transaction({ id: "e1", amount: 2_000 }),
      transaction({
        id: "e2",
        amount: 1_000,
        isReimbursable: true,
        reimbursementStatus: "PENDING",
      }),
      transaction({ id: "old", amount: 9_999, occurredAt: "2025-12-01T12:00:00.000Z" }),
    ];
    const accounts: Account[] = [
      { id: "a1", name: "Conta", kind: "checking", balance: 5_000, overdraftLimit: null, monthlyRate: 0 },
    ];
    const recurring: RecurringExpense[] = [
      {
        id: "r1",
        name: "Seguro",
        amount: 200,
        frequency: "monthly",
        alertLevel: "keep",
        categoryId: null,
        isActive: true,
      },
    ];

    const metrics = computeMetrics({
      transactions,
      debts: [debt({})],
      accounts,
      recurring,
      refundPocket: 300,
      now,
    });

    expect(metrics.monthlyIncome).toBe(10_000);
    expect(metrics.monthlyExpenses).toBe(3_000);
    expect(metrics.freeCashFlow).toBe(7_000);
    expect(metrics.totalDebt).toBe(9_500);
    expect(metrics.netWorth).toBe(-4_200);
    expect(metrics.reimbursementsPending).toBe(1_000);
    expect(metrics.incomeCommitment).toBeCloseTo(0.07, 5);
    expect(metrics.savingsRate).toBeCloseTo(0.7, 5);
  });

  it("interpreta valores em formato brasileiro", () => {
    expect(parseAmount("R$ 1.234,56")).toBe(1234.56);
    expect(parseAmount("1.234,56")).toBe(1234.56);
    expect(parseAmount("1234,56")).toBe(1234.56);
  });

  it("inclui investimentos no patrimônio e protege divisão por zero", () => {
    const metrics = computeMetrics({
      transactions: [transaction({ amount: 500 })],
      debts: [debt({})],
      accounts: [
        { id: "a1", name: "Conta", kind: "checking", balance: 5_000, overdraftLimit: null, monthlyRate: 0 },
      ],
      recurring: [],
      refundPocket: 300,
      investments: [
        {
          id: "inv-1",
          name: "Tesouro",
          kind: "TESOURO",
          principal: 1_000,
          currentValue: 1_100,
          monthlyContribution: 100,
          startedAt: "2026-01-01T12:00:00.000Z",
          isActive: true,
        },
      ],
      now,
    });

    expect(metrics.netWorth).toBe(-3_100);
    expect(metrics.incomeCommitment).toBe(0);
    expect(metrics.savingsRate).toBe(0);
    expect(Number.isFinite(metrics.netWorth)).toBe(true);
  });

  it("ignora TRANSFER, REFUND e lançamentos futuros nas métricas", () => {
    const metrics = computeMetrics({
      transactions: [
        transaction({ id: "i1", type: "INCOME", amount: 1_000 }),
        transaction({ id: "e1", amount: 200 }),
        transaction({ id: "tr", type: "TRANSFER", amount: 5_000 }),
        transaction({ id: "rf", type: "REFUND", amount: 300 }),
        transaction({
          id: "future",
          amount: 9_000,
          occurredAt: "2026-01-20T12:00:00.000Z",
        }),
      ],
      debts: [],
      accounts: [
        { id: "a1", name: "Conta", kind: "checking", balance: 0, overdraftLimit: null, monthlyRate: 0 },
      ],
      recurring: [],
      refundPocket: 0,
      now,
    });

    expect(metrics.monthlyIncome).toBe(1_000);
    expect(metrics.monthlyExpenses).toBe(200);
    expect(metrics.freeCashFlow).toBe(800);
  });

  it("calcula idade da senha em dias", () => {
    expect(passwordAgeDays("2026-01-01T12:00:00.000Z", now)).toBe(14);
    expect(passwordAgeDays(new Date("2026-01-15T12:00:00.000Z"), now)).toBe(0);
  });
});
