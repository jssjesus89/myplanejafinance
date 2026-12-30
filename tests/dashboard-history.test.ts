import { beforeEach, describe, expect, it } from "vitest";
import { getDemoState } from "@/lib/demo-store";
import {
  accumulatedBalanceUntil,
  buildMonthHistory,
  buildPeriodComparison,
  isRetroactiveMonth,
  monthFullLabel,
  monthShortLabel,
  shiftMonth,
  snapshotHealthStatus,
} from "@/lib/finance/history";
import { summarizePayslipItems } from "@/lib/finance/payslip";
import { buildWorkExpensesSummary } from "@/lib/finance/work-expenses";
import { parsePayslip } from "@/lib/import/payslip";
import {
  createTransaction,
  getCreditCardStatementForMonth,
  getCreditCardStatementTransactions,
  getDashboardData,
  getPayslipForMonth,
  importPayslip,
  isDemoMode,
  resetFinancialData,
  syncEntitiesFromImport,
} from "@/lib/repository";
import { rebuildMonthlySnapshots } from "@/lib/monthly-snapshots";
import type { DocumentMetadata } from "@/lib/import/types";
import type { CreditCardStatement as CardStatement, Transaction as Tx } from "@/lib/types";
import { PAYSLIP_SYNTH_NEW_LOAN, PAYSLIP_SYNTH_PRIMARY } from "./fixtures/payslips";

const NOW = new Date("2026-12-15T12:00:00");

function tx(overrides: Partial<Tx>): Tx {
  return {
    id: `t-${Math.random()}`,
    type: "EXPENSE",
    description: "Teste",
    merchant: null,
    amount: 100,
    occurredAt: "2026-10-10T12:00:00.000Z",
    categoryId: null,
    category: null,
    isReimbursable: false,
    reimbursementStatus: "NONE",
    installmentCurrent: null,
    installmentTotal: null,
    source: "OFX",
    createdAt: "2026-10-10T12:00:00.000Z",
    ...overrides,
  };
}

function statement(overrides: Partial<CardStatement>): CardStatement {
  return {
    id: `s-${Math.random()}`,
    referenceMonth: "2026-10",
    openingDate: "2026-09-27T12:00:00.000Z",
    closingDate: "2026-10-26T12:00:00.000Z",
    nextClosingDate: "2026-11-26T12:00:00.000Z",
    dueDate: "2026-11-03T12:00:00.000Z",
    totalInvoiceAmount: 1000,
    totalPurchasesAmount: 1000,
    chargesAmount: 0,
    creditLimitTotal: 5000,
    creditLimitUsed: 1000,
    creditLimitAvailable: 4000,
    futureInstallmentsTotal: 0,
    declaredPurchasesTotal: null,
    nextInvoiceAmount: null,
    otherInvoicesAmount: null,
    previousInvoiceTotal: null,
    lastPaymentAmount: null,
    lastPaymentDate: null,
    financedBalance: null,
    ...overrides,
  };
}

function creditCardMetadata(input: {
  invoiceTotal: number;
  closingDate: string;
  dueDate: string;
  openingDate: string;
  totalPurchasesAmount?: number;
}): DocumentMetadata {
  return {
    documentType: "CREDIT_CARD",
    totals: {
      total: input.invoiceTotal,
      income: 0,
      expenses: input.invoiceTotal,
      reimbursable: 0,
      installments: 0,
    },
    creditCard: {
      invoiceTotal: input.invoiceTotal,
      totalPurchasesAmount: input.totalPurchasesAmount ?? input.invoiceTotal,
      chargesAmount: 0,
      installmentTotal: 0,
      futureCommitted: 0,
      reversed: 0,
      reimbursableTotal: 0,
      installmentCount: 0,
      openingDate: input.openingDate,
      closingDate: input.closingDate,
      dueDate: input.dueDate,
      nextClosingDate: null,
      creditLimit: 5000,
      creditLimitTotal: 5000,
      creditLimitUsed: input.invoiceTotal,
      creditLimitAvailable: 5000 - input.invoiceTotal,
      cetMonthly: null,
      cetAnnual: null,
      futureInstallmentsTotal: 0,
    },
  };
}

async function demoUserId() {
  const state = await getDemoState();
  return state.users[0]!.id;
}

async function resetDemo() {
  const id = await demoUserId();
  await resetFinancialData(id);
  return id;
}

