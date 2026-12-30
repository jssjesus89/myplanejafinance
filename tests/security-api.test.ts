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
  AUTH_SERVICE_UNAVAILABLE_MESSAGE:
    "Serviço de autenticação temporariamente indisponível. Tente novamente em instantes.",
  SERVICE_UNAVAILABLE_MESSAGE: "Serviço temporariamente indisponível. Tente novamente em instantes.",
  rateLimitError: (
    result: { retryAfterSeconds: number; limit: number; backend?: string },
    message: string,
    code = "RATE_LIMITED",
    extra?: Record<string, unknown>,
    options?: { unavailableMessage?: string },
  ) => {
    if (result.backend === "unavailable") {
      const retryAfterSeconds = Math.max(1, Math.ceil(result.retryAfterSeconds || 30));
      return Response.json(
        {
          ok: false,
          error: options?.unavailableMessage ?? "Serviço temporariamente indisponível. Tente novamente em instantes.",
          code: "SERVICE_UNAVAILABLE",
          retryAfterSeconds,
          retryAfter: retryAfterSeconds,
          unavailable: true,
        },
        {
          status: 503,
          headers: {
            "Retry-After": String(retryAfterSeconds),
            "X-RateLimit-Limit": String(result.limit),
            "X-RateLimit-Backend": "unavailable",
          },
        },
      );
    }
    const retryAfter = Math.max(1, Math.ceil(result.retryAfterSeconds));
    return Response.json(
      {
        ok: false,
        error: message,
        code,
        retryAfter,
        retryAfterSeconds: retryAfter,
        minutesRemaining: Math.max(1, Math.ceil(retryAfter / 60)),
        ...(extra ?? {}),
      },
      {
        status: 429,
        headers: {
          "Retry-After": String(retryAfter),
          "X-RateLimit-Limit": String(result.limit),
          "X-RateLimit-Remaining": "0",
        },
      },
    );
  },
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
  clientRateLimitIdentity: (request: Request) =>
    `ip-${request.headers.get("x-forwarded-for")?.split(",")[0]?.trim() ?? "unknown"}`,
}));

vi.mock("@/lib/revalidate", () => ({
  revalidateFinancialPaths: h.revalidate,
}));

import { POST as loginRoute } from "@/app/api/auth/login/route";
import { POST as registerRoute } from "@/app/api/auth/register/route";
import { POST as resetPasswordRoute } from "@/app/api/auth/reset-password/route";
import { GET as securityEventsRoute } from "@/app/api/account/security-events/route";
import { POST as accountExportRoute } from "@/app/api/account/export/route";
import {
  DELETE as deleteMerchantRuleRoute,
  POST as merchantRuleRoute,
} from "@/app/api/merchant-rules/route";
import { POST as twoFactorRoute } from "@/app/api/auth/2fa/route";
import { POST as smartParseRoute } from "@/app/api/import/smart-parse/route";
import { POST as reconcileRoute } from "@/app/api/transactions/reconcile/route";
import { POST as importRoute } from "@/app/api/import/route";
import { hashPassword } from "@/lib/auth/password";
import { hashLoginEmail } from "@/lib/auth/login-lock-hash";
import { generateTotp } from "@/lib/auth/totp";
import { encryptSensitive } from "@/lib/crypto";
import { clearRateLimitMemory, rateLimit } from "@/lib/auth/rate-limit";
import { verifyTurnstileToken } from "@/lib/auth/turnstile";
import { resetDemoState, getDemoState } from "@/lib/demo-store";
import {
  addAuditLog,
  createUser,
  findUserById,
  getLoginPairFailure,
  issueRecoveryCodes,
  markLoginPairFailure,
  resetFinancialData,
  setTwoFactor,
} from "@/lib/repository";
import {
  LOGIN_HARD_CAP_MS,
  LOGIN_LOCK_MS,
  LOGIN_WINDOW_MS,
  isLockActive,
} from "@/lib/auth/login-lock";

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

    const denied = await accountExportRoute(
      jsonRequest(
        "/api/account/export",
        "POST",
        { password: "SenhaErrada@123" },
        { ip: "203.0.113.30" },
      ),
    );
    expect(denied.status).toBe(401);
    expect(state.auditLogs.some((log) => log.action === "privacy.account_export_denied")).toBe(true);

    const exported = await accountExportRoute(
      jsonRequest(
        "/api/account/export",
        "POST",
        { password: "Demo@12345" },
        { ip: "203.0.113.30" },
      ),
    );
    expect(exported.status).toBe(200);
    expect(exported.headers.get("content-disposition")).toContain("attachment");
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

  it("exportação LGPD aplica rate limit de 5 tentativas/15 min por usuário", async () => {
    const state = await getDemoState();
    h.user = { id: state.users[0]!.id };
    for (let attempt = 0; attempt < 5; attempt += 1) {
      const response = await accountExportRoute(
        jsonRequest("/api/account/export", "POST", {}, { ip: "203.0.113.31" }),
      );
      expect(response.status).toBe(422);
    }
    const limited = await accountExportRoute(
      jsonRequest(
        "/api/account/export",
        "POST",
        { password: "Demo@12345" },
        { ip: "203.0.113.31" },
      ),
    );
    expect(limited.status).toBe(429);
    expect(((await limited.json()) as { code?: string }).code).toBe("RATE_LIMITED");
  });
});

