import { describe, expect, it } from "vitest";
import {
  parseAmount,
  parseMoneyDirection,
  parseSignedAmount,
  tryParseMoney,
} from "@/lib/money";
import { safeNumber } from "@/lib/utils";
import { parseAmount as parseAmountFromFinance } from "@/lib/finance";

describe("fonte única de parsing monetário (src/lib/money.ts)", () => {
  it("interpreta formatos BRL/OFX válidos em centavos exatos", () => {
    expect(parseAmount("R$ 1.234,56")).toBe(1234.56);
    expect(parseAmount("1.234,56")).toBe(1234.56);
    expect(parseAmount("1234,56")).toBe(1234.56);
    expect(parseAmount("123456")).toBe(123456);
    expect(parseAmount("1.234")).toBe(1234);
    expect(parseAmount("1.234.567")).toBe(1234567);
    expect(parseAmount("1234.56")).toBe(1234.56);
    expect(parseAmount("5.38 D")).toBe(5.38);
    expect(parseSignedAmount("-1.234,56")).toBe(-1234.56);
    expect(parseSignedAmount("(1.234,56)")).toBe(-1234.56);
    expect(parseSignedAmount("1.234,56 D")).toBe(-1234.56);
    expect(parseSignedAmount("1.234,56 C")).toBe(1234.56);
    expect(parseSignedAmount("1.234,56-")).toBe(-1234.56);
    expect(parseSignedAmount("R$ -1.234,56")).toBe(-1234.56);
    expect(parseSignedAmount("R$ 1.234,56")).toBe(1234.56);
    expect(parseSignedAmount("2400C")).toBe(2400);
    expect(parseSignedAmount("80 D")).toBe(-80);
    expect(parseSignedAmount("0,00 C")).toBe(0);
  });

  it("rejeita espaços internos e separadores malformados sem multiplicar por 100", () => {
    for (const raw of [
      "5 38 D",
      "5, 38 D",
      "1 234,56",
      "5,3,8",
      "1.2.3,45",
      "1,234",
      "5.3800",
      "12,345",
      "abc5,38",
      "5,38x D",
    ]) {
      const parsed = tryParseMoney(raw);
      expect(parsed.ok, raw).toBe(false);
      expect(parsed.amount, raw).toBe(0);
      expect(parseSignedAmount(raw), raw).toBe(0);
      expect(parseAmount(raw), raw).toBe(0);
    }
    // Regressão exata do incidente: "5 38 D" jamais pode virar 538.
    expect(parseSignedAmount("5 38 D")).not.toBe(-538);
    expect(parseSignedAmount("5 38 D")).toBe(0);
  });

  it("expõe formato, direção, dígitos e centavos sem erro de ponto flutuante", () => {
    expect(tryParseMoney("1.183,26 D")).toMatchObject({
      ok: true,
      cents: 118326,
      signedCents: -118326,
      amount: 1183.26,
      signedAmount: -1183.26,
      direction: "debit",
      explicitDirection: "debit",
      hadDecimalSeparator: true,
      digits: "118326",
      format: "decimal-comma",
    });
    expect(tryParseMoney("538 D")).toMatchObject({
      ok: true,
      amount: 538,
      cents: 53800,
      negative: true,
      hadDecimalSeparator: false,
      digits: "538",
      format: "integer",
    });
    expect(tryParseMoney("2400C")).toMatchObject({
      ok: true,
      amount: 2400,
      direction: "credit",
      explicitDirection: "credit",
      hadDecimalSeparator: false,
      digits: "2400",
      format: "integer",
    });
    expect(parseMoneyDirection("1.234,56 D")).toBe("debit");
    expect(parseMoneyDirection("5.38")).toBe("credit");
    expect(tryParseMoney("")).toMatchObject({ ok: false, issue: "EMPTY" });
    expect(tryParseMoney("5 38 D").issue).toBe("INTERNAL_WHITESPACE");
    expect(tryParseMoney("1,2,3").issue).toBe("INVALID_FORMAT");
  });

  it("mantém wrappers de finance/utils usando o mesmo parser central", () => {
    expect(parseAmountFromFinance("R$ 1.234,56")).toBe(1234.56);
    expect(parseAmountFromFinance("1234,56")).toBe(1234.56);
    expect(safeNumber("R$ 1.234,56")).toBe(1234.56);
    expect(safeNumber("5 38 D", -1)).toBe(-1);
    expect(safeNumber("5 38", -1)).toBe(-1);
    expect(safeNumber("0.5")).toBe(0.5);
    expect(safeNumber("abc", 7)).toBe(7);
  });
});
