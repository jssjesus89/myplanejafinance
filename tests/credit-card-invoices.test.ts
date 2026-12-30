import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it, vi } from "vitest";
import { parseCreditCard } from "@/lib/import/credit-card";
import {
  chooseBestCreditCardCandidate,
  evaluateSecondPassTrigger,
  runCreditCardPdfCascade,
  type CreditCardCandidate,
} from "@/lib/import/credit-card-cascade";
import {
  computeCreditCardReconciliation,
  type CreditCardReconciliationResult,
} from "@/lib/import/credit-card-reconciliation";
import {
  normalizeDateSpacing,
  parseDateWithReference,
  reconstructLayout,
  repairPdfItemText,
  type PdfTextItem,
} from "@/lib/import/layout";
import { parsePdfText } from "@/lib/import/parse";
import type { DocumentMetadata, ParsedFile, RawRow } from "@/lib/import/types";

function cardMetadata(
  overrides: Partial<NonNullable<DocumentMetadata["creditCard"]>> = {},
): DocumentMetadata {
  return {
    documentType: "CREDIT_CARD",
    totals: { total: 0, income: 0, expenses: 0, reimbursable: 0, installments: 0 },
    creditCard: {
      invoiceTotal: 0,
      declaredInvoiceTotal: null,
      declaredPurchasesTotal: null,
      totalPurchasesAmount: 0,
      chargesAmount: 0,
      installmentTotal: 0,
      futureCommitted: 0,
      reversed: 0,
      reimbursableTotal: 0,
      installmentCount: 0,
      ...overrides,
    },
  };
}

function purchase(overrides: Partial<RawRow> = {}): RawRow {
  const amount = overrides.amount ?? 100;
  return {
    date: "2026-07-01",
    description: "COMPRA SINTETICA EXEMPLO",
    amount,
    amountFormat: "decimal-comma",
    hadDecimalSeparator: true,
    amountRaw: `${amount.toFixed(2).replace(".", ",")}`,
    ...overrides,
  };
}

function reversal(overrides: Partial<RawRow> = {}): RawRow {
  const amount = overrides.amount ?? 50;
  return {
    date: "2026-07-02",
    description: "ESTORNO COMPRA SINTETICA",
    amount,
    direction: "credit",
    amountFormat: "decimal-comma",
    hadDecimalSeparator: true,
    amountRaw: `-${amount.toFixed(2).replace(".", ",")}`,
    ...overrides,
  };
}

function parsedFile(
  text: string,
  rows: RawRow[],
  futureRows: RawRow[] = [],
): ParsedFile {
  return {
    rows,
    futureRows,
    text,
    source: "PDF",
    warnings: [],
    meta: { lines: rows.length },
  };
}

