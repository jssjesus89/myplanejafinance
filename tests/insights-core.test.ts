import * as React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, describe, expect, it, vi } from "vitest";

const h = vi.hoisted(() => ({
  user: { id: "user-demo" } as { id: string } | null,
}));

vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: () => {}, replace: () => {}, refresh: () => {} }),
  usePathname: () => "/laboratorio",
  useSearchParams: () => new URLSearchParams(),
}));

vi.mock("@/lib/api", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/api")>();
  return {
    ...actual,
    requireApiUser: async () => {
      if (!h.user) {
        return {
          response: actual.json(
            { ok: false, error: "Não autenticado.", code: "UNAUTHENTICATED" },
            { status: 401 },
          ),
        };
      }
      return { user: h.user };
    },
  };
});

vi.mock("@/lib/insights-service", () => ({
  getInsightsDatasetForUser: vi.fn(),
}));

import {
  buildInsightsDataset,
  findSensitiveKeysDeep,
  insightsDatasetSchema,
  parseInsightsDataset,
  sanitizePublicLabel,
  type InsightsDataset,
  type InsightsSourceInput,
} from "@/lib/finance/chart-dtos";
import {
  INDEX_BASE,
  indexSeries,
  indexValue,
  round2,
  roundTo,
  scaleMoney,
  sharePercent,
  toComposition,
  toFiniteNumber,
} from "@/lib/finance/normalize-index";
import {
  buildInstallmentCliff,
  payoffDateFromMonths,
  simulateAvalanche,
  simulateDebtPayoff,
  simulateLeakCuts,
  simulateScenario,
  splitScopeTotals,
} from "@/lib/finance/scenario-engine";
import {
  buildSafeCsv,
  escapeCsvCell,
  isSafeSvg,
  sanitizeCsvText,
  sanitizeExportFilename,
  sanitizeSvgString,
} from "@/lib/finance/export-safe";
import { getInsightsDatasetForUser, type InsightsQueryOptions } from "@/lib/insights-service";
import { GET as chartsGet } from "@/app/api/insights/charts/route";
import { POST as exportAuditPost } from "@/app/api/insights/export-audit/route";
import { clearRateLimitMemory } from "@/lib/auth/rate-limit";
import { getDemoState, resetDemoState } from "@/lib/demo-store";
import { MESSAGES } from "@/lib/i18n/messages";
import { AmountValue } from "@/components/ui/amount-value";
import { PrivacyPreferencesProvider } from "@/components/privacy/privacy-provider";
import { PrivacyShieldBar } from "@/components/privacy/privacy-shield-bar";
import type {
  Account,
  Category,
  DashboardMetrics,
  DashboardMonthHistory,
  Debt,
  Indicators,
  Payslip,
  RecurringExpense,
  Transaction,
} from "@/lib/types";

const ORIGIN = "http://localhost:3000";

function makeCategories(): Category[] {
  return [
    { id: "cat-food", name: "Alimentação", slug: "alimentacao", color: "#f97316", icon: "utensils", kind: "EXPENSE", isDefault: true, keywords: [] },
    { id: "cat-ride", name: "Deslocamento Uber", slug: "deslocamento-uber", color: "#0ea5e9", icon: "car", kind: "EXPENSE", isDefault: true, keywords: [] },
    { id: "cat-shop", name: "Compras e Outros", slug: "compras-outros", color: "#94a3b8", icon: "shopping-bag", kind: "EXPENSE", isDefault: true, keywords: [] },
    { id: "cat-income", name: "Salário e Proventos", slug: "salario", color: "#16a34a", icon: "wallet", kind: "INCOME", isDefault: true, keywords: [] },
  ];
}

