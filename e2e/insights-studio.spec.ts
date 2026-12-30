import { readFile } from "node:fs/promises";
import { expect, test, type APIRequestContext, type Page } from "@playwright/test";
import { setLocale } from "./api-helpers";

const DEMO = { email: "demo@consultor.finance", password: "Demo@12345" };
const ORIGIN_FALLBACK = "http://localhost:3100";

type StorageState = Awaited<ReturnType<APIRequestContext["storageState"]>>;

let storageState: StorageState;


test.beforeAll(async ({ playwright, baseURL }) => {
  const ctx = await playwright.request.newContext({ baseURL });
  const response = await ctx.post("/api/auth/login", {
    data: DEMO,
    headers: { Origin: baseURL ?? ORIGIN_FALLBACK },
  });
  expect(response.status()).toBe(200);
  storageState = await ctx.storageState();
  await ctx.dispose();
});

test.afterAll(async ({ playwright, baseURL }) => {
  const origin = baseURL ?? ORIGIN_FALLBACK;
  const api = await playwright.request.newContext({ baseURL, storageState });
  await setLocale(api, origin, "pt-BR");
  await api.dispose();
});

async function authed(page: Page, target: string) {
  await page.context().addCookies(storageState.cookies);
  await page.goto(target);
}

async function waitForLab(page: Page) {
  await expect(page.getByTestId("insights-studio")).toBeVisible({ timeout: 30_000 });
  await expect(page.getByTestId("chart-card-leakVortex")).toBeVisible({ timeout: 30_000 });
  await expect(page.getByTestId("scenario-sandbox")).toBeVisible({ timeout: 30_000 });
}