describe("regressão de bloqueio de login, falha de Redis e hard cap", () => {
  it("1 falha não bloqueia; bloqueia no limite; não estende durante o bloqueio; desbloqueia ao expirar e zera contador", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    try {
      const start = new Date("2026-02-01T12:00:00.000Z");
      vi.setSystemTime(start);
      const user = await createUser({
        firstName: "Regressao",
        email: "regressao-login@example.com",
        passwordHash: await hashPassword("Correta@12345"),
      });
      const attempt = (password: string) =>
        loginRoute(
          jsonRequest(
            "/api/auth/login",
            "POST",
            { email: user.email, password },
            { ip: "203.0.113.50" },
          ),
        );

      // 1ª falha: NÃO bloqueia.
      const first = await attempt("Errada@12345");
      expect(first.status).toBe(401);
      const firstBody = (await first.json()) as { code?: string; attemptsRemaining?: number };
      expect(firstBody.code).toBe("INVALID_CREDENTIALS");
      expect(firstBody.attemptsRemaining).toBe(4);

      for (let failure = 2; failure <= 4; failure += 1) {
        const response = await attempt("Errada@12345");
        expect(response.status).toBe(401);
        const body = (await response.json()) as { attemptsRemaining?: number };
        expect(body.attemptsRemaining).toBe(5 - failure);
      }

      // 5ª falha: bloqueia por 15 min (900s), com mensagem dinâmica em minutos.
      const fifth = await attempt("Errada@12345");
      expect(fifth.status).toBe(429);
      expect(fifth.headers.get("retry-after")).toBe("900");
      const fifthBody = (await fifth.json()) as {
        code?: string;
        retryAfterSeconds?: number;
        minutesRemaining?: number;
        error?: string;
        lockedUntil?: string;
      };
      expect(fifthBody.code).toBe("ACCOUNT_LOCKED");
      expect(fifthBody.retryAfterSeconds).toBe(900);
      expect(fifthBody.minutesRemaining).toBe(15);
      expect(fifthBody.error).toContain("15 minuto(s)");
      const originalLockedUntil = fifthBody.lockedUntil!;
      expect(originalLockedUntil).toBe(new Date(start.getTime() + LOGIN_LOCK_MS).toISOString());

      // 1 minuto depois: retry durante o bloqueio continua 429, com tempo real, sem estender o prazo.
      vi.setSystemTime(new Date(start.getTime() + 60_000));
      const during = await attempt("Correta@12345");
      expect(during.status).toBe(429);
      const duringBody = (await during.json()) as {
        retryAfterSeconds?: number;
        lockedUntil?: string;
      };
      expect(duringBody.retryAfterSeconds).toBe(840);
      expect(duringBody.lockedUntil).toBe(originalLockedUntil);
      const storedDuring = await getLoginPairFailure(user.email, "ip-203.0.113.50");
      expect(storedDuring?.attempts).toBe(5);
      expect(storedDuring?.lockedUntil).toBe(originalLockedUntil);

      // 1 segundo antes de expirar: 429 com 1s reais ("1 segundo(s)", nunca "1 minuto").
      vi.setSystemTime(new Date(start.getTime() + LOGIN_LOCK_MS - 1000));
      const almost = await attempt("Errada@12345");
      expect(almost.status).toBe(429);
      expect(almost.headers.get("retry-after")).toBe("1");
      const almostBody = (await almost.json()) as { retryAfterSeconds?: number; error?: string };
      expect(almostBody.retryAfterSeconds).toBe(1);
      expect(almostBody.error).toContain("1 segundo(s)");
      expect(almostBody.error).not.toContain("minuto");

      // 1 segundo após expirar: desbloqueia automaticamente e zera o contador (nova falha = tentativa 1).
      vi.setSystemTime(new Date(start.getTime() + LOGIN_LOCK_MS + 1000));
      const after = await attempt("Errada@12345");
      expect(after.status).toBe(401);
      const afterBody = (await after.json()) as { code?: string; attemptsRemaining?: number };
      expect(afterBody.code).toBe("INVALID_CREDENTIALS");
      expect(afterBody.attemptsRemaining).toBe(4);

      // Sucesso limpa as falhas do par e autentica.
      const success = await attempt("Correta@12345");
      expect(success.status).toBe(200);
      expect(((await success.json()) as { ok?: boolean }).ok).toBe(true);
      expect(await getLoginPairFailure(user.email, "ip-203.0.113.50")).toBeNull();
      expect(h.jar.get("cf_session")?.value).toBeTruthy();
    } finally {
      vi.useRealTimers();
    }
  });

  it("falha isolada antiga + nova falha após a janela expirada não soma nem bloqueia", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    try {
      const start = new Date("2026-02-02T12:00:00.000Z");
      vi.setSystemTime(start);
      const email = "janela-expirada@example.com";
      let state = await markLoginPairFailure(email, "hash-janela");
      expect(state.attempts).toBe(1);
      expect(state.lockedUntil).toBeNull();

      vi.setSystemTime(new Date(start.getTime() + LOGIN_WINDOW_MS + 1));
      state = await markLoginPairFailure(email, "hash-janela");
      expect(state.attempts).toBe(1);
      expect(state.lockedUntil).toBeNull();

      for (let round = 0; round < 4; round += 1) {
        vi.setSystemTime(new Date(Date.now() + LOGIN_WINDOW_MS + 1000));
        state = await markLoginPairFailure(email, "hash-janela");
        expect(state.attempts).toBe(1);
        expect(state.lockedUntil).toBeNull();
      }
    } finally {
      vi.useRealTimers();
    }
  });

  it("falha do backend Upstash Redis retorna 503 SERVICE_UNAVAILABLE (não 429) e loga sem vazar e-mail/IP/token", async () => {
    process.env.VERCEL_ENV = "production";
    process.env.UPSTASH_REDIS_REST_URL = "https://upstash.example.com";
    process.env.UPSTASH_REDIS_REST_TOKEN = "token-super-secreto";
    const fetchSpy = vi
      .spyOn(globalThis, "fetch")
      .mockRejectedValue(new Error("network down"));
    const warnSpy = vi.spyOn(console, "warn").mockImplementation(() => {});
    const errorSpy = vi.spyOn(console, "error").mockImplementation(() => {});
    try {
      const response = await loginRoute(
        jsonRequest(
          "/api/auth/login",
          "POST",
          { email: "pessoa-503@example.com", password: "Errada@12345" },
          { ip: "203.0.113.77" },
        ),
      );
      expect(response.status).toBe(503);
      expect(response.headers.get("retry-after")).toBe("30");
      expect(response.headers.get("x-ratelimit-backend")).toBe("unavailable");
      const body = (await response.json()) as {
        code?: string;
        error?: string;
        retryAfterSeconds?: number;
        unavailable?: boolean;
      };
      expect(body.code).toBe("SERVICE_UNAVAILABLE");
      expect(body.error).toBe(
        "Serviço de autenticação temporariamente indisponível. Tente novamente em instantes.",
      );
      expect(body.retryAfterSeconds).toBe(30);
      expect(body.unavailable).toBe(true);
      expect(body.error).not.toMatch(/Muitas tentativas|senha|bloque/i);

      const logged = [...warnSpy.mock.calls, ...errorSpy.mock.calls]
        .map((args) => args.join(" "))
        .join("\n");
      expect(logged).toContain("auth.limiter_backend_error");
      expect(logged).toContain("rate_limit_redis_failed");
      expect(logged).not.toContain("pessoa-503@example.com");
      expect(logged).not.toContain("203.0.113.77");
      expect(logged).not.toContain("token-super-secreto");
    } finally {
      fetchSpy.mockRestore();
      warnSpy.mockRestore();
      errorSpy.mockRestore();
    }
  });

  it("rateLimit usa EVAL atômico no endpoint raiz do Upstash e auto-cura chave com TTL=-1", async () => {
    process.env.VERCEL_ENV = "production";
    process.env.UPSTASH_REDIS_REST_URL = "https://upstash.example.com";
    process.env.UPSTASH_REDIS_REST_TOKEN = "token-super-secreto";
    const fetchSpy = vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(
      new Response(JSON.stringify({ result: [1, 59_999, 0] }), {
        status: 200,
        headers: { "content-type": "application/json" },
      }),
    );
    const warnSpy = vi.spyOn(console, "warn").mockImplementation(() => {});
    try {
      const ok = await rateLimit("login-ip:abc123", 5, 60_000);
      expect(ok).toMatchObject({ success: true, backend: "redis", remaining: 4 });
      expect(fetchSpy).toHaveBeenCalledTimes(1);
      const [url, init] = fetchSpy.mock.calls[0]!;
      // Corrige o bug de produção: endpoint raiz com comando EVAL (não `/eval`).
      expect(String(url)).toBe("https://upstash.example.com");
      expect((init as RequestInit).method).toBe("POST");
      const sent = JSON.parse(String((init as RequestInit).body)) as [
        string,
        string,
        string,
        string,
        string,
      ];
      expect(sent[0]).toBe("EVAL");
      expect(sent[2]).toBe("1");
      expect(sent[3]).toBe("cf:rl:login-ip:abc123");
      expect(sent[4]).toBe("60000");
      expect(sent[1]).toContain("PEXPIRE");
      expect(sent[1]).toContain("PTTL");
      expect(sent[1]).toContain("ttl == -1");

      // Chave sem expiração (PTTL=-1): script devolve healed=1 e TTL passa a valer.
      fetchSpy.mockResolvedValueOnce(
        new Response(JSON.stringify({ result: [6, 60_000, 1] }), {
          status: 200,
          headers: { "content-type": "application/json" },
        }),
      );
      const healed = await rateLimit("login-email:hash-sensivel", 5, 60_000);
      expect(healed.success).toBe(false);
      expect(healed.backend).toBe("redis");
      expect(healed.retryAfterSeconds).toBe(60);
      const logged = warnSpy.mock.calls.map((args) => args.join(" ")).join("\n");
      expect(logged).toContain('"event":"rate_limit_ttl_healed"');
      expect(logged).toContain('"keyType":"login-email"');
      expect(logged).not.toContain("hash-sensivel");
      expect(logged).not.toContain("token-super-secreto");
    } finally {
      warnSpy.mockRestore();
      fetchSpy.mockRestore();
    }
  });

  it("hard cap: lockedUntil corrompido é limitado/corrigido, logado e nunca exibido como '1 minuto'", async () => {
    const now = Date.now();
    const email = "corrompido@example.com";
    const ip = "203.0.113.88";
    const state = await getDemoState();
    state.loginFailureLocks.push({
      id: "lfl-corrompido",
      emailHash: hashLoginEmail(email),
      ipHash: `ip-${ip}`,
      failedAttempts: 5,
      lockedUntil: new Date(now + 365 * 24 * 60 * 60 * 1000).toISOString(),
      lastFailedAt: new Date(now).toISOString(),
      createdAt: new Date(now).toISOString(),
      updatedAt: new Date(now).toISOString(),
    });
    const warnSpy = vi.spyOn(console, "warn").mockImplementation(() => {});
    try {
      const response = await loginRoute(
        jsonRequest(
          "/api/auth/login",
          "POST",
          { email, password: "Qualquer@12345" },
          { ip },
        ),
      );
      expect(response.status).toBe(429);
      const body = (await response.json()) as {
        code?: string;
        retryAfterSeconds?: number;
        lockedUntil?: string;
        error?: string;
        hardCapApplied?: boolean;
      };
      expect(body.code).toBe("ACCOUNT_LOCKED");
      expect(body.retryAfterSeconds).toBe(LOGIN_HARD_CAP_MS / 1000);
      expect(body.retryAfterSeconds).toBe(900);
      expect(body.hardCapApplied).toBe(true);
      expect(body.lockedUntil).toBeTruthy();
      const lockedMs = new Date(body.lockedUntil!).getTime();
      expect(lockedMs).toBeGreaterThanOrEqual(now + LOGIN_HARD_CAP_MS);
      expect(lockedMs).toBeLessThan(now + LOGIN_HARD_CAP_MS + 5000);
      expect(body.error).toContain("15 minuto(s)");
      expect(body.error).not.toMatch(/1 minuto/);

      const logged = warnSpy.mock.calls.map((args) => args.join(" ")).join("\n");
      expect(logged).toContain("auth.lockout_hard_cap");
      expect(logged).toContain("auth.lockout_active");
      expect(logged).not.toContain(email);
      expect(logged).not.toContain(ip);

      const row = state.loginFailureLocks.find(
        (item) => item.emailHash === hashLoginEmail(email) && item.ipHash === `ip-${ip}`,
      );
      expect(row?.lockedUntil).toBeTruthy();
      const rowMs = new Date(row!.lockedUntil!).getTime();
      expect(rowMs).toBeGreaterThanOrEqual(now + LOGIN_HARD_CAP_MS);
      expect(rowMs).toBeLessThan(now + LOGIN_HARD_CAP_MS + 5000);
    } finally {
      warnSpy.mockRestore();
    }
  });

  it("isola bloqueio por (email, ipHash) e diferencia logs auth.rate_limited / auth.lockout_active sem PII", async () => {
    const userA = await createUser({
      firstName: "Isolamento A",
      email: "isolamento-a@example.com",
      passwordHash: await hashPassword("Correta@12345"),
    });
    const userB = await createUser({
      firstName: "Isolamento B",
      email: "isolamento-b@example.com",
      passwordHash: await hashPassword("Correta@12345"),
    });
    const ip = "203.0.113.92";
    const attempt = (email: string, password: string) =>
      loginRoute(
        jsonRequest("/api/auth/login", "POST", { email, password }, { ip }),
      );

    const warnSpy = vi.spyOn(console, "warn").mockImplementation(() => {});
    try {
      for (let failure = 1; failure <= 5; failure += 1) {
        await attempt(userA.email, "Errada@12345");
      }
      const lockedA = await attempt(userA.email, "Correta@12345");
      expect(lockedA.status).toBe(429);
      expect(((await lockedA.json()) as { code?: string }).code).toBe("ACCOUNT_LOCKED");

      // Mesmo IP, outro e-mail: não herda o bloqueio do par (email, ipHash).
      const wrongB = await attempt(userB.email, "Errada@12345");
      expect(wrongB.status).toBe(401);
      expect(((await wrongB.json()) as { code?: string }).code).toBe("INVALID_CREDENTIALS");

      // Força o rate limit por e-mail (10/15min) do e-mail A: pair lock continua ativo até o limite.
      let lastStatus = 0;
      let lastCode: string | undefined;
      for (let index = 0; index < 6; index += 1) {
        const response = await attempt(userA.email, "Correta@12345");
        lastStatus = response.status;
        lastCode = ((await response.json()) as { code?: string }).code;
      }
      expect(lastStatus).toBe(429);
      expect(lastCode).toBe("RATE_LIMITED");

      const logged = warnSpy.mock.calls.map((args) => args.join(" "));
      expect(logged.some((line) => line.includes('"event":"auth.lockout_active"'))).toBe(true);
      expect(logged.some((line) => line.includes('"event":"auth.rate_limited"'))).toBe(true);
      const joined = logged.join("\n");
      expect(joined).not.toContain(userA.email);
      expect(joined).not.toContain(userB.email);
      expect(joined).not.toContain(ip);
    } finally {
      warnSpy.mockRestore();
    }
  });
});

