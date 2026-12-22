import { beforeEach, describe, expect, it, vi } from "vitest";

const h = vi.hoisted(() => ({
  user: { id: "user-demo" } as { id: string } | null,
  revalidate: vi.fn(),
}));

vi.mock("@/lib/api", () => ({
  guardRequest: async (request: Request) => {
    const method = request.method.toUpperCase();
    if (["GET", "HEAD", "OPTIONS"].includes(method)) return null;
    if (!request.headers.get("origin")) {
      return Response.json(
        { ok: false, error: "Origem da requisição não permitida.", code: "CSRF_BLOCKED" },
        { status: 403 },
      );
    }
    const site = request.headers.get("sec-fetch-site");
    if (site && site !== "same-origin" && site !== "none") {
      return Response.json(
        {
          ok: false,
          error: "Requisição bloqueada pela política de origem (Sec-Fetch-Site).",
          code: "CSRF_REJECTED",
        },
        { status: 403 },
      );
    }
    return null;
  },
  requireApiUser: async () => {
    if (!h.user) {
      return {
        response: Response.json(
          { ok: false, error: "Não autenticado.", code: "UNAUTHENTICATED" },
          { status: 401 },
        ),
      };
    }
    return { user: h.user };
  },
  json: (data: unknown, init?: ResponseInit) => Response.json(data, init),
  apiError: (
    message: string,
    status = 400,
    code?: string,
    extra?: Record<string, unknown>,
    headers?: Record<string, string>,
  ) =>
    Response.json(
      { ok: false, error: message, code, ...(extra ?? {}) },
      { status, ...(headers ? { headers } : {}) },
    ),
  readJson: async (request: Request) => {
    try {
      return await request.json();
    } catch {
      return null;
    }
  },
  readJsonLimited: async (request: Request, maxBytes = 1_000_000) => {
    try {
      const text = await request.text();
      if (new TextEncoder().encode(text).length > maxBytes) {
        return {
          ok: false as const,
          status: 413 as const,
          code: "PAYLOAD_TOO_LARGE" as const,
          message: "Payload excede o limite permitido.",
        };
      }
      return { ok: true as const, data: JSON.parse(text) };
    } catch {
      return {
        ok: false as const,
        status: 400 as const,
        code: "INVALID_BODY" as const,
        message: "Corpo da requisição inválido.",
      };
    }
  },
  rateLimitError: (
    result: { retryAfterSeconds: number },
    message: string,
    code = "RATE_LIMITED",
    extra?: Record<string, unknown>,
  ) =>
    Response.json(
      { ok: false, error: message, code, ...(extra ?? {}) },
      {
        status: 429,
        headers: { "Retry-After": String(Math.max(1, result.retryAfterSeconds)) },
      },
    ),
  clientIpHash: () => "test-ip-hash",
}));

vi.mock("@/lib/revalidate", () => ({
  revalidateFinancialPaths: h.revalidate,
}));

import { PATCH as patchTransactionRoute } from "@/app/api/transactions/[id]/route";
import { getDemoState, resetDemoState } from "@/lib/demo-store";
import {
  CROSS_ACCOUNT_TRANSFER_NOTE,
  findCrossAccountTransferPairs,
} from "@/lib/import/reconcile";
import {
  SALARY_RECONCILED_NOTE,
  transactionTypeLinkKinds,
} from "@/lib/reconciliation-display";
import {
  categoryKindForTransactionType,
  isCategoryKindCompatible,
  isTypeFlowChange,
  oppositeTypeAfterUnlink,
} from "@/lib/finance/type-change";
import {
  buildImportDiffPreview,
  createTransaction,
  getAccounts,
  getCategories,
  getDashboardData,
  getMonthlySnapshots,
  getRefundPocket,
  getTransactionById,
  getTransactions,
  importPayslip,
  reconcileCrossAccountTransfers,
  reconcileExistingUserDuplicates,
  reconcilePayslipBankTransactions,
  replaceImportedTransaction,
  resetFinancialData,
  resolveImportAccount,
  setRefundPocket,
} from "@/lib/repository";
import type {
  Category,
  ImportSource,
  PaymentMethod,
  ReimbursementStatus,
  Transaction,
  TransactionScope,
  TransactionType,
} from "@/lib/types";

const ORIGIN = "http://localhost:3000";

async function demoUserId() {
  return (await getDemoState()).users[0]!.id;
}

async function resetAll() {
  resetDemoState();
  h.user = { id: "user-demo" };
  h.revalidate.mockReset();
  const state = await getDemoState();
  await resetFinancialData(state.users[0]!.id);
  await setRefundPocket(state.users[0]!.id, 0);
}

type SeedInput = {
  type?: TransactionType;
  description?: string;
  merchant?: string | null;
  amount?: number;
  occurredAt?: string;
  categoryId?: string | null;
  scope?: TransactionScope;
  isReimbursable?: boolean;
  reimbursementStatus?: ReimbursementStatus;
  paymentMethod?: PaymentMethod | null;
  source?: ImportSource;
  accountId?: string | null;
};

async function seedTx(overrides: SeedInput = {}): Promise<Transaction> {
  const userId = await demoUserId();
  return createTransaction(userId, {
    type: "EXPENSE",
    description: "LANCAMENTO SINTETICO",
    amount: 100,
    occurredAt: "2026-12-07T12:00:00.000Z",
    paymentMethod: "PIX",
    source: "CSV",
    ...overrides,
  });
}

