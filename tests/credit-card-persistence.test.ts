import { describe, expect, it } from "vitest";
import { getDemoState, resetDemoState } from "@/lib/demo-store";
import { sanitizeLegacyImportMetadata } from "@/lib/import/metadata";
import type { DocumentMetadata } from "@/lib/import/types";
import {
  getCreditCardStatements,
  isDemoMode,
  syncEntitiesFromImport,
} from "@/lib/repository";
import {
  importBatchSchema,
  importMetadataSchema,
  importPreviewDiffSchema,
  importRowSchema,
} from "@/lib/validators";

function cardDocumentMetadata(
  overrides: Partial<NonNullable<DocumentMetadata["creditCard"]>> = {},
): DocumentMetadata {
  return {
    documentType: "CREDIT_CARD",
    totals: { total: 1101.37, income: 0, expenses: 1101.37, reimbursable: 0, installments: 0 },
    creditCard: {
      invoiceTotal: 1101.37,
      declaredInvoiceTotal: 1101.37,
      declaredPurchasesTotal: 1000,
      totalPurchasesAmount: 1000,
      chargesAmount: 101.37,
      installmentTotal: 0,
      futureCommitted: 0,
      reversed: 0,
      reimbursableTotal: 0,
      installmentCount: 0,
      openingDate: "2026-05-27",
      closingDate: "2026-06-26",
      nextClosingDate: "2026-07-27",
      dueDate: "2026-07-03",
      creditLimit: 6680,
      creditLimitTotal: 6680,
      creditLimitUsed: 3827.33,
      creditLimitAvailable: 2852.67,
      cetMonthly: 0.1573,
      cetAnnual: 4.9121,
      futureInstallmentsTotal: 1645.81,
      nextInvoiceAmount: 750.81,
      otherInvoicesAmount: 895,
      previousInvoiceTotal: 1000,
      lastPaymentAmount: 1000,
      lastPaymentDate: "2026-07-03",
      financedBalance: 0,
      ...overrides,
    },
  };
}

const validRow = {
  date: "2026-06-15",
  description: "COMPRA SINTETICA EXEMPLO",
  amount: 1000,
  type: "EXPENSE" as const,
  statementCharge: false,
  source: "PDF" as const,
};

describe("contratos Zod estritos - novos campos informativos e encargos", () => {
  it("aceita os novos metadados, statementCharge na linha e mantém .strict()", () => {
    const metadataPayload = { creditCard: cardDocumentMetadata().creditCard };
    expect(importMetadataSchema.safeParse(metadataPayload).success).toBe(true);
    expect(importRowSchema.safeParse(validRow).success).toBe(true);
    expect(importRowSchema.safeParse({ ...validRow, statementCharge: true }).success).toBe(true);

    const cardWithExtra = {
      creditCard: { ...cardDocumentMetadata().creditCard, piiLeak: "nome" },
    };
    expect(importMetadataSchema.safeParse(cardWithExtra).success).toBe(false);
    expect(importRowSchema.safeParse({ ...validRow, piiLeak: "x" }).success).toBe(false);

    const basePayload = {
      source: "PDF",
      documentType: "CREDIT_CARD",
      metadata: metadataPayload,
      contentHash: "a".repeat(64),
      rows: [
        { ...validRow, categorySlug: "outros" },
        {
          date: "2026-06-26",
          description: "Juros do rotativo (encargo real)",
          amount: 20.25,
          type: "EXPENSE",
          statementCharge: true,
          source: "PDF",
        },
      ],
    };
    expect(importPreviewDiffSchema.safeParse(basePayload).success).toBe(true);
    expect(importBatchSchema.safeParse(basePayload).success).toBe(true);
  });
});

describe("sanitização de metadata - novos campos sem PII", () => {
  it("mantém apenas campos conhecidos, normaliza data e remove texto livre", () => {
    const sanitized = sanitizeLegacyImportMetadata({
      documentType: "CREDIT_CARD",
      creditCard: {
        ...cardDocumentMetadata().creditCard,
        lastPaymentDate: "2026-07-03T12:00:00.000Z",
        nextInvoiceAmount: 750.81,
        otherInvoicesAmount: 895,
        declaredPurchasesTotal: 1000,
        previousInvoiceTotal: 1000,
        lastPaymentAmount: 1000,
        financedBalance: 0,
        campoLivreNaoPermitido: "QUALQUER TEXTO",
      },
    }) as Record<string, any>;

    expect(sanitized.creditCard).toMatchObject({
      declaredPurchasesTotal: 1000,
      nextInvoiceAmount: 750.81,
      otherInvoicesAmount: 895,
      previousInvoiceTotal: 1000,
      lastPaymentAmount: 1000,
      lastPaymentDate: "2026-07-03",
      financedBalance: 0,
      futureInstallmentsTotal: 1645.81,
    });
    expect(sanitized.creditCard).not.toHaveProperty("campoLivreNaoPermitido");
    expect(
      importMetadataSchema.safeParse({ creditCard: sanitized.creditCard }).success,
    ).toBe(true);
  });
});

describe("persistência em CreditCardStatement (demo) - novos campos e sem encargo fabricado", () => {
  it("persiste o resumo informativo completo na fatura", async () => {
    if (!isDemoMode()) return;
    resetDemoState();
    const state = await getDemoState();
    const userId = state.users[0]!.id;
    const sync = await syncEntitiesFromImport(userId, {
      documentType: "CREDIT_CARD",
      metadata: cardDocumentMetadata(),
    });
    expect(sync.creditCardStatementId).toBeTruthy();
    const [statement] = await getCreditCardStatements(userId, 1);
    expect(statement).toMatchObject({
      totalInvoiceAmount: 1101.37,
      totalPurchasesAmount: 1000,
      chargesAmount: 101.37,
      declaredPurchasesTotal: 1000,
      nextInvoiceAmount: 750.81,
      otherInvoicesAmount: 895,
      previousInvoiceTotal: 1000,
      lastPaymentAmount: 1000,
      financedBalance: 0,
      futureInstallmentsTotal: 1645.81,
      creditLimitTotal: 6680,
      creditLimitUsed: 3827.33,
      creditLimitAvailable: 2852.67,
    });
    expect(statement?.lastPaymentDate).toMatch(/^2026-07-03/);
  });

  it("não fabrica encargos por resíduo (invoice - purchases) quando chargesAmount está ausente", async () => {
    if (!isDemoMode()) return;
    resetDemoState();
    const state = await getDemoState();
    const userId = state.users[0]!.id;
    const metadata = cardDocumentMetadata({
      invoiceTotal: 500,
      declaredInvoiceTotal: 500,
      totalPurchasesAmount: 400,
      declaredPurchasesTotal: 400,
      chargesAmount: undefined,
    });
    await syncEntitiesFromImport(userId, {
      documentType: "CREDIT_CARD",
      metadata,
    });
    const [statement] = await getCreditCardStatements(userId, 1);
    expect(statement?.totalInvoiceAmount).toBe(500);
    expect(statement?.totalPurchasesAmount).toBe(400);
    expect(statement?.chargesAmount).toBe(0);
  });
});
