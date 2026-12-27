import { createHash } from "node:crypto";
import { beforeEach, describe, expect, it } from "vitest";
import {
  buildAccountsConsolidatedReport,
  buildConsolidatedAccountsCsv,
  summarizeConsolidatedAccounts,
  toPublicAccountDto,
  type AccountsConsolidatedReport,
} from "@/lib/accounts/consolidated";
import { isSafeAccountAlias, nextAccountAlias } from "@/lib/accounts/alias";
import {
  AccountPepperUnavailableError,
  computeAccountFingerprintHash,
  getAccountHashPepper,
  normalizeAccountMatchKey,
} from "@/lib/accounts/privacy";
import { getDemoState } from "@/lib/demo-store";
import {
  buildStoredImportMetadata,
  metadataHasLegacyBankIdentifiers,
  sanitizeLegacyImportMetadata,
} from "@/lib/import/metadata";
import { findCrossAccountTransferPairs } from "@/lib/import/reconcile";
import {
  createTransaction,
  exportUserData,
  findAccountIdByMatchKey,
  getAccounts,
  getDashboardData,
  getLatestImportSummary,
  getPublicAccountsOverview,
  getTransactions,
  isDemoMode,
  reconcileCrossAccountTransfers,
  resetFinancialData,
  resolveImportAccount,
  syncEntitiesFromImport,
  updateAccountForUser,
} from "@/lib/repository";
import { reconciliationBadge, CROSS_ACCOUNT_RECONCILED_BADGE } from "@/lib/reconciliation-display";
import { accountUpdateSchema, importBatchSchema, importMetadataSchema } from "@/lib/validators";
import type { DocumentMetadata } from "@/lib/import/types";
import type { Account, Transaction } from "@/lib/types";
import { assertProductionSecrets, type EnvLike } from "@/lib/env";

function account(overrides: Partial<Account> = {}): Account {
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
  };
}

function metadata(overrides: Partial<DocumentMetadata> = {}): DocumentMetadata {
  return {
    documentType: "BANK_STATEMENT",
    totals: { total: 0, income: 0, expenses: 0, reimbursable: 0, installments: 0 },
    ...overrides,
  };
}

const bankBase = {
  closingBalance: 0,
  overdraftLimit: null,
  overdraftUsed: null,
  overdraftAvailable: null,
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
  parserLayer: "DEDICATED" as const,
};

async function demoUserId() {
  return (await getDemoState()).users[0]!.id;
}

