import { describe, expect, it } from "vitest";
import {
  extractInstallment,
  parseAmount,
  parseCsv,
  parseDate,
  parseOfx,
  parsePdfText,
  parseRate,
  parseSignedAmount,
} from "@/lib/import/parse";
import { parseBankStatement } from "@/lib/import/bank-statement";
import { parsePayslip } from "@/lib/import/payslip";
import { parseCreditCard } from "@/lib/import/credit-card";
import { parseFinancing } from "@/lib/import/financing";
import { parseOtherExpense } from "@/lib/import/other-expense";
import type { RawRow } from "@/lib/import/types";

describe("utilitários de importação", () => {
  it("interpreta valores assinados nos formatos bancários", () => {
    expect(parseAmount("R$ 1.234,56")).toBe(1234.56);
    expect(parseSignedAmount("1.234,56")).toBe(1234.56);
    expect(parseSignedAmount("-1.234,56")).toBe(-1234.56);
    expect(parseSignedAmount("(1.234,56)")).toBe(-1234.56);
    expect(parseSignedAmount("1.234,56 D")).toBe(-1234.56);
    expect(parseSignedAmount("1.234,56 C")).toBe(1234.56);
    expect(parseSignedAmount("")).toBe(0);
  });

  it("interpreta datas ISO, brasileiras e compactas (OFX)", () => {
    expect(parseDate("2026-01-12")).toBe("2026-01-12");
    expect(parseDate("12/01/2026")).toBe("2026-01-12");
    expect(parseDate("12/01")).toBe(
      `${new Date().getFullYear()}-01-12`,
    );
    expect(parseDate("20260112")).toBe("2026-01-12");
    expect(parseDate("99/99/2026")).toBeNull();
  });

  it("interpreta percentuais mensais e anuais", () => {
    expect(parseRate("1,71% a.m.")).toBeCloseTo(0.0171, 6);
    expect(parseRate("17,10%")).toBeCloseTo(0.171, 6);
    expect(parseRate("sem número")).toBeNull();
  });

  it("extrai parcelas XX/YY", () => {
    expect(extractInstallment("Compra 3/10")).toEqual({ current: 3, total: 10 });
    expect(extractInstallment("Compra à vista")).toEqual({ current: null, total: null });
    expect(extractInstallment("Parcela 15/12")).toEqual({ current: null, total: null });
  });
});

describe("parsers de arquivo", () => {
  it("lê CSV com delimitador ponto e vírgula e sinal de débito", () => {
    const csv = [
      "Data;Descrição;Valor",
      "12/01/2026;Padaria Central;-25,90",
      "13/01/2026;Salário;5000,00",
    ].join("\n");

    const parsed = parseCsv(csv);
    expect(parsed.source).toBe("CSV");
    expect(parsed.rows).toHaveLength(2);
    expect(parsed.rows[0]).toMatchObject({ date: "2026-01-12", amount: 25.9, direction: "debit" });
    expect(parsed.rows[1].amount).toBe(5000);
  });

  it("lê OFX com crédito e débito", () => {
    const ofx = `<OFX><BANKTRANLIST>
<STMTTRN><TRNTYPE>DEBIT<DTPOSTED>20260112<TRNAMT>-25.90<MEMO>PADARIA CENTRAL</STMTTRN>
<STMTTRN><TRNTYPE>CREDIT<DTPOSTED>20260113<TRNAMT>5000.00<MEMO>PAGAMENTO SALARIO</STMTTRN>
</BANKTRANLIST></OFX>`;

    const parsed = parseOfx(ofx);
    expect(parsed.rows).toHaveLength(2);
    expect(parsed.rows[0]).toMatchObject({ date: "2026-01-12", direction: "debit", amount: 25.9 });
    expect(parsed.rows[1]).toMatchObject({ date: "2026-01-13", direction: "credit", amount: 5000 });
  });

  it("extrai linhas de texto de PDF", () => {
    const text = [
      "Extrato de conta corrente",
      "12/01/2026 PADARIA CENTRAL -25,90",
      "13/01/2026 PIX RECEBIDO SALARIO 5.000,00",
    ].join("\n");

    const parsed = parsePdfText(text);
    expect(parsed.rows.length).toBeGreaterThanOrEqual(2);
    expect(parsed.rows[0].description).toContain("PADARIA CENTRAL");
    expect(parsed.rows[0].amount).toBe(25.9);
  });
});

const row = (overrides: Partial<RawRow>): RawRow => ({
  date: "2026-01-12",
  description: "Lançamento",
  amount: 100,
  ...overrides,
});

describe("parser de extrato bancário", () => {
  it("detecta saldo, limite, Pix, assinaturas, juros e IOF", () => {
    const text = [
      "Saldo atual -1.234,56",
      "Limite de cheque especial 5.000,00",
    ].join("\n");

    const output = parseBankStatement({
      text,
      rows: [
        row({ description: "PIX RECEBIDO SALARIO", amount: 6000, direction: "credit" }),
        row({ description: "PIX ENVIADO JOAO", amount: 200, direction: "debit" }),
        row({ description: "NETFLIX ASSINATURA", amount: 55.9, direction: "debit" }),
        row({ description: "SEGURO PRESTAMISTA", amount: 89.9, direction: "debit" }),
        row({ description: "JUROS CHEQUE ESPECIAL", amount: 130, direction: "debit" }),
        row({ description: "IOF SOBRE JUROS", amount: 2.5, direction: "debit" }),
      ],
    });

    expect(output.metadata.bank).toBeDefined();
    const bank = output.metadata.bank!;
    expect(bank.closingBalance).toBeCloseTo(-1234.56, 2);
    expect(bank.overdraftLimit).toBeCloseTo(5000, 2);
    expect(bank.overdraftUsed).toBeCloseTo(1234.56, 2);
    expect(bank.recurringIncome).toBeCloseTo(6000, 2);
    expect(bank.pixTransfers).toBeCloseTo(6200, 2);
    expect(bank.subscriptions).toBeCloseTo(55.9, 2);
    expect(bank.insurance).toBeCloseTo(89.9, 2);
    expect(bank.overdraftInterest).toBeCloseTo(130, 2);
    expect(bank.iof).toBeCloseTo(2.5, 2);
    expect(output.metadata.totals.income).toBeCloseTo(6000, 2);
  });
});

