import { describe, expect, it } from "vitest";
import { categorize, detectOutsideRmsp, normalizeMerchantKey } from "@/lib/categorizer";

describe("categorizador", () => {
  it("normaliza o estabelecimento removendo números e símbolos", () => {
    expect(normalizeMerchantKey("UBER *TRIP 1234")).toBe("uber trip");
  });

  it("classifica Uber como deslocamento e reembolsável", () => {
    const result = categorize({ description: "UBER TRIP SAO PAULO", amount: 32.9 });
    expect(result.categorySlug).toBe("deslocamento-uber");
    expect(result.isReimbursable).toBe(true);
  });

  it("detecta cidade fora da RMSP", () => {
    expect(detectOutsideRmsp("HOTEL CAMPINAS")).toBe("campinas");
  });

  it("marca viagem fora da RMSP como reembolsável", () => {
    const result = categorize({ description: "RESTAURANTE BELO HORIZONTE", amount: 80 });
    expect(result.isReimbursable).toBe(true);
    expect(result.matchedBy).toBe("reimbursement");
  });

  it("respeita regra aprendida por comerciante", () => {
    const result = categorize({
      description: "PADARIA CENTRAL",
      amount: 12,
      merchantRules: [
        {
          merchantKey: "padaria central",
          categorySlug: "alimentacao",
          isReimbursable: false,
          hits: 4,
        },
      ],
    });
    expect(result.categorySlug).toBe("alimentacao");
    expect(result.matchedBy).toBe("rule");
    expect(result.confidence).toBeGreaterThan(0.9);
  });

  it("usa fallback quando não reconhece", () => {
    const result = categorize({ description: "ZZZ QQQ WWW", amount: 10 });
    expect(result.categorySlug).toBe("compras-outros");
    expect(result.matchedBy).toBe("fallback");
  });
});