describe("layout - reparo de kerning e proteção de sinais/datas", () => {
  it("repara espaços internos em números, percentuais e datas sem tocar descrições", () => {
    expect(repairPdfItemText("129, 95")).toBe("129,95");
    expect(repairPdfItemText("17 2,30")).toBe("172,30");
    expect(repairPdfItemText("3.8 94,54")).toBe("3.894,54");
    expect(repairPdfItemText("R$ 4.05 9,14")).toBe("R$ 4.059,14");
    expect(repairPdfItemText("-48, 10")).toBe("-48,10");
    expect(repairPdfItemText("15,10 %")).toBe("15,10%");
    expect(repairPdfItemText("03/0 7/2 026")).toBe("03/07/2026");
    expect(repairPdfItemText("PAG AM ENT O")).toBe("PAG AM ENT O");
  });

  it("não cola valor negativo à data/parcela anterior (01/02 -48,10 permanece separado)", () => {
    const line = "27/06 CANC PARCELA 01/02 -48,10";
    const normalized = normalizeDateSpacing(line);
    expect(normalized).toBe(line);
    const parsed = parsePdfText(normalized, "PDF", { referenceDate: "2026-08-03" });
    expect(parsed.rows).toHaveLength(1);
    expect(parsed.rows[0]).toMatchObject({
      date: "2026-06-27",
      amount: 48.1,
      amountRaw: "-48,10",
      description: "CANC PARCELA 01/02",
    });
    expect(parsed.skippedLines ?? []).toHaveLength(0);
  });

  it("resolve virada de ano usando a data de fechamento/vencimento como referência", () => {
    // Fatura de jan/2027 (fechamento 27/12/2026): compras de dez/2026 e nov/2026.
    expect(parseDateWithReference("25/12", "2027-01-03")).toBe("2026-12-25");
    expect(parseDateWithReference("29/11", "2027-01-03")).toBe("2026-11-29");
    expect(parseDateWithReference("03/01", "2027-01-03")).toBe("2027-01-03");
    // Fatura de jul/2026: parcelas compradas em nov/2025 e fev/2026.
    expect(parseDateWithReference("22/11", "2026-07-03")).toBe("2025-11-22");
    expect(parseDateWithReference("07/02", "2026-07-03")).toBe("2026-02-07");
  });

  it("não confunde sufixo C/D de descrição (07 CRISTAL / 44 COZINHA) com valor bancário", () => {
    const parsed = parsePdfText(
      [
        "29/07 MERCADO 07 CRISTAL EXEMPLO 189,42",
        "30/07 LOJA 44 COZINHA EXEMPLO 58,00",
      ].join("\n"),
      "PDF",
      { referenceDate: "2026-09-03" },
    );
    expect(parsed.rows.map((row) => row.amount)).toEqual([189.42, 58]);
    expect(parsed.rows.every((row) => !row.amountSuspect)).toBe(true);
    expect(parsed.rows[0]).toMatchObject({ direction: undefined });
  });
});

describe("parseCreditCard - fixture anonimizada de fatura com kerning", () => {
  const fixture = JSON.parse(
    readFileSync(
      path.join(process.cwd(), "tests/fixtures/credit-card-legacy-kerning.anonymized.json"),
      "utf8",
    ),
  ) as { pageWidth: number; referenceDate: string; items: PdfTextItem[] };

  it("isola a seção real de encargos, ignora a simulação da página 1 e extrai o resumo informativo", () => {
    const layout = reconstructLayout(fixture.items, { pageWidth: fixture.pageWidth });
    const text = layout.lines.join("\n");
    const card = parseCreditCard({
      rows: [purchase({ amount: 1000 })],
      text,
      referenceDate: fixture.referenceDate,
    });
    const meta = card.metadata.creditCard!;

    expect(meta.declaredPurchasesTotal).toBe(1000);
    expect(meta.declaredInvoiceTotal).toBe(1101.37);
    // Simulação da página 1 (R$ 9.999,99 / R$ 8.888,88) nunca contamina encargos.
    expect(meta.chargesAmount).toBe(101.37);
    expect(meta.previousInvoiceTotal).toBe(1000);
    expect(meta.lastPaymentAmount).toBe(1000);
    expect(meta.lastPaymentDate).toBe("2026-07-03");
    expect(meta.financedBalance).toBe(0);
    expect(meta.nextInvoiceAmount).toBe(750.81);
    expect(meta.otherInvoicesAmount).toBe(895);
    expect(meta.futureInstallmentsTotal).toBe(1645.81);
    expect(meta.creditLimitTotal).toBe(6680);
    expect(meta.creditLimitUsed).toBe(3827.33);
    expect(meta.creditLimitAvailable).toBe(2852.67);
    expect(meta.openingDate).toBe("2026-05-27");
    expect(meta.closingDate).toBe("2026-06-26");
    expect(meta.nextClosingDate).toBe("2026-07-27");
    expect(meta.dueDate).toBe("2026-07-03");

    const chargeRows = card.rows.filter((row) => row.statementCharge === true);
    expect(chargeRows.map((row) => row.amount)).toEqual([20.25, 1.33, 79.79]);
    expect(chargeRows.every((row) => row.type === "EXPENSE")).toBe(true);
    expect(
      chargeRows.every((row) => row.categorySlug === "seguros-taxas-assinaturas"),
    ).toBe(true);
    expect(chargeRows.some((row) => row.amount === 0)).toBe(false);
    expect(card.warnings.some((warning) => /Encargos reais/.test(warning))).toBe(true);

    const rec = computeCreditCardReconciliation({
      rows: card.rows,
      metadata: card.metadata,
    });
    expect(rec.status).toBe("RECONCILED");
    expect(rec.overallStatus).toBe("OK");
    expect(rec.level1).toMatchObject({ status: "OK", calculatedTotal: 1000 });
    expect(rec.level2).toMatchObject({ status: "OK", calculatedTotal: 1101.37 });
    expect(rec.bonus.nextInvoices.status).toBe("OK");
    expect(rec.bonus.limitUsage.status).toBe("DIVERGENTE");
    expect(rec.bonus.limitTotal.status).toBe("OK");
  });
});

