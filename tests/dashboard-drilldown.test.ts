import { describe, expect, it } from "vitest";
import {
  buildAccountsConsolidatedReport,
  fromCents,
  summarizeConsolidatedAccounts,
  summarizeConsolidatedCents,
  toCents,
} from "@/lib/accounts/consolidated";
import {
  DASHBOARD_DRILLDOWN_KEYS,
  adjacentDashboardDrilldownKey,
  buildDashboardDrilldown,
  buildDashboardDrilldownCsv,
  buildResultComparison,
  dashboardDrilldownCsvFilename,
  dashboardDrilldownIndex,
  dashboardDrilldownQuerySchema,
  parseDashboardDrilldownKey,
  parseDashboardDrilldownQuery,
  subtotalRowsByAccount,
  sumRowAmountsCents,
} from "@/lib/finance/dashboard-drilldown";
import { sanitizeCsvText } from "@/lib/finance/export-safe";
import { MESSAGES } from "@/lib/i18n/messages";
import type {
  Account,
  Category,
  DashboardPeriodComparison,
  Transaction,
} from "@/lib/types";

function makeAccount(overrides: Partial<Account> = {}): Account {
  return {
    id: overrides.id ?? "acc-1",
    name: overrides.name ?? "Conta corrente",
    kind: overrides.kind ?? "checking",
    displayAlias: overrides.displayAlias ?? "Conta 01",
    sortOrder: overrides.sortOrder ?? 1,
    isActive: overrides.isActive ?? true,
    balance: overrides.balance ?? 0,
    overdraftLimit: overrides.overdraftLimit ?? null,
    monthlyRate: overrides.monthlyRate ?? 0.08,
    openingBalance: overrides.openingBalance ?? null,
    lastStatementDate: overrides.lastStatementDate ?? null,
    lastBalanceVerified: overrides.lastBalanceVerified ?? null,
    ...overrides,
  };
}

function makeCategory(overrides: Partial<Category> = {}): Category {
  return {
    id: overrides.id ?? "cat-salary",
    name: overrides.name ?? "Salário",
    slug: overrides.slug ?? "salario",
    color: overrides.color ?? "#16a34a",
    icon: overrides.icon ?? "wallet",
    kind: overrides.kind ?? "INCOME",
    isDefault: overrides.isDefault ?? true,
    keywords: overrides.keywords ?? [],
    ...overrides,
  };
}

function makeTx(overrides: Partial<Transaction> & Pick<Transaction, "id" | "type" | "amount">): Transaction {
  return {
    description: overrides.description ?? "Lançamento teste",
    merchant: overrides.merchant ?? null,
    occurredAt: overrides.occurredAt ?? "2026-12-10T12:00:00.000Z",
    categoryId: overrides.categoryId ?? null,
    category: overrides.category ?? null,
    isReimbursable: overrides.isReimbursable ?? false,
    reimbursementStatus: overrides.reimbursementStatus ?? "NONE",
    installmentCurrent: overrides.installmentCurrent ?? null,
    installmentTotal: overrides.installmentTotal ?? null,
    source: overrides.source ?? "CSV",
    paymentMethod: overrides.paymentMethod ?? "PIX",
    accountId: overrides.accountId ?? "a1",
    createdAt: overrides.createdAt ?? "2026-12-10T12:00:00.000Z",
    ...overrides,
  };
}

const categories: Category[] = [
  makeCategory({ id: "cat-salary", name: "Salário", slug: "salario", color: "#16a34a", kind: "INCOME" }),
  makeCategory({ id: "cat-food", name: "Alimentação", slug: "alimentacao", color: "#f97316", kind: "EXPENSE" }),
  makeCategory({ id: "cat-uber", name: "Deslocamento Uber", slug: "deslocamento-uber", color: "#0ea5e9", kind: "EXPENSE" }),
  makeCategory({ id: "cat-travel", name: "Viagens e Hospedagem", slug: "viagens-hospedagem", color: "#8b5cf6", kind: "EXPENSE" }),
  makeCategory({ id: "cat-other", name: "Outros", slug: "outros", color: "#64748b", kind: "BOTH" }),
];