async function patchTx(
  id: string,
  body: unknown,
  options?: { origin?: string | null; site?: string },
) {
  const headers: Record<string, string> = { "content-type": "application/json" };
  const origin = options && "origin" in options ? options.origin : ORIGIN;
  if (origin) headers.origin = origin;
  if (options?.site) headers["sec-fetch-site"] = options.site;
  return patchTransactionRoute(
    new Request(`${ORIGIN}/api/transactions/${id}`, {
      method: "PATCH",
      headers,
      body: JSON.stringify(body),
    }),
    { params: Promise.resolve({ id }) },
  );
}

async function patchOk(id: string, body: unknown) {
  const response = await patchTx(id, body);
  expect(response.status).toBe(200);
  return (await response.json()) as Record<string, any>;
}

async function categoryMap(): Promise<Record<string, Category>> {
  const categories = await getCategories(await demoUserId());
  return Object.fromEntries(categories.map((category) => [category.slug, category]));
}

// ---------------------------------------------------------------------------
// 1. Reconciliação cross-account e o caso 07/12/2026 (R$ 2.000,00 PIX)
// ---------------------------------------------------------------------------

describe("caso 07/12/2026 — PIX R$ 2.000,00 entrada + saída", () => {
  beforeEach(resetAll);

  it("helpers puros: nunca casa mesma conta, conta ausente/vazia ou override manual", () => {
    const base = {
      type: "EXPENSE",
      paymentMethod: "PIX",
      occurredAt: "2026-12-07",
      amount: 2000,
      transferGroupId: null as string | null,
    };
    // Mesma conta (mesmo extrato): nunca casa, mesmo com valor/data idênticos.
    expect(
      findCrossAccountTransferPairs([
        { ...base, id: "out-same", accountId: "acc-1" },
        { ...base, id: "in-same", type: "INCOME", accountId: "acc-1" },
      ]),
    ).toEqual([]);
    // Conta ausente ou vazia: sem comprovação de contas distintas, não casa.
    expect(
      findCrossAccountTransferPairs([
        { ...base, id: "out-null", accountId: null },
        { ...base, id: "in-null", type: "INCOME", accountId: "acc-2" },
        { ...base, id: "out-blank", accountId: "   " },
        { ...base, id: "in-blank", type: "INCOME", accountId: "acc-3" },
      ]),
    ).toEqual([]);
    // Override manual do tipo é respeitado.
    expect(
      findCrossAccountTransferPairs([
        { ...base, id: "out-override", accountId: "acc-1", manualTypeOverride: true },
        { ...base, id: "in-ok", type: "INCOME", accountId: "acc-2" },
      ]),
    ).toEqual([]);
    // Contas distintas + mesmo valor + ±1 dia: continua conciliando.
    expect(
      findCrossAccountTransferPairs([
        { ...base, id: "out-ok", accountId: "acc-1" },
        {
          ...base,
          id: "in-ok",
          type: "INCOME",
          accountId: "acc-2",
          occurredAt: "2026-12-08",
        },
      ]),
    ).toEqual([
      {
        outId: "out-ok",
        inId: "in-ok",
        accountOutId: "acc-1",
        accountInId: "acc-2",
        amount: 2000,
      },
    ]);
    // 2 dias de diferença: fora da janela de ±1 dia.
    expect(
      findCrossAccountTransferPairs([
        { ...base, id: "out-far", accountId: "acc-1" },
        {
          ...base,
          id: "in-far",
          type: "INCOME",
          accountId: "acc-2",
          occurredAt: "2026-12-09",
        },
      ]),
    ).toEqual([]);
  });

  it("mesma conta: entrada e saída PIX de R$ 2.000,00 em 07/12/2026 NÃO viram TRANSFER", async () => {
    const userId = await demoUserId();
    const account = (await getAccounts(userId))[0]!;
    const incoming = await seedTx({
      type: "INCOME",
      description: "PIX RECEBIDO [PESSOA REMOVIDA]",
      amount: 2000,
      occurredAt: "2026-12-07T12:00:00.000Z",
      paymentMethod: "PIX",
      accountId: account.id,
    });
    const outgoing = await seedTx({
      type: "EXPENSE",
      description: "PIX ENVIADO [PESSOA REMOVIDA]",
      amount: 2000,
      occurredAt: "2026-12-07T12:00:00.000Z",
      paymentMethod: "PIX",
      accountId: account.id,
    });

    expect(await reconcileExistingUserDuplicates(userId)).toBe(0);
    expect(await reconcileCrossAccountTransfers(userId)).toBe(0);
    expect(await reconcilePayslipBankTransactions(userId)).toBe(0);

    const after = await getTransactions(userId, { limit: 50 });
    const incAfter = after.find((tx) => tx.id === incoming.id)!;
    const outAfter = after.find((tx) => tx.id === outgoing.id)!;
    expect(incAfter).toMatchObject({
      type: "INCOME",
      transferGroupId: null,
      manualTypeOverride: false,
    });
    expect(outAfter).toMatchObject({
      type: "EXPENSE",
      transferGroupId: null,
      manualTypeOverride: false,
    });
    const dashboard = await getDashboardData(userId, { month: "2026-12" });
    expect(dashboard.periodSummary.income).toBe(2000);
    expect(dashboard.periodSummary.expenses).toBe(2000);
  });

  it("contas distintas: par PIX R$ 2.000,00 concilia, desvincular altera tipo/ponta oposta sem órfãos e override protege", async () => {
    const userId = await demoUserId();
    const primary = (await getAccounts(userId))[0]!;
    const second = await resolveImportAccount(userId, {
      documentType: "BANK_STATEMENT",
      targetAccount: { mode: "NEW" },
    });
    const cats = await categoryMap();

    const incoming = await seedTx({
      type: "INCOME",
      description: "PIX RECEBIDO [PESSOA REMOVIDA]",
      amount: 2000,
      occurredAt: "2026-12-07T12:00:00.000Z",
      paymentMethod: "PIX",
      accountId: primary.id,
    });
    const outgoing = await seedTx({
      type: "EXPENSE",
      description: "PIX ENVIADO [PESSOA REMOVIDA]",
      amount: 2000,
      occurredAt: "2026-12-07T12:00:00.000Z",
      paymentMethod: "PIX",
      accountId: second!.id,
    });

    expect(await reconcileCrossAccountTransfers(userId)).toBe(1);
    let after = await getTransactions(userId, { limit: 50 });
    const inTransfer = after.find((tx) => tx.id === incoming.id)!;
    const outTransfer = after.find((tx) => tx.id === outgoing.id)!;
    expect(inTransfer.type).toBe("TRANSFER");
    expect(outTransfer.type).toBe("TRANSFER");
    expect(inTransfer.transferGroupId).toBeTruthy();
    expect(outTransfer.transferGroupId).toBe(inTransfer.transferGroupId);
    expect(inTransfer.notes).toBe(CROSS_ACCOUNT_TRANSFER_NOTE);
    expect(outTransfer.manualTypeOverride).toBe(false);
    const neutralDashboard = await getDashboardData(userId, { month: "2026-12" });
    expect(neutralDashboard.periodSummary.income).toBe(0);
    expect(neutralDashboard.periodSummary.expenses).toBe(0);

    // Sem confirmação explícita: 409 com contexto de desvinculação, nada muda.
    const blocked = await patchTx(incoming.id, { type: "INCOME" });
    expect(blocked.status).toBe(409);
    const blockedBody = (await blocked.json()) as Record<string, any>;
    expect(blockedBody.code).toBe("CONFIRM_UNLINK_REQUIRED");
    expect(blockedBody.unlinkContext).toMatchObject({
      kinds: ["cross-account"],
      hasOppositeLeg: true,
      oppositeCount: 1,
      oppositeTransactionId: outgoing.id,
      transferGroupId: inTransfer.transferGroupId,
    });
    expect((await getTransactionById(userId, incoming.id))?.type).toBe("TRANSFER");

    // Confirmação explícita: desvincula a ponta editada e restaura a oposta
    // com o tipo oposto coerente (INCOME → ponta oposta EXPENSE), sem órfãos.
    const unlinked = await patchOk(incoming.id, { type: "INCOME", confirmUnlink: true });
    expect(unlinked.transaction).toMatchObject({
      type: "INCOME",
      transferGroupId: null,
      statementId: null,
      payslipId: null,
      manualTypeOverride: true,
      scope: "PERSONAL",
      isReimbursable: false,
      reimbursementStatus: "NONE",
    });
    expect(unlinked.transaction.category).toMatchObject({
      slug: "outras-receitas",
      kind: "INCOME",
    });
    expect(unlinked).toMatchObject({
      categoryAutoMapped: true,
      typeChanged: true,
      manualTypeOverride: true,
      unlinkedKinds: ["cross-account"],
      unlinkedOppositeTransactionId: outgoing.id,
    });
    expect(unlinked.transaction.notes).toBeNull();

    after = await getTransactions(userId, { limit: 50 });
    const opposite = after.find((tx) => tx.id === outgoing.id)!;
    expect(opposite).toMatchObject({
      type: "EXPENSE",
      transferGroupId: null,
      scope: "PERSONAL",
      isReimbursable: false,
      reimbursementStatus: "NONE",
      category: { slug: "outros", kind: "EXPENSE" },
    });
    expect(opposite.notes).toBeNull();
    expect(
      after.filter((tx) => tx.transferGroupId && tx.transferGroupId === inTransfer.transferGroupId),
    ).toHaveLength(0);

    // Impacto contábil: agora há receita e despesa reais no mês.
    const realDashboard = await getDashboardData(userId, { month: "2026-12" });
    expect(realDashboard.periodSummary.income).toBe(2000);
    expect(realDashboard.periodSummary.expenses).toBe(2000);
    expect(h.revalidate).toHaveBeenCalled();

    // Reexecução automática respeita o override manual (não reverte).
    expect(await reconcileCrossAccountTransfers(userId)).toBe(0);
    after = await getTransactions(userId, { limit: 50 });
    expect(after.find((tx) => tx.id === incoming.id)?.type).toBe("INCOME");
    expect(after.find((tx) => tx.id === outgoing.id)?.type).toBe("EXPENSE");

    // Reconciliar explicitamente (force) pode reconverter e limpa o override.
    expect(await reconcileCrossAccountTransfers(userId, { respectManualOverride: false })).toBe(1);
    after = await getTransactions(userId, { limit: 50 });
    expect(after.find((tx) => tx.id === incoming.id)).toMatchObject({
      type: "TRANSFER",
      manualTypeOverride: false,
    });
    expect(after.find((tx) => tx.id === outgoing.id)).toMatchObject({
      type: "TRANSFER",
      manualTypeOverride: false,
    });
    const refired = after.find((tx) => tx.id === incoming.id)!;
    const refiredOpp = after.find((tx) => tx.id === outgoing.id)!;
    expect(refired.transferGroupId).toBeTruthy();
    expect(refired.transferGroupId).toBe(refiredOpp.transferGroupId);
    // Categoria aplicada na edição anterior é preservada (não é recriada).
    expect(refired.categoryId).toBe(cats["outras-receitas"]!.id);
  });
});

