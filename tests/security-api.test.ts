import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const h = vi.hoisted(() => ({
  user: { id: "user-demo" } as { id: string } | null,
  revalidate: vi.fn(),
  jar: new Map<string, { value: string; options?: Record<string, unknown> }>(),
}));

vi.mock("next/headers", () => ({
  cookies: async () => ({
    get: (name: string) => {
      const item = h.jar.get(name);
      return item === undefined ? undefined : { name, value: item.value };
    },
    set: (name: string, value: string, options?: Record<string, unknown>) => {
      h.jar.set(name, { value, options });
    },
  }),
  headers: async () => new Headers(),
}));

vi.mock("@/lib/api", () => ({
  guardRequest: async (request: Request) => {
    const method = request.method.toUpperCase();
    if (["GET", "HEAD", "OPTIONS"].includes(method)) return null;
    if (!request.headers.get("origin")) {
      return Response.json(
        { ok: false, error: "Origem da requisição não permitida.", code: "CSRF_BLOCKED" },
        { status: 403 },
      );
    }
    return null;
  },
  requireApiUser: async () => {
    if (!h.user) {
      return {
        response: Response.json(
          { ok: false, error: "Não autenticado.", code: "UNAUTHENTICATED" },
          { status: 401 },
        ),
      };
    }
    return { user: h.user };
  },
  json: (data: unknown, init?: ResponseInit) => Response.json(data, init),
  apiError: (
    message: string,
    status = 400,
    code?: string,
    extra?: Record<string, unknown>,
    headers?: Record<string, string>,
  ) =>
    Response.json(
      { ok: false, error: message, code, ...(extra ?? {}) },
      { status, ...(headers ? { headers } : {}) },
    ),
  rateLimitError: (
    result: { retryAfterSeconds: number; limit: number },
    message: string,
    code = "RATE_LIMITED",
    extra?: Record<string, unknown>,
  ) =>
    Response.json(
      {
        ok: false,
        error: message,
        code,
        retryAfter: Math.max(1, result.retryAfterSeconds),
        minutesRemaining: Math.max(1, Math.ceil(result.retryAfterSeconds / 60)),
        ...(extra ?? {}),
      },
      {
        status: 429,
        headers: {
          "Retry-After": String(Math.max(1, result.retryAfterSeconds)),
          "X-RateLimit-Limit": String(result.limit),
          "X-RateLimit-Remaining": "0",
        },
      },
    ),
  readJson: async (request: Request) => {
    try {
      return await request.json();
    } catch {
      return null;
    }
  },
  readJsonLimited: async (request: Request, maxBytes = 1_000_000) => {
    const declared = Number(request.headers.get("content-length") ?? 0);
    if (Number.isFinite(declared) && declared > maxBytes) {
      return {
        ok: false as const,
        status: 413 as const,
        code: "PAYLOAD_TOO_LARGE" as const,
        message: "Payload excede o limite permitido.",
      };
    }
    try {
      const text = await request.text();
      if (new TextEncoder().encode(text).length > maxBytes) {
        return {
          ok: false as const,
          status: 413 as const,
          code: "PAYLOAD_TOO_LARGE" as const,
          message: "Payload excede o limite permitido.",
        };
      }
      return { ok: true as const, data: JSON.parse(text) };
    } catch {
      return {
        ok: false as const,
        status: 400 as const,
        code: "INVALID_BODY" as const,
        message: "Corpo da requisição inválido.",
      };
    }
  },
  getClientIp: (request: Request) =>
    request.headers.get("x-forwarded-for")?.split(",")[0]?.trim() ?? "unknown",
  clientIpHash: (request: Request) =>
    `ip-${request.headers.get("x-forwarded-for")?.split(",")[0]?.trim() ?? "unknown"}`,
}));

vi.mock("@/lib/revalidate", () => ({
  revalidateFinancialPaths: h.revalidate,
}));

