import { describe, expect, it } from "vitest";
import { getDemoState } from "@/lib/demo-store";
import {
  createTransaction,
  getCreditCardStatementTransactions,
  getCreditCardStatements,
  getDashboardData,
  getDebts,
  getMonthlySnapshots,
  getRecurring,
  getTransactions,
  isDemoMode,
  resetFinancialData,
  syncEntitiesFromImport,
} from "@/lib/repository";
import { rebuildMonthlySnapshots } from "@/lib/monthly-snapshots";
import type { DocumentMetadata } from "@/lib/import/types";

const now = new Date();
const today = now.toISOString().slice(0, 10);

function metadata(overrides: Partial<DocumentMetadata>): DocumentMetadata {
  return {
    documentType: "BANK_STATEMENT",
    totals: { total: 0, income: 0, expenses: 0, reimbursable: 0, installments: 0 },
    ...overrides,
  };
}

async function userId() {
  const state = await getDemoState();
  return state.users[0]!.id;
}

describe("sincronização de entidades pós-importação", () => {
  it("atualiza conta, recorrências, dívidas e métricas do dashboard", async () => {
    if (!isDemoMode()) return;
    const id = await userId();
    await resetFinancialData(id);

    const bankSync = await syncEntitiesFromImport(id, {
      documentType: "BANK_STATEMENT",
      metadata: metadata({
        bank: {
          closingBalance: -2204.76,
          overdraftLimit: 14_220,
          overdraftUsed: 2204.76,
          overdraftAvailable: 12_015.24,
          totalIncome: 22_418.33,
          totalExpenses: 22_365.11,
          recurringIncome: 5_000,
          extraIncome: 0,
          pixTransfers: 0,
          autoDebits: 145.8,
          insurance: 89.9,
          subscriptions: 55.9,
          overdraftInterest: 0,
          iof: 0,
        },
      }),
      rows: [
        { description: "Doação mensal igreja", amount: 50, type: "EXPENSE" },
        { description: "PIX recebido", amount: 100, type: "INCOME" },
      ],
    });

    expect(bankSync.accountUpdated).toBe(true);
    expect(bankSync.accountBalance).toBeCloseTo(-2204.76, 2);
    expect(bankSync.overdraftLimit).toBe(14_220);
    expect(bankSync.recurringUpserted).toBeGreaterThanOrEqual(3);

    const state = await getDemoState();
    const account = state.accounts.find((item) => item.kind === "checking") ?? state.accounts[0];
    expect(account?.balance).toBeCloseTo(-2204.76, 2);
    expect(account?.overdraftLimit).toBe(14_220);

    const recurring = await getRecurring(id);
    expect(recurring.some((item) => item.name === "Seguros bancários")).toBe(true);
    expect(recurring.some((item) => item.name === "Assinaturas e serviços")).toBe(true);
    expect(recurring.some((item) => item.name === "Doações recorrentes")).toBe(true);

    const payslipSync = await syncEntitiesFromImport(id, {
      documentType: "PAYSLIP",
      metadata: metadata({
        documentType: "PAYSLIP",
        payslip: {
          baseSalary: 5_000,
          advance: 2_500,
          inss: 500,
          irrf: 300,
          payrollLoans: 400,
          netRealIncome: 6_700,
        },
      }),
    });
    expect(payslipSync.debtsCreated).toBe(1);

    const cardSync = await syncEntitiesFromImport(id, {
      documentType: "CREDIT_CARD",
      metadata: metadata({
        documentType: "CREDIT_CARD",
        creditCard: {
          invoiceTotal: 1_500,
          installmentTotal: 500,
          futureCommitted: 2_400,
          reversed: 0,
          reimbursableTotal: 300,
          installmentCount: 2,
          creditLimit: 8_000,
          cetMonthly: 0.08,
          cetAnnual: 1.518,
        },
      }),
    });
    expect(cardSync.debtsCreated).toBe(1);

    const financingSync = await syncEntitiesFromImport(id, {
      documentType: "FINANCING_VEHICLE",
      metadata: metadata({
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
      }),
    });
    expect(financingSync.debtsCreated).toBe(1);

    const debts = await getDebts(id);
    expect(debts.some((debt) => debt.kind === "PAYROLL_LOAN")).toBe(true);
    const card = debts.find((debt) => debt.kind === "CREDIT_CARD");
    expect(card?.outstandingBalance).toBeCloseTo(3_900, 2);
    expect(card?.creditLimit).toBe(8_000);
    const vehicle = debts.find((debt) => debt.kind === "VEHICLE");
    expect(vehicle?.payoffBalance).toBeCloseTo(18_000, 2);
    expect(vehicle?.amortizationSystem).toBe("PRICE");

    await createTransaction(id, {
      type: "INCOME",
      description: "Salário",
      amount: 5_000,
      occurredAt: now.toISOString(),
      categoryId: state.categories.find((category) => category.slug === "salario")?.id ?? null,
      source: "CSV",
    });
    await createTransaction(id, {
      type: "EXPENSE",
      description: "Hotel corporativo",
      amount: 1_000,
      occurredAt: now.toISOString(),
      categoryId: state.categories.find((category) => category.slug === "viagens-hospedagem")?.id ?? null,
      isReimbursable: true,
      reimbursementStatus: "PENDING",
      source: "CSV",
    });
    await createTransaction(id, {
      type: "EXPENSE",
      description: "Agendado futuro",
      amount: 9_000,
      occurredAt: new Date(now.getTime() + 86_400_000).toISOString(),
      source: "CSV",
    });

    const dashboard = await getDashboardData(id);
    expect(dashboard.metrics.monthlyIncome).toBe(5_000);
    expect(dashboard.metrics.monthlyExpenses).toBe(1_000);
    expect(dashboard.metrics.freeCashFlow).toBe(4_000);
    expect(dashboard.metrics.reimbursementsPending).toBe(1_000);
    expect(dashboard.metrics.totalDebt).toBeGreaterThan(0);
    expect(dashboard.series.byCategory.length).toBeGreaterThan(0);
    expect(dashboard.availableMonths).toContain(today.slice(0, 7));
    expect(dashboard.referenceMonth).toBe(today.slice(0, 7));

    await rebuildMonthlySnapshots(id);
    const snapshots = await getMonthlySnapshots(id);
    const current = snapshots.find((snapshot) => snapshot.month === today.slice(0, 7));
    expect(current).toBeDefined();
    expect(current?.income).toBe(5_000);
    expect(current?.expenses).toBe(1_000);
    expect(current?.debtBalance).toBeCloseTo(dashboard.metrics.totalDebt, 2);
    expect(current?.netWorth).toBeCloseTo(dashboard.metrics.netWorth, 2);
  });

  it("preserva Account.overdraftLimit quando o extrato não informa limite (CAIXA) e atualiza quando informa (Itaú)", async () => {
    if (!isDemoMode()) return;
    const id = await userId();
    await resetFinancialData(id);
    const state = await getDemoState();
    const account = state.accounts.find((item) => item.kind === "checking") ?? state.accounts[0]!;
    account.overdraftLimit = 5_000;

    const baseBank = {
      closingBalance: 2_300,
      overdraftLimit: null,
      overdraftUsed: null,
      overdraftAvailable: null,
      totalIncome: 2_500,
      totalExpenses: 1_200,
      recurringIncome: 0,
      extraIncome: 2_500,
      pixTransfers: 2_500,
      autoDebits: 1_100,
      insurance: 0,
      subscriptions: 0,
      overdraftInterest: 0,
      iof: 0,
      adapterId: "caixa-bank-statement",
      profileId: "caixa",
      bankCode: "104",
      balanceVerified: true,
      openingBalance: 1_000,
    };

    const caixaSync = await syncEntitiesFromImport(id, {
      documentType: "BANK_STATEMENT",
      metadata: metadata({ bank: baseBank }),
    });
    expect(caixaSync.accountUpdated).toBe(true);
    expect(caixaSync.accountBalance).toBeCloseTo(2_300, 2);
    expect(caixaSync.overdraftLimit).toBe(5_000);
    expect(account.overdraftLimit).toBe(5_000);

    const itauSync = await syncEntitiesFromImport(id, {
      documentType: "BANK_STATEMENT",
      metadata: metadata({
        bank: {
          ...baseBank,
          overdraftLimit: 14_220,
          adapterId: "itau-bank-statement",
          profileId: "itau",
          bankCode: "341",
        },
      }),
    });
    expect(itauSync.overdraftLimit).toBe(14_220);
    expect(account.overdraftLimit).toBe(14_220);
  });

  it("converte pagamento de fatura já lançado em transferência", async () => {
    if (!isDemoMode()) return;
    const id = await userId();
    await resetFinancialData(id);

    await createTransaction(id, {
      type: "EXPENSE",
      description: "PAGAMENTO DE FATURA CARTAO ITAU",
      amount: 777,
      occurredAt: now.toISOString(),
      source: "OFX",
    });

    const sync = await syncEntitiesFromImport(id, {
      documentType: "CREDIT_CARD",
      metadata: metadata({
        documentType: "CREDIT_CARD",
        creditCard: {
          invoiceTotal: 777,
          installmentTotal: 0,
          futureCommitted: 500,
          reversed: 0,
          reimbursableTotal: 0,
          installmentCount: 0,
          creditLimit: 5_000,
          cetMonthly: 0.08,
          cetAnnual: 1.518,
        },
      }),
    });

    expect(sync.cardPaymentsReconciled).toBe(1);
    const transactions = await getTransactions(id);
    expect(transactions[0].type).toBe("TRANSFER");
    expect(transactions[0].reimbursementStatus).toBe("NONE");
  });

  it("cria fatura de cartão e vincula as compras do ciclo", async () => {
    if (!isDemoMode()) return;
    const id = await userId();
    await resetFinancialData(id);

    const inside = await createTransaction(id, {
      type: "EXPENSE",
      description: "COMPRA DENTRO DO CICLO",
      amount: 900,
      occurredAt: "2026-11-10T12:00:00.000Z",
      source: "PDF",
      paymentMethod: "CREDIT_CARD",
    });
    await createTransaction(id, {
      type: "EXPENSE",
      description: "COMPRA FORA DO CICLO",
      amount: 300,
      occurredAt: "2026-12-05T12:00:00.000Z",
      source: "PDF",
      paymentMethod: "CREDIT_CARD",
    });

    const sync = await syncEntitiesFromImport(id, {
      documentType: "CREDIT_CARD",
      metadata: metadata({
        documentType: "CREDIT_CARD",
        creditCard: {
          invoiceTotal: 1_000,
          totalPurchasesAmount: 900,
          chargesAmount: 100,
          installmentTotal: 900,
          futureCommitted: 500,
          reversed: 0,
          reimbursableTotal: 0,
          installmentCount: 0,
          openingDate: "2026-10-27",
          closingDate: "2026-11-26",
          nextClosingDate: "2026-12-27",
          dueDate: "2026-12-03",
          creditLimitTotal: 5_000,
          creditLimitUsed: 1_000,
          creditLimitAvailable: 4_000,
          futureInstallmentsTotal: 500,
          cetMonthly: 0.08,
          cetAnnual: 1.518,
        },
      }),
    });

    expect(sync.creditCardStatementId).toBeTruthy();
    const statements = await getCreditCardStatements(id);
    expect(statements).toHaveLength(1);
    expect(statements[0]).toMatchObject({
      referenceMonth: "2026-11",
      totalInvoiceAmount: 1_000,
      totalPurchasesAmount: 900,
      chargesAmount: 100,
      creditLimitTotal: 5_000,
      creditLimitUsed: 1_000,
      creditLimitAvailable: 4_000,
    });

    const linked = await getCreditCardStatementTransactions(id, statements[0]);
    expect(linked).toHaveLength(1);
    expect(linked[0].id).toBe(inside.id);
    expect(linked[0].statementId).toBe(statements[0].id);

    await syncEntitiesFromImport(id, {
      documentType: "CREDIT_CARD",
      metadata: metadata({
        documentType: "CREDIT_CARD",
        creditCard: {
          invoiceTotal: 1_000,
          totalPurchasesAmount: 900,
          chargesAmount: 100,
          installmentTotal: 900,
          futureCommitted: 500,
          reversed: 0,
          reimbursableTotal: 0,
          installmentCount: 0,
          openingDate: "2026-10-27",
          closingDate: "2026-11-26",
          nextClosingDate: "2026-12-27",
          dueDate: "2026-12-03",
          creditLimitTotal: 5_000,
          creditLimitUsed: 1_000,
          creditLimitAvailable: 4_000,
          futureInstallmentsTotal: 500,
          cetMonthly: 0.08,
          cetAnnual: 1.518,
        },
      }),
    });
    expect(await getCreditCardStatements(id)).toHaveLength(1);

    await syncEntitiesFromImport(id, {
      documentType: "CREDIT_CARD",
      metadata: metadata({
        documentType: "CREDIT_CARD",
        creditCard: {
          invoiceTotal: 2_000,
          totalPurchasesAmount: 1_800,
          chargesAmount: 200,
          installmentTotal: 1_800,
          futureCommitted: 0,
          reversed: 0,
          reimbursableTotal: 0,
          installmentCount: 0,
          openingDate: "2026-11-27",
          closingDate: "2026-12-26",
          dueDate: "2027-01-03",
          creditLimitTotal: 5_000,
          creditLimitUsed: 2_000,
          creditLimitAvailable: 3_000,
          futureInstallmentsTotal: 0,
          cetMonthly: 0.08,
          cetAnnual: 1.518,
        },
      }),
    });
    const ordered = await getCreditCardStatements(id);
    expect(ordered).toHaveLength(2);
    expect(ordered[0].referenceMonth).toBe("2026-12");
    expect(ordered[1].referenceMonth).toBe("2026-11");
  });
});