function makeTransactions(categories: Category[]): Transaction[] {
  const now = new Date();
  const iso = now.toISOString();
  const card = categories[0];
  const ride = categories[1];
  const shop = categories[2];
  const salary = categories[3];
  return [
    {
      id: "tx-secret-1",
      type: "EXPENSE",
      description: "DESPESA SENSIVEL CPF 123.456.789-00 joao@example.com contrato c0123456789abcdef",
      merchant: "Estabelecimento Sensível LTDA",
      amount: 9876.54,
      occurredAt: iso,
      categoryId: card.id,
      category: card,
      isReimbursable: true,
      reimbursementStatus: "PENDING",
      scope: "PROFESSIONAL",
      installmentCurrent: 2,
      installmentTotal: 10,
      source: "MANUAL",
      paymentMethod: "CREDIT_CARD",
      statementId: null,
      payslipId: null,
      city: null,
      notes: "Nota sigilosa 123.456.789-00",
      createdAt: iso,
    },
    {
      id: "tx-2",
      type: "EXPENSE",
      description: '=HYPERLINK("http://evil.example")',
      merchant: "Loja Fórmula",
      amount: 543.21,
      occurredAt: iso,
      categoryId: shop.id,
      category: shop,
      isReimbursable: false,
      reimbursementStatus: "NONE",
      scope: "PERSONAL",
      installmentCurrent: 1,
      installmentTotal: 2,
      source: "MANUAL",
      paymentMethod: "CREDIT_CARD",
      statementId: null,
      payslipId: null,
      city: null,
      notes: null,
      createdAt: iso,
    },
    {
      id: "tx-3",
      type: "EXPENSE",
      description: "Corrida app",
      merchant: "Uber",
      amount: 120,
      occurredAt: iso,
      categoryId: ride.id,
      category: ride,
      isReimbursable: false,
      reimbursementStatus: "NONE",
      scope: "PERSONAL",
      installmentCurrent: null,
      installmentTotal: null,
      source: "MANUAL",
      paymentMethod: "PIX",
      statementId: null,
      payslipId: null,
      city: null,
      notes: null,
      createdAt: iso,
    },
    {
      id: "tx-4",
      type: "INCOME",
      description: "Salário",
      merchant: "Empresa",
      amount: 15000,
      occurredAt: iso,
      categoryId: salary.id,
      category: salary,
      isReimbursable: false,
      reimbursementStatus: "NONE",
      scope: "PERSONAL",
      installmentCurrent: null,
      installmentTotal: null,
      source: "MANUAL",
      paymentMethod: "PAYROLL",
      statementId: null,
      payslipId: null,
      city: null,
      notes: null,
      createdAt: iso,
    },
    {
      id: "tx-5",
      type: "TRANSFER",
      description: "Pagamento fatura cartão de crédito",
      merchant: "Cartão",
      amount: 2000,
      occurredAt: iso,
      categoryId: null,
      category: null,
      isReimbursable: false,
      reimbursementStatus: "NONE",
      scope: "PERSONAL",
      installmentCurrent: null,
      installmentTotal: null,
      source: "MANUAL",
      paymentMethod: "PIX",
      statementId: "stmt-1",
      payslipId: null,
      city: null,
      notes: null,
      createdAt: iso,
    },
  ];
}