describe("parseCreditCard - encargos reais, saldo financiado, estornos e isolamento", () => {
  it("fatura sem encargos reais não gera linha de encargo e ignora simulação", () => {
    const text = [
      "Total da fatura anterior 100,00",
      "Pagamento efetuado em 03/06/2026 -100,00",
      "Saldo financiado 0,00",
      "Lançamentos atuais 500,00",
      "Total desta fatura 500,00",
      "Encargos R$ 296,47",
      "IOF R$ 12,45",
      "Total a pagar R$ 900,00",
      "Encargos cobrados nesta fatura",
      "Juros do rotativo 15,10 % 0,00",
      "Juros de mora 1,00 % am 0,00",
      "Multa por atraso 2,00 % 0,00",
      "IOF de financiamento (0,38 % + 0,00820 % a.d.) 0,00",
      "Total de encargos em R$ 0,00",
      "Novo teto de juros do cartão de crédito",
    ].join("\n");
    const card = parseCreditCard({ rows: [purchase({ amount: 500 })], text });
    const meta = card.metadata.creditCard!;
    expect(meta.chargesAmount).toBe(0);
    expect(card.rows.filter((row) => row.statementCharge)).toHaveLength(0);
    expect(card.rows).toHaveLength(1);
    expect(meta.invoiceTotal).toBe(500);
    expect(meta.declaredInvoiceTotal).toBe(500);
    expect(meta.lastPaymentAmount).toBe(100);
    expect(meta.lastPaymentDate).toBe("2026-06-03");
    expect(card.warnings.some((warning) => /Encargos reais/.test(warning))).toBe(false);
    const rec = computeCreditCardReconciliation({ rows: card.rows, metadata: card.metadata });
    expect(rec.level1).toMatchObject({ status: "OK", calculatedTotal: 500 });
    expect(rec.level2.status).toBe("OK");
  });

  it("saldo financiado: Nível 1 e Nível 2 fecham separadamente (explícito e calculado)", () => {
    const baseLines = [
      "Total da fatura anterior 2.000,00",
      "Pagamento efetuado em 10/01/2026 -1.200,00",
      "Lançamentos no cartão 950,00",
      "Lançamentos atuais 950,00",
      "Encargos cobrados nesta fatura",
      "Juros do rotativo 10,00 % 20,00",
      "Juros de mora 1,00 % am 5,00",
      "Multa por atraso 2,00 % 0,00",
      "IOF de financiamento 0,00",
      "Total de encargos em R$ 25,00",
      "Total desta fatura 1.775,00",
    ];
    const rows = [
      purchase({ amount: 1000, description: "COMPRA SINTETICA EXEMPLO" }),
      reversal({ amount: 50, description: "DEVOLUCAO COMPRA SINTETICA" }),
    ];
    const explicit = parseCreditCard({
      rows,
      text: [
        "Total da fatura anterior 2.000,00",
        "Pagamento efetuado em 10/01/2026 -1.200,00",
        "Saldo financiado 800,00",
        ...baseLines.slice(2),
      ].join("\n"),
    });
    const implicit = parseCreditCard({ rows, text: baseLines.join("\n") });

    for (const card of [explicit, implicit]) {
      const meta = card.metadata.creditCard!;
      expect(meta.declaredPurchasesTotal).toBe(950);
      expect(meta.financedBalance).toBe(800);
      expect(meta.chargesAmount).toBe(25);
      expect(meta.previousInvoiceTotal).toBe(2000);
      expect(meta.lastPaymentAmount).toBe(1200);
      expect(meta.lastPaymentDate).toBe("2026-01-10");
      expect(meta.invoiceTotal).toBe(1775);
      const chargeRows = card.rows.filter((row) => row.statementCharge);
      expect(chargeRows.map((row) => row.amount)).toEqual([20, 5]);
      // Pagamento da fatura anterior nunca vira despesa.
      expect(card.rows.some((row) => /PAGAMENTO/i.test(row.description))).toBe(false);
      // Estorno casou com a compra e reduziu o valor (sem linha REFUND residual).
      expect(card.rows.filter((row) => row.type === "REFUND")).toHaveLength(0);
      expect(card.rows.find((row) => row.description.includes("COMPRA SINTETICA"))?.amount).toBe(
        950,
      );

      const rec = computeCreditCardReconciliation({
        rows: card.rows,
        metadata: card.metadata,
      });
      expect(rec.level1).toMatchObject({ status: "OK", calculatedTotal: 950 });
      expect(rec.level1.differenceCents).toBe(0n);
      expect(rec.level2).toMatchObject({ status: "OK", calculatedTotal: 1775 });
      expect(rec.level2.differenceCents).toBe(0n);
      expect(rec.overallStatus).toBe("OK");
    }
  });

  it("estornos (casados e não casados), sinal negativo e parcelas preservadas", () => {
    const rows = [
      purchase({ amount: 100, description: "COMPRA MERCADO EXEMPLO" }),
      purchase({
        amount: 200,
        description: "NOTEBOOK EXEMPLO 3/10",
        date: "2026-06-01",
      }),
      reversal({ amount: 40, description: "ESTORNO COMPRA MERCADO" }),
      // Sinal negativo extraído de PDF (direction "debit" no parser genérico).
      reversal({
        amount: 15,
        description: "AJUSTE CREDITO AVULSO",
        direction: "debit",
        amountRaw: "-15,00",
      }),
      reversal({
        amount: 500,
        description: "PAGAMENTO FATURA",
        amountRaw: "-500,00",
      }),
    ];
    const text = [
      "Total da fatura anterior 500,00",
      "Pagamento efetuado em 03/06/2026 -500,00",
      "Saldo financiado 0,00",
      "Lançamentos no cartão 245,00",
      "Total desta fatura 245,00",
    ].join("\n");
    const card = parseCreditCard({ rows, text });
    const meta = card.metadata.creditCard!;
    expect(card.rows.map((row) => ({ amount: row.amount, type: row.type ?? "EXPENSE" }))).toEqual([
      { amount: 60, type: "EXPENSE" },
      { amount: 200, type: "EXPENSE" },
      { amount: 15, type: "REFUND" },
    ]);
    const refundRow = card.rows.find((row) => row.type === "REFUND")!;
    expect(refundRow).toMatchObject({
      direction: "credit",
      kind: "REFUND",
      description: "AJUSTE CREDITO AVULSO",
    });
    expect(card.rows.some((row) => /PAGAMENTO/i.test(row.description))).toBe(false);
    expect(meta).toMatchObject({
      totalPurchasesAmount: 245,
      reversed: 55,
      installmentCount: 1,
      installmentTotal: 200,
      lastPaymentAmount: 500,
      lastPaymentDate: "2026-06-03",
    });
    expect(meta.futureCommitted).toBeCloseTo(200 * 7, 2);
    const rec = computeCreditCardReconciliation({ rows: card.rows, metadata: card.metadata });
    expect(rec.expensesCents).toBe(26000n);
    expect(rec.refundsCents).toBe(1500n);
    expect(rec.purchasesCents).toBe(24500n);
    expect(rec.level1).toMatchObject({ status: "OK", calculatedTotal: 245 });
    expect(rec.level2).toMatchObject({ status: "OK", calculatedTotal: 245 });
  });

  it("valores de próximas faturas e limites ficam isolados das despesas do mês", () => {
    const text = [
      "Lançamentos no cartão 100,00",
      "Total desta fatura 100,00",
      "Próxima fatura 777,77",
      "Demais faturas 333,33",
      "Total para próximas faturas 1.111,10",
      "Limite total de crédito 9.000,00",
      "Limite total utilizado 1.211,10",
      "Limite disponível 7.788,90",
    ].join("\n");
    const card = parseCreditCard({ rows: [purchase({ amount: 100 })], text });
    const meta = card.metadata.creditCard!;
    expect(meta.nextInvoiceAmount).toBe(777.77);
    expect(meta.otherInvoicesAmount).toBe(333.33);
    expect(meta.futureInstallmentsTotal).toBe(1111.1);
    expect(meta.creditLimitTotal).toBe(9000);
    expect(meta.creditLimitUsed).toBe(1211.1);
    expect(meta.creditLimitAvailable).toBe(7788.9);
    expect(card.rows).toHaveLength(1);
    expect(card.rows[0]).toMatchObject({ amount: 100 });
    for (const informational of [777.77, 333.33, 1111.1, 9000, 1211.1, 7788.9]) {
      expect(card.rows.some((row) => row.amount === informational)).toBe(false);
    }
    expect(meta.invoiceTotal).toBe(100);
    expect(card.metadata.totals.expenses).toBe(100);
    const rec = computeCreditCardReconciliation({ rows: card.rows, metadata: card.metadata });
    expect(rec.extractedTotal).toBe(100);
    expect(rec.chargesCents).toBe(0n);
  });

  it("fallback consolidado: seção real só com total gera uma única linha de encargo", () => {
    const text = [
      "Lançamentos no cartão 100,00",
      "Total desta fatura 112,34",
      "Encargos cobrados nesta fatura",
      "Total de encargos em R$ 12,34",
      "Novo teto de juros do cartão de crédito",
    ].join("\n");
    const card = parseCreditCard({ rows: [purchase({ amount: 100 })], text });
    const charges = card.rows.filter((row) => row.statementCharge);
    expect(charges).toHaveLength(1);
    expect(charges[0]).toMatchObject({
      amount: 12.34,
      type: "EXPENSE",
      description: "Encargos cobrados nesta fatura (encargo real)",
    });
  });
});

