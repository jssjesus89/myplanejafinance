import fs from "node:fs";
import path from "node:path";
import { beforeEach, describe, expect, it } from "vitest";
import * as XLSX from "xlsx";
import { buildAdvisoryReport } from "@/lib/advisory";
import { getDemoState } from "@/lib/demo-store";
import {
  addMonthsToCivilDate,
  civilDateInBrazil,
  deriveCycleOpeningDate,
  isValidCivilDateString,
} from "@/lib/date";
import { isFutureTransaction } from "@/lib/finance";
import { buildInsightsDataset } from "@/lib/finance/chart-dtos";
import { buildMonthlySeries } from "@/lib/finance/evolution";
import { periodTransactions, resolveBankPeriod } from "@/lib/finance/periods";
import { simulateLeakCuts } from "@/lib/finance/scenario-engine";
import { parseCreditCard } from "@/lib/import/credit-card";
import { parseDateWithReference } from "@/lib/import/layout";
import { extractLabeledMoney, parseCsv, parseDate, parsePdfText, parseRate } from "@/lib/import/parse";
import { parseWorkbook, readSpreadsheet, type BinaryFileLike } from "@/lib/import/spreadsheet";
import type { DocumentMetadata } from "@/lib/import/types";
import { parseAmount, tryParseMoney } from "@/lib/money";
import {
  createTransaction,
  getDebts,
  getRecurring,
  importPayslip,
  isDemoMode,
  resetFinancialData,
  syncEntitiesFromImport,
  updateTransaction,
} from "@/lib/repository";
import type { Account, Category, DashboardMetrics, Indicators, Transaction } from "@/lib/types";
import { addMonths, monthKey } from "@/lib/utils";

function fileFromBuffer(buffer: ArrayBuffer, name = "planilha.xlsx"): BinaryFileLike {
  return { name, arrayBuffer: async () => buffer };
}

const indicators: Indicators = {
  selicAnnual: 0.15,
  cdiAnnual: 0.149,
  selicMonthly: 0.0117,
  cdiMonthly: 0.01162,
  source: "fallback",
  updatedAt: "2026-12-18T12:00:00.000Z",
};

const baseMetrics = (overrides: Partial<DashboardMetrics> = {}): DashboardMetrics => ({
  netWorth: 0,
  totalDebt: 0,
  reimbursementsPending: 0,
  freeCashFlow: 0,
  incomeCommitment: 0,
  monthlyIncome: 8000,
  monthlyExpenses: 5000,
  personalExpenses: 5000,
  corporateExpenses: 0,
  checkingBalance: 0,
  refundPocket: 0,
  cardInvoice: 0,
  savingsRate: 0,
  ...overrides,
});

async function demoUserId() {
  const state = await getDemoState();
  return state.users[0]!.id;
}

