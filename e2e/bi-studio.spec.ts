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
  await api.patch("/api/account/locale", { headers: { Origin: origin }, data: { locale: "pt-BR" } });
  await api.post("/api/account/reset-financial", {
    headers: { Origin: origin },
    data: { password: DEMO.password, confirmation: "ZERAR" },
  });
  await api.dispose();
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
  return ((await response.json()) as { categories?: Array<Record<string, any>>; items?: Array<Record<string, any>> });
}

type SeedResult = {
  foodId: string;
  healthId: string;
  chargesId: string;
  manualExpenseId: string;
  currentMonth: string;
};

async function seedScenario(api: APIRequestContext, origin: string): Promise<SeedResult> {
  const accounts = await listAccounts(api);
  const account = accounts.find((item) => item.isActive) ?? accounts[0]!;
  const categoryResponse = await listCategories(api);
  const categories = categoryResponse.categories ?? categoryResponse.items ?? [];
  const bySlug = (slug: string) => categories.find((category) => category.slug === slug)!;
  const food = bySlug("alimentacao");
  const salary = bySlug("salario");
  const health = bySlug("saude-farmacia");
  const charges = bySlug("seguros-taxas-assinaturas");

  const now = new Date();
  const pad = (value: number) => String(value).padStart(2, "0");
  const currentMonth = `${now.getFullYear()}-${pad(now.getMonth() + 1)}`;
  const today = `${currentMonth}-${pad(now.getDate())}`;
  const prevDateObj = new Date(now.getFullYear(), now.getMonth() - 1, 15, 12, 0, 0);
  const prevDate = `${prevDateObj.getFullYear()}-${pad(prevDateObj.getMonth() + 1)}-15`;

  const create = async (payload: Record<string, unknown>) => {
    const response = await api.post("/api/transactions", {
      headers: { Origin: origin },
      data: {
        scope: "PERSONAL",
        isReimbursable: false,
        reimbursementStatus: "NONE",
        paymentMethod: "PIX",
        source: "MANUAL",
        accountId: account.id,
        ...payload,
      },
    });
    expect(response.status(), JSON.stringify(payload)).toBe(201);
    return ((await response.json()) as { transaction: Record<string, any> }).transaction;
  };

  await create({ type: "INCOME", description: "Receita sintética", amount: 9876.54, occurredAt: today, categoryId: salary.id });
  await create({ type: "EXPENSE", description: "Mercado sintético", amount: 3456.78, occurredAt: today, categoryId: food.id });
  await create({
    type: "EXPENSE",
    description: "Farmácia sintética",
    amount: 2345.67,
    occurredAt: today,
    categoryId: health.id,
    scope: "PROFESSIONAL",
    isReimbursable: true,
    reimbursementStatus: "PENDING",
  });
  await create({ type: "EXPENSE", description: "Seguro sintético", amount: 1234.56, occurredAt: today, categoryId: charges.id });
  await create({ type: "EXPENSE", description: "Mercado mês anterior", amount: 1111.11, occurredAt: prevDate, categoryId: food.id });
  const manualExpense = await create({
    type: "EXPENSE",
    description: "Despesa CSV ajustada",
    amount: 888.88,
    occurredAt: today,
    categoryId: food.id,
    source: "CSV",
  });
  const patched = await api.patch(`/api/transactions/${manualExpense.id}`, {
    headers: { Origin: origin },
    data: { amount: 777.77 },
  });
  expect(patched.status()).toBe(200);

  return {
    foodId: food.id,
    healthId: health.id,
    chargesId: charges.id,
    manualExpenseId: manualExpense.id,
    currentMonth,
  };
}

function trackPage(page: Page, origin: string) {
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
  return { external, consoleErrors };
}

