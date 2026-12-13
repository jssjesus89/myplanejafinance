import { expect, test, type APIRequestContext } from "@playwright/test";

const DEMO = { email: "demo@consultor.finance", password: "Demo@12345" };

type StorageState = Awaited<ReturnType<APIRequestContext["storageState"]>>;

let storageState: StorageState;

test.beforeAll(async ({ playwright, baseURL }) => {
  const context = await playwright.request.newContext({ baseURL });
  const response = await context.post("/api/auth/login", {
    data: DEMO,
    headers: { Origin: baseURL! },
  });
  expect(response.status()).toBe(200);
  storageState = await context.storageState();
  await context.dispose();
});

async function openAuthed(page: import("@playwright/test").Page, path: string) {
  await page.context().addCookies(storageState.cookies);
  await page.goto(path);
}

test.describe("evolução mensal", () => {
  test("renderiza comparativo, diagnóstico e dicas", async ({ page }) => {
    await openAuthed(page, "/evolucao");

    await expect(page.getByRole("heading", { name: "Evolução mensal" }).first()).toBeVisible();
    await expect(page.getByText("Comparativo mês a mês")).toBeVisible();
    await expect(page.getByText("Dicas para o seu momento")).toBeVisible();
    await expect(page.getByText("Receitas × despesas")).toBeVisible();
  });

  test("API retorna 12 meses com status e comparações", async ({ playwright, baseURL }) => {
    const request = await playwright.request.newContext({ baseURL, storageState });
    const response = await request.get("/api/evolution?months=12");

    expect(response.status()).toBe(200);
    const body = (await response.json()) as {
      ok?: boolean;
      report?: {
        months?: unknown[];
        overall?: { status?: string };
        comparisons?: { last3?: unknown; last12?: unknown };
        tips?: unknown[];
      };
    };

    expect(body.ok).toBe(true);
    expect(body.report?.months).toHaveLength(12);
    expect(["SAUDAVEL", "ATENCAO", "CRITICO"]).toContain(body.report?.overall?.status);
    expect(body.report?.comparisons?.last3).toBeDefined();
    expect(body.report?.comparisons?.last12).toBeDefined();
    expect(Array.isArray(body.report?.tips)).toBe(true);
    await request.dispose();
  });
});

test.describe("carteira de investimentos", () => {
  test("cria, atualiza e remove uma posição", async ({ playwright, baseURL }) => {
    const request = await playwright.request.newContext({ baseURL, storageState });
    const origin = baseURL!;

    const created = await request.post("/api/investments", {
      headers: { Origin: origin },
      data: {
        name: `Posição e2e ${Date.now()}`,
        kind: "CDB",
        principal: 1000,
        currentValue: 1100,
        monthlyContribution: 100,
      },
    });
    expect(created.status()).toBe(200);
    const createdBody = (await created.json()) as { investment?: { id: string } };
    const id = createdBody.investment?.id;
    expect(id).toBeTruthy();

    const updated = await request.patch(`/api/investments/${id}`, {
      headers: { Origin: origin },
      data: { currentValue: 1250 },
    });
    expect(updated.status()).toBe(200);

    const removed = await request.delete(`/api/investments/${id}`, {
      headers: { Origin: origin },
    });
    expect(removed.status()).toBe(200);

    const list = await request.get("/api/investments");
    expect(list.status()).toBe(200);
    const listBody = (await list.json()) as { investments?: Array<{ id: string }> };
    expect(listBody.investments?.some((investment) => investment.id === id)).toBe(false);
    await request.dispose();
  });
});

test.describe("reset financeiro", () => {
  test("exige senha + ZERAR e preserva a conta", async ({ playwright, baseURL }) => {
    const request = await playwright.request.newContext({ baseURL, storageState });
    const origin = baseURL!;

    const wrongConfirmation = await request.post("/api/account/reset-financial", {
      headers: { Origin: origin },
      data: { password: DEMO.password, confirmation: "APAGAR" },
    });
    expect(wrongConfirmation.status()).toBe(422);

    const wrongPassword = await request.post("/api/account/reset-financial", {
      headers: { Origin: origin },
      data: { password: "SenhaErrada1!", confirmation: "ZERAR" },
    });
    expect(wrongPassword.status()).toBe(401);

    const ok = await request.post("/api/account/reset-financial", {
      headers: { Origin: origin },
      data: { password: DEMO.password, confirmation: "ZERAR" },
    });
    expect(ok.status()).toBe(200);
    const body = (await ok.json()) as { ok?: boolean; counts?: Record<string, number> };
    expect(body.ok).toBe(true);
    expect(body.counts?.transactions).toBeGreaterThan(0);
    expect(body.counts?.debts).toBeGreaterThan(0);

    const session = await request.get("/api/auth/session");
    expect(session.status()).toBe(200);

    const investments = await request.get("/api/investments");
    const investmentsBody = (await investments.json()) as { investments?: unknown[] };
    expect(investmentsBody.investments).toHaveLength(0);

    const evolution = await request.get("/api/evolution?months=12");
    expect(evolution.status()).toBe(200);
    const evolutionBody = (await evolution.json()) as {
      report?: { current?: unknown; months?: Array<{ hasData?: boolean }> };
    };
    expect(evolutionBody.report?.current).toBeNull();
    expect(evolutionBody.report?.months?.every((month) => month.hasData === false)).toBe(true);

    await request.dispose();
  });

  test("página de evolução mostra estado vazio após o reset", async ({ page }) => {
    await openAuthed(page, "/evolucao");
    await expect(page.getByText("Ainda não há dados para comparar")).toBeVisible();
    await expect(page.getByRole("link", { name: /Importar documento/ })).toBeVisible();
  });
});
