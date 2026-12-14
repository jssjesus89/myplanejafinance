import { describe, expect, it } from "vitest";
import { parsePdfText } from "@/lib/import/parse";
import { parseBankStatement } from "@/lib/import/bank-statement";
import { parseCreditCard } from "@/lib/import/credit-card";
import { reconstructLayout, type PdfTextItem } from "@/lib/import/layout";

function twoColumnItems(): PdfTextItem[] {
  const items: PdfTextItem[] = [];
  const left = [
    ["29/10", "DL*UberRides", "23,68"],
    ["31/10", "AUTO CENTER", "100,00"],
    ["02/11", "CANTINA DO LUIZ", "141,75"],
    ["03/11", "UBER * PENDING", "79,64"],
    ["05/11", "GOOGLE YOUTUBE", "26,90"],
  ];
  const right = [
    ["29/10", "DL*UberRides", "30,00"],
    ["31/10", "AUTO POSTO", "78,06"],
    ["04/11", "PAGPOS BAR", "78,10"],
    ["05/11", "RECANTO", "132,99"],
    ["06/11", "UBER * PENDING", "53,06"],
  ];
  left.forEach(([date, description, value], index) => {
    const y = 700 - index * 18;
    items.push({ str: date, x: 133, y });
    items.push({ str: description, x: 148, y });
    items.push({ str: value, x: 250, y });
  });
  right.forEach(([date, description, value], index) => {
    const y = 700 - index * 18;
    items.push({ str: date, x: 351, y });
    items.push({ str: description, x: 366, y });
    items.push({ str: value, x: 470, y });
  });
  return items;
}

describe("layouts reais de fatura (duas colunas)", () => {
  it("separa pagamentos à esquerda e compras à direita", () => {
    const layout = reconstructLayout(twoColumnItems(), { pageWidth: 595 });
    expect(layout.columns).toBe(2);
    const parsed = parsePdfText(layout.lines.join("\n"), "PDF", {
      referenceDate: "2026-12-03",
    });
    expect(parsed.rows).toHaveLength(10);
    expect(parsed.rows.map((row) => row.date)).toContain("2026-10-29");
    expect(parsed.rows.some((row) => row.description.includes("CANTINA"))).toBe(true);
    expect(parsed.rows.some((row) => row.description.includes("AUTO POSTO"))).toBe(true);
  });

  it("ignora resumo, vencimento, boleto e linhas só com valores", () => {
    const text = [
      "Pagamento efetuado em 04/11/2026 -3.989,48",
      "Vencimento: 03/12/2026 Lançamentos atuais 4.565,95",
      "Previsão próx. Fechamento: 27/12/2026 = Total desta fatura 4.667,32",
      "R$ 4.667,32 03/12/2026 R$ 9.018,00",
      "02/11 CANTINA DO LUIZ 141,75",
    ].join("\n");
    const parsed = parsePdfText(text, "PDF", { referenceDate: "2026-12-03" });
    expect(parsed.rows).toHaveLength(1);
    expect(parsed.rows[0].description).toContain("CANTINA");
  });

  it("lê fatura e usa o total desta fatura (não o anterior) e o CET", () => {
    const text = [
      "Total da fatura anterior 3.989,48",
      "Pagamento efetuado em 04/11/2026 -3.989,48",
      "Postagem: 26/11/2026",
      "Vencimento: 03/12/2026 Lançamentos atuais 4.565,95",
      "Previsão próx. Fechamento: 27/12/2026",
      "Total desta fatura 4.667,32",
      "Limite total de crédito 9.018,00",
      "Limite total utilizado 5.599,70",
      "Limite disponível 3.418,30",
      "Total para próximas faturas 800,18",
      "Juros: 16,01% am - 476,71% aa CET: 16,12% am - 515,92% aa",
      "02/11 CANTINA DO LUIZ 141,75",
    ].join("\n");
    const parsed = parsePdfText(text, "PDF", { referenceDate: "2026-12-03" });
    const output = parseCreditCard({ rows: parsed.rows, text });
    expect(output.metadata.creditCard?.invoiceTotal).toBeCloseTo(4_667.32, 2);
    expect(output.metadata.creditCard?.totalPurchasesAmount).toBeCloseTo(141.75, 2);
    expect(output.metadata.creditCard?.creditLimit).toBeCloseTo(9_018, 2);
    expect(output.metadata.creditCard?.creditLimitUsed).toBeCloseTo(5_599.7, 2);
    expect(output.metadata.creditCard?.creditLimitAvailable).toBeCloseTo(3_418.3, 2);
    expect(output.metadata.creditCard?.openingDate).toBe("2026-10-27");
    expect(output.metadata.creditCard?.closingDate).toBe("2026-11-26");
    expect(output.metadata.creditCard?.nextClosingDate).toBe("2026-12-27");
    expect(output.metadata.creditCard?.dueDate).toBe("2026-12-03");
    expect(output.metadata.creditCard?.futureInstallmentsTotal).toBeCloseTo(800.18, 2);
    expect(output.metadata.creditCard?.cetMonthly).toBeCloseTo(0.1612, 4);
    expect(output.metadata.creditCard?.cetAnnual).toBeCloseTo(5.1592, 4);
  });
});

describe("extrato bancário com limites em linha separada", () => {
  it("usa o limite total contratado, não o disponível", () => {
    const text = [
      "Saldo em conta R$ -2.204,76",
      "Limite da Conta utilizado Limite da Conta disponível Limite da Conta total*",
      "R$ 2.204,76 R$ 12.015,24 R$ 14.220,00",
      "10/12/2026 PIX RECEBIDO MARIO 1.000,00",
    ].join("\n");
    const parsed = parsePdfText(text, "PDF", { referenceDate: "2026-12-13" });
    const output = parseBankStatement({ rows: parsed.rows, text });
    expect(output.metadata.bank?.closingBalance).toBeCloseTo(-2_204.76, 2);
    expect(output.metadata.bank?.overdraftLimit).toBeCloseTo(14_220, 2);
    expect(output.metadata.bank?.overdraftUsed).toBeCloseTo(2_204.76, 2);
    expect(output.metadata.bank?.extraIncome).toBeCloseTo(1_000, 2);
    expect(output.rows[0].direction).toBe("credit");
  });
});
