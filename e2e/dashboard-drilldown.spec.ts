import { readFile } from "node:fs/promises";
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
  const api = await playwright.request.newContext({ baseURL, storageState });
  await resetFinancial(api, baseURL!);
  await setLocale(api, baseURL!, "pt-BR");
  await api.dispose();
});

function monthKeyOf(date: Date) {
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}`;
}

function shiftMonthKey(base: Date, delta: number) {
  const target = new Date(base.getFullYear(), base.getMonth() + delta, 1, 12);
  return monthKeyOf(target);
}

function dateOf(month: string, day: number) {
  return `${month}-${String(day).padStart(2, "0")}`;
}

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

function normalizeMoney(value: string) {
  return value.replace(/\u00a0/g, " ").replace(/\s+/g, " ").trim();
}

function parseMoney(value: string) {
  const normalized = normalizeMoney(value);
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

async function seedScenario(api: APIRequestContext, origin: string) {
  const now = new Date();
  const currentMonth = monthKeyOf(now);
  const prevMonth = shiftMonthKey(now, -1);
  const day = dateOf(currentMonth, 1);

  const before = (await (await api.get("/api/accounts")).json()) as {
    accounts: Array<{ id: string }>;
  };
  const primaryId = before.accounts[0]!.id;

  const primaryImport = await api.post("/api/import", {
    headers: { Origin: origin },
    data: {
      source: "CSV",
      documentType: "BANK_STATEMENT",
      targetAccount: { mode: "EXISTING", accountId: primaryId },
      metadata: {
        bank: {
          closingBalance: -1500,
          overdraftLimit: 5000,
          overdraftUsed: 1500,
          balanceVerified: true,
          openingBalance: 500,
          parserLayer: "DEDICATED",
        },
      },
      rows: [
        {
          date: day,
          description: "Salario mensal drilldown",
          amount: 8000,
          type: "INCOME",
          categorySlug: "salario",
          isReimbursable: false,
          paymentMethod: "PAYROLL",
          source: "CSV",
        },
        {
          date: day,
          description: "Freela drilldown",
          amount: 1200,
          type: "INCOME",
          categorySlug: "outras-receitas",
          isReimbursable: false,
          paymentMethod: "PIX",
          source: "CSV",
        },
        {
          date: day,
          description: "Mercado drilldown",
          amount: 600,
          type: "EXPENSE",
          categorySlug: "alimentacao",
          isReimbursable: false,
          paymentMethod: "DEBIT_CARD",
          source: "CSV",
        },
        {
          date: day,
          description: "Uber drilldown",
          amount: 150,
          type: "EXPENSE",
          categorySlug: "deslocamento-uber",
          isReimbursable: true,
          paymentMethod: "CREDIT_CARD",
          source: "CSV",
        },
        {
          date: day,
          description: "Hotel drilldown",
          amount: 250,
          type: "EXPENSE",
          categorySlug: "viagens-hospedagem",
          isReimbursable: true,
          paymentMethod: "CREDIT_CARD",
          source: "CSV",
        },
        {
          date: day,
          description: "Farmacia drilldown",
          amount: 80,
          type: "EXPENSE",
          categorySlug: "saude-farmacia",
          isReimbursable: false,
          paymentMethod: "PIX",
          source: "CSV",
        },
      ],
    },
  });
  expect(primaryImport.status()).toBe(200);

  const secondImport = await api.post("/api/import", {
    headers: { Origin: origin },
    data: {
      source: "CSV",
      documentType: "BANK_STATEMENT",
      targetAccount: { mode: "NEW" },
      metadata: {
        bank: {
          closingBalance: 700,
          overdraftLimit: 1000,
          overdraftUsed: 0,
          balanceVerified: false,
          openingBalance: 0,
          parserLayer: "DEDICATED",
        },
      },
      rows: [
        {
          date: day,
          description: "Aporte conta 02 drilldown",
          amount: 700,
          type: "INCOME",
          categorySlug: "outras-receitas",
          isReimbursable: false,
          paymentMethod: "PIX",
          source: "CSV",
        },
      ],
    },
  });
  expect(secondImport.status()).toBe(200);

  const after = (await (await api.get("/api/accounts")).json()) as {
    accounts: Array<{ id: string; displayAlias: string }>;
  };
  expect(after.accounts.map((account) => account.displayAlias)).toEqual([
    "Conta 01",
    "Conta 02",
  ]);
  const secondId = after.accounts[1]!.id;

  // Transferência neutra (TRANSFER) via API: nunca entra na soma de entradas/saídas.
  const transfer = await api.post("/api/transactions", {
    headers: { Origin: origin },
    data: {
      type: "TRANSFER",
      description: "Transferencia neutra drilldown",
      amount: 300,
      occurredAt: `${day}T12:00:00.000Z`,
      paymentMethod: "PIX",
      source: "MANUAL",
    },
  });
  expect(transfer.ok()).toBeTruthy();

  return { primaryId, secondId, currentMonth, prevMonth };
}

test.describe("dashboard drill-down em Drawer lateral", () => {
  test("PT: cards abrem Drawers, Anterior/Próximo, CSV auditado, filtros, destaque e Modo Discreto", async ({
    page,
    playwright,
    baseURL,
  }) => {
    test.setTimeout(240_000);
    const origin = baseURL!;
    const api = await playwright.request.newContext({ baseURL, storageState });
    await resetFinancial(api, origin);
    await setLocale(api, origin, "pt-BR");
    await seedScenario(api, origin);

    await authed(page, "/dashboard");
    const cardAmount = async (testId: string) =>
      parseMoney(
        await page.getByTestId(testId).locator("[data-amount-tone]").first().innerText(),
      );

    // Cards: fonte única em centavos + 8º card Resultado do Período.
    await expect(page.getByTestId("metric-account-balance")).toContainText("800,00");
    expect(await cardAmount("metric-account-balance")).toBeCloseTo(-800, 2);
    expect(await cardAmount("metric-positive-balances")).toBeCloseTo(700, 2);
    // Saídas/cheque especial usam prefixo semântico "−" (tom de dívida): comparar magnitude.
    expect(Math.abs(await cardAmount("metric-overdraft-used"))).toBeCloseTo(1500, 2);
    expect(await cardAmount("metric-overdraft-limit")).toBeCloseTo(6000, 2);
    expect(await cardAmount("metric-overdraft-available")).toBeCloseTo(4500, 2);
    expect(await cardAmount("metric-period-income")).toBeCloseTo(9900, 2);
    expect(Math.abs(await cardAmount("metric-period-expenses"))).toBeCloseTo(1080, 2);
    expect(await cardAmount("metric-period-result")).toBeCloseTo(8820, 2);
    await expect(page.getByTestId("metric-period-expenses")).toContainText(
      "A receber (reembolsos):",
    );
    await expect(page.getByTestId("metric-period-expenses")).toContainText("400,00");
    // Sem histórico real do mês anterior: MoM do resultado não aparece.
    await expect(page.getByTestId("metric-period-result-mom")).toHaveCount(0);

    const balanceCard = page.getByTestId("metric-account-balance");
    await expect(balanceCard).toHaveJSProperty("tagName", "BUTTON");
    await expect(balanceCard).toHaveAttribute(
      "aria-label",
      "Saldo consolidado (soma das contas) — abrir detalhamento",
    );
    await expect(balanceCard).toHaveAttribute("title", "Clique para ver a composição");
    await expect(balanceCard).toHaveAttribute("aria-haspopup", "dialog");
    expect((await balanceCard.getAttribute("class")) ?? "").toContain("cursor-pointer");
    await expect(page.getByTestId("metric-account-balance-expand")).toBeVisible();

    // Abre Drawer A por clique.
    await balanceCard.click();
    const drawer = page.getByTestId("drilldown-drawer");
    await expect(drawer).toBeVisible();
    await expect(drawer).toHaveAttribute("role", "dialog");
    await expect(drawer).toHaveAttribute("aria-modal", "true");
    await expect(drawer).toHaveAttribute(
      "aria-label",
      "Saldo consolidado (soma das contas) — detalhamento e composição",
    );
    await expect(page).toHaveURL(/detalhe=saldo-consolidado/);
    await expect(page.getByTestId("drilldown-title")).toHaveText(
      "Saldo consolidado (soma das contas)",
    );
    await expect(page.getByTestId("drilldown-account-count")).toContainText("2 conta(s) ativa(s)");
    expect(parseMoney(await page.getByTestId("drilldown-total").innerText())).toBeCloseTo(-800, 2);
    expect(
      parseMoney(await page.getByTestId("drilldown-formula-positive").innerText()),
    ).toBeCloseTo(700, 2);
    expect(
      parseMoney(await page.getByTestId("drilldown-formula-overdraft").innerText()),
    ).toBeCloseTo(-1500, 2);
    expect(
      parseMoney(await page.getByTestId("drilldown-formula-result").innerText()),
    ).toBeCloseTo(-800, 2);
    const accountRow0 = parseMoney(
      await page.getByTestId("drilldown-account-balance-0").innerText(),
    );
    const accountRow1 = parseMoney(
      await page.getByTestId("drilldown-account-balance-1").innerText(),
    );
    expect(accountRow0).toBeCloseTo(-1500, 2);
    expect(accountRow1).toBeCloseTo(700, 2);
    expect(Number((accountRow0 + accountRow1).toFixed(2))).toBeCloseTo(-800, 2);
    expect(
      parseMoney(await page.getByTestId("drilldown-accounts-total").innerText()),
    ).toBeCloseTo(-800, 2);
    await expect(page.getByTestId("drilldown-account-checksum-0")).toContainText("Verificado");
    await expect(page.getByTestId("drilldown-account-checksum-1")).toContainText("Verificar");
    await expect(page.getByTestId("drilldown-account-class-0")).toContainText("DÍVIDA");
    await expect(page.getByTestId("drilldown-account-class-1")).toContainText("LIQUIDEZ");
    await expect(page.getByTestId("drilldown-unverified-alert")).toContainText("1 conta(s)");
    await expect(page.getByTestId("drilldown-account-share-0")).toContainText("100,0%");

    // Exportar CSV: auditoria fechada sem valores + arquivo seguro (CWE-1236).
    const auditPromise = page.waitForResponse(
      (response) =>
        new URL(response.url()).pathname === "/api/insights/export-audit" &&
        response.request().method() === "POST",
    );
    const downloadPromise = page.waitForEvent("download");
    await page.getByTestId("drilldown-export-csv").click();
    const auditResponse = await auditPromise;
    expect(auditResponse.status()).toBe(200);
    expect(auditResponse.request().postDataJSON()).toEqual({
      chartId: "accountsConsolidated",
      format: "CSV",
      anonymizedIndex: false,
    });
    const download = await downloadPromise;
    expect(download.suggestedFilename()).toBe("detalhamento-saldo-consolidado.csv");
    const csvPath = await download.path();
    const csv = await readFile(csvPath!, "utf8");
    expect(csv).toContain("TOTAL CONSOLIDADO");
    expect(csv).toContain("Conta 01");
    expect(csv).toContain(";-1500;");
    expect(csv).not.toMatch(
      /Itaú|Uniclass|CAIXA|Nubank|Bradesco|Santander|COMPE|ISPB|bankCode|fingerprint/i,
    );
    await expect(page.getByTestId("drilldown-export-status")).toHaveText("CSV exportado.");

    // Navegação interna Anterior/Próximo sem fechar o painel.
    await expect(page.getByTestId("drilldown-prev")).toBeDisabled();
    await page.getByTestId("drilldown-next").click();
    await expect(page.getByTestId("drilldown-title")).toHaveText("Total de saldos positivos");
    await expect(page).toHaveURL(/detalhe=saldos-positivos/);
    await expect(page.getByTestId("drilldown-total")).toContainText("700,00");
    await expect(page.getByTestId("drilldown-position")).toHaveText("2 de 8");
    await expect(page.getByTestId("drilldown-positive-row-0")).toContainText("Conta 02");
    await expect(page.getByTestId("drilldown-exclusions-summary")).toContainText(
      "Excluídas: 0 com saldo zerado · 1 com saldo negativo",
    );
    await page.getByTestId("drilldown-exclusions-summary").click();
    await expect(page.getByTestId("drilldown-exclusions")).toContainText(
      "Saldo negativo — não abate os saldos positivos",
    );

    await page.getByTestId("drilldown-next").click();
    await expect(page.getByTestId("drilldown-title")).toHaveText("Uso total de cheque especial");
    await expect(page).toHaveURL(/detalhe=cheque-especial/);
    await expect(page.getByTestId("drilldown-total")).toContainText("1.500,00");
    await expect(page.getByTestId("drilldown-overdraft-usage")).toContainText("25,0%");
    expect(
      parseMoney(await page.getByTestId("drilldown-overdraft-limit-0").innerText()),
    ).toBeCloseTo(5000, 2);
    expect(
      Math.abs(parseMoney(await page.getByTestId("drilldown-overdraft-used-0").innerText())),
    ).toBeCloseTo(1500, 2);
    expect(
      parseMoney(await page.getByTestId("drilldown-overdraft-available-0").innerText()),
    ).toBeCloseTo(3500, 2);
    await expect(page.getByTestId("drilldown-overdraft-usage-0")).toContainText("30,0%");
    await expect(page.getByTestId("drilldown-overdraft-exclusions")).toContainText(
      "Não utilizam cheque especial: 1",
    );

    await page.getByTestId("drilldown-next").click();
    await expect(page.getByTestId("drilldown-title")).toHaveText("Total de entradas");
    await expect(page).toHaveURL(/detalhe=entradas/);
    await expect(page.getByTestId("drilldown-total")).toContainText("9.900,00");
    await expect(page.getByTestId("drilldown-income-account-subtotal-0")).toContainText(
      "Conta 01",
    );
    expect(
      parseMoney(await page.getByTestId("drilldown-income-subtotal-amount-0").innerText()),
    ).toBeCloseTo(9200, 2);
    expect(
      parseMoney(await page.getByTestId("drilldown-income-subtotal-amount-1").innerText()),
    ).toBeCloseTo(700, 2);
    // Resumo por categoria preserva cor e share mascarado via formatShare.
    await expect(page.getByTestId("drilldown-income-category-summary")).toBeVisible();
    await expect(page.getByTestId("drilldown-income-account-summary")).toBeVisible();
    // TRANSFER neutra: explicitamente fora da soma, em toggle informativo.
    await expect(page.getByTestId("drilldown-neutral-toggle")).toContainText("1");
    await page.getByTestId("drilldown-neutral-toggle").click();
    await expect(page.getByTestId("drilldown-neutral-section")).toContainText(
      "Transferencia neutra drilldown",
    );
    await expect(page.getByTestId("drilldown-neutral-section")).toContainText(
      "Transferência neutra — não somada",
    );
    expect(
      parseMoney(await page.getByTestId("drilldown-neutral-amount-0").innerText()),
    ).toBeCloseTo(300, 2);
    await expect(page.getByTestId("drilldown-income-table")).not.toContainText(
      "Transferencia neutra drilldown",
    );
    await page.getByTestId("drilldown-neutral-toggle").click();
    await expect(page.getByTestId("drilldown-neutral-section")).toHaveCount(0);

    // Filtros internos de Entradas: busca, categoria, conta e ordenação.
    await page.getByTestId("drilldown-search").fill("salario");
    await expect(page.getByTestId("drilldown-rows-count")).toContainText("1 de 3");
    await expect(page.getByTestId("drilldown-income-row-0")).toContainText(
      "Salario mensal drilldown",
    );
    expect(
      parseMoney(await page.getByTestId("drilldown-filtered-total").innerText()),
    ).toBeCloseTo(8000, 2);
    await page.getByTestId("drilldown-clear-filters").click();
    await page.getByTestId("drilldown-filter-category").selectOption({ label: "Outras Receitas" });
    await expect(page.getByTestId("drilldown-rows-count")).toContainText("2 de 3");
    expect(
      parseMoney(await page.getByTestId("drilldown-filtered-total").innerText()),
    ).toBeCloseTo(1900, 2);
    await page.getByTestId("drilldown-clear-filters").click();
    await page.getByTestId("drilldown-filter-account").selectOption({ label: "Conta 02" });
    await expect(page.getByTestId("drilldown-rows-count")).toContainText("1 de 3");
    expect(
      parseMoney(await page.getByTestId("drilldown-filtered-total").innerText()),
    ).toBeCloseTo(700, 2);
    await page.getByTestId("drilldown-clear-filters").click();

    // Próximo → Saídas.
    await page.getByTestId("drilldown-next").click();
    await expect(page.getByTestId("drilldown-title")).toHaveText("Total de saídas");
    await expect(page).toHaveURL(/detalhe=saidas/);
    await expect(page.getByTestId("drilldown-total")).toContainText("1.080,00");
    expect(
      parseMoney(await page.getByTestId("drilldown-expenses-receivable").innerText()),
    ).toBeCloseTo(400, 2);
    expect(
      Math.abs(parseMoney(await page.getByTestId("drilldown-expenses-net").innerText())),
    ).toBeCloseTo(680, 2);
    await expect(page.getByTestId("drilldown-rows-count")).toContainText("4 de 4");
    const expenseAmounts = page.locator('[data-testid^="drilldown-expense-amount-"]');
    await expect(expenseAmounts).toHaveCount(4);
    let expensesSum = 0;
    for (let index = 0; index < 4; index += 1) {
      expensesSum += Math.abs(parseMoney(await expenseAmounts.nth(index).innerText()));
    }
    expect(Number(expensesSum.toFixed(2))).toBeCloseTo(1080, 2);

    // Abas: Todas | Próprias | Reembolsáveis | A receber.
    await page.getByTestId("drilldown-expense-tab-receivable").click();
    await expect(page.getByTestId("drilldown-rows-count")).toContainText("2 de 4");
    expect(
      parseMoney(await page.getByTestId("drilldown-filtered-total").innerText()),
    ).toBeCloseTo(400, 2);
    await expect(page.getByTestId("drilldown-expense-status-0")).toContainText("A receber");
    await page.getByTestId("drilldown-expense-tab-personal").click();
    await expect(page.getByTestId("drilldown-rows-count")).toContainText("2 de 4");
    expect(
      parseMoney(await page.getByTestId("drilldown-filtered-total").innerText()),
    ).toBeCloseTo(680, 2);
    await expect(page.getByTestId("drilldown-expense-status-0")).toContainText("Própria");
    await page.getByTestId("drilldown-expense-tab-professional").click();
    await expect(page.getByTestId("drilldown-rows-count")).toContainText("2 de 4");
    expect(
      parseMoney(await page.getByTestId("drilldown-filtered-total").innerText()),
    ).toBeCloseTo(400, 2);
    await page.getByTestId("drilldown-expense-tab-all").click();
    await expect(page.getByTestId("drilldown-rows-count")).toContainText("4 de 4");

    // Filtro por conta nas Saídas (apenas contas com saídas nas opções).
    await expect(
      page.getByTestId("drilldown-filter-account").locator("option"),
    ).toHaveCount(2);
    await page.getByTestId("drilldown-filter-account").selectOption({ label: "Conta 01" });
    await expect(page.getByTestId("drilldown-rows-count")).toContainText("4 de 4");
    await page.getByTestId("drilldown-clear-filters").click();
    // Busca + estado vazio + limpar.
    await page.getByTestId("drilldown-search").fill("hotel");
    await expect(page.getByTestId("drilldown-rows-count")).toContainText("1 de 4");
    expect(
      parseMoney(await page.getByTestId("drilldown-filtered-total").innerText()),
    ).toBeCloseTo(250, 2);
    await page.getByTestId("drilldown-search").fill("naoexiste");
    await expect(page.getByTestId("drilldown-empty-rows")).toBeVisible();
    await page.getByTestId("drilldown-clear-filters").click();
    // Ordenação por valor ascendente → menor saída (80,00) primeiro.
    await page.getByTestId("drilldown-sort").selectOption("valueAsc");
    expect(
      Math.abs(parseMoney(await page.getByTestId("drilldown-expense-amount-0").innerText())),
    ).toBeCloseTo(80, 2);
    await page.getByTestId("drilldown-clear-filters").click();
    // Neutral em Saídas também aparece fora da soma.
    await page.getByTestId("drilldown-neutral-toggle").click();
    await expect(page.getByTestId("drilldown-neutral-section")).toContainText(
      "Transferencia neutra drilldown",
    );
    await page.getByTestId("drilldown-neutral-toggle").click();

    // Fecha no X e restaura o foco no card de origem.
    await page.getByTestId("drilldown-close").click();
    await expect(page.getByTestId("drilldown-drawer")).toHaveCount(0);
    await expect(page).not.toHaveURL(/detalhe=/);
    expect(
      await page.evaluate(() => document.activeElement?.getAttribute("data-testid")),
    ).toBe("metric-account-balance");

    // Enter abre; focus trap mantém o foco dentro do Drawer; Esc fecha.
    await page.getByTestId("metric-positive-balances").focus();
    await page.keyboard.press("Enter");
    await expect(page.getByTestId("drilldown-drawer")).toBeVisible();
    await expect(page.getByTestId("drilldown-title")).toHaveText("Total de saldos positivos");
    await expect(page).toHaveURL(/detalhe=saldos-positivos/);
    await page.keyboard.press("Shift+Tab");
    expect(
      await page.evaluate(() =>
        Boolean(document.activeElement?.closest('[data-testid="drilldown-drawer"]')),
      ),
    ).toBe(true);
    await page.keyboard.press("Escape");
    await expect(page.getByTestId("drilldown-drawer")).toHaveCount(0);
    await expect(page).not.toHaveURL(/detalhe=/);

    // Space abre; clique no overlay fecha.
    await page.getByTestId("metric-period-expenses").focus();
    await page.keyboard.press("Space");
    await expect(page.getByTestId("drilldown-drawer")).toBeVisible();
    await expect(page.getByTestId("drilldown-title")).toHaveText("Total de saídas");
    await page
      .getByTestId("drilldown-drawer-overlay")
      .click({ position: { x: 8, y: 8 } });
    await expect(page.getByTestId("drilldown-drawer")).toHaveCount(0);

    // Modo Discreto: DOM, aria-label, title, barras e percentuais mascarados.
    await page.getByTestId("metric-period-expenses").click();
    await expect(page.getByTestId("drilldown-drawer")).toBeVisible();
    await page.keyboard.press("Control+Shift+H");
    await expect(page.getByTestId("privacy-stealth-active")).toBeVisible();
    const drawerText = await page.getByTestId("drilldown-drawer").innerText();
    expect(drawerText).not.toMatch(/R\$\s*[\d\u00a0]/);
    expect(drawerText).not.toMatch(/\d+[.,]\d+\s*%/);
    expect(drawerText).not.toContain("1.080,00");
    expect(drawerText).not.toContain("400,00");
    expect(drawerText).not.toContain("680,00");
    await expect(page.getByTestId("drilldown-drawer")).toContainText("•••");
    const amountNodes = page
      .getByTestId("drilldown-drawer")
      .locator("[data-amount-tone]");
    expect(await amountNodes.count()).toBeGreaterThan(8);
    expect(
      await page
        .getByTestId("drilldown-drawer")
        .locator("[data-amount-tone]:not([data-masked='true'])")
        .count(),
    ).toBe(0);
    const attributes = await page.getByTestId("drilldown-drawer").evaluate((root) =>
      [root, ...Array.from(root.querySelectorAll("*"))]
        .flatMap((node) =>
          ["title", "aria-label"].map((attr) => node.getAttribute(attr)),
        )
        .filter((value): value is string => Boolean(value)),
    );
    for (const value of attributes) {
      expect(value).not.toMatch(/R\$\s*[\d\u00a0]/);
      expect(value).not.toMatch(/\d{1,3}(?:\.\d{3})*,\d{2}/);
    }
    const barStyles = await page
      .getByTestId("drilldown-drawer")
      .locator('[role="img"][data-masked="true"]')
      .evaluateAll((nodes) =>
        nodes.map((node) => ({
          aria: node.getAttribute("aria-label") ?? "",
          children: Array.from(node.children).map((child) => child.getAttribute("style") ?? ""),
        })),
      );
    expect(barStyles.length).toBeGreaterThan(0);
    for (const bar of barStyles) {
      expect(bar.aria).not.toMatch(/\d/);
      for (const style of bar.children) expect(style).not.toMatch(/width/i);
    }
    const cardTexts = await page.locator("[data-drilldown-card]").allInnerTexts();
    for (const text of cardTexts) expect(text).not.toMatch(/R\$\s*[\d\u00a0]/);
    await page.keyboard.press("Control+Shift+H");
    await expect(page.getByTestId("privacy-stealth-active")).toHaveCount(0);
    await expect(page.getByTestId("drilldown-drawer")).toContainText("1.080,00");
    await page.keyboard.press("Escape");
    await expect(page.getByTestId("drilldown-drawer")).toHaveCount(0);

    // Botões existentes preservados.
    await expect(page.getByTestId("consolidated-export-csv")).toBeVisible();
    await expect(page.getByTestId("consolidated-print")).toBeVisible();
    await expect(page.getByTestId("category-drilldown-button")).toBeVisible();
    await api.dispose();
  });

  test("PT: URL ?detalhe= com account/month, retroativo, deep link, atalho de conta, limites, resultado e MoM real", async ({
    page,
    playwright,
    baseURL,
  }) => {
    test.setTimeout(240_000);
    const origin = baseURL!;
    const api = await playwright.request.newContext({ baseURL, storageState });
    await resetFinancial(api, origin);
    await setLocale(api, origin, "pt-BR");
    const { secondId, prevMonth } = await seedScenario(api, origin);

    // 1) Filtros existentes + mês retroativo: abrir mantém account/month e fecha preservando-os.
    await authed(page, `/dashboard?account=all&month=${prevMonth}`);
    await expect(page.getByTestId("retroactive-banner")).toBeVisible();
    const historicalCard = parseMoney(
      await page
        .getByTestId("metric-account-balance")
        .locator("[data-amount-tone]")
        .first()
        .innerText(),
    );
    await page.getByTestId("metric-account-balance").click();
    await expect(page.getByTestId("drilldown-drawer")).toBeVisible();
    await expect(page).toHaveURL(/detalhe=saldo-consolidado/);
    await expect(page).toHaveURL(/account=all/);
    await expect(page).toHaveURL(new RegExp(`month=${prevMonth}`));
    await expect(page.getByTestId("drilldown-historical-badge")).toBeVisible();
    await expect(page.getByTestId("drilldown-retroactive-note")).toBeVisible();
    await expect(page.getByTestId("drilldown-cutoff-alert")).toHaveCount(0);
    expect(parseMoney(await page.getByTestId("drilldown-total").innerText())).toBeCloseTo(
      historicalCard,
      2,
    );
    await page.keyboard.press("Escape");
    await expect(page.getByTestId("drilldown-drawer")).toHaveCount(0);
    await expect(page).not.toHaveURL(/detalhe=/);
    await expect(page).toHaveURL(/account=all/);
    await expect(page).toHaveURL(new RegExp(`month=${prevMonth}`));

    // 2) ?detalhe= inválido é ignorado.
    await page.goto(`/dashboard?account=all&month=${prevMonth}&detalhe=invalido`);
    await expect(page.getByTestId("metric-account-balance")).toBeVisible();
    await expect(page.getByTestId("drilldown-drawer")).toHaveCount(0);

    // 3) Deep link válido abre direto no Drawer.
    await page.goto(`/dashboard?account=all&month=${prevMonth}&detalhe=saldo-consolidado`);
    await expect(page.getByTestId("drilldown-drawer")).toBeVisible();
    await expect(page.getByTestId("drilldown-title")).toHaveText(
      "Saldo consolidado (soma das contas)",
    );
    await page.keyboard.press("Escape");

    // 4) Atalho "filtrar por conta" (?account=<id> + detalhe) e estados vazios.
    await page.goto("/dashboard?account=all");
    await expect(page.getByTestId("metric-account-balance")).toContainText("800,00");
    await page.getByTestId("metric-account-balance").click();
    const filterHref = await page.getByTestId("drilldown-filter-account-1").getAttribute("href");
    expect(filterHref).toContain(`account=${secondId}`);
    expect(filterHref).toContain("detalhe=saldo-consolidado");
    await page.getByTestId("drilldown-filter-account-1").click();
    await expect(page).toHaveURL(new RegExp(`account=${secondId}`));
    await expect(page).toHaveURL(/detalhe=saldo-consolidado/);
    await expect(page.getByTestId("drilldown-drawer")).toBeVisible();
    await expect(page.getByTestId("drilldown-account-count")).toContainText("1 conta(s) ativa(s)");
    await expect(page.getByTestId("drilldown-total")).toContainText("700,00");
    await expect(page.getByTestId("dashboard-account-filter")).toHaveValue(secondId);
    await page.getByTestId("drilldown-next").click();
    await expect(page.getByTestId("drilldown-title")).toHaveText("Total de saldos positivos");
    await expect(page.getByTestId("drilldown-positive-row-0")).toContainText("Conta 02");
    await page.getByTestId("drilldown-next").click();
    await expect(page.getByTestId("drilldown-title")).toHaveText("Uso total de cheque especial");
    await expect(page.getByTestId("drilldown-empty")).toHaveText(
      "Nenhuma conta utilizando cheque especial neste período",
    );
    await page.getByTestId("drilldown-close").click();
    await expect(page.getByTestId("drilldown-drawer")).toHaveCount(0);

    // 5) Limites, Resultado do Período e comparativo somente com histórico real.
    await page.goto("/dashboard?account=all");
    await page.getByTestId("metric-overdraft-limit").click();
    const drawer = page.getByTestId("drilldown-drawer");
    await expect(page.getByTestId("drilldown-title")).toHaveText("Limite total de cheque especial");
    await expect(page).toHaveURL(/detalhe=limite-total/);
    await expect(page.getByTestId("drilldown-total")).toContainText("6.000,00");
    const limitRow0 = parseMoney(
      await page.getByTestId("drilldown-limit-row-limit-0").innerText(),
    );
    const limitRow1 = parseMoney(
      await page.getByTestId("drilldown-limit-row-limit-1").innerText(),
    );
    expect(Number((limitRow0 + limitRow1).toFixed(2))).toBeCloseTo(6000, 2);
    expect(
      parseMoney(await page.getByTestId("drilldown-limit-row-available-0").innerText()),
    ).toBeCloseTo(3500, 2);
    expect(
      parseMoney(await page.getByTestId("drilldown-limit-row-available-1").innerText()),
    ).toBeCloseTo(1000, 2);

    await page.getByTestId("drilldown-next").click();
    await expect(page.getByTestId("drilldown-title")).toHaveText("Limite disponível total");
    await expect(page).toHaveURL(/detalhe=limite-disponivel/);
    await expect(page.getByTestId("drilldown-total")).toContainText("4.500,00");
    await expect(drawer).toContainText("Calculado individualmente por conta");
    const availableRow0 = parseMoney(
      await page.getByTestId("drilldown-limit-row-available-0").innerText(),
    );
    const availableRow1 = parseMoney(
      await page.getByTestId("drilldown-limit-row-available-1").innerText(),
    );
    expect(Number((availableRow0 + availableRow1).toFixed(2))).toBeCloseTo(4500, 2);
    await expect(page.getByTestId("drilldown-limit-exclusions")).toContainText(
      "Sem limite informado: 0",
    );

    await page.getByTestId("drilldown-next").click();
    await expect(page.getByTestId("drilldown-title")).toHaveText("Resultado do período");
    await expect(page).toHaveURL(/detalhe=resultado-periodo/);
    await expect(page.getByTestId("drilldown-total")).toContainText("8.820,00");
    expect(parseMoney(await page.getByTestId("drilldown-result-income").innerText())).toBeCloseTo(
      9900,
      2,
    );
    expect(
      parseMoney(await page.getByTestId("drilldown-result-expenses").innerText()),
    ).toBeCloseTo(1080, 2);
    expect(parseMoney(await page.getByTestId("drilldown-result-net").innerText())).toBeCloseTo(
      8820,
      2,
    );
    await expect(page.getByTestId("drilldown-result-no-history")).toHaveText(
      "Sem histórico real do mês anterior para comparar.",
    );
    await expect(page.getByTestId("drilldown-next")).toBeDisabled();
    await page.getByTestId("drilldown-result-open-income").click();
    await expect(page.getByTestId("drilldown-title")).toHaveText("Total de entradas");
    await expect(page).toHaveURL(/detalhe=entradas/);
    await page.keyboard.press("Escape");

    // Cria histórico real no mês anterior → MoM do Resultado aparece no card e no Drawer.
    const previousTx = await api.post("/api/transactions", {
      headers: { Origin: origin },
      data: {
        type: "INCOME",
        description: "Entrada mes anterior drilldown",
        amount: 100,
        occurredAt: `${prevMonth}-05T12:00:00.000Z`,
        paymentMethod: "PIX",
        source: "MANUAL",
      },
    });
    expect(previousTx.ok()).toBeTruthy();
    await page.goto("/dashboard?detalhe=resultado-periodo");
    await expect(drawer).toBeVisible();
    await expect(page.getByTestId("drilldown-result-mom")).toContainText(
      "Resultado no mês anterior",
    );
    expect(
      parseMoney(await page.getByTestId("drilldown-result-previous").innerText()),
    ).toBeCloseTo(100, 2);
    await page.keyboard.press("Escape");
    await expect(page.getByTestId("drilldown-drawer")).toHaveCount(0);
    await expect(page.getByTestId("metric-period-result-mom")).toBeVisible();
    await expect(page.getByTestId("metric-period-result-mom")).toContainText(
      "vs. mês anterior",
    );

    // 6) Desktop: clicar conta no Drawer mantém o painel aberto e destaca a linha.
    await page.getByTestId("metric-account-balance").click();
    await expect(drawer).toBeVisible();
    await page.getByTestId("drilldown-account-link-1").click();
    await expect(drawer).toBeVisible();
    await expect(page.getByTestId("consolidated-account-row-1")).toHaveAttribute(
      "data-highlighted",
      "true",
    );
    await expect(page.getByTestId("consolidated-account-row-0")).not.toHaveAttribute(
      "data-highlighted",
      "true",
    );
    await page.getByTestId("drilldown-account-link-0").click();
    await expect(page.getByTestId("consolidated-account-row-0")).toHaveAttribute(
      "data-highlighted",
      "true",
    );
    await expect(page.getByTestId("consolidated-account-row-1")).not.toHaveAttribute(
      "data-highlighted",
      "true",
    );
    await expect(page.getByTestId("consolidated-account-row-0")).not.toHaveAttribute(
      "data-highlighted",
      "true",
      { timeout: 8000 },
    );
    await page.keyboard.press("Escape");

    // 7) Deep link em limitações: ?detalhe=cheque-especial abre direto.
    await page.goto("/dashboard?detalhe=cheque-especial");
    await expect(drawer).toBeVisible();
    await expect(page.getByTestId("drilldown-title")).toHaveText("Uso total de cheque especial");
    await page.keyboard.press("Escape");

    // Sem vazamento de banco/PII no DOM.
    const bodyText = await page.locator("body").innerText();
    expect(bodyText).not.toMatch(
      /Itaú|Uniclass|CAIXA|Nubank|Bradesco|Santander|COMPE|ISPB|bankCode|fingerprint/i,
    );
    await api.dispose();
  });

  test("en-US + mobile: fullscreen, fechar ao clicar conta no mobile, Modo Discreto em DOM/aria-label/title", async ({
    page,
    playwright,
    baseURL,
  }) => {
    test.setTimeout(240_000);
    const origin = baseURL!;
    const api = await playwright.request.newContext({ baseURL, storageState });
    await resetFinancial(api, origin);
    await setLocale(api, origin, "en-US");
    await seedScenario(api, origin);

    await authed(page, "/dashboard");
    const card = page.getByTestId("metric-account-balance");
    await expect(card).toHaveAttribute("title", "Click to see the breakdown");
    await expect(card).toHaveAttribute(
      "aria-label",
      "Consolidated balance (sum of accounts) — open breakdown",
    );
    await expect(page.getByTestId("metric-period-result")).toContainText("Period result");
    await card.click();
    const drawer = page.getByTestId("drilldown-drawer");
    await expect(drawer).toBeVisible();
    await expect(drawer).toHaveAttribute(
      "aria-label",
      "Consolidated balance (sum of accounts) — breakdown and composition",
    );
    await expect(page.getByTestId("drilldown-title")).toHaveText(
      "Consolidated balance (sum of accounts)",
    );
    await expect(drawer).toContainText("Math proof");
    await expect(page.getByTestId("drilldown-account-count")).toContainText(
      "2 active account(s)",
    );
    await expect(page.getByTestId("drilldown-account-checksum-1")).toContainText("Check");
    await expect(page.getByTestId("drilldown-account-class-0")).toContainText("DEBT");
    await expect(page.getByTestId("drilldown-account-class-1")).toContainText("LIQUIDITY");
    await expect(page.getByTestId("drilldown-close")).toHaveAttribute("aria-label", "Close");
    await page.getByTestId("drilldown-close").click();
    await expect(drawer).toHaveCount(0);

    // EN: Entradas/Saídas e rótulos de status/abas traduzidos; Space abre e Esc fecha.
    await page.getByTestId("metric-period-expenses").focus();
    await page.keyboard.press("Space");
    await expect(page.getByTestId("drilldown-title")).toHaveText("Total expenses");
    await expect(drawer).toContainText("Receivable (reimbursements)");
    await expect(drawer).toContainText("Net real cost");
    await expect(page.getByTestId("drilldown-expense-tab-personal")).toContainText("Personal");
    await expect(page.getByTestId("drilldown-expense-tab-receivable")).toContainText(
      "Receivable",
    );
    await expect(page.getByTestId("drilldown-expense-status-0")).toContainText(/Receivable|Personal/);
    await page.keyboard.press("Escape");
    await expect(drawer).toHaveCount(0);

    // Modo Discreto no Drawer (en-US): DOM, aria-label, title, barras e percentuais.
    await card.click();
    await expect(drawer).toBeVisible();
    await page.keyboard.press("Control+Shift+H");
    await expect(page.getByTestId("privacy-stealth-active")).toBeVisible();
    const drawerText = await drawer.innerText();
    expect(drawerText).not.toMatch(/R\$\s*[\d\u00a0]/);
    expect(drawerText).not.toContain("1,500.00");
    expect(drawerText).not.toContain("800.00");
    expect(drawerText).not.toMatch(/\d+[.,]\d+\s*%/);
    expect(
      await drawer.locator("[data-amount-tone]:not([data-masked='true'])").count(),
    ).toBe(0);
    const attributes = await drawer.evaluate((root) =>
      [root, ...Array.from(root.querySelectorAll("*"))]
        .flatMap((node) => ["title", "aria-label"].map((attr) => node.getAttribute(attr)))
        .filter((value): value is string => Boolean(value)),
    );
    for (const value of attributes) {
      expect(value).not.toMatch(/R\$\s*[\d\u00a0]/);
      expect(value).not.toMatch(/\d{1,3}(?:,\d{3})*\.\d{2}/);
    }
    const barStyles = await drawer
      .locator('[role="img"][data-masked="true"]')
      .evaluateAll((nodes) =>
        nodes.map((node) => ({
          aria: node.getAttribute("aria-label") ?? "",
          children: Array.from(node.children).map((child) => child.getAttribute("style") ?? ""),
        })),
      );
    expect(barStyles.length).toBeGreaterThan(0);
    for (const bar of barStyles) {
      expect(bar.aria).not.toMatch(/\d/);
      for (const style of bar.children) expect(style).not.toMatch(/width/i);
    }
    await page.keyboard.press("Control+Shift+H");
    await expect(page.getByTestId("privacy-stealth-active")).toHaveCount(0);
    await expect(drawer).toContainText("1,500.00");
    await page.keyboard.press("Escape");
    await expect(drawer).toHaveCount(0);

    // Mobile: Drawer em tela cheia (largura total), fecha ao clicar conta e destaca a linha.
    await setLocale(api, origin, "pt-BR");
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto("/dashboard");
    await expect(page.getByTestId("consolidated-export-csv")).toBeVisible();
    await expect(page.getByTestId("consolidated-print")).toBeVisible();
    await page.getByTestId("metric-account-balance").click();
    await expect(drawer).toBeVisible();
    await expect
      .poll(async () => {
        const current = await drawer.boundingBox();
        return current ? Math.round(current.x) : 999;
      })
      .toBeLessThanOrEqual(1);
    const box = await drawer.boundingBox();
    expect(box).not.toBeNull();
    expect(box!.width).toBeGreaterThanOrEqual(380);
    await page.getByTestId("drilldown-account-link-1").click();
    await expect(drawer).toHaveCount(0);
    await expect(page).not.toHaveURL(/detalhe=/);
    await expect(page.getByTestId("consolidated-account-row-1")).toHaveAttribute(
      "data-highlighted",
      "true",
    );
    await expect(page.getByTestId("consolidated-account-row-1")).toBeInViewport();
    await expect(page.getByTestId("consolidated-account-row-1")).not.toHaveAttribute(
      "data-highlighted",
      "true",
      { timeout: 8000 },
    );
    const bodyText = await page.locator("body").innerText();
    expect(bodyText).not.toMatch(
      /Itaú|Uniclass|CAIXA|Nubank|Bradesco|Santander|COMPE|ISPB|bankCode|fingerprint/i,
    );
    await api.dispose();
  });
});
