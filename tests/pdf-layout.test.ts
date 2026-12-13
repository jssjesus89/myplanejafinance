import { describe, expect, it } from "vitest";
import {
  inferReferenceDate,
  isBalanceOnlyLine,
  isNoiseLine,
  mergeTransactionBlocks,
  parseDateWithReference,
  reconstructLayout,
  splitFutureLines,
  type PdfTextItem,
} from "@/lib/import/layout";
import { parsePdfText } from "@/lib/import/parse";

const item = (str: string, x: number, y: number): PdfTextItem => ({ str, x, y, width: 40 });

describe("reconstrução espacial de PDF", () => {
  it("agrupa itens da mesma linha e ordena por X em layout de 1 coluna", () => {
    const layout = reconstructLayout(
      [
        item("12/01/2026", 40, 700),
        item("PADARIA CENTRAL", 110, 700.8),
        item("-25,90", 430, 699.5),
        item("13/01/2026", 40, 680),
        item("SALARIO", 110, 680),
        item("5.000,00", 430, 680),
      ],
      { pageWidth: 600 },
    );

    expect(layout.columns).toBe(1);
    expect(layout.lines[0]).toBe("12/01/2026 PADARIA CENTRAL -25,90");
    expect(layout.lines[1]).toBe("13/01/2026 SALARIO 5.000,00");
  });

  it("detecta e ordena duas colunas lado a lado", () => {
    const items: PdfTextItem[] = [
      item("12/01 COMPRA A", 40, 700),
      item("-100,00", 200, 700),
      item("13/01 COMPRA B", 40, 680),
      item("-200,00", 200, 680),
      item("14/01 COMPRA C", 40, 660),
      item("-300,00", 200, 660),
      item("15/01 COMPRA D", 350, 700),
      item("-400,00", 520, 700),
      item("16/01 COMPRA E", 350, 680),
      item("-500,00", 520, 680),
      item("17/01 COMPRA F", 350, 660),
      item("-600,00", 520, 660),
    ];

    const layout = reconstructLayout(items, { pageWidth: 600 });
    expect(layout.columns).toBe(2);
    expect(layout.entries[0].column).toBe(0);
    expect(layout.entries.at(-1)?.column).toBe(1);
    expect(layout.lines).toHaveLength(6);
    expect(layout.lines[0]).toContain("COMPRA A");
    expect(layout.lines[3]).toContain("COMPRA D");
  });

  it("une transação quebrada em várias linhas", () => {
    expect(
      mergeTransactionBlocks(["12/01/2026 PADARIA", "CENTRAL", "LTDA", "-25,90"]),
    ).toEqual(["12/01/2026 PADARIA CENTRAL LTDA -25,90"]);
  });

  it("une quando o valor aparece antes da data", () => {
    expect(mergeTransactionBlocks(["-25,90", "12/01/2026 PADARIA"])).toEqual([
      "12/01/2026 PADARIA -25,90",
    ]);
  });

  it("ignora linhas de saldo diário acumulado", () => {
    expect(isBalanceOnlyLine("12/01/2026 1.234,56")).toBe(true);
    expect(isBalanceOnlyLine("12/01/2026 saldo do dia 1.234,56")).toBe(true);
    expect(isBalanceOnlyLine("12/01/2026 PADARIA -25,90")).toBe(false);
  });

  it("ignora blocos legais, SAC e simulações", () => {
    expect(isNoiseLine("Ficha de compensação")).toBe(true);
    expect(isNoiseLine("Central de atendimento SAC 0800")).toBe(true);
    expect(isNoiseLine("Simulação de parcelamento da fatura")).toBe(true);
    expect(isNoiseLine("12/01 PADARIA CENTRAL -25,90")).toBe(false);
  });

  it("separa lançamentos futuros das movimentações efetivadas", () => {
    const { effective, future } = splitFutureLines([
      "12/01 PADARIA -25,90",
      "Lançamentos futuros",
      "20/01 Netflix -55,90",
      "Total",
      "13/01 Salário 5.000,00",
    ]);

    expect(effective).toEqual(["12/01 PADARIA -25,90", "13/01 Salário 5.000,00"]);
    expect(future).toEqual(["20/01 Netflix -55,90"]);
  });
});

describe("inferência de ano em datas DD/MM", () => {
  it("extrai a data de referência do cabeçalho", () => {
    const text = ["Fatura de cartão", "Vencimento: 05/01/2026", "Compras:"].join("\n");
    expect(inferReferenceDate(text)).toBe("2026-01-05");
  });

  it("recua um ano na virada dez/jan", () => {
    expect(parseDateWithReference("28/12", "2026-01-05")).toBe("2025-12-28");
    expect(parseDateWithReference("03/01", "2026-01-05")).toBe("2026-01-03");
  });

  it("mantém o ano quando a data possui ano explícito", () => {
    expect(parseDateWithReference("28/12/2024", "2026-01-05")).toBe("2024-12-28");
  });

  it("aplica a inferência no parse de fatura sem ano", () => {
    const text = [
      "Fatura de cartão",
      "Vencimento: 05/01/2026",
      "28/12 COMPRA DEZEMBRO -100,00",
      "03/01 COMPRA JANEIRO -50,00",
    ].join("\n");

    const parsed = parsePdfText(text);
    expect(parsed.rows.map((row) => row.date)).toEqual(["2025-12-28", "2026-01-03"]);
  });

  it("separa lançamentos futuros no parse de PDF", () => {
    const text = [
      "12/01/2026 PADARIA -25,90",
      "Lançamentos futuros",
      "20/01/2026 NETFLIX -55,90",
      "Total",
    ].join("\n");

    const parsed = parsePdfText(text);
    expect(parsed.rows).toHaveLength(1);
    expect(parsed.rows[0].description).toContain("PADARIA");
    expect(parsed.futureRows).toHaveLength(1);
    expect(parsed.futureRows?.[0].description).toContain("NETFLIX");
  });
});