const richAccounts: Account[] = [
  makeAccount({
    id: "a1",
    name: "Itaú Uniclass",
    displayAlias: "Conta 01",
    sortOrder: 1,
    balance: -1500.75,
    overdraftLimit: 5000,
    lastStatementDate: "2026-12-10",
    lastBalanceVerified: true,
  }),
  makeAccount({
    id: "a2",
    name: "CAIXA",
    displayAlias: "Conta 02",
    sortOrder: 2,
    balance: 2300.1,
    overdraftLimit: 1000,
    lastStatementDate: "2026-12-10",
    lastBalanceVerified: false,
  }),
  makeAccount({
    id: "a3",
    name: "Arquivada",
    displayAlias: "Conta 03",
    sortOrder: 3,
    isActive: false,
    balance: 9999,
    overdraftLimit: 9999,
  }),
  makeAccount({
    id: "a4",
    displayAlias: "Conta 04",
    sortOrder: 4,
    balance: -200.5,
    overdraftLimit: null,
    lastStatementDate: "2026-12-05",
    lastBalanceVerified: null,
  }),
  makeAccount({
    id: "a5",
    displayAlias: "Conta 05",
    sortOrder: 5,
    balance: 0,
    overdraftLimit: 500,
    lastStatementDate: "2026-12-10",
    lastBalanceVerified: true,
  }),
];

