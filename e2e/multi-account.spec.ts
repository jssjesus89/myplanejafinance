import { readFile } from "node:fs/promises";
import path from "node:path";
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

async function uploadFixture(page: Page, relativePath: string) {
  const buffer = await readFile(path.join(process.cwd(), relativePath));
  await page.locator("#file-input").setInputFiles({
    name: path.basename(relativePath),
    mimeType: "text/csv",
    buffer,
  });
}

function normalizeMoneyText(value: string) {
  return value.replace(/\u00a0/g, " ").replace(/\s+/g, " ").trim();
}

function parseMoneyText(value: string) {
  const normalized = normalizeMoneyText(value);
  const negative = /[−-]/.test(normalized);
  const number = Number(
    normalized
      .replace(/[^\d,.-]/g, "")
      .replace(/\./g, "")
      .replace(",", ".")
      .replace(/[−-]/g, ""),
  );
  return negative ? -number : number;
}

test.afterAll(async ({ playwright, baseURL }) => {
  const origin = baseURL!;
  const api = await playwright.request.newContext({ baseURL, storageState });
  await setLocale(api, origin, "pt-BR");
  await resetFinancial(api, origin);
  await api.dispose();
});

test.describe("multi-conta anonimizada — wizard e demonstrativo consolidado", () => {
  test("importa dois extratos em Conta 01 e Conta 02, consolida saldos, alerta datas divergentes, filtra e respeita Modo Discreto", async ({
    page,
    playwright,
    baseURL,
  }) => {
    test.setTimeout(240_000);
    const origin = baseURL!;
    const api = await playwright.request.newContext({ baseURL, storageState });
    await resetFinancial(api, origin);
    await setLocale(api, origin, "pt-BR");

    await authed(page, "/importar");
    await page.getByLabel("Tipo de documento").selectOption("BANK_STATEMENT");

    // 1) Primeiro extrato: associa explicitamente à Conta 01 existente.
    await uploadFixture(page, "e2e/fixtures/statements/itau-uniclass.csv");
    await expect(page.getByTestId("import-account-required")).toBeVisible({ timeout: 30_000 });
    await expect(page.getByTestId("import-submit")).toBeDisabled();
    await expect(page.getByTestId("import-adapter-badge")).toHaveText(
      "Extrato reconhecido (padrão dedicado)",
    );
    const firstPreviewText = await page.locator("body").innerText();
    expect(firstPreviewText).not.toMatch(/Itaú|Uniclass|CAIXA|Nubank|Bradesco|Santander|COMPE|ISPB/);
    await page
      .getByTestId("import-account-select")
      .selectOption({ label: "Associar à conta existente (Conta 01)" });
    await expect(page.getByTestId("import-account-warning")).toContainText(
      "Este extrato atualizará apenas o saldo da Conta 01.",
    );

    const firstResponsePromise = page.waitForResponse(
      (response) =>
        new URL(response.url()).pathname === "/api/import" &&
        response.request().method() === "POST",
    );
    await page.getByTestId("import-submit").click();
    const firstResponse = await firstResponsePromise;
    expect(firstResponse.status()).toBe(200);
    const firstBody = (await firstResponse.json()) as {
      ok?: boolean;
      imported?: number;
      accountDisplayAlias?: string;
    };
    expect(firstBody).toMatchObject({
      ok: true,
      imported: 2,
      accountDisplayAlias: "Conta 01",
    });

    // 2) Segundo extrato (outra conta): exige escolha e cria Conta 02 anonimizada.
    await page.goto("/importar");
    await page.getByLabel("Tipo de documento").selectOption("BANK_STATEMENT");
    await uploadFixture(page, "e2e/fixtures/statements/caixa-periodo.csv");
    await expect(page.getByTestId("import-account-required")).toBeVisible({ timeout: 30_000 });
    await expect(page.getByTestId("import-adapter-badge")).toHaveText(
      "Extrato reconhecido (padrão dedicado)",
    );
    await expect(page.getByTestId("import-balance-seal")).toHaveText("Saldo reconciliado");
    const secondPreviewText = await page.locator("body").innerText();
    expect(secondPreviewText).not.toMatch(/Itaú|Uniclass|CAIXA|Nubank|Bradesco|Santander|COMPE|ISPB/);
    await page
      .getByTestId("import-account-select")
      .selectOption({ label: "Criar nova conta anonimizada (Conta 02)" });
    await expect(page.getByTestId("import-account-warning")).toContainText(
      "Uma nova conta anonimizada (Conta 02) será criada",
    );

    const secondResponsePromise = page.waitForResponse(
      (response) =>
        new URL(response.url()).pathname === "/api/import" &&
        response.request().method() === "POST",
    );
    await page.getByTestId("import-submit").click();
    const secondResponse = await secondResponsePromise;
    expect(secondResponse.status()).toBe(200);
    const secondBody = (await secondResponse.json()) as {
      ok?: boolean;
      imported?: number;
      accountDisplayAlias?: string;
      sync?: { accountId?: string | null };
    };
    expect(secondBody).toMatchObject({
      ok: true,
      imported: 4,
      accountDisplayAlias: "Conta 02",
    });
    expect(secondBody.sync?.accountId).toBeTruthy();

    // API de contas: DTO anônimo + consolidado, sem identidade de banco/hash.
    const accountsResponse = await api.get("/api/accounts");
    expect(accountsResponse.status()).toBe(200);
    const accountsBody = (await accountsResponse.json()) as {
      accounts: Array<Record<string, unknown>>;
      consolidated: Record<string, number>;
    };
    expect(accountsBody.accounts).toHaveLength(2);
    expect(accountsBody.accounts.map((item) => item.displayAlias)).toEqual(["Conta 01", "Conta 02"]);
    for (const item of accountsBody.accounts) {
      expect(Object.keys(item).sort()).toEqual(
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
    }
    expect(accountsBody.consolidated).toMatchObject({
      totalBalance: -204.76,
      totalPositiveBalances: 2000,
      totalOverdraftUsed: 2204.76,
      totalOverdraftLimit: 14220,
      totalOverdraftAvailable: 12015.24,
      hasCutoffDivergence: true,
    });
    const accountsSerialized = JSON.stringify(accountsBody);
    expect(accountsSerialized).not.toMatch(
      /bankCode|profileId|adapterId|accountFingerprintHash|fingerprintKeyVersion|Itaú|Uniclass|CAIXA|Nubank/,
    );

    // 3) Dashboard: demonstrativo consolidado + cards + alerta âmbar + filtro.
    await page.goto("/dashboard");
    await expect(page.getByTestId("consolidated-accounts-card")).toBeVisible();
    await expect(page.getByTestId("consolidated-account-row-0")).toContainText("Conta 01");
    await expect(page.getByTestId("consolidated-account-row-1")).toContainText("Conta 02");
    await expect(page.getByTestId("consolidated-total-row")).toContainText("TOTAL CONSOLIDADO");
    await expect(page.getByTestId("consolidated-cutoff-warning")).toContainText(
      "Saldos com datas de corte distintas — a soma combina posições de datas diferentes",
    );
    await expect(page.getByTestId("consolidated-cutoff-warning")).toHaveClass(/amber|warning/);

    // Soma exata das linhas = total do rodapé = card de saldo consolidado.
    const row0Text = await page.getByTestId("consolidated-balance-0").innerText();
    const row1Text = await page.getByTestId("consolidated-balance-1").innerText();
    const footerTotalText = await page.getByTestId("consolidated-total-balance").innerText();
    const metricBalanceAmount = await page
      .getByTestId("metric-account-balance")
      .locator("[data-amount-tone]")
      .first()
      .innerText();
    const row0 = parseMoneyText(row0Text);
    const row1 = parseMoneyText(row1Text);
    const footerTotal = parseMoneyText(footerTotalText);
    const metricTotal = parseMoneyText(metricBalanceAmount);
    expect(row0).toBeCloseTo(-2204.76, 2);
    expect(row1).toBeCloseTo(2000, 2);
    expect(Number((row0 + row1).toFixed(2))).toBeCloseTo(footerTotal, 2);
    expect(footerTotal).toBeCloseTo(-204.76, 2);
    expect(metricTotal).toBeCloseTo(footerTotal, 2);

    // Cards superiores: positivos, uso total (sem abater +2000), limite total e disponível.
    await expect(page.getByTestId("metric-positive-balances")).toContainText("2.000,00");
    await expect(page.getByTestId("metric-overdraft-used")).toContainText("2.204,76");
    await expect(page.getByTestId("metric-overdraft-limit")).toContainText("14.220,00");
    await expect(page.getByTestId("metric-overdraft-available")).toContainText("12.015,24");
    await expect(page.getByTestId("consolidated-total-overdraft-used")).toContainText("2.204,76");
    await expect(page.getByTestId("consolidated-total-available")).toContainText("12.015,24");

    // DOM do dashboard não contém nome/sigla/COMPE/ISPB de banco.
    const dashboardText = await page.locator("body").innerText();
    expect(dashboardText).not.toMatch(
      /Itaú|Uniclass|CAIXA|Nubank|Bradesco|Santander|Banco do Brasil|COMPE|ISPB|profileId|adapterId|bankCode/,
    );

    // Filtro Todas as contas ↔ Conta 01 sincronizado com a URL.
    const accountFilter = page.getByTestId("dashboard-account-filter");
    await accountFilter.selectOption({ label: "Conta 01" });
    await expect(page).toHaveURL(/[?&]account=/);
    await expect(page.getByTestId("consolidated-account-row-0")).toContainText("Conta 01");
    await expect(page.getByTestId("consolidated-account-row-1")).toHaveCount(0);
    await expect(page.getByTestId("consolidated-cutoff-warning")).toHaveCount(0);
    const filteredTotal = parseMoneyText(
      await page.getByTestId("consolidated-total-balance").innerText(),
    );
    expect(filteredTotal).toBeCloseTo(-2204.76, 2);

    await accountFilter.selectOption({ label: "Todas as contas (Consolidado)" });
    await expect(page).toHaveURL(/[?&]account=all/);
    await expect(page.getByTestId("consolidated-account-row-1")).toContainText("Conta 02");
    await expect(page.getByTestId("consolidated-cutoff-warning")).toBeVisible();

    // Modo Discreto (Ctrl+Shift+H): montantes do demonstrativo/cards mascarados no DOM.
    await page.keyboard.press("Control+Shift+H");
    await expect(page.getByTestId("privacy-stealth-active")).toBeVisible();
    const cardText = await page.getByTestId("consolidated-accounts-card").innerText();
    expect(cardText).not.toMatch(/R\$\s*[\d]/);
    expect(cardText).not.toContain("2.000,00");
    expect(cardText).not.toContain("2.204,76");
    await expect(page.getByTestId("consolidated-total-balance")).toHaveAttribute(
      "data-masked",
      "true",
    );
    const metricCardText = await page.getByTestId("metric-account-balance").innerText();
    expect(metricCardText).not.toMatch(/R\$\s*[\d]/);

    await api.dispose();
  });
});
