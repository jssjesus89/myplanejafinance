import { describe, expect, it } from "vitest";
import {
  annualFromMonthly,
  classifyDebt,
  classifyDebts,
  levelForRate,
} from "@/lib/finance/debt-classifier";
import type { Account, Debt } from "@/lib/types";

const debt = (overrides: Partial<Debt>): Debt => ({
  id: "d1",
  name: "Dívida",
  kind: "OTHER",
  outstandingBalance: 10_000,
  payoffBalance: 9_500,
  onTimeBalance: 12_000,
  installmentAmount: 500,
  monthlyRate: 0.02,
  totalInstallments: 24,
  paidInstallments: 12,
  creditLimit: null,
  isActive: true,
  ...overrides,
});

describe("classificador técnico de dívidas", () => {
  it("classifica por faixas de CET (N1–N4)", () => {
    expect(levelForRate(0.06)).toBe(1);
    expect(levelForRate(0.051)).toBe(1);
    expect(levelForRate(0.05)).toBe(2);
    expect(levelForRate(0.03)).toBe(2);
    expect(levelForRate(0.019)).toBe(3);
    expect(levelForRate(0.015)).toBe(3);
    expect(levelForRate(0.01)).toBe(3);
    expect(levelForRate(0.0099)).toBe(4);
  });

  it("converte taxa mensal em anual composta", () => {
    expect(annualFromMonthly(0.01)).toBeCloseTo(Math.pow(1.01, 12) - 1, 6);
  });

  it("calcula CET, spread vs. CDI líquido e comprometimento da renda", () => {
    const item = classifyDebt({
      debt: debt({ monthlyRate: 0.03, installmentAmount: 900 }),
      monthlyIncome: 6_000,
      cdiMonthly: 0.011,
      cdiAnnual: 0.14,
    });

    expect(item.level).toBe(2);
    expect(item.cetMonthly).toBeCloseTo(0.03, 6);
    expect(item.cetAnnual).toBeCloseTo(Math.pow(1.03, 12) - 1, 6);
    expect(item.cdiNetMonthly).toBeCloseTo(0.011 * 0.85, 6);
    expect(item.spreadMonthly).toBeCloseTo(0.03 - 0.011 * 0.85, 6);
    expect(item.incomeCommitment).toBeCloseTo(900 / 6000, 6);
    expect(item.monthlyInterestCost).toBeCloseTo(9_500 * 0.03, 2);
  });

  it("sintetiza cheque especial a partir de conta negativa", () => {
    const accounts: Account[] = [
      { id: "a1", name: "Conta Corrente", kind: "checking", balance: -2_000, overdraftLimit: 5_000, monthlyRate: 0.08 },
    ];
    const result = classifyDebts({
      accounts,
      debts: [],
      monthlyIncome: 8_000,
      cdiMonthly: 0.011,
    });

    expect(result.items).toHaveLength(1);
    const overdraft = result.items[0];
    expect(overdraft.kind).toBe("OVERDRAFT");
    expect(overdraft.origin).toBe("ACCOUNT");
    expect(overdraft.level).toBe(1);
    expect(overdraft.balance).toBe(2_000);
  });

  it("ordena a fila Avalanche pelo maior CET", () => {
    const result = classifyDebts({
      accounts: [],
      debts: [
        debt({ id: "n4", name: "Imóvel", kind: "REAL_ESTATE", monthlyRate: 0.008 }),
        debt({ id: "n1", name: "Cartão", kind: "CREDIT_CARD", monthlyRate: 0.09 }),
        debt({ id: "n3", name: "Carro", kind: "VEHICLE", monthlyRate: 0.015 }),
      ],
      monthlyIncome: 10_000,
      cdiMonthly: 0.011,
    });

    expect(result.items.map((item) => item.id)).toEqual(["n1", "n3", "n4"]);
    expect(result.avalanche[0].id).toBe("n1");
    expect(result.avalanche[0].avalancheOrder).toBe(1);
    expect(result.avalanche[2].avalancheOrder).toBe(3);
  });

  it("agrega totais e dívidas tóxicas", () => {
    const result = classifyDebts({
      accounts: [],
      debts: [
        debt({ id: "n1", kind: "CREDIT_CARD", monthlyRate: 0.09, payoffBalance: 1_000, onTimeBalance: 1_200 }),
        debt({ id: "n4", kind: "REAL_ESTATE", monthlyRate: 0.008, payoffBalance: 100_000, onTimeBalance: 120_000 }),
      ],
      monthlyIncome: 10_000,
      cdiMonthly: 0.011,
      cdiAnnual: 0.14,
    });

    expect(result.totals.totalBalance).toBeCloseTo(101_000, 2);
    expect(result.totals.totalPresent).toBeCloseTo(101_000, 2);
    expect(result.totals.totalFuture).toBeCloseTo(121_200, 2);
    expect(result.totals.toxicsBalance).toBeCloseTo(1_000, 2);
    expect(result.cdiNetMonthly).toBeCloseTo(0.011 * 0.85, 6);
  });

  it("não financia dívida de nível 4 acima do CDI", () => {
    const result = classifyDebts({
      accounts: [],
      debts: [debt({ id: "n4", kind: "REAL_ESTATE", monthlyRate: 0.008 })],
      monthlyIncome: 10_000,
      cdiMonthly: 0.011,
    });
    expect(result.items[0].level).toBe(4);
    expect(result.items[0].spreadMonthly).toBeLessThan(0);
  });
});
