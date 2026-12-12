import { describe, expect, it } from "vitest";
import { generateRecoveryCodes, hashRecoveryCode, normalizeRecoveryCode } from "@/lib/auth/recovery";

describe("códigos de recuperação 2FA", () => {
  it("gera 10 códigos no formato XXXXX-XXXXX", () => {
    const codes = generateRecoveryCodes(10);
    expect(codes).toHaveLength(10);
    for (const code of codes) expect(code).toMatch(/^[A-Z2-9]{5}-[A-Z2-9]{5}$/);
    expect(new Set(codes).size).toBe(10);
  });

  it("normaliza separadores e caixa", () => {
    expect(normalizeRecoveryCode("abcde-23456")).toBe("ABCDE23456");
    expect(normalizeRecoveryCode("ABCDE 23456")).toBe("ABCDE23456");
  });

  it("gera hash determinístico e insensível a formato", () => {
    const a = hashRecoveryCode("user-1", "ABCDE-23456");
    const b = hashRecoveryCode("user-1", "abcde 23456");
    expect(a).toBe(b);
    expect(a).toMatch(/^[a-f0-9]{64}$/);
  });

  it("escopa o hash por usuário", () => {
    expect(hashRecoveryCode("user-1", "ABCDE-23456")).not.toBe(
      hashRecoveryCode("user-2", "ABCDE-23456"),
    );
  });
});
