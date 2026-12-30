import { expect, test, type APIRequestContext, type Page } from "@playwright/test";
import { setLocale } from "./api-helpers";
import { buildSyntheticCreditCardInvoicePdf } from "./fixtures/synthetic-invoice-pdf";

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

async function authed(page: Page, target: string) {
  await page.context().addCookies(storageState.cookies);
  await page.goto(target);
}

test.afterAll(async ({ playwright, baseURL }) => {
  const origin = baseURL!;
  const api = await playwright.request.newContext({ baseURL, storageState });
  await setLocale(api, origin, "pt-BR");
  await resetFinancial(api, origin);
  await api.dispose();
});

test("fatura PDF local: resumo informativo, encargo real desmarcável, prova em 2 níveis e card persistido", async ({
  page,
  playwright,
  baseURL,
}) => {
  test.setTimeout(240_000);
  const origin = baseURL!;
  const api = await playwright.request.newContext({ baseURL, storageState });
  await resetFinancial(api, origin);
  await setLocale(api, origin, "pt-BR");
  await api.dispose();

  await authed(page, "/importar");
  await page.getByLabel("Tipo de documento").selectOption("CREDIT_CARD");
  await page.locator("#file-input").setInputFiles({
    name: "fatura-sintetica.pdf",
    mimeType: "application/pdf",
    buffer: buildSyntheticCreditCardInvoicePdf(),
  });

  await expect(page.getByTestId("import-card-summary")).toBeVisible({ timeout: 60_000 });
  await expect(page.getByTestId("import-extraction-pass")).toContainText("Passagem 1");
  await expect(page.getByTestId("import-card-summary")).toContainText(
    "Resumo informativo (não entra nas despesas do mês)",
  );
  await expect(page.getByTestId("import-summary-next-invoice")).toContainText("50,00");
  await expect(page.getByTestId("import-summary-other-invoices")).toContainText("20,00");
  await expect(page.getByTestId("import-summary-future-total")).toContainText("70,00");
  await expect(page.getByTestId("import-summary-limit-total")).toContainText("1.000,00");
  await expect(page.getByTestId("import-summary-limit-used")).toContainText("320,00");
  await expect(page.getByTestId("import-summary-limit-available")).toContainText("680,00");
  await expect(page.getByTestId("import-summary-previous-invoice")).toContainText("100,00");
  await expect(page.getByTestId("import-summary-last-payment")).toContainText("100,00");
  await expect(page.getByTestId("import-summary-declared-purchases")).toContainText("250,00");
  await expect(page.getByTestId("import-summary-charges")).toContainText("10,50");

  // Provas: Nível 1, Nível 2 e bônus (próxima + demais; lançamentos + próximas = utilizado; utilizado + disponível = total).
  await expect(page.getByTestId("import-proof-level1-status")).toHaveText("OK");
  await expect(page.getByTestId("import-proof-level2-status")).toHaveText("OK");
  await expect(page.getByTestId("import-proof-next-invoices-status")).toHaveText("OK");
  await expect(page.getByTestId("import-proof-limit-usage-status")).toHaveText("OK");
  await expect(page.getByTestId("import-proof-limit-total-status")).toHaveText("OK");
  await expect(page.getByTestId("import-reconciliation-seal")).toHaveText("Fatura reconciliada");
  await expect(page.getByTestId("import-included-total")).toContainText("260,50");

  // Linha separada de encargo real, com badge, marcada por padrão.
  await expect(page.getByTestId("import-row-2")).toContainText("Juros do rotativo (encargo real)");
  await expect(page.getByTestId("import-row-charge-badge-2")).toContainText(
    "Encargo real da fatura",
  );
  await expect(page.getByTestId("import-row-2")).toContainText("Seguros, Taxas e Assinaturas");
  const chargeCheckbox = page.getByTestId("import-row-include-2");
  await expect(chargeCheckbox).toBeChecked();

  // Desmarcar recalcula apenas o total a importar; a prova real permanece intacta.
  await chargeCheckbox.uncheck();
  await expect(page.getByTestId("import-row-2")).toHaveAttribute("data-excluded", "true");
  await expect(page.getByTestId("import-row-excluded-2")).toContainText("não será importada");
  await expect(page.getByTestId("import-included-total")).toContainText("250,00");
  await expect(page.getByTestId("import-included-total")).not.toContainText("260,50");
  await expect(page.getByTestId("import-proof-level1-status")).toHaveText("OK");
  await expect(page.getByTestId("import-proof-level2-status")).toHaveText("OK");
  await expect(page.getByTestId("import-reconciliation-seal")).toHaveText("Fatura reconciliada");

  // Remarca e importa; o encargo real deve persistir como despesa separada e o resumo no card do cartão.
  await chargeCheckbox.check();
  await expect(page.getByTestId("import-included-total")).toContainText("260,50");
  await expect(page.getByTestId("import-submit")).toBeEnabled({ timeout: 30_000 });
  const importResponse = page.waitForResponse(
    (response) =>
      response.url().includes("/api/import") && response.request().method() === "POST" && !response.url().includes("preview-diff"),
  );
  await page.getByTestId("import-submit").click();
  const response = await importResponse;
  expect(response.status()).toBe(200);
  const payload = (await response.json()) as { imported?: number };
  expect(payload.imported).toBe(3);

  await authed(page, "/cartao");
  await expect(page.getByTestId("card-statement-info")).toBeVisible({ timeout: 30_000 });
  await expect(page.getByTestId("card-statement-info")).toContainText(
    "não entra nas despesas do mês",
  );
  await expect(page.getByTestId("card-info-next-invoice")).toContainText("50,00");
  await expect(page.getByTestId("card-info-other-invoices")).toContainText("20,00");
  await expect(page.getByTestId("card-info-future-total")).toContainText("70,00");
  await expect(page.getByTestId("card-info-declared-purchases")).toContainText("250,00");
  await expect(page.getByTestId("card-info-charges")).toContainText("10,50");
  await expect(page.getByTestId("card-info-last-payment")).toContainText("100,00");
});
