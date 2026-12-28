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

async function createTransaction(
  api: APIRequestContext,
  origin: string,
  data: Record<string, unknown>,
) {
  const response = await api.post("/api/transactions", {
    headers: { Origin: origin },
    data: {
      occurredAt: new Intl.DateTimeFormat("en-CA", { timeZone: "America/Sao_Paulo" }).format(new Date()),
      paymentMethod: "PIX",
      source: "MANUAL",
      ...data,
    },
  });
  expect(response.status()).toBe(201);
  return ((await response.json()) as { transaction: Record<string, any> }).transaction;
}

test.afterAll(async ({ playwright, baseURL }) => {
  const origin = baseURL!;
  const api = await playwright.request.newContext({ baseURL, storageState });
  await setLocale(api, origin, "pt-BR");
  await resetFinancial(api, origin);
  await api.dispose();
});

test.describe("hardening de segurança — Fases 1 e 2", () => {
  test("exclusão de despesa PROFESSIONAL RECEIVED pede confirmação, cancela sem efeito e estorna o cofre", async ({
    page,
    playwright,
    baseURL,
  }) => {
    test.setTimeout(120_000);
    const origin = baseURL!;
    const api = await playwright.request.newContext({ baseURL, storageState });
    await resetFinancial(api, origin);
    await setLocale(api, origin, "pt-BR");

    const tx = await createTransaction(api, origin, {
      type: "EXPENSE",
      description: "HOTEL EXCLUSAO SEGURA",
      merchant: "Hotel Seguro",
      amount: 30,
      scope: "PROFESSIONAL",
    });
    const received = await api.patch(`/api/transactions/${tx.id}`, {
      headers: { Origin: origin },
      data: { reimbursementStatus: "RECEIVED" },
    });
    expect(received.status()).toBe(200);
    expect((await api.get("/api/refunds")).ok()).toBe(true);
    expect(((await (await api.get("/api/refunds")).json()) as { balance: number }).balance).toBe(30);

    await authed(page, "/transacoes");
    const row = page.locator("tr", { has: page.getByTestId(`select-tx-${tx.id}`) });
    await expect(row).toBeVisible();

    // Cancelar preserva lançamento e saldo do cofre.
    await row.getByRole("button", { name: "Excluir" }).click();
    await expect(page.getByTestId("delete-tx-dialog")).toBeVisible();
    await expect(page.getByTestId("delete-tx-reverse-warning")).toContainText(
      "já foi recebida e creditada no cofre",
    );
    await expect(page.getByTestId("delete-tx-reverse-warning")).toContainText("30,00");
    await page.getByTestId("delete-tx-cancel").click();
    await expect(page.getByTestId("delete-tx-dialog")).toBeHidden();
    await expect(row).toBeVisible();
    const stillThere = await api.get("/api/transactions?limit=1000");
    const stillBody = (await stillThere.json()) as { transactions: Array<{ id: string }> };
    expect(stillBody.transactions.some((item) => item.id === tx.id)).toBe(true);
    expect(((await (await api.get("/api/refunds")).json()) as { balance: number }).balance).toBe(30);

    // Confirmar exclui e estorna atomicamente.
    await row.getByRole("button", { name: "Excluir" }).click();
    await expect(page.getByTestId("delete-tx-dialog")).toBeVisible();
    await expect(page.getByTestId("delete-tx-confirm")).toContainText("Excluir e estornar do cofre");
    await page.getByTestId("delete-tx-confirm").click();
    await expect(page.getByTestId("delete-tx-dialog")).toBeHidden();
    await expect(page.getByTestId("delete-tx-notice")).toContainText("estornado do cofre");
    await expect(row).toHaveCount(0);

    await expect
      .poll(async () => {
        const list = await api.get("/api/transactions?limit=1000");
        const body = (await list.json()) as { transactions: Array<{ id: string }> };
        return body.transactions.some((item) => item.id === tx.id);
      })
      .toBe(false);
    await expect
      .poll(async () => {
        const pocket = await api.get("/api/refunds");
        return ((await pocket.json()) as { balance: number }).balance;
      })
      .toBe(0);

    await api.dispose();
  });

  test("tentativas inválidas mostram tentativas restantes/bloqueio dinâmico e, após login, alerta no Dashboard e Atividade recente (pt-BR/en-US)", async ({
    page,
    playwright,
    baseURL,
  }) => {
    test.setTimeout(180_000);
    const origin = baseURL!;
    const api = await playwright.request.newContext({ baseURL, storageState });
    await resetFinancial(api, origin);
    await setLocale(api, origin, "pt-BR");

    // Estabelece um login bem-sucedido anterior (fronteira para o banner).
    const priorLogin = await playwright.request.newContext({ baseURL });
    const priorResponse = await priorLogin.post("/api/auth/login", {
      headers: { Origin: origin },
      data: DEMO,
    });
    expect(priorResponse.status()).toBe(200);
    await priorLogin.dispose();

    await page.goto("/login");
    await expect(page.getByRole("heading", { name: "Acessar sua conta" })).toBeVisible();
    await page.getByLabel("E-mail").fill(DEMO.email);
    await page.getByLabel("Senha", { exact: true }).fill("SenhaErrada@123");
    await page.getByRole("button", { name: "Entrar", exact: true }).click();
    await expect(page.getByText(/Tentativas restantes: 4/)).toBeVisible();
    await page.getByRole("button", { name: "Entrar", exact: true }).click();
    await expect(page.getByText(/Tentativas restantes: 3/)).toBeVisible();

    // Login válido limpa as falhas do par e entra.
    await page.getByLabel("Senha", { exact: true }).fill(DEMO.password);
    await page.getByRole("button", { name: "Entrar", exact: true }).click();
    await expect(page).toHaveURL(/\/dashboard/);
    await expect(page.getByTestId("dashboard-login-alert")).toBeVisible();
    await expect(page.getByTestId("dashboard-login-alert")).toContainText(
      "Tentativas de login recentes",
    );

    // Alterna para English no header: banner e cartão de atividade em inglês.
    await page.getByTestId("app-language-switcher").getByTestId("locale-en-US").click();
    await expect(page.locator("html")).toHaveAttribute("lang", "en");
    await expect(page.getByTestId("dashboard-login-alert")).toContainText("Recent sign-in attempts");
    await page.getByTestId("dashboard-login-alert-link").click();
    await expect(page).toHaveURL(/\/configuracoes/);
    await expect(page.getByTestId("security-events-card")).toBeVisible();
    await expect(page.getByTestId("security-events-card")).toContainText("Recent security activity");
    await expect(page.getByTestId("security-events-card")).toContainText("Signed in");
    await expect(page.getByTestId("security-events-card")).toContainText("Failed sign-in attempt");
    await expect(
      page.locator('[data-testid="security-event-row"][data-action="auth.login_failed"]').first(),
    ).toBeVisible();
    await expect(
      page.locator('[data-testid="security-event-row"][data-action="auth.login_success"]').first(),
    ).toBeVisible();

    // Volta para pt-BR e confirma tradução do cartão.
    await page.getByTestId("app-language-switcher").getByTestId("locale-pt-BR").click();
    await expect(page.locator("html")).toHaveAttribute("lang", "pt-BR");
    await expect(page.getByTestId("security-events-card")).toContainText(
      "Atividade recente de segurança",
    );
    await expect(page.getByTestId("security-events-card")).toContainText(
      "Tentativa de login inválida",
    );

    await api.dispose();
  });

  test("503 tem aviso distinto de indisponibilidade e 429 com contador regressivo real libera o botão e permite login", async ({
    page,
  }) => {
    test.setTimeout(120_000);
    await page.goto("/login");
    await expect(page.getByRole("heading", { name: "Acessar sua conta" })).toBeVisible();
    await page.getByLabel("E-mail").fill(DEMO.email);
    await page.getByLabel("Senha", { exact: true }).fill(DEMO.password);

    // 503: indisponibilidade temporária do backend — nunca confundida com bloqueio.
    await page.route("**/api/auth/login", async (route) => {
      if (route.request().method() !== "POST") return route.continue();
      await route.fulfill({
        status: 503,
        headers: { "content-type": "application/json", "Retry-After": "30" },
        body: JSON.stringify({
          ok: false,
          error:
            "Serviço de autenticação temporariamente indisponível. Tente novamente em instantes.",
          code: "SERVICE_UNAVAILABLE",
          retryAfterSeconds: 30,
          unavailable: true,
        }),
      });
    });
    await page.getByRole("button", { name: "Entrar", exact: true }).click();
    const unavailable = page.getByTestId("login-service-unavailable");
    await expect(unavailable).toBeVisible();
    await expect(unavailable).toContainText("Serviço temporariamente indisponível");
    await expect(unavailable).toContainText(
      "Serviço de autenticação temporariamente indisponível. Tente novamente em instantes.",
    );
    await expect(page.getByTestId("login-error-alert")).toHaveCount(0);
    await expect(page.getByTestId("login-countdown")).toHaveCount(0);
    await expect(page.getByRole("button", { name: "Entrar", exact: true })).toBeEnabled();
    await page.unroute("**/api/auth/login");

    // 429 real: mensagem dinâmica em segundos + contador regressivo derivado de retryAfterSeconds.
    await page.route("**/api/auth/login", async (route) => {
      if (route.request().method() !== "POST") return route.continue();
      await route.fulfill({
        status: 429,
        headers: { "content-type": "application/json", "Retry-After": "2" },
        body: JSON.stringify({
          ok: false,
          error: "Conta temporariamente bloqueada. Tente novamente em 2 segundo(s).",
          code: "ACCOUNT_LOCKED",
          retryAfterSeconds: 2,
          minutesRemaining: 1,
        }),
      });
    });
    await page.getByRole("button", { name: "Entrar", exact: true }).click();
    const errorAlert = page.getByTestId("login-error-alert");
    await expect(errorAlert).toBeVisible();
    await expect(errorAlert).toContainText(
      "Conta temporariamente bloqueada. Tente novamente em 2 segundo(s).",
    );
    const countdown = page.getByTestId("login-countdown");
    await expect(countdown).toBeVisible();
    await expect(countdown).toContainText(/Você poderá tentar novamente em 00:0[12]\./);
    const submit = page.getByRole("button", { name: "Entrar", exact: true });
    await expect(submit).toBeDisabled();
    // Contador zera sozinho e libera o botão (sem persistir bloqueio em storage).
    await expect(submit).toBeEnabled({ timeout: 8_000 });
    await expect(countdown).toHaveCount(0);
    const persisted = await page.evaluate(() => ({
      local: Object.keys(window.localStorage).filter((key) => /lock|cooldown|retry|login/i.test(key)),
      session: Object.keys(window.sessionStorage).filter((key) => /lock|cooldown|retry|login/i.test(key)),
    }));
    expect(persisted).toEqual({ local: [], session: [] });
    await page.unroute("**/api/auth/login");

    // Sucesso após o desbloqueio (login real no backend, alerta antigo limpo ao reenviar).
    const realLogin = page.waitForResponse(
      (response) =>
        response.url().includes("/api/auth/login") && response.request().method() === "POST",
    );
    await page.getByRole("button", { name: "Entrar", exact: true }).click();
    expect((await realLogin).status()).toBe(200);
    await expect(page).toHaveURL(/\/dashboard/);
    await expect(page.getByTestId("privacy-shield-bar")).toBeVisible({ timeout: 30_000 });
  });

  test("bloqueio dinâmico em en-US: tentativas restantes e conta temporariamente bloqueada", async ({
    page,
    playwright,
    baseURL,
  }) => {
    test.setTimeout(180_000);
    const origin = baseURL!;
    const api = await playwright.request.newContext({ baseURL });
    const email = `lock-e2e-${Date.now()}@example.com`;
    const register = await api.post("/api/auth/register", {
      headers: { Origin: origin },
      data: {
        firstName: "Lock User",
        email,
        password: "Inicial@12345",
        acceptedTerms: true,
      },
    });
    expect(register.status()).toBe(201);

    await page.goto("/login");
    await page.getByTestId("auth-language-switcher").getByTestId("locale-en-US").click();
    await expect(page.locator("html")).toHaveAttribute("lang", "en");
    await page.getByLabel("Email").fill(email);
    await page.getByLabel("Password", { exact: true }).fill("Errada@12345");

    for (const remaining of [4, 3, 2, 1]) {
      await page.getByRole("button", { name: "Sign in", exact: true }).click();
      await expect(page.getByText(new RegExp(`Attempts remaining: ${remaining}`))).toBeVisible();
    }
    await page.getByRole("button", { name: "Sign in", exact: true }).click();
    await expect(
      page.getByText(/Account temporarily locked\. Try again in 15 minute\(s\)\./),
    ).toBeVisible();
    // Contador regressivo real (15 min) e botão bloqueado até zerar.
    await expect(page.getByTestId("login-countdown")).toContainText(
      /You can try again in (15:00|14:5\d)\./,
    );
    const submit = page.getByRole("button", { name: "Sign in", exact: true });
    await expect(submit).toBeDisabled();
    const persisted = await page.evaluate(() => ({
      local: Object.keys(window.localStorage).filter((key) => /lock|cooldown|retry|login/i.test(key)),
      session: Object.keys(window.sessionStorage).filter((key) => /lock|cooldown|retry|login/i.test(key)),
    }));
    expect(persisted).toEqual({ local: [], session: [] });

    // Mesmo com a senha correta, o par (email, IP) bloqueado permanece bloqueado (via API).
    const lockedResponse = await api.post("/api/auth/login", {
      headers: { Origin: origin },
      data: { email, password: "Inicial@12345" },
    });
    expect(lockedResponse.status()).toBe(429);
    const lockedBody = (await lockedResponse.json()) as {
      code?: string;
      retryAfterSeconds?: number;
    };
    expect(lockedBody.code).toBe("ACCOUNT_LOCKED");
    expect(lockedBody.retryAfterSeconds).toBeGreaterThan(0);
    await expect(
      page.getByText(/Account temporarily locked\. Try again in 15 minute\(s\)\./),
    ).toBeVisible();

    await api.dispose();
  });

  test("/api/health retorna apenas { status: 'ok' } e detalhes ficam protegidos", async ({
    playwright,
    baseURL,
  }) => {
    const api = await playwright.request.newContext({ baseURL });
    const response = await api.get("/api/health");
    expect(response.status()).toBe(200);
    expect((response.headers()["cache-control"] ?? "").toLowerCase()).toContain("no-store");
    const body = (await response.json()) as Record<string, unknown>;
    expect(body).toEqual({ status: "ok" });
    expect(Object.keys(body)).toEqual(["status"]);

    const details = await api.get("/api/health/details");
    expect(details.status()).toBe(401);
    const wrongToken = await api.get("/api/health/details", {
      headers: { Authorization: "Bearer token-invalido" },
    });
    expect(wrongToken.status()).toBe(401);
    await api.dispose();
  });

  test("/manual renderiza pt-BR e en-US sem HTML/links perigosos e sem violações de CSP", async ({
    page,
    playwright,
    baseURL,
  }) => {
    test.setTimeout(120_000);
    const origin = baseURL!;
    const api = await playwright.request.newContext({ baseURL, storageState });
    await setLocale(api, origin, "pt-BR");
    const consoleErrors: string[] = [];
    page.on("console", (message) => {
      if (message.type() === "error") consoleErrors.push(message.text());
    });
    page.on("pageerror", (error) => consoleErrors.push(error.message));

    await authed(page, "/manual");
    await expect(page.locator("html")).toHaveAttribute("lang", "pt-BR");
    await expect(page.getByRole("heading", { name: "Manual do usuário" }).first()).toBeVisible();
    await expect(page.locator(".prose-manual")).toBeVisible();

    const auditLinks = async () =>
      page.locator(".prose-manual a").evaluateAll((anchors) =>
        anchors.map((anchor) => ({
          href: anchor.getAttribute("href") ?? "",
          target: anchor.getAttribute("target") ?? "",
          rel: anchor.getAttribute("rel") ?? "",
        })),
      );
    const linksPt = await auditLinks();
    expect(linksPt.length).toBeGreaterThan(0);
    for (const link of linksPt) {
      expect(link.href.toLowerCase()).not.toMatch(/^(javascript|data|vbscript):/);
      if (/^https?:\/\//i.test(link.href)) {
        expect(link.rel).toContain("noopener");
        expect(link.rel).toContain("noreferrer");
      }
    }
    expect(await page.locator(".prose-manual script").count()).toBe(0);

    await page.getByTestId("app-language-switcher").getByTestId("locale-en-US").click();
    await expect(page.locator("html")).toHaveAttribute("lang", "en");
    await expect(page.getByRole("heading", { name: /User manual/i }).first()).toBeVisible();
    await expect(page.locator(".prose-manual")).toBeVisible();
    const linksEn = await auditLinks();
    for (const link of linksEn) {
      expect(link.href.toLowerCase()).not.toMatch(/^(javascript|data|vbscript):/);
      if (/^https?:\/\//i.test(link.href)) {
        expect(link.rel).toContain("noopener");
        expect(link.rel).toContain("noreferrer");
      }
    }

    // Nenhuma violação de CSP (ex.: script/estilo bloqueado pelo middleware).
    const cspErrors = consoleErrors.filter((text) =>
      /content security policy|refused to (load|execute|connect|apply)|csp/i.test(text),
    );
    expect(cspErrors).toEqual([]);

    await page.getByTestId("app-language-switcher").getByTestId("locale-pt-BR").click();
    await expect(page.locator("html")).toHaveAttribute("lang", "pt-BR");
    await api.dispose();
  });

  test("/importar (incluindo OCR) não faz requisições a CDNs externas — apenas same-origin", async ({
    page,
    baseURL,
  }) => {
    test.setTimeout(120_000);
    const origin = baseURL!;
    const allowedHost = new URL(origin).host;
    const externalRequests: string[] = [];
    const consoleErrors: string[] = [];
    const ocrPaths: string[] = [];
    page.on("request", (request) => {
      const url = request.url();
      if (!/^https?:\/\//i.test(url)) return;
      try {
        const parsed = new URL(url);
        if (parsed.host !== allowedHost) externalRequests.push(url);
        else if (parsed.pathname.startsWith("/ocr/")) ocrPaths.push(parsed.pathname);
      } catch {
        externalRequests.push(url);
      }
    });
    page.on("console", (message) => {
      if (message.type() === "error") consoleErrors.push(message.text());
    });
    page.on("pageerror", (error) => consoleErrors.push(error.message));

    await authed(page, "/importar");
    await expect(page.getByRole("heading", { name: "Importação privada" })).toBeVisible();
    await expect(page.getByLabel("Tipo de documento")).toBeVisible();
    expect(externalRequests).toEqual([]);

    // Imagem mínima (1x1 PNG) dispara o pipeline OCR local via /ocr/...
    const png = Buffer.from(
      "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=",
      "base64",
    );
    const ocrRequestPromise = page
      .waitForRequest((request) => new URL(request.url()).pathname.startsWith("/ocr/"), {
        timeout: 40_000,
      })
      .catch(() => null);
    await page.locator("#file-input").setInputFiles({
      name: "ocr-local.png",
      mimeType: "image/png",
      buffer: png,
    });
    const ocrRequest = await ocrRequestPromise;
    expect(ocrRequest, "deve carregar assets locais /ocr/").not.toBeNull();
    expect(new URL(ocrRequest!.url()).host).toBe(allowedHost);
    // O worker precisa compilar o WASM e baixar os modelos treinados da própria
    // origem (CSP com 'wasm-unsafe-eval'), sem erros de CSP nem CDN externa.
    await expect
      .poll(() => ocrPaths, { timeout: 40_000 })
      .toEqual(expect.arrayContaining(["/ocr/worker.min.js"]));
    await expect
      .poll(
        () => ocrPaths.filter((name) => name.endsWith(".traineddata.gz")).length,
        { timeout: 60_000, message: "OCR deve baixar os modelos treinados locais" },
      )
      .toBeGreaterThan(0);
    await page.waitForTimeout(2000);
    expect(externalRequests).toEqual([]);
    const cspErrors = consoleErrors.filter((text) =>
      /content security policy|refused to|wasm|compileerror/i.test(text),
    );
    expect(cspErrors).toEqual([]);
  });

  test("exportação CSV anonimizada neutraliza descrição com fórmula =HYPERLINK(...)", async ({
    page,
    playwright,
    baseURL,
  }) => {
    test.setTimeout(120_000);
    const origin = baseURL!;
    const api = await playwright.request.newContext({ baseURL, storageState });
    await resetFinancial(api, origin);
    await createTransaction(api, origin, {
      type: "EXPENSE",
      description: '=HYPERLINK("http://evil.example")',
      merchant: "Fornecedor Seguro",
      amount: 42,
      scope: "PROFESSIONAL",
    });

    await authed(page, "/dashboard?view=work");
    await expect(page.getByTestId("work-expenses-panel")).toBeVisible();
    await page.getByTestId("work-export-button").click();
    const [download] = await Promise.all([
      page.waitForEvent("download"),
      page.getByTestId("work-download-csv").click(),
    ]);
    const filePath = await download.path();
    const csv = await readFile(filePath, "utf8");
    expect(csv).toContain(`;"'=HYPERLINK(""http://evil.example"")";`);
    expect(csv).not.toContain(`;"=HYPERLINK(`);
    expect(csv).toContain("Relatorio de Reembolso - Despesas de Trabalho (anonimizado)");
    await api.dispose();
  });

  test("CSRF_REJECTED para Sec-Fetch-Site cross-site/same-site em rota mutante", async ({
    playwright,
    baseURL,
  }) => {
    const origin = baseURL!;
    const api = await playwright.request.newContext({ baseURL });
    for (const site of ["cross-site", "same-site"]) {
      const response = await api.post("/api/auth/logout", {
        headers: { Origin: origin, "Sec-Fetch-Site": site },
      });
      expect(response.status()).toBe(403);
      const body = (await response.json()) as { code?: string };
      expect(body.code).toBe("CSRF_REJECTED");
    }
    // Sem Origin continua CSRF_BLOCKED.
    const noOrigin = await api.post("/api/auth/logout");
    expect(noOrigin.status()).toBe(403);
    expect(((await noOrigin.json()) as { code?: string }).code).toBe("CSRF_BLOCKED");
    await api.dispose();
  });
});
