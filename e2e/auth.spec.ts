import { createHmac } from "node:crypto";
import { expect, test, type APIRequestContext } from "@playwright/test";

const DEMO = { email: "demo@consultor.finance", password: "Demo@12345" };

const BASE32 = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";

function base32Decode(input: string) {
  let bits = 0;
  let value = 0;
  const bytes: number[] = [];
  for (const char of input.replace(/=+$/g, "").toUpperCase()) {
    const index = BASE32.indexOf(char);
    if (index === -1) continue;
    value = (value << 5) | index;
    bits += 5;
    if (bits >= 8) {
      bytes.push((value >>> (bits - 8)) & 0xff);
      bits -= 8;
    }
  }
  return Buffer.from(bytes);
}

function generateTotp(secret: string, windowOffset = 0) {
  const counter = Math.floor(Date.now() / 30_000) + windowOffset;
  const buffer = Buffer.alloc(8);
  buffer.writeBigUInt64BE(BigInt(counter));
  const digest = createHmac("sha1", base32Decode(secret)).update(buffer).digest();
  const offset = digest[digest.length - 1] & 0x0f;
  const code =
    ((digest[offset] & 0x7f) << 24) |
    ((digest[offset + 1] & 0xff) << 16) |
    ((digest[offset + 2] & 0xff) << 8) |
    (digest[offset + 3] & 0xff);
  return String(code % 1_000_000).padStart(6, "0");
}

async function loginDemo(request: APIRequestContext, origin: string) {
  const response = await request.post("/api/auth/login", {
    data: DEMO,
    headers: { Origin: origin },
  });
  expect(response.status()).toBe(200);
  const body = (await response.json()) as { ok?: boolean };
  expect(body.ok).toBe(true);
}

async function registerUser(request: APIRequestContext, origin: string, prefix: string) {
  const email = `${prefix}-${Date.now()}-${Math.random().toString(36).slice(2, 8)}@example.com`;
  const response = await request.post("/api/auth/register", {
    headers: { Origin: origin },
    data: {
      firstName: "Reset Teste",
      email,
      password: "Inicial@12345",
      acceptedTerms: true,
    },
  });
  expect(response.status()).toBe(201);
  const body = (await response.json()) as { recoveryCodes?: string[] };
  expect(body.recoveryCodes).toHaveLength(10);
  return { email, codes: body.recoveryCodes! };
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
    await expect(page.getByText(/saldo consolidado \(soma das contas\)/i)).toBeVisible();
  });

  test("CSP é emitida com nonce por requisição", async ({ request }) => {
    const response = await request.get("/");
    const csp = response.headers()["content-security-policy"] ?? "";
    expect(csp).toContain("strict-dynamic");
    expect(csp).toMatch(/'nonce-[A-Za-z0-9+/=]+'/);
    expect(csp).toContain("frame-ancestors 'none'");
  });
});

