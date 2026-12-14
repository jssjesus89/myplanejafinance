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
    expect(DEFAULT_CATEGORIES).toHaveLength(12);
    expect(DEFAULT_CATEGORIES.filter((category) => category.slug === "outros")).toHaveLength(1);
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

  it("novas contas recebem as 12 categorias padrão, incluindo Outros", async () => {
    const state = await getDemoState();
    expect(state.categories).toHaveLength(12);
    expect(state.categories.some((category) => category.slug === "outros")).toBe(true);
  });
});

describe("PATCH e DELETE /api/categories/[id]", () => {
  beforeEach(() => {
    resetDemoState();
    h.user.id = "user-demo";
    h.revalidate.mockClear();
  });

  it("edita nome e cor preservando o slug interno", async () => {
    const id = await demoUserId();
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
    const id = await demoUserId();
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
    const id = await demoUserId();
    const map = await categoriesBySlug();
    for (const slug of ["outros", "salario", "compras-outros"]) {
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
    };
    expect(body.movedTransactions).toBe(1);
    expect(body.movedRules).toBe(1);
    expect(body.fallbackSlug).toBe("outros");
    expect(body.fallbackCategoryId).toBe(outros.id);

    const after = await categoriesBySlug();
    expect(after.has(custom.slug)).toBe(false);
    expect(after.has("outros")).toBe(true);
    expect(after.size).toBe(12);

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
      jsonRequest("/api/categories", "POST", { name: "Temporária", color: "#223344" }),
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