describe("2FA — não rebaixa 2FA ativo e aplica rate limit na reautenticação", () => {
  it("rejeita start com 2FA ativo sem alterar o estado e limita tentativas por usuário", async () => {
    const state = await getDemoState();
    const userId = state.users[0]!.id;
    await setTwoFactor(userId, true, "segredo-cifrado-existente");

    const first = await twoFactorRoute(
      jsonRequest("/api/auth/2fa", "POST", { action: "start", password: "Demo@12345" }),
    );
    expect(first.status).toBe(409);
    expect(((await first.json()) as { code?: string }).code).toBe("TWO_FACTOR_ALREADY_ENABLED");
    const user = await findUserById(userId);
    expect(user?.twoFactorEnabled).toBe(true);
    expect(user?.twoFactorSecret).toBe("segredo-cifrado-existente");

    // A rota permite 10 tentativas/15min por usuário; a 11ª deve ser 429.
    for (let attempt = 1; attempt < 10; attempt += 1) {
      const response = await twoFactorRoute(
        jsonRequest("/api/auth/2fa", "POST", { action: "start", password: "Demo@12345" }),
      );
      expect(response.status).toBe(409);
    }
    const limited = await twoFactorRoute(
      jsonRequest("/api/auth/2fa", "POST", { action: "start", password: "Demo@12345" }),
    );
    expect(limited.status).toBe(429);
    expect(((await limited.json()) as { code?: string }).code).toBe("RATE_LIMITED");
  });

  it("exige confirmação da senha atual para iniciar e habilitar 2FA", async () => {
    const missing = await twoFactorRoute(
      jsonRequest("/api/auth/2fa", "POST", { action: "start" }),
    );
    expect(missing.status).toBe(400);
    expect(((await missing.json()) as { code?: string }).code).toBe("PASSWORD_REQUIRED");

    const wrong = await twoFactorRoute(
      jsonRequest("/api/auth/2fa", "POST", { action: "start", password: "SenhaErrada@123" }),
    );
    expect(wrong.status).toBe(401);
    expect(((await wrong.json()) as { code?: string }).code).toBe("INVALID_PASSWORD");

    const start = await twoFactorRoute(
      jsonRequest("/api/auth/2fa", "POST", { action: "start", password: "Demo@12345" }),
    );
    expect(start.status).toBe(200);
    const { secret } = (await start.json()) as { secret: string };

    const enableWithoutPassword = await twoFactorRoute(
      jsonRequest("/api/auth/2fa", "POST", {
        action: "enable",
        code: generateTotp(secret),
      }),
    );
    expect(enableWithoutPassword.status).toBe(400);
    expect(((await enableWithoutPassword.json()) as { code?: string }).code).toBe(
      "PASSWORD_REQUIRED",
    );

    const enable = await twoFactorRoute(
      jsonRequest("/api/auth/2fa", "POST", {
        action: "enable",
        code: generateTotp(secret),
        password: "Demo@12345",
      }),
    );
    expect(enable.status).toBe(200);
    expect(((await enable.json()) as { twoFactorEnabled?: boolean }).twoFactorEnabled).toBe(true);
  });

  it("bloqueia replay do mesmo código TOTP no login", async () => {
    const email = "totp-replay@example.com";
    const password = "Replay@12345";
    const secret = "JBSWY3DPEHPK3PXP";
    const user = await createUser({
      firstName: "Replay",
      email,
      passwordHash: await hashPassword(password),
    });
    await setTwoFactor(user.id, true, encryptSensitive(secret));
    const totp = generateTotp(secret);

    const first = await loginRoute(
      jsonRequest("/api/auth/login", "POST", { email, password, totp }),
    );
    expect(first.status).toBe(200);

    const replay = await loginRoute(
      jsonRequest("/api/auth/login", "POST", { email, password, totp }),
    );
    expect(replay.status).toBe(401);
    expect(((await replay.json()) as { code?: string }).code).toBe("TOTP_INVALID");
  });
});
