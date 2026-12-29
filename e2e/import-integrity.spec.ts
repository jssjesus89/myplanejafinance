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

test.afterAll(async ({ playwright, baseURL }) => {
  const origin = baseURL!;
  const api = await playwright.request.newContext({ baseURL, storageState });
  await setLocale(api, origin, "pt-BR");
  await resetFinancial(api, origin);
  await api.dispose();
});

test("fatura com valor divergente: fail-closed, edição inline de valor/tipo, prova BigInt, Modo Discreto e persistência", async ({
  page,
  playwright,
  baseURL,
}) => {
  test.setTimeout(300_000);
  const origin = baseURL!;
  const api = await playwright.request.newContext({ baseURL, storageState });
  await resetFinancial(api, origin);
  await setLocale(api, origin, "pt-BR");

  await authed(page, "/importar");
  await page.getByLabel("Tipo de documento").selectOption("CREDIT_CARD");
  const buffer = await readFile(
    path.join(process.cwd(), "e2e/fixtures/credit-card-divergent.csv"),
  );
  await page.locator("#file-input").setInputFiles({
    name: "fatura-cartao-divergente.csv",
    mimeType: "text/csv",
    buffer,
  });

  await expect(page.getByText("Pré-visualização sanitizada")).toBeVisible({ timeout: 30_000 });
  await expect(page.getByTestId("import-reconciliation-seal")).toHaveText("Divergência detectada");
  await expect(page.getByTestId("import-reconciliation-card")).toContainText("Total extraído");
  await expect(page.getByTestId("import-reconciliation-extracted")).toContainText("120,91");
  await expect(page.getByTestId("import-reconciliation-declared")).toContainText("261,24");
  await expect(page.getByTestId("import-reconciliation-difference")).toContainText(
    "Diferença de R$ 140,33",
  );
  await expect(page.getByTestId("import-reconciliation-header-badge")).toContainText(
    "Divergência detectada",
  );

  // Fail-closed: há linhas suspeitas e divergência > R$ 0,01 sem confirmação.
  await expect(page.getByTestId("import-submit")).toBeDisabled();
  await expect(page.getByTestId("import-integrity-confirm-label")).toContainText(
    "Conferi os valores divergentes e assumo a importação mesmo com diferença de R$ 140,33",
  );

  // Aba "A revisar" com contador e alerta vermelho de valor fragmentado.
  await expect(page.getByTestId("import-filter-review")).toContainText("A revisar (2)");
  await page.getByTestId("import-filter-review").click();
  await expect(page.getByTestId("import-row-1")).toBeVisible();
  await expect(page.getByTestId("import-row-2")).toBeVisible();
  await expect(page.getByTestId("import-row-0")).toHaveCount(0);
  await expect(page.getByTestId("import-amount-suspect-1")).toContainText(
    "A revisar — possível valor fragmentado",
  );
  await expect(page.getByTestId("import-amount-suspect-1")).toContainText(
    'Dígitos isolados adjacentes ao valor ("14")',
  );
  await expect(page.getByTestId("import-amount-suspect-2")).toContainText(",33");

  // Edição inline do valor: validação de entrada inválida bloqueia o envio.
  await page.getByTestId("import-row-amount-edit-1").click();
  const amountInput1 = page.getByTestId("import-row-amount-input-1");
  await expect(amountInput1).toBeVisible();
  await amountInput1.fill("-5");
  await expect(page.getByTestId("import-row-amount-error-1")).toContainText("valor positivo");
  await expect(page.getByTestId("import-submit")).toBeDisabled();
  await amountInput1.fill("145,91");
  await expect(page.getByTestId("import-row-amount-error-1")).toHaveCount(0);
  await amountInput1.press("Enter");

  await expect(page.getByTestId("import-row-amount-1")).toContainText("145,91");
  await expect(page.getByTestId("import-manual-amount-badge-1")).toContainText(
    "Valor alterado manualmente",
  );
  await expect(page.getByTestId("import-manual-amount-detail-1")).toContainText(
    "Original lido: R$ 5,91 → Ajustado: R$ 145,91",
  );
  await expect(page.getByTestId("import-manual-amount-summary")).toContainText(
    "1 lançamento(s) tiveram o valor ajustado manualmente durante a revisão. Confira antes de confirmar o envio.",
  );
  await expect(page.getByTestId("import-reconciliation-difference")).toContainText(
    "Diferença de R$ 0,33",
  );
  await expect(page.getByTestId("import-amount-suspect-1")).toHaveCount(0);

  // Modo Discreto mascara valor atual, original, tooltip e prova de fechamento.
  await page.keyboard.press("Control+Shift+H");
  await expect(page.getByTestId("privacy-stealth-active")).toBeVisible();
  const maskedDetail = page.getByTestId("import-manual-amount-detail-1");
  await expect(maskedDetail).not.toContainText("5,91");
  await expect(maskedDetail).not.toContainText("145,91");
  const maskedBadgeTitle =
    (await page.getByTestId("import-manual-amount-badge-1").getAttribute("title")) ?? "";
  expect(maskedBadgeTitle).not.toMatch(/R\$\s*[\d]/);
  await expect(page.getByTestId("import-row-amount-1")).toHaveAttribute("data-masked", "true");
  await expect(page.getByTestId("import-amount-suspect-2")).not.toContainText(",33");
  await expect(page.getByTestId("import-amount-suspect-2")).toContainText("(••••)");
  await expect(page.getByTestId("import-reconciliation-card")).not.toContainText(/R\$\s*[\d]/);
  const previewTextInStealth = await page.getByTestId("import-reconciliation-card").innerText();
  expect(previewTextInStealth).not.toMatch(/R\$\s*[\d]/);
  await page.keyboard.press("Control+Shift+H");
  await expect(page.getByTestId("privacy-stealth-active")).toHaveCount(0);

  // Corrige a segunda linha (15,00 -> 15,33) e a prova zera em BigInt.
  await page.getByTestId("import-row-amount-edit-2").click();
  const amountInput2 = page.getByTestId("import-row-amount-input-2");
  await amountInput2.fill("15,33");
  await page.getByTestId("import-row-amount-confirm-2").click();
  await expect(page.getByTestId("import-manual-amount-badge-2")).toContainText(
    "Valor alterado manualmente",
  );
  await expect(page.getByTestId("import-reconciliation-seal")).toHaveText("Fatura reconciliada");
  await expect(page.getByTestId("import-reconciliation-difference")).toHaveCount(0);
  await expect(page.getByTestId("import-reconciliation-header-badge")).toContainText(
    "Fatura reconciliada",
  );
  await expect(page.getByTestId("import-manual-amount-summary")).toContainText(
    "2 lançamento(s) tiveram o valor ajustado manualmente durante a revisão.",
  );
  await expect(page.getByTestId("import-filter-review")).toContainText("A revisar (0)");
  await page.getByTestId("import-filter-all").click();
  await expect(page.getByTestId("import-row-0")).toBeVisible();

  // Restaurar original volta ao valor lido e reabre o alerta/divergência.
  await page.getByTestId("import-manual-amount-restore-2").click();
  await expect(page.getByTestId("import-row-amount-2")).toContainText("15,00");
  await expect(page.getByTestId("import-manual-amount-badge-2")).toHaveCount(0);
  await expect(page.getByTestId("import-reconciliation-seal")).toHaveText("Divergência detectada");
  // Corrige novamente para seguir com a prova fechada.
  await page.getByTestId("import-row-amount-edit-2").click();
  await page.getByTestId("import-row-amount-input-2").fill("15,33");
  await page.getByTestId("import-row-amount-input-2").press("Enter");
  await expect(page.getByTestId("import-reconciliation-seal")).toHaveText("Fatura reconciliada");

  // Alteração inline de TIPO: Saída -> Estorno (badge, sinal/cor e prova).
  const typeSelect0 = page.getByTestId("import-row-type-0");
  await typeSelect0.selectOption("REFUND");
  await expect(page.getByTestId("import-manual-type-badge-0")).toContainText(
    "Tipo alterado manualmente",
  );
  await expect(page.getByTestId("import-row-amount-0")).toHaveAttribute("data-amount-tone", "in");
  await expect(page.getByTestId("import-reconciliation-seal")).toHaveText("Divergência detectada");
  await expect(page.getByTestId("import-reconciliation-difference")).toContainText(
    "Diferença de R$ 200,00",
  );
  await expect(page.getByTestId("import-submit")).toBeDisabled();
  await page.getByTestId("import-manual-type-restore-0").click();
  await expect(page.getByTestId("import-manual-type-badge-0")).toHaveCount(0);
  await expect(page.getByTestId("import-reconciliation-seal")).toHaveText("Fatura reconciliada");

  // Saída -> Transferência: neutra, categoria desabilitada, prova recalcula.
  await page.getByTestId("import-row-type-0").selectOption("TRANSFER");
  await expect(page.getByTestId("import-manual-type-badge-0")).toContainText(
    "Tipo alterado manualmente",
  );
  await expect(page.getByTestId("import-row-amount-0")).toHaveAttribute(
    "data-amount-tone",
    "transfer",
  );
  await expect(page.getByTestId("import-row-category-0")).toBeDisabled();
  await expect(page.getByTestId("import-reconciliation-difference")).toContainText(
    "Diferença de R$ 100,00",
  );
  await page.getByTestId("import-manual-type-restore-0").click();
  await expect(page.getByTestId("import-reconciliation-seal")).toHaveText("Fatura reconciliada");

  // Saída -> Entrada: categoria incompatível ajustada para Outras Receitas.
  await page.getByTestId("import-row-type-0").selectOption("INCOME");
  await expect(page.getByTestId("import-manual-type-badge-0")).toContainText(
    "Tipo alterado manualmente",
  );
  await expect(page.getByTestId("import-row-amount-0")).toHaveAttribute("data-amount-tone", "in");
  await expect(page.getByTestId("import-row-category-0")).toHaveValue("outras-receitas");
  await expect(page.getByTestId("import-category-adjusted-0")).toContainText(
    "Categoria ajustada para Outras Receitas por compatibilidade com Entrada.",
  );
  await expect(page.getByTestId("import-summary-income-personal")).toContainText("100,00");
  await expect(page.getByTestId("import-reconciliation-difference")).toContainText(
    "Diferença de R$ 100,00",
  );

  // Envio fail-closed: exige confirmação consciente da divergência restante.
  await expect(page.getByTestId("import-integrity-confirm-label")).toContainText(
    "Conferi os valores divergentes e assumo a importação mesmo com diferença de R$ 100,00",
  );
  await expect(page.getByTestId("import-submit")).toBeDisabled();
  await page.getByTestId("import-integrity-confirm").check();
  await expect(page.getByTestId("import-submit")).toBeEnabled({ timeout: 30_000 });

  const importResponsePromise = page.waitForResponse(
    (response) =>
      new URL(response.url()).pathname === "/api/import" &&
      response.request().method() === "POST",
  );
  await page.getByTestId("import-submit").click();
  const importResponse = await importResponsePromise;
  expect(importResponse.status()).toBe(200);
  expect(await importResponse.json()).toMatchObject({
    ok: true,
    imported: 3,
    createdCount: 3,
  });

  const listResponse = await api.get("/api/transactions?limit=1000");
  expect(listResponse.status()).toBe(200);
  const transactions = ((await listResponse.json()) as {
    transactions: Array<Record<string, any>>;
  }).transactions;
  const supermarket = transactions.find((tx) => tx.description === "SUPERMERCADO CENTRAL 14")!;
  expect(supermarket).toMatchObject({
    amount: 145.91,
    type: "EXPENSE",
    manualAmountOverride: true,
    manualTypeOverride: false,
  });
  const shop = transactions.find((tx) => tx.description === "LOJA TESTE ,33")!;
  expect(shop).toMatchObject({
    amount: 15.33,
    type: "EXPENSE",
    manualAmountOverride: true,
  });
  const market = transactions.find((tx) => tx.description === "COMPRA MERCADO CENTRAL")!;
  expect(market).toMatchObject({
    amount: 100,
    type: "INCOME",
    manualTypeOverride: true,
    category: expect.objectContaining({ slug: "outras-receitas" }),
  });

  // Selos persistentes na tela de Lançamentos.
  await authed(page, "/transacoes");
  await expect(page.getByTestId(`tx-row-${supermarket.id}`)).toContainText("145,91");
  await expect(page.getByTestId(`tx-manual-amount-${supermarket.id}`)).toContainText(
    "Valor ajustado manualmente",
  );
  await expect(page.getByTestId(`tx-manual-amount-${shop.id}`)).toContainText(
    "Valor ajustado manualmente",
  );
  await expect(page.getByTestId(`tx-manual-type-${market.id}`)).toContainText(
    "Tipo ajustado manualmente",
  );

  // Persistência também no Dashboard (livro-caixa do mês da fatura).
  await authed(page, "/dashboard?month=2026-09&account=all");
  await expect(page.getByTestId(`ledger-manual-amount-${supermarket.id}`)).toContainText(
    "Valor ajustado manualmente",
  );
  await expect(page.getByTestId(`ledger-manual-type-${market.id}`)).toContainText(
    "Tipo ajustado manualmente",
  );

  await api.dispose();
});

