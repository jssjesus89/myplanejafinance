import { describe, expect, it } from "vitest";
import { buildBiDataset, parseBiDataset, type BiDataset } from "@/lib/bi/dataset";
import {
  biUnitsToNumber,
  buildBiPivotTree,
  computeBiModel,
  decomposeBiRows,
  flattenBiPivotTree,
  rowsForPivotPath,
} from "@/lib/bi/engine";
import { createDefaultBiFilters, biFiltersSchema } from "@/lib/bi/filter-schema";
import { findSensitiveKeysDeep } from "@/lib/finance/chart-dtos";
import type { Account, Category, Debt, Transaction } from "@/lib/types";

const NOW = new Date("2026-09-15T12:00:00.000Z");

function cat(overrides: Partial<Category> & Pick<Category, "id" | "slug" | "name" | "color" | "kind">): Category {
  return {
    icon: "circle",
    isDefault: true,
    keywords: [],
    ...overrides,
  };
}

const CATEGORIES: Category[] = [
  cat({ id: "cat-food", slug: "alimentacao", name: "Alimentação", color: "#f97316", kind: "EXPENSE" }),
  cat({ id: "cat-salary", slug: "salario", name: "Salário e Proventos", color: "#16a34a", kind: "INCOME" }),
  cat({
    id: "cat-charges",
    slug: "seguros-taxas-assinaturas",
    name: "Seguros, Taxas e Assinaturas",
    color: "#64748b",
    kind: "EXPENSE",
  }),
  cat({ id: "cat-health", slug: "saude-farmacia", name: "Saúde e Farmácia", color: "#10b981", kind: "EXPENSE" }),
];

const ACCOUNT = {
  id: "acc-1",
  name: "Conta corrente",
  kind: "checking",
  displayAlias: "Conta 01",
  sortOrder: 1,
  isActive: true,
  balance: 0,
  overdraftLimit: null,
  monthlyRate: 0.08,
  openingBalance: 1000,
  lastStatementDate: null,
  lastBalanceVerified: true,
} as Account;

const DEBT = {
  id: "debt-1",
  name: "Dívida sigilosa banco X",
  kind: "PAYROLL_LOAN",
  outstandingBalance: 1000,
  payoffBalance: 1000,
  onTimeBalance: 1000,
  installmentAmount: 200,
  monthlyRate: 0.01,
  totalInstallments: 12,
  paidInstallments: 2,
  creditLimit: null,
  isActive: true,
  createdAt: "2026-01-01T12:00:00.000Z",
} as unknown as Debt;

function tx(overrides: Partial<Transaction> & Pick<Transaction, "id" | "type" | "amount" | "occurredAt" | "categoryId">): Transaction {
  const category = CATEGORIES.find((item) => item.id === overrides.categoryId) ?? null;
  return {
    description: `LANÇAMENTO ${overrides.id} CPF 123.456.789-00`,
    merchant: "Estabelecimento Secreto",
    category,
    isReimbursable: false,
    reimbursementStatus: "NONE",
    scope: "PERSONAL",
    installmentCurrent: null,
    installmentTotal: null,
    source: "MANUAL",
    paymentMethod: "PIX",
    accountId: ACCOUNT.id,
    createdAt: overrides.occurredAt,
    ...overrides,
  };
}