describe("dashboard drill-down — fonte única em centavos", () => {
  it("converte e soma em centavos inteiros sem erro de ponto flutuante", () => {
    expect(toCents(0.1)).toBe(10);
    expect(toCents(0.2)).toBe(20);
    expect(toCents(-1500.75)).toBe(-150075);
    expect(toCents("12.345")).toBe(1235);
    expect(toCents(Number.NaN)).toBe(0);
    expect(fromCents(10 + 20)).toBe(0.3);
    expect(fromCents(-20050)).toBe(-200.5);

    const tricky = [
      makeAccount({ id: "t1", balance: 0.1, overdraftLimit: 0.3 }),
      makeAccount({ id: "t2", balance: 0.2, overdraftLimit: 0.6 }),
    ];
    const cents = summarizeConsolidatedCents(tricky);
    expect(cents.totalBalanceCents).toBe(30);
    expect(cents.totalPositiveCents).toBe(30);
    expect(cents.totalOverdraftUsedCents).toBe(0);
    expect(cents.totalOverdraftLimitCents).toBe(90);
    expect(cents.totalOverdraftAvailableCents).toBe(90);
    expect(summarizeConsolidatedAccounts(tricky).totalBalance).toBe(0.3);
  });

  it("mantém as fórmulas consolidadas: positivos − cheque usado = saldo; disponível individual", () => {
    const report = buildAccountsConsolidatedReport(richAccounts);
    const summary = report.consolidated;
    // a1 -1500.75 (limite 5000 → disponível 3499.25), a2 +2300.10 (limite 1000 → disponível 1000),
    // a4 -200.50 (sem limite → disponível 0), a5 0 (limite 500 → disponível 500).
    expect(summary.accountCount).toBe(4);
    expect(summary.totalBalance).toBe(598.85);
    expect(summary.totalPositiveBalances).toBe(2300.1);
    expect(summary.totalOverdraftUsed).toBe(1701.25);
    expect(summary.totalOverdraftLimit).toBe(6500);
    // Saldo positivo da Conta 02 (+2300.10) nunca compensa o disponível das outras.
    expect(summary.totalOverdraftAvailable).toBe(4999.25);
    expect(
      toCents(summary.totalPositiveBalances) - toCents(summary.totalOverdraftUsed),
    ).toBe(toCents(summary.totalBalance));
    expect(report.accounts.map((row) => row.id)).toEqual(["a1", "a2", "a4", "a5"]);
    expect(report.accounts[0]).toMatchObject({
      usedOverdraft: 1500.75,
      availableOverdraft: 3499.25,
      checksumVerified: true,
      debtSharePercent: Number(((150075 / 170125) * 100).toFixed(2)),
    });
    expect(report.accounts[1]).toMatchObject({
      usedOverdraft: 0,
      availableOverdraft: 1000,
      checksumVerified: false,
      liquiditySharePercent: 100,
    });
    expect(report.accounts[2]).toMatchObject({
      usedOverdraft: 200.5,
      availableOverdraft: 0,
      overdraftLimit: null,
    });
    // DTO público nunca expõe nome/kind de banco/fingerprint.
    expect(report.accounts[0]).not.toHaveProperty("name");
    expect(report.accounts[0]).not.toHaveProperty("kind");
  });

  it("soma linha a linha das contas = totais do card (saldo, positivos, cheque, limite, disponível)", () => {
    const report = buildAccountsConsolidatedReport(richAccounts);
    const transactions: Transaction[] = [
      makeTx({
        id: "i1",
        type: "INCOME",
        amount: 5000,
        categoryId: "cat-salary",
        category: categories[0]!,
        accountId: "a2",
        occurredAt: "2026-12-05T12:00:00.000Z",
      }),
      makeTx({
        id: "i2",
        type: "INCOME",
        amount: 980.5,
        categoryId: "cat-salary",
        category: categories[0]!,
        accountId: "a1",
        description: "Reembolso corporativo recebido",
        occurredAt: "2026-12-06T12:00:00.000Z",
      }),
      makeTx({
        id: "e1",
        type: "EXPENSE",
        amount: 500,
        categoryId: "cat-food",
        category: categories[1]!,
        accountId: "a1",
        occurredAt: "2026-12-07T12:00:00.000Z",
      }),
      makeTx({
        id: "e2",
        type: "EXPENSE",
        amount: 120.4,
        categoryId: "cat-uber",
        category: categories[2]!,
        accountId: "a1",
        isReimbursable: true,
        reimbursementStatus: "PENDING",
        occurredAt: "2026-12-08T12:00:00.000Z",
      }),
      makeTx({
        id: "e3",
        type: "EXPENSE",
        amount: 80,
        categoryId: "cat-travel",
        category: categories[3]!,
        accountId: "a1",
        scope: "PROFESSIONAL",
        isReimbursable: true,
        reimbursementStatus: "RECEIVED",
        occurredAt: "2026-12-09T12:00:00.000Z",
      }),
      makeTx({
        id: "e4",
        type: "EXPENSE",
        amount: 20,
        categoryId: "cat-travel",
        category: categories[3]!,
        accountId: "a1",
        scope: "PROFESSIONAL",
        isReimbursable: true,
        reimbursementStatus: "REJECTED",
        occurredAt: "2026-12-09T13:00:00.000Z",
      }),
      makeTx({
        id: "tr1",
        type: "TRANSFER",
        amount: 700,
        categoryId: "cat-other",
        category: categories[4]!,
        accountId: "a1",
        paymentMethod: "PIX",
        transferGroupId: "grp-1",
        description: "PIX ENVIADO CONTA PROPRIA",
        occurredAt: "2026-12-10T12:00:00.000Z",
      }),
      makeTx({
        id: "tr2",
        type: "TRANSFER",
        amount: 700,
        categoryId: "cat-other",
        category: categories[4]!,
        accountId: "a2",
        paymentMethod: "PIX",
        transferGroupId: "grp-1",
        description: "PIX RECEBIDO CONTA PROPRIA",
        occurredAt: "2026-12-10T12:00:00.000Z",
      }),
      makeTx({
        id: "tr3",
        type: "TRANSFER",
        amount: 349.36,
        categoryId: "cat-other",
        category: categories[4]!,
        accountId: "a1",
        statementId: "stmt-1",
        description: "PAGAMENTO FATURA CARTAO",
        occurredAt: "2026-12-11T12:00:00.000Z",
      }),
      makeTx({
        id: "tr4",
        type: "TRANSFER",
        amount: 2000,
        categoryId: "cat-other",
        category: categories[4]!,
        accountId: "a1",
        payslipId: "payslip-1",
        paymentMethod: "PAYROLL",
        description: "ADIANTAMENTO SALARIO",
        occurredAt: "2026-12-12T12:00:00.000Z",
      }),
      makeTx({
        id: "tr5",
        type: "TRANSFER",
        amount: 55,
        categoryId: "cat-other",
        category: categories[4]!,
        accountId: "a1",
        manualTypeOverride: true,
        description: "TRANSFERENCIA MANUAL",
        occurredAt: "2026-12-12T13:00:00.000Z",
      }),
      makeTx({
        id: "rf1",
        type: "REFUND",
        amount: 45.9,
        categoryId: "cat-food",
        category: categories[1]!,
        accountId: "a1",
        description: "ESTORNO COMPRA",
        occurredAt: "2026-12-13T12:00:00.000Z",
      }),
    ];

    const dataset = buildDashboardDrilldown({
      report,
      transactions,
      categories,
      periodLabel: "dezembro de 2026",
      isRetroactive: false,
    });

    expect(dataset.totals.accountCount).toBe(4);
    expect(dataset.totals.totalBalanceCents).toBe(59885);
    expect(dataset.totals.totalPositiveCents).toBe(230010);
    expect(dataset.totals.totalOverdraftUsedCents).toBe(170125);
    expect(dataset.totals.totalOverdraftLimitCents).toBe(650000);
    expect(dataset.totals.totalOverdraftAvailableCents).toBe(499925);

    // Soma das linhas por indicador = total do card (em centavos inteiros).
    expect(dataset.accounts.reduce((acc, row) => acc + row.balanceCents, 0)).toBe(
      dataset.totals.totalBalanceCents,
    );
    expect(
      dataset.accounts
        .filter((row) => row.balanceCents > 0)
        .reduce((acc, row) => acc + row.balanceCents, 0),
    ).toBe(dataset.totals.totalPositiveCents);
    expect(
      dataset.accounts
        .filter((row) => row.balanceCents < 0)
        .reduce((acc, row) => acc + row.usedOverdraftCents, 0),
    ).toBe(dataset.totals.totalOverdraftUsedCents);
    expect(
      dataset.accounts.reduce((acc, row) => acc + Math.max(0, row.overdraftLimitCents ?? 0), 0),
    ).toBe(dataset.totals.totalOverdraftLimitCents);
    expect(dataset.accounts.reduce((acc, row) => acc + row.availableOverdraftCents, 0)).toBe(
      dataset.totals.totalOverdraftAvailableCents,
    );
    expect(dataset.accounts[0]).toMatchObject({
      balanceCents: -150075,
      usedOverdraftCents: 150075,
      availableOverdraftCents: 349925,
      hasOverdraftLimit: true,
      usesOverdraft: true,
      classification: "DEBT",
    });
    expect(dataset.accounts[2]).toMatchObject({
      balanceCents: -20050,
      usedOverdraftCents: 20050,
      availableOverdraftCents: 0,
      hasOverdraftLimit: false,
      overdraftUsagePercent: null,
    });
    // Conta positiva com limite: disponível individual = limite cheio (não é abatido por outra).
    expect(dataset.accounts[1]).toMatchObject({
      balanceCents: 230010,
      availableOverdraftCents: 100000,
      hasOverdraftLimit: true,
      positiveSharePercent: 100,
    });

    // Entradas: 5000 + 980.5; nenhuma TRANSFER/REFUND entra na soma.
    expect(dataset.totals.totalIncomeCents).toBe(598050);
    expect(dataset.totals.incomeCount).toBe(2);
    expect(sumRowAmountsCents(dataset.incomeRows)).toBe(dataset.totals.totalIncomeCents);
    expect(dataset.incomeRows.map((row) => row.id)).toEqual(["i2", "i1"]);
    // Saídas: 500 + 120.4 + 80 + 20.
    expect(dataset.totals.totalExpensesCents).toBe(72040);
    expect(dataset.totals.expenseCount).toBe(4);
    expect(sumRowAmountsCents(dataset.expenseRows)).toBe(dataset.totals.totalExpensesCents);
    // A receber (reembolsos): apenas EXPENSE + PROFESSIONAL + PENDING (120.40).
    expect(dataset.totals.receivableCents).toBe(12040);
    expect(dataset.totals.netExpensesCents).toBe(60000);
    // Resultado = entradas − saídas.
    expect(dataset.totals.resultCents).toBe(526010);
    expect(dataset.totals.resultCents).toBe(
      dataset.totals.totalIncomeCents - dataset.totals.totalExpensesCents,
    );

    // Escopos efetivos e status de reembolso.
    const byId = new Map(dataset.expenseRows.map((row) => [row.id, row]));
    expect(byId.get("e1")).toMatchObject({ scope: "PERSONAL", reimbursementStatus: "NONE" });
    expect(byId.get("e2")).toMatchObject({ scope: "PROFESSIONAL", reimbursementStatus: "PENDING" });
    expect(byId.get("e3")).toMatchObject({ scope: "PROFESSIONAL", reimbursementStatus: "RECEIVED" });
    expect(byId.get("e4")).toMatchObject({ scope: "PROFESSIONAL", reimbursementStatus: "REJECTED" });
    expect(byId.get("e2")?.categoryColor).toBe("#0ea5e9");
    expect(byId.get("e2")?.paymentMethod).toBe("PIX");

    // Transitórios neutros: 5 TRANSFER + 1 REFUND, explicitamente fora das somas.
    expect(dataset.totals.neutralCount).toBe(6);
    expect(dataset.neutralRows).toHaveLength(6);
    const neutralById = new Map(dataset.neutralRows.map((row) => [row.id, row]));
    expect(neutralById.get("tr1")).toMatchObject({
      neutralReason: "transfer",
      reconciliationKind: "cross-account",
      crossAccountTransfer: true,
    });
    expect(neutralById.get("tr2")).toMatchObject({
      neutralReason: "transfer",
      reconciliationKind: "cross-account",
      crossAccountTransfer: true,
    });
    expect(neutralById.get("tr3")).toMatchObject({
      neutralReason: "transfer",
      reconciliationKind: "card",
      crossAccountTransfer: false,
    });
    expect(neutralById.get("tr4")).toMatchObject({
      neutralReason: "transfer",
      reconciliationKind: "salary",
    });
    expect(neutralById.get("tr5")).toMatchObject({
      neutralReason: "transfer",
      manualTypeOverride: true,
    });
    expect(neutralById.get("rf1")).toMatchObject({
      neutralReason: "refund",
      crossAccountTransfer: false,
    });
    // Nenhum valor neutro aparece nas listas somadas de Entradas/Saídas.
    expect(dataset.incomeRows.some((row) => row.type !== "INCOME")).toBe(false);
    expect(dataset.expenseRows.some((row) => row.type !== "EXPENSE")).toBe(false);

    // O DTO do drill-down não carrega campos sensíveis/operacionais de transação.
    for (const row of [...dataset.incomeRows, ...dataset.expenseRows, ...dataset.neutralRows]) {
      expect(row).not.toHaveProperty("notes");
      expect(row).not.toHaveProperty("statementId");
      expect(row).not.toHaveProperty("payslipId");
      expect(row).not.toHaveProperty("transferGroupId");
      expect(row).not.toHaveProperty("cleanFingerprint");
      expect(row).not.toHaveProperty("merchant");
    }
  });

  it("atribui transações legadas sem accountId à conta primária e sanitiza descrições", () => {
    const report = buildAccountsConsolidatedReport(richAccounts);
    const longDescription = `PIX para 123.456.789-09 ${"detalhe ".repeat(30)}`;
    const dataset = buildDashboardDrilldown({
      report,
      transactions: [
        makeTx({
          id: "legacy-1",
          type: "INCOME",
          amount: 100,
          accountId: undefined,
          description: longDescription,
        }),
      ],
      categories,
    });
    const [row] = dataset.incomeRows;
    expect(row).toMatchObject({ accountId: "a1", accountAlias: "Conta 01", amountCents: 10000 });
    expect(row?.description.length).toBeLessThanOrEqual(120);
    expect(row?.description).not.toContain("123.456.789-09");
    expect(subtotalRowsByAccount(dataset.incomeRows)).toEqual([
      {
        accountId: "a1",
        accountAlias: "Conta 01",
        totalCents: 10000,
        count: 1,
        sharePercent: 100,
      },
    ]);
  });

  it("subtotais por conta somam o total de entradas e preservam a ordem/participação", () => {
    const report = buildAccountsConsolidatedReport(richAccounts);
    const dataset = buildDashboardDrilldown({
      report,
      transactions: [
        makeTx({ id: "i1", type: "INCOME", amount: 600, accountId: "a1" }),
        makeTx({ id: "i2", type: "INCOME", amount: 400, accountId: "a2" }),
        makeTx({ id: "i3", type: "INCOME", amount: 0.5, accountId: "a2" }),
      ],
      categories,
    });
    const subtotals = subtotalRowsByAccount(dataset.incomeRows);
    expect(subtotals.map((item) => item.accountAlias)).toEqual(["Conta 01", "Conta 02"]);
    expect(subtotals.map((item) => item.totalCents)).toEqual([60000, 40050]);
    expect(subtotals.reduce((acc, item) => acc + item.totalCents, 0)).toBe(
      dataset.totals.totalIncomeCents,
    );
    expect(subtotals[0]?.sharePercent).toBeCloseTo(59.97, 1);
    expect(subtotals[0]?.count + (subtotals[1]?.count ?? 0)).toBe(3);
  });
});

