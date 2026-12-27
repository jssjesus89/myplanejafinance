import { describe, expect, it } from "vitest";
import { parseCaixaBankStatement } from "@/lib/import/caixa-bank-statement";
import { parseCsv } from "@/lib/import/parse";
import { parseBankStatementDocument, selectBankStatementAdapter } from "@/lib/import/statement-engine";
import type { ParserContext } from "@/lib/import/types";

function contextFromCsv(csv: string, fileName = "extrato.csv"): ParserContext {
  const parsed = parseCsv(csv);
  return {
    rows: parsed.rows,
    futureRows: parsed.futureRows,
    text: parsed.text ?? csv,
    fileName,
    statementTable: parsed.statementTable,
    rawTables: parsed.rawTables,
    source: "CSV",
  };
}

/**
 * Fixture 100% sintética espelhando o layout CAIXA "Extrato por período"
 * (1 página, 7 colunas, `SALDO ANTERIOR` com valor em linha posterior).
 */
const CAIXA_HEADER = [
  "CAIXA",
  "Extrato por período",
  "Cliente",
  " | TITULAR EXEMPLO DA SILVA",
  "",
  "Conta",
  " | 0000/3701.000000000000-0",
  "",
  "Data",
  " | 18/12/2026-22:52",
  "",
  "Mês",
  " | Agosto",
  "",
  "Período dos lançamentos",
  " | 01/08/2026 até 31/08/2026",
  "",
  "Lançamentos Nr. Doc Histórico/Complemento Favorecido CPF/CNPJ Valor Saldo",
];

const CAIXA_ROWS = [
  "24/08/2026-00:00:00 000000 SALDO DIA 0,00 C 89,53 C",
  "23/08/2026- 20:06:09 232006 CRED PIX CHAVE Pessoa Exemplo A ***111.222*** 45,00 C 89,53 C",
  "23/08/2026 13:08:28 231308 DEB PIX QR COD EST Pessoa Exemplo B *** 333.444*** 18,00 D 44,53 C",
  "22/08/2026-17:17:13 221717 DEB PIX OR COD DIN Pessoa Exemplo C ***555.666*** 24,98 D 62,53 C",
  "28/08/2026-00:00:00 000000 SALDO DIA 0,00 C 84,15 C",
  "28/08/2026-08:01:13 280801 DEB PIX QR COD DIN Supermercado Exemplo **123.456/0*** 5,38 D 84,15 C",
];

const CAIXA_FOOTER = [
  "",
  "SALDO ANTERIOR",
  "#PESSOAL",
  "R$ 87,51 C",
  "Alô CAIXA: 4004 0104 (Capitais e Regiões Metropolitanas)",
  "SAC CAIXA: 0800 726 0101",
  "Ouvidoria: 0800 725 7474",
];

function fixtureWithLastValue(value: string) {
  const rows = CAIXA_ROWS.map((line) =>
    line.includes("28/08/2026-08:01:13") ? line.replace("5,38 D", value) : line,
  );
  return [...CAIXA_HEADER, ...rows, ...CAIXA_FOOTER].join("\n");
}

