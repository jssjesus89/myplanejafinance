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

    await expect(page.getByTestId("import-adapter-badge")).toHaveText("Itaú Uniclass", {
      timeout: 30_000,
    });
    await expect(page.getByTestId("import-adapter-confidence")).toContainText(/Confiança \d+%/);
    await expect(page.getByTestId("import-adapter-layer")).toHaveText("Camada 1");
    await expect(page.getByTestId("import-balance-seal")).toHaveText("Saldo não verificável");
    await expect(page.getByTestId("import-single-account-warning")).toContainText(
      "importar um extrato de outra instituição pode atualizar o saldo da conta principal",
    );
    await expect(page.getByText("Pré-visualização sanitizada")).toBeVisible();
    await expect(page.getByTestId("import-row-0")).toContainText("PIX RECEBIDO SALARIO");
    await expect(page.getByTestId("import-row-1")).toContainText("PIX ENVIADO FORNECEDOR");
    await expect(page.getByTestId("import-adapter-select")).toHaveValue("");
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
      "CAIXA — Extrato por período",
      { timeout: 30_000 },
    );
    await expect(page.getByTestId("import-adapter-confidence")).toContainText(/Confiança \d+%/);
    await expect(page.getByTestId("import-adapter-layer")).toHaveText("Camada 1");
    await expect(page.getByTestId("import-balance-seal")).toHaveText("Saldo reconciliado");
    await expect(page.getByTestId("import-balance-formula")).toContainText("Saldo Inicial");
    await expect(page.getByTestId("import-balance-formula")).toContainText("Saldo Final");
    await expect(page.getByTestId("import-single-account-warning")).toBeVisible();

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

    // Captura o POST /api/import e confirma payload mínimo sem PII.
    const importBodies: string[] = [];
    page.on("request", (request) => {
      if (request.url().includes("/api/import") && request.method() === "POST") {
        importBodies.push(request.postData() ?? "");
      }
    });
    const importResponsePromise = page.waitForResponse(
      (response) =>
        response.url().includes("/api/import") && response.request().method() === "POST",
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
          balanceVerified?: boolean;
          openingBalance?: number;
        };
      };
      rows: Array<Record<string, unknown>>;
    };
    expect(payload.documentType).toBe("BANK_STATEMENT");
    expect(payload.metadata.bank).toMatchObject({
      adapterId: "caixa-bank-statement",
      profileId: "caixa",
      bankCode: "104",
      balanceVerified: true,
      openingBalance: 1000,
    });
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
    await expect(page.getByTestId("import-single-account-warning")).toBeVisible();
    await expect(page.getByTestId("manual-mapping-card")).toBeVisible();
    await expect(page.getByLabel("Coluna de Data")).toBeVisible();
    await expect(page.getByTestId("import-row-0")).toContainText("PIX RECEBIDO CLIENTE");

    // Paridade i18n (en-US) dos novos controles/indicadores.
    await page.getByTestId("app-language-switcher").getByTestId("locale-en-US").click();
    await expect(page.locator("html")).toHaveAttribute("lang", "en");
    await expect(page.getByTestId("import-adapter-badge")).toHaveText("Bank statement (generic)");
    await expect(page.getByTestId("import-adapter-confidence")).toContainText(/Confidence \d+%/);
    await expect(page.getByTestId("import-adapter-layer")).toHaveText("Layer 3");
    await expect(page.getByTestId("import-balance-seal")).toHaveText("Balance reconciled");
    await expect(page.getByTestId("import-balance-formula")).toContainText("Opening balance");
    await expect(page.getByTestId("import-single-account-warning")).toContainText(
      "importing a statement from another institution may update the balance of your main account",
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
    const previewText = await page.locator("body").innerText();
    expect(previewText).not.toContain("CLIENTE TESTE DA SILVA");
    expect(previewText).not.toContain("9999/1234.000000000001-9");
    await api.dispose();
  });
});
