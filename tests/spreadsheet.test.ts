import { describe, expect, it } from "vitest";
import * as XLSX from "xlsx";
import {
  parseWorkbook,
  readSpreadsheet,
  type BinaryFileLike,
} from "@/lib/import/spreadsheet";

function fileFromBuffer(buffer: ArrayBuffer, name = "planilha.xlsx"): BinaryFileLike {
  return { name, arrayBuffer: async () => buffer };
}

function buildWorkbook(bookType: "xlsx" | "biff8" = "xlsx"): ArrayBuffer {
  const workbook = XLSX.utils.book_new();

  const conta = XLSX.utils.aoa_to_sheet([
    ["Resumo da conta"],
    ["Saldo em 31/01", 1000],
    ["Data", "Descrição", "Valor", "Tipo"],
    ["12/01/2026", "Padaria Central", "(25,90)", "D"],
    [new Date(2026, 0, 13), "Salário", 5000, "C"],
    ["14/01/2026", "Mercado", "100,00-", "D"],
  ]);
  XLSX.utils.book_append_sheet(workbook, conta, "Conta Corrente");

  const cartao = XLSX.utils.aoa_to_sheet([
    ["Data", "Estabelecimento", "Valor"],
    ["15/01/2026", "Notebook 3/10", -400],
    ["16/01/2026", "Farmácia", "(50,00)"],
  ]);
  XLSX.utils.book_append_sheet(workbook, cartao, "Cartão");

  XLSX.utils.book_append_sheet(workbook, XLSX.utils.aoa_to_sheet([[""]]), "Vazia");

  return XLSX.write(workbook, { type: "array", bookType }) as ArrayBuffer;
}

describe("leitura de planilhas Excel", () => {
  it("lê múltiplas abas, ignora abas vazias e encontra cabeçalho após resumo", async () => {
    const sheets = await readSpreadsheet(fileFromBuffer(buildWorkbook("xlsx")));

    expect(sheets.map((sheet) => sheet.name)).toEqual(["Conta Corrente", "Cartão"]);

    const parsed = parseWorkbook(sheets);
    expect(parsed.meta.sheets).toEqual(["Conta Corrente", "Cartão"]);
    expect(parsed.rows.length).toBeGreaterThanOrEqual(5);

    const padaria = parsed.rows.find((row) => row.description.includes("Padaria"));
    expect(padaria).toMatchObject({ date: "2026-01-12", amount: 25.9, direction: "debit" });
    expect(padaria?.description).toContain("[Conta Corrente]");

    const salario = parsed.rows.find((row) => row.description.includes("Salário"));
    expect(salario).toMatchObject({ date: "2026-01-13", amount: 5000, direction: "credit" });

    const mercado = parsed.rows.find((row) => row.description.includes("Mercado"));
    expect(mercado?.direction).toBe("debit");

    const notebook = parsed.rows.find((row) => row.description.includes("Notebook"));
    expect(notebook?.direction).toBe("debit");
    expect(notebook?.amount).toBe(400);
  });

  it("lê arquivos .xls (BIFF8)", async () => {
    const sheets = await readSpreadsheet(fileFromBuffer(buildWorkbook("biff8"), "planilha.xls"));
    const parsed = parseWorkbook(sheets);
    expect(parsed.rows.length).toBeGreaterThanOrEqual(5);
  });

  it("permite importar apenas as abas selecionadas", async () => {
    const sheets = await readSpreadsheet(fileFromBuffer(buildWorkbook("xlsx")));
    const parsed = parseWorkbook(sheets, { selectedSheets: ["Cartão"] });

    expect(parsed.meta.sheets).toEqual(["Cartão"]);
    expect(parsed.rows.every((row) => row.description.includes("Notebook") || row.description.includes("Farmácia"))).toBe(true);
  });

  it("converte datas seriais do Excel", async () => {
    const workbook = XLSX.utils.book_new();
    const sheet = XLSX.utils.aoa_to_sheet([
      ["Data", "Descrição", "Valor"],
      [45000, "Compra serial", 10],
      ["13/01/2026", "Compra texto", 20],
    ]);
    XLSX.utils.book_append_sheet(workbook, sheet, "Serie");
    const buffer = XLSX.write(workbook, { type: "array", bookType: "xlsx" }) as ArrayBuffer;

    const sheets = await readSpreadsheet(fileFromBuffer(buffer, "serie.xlsx"));
    const parsed = parseWorkbook(sheets);

    expect(parsed.rows).toHaveLength(2);
    expect(parsed.rows[0].date).toMatch(/^\d{4}-\d{2}-\d{2}$/);
  });
});