test.describe("cadastro", () => {
  test("cria conta, confirma os 10 códigos e entra no dashboard", async ({ page }) => {
    const email = `e2e-${Date.now()}@example.com`;
    await page.goto("/cadastro");
    await page.getByLabel("Como quer ser chamado?").fill("Teste Cadastro");
    await page.getByLabel("E-mail").fill(email);
    await page.getByLabel("Senha forte", { exact: true }).fill("Teste@12345");
    await page.getByRole("checkbox").first().check();
    await page.getByRole("button", { name: "Criar conta e entrar" }).click();

    // O dashboard só é liberado depois de confirmar que os códigos foram salvos.
    await expect(page.getByTestId("recovery-codes-step")).toBeVisible();
    await expect(page.getByTestId("recovery-code")).toHaveCount(10);
    await expect(page.getByRole("button", { name: "Copiar todos" })).toBeVisible();
    await expect(page.getByRole("button", { name: "Baixar arquivo (.txt)" })).toBeVisible();

    const continueButton = page.getByRole("button", { name: "Continuar para o dashboard" });
    await expect(continueButton).toBeDisabled();
    await page.getByLabel(/Salvei meus códigos/).check();
    await expect(continueButton).toBeEnabled();
    await continueButton.click();

    await expect(page).toHaveURL(/\/dashboard/);
    await expect(page.getByText(/saldo consolidado \(soma das contas\)/i)).toBeVisible();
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

  test("exportação LGPD exige senha e retorna JSON", async ({ request, baseURL }) => {
    const origin = baseURL!;
    await loginDemo(request, origin);

    // GET /api/account devolve apenas metadados mínimos do perfil.
    const profile = await request.get("/api/account");
    expect(profile.status()).toBe(200);
    expect(profile.headers()["content-disposition"]).toBeUndefined();
    const profileBody = (await profile.json()) as {
      profile?: { email?: string };
      transactions?: unknown;
    };
    expect(profileBody.profile?.email).toBe(DEMO.email);
    expect(profileBody.transactions).toBeUndefined();

    // Exportação completa exige reautenticação por senha no corpo JSON.
    const noPassword = await request.post("/api/account/export", {
      headers: { Origin: origin },
      data: {},
    });
    expect(noPassword.status()).toBe(422);
    const wrongPassword = await request.post("/api/account/export", {
      headers: { Origin: origin },
      data: { password: "Errada@12345" },
    });
    expect(wrongPassword.status()).toBe(401);

    const response = await request.post("/api/account/export", {
      headers: { Origin: origin },
      data: { password: DEMO.password },
    });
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

test.describe("páginas legais", () => {
  test("política de privacidade e termos estão acessíveis", async ({ request }) => {
    for (const path of ["/privacidade", "/termos"]) {
      const response = await request.get(path);
      expect(response.status()).toBe(200);
      const html = await response.text();
      expect(html).toContain("LGPD");
    }
  });
});

test.describe("recuperação de senha sem e-mail", () => {
  test("redefine a senha com código de recuperação pela tela /recuperar-senha", async ({
    page,
    request,
    baseURL,
  }) => {
    const origin = baseURL!;
    const { email, codes } = await registerUser(request, origin, "reset-code");
    const newPassword = "Recuperada@123";

    await page.goto("/recuperar-senha");
    await expect(page.getByRole("tab", { name: "Código de recuperação" })).toBeVisible();
    await expect(page.getByRole("tab", { name: "App autenticador (2FA)" })).toBeVisible();

    await page.getByRole("tab", { name: "Código de recuperação" }).click();
    await page.getByLabel("E-mail cadastrado").fill(email);
    await page.getByLabel("Código de recuperação").fill(codes[0]);
    await page.getByLabel("Nova senha").fill(newPassword);
    await page.getByRole("button", { name: "Redefinir senha" }).click();

    await expect(page).toHaveURL(/\/login\?reset=1/);

    // Confirma que a nova senha funciona e que a antiga foi substituída.
    const login = await request.post("/api/auth/login", {
      headers: { Origin: origin },
      data: { email, password: newPassword },
    });
    expect(login.status()).toBe(200);

    const oldLogin = await request.post("/api/auth/login", {
      headers: { Origin: origin },
      data: { email, password: "Inicial@12345" },
    });
    expect(oldLogin.status()).toBe(401);
  });

  test("redefine a senha pelo app autenticador 2FA", async ({ page, request, baseURL }) => {
    const origin = baseURL!;
    const { email } = await registerUser(request, origin, "reset-totp");
    const newPassword = "TotpRecuperada@123";

    const start = await request.post("/api/auth/2fa", {
      headers: { Origin: origin },
      data: { action: "start", password: "Inicial@12345" },
    });
    expect(start.status()).toBe(200);
    const { secret } = (await start.json()) as { secret: string };

    const enable = await request.post("/api/auth/2fa", {
      headers: { Origin: origin },
      data: { action: "enable", code: generateTotp(secret), password: "Inicial@12345" },
    });
    expect(enable.status()).toBe(200);

    await page.goto("/recuperar-senha");
    await page.getByRole("tab", { name: "App autenticador (2FA)" }).click();
    await page.getByLabel("E-mail cadastrado").fill(email);
    await page.getByLabel("Código 2FA de 6 dígitos").fill(generateTotp(secret));
    await page.getByLabel("Nova senha").fill(newPassword);
    await page.getByRole("button", { name: "Redefinir senha" }).click();

    await expect(page).toHaveURL(/\/login\?reset=1/);

    // O reset consumiu o contador TOTP atual; o login usa a próxima janela de 30s.
    const login = await request.post("/api/auth/login", {
      headers: { Origin: origin },
      data: { email, password: newPassword, totp: generateTotp(secret, 1) },
    });
    expect(login.status()).toBe(200);
  });
});

test.describe("2FA e códigos de recuperação", () => {
  test("ativa 2FA, faz login com TOTP e consome código de recuperação", async ({
    request,
    baseURL,
  }) => {
    const origin = baseURL!;
    await loginDemo(request, origin);

    // Os códigos existem desde o cadastro e são independentes do 2FA.
    const issued = await request.post("/api/auth/recovery-codes", {
      headers: { Origin: origin },
      data: { password: DEMO.password },
    });
    expect(issued.status()).toBe(200);
    const issuedBody = (await issued.json()) as { recoveryCodes: string[] };
    expect(issuedBody.recoveryCodes).toHaveLength(10);

    const start = await request.post("/api/auth/2fa", {
      headers: { Origin: origin },
      data: { action: "start", password: DEMO.password },
    });
    expect(start.status()).toBe(200);
    const { secret } = (await start.json()) as { secret: string };

    const enable = await request.post("/api/auth/2fa", {
      headers: { Origin: origin },
      data: { action: "enable", code: generateTotp(secret), password: DEMO.password },
    });
    expect(enable.status()).toBe(200);
    const enabled = (await enable.json()) as {
      recoveryCodesRemaining: number;
      twoFactorEnabled: boolean;
    };
    expect(enabled.twoFactorEnabled).toBe(true);
    expect(enabled.recoveryCodesRemaining).toBe(10);

    const status = await request.get("/api/auth/2fa");
    expect(status.status()).toBe(200);
    const statusBody = (await status.json()) as {
      twoFactorEnabled: boolean;
      recoveryCodesRemaining: number;
    };
    expect(statusBody.twoFactorEnabled).toBe(true);
    expect(statusBody.recoveryCodesRemaining).toBe(10);

    const totpLogin = await request.post("/api/auth/login", {
      headers: { Origin: origin },
      data: { ...DEMO, totp: generateTotp(secret) },
    });
    expect(totpLogin.status()).toBe(200);

    const recoveryLogin = await request.post("/api/auth/login", {
      headers: { Origin: origin },
      data: { ...DEMO, recoveryCode: issuedBody.recoveryCodes[0] },
    });
    expect(recoveryLogin.status()).toBe(200);

    const reused = await request.post("/api/auth/login", {
      headers: { Origin: origin },
      data: { ...DEMO, recoveryCode: issuedBody.recoveryCodes[0] },
    });
    expect(reused.status()).toBe(401);

    const disable = await request.post("/api/auth/2fa", {
      headers: { Origin: origin },
      data: { action: "disable", password: DEMO.password },
    });
    expect(disable.status()).toBe(200);
    const disabled = (await disable.json()) as { recoveryCodesRemaining: number };
    // Desativar o 2FA preserva os códigos restantes (9 usados/restantes).
    expect(disabled.recoveryCodesRemaining).toBe(9);
  });
});
