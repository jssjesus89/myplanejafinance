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

async function uploadCsv(page: Page, csv: string) {
  await page.locator("#file-input").setInputFiles({
    name: "extrato.csv",
    mimeType: "text/csv",
    buffer: Buffer.from(csv, "utf8"),
  });
}

function csvWithSupermarketAmount(amount: string) {
  return [
    "Data;Descrição;Valor",
    "10/12/2026;PIX RECEBIDO SALARIO;1.000,00",
    `10/12/2026;SUPERMERCADO CENTRAL;${amount}`,
  ].join("\n");
}

async function selectExistingAccount(page: Page, label = "Associar à conta existente (Conta 01)") {
  const select = page.getByTestId("import-account-select");
  await expect(select).toBeVisible({ timeout: 30_000 });
  await select.selectOption({ label });
}

async function conflictRowIndex(page: Page) {
  const item = page.locator('[data-testid^="import-diff-item-"]').first();
  await expect(item).toBeVisible();
  const testId = await item.getAttribute("data-testid");
  expect(testId).toMatch(/^import-diff-item-\d+$/);
  return testId!.split("-").pop()!;
}

async function transactionAmountByDescription(
  api: APIRequestContext,
  description: string,
): Promise<{ amount: number; count: number }> {
  const response = await api.get("/api/transactions?limit=100");
  expect(response.status()).toBe(200);
  const body = (await response.json()) as {
    transactions: Array<{ description: string; amount: number }>;
  };
  const matches = body.transactions.filter((tx) => tx.description === description);
  expect(matches.length).toBeGreaterThanOrEqual(1);
  return { amount: Number(matches[0]!.amount), count: matches.length };
}

test.afterAll(async ({ playwright, baseURL }) => {
  const origin = baseURL!;
  const api = await playwright.request.newContext({ baseURL, storageState });
  await setLocale(api, origin, "pt-BR");
  await resetFinancial(api, origin);
  await api.dispose();
});

