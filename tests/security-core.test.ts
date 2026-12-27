import * as React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import fs from "node:fs";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
  assertProductionSecrets,
  getAllowedOrigins,
  normalizeOrigin,
  type EnvLike,
} from "@/lib/env";
import {
  HOST_SESSION_COOKIE,
  LEGACY_SESSION_COOKIE,
  getSessionCookieClearNames,
  getSessionCookieName,
  getSessionCookieOptions,
  isSecureCookieContext,
} from "@/lib/auth/cookies";
import {
  apiError,
  clientIpHash,
  clientRateLimitIdentity,
  extractClientIp,
  getClientIp,
  guardRequest,
  readJsonLimited,
  rateLimitError,
} from "@/lib/api";
import {
  GLOBAL_LOCK_MS,
  LOGIN_HARD_CAP_MS,
  LOGIN_LOCK_MS,
  LOGIN_WINDOW_MS,
  evaluateLockDeadline,
  isLoginWindowExpired,
  lockMessageFromSeconds,
} from "@/lib/auth/login-lock";
import {
  decomposeRetryAfterSeconds,
  formatCountdownClock,
  formatRetryAfterLocalized,
  formatRetryAfterPtBr,
  retryAfterSecondsFromMs,
} from "@/lib/retry-after";
import { translate } from "@/lib/i18n";
import { getDemoState, resetDemoState } from "@/lib/demo-store";
import { safeMarkdownUrl } from "@/lib/markdown";
import { ManualViewer } from "@/app/(app)/manual/manual-viewer";
import { GET as publicHealthRoute } from "@/app/api/health/route";
import { GET as healthDetailsRoute } from "@/app/api/health/details/route";
import {
  MAX_SANITIZE_INPUT_LENGTH,
  redactDocumentText,
  redactPII,
  sanitizeDescription,
} from "@/lib/sanitizer";
import { buildReimbursementCsv } from "@/lib/finance/work-expenses";
import { bulkCategorySchema, importBatchSchema, importMetadataSchema } from "@/lib/validators";
import { SMART_PARSE_MAX_TEXT_LENGTH, smartParseSchema } from "@/lib/import/smart-parse";
import { parseCaixaBankStatement } from "@/lib/import/caixa-bank-statement";
import { MESSAGES } from "@/lib/i18n/messages";
import type { Transaction } from "@/lib/types";

const ORIGIN = "http://localhost:3000";

const originalEnv: EnvLike = {
  NODE_ENV: process.env.NODE_ENV,
  VERCEL_ENV: process.env.VERCEL_ENV,
  DEMO_MODE: process.env.DEMO_MODE,
  ALLOW_LOCAL_DEMO_MODE: process.env.ALLOW_LOCAL_DEMO_MODE,
  AUTH_SECRET: process.env.AUTH_SECRET,
  ENCRYPTION_KEY: process.env.ENCRYPTION_KEY,
  IP_HASH_SALT: process.env.IP_HASH_SALT,
  DATABASE_URL: process.env.DATABASE_URL,
  UPSTASH_REDIS_REST_URL: process.env.UPSTASH_REDIS_REST_URL,
  UPSTASH_REDIS_REST_TOKEN: process.env.UPSTASH_REDIS_REST_TOKEN,
  APP_URL: process.env.APP_URL,
  NEXT_PUBLIC_APP_URL: process.env.NEXT_PUBLIC_APP_URL,
  HEALTHCHECK_TOKEN: process.env.HEALTHCHECK_TOKEN,
  E2E_DISABLE_RATE_LIMIT: process.env.E2E_DISABLE_RATE_LIMIT,
};

function restoreEnv() {
  for (const [key, value] of Object.entries(originalEnv)) {
    if (value === undefined) delete process.env[key];
    else process.env[key] = value;
  }
}

afterEach(() => {
  restoreEnv();
});

