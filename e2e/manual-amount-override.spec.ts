import { expect, test, type APIRequestContext, type Page } from "@playwright/test";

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

async function resetFinancial(api: APIRequestContext, origin: string) {
  const response = await api.post("/api/account/reset-financial", {
    headers: { Origin: origin },
    data: { password: DEMO.password, confirmation: "ZERAR" },
  });
  expect(response.status()).toBe(200);
}

async function setLocale(api: APIRequestContext, origin: string, locale: "pt-BR" | "en-US") {
  const response = await api.patch("/api/account/locale", {
    headers: { Origin: origin },
    data: { locale },
  });
  expect(response.status()).toBe(200);
}

async function authed(page: Page, target: string) {
  await page.context().addCookies(storageState.cookies);
  await page.goto(target);
}

async function listAccounts(api: APIRequestContext) {
  const response = await api.get("/api/accounts");
  expect(response.status()).toBe(200);
  return ((await response.json()) as { accounts: Array<Record<string, any>> }).accounts;
}

async function listCategories(api: APIRequestContext) {
  const response = await api.get("/api/categories");
  expect(response.status()).toBe(200);
  return ((await response.json()) as { categories: Array<Record<string, any>> }).categories;
}

async function listTransactions(api: APIRequestContext) {
  const response = await api.get("/api/transactions?limit=1000");
  expect(response.status()).toBe(200);
  return ((await response.json()) as { transactions: Array<Record<string, any>> }).transactions;
}

test.afterAll(async ({ playwright, baseURL }) => {
  const origin = baseURL!;
  const api = await playwright.request.newContext({ baseURL, storageState });
  await setLocale(api, origin, "pt-BR");
  await resetFinancial(api, origin);
  await api.dispose();
});

test("corrigir valor de lançamento importado exibe alerta antes/depois, persiste indicador e propaga para dashboard", async ({
  page,
  playwright,
  baseURL,
}) => {
  const origin = baseURL!;
  const api = await playwright.request.newContext({ baseURL, storageState });
  await setLocale(api, origin, "pt-BR");
  await resetFinancial(api, origin);

  const account = (await listAccounts(api))[0]!;
  const category = (await listCategories(api)).find((item) => item.slug === "alimentacao")!;
  expect(account?.id).toBeTruthy();
  expect(category?.id).toBeTruthy();

  // Lançamento importado sintético (source CSV): não é origem MANUAL.
  const created = await api.post("/api/transactions", {
    headers: { Origin: origin },
    data: {
      type: "EXPENSE",
      description: "COMPRA IMPORTADA SINTETICA",
      amount: 100,
      occurredAt: "2026-12-10",
      categoryId: category.id,
      paymentMethod: "PIX",
      scope: "PERSONAL",
      isReimbursable: false,
      reimbursementStatus: "NONE",
      source: "CSV",
      accountId: account.id,
    },
  });
  expect(created.status()).toBe(201);
  const createdBody = (await created.json()) as { transaction: Record<string, any> };
  const tx = createdBody.transaction;
  expect(tx).toMatchObject({ amount: 100, source: "CSV", manualAmountOverride: false });

  await authed(page, "/transacoes");
  await expect(page.getByTestId(`tx-row-${tx.id}`)).toBeVisible();
  await expect(page.getByTestId(`tx-manual-amount-${tx.id}`)).toHaveCount(0);

  // 1) Abrir edição: sem indicador inicial; ao digitar outro valor, alerta dinâmico aparece.
  await page.getByTestId(`tx-edit-${tx.id}`).click();
  await expect(page.locator("#tx-amount")).toHaveValue("100");
  await expect(page.getByTestId("tx-manual-amount-badge")).toHaveCount(0);
  await expect(page.getByTestId("tx-manual-amount-alert")).toHaveCount(0);

  await page.locator("#tx-amount").fill("5,38");
  const liveAlert = page.getByTestId("tx-manual-amount-alert");
  await expect(liveAlert).toBeVisible();
  await expect(liveAlert).toContainText("marcado como valor ajustado manualmente");
  await expect(liveAlert).toContainText("não como valor importado do documento");

  const patchPromise = page.waitForResponse(
    (response) =>
      new URL(response.url()).pathname === `/api/transactions/${tx.id}` &&
      response.request().method() === "PATCH",
  );
  await page.getByTestId("tx-submit").click();
  const patch = await patchPromise;
  expect(patch.status()).toBe(200);
  expect(await patch.json()).toMatchObject({
    ok: true,
    amountChanged: true,
    manualAmountOverride: true,
    transaction: { id: tx.id, amount: 5.38, manualAmountOverride: true },
  });
  await expect(page.getByTestId("tx-submit")).toHaveCount(0);

  // 2) Lista: valor corrigido + badge persistente de valor ajustado manualmente.
  await expect(page.getByTestId(`tx-amount-${tx.id}`)).toContainText("5,38");
  const badge = page.getByTestId(`tx-manual-amount-${tx.id}`);
  await expect(badge).toBeVisible();
  await expect(badge).toContainText("Valor ajustado manualmente");

  // Persistiu no servidor (e não apenas no estado local).
  await expect
    .poll(async () => {
      const list = await listTransactions(api);
      return list.find((item) => item.id === tx.id);
    })
    .toMatchObject({ amount: 5.38, manualAmountOverride: true });

  // 3) Reabrir edição: badge no topo + alerta informativo de valor já ajustado.
  await page.getByTestId(`tx-edit-${tx.id}`).click();
  await expect(page.locator("#tx-amount")).toHaveValue("5,38");
  await expect(page.getByTestId("tx-manual-amount-badge")).toContainText(
    "Valor ajustado manualmente",
  );
  await expect(page.getByTestId("tx-manual-amount-alert")).toContainText(
    "foi ajustado manualmente e não corresponde ao valor originalmente importado",
  );
  await page.keyboard.press("Escape");
  await expect(page.getByTestId("tx-submit")).toHaveCount(0);

  // 4) Dashboard: tabela do livro-caixa também exibe o indicador persistente.
  await authed(page, "/dashboard?month=2026-12&account=all");
  await expect(page.getByTestId(`ledger-row-${tx.id}`)).toBeVisible();
  await expect(page.getByTestId(`ledger-manual-amount-${tx.id}`)).toContainText(
    "Valor ajustado manualmente",
  );

  // 5) Alterar apenas a descrição depois não remove o indicador.
  const descPatch = await api.patch(`/api/transactions/${tx.id}`, {
    headers: { Origin: origin },
    data: { description: "COMPRA IMPORTADA SINTETICA AJUSTADA" },
  });
  expect(descPatch.status()).toBe(200);
  expect(await descPatch.json()).toMatchObject({
    amountChanged: false,
    manualAmountOverride: true,
    transaction: { description: "COMPRA IMPORTADA SINTETICA AJUSTADA", manualAmountOverride: true },
  });
  await api.dispose();
});
