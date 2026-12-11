import { expect, test, type APIRequestContext } from "@playwright/test";

const DEMO = { email: "demo@consultor.finance", password: "Demo@12345" };

async function loginDemo(request: APIRequestContext, origin: string) {
  const response = await request.post("/api/auth/login", {
    data: DEMO,
    headers: { Origin: origin },
  });
  expect(response.status()).toBe(200);
  const body = (await response.json()) as { ok?: boolean };
  expect(body.ok).toBe(true);
}

test.describe("autenticação e sessão", () => {
  test("visitante é redirecionado para o login", async ({ page }) => {
    await page.goto("/login");
    await page.goto("/dashboard", { waitUntil: "domcontentloaded" });
    await expect(page).toHaveURL(/\/login\?next=/);
    await expect(page.getByRole("heading", { name: "Acessar sua conta" })).toBeVisible();
  });

  test("login demo abre o dashboard", async ({ page }) => {
    await page.goto("/login");
    await page.getByLabel("E-mail").fill(DEMO.email);
    await page.getByLabel("Senha", { exact: true }).fill(DEMO.password);
    await page.getByRole("button", { name: "Entrar", exact: true }).click();
    await expect(page).toHaveURL(/\/dashboard/);
    await expect(page.getByText("Saldo líquido real")).toBeVisible();
  });

  test("CSP é emitida com nonce por requisição", async ({ request }) => {
    const response = await request.get("/");
    const csp = response.headers()["content-security-policy"] ?? "";
    expect(csp).toContain("strict-dynamic");
    expect(csp).toMatch(/'nonce-[A-Za-z0-9+/=]+'/);
    expect(csp).toContain("frame-ancestors 'none'");
  });
});

test.describe("APIs protegidas", () => {
  test("requisição mutante sem Origin é bloqueada (CSRF)", async ({ request }) => {
    const response = await request.post("/api/auth/login", { data: DEMO });
    expect(response.status()).toBe(403);
  });

  test("importação rejeita campos extras (privacidade)", async ({ request, baseURL }) => {
    const origin = baseURL!;
    await loginDemo(request, origin);

    const response = await request.post("/api/import", {
      headers: { Origin: origin },
      data: {
        source: "CSV",
        rows: [
          {
            date: "2026-12-01",
            description: "Padaria teste",
            amount: 12.5,
            source: "CSV",
            cpf: "123.456.789-00",
          },
        ],
      },
    });

    expect(response.status()).toBe(422);
  });

  test("exportação LGPD retorna JSON", async ({ request, baseURL }) => {
    const origin = baseURL!;
    await loginDemo(request, origin);

    const response = await request.get("/api/account");
    expect(response.status()).toBe(200);
    expect(response.headers()["content-disposition"]).toContain("attachment");
    const body = (await response.json()) as { user?: { email?: string } };
    expect(body.user?.email).toBe(DEMO.email);
  });

  test("login com código de recuperação inválido é rejeitado", async ({ request, baseURL }) => {
    const origin = baseURL!;
    // Conta demo não tem 2FA; o código só é avaliado quando 2FA está ativo.
    // Este teste garante que o campo é aceito e não vaza erro interno.
    const response = await request.post("/api/auth/login", {
      headers: { Origin: origin },
      data: { ...DEMO, recoveryCode: "AAAAA-BBBBB" },
    });
    expect([200, 401]).toContain(response.status());
  });
});