function makeSource(options?: Partial<InsightsQueryOptions>): InsightsSourceInput {
  const now = new Date("2026-12-18T12:00:00.000Z");
  const categories = makeCategories();
  const transactions = makeTransactions(categories);
  const accounts: Account[] = [
    { id: "acc-1", name: "Conta Corrente", kind: "checking", balance: -1000, overdraftLimit: 5000, monthlyRate: 0.08 },
  ];
  const debts: Debt[] = [
    {
      id: "debt-secret-1",
      name: "Cartão 123.456.789-00",
      kind: "CREDIT_CARD",
      outstandingBalance: 5000,
      payoffBalance: 5000,
      onTimeBalance: 5400,
      installmentAmount: 500,
      monthlyRate: 0.12,
      totalInstallments: 12,
      paidInstallments: 2,
      creditLimit: 8000,
      isActive: true,
    },
    {
      id: "debt-secret-2",
      name: "Financiamento Veículo c0123456789abcdef",
      kind: "VEHICLE",
      outstandingBalance: 30000,
      payoffBalance: 30000,
      onTimeBalance: 32000,
      installmentAmount: 1000,
      monthlyRate: 0.015,
      totalInstallments: 36,
      paidInstallments: 4,
      creditLimit: null,
      isActive: true,
    },
  ];
  const recurring: RecurringExpense[] = [
    { id: "rec-1", name: "Seguro celular", amount: 80, frequency: "MONTHLY", alertLevel: "cut", categoryId: null, isActive: true },
    { id: "rec-2", name: "Assinatura streaming", amount: 60, frequency: "MONTHLY", alertLevel: "review", categoryId: null, isActive: true },
  ];
  const monthHistory: DashboardMonthHistory[] = [
    { month: "2026-12", hasBank: true, hasCard: true, hasPayslip: true, hasSnapshot: true, status: "SAUDAVEL" },
    { month: "2026-11", hasBank: true, hasCard: false, hasPayslip: false, hasSnapshot: false, status: null },
  ];
  const metrics: DashboardMetrics = {
    netWorth: -15000,
    totalDebt: 36000,
    reimbursementsPending: 9876.54,
    freeCashFlow: 9656.25,
    incomeCommitment: 0.15,
    monthlyIncome: 15000,
    monthlyExpenses: 5343.75,
    personalExpenses: 4350,
    corporateExpenses: 9876.54,
    checkingBalance: -1000,
    refundPocket: 2500,
    cardInvoice: 3000,
    savingsRate: 0.64,
  };
  const indicators: Indicators = {
    selicAnnual: 0.15,
    cdiAnnual: 0.149,
    selicMonthly: 0.0117,
    cdiMonthly: 0.01162,
    source: "fallback",
    updatedAt: now.toISOString(),
  };
  const payslip: Payslip = {
    id: "payslip-secret-1",
    referenceMonth: "2026-12",
    referenceLabel: "12/2026",
    kind: "MONTHLY",
    isProvisional: false,
    payDate: "2026-12-05",
    grossTotal: 15000,
    deductionsTotal: 2200,
    netTotal: 10800,
    fgtsMonth: 1200,
    fgts13: null,
    fgtsBase: 15000,
    fgts13Base: null,
    inssBase: 15000,
    irBase: 12000,
    inssTotal: 1500,
    irrfTotal: 700,
    consignadoTotal: 500,
    items: [
      { code: "0010", description: "Salário base", amount: 15000, quantity: null, kind: "EARNING" },
      { code: "5560", description: "INSS", amount: 1500, quantity: null, kind: "DEDUCTION" },
      { code: "2821", description: "Adiantamento Quinzenal", amount: 2000, quantity: null, kind: "TRANSFER" },
      { code: "0240", description: "Consignado", amount: 500, quantity: null, kind: "DEDUCTION" },
    ],
    loans: [
      { bank: "341", contractRef: "c0123456789abcdef", totalAmount: 6000, discountedAmount: 500, outstandingReported: 0 },
    ],
    createdAt: now.toISOString(),
  };
  const periodTransactions = transactions;
  const mode = options?.mode ?? "nominal";
  return {
    now,
    month: "2026-12",
    scopeView: options?.scopeView ?? "all",
    mode,
    period: { start: "2026-12-01", end: "2026-12-31", days: 31, range: null },
    transactions,
    periodTransactions,
    categories,
    accounts,
    debts,
    recurring,
    refundPocket: 2500,
    latestPayslip: payslip,
    monthHistory,
    metrics,
    indicators,
    latestImport: {
      documentType: "BANK_STATEMENT",
      metadata: {
        bank: { overdraftInterest: 120, iof: 15, insurance: 40, subscriptions: 60, autoDebits: 200 },
        privacy: { piiRedactedCount: 7 },
      },
    },
    twoFactorEnabled: true,
  };
}

/* -------------------------------------------------------------------------- */
/* 1. DTOs estritos e minimização                                             */
/* -------------------------------------------------------------------------- */