import { POST as loginRoute } from "@/app/api/auth/login/route";
import { POST as registerRoute } from "@/app/api/auth/register/route";
import { POST as resetPasswordRoute } from "@/app/api/auth/reset-password/route";
import { GET as securityEventsRoute } from "@/app/api/account/security-events/route";
import { GET as accountExportRoute } from "@/app/api/account/route";
import {
  DELETE as deleteMerchantRuleRoute,
  POST as merchantRuleRoute,
} from "@/app/api/merchant-rules/route";
import { POST as smartParseRoute } from "@/app/api/import/smart-parse/route";
import { POST as reconcileRoute } from "@/app/api/transactions/reconcile/route";
import { POST as importRoute } from "@/app/api/import/route";
import { hashPassword } from "@/lib/auth/password";
import { clearRateLimitMemory, rateLimit } from "@/lib/auth/rate-limit";
import { verifyTurnstileToken } from "@/lib/auth/turnstile";
import { resetDemoState, getDemoState } from "@/lib/demo-store";
import {
  addAuditLog,
  createUser,
  getLoginPairFailure,
  issueRecoveryCodes,
  markLoginPairFailure,
  resetFinancialData,
} from "@/lib/repository";
import { isLockActive } from "@/lib/auth/login-lock";

const ORIGIN = "http://localhost:3000";

const ENV_KEYS = [
  "VERCEL_ENV",
  "NODE_ENV",
  "ALLOW_LOCAL_DEMO_MODE",
  "E2E_DISABLE_RATE_LIMIT",
  "UPSTASH_REDIS_REST_URL",
  "UPSTASH_REDIS_REST_TOKEN",
  "NEXT_PUBLIC_TURNSTILE_SITE_KEY",
  "TURNSTILE_SECRET_KEY",
  "APP_URL",
  "NEXT_PUBLIC_APP_URL",
] as const;
const savedEnv: Record<string, string | undefined> = {};
for (const key of ENV_KEYS) savedEnv[key] = process.env[key];

function restoreEnv() {
  const envMap = process.env as Record<string, string | undefined>;
  for (const key of ENV_KEYS) {
    if (savedEnv[key] === undefined) delete envMap[key];
    else envMap[key] = savedEnv[key];
  }
}

function jsonRequest(
  path: string,
  method: string,
  body?: unknown,
  options?: { ip?: string; origin?: string | null },
) {
  const headers: Record<string, string> = {
    "content-type": "application/json",
    "x-forwarded-for": options?.ip ?? "203.0.113.10",
  };
  const origin = options?.origin === undefined ? ORIGIN : options.origin;
  if (origin) headers.origin = origin;
  return new Request(`${ORIGIN}${path}`, {
    method,
    headers,
    body: body === undefined ? undefined : JSON.stringify(body),
  });
}

beforeEach(() => {
  resetDemoState();
  clearRateLimitMemory();
  h.user = { id: "user-demo" };
  h.revalidate.mockReset();
  h.jar.clear();
  restoreEnv();
  delete process.env.E2E_DISABLE_RATE_LIMIT;
  delete process.env.UPSTASH_REDIS_REST_URL;
  delete process.env.UPSTASH_REDIS_REST_TOKEN;
  delete process.env.VERCEL_ENV;
  delete process.env.NEXT_PUBLIC_TURNSTILE_SITE_KEY;
  delete process.env.TURNSTILE_SECRET_KEY;
});

afterEach(() => {
  restoreEnv();
});

