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

  it("usa fallback Outros quando não reconhece despesa genérica", () => {
    const result = categorize({ description: "ZZZ QQQ WWW", amount: 10 });
    expect(result.categorySlug).toBe("outros");
    expect(result.categoryName).toBe("Outros");
    expect(result.matchedBy).toBe("fallback");
  });

  it("marca refeição fora da RMSP como reembolsável", () => {
    const result = categorize({ description: "RESTAURANTE CAMPINAS", amount: 120 });
    expect(result.isReimbursable).toBe(true);
    expect(result.matchedBy).toBe("reimbursement");
  });

  it("marca hospedagem, combustível e pedágio fora da RMSP", () => {
    expect(categorize({ description: "HOTEL CAMPINAS", amount: 300 }).isReimbursable).toBe(true);
    expect(categorize({ description: "POSTO IPIRANGA CAMPINAS", amount: 250 }).isReimbursable).toBe(
      true,
    );
    expect(categorize({ description: "PEDAGIO RODOVIA CAMPINAS", amount: 12 }).isReimbursable).toBe(
      true,
    );
  });

  it("não reembolsa refeição dentro da RMSP", () => {
    const result = categorize({ description: "RESTAURANTE SAO PAULO", amount: 80 });
    expect(result.isReimbursable).toBe(false);
  });
});
