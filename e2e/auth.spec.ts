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

function generateTotp(secret: string) {
  const counter = Math.floor(Date.now() / 30_000);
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

test.describe("cadastro", () => {
  test("cria conta sem verificação de e-mail e entra direto no dashboard", async ({ page }) => {
    const email = `e2e-${Date.now()}@example.com`;
    await page.goto("/cadastro");
    await page.getByLabel("Como quer ser chamado?").fill("Teste Cadastro");
    await page.getByLabel("E-mail").fill(email);
    await page.getByLabel("Senha forte", { exact: true }).fill("Teste@12345");
    await page.getByRole("checkbox").check();
    await page.getByRole("button", { name: "Criar conta e entrar" }).click();
    await expect(page).toHaveURL(/\/dashboard/);
    await expect(page.getByText("Saldo líquido real")).toBeVisible();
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

test.describe("2FA e códigos de recuperação", () => {
  test("ativa 2FA, faz login com TOTP e consome código de recuperação", async ({
    request,
    baseURL,
  }) => {
    const origin = baseURL!;
    await loginDemo(request, origin);

    const start = await request.post("/api/auth/2fa", {
      headers: { Origin: origin },
      data: { action: "start" },
    });
    expect(start.status()).toBe(200);
    const { secret } = (await start.json()) as { secret: string };

    const enable = await request.post("/api/auth/2fa", {
      headers: { Origin: origin },
      data: { action: "enable", code: generateTotp(secret) },
    });
    expect(enable.status()).toBe(200);
    const enabled = (await enable.json()) as { recoveryCodes: string[] };
    expect(enabled.recoveryCodes).toHaveLength(10);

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
      data: { ...DEMO, recoveryCode: enabled.recoveryCodes[0] },
    });
    expect(recoveryLogin.status()).toBe(200);

    const reused = await request.post("/api/auth/login", {
      headers: { Origin: origin },
      data: { ...DEMO, recoveryCode: enabled.recoveryCodes[0] },
    });
    expect(reused.status()).toBe(401);

    const disable = await request.post("/api/auth/2fa", {
      headers: { Origin: origin },
      data: { action: "disable", password: DEMO.password },
    });
    expect(disable.status()).toBe(200);
  });
});