describe("rate limit fail-closed em produção e limite duplo do reset-password", () => {
  it("falha fechado em produção sem Upstash ou com falha do Redis", async () => {
    process.env.VERCEL_ENV = "production";
    const missing = await rateLimit("probe-missing", 5, 60_000);
    expect(missing.success).toBe(false);
    expect(missing.backend).toBe("unavailable");
    expect(missing.retryAfterSeconds).toBeGreaterThan(0);

    process.env.UPSTASH_REDIS_REST_URL = "https://upstash.example.com";
    process.env.UPSTASH_REDIS_REST_TOKEN = "token";
    const fetchSpy = vi
      .spyOn(globalThis, "fetch")
      .mockRejectedValueOnce(new Error("network down"));
    try {
      const failed = await rateLimit("probe-fail", 5, 60_000);
      expect(failed.success).toBe(false);
      expect(failed.backend).toBe("unavailable");
    } finally {
      fetchSpy.mockRestore();
    }
  });

  it("reset-password bloqueia 5 falhas por e-mail mesmo com IPs rotativos com 429 e Retry-After", async () => {
    const user = await createUser({
      firstName: "Reset",
      email: "reset-duplo@example.com",
      passwordHash: await hashPassword("SenhaAtual@123"),
    });
    const codes = await issueRecoveryCodes(user.id, 10);
    expect(codes).toHaveLength(10);

    for (let attempt = 1; attempt <= 5; attempt += 1) {
      const response = await resetPasswordRoute(
        jsonRequest(
          "/api/auth/reset-password",
          "POST",
          {
            method: "recovery_code",
            email: user.email,
            code: "AAAAA-BBBBB",
            password: "NovaSenha@456",
          },
          { ip: `198.51.100.${attempt}` },
        ),
      );
      expect(response.status, `attempt ${attempt}`).toBe(400);
      expect(((await response.json()) as { code?: string }).code).toBe("INVALID_RECOVERY_PROOF");
    }

    const blocked = await resetPasswordRoute(
      jsonRequest(
        "/api/auth/reset-password",
        "POST",
        {
          method: "recovery_code",
          email: user.email,
          code: "AAAAA-BBBBB",
          password: "NovaSenha@456",
        },
        { ip: "198.51.100.6" },
      ),
    );
    expect(blocked.status).toBe(429);
    expect(Number(blocked.headers.get("retry-after"))).toBeGreaterThanOrEqual(1);
    expect(((await blocked.json()) as { code?: string }).code).toBe("RATE_LIMITED");

    // Sucesso zera o contador de falhas por e-mail.
    const fresh = await createUser({
      firstName: "Reset2",
      email: "reset-limpa@example.com",
      passwordHash: await hashPassword("SenhaAtual@123"),
    });
    const freshCodes = await issueRecoveryCodes(fresh.id, 10);
    for (let attempt = 1; attempt <= 4; attempt += 1) {
      const fail = await resetPasswordRoute(
        jsonRequest(
          "/api/auth/reset-password",
          "POST",
          {
            method: "recovery_code",
            email: fresh.email,
            code: "AAAAA-BBBBB",
            password: "NovaSenha@456",
          },
          { ip: `192.0.2.${attempt}` },
        ),
      );
      expect(fail.status).toBe(400);
    }
    const success = await resetPasswordRoute(
      jsonRequest(
        "/api/auth/reset-password",
        "POST",
        {
          method: "recovery_code",
          email: fresh.email,
          code: freshCodes[0],
          password: "NovaSenha@456",
        },
        { ip: "192.0.2.5" },
      ),
    );
    expect(success.status).toBe(200);

    const afterSuccess = await resetPasswordRoute(
      jsonRequest(
        "/api/auth/reset-password",
        "POST",
        {
          method: "recovery_code",
          email: fresh.email,
          code: "AAAAA-BBBBB",
          password: "OutraSenha@789",
        },
        { ip: "192.0.2.6" },
      ),
    );
    expect(afterSuccess.status).toBe(400);
    expect(((await afterSuccess.json()) as { code?: string }).code).toBe("INVALID_RECOVERY_PROOF");
  });
});