// ---------------------------------------------------------------------------
// 2. Reconciliações de fatura e holerite: vínculo, desvinculação e override
// ---------------------------------------------------------------------------

describe("conciliações de fatura e holerite — proteção e override manual", () => {
  beforeEach(resetAll);

  it("fatura: conversão automática vira TRANSFER, desvincular restaura EXPENSE e override bloqueia reversão", async () => {
    const userId = await demoUserId();
    const state = await getDemoState();
    state.creditCardStatements.push({
      id: "stmt-test-1",
      referenceMonth: "2026-12",
      openingDate: "2026-11-10T12:00:00.000Z",
      closingDate: "2026-12-10T12:00:00.000Z",
      nextClosingDate: null,
      dueDate: "2026-12-17T12:00:00.000Z",
      totalInvoiceAmount: 1000,
      totalPurchasesAmount: 1000,
      chargesAmount: 0,
      creditLimitTotal: 5000,
      creditLimitUsed: 1000,
      creditLimitAvailable: 4000,
      futureInstallmentsTotal: 0,
    } as any);

    const payment = await seedTx({
      type: "EXPENSE",
      description: "PAGAMENTO FATURA CARTAO SINTETICO",
      amount: 1000,
      occurredAt: "2026-12-15T12:00:00.000Z",
      paymentMethod: "PIX",
    });
    expect(await reconcileExistingUserDuplicates(userId)).toBe(1);
    let current = (await getTransactionById(userId, payment.id))!;
    expect(current).toMatchObject({
      type: "TRANSFER",
      statementId: "stmt-test-1",
      scope: "PERSONAL",
      isReimbursable: false,
      reimbursementStatus: "NONE",
      manualTypeOverride: false,
    });
    expect(transactionTypeLinkKinds(current)).toEqual(["card"]);

    const blocked = await patchTx(payment.id, { type: "EXPENSE" });
    expect(blocked.status).toBe(409);
    const blockedBody = (await blocked.json()) as Record<string, any>;
    expect(blockedBody.code).toBe("CONFIRM_UNLINK_REQUIRED");
    expect(blockedBody.unlinkContext).toMatchObject({
      kinds: ["card"],
      statementId: "stmt-test-1",
      hasOppositeLeg: false,
    });
    expect((await getTransactionById(userId, payment.id))?.type).toBe("TRANSFER");

    const unlinked = await patchOk(payment.id, { type: "EXPENSE", confirmUnlink: true });
    expect(unlinked.transaction).toMatchObject({
      type: "EXPENSE",
      statementId: null,
      manualTypeOverride: true,
    });
    expect(unlinked.transaction.category).toMatchObject({ slug: "outros" });
    expect(unlinked).toMatchObject({
      categoryAutoMapped: true,
      unlinkedKinds: ["card"],
    });

    // Auto-reconciliação após importação respeita o override (não volta a TRANSFER).
    expect(await reconcileExistingUserDuplicates(userId)).toBe(0);
    current = (await getTransactionById(userId, payment.id))!;
    expect(current.type).toBe("EXPENSE");
    expect(current.statementId).toBeNull();

    // Reconciliação explícita do usuário pode reconverter.
    expect(await reconcileExistingUserDuplicates(userId, { respectManualOverride: false })).toBe(1);
    current = (await getTransactionById(userId, payment.id))!;
    expect(current).toMatchObject({
      type: "TRANSFER",
      statementId: "stmt-test-1",
      manualTypeOverride: false,
    });
  });

  it("ação 'Conciliar como pagamento de fatura' (PATCH { type: 'TRANSFER' }) continua funcionando e vincula a fatura", async () => {
    const state = await getDemoState();
    state.creditCardStatements.push({
      id: "stmt-test-2",
      referenceMonth: "2026-12",
      openingDate: "2026-11-10T12:00:00.000Z",
      closingDate: "2026-12-10T12:00:00.000Z",
      nextClosingDate: null,
      dueDate: "2026-12-17T12:00:00.000Z",
      totalInvoiceAmount: 600,
      totalPurchasesAmount: 600,
      chargesAmount: 0,
      creditLimitTotal: 2000,
      creditLimitUsed: 600,
      creditLimitAvailable: 1400,
      futureInstallmentsTotal: 0,
    } as any);

    const boleto = await seedTx({
      type: "EXPENSE",
      description: "BOLETO SINTETICO SEM PADRAO",
      amount: 600,
      occurredAt: "2026-12-15T12:00:00.000Z",
      paymentMethod: "BOLETO",
    });
    const result = await patchOk(boleto.id, { type: "TRANSFER" });
    expect(result.transaction).toMatchObject({
      type: "TRANSFER",
      statementId: "stmt-test-2",
      scope: "PERSONAL",
      isReimbursable: false,
      reimbursementStatus: "NONE",
      manualTypeOverride: true,
    });
    expect(result).toMatchObject({ typeChanged: true, manualTypeOverride: true });
  });

  it("holerite: crédito PIX salarial vira TRANSFER, desvincular sem confirmação dá 409 e após confirmar não é revertido", async () => {
    const userId = await demoUserId();
    await importPayslip(userId, {
      source: "PDF",
      metadata: {
        baseSalary: 2000,
        advance: null,
        inss: null,
        irrf: null,
        payrollLoans: null,
        netRealIncome: 2000,
        referenceMonth: "2026-12",
        referenceLabel: "12/2026",
        payDate: "2026-12-07",
        kind: "MONTHLY",
        isProvisional: false,
        grossTotal: 2000,
        deductionsTotal: 0,
        netTotal: 2000,
        items: [
          {
            code: "0010",
            description: "Salario Base",
            amount: 2000,
            quantity: null,
            kind: "EARNING",
          },
        ],
        loans: [],
      },
    });

    const credit = await seedTx({
      type: "INCOME",
      description: "PIX RECEBIDO [PESSOA REMOVIDA]",
      amount: 2000,
      occurredAt: "2026-12-07T12:00:00.000Z",
      paymentMethod: "PIX",
    });
    expect(await reconcilePayslipBankTransactions(userId)).toBe(1);
    let current = (await getTransactionById(userId, credit.id))!;
    expect(current.type).toBe("TRANSFER");
    expect(current.notes).toBe(SALARY_RECONCILED_NOTE);
    expect(current.manualTypeOverride).toBe(false);
    expect(transactionTypeLinkKinds(current)).toEqual(["salary"]);

    const blocked = await patchTx(credit.id, { type: "INCOME" });
    expect(blocked.status).toBe(409);
    const blockedBody = (await blocked.json()) as Record<string, any>;
    expect(blockedBody.code).toBe("CONFIRM_UNLINK_REQUIRED");
    expect(blockedBody.unlinkContext).toMatchObject({ kinds: ["salary"], hasOppositeLeg: false });

    const unlinked = await patchOk(credit.id, { type: "INCOME", confirmUnlink: true });
    expect(unlinked.transaction).toMatchObject({
      type: "INCOME",
      notes: null,
      manualTypeOverride: true,
      categoryId: expect.any(String),
    });
    expect(unlinked.transaction.category).toMatchObject({
      slug: "outras-receitas",
      kind: "INCOME",
    });
    expect(unlinked.categoryAutoMapped).toBe(true);
    expect(unlinked.unlinkedKinds).toEqual(["salary"]);

    // Auto-reconciliação (próxima importação) não reverte.
    expect(await reconcilePayslipBankTransactions(userId)).toBe(0);
    current = (await getTransactionById(userId, credit.id))!;
    expect(current.type).toBe("INCOME");
    expect(current.manualTypeOverride).toBe(true);

    // Reconciliação explícita (force) pode reconverter.
    expect(await reconcilePayslipBankTransactions(userId, { respectManualOverride: false })).toBe(
      1,
    );
    current = (await getTransactionById(userId, credit.id))!;
    expect(current).toMatchObject({
      type: "TRANSFER",
      manualTypeOverride: false,
      notes: SALARY_RECONCILED_NOTE,
    });
  });
});