describe("computeCreditCardReconciliation - 2 níveis e provas bônus", () => {
  const rows = [
    { amount: 1000, type: "EXPENSE" },
    { amount: 50, type: "REFUND" },
    { amount: 25, type: "EXPENSE", statementCharge: true },
  ];
  const metadata = cardMetadata({
    totalPurchasesAmount: 950,
    declaredPurchasesTotal: 950,
    chargesAmount: 25,
    financedBalance: 200,
    declaredInvoiceTotal: 1175,
    nextInvoiceAmount: 500,
    otherInvoicesAmount: 200,
    futureInstallmentsTotal: 700,
    creditLimitUsed: 1650,
    creditLimitAvailable: 3350,
    creditLimitTotal: 5000,
  });

  it("fecha Nível 1, Nível 2 e as três provas bônus, excluindo encargo do subtotal de compras", () => {
    const rec = computeCreditCardReconciliation({ rows, metadata });
    expect(rec.status).toBe("RECONCILED");
    expect(rec.overallStatus).toBe("OK");
    expect(rec.expensesCents).toBe(100000n);
    expect(rec.refundsCents).toBe(5000n);
    expect(rec.purchasesCents).toBe(95000n);
    expect(rec.chargesCents).toBe(2500n);
    expect(rec.financedCents).toBe(20000n);
    expect(rec.extractedCents).toBe(117500n);
    expect(rec.level1).toMatchObject({
      status: "OK",
      calculatedTotal: 950,
      declaredTotal: 950,
      differenceCents: 0n,
    });
    expect(rec.level2).toMatchObject({
      status: "OK",
      calculatedTotal: 1175,
      declaredTotal: 1175,
      differenceCents: 0n,
    });
    expect(rec.bonus.nextInvoices).toMatchObject({
      status: "OK",
      calculatedTotal: 700,
      declaredTotal: 700,
    });
    expect(rec.bonus.limitUsage).toMatchObject({
      status: "OK",
      calculatedTotal: 1650,
      declaredTotal: 1650,
    });
    expect(rec.bonus.limitTotal).toMatchObject({
      status: "OK",
      calculatedTotal: 5000,
      declaredTotal: 5000,
    });
  });

  it("detecta divergência em cada nível separadamente e nunca considera OK", () => {
    const baseCard = metadata.creditCard!;
    const level1Bad = computeCreditCardReconciliation({
      rows,
      metadata: cardMetadata({
        ...baseCard,
        declaredPurchasesTotal: 951,
      }),
    });
    expect(level1Bad.level1).toMatchObject({
      status: "DIVERGENTE",
      difference: -1,
      differenceAbs: 1,
    });
    expect(level1Bad.level2.status).toBe("OK");
    expect(level1Bad.overallStatus).toBe("DIVERGENTE");
    expect(level1Bad.status).toBe("MISMATCH");
    expect(level1Bad.mismatchBeyondTolerance).toBe(true);

    const level2Bad = computeCreditCardReconciliation({
      rows,
      metadata: cardMetadata({
        ...baseCard,
        declaredInvoiceTotal: 1180,
      }),
    });
    expect(level2Bad.level1.status).toBe("OK");
    expect(level2Bad.level2).toMatchObject({
      status: "DIVERGENTE",
      difference: -5,
      differenceAbs: 5,
    });
    expect(level2Bad.status).toBe("MISMATCH");

    const oneCent = computeCreditCardReconciliation({
      rows,
      metadata: cardMetadata({
        ...baseCard,
        declaredInvoiceTotal: 1175.01,
      }),
    });
    expect(oneCent.level2.status).toBe("OK");
    expect(oneCent.status).toBe("RECONCILED");
  });

  it("provas bônus ausentes ficam NAO_DECLARADO e divergentes não alteram o status principal", () => {
    const baseCard = metadata.creditCard!;
    const missing = computeCreditCardReconciliation({
      rows,
      metadata: cardMetadata({
        ...baseCard,
        declaredPurchasesTotal: null,
        declaredInvoiceTotal: 1175,
        nextInvoiceAmount: null,
        otherInvoicesAmount: null,
        futureInstallmentsTotal: null,
        creditLimitUsed: null,
        creditLimitAvailable: null,
        creditLimitTotal: null,
      }),
    });
    expect(missing.level1.status).toBe("NAO_DECLARADO");
    expect(missing.level2.status).toBe("OK");
    expect(missing.bonus.nextInvoices.status).toBe("NAO_DECLARADO");
    expect(missing.bonus.limitUsage.status).toBe("NAO_DECLARADO");
    expect(missing.bonus.limitTotal.status).toBe("NAO_DECLARADO");
    expect(missing.status).toBe("RECONCILED");

    const bonusBad = computeCreditCardReconciliation({
      rows,
      metadata: cardMetadata({
        ...baseCard,
        nextInvoiceAmount: 500,
        otherInvoicesAmount: 201,
        creditLimitUsed: 1700,
        creditLimitAvailable: 3300,
        creditLimitTotal: 5001,
      }),
    });
    expect(bonusBad.level1.status).toBe("OK");
    expect(bonusBad.level2.status).toBe("OK");
    expect(bonusBad.bonus.nextInvoices.status).toBe("DIVERGENTE");
    expect(bonusBad.bonus.limitUsage.status).toBe("DIVERGENTE");
    expect(bonusBad.bonus.limitTotal.status).toBe("DIVERGENTE");
    expect(bonusBad.status).toBe("RECONCILED");
    expect(bonusBad.overallStatus).toBe("OK");

    const empty = computeCreditCardReconciliation({
      rows: [],
      metadata: { documentType: "CREDIT_CARD", totals: { total: 0, income: 0, expenses: 0, reimbursable: 0, installments: 0 } },
    });
    expect(empty.status).toBe("UNVERIFIABLE");
    expect(empty.overallStatus).toBe("NAO_DECLARADO");
  });
});