test.describe("Laboratório Visual — privacidade, gráficos e LGPD", () => {
  test("renderiza os 10 gráficos em desktop sem erros de console/CSP e sem requisições externas", async ({
    page,
    baseURL,
  }) => {
    test.setTimeout(150_000);
    const origin = baseURL ?? ORIGIN_FALLBACK;
    const allowedHost = new URL(origin).host;
    const external: string[] = [];
    const consoleErrors: string[] = [];
    page.on("request", (request) => {
      const url = request.url();
      if (!/^https?:\/\//i.test(url)) return;
      try {
        if (new URL(url).host !== allowedHost) external.push(url);
      } catch {
        external.push(url);
      }
    });
    page.on("console", (message) => {
      if (message.type() === "error") consoleErrors.push(message.text());
    });
    page.on("pageerror", (error) => consoleErrors.push(error.message));

    await authed(page, "/laboratorio");
    await waitForLab(page);
    await expect(page.getByTestId("privacy-shield-bar")).toBeVisible();
    await expect(page.getByTestId("insights-cvm-notice")).toContainText("CVM");

    const cardIds = [
      "scopeMorph",
      "leakVortex",
      "installmentCliff",
      "corporateFloat",
      "debtTerrain",
      "cashflowHeartbeat",
      "payslipWaterfall",
      "wealthCompass",
      "scenarioSandbox",
      "reconciliationPulse",
    ];
    for (const id of cardIds) {
      await expect(page.getByTestId(`chart-card-${id}`)).toBeVisible({ timeout: 30_000 });
    }
    for (const testId of [
      "scope-morph-header",
      "leak-vortex-chart",
      "installment-cliff-chart",
      "corporate-float-bridge",
      "debt-terrain-matrix",
      "cashflow-heartbeat-map",
      "wealth-compass-gauge",
      "scenario-sandbox",
      "reconciliation-pulse-widget",
    ]) {
      await expect(page.getByTestId(testId)).toBeVisible({ timeout: 30_000 });
    }
    // No modo demo sem holerite importado, o card exibe o estado vazio acessível.
    const payslipVisible =
      (await page.getByTestId("payslip-waterfall-chart").isVisible().catch(() => false)) ||
      (await page.getByTestId("payslip-waterfall-empty").isVisible().catch(() => false));
    expect(payslipVisible).toBe(true);
    await expect(page.getByTestId("cvm-notice")).toBeVisible();
    await expect(page.getByTestId("scenario-local-banner")).toContainText(
      "nada é enviado ao servidor",
    );

    // Todos os gráficos têm figura acessível com aria-label e botão de tabela.
    for (const id of cardIds) {
      const figure = page.getByTestId(`chart-figure-${id}`);
      const label = await figure.getAttribute("aria-label");
      expect(label?.length ?? 0, id).toBeGreaterThan(10);
      await expect(page.getByTestId(`chart-table-toggle-${id}`)).toBeVisible();
    }

    // Interage com todos os recursos para capturar erros de runtime/CSP.
    await page.getByTestId("chart-privacy-badge-leakVortex").click();
    await expect(page.getByTestId("chart-privacy-popover-leakVortex")).toBeVisible();
    await page.keyboard.press("Escape");
    await page.getByTestId("chart-table-toggle-debtTerrain").click();
    await expect(page.getByTestId("chart-data-table-debtTerrain")).toBeVisible();
    await page.getByTestId("corporate-float-simulate").click();
    await page.getByTestId("leak-bubble-overdraft_interest").click();
    await page.waitForTimeout(1000);

    expect(external).toEqual([]);
    const cspErrors = consoleErrors.filter((text) =>
      /content security policy|refused to|wasm|compileerror|csp/i.test(text),
    );
    expect(cspErrors).toEqual([]);
    expect(consoleErrors).toEqual([]);
  });

  test("Modo Discreto oculta valores no DOM/aria-label/title e auto-proteção reage a blur", async ({
    page,
    playwright,
    baseURL,
  }) => {
    test.setTimeout(150_000);
    const origin = baseURL ?? ORIGIN_FALLBACK;
    const api = await playwright.request.newContext({ baseURL, storageState });
    await setLocale(api, origin, "pt-BR");
    await api.dispose();

    await authed(page, "/laboratorio");
    await waitForLab(page);
    expect(await page.locator("body").innerText()).toMatch(/R\$\s*[\d]/);

    await page.keyboard.press("Control+Shift+H");
    await expect(page.getByTestId("privacy-stealth-active")).toBeVisible();
    await expect(page.getByTestId("privacy-toggle-stealth")).toHaveAttribute("aria-pressed", "true");

    const bodyText = await page.locator("body").innerText();
    expect(bodyText).not.toMatch(/R\$\s*[\d.]/i);
    expect(bodyText).toContain("••••");

    const leakedAttrs = await page.evaluate(() => {
      const leaks: string[] = [];
      for (const element of Array.from(document.querySelectorAll("*"))) {
        for (const name of ["aria-label", "title"]) {
          const value = element.getAttribute(name);
          if (value && /R\$\s*[\d.]/i.test(value)) leaks.push(`${name}=${value.slice(0, 80)}`);
        }
      }
      return leaks;
    });
    expect(Array.from(new Set(leakedAttrs))).toEqual([]);

    // Tabela acessível também não expõe valores em reais.
    await page.getByTestId("chart-table-toggle-leakVortex").click();
    const tableText = await page.getByTestId("chart-data-table-leakVortex").innerText();
    expect(tableText).not.toMatch(/R\$\s*[\d.]/i);

    // Alterna de volta pelo botão e ativa auto-proteção em Configurações.
    await page.getByTestId("privacy-toggle-stealth").click();
    await expect(page.getByTestId("privacy-stealth-active")).toHaveCount(0);
    await page.goto(`${origin}/configuracoes`);
    await page.getByTestId("privacy-autoblur-toggle").click();
    await page.goto(`${origin}/laboratorio`);
    await waitForLab(page);
    // A navegação pode disparar blur e ativar a máscara automaticamente; garante
    // estado inicial visível antes de testar o gatilho de blur.
    if (await page.getByTestId("privacy-stealth-active").isVisible()) {
      await page.getByTestId("privacy-toggle-stealth").click();
      await expect(page.getByTestId("privacy-stealth-active")).toHaveCount(0);
    }
    await page.evaluate(() => window.dispatchEvent(new Event("blur")));
    await expect(page.getByTestId("privacy-stealth-active")).toBeVisible();
    expect(await page.locator("body").innerText()).not.toMatch(/R\$\s*[\d.]/i);
  });

  test("Modo Índice (Base 100) busca mode=index sem valores absolutos e exporta com auditoria/watermark", async ({
    page,
    playwright,
    baseURL,
  }) => {
    test.setTimeout(150_000);
    const origin = baseURL ?? ORIGIN_FALLBACK;
    const api = await playwright.request.newContext({ baseURL, storageState });
    await setLocale(api, origin, "pt-BR");

    const createdIds: string[] = [];
    const categoriesRes = await api.get("/api/categories");
    const categoriesBody = (await categoriesRes.json()) as {
      categories?: Array<{ id: string; slug: string }>;
      items?: Array<{ id: string; slug: string }>;
    };
    const categoryList = categoriesBody.categories ?? categoriesBody.items ?? [];
    const foodCategory = categoryList.find((category) => category.slug === "alimentacao");
    const salaryCategory = categoryList.find((category) => category.slug === "salario");
    const today = new Intl.DateTimeFormat("en-CA", { timeZone: "America/Sao_Paulo" }).format(new Date());
    for (const payload of [
      {
        type: "INCOME",
        description: "Receita sintética laboratório",
        amount: 1000,
        occurredAt: today,
        categoryId: salaryCategory?.id,
        scope: "PERSONAL",
        source: "MANUAL",
        paymentMethod: "PIX",
      },
      {
        type: "EXPENSE",
        description: "Despesa sintética laboratório",
        amount: 40,
        occurredAt: today,
        categoryId: foodCategory?.id,
        scope: "PERSONAL",
        source: "MANUAL",
        paymentMethod: "PIX",
      },
    ]) {
      const created = await api.post("/api/transactions", {
        headers: { Origin: origin },
        data: payload,
      });
      if (created.status() === 201) {
        const json = (await created.json()) as { transaction: { id: string } };
        createdIds.push(json.transaction.id);
      }
    }

    try {
      await authed(page, "/laboratorio");
      await waitForLab(page);

      const indexResponsePromise = page.waitForResponse(
      (response) =>
        response.url().includes("/api/insights/charts") &&
        response.url().includes("mode=index") &&
        response.request().method() === "GET",
      { timeout: 30_000 },
    );
    await page.getByTestId("privacy-toggle-index").click();
    const response = await indexResponsePromise;
    expect(response.status()).toBe(200);
    const payloadText = await response.text();
    expect(payloadText).not.toContain("8228.68");
    expect(payloadText).not.toContain("25637.87");
    const payload = JSON.parse(payloadText) as {
      ok: boolean;
      dataset: {
        meta: { mode: string };
        leaks: { totalMonthly: number };
        payslip: { available: boolean; grossTotal: number };
        scenarioSandbox: { monthlyIncome: number };
      };
    };
    expect(payload.ok).toBe(true);
    expect(payload.dataset.meta.mode).toBe("index");
    expect(payload.dataset.leaks.totalMonthly).toBe(100);
    if (payload.dataset.payslip.available) {
      expect(payload.dataset.payslip.grossTotal).toBe(100);
    } else {
      expect(payload.dataset.payslip.grossTotal).toBe(0);
    }
    expect(payload.dataset.scenarioSandbox.monthlyIncome).toBe(100);

      await expect(page.getByTestId("privacy-index-active")).toBeVisible();
      await expect(page.getByTestId("chart-index-badge-leakVortex")).toBeVisible({ timeout: 30_000 });
      expect(await page.locator('[data-testid^="chart-index-badge-"]').count()).toBe(10);
      const text = await page.locator("body").innerText();
      expect(text).not.toMatch(/R\$\s*[\d.]/i);
      expect(text).toContain("pts");

      // Exportação CSV: registra auditoria com anonymizedIndex=true.
      const auditPromise = page.waitForResponse(
        (res) =>
          res.url().includes("/api/insights/export-audit") && res.request().method() === "POST",
        { timeout: 15_000 },
      );
      const [csvDownload] = await Promise.all([
        page.waitForEvent("download"),
        page.getByTestId("export-csv-leakVortex").click(),
      ]);
      const auditResponse = await auditPromise;
      expect(auditResponse.status()).toBe(200);
      expect(auditResponse.request().postDataJSON()).toEqual({
        chartId: "leakVortex",
        format: "CSV",
        anonymizedIndex: true,
      });
      expect(csvDownload.suggestedFilename()).toContain("base100");
      const csvContent = await readFile(await csvDownload.path(), "utf8");
      expect(csvContent).not.toMatch(/R\$\s*[\d.]/i);

      // Exportação SVG contém marca d'água e nenhum <script>.
      const [svgDownload] = await Promise.all([
        page.waitForEvent("download"),
        page.getByTestId("export-svg-leakVortex").click(),
      ]);
      const svgContent = await readFile(await svgDownload.path(), "utf8");
      expect(svgContent).toContain("Visualização Protegida");
      expect(svgContent).toContain("Base 100");
      expect(svgContent.toLowerCase()).not.toContain("<script");
    } finally {
      for (const id of createdIds) {
        await api.delete(`/api/transactions/${id}`, { headers: { Origin: origin } });
      }
      await api.dispose();
    }
  });

  test("interatividade: escopo, drawer, simulador local, Raio-X, tabela e CSV sem fórmulas", async ({
    page,
    playwright,
    baseURL,
  }) => {
    test.setTimeout(180_000);
    const origin = baseURL ?? ORIGIN_FALLBACK;
    const api = await playwright.request.newContext({ baseURL, storageState });
    await setLocale(api, origin, "pt-BR");

    const created = await api.post("/api/transactions", {
      headers: { Origin: origin },
      data: {
        type: "EXPENSE",
        description: '=HYPERLINK("http://evil.example")',
        amount: 42,
        occurredAt: new Intl.DateTimeFormat("en-CA", { timeZone: "America/Sao_Paulo" }).format(new Date()),
        scope: "PROFESSIONAL",
        source: "MANUAL",
        paymentMethod: "CREDIT_CARD",
        installmentCurrent: 2,
        installmentTotal: 10,
      },
    });
    expect(created.status()).toBe(201);
    const createdBody = (await created.json()) as { transaction: { id: string } };
    const createdIds: string[] = [createdBody.transaction.id];
    const categoriesRes = await api.get("/api/categories");
    const categoriesBody = (await categoriesRes.json()) as {
      categories?: Array<{ id: string; slug: string }>;
      items?: Array<{ id: string; slug: string }>;
    };
    const foodCategory = (categoriesBody.categories ?? categoriesBody.items ?? []).find(
      (category) => category.slug === "alimentacao",
    );
    const personalCreated = await api.post("/api/transactions", {
      headers: { Origin: origin },
      data: {
        type: "EXPENSE",
        description: "Despesa pessoal sintética",
        amount: 100,
        occurredAt: new Intl.DateTimeFormat("en-CA", { timeZone: "America/Sao_Paulo" }).format(new Date()),
        categoryId: foodCategory?.id,
        scope: "PERSONAL",
        source: "MANUAL",
        paymentMethod: "PIX",
      },
    });
    if (personalCreated.status() === 201) {
      const json = (await personalCreated.json()) as { transaction: { id: string } };
      createdIds.push(json.transaction.id);
    }

    try {
      await authed(page, "/laboratorio");
      await waitForLab(page);

      // 1) Lente de escopo sincronizada com URL e recálculo server-side.
      const initialExpenses = await page.getByTestId("scope-morph-expenses").innerText();
      const scopeResponsePromise = page.waitForResponse(
        (res) =>
          res.url().includes("/api/insights/charts") && res.url().includes("scopeView=professional"),
        { timeout: 30_000 },
      );
      await page.getByTestId("scope-morph-tab-professional").click();
      const scopeResponse = await scopeResponsePromise;
      expect(scopeResponse.status()).toBe(200);
      await expect(page).toHaveURL(/scopeView=professional/);
      await expect(page.getByTestId("scope-morph-tab-professional")).toHaveAttribute(
        "aria-selected",
        "true",
      );
      await expect
        .poll(async () => page.getByTestId("scope-morph-expenses").innerText(), { timeout: 20_000 })
        .not.toBe(initialExpenses);

      // 2) Túnel de alívio: drawer sanitizado.
      const monthButton = page.locator('[data-testid^="installment-month-"]').first();
      await monthButton.click();
      const drawer = page.getByTestId("installment-drawer");
      await expect(drawer).toBeVisible();
      const drawerText = await drawer.innerText();
      expect(drawerText).toContain("Rótulos sanitizados");
      expect(drawerText).not.toMatch(/\d{3}\.\d{3}\.\d{3}-\d{2}/);
      expect(drawerText).not.toContain("@");
      await page.getByTestId("installment-drawer-close").click();
      await expect(drawer).toHaveCount(0);

      // 3) Simulador E-Se: sliders alteram o estado local sem nenhuma rede.
      await page.getByTestId("scenario-sandbox").scrollIntoViewIfNeeded();
      const requestCountBefore = trackedRequests(page).length;
      const slider = page.getByTestId("scenario-extra");
      const beforeValue = await slider.inputValue();
      const beforeText = await slider.getAttribute("aria-valuetext");
      await slider.focus();
      for (let i = 0; i < 8; i += 1) await page.keyboard.press("ArrowRight");
      await slider.dispatchEvent("change");
      await page.waitForTimeout(500);
      expect(await slider.inputValue()).not.toBe(beforeValue);
      expect(await slider.getAttribute("aria-valuetext")).not.toBe(beforeText);
      expect(trackedRequests(page).length - requestCountBefore).toBe(0);
      await page.getByTestId("scenario-reset").click();
      await expect
        .poll(async () => slider.inputValue())
        .toBe(beforeValue);
      await expect
        .poll(async () => slider.getAttribute("aria-valuetext"))
        .toBe(beforeText);

      // 4) Raio-X de Privacidade e tabela acessível.
      const badge = page.getByTestId("chart-privacy-badge-leakVortex");
      await badge.scrollIntoViewIfNeeded();
      await badge.click();
      const popover = page.getByTestId("chart-privacy-popover-leakVortex");
      await expect(popover).toBeVisible();
      await expect(popover).toContainText("Origem");
      await expect(popover).toContainText("Finalidade");
      await expect(popover).toContainText("Dados excluídos");
      await expect(popover).toContainText("Processamento");
      await expect(popover).toContainText("Direitos do titular");
      await expect(page.getByTestId("chart-privacy-processing-leakVortex")).toContainText(
        "100% local",
      );
      await page.keyboard.press("Escape");
      await expect(popover).toHaveCount(0);
      await page.getByTestId("chart-table-toggle-leakVortex").click();
      const table = page.getByTestId("chart-data-table-leakVortex");
      await expect(table).toBeVisible();
      await expect(table.locator("tbody tr").first()).toBeVisible();
      const figureLabel = await page.getByTestId("chart-figure-leakVortex").getAttribute("aria-label");
      expect(figureLabel).toContain("Vazamentos");

      // 5) Exportação CSV com célula iniciada por fórmula prefixada por apóstrofo.
      await page.getByTestId("chart-card-installmentCliff").scrollIntoViewIfNeeded();
      const [download] = await Promise.all([
        page.waitForEvent("download"),
        page.getByTestId("export-csv-installmentCliff").click(),
      ]);
      const csv = await readFile(await download.path(), "utf8");
      expect(csv).toContain("'=HYPERLINK");
      expect(csv).not.toContain(';"=HYPERLINK');
    } finally {
      for (const id of createdIds) {
        await api.delete(`/api/transactions/${id}`, { headers: { Origin: origin } });
      }
      await api.dispose();
    }
  });

  test("mobile 390px, en-US e dark mode sem overflow horizontal nem violações de CSP", async ({
    page,
    baseURL,
  }) => {
    test.setTimeout(150_000);
    const origin = baseURL ?? ORIGIN_FALLBACK;
    const consoleErrors: string[] = [];
    const external: string[] = [];
    const allowedHost = new URL(origin).host;
    page.on("console", (message) => {
      if (message.type() === "error") consoleErrors.push(message.text());
    });
    page.on("pageerror", (error) => consoleErrors.push(error.message));
    page.on("request", (request) => {
      const url = request.url();
      if (!/^https?:\/\//i.test(url)) return;
      try {
        if (new URL(url).host !== allowedHost) external.push(url);
      } catch {
        external.push(url);
      }
    });

    await page.setViewportSize({ width: 390, height: 844 });
    await authed(page, "/laboratorio");
    await waitForLab(page);

    await page.getByTestId("app-language-switcher").getByTestId("locale-en-US").click();
    await expect(page.locator("html")).toHaveAttribute("lang", "en");
    await expect(page.locator("h1")).toContainText("Visual Lab");
    await page.getByRole("button", { name: "Alternar tema" }).click();
    await expect(page.locator("html")).toHaveClass(/dark/);

    const overflow = await page.evaluate(() => ({
      scrollWidth: document.documentElement.scrollWidth,
      innerWidth: window.innerWidth,
    }));
    expect(overflow.scrollWidth).toBeLessThanOrEqual(overflow.innerWidth + 2);

    await expect(page.getByTestId("chart-card-leakVortex")).toBeVisible();
    await page.getByTestId("chart-privacy-badge-leakVortex").click();
    await expect(page.getByTestId("chart-privacy-popover-leakVortex")).toBeVisible();
    await page.keyboard.press("Escape");

    expect(external).toEqual([]);
    expect(consoleErrors).toEqual([]);

    // Retorna ao português para não afetar os testes seguintes.
    await page.getByTestId("app-language-switcher").getByTestId("locale-pt-BR").click();
    await expect(page.locator("html")).toHaveAttribute("lang", "pt-BR");
  });

  test("logout limpa DOM/cache e encerra o acesso aos dados financeiros", async ({
    page,
    playwright,
    baseURL,
  }) => {
    test.setTimeout(120_000);
    await authed(page, "/laboratorio");
    await waitForLab(page);

    const logoutButton = page.getByRole("button", { name: "Sair da conta" }).first();
    await logoutButton.click();
    await expect(page).toHaveURL(/\/login/);
    await expect(page.getByTestId("insights-studio")).toHaveCount(0);
    await expect(page.getByTestId("privacy-shield-bar")).toHaveCount(0);
    await expect(page.locator("body")).not.toContainText("R$ ••••");

    const storageKeys = await page.evaluate(() => Object.keys(window.localStorage));
    for (const key of storageKeys) {
      expect(key).not.toMatch(/financial|transactions|dashboard|insights|token|email/i);
    }
    const status = await page.evaluate(async () => {
      const response = await fetch("/api/insights/charts", { credentials: "same-origin" });
      return response.status;
    });
    expect(status).toBe(401);

    // O logout agora revoga o jti no servidor; renova a sessão para o afterAll
    // e para os testes seguintes que compartilham storageState.
    const api = await playwright.request.newContext({ baseURL: baseURL ?? ORIGIN_FALLBACK });
    const login = await api.post("/api/auth/login", {
      data: DEMO,
      headers: { Origin: baseURL ?? ORIGIN_FALLBACK },
    });
    expect(login.status()).toBe(200);
    storageState = await api.storageState();
    await api.dispose();
  });
});

function trackedRequests(page: Page): string[] {
  // Playwright não expõe histórico direto no Page; usamos a lista anexada em
  // `page` pelo listener global registrado abaixo via WeakMap.
  return requestLog.get(page) ?? [];
}

const requestLog = new WeakMap<Page, string[]>();
test.beforeEach(async ({ page }) => {
  const list: string[] = [];
  requestLog.set(page, list);
  page.on("request", (request) => {
    if (/^https?:\/\//i.test(request.url())) list.push(request.url());
  });
});