describe("parser de holerite", () => {
  it("calcula a Renda Líquida Real somando adiantamento", () => {
    const text = [
      "Salário base 5.000,00",
      "Adiantamento 2.000,00",
      "INSS 500,00",
      "IRRF 300,00",
      "Consignado 400,00",
      "Valor líquido 3.800,00",
    ].join("\n");

    const output = parsePayslip({ text, rows: [] });
    const payslip = output.metadata.payslip!;
    expect(payslip.baseSalary).toBeCloseTo(5000, 2);
    expect(payslip.advance).toBeCloseTo(2000, 2);
    expect(payslip.inss).toBeCloseTo(500, 2);
    expect(payslip.irrf).toBeCloseTo(300, 2);
    expect(payslip.payrollLoans).toBeCloseTo(400, 2);
    expect(payslip.netRealIncome).toBeCloseTo(5800, 2);
    expect(output.rows[0].direction).toBe("credit");
  });

  it("estima a renda quando o líquido não está explícito", () => {
    const text = ["Salário base 5.000,00", "INSS 500,00", "IRRF 300,00"].join("\n");
    const output = parsePayslip({ text, rows: [] });
    expect(output.metadata.payslip!.netRealIncome).toBeCloseTo(4200, 2);
  });
});

describe("parser de fatura de cartão", () => {
  it("separa parcelas, saldo futuro e estornos", () => {
    const output = parseCreditCard({
      text: "Total da fatura 1.500,00",
      rows: [
        row({ description: "Compra à vista MERCADO", amount: 300 }),
        row({ description: "Notebook 3/10", amount: 400 }),
        row({ description: "ESTORNO COMPRA CANCELADA", amount: 50, direction: "credit" }),
        row({ description: "PAGAMENTO FATURA", amount: 1200, direction: "credit" }),
      ],
    });

    const card = output.metadata.creditCard!;
    // Compra 300 + Notebook 400 + estorno sem compra correspondente como
    // linha REFUND explícita (sem resíduo fantasma): 650 líquido.
    expect(output.rows).toHaveLength(3);
    expect(output.rows.find((item) => item.type === "REFUND")).toMatchObject({
      amount: 50,
      direction: "credit",
      kind: "REFUND",
      description: "ESTORNO COMPRA CANCELADA",
    });
    expect(card.totalPurchasesAmount).toBeCloseTo(650, 2);
    expect(card.invoiceTotal).toBeCloseTo(1500, 2);
    expect(card.installmentCount).toBe(1);
    expect(card.installmentTotal).toBeCloseTo(400, 2);
    expect(card.futureCommitted).toBeCloseTo(400 * 7, 2);
    expect(card.reversed).toBeCloseTo(50, 2);
  });
});

describe("parser de financiamento", () => {
  const text = [
    "Sistema de amortização: SAC",
    "Valor da parcela: R$ 1.710,00",
    "Taxa de juros: 0,89% a.m.",
    "CET anual: 11,47% a.a.",
    "Total de parcelas: 240",
    "Parcelas pagas: 72",
    "Saldo devedor: R$ 180.250,00",
    "Saldo a prazo: R$ 214.800,00",
  ].join("\n");

  it("lê PRICE/SAC, CET, parcelas e economia na quitação", () => {
    const output = parseFinancing({ text, rows: [] }, "FINANCING_REAL_ESTATE");
    const financing = output.metadata.financing!;

    expect(financing.system).toBe("SAC");
    expect(financing.installment).toBeCloseTo(1710, 2);
    expect(financing.monthlyRate).toBeCloseTo(0.0089, 6);
    expect(financing.totalInstallments).toBe(240);
    expect(financing.paidInstallments).toBe(72);
    expect(financing.payoffBalance).toBeCloseTo(180250, 2);
    expect(financing.onTimeBalance).toBeCloseTo(214800, 2);
    expect(financing.savings).toBeCloseTo(34550, 2);
    expect(output.rows[0].kind).toBe("INSTALLMENT");
    expect(output.metadata.documentType).toBe("FINANCING_REAL_ESTATE");
  });
});

describe("parser de outras despesas", () => {
  it("categoriza boletos e recibos", () => {
    const output = parseOtherExpense({
      text: "",
      rows: [
        row({ description: "Conta de luz Enel", amount: 180 }),
        row({ description: "Boleto condomínio", amount: 500 }),
        row({ description: "Recibo oficina mecânica", amount: 320 }),
      ],
    });

    const other = output.metadata.other!;
    expect(other.total).toBeCloseTo(1000, 2);
    expect(other.boletos).toBeCloseTo(680, 2);
    expect(other.receipts).toBeCloseTo(320, 2);
    expect(Object.keys(other.byCategory).length).toBeGreaterThan(0);
    expect(output.rows.every((item) => item.direction === "debit")).toBe(true);
  });
});