describe("chart-dtos — DTOs estritos e minimização LGPD", () => {
  it("remove PII/identificadores e não deixa chaves sensíveis no DTO serializado", () => {
    const dataset = buildInsightsDataset(makeSource());
    expect(findSensitiveKeysDeep(dataset)).toEqual([]);
    const json = JSON.stringify(dataset);
    for (const forbidden of [
      "123.456.789-00",
      "joao@example.com",
      "c0123456789abcdef",
      "Nota sigilosa",
      "tx-secret-1",
      "debt-secret-1",
      "payslip-secret-1",
      "userId",
      "contractRef",
      "passwordHash",
      "twoFactorSecret",
      "rawDescription",
    ]) {
      expect(json, forbidden).not.toContain(forbidden);
    }
    // Rótulos são sanitizados e limitados.
    for (const debt of dataset.debtTerrain.debts) {
      expect(debt.label.length).toBeLessThanOrEqual(80);
      expect(debt.label).not.toMatch(/\d{5,}/);
    }
    expect(dataset.reconciliation.health.piiRemovedLocalCount).toBe(7);
    expect(dataset.reconciliation.health.lastImportSanitized).toBe(true);
    expect(dataset.scopeMorph.monthly.some((month) => !month.hasSnapshot)).toBe(true);
    expect(dataset.reconciliation.snapshotGapMonths).toContain("2026-11");
    expect(dataset.meta.scopeView).toBe("all");
  });

  it("aplica schema Zod .strict() e rejeita campos extras", () => {
    const dataset = buildInsightsDataset(makeSource());
    expect(insightsDatasetSchema.safeParse(dataset).success).toBe(true);
    expect(insightsDatasetSchema.safeParse({ ...dataset, extra: "x" }).success).toBe(false);
    expect(
      parseInsightsDataset({ ...dataset, meta: { ...dataset.meta, userId: "user-demo" } }),
    ).toBeNull();
    expect(
      parseInsightsDataset({ ...dataset, leaks: { ...dataset.leaks, raw: "descrição" } }),
    ).toBeNull();
  });

  it("modo índice não contém valores absolutos em reais e normaliza composições", () => {
    const nominal = buildInsightsDataset(makeSource({ mode: "nominal" }));
    const indexed = buildInsightsDataset(makeSource({ mode: "index" }));
    expect(nominal.meta.mode).toBe("nominal");
    expect(indexed.meta.mode).toBe("index");
    const json = JSON.stringify(indexed);
    for (const absolute of ["9876.54", "30000", "15000", "543.21", "12000"]) {
      expect(json, absolute).not.toContain(absolute);
    }
    expect(indexed.scenarioSandbox.monthlyIncome).toBe(100);
    expect(indexed.leaks.totalMonthly).toBe(100);
    expect(indexed.payslip.grossTotal).toBe(100);
    expect(indexed.scopeMorph.totals.all.income).toBe(100);
    expect(indexed.debtTerrain.totalDebt).toBeGreaterThan(0);
    expect(indexed.debtTerrain.totalDebt).toBeLessThanOrEqual(100);
    // Rótulos genéricos no modo compartilhável.
    expect(indexed.debtTerrain.debts.every((debt) => debt.label.startsWith("Dívida N"))).toBe(true);
    expect(indexed.installments.months.flatMap((m) => m.items).every((item) => /^(Categoria|Dívida)/.test(item.label))).toBe(true);
    expect(parseInsightsDataset(indexed)).not.toBeNull();
  });

  it("sanitizePublicLabel remove PII e nunca devolve vazio", () => {
    expect(sanitizePublicLabel("CPF 123.456.789-00 teste@example.com")).not.toContain("123.456.789-00");
    expect(sanitizePublicLabel("CPF 123.456.789-00 teste@example.com")).not.toContain("teste@example.com");
    expect(sanitizePublicLabel("", "Fallback")).toBe("Fallback");
    expect(sanitizePublicLabel("a".repeat(200)).length).toBeLessThanOrEqual(56);
  });
});

/* -------------------------------------------------------------------------- */
/* 2. Normalização Base 100                                                   */
/* -------------------------------------------------------------------------- */

describe("normalize-index — Base 100, zero, negativos, null e divisão por zero", () => {
  it("normaliza séries temporais preservando lacunas null", () => {
    expect(indexSeries([100, 150, null, 50])).toEqual([100, 150, null, 50]);
    expect(indexSeries([200, 400, 100])).toEqual([100, 200, 50]);
    expect(indexSeries([-200, -100, 200])).toEqual([-100, -50, 100]);
    const gaps = indexSeries([null, null, 0, 0]);
    expect(gaps).toEqual([null, null, null, null]);
    expect(indexSeries([0, 0])).toEqual([null, null]);
  });

  it("trata divisão por zero e precisão sem NaN/Infinity/-0", () => {
    expect(indexValue(10, 0)).toBeNull();
    expect(indexValue(10, null)).toBeNull();
    expect(indexValue(10, Number.NaN)).toBeNull();
    expect(indexValue(1, 3)).toBe(33.33);
    expect(roundTo(1 / 3, 3)).toBe(0.333);
    expect(round2(-0.0001)).toBe(0);
    expect(Object.is(round2(-0.0001), -0)).toBe(false);
    expect(toFiniteNumber(Number.POSITIVE_INFINITY)).toBe(0);
    expect(toFiniteNumber(Number.NaN, 5)).toBe(5);
    expect(INDEX_BASE).toBe(100);
    expect(sharePercent(1, 0)).toBe(0);
    expect(scaleMoney(500, 1000, "index")).toBe(50);
    expect(scaleMoney(500, 1000, "nominal")).toBe(500);
  });

  it("composições percentuais somam 100 e total zero devolve 0", () => {
    const composition = toComposition([
      { id: "a", value: 1 },
      { id: "b", value: 1 },
      { id: "c", value: 1 },
    ]);
    expect(composition.reduce((acc, item) => acc + item.percent, 0)).toBeCloseTo(100, 5);
    expect(toComposition([{ id: "a", value: 0 }])[0].percent).toBe(0);
  });
});