// ---------------------------------------------------------------------------
// 3. Transições bidirecionais de tipo, categoria, escopo e snapshots
// ---------------------------------------------------------------------------

describe("PATCH /api/transactions/[id] — transições de tipo e isolamento contábil", () => {
  beforeEach(resetAll);

  it("EXPENSE → INCOME → EXPENSE remapeia Category.kind para as fallbacks, zera pendência e recalcula snapshots", async () => {
    const userId = await demoUserId();
    const cats = await categoryMap();
    const tx = await seedTx({
      type: "EXPENSE",
      description: "SUPERMERCADO SINTETICO",
      amount: 150,
      occurredAt: "2026-12-07T12:00:00.000Z",
      categoryId: cats["alimentacao"]!.id,
      scope: "PERSONAL",
    });

    const toIncome = await patchOk(tx.id, { type: "INCOME" });
    expect(toIncome.transaction).toMatchObject({
      type: "INCOME",
      categoryId: cats["outras-receitas"]!.id,
      scope: "PERSONAL",
      isReimbursable: false,
      reimbursementStatus: "NONE",
      manualTypeOverride: true,
    });
    expect(toIncome.transaction.category).toMatchObject({
      slug: "outras-receitas",
      kind: "INCOME",
    });
    expect(toIncome).toMatchObject({
      categoryAutoMapped: true,
      appliedCategoryId: cats["outras-receitas"]!.id,
      typeChanged: true,
      manualTypeOverride: true,
    });
    expect(h.revalidate).toHaveBeenCalled();

    // Snapshot mensal e dashboard refletem a nova classificação.
    let dashboard = await getDashboardData(userId, { month: "2026-12" });
    expect(dashboard.periodSummary.income).toBe(150);
    expect(dashboard.periodSummary.expenses).toBe(0);
    let snapshots = await getMonthlySnapshots(userId, 24);
    expect(snapshots.find((snapshot) => snapshot.month === "2026-12")).toMatchObject({
      income: 150,
      expenses: 0,
    });

    // Volta para EXPENSE: fallback Outros.
    const toExpense = await patchOk(tx.id, { type: "EXPENSE" });
    expect(toExpense.transaction).toMatchObject({
      type: "EXPENSE",
      categoryId: cats["outros"]!.id,
      scope: "PERSONAL",
      isReimbursable: false,
      reimbursementStatus: "NONE",
      manualTypeOverride: true,
    });
    expect(toExpense.transaction.category).toMatchObject({ slug: "outros", kind: "EXPENSE" });
    expect(toExpense.categoryAutoMapped).toBe(true);

    dashboard = await getDashboardData(userId, { month: "2026-12" });
    expect(dashboard.periodSummary.income).toBe(0);
    expect(dashboard.periodSummary.expenses).toBe(150);
    snapshots = await getMonthlySnapshots(userId, 24);
    expect(snapshots.find((snapshot) => snapshot.month === "2026-12")).toMatchObject({
      income: 0,
      expenses: 150,
    });

    // Auditoria apenas agregada (sem descrição/valores/PII).
    const state = await getDemoState();
    const audit = state.auditLogs.find((log) => log.action === "transaction.update")!;
    expect(audit.metadata).toMatchObject({
      id: tx.id,
      appliedType: "EXPENSE",
      typeChanged: true,
      categoryAutoMapped: true,
      manualTypeOverride: true,
    });
    const serializedAudit = JSON.stringify(audit.metadata);
    expect(serializedAudit).not.toContain("SUPERMERCADO SINTETICO");
    expect(serializedAudit).not.toContain("150");
    expect(serializedAudit).not.toContain(userId);
  });

  it("INCOME PROFISSIONAL → EXPENSE PROFISSIONAL assume PENDING; saída → REFUND → EXPENSE → TRANSFER → EXPENSE", async () => {
    const userId = await demoUserId();
    const cats = await categoryMap();
    const tx = await seedTx({
      type: "INCOME",
      description: "RECEBIMENTO CORPORATIVO SINTETICO",
      amount: 900,
      occurredAt: "2026-12-07T12:00:00.000Z",
      categoryId: cats["salario"]!.id,
      scope: "PROFESSIONAL",
    });
    // INCOME nunca tem pendência de reembolso.
    let current = (await getTransactionById(userId, tx.id))!;
    expect(current).toMatchObject({
      type: "INCOME",
      scope: "PROFESSIONAL",
      isReimbursable: false,
      reimbursementStatus: "NONE",
    });

    const toExpense = await patchOk(tx.id, { type: "EXPENSE", scope: "PROFESSIONAL" });
    expect(toExpense.transaction).toMatchObject({
      type: "EXPENSE",
      categoryId: cats["outros"]!.id,
      scope: "PROFESSIONAL",
      isReimbursable: true,
      reimbursementStatus: "PENDING",
    });
    expect(toExpense.categoryAutoMapped).toBe(true);

    // EXPENSE → REFUND (mesmo fluxo): preserva categoria compatível e zera pendência.
    const toRefund = await patchOk(tx.id, { type: "REFUND" });
    expect(toRefund.transaction).toMatchObject({
      type: "REFUND",
      categoryId: cats["outros"]!.id,
      scope: "PROFESSIONAL",
      isReimbursable: false,
      reimbursementStatus: "NONE",
    });
    expect(toRefund.categoryAutoMapped).toBe(false);

    // REFUND → EXPENSE (mesmo fluxo): volta a ser despesa profissional pendente.
    const backToExpense = await patchOk(tx.id, { type: "EXPENSE" });
    expect(backToExpense.transaction).toMatchObject({
      type: "EXPENSE",
      categoryId: cats["outros"]!.id,
      scope: "PROFESSIONAL",
      isReimbursable: true,
      reimbursementStatus: "PENDING",
    });

    // EXPENSE → TRANSFER: escopo neutro/N/A.
    const toTransfer = await patchOk(tx.id, { type: "TRANSFER" });
    expect(toTransfer.transaction).toMatchObject({
      type: "TRANSFER",
      scope: "PERSONAL",
      isReimbursable: false,
      reimbursementStatus: "NONE",
    });

    // TRANSFER → EXPENSE: categoria Outros (já compatível) preservada, sem pendência pessoal.
    const fromTransfer = await patchOk(tx.id, { type: "EXPENSE" });
    expect(fromTransfer.transaction).toMatchObject({
      type: "EXPENSE",
      categoryId: cats["outros"]!.id,
      scope: "PERSONAL",
      isReimbursable: false,
      reimbursementStatus: "NONE",
      manualTypeOverride: true,
    });

    // Override permanece após edição comum (sem mudança de tipo).
    const plainEdit = await patchOk(tx.id, { description: "DESCRICAO AJUSTADA SINTETICA" });
    expect(plainEdit.transaction.manualTypeOverride).toBe(true);
    current = (await getTransactionById(userId, tx.id))!;
    expect(current).toMatchObject({
      type: "EXPENSE",
      description: "DESCRICAO AJUSTADA SINTETICA",
      manualTypeOverride: true,
    });

    // Categoria explícita incompatível → 422 CATEGORY_KIND_MISMATCH sem mutação.
    const mismatch = await patchTx(tx.id, { type: "INCOME", categoryId: cats["outros"]!.id });
    expect(mismatch.status).toBe(422);
    const mismatchBody = (await mismatch.json()) as Record<string, any>;
    expect(mismatchBody.code).toBe("CATEGORY_KIND_MISMATCH");
    current = (await getTransactionById(userId, tx.id))!;
    expect(current.type).toBe("EXPENSE");

    // Categoria explícita compatível é aceita sem remapeamento.
    const compatible = await patchOk(tx.id, {
      type: "INCOME",
      categoryId: cats["salario"]!.id,
    });
    expect(compatible.transaction).toMatchObject({
      type: "INCOME",
      categoryId: cats["salario"]!.id,
    });
    expect(compatible.categoryAutoMapped).toBe(false);

    // Limpar categoria sem troca de fluxo continua permitido.
    const cleared = await patchOk(tx.id, { categoryId: null });
    expect(cleared.transaction.categoryId).toBeNull();
    expect(cleared.categoryAutoMapped).toBe(false);
  });

  it("proteções de contrato: 403 CSRF, 401 sem sessão, 404 inexistente, 422 extras/tipo inválido", async () => {
    const userId = await demoUserId();
    const tx = await seedTx({ type: "EXPENSE" });

    const noOrigin = await patchTx(tx.id, { type: "INCOME" }, { origin: null });
    expect(noOrigin.status).toBe(403);
    expect(((await noOrigin.json()) as Record<string, any>).code).toBe("CSRF_BLOCKED");

    const crossSite = await patchTx(tx.id, { type: "INCOME" }, { site: "cross-site" });
    expect(crossSite.status).toBe(403);
    expect(((await crossSite.json()) as Record<string, any>).code).toBe("CSRF_REJECTED");

    h.user = null;
    const unauth = await patchTx(tx.id, { type: "INCOME" });
    expect(unauth.status).toBe(401);
    expect(((await unauth.json()) as Record<string, any>).code).toBe("UNAUTHENTICATED");
    h.user = { id: userId };

    const missing = await patchTx("txn-inexistente", { type: "INCOME" });
    expect(missing.status).toBe(404);
    expect(((await missing.json()) as Record<string, any>).code).toBe("NOT_FOUND");

    const extra = await patchTx(tx.id, { type: "INCOME", extraField: true });
    expect(extra.status).toBe(422);
    expect(((await extra.json()) as Record<string, any>).code).toBe("VALIDATION_ERROR");

    const invalidType = await patchTx(tx.id, { type: "BONUS" });
    expect(invalidType.status).toBe(422);

    const invalidCategory = await patchTx(tx.id, {
      type: "INCOME",
      categoryId: "cat-inexistente",
    });
    expect(invalidCategory.status).toBe(422);
    expect(((await invalidCategory.json()) as Record<string, any>).code).toBe("INVALID_CATEGORY");

    const unchanged = (await getTransactionById(userId, tx.id))!;
    expect(unchanged).toMatchObject({ type: "EXPENSE", manualTypeOverride: false });
  });

  it("helpers de tipo/flow/categoria são puros e coerentes", () => {
    expect(categoryKindForTransactionType("INCOME")).toBe("INCOME");
    expect(categoryKindForTransactionType("EXPENSE")).toBe("EXPENSE");
    expect(categoryKindForTransactionType("REFUND")).toBe("EXPENSE");
    expect(categoryKindForTransactionType("TRANSFER")).toBeNull();
    expect(isCategoryKindCompatible("TRANSFER", "INCOME")).toBe(true);
    expect(isCategoryKindCompatible("INCOME", "EXPENSE")).toBe(false);
    expect(isCategoryKindCompatible("REFUND", "EXPENSE")).toBe(true);
    expect(isTypeFlowChange("EXPENSE", "REFUND")).toBe(false);
    expect(isTypeFlowChange("EXPENSE", "INCOME")).toBe(true);
    expect(isTypeFlowChange("TRANSFER", "EXPENSE")).toBe(true);
    expect(oppositeTypeAfterUnlink("INCOME")).toBe("EXPENSE");
    expect(oppositeTypeAfterUnlink("REFUND")).toBe("EXPENSE");
    expect(oppositeTypeAfterUnlink("EXPENSE")).toBe("INCOME");
  });
});