describe("rate limits de register, smart-parse, reconcile e limites de import", () => {
  it("register: 5 tentativas por IP e 6ª retorna 429 RATE_LIMITED com Retry-After", async () => {
    for (let attempt = 1; attempt <= 5; attempt += 1) {
      const response = await registerRoute(
        jsonRequest("/api/auth/register", "POST", {}, { ip: "203.0.113.55" }),
      );
      expect(response.status).toBe(422);
    }
    const limited = await registerRoute(
      jsonRequest("/api/auth/register", "POST", {}, { ip: "203.0.113.55" }),
    );
    expect(limited.status).toBe(429);
    expect(Number(limited.headers.get("retry-after"))).toBeGreaterThan(0);
    expect(((await limited.json()) as { code?: string }).code).toBe("RATE_LIMITED");
  });

  it("smart-parse: limite 20/15min por usuário com Retry-After e payload >32KB retorna 413", async () => {
    const tooBig = await smartParseRoute(
      jsonRequest("/api/import/smart-parse", "POST", {
        text: "A".repeat(32_769),
      }),
    );
    expect(tooBig.status).toBe(413);
    expect(((await tooBig.json()) as { code?: string }).code).toBe("PAYLOAD_TOO_LARGE");

    clearRateLimitMemory();
    for (let attempt = 1; attempt <= 20; attempt += 1) {
      const response = await smartParseRoute(
        jsonRequest("/api/import/smart-parse", "POST", {}),
      );
      expect(response.status).toBe(422);
    }
    const limited = await smartParseRoute(
      jsonRequest("/api/import/smart-parse", "POST", {}),
    );
    expect(limited.status).toBe(429);
    expect(Number(limited.headers.get("retry-after"))).toBeGreaterThan(0);
    expect(((await limited.json()) as { code?: string }).code).toBe("RATE_LIMITED");
  });

  it("reconcile: 10/15min por usuário com Retry-After", async () => {
    const state = await getDemoState();
    await resetFinancialData(state.users[0]!.id);
    for (let attempt = 1; attempt <= 10; attempt += 1) {
      const response = await reconcileRoute(
        jsonRequest("/api/transactions/reconcile", "POST", {}),
      );
      expect(response.status).toBe(200);
    }
    const limited = await reconcileRoute(
      jsonRequest("/api/transactions/reconcile", "POST", {}),
    );
    expect(limited.status).toBe(429);
    expect(Number(limited.headers.get("retry-after"))).toBeGreaterThan(0);
    expect(((await limited.json()) as { code?: string }).code).toBe("RATE_LIMITED");
  });

  it("POST /api/import: >2MB retorna 413 e >5000 linhas retorna 400 PAYLOAD_TOO_LARGE", async () => {
    const huge = await importRoute(
      new Request(`${ORIGIN}/api/import`, {
        method: "POST",
        headers: { origin: ORIGIN, "content-type": "application/json" },
        body: JSON.stringify({
          source: "CSV",
          pad: "x".repeat(2 * 1024 * 1024 + 100),
        }),
      }),
    );
    expect(huge.status).toBe(413);
    expect(((await huge.json()) as { code?: string }).code).toBe("PAYLOAD_TOO_LARGE");

    const row = { date: "2026-01-01", description: "Teste", amount: 1 };
    const manyRows = await importRoute(
      jsonRequest("/api/import", "POST", {
        source: "CSV",
        rows: Array.from({ length: 5001 }, () => row),
      }),
    );
    expect(manyRows.status).toBe(400);
    expect(((await manyRows.json()) as { code?: string }).code).toBe("PAYLOAD_TOO_LARGE");
  });
});