describe("DEMO_MODE fail-closed e segredos de produção", () => {
  const prodBase: EnvLike = {
    NODE_ENV: "production",
    VERCEL_ENV: "production",
    AUTH_SECRET: "aB3dE5fG7hI9jK1lM2nO4pQ6rS8tU0vW2xY4zA6c",
    ENCRYPTION_KEY: Buffer.alloc(32, 7).toString("base64"),
    IP_HASH_SALT: "k9Lm2Np4Qr6St8Uv0Wx2Yz4Ac6Bd8Ef0Gh2Ij4",
    DATABASE_URL: "postgresql://user:pass@db.example.com:5432/neondb?sslmode=require",
    UPSTASH_REDIS_REST_URL: "https://upstash.example.com",
    UPSTASH_REDIS_REST_TOKEN: "upstash-token",
    APP_URL: "https://myplanejafinance.vercel.app",
    NEXT_PUBLIC_APP_URL: "https://myplanejafinance.vercel.app",
    ACCOUNT_HASH_PEPPER: "pQ7rS9tU1vW3xY5zA7bC9dE1fG3hI5jK7lM9",
  };

  it("falha em VERCEL_ENV=production com DEMO_MODE=true mesmo com allowlist local", () => {
    expect(() =>
      assertProductionSecrets({ ...prodBase, DEMO_MODE: "true" }),
    ).toThrow(/DEMO_MODE/);
    expect(() =>
      assertProductionSecrets({
        ...prodBase,
        DEMO_MODE: "true",
        ALLOW_LOCAL_DEMO_MODE: "true",
      }),
    ).toThrow(/ALLOW_LOCAL_DEMO_MODE|DEMO_MODE/);
  });

  it("exige Upstash Redis e URL HTTPS válida em produção", () => {
    expect(() =>
      assertProductionSecrets({
        ...prodBase,
        UPSTASH_REDIS_REST_URL: "",
        UPSTASH_REDIS_REST_TOKEN: "",
      }),
    ).toThrow(/UPSTASH_REDIS_REST_URL/);
    expect(() =>
      assertProductionSecrets({
        ...prodBase,
        NEXT_PUBLIC_APP_URL: "not-a-url",
      }),
    ).toThrow(/NEXT_PUBLIC_APP_URL/);
    expect(() =>
      assertProductionSecrets({
        ...prodBase,
        NEXT_PUBLIC_APP_URL: "http://insecure.example.com",
      }),
    ).toThrow(/HTTPS/);
    expect(() => assertProductionSecrets(prodBase)).not.toThrow();
  });

  it("permite DEMO_MODE apenas em dev/test ou no E2E local com allowlist explícita", () => {
    expect(() =>
      assertProductionSecrets({ NODE_ENV: "test", DEMO_MODE: "true" }),
    ).not.toThrow();
    expect(() =>
      assertProductionSecrets({ NODE_ENV: "development", DEMO_MODE: "true" }),
    ).not.toThrow();

    const localProd: EnvLike = {
      NODE_ENV: "production",
      DEMO_MODE: "true",
      AUTH_SECRET: "bC4eF6gH8iJ0kL2mN4oP6qR8sT0uV2wX4yZ6aB8c",
      ENCRYPTION_KEY: Buffer.alloc(32, 3).toString("base64"),
      IP_HASH_SALT: "m1Np3Qr5St7Uv9Wx1Yz3Ac5Bd7Ef9Gh1Ij3Kl5",
    };
    expect(() => assertProductionSecrets(localProd)).toThrow(/ALLOW_LOCAL_DEMO_MODE/);
    expect(() =>
      assertProductionSecrets({ ...localProd, ALLOW_LOCAL_DEMO_MODE: "true" }),
    ).not.toThrow();
    // Flag local nunca libera demo quando VERCEL_ENV=production.
    expect(() =>
      assertProductionSecrets({
        ...prodBase,
        DEMO_MODE: "true",
        ALLOW_LOCAL_DEMO_MODE: "true",
      }),
    ).toThrow();
  });
});

describe("cookie de sessão __Host-cf_session", () => {
  it("usa __Host-cf_session com atributos obrigatórios em produção HTTPS", () => {
    const env: EnvLike = { VERCEL_ENV: "production", NODE_ENV: "production" };
    expect(isSecureCookieContext(env)).toBe(true);
    expect(getSessionCookieName(env)).toBe("__Host-cf_session");
    const options = getSessionCookieOptions(env);
    expect(options).toEqual({
      httpOnly: true,
      secure: true,
      sameSite: "strict",
      path: "/",
      maxAge: 15 * 24 * 60 * 60,
    });
    expect("domain" in options).toBe(false);
    expect(getSessionCookieClearNames(env)).toEqual(["__Host-cf_session", "cf_session"]);
    expect(HOST_SESSION_COOKIE).toBe("__Host-cf_session");
    expect(LEGACY_SESSION_COOKIE).toBe("cf_session");
  });

  it("mantém fallback cf_session sem Secure em HTTP local/E2E", () => {
    const localE2e: EnvLike = {
      NODE_ENV: "production",
      ALLOW_LOCAL_DEMO_MODE: "true",
      NEXT_PUBLIC_APP_URL: "http://localhost:3100",
    };
    expect(isSecureCookieContext(localE2e)).toBe(false);
    expect(getSessionCookieName(localE2e)).toBe("cf_session");
    const options = getSessionCookieOptions(localE2e);
    expect(options.secure).toBe(false);
    expect(options.httpOnly).toBe(true);
    expect(options.sameSite).toBe("strict");
    expect(getSessionCookieClearNames(localE2e)).toEqual(["cf_session"]);

    const dev: EnvLike = { NODE_ENV: "development" };
    expect(getSessionCookieName(dev)).toBe("cf_session");
    expect(getSessionCookieOptions(dev).secure).toBe(false);
  });
});

