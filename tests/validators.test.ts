import { describe, expect, it } from "vitest";
import {
  firstError,
  importBatchSchema,
  loginSchema,
  registerSchema,
  transactionSchema,
} from "@/lib/validators";

const validRegister = {
  firstName: " Maria ",
  email: "  Maria@Example.COM ",
  password: "SenhaForte123",
  acceptedTerms: true,
};

describe("validadores Zod", () => {
  it("aceita cadastro válido e normaliza nome e e-mail", () => {
    const parsed = registerSchema.parse(validRegister);
    expect(parsed.firstName).toBe("Maria");
    expect(parsed.email).toBe("maria@example.com");
  });

  it("rejeita cadastro sem aceite dos termos", () => {
    const result = registerSchema.safeParse({ ...validRegister, acceptedTerms: false });
    expect(result.success).toBe(false);
    if (!result.success) {
      expect(firstError(result.error)).toContain("Aceite os termos");
    }
  });

  it("rejeita campos desconhecidos", () => {
    const result = registerSchema.safeParse({ ...validRegister, role: "admin" });
    expect(result.success).toBe(false);
  });

  it("valida login e formato do código TOTP", () => {
    const base = { email: "demo@consultor.finance", password: "Demo@12345" };
    expect(loginSchema.safeParse({ ...base, totp: "123456" }).success).toBe(true);
    expect(loginSchema.safeParse({ ...base, totp: "12a456" }).success).toBe(false);
    expect(loginSchema.safeParse({ ...base, recoveryCode: "ABCDE-23456" }).success).toBe(true);
  });

  it("converte valores monetários e rejeita valores negativos", () => {
    const parsed = transactionSchema.parse({ description: "Café", amount: "12.5" });
    expect(parsed.amount).toBe(12.5);
    expect(parsed.type).toBe("EXPENSE");
    expect(transactionSchema.safeParse({ description: "X", amount: -1 }).success).toBe(false);
  });

  it("limita o lote de importação a 5000 linhas", () => {
    const row = { date: "2026-01-01", description: "Teste", amount: 10 };
    expect(importBatchSchema.safeParse({ source: "CSV", rows: [row] }).success).toBe(true);
    const overflow = Array.from({ length: 5001 }, () => row);
    expect(importBatchSchema.safeParse({ source: "CSV", rows: overflow }).success).toBe(false);
  });
});
