import { afterEach, describe, expect, it, vi } from "vitest";

const ai = vi.hoisted(() => ({
  captured: null as { contents?: string } | null,
}));

vi.mock("@google/genai", () => ({
  GoogleGenAI: class {
    models = {
      generateContent: async (input: { contents?: string }) => {
        ai.captured = input;
        return {
          text: JSON.stringify({
            documentType: "BANK_STATEMENT",
            confidence: 0.9,
            rows: [],
          }),
        };
      },
    };
  },
}));

import { hashIp } from "@/lib/crypto";
import {
  assertProductionSecrets,
  assertSharedDemoScope,
  isDemoModeEnabled,
  isExplicitLocalDemoAllowed,
  type EnvLike,
} from "@/lib/env";
import { isE2eRateLimitBypassAllowed as bypassAllowed } from "@/lib/auth/rate-limit";
import { logError, logWarn } from "@/lib/logger";
import {
  getSessionMaxAgeHours,
  getSessionMaxAgeSeconds,
} from "@/lib/auth/session-policy";
import { buildStoredImportMetadata, sanitizeLegacyImportMetadata } from "@/lib/import/metadata";
import { smartParse } from "@/lib/import/smart-parse";
import {
  sanitizeDescription,
  sanitizePayslipDescription,
} from "@/lib/sanitizer";

const validProd: EnvLike = {
  NODE_ENV: "production",
  VERCEL_ENV: "production",
  AUTH_SECRET: "aB3dE5fG7hI9jK1lM2nO4pQ6rS8tU0vW2xY4zA6c",
  ENCRYPTION_KEY: Buffer.from("0123456789abcdef0123456789abcdef").toString("base64"),
  IP_HASH_SALT: "k9Lm2Np4Qr6St8Uv0Wx2Yz4Ac6Bd8Ef0Gh2Ij4",
  DATABASE_URL: "postgresql://user:pass@db.example.com:5432/neondb?sslmode=require",
  UPSTASH_REDIS_REST_URL: "https://upstash.example.com",
  UPSTASH_REDIS_REST_TOKEN: "upstash-token",
  APP_URL: "https://myplanejafinance.vercel.app",
  NEXT_PUBLIC_APP_URL: "https://myplanejafinance.vercel.app",
  ACCOUNT_HASH_PEPPER: "pQ7rS9tU1vW3xY5zA7bC9dE1fG3hI5jK7lM9",
};

const savedEnv = {
  GEMINI_API_KEY: process.env.GEMINI_API_KEY,
  SMART_PARSE_AI_ENABLED: process.env.SMART_PARSE_AI_ENABLED,
  VERCEL_ENV: process.env.VERCEL_ENV,
  IP_HASH_SALT: process.env.IP_HASH_SALT,
  E2E_DISABLE_RATE_LIMIT: process.env.E2E_DISABLE_RATE_LIMIT,
};

afterEach(() => {
  for (const [key, value] of Object.entries(savedEnv)) {
    if (value === undefined) delete process.env[key];
    else process.env[key] = value;
  }
  ai.captured = null;
});