describe("multi-conta anonimizada — HMAC e alias", () => {
  it("HMAC-SHA256 é determinístico por (userId, chave normalizada) e isolado entre usuários", () => {
    const source: EnvLike = { ACCOUNT_HASH_PEPPER: "p".repeat(40) };
    const a = computeAccountFingerprintHash("user-a", "  V1|CAIXA|0019  ", { source });
    const aAgain = computeAccountFingerprintHash("user-a", "v1|caixa|0019", { source });
    const b = computeAccountFingerprintHash("user-b", "v1|caixa|0019", { source });
    expect(a).toBe(aAgain);
    expect(a).toMatch(/^[0-9a-f]{64}$/);
    expect(a).not.toBe(b);
    expect(normalizeAccountMatchKey("  V1|CAIXA|0019 ")).toBe("v1|caixa|0019");
    // Nunca é SHA-256 simples do código de banco (reversível por dicionário).
    const weak = createHash("sha256").update("104").digest("hex");
    const strong = computeAccountFingerprintHash("user-a", "104", { source });
    expect(strong).not.toBe(weak);
  });

  it("exige ACCOUNT_HASH_PEPPER >= 32 bytes em produção (fail-closed) e usa chave efêmera em dev/demo", () => {
    const prod: EnvLike = {
      NODE_ENV: "production",
      VERCEL_ENV: "production",
      AUTH_SECRET: "aB3dE5fG7hI9jK1lM2nO4pQ6rS8tU0vW2xY4zA6c",
      ENCRYPTION_KEY: Buffer.alloc(32, 7).toString("base64"),
      IP_HASH_SALT: "k9Lm2Np4Qr6St8Uv0Wx2Yz4Ac6Bd8Ef0Gh2Ij4",
      DATABASE_URL: "postgresql://user:pass@db.example.com:5432/neondb?sslmode=require",
      UPSTASH_REDIS_REST_URL: "https://upstash.example.com",
      UPSTASH_REDIS_REST_TOKEN: "token",
      APP_URL: "https://myplanejafinance.vercel.app",
      NEXT_PUBLIC_APP_URL: "https://myplanejafinance.vercel.app",
    };
    expect(() => getAccountHashPepper(prod)).toThrow(AccountPepperUnavailableError);
    expect(() =>
      computeAccountFingerprintHash("u1", "v1|caixa|0019", { source: prod }),
    ).toThrow(AccountPepperUnavailableError);
    expect(() => assertProductionSecrets(prod)).toThrow(/ACCOUNT_HASH_PEPPER/);
    expect(() =>
      getAccountHashPepper({ ...prod, ACCOUNT_HASH_PEPPER: "short" }),
    ).toThrow(AccountPepperUnavailableError);
    expect(() =>
      assertProductionSecrets({
        ...prod,
        ACCOUNT_HASH_PEPPER: "pQ7rS9tU1vW3xY5zA7bC9dE1fG3hI5jK7lM9",
      }),
    ).not.toThrow();
    // Dev/demo local: chave efêmera determinística documentada.
    expect(getAccountHashPepper({ NODE_ENV: "development" }).length).toBeGreaterThanOrEqual(32);
    expect(getAccountHashPepper({ NODE_ENV: "development" })).toBe(
      getAccountHashPepper({ NODE_ENV: "test" }),
    );
  });

  it("valida aliases neutros e bloqueia nome de banco, CPF/CNPJ e números longos", () => {
    expect(isSafeAccountAlias("Conta 01")).toBe(true);
    expect(isSafeAccountAlias("Reserva emergencial")).toBe(true);
    for (const invalid of [
      "Nubank",
      "Itaú Uniclass",
      "CAIXA",
      "Banco do Brasil",
      "123456",
      "Conta 123456",
      "123.456.789-00",
      "=HYPERLINK(1)",
    ]) {
      expect(isSafeAccountAlias(invalid), invalid).toBe(false);
    }
    const ok = accountUpdateSchema.safeParse({ displayAlias: "  Conta 02  " });
    expect(ok.success && ok.data.displayAlias).toBe("Conta 02");
    expect(accountUpdateSchema.safeParse({ displayAlias: "Nubank" }).success).toBe(false);
    expect(accountUpdateSchema.safeParse({ displayAlias: "Conta 02", name: "Itaú" }).success).toBe(false);
    expect(accountUpdateSchema.safeParse({ sortOrder: 2 }).success).toBe(true);
    expect(accountUpdateSchema.safeParse({ isActive: false }).success).toBe(true);
    expect(accountUpdateSchema.safeParse({}).success).toBe(false);
    expect(nextAccountAlias([{ displayAlias: "Conta 01", sortOrder: 1 }])).toBe("Conta 02");
  });
});

