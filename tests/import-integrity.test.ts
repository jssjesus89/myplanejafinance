import { beforeEach, describe, expect, it } from "vitest";
import { reconstructLayout, type PdfTextItem } from "@/lib/import/layout";
import { parseCreditCard } from "@/lib/import/credit-card";
import { computeCreditCardReconciliation } from "@/lib/import/credit-card-reconciliation";
import { parsePdfText } from "@/lib/import/parse";
import type { DocumentMetadata } from "@/lib/import/types";
import { importBatchSchema, importRowSchema, importMetadataSchema } from "@/lib/validators";
import { getDemoState, resetDemoState } from "@/lib/demo-store";
import {
  createTransaction,
  getTransactionById,
  replaceImportedTransaction,
  resetFinancialData,
} from "@/lib/repository";

const HEIGHT = 9;

function textItem(
  str: string,
  x: number,
  y: number,
  height = HEIGHT,
): PdfTextItem {
  return {
    str,
    x,
    y,
    width: Math.max(1, Array.from(str).length * height * 0.5),
    height,
  };
}

function appendFragments(
  items: PdfTextItem[],
  parts: string[],
  x: number,
  y: number,
): number {
  let cursor = x;
  for (const part of parts) {
    const item = textItem(part, cursor, y);
    items.push(item);
    cursor += (item.width ?? 0) + 0.3;
  }
  return cursor;
}

function metadataWithDeclaredTotal(
  declaredInvoiceTotal: number | null,
  overrides: Partial<NonNullable<DocumentMetadata["creditCard"]>> = {},
): DocumentMetadata {
  return {
    documentType: "CREDIT_CARD",
    creditCard: {
      invoiceTotal: declaredInvoiceTotal ?? 0,
      declaredInvoiceTotal,
      totalPurchasesAmount: 0,
      chargesAmount: 0,
      installmentTotal: 0,
      futureCommitted: 0,
      reversed: 0,
      reimbursableTotal: 0,
      installmentCount: 0,
      ...overrides,
    },
    totals: { total: 0, income: 0, expenses: 0, reimbursable: 0, installments: 0 },
  };
}