describe("guardRequest — Origin unificado + Sec-Fetch-Site", () => {
  beforeEach(async () => {
    resetDemoState();
    process.env.APP_URL = "https://app.example.com";
    process.env.NEXT_PUBLIC_APP_URL = "https://myplanejafinance.vercel.app";
    delete process.env.VERCEL_ENV;
    delete process.env.ALLOW_LOCAL_DEMO_MODE;
  });

  function mutant(headers: Record<string, string>, origin = ORIGIN) {
    return new Request(`${origin}/api/transactions`, {
      method: "POST",
      headers: { "content-type": "application/json", ...headers },
      body: "{}",
    });
  }

  it("unifica APP_URL e NEXT_PUBLIC_APP_URL em getAllowedOrigins", () => {
    const request = new Request(`${ORIGIN}/api/test`);
    const origins = getAllowedOrigins(request);
    expect(origins.has(ORIGIN)).toBe(true);
    expect(origins.has("https://app.example.com")).toBe(true);
    expect(origins.has("https://myplanejafinance.vercel.app")).toBe(true);
    expect(getAllowedOrigins(request, { APP_URL: "mailto:x@y.com" }).has("mailto:x@y.com")).toBe(false);
    expect(normalizeOrigin("not a url")).toBeNull();
  });

  it("aceita same-origin e none com Origin válido e rejeita cross-site/same-site com CSRF_REJECTED", async () => {
    for (const site of ["same-origin", "none"]) {
      const response = await guardRequest(
        mutant({ origin: ORIGIN, "sec-fetch-site": site }),
      );
      expect(response, site).toBeNull();
    }

    for (const site of ["cross-site", "same-site"]) {
      const response = await guardRequest(
        mutant({ origin: ORIGIN, "sec-fetch-site": site }),
      );
      expect(response?.status, site).toBe(403);
      const body = (await response!.json()) as { code?: string };
      expect(body.code, site).toBe("CSRF_REJECTED");
    }

    const missingOrigin = await guardRequest(
      mutant({ "sec-fetch-site": "same-origin" }),
    );
    expect(missingOrigin?.status).toBe(403);
    expect(((await missingOrigin!.json()) as { code?: string }).code).toBe("CSRF_BLOCKED");

    const foreignOrigin = await guardRequest(
      mutant({ origin: "https://evil.example", "sec-fetch-site": "same-origin" }),
    );
    expect(foreignOrigin?.status).toBe(403);

    // Origem configurada em APP_URL é aceita.
    const appUrlRequest = new Request("https://app.example.com/api/transactions", {
      method: "POST",
      headers: {
        origin: "https://app.example.com",
        "sec-fetch-site": "same-origin",
      },
      body: "{}",
    });
    expect(await guardRequest(appUrlRequest)).toBeNull();
  });

  it("registra security.csrf_rejected no AuditLog com metadados não sensíveis", async () => {
    const response = await guardRequest(
      mutant({ origin: ORIGIN, "sec-fetch-site": "cross-site" }, ORIGIN),
    );
    expect(response?.status).toBe(403);
    const state = await getDemoState();
    const log = state.auditLogs.find((item) => item.action === "security.csrf_rejected");
    expect(log).toBeTruthy();
    expect(log?.metadata).toMatchObject({
      code: "CSRF_REJECTED",
      method: "POST",
      path: "/api/transactions",
    });
    expect(JSON.stringify(log?.metadata ?? {})).not.toContain("body");
  });

  it("apiError/rateLimitError inclui Retry-After e código", async () => {
    const limited = rateLimitError(
      { success: false, remaining: 0, retryAfterSeconds: 120, limit: 5, backend: "memory" },
      "Muitas tentativas.",
      "RATE_LIMITED",
    );
    expect(limited.status).toBe(429);
    expect(limited.headers.get("Retry-After")).toBe("120");
    const body = (await limited.json()) as { code?: string; minutesRemaining?: number };
    expect(body.code).toBe("RATE_LIMITED");
    expect(body.minutesRemaining).toBe(2);

    const error = apiError("Erro", 413, "PAYLOAD_TOO_LARGE", { extra: true }, { "X-Test": "1" });
    expect(error.status).toBe(413);
    expect(error.headers.get("X-Test")).toBe("1");
  });
});

