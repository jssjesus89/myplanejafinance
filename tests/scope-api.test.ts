import { beforeEach, describe, expect, it, vi } from "vitest";

const h = vi.hoisted(() => ({
  user: { id: "user-demo" } as { id: string } | null,
  revalidate: vi.fn(),
}));

vi.mock("@/lib/api", () => ({
  guardRequest: (request: Request) => {
    const method = request.method.toUpperCase();
    if (["GET", "HEAD", "OPTIONS"].includes(method)) return null;
    if (!request.headers.get("origin")) {
      return Response.json(
        { ok: false, error: "Origem da requisição não permitida.", code: "CSRF_BLOCKED" },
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
  apiError: (message: string, status = 400, code?: string) =>
    Response.json({ ok: false, error: message, code }, { status }),
  readJson: async (request: Request) => {
    try {
      return await request.json();
    } catch {
      return null;
    }
  },
  readJsonLimited: async (request: Request, maxBytes = 1_000_000) => {
    const declared = Number(request.headers.get("content-length") ?? 0);
    if (Number.isFinite(declared) && declared > maxBytes) {
      return {
        ok: false as const,
        status: 413 as const,
        code: "PAYLOAD_TOO_LARGE" as const,
        message: "Payload excede o limite permitido.",
      };
    }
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
    result: { retryAfterSeconds: number; limit?: number },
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

vi.mock("@/lib/auth/rate-limit", () => ({
  rateLimit: async () => ({
    success: true,
    remaining: 10,
    retryAfterSeconds: 0,
    limit: 10,
    backend: "memory" as const,
  }),
}));

vi.mock("@/lib/i18n/server", () => ({
  getServerLocale: async () => "pt-BR",
}));

import { PATCH as patchTransactionRoute } from "@/app/api/transactions/[id]/route";
import { POST as createTransactionRoute } from "@/app/api/transactions/route";
import { PATCH as bulkScopeRoute } from "@/app/api/transactions/bulk-scope/route";
import { POST as importRoute } from "@/app/api/import/route";
import { getDemoState, resetDemoState } from "@/lib/demo-store";
import {
  createTransaction,
  getCategories,
  getMerchantRules,
  getRefundPocket,
  getTransactionById,
  getTransactions,
  resetFinancialData,
  setRefundPocket,
} from "@/lib/repository";
import type { Category, Transaction } from "@/lib/types";

const ORIGIN = "http://localhost:3000";

function jsonRequest(path: string, method: string, body?: unknown, withOrigin = true) {
  return new Request(`${ORIGIN}${path}`, {
    method,
    headers: {
      "content-type": "application/json",
      ...(withOrigin ? { origin: ORIGIN } : {}),
    },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
}

async function demoUserId() {
  const state = await getDemoState();
  return state.users[0]!.id;
}

async function categoriesBySlug() {
  const id = await demoUserId();
  const list = await getCategories(id);
  return new Map<string, Category>(list.map((category) => [category.slug, category]));
}

async function resetAll() {
  resetDemoState();
  h.user = { id: "user-demo" };
  h.revalidate.mockReset();
  const state = await getDemoState();
  await resetFinancialData(state.users[0]!.id);
}

async function seedExpense(overrides: Record<string, unknown> = {}): Promise<Transaction> {
  const id = await demoUserId();
  const map = await categoriesBySlug();
  return createTransaction(id, {
    type: "EXPENSE",
    description: "DESPESA TESTE",
    merchant: "MERCADO ALFA",
    amount: 100,
    occurredAt: new Date().toISOString(),
    categoryId: map.get("alimentacao")!.id,
    source: "MANUAL",
    ...overrides,
  });
}

async function seedIncome(overrides: Record<string, unknown> = {}): Promise<Transaction> {
  const id = await demoUserId();
  const map = await categoriesBySlug();
  return createTransaction(id, {
    type: "INCOME",
    description: "PIX RECEBIDO EMPRESA",
    merchant: "Empresa",
    amount: 500,
    occurredAt: new Date().toISOString(),
    categoryId: map.get("reembolsos")!.id,
    source: "MANUAL",
    paymentMethod: "PIX",
    ...overrides,
  });
}

describe("POST /api/transactions e PATCH /api/transactions/[id] — escopo unificado", () => {
  beforeEach(resetAll);

  it("POST cria INCOME PROFISSIONAL sem virar despesa pendente e memoriza regra de escopo", async () => {
    const map = await categoriesBySlug();
    const response = await createTransactionRoute(
      jsonRequest("/api/transactions", "POST", {
        type: "INCOME",
        description: "PIX RECEBIDO EMPRESA",
        merchant: "Empresa X",
        amount: 900,
        occurredAt: new Date().toISOString(),
        categoryId: map.get("reembolsos")!.id,
        scope: "PROFESSIONAL",
        memorizeScopeRule: true,
      }),
    );
    expect(response.status).toBe(201);
    const body = (await response.json()) as {
      transaction: Transaction;
      ruleSaved: boolean;
    };
    expect(body.ruleSaved).toBe(true);
    expect(body.transaction.scope).toBe("PROFESSIONAL");
    expect(body.transaction.isReimbursable).toBe(false);
    expect(body.transaction.reimbursementStatus).toBe("NONE");

    const rules = await getMerchantRules(await demoUserId());
    expect(rules.find((rule) => rule.merchantKey === "empresa x")).toMatchObject({
      categorySlug: "reembolsos",
      isReimbursable: true,
    });

    // GET /api/transactions retorna scope normalizado
    const id = await demoUserId();
    const transactions = await getTransactions(id);
    expect(transactions.find((tx) => tx.id === body.transaction.id)?.scope).toBe(
      "PROFESSIONAL",
    );
    expect(h.revalidate).toHaveBeenCalled();
  });

  it("PATCH altera escopo de EXPENSE/INCOME/TRANSFER, valida payload e audita sem PII", async () => {
    const expense = await seedExpense({ description: "UBER TRIP CONFIDENCIAL" });
    expect(expense.scope).toBe("PERSONAL");

    const toProfessional = await patchTransactionRoute(
      jsonRequest(`/api/transactions/${expense.id}`, "PATCH", {
        scope: "PROFESSIONAL",
      }),
      { params: Promise.resolve({ id: expense.id }) },
    );
    expect(toProfessional.status).toBe(200);
    const proBody = (await toProfessional.json()) as {
      transaction: Transaction;
      pocketBalance: number;
      pocketReversed: boolean;
    };
    expect(proBody.transaction.scope).toBe("PROFESSIONAL");
    expect(proBody.transaction.isReimbursable).toBe(true);
    expect(proBody.transaction.reimbursementStatus).toBe("PENDING");
    expect(proBody.pocketReversed).toBe(false);
    expect(typeof proBody.pocketBalance).toBe("number");

    const state = await getDemoState();
    const latest = state.auditLogs.find((log) => log.action === "transaction.update");
    expect(latest?.metadata).toMatchObject({
      id: expense.id,
      scope: "PROFESSIONAL",
      isReimbursable: true,
    });
    const metadataText = JSON.stringify(latest?.metadata ?? {});
    expect(metadataText).not.toContain("UBER TRIP CONFIDENCIAL");
    expect(metadataText).not.toContain("DESPESA TESTE");
    expect(h.revalidate).toHaveBeenCalled();

    // Legado: isReimbursable booleano continua compatível.
    const legacy = await patchTransactionRoute(
      jsonRequest(`/api/transactions/${expense.id}`, "PATCH", { isReimbursable: true }),
      { params: Promise.resolve({ id: expense.id }) },
    );
    expect(legacy.status).toBe(200);
    const legacyBody = (await legacy.json()) as { transaction: Transaction };
    expect(legacyBody.transaction.scope).toBe("PROFESSIONAL");
    expect(legacyBody.transaction.isReimbursable).toBe(true);
    expect(legacyBody.transaction.reimbursementStatus).toBe("PENDING");

    // INCOME PROFISSIONAL: nunca despesa pendente.
    const income = await seedIncome({ scope: "PERSONAL" });
    const incomePatch = await patchTransactionRoute(
      jsonRequest(`/api/transactions/${income.id}`, "PATCH", { scope: "PROFESSIONAL" }),
      { params: Promise.resolve({ id: income.id }) },
    );
    expect(incomePatch.status).toBe(200);
    const incomeBody = (await incomePatch.json()) as { transaction: Transaction };
    expect(incomeBody.transaction.scope).toBe("PROFESSIONAL");
    expect(incomeBody.transaction.isReimbursable).toBe(false);
    expect(incomeBody.transaction.reimbursementStatus).toBe("NONE");

    // TRANSFER é sempre neutro, mesmo com scope enviado.
    const transfer = await seedExpense({ type: "TRANSFER", description: "TRANSFERENCIA" });
    const transferPatch = await patchTransactionRoute(
      jsonRequest(`/api/transactions/${transfer.id}`, "PATCH", {
        scope: "PROFESSIONAL",
      }),
      { params: Promise.resolve({ id: transfer.id }) },
    );
    expect(transferPatch.status).toBe(200);
    const transferBody = (await transferPatch.json()) as { transaction: Transaction };
    expect(transferBody.transaction.scope).toBe("PERSONAL");
    expect(transferBody.transaction.isReimbursable).toBe(false);
    expect(transferBody.transaction.reimbursementStatus).toBe("NONE");
  });

  it("PATCH rejeita CSRF, auth, campos extras, escopo inválido e ID inexistente", async () => {
    const expense = await seedExpense();
    const noOrigin = await patchTransactionRoute(
      jsonRequest(
        `/api/transactions/${expense.id}`,
        "PATCH",
        { scope: "PROFESSIONAL" },
        false,
      ),
      { params: Promise.resolve({ id: expense.id }) },
    );
    expect(noOrigin.status).toBe(403);

    h.user = null;
    const unauth = await patchTransactionRoute(
      jsonRequest(`/api/transactions/${expense.id}`, "PATCH", { scope: "PROFESSIONAL" }),
      { params: Promise.resolve({ id: expense.id }) },
    );
    expect(unauth.status).toBe(401);
    h.user = { id: "user-demo" };

    const extra = await patchTransactionRoute(
      jsonRequest(`/api/transactions/${expense.id}`, "PATCH", {
        scope: "PROFESSIONAL",
        unknownField: true,
      }),
      { params: Promise.resolve({ id: expense.id }) },
    );
    expect(extra.status).toBe(422);

    const invalidScope = await patchTransactionRoute(
      jsonRequest(`/api/transactions/${expense.id}`, "PATCH", { scope: "WORK" }),
      { params: Promise.resolve({ id: expense.id }) },
    );
    expect(invalidScope.status).toBe(422);

    const missing = await patchTransactionRoute(
      jsonRequest("/api/transactions/nao-existe", "PATCH", { scope: "PROFESSIONAL" }),
      { params: Promise.resolve({ id: "nao-existe" }) },
    );
    expect(missing.status).toBe(404);

    // Nenhuma alteração parcial ocorreu.
    const unchanged = await getTransactionById(await demoUserId(), expense.id);
    expect(unchanged?.scope).toBe("PERSONAL");
    expect(h.revalidate).not.toHaveBeenCalled();
  });

  it("PATCH memoriza regra de escopo true e false preservando a categoria e audita", async () => {
    const map = await categoriesBySlug();
    const expense = await seedExpense({
      merchant: "Padaria Central",
      description: "PADARIA CENTRAL",
      categoryId: map.get("alimentacao")!.id,
    });

    const toPro = await patchTransactionRoute(
      jsonRequest(`/api/transactions/${expense.id}`, "PATCH", {
        scope: "PROFESSIONAL",
        memorizeScopeRule: true,
      }),
      { params: Promise.resolve({ id: expense.id }) },
    );
    expect(toPro.status).toBe(200);
    expect(((await toPro.json()) as { ruleSaved: boolean }).ruleSaved).toBe(true);

    let rules = await getMerchantRules(await demoUserId());
    expect(rules.find((rule) => rule.merchantKey === "padaria central")).toMatchObject({
      categorySlug: "alimentacao",
      isReimbursable: true,
    });

    const toPersonal = await patchTransactionRoute(
      jsonRequest(`/api/transactions/${expense.id}`, "PATCH", {
        scope: "PERSONAL",
        memorizeScopeRule: true,
      }),
      { params: Promise.resolve({ id: expense.id }) },
    );
    expect(toPersonal.status).toBe(200);

    rules = await getMerchantRules(await demoUserId());
    expect(rules.find((rule) => rule.merchantKey === "padaria central")).toMatchObject({
      categorySlug: "alimentacao",
      isReimbursable: false,
    });
  });

  it("PATCH exige confirmação e estorna o RefundPocket atomicamente (RECEIVED -> PERSONAL)", async () => {
    const id = await demoUserId();
    const expense = await seedExpense({
      description: "HOTEL CONFIDENCIAL",
      amount: 30,
      scope: "PROFESSIONAL",
    });
    expect(expense.reimbursementStatus).toBe("PENDING");

    // Marcar como recebido preserva o escopo profissional.
    const received = await patchTransactionRoute(
      jsonRequest(`/api/transactions/${expense.id}`, "PATCH", {
        reimbursementStatus: "RECEIVED",
      }),
      { params: Promise.resolve({ id: expense.id }) },
    );
    expect(received.status).toBe(200);
    const receivedBody = (await received.json()) as { transaction: Transaction };
    expect(receivedBody.transaction.reimbursementStatus).toBe("RECEIVED");
    expect(receivedBody.transaction.scope).toBe("PROFESSIONAL");

    await setRefundPocket(id, 100);
    h.revalidate.mockClear();

    const withoutConfirm = await patchTransactionRoute(
      jsonRequest(`/api/transactions/${expense.id}`, "PATCH", { scope: "PERSONAL" }),
      { params: Promise.resolve({ id: expense.id }) },
    );
    expect(withoutConfirm.status).toBe(409);
    expect(((await withoutConfirm.json()) as { code?: string }).code).toBe(
      "CONFIRM_REVERSE_POCKET_REQUIRED",
    );
    const stillProfessional = await getTransactionById(id, expense.id);
    expect(stillProfessional?.scope).toBe("PROFESSIONAL");
    expect(stillProfessional?.reimbursementStatus).toBe("RECEIVED");
    expect(await getRefundPocket(id)).toBe(100);
    expect(h.revalidate).not.toHaveBeenCalled();

    const withConfirm = await patchTransactionRoute(
      jsonRequest(`/api/transactions/${expense.id}`, "PATCH", {
        scope: "PERSONAL",
        confirmReversePocket: true,
      }),
      { params: Promise.resolve({ id: expense.id }) },
    );
    expect(withConfirm.status).toBe(200);
    const confirmedBody = (await withConfirm.json()) as {
      transaction: Transaction;
      pocketReversed: boolean;
      pocketBalance: number;
    };
    expect(confirmedBody.pocketReversed).toBe(true);
    expect(confirmedBody.pocketBalance).toBe(70);
    expect(confirmedBody.transaction.scope).toBe("PERSONAL");
    expect(confirmedBody.transaction.isReimbursable).toBe(false);
    expect(confirmedBody.transaction.reimbursementStatus).toBe("NONE");
    expect(await getRefundPocket(id)).toBe(70);
    expect(h.revalidate).toHaveBeenCalled();

    const state = await getDemoState();
    const log = state.auditLogs.find((item) => item.action === "transaction.update");
    expect(log?.metadata).toMatchObject({
      id: expense.id,
      scope: "PERSONAL",
      pocketReversed: true,
    });
    expect(JSON.stringify(log?.metadata ?? {})).not.toContain("HOTEL CONFIDENCIAL");

    // Nunca permite saldo negativo no cofre: max(0, saldo - valor).
    const second = await seedExpense({
      description: "OUTRA DESPESA",
      amount: 50,
      scope: "PROFESSIONAL",
    });
    await patchTransactionRoute(
      jsonRequest(`/api/transactions/${second.id}`, "PATCH", {
        reimbursementStatus: "RECEIVED",
      }),
      { params: Promise.resolve({ id: second.id }) },
    );
    await setRefundPocket(id, 10);
    const clamp = await patchTransactionRoute(
      jsonRequest(`/api/transactions/${second.id}`, "PATCH", {
        scope: "PERSONAL",
        confirmReversePocket: true,
      }),
      { params: Promise.resolve({ id: second.id }) },
    );
    expect(clamp.status).toBe(200);
    const clampBody = (await clamp.json()) as { pocketBalance: number };
    expect(clampBody.pocketBalance).toBe(0);
    expect(await getRefundPocket(id)).toBe(0);
  });
});

describe("PATCH /api/transactions/bulk-scope — lote seguro", () => {
  beforeEach(resetAll);

  it("atualiza escopo em lote, ignora TRANSFER, memoriza regras distintas e audita", async () => {
    const map = await categoriesBySlug();
    const tx1 = await seedExpense({
      merchant: "Mercado Alfa",
      description: "MERCADO ALFA 1",
      amount: 100,
      categoryId: map.get("alimentacao")!.id,
    });
    const tx2 = await seedExpense({
      merchant: "Mercado Alfa",
      description: "MERCADO ALFA 2",
      amount: 50,
      categoryId: map.get("alimentacao")!.id,
    });
    const tx3 = await seedExpense({
      merchant: "Posto Beta",
      description: "POSTO BETA",
      amount: 200,
      categoryId: map.get("combustivel")!.id,
    });
    const transfer = await seedExpense({
      type: "TRANSFER",
      merchant: "Banco",
      description: "TRANSFERENCIA",
      amount: 300,
    });

    const response = await bulkScopeRoute(
      jsonRequest("/api/transactions/bulk-scope", "PATCH", {
        transactionIds: [tx1.id, tx2.id, tx3.id, transfer.id],
        scope: "PROFESSIONAL",
        memorizeRules: true,
      }),
    );
    expect(response.status).toBe(200);
    const body = (await response.json()) as {
      ok: boolean;
      updated: number;
      rulesSaved: number;
      scope: string;
      transactions: Transaction[];
    };
    expect(body.ok).toBe(true);
    expect(body.updated).toBe(3);
    expect(body.rulesSaved).toBe(2);
    expect(body.scope).toBe("PROFESSIONAL");
    expect(body.transactions.every((item) => item.scope === "PROFESSIONAL")).toBe(true);
    expect(
      body.transactions.every(
        (item) => item.isReimbursable === true && item.reimbursementStatus === "PENDING",
      ),
    ).toBe(true);

    const id = await demoUserId();
    const all = await getTransactions(id);
    expect(all.find((tx) => tx.id === tx1.id)?.scope).toBe("PROFESSIONAL");
    expect(all.find((tx) => tx.id === tx3.id)?.scope).toBe("PROFESSIONAL");
    const persistedTransfer = all.find((tx) => tx.id === transfer.id);
    expect(persistedTransfer?.scope).toBe("PERSONAL");
    expect(persistedTransfer?.isReimbursable).toBe(false);
    expect(persistedTransfer?.reimbursementStatus).toBe("NONE");

    const rules = await getMerchantRules(id);
    expect(rules.find((rule) => rule.merchantKey === "mercado alfa")).toMatchObject({
      categorySlug: "alimentacao",
      isReimbursable: true,
    });
    expect(rules.find((rule) => rule.merchantKey === "posto beta")).toMatchObject({
      categorySlug: "combustivel",
      isReimbursable: true,
    });

    const state = await getDemoState();
    const log = state.auditLogs.find((item) => item.action === "transaction.bulk_scope");
    expect(log?.metadata).toMatchObject({
      scope: "PROFESSIONAL",
      requestedCount: 4,
      updated: 3,
      memorizeRules: true,
      rulesSaved: 2,
      reversedCount: 0,
    });
    const logText = JSON.stringify(log?.metadata ?? {});
    expect(logText).not.toContain("MERCADO ALFA");
    expect(logText).not.toContain("POSTO BETA");
    expect(h.revalidate).toHaveBeenCalled();

    // Voltar para Pessoal memorizando atualiza as regras para false.
    const backToPersonal = await bulkScopeRoute(
      jsonRequest("/api/transactions/bulk-scope", "PATCH", {
        transactionIds: [tx1.id, tx3.id],
        scope: "PERSONAL",
        memorizeRules: true,
      }),
    );
    expect(backToPersonal.status).toBe(200);
    const rulesAfter = await getMerchantRules(id);
    expect(rulesAfter.find((rule) => rule.merchantKey === "mercado alfa")).toMatchObject({
      categorySlug: "alimentacao",
      isReimbursable: false,
    });
    expect(rulesAfter.find((rule) => rule.merchantKey === "posto beta")).toMatchObject({
      categorySlug: "combustivel",
      isReimbursable: false,
    });
  });

  it("atualiza INCOME como PROFISSIONAL sem status pendente e REFUND herda o escopo", async () => {
    const income = await seedIncome({ scope: "PERSONAL" });
    const refund = await seedExpense({ type: "REFUND", description: "ESTORNO LOJA" });
    const response = await bulkScopeRoute(
      jsonRequest("/api/transactions/bulk-scope", "PATCH", {
        transactionIds: [income.id, refund.id],
        scope: "PROFESSIONAL",
      }),
    );
    expect(response.status).toBe(200);
    const body = (await response.json()) as { transactions: Transaction[] };
    const updatedIncome = body.transactions.find((tx) => tx.id === income.id)!;
    expect(updatedIncome.scope).toBe("PROFESSIONAL");
    expect(updatedIncome.isReimbursable).toBe(false);
    expect(updatedIncome.reimbursementStatus).toBe("NONE");
    const updatedRefund = body.transactions.find((tx) => tx.id === refund.id)!;
    expect(updatedRefund.scope).toBe("PROFESSIONAL");
    expect(updatedRefund.isReimbursable).toBe(false);
    expect(updatedRefund.reimbursementStatus).toBe("NONE");
  });

  it("estorna o RefundPocket atomicamente no lote quando confirmado e recusa sem confirmação", async () => {
    const id = await demoUserId();
    const exp1 = await seedExpense({
      merchant: "Hotel Um",
      description: "HOTEL UM",
      amount: 40,
      scope: "PROFESSIONAL",
    });
    const exp2 = await seedExpense({
      merchant: "Hotel Dois",
      description: "HOTEL DOIS",
      amount: 30,
      scope: "PROFESSIONAL",
    });
    for (const target of [exp1, exp2]) {
      const received = await patchTransactionRoute(
        jsonRequest(`/api/transactions/${target.id}`, "PATCH", {
          reimbursementStatus: "RECEIVED",
        }),
        { params: Promise.resolve({ id: target.id }) },
      );
      expect(received.status).toBe(200);
    }
    await setRefundPocket(id, 100);
    h.revalidate.mockClear();

    const withoutConfirm = await bulkScopeRoute(
      jsonRequest("/api/transactions/bulk-scope", "PATCH", {
        transactionIds: [exp1.id, exp2.id],
        scope: "PERSONAL",
      }),
    );
    expect(withoutConfirm.status).toBe(409);
    expect(((await withoutConfirm.json()) as { code?: string }).code).toBe(
      "CONFIRM_REVERSE_POCKET_REQUIRED",
    );
    expect((await getTransactionById(id, exp1.id))?.scope).toBe("PROFESSIONAL");
    expect((await getTransactionById(id, exp2.id))?.scope).toBe("PROFESSIONAL");
    expect(await getRefundPocket(id)).toBe(100);
    expect(h.revalidate).not.toHaveBeenCalled();

    const confirmed = await bulkScopeRoute(
      jsonRequest("/api/transactions/bulk-scope", "PATCH", {
        transactionIds: [exp1.id, exp2.id],
        scope: "PERSONAL",
        confirmReversePocket: true,
      }),
    );
    expect(confirmed.status).toBe(200);
    const body = (await confirmed.json()) as {
      updated: number;
      reversedCount: number;
      reversedTotal: number;
      pocketBalance: number;
      transactions: Transaction[];
    };
    expect(body.updated).toBe(2);
    expect(body.reversedCount).toBe(2);
    expect(body.reversedTotal).toBe(70);
    expect(body.pocketBalance).toBe(30);
    expect(await getRefundPocket(id)).toBe(30);
    for (const target of [exp1, exp2]) {
      const updated = await getTransactionById(id, target.id);
      expect(updated?.scope).toBe("PERSONAL");
      expect(updated?.isReimbursable).toBe(false);
      expect(updated?.reimbursementStatus).toBe("NONE");
    }
    const state = await getDemoState();
    const log = state.auditLogs.find((item) => item.action === "transaction.bulk_scope");
    expect(log?.metadata).toMatchObject({
      scope: "PERSONAL",
      updated: 2,
      reversedCount: 2,
    });
    expect(log?.metadata as Record<string, unknown>).not.toHaveProperty("reversedTotal");
    expect(h.revalidate).toHaveBeenCalled();

    // Clamp em zero: nunca saldo negativo (100 - 40 - 30? novo cenário: cofre 10, despesa 40).
    const exp3 = await seedExpense({
      merchant: "Hotel Três",
      description: "HOTEL TRES",
      amount: 40,
      scope: "PROFESSIONAL",
    });
    await patchTransactionRoute(
      jsonRequest(`/api/transactions/${exp3.id}`, "PATCH", { reimbursementStatus: "RECEIVED" }),
      { params: Promise.resolve({ id: exp3.id }) },
    );
    await setRefundPocket(id, 10);
    const clamp = await bulkScopeRoute(
      jsonRequest("/api/transactions/bulk-scope", "PATCH", {
        transactionIds: [exp3.id],
        scope: "PERSONAL",
        confirmReversePocket: true,
      }),
    );
    expect(clamp.status).toBe(200);
    expect(((await clamp.json()) as { pocketBalance: number }).pocketBalance).toBe(0);
    expect(await getRefundPocket(id)).toBe(0);
  });

  it("valida CSRF, auth, Zod.strict, IDs (sem atualização parcial) e escopo", async () => {
    const exp = await seedExpense({ scope: "PERSONAL" });
    const map = await categoriesBySlug();
    const tx2 = await seedExpense({
      merchant: "Outro",
      description: "OUTRO",
      amount: 20,
      categoryId: map.get("outros")!.id,
    });

    const noOrigin = await bulkScopeRoute(
      jsonRequest(
        "/api/transactions/bulk-scope",
        "PATCH",
        { transactionIds: [exp.id], scope: "PROFESSIONAL" },
        false,
      ),
    );
    expect(noOrigin.status).toBe(403);

    h.user = null;
    const unauth = await bulkScopeRoute(
      jsonRequest("/api/transactions/bulk-scope", "PATCH", {
        transactionIds: [exp.id],
        scope: "PROFESSIONAL",
      }),
    );
    expect(unauth.status).toBe(401);
    h.user = { id: "user-demo" };

    const empty = await bulkScopeRoute(
      jsonRequest("/api/transactions/bulk-scope", "PATCH", {
        transactionIds: [],
        scope: "PROFESSIONAL",
      }),
    );
    expect(empty.status).toBe(422);

    const extra = await bulkScopeRoute(
      jsonRequest("/api/transactions/bulk-scope", "PATCH", {
        transactionIds: [exp.id],
        scope: "PROFESSIONAL",
        extraField: true,
      }),
    );
    expect(extra.status).toBe(422);

    const invalid = await bulkScopeRoute(
      jsonRequest("/api/transactions/bulk-scope", "PATCH", {
        transactionIds: [exp.id],
        scope: "CORPORATE",
      }),
    );
    expect(invalid.status).toBe(422);

    // IDOR / ID inexistente: nenhuma atualização parcial, nenhuma regra, sem revalidação.
    const missing = await bulkScopeRoute(
      jsonRequest("/api/transactions/bulk-scope", "PATCH", {
        transactionIds: [exp.id, "tx-de-outro-usuario"],
        scope: "PROFESSIONAL",
        memorizeRules: true,
      }),
    );
    expect(missing.status).toBe(404);
    expect(((await missing.json()) as { code?: string }).code).toBe("NOT_FOUND");

    const id = await demoUserId();
    expect((await getTransactionById(id, exp.id))?.scope).toBe("PERSONAL");
    expect((await getTransactionById(id, tx2.id))?.scope).toBe("PERSONAL");
    expect(await getMerchantRules(id)).toHaveLength(0);
    expect(h.revalidate).not.toHaveBeenCalled();
    const state = await getDemoState();
    expect(state.auditLogs.some((log) => log.action === "transaction.bulk_scope")).toBe(false);
  });
});

describe("POST /api/import — escopo por linha no servidor e metadata agregada sem PII", () => {
  beforeEach(resetAll);

  it("aplica regras de INCOME/EXPENSE/TRANSFER, persiste scopeSummary numérico e não vaza texto livre", async () => {
    const now = new Date().toISOString().slice(0, 10);
    const response = await importRoute(
      jsonRequest("/api/import", "POST", {
        source: "OFX",
        documentType: "BANK_STATEMENT",
        rows: [
          {
            date: now,
            description: "PIX RECEBIDO EMPRESA CONFIDENCIAL",
            amount: 900,
            type: "INCOME",
            categorySlug: "reembolsos",
            scope: "PROFESSIONAL",
            isReimbursable: false,
            paymentMethod: "PIX",
            source: "OFX",
          },
          {
            date: now,
            description: "UBER TRIP AEROPORTO",
            amount: 80,
            type: "EXPENSE",
            categorySlug: "deslocamento-uber",
            paymentMethod: "PIX",
            source: "OFX",
          },
          {
            date: now,
            description: "SUPERMERCADO CARREFOUR",
            amount: 300,
            type: "EXPENSE",
            categorySlug: "alimentacao",
            scope: "PERSONAL",
            isReimbursable: false,
            paymentMethod: "DEBIT_CARD",
            source: "OFX",
          },
          {
            date: now,
            description: "TRANSFERENCIA PIX CONTA",
            amount: 200,
            type: "TRANSFER",
            categorySlug: "outros",
            scope: "PROFESSIONAL",
            source: "OFX",
          },
          {
            date: now,
            description: "SALARIO BASE",
            amount: 5000,
            type: "INCOME",
            categorySlug: "salario",
            paymentMethod: "PAYROLL",
            source: "OFX",
          },
        ],
      }),
    );
    expect(response.status).toBe(200);
    const body = (await response.json()) as {
      ok: boolean;
      imported: number;
      scopeSummary: {
        personalCount: number;
        professionalCount: number;
        personalExpenseTotal: number;
        professionalExpenseTotal: number;
        professionalIncomeTotal: number;
      };
    };
    expect(body.ok).toBe(true);
    expect(body.imported).toBe(5);
    expect(body.scopeSummary).toEqual({
      personalCount: 2,
      professionalCount: 2,
      personalExpenseTotal: 300,
      professionalExpenseTotal: 80,
      professionalIncomeTotal: 900,
    });

    const id = await demoUserId();
    const transactions = await getTransactions(id);
    const corporate = transactions.find((tx) =>
      tx.description.includes("PIX RECEBIDO EMPRESA CONFIDENCIAL"),
    )!;
    expect(corporate.type).toBe("INCOME");
    expect(corporate.scope).toBe("PROFESSIONAL");
    expect(corporate.isReimbursable).toBe(false);
    expect(corporate.reimbursementStatus).toBe("NONE");

    const uber = transactions.find((tx) => tx.description.includes("UBER TRIP"))!;
    expect(uber.scope).toBe("PROFESSIONAL");
    expect(uber.isReimbursable).toBe(true);
    expect(uber.reimbursementStatus).toBe("PENDING");

    const market = transactions.find((tx) => tx.description.includes("SUPERMERCADO"))!;
    expect(market.scope).toBe("PERSONAL");
    expect(market.isReimbursable).toBe(false);
    expect(market.reimbursementStatus).toBe("NONE");

    const transfer = transactions.find((tx) => tx.description.startsWith("TRANSFERENCIA"))!;
    expect(transfer.scope).toBe("PERSONAL");
    expect(transfer.isReimbursable).toBe(false);
    expect(transfer.reimbursementStatus).toBe("NONE");

    const salary = transactions.find((tx) => tx.description.includes("SALARIO BASE"))!;
    expect(salary.scope).toBe("PERSONAL");
    expect(salary.isReimbursable).toBe(false);

    const state = await getDemoState();
    const batch = state.importBatches.find((item) => item.userId === id)!;
    expect(batch.metadata).toEqual({ scopeSummary: body.scopeSummary });
    const metadataText = JSON.stringify(batch.metadata);
    expect(metadataText).not.toContain("PIX RECEBIDO EMPRESA CONFIDENCIAL");
    expect(metadataText).not.toContain("UBER TRIP");
    expect(metadataText).not.toContain("SUPERMERCADO");
    for (const value of Object.values(
      (batch.metadata as { scopeSummary: Record<string, unknown> }).scopeSummary,
    )) {
      expect(typeof value).toBe("number");
    }
  });

  it("rejeita metadata com campos extras/PII e linhas com campos desconhecidos", async () => {
    const now = new Date().toISOString().slice(0, 10);
    const row = {
      date: now,
      description: "PIX RECEBIDO EMPRESA",
      amount: 900,
      type: "INCOME",
      scope: "PROFESSIONAL",
      source: "OFX",
    };

    const piiMetadata = await importRoute(
      jsonRequest("/api/import", "POST", {
        source: "OFX",
        documentType: "BANK_STATEMENT",
        metadata: { scopeSummary: { personalCount: 1 }, holderName: "Maria Silva" },
        rows: [row],
      }),
    );
    expect(piiMetadata.status).toBe(422);

    const piiInsideSummary = await importRoute(
      jsonRequest("/api/import", "POST", {
        source: "OFX",
        documentType: "BANK_STATEMENT",
        metadata: { scopeSummary: { personalCount: 1, holderName: "Maria Silva" } },
        rows: [row],
      }),
    );
    expect(piiInsideSummary.status).toBe(422);

    const extraRowField = await importRoute(
      jsonRequest("/api/import", "POST", {
        source: "OFX",
        documentType: "BANK_STATEMENT",
        rows: [{ ...row, cpf: "123.456.789-00" }],
      }),
    );
    expect(extraRowField.status).toBe(422);

    const state = await getDemoState();
    const id = await demoUserId();
    expect(state.importBatches.filter((item) => item.userId === id)).toHaveLength(0);
    expect(await getTransactions(id)).toHaveLength(0);
  });
});