describe("Frente A — reconstrução geométrica de valores e datas", () => {
  it("caso #1: '14' + '5,91' em kerning adjacente vira 145,91 sem resíduo na descrição", () => {
    const layout = reconstructLayout(
      [
        textItem("07/09", 40, 100),
        textItem("AUTO POSTO PORTAL DEITA", 70, 100),
        textItem("14", 300, 100),
        textItem("5,91", 309.3, 100),
      ],
      { pageWidth: 600 },
    );
    expect(layout.columns).toBe(1);
    expect(layout.lines[0]).toBe("07/09 AUTO POSTO PORTAL DEITA 145,91");

    const parsed = parsePdfText(layout.lines.join("\n"), "PDF", {
      referenceDate: "2026-09-20",
    });
    expect(parsed.rows).toHaveLength(1);
    expect(parsed.rows[0]).toMatchObject({
      date: "2026-09-07",
      description: "AUTO POSTO PORTAL DEITA",
      amount: 145.91,
    });
    expect(parsed.rows[0]!.description).not.toContain("14");
    expect(parsed.rows[0]!.amountSuspect).toBeUndefined();
  });

  it("caso #2: '15' + ',33' em kerning adjacente vira 15,33 sem resíduo na descrição", () => {
    const layout = reconstructLayout(
      [
        textItem("02/09", 40, 100),
        textItem("DL *UberRides", 70, 100),
        textItem("15", 300, 100),
        textItem(",33", 309.3, 100),
      ],
      { pageWidth: 600 },
    );
    expect(layout.lines[0]).toBe("02/09 DL *UberRides 15,33");

    const parsed = parsePdfText(layout.lines.join("\n"), "PDF", {
      referenceDate: "2026-09-20",
    });
    expect(parsed.rows).toHaveLength(1);
    expect(parsed.rows[0]).toMatchObject({
      date: "2026-09-02",
      description: "DL *UberRides",
      amount: 15.33,
    });
    expect(parsed.rows[0]!.description).not.toContain(",33");
    expect(parsed.rows[0]!.amountSuspect).toBeUndefined();
  });

  it("reconstitui também 1.234 + ,56 e 04 + /09 e separa palavras/colunas reais", () => {
    const layout = reconstructLayout(
      [
        textItem("04", 40, 100),
        textItem("/09", 49.3, 100),
        textItem("PADARIA CENTRAL", 70, 100),
        textItem("1.234", 300, 100),
        textItem(",56", 323.3, 100),
      ],
      { pageWidth: 600 },
    );
    expect(layout.lines[0]).toBe("04/09 PADARIA CENTRAL 1.234,56");
    const parsed = parsePdfText(layout.lines.join("\n"), "PDF", {
      referenceDate: "2026-09-20",
    });
    expect(parsed.rows[0]).toMatchObject({
      date: "2026-09-04",
      description: "PADARIA CENTRAL",
      amount: 1234.56,
    });
  });

  it("caso #3: duas colunas com datas/valores fragmentados extraem todas as 34 compras (02/09, 03/09 e 6x 04/09)", () => {
    const items: PdfTextItem[] = [];
    const leftRows: Array<[string, string, string]> = [
      ["07/02", "MERCADO CAR-C 08/10", "123,09"],
      ["01/05", "DECOLAR VIAGENS", "21,40"],
      ["17/05", "HNA HOTEL", "129,28"],
      ["28/06", "MERCADO LIVRE", "70,65"],
      ["05/07", "MERCADO LIVRE", "56,84"],
      ["02/08", "SHOPEE SHOPPING", "26,17"],
      ["26/08", "DL *UberRidesSaoPauloBR", "42,19"],
      ["28/08", "DL *UberRidesSaoPauloBR", "20,58"],
      ["28/08", "DL *UberRidesSaoPauloBR", "5,00"],
      ["29/08", "AUTO POSTO PORTAL DEITA OUTROS ITAPECERICA", "141,15"],
      ["29/08", "ENTREPOSTO DE CARNES", "184,81"],
      ["30/08", "MERCADO PAGO MERCADOS", "62,79"],
      ["30/08", "DL *UberRidesSaoPauloBR", "147,78"],
      ["30/08", "DL *UberRidesSaoPauloBR", "30,00"],
      ["31/08", "QUIZINHOS BAR BRASILIA", "47,00"],
      ["31/08", "SEM PARAR OSASCOBR", "47,00"],
    ];
    leftRows.forEach(([date, description, value], index) => {
      const y = 760 - index * 18;
      items.push(textItem(date, 30, y), textItem(description, 66, y), textItem(value, 340, y));
    });

    const rightRows: Array<{
      date: string[];
      description: string;
      value: string[];
    }> = [
      { date: ["31/08"], description: "DL*UberRidesSaoPauloBR", value: ["47,00"] },
      { date: ["01/09"], description: "QUIZINHOS BAR BRASILIA", value: ["39,30"] },
      { date: ["01/09"], description: "ARMAZEM DO JUCABRASILIA", value: ["152,09"] },
      { date: ["01/09"], description: "DL *UberRidesSaoPauloBR", value: ["40,27"] },
      { date: ["02", "/09"], description: "MANGAI DF IDBRASILIA", value: ["92,40"] },
      { date: ["02/09"], description: "DL *UberRides", value: ["15", ",33"] },
      { date: ["03", "/09"], description: "GRUPO MADERO BRASILIA", value: ["92,40"] },
      { date: ["03/09"], description: "MANGAI DF IDBRASILIA", value: ["58,30"] },
      { date: ["04", "/09"], description: "LETSIDEA BRASILIA HOTB", value: ["32", ",00"] },
      { date: ["04", "/09"], description: "DL*UberRidesSaoPauloBR", value: ["35,50"] },
      { date: ["04", "/09"], description: "Vindi *TioPao 01/03 saude", value: ["140,91"] },
      { date: ["04", "/09"], description: "DL *UberRides", value: ["147,81"] },
      { date: ["04", "/09"], description: "DL *UberRides", value: ["30,00"] },
      { date: ["04", "/09"], description: "HOSPEDARIA SEDUCOITA", value: ["172,00"] },
      { date: ["05/09"], description: "Google YouTubePremiumSA", value: ["26,90"] },
      { date: ["07/09"], description: "AUTO POSTO RAPOSO TAVCO", value: ["50,00"] },
      { date: ["07/09"], description: "AUTO POSTO PORTAL DEITA", value: ["145,91"] },
      { date: ["08/09"], description: "SEM PARAR OSASCOBR", value: ["194,95"] },
    ];
    rightRows.forEach((row, index) => {
      const y = 760 - index * 18;
      appendFragments(items, row.date, 400, y);
      items.push(textItem(row.description, 426, y));
      appendFragments(items, row.value, 740, y);
    });

    const layout = reconstructLayout(items, { pageWidth: 842 });
    expect(layout.columns).toBe(2);
    expect(layout.lines).toHaveLength(34);

    const parsed = parsePdfText(layout.lines.join("\n"), "PDF", {
      referenceDate: "2026-09-20",
    });
    expect(parsed.rows).toHaveLength(34);
    expect(parsed.skippedLines ?? []).toHaveLength(0);

    const day = (date: string) => parsed.rows.filter((row) => row.date === date);
    expect(day("2026-09-02").map((r) => r.amount).sort((a, b) => a - b)).toEqual([15.33, 92.4]);
    expect(day("2026-09-03").map((r) => r.amount).sort((a, b) => a - b)).toEqual([58.3, 92.4]);
    expect(day("2026-09-04").map((r) => r.amount).sort((a, b) => a - b)).toEqual([
      30, 32, 35.5, 140.91, 147.81, 172,
    ]);
    expect(parsed.rows.filter((r) => r.amount === 92.4)).toHaveLength(2);
    const mangai = parsed.rows.find((r) => r.date === "2026-09-02" && r.amount === 92.4)!;
    expect(mangai.description).toContain("MANGAI DF");
    expect(mangai.description).not.toContain("AUTO POSTO");
    expect(parsed.rows.every((r) => !r.amountSuspect)).toBe(true);

    const card = parseCreditCard({
      text: "Total desta fatura 1.934,52",
      rows: parsed.rows,
    });
    expect(card.rows).toHaveLength(34);
    expect(card.metadata.creditCard?.declaredInvoiceTotal).toBeCloseTo(1_934.52, 2);
  });

  it("normaliza datas com espaço acidental de kerning (04 /09) sem descartar a linha", () => {
    const parsed = parsePdfText("04 /09 LET SIDEA BRASILIA 32,00", "PDF", {
      referenceDate: "2026-09-20",
    });
    expect(parsed.rows).toHaveLength(1);
    expect(parsed.rows[0]).toMatchObject({
      date: "2026-09-04",
      description: "LET SIDEA BRASILIA",
      amount: 32,
    });
    expect(parsed.skippedLines ?? []).toHaveLength(0);
  });
});

