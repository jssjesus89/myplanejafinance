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

test.afterAll(async ({ playwright, baseURL }) => {
  const origin = baseURL!;
  const api = await playwright.request.newContext({ baseURL, storageState });
  await api.post("/api/account/reset-financial", {
    headers: { Origin: origin },
    data: { password: DEMO.password, confirmation: "ZERAR" },
  });
  await api.patch("/api/account/locale", {
    headers: { Origin: origin },
    data: { locale: "pt-BR" },
  });
  await api.dispose();
});

async function authed(page: Page, target: string) {
  await page.context().addCookies(storageState.cookies);
  await page.goto(target);
}

test.describe("CAIXA — integridade monetária no wizard", () => {
  test("CSV sintético com '538 D' no lugar de '5,38 D' é corrigido pela cadeia de saldos e exibido como R$ 5,38", async ({
    page,
    playwright,
    baseURL,
  }) => {
    test.setTimeout(120_000);
    const origin = baseURL!;
    const api = await playwright.request.newContext({ baseURL, storageState });
    await api.post("/api/account/reset-financial", {
      headers: { Origin: origin },
      data: { password: DEMO.password, confirmation: "ZERAR" },
    });
    await api.patch("/api/account/locale", {
      headers: { Origin: origin },
      data: { locale: "pt-BR" },
    });

    await authed(page, "/importar");
    await page.getByLabel("Tipo de documento").selectOption("BANK_STATEMENT");
    const buffer = await readFile(
      path.join(process.cwd(), "e2e/fixtures/statements/caixa-corrompido-sintetico.csv"),
    );
    await page.locator("#file-input").setInputFiles({
      name: "caixa-corrompido-sintetico.csv",
      mimeType: "text/csv",
      buffer,
    });

    await expect(page.getByTestId("import-adapter-badge")).toHaveText(
      "Extrato reconhecido (padrão dedicado)",
      { timeout: 30_000 },
    );
    await expect(page.getByTestId("import-balance-seal")).toHaveText("Saldo reconciliado");
    await expect(page.getByTestId("import-row-3")).toContainText("5,38");
    await expect(page.getByTestId("import-row-3")).not.toContainText("538,00");
    const bodyText = await page.locator("body").innerText();
    expect(bodyText).not.toMatch(/TITULAR EXEMPLO DA SILVA|0000\/3701|123\.456\/0|\*\*\*111\.222\*\*\*|\*\*\*555\.666\*\*\*/);
    await api.dispose();
  });
});
