import { describe, expect, it } from "vitest";
import { buildCategoryBreakdownFor } from "@/lib/finance";
import {
  buildCategoryDrilldown,
  buildReimbursementCsv,
  buildWorkExpensesSummary,
  paymentMethodForTransaction,
  reimbursementCreditCandidates,
} from "@/lib/finance/work-expenses";
import type { Category, Transaction } from "@/lib/types";
import { formatBRL } from "@/lib/utils";

const categories: Category[] = [
  {
    id: "cat-uber",
    name: "Deslocamento Uber",
    slug: "deslocamento-uber",
    color: "#0ea5e9",
    icon: "CarFront",
    kind: "EXPENSE",
    isDefault: true,
    keywords: [],
  },
  {
    id: "cat-alim",
    name: "Alimentação",
    slug: "alimentacao",
    color: "#22c55e",
    icon: "ShoppingBasket",
    kind: "EXPENSE",
    isDefault: true,
    keywords: [],
  },
  {
    id: "cat-viag",
    name: "Viagens e Hospedagem",
    slug: "viagens-hospedagem",
    color: "#8b5cf6",
    icon: "Plane",
    kind: "EXPENSE",
    isDefault: true,
    keywords: [],
  },
  {
    id: "cat-sal",
    name: "Salário e Proventos",
    slug: "salario",
    color: "#16a34a",
    icon: "Wallet",
    kind: "INCOME",
    isDefault: true,
    keywords: [],
  },
];

let seq = 0;
function tx(overrides: Partial<Transaction>): Transaction {
  seq += 1;
  return {
    id: `tx-${seq}`,
    type: "EXPENSE",
    description: "Lançamento",
    merchant: null,
    amount: 100,
    occurredAt: "2026-12-10T12:00:00.000Z",
    categoryId: null,
    category: null,
    isReimbursable: false,
    reimbursementStatus: "NONE",
    installmentCurrent: null,
    installmentTotal: null,
    source: "PDF",
    paymentMethod: null,
    statementId: null,
    payslipId: null,
    city: null,
    notes: null,
    createdAt: "2026-12-10T12:00:00.000Z",
    ...overrides,
  };
}

const uberCategory = categories[0];
const foodCategory = categories[1];
const travelCategory = categories[2];
const salaryCategory = categories[3];

const period: Transaction[] = [
  tx({
    id: "uber-prof-pending",
    description: "UBER TRIP 1",
    amount: 100,
    categoryId: uberCategory.id,
    category: uberCategory,
    isReimbursable: true,
    reimbursementStatus: "PENDING",
    paymentMethod: "CREDIT_CARD",
  }),
  tx({
    id: "uber-personal",
    description: "UBER TRIP 2",
    amount: 50,
    categoryId: uberCategory.id,
    category: uberCategory,
    isReimbursable: false,
    reimbursementStatus: "NONE",
    paymentMethod: "PIX",
  }),
  tx({
    id: "uber-prof-received",
    description: "UBER TRIP 3",
    amount: 30,
    categoryId: uberCategory.id,
    category: uberCategory,
    isReimbursable: true,
    reimbursementStatus: "RECEIVED",
    paymentMethod: "CREDIT_CARD",
  }),
  tx({
    id: "food-personal",
    description: "SUPERMERCADO CENTRAL",
    amount: 200,
    categoryId: foodCategory.id,
    category: foodCategory,
    isReimbursable: false,
    reimbursementStatus: "NONE",
    paymentMethod: "DEBIT_CARD",
  }),
  tx({
    id: "food-work-received",
    description: "RESTAURANTE VIAGEM",
    amount: 70,
    categoryId: foodCategory.id,
    category: foodCategory,
    isReimbursable: true,
    reimbursementStatus: "RECEIVED",
    paymentMethod: "PIX",
  }),
  tx({
    id: "travel-prof-pending",
    description: "HOTEL CORPORATIVO",
    amount: 400,
    categoryId: travelCategory.id,
    category: travelCategory,
    isReimbursable: true,
    reimbursementStatus: "PENDING",
    paymentMethod: "CREDIT_CARD",
  }),
  tx({
    id: "income-salary",
    description: "0010 Salário Base",
    amount: 5929.94,
    type: "INCOME",
    categoryId: salaryCategory.id,
    category: salaryCategory,
    paymentMethod: "PAYROLL",
    payslipId: "payslip-1",
  }),
  tx({
    id: "transfer-advance",
    description: "2821 Adiant Quinzenal",
    amount: 2501.66,
    type: "TRANSFER",
    paymentMethod: "PAYROLL",
    payslipId: "payslip-1",
  }),
];