// ---------------------------------------------------------------------------
// 4. Proteção atômica do RefundPocket ao mudar o tipo
// ---------------------------------------------------------------------------

describe("RefundPocket — proteção ao mudar o tipo de despesa PROFISSIONAL RECEIVED", () => {
  beforeEach(resetAll);

  it("EXPENSE PROFISSIONAL RECEIVED → INCOME exige confirmReversePocket (409) e estorna atomicamente com clamp em zero", async () => {
    const userId = await demoUserId();
    const cats = await categoryMap();
    const tx = await seedTx({
      type: "EXPENSE",
      description: "CONSULTORIA SINTETICA",
      amount: 80,
      occurredAt: "2026-12-07T12:00:00.000Z",
      categoryId: cats["outros"]!.id,
      scope: "PROFESSIONAL",
    });
    const received = await patchOk(tx.id, { reimbursementStatus: "RECEIVED" });
    expect(received.transaction).toMatchObject({
      type: "EXPENSE",
      scope: "PROFESSIONAL",
      isReimbursable: true,
      reimbursementStatus: "RECEIVED",
    });
    expect(received.pocketCredited).toBe(true);
    expect(await getRefundPocket(userId)).toBe(80);
    // Saldo menor que a despesa para validar o clamp em zero (GREATEST(0, saldo - valor)).
    await setRefundPocket(userId, 30);

    const blocked = await patchTx(tx.id, { type: "INCOME" });
    expect(blocked.status).toBe(409);
    const blockedBody = (await blocked.json()) as Record<string, any>;
    expect(blockedBody.code).toBe("CONFIRM_REVERSE_POCKET_REQUIRED");
    let current = (await getTransactionById(userId, tx.id))!;
    expect(current).toMatchObject({
      type: "EXPENSE",
      scope: "PROFESSIONAL",
      reimbursementStatus: "RECEIVED",
    });
    expect(await getRefundPocket(userId)).toBe(30);

    const confirmed = await patchOk(tx.id, { type: "INCOME", confirmReversePocket: true });
    expect(confirmed.transaction).toMatchObject({
      type: "INCOME",
      isReimbursable: false,
      reimbursementStatus: "NONE",
      categoryId: cats["outras-receitas"]!.id,
      manualTypeOverride: true,
    });
    expect(confirmed.transaction.category).toMatchObject({
      slug: "outras-receitas",
      kind: "INCOME",
    });
    expect(confirmed).toMatchObject({
      pocketReversed: true,
      categoryAutoMapped: true,
      manualTypeOverride: true,
    });
    expect(await getRefundPocket(userId)).toBe(0);
    current = (await getTransactionById(userId, tx.id))!;
    expect(current.type).toBe("INCOME");
  });

  it("EXPENSE PROFISSIONAL RECEIVED → TRANSFER também exige confirmação e aplica escopo neutro", async () => {
    const userId = await demoUserId();
    const tx = await seedTx({
      type: "EXPENSE",
      description: "DESPESA CORPORATIVA SINTETICA",
      amount: 40,
      occurredAt: "2026-12-07T12:00:00.000Z",
      scope: "PROFESSIONAL",
    });
    await patchOk(tx.id, { reimbursementStatus: "RECEIVED" });
    expect(await getRefundPocket(userId)).toBe(40);

    const blocked = await patchTx(tx.id, { type: "TRANSFER" });
    expect(blocked.status).toBe(409);
    expect(((await blocked.json()) as Record<string, any>).code).toBe(
      "CONFIRM_REVERSE_POCKET_REQUIRED",
    );
    expect(await getRefundPocket(userId)).toBe(40);

    const confirmed = await patchOk(tx.id, { type: "TRANSFER", confirmReversePocket: true });
    expect(confirmed.transaction).toMatchObject({
      type: "TRANSFER",
      scope: "PERSONAL",
      isReimbursable: false,
      reimbursementStatus: "NONE",
      manualTypeOverride: true,
    });
    expect(confirmed.pocketReversed).toBe(true);
    expect(await getRefundPocket(userId)).toBe(0);
  });
});

