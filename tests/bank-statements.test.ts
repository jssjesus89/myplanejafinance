import { describe, expect, it } from "vitest";
import {
  BANK_PROFILES,
  detectBankCodeFromText,
  detectBankProfile,
  getBankProfileById,
} from "@/lib/import/bank-profiles";
import { parseBankStatement } from "@/lib/import/bank-statement";
import {
  caixaBankStatementScore,
  isSameHolderTransfer,
  parseCaixaBankStatement,
} from "@/lib/import/caixa-bank-statement";
import {
  computeGenericStatementConfidence,
  inspectManualTable,
  isStatementNoiseDescription,
  normalizeStatementRowOrder,
  parseManualStatementMatrix,
  validateStatementBalance,
} from "@/lib/import/generic-bank-statement";
import { reconstructStatementTable, type PdfTextItem } from "@/lib/import/layout";
import { parseCsv, parseOfx, parsePdfText } from "@/lib/import/parse";
import { OCR_PDF_MAX_DIMENSION, OCR_PDF_SCALE } from "@/lib/import/ocr";
import {
  describeStatementArchitecture,
  listBankStatementAdapters,
  parseBankStatementDocument,
  selectBankStatementAdapter,
} from "@/lib/import/statement-engine";
import type { ParserContext, RawRow } from "@/lib/import/types";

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

function contextFromOfx(ofx: string): ParserContext {
  const parsed = parseOfx(ofx);
  return {
    rows: parsed.rows,
    text: parsed.text ?? ofx,
    fileName: "extrato.ofx",
    source: "OFX",
  };
}

// ---------------------------------------------------------------------------
// Fixtures 100% sintéticas (nenhum dado real ou derivado de documento real)
// ---------------------------------------------------------------------------

const ITAU_GOLDEN_TEXT = [
  "Itaú Uniclass — Extrato de conta corrente",
  "Saldo em conta R$ -2.204,76",
  "Limite da Conta utilizado Limite da Conta disponível Limite da Conta total*",
  "R$ 2.204,76 R$ 12.015,24 R$ 14.220,00",
  "PIX RECEBIDO SALARIO 6.000,00",
  "PIX ENVIADO FORNECEDOR 200,00",
  "DEBITO AUTOMATICO NETFLIX 55,90",
  "SEGURO PRESTAMISTA 89,90",
  "JUROS CHEQUE ESPECIAL 130,00",
  "IOF SOBRE JUROS 2,50",
  "10/12/2026 PIX RECEBIDO MARIO 1.000,00",
  "11/12/2026 PIX ENVIADO FORNECEDOR -200,00",
  "Lançamentos futuros",
  "15/12/2026 PIX AGENDADO FORNECEDOR 350,00",
].join("\n");

const CAIXA_FLAT_TEXT = [
  "CAIXA",
  "Extrato por período",
  "Cliente: CLIENTE TESTE DA SILVA",
  "Conta: 9999/1234.000000000001-9",
  "Data 31/12/2026 - 18:00",
  "Mês DEZEMBRO",
  "Período dos lançamentos 01/12/2026 a 31/12/2026",
  "SALDO ANTERIOR R$ 1.000,00 C",
  "Lançamentos",
  "Data Mov. Nr. Doc Histórico/Complemento Favorecido CPF/CNPJ Valor Saldo",
  "31/12/2026 - 00:00:00 000000 SALDO DIA 0,00 C 2.000,00 C",
  "20/12/2026 - 14:00:00 171160 PIX ENVIADO OUTRA PESSOA QUALQUER ***.111.222-** 100,00 D 2.000,00 C",
  "10/12/2026-11:15:00 171159 PIX ENVIADO ENERGIA EXEMPLO LTDA **.***.***/0001-** 300,00 D 2.100,00 C",
  "05/12/2026 - 10:30:00 171158 DEBITO PRESTACAO HAB 1.100,00 D 2.400,00 C",
  "Lançamentos do dia",
  "Data Mov. Nr. Doc Histórico/Complemento Favorecido CPF/CNPJ Valor Saldo",
  "#PESSOAL",
  "01/12/2026 - 09:00:00 171156 PIX RECEBIDO Cliente Teste ***.000.000-** 2.500,00 C 3.500,00 C",
  "Alô CAIXA: 4004 0104 (Atendimento em todo o Brasil)",
  "Pessoas com deficiência: 0800 725 7474",
  "SAC CAIXA: 0800 725 7474",
  "Ouvidoria: 0800 725 7474",
].join("\n");

const CAIXA_FLAT_WRAPPED_TEXT = [
  "CAIXA",
  "Extrato por período",
  "Cliente: CLIENTE TESTE DA SILVA",
  "Período dos lançamentos 01/12/2026 a 31/12/2026",
  "SALDO ANTERIOR R$ 1.100,00 C",
  "Data Mov. Nr. Doc Histórico/Complemento Favorecido CPF/CNPJ Valor Saldo",
  "02/12/2026 - 10:00:00 200001 PIX ENVIADO",
  "ENERGIA EXEMPLO LTDA",
  "300,00 D 800,00 C",
].join("\n");