describe("multi-conta — criação sequencial, resolução e retrocompatibilidade", () => {
  beforeEach(async () => {
    if (!isDemoMode()) return;
    await resetFinancialData(await demoUserId());
  });

  it("cria Conta 01, Conta 02 e Conta 03 sequenciais e preserva campos neutros", async () => {
    if (!isDemoMode()) return;
    const userId = await demoUserId();
    const initial = await getPublicAccountsOverview(userId);
    expect(initial.accounts).toHaveLength(1);
    expect(initial.accounts[0]).toMatchObject({
      displayAlias: "Conta 01",
      sortOrder: 1,
      isActive: true,
      openingBalance: null,
      lastStatementDate: null,
      lastBalanceVerified: null,
    });

    const second = await resolveImportAccount(userId, {
      documentType: "BANK_STATEMENT",
      targetAccount: { mode: "NEW" },
      accountMatchKey: "v1|perfil-a|1111",
    });
    expect(second).toMatchObject({ displayAlias: "Conta 02", created: true });
    const third = await resolveImportAccount(userId, {
      documentType: "BANK_STATEMENT",
      targetAccount: { mode: "NEW" },
      accountMatchKey: "v1|perfil-b|2222",
    });
    expect(third).toMatchObject({ displayAlias: "Conta 03", created: true });
    const overview = await getPublicAccountsOverview(userId);
    expect(overview.accounts.map((item) => item.displayAlias)).toEqual([
      "Conta 01",
      "Conta 02",
      "Conta 03",
    ]);
    expect(overview.accounts.map((item) => item.sortOrder)).toEqual([1, 2, 3]);
  });

  it("token efêmero casa por HMAC com a conta criada e permite troca explícita/IDOR bloqueado", async () => {
    if (!isDemoMode()) return;
    const userId = await demoUserId();
    const created = await resolveImportAccount(userId, {
      documentType: "BANK_STATEMENT",
      targetAccount: { mode: "NEW" },
      accountMatchKey: "v1|perfil-x|9876",
    });
    const matched = await findAccountIdByMatchKey(userId, "V1|PERFIL-X|9876");
    expect(matched).toEqual({ accountId: created!.id });
    // Chave diferente não casa.
    expect(await findAccountIdByMatchKey(userId, "v1|perfil-x|0000")).toBeNull();
    // Resolução automática (sem seleção explícita) reaproveita a conta casada.
    const auto = await resolveImportAccount(userId, {
      documentType: "BANK_STATEMENT",
      accountMatchKey: "v1|perfil-x|9876",
    });
    expect(auto?.id).toBe(created!.id);
    expect(auto?.created).toBe(false);
    // Conta inexistente / de outro usuário é rejeitada.
    await expect(
      resolveImportAccount(userId, {
        documentType: "BANK_STATEMENT",
        targetAccount: { mode: "EXISTING", accountId: "acc-inexistente" },
      }),
    ).rejects.toMatchObject({ code: "ACCOUNT_NOT_FOUND" });
    // Documento não-extrato não cria/associa conta.
    expect(
      await resolveImportAccount(userId, {
        documentType: "PAYSLIP",
        targetAccount: { mode: "NEW" },
      }),
    ).toBeNull();
  });

  it("importação retroativa não sobrescreve saldo, abertura, data de corte nem checksum atuais", async () => {
    if (!isDemoMode()) return;
    const userId = await demoUserId();
    const account0 = (await getAccounts(userId))[0]!;

    const current = await syncEntitiesFromImport(userId, {
      documentType: "BANK_STATEMENT",
      accountId: account0.id,
      metadata: metadata({
        bank: {
          ...bankBase,
          closingBalance: 2000,
          openingBalance: 1000,
          balanceVerified: true,
          overdraftLimit: null,
        },
      }),
      rows: [{ description: "PIX RECEBIDO", amount: 1000, type: "INCOME", date: "2026-12-20" }],
    });
    expect(current).toMatchObject({
      accountUpdated: true,
      accountBalance: 2000,
      accountId: account0.id,
      retroactiveStatement: false,
    });
    let updated = (await getAccounts(userId))[0]!;
    expect(updated.balance).toBe(2000);
    expect(updated.openingBalance).toBe(1000);
    expect(updated.lastStatementDate).toBe("2026-12-20");
    expect(updated.lastBalanceVerified).toBe(true);
    (await getDemoState()).accounts.find((item) => item.id === account0.id)!.overdraftLimit = 5000;

    const retro = await syncEntitiesFromImport(userId, {
      documentType: "BANK_STATEMENT",
      accountId: account0.id,
      metadata: metadata({
        bank: {
          ...bankBase,
          closingBalance: 500,
          openingBalance: 100,
          balanceVerified: false,
          overdraftLimit: null,
        },
      }),
      rows: [{ description: "PIX ENVIADO", amount: 50, type: "EXPENSE", date: "2026-11-30" }],
    });
    expect(retro.retroactiveStatement).toBe(true);
    updated = (await getAccounts(userId))[0]!;
    expect(updated.balance).toBe(2000);
    expect(updated.openingBalance).toBe(1000);
    expect(updated.lastStatementDate).toBe("2026-12-20");
    expect(updated.lastBalanceVerified).toBe(true);
    expect(updated.overdraftLimit).toBe(5000); // null no extrato não sobrescreve

    // Extrato mais recente atualiza normalmente e pode atualizar limite explícito.
    const newer = await syncEntitiesFromImport(userId, {
      documentType: "BANK_STATEMENT",
      accountId: account0.id,
      metadata: metadata({
        bank: {
          ...bankBase,
          closingBalance: 3500,
          openingBalance: 2000,
          balanceVerified: true,
          overdraftLimit: 8000,
        },
      }),
      rows: [{ description: "PIX RECEBIDO", amount: 1500, type: "INCOME", date: "2026-12-31" }],
    });
    expect(newer.retroactiveStatement).toBe(false);
    updated = (await getAccounts(userId))[0]!;
    expect(updated.balance).toBe(3500);
    expect(updated.openingBalance).toBe(2000);
    expect(updated.lastStatementDate).toBe("2026-12-31");
    expect(updated.overdraftLimit).toBe(8000);
  });

  it("atualiza somente a conta alvo e arquivamento/renomeação neutros respeitam userId", async () => {
    if (!isDemoMode()) return;
    const userId = await demoUserId();
    const primary = (await getAccounts(userId))[0]!;
    const second = await resolveImportAccount(userId, {
      documentType: "BANK_STATEMENT",
      targetAccount: { mode: "NEW" },
    });
    await syncEntitiesFromImport(userId, {
      documentType: "BANK_STATEMENT",
      accountId: second!.id,
      metadata: metadata({
        bank: {
          ...bankBase,
          closingBalance: 300,
          openingBalance: 100,
          balanceVerified: true,
        },
      }),
      rows: [{ description: "PIX RECEBIDO", amount: 200, type: "INCOME", date: "2026-12-10" }],
    });
    const accountsAfter = await getAccounts(userId);
    expect(accountsAfter.find((item) => item.id === primary.id)?.balance).toBe(0);
    expect(accountsAfter.find((item) => item.id === second!.id)?.balance).toBe(300);

    const renamed = await updateAccountForUser(userId, second!.id, {
      displayAlias: "Reserva",
      sortOrder: 5,
    });
    expect(renamed).toMatchObject({ displayAlias: "Reserva", sortOrder: 5 });
    expect(await updateAccountForUser(userId, "acc-de-outro", { displayAlias: "X" })).toBeNull();
    const archived = await updateAccountForUser(userId, second!.id, { isActive: false });
    expect(archived?.isActive).toBe(false);
    const overview = await getPublicAccountsOverview(userId);
    expect(overview.consolidated.accountCount).toBe(1); // conta arquivada fora do consolidado
    await expect(
      resolveImportAccount(userId, {
        documentType: "BANK_STATEMENT",
        targetAccount: { mode: "EXISTING", accountId: second!.id },
      }),
    ).rejects.toMatchObject({ code: "ACCOUNT_INACTIVE" });
  });
});