function expectClean(errors: { external: string[]; consoleErrors: string[] }) {
  expect(errors.external).toEqual([]);
  const csp = errors.consoleErrors.filter((text) => /content security policy|refused to|wasm|compileerror|csp/i.test(text));
  expect(csp).toEqual([]);
  expect(errors.consoleErrors).toEqual([]);
}

async function waitForBi(page: Page) {
  await expect(page.getByTestId("insights-studio")).toBeVisible({ timeout: 30_000 });
  await expect(page.getByTestId("bi-studio")).toBeVisible({ timeout: 30_000 });
  await expect(page.getByTestId("bi-widget-kpiIncome")).toBeVisible({ timeout: 30_000 });
  await expect(page.getByTestId("bi-kpi-value-expenses")).toContainText(/[\d.]/);
}

async function newApi(playwright: any, baseURL: string | undefined) {
  return playwright.request.newContext({ baseURL, storageState });
}

test.describe("Estúdio BI & 3D — painéis dinâmicos, cross-filter e 3D", () => {
  test("cross-filter sincroniza KPI, Waterfall, Matriz e 3D; atalho do Dashboard e zero requisições externas", async ({
    page,
    playwright,
    baseURL,
  }) => {
    test.setTimeout(180_000);
    const origin = baseURL!;
    const api = await newApi(playwright, baseURL);
    await setLocale(api, origin, "pt-BR");
    await resetFinancial(api, origin);
    const seeded = await seedScenario(api, origin);
    const monitors = trackPage(page, origin);

    await authed(page, "/dashboard");
    await expect(page.getByTestId("dashboard-bi-link")).toBeVisible();
    expect(await page.getByTestId("dashboard-bi-link").getAttribute("href")).toBe("/laboratorio#bi-studio");

    await page.goto(`${origin}/laboratorio`);
    await waitForBi(page);
    await expect(page.getByTestId("bi-kpi-value-expenses")).toContainText("7.814,78");
    await expect(page.getByTestId("bi-waterfall-balanced")).toContainText("Fechamento conferido");
    await expect(page.getByTestId("bi-waterfall-chart")).toBeVisible();
    await expect(page.getByTestId("bi-pivot-table-interactive")).toBeVisible();
    await expect(page.getByTestId("bi-three-widget-landscape")).toBeVisible();
    await expect(page.getByTestId("bi-three-widget-accountFlow")).toBeVisible();
    await expect(page.getByTestId("bi-three-widget-debtSurface")).toBeVisible();

    // 1) Slicer de categoria filtra todos os widgets (KPI, Waterfall, Pivot).
    await page.getByTestId(`bi-slicer-category-${seeded.foodId}`).click();
    await expect(page.getByTestId("bi-kpi-value-expenses")).toContainText("4.234,55");
    await expect(page.getByTestId("bi-filter-chip-0")).toContainText("Categoria");
    await expect(page.getByTestId("bi-pivot-total")).toContainText("5.345,66");
    await page.getByTestId("bi-filter-clear-all").click();
    await expect(page.getByTestId("bi-kpi-value-expenses")).toContainText("7.814,78");
    await expect(page.getByTestId("bi-pivot-total")).toContainText("8.925,89");

    // 2) Cross-filter pelo título do small multiple (clique simples substitui, Ctrl+clique acumula).
    const foodFilter = page.getByTestId(`bi-small-multiple-filter-categories-${seeded.foodId}`);
    await foodFilter.click();
    await expect(page.getByTestId("bi-kpi-value-expenses")).toContainText("4.234,55");
    await expect(page.getByTestId("bi-pivot-total")).toContainText("5.345,66");
    await expect(page.getByTestId("bi-filter-chips")).toContainText("Cross-filter");
    await expect(page.getByTestId("bi-crossfilter-badge-waterfall")).toBeVisible();
    await expect(page).toHaveURL(/bi_xf=category/);
    await expect(page.getByTestId("bi-waterfall-chart")).toBeVisible();
    await expect(page.getByTestId("bi-three-widget-landscape")).toBeVisible();

    const healthFilter = page.getByTestId(`bi-small-multiple-filter-categories-${seeded.healthId}`);
    await healthFilter.click({ modifiers: ["Control"] });
    await expect(page.getByTestId("bi-kpi-value-expenses")).toContainText("6.580,22");
    await expect(page.getByTestId("bi-filter-chips")).toContainText("Cross-filter");
    await page.getByTestId("bi-filter-clear-all").click();
    await expect(page.getByTestId("bi-kpi-value-expenses")).toContainText("7.814,78");
    await expect(page).not.toHaveURL(/bi_xf=/);

    // 3) Slicer "Somente ajustados manualmente" + selo de valor ajustado manualmente.
    await page.getByTestId("bi-slicer-manual").check();
    await expect(page.getByTestId("bi-kpi-value-expenses")).toContainText("777,77");
    await expect(page.getByTestId(`bi-manual-count-badge-kpiExpenses`)).toBeVisible();
    await page.getByTestId("bi-slicer-manual").uncheck();
    await expect(page.getByTestId("bi-kpi-value-expenses")).toContainText("7.814,78");

    expectClean(monitors);
    await api.dispose();
  });

  test("Pivot com drill-through, Modo de Foco (Esc restaura foco) e Q&A estruturado local", async ({
    page,
    playwright,
    baseURL,
  }) => {
    test.setTimeout(180_000);
    const origin = baseURL!;
    const api = await newApi(playwright, baseURL);
    await setLocale(api, origin, "pt-BR");
    await resetFinancial(api, origin);
    await seedScenario(api, origin);
    const monitors = trackPage(page, origin);

    await authed(page, "/laboratorio");
    await waitForBi(page);

    // Drill-down/through na Matriz: expande Escopo → Categoria e abre o Drawer da célula.
    await page.getByTestId("bi-pivot-toggle-PERSONAL").click();
    await expect(page.getByTestId("bi-pivot-row-PERSONAL__cat-alimentacao")).toBeVisible();
    await page.getByTestId("bi-pivot-cell-expenses-PERSONAL__cat-alimentacao").click();
    const drawer = page.getByTestId("bi-drillthrough-drawer");
    await expect(drawer).toBeVisible();
    await expect(drawer).toContainText("Drill-through");
    await expect(drawer).toContainText("Mercado sintético");
    await expect(drawer).toContainText("3 lançamento(s)");
    await page.keyboard.press("Escape");
    await expect(drawer).toHaveCount(0);

    // Multi-sort no cabeçalho da matriz (Shift/Ctrl+clique) não quebra e atualiza a ordem.
    await page.getByTestId("bi-pivot-sort-income").click();
    await page.getByTestId("bi-pivot-sort-expenses").click({ modifiers: ["Shift"] });
    await expect(page.getByTestId("bi-pivot-table-interactive")).toBeVisible();

    // Modo de Foco em tela cheia: Esc fecha e devolve o foco ao botão acionador.
    const focusTrigger = page.getByTestId("bi-focus-button-waterfall");
    await focusTrigger.click();
    const overlay = page.getByTestId("bi-focus-overlay");
    await expect(overlay).toBeVisible();
    await expect(overlay).toContainText("Waterfall");
    await page.keyboard.press("Escape");
    await expect(overlay).toHaveCount(0);
    await expect(focusTrigger).toBeFocused();

    // Q&A local estruturado.
    await page.getByTestId("bi-qa-input").fill("tipo:saida categoria:alimentacao");
    await page.getByTestId("bi-qa-submit").click();
    await expect(page.getByTestId("bi-qa-applied")).toContainText("tipo:saida");
    await expect(page.getByTestId("bi-qa-applied")).toContainText("categoria:alimentacao");
    await expect(page.getByTestId("bi-kpi-value-expenses")).toContainText("4.234,55");
    await expect(page.getByTestId("bi-filter-chips")).toContainText("Categoria");

    // Token inválido e payload XSS: erro exibido como texto, sem executar script.
    await page.getByTestId("bi-qa-input").fill("foo:bar <script>window.__xss=1</script>");
    await page.getByTestId("bi-qa-submit").click();
    await expect(page.getByTestId("bi-qa-errors")).toBeVisible();
    expect(await page.evaluate(() => (window as any).__xss)).toBeUndefined();
    await page.getByTestId("bi-qa-clear").click();
    await page.getByTestId("bi-filter-clear-all").click();
    await expect(page.getByTestId("bi-kpi-value-expenses")).toContainText("7.814,78");

    expectClean(monitors);
    await api.dispose();
  });

  test("edição de layout, galeria, bookmark persistente após reload e restaurar padrão", async ({
    page,
    playwright,
    baseURL,
  }) => {
    test.setTimeout(180_000);
    const origin = baseURL!;
    const api = await newApi(playwright, baseURL);
    await setLocale(api, origin, "pt-BR");
    await resetFinancial(api, origin);
    const seeded = await seedScenario(api, origin);
    const monitors = trackPage(page, origin);

    await authed(page, "/laboratorio");
    await waitForBi(page);
    await expect(page.getByTestId("bi-canvas")).toBeVisible();

    // Galeria: ocultar e reexibir widget sem perder a posição salva.
    await page.getByTestId("bi-gallery-toggle-decomposition").click();
    await expect(page.getByTestId("bi-widget-decomposition")).toHaveCount(0);
    await page.getByTestId("bi-gallery-toggle-decomposition").click();
    await expect(page.getByTestId("bi-widget-decomposition")).toBeVisible();

    // Editar layout: alça acessível (role slider) altera largura; salvar explícito cria o workspace.
    await page.getByTestId("bi-edit-layout-toggle").click();
    const widthSlider = page.getByTestId("bi-resize-w-kpiIncome");
    await expect(widthSlider).toBeVisible();
    expect(await widthSlider.getAttribute("aria-label")).toContain("Redimensionar largura");
    await widthSlider.focus();
    await page.keyboard.press("ArrowRight");
    await expect(widthSlider).toHaveValue("5");
    await page.keyboard.press("ArrowRight");
    await expect(widthSlider).toHaveValue("6");
    await expect(page.getByTestId("bi-grid-item-kpiIncome")).toHaveAttribute("data-grid-w", "6");

    const savePromise = page.waitForResponse(
      (response) =>
        new URL(response.url()).pathname === "/api/bi/workspaces" &&
        response.request().method() === "POST",
    );
    await page.getByTestId("bi-save-layout").click();
    const saveResponse = await savePromise;
    expect(saveResponse.status()).toBe(201);
    const savedBody = (await saveResponse.json()) as { workspace: { layout: Record<string, any[]>; id: string } };
    expect(
      (["lg", "md"] as const).some(
        (bp) => (savedBody.workspace.layout[bp] as Array<{ i: string; w: number }>).find((item) => item.i === "kpiIncome")?.w === 6,
      ),
    ).toBe(true);
    await expect(page.getByTestId("bi-layout-status")).toContainText("salvo");

    // Bookmark salva somente chaves validadas + cameraPreset; aplica filtros depois de limpar tudo.
    await page.getByTestId(`bi-slicer-category-${seeded.foodId}`).click();
    await expect(page.getByTestId("bi-kpi-value-expenses")).toContainText("4.234,55");
    await page.getByTestId("bi-bookmark-name").fill("Fechamento");
    const bookmarkPromise = page.waitForResponse(
      (response) =>
        new URL(response.url()).pathname === "/api/bi/bookmarks" &&
        response.request().method() === "POST",
    );
    await page.getByTestId("bi-bookmark-save").click();
    const bookmarkResponse = await bookmarkPromise;
    expect(bookmarkResponse.status()).toBe(201);
    const bookmarkBody = (await bookmarkResponse.json()) as { bookmark: Record<string, any> };
    expect(bookmarkBody.bookmark.filters).toMatchObject({
      categories: [seeded.foodId],
      accounts: [],
      scopes: [],
      types: [],
      months: [],
      manualOnly: false,
    });
    expect(JSON.stringify(bookmarkBody.bookmark.filters)).not.toContain("whatIf");
    await expect(page.getByTestId("bi-bookmarks")).toContainText("Fechamento");

    await page.getByTestId("bi-filter-clear-all").click();
    await expect(page.getByTestId("bi-kpi-value-expenses")).toContainText("7.814,78");
    await page.getByTestId(`bi-bookmark-apply-${bookmarkBody.bookmark.id}`).click();
    await expect(page.getByTestId("bi-kpi-value-expenses")).toContainText("4.234,55");
    await expect(page.getByTestId("bi-bookmark-message")).toContainText("Bookmark aplicado");

    // Persistência após reload: layout salvo + bookmark carregado do servidor.
    await page.reload();
    await waitForBi(page);
    await expect(page.getByTestId("bi-canvas")).toBeVisible();
    await expect(page.getByTestId("bi-grid-item-kpiIncome")).toHaveAttribute("data-grid-w", "6");
    await expect(page.getByTestId("bi-bookmarks")).toContainText("Fechamento");
    await expect(page.getByTestId("bi-kpi-value-expenses")).toContainText("4.234,55");

    // Restaurar padrão volta largura original e persiste no workspace.
    await page.getByTestId("bi-edit-layout-toggle").click();
    const restorePromise = page.waitForResponse(
      (response) =>
        new URL(response.url()).pathname === "/api/bi/workspaces" &&
        response.request().method() === "PATCH",
    );
    await page.getByTestId("bi-restore-layout").click();
    const restoreResponse = await restorePromise;
    expect(restoreResponse.status()).toBe(200);
    await expect(page.getByTestId("bi-grid-item-kpiIncome")).toHaveAttribute("data-grid-w", "4");
    await expect(page.getByTestId("bi-layout-status")).toContainText("restaurado");

    expectClean(monitors);
    await api.dispose();
  });

  test("Modo Índice Base-100 sem BRL na rede/DOM e Modo Discreto mascara DOM, atributos e 3D", async ({
    page,
    playwright,
    baseURL,
  }) => {
    test.setTimeout(180_000);
    const origin = baseURL!;
    const api = await newApi(playwright, baseURL);
    await setLocale(api, origin, "pt-BR");
    await resetFinancial(api, origin);
    await seedScenario(api, origin);
    const monitors = trackPage(page, origin);

    await authed(page, "/laboratorio");
    await waitForBi(page);

    const indexResponsePromise = page.waitForResponse(
      (response) =>
        response.url().includes("/api/insights/charts") &&
        response.url().includes("mode=index") &&
        response.request().method() === "GET",
      { timeout: 30_000 },
    );
    await page.getByTestId("privacy-toggle-index").click();
    const indexResponse = await indexResponsePromise;
    expect(indexResponse.status()).toBe(200);
    const payloadText = await indexResponse.text();
    for (const absolute of ["9876.54", "9876,54", "3456.78", "3456,78", "2345.67", "2345,67", "1234.56", "1234,56", "1111.11", "1111,11", "777.77", "777,77"]) {
      expect(payloadText, absolute).not.toContain(absolute);
    }
    const payload = JSON.parse(payloadText) as {
      dataset: { meta: { mode: string } };
      bi: { meta: { mode: string; unit: string }; rows: Array<Record<string, unknown>> };
    };
    expect(payload.dataset.meta.mode).toBe("index");
    expect(payload.bi.meta.mode).toBe("index");
    expect(payload.bi.meta.unit).toBe("indexHundredths");
    expect(payloadText).not.toMatch(/R\$\s*[\d.]/);

    await expect(page.getByTestId("privacy-index-active")).toBeVisible();
    await expect(page.getByTestId("bi-index-pill-kpiIncome")).toBeVisible();
    const indexedText = await page.locator("body").innerText();
    expect(indexedText).not.toMatch(/R\$\s*[\d.]/i);
    expect(indexedText).toContain("pts");
    await expect(page.getByTestId("bi-kpi-value-expenses")).toContainText("pts");

    // Modo Discreto (Ctrl+Shift+H): DOM e atributos sem reais + 3D substituído por estado mascarado.
    await page.keyboard.press("Control+Shift+H");
    await expect(page.getByTestId("privacy-stealth-active")).toBeVisible();
    const stealthText = await page.locator("body").innerText();
    expect(stealthText).not.toMatch(/R\$\s*[\d.]/i);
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
    expect(leakedAttrs).toEqual([]);
    const maskedScenes = page.getByTestId("bi-three-masked");
    expect(await maskedScenes.count()).toBeGreaterThanOrEqual(3);
    await expect(maskedScenes.first()).toBeVisible();
    await expect(page.getByTestId("bi-three-widget-landscape")).toContainText("Modo Discreto");

    expectClean(monitors);
    await api.dispose();
  });

  test("gráficos 3D: toggle 3D | 2D | Tabela, presets de câmera e fallback 2D quando WebGL não existe", async ({
    page,
    browser,
    playwright,
    baseURL,
  }) => {
    test.setTimeout(180_000);
    const origin = baseURL!;
    const api = await newApi(playwright, baseURL);
    await setLocale(api, origin, "pt-BR");
    await resetFinancial(api, origin);
    await seedScenario(api, origin);
    const monitors = trackPage(page, origin);

    await authed(page, "/laboratorio");
    await waitForBi(page);
    const landscape = page.getByTestId("bi-three-widget-landscape");
    await expect(landscape).toHaveAttribute("data-webgl", /supported|fallback/, { timeout: 30_000 });
    const webglMode = await landscape.getAttribute("data-webgl");

    if (webglMode === "supported") {
      await expect(landscape).toHaveAttribute("data-effective-view", "3d");
      await expect(page.getByTestId("bi-canvas-landscape")).toBeVisible({ timeout: 30_000 });
      await page.getByTestId("bi-camera-preset-landscape").selectOption("top");
      await expect(page.getByTestId("bi-camera-preset-landscape")).toHaveValue("top");
      await page.getByTestId("bi-camera-preset-landscape").selectOption("isometric");
      // Outros dois gráficos 3D também montam WebGL.
      await expect(page.getByTestId("bi-three-widget-accountFlow")).toHaveAttribute("data-effective-view", "3d");
      await expect(page.getByTestId("bi-three-widget-debtSurface")).toHaveAttribute("data-effective-view", "3d");
    } else {
      await expect(page.getByTestId("bi-webgl-fallback").first()).toBeVisible();
      await expect(page.getByTestId("bi-landscape-2d")).toBeVisible();
    }

    // Toggle 1-clique: Tabela acessível (leitura exata) e 2D.
    await page.getByTestId("bi-view-table-landscape").click();
    await expect(page.getByTestId("bi-three-table-landscape")).toBeVisible();
    const tableText = await page.getByTestId("bi-three-table-landscape").innerText();
    expect(tableText).toContain("Alimentação");
    expect(tableText).toMatch(/R\$\s*[\d.]/);
    await page.getByTestId("bi-view-2d-landscape").click();
    await expect(page.getByTestId("bi-landscape-2d")).toBeVisible();
    await page.getByTestId("bi-view-3d-landscape").click();
    if (webglMode === "supported") {
      await expect(page.getByTestId("bi-canvas-landscape")).toBeVisible();
    } else {
      await expect(page.getByTestId("bi-webgl-fallback").first()).toBeVisible();
    }
    expectClean(monitors);

    // Força ausência de WebGL: fallback automático 2D sem erros de console/CSP.
    const fallbackContext = await browser.newContext({
      baseURL,
      viewport: { width: 1280, height: 900 },
    });
    await fallbackContext.addCookies(storageState.cookies);
    const fallbackPage = await fallbackContext.newPage();
    const fallbackMonitor = trackPage(fallbackPage, origin);
    await fallbackPage.addInitScript(() => {
      const original = HTMLCanvasElement.prototype.getContext;
      HTMLCanvasElement.prototype.getContext = function (type: string, ...args: unknown[]) {
        if (typeof type === "string" && /webgl/i.test(type)) return null;
        return (original as any).call(this, type, ...args);
      };
    });
    await fallbackPage.goto(`${origin}/laboratorio`);
    await expect(fallbackPage.getByTestId("bi-studio")).toBeVisible({ timeout: 30_000 });
    const fallbackLandscape = fallbackPage.getByTestId("bi-three-widget-landscape");
    await expect(fallbackLandscape).toHaveAttribute("data-webgl", "fallback", { timeout: 30_000 });
    await expect(fallbackLandscape).toHaveAttribute("data-effective-view", "2d");
    await expect(fallbackPage.getByTestId("bi-webgl-fallback").first()).toBeVisible();
    await expect(fallbackPage.getByTestId("bi-landscape-2d")).toBeVisible();
    expect(await fallbackPage.getByTestId("bi-canvas-landscape").count()).toBe(0);
    await fallbackPage.getByTestId("bi-view-table-landscape").click();
    await expect(fallbackPage.getByTestId("bi-three-table-landscape")).toBeVisible();
    expectClean(fallbackMonitor);
    await fallbackContext.close();
    await api.dispose();
  });

  test("mobile 390px: widgets em pilha vertical sem drag/resize e sem overflow horizontal", async ({
    page,
    playwright,
    baseURL,
  }) => {
    test.setTimeout(180_000);
    const origin = baseURL!;
    const api = await newApi(playwright, baseURL);
    await setLocale(api, origin, "pt-BR");
    await resetFinancial(api, origin);
    await seedScenario(api, origin);
    const monitors = trackPage(page, origin);

    await page.setViewportSize({ width: 390, height: 844 });
    await authed(page, "/laboratorio");
    await expect(page.getByTestId("insights-studio")).toBeVisible({ timeout: 30_000 });
    await expect(page.getByTestId("bi-studio")).toBeVisible({ timeout: 30_000 });
    await expect(page.getByTestId("bi-canvas-mobile")).toBeVisible({ timeout: 30_000 });
    await expect(page.getByTestId("bi-grid")).toHaveCount(0);
    await expect(page.getByTestId("bi-edit-layout-toggle")).not.toBeVisible();
    await expect(page.getByTestId("bi-mobile-item-kpiIncome")).toBeVisible();
    await expect(page.getByTestId("bi-mobile-item-pivot")).toBeAttached();

    // Drawer de slicers no mobile.
    await page.getByTestId("bi-slicer-open").click();
    const drawer = page.getByTestId("bi-slicer-drawer");
    await expect(drawer).toBeVisible();
    await expect(drawer.getByTestId("bi-slicer-panel")).toBeVisible();
    await drawer.getByTestId("bi-slicer-scope-PROFESSIONAL").click();
    await page.getByTestId("bi-slicer-close").click();
    await expect(drawer).toHaveCount(0);
    await expect(page.getByTestId("bi-filter-chips")).toContainText("Escopo");

    const overflow = await page.evaluate(() => ({
      scrollWidth: document.documentElement.scrollWidth,
      innerWidth: window.innerWidth,
    }));
    expect(overflow.scrollWidth).toBeLessThanOrEqual(overflow.innerWidth + 2);
    expectClean(monitors);
    await api.dispose();
  });
});