const TRANSACTIONS: Transaction[] = [
  tx({ id: "t1", type: "INCOME", amount: 5000, occurredAt: "2026-08-10T12:00:00.000Z", categoryId: "cat-salary" }),
  tx({ id: "t2", type: "EXPENSE", amount: 100.1, occurredAt: "2026-08-11T12:00:00.000Z", categoryId: "cat-food" }),
  tx({
    id: "t3",
    type: "EXPENSE",
    amount: 0.2,
    occurredAt: "2026-08-12T12:00:00.000Z",
    categoryId: "cat-food",
    manualAmountOverride: true,
  }),
  tx({
    id: "t4",
    type: "EXPENSE",
    amount: 20,
    occurredAt: "2026-08-13T12:00:00.000Z",
    categoryId: "cat-health",
    scope: "PROFESSIONAL",
    isReimbursable: true,
    reimbursementStatus: "PENDING",
  }),
  tx({ id: "t5", type: "EXPENSE", amount: 10, occurredAt: "2026-08-14T12:00:00.000Z", categoryId: "cat-charges" }),
  tx({
    id: "t6",
    type: "TRANSFER",
    amount: 50,
    occurredAt: "2026-08-15T12:00:00.000Z",
    categoryId: "cat-food",
    transferGroupId: "g1",
  }),
  tx({ id: "t7", type: "REFUND", amount: 5, occurredAt: "2026-08-16T12:00:00.000Z", categoryId: "cat-food" }),
  tx({ id: "t8", type: "INCOME", amount: 1234.56, occurredAt: "2026-09-10T12:00:00.000Z", categoryId: "cat-salary" }),
  tx({ id: "t9", type: "EXPENSE", amount: 987.65, occurredAt: "2026-09-11T12:00:00.000Z", categoryId: "cat-food" }),
  tx({
    id: "t10",
    type: "EXPENSE",
    amount: 50,
    occurredAt: "2026-09-12T12:00:00.000Z",
    categoryId: "cat-health",
    manualTypeOverride: true,
  }),
];

function makeDataset(mode: "nominal" | "index" = "nominal"): BiDataset {
  return buildBiDataset({
    now: NOW,
    mode,
    locale: "pt-BR",
    transactions: TRANSACTIONS,
    categories: CATEGORIES,
    accounts: [ACCOUNT],
    debts: [DEBT],
  });
}

const cloneFilters = () => createDefaultBiFilters();