describe("multi-conta — consolidação, defasagem e privacidade", () => {
  it("aplica as fórmulas consolidadas sem abater saldo positivo no cheque especial", () => {
    const accounts = [
      account({
        id: "a1",
        displayAlias: "Conta 01",
        balance: -1500,
        overdraftLimit: 5000,
        lastStatementDate: "2026-12-10",
        lastBalanceVerified: true,
      }),
      account({
        id: "a2",
        displayAlias: "Conta 02",
        balance: 300,
        overdraftLimit: null,
        lastStatementDate: "2026-12-10",
        lastBalanceVerified: false,
      }),
      account({ id: "a3", displayAlias: "Conta 03", balance: 9999, isActive: false }),
    ];
    const summary = summarizeConsolidatedAccounts(accounts);
    expect(summary).toMatchObject({
      accountCount: 2,
      totalBalance: -1200,
      totalPositiveBalances: 300,
      totalOverdraftUsed: 1500, // nunca 1200 (não abate os +300)
      totalOverdraftLimit: 5000,
      totalOverdraftAvailable: 3500, // 5000 - 1500, sem somar +300
      hasCutoffDivergence: false,
    });
    const report = buildAccountsConsolidatedReport(accounts);
    expect(report.accounts.map((row) => row.id)).toEqual(["a1", "a2"]);
    expect(report.accounts[0]).toMatchObject({
      checksumVerified: true,
      liquiditySharePercent: 0,
      debtSharePercent: 100,
      usedOverdraft: 1500,
      availableOverdraft: 3500,
    });
    expect(report.accounts[1]).toMatchObject({
      checksumVerified: false,
      liquiditySharePercent: 100,
      debtSharePercent: 0,
      usedOverdraft: 0,
      availableOverdraft: 0,
    });
    // DTO público nunca expõe nome/kind/monthlyRate/fingerprint.
    const dto = toPublicAccountDto(accounts[0]!);
    expect(Object.keys(dto).sort()).toEqual(
      [
        "availableOverdraft",
        "balance",
        "displayAlias",
        "id",
        "isActive",
        "lastBalanceVerified",
        "lastStatementDate",
        "openingBalance",
        "overdraftLimit",
        "sortOrder",
        "usedOverdraft",
      ].sort(),
    );
    expect(dto).not.toHaveProperty("name");
    expect(dto).not.toHaveProperty("kind");
    expect(dto).not.toHaveProperty("accountFingerprintHash");
  });

  it("sinaliza defasagem temporal (> 3 dias ou meses distintos) e respeita filtro por conta", () => {
    const sameDay = [
      account({ id: "a1", displayAlias: "Conta 01", balance: 100, lastStatementDate: "2026-12-10" }),
      account({ id: "a2", displayAlias: "Conta 02", balance: 200, lastStatementDate: "2026-12-10" }),
    ];
    expect(summarizeConsolidatedAccounts(sameDay).hasCutoffDivergence).toBe(false);

    const differentMonths = [
      account({ id: "a1", displayAlias: "Conta 01", balance: 100, lastStatementDate: "2026-11-30" }),
      account({ id: "a2", displayAlias: "Conta 02", balance: 200, lastStatementDate: "2026-12-01" }),
    ];
    const divergence = summarizeConsolidatedAccounts(differentMonths);
    expect(divergence.hasCutoffDivergence).toBe(true);
    expect(divergence.cutoffGapDays).toBe(1);
    expect(divergence.oldestCutoffDate).toBe("2026-11-30");
    expect(divergence.newestCutoffDate).toBe("2026-12-01");

    const filtered = buildAccountsConsolidatedReport(differentMonths, {
      selectedAccountId: "a2",
    });
    expect(filtered.accounts).toHaveLength(1);
    expect(filtered.accounts[0]?.displayAlias).toBe("Conta 02");
    expect(filtered.consolidated.totalBalance).toBe(200);
    expect(filtered.consolidated.hasCutoffDivergence).toBe(false);
  });

  it("calcula saldo histórico consolidado por conta até o mês retroativo e sinaliza conta sem histórico", () => {
    const now = new Date("2026-12-20T12:00:00.000Z");
    const accounts = [
      account({ id: "a1", displayAlias: "Conta 01", balance: 1200 }),
      account({ id: "a2", displayAlias: "Conta 02", balance: 500, lastStatementDate: "2026-12-10" }),
    ];
    const transactions: Transaction[] = [
      {
        id: "t1",
        type: "EXPENSE",
        description: "PIX ENVIADO",
        merchant: null,
        amount: 200,
        occurredAt: "2026-12-05T12:00:00.000Z",
        categoryId: null,
        category: null,
        isReimbursable: false,
        reimbursementStatus: "NONE",
        installmentCurrent: null,
        installmentTotal: null,
        source: "CSV",
        accountId: "a1",
        createdAt: "2026-12-05T12:00:00.000Z",
      },
      {
        id: "t2",
        type: "INCOME",
        description: "PIX RECEBIDO",
        merchant: null,
        amount: 500,
        occurredAt: "2026-12-10T12:00:00.000Z",
        categoryId: null,
        category: null,
        isReimbursable: false,
        reimbursementStatus: "NONE",
        installmentCurrent: null,
        installmentTotal: null,
        source: "CSV",
        accountId: "a2",
        createdAt: "2026-12-10T12:00:00.000Z",
      },
    ];
    // Em 30/11/2026 nenhuma conta tinha movimentação; saldo histórico = saldo atual - fluxo posterior.
    const november = buildAccountsConsolidatedReport(accounts, {
      historical: { transactions, periodEnd: "2026-11-30", now },
    });
    // a1: 1200 - (-200) = 1400; a2: 500 - 500 = 0 → consolidado 1400.
    expect(november.accounts[0]?.balance).toBe(1400);
    expect(november.accounts[1]?.balance).toBe(0);
    expect(november.consolidated.totalBalance).toBe(1400);
    expect(november.accounts.every((row) => row.withoutHistoryUntilPeriod)).toBe(true);

    // Em 31/12/2026 (depois de tudo) saldos atuais e histórico disponível.
    const december = buildAccountsConsolidatedReport(accounts, {
      historical: { transactions, periodEnd: "2026-12-31", now },
    });
    expect(december.consolidated.totalBalance).toBe(1700);
    expect(december.accounts.every((row) => !row.withoutHistoryUntilPeriod)).toBe(true);
  });

  it("aplica filtro por conta e consolidado no Dashboard", async () => {
    if (!isDemoMode()) return;
    const userId = await demoUserId();
    const primary = (await getAccounts(userId))[0]!;
    const second = await resolveImportAccount(userId, {
      documentType: "BANK_STATEMENT",
      targetAccount: { mode: "NEW" },
    });
    await syncEntitiesFromImport(userId, {
      documentType: "BANK_STATEMENT",
      accountId: second!.id,
      metadata: metadata({
        bank: { ...bankBase, closingBalance: 300, openingBalance: 100, balanceVerified: true },
      }),
      rows: [{ description: "PIX RECEBIDO", amount: 200, type: "INCOME", date: "2026-12-10" }],
    });
    await syncEntitiesFromImport(userId, {
      documentType: "BANK_STATEMENT",
      accountId: primary.id,
      metadata: metadata({
        bank: { ...bankBase, closingBalance: -1500, overdraftLimit: 5000, balanceVerified: true },
      }),
      rows: [{ description: "PAGAMENTO", amount: 1500, type: "EXPENSE", date: "2026-12-05" }],
    });
    const all = await getDashboardData(userId);
    expect(all.selectedAccountId ?? null).toBeNull();
    expect(all.accountsConsolidated?.consolidated).toMatchObject({
      totalBalance: -1200,
      totalPositiveBalances: 300,
      totalOverdraftUsed: 1500,
      totalOverdraftLimit: 5000,
      totalOverdraftAvailable: 3500,
      hasCutoffDivergence: true,
    });
    const onlySecond = await getDashboardData(userId, { account: second!.id });
    expect(onlySecond.selectedAccountId).toBe(second!.id);
    expect(onlySecond.accountsConsolidated?.accounts).toHaveLength(1);
    expect(onlySecond.accountsConsolidated?.consolidated.totalBalance).toBe(300);
  });
});