/* -------------------------------------------------------------------------- */
/* 3. Motor de cenários e matemática financeira                               */
/* -------------------------------------------------------------------------- */

describe("scenario-engine — amortização, Avalanche, penhascos e consistência", () => {
  it("simula quitação Price e detecta dívida impagável", () => {
    const ok = simulateDebtPayoff({ balance: 1000, monthlyRate: 0.01, installment: 200 });
    expect(ok.months).toBeGreaterThan(0);
    expect(ok.months).toBeLessThanOrEqual(6);
    expect(ok.totalInterest).toBeGreaterThan(0);
    expect(ok.totalPaid).toBeGreaterThanOrEqual(1000);

    const impossible = simulateDebtPayoff({ balance: 1000, monthlyRate: 0.1, installment: 50 });
    expect(impossible.months).toBeNull();
    expect(payoffDateFromMonths(new Date("2026-01-15T00:00:00Z"), 3)).toContain("2026-04-15");
  });

  it("Avalanche quita mais rápido com aporte extra e redireciona parcelas", () => {
    const debts = [
      { id: "a", balance: 3000, monthlyRate: 0.12, installment: 400 },
      { id: "b", balance: 2000, monthlyRate: 0.02, installment: 250 },
    ];
    const base = simulateAvalanche({ debts, maxMonths: 120 });
    const withExtra = simulateAvalanche({ debts, extraMonthly: 600, maxMonths: 120 });
    expect(base.months).not.toBeNull();
    expect(withExtra.months).not.toBeNull();
    expect(withExtra.months!).toBeLessThanOrEqual(base.months!);
    expect(withExtra.totalInterest).toBeLessThanOrEqual(base.totalInterest);
  });

  it("simula cenário E-Se com corte, freeze e libera fluxo", () => {
    const result = simulateScenario({
      debts: [{ id: "d1", balance: 5000, monthlyRate: 0.12, installment: 500 }],
      monthlyIncome: 15000,
      monthlyExpenses: 5000,
      recurringNonEssential: 400,
      variableExpenses: 1000,
      newInstallmentMonthly: 300,
      newInstallmentRate: 0.0399,
      extraDebtPayment: 500,
      recurringCutPercent: 50,
      variableCutPercent: 30,
      freezeNewInstallments: true,
      horizonMonths: 12,
      maxMonths: 120,
      now: new Date("2026-12-18T12:00:00Z"),
    });
    expect(result.monthlyFreedCash).toBe(500);
    expect(result.monthsSaved).toBeGreaterThan(0);
    expect(result.interestSaved).toBeGreaterThan(0);
    expect(result.series).toHaveLength(12);
    expect(result.series[0].optimizedDebt).toBeLessThan(result.series[0].baselineDebt);
    expect(result.freedomDate).toBeTruthy();
  });

  it("projeta penhascos de alívio e identifica o mês em que a parcela termina", () => {
    const projection = buildInstallmentCliff({
      now: new Date("2026-12-18T12:00:00Z"),
      months: 12,
      sources: [
        { id: "s1", label: "Compra", categoryLabel: "Outros", kind: "CARD", current: 8, total: 10, amount: 100 },
        { id: "s2", label: "Dívida", categoryLabel: "Dívida", kind: "DEBT", current: 3, total: 6, amount: 50 },
      ],
    });
    expect(projection.months[0].total).toBe(150);
    expect(projection.months[1].items).toHaveLength(2);
    expect(projection.months[1].items[0].installmentCurrent).toBe(10);
    expect(projection.months[2].items).toHaveLength(1);
    expect(projection.months[3].items).toHaveLength(0);
    expect(projection.cliffs.map((cliff) => cliff.monthIndex)).toEqual([2, 3]);
    expect(projection.cliffs[0].freedAmount).toBe(100);
    expect(projection.cliffs[1].freedAmount).toBe(50);
    expect(projection.totalCommitted).toBe(350);
  });

  it("mantém identidade matemática Pessoal + Profissional = Total", () => {
    const source = makeSource();
    const totals = splitScopeTotals(source.transactions);
    expect(totals.income.personal + totals.income.professional).toBeCloseTo(totals.income.total, 2);
    expect(totals.expenses.personal + totals.expenses.professional).toBeCloseTo(totals.expenses.total, 2);
    expect(totals.net.total).toBeCloseTo(totals.income.total - totals.expenses.total, 2);
    expect(totals.expenses.professional).toBe(9876.54);
    expect(totals.expenses.personal).toBe(663.21);
  });

  it("simula cortes de vazamentos com economia anual composta", () => {
    const result = simulateLeakCuts({
      items: [{ id: "a", amount: 100 }, { id: "b", amount: 200 }],
      decisions: { a: "cut", b: "half" },
      monthlyReturnRate: 0.01,
      dailyBurn: 10,
    });
    expect(result.monthlySaved).toBe(200);
    expect(result.annualSavings).toBe(2400);
    expect(result.annualCompounded).toBeGreaterThan(2400);
    expect(result.activeCuts).toBe(2);
    expect(result.daysLessInDebt).toBeGreaterThan(0);
  });
});