describe("endurecimento de segredos, rate limit e privacidade", () => {
  it("rejeita placeholders e salt de IP ausente/curto em produção", () => {
    expect(() => assertProductionSecrets(validProd)).not.toThrow();
    expect(() =>
      assertProductionSecrets({
        ...validProd,
        AUTH_SECRET: "troque-por-um-segredo-de-48-bytes-aleatorios",
      }),
    ).toThrow(/AUTH_SECRET/);
    expect(() =>
      assertProductionSecrets({
        ...validProd,
        ENCRYPTION_KEY: "dHJvY2FyLXBvci11bWEtY2hhdmUtYWVzLTI1Ni1nY20tMzJieXRlcw==",
      }),
    ).toThrow(/ENCRYPTION_KEY/);
    expect(() =>
      assertProductionSecrets({
        ...validProd,
        IP_HASH_SALT: "troque-por-um-salt-de-ip-aleatorio-de-32-bytes",
      }),
    ).toThrow(/IP_HASH_SALT/);
    expect(() => assertProductionSecrets({ ...validProd, IP_HASH_SALT: undefined })).toThrow(
      /IP_HASH_SALT/,
    );
    expect(() =>
      assertProductionSecrets({
        ...validProd,
        ACCOUNT_HASH_PEPPER: "troque-por-um-pepper-aleatorio-de-ao-menos-32-bytes",
      }),
    ).toThrow(/ACCOUNT_HASH_PEPPER/);
    expect(() =>
      assertProductionSecrets({ ...validProd, ENCRYPTION_KEY: "curta" }),
    ).toThrow(/ENCRYPTION_KEY/);
  });

  it("hashIp exige IP_HASH_SALT em produção e é determinístico com salt", () => {
    delete process.env.IP_HASH_SALT;
    process.env.VERCEL_ENV = "production";
    expect(() => hashIp("203.0.113.10")).toThrow(/IP_HASH_SALT/);
    process.env.VERCEL_ENV = "test";
    process.env.IP_HASH_SALT = "k9Lm2Np4Qr6St8Uv0Wx2Yz4Ac6Bd8Ef0Gh2Ij4";
    const first = hashIp("203.0.113.10");
    expect(first).toMatch(/^[0-9a-f]{32}$/);
    expect(hashIp("203.0.113.10")).toBe(first);
  });

  it("bloqueia bypass de rate limit em produção própria e o mantém apenas no E2E allowlisted", () => {
    expect(
      bypassAllowed({
        NODE_ENV: "production",
        E2E_DISABLE_RATE_LIMIT: "true",
      }),
    ).toBe(false);
    expect(
      bypassAllowed({
        NODE_ENV: "production",
        ALLOW_LOCAL_DEMO_MODE: "true",
        E2E_DISABLE_RATE_LIMIT: "true",
      }),
    ).toBe(true);
    expect(() =>
      assertProductionSecrets({
        ...validProd,
        VERCEL_ENV: undefined,
        NODE_ENV: "production",
        E2E_DISABLE_RATE_LIMIT: "true",
      }),
    ).toThrow(/E2E_DISABLE_RATE_LIMIT/);
  });

  it("sanitiza CNPJ alfanumérico e descrições de rubricas de holerite", () => {
    const formatted = sanitizeDescription("12.ABC.345/01DE-35 RECEBIDO DE ACME", {
      transactionContext: true,
    });
    expect(formatted.text).not.toContain("12.ABC.345/01DE-35");
    expect(formatted.text).toContain("[CNPJ REMOVIDO]");
    const unformatted = sanitizeDescription("12ABC34501DE35 RECEBIDO DE ACME", {
      transactionContext: true,
    });
    expect(unformatted.text).not.toContain("12ABC34501DE35");

    const rubric = sanitizePayslipDescription("Pensão alimentícia Maria Silva");
    expect(rubric.text).not.toContain("Maria Silva");
    expect(rubric.text).toContain("[NOME REMOVIDO]");
    expect(rubric.hadPII).toBe(true);

    const metadata = sanitizeLegacyImportMetadata({
      documentType: "PAYSLIP",
      payslip: {
        items: [
          {
            code: "0099",
            description: "PENSÃO ALIMENTÍCIA MARIA SILVA",
            amount: 500,
            quantity: null,
            kind: "DEDUCTION",
          },
        ],
      },
    });
    expect(JSON.stringify(metadata)).not.toContain("MARIA SILVA");
    expect(JSON.stringify(metadata)).toContain("[NOME REMOVIDO]");

    const stored = buildStoredImportMetadata({
      metadata: {
        payslip: {
          items: [{ code: "0099", description: "Pensão alimentícia Maria Silva" }],
        },
      },
      scopeSummary: { personalCount: 1 },
    });
    expect(JSON.stringify(stored)).not.toContain("Maria Silva");
  });

  it("smart-parse fica local por padrão mesmo com GEMINI_API_KEY e só usa IA com flag explícita", async () => {
    process.env.GEMINI_API_KEY = "test-key";
    delete process.env.SMART_PARSE_AI_ENABLED;
    const local = await smartParse({ text: "EXTRATO DE CONTA CORRENTE COM PIX E SALDO" });
    expect(local.source).toBe("heuristic");
    expect(ai.captured).toBeNull();

    process.env.SMART_PARSE_AI_ENABLED = "true";
    const aiResult = await smartParse({ text: "EXTRATO DE CONTA CORRENTE COM PIX E SALDO" });
    expect(aiResult.source).toBe("ai");
    expect(ai.captured?.contents).toBeTruthy();
  });

  it("smart-parse sanitiza rows no servidor antes de montar o prompt da IA", async () => {
    process.env.GEMINI_API_KEY = "test-key";
    process.env.SMART_PARSE_AI_ENABLED = "true";
    const result = await smartParse({
      rows: [
        {
          date: "2026-01-01",
          description: "PIX MARIA SILVA CPF 123.456.789-00",
          amount: 10,
        },
      ],
    });
    expect(result.source).toBe("ai");
    expect(ai.captured?.contents).toBeTruthy();
    expect(ai.captured?.contents).not.toContain("123.456.789-00");
    expect(ai.captured?.contents).not.toContain("MARIA SILVA");
    expect(ai.captured?.contents).toContain("[CPF REMOVIDO]");
    expect(ai.captured?.contents).toContain("[PESSOA REMOVIDA]");
  });
});

