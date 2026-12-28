import { beforeEach, describe, expect, it, vi } from "vitest";

const h = vi.hoisted(() => ({
  user: { id: "user-demo" } as { id: string } | null,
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
        { ok: false, error: "Requisição bloqueada pela política de origem.", code: "CSRF_REJECTED" },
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
      if (!text) {
        return {
          ok: false as const,
          status: 400 as const,
          code: "INVALID_BODY" as const,
          message: "Corpo inválido.",
        };
      }
      return { ok: true as const, data: JSON.parse(text) };
    } catch {
      return {
        ok: false as const,
        status: 400 as const,
        code: "INVALID_BODY" as const,
        message: "Corpo inválido.",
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
      { status: 429, headers: { "Retry-After": String(Math.max(1, result.retryAfterSeconds)) } },
    ),
  clientIpHash: () => "test-ip-hash",
}));

import {
  DELETE as deleteWorkspaceRoute,
  GET as getWorkspacesRoute,
  PATCH as patchWorkspaceRoute,
  POST as createWorkspaceRoute,
} from "@/app/api/bi/workspaces/route";
import {
  DELETE as deleteBookmarkRoute,
  GET as getBookmarksRoute,
  PATCH as patchBookmarkRoute,
  POST as createBookmarkRoute,
} from "@/app/api/bi/bookmarks/route";
import { getDemoState, resetDemoState } from "@/lib/demo-store";
import { clearRateLimitMemory } from "@/lib/auth/rate-limit";
import {
  createDefaultBiLayouts,
  createDefaultBiFilters,
  pickPersistedBiFilters,
} from "@/lib/bi/filter-schema";
import { validateBiLayouts } from "@/lib/bi/layout-validation";

const ORIGIN = "http://localhost:3000";

function req(url: string, method: string, body?: unknown, headers: Record<string, string> = {}) {
  const finalHeaders: Record<string, string> = {
    origin: ORIGIN,
    ...headers,
  };
  if (body !== undefined) finalHeaders["content-type"] = "application/json";
  return new Request(`${ORIGIN}${url}`, {
    method,
    headers: finalHeaders,
    body: body === undefined ? undefined : JSON.stringify(body),
  });
}

async function json(response: Response) {
  return (await response.json()) as Record<string, any>;
}

async function createWorkspace(overrides: Record<string, unknown> = {}) {
  return createWorkspaceRoute(
    req("/api/bi/workspaces", "POST", {
      name: "Painel executivo",
      visibleWidgets: ["kpiIncome", "waterfall", "pivot"],
      layout: createDefaultBiLayouts(),
      ...overrides,
    }),
  );
}

describe("layout BI — validação Zod strict + validateLayoutInput", () => {
  it("valida o layout padrão e normaliza coordenadas fora dos limites", () => {
    const defaults = createDefaultBiLayouts();
    expect(validateBiLayouts(defaults)).toEqual(defaults);
    const outOfBounds = {
      ...defaults,
      lg: defaults.lg.map((item) => (item.i === "kpiIncome" ? { ...item, x: 11, w: 9 } : item)),
    };
    const normalized = validateBiLayouts(outOfBounds);
    expect(normalized).not.toBeNull();
    const clamped = normalized!.lg.find((item) => item.i === "kpiIncome")!;
    expect(clamped.w).toBeLessThanOrEqual(12);
    expect(clamped.x + clamped.w).toBeLessThanOrEqual(12);
  });

  it("rejeita chaves extras, ids desconhecidos, duplicidades e coordenadas negativas", () => {
    const defaults = createDefaultBiLayouts();
    expect(
      validateBiLayouts({ ...defaults, extra: true }),
    ).toBeNull();
    expect(
      validateBiLayouts({
        ...defaults,
        lg: defaults.lg.map((item, index) => (index === 0 ? { ...item, evil: "x" } : item)),
      }),
    ).toBeNull();
    expect(
      validateBiLayouts({
        ...defaults,
        lg: defaults.lg.map((item, index) => (index === 0 ? { ...item, i: "unknownWidget" } : item)),
      }),
    ).toBeNull();
    expect(
      validateBiLayouts({
        ...defaults,
        lg: [...defaults.lg, { ...defaults.lg[0]! }],
      }),
    ).toBeNull();
    expect(
      validateBiLayouts({
        ...defaults,
        lg: defaults.lg.map((item, index) => (index === 0 ? { ...item, x: -1 } : item)),
      }),
    ).toBeNull();
  });
});