/* -------------------------------------------------------------------------- */
/* 4. Exportações seguras (CSV formula injection e SVG XSS)                   */
/* -------------------------------------------------------------------------- */

describe("export-safe — CWE-1236 e anti-SVG XSS", () => {
  it("prefixa apóstrofo em células com fórmulas", () => {
    for (const payload of ["=SUM(A1:A2)", "+1+1", "-2+2", "@cmd", "\t=1", "\r=1", "   =2"]) {
      expect(sanitizeCsvText(payload)).toBe(`'${payload}`);
    }
    expect(sanitizeCsvText("Texto normal")).toBe("Texto normal");
    expect(escapeCsvCell('=HYPERLINK("http://evil")')).toBe(
      `"'=HYPERLINK(""http://evil"")"`,
    );
    const csv = buildSafeCsv([["=1+1", 10.5, null]], { delimiter: ";" });
    expect(csv).toContain(`"'=1+1";10.5;""`);
    expect(sanitizeExportFilename("../x<script>")).not.toContain("../");
    expect(sanitizeExportFilename("")).toBe("relatorio");
  });

  it("remove script, foreignObject, atributos on* e javascript: do SVG", () => {
    const dirty = `<svg xmlns="http://www.w3.org/2000/svg" onload="alert(1)">
      <script>alert('x')</script>
      <foreignObject><div xmlns="http://www.w3.org/1999/xhtml">oi</div></foreignObject>
      <a href="javascript:alert(1)"><rect width="10" height="10" onclick="alert(2)"/></a>
      <circle cx="5" cy="5" r="4" fill="#059669"/>
    </svg>`;
    const safe = sanitizeSvgString(dirty);
    expect(safe.toLowerCase()).not.toContain("<script");
    expect(safe.toLowerCase()).not.toContain("foreignobject");
    expect(safe.toLowerCase()).not.toContain("onload");
    expect(safe.toLowerCase()).not.toContain("onclick");
    expect(safe.toLowerCase()).not.toContain("javascript:");
    expect(safe).toContain("<circle");
    expect(isSafeSvg(safe)).toBe(true);
    expect(isSafeSvg(dirty)).toBe(false);
  });
});

/* -------------------------------------------------------------------------- */
/* 5. Endpoints /api/insights/charts e /api/insights/export-audit             */
/* -------------------------------------------------------------------------- */

