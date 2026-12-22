import { beforeEach, describe, expect, it, vi } from "vitest";

const h = vi.hoisted(() => ({
  user: { id: "user-demo" },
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
  requireApiUser: async () => ({ user: { id: h.user.id } }),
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

import { DELETE as deleteCategoryRoute, PATCH as patchCategoryRoute } from "@/app/api/categories/[id]/route";
import { POST as createCategoryRoute } from "@/app/api/categories/route";
import { PATCH as patchTransactionRoute } from "@/app/api/transactions/[id]/route";
import { PATCH as bulkCategoryRoute } from "@/app/api/transactions/bulk-category/route";
import { DEFAULT_CATEGORIES, categorize, normalizeMerchantKey } from "@/lib/categorizer";
import { getDemoState, resetDemoState } from "@/lib/demo-store";
import {
  createTransaction,
  ensureDefaultCategories,
  getCategories,
  getDashboardData,
  getMerchantRules,
  getTransactions,
  listCategories,
  resetFinancialData,
  updateCategory,
  upsertMerchantRule,
} from "@/lib/repository";
import type { Category } from "@/lib/types";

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

describe("categoria padrão Outros e fallback de categorização", () => {
  it("existe em DEFAULT_CATEGORIES com nome, slug, cor e kind corretos", () => {
    const outros = DEFAULT_CATEGORIES.find((category) => category.slug === "outros");
    const compras = DEFAULT_CATEGORIES.find((category) => category.slug === "compras-outros");
    expect(outros).toMatchObject({
      name: "Outros",
      slug: "outros",
      kind: "EXPENSE",
      color: "#94a3b8",
    });
    expect(compras).toBeTruthy();
    expect(compras!.color).not.toBe(outros!.color);
    const outrasReceitas = DEFAULT_CATEGORIES.find(
      (category) => category.slug === "outras-receitas",
    );
    expect(outrasReceitas).toMatchObject({
      name: "Outras Receitas",
      slug: "outras-receitas",
      kind: "INCOME",
      color: "#10b981",
    });
    expect(DEFAULT_CATEGORIES).toHaveLength(13);
    expect(DEFAULT_CATEGORIES.filter((category) => category.slug === "outros")).toHaveLength(1);
    expect(
      DEFAULT_CATEGORIES.filter((category) => category.slug === "outras-receitas"),
    ).toHaveLength(1);
  });

  it("mantém varejo/e-commerce em Compras e Outros e envia genéricos para Outros", () => {
    expect(categorize({ description: "COMPRA LOJA VIRTUAL", amount: 10 }).categorySlug).toBe(
      "compras-outros",
    );
    expect(categorize({ description: "PEDIDO ONLINE SHOPEE", amount: 10 }).categorySlug).toBe(
      "compras-outros",
    );
    expect(categorize({ description: "COMPRA MERCADO LIVRE", amount: 10 }).categorySlug).toBe(
      "compras-outros",
    );

    const generic: Array<[string, number]> = [
      ["SAQUE CAIXA ELETRONICO", 100],
      ["TARIFA AVULSA", 12],
      ["TARIFA BANCARIA", 8],
      ["PIX ENVIADO JOAO", 50],
      ["TED ENVIADA EMPRESA", 200],
      ["TRANSFERENCIA ENVIADA", 50],
      ["ZZZ QQQ WWW", 10],
    ];
    for (const [description, amount] of generic) {
      const result = categorize({ description, amount });
      expect(result.categorySlug, description).toBe("outros");
      expect(result.categoryName, description).toBe("Outros");
      expect(result.matchedBy, description).toBe("fallback");
      expect(result.isReimbursable, description).toBe(false);
    }

    // Tarifa com palavra-chave específica (anuidade) continua em Seguros/Taxas.
    expect(categorize({ description: "TARIFA ANUIDADE CARTAO", amount: 30 }).categorySlug).toBe(
      "seguros-taxas-assinaturas",
    );
  });
});

describe("provisionamento idempotente da categoria Outros", () => {
  beforeEach(() => {
    resetDemoState();
    h.user.id = "user-demo";
    h.revalidate.mockClear();
  });

  it("provisiona Outros para conta existente sem duplicar e preserva personalizações", async () => {
    const id = await demoUserId();
    const state = await getDemoState();
    const alimentacao = state.categories.find((category) => category.slug === "alimentacao")!;
    alimentacao.name = "Mercado Personalizado";
    state.categories = state.categories.filter((category) => category.slug !== "outros");
    const before = state.categories.length;
    expect(state.categories.some((category) => category.slug === "outros")).toBe(false);

    const first = await listCategories(id);
    const outros = first.find((category) => category.slug === "outros");
    expect(outros).toMatchObject({
      name: "Outros",
      slug: "outros",
      color: "#94a3b8",
      kind: "EXPENSE",
      isDefault: true,
    });
    expect(first.find((category) => category.slug === "alimentacao")?.name).toBe(
      "Mercado Personalizado",
    );
    expect(state.categories).toHaveLength(before + 1);

    // Segunda execução é idempotente.
    await ensureDefaultCategories(id);
    const second = await getCategories(id);
    expect(second.filter((category) => category.slug === "outros")).toHaveLength(1);
    expect(second).toHaveLength(before + 1);
    expect(state.categories).toHaveLength(before + 1);
  });

  it("novas contas recebem as 13 categorias padrão, incluindo Outros e Outras Receitas", async () => {
    const state = await getDemoState();
    expect(state.categories).toHaveLength(13);
    expect(state.categories.some((category) => category.slug === "outros")).toBe(true);
    const outrasReceitas = state.categories.find(
      (category) => category.slug === "outras-receitas",
    );
    expect(outrasReceitas).toMatchObject({
      name: "Outras Receitas",
      kind: "INCOME",
      color: "#10b981",
      isDefault: true,
    });
    const salario = state.categories.find((category) => category.slug === "salario");
    expect(salario?.keywords.length).toBeGreaterThan(0);
  });

  it("provisiona Outras Receitas e palavras-chave para contas antigas preservando personalizações", async () => {
    const id = await demoUserId();
    const state = await getDemoState();
    const salario = state.categories.find((category) => category.slug === "salario")!;
    salario.name = "Meu Salário";
    salario.keywords = [];
    state.categories = state.categories.filter(
      (category) => !["outros", "outras-receitas"].includes(category.slug),
    );
    const before = state.categories.length;

    const first = await listCategories(id);
    expect(first).toHaveLength(before + 2);
    expect(first.find((category) => category.slug === "outras-receitas")).toMatchObject({
      name: "Outras Receitas",
      kind: "INCOME",
      color: "#10b981",
      isDefault: true,
    });
    expect(first.find((category) => category.slug === "outros")?.kind).toBe("EXPENSE");
    // Preserva nome personalizado e faz backfill das palavras-chave padrão.
    expect(first.find((category) => category.slug === "salario")?.name).toBe("Meu Salário");
    expect(first.find((category) => category.slug === "salario")?.keywords.length).toBeGreaterThan(0);

    const second = await getCategories(id);
    expect(second).toHaveLength(before + 2);
    expect(second.filter((category) => category.slug === "outras-receitas")).toHaveLength(1);
  });
});

describe("PATCH e DELETE /api/categories/[id]", () => {
  beforeEach(() => {
    resetDemoState();
    h.user.id = "user-demo";
    h.revalidate.mockClear();
  });

  it("edita nome e cor preservando o slug interno", async () => {
    const target = (await categoriesBySlug()).get("alimentacao")!;
    const response = await patchCategoryRoute(
      jsonRequest(`/api/categories/${target.id}`, "PATCH", {
        name: "Mercado e Feira",
        color: "#EF4444",
      }),
      { params: Promise.resolve({ id: target.id }) },
    );
    expect(response.status).toBe(200);
    const body = (await response.json()) as { category: Category };
    expect(body.category).toMatchObject({
      id: target.id,
      name: "Mercado e Feira",
      color: "#ef4444",
      slug: "alimentacao",
    });
    expect(h.revalidate).toHaveBeenCalled();
    const state = await getDemoState();
    expect(state.auditLogs.some((log) => log.action === "category.update")).toBe(true);
    const listed = (await categoriesBySlug()).get("alimentacao")!;
    expect(listed.name).toBe("Mercado e Feira");
    expect(listed.color).toBe("#ef4444");
  });

  it("rejeita payload inválido, campo extra, cor inválida e nome duplicado", async () => {
    const target = (await categoriesBySlug()).get("alimentacao")!;
    const invalidPayloads: unknown[] = [
      {},
      { name: "" },
      { name: "   " },
      { name: "x".repeat(61) },
      { color: "vermelho" },
      { color: "#12345" },
      { name: "Válido", extra: true },
    ];
    for (const payload of invalidPayloads) {
      const response = await patchCategoryRoute(
        jsonRequest(`/api/categories/${target.id}`, "PATCH", payload),
        { params: Promise.resolve({ id: target.id }) },
      );
      expect(response.status, JSON.stringify(payload)).toBe(422);
    }

    // Nome duplicado (case-insensitive) → 409.
    for (const name of ["Outros", "OUTROS", "outros"]) {
      const response = await patchCategoryRoute(
        jsonRequest(`/api/categories/${target.id}`, "PATCH", { name }),
        { params: Promise.resolve({ id: target.id }) },
      );
      expect(response.status).toBe(409);
      const body = (await response.json()) as { code?: string };
      expect(body.code).toBe("DUPLICATE_CATEGORY");
    }
    expect((await categoriesBySlug()).get("alimentacao")!.name).toBe("Alimentação");
  });

  it("bloqueia CSRF sem Origin e impede edição por usuário sem vínculo (IDOR)", async () => {
    const id = await demoUserId();
    const target = (await categoriesBySlug()).get("alimentacao")!;

    const noOrigin = await patchCategoryRoute(
      jsonRequest(
        `/api/categories/${target.id}`,
        "PATCH",
        { name: "Sem Origem" },
        false,
      ),
      { params: Promise.resolve({ id: target.id }) },
    );
    expect(noOrigin.status).toBe(403);

    h.user.id = "intruso-sem-conta";
    const foreign = await patchCategoryRoute(
      jsonRequest(`/api/categories/${target.id}`, "PATCH", { name: "Invadida" }),
      { params: Promise.resolve({ id: target.id }) },
    );
    expect(foreign.status).toBe(404);
    h.user.id = id;
    expect((await categoriesBySlug()).get("alimentacao")!.name).toBe("Alimentação");
  });

  it("bloqueia exclusão de categorias padrão (incluindo Outros e Salário)", async () => {
    const map = await categoriesBySlug();
    for (const slug of ["outros", "outras-receitas", "salario", "compras-outros"]) {
      const target = map.get(slug)!;
      const response = await deleteCategoryRoute(
        jsonRequest(`/api/categories/${target.id}`, "DELETE"),
        { params: Promise.resolve({ id: target.id }) },
      );
      expect(response.status, slug).toBe(422);
      const body = (await response.json()) as { code?: string };
      expect(body.code).toBe("DEFAULT_CATEGORY");
    }
    const after = await categoriesBySlug();
    expect(after.has("outros")).toBe(true);
    expect(after.has("salario")).toBe(true);
  });

  it("exclui categoria customizada migrando transações e regras para Outros", async () => {
    const id = await demoUserId();
    const createResponse = await createCategoryRoute(
      jsonRequest("/api/categories", "POST", {
        name: "Academia Custom",
        color: "#112233",
        kind: "EXPENSE",
      }),
    );
    expect(createResponse.status).toBe(201);
    const custom = ((await createResponse.json()) as { category: Category }).category;
    expect(custom.isDefault).toBe(false);

    const outros = (await categoriesBySlug()).get("outros")!;
    const tx = await createTransaction(id, {
      type: "EXPENSE",
      description: "MENSALIDADE ACADEMIA CUSTOM",
      amount: 120,
      occurredAt: new Date().toISOString(),
      categoryId: custom.id,
      source: "MANUAL",
    });
    await upsertMerchantRule(id, {
      merchantKey: "academia custom",
      categorySlug: custom.slug,
      reimbursable: false,
    });

    const response = await deleteCategoryRoute(
      jsonRequest(`/api/categories/${custom.id}`, "DELETE"),
      { params: Promise.resolve({ id: custom.id }) },
    );
    expect(response.status).toBe(200);
    const body = (await response.json()) as {
      movedTransactions: number;
      movedRules: number;
      fallbackSlug: string;
      fallbackCategoryId: string;
      fallbackName: string;
    };
    expect(body.movedTransactions).toBe(1);
    expect(body.movedRules).toBe(1);
    expect(body.fallbackSlug).toBe("outros");
    expect(body.fallbackCategoryId).toBe(outros.id);
    expect(body.fallbackName).toBe("Outros");

    const after = await categoriesBySlug();
    expect(after.has(custom.slug)).toBe(false);
    expect(after.has("outros")).toBe(true);
    expect(after.size).toBe(13);

    const movedTx = (await getTransactions(id)).find((item) => item.id === tx.id)!;
    expect(movedTx.categoryId).toBe(outros.id);
    expect(movedTx.category?.slug).toBe("outros");
    const rules = await getMerchantRules(id);
    expect(rules.find((rule) => rule.merchantKey === "academia custom")?.categorySlug).toBe("outros");

    const state = await getDemoState();
    expect(state.auditLogs.some((log) => log.action === "category.delete")).toBe(true);
    expect(h.revalidate).toHaveBeenCalled();
  });

  it("retorna 404 para categoria inexistente ou usuário sem vínculo (IDOR)", async () => {
    const id = await demoUserId();
    const createResponse = await createCategoryRoute(
      jsonRequest("/api/categories", "POST", {
        name: "Temporária",
        color: "#223344",
        kind: "EXPENSE",
      }),
    );
    const custom = ((await createResponse.json()) as { category: Category }).category;

    h.user.id = "intruso-sem-conta";
    const foreign = await deleteCategoryRoute(
      jsonRequest(`/api/categories/${custom.id}`, "DELETE"),
      { params: Promise.resolve({ id: custom.id }) },
    );
    expect(foreign.status).toBe(404);
    h.user.id = id;
    expect((await categoriesBySlug()).has(custom.slug)).toBe(true);

    const missing = await deleteCategoryRoute(
      jsonRequest("/api/categories/nao-existe", "DELETE"),
      { params: Promise.resolve({ id: "nao-existe" }) },
    );
    expect(missing.status).toBe(404);
  });

  it("mantém atualização direta do repositório restrita ao usuário", async () => {
    const target = (await categoriesBySlug()).get("outros")!;
    const result = await updateCategory("intruso-sem-conta", target.id, { name: "Hack" });
    expect(result).toEqual({ ok: false, code: "NOT_FOUND" });
  });
});

describe("reclassificação individual e em lote de lançamentos", () => {
  beforeEach(async () => {
    resetDemoState();
    h.user.id = "user-demo";
    h.revalidate.mockClear();
    const state = await getDemoState();
    await resetFinancialData(state.users[0]!.id);
  });

  async function seedTransactions() {
    const id = await demoUserId();
    const map = await categoriesBySlug();
    const now = new Date().toISOString();
    const tx1 = await createTransaction(id, {
      type: "EXPENSE",
      description: "COMPRA MERCADO CENTRAL",
      merchant: "Mercado Central",
      amount: 100,
      occurredAt: now,
      categoryId: map.get("alimentacao")!.id,
      source: "PDF",
    });
    const tx2 = await createTransaction(id, {
      type: "EXPENSE",
      description: "COMPRA MERCADO CENTRAL",
      merchant: "Mercado Central",
      amount: 50,
      occurredAt: now,
      categoryId: map.get("alimentacao")!.id,
      source: "PDF",
    });
    const tx3 = await createTransaction(id, {
      type: "EXPENSE",
      description: "UBER TRIP",
      merchant: "Uber",
      amount: 30,
      occurredAt: now,
      categoryId: map.get("deslocamento-uber")!.id,
      source: "PDF",
    });
    return { id, map, tx1, tx2, tx3 };
  }

  it("PATCH /api/transactions/[id] altera categoria, memoriza MerchantRule e recalcula o Dashboard", async () => {
    const { id, map, tx1 } = await seedTransactions();
    const outros = map.get("outros")!;

    const before = await getDashboardData(id);
    expect(before.series.byCategory.find((slice) => slice.name === "Alimentação")?.value).toBe(150);
    expect(before.series.byCategory.find((slice) => slice.name === "Deslocamento Uber")?.value).toBe(30);
    expect(before.series.byCategory.some((slice) => slice.name === "Outros")).toBe(false);

    const response = await patchTransactionRoute(
      jsonRequest(`/api/transactions/${tx1.id}`, "PATCH", {
        categoryId: outros.id,
        memorizeRule: true,
      }),
      { params: Promise.resolve({ id: tx1.id }) },
    );
    expect(response.status).toBe(200);
    const body = (await response.json()) as {
      ok: boolean;
      ruleSaved: boolean;
      transaction: { categoryId: string; category: { slug: string } };
    };
    expect(body.ok).toBe(true);
    expect(body.ruleSaved).toBe(true);
    expect(body.transaction.categoryId).toBe(outros.id);
    expect(body.transaction.category.slug).toBe("outros");

    const rules = await getMerchantRules(id);
    const rule = rules.find(
      (item) => item.merchantKey === normalizeMerchantKey("Mercado Central"),
    );
    expect(rule).toMatchObject({ categorySlug: "outros", isReimbursable: false });
    expect(h.revalidate).toHaveBeenCalled();

    const after = await getDashboardData(id);
    const breakdown = Object.fromEntries(after.series.byCategory.map((slice) => [slice.name, slice.value]));
    expect(breakdown["Outros"]).toBe(100);
    expect(breakdown["Alimentação"]).toBe(50);
    expect(breakdown["Deslocamento Uber"]).toBe(30);
    expect(Object.values(breakdown).reduce((acc, value) => acc + value, 0)).toBe(180);
  });

  it("PATCH /api/transactions/[id] valida categoria, campos extras, inexistente e CSRF", async () => {
    const { map, tx1 } = await seedTransactions();
    const outros = map.get("outros")!;

    const invalidCategory = await patchTransactionRoute(
      jsonRequest(`/api/transactions/${tx1.id}`, "PATCH", { categoryId: "cat-inexistente" }),
      { params: Promise.resolve({ id: tx1.id }) },
    );
    expect(invalidCategory.status).toBe(422);

    const extraField = await patchTransactionRoute(
      jsonRequest(`/api/transactions/${tx1.id}`, "PATCH", {
        categoryId: outros.id,
        desconhecido: true,
      }),
      { params: Promise.resolve({ id: tx1.id }) },
    );
    expect(extraField.status).toBe(422);

    const missing = await patchTransactionRoute(
      jsonRequest("/api/transactions/nao-existe", "PATCH", { categoryId: outros.id }),
      { params: Promise.resolve({ id: "nao-existe" }) },
    );
    expect(missing.status).toBe(404);

    const noOrigin = await patchTransactionRoute(
      jsonRequest(`/api/transactions/${tx1.id}`, "PATCH", { categoryId: outros.id }, false),
      { params: Promise.resolve({ id: tx1.id }) },
    );
    expect(noOrigin.status).toBe(403);

    // Sem memorizeRule não cria regra.
    const withoutRule = await patchTransactionRoute(
      jsonRequest(`/api/transactions/${tx1.id}`, "PATCH", { categoryId: outros.id }),
      { params: Promise.resolve({ id: tx1.id }) },
    );
    expect(withoutRule.status).toBe(200);
    const body = (await withoutRule.json()) as { ruleSaved: boolean };
    expect(body.ruleSaved).toBe(false);
    expect(await getMerchantRules(await demoUserId())).toHaveLength(0);
  });

  it("PATCH /api/transactions/bulk-category atualiza em lote, memoriza regras e recalcula o Dashboard", async () => {
    const { id, map, tx2, tx3 } = await seedTransactions();
    const outros = map.get("outros")!;
    const rulesBefore = await getMerchantRules(id);
    expect(rulesBefore).toHaveLength(0);

    const response = await bulkCategoryRoute(
      jsonRequest("/api/transactions/bulk-category", "PATCH", {
        transactionIds: [tx2.id, tx3.id],
        categoryId: outros.id,
        memorizeRules: true,
      }),
    );
    expect(response.status).toBe(200);
    const body = (await response.json()) as {
      ok: boolean;
      updated: number;
      rulesSaved: number;
      category: Category;
    };
    expect(body.ok).toBe(true);
    expect(body.updated).toBe(2);
    expect(body.rulesSaved).toBe(2);
    expect(body.category.slug).toBe("outros");

    const transactions = await getTransactions(id);
    expect(transactions.find((tx) => tx.id === tx2.id)?.category?.slug).toBe("outros");
    expect(transactions.find((tx) => tx.id === tx3.id)?.category?.slug).toBe("outros");

    const rules = await getMerchantRules(id);
    expect(rules).toHaveLength(2);
    expect(rules.find((rule) => rule.merchantKey === "mercado central")?.categorySlug).toBe("outros");
    expect(rules.find((rule) => rule.merchantKey === "uber")?.categorySlug).toBe("outros");

    const dashboard = await getDashboardData(id);
    const breakdown = Object.fromEntries(
      dashboard.series.byCategory.map((slice) => [slice.name, slice.value]),
    );
    expect(breakdown["Outros"]).toBe(80);
    expect(breakdown["Alimentação"]).toBe(100);
    expect(breakdown["Deslocamento Uber"]).toBeUndefined();
    expect(Object.values(breakdown).reduce((acc, value) => acc + value, 0)).toBe(180);

    const state = await getDemoState();
    expect(state.auditLogs.some((log) => log.action === "transaction.bulk_category")).toBe(true);
    expect(h.revalidate).toHaveBeenCalled();
  });

  it("PATCH /api/transactions/bulk-category valida payload, categoria, IDs e CSRF", async () => {
    const { map, tx1, tx2 } = await seedTransactions();
    const outros = map.get("outros")!;

    const empty = await bulkCategoryRoute(
      jsonRequest("/api/transactions/bulk-category", "PATCH", {
        transactionIds: [],
        categoryId: outros.id,
      }),
    );
    expect(empty.status).toBe(422);

    const extra = await bulkCategoryRoute(
      jsonRequest("/api/transactions/bulk-category", "PATCH", {
        transactionIds: [tx1.id],
        categoryId: outros.id,
        extra: true,
      }),
    );
    expect(extra.status).toBe(422);

    const invalidCategory = await bulkCategoryRoute(
      jsonRequest("/api/transactions/bulk-category", "PATCH", {
        transactionIds: [tx1.id],
        categoryId: "cat-inexistente",
      }),
    );
    expect(invalidCategory.status).toBe(422);

    const missingTx = await bulkCategoryRoute(
      jsonRequest("/api/transactions/bulk-category", "PATCH", {
        transactionIds: [tx1.id, "tx-nao-existe"],
        categoryId: outros.id,
      }),
    );
    expect(missingTx.status).toBe(404);
    // Nenhuma atualização parcial quando um ID não pertence à conta.
    const afterFailure = await getTransactions(await demoUserId());
    expect(afterFailure.find((tx) => tx.id === tx1.id)?.categoryId).toBe(map.get("alimentacao")!.id);

    const noOrigin = await bulkCategoryRoute(
      jsonRequest(
        "/api/transactions/bulk-category",
        "PATCH",
        { transactionIds: [tx1.id, tx2.id], categoryId: outros.id },
        false,
      ),
    );
    expect(noOrigin.status).toBe(403);
  });
});

describe("cadastro de categorias de Entrada (INCOME) e Saída (EXPENSE)", () => {
  beforeEach(() => {
    resetDemoState();
    h.user.id = "user-demo";
    h.revalidate.mockClear();
  });

  it("cria categorias INCOME e EXPENSE com keywords normalizadas, auditoria e revalidação", async () => {
    const incomeResponse = await createCategoryRoute(
      jsonRequest("/api/categories", "POST", {
        name: "Consultoria Extra",
        kind: "INCOME",
        color: "#0EA5E9",
        keywords: ["Consultoria", "Assessoria Técnica", "consultoria"],
      }),
    );
    expect(incomeResponse.status).toBe(201);
    const income = ((await incomeResponse.json()) as { ok: boolean; category: Category }).category;
    expect(income).toMatchObject({
      name: "Consultoria Extra",
      slug: "consultoria-extra",
      kind: "INCOME",
      color: "#0ea5e9",
      icon: "Tag",
      isDefault: false,
    });
    expect(income.keywords).toEqual(["consultoria", "assessoria tecnica"]);

    const expenseResponse = await createCategoryRoute(
      jsonRequest("/api/categories", "POST", {
        name: "Educação e Cursos",
        kind: "EXPENSE",
        keywords: ["udemy", "alura", "curso online"],
      }),
    );
    expect(expenseResponse.status).toBe(201);
    const expense = ((await expenseResponse.json()) as { ok: boolean; category: Category }).category;
    expect(expense).toMatchObject({
      name: "Educação e Cursos",
      slug: "educacao-e-cursos",
      kind: "EXPENSE",
      color: "#64748b",
      isDefault: false,
    });
    expect(expense.keywords).toEqual(["udemy", "alura", "curso online"]);

    const id = await demoUserId();
    const listed = await listCategories(id);
    expect(listed).toHaveLength(15);
    expect(listed.find((item) => item.id === income.id)).toMatchObject({
      kind: "INCOME",
      keywords: ["consultoria", "assessoria tecnica"],
    });
    expect(listed.find((item) => item.id === expense.id)).toMatchObject({
      kind: "EXPENSE",
      keywords: ["udemy", "alura", "curso online"],
    });

    expect(h.revalidate).toHaveBeenCalledTimes(2);
    const state = await getDemoState();
    const logs = state.auditLogs.filter((log) => log.action === "category.create");
    expect(logs).toHaveLength(2);
    expect(logs.every((log) => log.userId === id)).toBe(true);
    const incomeLog = logs.find(
      (log) => (log.metadata as { slug?: string } | null)?.slug === "consultoria-extra",
    );
    expect(incomeLog?.metadata).toMatchObject({
      id: income.id,
      slug: "consultoria-extra",
      kind: "INCOME",
      keywords: 2,
    });
    const expenseLog = logs.find(
      (log) => (log.metadata as { slug?: string } | null)?.slug === "educacao-e-cursos",
    );
    expect(expenseLog?.metadata).toMatchObject({
      id: expense.id,
      slug: "educacao-e-cursos",
      kind: "EXPENSE",
      keywords: 3,
    });
  });

  it("aplica cor padrão automática por tipo e gera slug único com sufixo incremental", async () => {
    const created: Category[] = [];
    for (const [name, kind] of [
      ["Curso 1", "INCOME"],
      ["Curso-1", "INCOME"],
      ["Curso_1", "EXPENSE"],
    ] as const) {
      const response = await createCategoryRoute(
        jsonRequest("/api/categories", "POST", { name, kind }),
      );
      expect(response.status, name).toBe(201);
      created.push(((await response.json()) as { category: Category }).category);
    }
    expect(created.map((category) => category.slug)).toEqual([
      "curso-1",
      "curso-1-2",
      "curso-1-3",
    ]);
    // Cor automática por tipo quando não enviada.
    expect(created[0]?.color).toBe("#10b981");
    expect(created[2]?.color).toBe("#64748b");
    expect(created.every((category) => category.isDefault === false)).toBe(true);
    expect(created[0]?.keywords).toEqual([]);
    expect(created[2]?.keywords).toEqual([]);
    expect(new Set(created.map((category) => category.id)).size).toBe(3);
  });

  it("rejeita duplicidade case-insensitive (409), payload inválido/extra (422) e keywords inválidas", async () => {
    // Duplicidade contra categoria padrão e contra categoria recém-criada.
    for (const name of ["Outras Receitas", "OUTRAS RECEITAS", "salário e proventos"]) {
      const response = await createCategoryRoute(
        jsonRequest("/api/categories", "POST", { name, kind: "INCOME" }),
      );
      expect(response.status, name).toBe(409);
      const body = (await response.json()) as { code?: string };
      expect(body.code).toBe("DUPLICATE_CATEGORY");
    }

    const first = await createCategoryRoute(
      jsonRequest("/api/categories", "POST", { name: "Freelas", kind: "INCOME" }),
    );
    expect(first.status).toBe(201);
    const duplicate = await createCategoryRoute(
      jsonRequest("/api/categories", "POST", { name: "  freelas  ", kind: "EXPENSE" }),
    );
    expect(duplicate.status).toBe(409);
    expect(((await duplicate.json()) as { code?: string }).code).toBe("DUPLICATE_CATEGORY");

    const tooManyKeywords = Array.from({ length: 21 }, (_, index) => `termo${index}`);
    const invalidPayloads: unknown[] = [
      {},
      { name: "Sem Tipo" },
      { name: "Tipo Inválido", kind: "BOTH" },
      { name: "Tipo Minúsculo", kind: "income" },
      { name: "", kind: "INCOME" },
      { name: "   ", kind: "INCOME" },
      { name: "x".repeat(61), kind: "INCOME" },
      { name: "Cor Ruim", kind: "EXPENSE", color: "vermelho" },
      { name: "Cor Curta", kind: "EXPENSE", color: "#fff" },
      { name: "Campo Extra", kind: "EXPENSE", extra: true },
      { name: "Keyword Curta", kind: "EXPENSE", keywords: ["a"] },
      { name: "Keyword Longa", kind: "EXPENSE", keywords: ["x".repeat(41)] },
      { name: "Muitas Keywords", kind: "EXPENSE", keywords: tooManyKeywords },
      { name: "Keyword Não Texto", kind: "EXPENSE", keywords: [123] },
      { name: "Keywords Não Array", kind: "EXPENSE", keywords: "udemy" },
    ];
    for (const payload of invalidPayloads) {
      const response = await createCategoryRoute(
        jsonRequest("/api/categories", "POST", payload),
      );
      expect(response.status, JSON.stringify(payload)).toBe(422);
    }
    // Nenhuma criação parcial ocorreu.
    const listed = await listCategories(await demoUserId());
    expect(listed).toHaveLength(14);
    expect(listed.filter((category) => category.slug === "freelas")).toHaveLength(1);
  });

  it("bloqueia CSRF sem Origin e isola criação por userId (IDOR)", async () => {
    const noOrigin = await createCategoryRoute(
      jsonRequest(
        "/api/categories",
        "POST",
        { name: "Sem Origem", kind: "INCOME" },
        false,
      ),
    );
    expect(noOrigin.status).toBe(403);

    h.user.id = "intruso-sem-conta";
    const foreign = await createCategoryRoute(
      jsonRequest("/api/categories", "POST", { name: "Invasora", kind: "EXPENSE" }),
    );
    expect(foreign.status).toBe(404);
    expect(((await foreign.json()) as { code?: string }).code).toBe("NOT_FOUND");

    h.user.id = "user-demo";
    const listed = await listCategories(await demoUserId());
    expect(listed.some((category) => category.name === "Invasora")).toBe(false);
    expect(listed).toHaveLength(13);
    expect(h.revalidate).not.toHaveBeenCalled();
  });

  it("PATCH /api/categories/[id] atualiza apenas as palavras-chave quando enviadas", async () => {
    const target = (await categoriesBySlug()).get("alimentacao")!;
    const response = await patchCategoryRoute(
      jsonRequest(`/api/categories/${target.id}`, "PATCH", {
        keywords: ["Feira Orgânica", "HORTIFRUTI", "feira organica"],
      }),
      { params: Promise.resolve({ id: target.id }) },
    );
    expect(response.status).toBe(200);
    const body = (await response.json()) as { category: Category };
    expect(body.category.name).toBe(target.name);
    expect(body.category.color).toBe(target.color);
    expect(body.category.keywords).toEqual(["feira organica", "hortifruti"]);
    expect((await categoriesBySlug()).get("alimentacao")?.keywords).toEqual([
      "feira organica",
      "hortifruti",
    ]);

    const tooMany = await patchCategoryRoute(
      jsonRequest(`/api/categories/${target.id}`, "PATCH", {
        keywords: Array.from({ length: 21 }, (_, index) => `termo${index}`),
      }),
      { params: Promise.resolve({ id: target.id }) },
    );
    expect(tooMany.status).toBe(422);
  });

  it("categoriza automaticamente por palavras-chave personalizadas de INCOME e EXPENSE", async () => {
    const id = await demoUserId();
    const incomeResponse = await createCategoryRoute(
      jsonRequest("/api/categories", "POST", {
        name: "Consultoria Extra",
        kind: "INCOME",
        keywords: ["consultoria", "assessoria"],
      }),
    );
    const income = ((await incomeResponse.json()) as { category: Category }).category;
    const expenseResponse = await createCategoryRoute(
      jsonRequest("/api/categories", "POST", {
        name: "Educação e Cursos",
        kind: "EXPENSE",
        keywords: ["udemy", "alura", "curso online"],
      }),
    );
    const expense = ((await expenseResponse.json()) as { category: Category }).category;
    const categories = await getCategories(id);

    // Receita: keyword personalizada vence o dicionário padrão ("pix recebido" → Reembolsos).
    const incomeMatch = categorize({
      description: "PIX RECEBIDO CONSULTORIA ACME",
      amount: 2500,
      type: "INCOME",
      categories,
    });
    expect(incomeMatch).toMatchObject({
      categorySlug: income.slug,
      categoryName: "Consultoria Extra",
      matchedBy: "keyword",
      isReimbursable: false,
    });

    // Despesa: keyword personalizada.
    const expenseMatch = categorize({
      description: "UDEMY CURSO ONLINE DE FINANCAS",
      amount: 89.9,
      type: "EXPENSE",
      categories,
    });
    expect(expenseMatch).toMatchObject({
      categorySlug: expense.slug,
      categoryName: "Educação e Cursos",
      matchedBy: "keyword",
    });

    // Prioridade sobre o dicionário padrão (mesmo termo "amazon" de Compras e Outros).
    const overrideResponse = await createCategoryRoute(
      jsonRequest("/api/categories", "POST", {
        name: "Cursos e Livros",
        kind: "EXPENSE",
        keywords: ["amazon"],
      }),
    );
    const override = ((await overrideResponse.json()) as { category: Category }).category;
    const overridden = categorize({
      description: "AMAZON CURSO DE PYTHON",
      amount: 120,
      type: "EXPENSE",
      categories: await getCategories(id),
    });
    expect(overridden.categorySlug).toBe(override.slug);

    // Sem correspondência: fallback seguro por fluxo.
    const incomeFallback = categorize({
      description: "ZZZ QQQ WWW",
      amount: 300,
      type: "INCOME",
      categories,
    });
    expect(incomeFallback).toMatchObject({
      categorySlug: "outras-receitas",
      categoryName: "Outras Receitas",
      matchedBy: "fallback",
      isReimbursable: false,
    });
    const expenseFallback = categorize({
      description: "ZZZ QQQ WWW",
      amount: 45,
      type: "EXPENSE",
      categories,
    });
    expect(expenseFallback).toMatchObject({
      categorySlug: "outros",
      categoryName: "Outros",
      matchedBy: "fallback",
    });
  });

  it("MerchantRule tem prioridade, mas regras de saída são ignoradas no fluxo de entrada (e vice-versa)", async () => {
    const categories = await getCategories(await demoUserId());
    const ruleKey = normalizeMerchantKey("ACME CONSULTORIA");
    const incomeRule = categorize({
      description: "ACME CONSULTORIA",
      amount: 1000,
      type: "INCOME",
      categories,
      merchantRules: [
        { merchantKey: ruleKey, categorySlug: "salario", isReimbursable: false, hits: 3 },
      ],
    });
    expect(incomeRule.categorySlug).toBe("salario");
    expect(incomeRule.matchedBy).toBe("rule");

    // Regra de despesa não pode classificar uma receita.
    const expenseRuleInIncome = categorize({
      description: "ACME CONSULTORIA",
      amount: 1000,
      type: "INCOME",
      categories,
      merchantRules: [
        { merchantKey: ruleKey, categorySlug: "alimentacao", isReimbursable: true, hits: 2 },
      ],
    });
    expect(expenseRuleInIncome.categorySlug).toBe("outras-receitas");
    expect(expenseRuleInIncome.matchedBy).toBe("fallback");
    expect(expenseRuleInIncome.isReimbursable).toBe(false);

    // Regra de receita não pode classificar uma despesa.
    const incomeRuleInExpense = categorize({
      description: "ACME CONSULTORIA",
      amount: 1000,
      type: "EXPENSE",
      categories,
      merchantRules: [
        { merchantKey: ruleKey, categorySlug: "salario", isReimbursable: false, hits: 2 },
      ],
    });
    expect(incomeRuleInExpense.categorySlug).toBe("outros");
    expect(incomeRuleInExpense.matchedBy).toBe("fallback");

    // Palavra-chave de receita não captura despesa, e vice-versa.
    await createCategoryRoute(
      jsonRequest("/api/categories", "POST", {
        name: "Aluguel Recebido",
        kind: "INCOME",
        keywords: ["aluguel recebido"],
      }),
    );
    const updatedCategories = await getCategories(await demoUserId());
    const income = categorize({
      description: "PIX RECEBIDO ALUGUEL RECEBIDO",
      amount: 2000,
      type: "INCOME",
      categories: updatedCategories,
    });
    expect(income.categorySlug).toBe("aluguel-recebido");
    // No fluxo de despesa a mesma descrição não usa a categoria INCOME.
    const expense = categorize({
      description: "PIX RECEBIDO ALUGUEL RECEBIDO",
      amount: 2000,
      type: "EXPENSE",
      categories: updatedCategories,
    });
    expect(expense.categorySlug).not.toBe("aluguel-recebido");
    expect(expense.categorySlug).toBe("outros");
  });

  it("exclui categoria INCOME customizada migrando transações e regras para Outras Receitas", async () => {
    const id = await demoUserId();
    const createResponse = await createCategoryRoute(
      jsonRequest("/api/categories", "POST", {
        name: "Consultoria Extra",
        kind: "INCOME",
        keywords: ["consultoria"],
      }),
    );
    expect(createResponse.status).toBe(201);
    const custom = ((await createResponse.json()) as { category: Category }).category;
    const outrasReceitas = (await categoriesBySlug()).get("outras-receitas")!;
    const outros = (await categoriesBySlug()).get("outros")!;

    const tx = await createTransaction(id, {
      type: "INCOME",
      description: "PIX RECEBIDO CONSULTORIA ACME",
      amount: 2500,
      occurredAt: new Date().toISOString(),
      categoryId: custom.id,
      source: "MANUAL",
    });
    await upsertMerchantRule(id, {
      merchantKey: normalizeMerchantKey("ACME Consultoria"),
      categorySlug: custom.slug,
      reimbursable: false,
    });

    const response = await deleteCategoryRoute(
      jsonRequest(`/api/categories/${custom.id}`, "DELETE"),
      { params: Promise.resolve({ id: custom.id }) },
    );
    expect(response.status).toBe(200);
    const body = (await response.json()) as {
      movedTransactions: number;
      movedRules: number;
      fallbackSlug: string;
      fallbackCategoryId: string;
      fallbackName: string;
      message: string;
    };
    expect(body.movedTransactions).toBe(1);
    expect(body.movedRules).toBe(1);
    expect(body.fallbackSlug).toBe("outras-receitas");
    expect(body.fallbackCategoryId).toBe(outrasReceitas.id);
    expect(body.fallbackCategoryId).not.toBe(outros.id);
    expect(body.fallbackName).toBe("Outras Receitas");
    expect(body.message).toContain("Outras Receitas");

    const after = await categoriesBySlug();
    expect(after.has(custom.slug)).toBe(false);
    expect(after.has("outras-receitas")).toBe(true);
    expect(after.size).toBe(13);

    const movedTx = (await getTransactions(id)).find((item) => item.id === tx.id)!;
    expect(movedTx.type).toBe("INCOME");
    expect(movedTx.categoryId).toBe(outrasReceitas.id);
    expect(movedTx.category?.slug).toBe("outras-receitas");
    expect(movedTx.category?.kind).toBe("INCOME");
    const rules = await getMerchantRules(id);
    expect(
      rules.find((rule) => rule.merchantKey === normalizeMerchantKey("ACME Consultoria"))
        ?.categorySlug,
    ).toBe("outras-receitas");

    const state = await getDemoState();
    expect(
      state.auditLogs.some(
        (log) =>
          log.action === "category.delete" &&
          (log.metadata as { fallbackSlug?: string } | null)?.fallbackSlug === "outras-receitas",
      ),
    ).toBe(true);
    expect(h.revalidate).toHaveBeenCalled();
  });
});