describe("dashboard drill-down — competência retroativa, MoM e Moedas", () => {
  it("recalcula saldos históricos por conta (accumulatedBalanceUntil) e reflete no dataset", () => {
    const now = new Date("2026-12-20T12:00:00.000Z");
    const accounts = [
      makeAccount({
        id: "a1",
        displayAlias: "Conta 01",
        balance: 1200,
        overdraftLimit: 2000,
        lastStatementDate: "2026-12-10",
      }),
      makeAccount({
        id: "a2",
        displayAlias: "Conta 02",
        balance: 500,
        overdraftLimit: 1000,
        lastStatementDate: "2026-12-10",
      }),
    ];
    const transactions: Transaction[] = [
      makeTx({
        id: "t1",
        type: "EXPENSE",
        amount: 200,
        accountId: "a1",
        occurredAt: "2026-12-05T12:00:00.000Z",
      }),
      makeTx({
        id: "t2",
        type: "INCOME",
        amount: 500,
        accountId: "a2",
        occurredAt: "2026-12-10T12:00:00.000Z",
      }),
      makeTx({
        id: "legacy",
        type: "EXPENSE",
        amount: 50,
        accountId: undefined,
        occurredAt: "2026-12-06T12:00:00.000Z",
      }),
    ];
    const retroReport = buildAccountsConsolidatedReport(accounts, {
      historical: { transactions, periodEnd: "2026-11-30", now },
    });
    // a1 = 1200 − (−200 − 50) = 1450; a2 = 500 − 500 = 0.
    expect(retroReport.accounts.map((account) => account.balance)).toEqual([1450, 0]);
    expect(retroReport.accounts.every((account) => account.withoutHistoryUntilPeriod)).toBe(true);

    const dataset = buildDashboardDrilldown({
      report: retroReport,
      transactions: [],
      categories,
      isRetroactive: true,
      periodLabel: "novembro de 2026",
    });
    expect(dataset.isRetroactive).toBe(true);
    expect(dataset.totals.totalBalanceCents).toBe(145000);
    expect(dataset.totals.totalPositiveCents).toBe(145000);
    expect(dataset.totals.totalOverdraftUsedCents).toBe(0);
    // a1 agora positivo com limite 2000 → disponível individual 2000; a2 zerada → 1000.
    expect(dataset.accounts[0]).toMatchObject({
      balanceCents: 145000,
      availableOverdraftCents: 200000,
      classification: "LIQUIDITY",
      withoutHistoryUntilPeriod: true,
    });
    expect(dataset.totals.totalOverdraftAvailableCents).toBe(300000);
    expect(dataset.totals.totalIncomeCents).toBe(0);
    expect(dataset.totals.totalExpensesCents).toBe(0);
    expect(dataset.totals.resultCents).toBe(0);
  });

  it("comparativo do Resultado só existe com histórico real do mês anterior", () => {
    expect(buildResultComparison(null)).toBeNull();
    const noHistory: DashboardPeriodComparison = {
      previousMonth: "2026-11",
      previousLabel: "Novembro/2026",
      hasPreviousData: false,
      income: { previous: 0, absolute: 100, percent: null },
      expenses: { previous: 0, absolute: 40, percent: null },
    };
    expect(buildResultComparison(noHistory)).toBeNull();

    const withHistory: DashboardPeriodComparison = {
      previousMonth: "2026-11",
      previousLabel: "Novembro/2026",
      hasPreviousData: true,
      income: { previous: 5000, absolute: 1000, percent: 0.2 },
      expenses: { previous: 3000, absolute: 500, percent: 0.1667 },
    };
    const comparison = buildResultComparison(withHistory);
    expect(comparison).toEqual({
      previousMonth: "2026-11",
      previousCents: 200000,
      absoluteCents: 50000,
      percent: 0.25,
    });

    const negativeBase: DashboardPeriodComparison = {
      previousMonth: "2026-11",
      previousLabel: "Novembro/2026",
      hasPreviousData: true,
      income: { previous: 1000, absolute: 100, percent: 0.1 },
      expenses: { previous: 1500, absolute: 200, percent: 0.1333 },
    };
    const fromNegative = buildResultComparison(negativeBase);
    expect(fromNegative?.previousCents).toBe(-50000);
    expect(fromNegative?.absoluteCents).toBe(-10000);
    expect(fromNegative?.percent).toBeCloseTo(-0.2, 4);

    const zeroBase: DashboardPeriodComparison = {
      previousMonth: "2026-11",
      previousLabel: "Novembro/2026",
      hasPreviousData: true,
      income: { previous: 1000, absolute: 1000, percent: null },
      expenses: { previous: 1000, absolute: 0, percent: 0 },
    };
    const noPercent = buildResultComparison(zeroBase);
    expect(noPercent?.previousCents).toBe(0);
    expect(noPercent?.percent).toBeNull();
  });
});