describe("auditoria numérica — regressões CRÍTICO/ALTO", () => {
  beforeEach(async () => {
    if (!isDemoMode()) return;
    await resetFinancialData(await demoUserId());
  });

  it("aceita célula numérica do Excel com 1 casa decimal (25.5) e arredonda ruído de ponto flutuante", async () => {
    expect(parseAmount("25.5")).toBe(25.5);
    expect(parseAmount("10.50")).toBe(10.5);
    expect(parseAmount("1.2345")).toBe(0);
    expect(tryParseMoney("25.5")).toMatchObject({ ok: true, cents: 2550, format: "dot-decimal" });

    const workbook = XLSX.utils.book_new();
    const sheet = XLSX.utils.aoa_to_sheet([
      ["Data", "Descrição", "Valor", "Tipo"],
      ["12/01/2026", "Padaria", 25.5, "D"],
      ["13/01/2026", "Salário", 10.5, "C"],
      ["14/01/2026", "Mercado", -25.5],
      ["15/01/2026", "Fórmula", 10.500000000000002, "D"],
    ]);
    XLSX.utils.book_append_sheet(workbook, sheet, "Conta");
    const buffer = XLSX.write(workbook, { type: "array", bookType: "xlsx" }) as ArrayBuffer;
    const parsed = parseWorkbook(await readSpreadsheet(fileFromBuffer(buffer)));
    expect(parsed.rows).toHaveLength(4);
    expect(parsed.rows.find((row) => row.description === "Padaria")).toMatchObject({
      amount: 25.5,
      direction: "debit",
    });
    expect(parsed.rows.find((row) => row.description === "Salário")).toMatchObject({
      amount: 10.5,
      direction: "credit",
    });
    expect(parsed.rows.find((row) => row.description === "Mercado")).toMatchObject({
      amount: 25.5,
      direction: "debit",
    });
    expect(parsed.rows.find((row) => row.description === "Fórmula")).toMatchObject({
      amount: 10.5,
      direction: "debit",
    });
  });

  it("rejeita datas civis inexistentes em parseDate, parseDateWithReference e no schema manual", () => {
    expect(parseDate("31/02/2026")).toBeNull();
    expect(parseDate("29/02/2026")).toBeNull();
    expect(parseDate("29/02/2024")).toBe("2024-02-29");
    expect(parseDate("2026-13-01")).toBeNull();
    expect(parseDate("2026-04-31")).toBeNull();
    expect(parseDate("20260231")).toBeNull();
    expect(parseDateWithReference("31/02/2026", "2026-12-13")).toBeNull();
    expect(parseDateWithReference("2026-13-01", "2026-12-13")).toBeNull();
    expect(isValidCivilDateString("2026-02-29")).toBe(false);
    expect(isValidCivilDateString("2024-02-29")).toBe(true);
  });

  it("extrai o valor do lançamento (não o saldo) e ignora datas/anos em rótulos", () => {
    const parsed = parsePdfText(
      "10/12/2026 PIX RECEBIDO MARIO 1.000,00 5.000,00",
      "PDF",
      { referenceDate: "2026-12-13" },
    );
    expect(parsed.rows[0]).toMatchObject({ amount: 1000 });
    expect(parsed.rows[0]!.description).toBe("PIX RECEBIDO MARIO");
    expect(parsed.rows[0]!.description).not.toContain("5.000,00");

    expect(
      extractLabeledMoney(
        "Total desta fatura R$ 1.500,00 Vencimento 10/12/2026",
        [/total desta fatura/],
      ),
    ).toBe(1500);
    expect(extractLabeledMoney("Vencimento 10/12/2026", [/vencimento/])).toBeNull();

    const installment = parsePdfText(
      "10/12/2026 COMPRA 3/10 NOTEBOOK 400,00",
      "PDF",
      { referenceDate: "2026-12-13" },
    );
    expect(installment.rows[0]).toMatchObject({ amount: 400 });
    expect(installment.rows[0]!.description).toContain("3/10");

    expect(parseRate("0.89% a.m.")).toBeCloseTo(0.0089, 6);
    expect(parseRate("1.5")).toBeCloseTo(0.015, 6);
  });

  it("normaliza datas civis manuais ao meio-dia UTC e não trata lançamento de hoje como futuro", async () => {
    const userId = await demoUserId();
    const created = await createTransaction(userId, {
      type: "EXPENSE",
      description: "Data manual",
      amount: 10,
      occurredAt: "2026-01-01",
    });
    expect(created.occurredAt).toBe("2026-01-01T12:00:00.000Z");
    expect(monthKey(created.occurredAt)).toBe("2026-01");
    expect(civilDateInBrazil(created.occurredAt)).toBe("2026-01-01");

    const updated = await updateTransaction(userId, created.id, { occurredAt: "2026-02-01" });
    expect(updated?.occurredAt).toBe("2026-02-01T12:00:00.000Z");

    const now = new Date("2026-12-27T11:00:00.000Z"); // 08:00 BRT
    expect(isFutureTransaction("2026-12-27T12:00:00.000Z", now)).toBe(false);
    expect(isFutureTransaction("2026-12-28T12:00:00.000Z", now)).toBe(true);

    const todayTx: Transaction = {
      id: "today",
      type: "EXPENSE",
      description: "Hoje",
      merchant: null,
      amount: 20,
      occurredAt: "2026-12-27T12:00:00.000Z",
      categoryId: null,
      category: null,
      isReimbursable: false,
      reimbursementStatus: "NONE",
      installmentCurrent: null,
      installmentTotal: null,
      source: "CSV",
      createdAt: "2026-12-27T12:00:00.000Z",
    };
    const rows = periodTransactions(
      [todayTx],
      { start: "2026-12-01", end: "2026-12-31" },
      now,
    );
    expect(rows.map((row) => row.id)).toEqual(["today"]);
  });

  it("addMonths faz clamp de fim de mês e não duplica/omite meses", () => {
    const mar31 = new Date(2026, 2, 31, 12);
    expect(addMonths(mar31, -1).getMonth()).toBe(1);
    expect(addMonths(mar31, -1).getDate()).toBe(28);
    expect(addMonths(new Date(2026, 0, 31, 12), 1).getDate()).toBe(28);
    expect(addMonths(new Date(2026, 4, 31, 12), 1).getDate()).toBe(30);
    expect(addMonthsToCivilDate("2026-03-31", -1)).toBe("2026-02-28");

    const last = resolveBankPeriod({ range: "last" }, mar31);
    expect(last).toMatchObject({ start: "2026-02-01", end: "2026-02-28", month: "2026-02" });

    const series = buildMonthlySeries({
      now: mar31,
      months: 6,
      transactions: [],
      snapshots: [],
      debts: [],
      accounts: [],
      investments: [],
      refundPocket: 0,
    });
    expect(series.map((month) => month.month)).toEqual([
      "2025-10",
      "2025-11",
      "2025-12",
      "2026-01",
      "2026-02",
      "2026-03",
    ]);
  });

  it("abertura da fatura nunca fica posterior ao fechamento em dias 29–31", async () => {
    expect(deriveCycleOpeningDate("2026-03-31")).toBe("2026-03-01");
    expect(deriveCycleOpeningDate("2026-05-31")).toBe("2026-05-01");
    expect(deriveCycleOpeningDate("2026-03-30")).toBe("2026-03-01");

    const parsed = parseCreditCard({
      text: "Data de fechamento 31/03/2026",
      rows: [],
    });
    expect(parsed.metadata.creditCard?.openingDate).toBe("2026-03-01");

    const userId = await demoUserId();
    const sync = await syncEntitiesFromImport(userId, {
      documentType: "CREDIT_CARD",
      metadata: {
        documentType: "CREDIT_CARD",
        totals: { total: 100, income: 0, expenses: 100, reimbursable: 0, installments: 0 },
        creditCard: {
          invoiceTotal: 100,
          totalPurchasesAmount: 100,
          chargesAmount: 0,
          closingDate: "2026-03-31",
          dueDate: "2026-04-10",
          installmentTotal: 0,
          futureCommitted: 0,
          reversed: 0,
          reimbursableTotal: 0,
          installmentCount: 0,
        },
      },
    });
    const statement = (await getDemoState()).creditCardStatements.find(
      (item) => item.id === sync.creditCardStatementId,
    );
    expect(statement?.openingDate.slice(0, 10)).toBe("2026-03-01");
    expect(statement?.closingDate.slice(0, 10)).toBe("2026-03-31");
    expect((statement?.openingDate ?? "") < (statement?.closingDate ?? "")).toBe(true);
  });

  it("Parecer separa saldo positivo e cheque especial por conta e não duplica assinaturas sincronizadas", async () => {
    const accounts: Account[] = [
      {
        id: "a1",
        name: "Conta 01",
        kind: "checking",
        isActive: true,
        balance: 5000,
        overdraftLimit: 0,
        monthlyRate: 0.08,
      },
      {
        id: "a2",
        name: "Conta 02",
        kind: "checking",
        isActive: true,
        balance: -1000,
        overdraftLimit: 5000,
        monthlyRate: 0.08,
      },
    ];
    const report = buildAdvisoryReport({
      metrics: baseMetrics({
        checkingBalance: 4000,
        reimbursementsPending: 800,
      }),
      debts: [],
      accounts,
      recurring: [],
      transactions: [],
      categories: [],
      indicators,
      refundPocket: 0,
    });
    expect(report.diagnosis.emergencyFund).toBe(5000);
    const reimbursementLeak = report.leaks.find((leak) => leak.id === "reembolsos");
    expect(reimbursementLeak?.severity).toBe("high");
    expect(reimbursementLeak?.description).toContain("cheque especial");

    const userId = await demoUserId();
    const bankMetadata: DocumentMetadata = {
      documentType: "BANK_STATEMENT",
      totals: { total: 0, income: 0, expenses: 100, reimbursable: 0, installments: 0 },
      bank: {
        closingBalance: 1000,
        overdraftLimit: null,
        overdraftUsed: null,
        overdraftAvailable: null,
        totalIncome: 0,
        totalExpenses: 100,
        recurringIncome: 0,
        extraIncome: 0,
        pixTransfers: 0,
        autoDebits: 100,
        insurance: 0,
        subscriptions: 100,
        overdraftInterest: 0,
        iof: 0,
      },
    };
    await syncEntitiesFromImport(userId, {
      documentType: "BANK_STATEMENT",
      metadata: bankMetadata,
      rows: [],
    });
    const recurring = await getRecurring(userId);
    expect(recurring.find((item) => item.name === "Assinaturas e serviços")?.amount).toBe(100);
    const syncedReport = buildAdvisoryReport({
      metrics: baseMetrics({ checkingBalance: 1000 }),
      debts: [],
      accounts: [],
      recurring,
      transactions: [],
      categories: [],
      indicators,
      refundPocket: 0,
      importSummary: { documentType: "BANK_STATEMENT", metadata: bankMetadata },
    });
    expect(syncedReport.leaks.find((leak) => leak.id === "recorrentes")?.amount).toBe(100);
  });

  it("dias a menos de dívida usa queima diária sem dividir por 30 novamente", () => {
    const result = simulateLeakCuts({
      items: [{ id: "a", amount: 200 }],
      decisions: { a: "cut" },
      monthlyReturnRate: 0.01,
      dailyBurn: 10,
    });
    expect(result.annualCompounded).toBeCloseTo(2536.5, 2);
    expect(result.daysLessInDebt).toBeCloseTo(253.65, 2);
  });

  it("normaliza vazamentos de períodos maiores que 30 dias para base mensal", () => {
    const category: Category = {
      id: "cat1",
      name: "Alimentação",
      slug: "alimentacao",
      color: "#f97316",
      icon: "utensils",
      kind: "EXPENSE",
      isDefault: true,
      keywords: [],
    };
    const transaction: Transaction = {
      id: "t1",
      type: "EXPENSE",
      description: "Restaurante",
      merchant: null,
      amount: 900,
      occurredAt: "2026-12-01T12:00:00.000Z",
      categoryId: category.id,
      category,
      isReimbursable: false,
      reimbursementStatus: "NONE",
      installmentCurrent: null,
      installmentTotal: null,
      source: "MANUAL",
      createdAt: "2026-12-01T12:00:00.000Z",
    };
    const dataset = buildInsightsDataset({
      now: new Date("2026-12-18T12:00:00.000Z"),
      month: "2026-12",
      scopeView: "all",
      mode: "nominal",
      period: { start: "2026-09-19", end: "2026-12-17", days: 90, range: null },
      transactions: [transaction],
      periodTransactions: [transaction],
      categories: [category],
      accounts: [],
      debts: [],
      recurring: [],
      refundPocket: 0,
      latestPayslip: null,
      monthHistory: [],
      metrics: baseMetrics({ monthlyExpenses: 900, personalExpenses: 900 }),
      indicators,
      twoFactorEnabled: false,
    });
    expect(dataset.leaks.items.find((item) => item.id === "dining_out")?.amount).toBe(300);
    expect(dataset.leaks.totalMonthly).toBe(300);
  });

  it("consignado usa o Valor devedor informado no holerite (e preserva saldo quando 0,00)", async () => {
    const userId = await demoUserId();
    const loan = {
      bank: "341",
      contractRef: "c0123456789abcdef",
      totalAmount: 6000,
      discountedAmount: 500,
      outstandingReported: 4500,
    };
    const makeMeta = (outstandingReported: number) =>
      ({
        referenceMonth: "2026-11",
        referenceLabel: "11/2026",
        kind: "MONTHLY",
        isProvisional: false,
        payDate: "2026-11-30",
        grossTotal: 6000,
        deductionsTotal: 500,
        netTotal: 5500,
        fgtsMonth: null,
        fgts13: null,
        fgtsBase: null,
        fgts13Base: null,
        inssBase: null,
        irBase: null,
        inssTotal: null,
        irrfTotal: null,
        consignadoTotal: 500,
        items: [{ code: "0010", description: "Salário", amount: 6000, quantity: null, kind: "EARNING" }],
        loans: [{ ...loan, outstandingReported }],
        netRealIncome: 5500,
      }) as unknown as Parameters<typeof importPayslip>[1]["metadata"];

    await importPayslip(userId, { metadata: makeMeta(4500), source: "PDF" });
    let debt = (await getDebts(userId)).find((item) => item.kind === "PAYROLL_LOAN");
    expect(debt).toMatchObject({
      outstandingBalance: 4500,
      payoffBalance: 4500,
      onTimeBalance: 4500,
      installmentAmount: 500,
    });

    await importPayslip(userId, { metadata: makeMeta(4200), source: "PDF" });
    debt = (await getDebts(userId)).find((item) => item.kind === "PAYROLL_LOAN");
    expect(debt?.outstandingBalance).toBe(4200);
    expect(debt?.payoffBalance).toBe(4200);

    await importPayslip(userId, { metadata: makeMeta(0), source: "PDF" });
    debt = (await getDebts(userId)).find((item) => item.kind === "PAYROLL_LOAN");
    expect(debt?.outstandingBalance).toBe(4200);
    expect(debt?.payoffBalance).toBe(4200);
  });

  it("estornos da fatura abatem a compra correspondente e o total líquido", () => {
    const full = parseCreditCard({
      text: "",
      rows: [
        { date: "2026-12-01", description: "Compra X", amount: 100, direction: "debit" },
        { date: "2026-12-02", description: "ESTORNO Compra X", amount: 100, direction: "credit" },
      ],
    });
    expect(full.rows).toHaveLength(0);
    expect(full.metadata.creditCard).toMatchObject({
      invoiceTotal: 0,
      totalPurchasesAmount: 0,
      reversed: 100,
      chargesAmount: 0,
    });
    expect(full.metadata.totals.expenses).toBe(0);
    expect(full.warnings.some((warning) => /Estornos abatidos/.test(warning))).toBe(true);

    const partial = parseCreditCard({
      text: "",
      rows: [
        { date: "2026-12-01", description: "Compra X", amount: 100, direction: "debit" },
        { date: "2026-12-02", description: "ESTORNO Compra X", amount: 40, direction: "credit" },
      ],
    });
    expect(partial.rows).toHaveLength(1);
    expect(partial.rows[0]?.amount).toBe(60);
    expect(partial.metadata.creditCard?.invoiceTotal).toBe(60);

    const installment = parseCreditCard({
      text: "",
      rows: [
        { date: "2026-12-01", description: "Notebook 3/10", amount: 400, direction: "debit" },
        { date: "2026-12-02", description: "ESTORNO Notebook", amount: 400, direction: "credit" },
      ],
    });
    expect(installment.rows).toHaveLength(0);
    expect(installment.metadata.creditCard).toMatchObject({
      installmentTotal: 0,
      futureCommitted: 0,
      installmentCount: 0,
    });
  });

  it("sufixo bancário C/D colado ao valor define a direção via parser central", () => {
    const csv = (value: string) => parseCsv(`Data;Histórico;Valor\n05/12/2026;TED 12345;${value}`).rows[0];
    expect(csv("500,00C")).toMatchObject({ amount: 500, direction: "credit" });
    expect(csv("500,00D")).toMatchObject({ amount: 500, direction: "debit" });
    expect(csv("500,00 C")).toMatchObject({ amount: 500, direction: "credit" });
    expect(csv("500,00 D")).toMatchObject({ amount: 500, direction: "debit" });
  });

  it("dashboard Prisma não limita a leitura de transações a 2.000 linhas", () => {
    const source = fs.readFileSync(
      path.join(process.cwd(), "src/lib/repository.ts"),
      "utf8",
    );
    const start = source.indexOf("export async function getDashboardData");
    const end = source.indexOf("export async function exportUserData", start);
    const dashboardSource = source.slice(start, end);
    expect(dashboardSource).toContain("client.transaction.findMany");
    expect(dashboardSource).not.toMatch(/client\.transaction\.findMany\(\{[\s\S]*?take:\s*2000/);
    expect(dashboardSource).not.toMatch(/orderBy:\s*\{\s*occurredAt:\s*"desc"\s*\},\s*take:/);
  });
});