// ---------------------------------------------------------------------------
// 1. Regressão Itaú Uniclass (golden fixture sintética)
// ---------------------------------------------------------------------------

describe("regressão Itaú Uniclass — adaptador dedicado", () => {
  it("preserva saldo, cheque especial, agendados e reconcília com o parser legado", () => {
    const parsedPdf = parsePdfText(ITAU_GOLDEN_TEXT, "PDF", { referenceDate: "2026-12-13" });
    const legacy = parseBankStatement({
      rows: parsedPdf.rows,
      futureRows: parsedPdf.futureRows,
      text: ITAU_GOLDEN_TEXT,
    });
    const context: ParserContext = {
      rows: parsedPdf.rows,
      futureRows: parsedPdf.futureRows,
      text: ITAU_GOLDEN_TEXT,
      source: "PDF",
      referenceDate: "2026-12-13",
    };
    const selection = selectBankStatementAdapter(context);
    expect(selection.adapterId).toBe("itau-bank-statement");
    expect(selection.layer).toBe(1);

    const output = parseBankStatementDocument(context);
    expect(output.statementInfo).toMatchObject({
      adapterId: "itau-bank-statement",
      layer: 1,
      profileId: "itau",
      bankCode: "341",
    });
    // Nenhum número/linha/warning diverge do parser legado.
    expect(output.rows).toEqual(legacy.rows);
    expect(output.metadata.totals).toEqual(legacy.metadata.totals);
    expect(output.metadata.bank).toMatchObject(legacy.metadata.bank!);
    expect(output.warnings).toEqual(legacy.warnings);

    // Golden explícito.
    const bank = output.metadata.bank!;
    expect(bank.closingBalance).toBeCloseTo(-2204.76, 2);
    expect(bank.overdraftLimit).toBeCloseTo(14_220, 2);
    expect(bank.overdraftUsed).toBeCloseTo(2204.76, 2);
    expect(bank.overdraftAvailable).toBeCloseTo(12_015.24, 2);
    expect(output.rows).toHaveLength(2);
    expect(output.rows[0]).toMatchObject({ date: "2026-12-10", amount: 1000, direction: "credit" });
    expect(output.rows[1]).toMatchObject({ date: "2026-12-11", amount: 200, direction: "debit" });
    expect(parsedPdf.futureRows).toHaveLength(1);
    expect(parsedPdf.futureRows?.[0]).toMatchObject({ date: "2026-12-15", amount: 350 });
    // Detecção CAIXA não dispara em layout Itaú.
    expect(caixaBankStatementScore(ITAU_GOLDEN_TEXT)).toBeLessThan(0.55);
  });

  it("mantém o limite contratado quando o limite vem em linha separada (texto legado)", () => {
    const text = [
      "Saldo em conta R$ -2.204,76",
      "Limite da Conta utilizado Limite da Conta disponível Limite da Conta total*",
      "R$ 2.204,76 R$ 12.015,24 R$ 14.220,00",
      "10/12/2026 PIX RECEBIDO MARIO 1.000,00",
    ].join("\n");
    const parsed = parsePdfText(text, "PDF", { referenceDate: "2026-12-13" });
    const output = parseBankStatement({ rows: parsed.rows, text });
    expect(output.metadata.bank?.overdraftLimit).toBeCloseTo(14_220, 2);
    expect(output.metadata.bank?.overdraftUsed).toBeCloseTo(2_204.76, 2);
  });
});

// ---------------------------------------------------------------------------
// 2. CAIXA — Extrato por período
// ---------------------------------------------------------------------------