describe("Frente B — valores suspeitos, linhas ignoradas e prova de fechamento", () => {
  it("caso #4: separação forçada (OCR ruim) marca amountSuspect/needsReview e nunca aceita em silêncio", () => {
    const parsed = parsePdfText(
      [
        "02/09 DL *UberRides 15 ,33",
        "07/09 AUTO POSTO PORTAL DEITA 14 5,91",
      ].join("\n"),
      "PDF",
      { referenceDate: "2026-09-20" },
    );
    expect(parsed.rows).toHaveLength(2);
    for (const row of parsed.rows) {
      expect(row.amountSuspect).toBe(true);
      expect(row.needsReview).toBe(true);
      expect(row.reviewKind).toBe("AMOUNT");
      expect((row.parseWarnings ?? []).length).toBeGreaterThan(0);
    }
    const first = parsed.rows.find((r) => r.date === "2026-09-02")!;
    expect(first.amount).toBe(15);
    expect(first.parseWarnings?.some((w) => w.includes(",33"))).toBe(true);
    const second = parsed.rows.find((r) => r.date === "2026-09-07")!;
    expect(second.amount).toBe(5.91);
    expect(second.parseWarnings?.some((w) => w.includes("14"))).toBe(true);

    const card = parseCreditCard({
      text: "Total desta fatura 261,24",
      rows: parsed.rows,
    });
    expect(card.rows).toHaveLength(2);
    for (const row of card.rows) {
      expect(row.amountSuspect).toBe(true);
      expect(row.needsReview).toBe(true);
      expect((row.parseWarnings ?? []).length).toBeGreaterThan(0);
    }
  });

  it("inteiro sem ,XX em fatura é sinalizado (não há fallback silencioso para format integer)", () => {
    const parsed = parsePdfText("07/09 COMPRA LOJA 145", "PDF", {
      referenceDate: "2026-09-20",
    });
    expect(parsed.rows).toHaveLength(1);
    expect(parsed.rows[0]).toMatchObject({
      amount: 145,
      amountFormat: "integer",
      amountSuspect: true,
      needsReview: true,
    });
    expect(parsed.rows[0]!.parseWarnings).toContain(
      "Valor sem centavos (,XX): possível valor inteiro ou fragmentado.",
    );

    const card = parseCreditCard({ text: "", rows: parsed.rows });
    expect(card.rows[0]!.amountSuspect).toBe(true);
    expect(card.rows[0]!.needsReview).toBe(true);
  });

  it("caso #5: linha com data válida sem valor aparece em skippedLines (não some em silêncio)", () => {
    const parsed = parsePdfText(
      [
        "04/09 COMPRA SEM VALOR",
        "05/09 LOJA TESTE 10,00",
        "99/99 DATA INVALIDA 20,00",
      ].join("\n"),
      "PDF",
      { referenceDate: "2026-09-20" },
    );
    expect(parsed.rows).toHaveLength(1);
    expect(parsed.rows[0]).toMatchObject({ date: "2026-09-05", amount: 10 });
    expect(parsed.skippedLines).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ reason: "DATA_SEM_VALOR", excerpt: expect.stringContaining("04/09") }),
        expect.objectContaining({ reason: "DATA_INVALIDA", excerpt: expect.stringContaining("99/99") }),
      ]),
    );
  });

  it("parseCreditCard não fabrica encargos residuais e mantém declaredInvoiceTotal ausente como não verificável", () => {
    const parsed = parsePdfText("04/09 COMPRA MERCADO 100,00", "PDF", {
      referenceDate: "2026-09-20",
    });
    const card = parseCreditCard({ text: "Fatura de cartão", rows: parsed.rows });
    expect(card.metadata.creditCard?.declaredInvoiceTotal).toBeNull();
    expect(card.metadata.creditCard?.chargesAmount).toBe(0);
    expect(card.metadata.creditCard?.invoiceTotal).toBe(100);

    const reconciliation = computeCreditCardReconciliation({
      rows: card.rows,
      metadata: card.metadata,
    });
    expect(reconciliation.status).toBe("UNVERIFIABLE");
    expect(reconciliation.declaredTotal).toBeNull();
  });

  it("caso #6: prova de fechamento em BigInt detecta R$ 140,33 e zera ao corrigir 5,91→145,91 e 15,00→15,33", () => {
    const metadata = metadataWithDeclaredTotal(261.24);
    const before = computeCreditCardReconciliation({
      rows: [
        { amount: 100, type: "EXPENSE" },
        { amount: 5.91, type: "EXPENSE" },
        { amount: 15, type: "EXPENSE" },
      ],
      metadata,
    });
    expect(before.status).toBe("MISMATCH");
    expect(before.extractedTotal).toBe(120.91);
    expect(before.declaredTotal).toBe(261.24);
    expect(before.difference).toBe(-140.33);
    expect(before.differenceAbs).toBe(140.33);
    expect(before.differenceCents).toBe(-14033n);
    expect(before.mismatchBeyondTolerance).toBe(true);

    const after = computeCreditCardReconciliation({
      rows: [
        { amount: 100, type: "EXPENSE" },
        { amount: 145.91, type: "EXPENSE" },
        { amount: 15.33, type: "EXPENSE" },
      ],
      metadata,
    });
    expect(after.status).toBe("RECONCILED");
    expect(after.differenceCents).toBe(0n);
    expect(after.extractedTotal).toBe(261.24);
    expect(after.mismatchBeyondTolerance).toBe(false);
  });

  it("tolerância explícita é limitada a R$ 0,01: 1 centavo reconcilia; 2 centavos divergem", () => {
    const oneCent = computeCreditCardReconciliation({
      rows: [{ amount: 100, type: "EXPENSE" }],
      metadata: metadataWithDeclaredTotal(100.01),
    });
    expect(oneCent.differenceCents).toBe(-1n);
    expect(oneCent.status).toBe("RECONCILED");
    expect(oneCent.mismatchBeyondTolerance).toBe(false);

    const twoCents = computeCreditCardReconciliation({
      rows: [{ amount: 100, type: "EXPENSE" }],
      metadata: metadataWithDeclaredTotal(100.02),
    });
    expect(twoCents.differenceCents).toBe(-2n);
    expect(twoCents.status).toBe("MISMATCH");
    expect(twoCents.mismatchBeyondTolerance).toBe(true);

    const strictZero = computeCreditCardReconciliation({
      rows: [{ amount: 100, type: "EXPENSE" }],
      metadata: metadataWithDeclaredTotal(100.01),
      toleranceCents: 0n,
    });
    expect(strictZero.status).toBe("MISMATCH");

    // Pedido acima do teto é limitado a 1 centavo (nunca relaxa além de R$ 0,01).
    const clamped = computeCreditCardReconciliation({
      rows: [{ amount: 100, type: "EXPENSE" }],
      metadata: metadataWithDeclaredTotal(100.02),
      toleranceCents: 99n,
    });
    expect(clamped.toleranceCents).toBe(1n);
    expect(clamped.status).toBe("MISMATCH");
  });

  it("prova de fechamento exclui TRANSFER/INCOME, abate REFUND e soma encargos declarados em BigInt", () => {
    const metadata = metadataWithDeclaredTotal(170, { chargesAmount: 10 });
    const result = computeCreditCardReconciliation({
      rows: [
        { amount: 200, type: "EXPENSE" },
        { amount: 50, type: "REFUND" },
        { amount: 999, type: "TRANSFER" },
        { amount: 888, type: "INCOME" },
      ],
      metadata,
    });
    expect(result.expensesCents).toBe(20000n);
    expect(result.refundsCents).toBe(5000n);
    expect(result.purchasesCents).toBe(15000n);
    expect(result.chargesCents).toBe(1000n);
    expect(result.extractedCents).toBe(16000n);
    expect(result.differenceCents).toBe(-1000n);
    expect(result.status).toBe("MISMATCH");
    expect(result.differenceAbs).toBe(10);
  });
});