describe("lockout por (email, ipHash) e Turnstile", () => {
  it("5 falhas do IP A bloqueiam só o par; IP B autentica; sucesso limpa as falhas", async () => {
    const user = await createUser({
      firstName: "Lock",
      email: "lock-pair@example.com",
      passwordHash: await hashPassword("Correta@12345"),
    });
    const attempt = (ip: string, password: string) =>
      loginRoute(
        jsonRequest(
          "/api/auth/login",
          "POST",
          { email: user.email, password },
          { ip },
        ),
      );

    for (let failure = 1; failure <= 4; failure += 1) {
      const response = await attempt("10.0.0.1", "Errada@12345");
      expect(response.status).toBe(401);
      const body = (await response.json()) as { code?: string; attemptsRemaining?: number };
      expect(body.code).toBe("INVALID_CREDENTIALS");
      expect(body.attemptsRemaining).toBe(5 - failure);
    }

    const fifth = await attempt("10.0.0.1", "Errada@12345");
    expect(fifth.status).toBe(429);
    expect(Number(fifth.headers.get("retry-after"))).toBeGreaterThan(0);
    const fifthBody = (await fifth.json()) as {
      code?: string;
      minutesRemaining?: number;
    };
    expect(fifthBody.code).toBe("ACCOUNT_LOCKED");
    expect(fifthBody.minutesRemaining).toBe(15);

    // Par bloqueado continua bloqueado mesmo com senha correta (sem estender janela).
    const locked = await attempt("10.0.0.1", "Correta@12345");
    expect(locked.status).toBe(429);
    expect(((await locked.json()) as { code?: string }).code).toBe("ACCOUNT_LOCKED");

    // Dono legítimo vindo de outro IP autentica normalmente.
    const owner = await attempt("10.0.0.2", "Correta@12345");
    expect(owner.status).toBe(200);
    expect(((await owner.json()) as { ok?: boolean }).ok).toBe(true);
    expect(h.jar.get("cf_session")?.value).toBeTruthy();

    // Sucesso limpa os pares do e-mail.
    expect(await getLoginPairFailure(user.email, "ip-10.0.0.1")).toBeNull();

    const state = await getDemoState();
    expect(
      state.auditLogs.some(
        (log) => log.userId === user.id && log.action === "auth.login_failed",
      ),
    ).toBe(true);
    expect(
      state.auditLogs.some(
        (log) => log.userId === user.id && log.action === "auth.login_success",
      ),
    ).toBe(true);
  });

  it("expira automaticamente após 15 minutos e reinicia contador", async () => {
    vi.useFakeTimers();
    try {
      vi.setSystemTime(new Date("2026-01-01T12:00:00.000Z"));
      const email = "expira@example.com";
      for (let failure = 1; failure <= 5; failure += 1) {
        await markLoginPairFailure(email, "hash-a");
      }
      const locked = await getLoginPairFailure(email, "hash-a");
      expect(locked?.attempts).toBe(5);
      expect(isLockActive(locked?.lockedUntil ? new Date(locked.lockedUntil) : null)).toBe(true);

      vi.setSystemTime(new Date("2026-01-01T12:15:00.001Z"));
      expect(
        isLockActive(locked?.lockedUntil ? new Date(locked.lockedUntil) : null),
      ).toBe(false);
      const afterExpiry = await markLoginPairFailure(email, "hash-a");
      expect(afterExpiry.attempts).toBe(1);
      expect(afterExpiry.lockedUntil).toBeNull();
    } finally {
      vi.useRealTimers();
    }
  });

  it("Turnstile: valida quando habilitado, rejeita ausente/inválido e ignora quando desabilitado", async () => {
    const disabled = await verifyTurnstileToken("", {});
    expect(disabled).toEqual({ ok: true, skipped: true });

    const env = {
      NEXT_PUBLIC_TURNSTILE_SITE_KEY: "site-key",
      TURNSTILE_SECRET_KEY: "secret-key",
    };
    const missing = await verifyTurnstileToken("", { env });
    expect(missing.ok).toBe(false);

    const successFetch = vi.fn(async () =>
      new Response(JSON.stringify({ success: true }), {
        status: 200,
        headers: { "content-type": "application/json" },
      }),
    );
    const valid = await verifyTurnstileToken("valid-token", { env, fetchImpl: successFetch });
    expect(valid.ok).toBe(true);
    expect(successFetch).toHaveBeenCalledWith(
      "https://challenges.cloudflare.com/turnstile/v0/siteverify",
      expect.objectContaining({ method: "POST" }),
    );

    const failFetch = vi.fn(async () =>
      new Response(JSON.stringify({ success: false }), {
        status: 200,
        headers: { "content-type": "application/json" },
      }),
    );
    const invalid = await verifyTurnstileToken("bad-token", { env, fetchImpl: failFetch });
    expect(invalid.ok).toBe(false);

    // Rota de login com Turnstile habilitado exige token após 2 falhas do par.
    process.env.NEXT_PUBLIC_TURNSTILE_SITE_KEY = "site-key";
    process.env.TURNSTILE_SECRET_KEY = "secret-key";
    const email = "captcha-login@example.com";
    await markLoginPairFailure(email, "ip-203.0.113.10");
    await markLoginPairFailure(email, "ip-203.0.113.10");
    const loginBlocked = await loginRoute(
      jsonRequest(
        "/api/auth/login",
        "POST",
        { email, password: "Qualquer@12345" },
        { ip: "203.0.113.10" },
      ),
    );
    expect(loginBlocked.status).toBe(403);
    expect(((await loginBlocked.json()) as { code?: string }).code).toBe("CAPTCHA_FAILED");

    // Rota de cadastro com Turnstile habilitado rejeita token ausente.
    const registerBlocked = await registerRoute(
      jsonRequest(
        "/api/auth/register",
        "POST",
        {
          firstName: "Turnstile",
          email: "turnstile-reg@example.com",
          password: "SenhaForte@123",
          acceptedTerms: true,
        },
        { ip: "203.0.113.77" },
      ),
    );
    expect(registerBlocked.status).toBe(403);
    expect(((await registerBlocked.json()) as { code?: string }).code).toBe("CAPTCHA_FAILED");
  });
});