describe("histórico mensal, seletor retroativo e variação MoM (funções puras)", () => {
  it("formata rótulos, navega meses sequencialmente e identifica mês retroativo", () => {
    expect(monthFullLabel("2026-10")).toBe("Outubro/2026");
    expect(monthShortLabel("2026-10")).toBe("Out/2026");
    expect(shiftMonth("2026-01", -1)).toBe("2025-12");
    expect(shiftMonth("2026-12", 1)).toBe("2027-01");
    expect(shiftMonth("2026-10", -1)).toBe("2026-09");
    expect(isRetroactiveMonth("2026-11", NOW)).toBe(true);
    expect(isRetroactiveMonth("2026-12", NOW)).toBe(false);
    expect(isRetroactiveMonth(null, NOW)).toBe(false);
  });

  it("classifica o farol de saúde financeira do snapshot", () => {
    expect(
      snapshotHealthStatus({ income: 5000, expenses: 3000, freeCashFlow: 2000, savingsRate: 0.4 }),
    ).toBe("SAUDAVEL");
    expect(
      snapshotHealthStatus({ income: 5000, expenses: 4700, freeCashFlow: 300, savingsRate: 0.06 }),
    ).toBe("ATENCAO");
    expect(
      snapshotHealthStatus({ income: 5000, expenses: 5500, freeCashFlow: -500, savingsRate: -0.1 }),
    ).toBe("CRITICO");
  });

  it("monta indicadores de documentos e farol por mês", () => {
    const history = buildMonthHistory({
      transactions: [
        tx({ id: "oct-bank", occurredAt: "2026-10-05T12:00:00.000Z", paymentMethod: "PIX" }),
        tx({
          id: "oct-card",
          occurredAt: "2026-10-10T12:00:00.000Z",
          paymentMethod: "CREDIT_CARD",
          amount: 300,
        }),
        tx({
          id: "nov-bank",
          occurredAt: "2026-11-06T12:00:00.000Z",
          type: "INCOME",
          amount: 5000,
          paymentMethod: "PIX",
        }),
        tx({
          id: "future",
          occurredAt: "2027-01-05T12:00:00.000Z",
          paymentMethod: "PIX",
        }),
      ],
      statements: [
        statement({ referenceMonth: "2026-10", dueDate: "2026-11-03T12:00:00.000Z" }),
      ],
      payslips: [
        {
          id: "p-11",
          referenceMonth: "2026-11",
          referenceLabel: "Novembro/2026",
          kind: "MONTHLY",
          isProvisional: false,
          payDate: "2026-11-30T12:00:00.000Z",
          grossTotal: 5000,
          deductionsTotal: 3000,
          netTotal: 2000,
          fgtsMonth: null,
          fgts13: null,
          fgtsBase: null,
          fgts13Base: null,
          inssBase: null,
          irBase: null,
          inssTotal: null,
          irrfTotal: null,
          consignadoTotal: null,
          items: [],
          loans: [],
          createdAt: "2026-11-30T12:00:00.000Z",
        },
      ],
      snapshots: [
        {
          month: "2026-10",
          income: 0,
          expenses: 400,
          freeCashFlow: -400,
          savingsRate: 0,
          debtBalance: null,
          debtPayments: null,
          investmentBalance: null,
          netWorth: null,
          reserveMonths: null,
        },
      ],
      referenceMonth: "2026-10",
      now: NOW,
    });

    const byMonth = new Map(history.map((item) => [item.month, item]));
    expect(byMonth.has("2027-01")).toBe(false);
    expect(byMonth.get("2026-10")).toMatchObject({
      hasBank: true,
      hasCard: true,
      hasPayslip: false,
      hasSnapshot: true,
      status: "CRITICO",
    });
    expect(byMonth.get("2026-11")).toMatchObject({
      hasBank: true,
      hasCard: true,
      hasPayslip: true,
      hasSnapshot: false,
      status: "SAUDAVEL",
    });
    expect(byMonth.get("2026-12")).toBeDefined();
  });

  it("calcula variação MoM e saldo acumulado até o fim do mês retroativo", () => {
    const transactions: Tx[] = [
      tx({ id: "sep-in", type: "INCOME", amount: 4000, occurredAt: "2026-09-05T12:00:00.000Z" }),
      tx({ id: "sep-out", type: "EXPENSE", amount: 2000, occurredAt: "2026-09-10T12:00:00.000Z" }),
      tx({ id: "oct-in", type: "INCOME", amount: 5000, occurredAt: "2026-10-05T12:00:00.000Z" }),
      tx({ id: "oct-out", type: "EXPENSE", amount: 3000, occurredAt: "2026-10-10T12:00:00.000Z" }),
      tx({ id: "oct-transfer", type: "TRANSFER", amount: 9000, occurredAt: "2026-10-15T12:00:00.000Z" }),
      tx({ id: "nov-out", type: "EXPENSE", amount: 500, occurredAt: "2026-11-10T12:00:00.000Z" }),
      tx({ id: "dec-in", type: "INCOME", amount: 1000, occurredAt: "2026-12-01T12:00:00.000Z" }),
      tx({ id: "future", type: "EXPENSE", amount: 7000, occurredAt: "2026-12-20T12:00:00.000Z" }),
    ];
    const period = { key: "2026-10", start: "2026-10-01", end: "2026-10-31", label: "outubro de 2026", month: "2026-10" };
    const comparison = buildPeriodComparison({
      period,
      current: { income: 5000, expenses: 3000 },
      transactions,
      now: NOW,
    });
    expect(comparison).toMatchObject({
      previousMonth: "2026-09",
      previousLabel: "Setembro/2026",
      hasPreviousData: true,
      income: { previous: 4000, absolute: 1000 },
      expenses: { previous: 2000, absolute: 1000 },
    });
    expect(comparison?.income.percent).toBeCloseTo(0.25, 4);
    expect(comparison?.expenses.percent).toBeCloseTo(0.5, 4);

    // Saldo atual 6500 - fluxo posterior (nov: -500 + dez: +1000) = 6000.
    const balance = accumulatedBalanceUntil({
      transactions,
      currentBalance: 6500,
      periodEnd: "2026-10-31",
      now: NOW,
    });
    expect(balance).toBe(6000);
  });
});