test("linha datada sem valor aparece em Linhas ignoradas e bloqueia envio até confirmação consciente", async ({
  page,
  playwright,
  baseURL,
}) => {
  const origin = baseURL!;
  const api = await playwright.request.newContext({ baseURL, storageState });
  await resetFinancial(api, origin);
  await setLocale(api, origin, "pt-BR");

  await authed(page, "/importar");
  await page.getByLabel("Tipo de documento").selectOption("CREDIT_CARD");
  const csv = [
    "Total desta fatura;100,00",
    "Data;Descrição;Valor",
    "05/09/2026;COMPRA MERCADO CENTRAL;100,00",
    "04/09/2026;COMPRA SEM VALOR",
  ].join("\n");
  await page.locator("#file-input").setInputFiles({
    name: "fatura-linha-ignorada.csv",
    mimeType: "text/csv",
    buffer: Buffer.from(csv, "utf8"),
  });

  await expect(page.getByText("Pré-visualização sanitizada")).toBeVisible({ timeout: 30_000 });
  await expect(page.getByTestId("import-skipped-lines-card")).toBeVisible();
  await expect(page.getByTestId("import-skipped-lines-card")).toContainText(
    "Linhas ignoradas / não reconhecidas (1)",
  );
  await expect(page.getByTestId("import-skipped-lines-card")).toContainText("Valor inválido");
  await expect(page.getByTestId("import-skipped-lines-card")).toContainText("COMPRA SEM VALOR");
  await expect(page.getByTestId("import-skipped-suspicious-count")).toContainText("Requer atenção");
  await expect(page.getByTestId("import-reconciliation-seal")).toHaveText("Fatura reconciliada");
  await expect(page.getByTestId("import-submit")).toBeDisabled();
  await expect(page.getByTestId("import-integrity-confirm-label")).toContainText(
    "Estou ciente das 1 linha(s) não reconhecida(s) e assumo a importação.",
  );
  await page.getByTestId("import-integrity-confirm").check();
  await expect(page.getByTestId("import-submit")).toBeEnabled({ timeout: 30_000 });

  await api.dispose();
});