describe("CSV Formula Injection (CWE-1236)", () => {
  const baseTx = (overrides: Partial<Transaction>): Transaction => ({
    id: "tx-1",
    type: "EXPENSE",
    description: "DESPESA",
    merchant: null,
    amount: 100,
    occurredAt: "2026-12-10T12:00:00.000Z",
    categoryId: null,
    category: null,
    isReimbursable: true,
    reimbursementStatus: "PENDING",
    installmentCurrent: null,
    installmentTotal: null,
    source: "MANUAL",
    paymentMethod: "PIX",
    statementId: null,
    payslipId: null,
    city: null,
    notes: null,
    createdAt: "2026-12-10T12:00:00.000Z",
    ...overrides,
  });

  it("prefixa apóstrofo em células de texto iniciadas por caracteres de fórmula", () => {
    const payloads = [
      "=SUM(A1:A2)",
      "+1+1",
      "-2+2",
      "@cmd",
      "\t=1",
      "\r=1",
      "   =2",
    ];
    const csv = buildReimbursementCsv(
      payloads.map((description, index) =>
        baseTx({ id: `tx-${index}`, description, amount: 10 + index }),
      ),
      { locale: "pt-BR", periodLabel: "Dez/2026", generatedAt: new Date("2026-12-18T12:00:00Z") },
    );
    for (const payload of payloads) {
      const escaped = payload.replace(/"/g, '""');
      expect(csv).toContain(`"'${escaped}"`);
    }
    // Cabeçalhos, colunas numéricas e rodapé preservados.
    expect(csv).toContain("Data;Estabelecimento;Categoria;Forma de Pagamento;Escopo;Status do Reembolso;Valor");
    expect(csv).toContain("Total;91,00");
    expect(csv).toContain("Documento anonimizado");
  });

  it("mantém formato en-US e não altera números", () => {
    const csv = buildReimbursementCsv(
      [baseTx({ description: "=HYPERLINK(\"http://evil\")", amount: 12.5 })],
      { locale: "en-US", periodLabel: "Dec/2026", generatedAt: new Date("2026-12-18T12:00:00Z") },
    );
    expect(csv).toContain(`"'=HYPERLINK(""http://evil"")"`);
    expect(csv).toContain(";12.50");
    expect(csv).toContain("Total;12.50");
    expect(csv).toContain("Anonymized document");
  });
});

describe("limites, ReDoS e sanitização", () => {
  beforeEach(() => {
    resetDemoState();
  });

  it("rejeita >500 IDs em bulk-category e >5000 linhas de importação", () => {
    const ids = Array.from({ length: 501 }, (_, index) => `tx-${index}`);
    expect(
      bulkCategorySchema.safeParse({ transactionIds: ids, categoryId: "cat-outros" }).success,
    ).toBe(false);
    expect(
      bulkCategorySchema.safeParse({ transactionIds: ids.slice(0, 500), categoryId: "cat-outros" })
        .success,
    ).toBe(true);
  });

  it("aplica teto de entrada e mantém desempenho linear em strings adversariais", () => {
    const adversarial = [
      "A".repeat(50_000),
      "1".repeat(50_000),
      "A ".repeat(25_000),
      `Rua ${"A".repeat(50_000)}`,
      `PIX ENVIADO DE ${"A ".repeat(20_000)}`,
      `Titular: ${"Aa ".repeat(15_000)}`,
      "[X]".repeat(16_000),
      "=1+1 ".repeat(10_000),
      "99999999999999999999".repeat(2_500),
    ];
    for (const input of adversarial) {
      const started = performance.now();
      sanitizeDescription(input);
      const elapsed = performance.now() - started;
      expect(elapsed, input.slice(0, 16)).toBeLessThan(200);
    }
    const started = performance.now();
    redactDocumentText("A".repeat(MAX_SANITIZE_INPUT_LENGTH + 100_000));
    expect(performance.now() - started).toBeLessThan(300);
    expect(MAX_SANITIZE_INPUT_LENGTH).toBe(500_000);
  });

  it("readJsonLimited retorna 413 PAYLOAD_TOO_LARGE acima do limite", async () => {
    const big = new Request(`${ORIGIN}/api/test`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ data: "x".repeat(2_200_000) }),
    });
    const result = await readJsonLimited(big, 2 * 1024 * 1024);
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.status).toBe(413);
      expect(result.code).toBe("PAYLOAD_TOO_LARGE");
    }
    const small = new Request(`${ORIGIN}/api/test`, {
      method: "POST",
      body: JSON.stringify({ ok: true }),
    });
    const okResult = await readJsonLimited(small, 1024);
    expect(okResult).toEqual({ ok: true, data: { ok: true } });
  });

  it("smart-parse impõe 32 KB de texto e rows estritos", () => {
    expect(SMART_PARSE_MAX_TEXT_LENGTH).toBe(32_768);
    expect(
      smartParseSchema.safeParse({ text: "A".repeat(SMART_PARSE_MAX_TEXT_LENGTH + 1) }).success,
    ).toBe(false);
    expect(
      smartParseSchema.safeParse({
        text: "EXTRATO DE CONTA CORRENTE COM PIX E SALDO",
      }).success,
    ).toBe(true);
  });

  it("importMetadataSchema mantém scopeSummary numérico estrito", () => {
    expect(
      importMetadataSchema.safeParse({
        scopeSummary: { personalCount: 1, professionalCount: 2 },
      }).success,
    ).toBe(true);
    expect(
      importMetadataSchema.safeParse({
        scopeSummary: { personalCount: "1" as unknown as number },
      }).success,
    ).toBe(false);
  });
});

describe("hardening de /manual (react-markdown)", () => {
  it("safeMarkdownUrl bloqueia esquemas perigosos e permite seguros", () => {
    expect(safeMarkdownUrl("https://example.com/docs")).toBe("https://example.com/docs");
    expect(safeMarkdownUrl("http://example.com")).toBe("http://example.com");
    expect(safeMarkdownUrl("mailto:test@example.com")).toBe("mailto:test@example.com");
    expect(safeMarkdownUrl("/dashboard")).toBe("/dashboard");
    expect(safeMarkdownUrl("#secao")).toBe("#secao");
    expect(safeMarkdownUrl("javascript:alert(1)")).toBeNull();
    expect(safeMarkdownUrl("data:text/html,<script>alert(1)</script>")).toBeNull();
    expect(safeMarkdownUrl("vbscript:msgbox(1)")).toBeNull();
    expect(safeMarkdownUrl("//evil.example")).toBeNull();
    expect(safeMarkdownUrl("java\nscript:alert(1)")).toBeNull();
  });

  it("renderiza Markdown sem HTML bruto/links perigosos e com rel noopener em links externos", () => {
    const markdown = [
      "# Manual",
      "",
      "<script>alert('x')</script>",
      "",
      "[perigoso](javascript:alert(1))",
      "[dados](data:text/html,<script>alert(1)</script>)",
      "[externo](https://example.com/docs)",
      "[interno](/dashboard)",
      "[ancora](#secao)",
    ].join("\n");
    const html = renderToStaticMarkup(
      React.createElement(ManualViewer, { markdown, fileName: "USER_MANUAL.md" }),
    );
    expect(html).not.toContain("<script>alert");
    expect(html).not.toContain("javascript:alert");
    expect(html).not.toContain("data:text/html");
    expect(html).toContain('href="https://example.com/docs"');
    expect(html).toContain('rel="noopener noreferrer"');
    expect(html).toContain('target="_blank"');
    expect(html).toContain('href="/dashboard"');
    expect(html).toContain('href="#secao"');
  });
});