describe("motor BI — agregação em centavos BigInt, neutralidade e filtros", () => {
  it("constrói dataset estrito e agrega em centavos exatos (0,10 + 0,20 = 0,30)", () => {
    const dataset = makeDataset("nominal");
    expect(parseBiDataset(JSON.parse(JSON.stringify(dataset)))).not.toBeNull();
    expect(findSensitiveKeysDeep(JSON.parse(JSON.stringify(dataset)))).toEqual([]);
    expect(dataset.meta.mode).toBe("nominal");
    expect(dataset.meta.unit).toBe("cents");
    expect(dataset.debts[0]!.label).toBe("Dívida 1");
    expect(JSON.stringify(dataset)).not.toContain("Dívida sigilosa banco X");
    // 100,10 + 0,20 em centavos inteiros = 10030 centavos = 100,30 (sem erro de float).
    expect(dataset.rows.find((row) => row.id === "t2")!.value).toBe(10010);
    expect(dataset.rows.find((row) => row.id === "t3")!.value).toBe(20);
    expect(dataset.rows.find((row) => row.id === "t3")!.manualAmountOverride).toBe(true);
    expect(dataset.rows.find((row) => row.id === "t6")!.crossAccountTransfer).toBe(true);

    const model = computeBiModel(dataset, cloneFilters());
    expect(model.totals.income).toBe(6234.56);
    expect(model.totals.expenses).toBe(1167.95);
    expect(model.totals.variableExpenses).toBe(1087.95);
    expect(model.totals.fixedExpenses).toBe(70);
    expect(model.totals.charges).toBe(10);
    expect(model.totals.result).toBe(5066.61);
    // TRANSFER e REFUND são neutros: não entram em receitas/despesas.
    expect(model.totals.transferCount).toBe(1);
    expect(model.totals.refundCount).toBe(1);
    expect(model.totals.transfers).toBe(50);
    expect(model.totals.count).toBe(TRANSACTIONS.length);
    expect(model.totals.manualCount).toBe(2);

    // Categoria preserva a cor original (nunca sobrescrita).
    const food = model.categoryBreakdown.find((item) => item.id === "cat-food")!;
    expect(food.color).toBe("#f97316");
    expect(food.value).toBe(1087.95);
    expect(model.categoryBreakdown.find((item) => item.id === "cat-charges")!.value).toBe(10);
  });

  it("KPI executivo usa o mês mais recente por padrão e MoM/YoY/sparkline coerentes", () => {
    const model = computeBiModel(makeDataset("nominal"), cloneFilters());
    expect(model.kpis.income.value).toBe(1234.56);
    expect(model.kpis.expenses.value).toBe(1037.65);
    expect(model.kpis.result.value).toBe(196.91);
    expect(model.kpis.income.trend).toEqual([5000, 1234.56]);
    expect(model.kpis.income.momPercent).toBeCloseTo(-75.31, 1);
    expect(model.kpis.income.momPercent).toBe(-75.3);
    expect(model.kpis.result.savingsRatePercent).toBeCloseTo((196.91 / 1234.56) * 100, 2);
    expect(model.kpis.income.yoyPercent).toBeNull();
  });

  it("Waterfall fecha exatamente: saldo inicial + entradas − fixas − variáveis − encargos = saldo final", () => {
    const model = computeBiModel(makeDataset("nominal"), cloneFilters());
    const wf = model.waterfall;
    expect(wf.opening).toBe(1000);
    expect(wf.income).toBe(6234.56);
    expect(wf.fixedExpenses).toBe(70);
    expect(wf.variableExpenses).toBe(1087.95);
    expect(wf.charges).toBe(10);
    expect(wf.closing).toBe(6066.61);
    expect(wf.balanced).toBe(true);
    expect(wf.opening + wf.income - wf.fixedExpenses - wf.variableExpenses - wf.charges).toBeCloseTo(
      wf.closing,
      2,
    );
    expect(wf.steps.at(-1)!.key).toBe("closing");
    expect(wf.steps.at(-1)!.end).toBe(wf.closing);
    const incomeStep = wf.steps.find((step) => step.key === "income")!;
    expect(incomeStep.end - incomeStep.start).toBeCloseTo(wf.income, 2);
  });

  it("filtros cruzados, meses, escopo, manualOnly e busca funcionam em conjunto", () => {
    const dataset = makeDataset("nominal");
    const filters = cloneFilters();
    filters.categories = ["cat-food"];
    const foodOnly = computeBiModel(dataset, filters);
    expect(foodOnly.rows).toHaveLength(5); // 4 despesas food + 1 refund (neutro)
    expect(foodOnly.totals.income).toBe(0);
    expect(foodOnly.totals.expenses).toBe(1087.95);
    expect(foodOnly.totals.result).toBe(-1087.95);
    expect(foodOnly.waterfall.balanced).toBe(true);
    expect(foodOnly.waterfall.closing).toBeCloseTo(1000 - 1087.95, 2);

    const augFilters = cloneFilters();
    augFilters.months = ["2026-08"];
    const aug = computeBiModel(dataset, augFilters);
    expect(aug.totals.income).toBe(5000);
    expect(aug.totals.expenses).toBe(130.3); // 100,10 + 0,20 + 20 + 10 exatos
    expect(aug.kpis.income.value).toBe(5000);
    expect(aug.kpis.result.value).toBe(4869.7);

    const manualFilters = cloneFilters();
    manualFilters.manualOnly = true;
    const manual = computeBiModel(dataset, manualFilters);
    expect(manual.rows.map((row) => row.id).sort()).toEqual(["t10", "t3"]);
    expect(manual.totals.expenses).toBe(50.2);

    const crossFilters = cloneFilters();
    crossFilters.crossFilterSource = { dimension: "scope", values: ["PROFESSIONAL"], multi: false };
    const professional = computeBiModel(dataset, crossFilters);
    expect(professional.rows.map((row) => row.id)).toEqual(["t4"]);
    expect(professional.totals.fixedExpenses).toBe(20);
    expect(professional.filtersActive).toBe(1);

    const crossMulti = cloneFilters();
    crossMulti.crossFilterSource = { dimension: "category", values: ["cat-charges", "cat-health"], multi: true };
    const multi = computeBiModel(dataset, crossMulti);
    expect(new Set(multi.rows.map((row) => row.categoryId))).toEqual(
      new Set(["cat-charges", "cat-health"]),
    );

    const searchFilters = cloneFilters();
    searchFilters.search = "salario";
    // busca casa contra rótulos sanitizados (categoria "Salário e Proventos")
    const searched = computeBiModel(dataset, searchFilters);
    expect(searched.rows.every((row) => row.categoryId === "cat-salary")).toBe(true);
  });

  it("Pivot hierárquico soma filhos = pai em centavos e suporta drill-through por caminho", () => {
    const dataset = makeDataset("nominal");
    const model = computeBiModel(dataset, cloneFilters());
    const tree = buildBiPivotTree(model.rows, "scope-category-account");
    expect(tree.income).toBe(6234.56);
    expect(tree.expense).toBe(1167.95);
    const personal = tree.children.find((child) => child.value === "PERSONAL")!;
    const professional = tree.children.find((child) => child.value === "PROFESSIONAL")!;
    expect(personal.expense + professional.expense).toBeCloseTo(tree.expense, 2);
    expect(personal.income + professional.income).toBeCloseTo(tree.income, 2);
    expect(personal.children.reduce((acc, child) => acc + child.expense, 0)).toBeCloseTo(
      personal.expense,
      2,
    );
    const flatTop = flattenBiPivotTree(tree, new Set());
    expect(flatTop.every((row) => row.depth === 1)).toBe(true);
    const expanded = new Set(flatTop.map((row) => row.key));
    const flatExpanded = flattenBiPivotTree(tree, expanded);
    expect(flatExpanded.some((row) => row.depth === 2)).toBe(true);
    const foodRows = rowsForPivotPath(model.rows, "scope-category-account", ["PERSONAL", "cat-food"]);
    expect(foodRows.every((row) => row.scope === "PERSONAL" && row.categoryId === "cat-food")).toBe(true);
    expect(foodRows.length).toBeGreaterThan(0);

    const timeTree = buildBiPivotTree(model.rows, "year-quarter-month");
    expect(timeTree.children.map((child) => child.value).sort()).toEqual(["2026"]);
    const year = timeTree.children[0]!;
    expect(year.children.map((child) => child.value)).toEqual(["Q3"]);
    expect(year.children[0]!.children.map((child) => child.value)).toEqual(["2026-08", "2026-09"]);
    expect(year.income).toBeCloseTo(tree.income, 2);
  });

  it("Árvore de decomposição e Small Multiples reutilizam o mesmo dataset filtrado", () => {
    const dataset = makeDataset("nominal");
    const model = computeBiModel(dataset, cloneFilters());
    const byCategory = decomposeBiRows(model.rows, "EXPENSE", [], "category");
    expect(byCategory.total).toBe(1167.95);
    expect(byCategory.nodes.reduce((acc, node) => acc + node.total, 0)).toBeCloseTo(byCategory.total, 2);
    expect(byCategory.nodes.find((node) => node.value === "cat-food")!.total).toBe(1087.95);
    const byNature = decomposeBiRows(model.rows, "EXPENSE", [], "nature");
    expect(byNature.nodes.find((node) => node.value === "expense_fixed")!.total).toBe(70);
    expect(byNature.nodes.find((node) => node.value === "expense_charges")!.total).toBe(10);
    const healthDrill = decomposeBiRows(model.rows, "EXPENSE", [{ dimension: "category", value: "cat-health" }], "scope");
    expect(healthDrill.total).toBe(70);
    expect(healthDrill.nodes.find((node) => node.value === "PROFESSIONAL")!.total).toBe(20);

    const multiples = model.smallMultiples;
    expect(multiples.categories.series[0]!.label).toBe("Alimentação");
    expect(multiples.categories.maxValue).toBe(
      Math.max(...multiples.categories.series.flatMap((item) => item.values)),
    );
    expect(multiples.accounts.series[0]!.label).toBe("Conta 01");
    expect(multiples.months).toEqual(["2026-08", "2026-09"]);
  });

  it("What-If recalcula fluxo livre e amortização sem alterar o dataset", () => {
    const dataset = makeDataset("nominal");
    const snapshot = JSON.stringify(dataset);
    const filters = cloneFilters();
    filters.months = ["2026-08"];
    const base = computeBiModel(dataset, filters);
    expect(base.whatIf.projectedMonthlyFreeCashFlow).toBe(base.whatIf.baseMonthlyFreeCashFlow);
    expect(base.whatIf.baseDebtMonths).toBe(6);

    const withCut = cloneFilters();
    withCut.months = ["2026-08"];
    withCut.whatIf = { variableCutPercent: 50, extraDebtPayment: 100, incomeChangePercent: 10 };
    const scenario = computeBiModel(dataset, withCut);
    // 50% de 100,30 = 50,15; +10% de 5000 = +500; aporte extra = 100.
    expect(scenario.whatIf.variableCutValue).toBe(50.15);
    expect(scenario.whatIf.incomeChangeValue).toBe(500);
    expect(scenario.whatIf.extraDebtPayment).toBe(100);
    expect(scenario.whatIf.baseMonthlyFreeCashFlow).toBeCloseTo(4869.7, 2);
    expect(scenario.whatIf.projectedMonthlyFreeCashFlow).toBeCloseTo(4869.7 + 50.15 + 500 - 100, 2);
    expect(scenario.whatIf.projectedDebtMonths).not.toBeNull();
    expect(scenario.whatIf.projectedDebtMonths!).toBeLessThan(scenario.whatIf.baseDebtMonths!);
    expect(scenario.whatIf.schedule.length).toBeGreaterThan(1);
    // Simulação é pura: nada no dataset original mudou.
    expect(JSON.stringify(dataset)).toBe(snapshot);
  });

  it("modo índice normaliza no servidor (Base 100) sem vazar valores em reais", () => {
    const nominal = makeDataset("nominal");
    const indexed = makeDataset("index");
    expect(indexed.meta.mode).toBe("index");
    expect(indexed.meta.unit).toBe("indexHundredths");
    const json = JSON.stringify(indexed);
    for (const absolute of ["6234.56", "1234.56", "987.65", "5000", "1087.95"]) {
      expect(json, absolute).not.toContain(absolute);
    }
    expect(findSensitiveKeysDeep(JSON.parse(json))).toEqual([]);
    // A renda do mês corrente (1.234,56) vira exatamente 100,00 pts.
    const sepIncome = indexed.rows
      .filter((row) => row.type === "INCOME" && row.month === "2026-09")
      .reduce((acc, row) => acc + BigInt(row.value), 0n);
    expect(biUnitsToNumber(sepIncome)).toBe(100);
    // Cores das categorias continuam preservadas.
    expect(indexed.rows.find((row) => row.categoryId === "cat-food")!.categoryColor).toBe("#f97316");
    const model = computeBiModel(indexed, cloneFilters());
    expect(model.mode).toBe("index");
    expect(model.mode === "index" && model.kpis.income.value).toBe(100);
    // Filtro de faixa em centavos é ignorado no modo índice (não há centavos no DTO).
    const rangeFilters = cloneFilters();
    rangeFilters.amountRangeCents = { min: 10_000_000, max: null };
    expect(computeBiModel(indexed, rangeFilters).rows.length).toBe(computeBiModel(indexed, cloneFilters()).rows.length);
    // Schema de filtros continua estrito.
    expect(biFiltersSchema.safeParse({ ...cloneFilters(), extra: true }).success).toBe(false);
    void nominal;
  });
});