test.describe("diff de importação — detecção, revisão e substituição assistida", () => {
  test("reimporta documento idêntico, revisa diffs lado a lado, mantém/substitui, respeita Modo Discreto e não expõe banco", async ({
    page,
    playwright,
    baseURL,
  }) => {
    test.setTimeout(240_000);
    const origin = baseURL!;
    const api = await playwright.request.newContext({ baseURL, storageState });
    await resetFinancial(api, origin);
    await setLocale(api, origin, "pt-BR");

    const csvV1 = csvWithSupermarketAmount("-300,00");
    const csvV2 = csvWithSupermarketAmount("-350,00");
    const csvV3 = csvWithSupermarketAmount("-360,00");

    // 1) Primeira importação (documento novo).
    await authed(page, "/importar");
    await page.getByLabel("Tipo de documento").selectOption("BANK_STATEMENT");
    await uploadCsv(page, csvV1);
    await selectExistingAccount(page);
    await expect(page.getByTestId("import-diff-status")).toContainText("Documento novo");
    await expect(page.getByTestId("import-diff-counts")).toContainText(
      "2 novos · 0 idênticos (ignorados) · 0 com diferenças",
    );
    const firstResponsePromise = page.waitForResponse(
      (response) =>
        new URL(response.url()).pathname === "/api/import" &&
        response.request().method() === "POST",
    );
    await page.getByTestId("import-submit").click();
    const firstResponse = await firstResponsePromise;
    expect(firstResponse.status()).toBe(200);
    expect(await firstResponse.json()).toMatchObject({
      ok: true,
      imported: 2,
      createdCount: 2,
      keptCount: 0,
      replacedCount: 0,
      skippedIdenticalCount: 0,
    });

    // 2) Reimportação idêntica (mesmo conteúdo/hash): avisa e bloqueia duplicação.
    await page.goto("/importar");
    await page.getByLabel("Tipo de documento").selectOption("BANK_STATEMENT");
    await uploadCsv(page, csvV1);
    await selectExistingAccount(page);
    await expect(page.getByTestId("import-diff-status")).toContainText(
      "Documento idêntico já importado em",
    );
    await expect(page.getByTestId("import-diff-counts")).toContainText(
      "0 novos · 2 idênticos (ignorados) · 0 com diferenças",
    );
    await expect(page.getByTestId("import-diff-duplicate-notice")).toContainText(
      "100% dos lançamentos são idênticos",
    );
    await expect(page.getByTestId("import-diff-back-dashboard")).toBeVisible();
    await expect(page.getByTestId("import-submit")).toBeDisabled();
    const identicalBodyText = await page.locator("body").innerText();
    expect(identicalBodyText).not.toMatch(/Itaú|Uniclass|CAIXA|Nubank|Bradesco|Santander|COMPE|ISPB/);

    // 3) Documento modificado: painel lado a lado e ação "Manter atual" (padrão seguro).
    await page.goto("/importar");
    await page.getByLabel("Tipo de documento").selectOption("BANK_STATEMENT");
    await uploadCsv(page, csvV2);
    await selectExistingAccount(page);
    await expect(page.getByTestId("import-diff-status")).toContainText(
      "Já importado com diferenças",
    );
    await expect(page.getByTestId("import-diff-counts")).toContainText(
      "0 novos · 1 idênticos (ignorados) · 1 com diferenças",
    );
    await expect(page.getByTestId("import-diff-panel")).toContainText(
      "Revisar diferenças encontradas",
    );
    const rowV2 = await conflictRowIndex(page);
    await expect(page.getByTestId(`import-diff-before-${rowV2}`)).toContainText(
      "Atual no sistema",
    );
    await expect(page.getByTestId(`import-diff-after-${rowV2}`)).toContainText(
      "Novo no arquivo",
    );
    await expect(page.getByTestId(`import-diff-before-field-${rowV2}-amount`)).toContainText(
      "300,00",
    );
    await expect(page.getByTestId(`import-diff-after-field-${rowV2}-amount`)).toContainText(
      "350,00",
    );
    await expect(page.getByTestId(`import-diff-delta-${rowV2}`)).toContainText("50,00");
    await expect(page.getByTestId(`import-diff-action-keep-${rowV2}`)).toHaveAttribute(
      "aria-pressed",
      "true",
    );
    await page.getByTestId("import-diff-keep-all").click();
    const keepResponsePromise = page.waitForResponse(
      (response) =>
        new URL(response.url()).pathname === "/api/import" &&
        response.request().method() === "POST",
    );
    await page.getByTestId("import-submit").click();
    const keepResponse = await keepResponsePromise;
    expect(keepResponse.status()).toBe(200);
    expect(await keepResponse.json()).toMatchObject({
      ok: true,
      imported: 0,
      createdCount: 0,
      replacedCount: 0,
      keptCount: 1,
      skippedIdenticalCount: 1,
    });
    expect(await transactionAmountByDescription(api, "SUPERMERCADO CENTRAL")).toMatchObject({
      amount: 300,
      count: 1,
    });

    // 4) Novo arquivo modificado: valores visíveis, Modo Discreto mascara before/after/delta e "Substituir" aplica.
    await page.goto("/importar");
    await page.getByLabel("Tipo de documento").selectOption("BANK_STATEMENT");
    await uploadCsv(page, csvV3);
    await selectExistingAccount(page);
    await expect(page.getByTestId("import-diff-status")).toContainText(
      "Já importado com diferenças",
    );
    const rowV3 = await conflictRowIndex(page);
    const item = page.getByTestId(`import-diff-item-${rowV3}`);
    await expect(page.getByTestId(`import-diff-before-field-${rowV3}-amount`)).toContainText(
      "300,00",
    );
    await expect(page.getByTestId(`import-diff-after-field-${rowV3}-amount`)).toContainText(
      "360,00",
    );
    await expect(page.getByTestId(`import-diff-delta-${rowV3}`)).toContainText("60,00");

    await page.keyboard.press("Control+Shift+H");
    await expect(page.getByTestId("privacy-stealth-active")).toBeVisible();
    const maskedItemText = await item.innerText();
    expect(maskedItemText).not.toMatch(/R\$\s*[\d]/);
    expect(maskedItemText).not.toContain("300,00");
    expect(maskedItemText).not.toContain("360,00");
    expect(maskedItemText).not.toContain("60,00");
    await expect(item.locator('[data-masked="true"]').first()).toBeVisible();
    await expect(
      page.getByTestId(`import-diff-before-field-${rowV3}-amount`).locator('[data-masked="true"]'),
    ).toHaveCount(1);
    await page.keyboard.press("Control+Shift+H");
    await expect(
      page.getByTestId(`import-diff-before-field-${rowV3}-amount`).locator('[data-masked="true"]'),
    ).toHaveCount(0);

    await page.getByTestId(`import-diff-action-replace-${rowV3}`).click();
    await expect(page.getByTestId(`import-diff-action-replace-${rowV3}`)).toHaveAttribute(
      "aria-pressed",
      "true",
    );
    const replaceResponsePromise = page.waitForResponse(
      (response) =>
        new URL(response.url()).pathname === "/api/import" &&
        response.request().method() === "POST",
    );
    await page.getByTestId("import-submit").click();
    const replaceResponse = await replaceResponsePromise;
    expect(replaceResponse.status()).toBe(200);
    expect(await replaceResponse.json()).toMatchObject({
      ok: true,
      imported: 1,
      createdCount: 0,
      replacedCount: 1,
      keptCount: 0,
      skippedIdenticalCount: 1,
    });
    expect(await transactionAmountByDescription(api, "SUPERMERCADO CENTRAL")).toMatchObject({
      amount: 360,
      count: 1,
    });
    await api.dispose();
  });

  test("paridade en-US no painel de diferenças e no Modo Discreto", async ({
    page,
    playwright,
    baseURL,
  }) => {
    test.setTimeout(180_000);
    const origin = baseURL!;
    const api = await playwright.request.newContext({ baseURL, storageState });
    await resetFinancial(api, origin);
    await setLocale(api, origin, "pt-BR");

    const importResponse = await api.post("/api/import", {
      headers: { Origin: origin },
      data: {
        source: "CSV",
        documentType: "BANK_STATEMENT",
        rows: [
          {
            date: "2026-12-10",
            description: "PIX RECEBIDO SALARIO",
            amount: 1000,
            type: "INCOME",
            paymentMethod: "PIX",
            source: "CSV",
          },
          {
            date: "2026-12-10",
            description: "SUPERMERCADO CENTRAL",
            amount: 300,
            type: "EXPENSE",
            paymentMethod: "OTHER",
            source: "CSV",
          },
        ],
      },
    });
    expect(importResponse.status()).toBe(200);

    await authed(page, "/importar");
    await page.getByTestId("app-language-switcher").getByTestId("locale-en-US").click();
    await expect(page.locator("html")).toHaveAttribute("lang", "en");
    await page.getByLabel("Document type").selectOption("BANK_STATEMENT");
    await uploadCsv(page, csvWithSupermarketAmount("-350,00"));
    await selectExistingAccount(page, "Link to existing account (Conta 01)");
    await expect(page.getByTestId("import-diff-status")).toContainText(
      "Already imported with differences",
    );
    await expect(page.getByTestId("import-diff-counts")).toContainText(
      "0 new · 1 identical (ignored) · 1 with differences",
    );
    await expect(page.getByTestId("import-diff-panel")).toContainText(
      "Review found differences",
    );
    const row = await conflictRowIndex(page);
    await expect(page.getByTestId(`import-diff-before-${row}`)).toContainText(
      "Current in the system",
    );
    await expect(page.getByTestId(`import-diff-after-${row}`)).toContainText(
      "New in the file",
    );
    await expect(page.getByTestId(`import-diff-before-field-${row}-amount`)).toContainText(
      "300.00",
    );
    await expect(page.getByTestId(`import-diff-after-field-${row}-amount`)).toContainText(
      "350.00",
    );
    await expect(page.getByTestId(`import-diff-action-keep-${row}`)).toContainText(
      "Keep current",
    );
    await expect(page.getByTestId(`import-diff-action-replace-${row}`)).toContainText("Replace");
    await expect(page.getByTestId(`import-diff-action-new-${row}`)).toContainText("Import as new");

    await page.keyboard.press("Control+Shift+H");
    await expect(page.getByTestId("privacy-stealth-active")).toBeVisible();
    const itemText = await page.getByTestId(`import-diff-item-${row}`).innerText();
    expect(itemText).not.toMatch(/R\$\s*[\d]/);
    expect(itemText).not.toContain("300.00");
    expect(itemText).not.toContain("350.00");

    await setLocale(api, origin, "pt-BR");
    await resetFinancial(api, origin);
    await api.dispose();
  });
});