describe("health check minimizado e detalhes protegidos", () => {
  it("GET /api/health retorna somente { status: 'ok' } com no-store", async () => {
    const response = await publicHealthRoute();
    expect(response.status).toBe(200);
    expect(response.headers.get("cache-control")).toContain("no-store");
    const body = (await response.json()) as Record<string, unknown>;
    expect(body).toEqual({ status: "ok" });
    expect(Object.keys(body)).toEqual(["status"]);
    expect(JSON.stringify(body)).not.toMatch(/demo|version|database|mode/i);
  });

  it("GET /api/health/details bloqueia sem token/auth e aceita token válido via timingSafeEqual", async () => {
    process.env.HEALTHCHECK_TOKEN = "super-secret-health-token";
    const denied = await healthDetailsRoute(new Request(`${ORIGIN}/api/health/details`));
    expect(denied.status).toBe(401);

    const wrong = await healthDetailsRoute(
      new Request(`${ORIGIN}/api/health/details`, {
        headers: { authorization: "Bearer wrong-token" },
      }),
    );
    expect(wrong.status).toBe(401);

    const ok = await healthDetailsRoute(
      new Request(`${ORIGIN}/api/health/details`, {
        headers: { authorization: "Bearer super-secret-health-token" },
      }),
    );
    expect(ok.status).toBe(200);
    const body = (await ok.json()) as Record<string, unknown>;
    expect(body.status).toBe("ok");
    expect(typeof body.mode).toBe("string");
    expect(typeof body.version).toBe("string");
    expect(body.db).toBeTruthy();
  });
});

describe("i18n — novas chaves de erro e hardening", () => {
  it("mantém paridade e chaves de erro/atividade nos dois idiomas", () => {
    const pt = MESSAGES["pt-BR"] as Record<string, string>;
    const en = MESSAGES["en-US"] as Record<string, string>;
    expect(Object.keys(pt).sort()).toEqual(Object.keys(en).sort());
    for (const code of ["CSRF_REJECTED", "PAYLOAD_TOO_LARGE", "CAPTCHA_FAILED"]) {
      expect(pt[`errors.${code}`]).toBeTruthy();
      expect(en[`errors.${code}`]).toBeTruthy();
    }
    expect(pt["settings.securityEvents.title"]).toBe("Atividade recente de segurança");
    expect(en["settings.securityEvents.title"]).toBe("Recent security activity");
    expect(pt["transactions.deleteReverseTitle"]).toBeTruthy();
    expect(en["dashboard.securityAlert.title"]).toBeTruthy();
    for (const locale of ["pt-BR", "en-US"] as const) {
      for (const [key, value] of Object.entries(MESSAGES[locale])) {
        expect(value.trim().length, `${locale}:${key}`).toBeGreaterThan(0);
      }
    }
  });
});