describe("boot fail-closed em produção self-hosted e modo demo explícito", () => {
  const selfHostedBase: EnvLike = {
    NODE_ENV: "production",
    AUTH_SECRET: validProd.AUTH_SECRET,
    ENCRYPTION_KEY: validProd.ENCRYPTION_KEY,
    IP_HASH_SALT: validProd.IP_HASH_SALT,
  };

  it("NODE_ENV=production sem VERCEL_ENV e sem DATABASE_URL falha fechado (não cai em demo)", () => {
    expect(isDemoModeEnabled(selfHostedBase)).toBe(false);
    expect(() => assertProductionSecrets(selfHostedBase)).toThrow(/DATABASE_URL/);
    // Allowlist local sem DEMO_MODE explícito também não pode criar demo implícito.
    expect(() =>
      assertProductionSecrets({ ...selfHostedBase, ALLOW_LOCAL_DEMO_MODE: "true" }),
    ).toThrow(/DATABASE_URL/);
  });

  it("modo demo local explícito continua permitido apenas com DEMO_MODE + ALLOW fora da Vercel", () => {
    const localE2E: EnvLike = {
      ...selfHostedBase,
      DEMO_MODE: "true",
      ALLOW_LOCAL_DEMO_MODE: "true",
      E2E_DISABLE_RATE_LIMIT: "true",
    };
    expect(isExplicitLocalDemoAllowed(localE2E)).toBe(true);
    expect(isDemoModeEnabled(localE2E)).toBe(true);
    expect(() => assertSharedDemoScope(localE2E)).not.toThrow();
    expect(() => assertProductionSecrets(localE2E)).not.toThrow();

    const vercelPreviewOrProd = { ...localE2E, VERCEL_ENV: "production" };
    expect(isExplicitLocalDemoAllowed(vercelPreviewOrProd)).toBe(false);
    expect(isDemoModeEnabled(vercelPreviewOrProd)).toBe(false);
    expect(() => assertProductionSecrets(vercelPreviewOrProd)).toThrow(
      /ALLOW_LOCAL_DEMO_MODE|DEMO_MODE/,
    );
  });

  it("exige ACCOUNT_HASH_PEPPER, Upstash e URL HTTPS também em deploy próprio NODE_ENV=production", () => {
    expect(() =>
      assertProductionSecrets({ ...selfHostedBase, DATABASE_URL: validProd.DATABASE_URL }),
    ).toThrow(/ACCOUNT_HASH_PEPPER/);

    const fullSelfHosted: EnvLike = { ...validProd, VERCEL_ENV: undefined };
    expect(() => assertProductionSecrets(fullSelfHosted)).not.toThrow();
    expect(() =>
      assertProductionSecrets({ ...fullSelfHosted, ACCOUNT_HASH_PEPPER: "curta" }),
    ).toThrow(/ACCOUNT_HASH_PEPPER/);
    expect(() =>
      assertProductionSecrets({
        ...fullSelfHosted,
        UPSTASH_REDIS_REST_URL: "",
        UPSTASH_REDIS_REST_TOKEN: "",
      }),
    ).toThrow(/UPSTASH_REDIS_REST_URL/);
    expect(() =>
      assertProductionSecrets({ ...fullSelfHosted, APP_URL: "http://insecure.example.com" }),
    ).toThrow(/HTTPS/);
    expect(() =>
      assertProductionSecrets({
        ...fullSelfHosted,
        DATABASE_URL: undefined,
        ALLOW_LOCAL_DEMO_MODE: "true",
      }),
    ).toThrow(/DATABASE_URL/);
  });

  it("sessão padrão é 24h e configurável por SESSION_MAX_AGE_HOURS com limites seguros", () => {
    expect(getSessionMaxAgeHours({})).toBe(24);
    expect(getSessionMaxAgeSeconds({})).toBe(24 * 60 * 60);
    expect(getSessionMaxAgeHours({ SESSION_MAX_AGE_HOURS: "12" })).toBe(12);
    expect(getSessionMaxAgeHours({ SESSION_MAX_AGE_HOURS: "1" })).toBe(1);
    expect(getSessionMaxAgeHours({ SESSION_MAX_AGE_HOURS: "168" })).toBe(168);
    expect(getSessionMaxAgeHours({ SESSION_MAX_AGE_HOURS: "0" })).toBe(24);
    expect(getSessionMaxAgeHours({ SESSION_MAX_AGE_HOURS: "999" })).toBe(24);
    expect(getSessionMaxAgeHours({ SESSION_MAX_AGE_HOURS: "invalido" })).toBe(24);
  });

  it("credenciais demo não são habilitadas em produção sem allowlist local explícita", () => {
    expect(
      isDemoModeEnabled({
        NODE_ENV: "production",
        VERCEL_ENV: "production",
        DATABASE_URL: validProd.DATABASE_URL,
        DEMO_MODE: "true",
      }),
    ).toBe(false);
    expect(
      isDemoModeEnabled({ NODE_ENV: "production", DATABASE_URL: validProd.DATABASE_URL }),
    ).toBe(false);
    // Dev/test sem banco continua com fallback local de demonstração.
    expect(isDemoModeEnabled({ NODE_ENV: "test" })).toBe(true);
  });
});

