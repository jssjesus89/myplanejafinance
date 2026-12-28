import { describe, expect, it } from "vitest";
import {
  getBiQaSuggestions,
  parseBiQuestion,
  sanitizeBiSearch,
  type BiQaCatalog,
} from "@/lib/bi/qa-parser";
import { biFiltersSchema, createDefaultBiFilters } from "@/lib/bi/filter-schema";

const CATALOG: BiQaCatalog = {
  accounts: [
    { id: "acc-1", alias: "Conta 01" },
    { id: "acc-2", alias: "Conta 02" },
  ],
  categories: [
    { id: "cat-food", slug: "alimentacao", label: "Alimentação" },
    { id: "cat-salary", slug: "salario", label: "Salário e Proventos" },
    { id: "cat-uber", slug: "deslocamento-uber", label: "Deslocamento Uber" },
  ],
  months: ["2026-07", "2026-08", "2026-09"],
  currentMonth: "2026-09",
};

describe("Q&A estruturado local — parser determinístico e seguro", () => {
  it("interpreta tokens suportados e devolve filtros válidos no Zod strict", () => {
    const result = parseBiQuestion(
      'tipo:saida categoria:alimentacao conta:"Conta 01" valor:>500 periodo:ultimos-3-meses escopo:pessoal manual:sim',
      CATALOG,
    );
    expect(result.ok).toBe(true);
    expect(result.errors).toEqual([]);
    expect(result.filters).toMatchObject({
      types: ["EXPENSE"],
      categories: ["cat-food"],
      accounts: ["acc-1"],
      amountRangeCents: { min: 50001, max: null },
      months: ["2026-07", "2026-08", "2026-09"],
      scopes: ["PERSONAL"],
      manualOnly: true,
    });
    expect(biFiltersSchema.safeParse(result.filters).success).toBe(true);
    expect(result.applied.map((item) => item.key)).toEqual(
      expect.arrayContaining(["type", "category", "account", "amount", "month", "scope", "manual"]),
    );
    // Campo extra nunca atravessa o schema estrito.
    expect(Object.keys(result.filters).sort()).toEqual(Object.keys(createDefaultBiFilters()).sort());
  });

  it("suporta sinônimos em inglês, múltiplos valores e periodo:mes-atual", () => {
    const result = parseBiQuestion(
      "type:income category:salario account:Conta 02 scope:professional period:current-month value:<=1000",
      CATALOG,
    );
    expect(result.ok).toBe(true);
    const quoted = parseBiQuestion(
      'type:income category:salario conta:"Conta 02" escopo:profissional periodo:mes-atual',
      CATALOG,
    );
    expect(quoted.ok).toBe(true);
    expect(quoted.filters.accounts).toEqual(["acc-2"]);
    expect(quoted.filters.scopes).toEqual(["PROFESSIONAL"]);
    expect(result.ok).toBe(true);
    expect(result.filters).toMatchObject({
      types: ["INCOME"],
      categories: ["cat-salary"],
      accounts: ["acc-2"],
      scopes: ["PROFESSIONAL"],
      months: ["2026-09"],
      amountRangeCents: { min: null, max: 100000 },
    });

    const multiType = parseBiQuestion("tipo:saida tipo:transferencia", CATALOG);
    expect(multiType.ok).toBe(true);
    expect(multiType.filters.types).toEqual(["EXPENSE", "TRANSFER"]);
  });

  it("rejeita chaves desconhecidas, valores inválidos e mantém os filtros base intactos", () => {
    const base = createDefaultBiFilters();
    base.categories = ["cat-food"];

    const unknownKey = parseBiQuestion("foo:bar", CATALOG, base);
    expect(unknownKey.ok).toBe(false);
    expect(unknownKey.errors.some((error) => error.startsWith("bi.qa.error.unknownToken"))).toBe(true);
    expect(unknownKey.filters).toEqual(base);

    const badType = parseBiQuestion("tipo:qualquer", CATALOG, base);
    expect(badType.ok).toBe(false);
    expect(badType.errors).toContain("bi.qa.error.type");

    const badCategory = parseBiQuestion("categoria:nao-existe", CATALOG, base);
    expect(badCategory.ok).toBe(false);
    expect(badCategory.errors).toContain("bi.qa.error.category");

    const badAccount = parseBiQuestion("conta:Conta 99", CATALOG, base);
    expect(badAccount.ok).toBe(false);
    expect(badAccount.errors).toContain("bi.qa.error.account");

    const badPeriod = parseBiQuestion("periodo:ontem", CATALOG, base);
    expect(badPeriod.ok).toBe(false);
    expect(badPeriod.errors).toContain("bi.qa.error.period");

    const invertedRange = parseBiQuestion("valor:>1000 valor:<500", CATALOG, base);
    expect(invertedRange.ok).toBe(false);
    expect(invertedRange.errors).toContain("bi.qa.error.amount");

    const extraProps = parseBiQuestion("tipo:saida", {
      ...CATALOG,
      extra: "não pode vazar",
    } as BiQaCatalog);
    expect(extraProps.ok).toBe(true);
    expect(biFiltersSchema.safeParse(extraProps.filters).success).toBe(true);
    expect(extraProps.filters).not.toHaveProperty("extra");
  });

  it("sanitiza payloads maliciosos/XSS sem executar nem vazar HTML", () => {
    expect(sanitizeBiSearch('<script>alert("x")</script>')).not.toMatch(/[<>"'`]/);
    expect(sanitizeBiSearch("  café   com   leite  ")).toBe("café com leite");
    expect(sanitizeBiSearch("x".repeat(200)).length).toBeLessThanOrEqual(80);

    const xss = parseBiQuestion('<script>alert("xss")</script>', CATALOG);
    expect(xss.ok).toBe(true);
    expect(xss.filters.search).not.toMatch(/[<>"`]/);
    expect(xss.filters.search).toContain("script");

    const xssToken = parseBiQuestion("texto:\"><img src=x onerror=alert(1)>", CATALOG);
    expect(xssToken.ok).toBe(true);
    expect(xssToken.filters.search).not.toMatch(/[<>"']/);
    expect(JSON.stringify(xssToken.filters)).not.toContain("<img");

    const badAmount = parseBiQuestion("valor:><script>", CATALOG);
    expect(badAmount.ok).toBe(false);
    expect(badAmount.errors).toContain("bi.qa.error.amount");

    const unknownTokenXss = parseBiQuestion("tipo:saida foo:<svg/onload=alert(1)>", CATALOG);
    expect(unknownTokenXss.ok).toBe(false);
    expect(unknownTokenXss.errors.some((error) => error.startsWith("bi.qa.error.unknownToken"))).toBe(true);
    expect(JSON.stringify(unknownTokenXss.errors)).not.toContain("<svg");
  });

  it("fornece sugestões determinísticas de autocomplete", () => {
    const all = getBiQaSuggestions(CATALOG);
    expect(all.length).toBeGreaterThan(4);
    expect(all).toContain("tipo:saida");
    expect(all.some((item) => item.startsWith("categoria:"))).toBe(true);
    const filtered = getBiQaSuggestions(CATALOG, "tipo:");
    expect(filtered.every((item) => item.startsWith("tipo:"))).toBe(true);
  });
});
