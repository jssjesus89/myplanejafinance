import { beforeEach, describe, expect, it } from "vitest";
import { getDemoState } from "@/lib/demo-store";
import {
  amountsMatchWithinTolerance,
  isCardPaymentDescription,
  matchCardPaymentToStatement,
  type CardStatementPaymentCandidate,
} from "@/lib/import/reconcile";
import {
  createTransaction,
  getCreditCardStatementTransactions,
  getCreditCardStatements,
  getDashboardData,
  getMonthlySnapshots,
  getTransactions,
  isDemoMode,
  reconcileExistingUserDuplicates,
  resetFinancialData,
  syncEntitiesFromImport,
} from "@/lib/repository";
import { rebuildMonthlySnapshots } from "@/lib/monthly-snapshots";
import { reconciliationBadge } from "@/lib/reconciliation-display";
import type { DocumentMetadata } from "@/lib/import/types";

const NOW = new Date("2026-12-15T12:00:00");

function creditCardMetadata(input: {
  invoiceTotal: number;
  closingDate: string;
  dueDate: string;
  openingDate: string;
  totalPurchasesAmount?: number;
  chargesAmount?: number;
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
      chargesAmount: input.chargesAmount ?? 0,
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

function bankMetadata(balance = 1000): DocumentMetadata {
  return {
    documentType: "BANK_STATEMENT",
    totals: { total: 0, income: 0, expenses: 0, reimbursable: 0, installments: 0 },
    bank: {
      closingBalance: balance,
      overdraftLimit: 14220,
      overdraftUsed: 0,
      overdraftAvailable: 14220,
      totalIncome: 0,
      totalExpenses: 0,
      recurringIncome: 0,
      extraIncome: 0,
      pixTransfers: 0,
      autoDebits: 0,
      insurance: 0,
      subscriptions: 0,
      overdraftInterest: 0,
      iof: 0,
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

const STATEMENT: CardStatementPaymentCandidate = {
  id: "statement-nov",
  referenceMonth: "2025-11",
  closingDate: "2025-11-26",
  dueDate: "2025-12-03",
  totalAmount: 1000,
  linkedTransactionsTotal: 0,
  linkedTransactionsCount: 0,
};

describe("casamento inteligente extrato ↔ fatura (funções puras)", () => {
  it("reconhece os padrões normalizados de pagamento de fatura", () => {
    const descriptions = [
      "PAGTO CARTAO",
      "PAGAMENTO FATURA",
      "FATURA CARTAO ITAU",
      "ITAU UNICLASS",
      "INT PAG TIT",
      "DEBITO AUTOMATICO CARTAO",
      "CARTOES ITAU",
      "NUBANK",
      "BRADESCO CARTOES",
      "SANTANDER CARTAO",
      "BB CARTAO",
      "XP CARTAO",
      "C6 CARTAO",
      "PAGAMENTO DE FATURA CARTÃO DE CRÉDITO",
    ];
    for (const description of descriptions) {
      expect(isCardPaymentDescription(description), description).toBe(true);
    }
    expect(isCardPaymentDescription("SUPERMERCADO CARREFOUR")).toBe(false);
    expect(isCardPaymentDescription("PIX ENVIADO JOAO")).toBe(false);
  });

  it("respeita a janela de -7 a +15 dias e a tolerância de R$ 1,00 ou 2%", () => {
    const payment = (occurredAt: string, amount = 1000) => ({
      description: "PAGTO CARTAO ITAU",
      amount,
      occurredAt,
      type: "EXPENSE",
      paymentMethod: "BOLETO",
    });
    // Vencimento 03/12: pagamento 10/12 = -7 dias (ok); 11/12 = -8 (fora).
    expect(matchCardPaymentToStatement(payment("2025-12-10"), [STATEMENT])?.matchedBy).toBe("total");
    expect(matchCardPaymentToStatement(payment("2025-12-11"), [STATEMENT])).toBeNull();
    // Antes do fechamento (26/11): pagamento em 11/11 -> fechamento +15 (ok); 10/11 -> +16 (fora).
    expect(matchCardPaymentToStatement(payment("2025-11-11"), [STATEMENT])?.matchedBy).toBe("total");
    expect(matchCardPaymentToStatement(payment("2025-11-10"), [STATEMENT])).toBeNull();

    // Tolerância: diferença de R$ 0,60 (<= R$ 1,00) casa; R$ 30,01 (> 2%) não casa.
    expect(amountsMatchWithinTolerance(999.4, 1000)).toBe(true);
    expect(amountsMatchWithinTolerance(1000.6, 1000)).toBe(true);
    expect(amountsMatchWithinTolerance(969.99, 1000)).toBe(false);
    expect(matchCardPaymentToStatement(payment("2025-12-03", 999.4), [STATEMENT])?.matchedBy).toBe("total");
    expect(matchCardPaymentToStatement(payment("2025-12-03", 969.99), [STATEMENT])).toBeNull();

    // Sem compras vinculadas não aceita pagamento parcial.
    expect(matchCardPaymentToStatement(payment("2025-12-03", 400), [STATEMENT])).toBeNull();
  });

  it("aceita soma das compras vinculadas e pagamento parcial com compras importadas", () => {
    const withPurchases: CardStatementPaymentCandidate = {
      ...STATEMENT,
      totalAmount: 1200,
      linkedTransactionsTotal: 1000,
      linkedTransactionsCount: 2,
    };
    const payment = (amount: number) => ({
      description: "PAGAMENTO FATURA CARTAO",
      amount,
      occurredAt: "2025-12-03",
      type: "EXPENSE",
      paymentMethod: "PIX",
    });
    expect(matchCardPaymentToStatement(payment(1000), [withPurchases])?.matchedBy).toBe("linked-sum");
    expect(matchCardPaymentToStatement(payment(450), [withPurchases])?.matchedBy).toBe("partial");
    // Acima do total + tolerância não é pagamento parcial.
    expect(matchCardPaymentToStatement(payment(1400), [withPurchases])).toBeNull();
    // Nunca casa compras do cartão (CREDIT_CARD) nem receitas.
    expect(
      matchCardPaymentToStatement(
        { description: "PAGTO CARTAO", amount: 1000, occurredAt: "2025-12-03", type: "EXPENSE", paymentMethod: "CREDIT_CARD" },
        [withPurchases],
      ),
    ).toBeNull();
    expect(
      matchCardPaymentToStatement(
        { description: "PAGTO CARTAO", amount: 1000, occurredAt: "2025-12-03", type: "INCOME", paymentMethod: "PIX" },
        [withPurchases],
      ),
    ).toBeNull();
  });
});

describe("reconciliação bidirecional fatura de cartão ↔ extrato", () => {
  beforeEach(async () => {
    if (!isDemoMode()) return;
    await resetDemo();
  });

  async function seedPurchases(id: string) {
    const state = await getDemoState();
    const categoryId =
      state.categories.find((category) => category.slug === "compras-outros")?.id ?? null;
    const a = await createTransaction(id, {
      type: "EXPENSE",
      description: "COMPRA CARTAO A",
      amount: 600,
      occurredAt: "2025-11-05T12:00:00.000Z",
      categoryId,
      paymentMethod: "CREDIT_CARD",
      source: "PDF",
    });
    const b = await createTransaction(id, {
      type: "EXPENSE",
      description: "COMPRA CARTAO B",
      amount: 400,
      occurredAt: "2025-11-10T12:00:00.000Z",
      categoryId,
      paymentMethod: "CREDIT_CARD",
      source: "PDF",
    });
    return { a, b };
  }

  it("extrato antes da fatura: converte o pagamento em TRANSFER vinculado e soma a despesa uma única vez (virada de mês + centavos)", async () => {
    if (!isDemoMode()) return;
    const id = await demoUserId();
    const state = await getDemoState();
    const categoryId =
      state.categories.find((category) => category.slug === "outros")?.id ?? null;
    const { a, b } = await seedPurchases(id);

    const payment = await createTransaction(id, {
      type: "EXPENSE",
      description: "PAGTO CARTAO ITAU",
      amount: 1000,
      occurredAt: "2025-12-03T12:00:00.000Z",
      categoryId,
      paymentMethod: "BOLETO",
      source: "OFX",
    });
    const market = await createTransaction(id, {
      type: "EXPENSE",
      description: "SUPERMERCADO DEZEMBRO",
      amount: 50,
      occurredAt: "2025-12-08T12:00:00.000Z",
      categoryId,
      paymentMethod: "PIX",
      source: "OFX",
    });

    // Extrato importado antes da fatura: pagamento ainda é EXPENSE (sem fatura para casar).
    await syncEntitiesFromImport(id, { documentType: "BANK_STATEMENT", metadata: bankMetadata() });
    expect((await getTransactions(id)).find((tx) => tx.id === payment.id)?.type).toBe("EXPENSE");

    // Fatura fecha em 26/11, vence em 03/12, total R$ 1.000,40 (encargos de R$ 0,40).
    const sync = await syncEntitiesFromImport(id, {
      documentType: "CREDIT_CARD",
      metadata: creditCardMetadata({
        invoiceTotal: 1000.4,
        totalPurchasesAmount: 1000,
        chargesAmount: 0.4,
        openingDate: "2025-10-27",
        closingDate: "2025-11-26",
        dueDate: "2025-12-03",
      }),
    });
    expect(sync.cardPaymentsReconciled).toBe(1);
    const statementId = sync.creditCardStatementId!;
    expect(statementId).toBeTruthy();

    const after = await getTransactions(id);
    const paymentAfter = after.find((tx) => tx.id === payment.id)!;
    expect(paymentAfter.type).toBe("TRANSFER");
    expect(paymentAfter.statementId).toBe(statementId);
    expect(paymentAfter.isReimbursable).toBe(false);
    expect(reconciliationBadge(paymentAfter)?.kind).toBe("card");
    expect(reconciliationBadge(paymentAfter)?.label).toContain("Fatura conciliada");

    // Compras continuam EXPENSE vinculadas à fatura (statementId não sobrescrito).
    const purchaseA = after.find((tx) => tx.id === a.id)!;
    const purchaseB = after.find((tx) => tx.id === b.id)!;
    expect(purchaseA.type).toBe("EXPENSE");
    expect(purchaseA.statementId).toBe(statementId);
    expect(purchaseB.type).toBe("EXPENSE");
    expect(purchaseB.statementId).toBe(statementId);

    const statement = (await getCreditCardStatements(id))[0]!;
    const linked = await getCreditCardStatementTransactions(id, statement);
    expect(linked.map((tx) => tx.id).sort()).toEqual([a.id, b.id].sort());

    // Dashboard: despesas de Nov = compras (1000); Dez = apenas mercado (50).
    const november = await getDashboardData(id, { month: "2025-11", now: NOW });
    const december = await getDashboardData(id, { month: "2025-12", now: NOW });
    expect(november.periodSummary.expenses).toBe(1000);
    expect(december.periodSummary.expenses).toBe(50);
    expect(december.periodTransactions.find((tx) => tx.id === payment.id)?.type).toBe("TRANSFER");
    expect(december.periodTransactions.find((tx) => tx.id === market.id)?.type).toBe("EXPENSE");

    // Evolução mensal (snapshots): nenhuma duplicidade em nenhum mês.
    const snapshots = await getMonthlySnapshots(id, 60);
    const novSnapshot = snapshots.find((snapshot) => snapshot.month === "2025-11");
    const decSnapshot = snapshots.find((snapshot) => snapshot.month === "2025-12");
    expect(novSnapshot?.expenses).toBe(1000);
    expect(decSnapshot?.expenses).toBe(50);
    expect(decSnapshot?.freeCashFlow).toBe(-50);
    const totalExpenses = snapshots
      .filter((snapshot) => ["2025-11", "2025-12"].includes(snapshot.month))
      .reduce((acc, snapshot) => acc + snapshot.expenses, 0);
    expect(totalExpenses).toBe(1050);

    // Idempotência: nova execução não altera nada.
    expect(await reconcileExistingUserDuplicates(id)).toBe(0);
    expect((await getTransactions(id)).find((tx) => tx.id === payment.id)?.type).toBe("TRANSFER");
  });

  it("fatura antes do extrato: pagamento parcial e pagamento já convertido por dívida são vinculados à fatura", async () => {
    if (!isDemoMode()) return;
    const id = await demoUserId();
    const state = await getDemoState();
    const categoryId =
      state.categories.find((category) => category.slug === "outros")?.id ?? null;
    const { a, b } = await seedPurchases(id);

    // Fatura importada primeiro (vincula as compras do ciclo).
    const cardSync = await syncEntitiesFromImport(id, {
      documentType: "CREDIT_CARD",
      metadata: creditCardMetadata({
        invoiceTotal: 1000,
        openingDate: "2025-10-27",
        closingDate: "2025-11-26",
        dueDate: "2025-12-03",
      }),
    });
    expect(cardSync.cardPaymentsReconciled).toBe(0);
    const statementId = cardSync.creditCardStatementId!;

    // Pagamento parcial explícito (R$ 400 de uma fatura de R$ 1.000 com compras importadas).
    const partial = await createTransaction(id, {
      type: "EXPENSE",
      description: "PAGAMENTO FATURA CARTAO",
      amount: 400,
      occurredAt: "2025-12-02T12:00:00.000Z",
      categoryId,
      paymentMethod: "PIX",
      source: "OFX",
    });
    // Lançamento já convertido em TRANSFER (ex.: reconciliado por dívida de cartão no wizard).
    const preConverted = await createTransaction(id, {
      type: "TRANSFER",
      description: "PAGTO CARTAO ITAU",
      amount: 600,
      occurredAt: "2025-12-01T12:00:00.000Z",
      categoryId,
      paymentMethod: "BOLETO",
      source: "OFX",
    });

    const bankSync = await syncEntitiesFromImport(id, {
      documentType: "BANK_STATEMENT",
      metadata: bankMetadata(),
    });
    expect(bankSync.cardPaymentsReconciled).toBe(2);

    const after = await getTransactions(id);
    const partialAfter = after.find((tx) => tx.id === partial.id)!;
    expect(partialAfter.type).toBe("TRANSFER");
    expect(partialAfter.statementId).toBe(statementId);
    const preConvertedAfter = after.find((tx) => tx.id === preConverted.id)!;
    expect(preConvertedAfter.type).toBe("TRANSFER");
    expect(preConvertedAfter.statementId).toBe(statementId);
    expect(reconciliationBadge(preConvertedAfter)?.kind).toBe("card");

    // Compras seguem intactas e o pagamento não é somado às despesas de Dezembro.
    expect(after.find((tx) => tx.id === a.id)?.type).toBe("EXPENSE");
    expect(after.find((tx) => tx.id === b.id)?.type).toBe("EXPENSE");
    const december = await getDashboardData(id, { month: "2025-12", now: NOW });
    expect(december.periodSummary.expenses).toBe(0);

    const again = await syncEntitiesFromImport(id, {
      documentType: "BANK_STATEMENT",
      metadata: bankMetadata(),
    });
    expect(again.cardPaymentsReconciled).toBe(0);
  });

  it("reconcileExistingUserDuplicates sanea pagamentos legados e reconstrói os snapshots mensais", async () => {
    if (!isDemoMode()) return;
    const id = await demoUserId();
    const state = await getDemoState();
    const categoryId =
      state.categories.find((category) => category.slug === "outros")?.id ?? null;
    await seedPurchases(id);

    const cardSync = await syncEntitiesFromImport(id, {
      documentType: "CREDIT_CARD",
      metadata: creditCardMetadata({
        invoiceTotal: 1000,
        openingDate: "2025-10-27",
        closingDate: "2025-11-26",
        dueDate: "2025-12-03",
      }),
    });
    const statementId = cardSync.creditCardStatementId!;

    // Dado legado: pagamento criado depois da fatura e ainda gravado como EXPENSE.
    const legacy = await createTransaction(id, {
      type: "EXPENSE",
      description: "PAGTO CARTAO ITAU",
      amount: 1000,
      occurredAt: "2025-12-03T12:00:00.000Z",
      categoryId,
      paymentMethod: "BOLETO",
      source: "OFX",
    });
    await rebuildMonthlySnapshots(id, NOW);
    let snapshots = await getMonthlySnapshots(id, 60);
    expect(snapshots.find((snapshot) => snapshot.month === "2025-12")?.expenses).toBe(1000);

    const converted = await reconcileExistingUserDuplicates(id);
    expect(converted).toBe(1);

    const legacyAfter = (await getTransactions(id)).find((tx) => tx.id === legacy.id)!;
    expect(legacyAfter.type).toBe("TRANSFER");
    expect(legacyAfter.statementId).toBe(statementId);
    expect(legacyAfter.isReimbursable).toBe(false);
    expect(legacyAfter.reimbursementStatus).toBe("NONE");

    snapshots = await getMonthlySnapshots(id, 60);
    const dec = snapshots.find((snapshot) => snapshot.month === "2025-12");
    expect(dec?.expenses).toBe(0);
    expect(dec?.freeCashFlow).toBe(0);
    expect(snapshots.find((snapshot) => snapshot.month === "2025-11")?.expenses).toBe(1000);

    // Idempotente.
    expect(await reconcileExistingUserDuplicates(id)).toBe(0);
  });
});