describe("dashboard drill-down — CSV seguro (CWE-1236) e zero-leak", () => {
  const report = buildAccountsConsolidatedReport(richAccounts);
  const dataset = buildDashboardDrilldown({
    report,
    categories,
    periodLabel: "dezembro de 2026",
    transactions: [
      makeTx({
        id: "i-formula",
        type: "INCOME",
        amount: 1500.25,
        accountId: "a1",
        categoryId: "cat-salary",
        category: categories[0]!,
        description: "=HYPERLINK(\"http://evil.example\")",
      }),
      makeTx({
        id: "i-plus",
        type: "INCOME",
        amount: 100,
        accountId: "a2",
        categoryId: "cat-salary",
        category: categories[0]!,
        description: "+SUM(A1:A2)",
      }),
      makeTx({
        id: "e-at",
        type: "EXPENSE",
        amount: 90.1,
        accountId: "a1",
        categoryId: "cat-uber",
        category: categories[2]!,
        scope: "PROFESSIONAL",
        isReimbursable: true,
        reimbursementStatus: "PENDING",
        description: "@IMPORTDATA(\"http://evil\")",
      }),
      makeTx({
        id: "e-minus",
        type: "EXPENSE",
        amount: 10,
        accountId: "a1",
        categoryId: "cat-food",
        category: categories[1]!,
        description: "-2+3",
      }),
      makeTx({
        id: "tr-formula",
        type: "TRANSFER",
        amount: 700,
        accountId: "a1",
        categoryId: "cat-other",
        category: categories[4]!,
        transferGroupId: "grp-1",
        description: "=CMD|' /C calc'!A0",
      }),
    ],
  });

  it("neutraliza fórmulas em todas as células textuais via buildSafeCsv/sanitizeCsvText", () => {
    expect(sanitizeCsvText("=1+1")).toBe("'=1+1");
    expect(sanitizeCsvText("  @SUM(A1)")).toBe("'  @SUM(A1)");
    expect(sanitizeCsvText("-2+3")).toBe("'-2+3");
    expect(sanitizeCsvText("\t=1")).toBe("'\t=1");
    expect(sanitizeCsvText("texto normal")).toBe("texto normal");

    const incomeCsv = buildDashboardDrilldownCsv(dataset, "entradas", { locale: "pt-BR" });
    expect(incomeCsv.charCodeAt(0)).toBe(0xfeff);
    expect(incomeCsv).toContain("\"Data\";\"Descrição\";\"Conta\";\"Categoria\"");
    expect(incomeCsv).toContain(`"'=HYPERLINK(""http://evil.example"")"`);
    expect(incomeCsv).toContain(`"'+SUM(A1:A2)"`);
    expect(incomeCsv).not.toMatch(/(^|;)"=HYPERLINK/);
    // A ponta neutra TRANSFER também é neutralizada no bloco de neutros.
    expect(incomeCsv).toContain(`"'=CMD|' /C calc'!A0"`);

    const expenseCsv = buildDashboardDrilldownCsv(dataset, "saidas", { locale: "pt-BR" });
    expect(expenseCsv).toContain(`"'@IMPORTDATA(""http://evil"")"`);
    // O sanitizador de descrição remove o hífen inicial; a célula resultante é segura ("2+3").
    expect(expenseCsv).toContain(`"2+3"`);
    expect(expenseCsv).not.toMatch(/;"-2\+3"/);
    expect(expenseCsv).toContain("TOTAL DE SAÍDAS");
    expect(expenseCsv).toContain("A receber (reembolsos)");
    expect(expenseCsv).toContain("Custo líquido real");
    // Total de saídas = 90.10 + 10 = 100.10; a receber = 90.10; custo líquido = 10.
    expect(expenseCsv).toContain(";100.1");
    expect(expenseCsv).toContain(";90.1");
  });

  it("gera CSV para todos os indicadores sem nome de banco/COMPE/ISPB/fingerprint", () => {
    for (const key of DASHBOARD_DRILLDOWN_KEYS) {
      const csv = buildDashboardDrilldownCsv(dataset, key, { locale: "pt-BR" });
      if (key !== "resultado-periodo") {
        expect(csv, key).toContain("Conta 01");
      }
      expect(csv, key).not.toMatch(
        /Itaú|Uniclass|CAIXA|COMPE|ISPB|accountFingerprintHash|bankCode|profileId|adapterId|fingerprint/i,
      );
      expect(csv, key).not.toContain("Arquivada");
      expect(dashboardDrilldownCsvFilename(key, "pt-BR")).toBe(`detalhamento-${key}.csv`);
      expect(dashboardDrilldownCsvFilename(key, "en-US")).toBe(`dashboard-drilldown-${key}.csv`);
    }
    const enCsv = buildDashboardDrilldownCsv(dataset, "entradas", { locale: "en-US" });
    expect(enCsv).toContain("\"Date\";\"Description\";\"Account\"");
    expect(enCsv).toContain("TOTAL INCOME");
    const saldoCsv = buildDashboardDrilldownCsv(dataset, "saldo-consolidado");
    expect(saldoCsv).toContain("TOTAL CONSOLIDADO");
    expect(saldoCsv).toContain("598.85");
    const chequeCsv = buildDashboardDrilldownCsv(dataset, "cheque-especial");
    expect(chequeCsv).toContain("TOTAL DE CHEQUE ESPECIAL USADO");
    expect(chequeCsv).toContain("1701.25");
    const limiteCsv = buildDashboardDrilldownCsv(dataset, "limite-total");
    expect(limiteCsv).toContain("LIMITE TOTAL DE CHEQUE ESPECIAL");
    expect(limiteCsv).toContain("6500");
    const disponivelCsv = buildDashboardDrilldownCsv(dataset, "limite-disponivel");
    expect(disponivelCsv).toContain("LIMITE DISPONÍVEL TOTAL");
    expect(disponivelCsv).toContain("4999.25");
    const positivosCsv = buildDashboardDrilldownCsv(dataset, "saldos-positivos");
    expect(positivosCsv).toContain("TOTAL DE SALDOS POSITIVOS");
    expect(positivosCsv).toContain("Contas excluídas");
    const resultCsv = buildDashboardDrilldownCsv(dataset, "resultado-periodo");
    expect(resultCsv).toContain("Resultado do período");
    expect(resultCsv).toContain("1600.25");
  });
});

describe("dashboard drill-down — URL `?detalhe=` (Zod .strict) e navegação", () => {
  it("aceita apenas as chaves fechadas e ignora valores inválidos", () => {
    expect(DASHBOARD_DRILLDOWN_KEYS).toEqual([
      "saldo-consolidado",
      "saldos-positivos",
      "cheque-especial",
      "entradas",
      "saidas",
      "limite-total",
      "limite-disponivel",
      "resultado-periodo",
    ]);
    for (const key of DASHBOARD_DRILLDOWN_KEYS) {
      expect(parseDashboardDrilldownKey(key)).toBe(key);
      expect(dashboardDrilldownQuerySchema.safeParse({ detalhe: key }).success).toBe(true);
    }
    expect(parseDashboardDrilldownKey("inexistente")).toBeNull();
    expect(parseDashboardDrilldownKey("<script>")).toBeNull();
    expect(parseDashboardDrilldownKey(undefined)).toBeNull();
    expect(parseDashboardDrilldownKey(["entradas", "saidas"])).toBe("entradas");
    // Strict: campos extras (ou query completa do dashboard) são rejeitados.
    expect(
      dashboardDrilldownQuerySchema.safeParse({ detalhe: "entradas", extra: "1" }).success,
    ).toBe(false);
    expect(parseDashboardDrilldownQuery(new URLSearchParams("detalhe=saidas"))).toBe("saidas");
    expect(
      parseDashboardDrilldownQuery(new URLSearchParams("detalhe=saidas&account=all")),
    ).toBeNull();
    expect(parseDashboardDrilldownQuery(new URLSearchParams("detalhe=../etc"))).toBeNull();
    expect(parseDashboardDrilldownQuery({ detalhe: "limite-total" })).toBe("limite-total");
  });

  it("navega Anterior/Próximo na ordem fechada e informa a posição", () => {
    expect(adjacentDashboardDrilldownKey("saldo-consolidado", -1)).toBeNull();
    expect(adjacentDashboardDrilldownKey("saldo-consolidado", 1)).toBe("saldos-positivos");
    expect(adjacentDashboardDrilldownKey("saidas", 1)).toBe("limite-total");
    expect(adjacentDashboardDrilldownKey("resultado-periodo", 1)).toBeNull();
    expect(adjacentDashboardDrilldownKey("resultado-periodo", -1)).toBe("limite-disponivel");
    expect(dashboardDrilldownIndex("saldo-consolidado")).toBe(1);
    expect(dashboardDrilldownIndex("resultado-periodo")).toBe(8);
  });
});

describe("dashboard drill-down — i18n pt-BR/en-US", () => {
  it("possui todas as chaves novas nos dois dicionários com placeholders idênticos", () => {
    const pt = MESSAGES["pt-BR"] as Record<string, string>;
    const en = MESSAGES["en-US"] as Record<string, string>;
    const drilldownKeys = Object.keys(pt).filter((key) => key.startsWith("dashboard.drilldown."));
    expect(drilldownKeys.length).toBeGreaterThan(80);
    for (const key of drilldownKeys) {
      expect(en[key], key).toBeTruthy();
      expect(en[key]!.trim().length, key).toBeGreaterThan(0);
      const placeholders = (text: string) =>
        Array.from(text.matchAll(/\{(\w+)\}/g))
          .map((match) => match[1])
          .sort();
      expect(placeholders(en[key]!), `${key} placeholders`).toEqual(
        placeholders(pt[key]!),
      );
    }
    // Textos obrigatórios da especificação.
    expect(pt["dashboard.drilldown.positiveEmpty"]).toBe(
      "Nenhuma conta com saldo positivo na data de corte",
    );
    expect(pt["dashboard.drilldown.overdraftEmpty"]).toBe(
      "Nenhuma conta utilizando cheque especial neste período",
    );
    expect(pt["dashboard.drilldown.cardTooltip"]).toBe("Clique para ver a composição");
    expect(en["dashboard.drilldown.cardTooltip"]).toBe("Click to see the breakdown");
    expect(pt["dashboard.drilldown.cardAria"]).not.toMatch(/R\$|\{value\}/);
    expect(en["dashboard.drilldown.cardAria"]).not.toMatch(/R\$|\{value\}/);
    expect(pt["dashboard.metric.periodResult"]).toBe("Resultado do período");
    expect(en["dashboard.metric.periodResult"]).toBe("Period result");
  });
});