describe("contrato Zod .strict() e persistência dos overrides manuais", () => {
  const baseRow = {
    date: "2026-09-07",
    description: "PADARIA CENTRAL",
    amount: 145.91,
    source: "PDF" as const,
  };

  it("importRowSchema aceita apenas manualAmountOverride/manualTypeOverride booleanos e tipo do enum", () => {
    const ok = importRowSchema.safeParse({
      ...baseRow,
      type: "REFUND",
      manualAmountOverride: true,
      manualTypeOverride: true,
    });
    expect(ok.success).toBe(true);
    expect(
      importRowSchema.safeParse({ ...baseRow, manualAmountOverride: "sim" }).success,
    ).toBe(false);
    expect(
      importRowSchema.safeParse({ ...baseRow, manualTypeOverride: "true" }).success,
    ).toBe(false);
    expect(
      importRowSchema.safeParse({ ...baseRow, type: "PIX" }).success,
    ).toBe(false);
    expect(
      importRowSchema.safeParse({ ...baseRow, originalAmount: 5.91 }).success,
    ).toBe(false);
    expect(
      importRowSchema.safeParse({ ...baseRow, originalRawLine: "texto bruto" }).success,
    ).toBe(false);
    expect(
      importRowSchema.safeParse({ ...baseRow, parseWarnings: ["x"] }).success,
    ).toBe(false);
    expect(importRowSchema.safeParse({ ...baseRow, amount: "145,91" }).success).toBe(false);
    expect(importRowSchema.safeParse({ ...baseRow, amount: -1 }).success).toBe(false);
    expect(importRowSchema.safeParse({ ...baseRow, amount: 0 }).success).toBe(false);
    expect(importRowSchema.safeParse({ ...baseRow, amount: 10.005 }).success).toBe(false);
    expect(importRowSchema.safeParse({ ...baseRow, amount: 1_000_000.01 }).success).toBe(false);
  });

  it("importBatchSchema e importMetadataSchema aceitam os novos campos estritamente", () => {
    const batch = importBatchSchema.safeParse({
      source: "PDF",
      documentType: "CREDIT_CARD",
      metadata: {
        creditCard: {
          invoiceTotal: 261.24,
          declaredInvoiceTotal: 261.24,
          chargesAmount: 0,
          totalPurchasesAmount: 261.24,
        },
      },
      rows: [
        {
          ...baseRow,
          type: "EXPENSE",
          manualAmountOverride: true,
          manualTypeOverride: true,
        },
      ],
    });
    expect(batch.success).toBe(true);
    expect(
      importMetadataSchema.safeParse({
        creditCard: { declaredInvoiceTotal: 10, campoExtra: 1 },
      }).success,
    ).toBe(false);
  });

  beforeEach(async () => {
    resetDemoState();
    const state = await getDemoState();
    await resetFinancialData(state.users[0]!.id);
  });

  it("modo demo: createTransaction grava manualAmountOverride/manualTypeOverride e replace preserva", async () => {
    const userId = (await getDemoState()).users[0]!.id;
    const created = await createTransaction(userId, {
      type: "REFUND",
      description: "ESTORNO PADARIA CENTRAL",
      amount: 145.91,
      occurredAt: "2026-09-07T12:00:00.000Z",
      source: "PDF",
      manualAmountOverride: true,
      manualTypeOverride: true,
    });
    expect(created).toMatchObject({
      type: "REFUND",
      amount: 145.91,
      source: "PDF",
      manualAmountOverride: true,
      manualTypeOverride: true,
    });
    expect((await getTransactionById(userId, created.id))).toMatchObject({
      manualAmountOverride: true,
      manualTypeOverride: true,
    });

    // Substituição pelo documento não sobrescreve o tipo manual já existente.
    const replaced = await replaceImportedTransaction(userId, {
      transactionId: created.id,
      expectedUpdatedAt: created.updatedAt,
      occurredAt: "2026-09-07T12:00:00.000Z",
      amount: 145.91,
      description: "ESTORNO PADARIA CENTRAL AJUSTADO",
      type: "INCOME",
      installmentCurrent: null,
      installmentTotal: null,
      paymentMethod: "CREDIT_CARD",
      cleanFingerprint: "fp-integridade",
      manualAmountOverride: true,
      manualTypeOverride: true,
      overwriteManualFields: true,
      curation: { categoryId: null, scope: "PERSONAL", isReimbursable: false },
    });
    expect(replaced.ok).toBe(true);
    if (!replaced.ok) return;
    expect(replaced.transaction).toMatchObject({
      type: "REFUND",
      manualAmountOverride: true,
      manualTypeOverride: true,
    });

    // Em lançamento ainda sem override, o preview manual grava tipo + flags.
    const plain = await createTransaction(userId, {
      type: "EXPENSE",
      description: "COMPRA PADARIA CENTRAL",
      amount: 5.91,
      occurredAt: "2026-09-07T12:00:00.000Z",
      source: "PDF",
    });
    const manualized = await replaceImportedTransaction(userId, {
      transactionId: plain.id,
      expectedUpdatedAt: plain.updatedAt,
      occurredAt: "2026-09-07T12:00:00.000Z",
      amount: 145.91,
      description: "COMPRA PADARIA CENTRAL",
      type: "INCOME",
      installmentCurrent: null,
      installmentTotal: null,
      paymentMethod: "CREDIT_CARD",
      cleanFingerprint: "fp-integridade-plain",
      manualAmountOverride: true,
      manualTypeOverride: true,
      curation: { categoryId: null, scope: "PERSONAL", isReimbursable: false },
    });
    expect(manualized.ok).toBe(true);
    if (!manualized.ok) return;
    expect(manualized.transaction).toMatchObject({
      type: "INCOME",
      amount: 145.91,
      manualAmountOverride: true,
      manualTypeOverride: true,
    });

    // Documento posterior sem flags explícitas preserva os overrides.
    const preserved = await replaceImportedTransaction(userId, {
      transactionId: manualized.transaction.id,
      expectedUpdatedAt: manualized.transaction.updatedAt,
      occurredAt: "2026-09-07T12:00:00.000Z",
      amount: 145.91,
      description: "COMPRA PADARIA CENTRAL",
      type: "EXPENSE",
      installmentCurrent: null,
      installmentTotal: null,
      paymentMethod: "CREDIT_CARD",
      cleanFingerprint: "fp-integridade-2",
      overwriteManualFields: true,
      curation: { categoryId: null, scope: "PERSONAL", isReimbursable: false },
    });
    expect(preserved.ok).toBe(true);
    if (!preserved.ok) return;
    expect(preserved.transaction).toMatchObject({
      type: "INCOME",
      manualAmountOverride: true,
      manualTypeOverride: true,
    });
  });

  it("lançamento MANUAL nunca recebe flag de valor importado ajustado", async () => {
    const userId = (await getDemoState()).users[0]!.id;
    const created = await createTransaction(userId, {
      type: "EXPENSE",
      description: "GASTO MANUAL SINTETICO",
      amount: 10,
      source: "MANUAL",
      manualAmountOverride: true,
      manualTypeOverride: false,
    });
    expect(created).toMatchObject({
      source: "MANUAL",
      manualAmountOverride: false,
      manualTypeOverride: false,
    });
  });
});
