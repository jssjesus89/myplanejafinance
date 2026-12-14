import { describe, expect, it } from "vitest";
import {
  DAY_WINDOWS,
  buildPeriodCashflow,
  periodTransactions,
  resolveBankPeriod,
  summarizeTransactions,
} from "@/lib/finance/periods";
import type { Transaction } from "@/lib/types";

const now = new Date("2026-12-13T12:00:00");

const transaction = (overrides: Partial<Transaction>): Transaction => ({
  id: `t-${Math.random()}`,
  type: "EXPENSE",
  description: "Teste",
  merchant: null,
  amount: 100,
  occurredAt: "2026-12-10T12:00:00.000Z",
  categoryId: null,
  category: null,
  isReimbursable: false,
  reimbursementStatus: "NONE",
  installmentCurrent: null,
  installmentTotal: null,
  source: "MANUAL",
  createdAt: "2026-12-10T12:00:00.000Z",
  ...overrides,
});

describe("filtros de período do extrato", () => {
  it("usa o mês corrente por padrão (1º ao último dia)", () => {
    const period = resolveBankPeriod(undefined, now);
    expect(period.start).toBe("2026-12-01");
    expect(period.end).toBe("2026-12-31");
    expect(period.month).toBe("2026-12");
    expect(period.label.toLowerCase()).toContain("dezembro");
  });

  it("calcula mês atual e último mês completo", () => {
    expect(resolveBankPeriod({ range: "current" }, now).start).toBe("2026-12-01");
    const last = resolveBankPeriod({ range: "last" }, now);
    expect(last.start).toBe("2026-11-01");
    expect(last.end).toBe("2026-11-30");
    expect(last.month).toBe("2026-11");
  });

  it("respeita um mês selecionado", () => {
    const period = resolveBankPeriod({ month: "2026-10" }, now);
    expect(period.start).toBe("2026-10-01");
    expect(period.end).toBe("2026-10-31");
    expect(period.month).toBe("2026-10");
  });

  it("suporta todas as janelas de 15 a 180 dias", () => {
    for (const days of DAY_WINDOWS) {
      const period = resolveBankPeriod({ days }, now);
      expect(period.key).toBe(`days-${days}`);
      expect(period.days).toBe(days);
      expect(period.start < period.end).toBe(true);
      const start = new Date(`${period.start}T00:00:00`);
      const end = new Date(`${period.end}T23:59:59`);
      const diff = Math.round((end.getTime() - start.getTime()) / 86_400_000);
      expect(diff).toBe(days);
    }
  });

  it("filtra entradas/saídas e ignora transferências, estornos e futuros", () => {
    const transactions: Transaction[] = [
      transaction({ id: "in", type: "INCOME", amount: 5_000, occurredAt: "2026-12-05T12:00:00.000Z" }),
      transaction({ id: "out", amount: 1_000, occurredAt: "2026-12-06T12:00:00.000Z" }),
      transaction({ id: "tr", type: "TRANSFER", amount: 800, occurredAt: "2026-12-07T12:00:00.000Z" }),
      transaction({ id: "rf", type: "REFUND", amount: 100, occurredAt: "2026-12-08T12:00:00.000Z" }),
      transaction({ id: "future", amount: 9_000, occurredAt: "2026-12-20T12:00:00.000Z" }),
      transaction({ id: "old", amount: 300, occurredAt: "2026-11-10T12:00:00.000Z" }),
    ];
    const period = resolveBankPeriod({ month: "2026-12" }, new Date("2026-12-13T12:00:00"));
    const rows = periodTransactions(transactions, period, new Date("2026-12-13T12:00:00"));
    expect(rows.map((row) => row.id)).toEqual(["out", "in"]);

    const summary = summarizeTransactions(rows);
    expect(summary.income).toBe(5_000);
    expect(summary.expenses).toBe(1_000);
    expect(summary.net).toBe(4_000);
  });

  it("monta fluxo mensal do período", () => {
    const data = buildPeriodCashflow([
      transaction({ type: "INCOME", amount: 5_000, occurredAt: "2026-12-05T12:00:00.000Z" }),
      transaction({ amount: 1_000, occurredAt: "2026-12-06T12:00:00.000Z" }),
      transaction({ type: "INCOME", amount: 4_000, occurredAt: "2026-11-05T12:00:00.000Z" }),
    ]);
    expect(data).toHaveLength(2);
    expect(data[0].receitas).toBe(4_000);
    expect(data[1].receitas).toBe(5_000);
    expect(data[1].despesas).toBe(1_000);
  });
});