describe("incidente CAIXA — 5,38 D jamais vira R$ 538,00", () => {
  it("lê o extrato sintético literal: saldo anterior em linha posterior, elo corrente linha a linha e total R$ 48,36", () => {
    const output = parseCaixaBankStatement({
      rows: [],
      text: fixtureWithLastValue("5,38 D"),
      source: "PDF",
    });
    expect(output.rows).toHaveLength(4);
    expect(output.rows.map((row) => row.amount)).toEqual([24.98, 18, 45, 5.38]);
    expect(output.rows[3]).toMatchObject({
      date: "2026-08-28",
      amount: 5.38,
      direction: "debit",
      paymentMethod: "PIX",
    });
    expect(output.metadata.bank).toMatchObject({
      openingBalance: 87.51,
      closingBalance: 84.15,
      balanceVerified: true,
      totalIncome: 45,
      totalExpenses: 48.36,
    });
    expect(output.warnings).toEqual([]);
    expect(output.rows.reduce((acc, row) => acc + row.amount, 0)).toBeCloseTo(93.36, 2);
  });

  it("recupera 5,38 pela cadeia de saldos quando o OCR/PDF perde a vírgula (`538 D`, `5 38 D`, `5, 38 D`)", () => {
    for (const corrupted of ["538 D", "5 38 D", "5, 38 D"]) {
      const output = parseCaixaBankStatement({
        rows: [],
        text: fixtureWithLastValue(corrupted),
        source: "PDF",
      });
      const target = output.rows.find((row) => row.date === "2026-08-28")!;
      expect(target.amount, corrupted).toBe(5.38);
      expect(target.direction, corrupted).toBe("debit");
      expect(output.metadata.bank?.balanceVerified, corrupted).toBe(true);
      expect(output.metadata.bank?.totalExpenses, corrupted).toBeCloseTo(48.36, 2);
      expect(output.metadata.bank?.openingBalance, corrupted).toBeCloseTo(87.51, 2);
      expect(output.metadata.bank?.closingBalance, corrupted).toBeCloseTo(84.15, 2);
      expect(
        output.rows.some((row) => row.amount === 538),
        corrupted,
      ).toBe(false);
      expect(
        output.warnings.some((warning) => /Divergência de saldo/.test(warning)),
        corrupted,
      ).toBe(false);
    }
    const repaired = parseCaixaBankStatement({
      rows: [],
      text: fixtureWithLastValue("538 D"),
      source: "PDF",
    });
    expect(repaired.warnings).toEqual(
      expect.arrayContaining([expect.stringMatching(/conferência de saldo corrente/i)]),
    );
  });

  it("não repara silenciosamente divergência que não corresponde à perda de vírgula: marca saldo não verificado e warning", () => {
    const output = parseCaixaBankStatement({
      rows: [],
      text: fixtureWithLastValue("53,80 D"),
      source: "PDF",
    });
    const target = output.rows.find((row) => row.date === "2026-08-28")!;
    expect(target.amount).toBe(53.8);
    expect(output.metadata.bank?.balanceVerified).toBe(false);
    expect(output.warnings.some((warning) => /Divergência de saldo corrente/.test(warning))).toBe(
      true,
    );
    expect(output.warnings.some((warning) => /Divergência de saldo no extrato/.test(warning))).toBe(
      true,
    );
  });

  it("aplica a mesma conferência em tabela estruturada (PDF 7 colunas ou CSV CAIXA)", () => {
    const table = [
      ["Data", "Nr. Doc", "Histórico/Complemento", "Favorecido", "CPF/CNPJ", "Valor", "Saldo"],
      ["24/08/2026-00:00:00", "000000", "SALDO DIA", "", "", "0,00 C", "89,53 C"],
      ["23/08/2026- 20:06:09", "232006", "CRED PIX CHAVE", "Pessoa Exemplo A", "***111.222***", "45,00 C", "89,53 C"],
      ["23/08/2026 13:08:28", "231308", "DEB PIX QR COD EST", "Pessoa Exemplo B", "*** 333.444***", "18,00 D", "44,53 C"],
      ["22/08/2026-17:17:13", "221717", "DEB PIX OR COD DIN", "Pessoa Exemplo C", "***555.666***", "24,98 D", "62,53 C"],
      ["28/08/2026-00:00:00", "000000", "SALDO DIA", "", "", "0,00 C", "84,15 C"],
      ["28/08/2026-08:01:13", "280801", "DEB PIX QR COD DIN", "Supermercado Exemplo", "**123.456/0***", "538 D", "84,15 C"],
    ];
    const output = parseCaixaBankStatement({
      rows: [],
      text: fixtureWithLastValue("5,38 D"),
      source: "PDF",
      statementTable: table,
    });
    const target = output.rows.find((row) => row.date === "2026-08-28")!;
    expect(target.amount).toBe(5.38);
    expect(target.direction).toBe("debit");
    expect(output.metadata.bank?.balanceVerified).toBe(true);
    expect(output.metadata.bank?.totalExpenses).toBeCloseTo(48.36, 2);

    const csv = [
      "CAIXA",
      "Extrato por período",
      "Cliente: TITULAR EXEMPLO DA SILVA",
      "Conta: 0000/3701.000000000000-0",
      "Mês: AGOSTO",
      "Período dos lançamentos: 01/08/2026 a 31/08/2026",
      "SALDO ANTERIOR: R$ 87,51 C",
      "Data Mov.;Nr. Doc;Histórico/Complemento;Favorecido;CPF/CNPJ;Valor;Saldo",
      "22/08/2026 - 17:17:13;221717;DEB PIX OR COD DIN;Pessoa Exemplo C;***555.666***;24,98 D;62,53 C",
      "23/08/2026 - 13:08:28;231308;DEB PIX QR COD EST;Pessoa Exemplo B;*** 333.444***;18,00 D;44,53 C",
      "23/08/2026 - 20:06:09;232006;CRED PIX CHAVE;Pessoa Exemplo A;***111.222***;45,00 C;89,53 C",
      "28/08/2026 - 08:01:13;280801;DEB PIX QR COD DIN;Supermercado Exemplo;**123.456/0***;538 D;84,15 C",
    ].join("\n");
    const context = contextFromCsv(csv, "caixa-sintetico.csv");
    expect(selectBankStatementAdapter(context).adapterId).toBe("caixa-bank-statement");
    const parsedCsv = parseBankStatementDocument(context);
    expect(parsedCsv.rows.find((row) => row.date === "2026-08-28")?.amount).toBe(5.38);
    expect(parsedCsv.metadata.bank?.balanceVerified).toBe(true);
  });
});
