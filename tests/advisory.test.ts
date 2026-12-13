import { describe, expect, it } from "vitest";
import { buildAdvisoryReport } from "@/lib/advisory";
import type { AdvisoryImportSummary } from "@/lib/advisory";
import type { Account, DashboardMetrics, Debt, Indicators } from "@/lib/types";

const indicators: Indicators = {
  selicAnnual: 0.15,
  cdiAnnual: 0.149,
  selicMonthly: Math.pow(1.15, 1 / 12) - 1,
  cdiMonthly: Math.pow(1.149, 1 / 12) - 1,
  source: "fallback",
  updatedAt: "2026-01-15T12:00:00.000Z",
};

const metrics = (overrides: Partial<DashboardMetrics> = {}): DashboardMetrics => ({
  netWorth: 20_000,
  totalDebt: 12_000,
  reimbursementsPending: 800,
  freeCashFlow: 3_000,
  incomeCommitment: 0.1,
  monthlyIncome: 8_000,
  monthlyExpenses: 5_000,
  personalExpenses: 4_000,
  corporateExpenses: 1_000,
  checkingBalance: 2_000,
  refundPocket: 3_000,
  cardInvoice: 1_500,
  savingsRate: 0.375,
  ...overrides,
});

const debt = (overrides: Partial<Debt>): Debt => ({
  id: "d1",
  name: "Cartão",
  kind: "CREDIT_CARD",
  outstandingBalance: 2_000,
  payoffBalance: 2_000,
  onTimeBalance: 2_400,
  installmentAmount: 400,
  monthlyRate: 0.09,
  totalInstallments: 12,
  paidInstallments: 6,
  creditLimit: null,
  isActive: true,
  ...overrides,
});

const baseInput = (overrides: Partial<Parameters<typeof buildAdvisoryReport>[0]> = {}) => ({
  metrics: metrics(),
  debts: [debt({})],
  accounts: [] as Account[],
  recurring: [],
  transactions: [],
  categories: [],
  indicators,
  refundPocket: 3_000,
  now: new Date("2026-01-15T12:00:00.000Z"),
  ...overrides,
});

describe("parecer do consultor", () => {
  it("gera as quatro seções com dívidas classificadas", () => {
    const report = buildAdvisoryReport(baseInput());

    expect(report.diagnosis.netRealIncome).toBe(8_000);
    expect(report.diagnosis.freeCashFlow).toBe(3_000);
    expect(report.debtPlan.classification.items).toHaveLength(1);
    expect(report.debtPlan.classification.items[0].level).toBe(1);
    expect(report.debtPlan.steps.length).toBeGreaterThan(0);
    expect(report.investments.phases).toHaveLength(3);
    expect(report.privacy.documentUploaded).toBe(false);
    expect(report.privacy.sanitizedPayload).toBe(true);
    expect(report.indicators.cdiAnnual).toBe(indicators.cdiAnnual);
  });

  it("usa a Renda Líquida Real do holerite quando disponível", () => {
    const importSummary: AdvisoryImportSummary = {
      documentType: "PAYSLIP",
      metadata: {
        documentType: "PAYSLIP",
        payslip: {
          baseSalary: 9_000,
          advance: 2_000,
          inss: 900,
          irrf: 500,
          payrollLoans: 400,
          netRealIncome: 9_200,
        },
        totals: { total: 9_200, income: 9_200, expenses: 0, reimbursable: 0, installments: 0 },
      },
    };

    const report = buildAdvisoryReport(baseInput({ importSummary }));
    expect(report.diagnosis.netRealIncome).toBe(9_200);
    expect(report.diagnosis.importedDocument).toBe("PAYSLIP");
  });

  it("incorpora financiamento importado quando não existe dívida equivalente", () => {
    const importSummary: AdvisoryImportSummary = {
      documentType: "FINANCING_REAL_ESTATE",
      metadata: {
        documentType: "FINANCING_REAL_ESTATE",
        financing: {
          system: "SAC",
          installment: 1_710,
          monthlyRate: 0.0089,
          annualRate: 0.1147,
          cetMonthly: 0.0091,
          cetAnnual: 0.1147,
          totalInstallments: 240,
          paidInstallments: 72,
          payoffBalance: 180_250,
          onTimeBalance: 214_800,
          savings: 34_550,
        },
        totals: { total: 1_710, income: 0, expenses: 1_710, reimbursable: 0, installments: 287_280 },
      },
    };

    const report = buildAdvisoryReport(baseInput({ importSummary }));
    const imported = report.debtPlan.classification.items.find((item) => item.kind === "REAL_ESTATE");
    expect(imported).toBeDefined();
    expect(imported?.origin).toBe("IMPORT");
    expect(imported?.level).toBe(4);
    expect(imported?.presentBalance).toBeCloseTo(180_250, 2);
  });

  it("não duplica financiamento importado já cadastrado", () => {
    const importSummary: AdvisoryImportSummary = {
      documentType: "FINANCING_VEHICLE",
      metadata: {
        documentType: "FINANCING_VEHICLE",
        financing: {
          system: "PRICE",
          installment: 500,
          monthlyRate: 0.015,
          annualRate: 0.195,
          cetMonthly: 0.015,
          cetAnnual: 0.195,
          totalInstallments: 48,
          paidInstallments: 12,
          payoffBalance: 18_000,
          onTimeBalance: 21_000,
          savings: 3_000,
        },
        totals: { total: 500, income: 0, expenses: 500, reimbursable: 0, installments: 18_000 },
      },
    };

    const existing = debt({
      id: "car-existing",
      name: "Financiamento Corolla",
      kind: "VEHICLE",
      installmentAmount: 500,
      monthlyRate: 0.015,
      payoffBalance: 18_000,
      onTimeBalance: 21_000,
    });

    const report = buildAdvisoryReport(baseInput({ importSummary, debts: [existing] }));
    const vehicles = report.debtPlan.classification.items.filter((item) => item.kind === "VEHICLE");
    expect(vehicles).toHaveLength(1);
  });

  it("cria reserva de 3 a 6 meses nas fases de investimento", () => {
    const report = buildAdvisoryReport(baseInput());
    expect(report.investments.phases[0].targetAmount).toBe(5_000);
    expect(report.investments.phases[1].targetAmount).toBe(30_000);
    expect(report.investments.cdiNetMonthly).toBeCloseTo(indicators.cdiMonthly * 0.85, 6);
  });
});