function jsonRequest(
  path: string,
  method: string,
  body?: unknown,
  headers?: Record<string, string>,
) {
  return new Request(`${ORIGIN}${path}`, {
    method,
    headers: {
      ...(body !== undefined ? { "content-type": "application/json" } : {}),
      ...(headers ?? {}),
    },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
}

describe("endpoints de insights — auth, anti-IDOR, CSRF, cache e auditoria", () => {
  beforeEach(() => {
    h.user = { id: "user-demo" };
    resetDemoState();
    clearRateLimitMemory();
    vi.mocked(getInsightsDatasetForUser).mockReset();
    vi.mocked(getInsightsDatasetForUser).mockImplementation(
      async (_userId: string, options: InsightsQueryOptions) =>
        buildInsightsDataset(makeSource(options)),
    );
  });

  it("GET /api/insights/charts exige autenticação (401)", async () => {
    h.user = null;
    const response = await chartsGet(jsonRequest("/api/insights/charts", "GET"));
    expect(response.status).toBe(401);
    const body = (await response.json()) as { code?: string };
    expect(body.code).toBe("UNAUTHENTICATED");
    expect(getInsightsDatasetForUser).not.toHaveBeenCalled();
  });

  it("aplica escopo por userId e rejeita userId/params extras (anti-IDOR + Zod strict)", async () => {
    h.user = { id: "user-a" };
    const response = await chartsGet(
      jsonRequest("/api/insights/charts?scopeView=personal&mode=nominal", "GET"),
    );
    expect(response.status).toBe(200);
    expect(getInsightsDatasetForUser).toHaveBeenCalledWith(
      "user-a",
      expect.objectContaining({ scopeView: "personal", mode: "nominal" }),
    );

    const idor = await chartsGet(
      jsonRequest("/api/insights/charts?userId=user-b", "GET"),
    );
    expect(idor.status).toBe(422);
    expect(((await idor.json()) as { code?: string }).code).toBe("VALIDATION_ERROR");
    expect(getInsightsDatasetForUser).toHaveBeenCalledTimes(1);
  });

  it("retorna Cache-Control private/no-store, Vary: Cookie e nosniff", async () => {
    const response = await chartsGet(jsonRequest("/api/insights/charts", "GET"));
    expect(response.status).toBe(200);
    expect(response.headers.get("cache-control")).toBe("private, no-store, max-age=0");
    expect(response.headers.get("vary")).toContain("Cookie");
    expect(response.headers.get("x-content-type-options")).toBe("nosniff");
    const body = (await response.json()) as { ok: boolean; dataset: InsightsDataset };
    expect(body.ok).toBe(true);
    expect(findSensitiveKeysDeep(body.dataset)).toEqual([]);
  });

  it("mode=index é normalizado no servidor e não devolve valores absolutos", async () => {
    const response = await chartsGet(
      jsonRequest("/api/insights/charts?mode=index&scopeView=all", "GET"),
    );
    expect(response.status).toBe(200);
    const text = await response.text();
    expect(text).not.toContain("9876.54");
    expect(text).not.toContain("30000");
    const payload = JSON.parse(text) as { dataset: InsightsDataset };
    expect(payload.dataset.meta.mode).toBe("index");
    expect(payload.dataset.scenarioSandbox.monthlyIncome).toBe(100);
    expect(payload.dataset.leaks.totalMonthly).toBe(100);
    expect(parseInsightsDataset(payload.dataset)).not.toBeNull();
  });

  it("aplica rate limit de 60 req/min por usuário com Retry-After", async () => {
    for (let i = 0; i < 60; i += 1) {
      const ok = await chartsGet(jsonRequest("/api/insights/charts", "GET"));
      expect(ok.status).toBe(200);
    }
    const limited = await chartsGet(jsonRequest("/api/insights/charts", "GET"));
    expect(limited.status).toBe(429);
    expect(Number(limited.headers.get("retry-after"))).toBeGreaterThan(0);
    expect(((await limited.json()) as { code?: string }).code).toBe("RATE_LIMITED");
  });

  it("POST /api/insights/export-audit valida CSRF, Zod strict e grava AuditLog sem PII", async () => {
    const noOrigin = await exportAuditPost(
      jsonRequest("/api/insights/export-audit", "POST", {
        chartId: "leakVortex",
        format: "CSV",
        anonymizedIndex: false,
      }),
    );
    expect(noOrigin.status).toBe(403);
    expect(((await noOrigin.json()) as { code?: string }).code).toBe("CSRF_BLOCKED");

    const crossSite = await exportAuditPost(
      jsonRequest(
        "/api/insights/export-audit",
        "POST",
        { chartId: "leakVortex", format: "CSV", anonymizedIndex: false },
        { origin: ORIGIN, "sec-fetch-site": "cross-site" },
      ),
    );
    expect(crossSite.status).toBe(403);
    expect(((await crossSite.json()) as { code?: string }).code).toBe("CSRF_REJECTED");

    const extra = await exportAuditPost(
      jsonRequest(
        "/api/insights/export-audit",
        "POST",
        { chartId: "leakVortex", format: "CSV", anonymizedIndex: false, description: "PII" },
        { origin: ORIGIN, "sec-fetch-site": "same-origin" },
      ),
    );
    expect(extra.status).toBe(422);
    expect(((await extra.json()) as { code?: string }).code).toBe("VALIDATION_ERROR");

    const valid = await exportAuditPost(
      jsonRequest(
        "/api/insights/export-audit",
        "POST",
        { chartId: "leakVortex", format: "PNG", anonymizedIndex: true },
        { origin: ORIGIN, "sec-fetch-site": "same-origin", "x-forwarded-for": "203.0.113.9" },
      ),
    );
    expect(valid.status).toBe(200);
    const state = await getDemoState();
    const log = state.auditLogs.find((item) => item.action === "privacy.report_exported");
    expect(log).toBeTruthy();
    expect(log?.metadata).toEqual({
      chartId: "leakVortex",
      format: "PNG",
      anonymizedIndex: true,
    });
    expect(log?.ipHash).toBeTruthy();
    // `id` é um UUID aleatório (pode conter dígitos por acaso); os demais
    // campos são estáveis e não podem carregar PII/valores do dataset.
    const serialized = JSON.stringify({ ...log, id: undefined });
    expect(serialized).not.toContain("9876");
    expect(serialized).not.toContain("http://evil");
    expect(serialized).not.toContain("123.456.789-00");
  });
});

/* -------------------------------------------------------------------------- */
/* 6. i18n e acessibilidade (SSR)                                             */
/* -------------------------------------------------------------------------- */

describe("i18n e privacidade visual no SSR", () => {
  it("mantém paridade PT/EN com todas as novas chaves sem valores vazios", () => {
    const pt = MESSAGES["pt-BR"] as Record<string, string>;
    const en = MESSAGES["en-US"] as Record<string, string>;
    expect(Object.keys(pt).sort()).toEqual(Object.keys(en).sort());
    for (const key of [
      "insights.title",
      "privacy.maskedValue",
      "privacy.bar.title",
      "privacy.xray.title",
      "insights.leaks.title",
      "insights.installments.title",
      "insights.float.title",
      "insights.debt.title",
      "insights.heartbeat.title",
      "insights.scope.title",
      "insights.payslip.title",
      "insights.compass.title",
      "insights.scenario.title",
      "insights.reconciliation.title",
      "insights.cvmNotice",
      "nav.insights",
    ]) {
      expect(pt[key], `pt:${key}`).toBeTruthy();
      expect(en[key], `en:${key}`).toBeTruthy();
    }
    for (const locale of ["pt-BR", "en-US"] as const) {
      for (const [key, value] of Object.entries(MESSAGES[locale])) {
        expect(value.trim().length, `${locale}:${key}`).toBeGreaterThan(0);
      }
    }
  });

  it("AmountValue normal exibe valor e, no Modo Discreto SSR, oculta valor no DOM/aria-label/title", () => {
    const normal = renderToStaticMarkup(
      React.createElement(AmountValue, {
        value: 9876.54,
        transactionType: "EXPENSE",
        locale: "pt-BR",
        testId: "amount-normal",
      }),
    );
    expect(normal).toContain("9.876,54");

    const hidden = renderToStaticMarkup(
      React.createElement(PrivacyPreferencesProvider, {
        initialPreferences: { stealth: true },
        children: React.createElement(AmountValue, {
          value: 9876.54,
          transactionType: "EXPENSE",
          locale: "pt-BR",
          testId: "amount-hidden",
        }),
      }),
    );
    expect(hidden).not.toContain("9.876,54");
    expect(hidden).not.toContain("9876.54");
    expect(hidden).toContain("R$ ••••,••");
    expect(hidden).toContain('data-masked="true"');
    // Nenhum atributo aria-label/title contém o valor numérico.
    const attrs = hidden.match(/(?:aria-label|title)="[^"]*"/g) ?? [];
    for (const attr of attrs) expect(attr).not.toMatch(/9\.?876/);
  });

  it("PrivacyShieldBar renderiza estado discreto e atalho acessível", () => {
    const html = renderToStaticMarkup(
      React.createElement(PrivacyPreferencesProvider, {
        initialPreferences: { stealth: true },
        children: React.createElement(PrivacyShieldBar),
      }),
    );
    expect(html).toContain('data-testid="privacy-shield-bar"');
    expect(html).toContain('data-testid="privacy-stealth-active"');
    expect(html).toContain('aria-pressed="true"');
    expect(html).toContain("Modo Discreto");
    expect(html).toContain("Modo Índice (Base 100)");
  });
});