describe("drill-down de categorias", () => {
  it("bate centavo a centavo com o gráfico de Gastos por categoria", () => {
    const chart = buildCategoryBreakdownFor(period, categories);
    expect(chart).toEqual([
      { name: "Viagens e Hospedagem", value: 400, color: "#8b5cf6" },
      { name: "Alimentação", value: 270, color: "#22c55e" },
      { name: "Deslocamento Uber", value: 180, color: "#0ea5e9" },
    ]);
    const chartTotal = chart.reduce((acc, slice) => acc + slice.value, 0);

    for (const slice of chart) {
      const drilldown = buildCategoryDrilldown(period, slice.name);
      expect(drilldown.categoryName).toBe(slice.name);
      expect(drilldown.total).toBeCloseTo(slice.value, 2);
      expect(drilldown.personalTotal + drilldown.professionalTotal).toBeCloseTo(
        drilldown.total,
        2,
      );
      expect(drilldown.rows.every((row) => row.type === "EXPENSE")).toBe(true);
      expect(drilldown.rows.every((row) => row.category?.name === slice.name)).toBe(true);
    }

    const uber = buildCategoryDrilldown(period, "Deslocamento Uber");
    expect(uber.rows).toHaveLength(3);
    expect(uber.personalTotal).toBeCloseTo(50, 2);
    expect(uber.professionalTotal).toBeCloseTo(130, 2);
    expect(uber.total).toBeCloseTo(180, 2);

    const food = buildCategoryDrilldown(period, "Alimentação");
    expect(food.personalTotal).toBeCloseTo(200, 2);
    expect(food.professionalTotal).toBeCloseTo(70, 2);
    expect(food.total).toBeCloseTo(270, 2);

    const travel = buildCategoryDrilldown(period, "Viagens e Hospedagem");
    expect(travel.personalTotal).toBe(0);
    expect(travel.professionalTotal).toBeCloseTo(400, 2);

    const all = buildCategoryDrilldown(period, null);
    expect(all.rows).toHaveLength(6);
    expect(all.total).toBeCloseTo(chartTotal, 2);
    expect(all.personalTotal + all.professionalTotal).toBeCloseTo(all.total, 2);
    expect(buildCategoryDrilldown(period, "__ALL__").total).toBeCloseTo(chartTotal, 2);
  });

  it("retorna totais zerados quando não há despesas na categoria", () => {
    const empty = buildCategoryDrilldown(period, "Saúde e Farmácia");
    expect(empty.rows).toHaveLength(0);
    expect(empty.total).toBe(0);
    expect(empty.personalTotal).toBe(0);
    expect(empty.professionalTotal).toBe(0);
  });
});