describe("CAIXA — Extrato por período (camada 1)", () => {
  it("detecta automaticamente CAIXA (sem confundir com Itaú) e seleciona o adaptador dedicado", () => {
    expect(caixaBankStatementScore(CAIXA_FLAT_TEXT)).toBeGreaterThanOrEqual(0.85);
    const context: ParserContext = {
      rows: [],
      text: CAIXA_FLAT_TEXT,
      fileName: "extrato-caixa.pdf",
      source: "PDF",
    };
    const selection = selectBankStatementAdapter(context);
    expect(selection.adapterId).toBe("caixa-bank-statement");
    expect(selection.layer).toBe(1);
    expect(selection.profileId).toBe("caixa");
    expect(selection.bankCode).toBe("104");
  });

  it("lê OCR/texto reverso, SALDO DIA/#PESSOAL, sufixos C/D, timestamps variáveis, rodapés e checksum", () => {
    const output = parseCaixaBankStatement({
      rows: [],
      text: CAIXA_FLAT_TEXT,
      source: "PDF",
      fileName: "extrato-caixa.pdf",
    });
    // Ordem normalizada cronologicamente (01/12 → 20/12).
    expect(output.rows.map((row) => row.date)).toEqual([
      "2026-12-01",
      "2026-12-05",
      "2026-12-10",
      "2026-12-20",
    ]);
    expect(output.rows).toHaveLength(4);

    // PIX recebido de mesma titularidade (Favorecido truncado) → TRANSFER "A revisar".
    expect(output.rows[0]).toMatchObject({
      amount: 2500,
      direction: "credit",
      type: "TRANSFER",
      kind: "TRANSFER",
      needsReview: true,
      paymentMethod: "PIX",
    });
    expect(output.rows[0].description).not.toMatch(/Cliente|Teste|\*\*\*/i);

    // Prestação habitacional → débito automático.
    expect(output.rows[1]).toMatchObject({
      amount: 1100,
      direction: "debit",
      paymentMethod: "AUTO_DEBIT",
    });
    expect(output.rows[1].type).toBeUndefined();
    expect(output.rows[1].description).toContain("PRESTACAO HAB");

    // Favorecido PJ preservado e sanitizado; CPF/CNPJ nunca anexado.
    expect(output.rows[2].description).toContain("ENERGIA EXEMPLO LTDA");
    expect(output.rows[2].description).not.toMatch(/\*\*|0001/);
    expect(output.rows[2]).toMatchObject({ amount: 300, direction: "debit", paymentMethod: "PIX" });

    // Favorecido PF removed; nada de CPF mascarado/rodapé na descrição.
    expect(output.rows[3].description).not.toMatch(/OUTRA|PESSOA|\*\*\*/i);
    expect(output.rows[3]).toMatchObject({ amount: 100, direction: "debit" });
    for (const row of output.rows) {
      expect(row.description).not.toMatch(/Alô CAIXA|SAC CAIXA|Ouvidoria|4004|0800|#PESSOAL/i);
      expect(row.description).not.toMatch(/\d{3}\.\d{3}\.\d{3}/);
    }

    const bank = output.metadata.bank!;
    expect(bank.openingBalance).toBeCloseTo(1000, 2);
    expect(bank.closingBalance).toBeCloseTo(2000, 2);
    expect(bank.balanceVerified).toBe(true);
    expect(bank.overdraftLimit).toBeNull(); // ausente ≠ 0
    expect(bank.totalIncome).toBeCloseTo(2500, 2);
    expect(bank.totalExpenses).toBeCloseTo(1500, 2);
    expect(output.statementInfo).toMatchObject({
      adapterId: "caixa-bank-statement",
      layer: 1,
      profileId: "caixa",
      bankCode: "104",
      balanceVerified: true,
    });
    expect(output.warnings.some((warning) => /Divergência de saldo/.test(warning))).toBe(false);
    expect(output.warnings.some((warning) => /Limite de cheque especial/.test(warning))).toBe(false);
  });

  it("suporta linha quebrada (descrição + valores na linha seguinte)", () => {
    const output = parseCaixaBankStatement({
      rows: [],
      text: CAIXA_FLAT_WRAPPED_TEXT,
      source: "PDF",
    });
    expect(output.rows).toHaveLength(1);
    expect(output.rows[0]).toMatchObject({ amount: 300, direction: "debit" });
    expect(output.rows[0].description).toContain("ENERGIA EXEMPLO LTDA");
    expect(output.metadata.bank?.openingBalance).toBeCloseTo(1100, 2);
    expect(output.metadata.bank?.closingBalance).toBeCloseTo(800, 2);
    expect(output.metadata.bank?.balanceVerified).toBe(true);
  });

  it("reconstrói as 7 colunas por coordenadas X/Y (layout.ts), tolera quebra de linha e ignora rodapé", () => {
    const items: PdfTextItem[] = [];
    const push = (str: string, x: number, y: number, width = Math.max(8, str.length * 5)) =>
      items.push({ str, x, y, width, height: 9 });
    const headerY = 700;
    push("Data", 80, headerY, 22);
    push("Mov.", 104, headerY, 22);
    push("Nr.", 210, headerY, 16);
    push("Doc", 228, headerY, 18);
    push("Histórico/Complemento", 280, headerY, 110);
    push("Favorecido", 520, headerY, 50);
    push("CPF/CNPJ", 640, headerY, 45);
    push("Valor", 750, headerY, 28);
    push("Saldo", 850, headerY, 28);

    push("01/12/2026 - 09:00:00", 80, 670, 120);
    push("171156", 210, 670, 30);
    push("PIX ENVIADO", 280, 670, 60);
    push("Favorecido Teste", 520, 670, 70);
    push("***.111.222-**", 640, 670, 65);
    push("300,00 D", 750, 670, 40);
    push("700,00 C", 850, 670, 40);

    // Quebra de linha da descrição (sem data): anexada à coluna Histórico.
    push("ENERGIA EXEMPLO LTDA", 280, 655, 100);

    push("02/12/2026 - 10:30:00", 80, 630, 120);
    push("171157", 210, 630, 30);
    push("DEBITO PRESTACAO HAB", 280, 630, 95);
    push("1.100,00 D", 750, 630, 45);
    push("600,00 C", 850, 630, 40);

    // Rodapé institucional não deve poluir a tabela.
    push("Alô CAIXA: 4004 0104 (Atendimento em todo o Brasil)", 80, 560, 240);
    push("SAC CAIXA: 0800 725 7474", 80, 540, 140);

    const table = reconstructStatementTable(items);
    expect(table).not.toBeNull();
    expect(table).toHaveLength(2);
    expect(table![0][0]).toContain("01/12/2026");
    expect(table![0][2]).toContain("PIX ENVIADO");
    expect(table![0][2]).toContain("ENERGIA EXEMPLO LTDA");
    expect(table![0][5]).toContain("300,00");
    expect(table![0][6]).toContain("700,00");
    expect(table![1][2]).toContain("DEBITO PRESTACAO HAB");
    expect(table!.some((row) => /Alô CAIXA|SAC CAIXA/.test(row.join(" ")))).toBe(false);

    const output = parseCaixaBankStatement({
      rows: [],
      text: [
        "CAIXA",
        "Extrato por período",
        "Cliente: CLIENTE TESTE DA SILVA",
        "Conta: 9999/1234.000000000001-9",
        "Período dos lançamentos 01/12/2026 a 02/12/2026",
        "SALDO ANTERIOR R$ 1.500,00 C",
      ].join("\n"),
      statementTable: table!,
    });
    expect(output.rows).toHaveLength(2);
    expect(output.rows[0].description).toContain("ENERGIA EXEMPLO LTDA");
    expect(output.rows[0].description).not.toContain("Favorecido Teste");
    expect(output.rows[1]).toMatchObject({ paymentMethod: "AUTO_DEBIT", amount: 1100 });
    expect(output.metadata.bank?.openingBalance).toBeCloseTo(1500, 2); // opening text, not table
    expect(output.metadata.bank?.closingBalance).toBeCloseTo(600, 2);
    expect(output.metadata.bank?.balanceVerified).toBe(false); // 1500+0-1400 ≠ 600 (divergência proposital)
    expect(output.warnings.some((warning) => /Divergência de saldo/.test(warning))).toBe(true);
  });

  it("checksum divergente gera warning não bloqueante e balanceVerified=false", () => {
    const divergent = CAIXA_FLAT_TEXT.replace("100,00 D 2.000,00 C", "100,00 D 2.050,00 C");
    const output = parseCaixaBankStatement({ rows: [], text: divergent, source: "PDF" });
    expect(output.rows).toHaveLength(4);
    const bank = output.metadata.bank!;
    expect(bank.balanceVerified).toBe(false);
    expect(output.statementInfo?.balanceVerified).toBe(false);
    expect(output.warnings).toEqual(
      expect.arrayContaining([expect.stringMatching(/Divergência de saldo/)]),
    );
    expect(output.warnings.some((warning) => /50\.00/.test(warning))).toBe(true);
  });

  it("parseia CSV CAIXA com cabeçalho de 7 colunas preservando as regras do adaptador", () => {
    const csv = [
      "CAIXA",
      "Extrato por período",
      "Cliente: CLIENTE TESTE DA SILVA",
      "Período dos lançamentos 01/12/2026 a 02/12/2026",
      "SALDO ANTERIOR: R$ 1.000,00 C",
      "Data Mov.;Nr. Doc;Histórico/Complemento;Favorecido;CPF/CNPJ;Valor;Saldo",
      "01/12/2026 - 09:00:00;171156;PIX RECEBIDO;Cliente Teste;***.000.000-**;2.500,00 C;3.500,00 C",
      "02/12/2026 - 10:30:00;171157;DEBITO PRESTACAO HAB;;;1.100,00 D;2.400,00 C",
    ].join("\n");
    const context = contextFromCsv(csv, "caixa.csv");
    const selection = selectBankStatementAdapter(context);
    expect(selection.adapterId).toBe("caixa-bank-statement");
    const output = parseBankStatementDocument(context);
    expect(output.rows).toHaveLength(2);
    expect(output.rows[0]).toMatchObject({ type: "TRANSFER", needsReview: true, amount: 2500 });
    expect(output.rows[1]).toMatchObject({ paymentMethod: "AUTO_DEBIT", amount: 1100 });
    expect(output.metadata.bank?.balanceVerified).toBe(true);
  });

  it("compara titularidade localmente: nome truncado (2+ tokens), CPF mascarado compatível e rejeita divergentes", () => {
    expect(
      isSameHolderTransfer({
        holderName: "CLIENTE TESTE DA SILVA",
        counterparty: "Cliente Teste",
      }),
    ).toBe(true);
    expect(
      isSameHolderTransfer({
        holderName: "CLIENTE TESTE DA SILVA",
        counterparty: "Cliente",
      }),
    ).toBe(false);
    expect(
      isSameHolderTransfer({
        holderName: "CLIENTE TESTE DA SILVA",
        counterparty: "Outro Nome",
      }),
    ).toBe(false);
    expect(
      isSameHolderTransfer({
        holderName: "TITULAR DIVERSO",
        counterparty: "Nome Sem Relacao",
        holderCpfMasked: "***.123.456-**",
        counterpartyCpf: "999.123.456-00",
      }),
    ).toBe(true);
    expect(
      isSameHolderTransfer({
        holderName: "TITULAR DIVERSO",
        counterparty: "Nome Sem Relacao",
        holderCpfMasked: "***.123.456-**",
        counterpartyCpf: "999.999.999-00",
      }),
    ).toBe(false);
  });

  it("tolera ruídos reais de OCR (hora sem ':', separador —, saldo sem C/D e fragmentos numéricos no Favorecido)", () => {
    const ocrText = [
      "CAIXA",
      "Extrato por período",
      "Cliente: CLIENTE TESTE DA SILVA",
      "Conta: 9999/1234.000000000001-9",
      "Data 31/12/2026 - 18:00",
      "Período dos lançamentos 01/12/2026 a 31/12/2026",
      "SALDO ANTERIOR R$ 1.000,00 C",
      "Lançamentos",
      "Data Mov. Nr. Doc Histórico/Complemento Favorecido CPF/CNPJ Valor Saldo",
      // Hora sem dois-pontos, separador — após o Nr. Doc, saldo sem sufixo C,
      // fragmentos numéricos de CPF/CNPJ grudados no Favorecido.
      "01/12/2026 -090000 171156 — PIX RECEBIDO Cliente Teste 000 000 2.500,00 C 3.500,00",
      // Acento em PRESTAÇÃO, sem milhar e saldo sem pontuação decimal (2400C).
      "02/12/2026 - 10:30:00 171158 — DEBITO PRESTAÇÃO HAB 1100,00 D 2400C",
      "Alô CAIXA: 4004 0104",
      "SAC CAIXA: 0800 725 7474",
    ].join("\n");
    const context: ParserContext = {
      rows: [],
      text: ocrText,
      source: "PDF",
      fileName: "extrato-escaneado.pdf",
    };
    expect(selectBankStatementAdapter(context)).toMatchObject({
      adapterId: "caixa-bank-statement",
      layer: 1,
    });
    const output = parseBankStatementDocument(context);
    expect(output.rows).toHaveLength(2);
    // Ordem cronológica + TRANSFER da mesma titularidade ("A revisar"), mesmo
    // com fragmentos numéricos de CPF grudados no Favorecido pelo OCR.
    expect(output.rows[0]).toMatchObject({
      date: "2026-12-01",
      amount: 2500,
      direction: "credit",
      type: "TRANSFER",
      needsReview: true,
      paymentMethod: "PIX",
    });
    expect(output.rows[0].description).toBe("PIX RECEBIDO");
    expect(output.rows[1]).toMatchObject({
      date: "2026-12-02",
      amount: 1100,
      direction: "debit",
      paymentMethod: "AUTO_DEBIT",
    });
    expect(output.rows[1].description).not.toMatch(/171158|4004|0800/);
    const bank = output.metadata.bank!;
    expect(bank.openingBalance).toBeCloseTo(1000, 2);
    expect(bank.closingBalance).toBeCloseTo(2400, 2);
    expect(bank.balanceVerified).toBe(true);
    expect(output.warnings.some((warning) => /Divergência|Limite de cheque|Nenhum lançamento/.test(warning))).toBe(
      false,
    );
  });

  it("renderiza OCR de PDF escaneado em alta resolução (escala 5, dimensão limitada)", () => {
    expect(OCR_PDF_SCALE).toBe(5);
    expect(OCR_PDF_MAX_DIMENSION).toBe(4400);
  });
});

// ---------------------------------------------------------------------------
// 3. Multi-bancos (Camadas 2 e 3)
// ---------------------------------------------------------------------------

describe("catálogo declarativo de perfis (camada 2)", () => {
  const required: Array<[string, string]> = [
    ["001", "Banco do Brasil"],
    ["033", "Santander"],
    ["041", "Banrisul"],
    ["077", "Banco Inter"],
    ["104", "Caixa Econômica Federal"],
    ["208", "BTG Pactual"],
    ["237", "Bradesco / Next"],
    ["260", "Nubank"],
    ["290", "PagBank"],
    ["323", "Mercado Pago"],
    ["336", "C6 Bank"],
    ["341", "Itaú / Iti"],
    ["380", "PicPay"],
    ["403", "Cora"],
    ["422", "Safra"],
    ["748", "Sicredi"],
    ["756", "Sicoob"],
  ];

  it("cobre os 17 bancos/instituições obrigatórios com COMPE e detecção local", () => {
    for (const [compe, name] of required) {
      const profile = BANK_PROFILES.find((item) => item.compe === compe);
      expect(profile, `COMPE ${compe}`).toBeDefined();
      expect(profile?.name).toBe(name);
      expect(profile?.keywords.length).toBeGreaterThan(0);
      expect(profile?.columnAliases).toBeDefined();
      expect(profile?.balanceTokens.length).toBeGreaterThan(0);
      expect(profile?.noiseTokens.length).toBeGreaterThan(0);

      const detection = detectBankProfile(
        `EXTRATO DE CONTA CORRENTE\n${profile!.name}\nSaldo anterior 1.000,00\nPIX RECEBIDO 10,00`,
      );
      expect(detection?.profile.id, `${name} → ${detection?.profile.name}`).toBe(profile!.id);
      expect(detection?.confidence).toBeGreaterThanOrEqual(0.5);
    }
    expect(BANK_PROFILES.length).toBeGreaterThanOrEqual(17);
  });

  it("reconhece código COMPE de 3 dígitos, ISPB de 8 dígitos e BANKID OFX", () => {
    expect(detectBankCodeFromText("Código do banco: 341")).toMatchObject({ compe: "341" });
    expect(getBankProfileById("itau")?.compe).toBe("341");
    expect(detectBankCodeFromText("ISPB: 12345678")).toMatchObject({ ispb: "12345678" });
    expect(detectBankCodeFromText("<BANKID>260")).toMatchObject({ compe: "260" });
    expect(detectBankCodeFromText("Banco 999")).toMatchObject({ compe: "999" });
  });

  it("expõe camadas 1–4 e seleção manual fechada no wizard", () => {
    const architecture = describeStatementArchitecture();
    expect(architecture.layers.map((layer) => layer.layer)).toEqual([1, 2, 3, 4]);
    expect(architecture.layers.length).toBe(4);
    expect(architecture.dedicatedCount).toBe(2);
    expect(architecture.profileCount).toBe(BANK_PROFILES.length);
    const choices = listBankStatementAdapters();
    const ids = choices.map((choice) => choice.id);
    expect(ids).toEqual(
      expect.arrayContaining([
        "itau-bank-statement",
        "caixa-bank-statement",
        "profile-banco-do-brasil",
        "profile-nubank",
        "generic-bank-statement",
        "manual-mapping",
      ]),
    );
    // Sem duplicar perfis que já possuem adaptador dedicado.
    expect(ids).not.toContain("profile-itau");
    expect(ids).not.toContain("profile-caixa");
  });
});

describe("multi-bancos — fixtures sintéticas (camadas 2 e 3)", () => {
  it("Banco do Brasil (001): coluna Tipo D/C + sinal à direita", () => {
    const csv = [
      "EXTRATO DE CONTA CORRENTE",
      "Banco do Brasil S.A. — Código do banco: 001",
      "Data;Lançamento;Valor;Tipo",
      "03/12/2026;PIX RECEBIDO FORNECEDOR;500,00;C",
      "04/12/2026;PAGAMENTO BOLETO;120,50;D",
    ].join("\n");
    const context = contextFromCsv(csv, "bb.csv");
    const selection = selectBankStatementAdapter(context);
    expect(selection).toMatchObject({
      adapterId: "profile-banco-do-brasil",
      layer: 2,
      profileId: "banco-do-brasil",
      bankCode: "001",
    });
    const output = parseBankStatementDocument(context);
    expect(output.rows).toHaveLength(2);
    expect(output.rows[0]).toMatchObject({ direction: "credit", amount: 500 });
    expect(output.rows[1]).toMatchObject({ direction: "debit", amount: 120.5 });
    expect(output.metadata.bank).toMatchObject({
      parserLayer: "PROFILE",
    });
    // Contrato anônimo: metadata.bank nunca persiste identidade de instituição.
    expect(output.metadata.bank).not.toHaveProperty("adapterId");
    expect(output.metadata.bank).not.toHaveProperty("profileId");
    expect(output.metadata.bank).not.toHaveProperty("bankCode");
    expect(output.statementInfo).toMatchObject({ layer: 2, confidence: expect.any(Number) });
  });

  it("Bradesco/Next (237): colunas separadas Crédito/Débito e saldo final", () => {
    const csv = [
      "Next Pagamentos S.A. — Extrato",
      "Data;Histórico;Crédito;Débito;Saldo",
      "05/12/2026;PIX RECEBIDO CLIENTE;250,00;;1.250,00",
      "06/12/2026;PAGAMENTO CONTA LUZ;;80,00;1.170,00",
    ].join("\n");
    const context = contextFromCsv(csv, "next.csv");
    const selection = selectBankStatementAdapter(context);
    expect(selection).toMatchObject({ adapterId: "profile-bradesco-next", layer: 2 });
    const output = parseBankStatementDocument(context);
    expect(output.rows).toHaveLength(2);
    expect(output.rows[0]).toMatchObject({ amount: 250, direction: "credit" });
    expect(output.rows[1]).toMatchObject({ amount: 80, direction: "debit" });
    expect(output.rows[1].balance).toBeCloseTo(1170, 2);
    expect(output.metadata.bank?.closingBalance).toBeCloseTo(1170, 2);
  });

  it("Nubank (260): CSV com sinais (-100,00 / 100,00) e ordem cronológica", () => {
    const csv = [
      "Nubank — Extrato da conta",
      "Data;Descrição;Valor",
      "03/12/2026;PIX ENVIADO MERCADO;-25,90",
      "04/12/2026;PIX RECEBIDO;-50,00",
      "05/12/2026;TRANSFERENCIA RECEBIDA;100,00",
    ].join("\n");
    const context = contextFromCsv(csv, "nubank.csv");
    expect(selectBankStatementAdapter(context)).toMatchObject({
      adapterId: "profile-nubank",
      layer: 2,
      profileId: "nubank",
      bankCode: "260",
    });
    const output = parseBankStatementDocument(context);
    expect(output.rows.map((row) => row.date)).toEqual([
      "2026-12-03",
      "2026-12-04",
      "2026-12-05",
    ]);
    expect(output.rows[0]).toMatchObject({ amount: 25.9, direction: "debit" });
    expect(output.rows[2]).toMatchObject({ amount: 100, direction: "credit" });
  });

  it("Banco Inter (077): OFX via BANKID seleciona perfil declarativo", () => {
    const ofx = `<OFX><BANKMSGSRSV1><STMTTRNRS><STMTRS>
<BANKID>077</BANKID>
<BANKTRANLIST>
<STMTTRN><TRNTYPE>DEBIT<DTPOSTED>20261205<TRNAMT>-45.70<MEMO>PAGAMENTO FORNECEDOR</STMTTRN>
<STMTTRN><TRNTYPE>CREDIT<DTPOSTED>20261206<TRNAMT>900.00<MEMO>PIX RECEBIDO CLIENTE</STMTTRN>
</BANKTRANLIST></STMTRS></STMTTRNRS></BANKMSGSRSV1></OFX>`;
    const context = contextFromOfx(ofx);
    expect(selectBankStatementAdapter(context)).toMatchObject({
      adapterId: "profile-inter",
      layer: 2,
      profileId: "inter",
      bankCode: "077",
    });
    const output = parseBankStatementDocument(context);
    expect(output.rows).toHaveLength(2);
    expect(output.rows[0]).toMatchObject({ direction: "debit", amount: 45.7 });
    expect(output.rows[1]).toMatchObject({ direction: "credit", amount: 900 });
  });

  it("C6 Bank (336): ordena automaticamente extrato decrescente para crescente", () => {
    const csv = [
      "C6 Bank — Extrato",
      "Data;Histórico;Valor",
      "06/12/2026;PIX RECEBIDO;300,00",
      "01/12/2026;PAGAMENTO BOLETO;-75,00",
      "03/12/2026;COMPRA CARTAO DEBITO;-20,00",
    ].join("\n");
    const context = contextFromCsv(csv, "c6.csv");
    expect(selectBankStatementAdapter(context)).toMatchObject({
      adapterId: "profile-c6-bank",
      layer: 2,
      bankCode: "336",
    });
    const output = parseBankStatementDocument(context);
    expect(output.rows.map((row) => row.date)).toEqual([
      "2026-12-01",
      "2026-12-03",
      "2026-12-06",
    ]);
    expect(output.rows[0]).toMatchObject({ direction: "debit", amount: 75 });
    expect(output.rows[2]).toMatchObject({ direction: "credit", amount: 300 });
  });

  it("fallback genérico (camada 3) atende banco sem perfil no catálogo", () => {
    const csv = [
      "EXTRATO DE CONTA CORRENTE",
      "Banco Inexistente S.A. — Extrato de movimentação",
      "Data;Histórico;Valor",
      "05/12/2026;PIX RECEBIDO CLIENTE;200,00",
      "06/12/2026;PAGAMENTO BOLETO;-90,00",
    ].join("\n");
    const context = contextFromCsv(csv, "desconhecido.csv");
    const selection = selectBankStatementAdapter(context);
    expect(selection).toMatchObject({
      adapterId: "generic-bank-statement",
      layer: 3,
      profileId: null,
      bankCode: null,
    });
    const output = parseBankStatementDocument(context);
    expect(output.rows).toHaveLength(2);
    expect(output.rows[0]).toMatchObject({ direction: "credit", amount: 200 });
    expect(output.rows[1]).toMatchObject({ direction: "debit", amount: 90 });
    expect(output.statementInfo).toMatchObject({
      adapterId: "generic-bank-statement",
      layer: 3,
      profileId: null,
    });
    expect(output.statementInfo?.confidence).toBeGreaterThanOrEqual(0.55);
    // Ruídos de saldo/rodapé nunca viram transação.
    expect(
      output.rows.some((row) => isStatementNoiseDescription(row.description)),
    ).toBe(false);
  });

  it("layout inédito/ambíguo retorna baixa confiança com warning acionável e aceita mapeamento manual", () => {
    const weirdCsv = [
      "ARQUIVO;COLUNA B;COLUNA C",
      "05/12/2026;PIX RECEBIDO CLIENTE;200,00",
      "06/12/2026;PAGAMENTO BOLETO;90,00",
    ].join("\n");
    const context = contextFromCsv(weirdCsv, "inedito.csv");
    const manualInfo = inspectManualTable(context.rawTables);
    expect(manualInfo).not.toBeNull();
    expect(manualInfo?.columnLabels).toEqual(["ARQUIVO", "COLUNA B", "COLUNA C"]);

    // Sem mapeamento manual, o motor não falha silenciosamente: baixa confiança + warning.
    const genericOutput = parseBankStatementDocument(context);
    expect(genericOutput.statementInfo?.layer).toBe(3);
    expect(genericOutput.statementInfo?.confidence).toBeLessThan(0.55);
    expect(
      genericOutput.warnings.some((warning) => /mapeamento manual|Baixa confiança|Estrutura/i.test(warning)),
    ).toBe(true);

    // Mapeamento manual (linha inicial 2; colunas Data/Descrição/Valor) → camada 4.
    const manualOutput = parseBankStatementDocument(context, {
      manualMapping: {
        startRow: 2,
        dateColumn: 0,
        descriptionColumn: 1,
        amountColumn: 2,
        creditColumn: null,
        debitColumn: null,
        directionColumn: null,
        invertSign: false,
      },
    });
    expect(manualOutput.rows).toHaveLength(2);
    expect(manualOutput.rows[0]).toMatchObject({ date: "2026-12-05", amount: 200 });
    expect(manualOutput.rows[1]).toMatchObject({ date: "2026-12-06", amount: 90 });
    expect(manualOutput.statementInfo).toMatchObject({
      adapterId: "manual-mapping",
      layer: 4,
      confidence: 1,
    });
    expect(manualOutput.metadata.bank).toMatchObject({
      parserLayer: "MANUAL",
    });
    expect(manualOutput.metadata.bank).not.toHaveProperty("adapterId");
    expect(manualOutput.metadata.bank).not.toHaveProperty("profileId");

    // Inversão de sinal no mapeamento manual troca crédito/débito.
    const inverted = parseManualStatementMatrix(context.rawTables, {
      startRow: 2,
      dateColumn: 0,
      descriptionColumn: 1,
      amountColumn: 2,
      creditColumn: null,
      debitColumn: null,
      directionColumn: null,
      invertSign: true,
    });
    expect(inverted[0]).toMatchObject({ amount: 200, direction: "debit" });
    expect(inverted[1]).toMatchObject({ amount: 90, direction: "debit" });
    // Valor negativo com inversão vira crédito.
    const invertedSigned = parseManualStatementMatrix(
      [{ matrix: [["Data", "Descrição", "Valor"], ["05/12/2026", "ESTORNO", "-40,00"]] }],
      {
        startRow: 2,
        dateColumn: 0,
        descriptionColumn: 1,
        amountColumn: 2,
        creditColumn: null,
        debitColumn: null,
        directionColumn: null,
        invertSign: true,
      },
    );
    expect(invertedSigned[0]).toMatchObject({ amount: 40, direction: "credit" });
  });

  it("utilitários: ruído, ordem, tolerância de checksum e score genérico", () => {
    for (const noise of [
      "SALDO ANTERIOR",
      "Saldo do dia",
      "SDO CTA",
      "Subtotal",
      "Total",
      "A transportar",
      "SAC 0800 123 4567",
      "Ouvidoria",
      "Alô CAIXA",
      "Página 1 de 2",
    ]) {
      expect(isStatementNoiseDescription(noise), noise).toBe(true);
    }
    for (const legitimate of ["PAGAMENTO MERCADO", "PIX RECEBIDO CLIENTE", "TOTAL GASOLINA"]) {
      expect(isStatementNoiseDescription(legitimate), legitimate).toBe(false);
    }

    const rows: RawRow[] = [
      { date: "2026-12-05", description: "B", amount: 20, direction: "debit" },
      { date: "2026-12-01", description: "A", amount: 100, direction: "credit" },
    ];
    expect(normalizeStatementRowOrder(rows, "auto").map((row) => row.date)).toEqual([
      "2026-12-01",
      "2026-12-05",
    ]);
    expect(normalizeStatementRowOrder([...rows].reverse(), "auto").map((row) => row.date)).toEqual([
      "2026-12-01",
      "2026-12-05",
    ]);

    const validated = validateStatementBalance(rows, 100, 180);
    expect(validated).toMatchObject({ verified: true, expectedClosing: 180, delta: 0 });
    expect(validateStatementBalance(rows, 100, 180.02).verified).toBe(true);
    expect(validateStatementBalance(rows, 100, 180.03).verified).toBe(false);
    expect(validateStatementBalance(rows, null, 180).verified).toBeNull();

    const low = computeGenericStatementConfidence({ rows: [], text: "texto sem palavras-chave" });
    expect(low).toBeLessThan(0.55);
    const good = computeGenericStatementConfidence({
      rows: [
        { date: "2026-12-01", description: "PIX", amount: 10, direction: "credit" },
        { date: "2026-12-02", description: "PIX", amount: 5, direction: "debit" },
      ],
      text: "EXTRATO saldo movimentação",
      headerFound: true,
      balanceVerified: true,
    });
    expect(good).toBeGreaterThan(0.55);
  });
});