describe("consultas retroativas sincronizadas nas 4 visões do Dashboard", () => {
  beforeEach(async () => {
    if (!isDemoMode()) return;
    await resetDemo();
  });

  it("alimenta isoladamente Conta corrente, Despesas de trabalho, Cartão e Holerite para ?month=YYYY-MM", async () => {
    if (!isDemoMode()) return;
    const NOW_2030 = new Date("2030-12-15T12:00:00");
    const id = await demoUserId();
    const state = await getDemoState();
    const cat = (slug: string) => state.categories.find((category) => category.slug === slug)?.id ?? null;
    state.accounts[0]!.balance = 5500;

    const rows: Array<{
      date: string;
      description: string;
      amount: number;
      type: "INCOME" | "EXPENSE";
      slug: string;
      reimbursable?: boolean;
    }> = [
      { date: "2030-09-05", description: "SALARIO SETEMBRO", amount: 4000, type: "INCOME", slug: "salario" },
      { date: "2030-09-10", description: "ALUGUEL SETEMBRO", amount: 2000, type: "EXPENSE", slug: "alimentacao" },
      { date: "2030-10-05", description: "SALARIO OUTUBRO", amount: 5000, type: "INCOME", slug: "salario" },
      { date: "2030-10-10", description: "ALUGUEL OUTUBRO", amount: 1000, type: "EXPENSE", slug: "alimentacao" },
      {
        date: "2030-10-12",
        description: "UBER TRABALHO OUTUBRO",
        amount: 300,
        type: "EXPENSE",
        slug: "deslocamento-uber",
        reimbursable: true,
      },
      { date: "2030-11-05", description: "SALARIO NOVEMBRO", amount: 6000, type: "INCOME", slug: "salario" },
      { date: "2030-11-10", description: "ALUGUEL NOVEMBRO", amount: 1500, type: "EXPENSE", slug: "alimentacao" },
      {
        date: "2030-11-12",
        description: "HOTEL TRABALHO NOVEMBRO",
        amount: 500,
        type: "EXPENSE",
        slug: "viagens-hospedagem",
        reimbursable: true,
      },
    ];
    for (const row of rows) {
      await createTransaction(id, {
        type: row.type,
        description: row.description,
        amount: row.amount,
        occurredAt: `${row.date}T12:00:00.000Z`,
        categoryId: cat(row.slug),
        paymentMethod: "PIX",
        isReimbursable: Boolean(row.reimbursable),
        reimbursementStatus: row.reimbursable ? "PENDING" : "NONE",
        source: "OFX",
      });
    }

    // Cartão: faturas de Outubro e Novembro + fallback por vencimento (Setembro).
    for (const [month, day, label, amount] of [
      ["2030-08", "10", "COMPRA CARTAO AGOSTO", 300],
      ["2030-10", "10", "COMPRA CARTAO OUTUBRO A", 600],
      ["2030-10", "20", "COMPRA CARTAO OUTUBRO B", 400],
      ["2030-11", "10", "COMPRA CARTAO NOVEMBRO", 700],
    ] as const) {
      await createTransaction(id, {
        type: "EXPENSE",
        description: label,
        amount,
        occurredAt: `${month}-${day}T12:00:00.000Z`,
        categoryId: cat("compras-outros"),
        paymentMethod: "CREDIT_CARD",
        source: "PDF",
      });
    }
    const statements = [
      { invoiceTotal: 300, closingDate: "2030-08-26", dueDate: "2030-09-03", openingDate: "2030-07-27", totalPurchasesAmount: 300 },
      { invoiceTotal: 1000, closingDate: "2030-10-26", dueDate: "2030-11-03", openingDate: "2030-09-27", totalPurchasesAmount: 1000 },
      { invoiceTotal: 700, closingDate: "2030-11-26", dueDate: "2030-12-03", openingDate: "2030-10-27", totalPurchasesAmount: 700 },
    ];
    for (const card of statements) {
      await syncEntitiesFromImport(id, {
        documentType: "CREDIT_CARD",
        metadata: creditCardMetadata(card),
      });
    }

    // Holerite: Julho e Novembro + holerite com pagamento em mês diferente da competência.
    const julMeta = parsePayslip({ text: PAYSLIP_SYNTH_PRIMARY, rows: [] }).metadata.payslip!;
    const novMeta = parsePayslip({ text: PAYSLIP_SYNTH_NEW_LOAN, rows: [] }).metadata.payslip!;
    await importPayslip(id, { metadata: julMeta, source: "PDF" });
    await importPayslip(id, { metadata: novMeta, source: "PDF" });
    await importPayslip(id, {
      metadata: {
        ...julMeta,
        referenceMonth: "2030-05",
        referenceLabel: "05/2030",
        payDate: "2030-06-05",
        kind: "MONTHLY",
      },
      source: "PDF",
    });

    await rebuildMonthlySnapshots(id, NOW_2030);

    // --- Conta corrente (Outubro) ---
    const october = await getDashboardData(id, { month: "2030-10", now: NOW_2030 });
    expect(october.period).toMatchObject({ start: "2030-10-01", end: "2030-10-31", month: "2030-10" });
    expect(october.isRetroactive).toBe(true);
    // Outubro: 1.000 (aluguel) + 300 (uber trabalho) + 1.000 (compras do cartão) = 2.300.
    expect(october.periodSummary).toEqual({ income: 5000, expenses: 2300, net: 2700 });
    expect(october.periodTransactions.every((row) => row.occurredAt.startsWith("2030-10"))).toBe(true);
    expect(october.periodTransactions.some((row) => row.description === "ALUGUEL OUTUBRO")).toBe(true);
    expect(october.periodTransactions.some((row) => row.description === "ALUGUEL SETEMBRO")).toBe(false);
    expect(october.series.byCategory.reduce((acc, slice) => acc + slice.value, 0)).toBe(2300);
    // Saldo atual 5500 - fluxo líquido posterior a Outubro (Nov: 6000 - 2700 +
    // líquido do holerite de Novembro, que também cai em 30/11).
    const novPayslipSummary = summarizePayslipItems(novMeta.items!);
    const laterNet =
      6000 - 2700 + (novMeta.grossTotal! - novPayslipSummary.effectiveDeductions);
    expect(october.historicalBalance).toBe(Number((5500 - laterNet).toFixed(2)));
    expect(october.periodComparison).toMatchObject({
      previousMonth: "2030-09",
      income: { previous: 4000, absolute: 1000 },
      expenses: { previous: 2000, absolute: 300 },
    });
    expect(october.periodComparison?.income.percent).toBeCloseTo(0.25, 4);
    expect(october.periodComparison?.expenses.percent).toBeCloseTo(0.15, 4);

    // --- Despesas de trabalho (Outubro x Novembro) ---
    const octWork = buildWorkExpensesSummary(october.periodTransactions, NOW_2030);
    expect(octWork.total).toBe(300);
    expect(octWork.pending).toBe(300);
    expect(octWork.pendingCount).toBe(1);
    expect(octWork.transactions.map((row) => row.description)).toEqual(["UBER TRABALHO OUTUBRO"]);
    expect(octWork.totalExpensesInPeriod).toBe(2300);

    const november = await getDashboardData(id, { month: "2030-11", now: NOW_2030 });
    const novWork = buildWorkExpensesSummary(november.periodTransactions, NOW_2030);
    // Novembro: 1.500 (aluguel) + 500 (hotel trabalho) + 700 (cartão) = 2.700,
    // além das rubricas do holerite de Novembro lançadas em 30/11 (INCOME/EXPENSE;
    // o adiantamento é TRANSFER e não entra no resumo).
    const novExpectedIncome = Number((6000 + novMeta.grossTotal!).toFixed(2));
    const novExpectedExpenses = Number((2700 + novPayslipSummary.effectiveDeductions).toFixed(2));
    expect(november.periodSummary).toEqual({
      income: novExpectedIncome,
      expenses: novExpectedExpenses,
      net: Number((novExpectedIncome - novExpectedExpenses).toFixed(2)),
    });
    expect(novWork.total).toBe(500);
    expect(novWork.transactions.map((row) => row.description)).toEqual(["HOTEL TRABALHO NOVEMBRO"]);

    // --- Cartão de crédito (por referenceMonth e por vencimento) ---
    const octStatement = await getCreditCardStatementForMonth(id, "2030-10");
    expect(octStatement?.referenceMonth).toBe("2030-10");
    const octPurchases = await getCreditCardStatementTransactions(id, octStatement!);
    expect(octPurchases.map((row) => row.description).sort()).toEqual([
      "COMPRA CARTAO OUTUBRO A",
      "COMPRA CARTAO OUTUBRO B",
    ]);
    const novStatement = await getCreditCardStatementForMonth(id, "2030-11");
    expect(novStatement?.referenceMonth).toBe("2030-11");
    expect((await getCreditCardStatementTransactions(id, novStatement!)).map((row) => row.description)).toEqual([
      "COMPRA CARTAO NOVEMBRO",
    ]);
    const byDueDate = await getCreditCardStatementForMonth(id, "2030-09");
    expect(byDueDate?.referenceMonth).toBe("2030-08");
    expect(await getCreditCardStatementForMonth(id, "2030-07")).toBeNull();

    // --- Holerite (competência e fallback por data de pagamento) ---
    expect((await getPayslipForMonth(id, "2030-07"))?.referenceMonth).toBe("2030-07");
    expect((await getPayslipForMonth(id, "2030-11"))?.referenceMonth).toBe("2030-11");
    expect((await getPayslipForMonth(id, "2030-06"))?.referenceMonth).toBe("2030-05");
    expect(await getPayslipForMonth(id, "2030-08")).toBeNull();

    // --- Farol e micro-indicadores no histórico mensal ---
    const history = new Map(october.monthHistory.map((item) => [item.month, item]));
    expect(history.get("2030-10")).toMatchObject({
      hasBank: true,
      hasCard: true,
      hasPayslip: false,
      hasSnapshot: true,
    });
    expect(history.get("2030-10")?.status).toBe("SAUDAVEL");
    expect(history.get("2030-11")).toMatchObject({
      hasBank: true,
      hasCard: true,
      hasPayslip: true,
      hasSnapshot: true,
    });
    expect(history.get("2030-07")?.hasPayslip).toBe(true);
    expect(october.availableMonths).toContain("2030-10");
    expect(october.availableMonths).toContain("2030-07");
  });

  it("marca mês corrente como não retroativo e calcula transferências no extrato sem somar despesas", async () => {
    if (!isDemoMode()) return;
    const id = await demoUserId();
    const state = await getDemoState();
    const cat = (slug: string) => state.categories.find((category) => category.slug === slug)?.id ?? null;
    await createTransaction(id, {
      type: "EXPENSE",
      description: "ALUGUEL DEZEMBRO",
      amount: 800,
      occurredAt: "2026-12-02T12:00:00.000Z",
      categoryId: cat("alimentacao"),
      paymentMethod: "PIX",
      source: "OFX",
    });
    await createTransaction(id, {
      type: "TRANSFER",
      description: "PAGTO CARTAO ITAU",
      amount: 900,
      occurredAt: "2026-12-03T12:00:00.000Z",
      paymentMethod: "BOLETO",
      source: "OFX",
    });
    const december = await getDashboardData(id, { month: "2026-12", now: NOW });
    expect(december.isRetroactive).toBe(false);
    expect(december.historicalBalance).toBeNull();
    expect(december.periodSummary).toEqual({ income: 0, expenses: 800, net: -800 });
    expect(december.periodTransactions.some((row) => row.type === "TRANSFER")).toBe(true);
    expect(december.series.byCategory.reduce((acc, slice) => acc + slice.value, 0)).toBe(800);
  });
});