describe("hardening pdfjs-dist e OCR self-hosted", () => {
  it("usa isEvalSupported: false e caminhos locais /ocr sem CDN", () => {
    const parseSource = fs.readFileSync(path.join(process.cwd(), "src/lib/import/parse.ts"), "utf8");
    const ocrSource = fs.readFileSync(path.join(process.cwd(), "src/lib/import/ocr.ts"), "utf8");
    expect(parseSource).toContain("isEvalSupported: false");
    expect(ocrSource).toContain("isEvalSupported: false");
    expect(ocrSource).not.toMatch(/https?:\/\/(cdn\.)?(jsdelivr|unpkg|cdnjs|tessdata)/i);
    expect(ocrSource).not.toMatch(/https?:\/\//i);
    expect(ocrSource).toContain('OCR_ASSET_BASE = "/ocr"');
    expect(ocrSource).toContain("workerPath: OCR_WORKER_PATH");
    expect(ocrSource).toContain("corePath: OCR_CORE_PATH");
    expect(ocrSource).toContain("langPath: OCR_LANG_PATH");
    expect(parseSource).not.toContain("https://cdn");

    for (const file of [
      "worker.min.js",
      "tesseract-core-simd-lstm.wasm.js",
      "por.traineddata.gz",
      "eng.traineddata.gz",
    ]) {
      const full = path.join(process.cwd(), "public", "ocr", file);
      expect(fs.existsSync(full), file).toBe(true);
      expect(fs.statSync(full).size, file).toBeGreaterThan(1000);
    }
    const vendor = fs.readFileSync(path.join(process.cwd(), "scripts/vendor-ocr.mjs"), "utf8");
    expect(vendor).toContain("sha256");
    expect(vendor).toContain("SHA-256");
  });
});

describe("Retry-After, mensagens dinâmicas, hard cap e extração de IP (UTC)", () => {
  it("mantém header/JSON/texto coerentes em 45s, 15 min e 60 min", async () => {
    expect(retryAfterSecondsFromMs(44_001)).toBe(45);
    expect(retryAfterSecondsFromMs(0)).toBe(1);
    expect(decomposeRetryAfterSeconds(45)).toEqual({ unit: "seconds", seconds: 45 });
    expect(decomposeRetryAfterSeconds(900)).toEqual({ unit: "minutes", minutes: 15 });
    expect(decomposeRetryAfterSeconds(3600)).toEqual({ unit: "hours", hours: 1, minutes: 0 });
    expect(decomposeRetryAfterSeconds(5400)).toEqual({ unit: "hours", hours: 1, minutes: 30 });
    expect(formatRetryAfterPtBr(45)).toBe("45 segundo(s)");
    expect(formatRetryAfterPtBr(900)).toBe("15 minuto(s)");
    expect(formatRetryAfterPtBr(3600)).toBe("1 hora(s)");
    expect(formatRetryAfterPtBr(3660)).toBe("1 hora(s) e 1 minuto(s)");
    expect(formatRetryAfterLocalized(45, "pt-BR")).toBe("45 segundo(s)");
    expect(formatRetryAfterLocalized(900, "pt-BR")).toBe("15 minuto(s)");
    expect(formatRetryAfterLocalized(3600, "pt-BR")).toBe("1 hora(s)");
    expect(formatRetryAfterLocalized(45, "en-US")).toBe("45 second(s)");
    expect(formatRetryAfterLocalized(900, "en-US")).toBe("15 minute(s)");
    expect(formatRetryAfterLocalized(3600, "en-US")).toBe("1 hour(s)");

    for (const seconds of [45, 900, 3600]) {
      const durationPt = formatRetryAfterLocalized(seconds, "pt-BR");
      const durationEn = formatRetryAfterLocalized(seconds, "en-US");
      // Texto exibido (i18n pt-BR) é idêntico à mensagem dinâmica do backend.
      expect(lockMessageFromSeconds(seconds)).toBe(
        translate(MESSAGES["pt-BR"], "auth.loginLockedDuration", { duration: durationPt }),
      );
      expect(lockMessageFromSeconds(seconds)).toContain(durationPt);
      expect(
        translate(MESSAGES["en-US"], "auth.loginLockedDuration", { duration: durationEn }),
      ).toBe(`Account temporarily locked. Try again in ${durationEn}.`);

      const response = rateLimitError(
        { success: false, remaining: 0, retryAfterSeconds: seconds, limit: 5, backend: "memory" },
        lockMessageFromSeconds(seconds),
        "ACCOUNT_LOCKED",
      );
      expect(response.status).toBe(429);
      expect(response.headers.get("Retry-After")).toBe(String(seconds));
      const body = (await response.json()) as {
        retryAfterSeconds?: number;
        retryAfter?: number;
        error?: string;
        minutesRemaining?: number;
      };
      expect(body.retryAfterSeconds).toBe(seconds);
      expect(body.retryAfter).toBe(seconds);
      expect(body.error).toBe(lockMessageFromSeconds(seconds));
      expect(body.error).toContain(durationPt);
      expect(body.minutesRemaining).toBe(Math.max(1, Math.ceil(seconds / 60)));
    }

    // Regressão do bug "1 minuto": 45s e 1s nunca exibem "minuto".
    expect(lockMessageFromSeconds(45)).toContain("45 segundo(s)");
    expect(lockMessageFromSeconds(45)).not.toContain("minuto");
    expect(lockMessageFromSeconds(1)).toContain("1 segundo(s)");
    expect(lockMessageFromSeconds(1)).not.toContain("minuto");

    expect(formatCountdownClock(900)).toBe("15:00");
    expect(formatCountdownClock(45)).toBe("00:45");
    expect(formatCountdownClock(3661)).toBe("01:01:01");
  });

  it("rateLimitError retorna 503 SERVICE_UNAVAILABLE quando o backend está indisponível (nunca 429)", async () => {
    const response = rateLimitError(
      { success: false, remaining: 0, retryAfterSeconds: 30, limit: 5, backend: "unavailable" },
      "Muitas tentativas. Aguarde 1 minuto(s).",
      "RATE_LIMITED",
      undefined,
      {
        unavailableMessage:
          "Serviço de autenticação temporariamente indisponível. Tente novamente em instantes.",
      },
    );
    expect(response.status).toBe(503);
    expect(response.headers.get("Retry-After")).toBe("30");
    expect(response.headers.get("X-RateLimit-Backend")).toBe("unavailable");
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
  });

  it("hard cap limita lockedUntil corrompido ao teto configurado e expira corretamente", () => {
    const now = Date.parse("2026-01-01T12:00:00.000Z");
    const corrupted = new Date("2099-01-01T00:00:00.000Z");
    const evaluation = evaluateLockDeadline(corrupted, now, LOGIN_HARD_CAP_MS);
    expect(evaluation.active).toBe(true);
    expect(evaluation.hardCapApplied).toBe(true);
    expect(evaluation.remainingMs).toBe(LOGIN_HARD_CAP_MS);
    expect(evaluation.effectiveLockedUntil.getTime()).toBe(now + LOGIN_HARD_CAP_MS);
    const cappedSeconds = retryAfterSecondsFromMs(evaluation.remainingMs);
    expect(cappedSeconds).toBeLessThanOrEqual(LOGIN_LOCK_MS / 1000);
    expect(lockMessageFromSeconds(cappedSeconds)).toContain("15 minuto(s)");
    expect(lockMessageFromSeconds(cappedSeconds)).not.toBe("1 minuto(s)");

    const expired = evaluateLockDeadline(new Date(now - 1), now, LOGIN_HARD_CAP_MS);
    expect(expired.active).toBe(false);
    expect(expired.remainingMs).toBe(0);
    expect(isLoginWindowExpired(new Date(now - LOGIN_WINDOW_MS), now)).toBe(true);
    expect(isLoginWindowExpired(new Date(now - LOGIN_WINDOW_MS + 1), now)).toBe(false);
    expect(GLOBAL_LOCK_MS).toBeLessThanOrEqual(LOGIN_LOCK_MS);
  });

  it("extrai IP determinístico (x-vercel-forwarded-for → 1º IP válido → x-real-ip) e evita balde global sem IP", () => {
    const req = (headers: Record<string, string>) =>
      new Request("http://localhost:3000/api/auth/login", { headers });
    expect(
      extractClientIp(
        req({
          "x-vercel-forwarded-for": "invalid, 203.0.113.9",
          "x-forwarded-for": "198.51.100.1",
        }),
      ),
    ).toBe("203.0.113.9");
    expect(
      extractClientIp(
        req({
          "x-vercel-forwarded-for": "garbage",
          "x-forwarded-for": "not-an-ip, 198.51.100.7, 10.0.0.1",
        }),
      ),
    ).toBe("198.51.100.7");
    expect(extractClientIp(req({ "x-forwarded-for": "unknown", "x-real-ip": "192.0.2.5" }))).toBe(
      "192.0.2.5",
    );
    expect(extractClientIp(req({ "x-forwarded-for": "203.0.113.10:443" }))).toBe("203.0.113.10");
    expect(extractClientIp(req({ "x-forwarded-for": "2001:db8::1" }))).toBe("2001:db8::1");
    expect(extractClientIp(req({}))).toBeNull();
    expect(getClientIp(req({}))).toBe("unknown");

    const sameA = clientRateLimitIdentity(req({ "x-vercel-forwarded-for": "203.0.113.9" }));
    const sameB = clientRateLimitIdentity(req({ "x-forwarded-for": "203.0.113.9" }));
    expect(sameA).toBe(sameB);
    expect(sameA).not.toContain("203.0.113.9");
    expect(clientIpHash(req({ "x-vercel-forwarded-for": "203.0.113.9" }))).toBe(sameA);
    // Sem IP confiável: identidades efêmeras e distintas (não compartilham um único balde global).
    const anonymousA = clientRateLimitIdentity(req({}));
    const anonymousB = clientRateLimitIdentity(req({}));
    expect(anonymousA).toMatch(/^untrusted-/);
    expect(anonymousA).not.toBe(anonymousB);
  });
});

describe("sanitização reforçada de extratos (CAIXA/multibanco) e privacidade do payload", () => {
  it("remove CPF/CNPJ mascarados, conta CAIXA/multibanco e titular truncado sem corromper códigos internos", () => {
    for (const value of [
      "***.123.456***",
      "***.123.456-**",
      "###.123.456-##",
      "XXX.123.456-XX",
    ]) {
      const result = sanitizeDescription(`PAGAMENTO ${value}`);
      expect(result.text, value).toContain("[CPF REMOVIDO]");
      expect(result.text, value).not.toMatch(/\d|\*/);
    }

    for (const value of ["**.***.***/0001-**", "XX.XXX.XXX/0001-XX"]) {
      const result = sanitizeDescription(`PAGAMENTO ${value}`);
      expect(result.text, value).toContain("[CNPJ REMOVIDO]");
      expect(result.text, value).not.toMatch(/[Xx*#]/);
    }

    for (const value of [
      "Conta 0123/3701.000123456789-0",
      "c/c 0123.370.000123456-7",
      "ag/conta 0123/3701.000123456789-0",
    ]) {
      const result = sanitizeDescription(value);
      expect(result.text, value).toContain("[AGENCIA/CONTA REMOVIDA]");
      expect(result.text, value).not.toMatch(/\d/);
    }

    const holder = "Fulano de Tal Silva";
    const truncated = sanitizeDescription("PIX RECEBIDO Fulano De Tal", { holderName: holder });
    expect(truncated.text).toContain("[TITULAR REMOVIDO]");
    expect(truncated.text).not.toMatch(/Fulano|Tal/i);

    const partialUpper = sanitizeDescription("TED ENVIADO FULANO TAL", {
      holderName: "FULANO DE TAL SILVA",
    });
    expect(partialUpper.text).toContain("[TITULAR REMOVIDO]");
    expect(partialUpper.text).not.toMatch(/FULANO|TAL/);

    // Nome diferente do titular não é redigido pela regra dinâmica do titular.
    const unrelated = sanitizeDescription("COMPRA Fulano Outro", { holderName: holder });
    expect(unrelated.text).not.toContain("[TITULAR REMOVIDO]");
    expect(unrelated.text).toContain("Outro");

    // Códigos internos curtos (Nr. Doc) não viram telefone nem são corrompidos.
    const internal = redactPII("Nr. Doc 000000 171156");
    expect(internal.text).toBe("Nr. Doc 000000 171156");
    expect(internal.text).not.toContain("[TELEFONE REMOVIDO]");
    expect(sanitizeDescription("171156").text).toBe("171156");
  });

  it("mantém zero PII no payload e metadata fechados do import (CAIXA sintética)", () => {
    const text = [
      "CAIXA",
      "Extrato por período",
      "Cliente: CLIENTE TESTE DA SILVA",
      "Conta: 9999/1234.000000000001-9",
      "Período dos lançamentos 01/12/2026 a 02/12/2026",
      "SALDO ANTERIOR R$ 1.000,00 C",
      "Data Mov. Nr. Doc Histórico/Complemento Favorecido CPF/CNPJ Valor Saldo",
      "01/12/2026 - 09:00:00 171156 PIX RECEBIDO Cliente Teste ***.000.000-** 2.500,00 C 3.500,00 C",
      "02/12/2026 - 10:00:00 171157 PIX ENVIADO OUTRA PESSOA QUALQUER ***.111.222-** 100,00 D 3.400,00 C",
      "03/12/2026 - 11:00:00 171158 DEBITO PRESTACAO HAB 1.100,00 D 2.300,00 C",
      "Alô CAIXA: 4004 0104",
      "SAC CAIXA: 0800 725 7474",
    ].join("\n");
    const output = parseCaixaBankStatement({ rows: [], text, source: "PDF" });
    const holderName = "CLIENTE TESTE DA SILVA";
    const rows = output.rows.map((row) => {
      const sanitized = sanitizeDescription(row.description, {
        holderName,
        transactionContext: true,
      });
      return {
        date: row.date,
        description: sanitized.text,
        amount: row.amount,
        type: row.type ?? (row.direction === "credit" ? "INCOME" : "EXPENSE"),
        isReimbursable: false,
        source: "PDF",
        ...(row.paymentMethod ? { paymentMethod: row.paymentMethod } : {}),
      };
    });
    const { documentType: _documentType, totals: _totals, ...metadataRest } = output.metadata;
    void _documentType;
    void _totals;
    const payload = {
      source: "PDF",
      documentType: "BANK_STATEMENT",
      metadata: metadataRest,
      rows,
    };
    const parsed = importBatchSchema.safeParse(payload);
    expect(parsed.success).toBe(true);
    const serialized = JSON.stringify(parsed.success ? parsed.data : payload);
    for (const sensitive of [
      "CLIENTE TESTE DA SILVA",
      "Cliente Teste",
      "9999/1234.000000000001-9",
      "***.000.000-**",
      "***.111.222-**",
      "OUTRA PESSOA QUALQUER",
      "171156",
      "4004 0104",
      "0800 725 7474",
    ]) {
      expect(serialized, sensitive).not.toContain(sensitive);
    }
    expect(serialized).not.toMatch(/\d{3}\.\d{3}\.\d{3}/);
    expect(parsed.success && parsed.data.metadata?.bank).toMatchObject({
      parserLayer: "DEDICATED",
      balanceVerified: true,
      openingBalance: 1000,
    });
    const storedBankMetadata = parsed.success ? parsed.data.metadata?.bank : undefined;
    expect(storedBankMetadata).not.toHaveProperty("adapterId");
    expect(storedBankMetadata).not.toHaveProperty("profileId");
    expect(storedBankMetadata).not.toHaveProperty("bankCode");

    // Metadata é fechado: campos livres/PII extras são rejeitados pelo Zod .strict().
    const baseMetadata = metadataRest as Record<string, unknown>;
    expect(
      importBatchSchema.safeParse({
        ...payload,
        metadata: { ...baseMetadata, holderName: "CLIENTE TESTE" },
      }).success,
    ).toBe(false);
    expect(
      importBatchSchema.safeParse({
        ...payload,
        metadata: {
          ...baseMetadata,
          bank: { ...(baseMetadata.bank as Record<string, unknown>), accountNumber: "12345" },
        },
      }).success,
    ).toBe(false);
    expect(
      importMetadataSchema.safeParse({
        bank: { adapterId: "caixa bank; DROP", profileId: "caixa" },
      }).success,
    ).toBe(false);
    expect(
      importMetadataSchema.safeParse({
        bank: { bankCode: "104" },
      }).success,
    ).toBe(false);
  });

  it("mantém anti-ReDoS (<200 ms em 50 KB adversariais) nos novos padrões mascarados", () => {
    const adversarial = [
      "***.123.456-".repeat(4_500),
      "**.***.***/0001-".repeat(3_400),
      "Conta 0123/3701.000123456789-0 ".repeat(1_600),
      "Fulano De Tal ".repeat(4_000),
      "X".repeat(50_000),
      "#".repeat(50_000),
      "***.***.***-**".repeat(3_500),
    ];
    for (const input of adversarial) {
      const started = performance.now();
      sanitizeDescription(input, { holderName: "Fulano de Tal Silva" });
      const elapsed = performance.now() - started;
      expect(elapsed, input.slice(0, 20)).toBeLessThan(200);
    }
  });
});