describe("reconciliação cross-account (contas próprias)", () => {
  beforeEach(async () => {
    if (!isDemoMode()) return;
    await resetFinancialData(await demoUserId());
  });

  it("pareia PIX/TED entre contas distintas com valor exato e janela ±1 dia, sem ambiguidade", () => {
    const base = {
      type: "EXPENSE",
      accountId: "a1",
      paymentMethod: "PIX",
    };
    const pairs = findCrossAccountTransferPairs([
      { ...base, id: "out-1", amount: 500, occurredAt: "2026-12-10" },
      { ...base, id: "in-1", type: "INCOME", accountId: "a2", amount: 500, occurredAt: "2026-12-11" },
      // diferença de centavos não casa
      { ...base, id: "out-2", amount: 100, occurredAt: "2026-12-10" },
      { ...base, id: "in-2", type: "INCOME", accountId: "a2", amount: 100.01, occurredAt: "2026-12-10" },
      // mais de 1 dia não casa
      { ...base, id: "out-3", amount: 77, occurredAt: "2026-12-10" },
      { ...base, id: "in-3", type: "INCOME", accountId: "a2", amount: 77, occurredAt: "2026-12-12" },
      // mesma conta não casa
      { ...base, id: "out-4", amount: 55, occurredAt: "2026-12-10" },
      { ...base, id: "in-4", type: "INCOME", accountId: "a1", amount: 55, occurredAt: "2026-12-10" },
      // método não elegível (BOLETO) não casa
      { ...base, id: "out-5", paymentMethod: "BOLETO", amount: 66, occurredAt: "2026-12-10" },
      { ...base, id: "in-5", type: "INCOME", accountId: "a2", paymentMethod: "BOLETO", amount: 66, occurredAt: "2026-12-10" },
    ]);
    expect(pairs).toEqual([
      { outId: "out-1", inId: "in-1", accountOutId: "a1", accountInId: "a2", amount: 500 },
    ]);

    // Ambiguidade (dois candidatos) => não converte nenhuma ponta.
    const ambiguous = findCrossAccountTransferPairs([
      { ...base, id: "o", amount: 40, occurredAt: "2026-12-10" },
      { ...base, id: "i1", type: "INCOME", accountId: "a2", amount: 40, occurredAt: "2026-12-10" },
      { ...base, id: "i2", type: "INCOME", accountId: "a3", amount: 40, occurredAt: "2026-12-10" },
    ]);
    expect(ambiguous).toEqual([]);
  });

  it("converte ambas as pontas em TRANSFER com mesmo transferGroupId, badge e sem duplicar fluxo", async () => {
    if (!isDemoMode()) return;
    const userId = await demoUserId();
    const primary = (await getAccounts(userId))[0]!;
    const second = await resolveImportAccount(userId, {
      documentType: "BANK_STATEMENT",
      targetAccount: { mode: "NEW" },
    });
    const out = await createTransaction(userId, {
      type: "EXPENSE",
      description: "PIX ENVIADO CONTA PROPRIA",
      amount: 500,
      occurredAt: "2026-12-10T12:00:00.000Z",
      paymentMethod: "PIX",
      source: "CSV",
      accountId: primary.id,
    });
    const incoming = await createTransaction(userId, {
      type: "INCOME",
      description: "PIX RECEBIDO CONTA PROPRIA",
      amount: 500,
      occurredAt: "2026-12-11T12:00:00.000Z",
      paymentMethod: "PIX",
      source: "CSV",
      accountId: second!.id,
    });
    const unrelated = await createTransaction(userId, {
      type: "INCOME",
      description: "PIX RECEBIDO TERCEIRO",
      amount: 500,
      occurredAt: "2026-12-10T12:00:00.000Z",
      paymentMethod: "PIX",
      source: "CSV",
      accountId: second!.id,
    });
    // Ambíguo: duas entradas para uma saída => não deve converter nada.
    expect(await reconcileCrossAccountTransfers(userId)).toBe(0);
    await createTransaction(userId, {
      type: "INCOME",
      description: "PIX RECEBIDO CONTA PROPRIA 2",
      amount: 777,
      occurredAt: "2026-12-10T12:00:00.000Z",
      paymentMethod: "PIX",
      source: "CSV",
      accountId: second!.id,
    });
    // Remove o ruído ambíguo para testar o pareamento único.
    const state = await getDemoState();
    state.transactions = state.transactions.filter((tx) => tx.id !== unrelated.id);
    expect(await reconcileCrossAccountTransfers(userId)).toBe(1);

    const all = await getTransactions(userId, { limit: 500 });
    const outAfter = all.find((tx) => tx.id === out.id)!;
    const inAfter = all.find((tx) => tx.id === incoming.id)!;
    expect(outAfter).toMatchObject({
      type: "TRANSFER",
      scope: "PERSONAL",
      isReimbursable: false,
      reimbursementStatus: "NONE",
    });
    expect(inAfter).toMatchObject({
      type: "TRANSFER",
      scope: "PERSONAL",
      isReimbursable: false,
      reimbursementStatus: "NONE",
    });
    expect(outAfter.transferGroupId).toBeTruthy();
    expect(outAfter.transferGroupId).toBe(inAfter.transferGroupId);
    expect(
      reconciliationBadge({
        type: outAfter.type,
        description: outAfter.description,
        payslipId: outAfter.payslipId,
        statementId: outAfter.statementId,
        paymentMethod: outAfter.paymentMethod,
        transferGroupId: outAfter.transferGroupId,
        notes: outAfter.notes,
      }),
    ).toEqual({ kind: "cross-account", label: CROSS_ACCOUNT_RECONCILED_BADGE });
    // Idempotente: segunda execução não encontra novas pontas.
    expect(await reconcileCrossAccountTransfers(userId)).toBe(0);
    // O par conciliado não infla receitas/despesas (ambas as pontas são TRANSFER);
    // apenas a entrada avulsa não pareada (777) permanece como receita.
    const dashboard = await getDashboardData(userId, { month: "2026-12" });
    expect(dashboard.periodSummary.income).toBe(777);
    expect(dashboard.periodSummary.expenses).toBe(0);
  });
});

