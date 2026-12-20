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

test.afterAll(async ({ playwright, baseURL }) => {
  const origin = baseURL!;
  const api = await playwright.request.newContext({ baseURL, storageState });
  await setLocale(api, origin, "pt-BR");
  await resetFinancial(api, origin);
  await api.dispose();
});

test.describe("extratos multi-banco — /importar (4 camadas, LGPD e i18n)", () => {
  test("modelo já configurado (Itaú Uniclass): badge do adaptador, confiança, camada e saldo não verificável", async ({
    page,
    playwright,
    baseURL,
  }) => {
    test.setTimeout(120_000);
    const origin = baseURL!;
    const api = await playwright.request.newContext({ baseURL, storageState });
    await resetFinancial(api, origin);
    await setLocale(api, origin, "pt-BR");

    await authed(page, "/importar");
    await page.getByLabel("Tipo de documento").selectOption("BANK_STATEMENT");
    await uploadFixture(page, "e2e/fixtures/statements/itau-uniclass.csv");

    await expect(page.getByTestId("import-adapter-badge")).toHaveText(
      "Extrato reconhecido (padrão dedicado)",
      { timeout: 30_000 },
    );
    await expect(page.getByTestId("import-adapter-confidence")).toContainText(/Confiança \d+%/);
    await expect(page.getByTestId("import-adapter-layer")).toHaveText("Camada 1");
    await expect(page.getByTestId("import-balance-seal")).toHaveText("Saldo não verificável");
    await expect(page.getByTestId("import-account-required")).toBeVisible();
    await page
      .getByTestId("import-account-select")
      .selectOption({ label: "Associar à conta existente (Conta 01)" });
    await expect(page.getByTestId("import-account-warning")).toContainText(
      "Este extrato atualizará apenas o saldo da Conta 01.",
    );
    await expect(page.getByText("Pré-visualização sanitizada")).toBeVisible();
    await expect(page.getByTestId("import-row-0")).toContainText("PIX RECEBIDO SALARIO");
    await expect(page.getByTestId("import-row-1")).toContainText("PIX ENVIADO FORNECEDOR");
    await expect(page.getByTestId("import-adapter-select")).toHaveValue("");
    const bodyText = await page.locator("body").innerText();
    expect(bodyText).not.toMatch(/Itaú|Uniclass|CAIXA|Nubank|Bradesco|Santander|\b341\b|\b104\b/);
    await api.dispose();
  });

  test("CAIXA Extrato por período: saldo reconciliado, mesma titularidade A revisar, e payload sem PII", async ({
    page,
    playwright,
    baseURL,
  }) => {
    test.setTimeout(150_000);
    const origin = baseURL!;
    const api = await playwright.request.newContext({ baseURL, storageState });
    await resetFinancial(api, origin);
    await setLocale(api, origin, "pt-BR");

    await authed(page, "/importar");
    await page.getByLabel("Tipo de documento").selectOption("BANK_STATEMENT");
    await uploadFixture(page, "e2e/fixtures/statements/caixa-periodo.csv");

    await expect(page.getByTestId("import-adapter-badge")).toHaveText(
      "Extrato reconhecido (padrão dedicado)",
      { timeout: 30_000 },
    );
    await expect(page.getByTestId("import-adapter-confidence")).toContainText(/Confiança \d+%/);
    await expect(page.getByTestId("import-adapter-layer")).toHaveText("Camada 1");
    await expect(page.getByTestId("import-balance-seal")).toHaveText("Saldo reconciliado");
    await expect(page.getByTestId("import-balance-formula")).toContainText("Saldo Inicial");
    await expect(page.getByTestId("import-balance-formula")).toContainText("Saldo Final");
    await expect(page.getByTestId("import-account-required")).toBeVisible();
    await page
      .getByTestId("import-account-select")
      .selectOption({ label: "Associar à conta existente (Conta 01)" });
    await expect(page.getByTestId("import-account-warning")).toContainText(
      "Este extrato atualizará apenas o saldo da Conta 01.",
    );

    // Transações em ordem cronológica; PIX recebido do próprio titular marcado A revisar.
    await expect(page.getByTestId("import-row-0")).toContainText("PIX RECEBIDO");
    await expect(page.getByTestId("import-review-flag-0")).toContainText(
      "A revisar: transferência entre contas do mesmo titular",
    );
    await page.getByTestId("import-filter-review").click();
    await expect(page.getByTestId("import-row-0")).toBeVisible();
    await expect(page.getByTestId("import-row-1")).toHaveCount(0);
    await expect(page.getByTestId("import-filtered-count")).toContainText("1 linha(s) filtrada(s)");
    await page.getByTestId("import-filter-all").click();
    await expect(page.getByTestId("import-row-3")).toContainText("PIX ENVIADO");

    // A pré-visualização sanitizada não exibe PII bruta.
    const previewText = await page.locator("body").innerText();
    for (const sensitive of [
      "CLIENTE TESTE DA SILVA",
      "Cliente Teste",
      "9999/1234.000000000001-9",
      "***.000.000-**",
      "***.111.222-**",
      "**.***.***/0001-**",
      "OUTRA PESSOA QUALQUER",
    ]) {
      expect(previewText).not.toContain(sensitive);
    }
    expect(previewText).toContain("ENERGIA EXEMPLO LTDA");
    // Nenhum nome/sigla/código de instituição no DOM do wizard.
    expect(previewText).not.toMatch(/CAIXA|Itaú|Uniclass|Nubank|Bradesco|Santander|\b104\b|\b341\b/);

    // Captura o POST /api/import e confirma payload mínimo sem PII.
    const importBodies: string[] = [];
    page.on("request", (request) => {
      if (
        new URL(request.url()).pathname === "/api/import" &&
        request.method() === "POST"
      ) {
        importBodies.push(request.postData() ?? "");
      }
    });
    const importResponsePromise = page.waitForResponse(
      (response) =>
        new URL(response.url()).pathname === "/api/import" &&
        response.request().method() === "POST",
    );
    await page.getByRole("button", { name: /Enviar 4 lançamento\(s\) sanitizado\(s\)/ }).click();
    const importResponse = await importResponsePromise;
    expect(importResponse.status()).toBe(200);
    const importBody = (await importResponse.json()) as { ok?: boolean; imported?: number };
    expect(importBody.ok).toBe(true);
    expect(importBody.imported).toBe(4);

    expect(importBodies).toHaveLength(1);
    const payload = JSON.parse(importBodies[0]!) as {
      source: string;
      documentType: string;
      metadata: {
        bank?: {
          adapterId?: string;
          profileId?: string;
          bankCode?: string;
          parserLayer?: string;
          accountId?: string;
          balanceVerified?: boolean;
          openingBalance?: number;
        };
      };
      targetAccount?: { mode?: string; accountId?: string };
      accountMatchKey?: string;
      rows: Array<Record<string, unknown>>;
    };
    expect(payload.documentType).toBe("BANK_STATEMENT");
    expect(payload.metadata.bank).toMatchObject({
      parserLayer: "DEDICATED",
      balanceVerified: true,
      openingBalance: 1000,
    });
    // Contrato anônimo: nunca envia adapterId/profileId/bankCode nem nome de banco.
    expect(payload.metadata.bank).not.toHaveProperty("adapterId");
    expect(payload.metadata.bank).not.toHaveProperty("profileId");
    expect(payload.metadata.bank).not.toHaveProperty("bankCode");
    expect(payload.metadata.bank).not.toHaveProperty("bankName");
    expect(payload.targetAccount).toMatchObject({ mode: "EXISTING" });
    expect(payload.accountMatchKey).toMatch(/^v1\|/);
    expect(payload.rows).toHaveLength(4);
    expect(payload.rows[0]).toMatchObject({ type: "TRANSFER", paymentMethod: "PIX" });
    expect(payload.rows[0]).not.toHaveProperty("needsReview");
    expect(String(payload.rows[2].description)).toContain("ENERGIA EXEMPLO LTDA");
    const serialized = JSON.stringify(payload);
    for (const sensitive of [
      "CLIENTE TESTE DA SILVA",
      "Cliente Teste",
      "9999/1234.000000000001-9",
      "***.000.000-**",
      "***.111.222-**",
      "**.***.***/0001-**",
      "OUTRA PESSOA QUALQUER",
      "171156",
      "171158",
      "171159",
      "171160",
      "Alô CAIXA",
      "SAC CAIXA",
    ]) {
      expect(serialized).not.toContain(sensitive);
    }
    expect(serialized).not.toMatch(/\d{3}\.\d{3}\.\d{3}/);
    expect(serialized).not.toMatch(/caixa-bank-statement|adapterId|profileId|bankCode/);
    await api.dispose();
  });

  test("fallback genérico (camada 3) com outro banco, selo de saldo e paridade pt-BR/en-US", async ({
    page,
    playwright,
    baseURL,
  }) => {
    test.setTimeout(150_000);
    const origin = baseURL!;
    const api = await playwright.request.newContext({ baseURL, storageState });
    await resetFinancial(api, origin);
    await setLocale(api, origin, "pt-BR");

    await authed(page, "/importar");
    await page.getByLabel("Tipo de documento").selectOption("BANK_STATEMENT");
    await uploadFixture(page, "e2e/fixtures/statements/generic-banco-horizonte.csv");

    await expect(page.getByTestId("import-adapter-badge")).toHaveText(
      "Extrato bancário (genérico)",
      { timeout: 30_000 },
    );
    await expect(page.getByTestId("import-adapter-layer")).toHaveText("Camada 3");
    await expect(page.getByTestId("import-adapter-confidence")).toContainText(/Confiança \d+%/);
    await expect(page.getByTestId("import-balance-seal")).toHaveText("Saldo reconciliado");
    await expect(page.getByTestId("import-balance-formula")).toContainText("Saldo Inicial");
    await expect(page.getByTestId("import-account-required")).toBeVisible();
    await expect(page.getByTestId("import-account-select")).toBeVisible();
    await expect(page.getByTestId("manual-mapping-card")).toBeVisible();
    await expect(page.getByLabel("Coluna de Data")).toBeVisible();
    await expect(page.getByTestId("import-row-0")).toContainText("PIX RECEBIDO CLIENTE");
    await expect(page.getByTestId("import-submit")).toBeDisabled();
    const genericPreviewText = await page.locator("body").innerText();
    expect(genericPreviewText).not.toMatch(/Itaú|Uniclass|CAIXA|Nubank|Bradesco|Santander|\b001\b|\b341\b|\b104\b/);

    // Paridade i18n (en-US) dos novos controles/indicadores.
    await page.getByTestId("app-language-switcher").getByTestId("locale-en-US").click();
    await expect(page.locator("html")).toHaveAttribute("lang", "en");
    await expect(page.getByTestId("import-adapter-badge")).toHaveText("Bank statement (generic)");
    await expect(page.getByTestId("import-adapter-confidence")).toContainText(/Confidence \d+%/);
    await expect(page.getByTestId("import-adapter-layer")).toHaveText("Layer 3");
    await expect(page.getByTestId("import-balance-seal")).toHaveText("Balance reconciled");
    await expect(page.getByTestId("import-balance-formula")).toContainText("Opening balance");
    await expect(page.getByTestId("import-account-required")).toContainText(
      "Select whether this statement belongs to an existing account or create a new anonymized account before importing.",
    );
    await expect(page.getByTestId("import-account-select")).toContainText(
      "Select the target account",
    );
    await expect(page.getByTestId("import-account-select")).toContainText(
      "Create new anonymized account (Conta 02)",
    );
    await expect(page.getByLabel("Date column")).toBeVisible();
    await expect(page.getByLabel("First data row")).toBeVisible();
    await expect(page.getByTestId("import-adapter-select")).toContainText(
      "Automatic (by confidence)",
    );
    await api.dispose();
  });

  test("mapeamento manual assistido resolve layout inédito com baixa confiança e smart-parse sanitizado", async ({
    page,
    playwright,
    baseURL,
  }) => {
    test.setTimeout(150_000);
    const origin = baseURL!;
    const api = await playwright.request.newContext({ baseURL, storageState });
    await resetFinancial(api, origin);
    await setLocale(api, origin, "pt-BR");

    const weirdCsv = [
      "Cliente: CLIENTE TESTE DA SILVA",
      "Conta: 9999/1234.000000000001-9",
      "ARQUIVO;COLUNA B;COLUNA C",
      "05/12/2026;PIX RECEBIDO Cliente Teste;200,00",
      "06/12/2026;PAGAMENTO BOLETO;90,00",
    ].join("\n");

    const smartBodies: string[] = [];
    page.on("request", (request) => {
      if (request.url().includes("/api/import/smart-parse")) {
        smartBodies.push(request.postData() ?? "");
      }
    });

    await authed(page, "/importar");
    await page.getByLabel("Tipo de documento").selectOption("BANK_STATEMENT");
    await page.locator("#file-input").setInputFiles({
      name: "extrato-inedito.csv",
      mimeType: "text/csv",
      buffer: Buffer.from(weirdCsv, "utf8"),
    });

    await expect(page.getByTestId("manual-mapping-card")).toBeVisible({ timeout: 30_000 });
    await expect(page.getByTestId("import-adapter-layer")).toContainText("Camada 3");
    await page.waitForTimeout(700);
    for (const body of smartBodies) {
      expect(body).not.toContain("CLIENTE TESTE DA SILVA");
      expect(body).not.toContain("9999/1234.000000000001-9");
    }

    await page.getByTestId("manual-date-column").selectOption("0");
    await page.getByTestId("manual-description-column").selectOption("1");
    await page.getByTestId("manual-amount-column").selectOption("2");
    await page.getByTestId("manual-start-row").fill("4");
    await page.getByTestId("manual-apply-mapping").click();

    await expect(page.getByTestId("import-adapter-badge")).toHaveText("Mapeamento manual");
    await expect(page.getByTestId("import-adapter-layer")).toHaveText("Camada 4");
    await expect(page.getByTestId("import-adapter-confidence")).toContainText(/Confiança 100%/);
    await expect(page.getByTestId("import-row-0")).toContainText("PIX RECEBIDO");
    await expect(page.getByTestId("import-row-1")).toContainText("PAGAMENTO BOLETO");
    await expect(page.getByTestId("import-account-required")).toBeVisible();
    await expect(page.getByTestId("import-submit")).toBeDisabled();
    const previewText = await page.locator("body").innerText();
    expect(previewText).not.toContain("CLIENTE TESTE DA SILVA");
    expect(previewText).not.toContain("9999/1234.000000000001-9");
    await api.dispose();
  });
});
