import { expect, test, type APIRequestContext } from "@playwright/test";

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

test.describe("PWA instalável — manifest, ícones, offline e Service Worker LGPD", () => {
  test("GET /manifest.webmanifest é público (200), JSON válido e standalone", async ({
    playwright,
    baseURL,
  }) => {
    const api = await playwright.request.newContext({ baseURL });
    const response = await api.get("/manifest.webmanifest", { maxRedirects: 0 });
    expect(response.status()).toBe(200);
    expect(response.headers()["content-type"] ?? "").toMatch(/manifest\+json|application\/json/);
    const manifest = (await response.json()) as {
      name: string;
      short_name: string;
      description: string;
      start_url: string;
      scope: string;
      display: string;
      orientation: string;
      theme_color: string;
      background_color: string;
      icons: Array<{ src: string; sizes: string; type: string; purpose: string }>;
    };
    expect(manifest.name).toBe("Consultor Financeiro");
    expect(manifest.short_name).toBe("Finanças");
    expect(manifest.description.length).toBeGreaterThan(10);
    expect(manifest.start_url).toBe("/dashboard");
    expect(manifest.scope).toBe("/");
    expect(manifest.display).toBe("standalone");
    expect(manifest.orientation).toBe("portrait-primary");
    expect(manifest.theme_color).toBe("#0b836b");
    expect(manifest.background_color).toBe("#f8fafc");
    expect(manifest.icons).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ src: "/icons/icon-192.png", sizes: "192x192", purpose: "any" }),
        expect.objectContaining({ src: "/icons/icon-512.png", sizes: "512x512", purpose: "any" }),
        expect.objectContaining({
          src: "/icons/icon-192-maskable.png",
          sizes: "192x192",
          purpose: "maskable",
        }),
        expect.objectContaining({
          src: "/icons/icon-512-maskable.png",
          sizes: "512x512",
          purpose: "maskable",
        }),
      ]),
    );
    for (const icon of manifest.icons) {
      expect(icon.purpose).not.toContain("any maskable");
      expect(icon.purpose).not.toContain("maskable any");
    }
    await api.dispose();
  });

  test("GET /sw.js tem headers corretos e todos os ícones/apple-touch-icon retornam 200 image/png", async ({
    page,
    playwright,
    baseURL,
  }) => {
    const origin = baseURL ?? ORIGIN_FALLBACK;
    const api = await playwright.request.newContext({ baseURL });

    const sw = await api.get("/sw.js", { maxRedirects: 0 });
    expect(sw.status()).toBe(200);
    expect(sw.headers()["content-type"] ?? "").toContain("javascript");
    const cacheControl = sw.headers()["cache-control"] ?? "";
    expect(cacheControl).toContain("no-store");
    expect(cacheControl).toContain("no-cache");
    expect(sw.headers()["service-worker-allowed"]).toBe("/");
    expect(sw.headers()["x-content-type-options"]).toBe("nosniff");

    for (const icon of [
      "/icons/icon-192.png",
      "/icons/icon-512.png",
      "/icons/icon-192-maskable.png",
      "/icons/icon-512-maskable.png",
    ]) {
      const response = await api.get(icon);
      expect(response.status(), icon).toBe(200);
      expect(response.headers()["content-type"] ?? "", icon).toContain("image/png");
    }

    await page.goto(`${origin}/login`);
    const manifestLink = page.locator('link[rel="manifest"]');
    await expect(manifestLink).toHaveCount(1);
    const manifestHref = await manifestLink.getAttribute("href");
    expect(manifestHref).toBeTruthy();
    const manifestResponse = await api.get(new URL(manifestHref!, origin).toString());
    expect(manifestResponse.status()).toBe(200);

    const appleLink = page.locator('link[rel="apple-touch-icon"]').first();
    await expect(appleLink).toHaveCount(1);
    const appleHref = await appleLink.getAttribute("href");
    expect(appleHref).toBeTruthy();
    const appleIcon = await api.get(new URL(appleHref!, origin).toString());
    expect(appleIcon.status()).toBe(200);
    expect(appleIcon.headers()["content-type"] ?? "").toContain("image/png");

    // Meta tags de instalação/tema presentes em /login.
    const themeMetas = await page.locator('meta[name="theme-color"]').evaluateAll((nodes) =>
      nodes.map((node) => node.getAttribute("content") ?? ""),
    );
    expect(themeMetas).toEqual(expect.arrayContaining(["#f8fafc", "#090e1a"]));
    const capability = await page
      .locator('meta[name="apple-mobile-web-app-capable"], meta[name="mobile-web-app-capable"]')
      .evaluateAll((nodes) => nodes.map((node) => node.getAttribute("content") ?? ""));
    expect(capability).toContain("yes");
    await expect(page.locator('meta[name="apple-mobile-web-app-title"]')).toHaveAttribute(
      "content",
      "Finanças",
    );
    await expect(page.locator('meta[name="format-detection"]')).toHaveAttribute(
      "content",
      /telephone=no/,
    );
    const viewportMeta = await page.locator('meta[name="viewport"]').getAttribute("content");
    expect(viewportMeta).toContain("viewport-fit=cover");

    // Mesmas tags no dashboard autenticado.
    await page.context().addCookies(storageState.cookies);
    await page.goto(`${origin}/dashboard`);
    await expect(page.locator('link[rel="manifest"]')).toHaveCount(1);
    await expect(page.locator('meta[name="theme-color"]').first()).toHaveAttribute("content", /#/);
    await expect(page.locator('link[rel="apple-touch-icon"]').first()).toHaveCount(1);

    await api.dispose();
  });

  test("/offline renderiza em desktop e mobile (390×844), pt-BR e en-US, sem erros/CSP", async ({
    browser,
    baseURL,
  }) => {
    const origin = baseURL ?? ORIGIN_FALLBACK;

    for (const viewport of [
      { width: 1280, height: 800 },
      { width: 390, height: 844 },
    ]) {
      const context = await browser.newContext({ viewport, locale: "pt-BR" });
      const page = await context.newPage();
      const errors: string[] = [];
      page.on("console", (message) => {
        if (message.type() === "error") errors.push(message.text());
      });
      page.on("pageerror", (error) => errors.push(error.message));

      const response = await page.goto(`${origin}/offline`, { waitUntil: "networkidle" });
      expect(response?.status()).toBe(200);
      expect(page.url()).toContain("/offline");
      await expect(page.getByTestId("offline-page")).toBeVisible();
      await expect(page.getByRole("heading", { name: "Você está offline" })).toBeVisible();
      await expect(page.getByTestId("offline-retry")).toContainText("Tentar novamente");

      const overflow = await page.evaluate(() => ({
        scrollWidth: document.documentElement.scrollWidth,
        innerWidth: window.innerWidth,
      }));
      expect(overflow.scrollWidth).toBeLessThanOrEqual(overflow.innerWidth + 2);

      // Segue o cookie cf_locale (en-US) com fallback pt-BR.
      await context.addCookies([{ name: "cf_locale", value: "en-US", url: origin }]);
      await page.reload({ waitUntil: "networkidle" });
      await expect(page.getByTestId("offline-page")).toHaveAttribute("data-locale", "en-US");
      await expect(page.getByRole("heading", { name: "You are offline" })).toBeVisible();
      await expect(page.getByTestId("offline-retry")).toContainText("Try again");

      const cspErrors = errors.filter((text) =>
        /content security policy|refused to|wasm|compileerror|csp/i.test(text),
      );
      expect(cspErrors).toEqual([]);
      expect(errors).toEqual([]);
      await context.close();
    }
  });

  test("Service Worker registra em produção, cacheia só offline/ícones, nunca /api ou páginas e logout limpa caches", async ({
    page,
    playwright,
    baseURL,
  }) => {
    test.setTimeout(150_000);
    const origin = baseURL ?? ORIGIN_FALLBACK;
    await page.context().addCookies(storageState.cookies);
    await page.goto(`${origin}/dashboard`);
    await expect(page).toHaveURL(/\/dashboard/);
    await expect(page.getByTestId("privacy-shield-bar")).toBeVisible({ timeout: 30_000 });

    const ready = await page.evaluate(async () => {
      if (!("serviceWorker" in navigator)) return false;
      const registration = await Promise.race([
        navigator.serviceWorker.ready,
        new Promise<null>((resolve) => setTimeout(() => resolve(null), 20_000)),
      ]);
      return Boolean(registration);
    });
    expect(ready).toBe(true);

    // Aguarda o pré-cache de /offline + ícones.
    await expect
      .poll(
        async () =>
          page.evaluate(async () => {
            const cache = await caches.open("cf-static-v1");
            const keys = await cache.keys();
            return keys.map((request) => new URL(request.url).pathname);
          }),
        { timeout: 30_000 },
      )
      .toEqual(
        expect.arrayContaining([
          "/offline",
          "/icons/icon-192.png",
          "/icons/icon-512.png",
          "/icons/icon-192-maskable.png",
          "/icons/icon-512-maskable.png",
        ]),
      );

    // Faz chamadas de API, RSC e navegação autenticada — nada pode ir para o Cache Storage.
    const apiResults = await page.evaluate(async () => {
      const endpoints = [
        "/api/transactions?limit=5",
        "/api/account/security-events",
        "/api/insights/charts?mode=nominal",
      ];
      const statuses: number[] = [];
      for (const endpoint of endpoints) {
        const response = await fetch(endpoint, { credentials: "same-origin" });
        statuses.push(response.status);
      }
      await fetch("/dashboard?_rsc=probe", {
        credentials: "same-origin",
        headers: { RSC: "1" },
      }).catch(() => undefined);
      return statuses;
    });
    expect(apiResults.every((status) => status === 200)).toBe(true);

    await page.reload({ waitUntil: "networkidle" });
    await page.waitForTimeout(800);

    const cachedPaths = await page.evaluate(async () => {
      const paths: string[] = [];
      for (const key of await caches.keys()) {
        const cache = await caches.open(key);
        for (const request of await cache.keys()) {
          const url = new URL(request.url);
          paths.push(`${url.pathname}${url.search}`);
        }
      }
      return paths;
    });
    const forbidden = [
      "/api/",
      "_rsc=",
      "/dashboard",
      "/transacoes",
      "/cartao",
      "/reembolsos",
      "/evolucao",
      "/parecer",
      "/simulador",
      "/importar",
      "/configuracoes",
      "/manual",
    ];
    for (const cached of cachedPaths) {
      for (const pattern of forbidden) {
        expect(cached, `Cache Storage não deve conter ${pattern}`).not.toContain(pattern);
      }
    }
    expect(cachedPaths).toEqual(
      expect.arrayContaining([
        "/offline",
        "/icons/icon-192.png",
        "/icons/icon-512.png",
        "/icons/icon-192-maskable.png",
        "/icons/icon-512-maskable.png",
      ]),
    );

    // Logout envia CLEAR_ALL_CACHES ao SW e limpa o CacheStorage.
    await page.getByRole("button", { name: "Sair da conta" }).first().click();
    await expect(page).toHaveURL(/\/login/);
    await expect
      .poll(async () => page.evaluate(async () => (await caches.keys()).length), {
        timeout: 15_000,
      })
      .toBe(0);

    // O logout agora revoga o jti no servidor; renova a sessão para os testes
    // seguintes que compartilham storageState neste arquivo.
    const api = await playwright.request.newContext({ baseURL: origin });
    const login = await api.post("/api/auth/login", {
      data: DEMO,
      headers: { Origin: origin },
    });
    expect(login.status()).toBe(200);
    storageState = await api.storageState();
    await api.dispose();
  });

  test("InstallAppCard: botão Android via beforeinstallprompt e passo a passo iOS", async ({
    page,
    browser,
    baseURL,
  }) => {
    test.setTimeout(120_000);
    const origin = baseURL ?? ORIGIN_FALLBACK;
    await page.context().addCookies(storageState.cookies);
    await page.goto(`${origin}/configuracoes`);
    const card = page.getByTestId("install-app-card");
    await expect(card).toBeVisible();
    await expect(card).toContainText("Instalar aplicativo");

    // Simula o evento Android/Chrome/Edge beforeinstallprompt (repetindo até a
    // hidratação do componente anexar o listener — evita corrida em CI lento).
    await expect
      .poll(
        async () => {
          await page.evaluate(() => {
            const event = new Event("beforeinstallprompt", { cancelable: true }) as Event & {
              prompt?: () => Promise<void>;
              userChoice?: Promise<{ outcome: string }>;
            };
            event.prompt = async () => {
              (window as unknown as { __cfInstallPromptCalled?: boolean }).__cfInstallPromptCalled = true;
            };
            event.userChoice = Promise.resolve({ outcome: "accepted" });
            window.dispatchEvent(event);
          });
          return page.getByTestId("install-app-button").count();
        },
        { timeout: 20_000, intervals: [250, 500, 1000] },
      )
      .toBeGreaterThan(0);
    const installButton = page.getByTestId("install-app-button");
    await expect(installButton).toBeVisible();
    await installButton.click();
    await expect
      .poll(() =>
        page.evaluate(
          () => (window as unknown as { __cfInstallPromptCalled?: boolean }).__cfInstallPromptCalled === true,
        ),
      )
      .toBe(true);
    await expect(installButton).toHaveCount(0);

    // Contexto iOS Safari (sem beforeinstallprompt): passo a passo visual.
    const iosContext = await browser.newContext({
      viewport: { width: 390, height: 844 },
      locale: "pt-BR",
      storageState: { cookies: storageState.cookies, origins: [] },
      userAgent:
        "Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1",
    });
    const iosPage = await iosContext.newPage();
    await iosPage.goto(`${origin}/configuracoes`);
    const steps = iosPage.getByTestId("install-app-ios-steps");
    await expect(steps).toBeVisible();
    await expect(steps).toContainText("Compartilhar");
    await expect(steps).toContainText("Adicionar à Tela de Início");
    await expect(iosPage.getByTestId("install-app-installed")).toHaveCount(0);
    await iosContext.close();
  });
});