describe("LGPD — zero identidade bancária e metadados fechados", () => {
  it("metadata nova é fechada, sem bankCode/profileId/adapterId, e sanitiza legado em leitura", async () => {
    const legacy = {
      bank: {
        closingBalance: 100,
        balanceVerified: true,
        openingBalance: 50,
        bankCode: "104",
        profileId: "caixa",
        adapterId: "caixa-bank-statement",
      },
      scopeSummary: { personalCount: 1 },
    };
    expect(metadataHasLegacyBankIdentifiers(legacy)).toBe(true);
    const sanitized = sanitizeLegacyImportMetadata(legacy);
    expect(sanitized?.bank).toEqual({
      closingBalance: 100,
      balanceVerified: true,
      openingBalance: 50,
    });
    expect(metadataHasLegacyBankIdentifiers(sanitized)).toBe(false);
    expect(sanitizeLegacyImportMetadata(sanitized)).toEqual(sanitized); // idempotente

    const stored = buildStoredImportMetadata({
      metadata: legacy,
      scopeSummary: { personalCount: 1 },
      accountId: "acc-1",
    });
    expect(stored.bank).toEqual({
      closingBalance: 100,
      balanceVerified: true,
      openingBalance: 50,
      accountId: "acc-1",
    });
    expect(stored).not.toHaveProperty("accountMatchKey");

    const validStored = importMetadataSchema.safeParse({ bank: stored.bank });
    expect(validStored.success).toBe(true);
    // Registro novo com conta/parserLayer fechados.
    expect(
      importBatchSchema.safeParse({
        source: "PDF",
        documentType: "BANK_STATEMENT",
        targetAccount: { mode: "NEW" },
        accountMatchKey: "v1|perfil|1234",
        metadata: {
          bank: {
            closingBalance: 100,
            accountId: "acc-1",
            parserLayer: "SMART_PARSE",
            balanceVerified: false,
            openingBalance: 50,
          },
        },
        rows: [{ date: "2026-12-01", description: "PIX", amount: 10 }],
      }).success,
    ).toBe(true);
    // Campos antigos e extras seguem proibidos pelo .strict().
    for (const legacyBank of [
      { adapterId: "caixa-bank-statement" },
      { profileId: "caixa" },
      { bankCode: "104" },
    ]) {
      expect(
        importMetadataSchema.safeParse({ bank: legacyBank }).success,
        JSON.stringify(legacyBank),
      ).toBe(false);
    }
  });

  it("DTOs de contas/dashboard/exportação e CSV do demonstrativo não contêm identidade bancária", async () => {
    if (!isDemoMode()) return;
    const userId = await demoUserId();
    await syncEntitiesFromImport(userId, {
      documentType: "BANK_STATEMENT",
      accountId: (await getAccounts(userId))[0]!.id,
      metadata: metadata({
        bank: { ...bankBase, closingBalance: -1500, overdraftLimit: 5000, balanceVerified: true, openingBalance: 0 },
      }),
      rows: [{ description: "PAGAMENTO", amount: 1500, type: "EXPENSE", date: "2026-12-05" }],
    });
    const overview = await getPublicAccountsOverview(userId);
    const dashboard = await getDashboardData(userId);
    const exported = await exportUserData(userId);
    const report: AccountsConsolidatedReport =
      dashboard.accountsConsolidated ??
      buildAccountsConsolidatedReport(await getAccounts(userId));
    const csv = buildConsolidatedAccountsCsv(report, { locale: "pt-BR" });

    const forbiddenKeys = [
      "bankCode",
      "profileId",
      "adapterId",
      "bankName",
      "accountFingerprintHash",
      "fingerprintKeyVersion",
      "consolidatedKeys",
    ];
    const serialized = JSON.stringify({ overview, dashboard, exported, csv });
    for (const token of [
      "itau-bank-statement",
      "caixa-bank-statement",
      "profile-nubank",
      "profile-banco-do-brasil",
      "Nubank",
      "Itaú",
      "Itaú Uniclass",
      "CAIXA —",
      "\"104\"",
      "\"341\"",
      "\"260\"",
      "\"001\"",
    ]) {
      expect(serialized, token).not.toContain(token);
    }
    for (const key of forbiddenKeys) {
      expect(serialized, key).not.toContain(`"${key}"`);
    }
    expect(csv).toContain("Conta 01");
    expect(csv).toContain("TOTAL CONSOLIDADO");
    expect(csv).toContain("Verificado");
    expect(csv).not.toMatch(/Nubank|Itaú|CAIXA|bankCode|profileId|adapterId/i);
    // CWE-1236: célula textual iniciada por fórmula é prefixada com apóstrofo.
    const maliciousReport = buildAccountsConsolidatedReport([
      account({ id: "a1", displayAlias: "=HYPERLINK(\"http://evil\")", balance: 10 }),
    ]);
    const maliciousCsv = buildConsolidatedAccountsCsv(maliciousReport);
    expect(maliciousCsv).toContain("'=HYPERLINK(\"\"http://evil\"\")");
    expect(maliciousCsv).not.toContain(";=HYPERLINK");
  });

  it("getLatestImportSummary redige metadados legados persistidos no modo demo", async () => {
    if (!isDemoMode()) return;
    const userId = await demoUserId();
    const state = await getDemoState();
    state.importBatches.unshift({
      id: "batch-legacy-test",
      userId,
      rows: 1,
      source: "PDF",
      documentType: "BANK_STATEMENT",
      metadata: {
        bank: {
          closingBalance: 10,
          bankCode: "341",
          profileId: "itau",
          adapterId: "itau-bank-statement",
          balanceVerified: true,
          openingBalance: 5,
        },
      },
      createdAt: new Date().toISOString(),
    });
    const summary = await getLatestImportSummary(userId);
    expect(summary?.metadata.bank).toEqual({
      closingBalance: 10,
      balanceVerified: true,
      openingBalance: 5,
    });
    expect(JSON.stringify(summary)).not.toMatch(/bankCode|profileId|adapterId|itau/);
  });
});