describe("cascata local 100% no navegador - Passagem 2 automática", () => {
  const invoiceText = (declaredPurchases: number, declaredInvoice: number) =>
    [
      `Lançamentos no cartão ${declaredPurchases.toFixed(2).replace(".", ",")}`,
      `Total desta fatura ${declaredInvoice.toFixed(2).replace(".", ",")}`,
      "Encargos cobrados nesta fatura",
      "Juros do rotativo 1,00 % 0,00",
      "Novo teto de juros do cartão de crédito",
    ].join("\n");

  it("não aciona a Passagem 2 quando a Passagem 1 fecha sem suspeitas", async () => {
    const extractLayout = vi.fn(async () =>
      parsedFile(invoiceText(100, 100), [purchase({ amount: 100 })]),
    );
    const extractOcr = vi.fn(async () => parsedFile(invoiceText(100, 100), [purchase({ amount: 100 })]));
    const result = await runCreditCardPdfCascade({ extractLayout, extractOcr });
    expect(extractLayout).toHaveBeenCalledTimes(1);
    expect(extractOcr).not.toHaveBeenCalled();
    expect(result.winner.method).toBe("GEOMETRIC");
    expect(result.extraction).toMatchObject({
      pass: 1,
      method: "GEOMETRIC",
      triggered: false,
      attempts: 1,
      reasons: [],
    });
  });

  it("aciona a Passagem 2 por divergência e escolhe a leitura geométrica alternativa que fecha a prova", async () => {
    const extractLayout = vi.fn(async (layout?: { tolerance?: number }) => {
      if (layout) {
        return parsedFile(invoiceText(100, 100), [purchase({ amount: 100 })]);
      }
      return parsedFile(invoiceText(150, 150), [purchase({ amount: 100 })]);
    });
    const extractOcr = vi.fn(async () => parsedFile(invoiceText(100, 100), [purchase({ amount: 100 })]));
    const result = await runCreditCardPdfCascade({ extractLayout, extractOcr });
    expect(result.winner.method).toBe("LAYOUT_TOLERANCE");
    expect(result.extraction).toMatchObject({
      pass: 2,
      method: "LAYOUT_TOLERANCE",
      triggered: true,
      reasons: ["DIVERGENCE"],
    });
    expect(result.extraction.attempts).toBeGreaterThanOrEqual(2);
    expect(extractOcr).not.toHaveBeenCalled();
    expect(result.winner.evaluation.reconciliation.level1.status).toBe("OK");
    expect(result.winner.evaluation.reconciliation.level2.status).toBe("OK");
    expect(result.warnings.some((warning) => /Passagem 2/.test(warning))).toBe(true);
  });

  it("aciona a Passagem 2 por linha suspeita mesmo com prova fechada e escolhe candidato sem suspeitas", async () => {
    const suspectRow: RawRow = {
      date: "2026-07-01",
      description: "COMPRA SINTETICA EXEMPLO",
      amount: 100,
      amountFormat: "integer",
      hadDecimalSeparator: false,
      amountRaw: "100",
    };
    const extractLayout = vi.fn(async (layout?: { tolerance?: number }) => {
      if (layout) return parsedFile(invoiceText(100, 100), [purchase({ amount: 100 })]);
      return parsedFile(invoiceText(100, 100), [suspectRow]);
    });
    const result = await runCreditCardPdfCascade({
      extractLayout,
      extractOcr: async () => parsedFile(invoiceText(100, 100), [purchase({ amount: 100 })]),
    });
    expect(result.extraction.triggered).toBe(true);
    expect(result.extraction.reasons).toContain("SUSPECT_ROWS");
    expect(result.winner.method).toBe("LAYOUT_TOLERANCE");
    expect(result.winner.evaluation.suspectCount).toBe(0);
  });

  it("aciona a Passagem 2 por zero compras em documento com seção de compras e usa OCR local como fallback", async () => {
    const emptyText = "Lançamentos: compras e saques\nTotal desta fatura 250,00";
    const extractLayout = vi.fn(async (layout?: { tolerance?: number }) =>
      parsedFile(layout ? emptyText : "Lançamentos: compras e saques", []),
    );
    const extractOcr = vi.fn(async () =>
      parsedFile(invoiceText(250, 250), [purchase({ amount: 250 })]),
    );
    const result = await runCreditCardPdfCascade({ extractLayout, extractOcr });
    expect(extractOcr).toHaveBeenCalledTimes(1);
    expect(result.winner.method).toBe("OCR");
    expect(result.extraction).toMatchObject({
      pass: 2,
      method: "OCR",
      triggered: true,
    });
    expect(result.extraction.reasons).toContain("ZERO_PURCHASES");
    expect(result.winner.evaluation.reconciliation.level2.status).toBe("OK");
  });

  it("nunca piora silenciosamente leitura válida: empate ou candidato pior mantém a Passagem 1", async () => {
    const suspectRow: RawRow = {
      date: "2026-07-01",
      description: "COMPRA SINTETICA EXEMPLO",
      amount: 100,
      amountFormat: "integer",
      hadDecimalSeparator: false,
      amountRaw: "100",
    };
    const extractLayout = vi.fn(async (layout?: { tolerance?: number }) => {
      if (layout) return parsedFile(invoiceText(100, 100), [suspectRow]);
      return parsedFile(invoiceText(100, 100), [suspectRow]);
    });
    const extractOcr = vi.fn(async () =>
      parsedFile(invoiceText(150, 150), [purchase({ amount: 100 })]),
    );
    const result = await runCreditCardPdfCascade({ extractLayout, extractOcr });
    expect(result.extraction.triggered).toBe(true);
    expect(result.winner.method).toBe("GEOMETRIC");
    expect(result.extraction.pass).toBe(1);
    expect(result.candidates.map((candidate) => candidate.method)).toContain("OCR");
    // Candidato pior não é escolhido; empate mantém o primeiro.
    const tieA = result.candidates[0]!;
    const tieB: CreditCardCandidate = { ...tieA, method: "LAYOUT_ANCHOR" };
    expect(chooseBestCreditCardCandidate([tieA, tieB]).method).toBe("GEOMETRIC");
  });

  it("sem nenhuma passagem fechando, mantém a melhor leitura e expõe a diferença exata em alerta", async () => {
    const suspectRow: RawRow = {
      date: "2026-07-01",
      description: "COMPRA SINTETICA EXEMPLO",
      amount: 100,
      amountFormat: "integer",
      hadDecimalSeparator: false,
      amountRaw: "100",
    };
    const badText = invoiceText(150, 150);
    const result = await runCreditCardPdfCascade({
      extractLayout: async (layout) =>
        parsedFile(
          layout && layout.tolerance
            ? invoiceText(120, 120)
            : badText,
          [suspectRow],
        ),
      extractOcr: async () => parsedFile(badText, [suspectRow]),
    });
    const trigger = evaluateSecondPassTrigger(result.candidates[0]!);
    expect(trigger.triggered).toBe(true);
    expect(trigger.reasons).toEqual(
      expect.arrayContaining(["DIVERGENCE", "SUSPECT_ROWS"]),
    );
    expect(result.winner.method).toBe("GEOMETRIC");
    expect(result.winner.evaluation.proofClosed).toBe(false);
    const rec: CreditCardReconciliationResult = result.winner.evaluation.reconciliation;
    expect(rec.level1.differenceAbs).toBe(50);
    expect(rec.level2.differenceAbs).toBe(50);
    expect(result.warnings.some((warning) => /Nenhuma passagem fechou/.test(warning))).toBe(
      true,
    );
    expect(result.warnings.some((warning) => /R\$ 50,00/.test(warning))).toBe(true);
  });
});