// ---------------------------------------------------------------------------
// 5. Substituição assistida do diff respeita o override manual de tipo
// ---------------------------------------------------------------------------

describe("diff de importação — override manual de tipo preservado", () => {
  beforeEach(resetAll);

  it("preview sinaliza preservesManualType e replaceImportedTransaction não reverte tipo/curadoria", async () => {
    const userId = await demoUserId();
    const account = (await getAccounts(userId))[0]!;
    const cats = await categoryMap();
    const tx = await seedTx({
      type: "EXPENSE",
      description: "SUPERMERCADO SINTETICO",
      amount: 300,
      occurredAt: "2026-12-10T12:00:00.000Z",
      categoryId: cats["alimentacao"]!.id,
      paymentMethod: "DEBIT_CARD",
      source: "CSV",
      accountId: account.id,
    });

    // Usuário ajusta manualmente o tipo para INCOME (override persistido).
    const adjusted = await patchOk(tx.id, { type: "INCOME" });
    expect(adjusted.transaction).toMatchObject({
      type: "INCOME",
      manualTypeOverride: true,
      categoryId: cats["outras-receitas"]!.id,
    });

    const preview = await buildImportDiffPreview(userId, {
      documentType: "BANK_STATEMENT",
      rows: [
        {
          date: "2026-12-10",
          description: "SUPERMERCADO SINTETICO",
          amount: 350,
          type: "EXPENSE",
          paymentMethod: "DEBIT_CARD",
        },
      ],
      targetAccountId: account.id,
    });
    const item = preview.items[0]!;
    expect(item).toMatchObject({
      status: "DIFF_FOUND",
      existingTransactionId: tx.id,
      diffFields: ["amount"],
      preservesManualType: true,
    });

    const replaced = await replaceImportedTransaction(userId, {
      transactionId: tx.id,
      expectedUpdatedAt: (await getTransactionById(userId, tx.id))!.updatedAt,
      occurredAt: "2026-12-10T12:00:00.000Z",
      amount: 350,
      description: "SUPERMERCADO SINTETICO",
      type: "EXPENSE",
      installmentCurrent: null,
      installmentTotal: null,
      paymentMethod: "DEBIT_CARD",
      cleanFingerprint: item.after.cleanFingerprint,
      overwriteManualFields: true,
      confirmReversePocket: false,
      curation: {
        categoryId: cats["outros"]!.id,
        merchant: "supermercado sintetico",
        scope: "PERSONAL",
        isReimbursable: false,
      },
    });
    expect(replaced.ok).toBe(true);
    if (!replaced.ok) return;
    expect(replaced.transaction).toMatchObject({
      type: "INCOME",
      amount: 350,
      manualTypeOverride: true,
      categoryId: cats["outras-receitas"]!.id,
    });
    expect(replaced.transaction.category).toMatchObject({ kind: "INCOME" });

    // Reexecutar reconciliações automáticas não altera o lançamento ajustado.
    expect(await reconcileExistingUserDuplicates(userId)).toBe(0);
    expect(await reconcileCrossAccountTransfers(userId)).toBe(0);
    expect(await reconcilePayslipBankTransactions(userId)).toBe(0);
    const current = (await getTransactionById(userId, tx.id))!;
    expect(current).toMatchObject({
      type: "INCOME",
      amount: 350,
      manualTypeOverride: true,
    });
  });
});