describe("logger estruturado com redação de PII e erros crus", () => {
  it("não imprime mensagem crua de exceção nem campos sensíveis aninhados", () => {
    const errorSpy = vi.spyOn(console, "error").mockImplementation(() => {});
    const warnSpy = vi.spyOn(console, "warn").mockImplementation(() => {});
    try {
      logError(
        "test.failure",
        new Error("SELECT * FROM Transaction WHERE cpf='529.982.247-25' AND amount=1234.56"),
        {
          email: "pessoa@example.com",
          nested: { password: "segredo", description: "PIX MARIA SILVA", count: 3 },
          safeCount: 2,
        },
      );
      logWarn("test.warning", {
        email: "pessoa@example.com",
        value: 1234.56,
        keyType: "login-email",
      });

      const errorLine = errorSpy.mock.calls.map((args) => args.join(" ")).join("\n");
      expect(errorLine).toContain("test.failure");
      expect(errorLine).toContain("safeCount");
      expect(errorLine).not.toContain("pessoa@example.com");
      expect(errorLine).not.toContain("segredo");
      expect(errorLine).not.toContain("PIX MARIA SILVA");
      expect(errorLine).not.toContain("529.982.247-25");
      expect(errorLine).not.toContain("1234.56");
      expect(errorLine).not.toContain("SELECT");
      expect(errorLine).not.toContain("stack");

      const warnLine = warnSpy.mock.calls.map((args) => args.join(" ")).join("\n");
      expect(warnLine).toContain("test.warning");
      expect(warnLine).toContain("login-email");
      expect(warnLine).not.toContain("pessoa@example.com");
      expect(warnLine).not.toContain("1234.56");
    } finally {
      errorSpy.mockRestore();
      warnSpy.mockRestore();
    }
  });
});