describe("segurança de eventos, auditoria e exportação", () => {
  it("GET /api/account/security-events exige auth, isola por userId, ordena desc e não vaza IP/PII", async () => {
    h.user = null;
    const unauth = await securityEventsRoute(
      jsonRequest("/api/account/security-events", "GET"),
    );
    expect(unauth.status).toBe(401);

    resetDemoState();
    const userA = "user-audit-a";
    const userB = "user-audit-b";
    await addAuditLog({
      userId: userA,
      action: "auth.login_success",
      ipHash: "hash-old",
      metadata: { secret: "não vazar" },
    });
    await new Promise((resolve) => setTimeout(resolve, 5));
    await addAuditLog({
      userId: userA,
      action: "auth.login_failed",
      ipHash: "hash-current",
      metadata: { attempts: 3, email: "pii@example.com" },
    });
    await new Promise((resolve) => setTimeout(resolve, 5));
    await addAuditLog({
      userId: userA,
      action: "privacy.account_exported",
      ipHash: "hash-other",
      metadata: { formatVersion: 3 },
    });
    await addAuditLog({
      userId: userB,
      action: "auth.login_success",
      ipHash: "hash-a",
    });

    h.user = { id: userA };
    const response = await securityEventsRoute(
      jsonRequest("/api/account/security-events", "GET", undefined, {
        ip: "203.0.113.10",
      }),
    );
    expect(response.status).toBe(200);
    const body = (await response.json()) as {
      events: Array<Record<string, unknown>>;
    };
    expect(body.events.map((event) => event.action)).toEqual([
      "privacy.account_exported",
      "auth.login_failed",
      "auth.login_success",
    ]);
    expect(body.events[0]).toMatchObject({
      action: "privacy.account_exported",
      success: true,
      status: "success",
      fromDifferentIp: true,
    });
    expect(body.events[1]).toMatchObject({
      action: "auth.login_failed",
      success: false,
      status: "failure",
      fromDifferentIp: true,
    });
    expect(body.events[2]).toMatchObject({
      action: "auth.login_success",
      fromDifferentIp: true,
    });
    for (const event of body.events) {
      expect(Object.keys(event).sort()).toEqual([
        "action",
        "createdAt",
        "fromDifferentIp",
        "status",
        "success",
      ]);
    }
    const serialized = JSON.stringify(body);
    expect(serialized).not.toContain("hash-");
    expect(serialized).not.toContain("pii@example.com");
    expect(serialized).not.toContain("não vazar");
    expect(serialized).not.toContain(userA);

    // IDOR: usuário B só vê seus próprios eventos.
    h.user = { id: userB };
    const responseB = await securityEventsRoute(
      jsonRequest("/api/account/security-events", "GET"),
    );
    const bodyB = (await responseB.json()) as {
      events: Array<{ action: string }>;
    };
    expect(bodyB.events.map((event) => event.action)).toEqual(["auth.login_success"]);
  });

  it("registra privacy.account_exported, merchant_rule.create/update/delete sem PII", async () => {
    const state = await getDemoState();
    const userId = state.users[0]!.id;
    h.user = { id: userId };

    const exported = await accountExportRoute(
      jsonRequest("/api/account", "GET", undefined, { ip: "203.0.113.30" }),
    );
    expect(exported.status).toBe(200);
    expect(state.auditLogs.some((log) => log.action === "privacy.account_exported")).toBe(true);

    const create = await merchantRuleRoute(
      jsonRequest("/api/merchant-rules", "POST", {
        merchantKey: "padaria audit",
        categorySlug: "alimentacao",
        reimbursable: false,
      }),
    );
    expect(create.status).toBe(200);
    const update = await merchantRuleRoute(
      jsonRequest("/api/merchant-rules", "POST", {
        merchantKey: "padaria audit",
        categorySlug: "alimentacao",
        reimbursable: true,
      }),
    );
    expect(update.status).toBe(200);
    const remove = await deleteMerchantRuleRoute(
      jsonRequest("/api/merchant-rules", "DELETE", { merchantKey: "padaria audit" }),
    );
    expect(remove.status).toBe(200);
    expect(((await remove.json()) as { deleted?: boolean }).deleted).toBe(true);

    const actions = state.auditLogs.map((log) => log.action);
    expect(actions).toContain("merchant_rule.create");
    expect(actions).toContain("merchant_rule.update");
    expect(actions).toContain("merchant_rule.delete");
    for (const action of [
      "privacy.account_exported",
      "merchant_rule.create",
      "merchant_rule.update",
      "merchant_rule.delete",
    ]) {
      const log = state.auditLogs.find((item) => item.action === action);
      expect(log?.ipHash).toBeTruthy();
      expect(JSON.stringify(log?.metadata ?? {})).not.toContain("padaria audit");
    }
  });
});