describe("API /api/bi/workspaces e /api/bi/bookmarks — segurança e persistência", () => {
  beforeEach(() => {
    resetDemoState();
    clearRateLimitMemory();
    h.user = { id: "user-demo" };
  });

  it("exige autenticação e bloqueia CSRF antes de qualquer efeito", async () => {
    h.user = null;
    const unauth = await getWorkspacesRoute();
    expect(unauth.status).toBe(401);
    h.user = { id: "user-demo" };

    const noOrigin = await createWorkspaceRoute(
      new Request(`${ORIGIN}/api/bi/workspaces`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ name: "x", visibleWidgets: ["kpiIncome"], layout: createDefaultBiLayouts() }),
      }),
    );
    expect(noOrigin.status).toBe(403);
    expect((await json(noOrigin)).code).toBe("CSRF_BLOCKED");

    const crossSite = await createWorkspaceRoute(
      req("/api/bi/workspaces", "POST", {
        name: "x",
        visibleWidgets: ["kpiIncome"],
        layout: createDefaultBiLayouts(),
      }, { "sec-fetch-site": "cross-site" }),
    );
    expect(crossSite.status).toBe(403);
    expect((await json(crossSite)).code).toBe("CSRF_REJECTED");

    const state = await getDemoState();
    expect(state.biWorkspaces).toHaveLength(0);
  });

  it("cria, lista, atualiza e exclui workspaces com isDefault único e escopo por userId (anti-IDOR)", async () => {
    const first = await createWorkspace({ name: "Painel A" });
    expect(first.status).toBe(201);
    const ws1 = (await json(first)).workspace;
    expect(ws1).toMatchObject({ name: "Painel A", isDefault: true });
    expect(ws1.layout).toEqual(createDefaultBiLayouts());

    const second = await createWorkspace({ name: "Painel B", isDefault: true });
    expect(second.status).toBe(201);
    const ws2 = (await json(second)).workspace;
    expect(ws2.isDefault).toBe(true);

    const listed = await getWorkspacesRoute();
    expect(listed.status).toBe(200);
    const body = await json(listed);
    expect(body.workspaces).toHaveLength(2);
    expect(body.workspaces.find((w: any) => w.id === ws1.id).isDefault).toBe(false);
    expect(body.workspaces.find((w: any) => w.id === ws2.id).isDefault).toBe(true);

    const newLayout = createDefaultBiLayouts();
    newLayout.lg = newLayout.lg.map((item) => (item.i === "pivot" ? { ...item, x: 0, y: 30, w: 8, h: 9 } : item));
    const patched = await patchWorkspaceRoute(
      req("/api/bi/workspaces", "PATCH", {
        id: ws1.id,
        name: "Painel A editado",
        visibleWidgets: ["kpiIncome", "pivot"],
        layout: newLayout,
        isDefault: true,
      }),
    );
    expect(patched.status).toBe(200);
    const patchedBody = (await json(patched)).workspace;
    expect(patchedBody).toMatchObject({ name: "Painel A editado", isDefault: true });
    expect(patchedBody.layout.lg.find((item: any) => item.i === "pivot")).toMatchObject({ w: 8, h: 9 });
    expect(patchedBody.visibleWidgets).toEqual(["kpiIncome", "pivot"]);

    // Outro usuário não enxerga nem altera/exclui o workspace (anti-IDOR).
    h.user = { id: "user-intruso" };
    expect((await json(await getWorkspacesRoute())).workspaces).toHaveLength(0);
    const idorPatch = await patchWorkspaceRoute(
      req("/api/bi/workspaces", "PATCH", { id: ws1.id, name: "Hackeado" }),
    );
    expect(idorPatch.status).toBe(404);
    const idorDelete = await deleteWorkspaceRoute(
      req("/api/bi/workspaces", "DELETE", { id: ws1.id }),
    );
    expect(idorDelete.status).toBe(404);
    expect((await getDemoState()).biWorkspaces.find((w) => w.id === ws1.id)!.name).toBe("Painel A editado");

    // Dono exclui normalmente (via query string id também é aceito).
    h.user = { id: "user-demo" };
    const deleted = await deleteWorkspaceRoute(
      req(`/api/bi/workspaces?id=${encodeURIComponent(ws1.id)}`, "DELETE"),
    );
    expect(deleted.status).toBe(200);
    const afterDelete = await json(await getWorkspacesRoute());
    expect(afterDelete.workspaces.map((w: any) => w.id)).toEqual([ws2.id]);
  });

  it("rejeita JSON fora do schema strict e payload acima do limite (64 KB)", async () => {
    const defaults = createDefaultBiLayouts();
    const extraTop = await createWorkspace({ evil: "x" });
    expect(extraTop.status).toBe(422);

    const badLayout = await createWorkspace({
      layout: {
        ...defaults,
        lg: defaults.lg.map((item, index) => (index === 0 ? { ...item, extra: true } : item)),
      },
    });
    expect(badLayout.status).toBe(422);

    const badWidget = await createWorkspace({ visibleWidgets: ["kpiIncome", "widgetInexistente"] });
    expect(badWidget.status).toBe(422);

    const emptyWidgets = await createWorkspace({ visibleWidgets: [] });
    expect(emptyWidgets.status).toBe(422);

    const duplicateWidgets = await createWorkspace({ visibleWidgets: ["kpiIncome", "kpiIncome"] });
    expect(duplicateWidgets.status).toBe(422);

    const oversized = await createWorkspace({ name: "x".repeat(70 * 1024) });
    expect(oversized.status).toBe(413);
    expect((await json(oversized)).code).toBe("PAYLOAD_TOO_LARGE");

    expect((await getDemoState()).biWorkspaces).toHaveLength(0);
  });

  it("bookmarks persistem apenas filtros validados (sem busca/faixa/What-If/PII) e auditam sem valores", async () => {
    const workspace = (await json(await createWorkspace({ name: "Painel Confidencial" }))).workspace;

    const persisted = {
      accounts: ["acc-1"],
      categories: ["cat-food"],
      scopes: ["PERSONAL"],
      types: ["EXPENSE"],
      months: ["2026-09"],
      manualOnly: true,
    };
    const created = await createBookmarkRoute(
      req("/api/bi/bookmarks", "POST", {
        name: "Fechamento Secreto",
        workspaceId: workspace.id,
        filters: persisted,
        cameraPreset: "top",
      }),
    );
    expect(created.status).toBe(201);
    const bookmark = (await json(created)).bookmark;
    expect(bookmark).toMatchObject({
      name: "Fechamento Secreto",
      workspaceId: workspace.id,
      cameraPreset: "top",
      filters: persisted,
    });
    expect(Object.keys(bookmark.filters).sort()).toEqual([
      "accounts",
      "categories",
      "manualOnly",
      "months",
      "scopes",
      "types",
    ]);

    // Filtros proibidos (busca livre, faixa monetária, What-If) são rejeitados pelo Zod strict.
    const withSearch = await createBookmarkRoute(
      req("/api/bi/bookmarks", "POST", {
        name: "x",
        filters: { ...persisted, search: "texto livre" },
      }),
    );
    expect(withSearch.status).toBe(422);
    const withRange = await createBookmarkRoute(
      req("/api/bi/bookmarks", "POST", {
        name: "x",
        filters: { ...persisted, amountRangeCents: { min: 1, max: 2 } },
      }),
    );
    expect(withRange.status).toBe(422);
    const withWhatIf = await createBookmarkRoute(
      req("/api/bi/bookmarks", "POST", {
        name: "x",
        filters: { ...persisted, whatIf: { variableCutPercent: 10, extraDebtPayment: 5, incomeChangePercent: 0 } },
      }),
    );
    expect(withWhatIf.status).toBe(422);
    const extraTopLevel = await createBookmarkRoute(
      req("/api/bi/bookmarks", "POST", { name: "x", filters: persisted, amount: 538 }),
    );
    expect(extraTopLevel.status).toBe(422);
    const oversized = await createBookmarkRoute(
      req("/api/bi/bookmarks", "POST", { name: "x".repeat(70 * 1024), filters: persisted }),
    );
    expect(oversized.status).toBe(413);

    // Workspace de outro usuário não pode ser vinculado (anti-IDOR).
    h.user = { id: "user-intruso" };
    const foreign = await createBookmarkRoute(
      req("/api/bi/bookmarks", "POST", { name: "x", workspaceId: workspace.id, filters: persisted }),
    );
    expect(foreign.status).toBe(404);
    expect((await json(foreign)).code).toBe("WORKSPACE_NOT_FOUND");

    // Intruso não altera/exclui bookmark alheio.
    const idorPatch = await patchBookmarkRoute(
      req("/api/bi/bookmarks", "PATCH", { id: bookmark.id, name: "Hackeado" }),
    );
    expect(idorPatch.status).toBe(404);
    const idorDelete = await deleteBookmarkRoute(
      req("/api/bi/bookmarks", "DELETE", { id: bookmark.id }),
    );
    expect(idorDelete.status).toBe(404);
    h.user = { id: "user-demo" };

    // Atualização do dono + listagem.
    const updated = await patchBookmarkRoute(
      req("/api/bi/bookmarks", "PATCH", {
        id: bookmark.id,
        name: "Fechamento Atualizado",
        filters: { ...persisted, manualOnly: false },
        cameraPreset: "front",
      }),
    );
    expect(updated.status).toBe(200);
    expect((await json(updated)).bookmark).toMatchObject({
      name: "Fechamento Atualizado",
      cameraPreset: "front",
      filters: { manualOnly: false },
    });
    const listed = await json(await getBookmarksRoute());
    expect(listed.bookmarks).toHaveLength(1);

    // Excluir workspace mantém bookmark com workspaceId=null (sem PII).
    const delWs = await deleteWorkspaceRoute(
      req("/api/bi/workspaces", "DELETE", { id: workspace.id }),
    );
    expect(delWs.status).toBe(200);
    expect((await json(await getBookmarksRoute())).bookmarks[0].workspaceId).toBeNull();

    const delBookmark = await deleteBookmarkRoute(
      req("/api/bi/bookmarks", "DELETE", { id: bookmark.id }),
    );
    expect(delBookmark.status).toBe(200);
    expect((await json(await getBookmarksRoute())).bookmarks).toHaveLength(0);

    // Auditoria: apenas ação/ids opacos/contadores/booleanos — nunca nomes ou filtros.
    const state = await getDemoState();
    const biLogs = state.auditLogs.filter((log) => log.action.startsWith("bi."));
    expect(biLogs.length).toBeGreaterThanOrEqual(5);
    const serialized = JSON.stringify(biLogs.map((log) => ({ action: log.action, metadata: log.metadata })));
    for (const forbidden of [
      "Painel Confidencial",
      "Fechamento Secreto",
      "Fechamento Atualizado",
      "cat-food",
      "2026-09",
      "PERSONAL",
      "acc-1",
      "texto livre",
    ]) {
      expect(serialized, forbidden).not.toContain(forbidden);
    }
    for (const log of biLogs) {
      const keys = Object.keys(log.metadata ?? {});
      expect(keys.every((key) =>
        [
          "workspaceId",
          "isDefault",
          "widgetCount",
          "nameChanged",
          "layoutChanged",
          "widgetsChanged",
          "bookmarkId",
          "hasCameraPreset",
          "filtersChanged",
          "cameraChanged",
          "workspaceChanged",
        ].includes(key),
      )).toBe(true);
    }
  });

  it("pickPersistedBiFilters ignora busca, faixa, What-If e cross-filter", async () => {
    const filters = createDefaultBiFilters();
    filters.accounts = ["acc-1"];
    filters.categories = ["cat-food"];
    filters.search = "texto livre potencialmente sensível";
    filters.amountRangeCents = { min: 100, max: 5000 };
    filters.crossFilterSource = { dimension: "scope", values: ["PERSONAL"], multi: false };
    filters.whatIf = { variableCutPercent: 10, extraDebtPayment: 50, incomeChangePercent: 5 };
    filters.manualOnly = true;
    const persisted = pickPersistedBiFilters(filters);
    expect(persisted).toEqual({
      accounts: ["acc-1"],
      categories: ["cat-food"],
      scopes: [],
      types: [],
      months: [],
      manualOnly: true,
    });
    expect(JSON.stringify(persisted)).not.toContain("texto livre");
    expect(JSON.stringify(persisted)).not.toContain("variableCutPercent");
  });
});
