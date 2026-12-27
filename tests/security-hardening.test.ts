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
import { assertProductionSecrets, type EnvLike } from "@/lib/env";
import { isE2eRateLimitBypassAllowed as bypassAllowed } from "@/lib/auth/rate-limit";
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

  it("smart-parse sanitiza rows no servidor antes de montar o prompt da IA", async () => {
    process.env.GEMINI_API_KEY = "test-key";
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