describe("aba Despesas de trabalho", () => {
  const now = new Date("2026-12-20T12:00:00.000Z");

  it("consolida total, pendentes, recebidos, % sobre gastos e quebras", () => {
    const summary = buildWorkExpensesSummary(period, now);
    expect(summary.transactions).toHaveLength(4);
    expect(summary.total).toBeCloseTo(600, 2);
    expect(summary.pending).toBeCloseTo(500, 2);
    expect(summary.pendingCount).toBe(2);
    expect(summary.received).toBeCloseTo(100, 2);
    expect(summary.receivedCount).toBe(2);
    expect(summary.rejected).toBe(0);
    // Gastos totais no período: 100 + 50 + 30 + 200 + 70 + 400 = 850.
    expect(summary.totalExpensesInPeriod).toBeCloseTo(850, 2);
    expect(summary.shareOfExpenses).toBeCloseTo(600 / 850, 2);

    expect(summary.byCategory.map((item) => [item.name, item.value])).toEqual([
      ["Viagens e Hospedagem", 400],
      ["Deslocamento Uber", 130],
      ["Alimentação", 70],
    ]);
    expect(summary.byCategory.reduce((acc, item) => acc + item.value, 0)).toBeCloseTo(600, 2);

    expect(summary.byPaymentMethod.map((item) => [item.method, item.label, item.value])).toEqual([
      ["CREDIT_CARD", "Crédito", 530],
      ["PIX", "Pix", 70],
    ]);
    expect(summary.byPaymentMethod[0].share).toBeCloseTo(530 / 600, 2);
  });

  it("ignora lançamentos futuros, receitas e transferências", () => {
    const future = tx({
      id: "future-uber",
      description: "UBER FUTURO",
      amount: 999,
      type: "EXPENSE",
      isReimbursable: true,
      reimbursementStatus: "PENDING",
      occurredAt: "2026-12-25T12:00:00.000Z",
      categoryId: uberCategory.id,
      category: uberCategory,
    });
    const summary = buildWorkExpensesSummary([...period, future], now);
    expect(summary.total).toBeCloseTo(600, 2);
    expect(summary.transactions.some((row) => row.id === "future-uber")).toBe(false);
  });

  it("infere forma de pagamento quando o campo está vazio", () => {
    const withoutMethod = tx({
      description: "PIX ENVIADO RESTAURANTE",
      paymentMethod: null,
    });
    expect(paymentMethodForTransaction(withoutMethod)).toBe("PIX");
    expect(paymentMethodForTransaction(tx({ description: "PAGAMENTO BOLETO", paymentMethod: null }))).toBe(
      "BOLETO",
    );
    expect(paymentMethodForTransaction(tx({ paymentMethod: "AUTO_DEBIT" }))).toBe("AUTO_DEBIT");
  });

  it("gera relatório CSV anonimizado com totalizadores", () => {
    const summary = buildWorkExpensesSummary(period, now);
    const csv = buildReimbursementCsv(summary.transactions, {
      periodLabel: "dezembro de 2026",
      generatedAt: new Date("2026-12-20T12:00:00.000Z"),
    });
    expect(csv).toContain("Relatorio de Reembolso - Despesas de Trabalho (anonimizado)");
    expect(csv).toContain("Periodo;\"dezembro de 2026\"");
    expect(csv).toContain("Data;Estabelecimento;Categoria;Forma de Pagamento;Escopo;Status do Reembolso;Valor");
    expect(csv).toContain('"UBER TRIP 1"');
    expect(csv).toContain('"Crédito"');
    expect(csv).toContain("Pendente");
    expect(csv).toContain("Recebido");
    expect(csv).toContain(`Total;${formatBRL(600).replace("R$", "").trim()}`);
    expect(csv).toContain("Documento anonimizado");
    expect(csv.toLowerCase()).not.toContain("demo@consultor.finance");
  });

  it("lista créditos candidatos a reembolso recebido (sem folha de pagamento)", () => {
    const credits = reimbursementCreditCandidates([
      tx({
        id: "credit-pix",
        type: "INCOME",
        description: "PIX RECEBIDO EMPRESA",
        amount: 500,
        paymentMethod: "PIX",
        occurredAt: "2026-12-15T12:00:00.000Z",
      }),
      tx({
        id: "credit-ted",
        type: "INCOME",
        description: "TED RECEBIDA EMPRESA",
        amount: 700,
        paymentMethod: "TED_DOC",
        occurredAt: "2026-12-18T12:00:00.000Z",
      }),
      tx({
        id: "payroll-manual",
        type: "INCOME",
        description: "Salário",
        amount: 5000,
        paymentMethod: "PAYROLL",
        occurredAt: "2026-12-05T12:00:00.000Z",
      }),
      tx({
        id: "payroll-payslip",
        type: "INCOME",
        description: "0010 Salário Base",
        amount: 5929.94,
        paymentMethod: "PIX",
        payslipId: "payslip-1",
        occurredAt: "2026-12-05T12:00:00.000Z",
      }),
      tx({
        id: "expense",
        type: "EXPENSE",
        description: "Mercado",
        amount: 100,
        paymentMethod: "PIX",
      }),
    ]);
    expect(credits.map((item) => item.id)).toEqual(["credit-ted", "credit-pix"]);
  });
});
