import { createHash } from "node:crypto";
import * as React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, describe, expect, it, vi } from "vitest";

const h = vi.hoisted(() => ({
  user: { id: "user-demo" } as { id: string } | null,
  revalidate: vi.fn(),
}));

vi.mock("next/navigation", () => ({
  useRouter: () => ({ refresh: vi.fn(), push: vi.fn(), prefetch: vi.fn() }),
  usePathname: () => "/importar",
}));

vi.mock("@/lib/api", () => ({
  guardRequest: (request: Request) => {
    const method = request.method.toUpperCase();
    if (["GET", "HEAD", "OPTIONS"].includes(method)) return null;
    if (!request.headers.get("origin")) {
      return Response.json(
        { ok: false, error: "Origem da requisição não permitida.", code: "CSRF_BLOCKED" },
        { status: 403 },
      );
    }
    return null;
  },
  requireApiUser: async () => {
    if (!h.user) {
      return {
        response: Response.json(
          { ok: false, error: "Não autenticado.", code: "UNAUTHENTICATED" },
          { status: 401 },
        ),
      };
    }
    return { user: h.user };
  },
  json: (data: unknown, init?: ResponseInit) => Response.json(data, init),
  apiError: (
    message: string,
    status = 400,
    code?: string,
    extra?: Record<string, unknown>,
    headers?: Record<string, string>,
  ) =>
    Response.json(
      { ok: false, error: message, code, ...(extra ?? {}) },
      { status, ...(headers ? { headers } : {}) },
    ),
  readJson: async (request: Request) => {
    try {
      return await request.json();
    } catch {
      return null;
    }
  },
  readJsonLimited: async (request: Request, maxBytes = 1_000_000) => {
    const declared = Number(request.headers.get("content-length") ?? 0);
    if (Number.isFinite(declared) && declared > maxBytes) {
      return {
        ok: false as const,
        status: 413 as const,
        code: "PAYLOAD_TOO_LARGE" as const,
        message: "Payload excede o limite permitido.",
      };
    }
    try {
      const text = await request.text();
      if (new TextEncoder().encode(text).length > maxBytes) {
        return {
          ok: false as const,
          status: 413 as const,
          code: "PAYLOAD_TOO_LARGE" as const,
          message: "Payload excede o limite permitido.",
        };
      }
      return { ok: true as const, data: JSON.parse(text) };
    } catch {
      return {
        ok: false as const,
        status: 400 as const,
        code: "INVALID_BODY" as const,
        message: "Corpo da requisição inválido.",
      };
    }
  },
  rateLimitError: (
    result: { retryAfterSeconds: number; limit?: number },
    message: string,
    code = "RATE_LIMITED",
    extra?: Record<string, unknown>,
  ) =>
    Response.json(
      { ok: false, error: message, code, ...(extra ?? {}) },
      {
        status: 429,
        headers: { "Retry-After": String(Math.max(1, result.retryAfterSeconds)) },
      },
    ),
  clientIpHash: () => "test-ip-hash",
}));

vi.mock("@/lib/revalidate", () => ({
  revalidateFinancialPaths: h.revalidate,
}));

vi.mock("@/lib/auth/rate-limit", () => ({
  rateLimit: async () => ({
    success: true,
    remaining: 10,
    retryAfterSeconds: 0,
    limit: 10,
    backend: "memory" as const,
  }),
}));

vi.mock("@/lib/i18n/server", () => ({
  getServerLocale: async () => "pt-BR",
}));

import { POST as importRoute } from "@/app/api/import/route";
import { POST as previewDiffRoute } from "@/app/api/import/preview-diff/route";
import { ImportDiffReviewPanel } from "@/app/(app)/importar/import-diff-review-panel";
import { LocaleProvider } from "@/lib/i18n/provider";
import { MESSAGES } from "@/lib/i18n/messages";
import { PrivacyPreferencesProvider } from "@/components/privacy/privacy-provider";
import { computeContentHash } from "@/lib/import/content-hash";
import {
  amountsEqual,
  cleanFingerprintFor,
  correlateImportItems,
  makeMetadataDiffEntry,
  resolveImportDocumentStatus,
  summarizeImportDiffItems,
  type DiffExistingTransaction,
  type DiffNewItem,
  type ImportDiffItem,
} from "@/lib/import/diff";
import {
  defaultResolutionForDiffItem,
  isProvisionalPayslipUpgrade,
} from "@/lib/import/diff-resolution";
import { sanitizeDescription } from "@/lib/sanitizer";
import { getDemoState, resetDemoState } from "@/lib/demo-store";
import {
  getAccounts,
  getCategories,
  getPayslips,
  getRefundPocket,
  getTransactions,
  resetFinancialData,
  setRefundPocket,
  updateTransactionAtomic,
} from "@/lib/repository";

const ORIGIN = "http://localhost:3000";

function jsonRequest(path: string, body: unknown, withOrigin = true, method = "POST") {
  return new Request(`${ORIGIN}${path}`, {
    method,
    headers: {
      "content-type": "application/json",
      ...(withOrigin ? { origin: ORIGIN } : {}),
    },
    body: JSON.stringify(body),
  });
}

async function demoUserId() {
  const state = await getDemoState();
  return state.users[0]!.id;
}

function hashOf(label: string) {
  return createHash("sha256").update(label).digest("hex");
}

async function bankAccountId() {
  const userId = await demoUserId();
  return (await getAccounts(userId))[0]!.id;
}

async function resetAll() {
  resetDemoState();
  h.user = { id: "user-demo" };
  h.revalidate.mockReset();
  const state = await getDemoState();
  await resetFinancialData(state.users[0]!.id);
}

async function postImport(body: unknown) {
  return importRoute(jsonRequest("/api/import", body));
}

async function postPreview(body: unknown) {
  return previewDiffRoute(jsonRequest("/api/import/preview-diff", body));
}

async function bankRequestBody(overrides: Record<string, unknown> = {}) {
  const accountId = await bankAccountId();
  return {
    source: "CSV",
    documentType: "BANK_STATEMENT",
    targetAccount: { mode: "EXISTING", accountId },
    contentHash: hashOf("default-bank"),
    rows: [
      {
        date: "2026-12-10",
        description: "PIX RECEBIDO SALARIO",
        amount: 1000,
        type: "INCOME",
        paymentMethod: "PIX",
        source: "CSV",
      },
    ],
    ...overrides,
  };
}

function payslipBody(input: {
  contentHash: string;
  isProvisional: boolean;
  itemAmount: number;
  referenceMonth?: string;
  kind?: "MONTHLY" | "VACATION";
}) {
  const referenceMonth = input.referenceMonth ?? "2026-12";
  const kind = input.kind ?? "MONTHLY";
  const item = {
    code: "0010",
    description: "Salario Base",
    amount: input.itemAmount,
    quantity: null,
    kind: "EARNING" as const,
  };
  return {
    source: "PDF",
    documentType: "PAYSLIP",
    contentHash: input.contentHash,
    metadata: {
      payslip: {
        baseSalary: input.itemAmount,
        advance: null,
        inss: null,
        irrf: null,
        payrollLoans: null,
        netRealIncome: input.itemAmount,
        referenceMonth,
        referenceLabel: `${referenceMonth.slice(5, 7)}/${referenceMonth.slice(0, 4)}`,
        payDate: "2026-12-30",
        kind,
        isProvisional: input.isProvisional,
        grossTotal: input.itemAmount,
        deductionsTotal: 0,
        netTotal: input.itemAmount,
        items: [item],
        loans: [],
      },
    },
    rows: [
      {
        date: "2026-12-30",
        description: "0010 Salario Base",
        amount: input.itemAmount,
        type: "INCOME",
        categorySlug: "salario",
        scope: "PERSONAL",
        isReimbursable: false,
        paymentMethod: "PAYROLL",
        reconciliationKind: null,
        source: "PDF",
      },
    ],
  };
}

describe("motor puro de diff de importação", () => {
  it("contentHash SHA-256 é determinístico e normaliza quebras de linha em texto", async () => {
    const a = await computeContentHash("linha 1\r\nlinha 2");
    const b = await computeContentHash("linha 1\nlinha 2");
    expect(a).toBe(b);
    expect(a).toMatch(/^[0-9a-f]{64}$/);
    expect(a).toBe(createHash("sha256").update("linha 1\nlinha 2").digest("hex"));
    const rawBytes = await computeContentHash(new TextEncoder().encode("linha 1\r\nlinha 2"));
    expect(rawBytes).toBe(createHash("sha256").update("linha 1\r\nlinha 2").digest("hex"));
  });

  it("BANK_STATEMENT: pareia valor, data e descrição por regra determinística e isola conta", () => {
    const existing: DiffExistingTransaction[] = [
      {
        id: "e1",
        date: "2026-12-10",
        occurredAt: "2026-12-10T12:00:00.000Z",
        description: "PIX RECEBIDO SALARIO",
        amount: 1000,
        type: "INCOME",
        paymentMethod: "PIX",
        updatedAt: "2026-12-10T12:00:00.000Z",
        accountId: "acc-1",
      },
      {
        id: "e2",
        date: "2026-12-10",
        occurredAt: "2026-12-10T12:00:00.000Z",
        description: "SUPERMERCADO CENTRAL",
        amount: 300,
        type: "EXPENSE",
        paymentMethod: "DEBIT_CARD",
        updatedAt: "2026-12-10T12:00:00.000Z",
        accountId: "acc-1",
      },
      {
        id: "e3",
        date: "2026-12-10",
        occurredAt: "2026-12-10T12:00:00.000Z",
        description: "FARMACIA POPULAR",
        amount: 50,
        type: "EXPENSE",
        paymentMethod: "PIX",
        updatedAt: "2026-12-10T12:00:00.000Z",
        accountId: "acc-1",
      },
      {
        id: "other-account",
        date: "2026-12-10",
        occurredAt: "2026-12-10T12:00:00.000Z",
        description: "PIX RECEBIDO SALARIO",
        amount: 1000,
        type: "INCOME",
        paymentMethod: "PIX",
        updatedAt: "2026-12-10T12:00:00.000Z",
        accountId: "acc-2",
      },
    ];
    const newItems: DiffNewItem[] = [
      {
        rowIndex: 0,
        date: "2026-12-10",
        description: "PIX RECEBIDO SALARIO",
        amount: 1500,
        type: "INCOME",
        paymentMethod: "PIX",
      },
      {
        rowIndex: 1,
        date: "2026-12-11",
        description: "SUPERMERCADO CENTRAL",
        amount: 300,
        type: "EXPENSE",
        paymentMethod: "DEBIT_CARD",
      },
      {
        rowIndex: 2,
        date: "2026-12-10",
        description: "FARMACIA POPULAR RENOVADA",
        amount: 50,
        type: "EXPENSE",
        paymentMethod: "PIX",
      },
    ];
    const items = correlateImportItems(newItems, {
      documentType: "BANK_STATEMENT",
      existingTransactions: existing,
      accountId: "acc-1",
      manualEditedIds: ["e2"],
    });
    expect(items.map((item) => item.status)).toEqual([
      "DIFF_FOUND",
      "DIFF_FOUND",
      "DIFF_FOUND",
    ]);
    expect(items[0]).toMatchObject({
      rowIndex: 0,
      existingTransactionId: "e1",
      diffFields: ["amount"],
      preservesManualEdits: false,
      affectsRefundPocket: false,
      affectsReconciliation: false,
    });
    expect(items[0]!.before?.amount).toBe(1000);
    expect(items[0]!.after.amount).toBe(1500);
    expect(items[1]).toMatchObject({
      existingTransactionId: "e2",
      diffFields: ["date"],
      preservesManualEdits: true,
    });
    expect(items[2]).toMatchObject({
      existingTransactionId: "e3",
      diffFields: ["description"],
    });
    // Fora da janela de ±2 dias e sem mesma data/descrição/valor → NEW.
    const far = correlateImportItems(
      [
        {
          rowIndex: 0,
          date: "2026-12-20",
          description: "FARMACIA POPULAR",
          amount: 50,
          type: "EXPENSE",
          paymentMethod: "PIX",
        },
      ],
      { documentType: "BANK_STATEMENT", existingTransactions: existing, accountId: "acc-1" },
    );
    expect(far[0]!.status).toBe("NEW");
    expect(far[0]!.before).toBeNull();
  });

  it("pareia 1-para-1 por ocorrência: duas compras idênticas legítimas no mesmo dia não colapsam", () => {
    const existing: DiffExistingTransaction[] = [
      {
        id: "dup-1",
        date: "2026-12-10",
        occurredAt: "2026-12-10T12:00:00.000Z",
        description: "PADARIA CENTRAL",
        amount: 25,
        type: "EXPENSE",
        paymentMethod: "PIX",
        updatedAt: "2026-12-10T12:00:00.000Z",
        accountId: "a1",
      },
      {
        id: "dup-2",
        date: "2026-12-10",
        occurredAt: "2026-12-10T12:00:00.000Z",
        description: "PADARIA CENTRAL",
        amount: 25,
        type: "EXPENSE",
        paymentMethod: "PIX",
        updatedAt: "2026-12-10T12:00:00.000Z",
        accountId: "a1",
      },
    ];
    const newItems: DiffNewItem[] = [0, 1, 2].map((index) => ({
      rowIndex: index,
      date: "2026-12-10",
      description: "PADARIA CENTRAL",
      amount: 25,
      type: "EXPENSE",
      paymentMethod: "PIX",
    }));
    const items = correlateImportItems(newItems, {
      documentType: "BANK_STATEMENT",
      existingTransactions: existing,
      accountId: "a1",
    });
    expect(items.map((item) => item.status)).toEqual(["UNCHANGED", "UNCHANGED", "NEW"]);
    expect(items[0]!.existingTransactionId).not.toBe(items[1]!.existingTransactionId);
    expect(new Set(items.slice(0, 2).map((item) => item.existingTransactionId))).toEqual(
      new Set(["dup-1", "dup-2"]),
    );
  });

  it("CREDIT_CARD, PAYSLIP, FINANCING e OTHER_EXPENSE aplicam regras específicas", () => {
    const cardItems = correlateImportItems(
      [
        {
          rowIndex: 0,
          date: "2026-12-07",
          description: "SUPERMERCADO ALFA",
          amount: 550,
          type: "EXPENSE",
          paymentMethod: "CREDIT_CARD",
          installmentCurrent: 2,
          installmentTotal: 10,
        },
        {
          rowIndex: 1,
          date: "2026-12-08",
          description: "LOJA DE ROUPAS",
          amount: 200,
          type: "EXPENSE",
          paymentMethod: "CREDIT_CARD",
          installmentCurrent: 3,
          installmentTotal: 10,
        },
      ],
      {
        documentType: "CREDIT_CARD",
        referenceMonth: "2026-12",
        existingTransactions: [
          {
            id: "card-1",
            date: "2026-12-05",
            occurredAt: "2026-12-05T12:00:00.000Z",
            description: "SUPERMERCADO ALFA",
            amount: 500,
            type: "EXPENSE",
            paymentMethod: "CREDIT_CARD",
            installmentCurrent: 2,
            installmentTotal: 10,
            updatedAt: "2026-12-05T12:00:00.000Z",
            referenceMonth: "2026-12",
            statementId: "st-1",
          },
          {
            id: "card-other-month",
            date: "2026-11-05",
            occurredAt: "2026-11-05T12:00:00.000Z",
            description: "SUPERMERCADO ALFA",
            amount: 500,
            type: "EXPENSE",
            paymentMethod: "CREDIT_CARD",
            installmentCurrent: 2,
            installmentTotal: 10,
            updatedAt: "2026-11-05T12:00:00.000Z",
            referenceMonth: "2026-11",
          },
        ],
      },
    );
    expect(cardItems[0]!.status).toBe("DIFF_FOUND");
    expect(cardItems[0]!.diffFields).toEqual(["date", "amount"]);
    expect(cardItems[0]!.existingTransactionId).toBe("card-1");
    expect(cardItems[1]!.status).toBe("NEW");

    const payslipItems = correlateImportItems(
      [
        {
          rowIndex: 0,
          date: "2026-12-30",
          description: "0010 SALARIO BASE",
          amount: 5500,
          type: "INCOME",
          paymentMethod: "PAYROLL",
          payslipCode: "0010",
        },
      ],
      {
        documentType: "PAYSLIP",
        payslip: {
          referenceMonth: "2026-12",
          kind: "MONTHLY",
          existingDefinitive: true,
          newProvisional: true,
        },
        existingTransactions: [
          {
            id: "ps-1",
            date: "2026-12-30",
            occurredAt: "2026-12-30T12:00:00.000Z",
            description: "0010 SALARIO BASE",
            amount: 5000,
            type: "INCOME",
            paymentMethod: "PAYROLL",
            updatedAt: "2026-12-30T12:00:00.000Z",
            referenceMonth: "2026-12",
            payslipKind: "MONTHLY",
            rubricCode: "0010",
          },
        ],
      },
    );
    expect(payslipItems[0]).toMatchObject({
      status: "DIFF_FOUND",
      diffFields: ["amount"],
      provisionalBlocked: true,
      existingTransactionId: "ps-1",
    });

    const financingItems = correlateImportItems(
      [
        {
          rowIndex: 0,
          date: "2026-12-10",
          description: "Parcela financiamento veicular",
          amount: 1050,
          type: "EXPENSE",
          paymentMethod: "BOLETO",
        },
      ],
      {
        documentType: "FINANCING_VEHICLE",
        financingContract: {
          before: {
            payoffBalance: 20000,
            onTimeBalance: 36000,
            installment: 1000,
            totalInstallments: 36,
            paidInstallments: 12,
            system: "PRICE",
            cetMonthly: 0.015,
            cetAnnual: 0.1956,
          },
          after: {
            payoffBalance: 19000,
            onTimeBalance: 36000,
            installment: 1050,
            totalInstallments: 36,
            paidInstallments: 13,
            system: "SAC",
            cetMonthly: 0.016,
            cetAnnual: 0.2,
          },
          updatedAt: "2026-12-10T12:00:00.000Z",
        },
        existingTransactions: [
          {
            id: "fin-tx",
            date: "2026-12-10",
            occurredAt: "2026-12-10T12:00:00.000Z",
            description: "Parcela financiamento veicular",
            amount: 1000,
            type: "EXPENSE",
            paymentMethod: "BOLETO",
            updatedAt: "2026-12-10T12:00:00.000Z",
          },
        ],
      },
    );
    expect(financingItems[0]!.status).toBe("DIFF_FOUND");
    expect(financingItems[0]!.diffFields).toEqual([
      "amount",
      "payoffBalance",
      "installment",
      "paidInstallments",
      "system",
      "cetMonthly",
      "cetAnnual",
    ]);
    expect(financingItems[0]!.before?.payoffBalance).toBe(20000);
    expect(financingItems[0]!.after.payoffBalance).toBe(19000);

    const otherItems = correlateImportItems(
      [
        {
          rowIndex: 0,
          date: "2026-12-12",
          description: "CONTA DE ENERGIA",
          amount: 130,
          type: "EXPENSE",
          paymentMethod: "BOLETO",
        },
      ],
      {
        documentType: "OTHER_EXPENSE",
        existingTransactions: [
          {
            id: "other-1",
            date: "2026-12-10",
            occurredAt: "2026-12-10T12:00:00.000Z",
            description: "CONTA DE ENERGIA",
            amount: 120,
            type: "EXPENSE",
            paymentMethod: "BOLETO",
            updatedAt: "2026-12-10T12:00:00.000Z",
          },
        ],
      },
    );
    expect(otherItems[0]).toMatchObject({
      status: "DIFF_FOUND",
      diffFields: ["date", "amount"],
      existingTransactionId: "other-1",
    });
  });

  it("metadados ignoram campo nulo/ausente e classificam status/counters", () => {
    expect(makeMetadataDiffEntry("overdraftLimit", 5000, null, "money")).toBeNull();
    expect(makeMetadataDiffEntry("closingBalance", 100, 100.004, "money")).toBeNull();
    expect(makeMetadataDiffEntry("closingBalance", 100, 250.5, "money")).toEqual({
      field: "closingBalance",
      before: 100,
      after: 250.5,
      kind: "money",
    });
    expect(makeMetadataDiffEntry("isProvisional", true, false, "boolean")).toEqual({
      field: "isProvisional",
      before: true,
      after: false,
      kind: "boolean",
    });

    const baseItem = (status: ImportDiffItem["status"]): ImportDiffItem => ({
      rowIndex: 0,
      status,
      existingTransactionId: status === "NEW" ? null : "tx-1",
      expectedUpdatedAt: status === "NEW" ? null : "2026-12-10T12:00:00.000Z",
      before: null,
      after: {
        date: "2026-12-10",
        occurredAt: "2026-12-10T12:00:00.000Z",
        description: "TESTE",
        amount: 10,
        cleanFingerprint: cleanFingerprintFor("2026-12-10", 10, "TESTE"),
        installmentCurrent: null,
        installmentTotal: null,
        paymentMethod: "PIX",
      },
      diffFields: [],
      preservesManualEdits: false,
      preservesManualType: false,
      preservesManualAmount: false,
      affectsRefundPocket: false,
      affectsReconciliation: false,
      provisionalBlocked: false,
    });
    const newDoc = resolveImportDocumentStatus({
      contentHashMatched: false,
      items: [baseItem("NEW")],
      metadataDiffCount: 0,
    });
    expect(newDoc.documentStatus).toBe("NEW_DOCUMENT");
    expect(newDoc.counts).toEqual({ total: 1, newCount: 1, unchangedCount: 0, diffCount: 0 });
    const withDiffs = resolveImportDocumentStatus({
      contentHashMatched: true,
      items: [baseItem("DIFF_FOUND")],
      metadataDiffCount: 0,
    });
    expect(withDiffs.documentStatus).toBe("DOCUMENT_WITH_DIFFS");
    const identical = resolveImportDocumentStatus({
      contentHashMatched: true,
      items: [baseItem("UNCHANGED")],
      metadataDiffCount: 0,
    });
    expect(identical).toMatchObject({
      documentStatus: "IDENTICAL_DOCUMENT",
      allUnchangedNoMetadata: true,
      documentAlreadyImported: true,
    });
    expect(summarizeImportDiffItems([baseItem("NEW"), baseItem("UNCHANGED")])).toEqual({
      total: 2,
      newCount: 1,
      unchangedCount: 1,
      diffCount: 0,
    });
    expect(amountsEqual(10, 10.001)).toBe(true);
  });
});

describe("POST /api/import/preview-diff e POST /api/import — fluxo assistido", () => {
  beforeEach(resetAll);

  it("reimportação idêntica sinaliza documento já importado, não duplica e audita apenas contadores", async () => {
    const userId = await demoUserId();
    const contentHash = hashOf("extrato-identico-1");
    const body = await bankRequestBody({
      contentHash,
      metadata: {
        bank: {
          closingBalance: 100,
          openingBalance: -1000,
          overdraftLimit: null,
          balanceVerified: true,
          parserLayer: "GENERIC",
        },
      },
      rows: [
        {
          date: "2026-12-10",
          description: "PIX RECEBIDO SALARIO",
          amount: 1500,
          type: "INCOME",
          paymentMethod: "PIX",
          source: "CSV",
        },
        {
          date: "2026-12-11",
          description: "SUPERMERCADO CENTRAL",
          amount: 400,
          type: "EXPENSE",
          paymentMethod: "DEBIT_CARD",
          source: "CSV",
        },
        {
          date: "2026-12-12",
          description: "FARMACIA POPULAR",
          amount: 100,
          type: "EXPENSE",
          paymentMethod: "PIX",
          source: "CSV",
        },
      ],
    });

    // Preview read-only antes de qualquer persistência.
    const firstPreviewRes = await postPreview(body);
    expect(firstPreviewRes.status).toBe(200);
    const firstPreview = (await firstPreviewRes.json()) as Record<string, any>;
    expect(firstPreview.ok).toBe(true);
    expect(firstPreview.documentStatus).toBe("NEW_DOCUMENT");
    expect(firstPreview.counts).toMatchObject({ total: 3, newCount: 3, unchangedCount: 0, diffCount: 0 });
    expect(firstPreview.metadataDiff).toEqual([]);
    expect(firstPreview.items.every((item: any) => item.status === "NEW")).toBe(true);
    let state = await getDemoState();
    expect(state.transactions).toHaveLength(0);
    expect(state.importBatches).toHaveLength(0);

    const firstImportRes = await postImport(body);
    expect(firstImportRes.status).toBe(200);
    const firstImport = (await firstImportRes.json()) as Record<string, any>;
    expect(firstImport).toMatchObject({
      ok: true,
      imported: 3,
      createdCount: 3,
      replacedCount: 0,
      keptCount: 0,
      skippedIdenticalCount: 0,
      documentAlreadyImported: false,
      replacedMetadata: false,
      documentStatus: "NEW_DOCUMENT",
    });
    state = await getDemoState();
    expect(state.transactions).toHaveLength(3);
    expect(state.importBatches).toHaveLength(1);
    expect(state.importBatches[0]!.contentHash).toBe(contentHash);
    const accountAfterFirst = (await getAccounts(userId))[0]!;
    expect(accountAfterFirst.balance).toBe(100);

    const auditFirst = state.auditLogs.find((log) => log.action === "import.confirmed");
    expect(auditFirst).toBeDefined();
    expect(Object.keys(auditFirst!.metadata ?? {}).sort()).toEqual(
      [
        "createdCount",
        "documentAlreadyImported",
        "keptCount",
        "replacedCount",
        "replacedMetadata",
        "skippedIdenticalCount",
      ].sort(),
    );
    expect(auditFirst!.metadata).toEqual({
      documentAlreadyImported: false,
      skippedIdenticalCount: 0,
      replacedCount: 0,
      keptCount: 0,
      createdCount: 3,
      replacedMetadata: false,
    });

    // Preview de reimportação idêntica (mesmo hash/conta).
    const secondPreviewRes = await postPreview(body);
    const secondPreview = (await secondPreviewRes.json()) as Record<string, any>;
    expect(secondPreview.documentStatus).toBe("IDENTICAL_DOCUMENT");
    expect(secondPreview.documentAlreadyImported).toBe(true);
    expect(secondPreview.previousImportAt).toBeTruthy();
    expect(secondPreview.allUnchangedNoMetadata).toBe(true);
    expect(secondPreview.counts).toMatchObject({
      total: 3,
      newCount: 0,
      unchangedCount: 3,
      diffCount: 0,
    });
    expect(secondPreview.items.map((item: any) => item.status)).toEqual([
      "UNCHANGED",
      "UNCHANGED",
      "UNCHANGED",
    ]);
    expect(
      new Set(secondPreview.items.map((item: any) => item.existingTransactionId)).size,
    ).toBe(3);

    const secondImportRes = await postImport(body);
    expect(secondImportRes.status).toBe(200);
    const secondImport = (await secondImportRes.json()) as Record<string, any>;
    expect(secondImport).toMatchObject({
      ok: true,
      imported: 0,
      createdCount: 0,
      replacedCount: 0,
      keptCount: 0,
      skippedIdenticalCount: 3,
      documentAlreadyImported: true,
    });
    state = await getDemoState();
    expect(state.transactions).toHaveLength(3);
    expect(state.importBatches).toHaveLength(1);
    const auditSecond = state.auditLogs.find((log) => log.action === "import.confirmed");
    expect(auditSecond!.metadata).toEqual({
      documentAlreadyImported: true,
      skippedIdenticalCount: 3,
      replacedCount: 0,
      keptCount: 0,
      createdCount: 0,
      replacedMetadata: false,
    });
    const auditText = JSON.stringify(auditSecond!.metadata);
    expect(auditText).not.toMatch(/SUPERMERCADO|FARMACIA|PIX RECEBIDO|1500|400/);
    expect(auditText).not.toContain(userId);
  });

  it("detecta diffs de valor/data/descrição, aplica KEEP default, REPLACE preservando curadoria e CREATE_NEW", async () => {
    const userId = await demoUserId();
    const contentHashV1 = hashOf("bank-diff-v1");
    const baseRows = [
      {
        date: "2026-12-10",
        description: "SUPERMERCADO CENTRAL",
        amount: 300,
        type: "EXPENSE",
        paymentMethod: "DEBIT_CARD",
        source: "CSV",
      },
      {
        date: "2026-12-10",
        description: "FARMACIA POPULAR",
        amount: 50,
        type: "EXPENSE",
        paymentMethod: "PIX",
        source: "CSV",
      },
      {
        date: "2026-12-10",
        description: "PIX RECEBIDO SALARIO",
        amount: 1000,
        type: "INCOME",
        paymentMethod: "PIX",
        source: "CSV",
      },
    ];
    const firstRes = await postImport(
      await bankRequestBody({ contentHash: contentHashV1, rows: baseRows }),
    );
    expect(firstRes.status).toBe(200);

    // Curadoria manual no primeiro lançamento (categoria, escopo/status e vínculo).
    const categories = await getCategories(userId);
    const manualCategory = categories.find((category) => category.slug === "compras-outros")!;
    const txsBefore = await getTransactions(userId, { limit: 50 });
    const supermarket = txsBefore.find((tx) => tx.description === "SUPERMERCADO CENTRAL")!;
    const manualUpdate = await updateTransactionAtomic(userId, supermarket.id, {
      categoryId: manualCategory.id,
      scope: "PROFESSIONAL",
      reimbursementStatus: "REJECTED",
      statementId: "stmt-manual-1",
    });
    expect(manualUpdate.transaction).not.toBeNull();

    const contentHashV2 = hashOf("bank-diff-v2");
    const modifiedSalaryDescription = sanitizeDescription("PIX RECEBIDO SALARIO CORRIGIDO", {
      transactionContext: true,
    }).text;
    const modifiedBody = await bankRequestBody({
      contentHash: contentHashV2,
      rows: [
        { ...baseRows[0], amount: 350 },
        { ...baseRows[1], date: "2026-12-11" },
        { ...baseRows[2], description: "PIX RECEBIDO SALARIO CORRIGIDO" },
      ],
    });
    const previewRes = await postPreview(modifiedBody);
    expect(previewRes.status).toBe(200);
    const preview = (await previewRes.json()) as Record<string, any>;
    expect(preview.documentStatus).toBe("DOCUMENT_WITH_DIFFS");
    expect(preview.documentAlreadyImported).toBe(false);
    expect(preview.previousImportAt).toBeTruthy();
    expect(preview.hasMetadataDiff).toBe(false);
    expect(preview.counts).toMatchObject({ total: 3, newCount: 0, unchangedCount: 0, diffCount: 3 });
    const [item0, item1, item2] = preview.items as any[];
    expect(item0).toMatchObject({
      rowIndex: 0,
      status: "DIFF_FOUND",
      diffFields: ["amount"],
      preservesManualEdits: true,
      affectsReconciliation: true,
      affectsRefundPocket: false,
      existingTransactionId: supermarket.id,
    });
    expect(item0.before.amount).toBe(300);
    expect(item0.after.amount).toBe(350);
    expect(item0.expectedUpdatedAt).toBeTruthy();
    expect(item1).toMatchObject({
      rowIndex: 1,
      status: "DIFF_FOUND",
      diffFields: ["date"],
    });
    expect(item1.before.date).toBe("2026-12-10");
    expect(item1.after.date).toBe("2026-12-11");
    expect(item2).toMatchObject({
      rowIndex: 2,
      status: "DIFF_FOUND",
      diffFields: ["description"],
    });
    expect(item2.before.description).toBe("PIX RECEBIDO SALARIO");
    expect(item2.after.description).toBe(modifiedSalaryDescription);
    expect(item2.after.description).not.toBe(item2.before.description);

    // Sem resoluções: padrão seguro KEEP_EXISTING não altera nada nem cria lote.
    let state = await getDemoState();
    const txCountBeforeKeep = state.transactions.length;
    const batchCountBeforeKeep = state.importBatches.length;
    const keepRes = await postImport(modifiedBody);
    expect(keepRes.status).toBe(200);
    const keepBody = (await keepRes.json()) as Record<string, any>;
    expect(keepBody).toMatchObject({
      imported: 0,
      createdCount: 0,
      replacedCount: 0,
      keptCount: 3,
      skippedIdenticalCount: 0,
    });
    state = await getDemoState();
    expect(state.transactions).toHaveLength(txCountBeforeKeep);
    expect(state.importBatches).toHaveLength(batchCountBeforeKeep);
    expect(
      (await getTransactions(userId, { limit: 50 })).find((tx) => tx.id === supermarket.id)
        ?.amount,
    ).toBe(300);

    const resolveRes = await postImport({
      ...modifiedBody,
      replaceDocumentMetadata: false,
      resolutions: [
        {
          rowIndex: 0,
          action: "REPLACE",
          existingTransactionId: item0.existingTransactionId,
          expectedUpdatedAt: item0.expectedUpdatedAt,
        },
        { rowIndex: 1, action: "CREATE_NEW" },
        { rowIndex: 2, action: "KEEP_EXISTING" },
      ],
    });
    expect(resolveRes.status).toBe(200);
    const resolveBody = (await resolveRes.json()) as Record<string, any>;
    expect(resolveBody).toMatchObject({
      ok: true,
      imported: 2,
      createdCount: 1,
      replacedCount: 1,
      keptCount: 1,
      skippedIdenticalCount: 0,
      replacedMetadata: false,
    });

    state = await getDemoState();
    expect(state.transactions).toHaveLength(txCountBeforeKeep + 1);
    expect(state.importBatches).toHaveLength(batchCountBeforeKeep + 1);
    const latestBatch = state.importBatches[0]!;
    expect(latestBatch.contentHash).toBe(contentHashV2);
    expect(latestBatch.rows).toBe(2);

    const afterTxs = await getTransactions(userId, { limit: 50 });
    const supermarketAfter = afterTxs.find((tx) => tx.id === supermarket.id)!;
    expect(supermarketAfter.amount).toBe(350);
    // Curadoria manual e vínculo de conciliação preservados na substituição.
    expect(supermarketAfter.categoryId).toBe(manualCategory.id);
    expect(supermarketAfter.scope).toBe("PROFESSIONAL");
    expect(supermarketAfter.reimbursementStatus).toBe("REJECTED");
    expect(supermarketAfter.isReimbursable).toBe(true);
    expect(supermarketAfter.statementId).toBe("stmt-manual-1");
    // CREATE_NEW adiciona uma nova ponta sem apagar a existente.
    const farmacias = afterTxs.filter((tx) => tx.description === "FARMACIA POPULAR");
    expect(farmacias).toHaveLength(2);
    expect(farmacias.map((tx) => tx.occurredAt.slice(0, 10)).sort()).toEqual([
      "2026-12-10",
      "2026-12-11",
    ]);
    // KEEP_EXISTING manteve a descrição original.
    expect(afterTxs.some((tx) => tx.description === "PIX RECEBIDO SALARIO")).toBe(true);
    expect(afterTxs.some((tx) => tx.description === modifiedSalaryDescription)).toBe(false);

    const audit = state.auditLogs.find((log) => log.action === "import.confirmed")!;
    expect(audit.metadata).toEqual({
      documentAlreadyImported: false,
      skippedIdenticalCount: 0,
      replacedCount: 1,
      keptCount: 1,
      createdCount: 1,
      replacedMetadata: false,
    });
    const auditSerialized = JSON.stringify(audit.metadata);
    expect(auditSerialized).not.toMatch(/SUPERMERCADO|FARMACIA|PIX RECEBIDO|350|1500/);
  });

  it("dois lançamentos legítimos idênticos no mesmo dia são pareados 1-para-1 e não colapsam", async () => {
    const identicalRow = {
      date: "2026-12-10",
      description: "PADARIA CENTRAL",
      amount: 25,
      type: "EXPENSE",
      paymentMethod: "PIX",
      source: "CSV",
    };
    const bodyV1 = await bankRequestBody({
      contentHash: hashOf("duplicados-v1"),
      rows: [identicalRow, identicalRow],
    });
    const first = await postImport({
      ...bodyV1,
      // Duplicidade intra-arquivo é sinalizada no preview; para lançar as duas
      // ocorrências legítimas é obrigatório confirmar CREATE_NEW explicitamente.
      resolutions: [{ rowIndex: 1, action: "CREATE_NEW" }],
    });
    expect(first.status).toBe(200);
    const firstBody = (await first.json()) as Record<string, any>;
    expect(firstBody).toMatchObject({
      imported: 2,
      createdCount: 2,
      skippedDuplicateCount: 0,
      duplicateOverrideCount: 1,
    });
    const state = await getDemoState();
    expect(state.transactions).toHaveLength(2);

    const previewRes = await postPreview(bodyV1);
    const preview = (await previewRes.json()) as Record<string, any>;
    expect(preview.documentStatus).toBe("IDENTICAL_DOCUMENT");
    expect(preview.counts).toMatchObject({ total: 2, newCount: 0, unchangedCount: 2, diffCount: 0 });
    expect(preview.items.map((item: any) => item.status)).toEqual(["UNCHANGED", "UNCHANGED"]);
    expect(new Set(preview.items.map((item: any) => item.existingTransactionId)).size).toBe(2);

    const previewChangedRes = await postPreview(
      await bankRequestBody({
        contentHash: hashOf("duplicados-v2"),
        rows: [
          { ...identicalRow, amount: 30 },
          { ...identicalRow, amount: 30 },
        ],
      }),
    );
    const previewChanged = (await previewChangedRes.json()) as Record<string, any>;
    expect(previewChanged.counts).toMatchObject({ total: 2, diffCount: 2, newCount: 0 });
    expect(previewChanged.items.map((item: any) => item.status)).toEqual([
      "DIFF_FOUND",
      "DIFF_FOUND",
    ]);
    expect(
      new Set(previewChanged.items.map((item: any) => item.existingTransactionId)).size,
    ).toBe(2);
    expect(
      previewChanged.items.every((item: any) => item.diffFields.join(",") === "amount"),
    ).toBe(true);
  });

  it("RefundPocket: REPLACE de despesa PROFESSIONAL RECEIVED exige 409 e ajusta atomicamente com clamp em zero", async () => {
    const userId = await demoUserId();
    const originalRow = {
      date: "2026-12-10",
      description: "CONSULTORIA TECNICA",
      amount: 100,
      type: "EXPENSE",
      scope: "PROFESSIONAL",
      isReimbursable: true,
      paymentMethod: "PIX",
      source: "CSV",
    };
    const first = await postImport(
      await bankRequestBody({ contentHash: hashOf("pocket-v1"), rows: [originalRow] }),
    );
    expect(first.status).toBe(200);
    const tx = (await getTransactions(userId, { limit: 50 })).find(
      (item) => item.description === "CONSULTORIA TECNICA",
    )!;
    expect(tx.scope).toBe("PROFESSIONAL");
    expect(tx.reimbursementStatus).toBe("PENDING");
    const received = await updateTransactionAtomic(userId, tx.id, {
      reimbursementStatus: "RECEIVED",
    });
    expect(received.pocketCredited).toBe(true);
    expect(await getRefundPocket(userId)).toBe(100);
    await setRefundPocket(userId, 10);

    const modifiedBody = await bankRequestBody({
      contentHash: hashOf("pocket-v2"),
      rows: [{ ...originalRow, amount: 60 }],
    });
    const previewRes = await postPreview(modifiedBody);
    const preview = (await previewRes.json()) as Record<string, any>;
    const item = preview.items[0] as any;
    expect(item).toMatchObject({
      status: "DIFF_FOUND",
      diffFields: ["amount"],
      affectsRefundPocket: true,
      preservesManualEdits: true,
    });
    expect(item.refundPocketImpact).toMatchObject({
      previousAmount: 100,
      newAmount: 60,
      delta: -40,
      currentPocketBalance: 10,
      projectedPocketBalance: 0,
    });

    // Outra sessão altera o lançamento → optimistic locking devolve 409.
    await updateTransactionAtomic(userId, tx.id, {
      description: "CONSULTORIA TECNICA OUTRA SESSAO",
    });
    const staleRes = await postImport({
      ...modifiedBody,
      confirmReversePocket: true,
      resolutions: [
        {
          rowIndex: 0,
          action: "REPLACE",
          existingTransactionId: item.existingTransactionId,
          expectedUpdatedAt: item.expectedUpdatedAt,
        },
      ],
    });
    expect(staleRes.status).toBe(409);
    const staleBody = (await staleRes.json()) as Record<string, any>;
    expect(staleBody.code).toBe("IMPORT_CONFLICT");
    expect(staleBody.reason).toBe("EXPECTED_UPDATED_AT_MISMATCH");
    let current = (await getTransactions(userId, { limit: 50 })).find((row) => row.id === tx.id)!;
    expect(current.amount).toBe(100);
    expect(await getRefundPocket(userId)).toBe(10);

    // Novo preview com token atualizado.
    const preview2Res = await postPreview(modifiedBody);
    const preview2 = (await preview2Res.json()) as Record<string, any>;
    const item2 = preview2.items[0] as any;
    expect(item2.status).toBe("DIFF_FOUND");
    expect(item2.affectsRefundPocket).toBe(true);

    // Anti-IDOR: id de lançamento que não corresponde ao conflito → 409 sem alteração.
    const forgedRes = await postImport({
      ...modifiedBody,
      confirmReversePocket: true,
      resolutions: [
        {
          rowIndex: 0,
          action: "REPLACE",
          existingTransactionId: "txn-outro-usuario",
          expectedUpdatedAt: item2.expectedUpdatedAt,
        },
      ],
    });
    expect(forgedRes.status).toBe(409);
    expect(((await forgedRes.json()) as Record<string, any>).code).toBe("IMPORT_CONFLICT");

    // Sem confirmReversePocket → 409 CONFIRM_REVERSE_POCKET_REQUIRED e nada muda.
    const noConfirmRes = await postImport({
      ...modifiedBody,
      resolutions: [
        {
          rowIndex: 0,
          action: "REPLACE",
          existingTransactionId: item2.existingTransactionId,
          expectedUpdatedAt: item2.expectedUpdatedAt,
        },
      ],
    });
    expect(noConfirmRes.status).toBe(409);
    const noConfirmBody = (await noConfirmRes.json()) as Record<string, any>;
    expect(noConfirmBody.code).toBe("CONFIRM_REVERSE_POCKET_REQUIRED");
    expect(noConfirmBody.delta).toBe(-40);
    current = (await getTransactions(userId, { limit: 50 })).find((row) => row.id === tx.id)!;
    expect(current.amount).toBe(100);
    expect(await getRefundPocket(userId)).toBe(10);

    // Com confirmação explícita: ajuste atômico com clamp em zero e preservação de status/escopo.
    const confirmedRes = await postImport({
      ...modifiedBody,
      confirmReversePocket: true,
      replaceDocumentMetadata: false,
      resolutions: [
        {
          rowIndex: 0,
          action: "REPLACE",
          existingTransactionId: item2.existingTransactionId,
          expectedUpdatedAt: item2.expectedUpdatedAt,
        },
      ],
    });
    expect(confirmedRes.status).toBe(200);
    const confirmedBody = (await confirmedRes.json()) as Record<string, any>;
    expect(confirmedBody).toMatchObject({
      imported: 1,
      replacedCount: 1,
      createdCount: 0,
      keptCount: 0,
    });
    current = (await getTransactions(userId, { limit: 50 })).find((row) => row.id === tx.id)!;
    expect(current.amount).toBe(60);
    expect(current.scope).toBe("PROFESSIONAL");
    expect(current.reimbursementStatus).toBe("RECEIVED");
    expect(await getRefundPocket(userId)).toBe(0);
  });

  it("PAYSLIP: provisório não sobrescreve definitivo (409 explícito e bloqueio default) e KEEP preserva rubrica", async () => {
    const userId = await demoUserId();
    const definitiveHash = hashOf("payslip-def-1");
    const definitive = await postImport(
      payslipBody({ contentHash: definitiveHash, isProvisional: false, itemAmount: 5000 }),
    );
    expect(definitive.status).toBe(200);
    const defBody = (await definitive.json()) as Record<string, any>;
    expect(defBody).toMatchObject({ imported: 1, createdCount: 1, ok: true });
    let payslips = await getPayslips(userId, 24);
    expect(payslips).toHaveLength(1);
    expect(payslips[0]).toMatchObject({ isProvisional: false, netTotal: 5000 });
    expect(payslips[0]!.items[0]?.amount).toBe(5000);

    const provisionalBody = payslipBody({
      contentHash: hashOf("payslip-prov-1"),
      isProvisional: true,
      itemAmount: 5500,
    });
    const previewProvRes = await postPreview(provisionalBody);
    const previewProv = (await previewProvRes.json()) as Record<string, any>;
    expect(previewProv.documentStatus).toBe("DOCUMENT_WITH_DIFFS");
    expect(previewProv.items[0]).toMatchObject({
      status: "DIFF_FOUND",
      diffFields: ["amount"],
      provisionalBlocked: true,
    });
    expect(previewProv.metadataDiff.some((entry: any) => entry.field === "isProvisional")).toBe(
      true,
    );

    const explicitReplace = await postImport({
      ...provisionalBody,
      resolutions: [
        {
          rowIndex: 0,
          action: "REPLACE",
          existingTransactionId: previewProv.items[0].existingTransactionId,
          expectedUpdatedAt: previewProv.items[0].expectedUpdatedAt,
        },
      ],
    });
    expect(explicitReplace.status).toBe(409);
    expect(((await explicitReplace.json()) as Record<string, any>).code).toBe(
      "PROVISIONAL_BLOCKED",
    );

    const ignoredRes = await postImport(provisionalBody);
    expect(ignoredRes.status).toBe(200);
    const ignored = (await ignoredRes.json()) as Record<string, any>;
    expect(ignored.sync?.payslipKeptDefinitive).toBe(true);
    expect(ignored.imported).toBe(0);
    expect(ignored.message).toContain("provisório ignorado");
    payslips = await getPayslips(userId, 24);
    expect(payslips).toHaveLength(1);
    expect(payslips[0]).toMatchObject({ isProvisional: false, netTotal: 5000 });
    expect(payslips[0]!.items[0]?.amount).toBe(5000);

    // Definitivo com rubrica divergente: default KEEP_EXISTING preserva o valor salvo.
    const modifiedDefBody = payslipBody({
      contentHash: hashOf("payslip-def-2"),
      isProvisional: false,
      itemAmount: 5600,
    });
    const previewDefRes = await postPreview(modifiedDefBody);
    const previewDef = (await previewDefRes.json()) as Record<string, any>;
    expect(previewDef.items[0]).toMatchObject({
      status: "DIFF_FOUND",
      diffFields: ["amount"],
      provisionalBlocked: false,
    });
    expect(previewDef.hasMetadataDiff).toBe(true);

    const keepDiffsRes = await postImport({
      ...modifiedDefBody,
      replaceDocumentMetadata: false,
    });
    expect(keepDiffsRes.status).toBe(200);
    const keepDiffs = (await keepDiffsRes.json()) as Record<string, any>;
    expect(keepDiffs).toMatchObject({
      imported: 0,
      keptCount: 1,
      createdCount: 0,
      replacedCount: 0,
      replacedMetadata: false,
    });
    payslips = await getPayslips(userId, 24);
    expect(payslips[0]?.netTotal).toBe(5000);
    expect(payslips[0]?.items[0]?.amount).toBe(5000);

    // REPLACE explícito aplica a nova rubrica e substitui o demonstrativo da competência.
    const replaceDefRes = await postImport({
      ...modifiedDefBody,
      replaceDocumentMetadata: true,
      resolutions: [
        {
          rowIndex: 0,
          action: "REPLACE",
          existingTransactionId: previewDef.items[0].existingTransactionId,
          expectedUpdatedAt: previewDef.items[0].expectedUpdatedAt,
        },
      ],
    });
    expect(replaceDefRes.status).toBe(200);
    const replaceDef = (await replaceDefRes.json()) as Record<string, any>;
    expect(replaceDef).toMatchObject({ imported: 1, replacedCount: 1, keptCount: 0 });
    payslips = await getPayslips(userId, 24);
    expect(payslips[0]?.netTotal).toBe(5600);
    expect(payslips[0]?.items[0]?.amount).toBe(5600);
  });

  it("PAYSLIP: definitivo substitui provisório por padrão no upgrade e REPLACE com metadados mantidos preserva o cabeçalho salvo", async () => {
    const userId = await demoUserId();
    // Provisório inicial (competência 2026-12, 1 rubrica de 5.000).
    const provisional = await postImport(
      payslipBody({ contentHash: hashOf("payslip-up-prov"), isProvisional: true, itemAmount: 5000 }),
    );
    expect(provisional.status).toBe(200);
    expect((await provisional.json()) as Record<string, any>).toMatchObject({
      imported: 1,
      createdCount: 1,
    });
    let payslips = await getPayslips(userId, 24);
    expect(payslips[0]).toMatchObject({ isProvisional: true, netTotal: 5000 });

    // Definitivo com rubrica divergente: preview NÃO bloqueia e o padrão do
    // upgrade é substituir o provisório (regra "definitivo > provisório").
    const definitiveBody = payslipBody({
      contentHash: hashOf("payslip-up-def"),
      isProvisional: false,
      itemAmount: 5500,
    });
    const previewUpRes = await postPreview(definitiveBody);
    const previewUp = (await previewUpRes.json()) as Record<string, any>;
    expect(previewUp.documentStatus).toBe("DOCUMENT_WITH_DIFFS");
    expect(previewUp.items[0]).toMatchObject({
      status: "DIFF_FOUND",
      diffFields: ["amount"],
      provisionalBlocked: false,
    });
    expect(isProvisionalPayslipUpgrade(previewUp.metadataDiff)).toBe(true);
    expect(
      defaultResolutionForDiffItem(previewUp.items[0], {
        provisionalUpgrade: isProvisionalPayslipUpgrade(previewUp.metadataDiff),
      }),
    ).toBe("REPLACE");
    expect(previewUp.metadataDiff).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ field: "isProvisional", before: true, after: false }),
        expect.objectContaining({ field: "netTotal", before: 5000, after: 5500 }),
      ]),
    );

    // Chamada legada sem resoluções (API): definitivo substitui o provisório.
    const upgradeRes = await postImport(definitiveBody);
    expect(upgradeRes.status).toBe(200);
    const upgrade = (await upgradeRes.json()) as Record<string, any>;
    expect(upgrade).toMatchObject({
      ok: true,
      imported: 1,
      createdCount: 0,
      replacedCount: 1,
      keptCount: 0,
    });
    expect(upgrade.payslip?.replacedProvisional).toBe(true);
    payslips = await getPayslips(userId, 24);
    expect(payslips).toHaveLength(1);
    expect(payslips[0]).toMatchObject({ isProvisional: false, netTotal: 5500 });
    expect(payslips[0]!.items[0]?.amount).toBe(5500);
    const txsAfterUpgrade = (
      await getTransactions(userId, { limit: 50 })
    ).filter((tx) => tx.payslipId === payslips[0]!.id);
    expect(txsAfterUpgrade).toHaveLength(1);
    expect(txsAfterUpgrade[0]?.amount).toBe(5500);

    // Novo definitivo com rubrica divergente: REPLACE explícito com
    // `replaceDocumentMetadata:false` troca a rubrica mas preserva o cabeçalho salvo.
    const revisedBody = payslipBody({
      contentHash: hashOf("payslip-up-rev"),
      isProvisional: false,
      itemAmount: 6000,
    });
    const previewRevRes = await postPreview(revisedBody);
    const previewRev = (await previewRevRes.json()) as Record<string, any>;
    expect(previewRev.items[0]).toMatchObject({
      status: "DIFF_FOUND",
      diffFields: ["amount"],
    });
    expect(isProvisionalPayslipUpgrade(previewRev.metadataDiff)).toBe(false);
    expect(
      defaultResolutionForDiffItem(previewRev.items[0], { provisionalUpgrade: false }),
    ).toBe("KEEP_EXISTING");

    const keepRubricRes = await postImport({
      ...revisedBody,
      replaceDocumentMetadata: false,
    });
    expect(keepRubricRes.status).toBe(200);
    expect((await keepRubricRes.json()) as Record<string, any>).toMatchObject({
      imported: 0,
      keptCount: 1,
      createdCount: 0,
      replacedCount: 0,
      replacedMetadata: false,
    });
    payslips = await getPayslips(userId, 24);
    expect(payslips[0]!.items[0]?.amount).toBe(5500);

    const replaceKeepMetaRes = await postImport({
      ...revisedBody,
      replaceDocumentMetadata: false,
      resolutions: [
        {
          rowIndex: 0,
          action: "REPLACE",
          existingTransactionId: previewRev.items[0].existingTransactionId,
          expectedUpdatedAt: previewRev.items[0].expectedUpdatedAt,
        },
      ],
    });
    expect(replaceKeepMetaRes.status).toBe(200);
    expect(await replaceKeepMetaRes.json()).toMatchObject({
      ok: true,
      imported: 1,
      replacedCount: 1,
      keptCount: 0,
      replacedMetadata: false,
    });
    payslips = await getPayslips(userId, 24);
    expect(payslips).toHaveLength(1);
    // Rubrica substituída pelo novo documento; metadados do cabeçalho preservados.
    expect(payslips[0]!.items[0]?.amount).toBe(6000);
    expect(payslips[0]).toMatchObject({
      isProvisional: false,
      grossTotal: 5500,
      netTotal: 5500,
    });
    const txsAfterRev = (
      await getTransactions(userId, { limit: 50 })
    ).filter((tx) => tx.payslipId === payslips[0]!.id);
    expect(txsAfterRev).toHaveLength(1);
    expect(txsAfterRev[0]?.amount).toBe(6000);
  });

  it("BANK_STATEMENT: preserva overdraftLimit nulo, respeita retroatividade e permite recusar metadados", async () => {
    const userId = await demoUserId();
    const first = await postImport(
      await bankRequestBody({
        contentHash: hashOf("bank-meta-1"),
        metadata: {
          bank: {
            closingBalance: -1500,
            openingBalance: 1000,
            overdraftLimit: 5000,
            balanceVerified: true,
            parserLayer: "GENERIC",
          },
        },
        rows: [
          {
            date: "2026-12-20",
            description: "PAGAMENTO FORNECEDOR",
            amount: 500,
            type: "EXPENSE",
            paymentMethod: "PIX",
            source: "CSV",
          },
        ],
      }),
    );
    expect(first.status).toBe(200);
    let account = (await getAccounts(userId))[0]!;
    expect(account).toMatchObject({
      balance: -1500,
      openingBalance: 1000,
      overdraftLimit: 5000,
      lastStatementDate: "2026-12-20",
      lastBalanceVerified: true,
    });

    const secondBody = await bankRequestBody({
      contentHash: hashOf("bank-meta-2"),
      metadata: {
        bank: {
          closingBalance: 1200,
          openingBalance: -1500,
          overdraftLimit: null,
          balanceVerified: true,
          parserLayer: "GENERIC",
        },
      },
      rows: [
        {
          date: "2026-12-25",
          description: "PIX RECEBIDO CLIENTE",
          amount: 2700,
          type: "INCOME",
          paymentMethod: "PIX",
          source: "CSV",
        },
      ],
    });
    const secondPreviewRes = await postPreview(secondBody);
    const secondPreview = (await secondPreviewRes.json()) as Record<string, any>;
    const metaFields = secondPreview.metadataDiff.map((entry: any) => entry.field);
    expect(metaFields).toContain("closingBalance");
    expect(metaFields).toContain("openingBalance");
    expect(metaFields).not.toContain("overdraftLimit");
    expect(
      secondPreview.metadataDiff.find((entry: any) => entry.field === "closingBalance"),
    ).toMatchObject({ before: -1500, after: 1200, kind: "money" });

    const second = await postImport({ ...secondBody, replaceDocumentMetadata: true });
    expect(second.status).toBe(200);
    const secondResult = (await second.json()) as Record<string, any>;
    expect(secondResult.replacedMetadata).toBe(true);
    account = (await getAccounts(userId))[0]!;
    expect(account).toMatchObject({
      balance: 1200,
      openingBalance: -1500,
      overdraftLimit: 5000,
      lastStatementDate: "2026-12-25",
      lastBalanceVerified: true,
    });

    // Retroativo: saldo/abertura/data/checksum atuais não são sobrescritos.
    const retro = await postImport(
      await bankRequestBody({
        contentHash: hashOf("bank-meta-retro"),
        metadata: {
          bank: {
            closingBalance: 300,
            openingBalance: 200,
            overdraftLimit: null,
            balanceVerified: false,
            parserLayer: "GENERIC",
          },
        },
        rows: [
          {
            date: "2026-11-30",
            description: "PIX ENVIADO NOVEMBRO",
            amount: 80,
            type: "EXPENSE",
            paymentMethod: "PIX",
            source: "CSV",
          },
        ],
      }),
    );
    expect(retro.status).toBe(200);
    const retroBody = (await retro.json()) as Record<string, any>;
    expect(retroBody.sync?.retroactiveStatement).toBe(true);
    account = (await getAccounts(userId))[0]!;
    expect(account).toMatchObject({
      balance: 1200,
      openingBalance: -1500,
      overdraftLimit: 5000,
      lastStatementDate: "2026-12-25",
      lastBalanceVerified: true,
    });

    // Recusar atualização de metadados mantém o saldo atual, mesmo em documento novo.
    const keepMeta = await postImport(
      await bankRequestBody({
        contentHash: hashOf("bank-meta-keep"),
        metadata: {
          bank: {
            closingBalance: 9999,
            overdraftLimit: 9000,
            parserLayer: "GENERIC",
          },
        },
        rows: [
          {
            date: "2026-12-26",
            description: "PIX RECEBIDO OUTRO",
            amount: 10,
            type: "INCOME",
            paymentMethod: "PIX",
            source: "CSV",
          },
        ],
      }).then((body) => ({ ...body, replaceDocumentMetadata: false })),
    );
    expect(keepMeta.status).toBe(200);
    const keepMetaBody = (await keepMeta.json()) as Record<string, any>;
    expect(keepMetaBody.replacedMetadata).toBe(false);
    account = (await getAccounts(userId))[0]!;
    expect(account.balance).toBe(1200);
    expect(account.overdraftLimit).toBe(5000);
  });

  it("CREDIT_CARD, FINANCING_VEHICLE e OTHER_EXPENSE têm correlação e diff de metadados no preview", async () => {
    const userId = await demoUserId();
    // CREDIT_CARD
    const cardV1 = {
      source: "PDF",
      documentType: "CREDIT_CARD",
      contentHash: hashOf("card-1"),
      metadata: {
        creditCard: {
          invoiceTotal: 1000,
          totalPurchasesAmount: 1000,
          chargesAmount: 0,
          installmentTotal: 0,
          futureCommitted: 0,
          reversed: 0,
          reimbursableTotal: 0,
          installmentCount: 2,
          openingDate: "2026-11-11",
          closingDate: "2026-12-10",
          dueDate: "2026-12-17",
          creditLimit: 5000,
          declaredPurchasesTotal: 1000,
          previousInvoiceTotal: 900,
          lastPaymentAmount: 900,
          lastPaymentDate: "2026-11-10",
          financedBalance: 0,
          nextInvoiceAmount: 200,
          otherInvoicesAmount: 100,
          futureInstallmentsTotal: 300,
        },
      },
      rows: [
        {
          date: "2026-12-05",
          description: "SUPERMERCADO ALFA",
          amount: 500,
          type: "EXPENSE",
          paymentMethod: "CREDIT_CARD",
          source: "PDF",
          categorySlug: "alimentacao",
        },
        {
          date: "2026-12-06",
          description: "LOJA DE ROUPAS",
          amount: 500,
          type: "EXPENSE",
          paymentMethod: "CREDIT_CARD",
          source: "PDF",
          categorySlug: "compras-outros",
        },
      ],
    };
    expect((await postImport(cardV1)).status).toBe(200);
    const cardPreviewRes = await postPreview({
      ...cardV1,
      contentHash: hashOf("card-2"),
      metadata: {
        creditCard: {
          ...cardV1.metadata.creditCard,
          invoiceTotal: 1050,
          nextInvoiceAmount: 250,
        },
      },
      rows: [
        { ...cardV1.rows[0], amount: 550 },
        { ...cardV1.rows[1], date: "2026-12-07" },
      ],
    });
    const cardPreview = (await cardPreviewRes.json()) as Record<string, any>;
    expect(cardPreview.documentStatus).toBe("DOCUMENT_WITH_DIFFS");
    expect(cardPreview.items[0]).toMatchObject({
      status: "DIFF_FOUND",
      diffFields: ["amount"],
    });
    expect(cardPreview.items[1]).toMatchObject({
      status: "DIFF_FOUND",
      diffFields: ["date"],
    });
    expect(
      cardPreview.metadataDiff.find((entry: any) => entry.field === "invoiceTotal"),
    ).toMatchObject({ before: 1000, after: 1050, kind: "money" });
    expect(
      cardPreview.metadataDiff.find((entry: any) => entry.field === "nextInvoiceAmount"),
    ).toMatchObject({ before: 200, after: 250, kind: "money" });

    // FINANCING_VEHICLE
    await resetAll();
    const externalRef = "c1234567890abcdef";
    const finV1 = {
      source: "PDF",
      documentType: "FINANCING_VEHICLE",
      contentHash: hashOf("fin-1"),
      metadata: {
        financing: {
          system: "PRICE",
          installment: 1000,
          monthlyRate: 0.01,
          annualRate: 0.1268,
          cetMonthly: 0.015,
          cetAnnual: 0.1956,
          totalInstallments: 36,
          paidInstallments: 12,
          payoffBalance: 20000,
          onTimeBalance: 36000,
          savings: 16000,
          externalRef,
        },
      },
      rows: [
        {
          date: "2026-12-10",
          description: "Parcela financiamento veicular",
          amount: 1000,
          type: "EXPENSE",
          paymentMethod: "BOLETO",
          source: "PDF",
          categorySlug: "manutencao-carro",
        },
      ],
    };
    expect((await postImport(finV1)).status).toBe(200);
    const finPreviewRes = await postPreview({
      ...finV1,
      contentHash: hashOf("fin-2"),
      metadata: {
        financing: {
          ...finV1.metadata.financing,
          system: "SAC",
          installment: 1050,
          paidInstallments: 13,
          payoffBalance: 19000,
          cetMonthly: 0.016,
          cetAnnual: 0.2,
        },
      },
      rows: [{ ...finV1.rows[0], amount: 1050 }],
    });
    const finPreview = (await finPreviewRes.json()) as Record<string, any>;
    expect(finPreview.documentStatus).toBe("DOCUMENT_WITH_DIFFS");
    expect(finPreview.items[0]).toMatchObject({
      status: "DIFF_FOUND",
      existingTransactionId: expect.any(String),
    });
    for (const field of [
      "amount",
      "payoffBalance",
      "installment",
      "paidInstallments",
      "system",
      "cetMonthly",
      "cetAnnual",
    ]) {
      expect(finPreview.items[0].diffFields).toContain(field);
    }
    expect(finPreview.items[0].before.payoffBalance).toBe(20000);
    expect(finPreview.items[0].after.payoffBalance).toBe(19000);
    expect(
      finPreview.metadataDiff.find((entry: any) => entry.field === "payoffBalance"),
    ).toMatchObject({ before: 20000, after: 19000, kind: "money" });
    expect(
      finPreview.metadataDiff.find((entry: any) => entry.field === "system"),
    ).toMatchObject({ before: "PRICE", after: "SAC", kind: "text" });
    expect(JSON.stringify(finPreview)).not.toContain(externalRef);
    expect(JSON.stringify(finPreview)).not.toContain("userId");

    // OTHER_EXPENSE
    await resetAll();
    const otherV1 = {
      source: "PDF",
      documentType: "OTHER_EXPENSE",
      contentHash: hashOf("other-1"),
      metadata: {
        other: { total: 120, boletos: 120, receipts: 0, byCategory: { "seguros-taxas-assinaturas": 120 } },
      },
      rows: [
        {
          date: "2026-12-10",
          description: "CONTA DE ENERGIA",
          amount: 120,
          type: "EXPENSE",
          paymentMethod: "BOLETO",
          source: "PDF",
          categorySlug: "seguros-taxas-assinaturas",
        },
      ],
    };
    expect((await postImport(otherV1)).status).toBe(200);
    const otherPreviewRes = await postPreview({
      ...otherV1,
      contentHash: hashOf("other-2"),
      metadata: {
        other: { total: 130, boletos: 130, receipts: 0, byCategory: { "seguros-taxas-assinaturas": 130 } },
      },
      rows: [{ ...otherV1.rows[0], date: "2026-12-12", amount: 130 }],
    });
    const otherPreview = (await otherPreviewRes.json()) as Record<string, any>;
    expect(otherPreview.documentStatus).toBe("DOCUMENT_WITH_DIFFS");
    expect(otherPreview.items[0]).toMatchObject({
      status: "DIFF_FOUND",
      diffFields: ["date", "amount"],
    });
    expect(otherPreview.metadataDiff.map((entry: any) => entry.field)).toEqual(
      expect.arrayContaining(["total", "boletos"]),
    );
    expect(userId).toBeTruthy();
  });

  it("LGPD, Zod.strict, anti-IDOR e read-only: prevê sem persistir, sanitiza PII e não vaza PII na auditoria", async () => {
    const userId = await demoUserId();
    const rawDescription = "PIX ENVIADO JOAO DA SILVA CPF 123.456.789-00";
    const body = await bankRequestBody({
      contentHash: hashOf("lgpd-1"),
      rows: [
        {
          date: "2026-12-10",
          description: rawDescription,
          amount: 4321.09,
          type: "EXPENSE",
          paymentMethod: "PIX",
          source: "CSV",
        },
      ],
    });
    const sanitized = sanitizeDescription(rawDescription, { transactionContext: true }).text;
    expect(sanitized).not.toContain("123.456.789-00");

    const previewRes = await postPreview(body);
    expect(previewRes.status).toBe(200);
    const preview = (await previewRes.json()) as Record<string, any>;
    expect(preview.items[0].after.description).toBe(sanitized);
    expect(preview.items[0].after.description).not.toContain("123.456.789-00");
    const previewSerialized = JSON.stringify(preview);
    for (const forbidden of [
      "userId",
      "contractRef",
      "bankCode",
      "profileId",
      "adapterId",
      "bankName",
      "accountFingerprintHash",
      "123.456.789-00",
      "file",
    ]) {
      expect(previewSerialized).not.toContain(forbidden);
    }
    let state = await getDemoState();
    expect(state.transactions).toHaveLength(0);
    expect(state.importBatches).toHaveLength(0);

    // Zod .strict(): campo extra no preview, resolução com campo extra e contentHash inválido.
    expect((await postPreview({ ...body, extra: true })).status).toBe(422);
    expect(
      (await postImport({ ...body, contentHash: "abc" })).status,
    ).toBe(422);
    expect(
      (
        await postImport({
          ...body,
          resolutions: [
            { rowIndex: 0, action: "KEEP_EXISTING", extra: "x" },
          ],
        })
      ).status,
    ).toBe(422);
    expect(
      (
        await postImport({
          ...body,
          resolutions: [{ rowIndex: 0, action: "DELETE_EVERYTHING" }],
        })
      ).status,
    ).toBe(422);

    const importRes = await postImport(body);
    expect(importRes.status).toBe(200);
    state = await getDemoState();
    const batchCountAfterImport = state.importBatches.length;
    const created = (await getTransactions(userId, { limit: 50 }))[0]!;
    expect(created.description).toBe(sanitized);

    // Anti-IDOR: resolução com id que não corresponde ao conflito correlacionado.
    const modifiedBody = await bankRequestBody({
      contentHash: hashOf("lgpd-2"),
      rows: [
        {
          date: "2026-12-10",
          description: rawDescription,
          amount: 4000,
          type: "EXPENSE",
          paymentMethod: "PIX",
          source: "CSV",
        },
      ],
    });
    const previewDiffRes = await postPreview(modifiedBody);
    const previewDiff = (await previewDiffRes.json()) as Record<string, any>;
    expect(previewDiff.items[0]).toMatchObject({
      status: "DIFF_FOUND",
      diffFields: ["amount"],
      existingTransactionId: created.id,
    });
    const forgedRes = await postImport({
      ...modifiedBody,
      replaceDocumentMetadata: false,
      resolutions: [
        {
          rowIndex: 0,
          action: "REPLACE",
          existingTransactionId: "txn-de-outro-escopo",
          expectedUpdatedAt: previewDiff.items[0].expectedUpdatedAt,
        },
      ],
    });
    expect(forgedRes.status).toBe(409);
    expect(((await forgedRes.json()) as Record<string, any>).code).toBe("IMPORT_CONFLICT");
    state = await getDemoState();
    expect(state.importBatches).toHaveLength(batchCountAfterImport);
    expect(
      (await getTransactions(userId, { limit: 50 })).find((tx) => tx.id === created.id)?.amount,
    ).toBe(4321.09);

    // Auditoria import.confirmed: apenas contadores/booleanos, sem descrições/valores.
    const auditLogs = state.auditLogs.filter((log) => log.action === "import.confirmed");
    expect(auditLogs.length).toBeGreaterThan(0);
    for (const log of auditLogs) {
      expect(Object.keys(log.metadata ?? {}).sort()).toEqual(
        [
          "createdCount",
          "documentAlreadyImported",
          "keptCount",
          "replacedCount",
          "replacedMetadata",
          "skippedIdenticalCount",
        ].sort(),
      );
      for (const value of Object.values(log.metadata ?? {})) {
        expect(["number", "boolean"]).toContain(typeof value);
      }
      const serialized = JSON.stringify(log.metadata);
      expect(serialized).not.toContain(rawDescription);
      expect(serialized).not.toContain("4321");
      expect(serialized).not.toContain(userId);
    }
  });
});

describe("i18n e SSR do painel de diff com Modo Discreto", () => {
  it("mantém paridade estrita das chaves de diff em pt-BR/en-US", () => {
    const ptKeys = Object.keys(MESSAGES["pt-BR"]);
    const enKeys = Object.keys(MESSAGES["en-US"]);
    expect(new Set(ptKeys)).toEqual(new Set(enKeys));
    for (const key of [
      "import.diff.title",
      "import.diff.counts",
      "import.diff.panelTitle",
      "import.diff.field.amount",
      "import.diff.pocket.confirm",
    ]) {
      expect(ptKeys).toContain(key);
      expect(enKeys).toContain(key);
    }
    expect(MESSAGES["pt-BR"]["import.diff.before"]).toBe("Atual no sistema");
    expect(MESSAGES["en-US"]["import.diff.before"]).toBe("Current in the system");
  });

  function diffPreviewFixture(): Record<string, any> {
    return {
      documentStatus: "DOCUMENT_WITH_DIFFS",
      previousImportAt: "2026-12-15T12:00:00.000Z",
      documentAlreadyImported: false,
      metadataDiff: [],
      hasMetadataDiff: false,
      counts: { total: 1, newCount: 0, unchangedCount: 0, diffCount: 1 },
      allUnchangedNoMetadata: false,
      targetAccount: { id: "acc-1", displayAlias: "Conta 01" },
      targetAccountIsNew: false,
      items: [
        {
          rowIndex: 0,
          status: "DIFF_FOUND",
          existingTransactionId: "tx-1",
          expectedUpdatedAt: "2026-12-10T12:00:00.000Z",
          before: {
            date: "2026-12-10",
            occurredAt: "2026-12-10T12:00:00.000Z",
            description: "SUPERMERCADO CENTRAL",
            amount: 100,
            cleanFingerprint: "a".repeat(32),
            installmentCurrent: null,
            installmentTotal: null,
            paymentMethod: "PIX",
          },
          after: {
            date: "2026-12-10",
            occurredAt: "2026-12-10T12:00:00.000Z",
            description: "SUPERMERCADO CENTRAL",
            amount: 150,
            cleanFingerprint: "b".repeat(32),
            installmentCurrent: null,
            installmentTotal: null,
            paymentMethod: "PIX",
          },
          diffFields: ["amount"],
          preservesManualEdits: true,
          affectsRefundPocket: false,
          affectsReconciliation: false,
          provisionalBlocked: false,
        },
      ],
    };
  }

  function renderPanel(options: {
    locale: "pt-BR" | "en-US";
    stealth: boolean;
    preview?: Record<string, any>;
  }): string {
    const preview = options.preview ?? diffPreviewFixture();
    const items = preview.items as ImportDiffItem[];
    const panel = React.createElement(ImportDiffReviewPanel, {
      preview: preview as any,
      loading: false,
      error: null,
      actions: {},
      onAction: () => {},
      onKeepAll: () => {},
      onReplaceAll: () => {},
      replaceMetadata: true,
      onReplaceMetadataChange: () => {},
      confirmPocket: false,
      onConfirmPocketChange: () => {},
      duplicateBlocked: false,
      onRetry: () => {},
    });
    expect(items).toHaveLength(1);
    return renderToStaticMarkup(
      React.createElement(LocaleProvider, {
        locale: options.locale,
        messages: MESSAGES[options.locale],
        children: React.createElement(PrivacyPreferencesProvider, {
          initialPreferences: { stealth: options.stealth },
          children: panel,
        }),
      }),
    );
  }

  it("renderiza lado a lado em pt-BR/en-US e mascara before/after/delta no Modo Discreto SSR", () => {
    const normalPt = renderPanel({ locale: "pt-BR", stealth: false });
    expect(normalPt).toContain("Atual no sistema");
    expect(normalPt).toContain("Novo no arquivo");
    expect(normalPt).toContain("Revisar diferenças encontradas");
    expect(normalPt).toContain("100,00");
    expect(normalPt).toContain("150,00");
    expect(normalPt).toContain("50,00");
    expect(normalPt).not.toContain('data-masked="true"');

    const normalEn = renderPanel({ locale: "en-US", stealth: false });
    expect(normalEn).toContain("Current in the system");
    expect(normalEn).toContain("New in the file");
    expect(normalEn).toContain("Review found differences");
    expect(normalEn).toContain("100.00");
    expect(normalEn).toContain("150.00");

    const stealthPt = renderPanel({ locale: "pt-BR", stealth: true });
    expect(stealthPt).toContain('data-masked="true"');
    expect(stealthPt).not.toMatch(/R\$\s*[\d]/);
    expect(stealthPt).not.toContain("100,00");
    expect(stealthPt).not.toContain("150,00");
    expect(stealthPt).not.toContain("50,00");
    expect(stealthPt).toContain('aria-label="Valor oculto (');
    expect(stealthPt).toContain("Valor oculto — modo discreto");
  });

  it("pré-seleciona 'Substituir' no upgrade provisório → definitivo e mantém 'Manter atual' como padrão nos demais diffs", () => {
    const buttonTag = (html: string, testId: string) =>
      html.match(new RegExp(`<button[^>]*data-testid="${testId}"[^>]*>`))?.[0] ?? "";

    const defaultHtml = renderPanel({ locale: "pt-BR", stealth: false });
    expect(buttonTag(defaultHtml, "import-diff-action-keep-0")).toContain('aria-pressed="true"');
    expect(buttonTag(defaultHtml, "import-diff-action-replace-0")).toContain(
      'aria-pressed="false"',
    );

    const upgradePreview = diffPreviewFixture();
    upgradePreview.hasMetadataDiff = true;
    upgradePreview.metadataDiff = [
      { field: "isProvisional", before: true, after: false, kind: "boolean" },
    ];
    const upgradeHtml = renderPanel({
      locale: "pt-BR",
      stealth: false,
      preview: upgradePreview,
    });
    expect(buttonTag(upgradeHtml, "import-diff-action-replace-0")).toContain(
      'aria-pressed="true"',
    );
    expect(buttonTag(upgradeHtml, "import-diff-action-keep-0")).toContain(
      'aria-pressed="false"',
    );

    // Item bloqueado (provisório sobre definitivo) nunca é pré-selecionado para substituir.
    const blockedPreview = diffPreviewFixture();
    blockedPreview.hasMetadataDiff = true;
    blockedPreview.metadataDiff = [
      { field: "isProvisional", before: true, after: false, kind: "boolean" },
    ];
    blockedPreview.items[0].provisionalBlocked = true;
    const blockedHtml = renderPanel({
      locale: "pt-BR",
      stealth: false,
      preview: blockedPreview,
    });
    expect(buttonTag(blockedHtml, "import-diff-action-keep-0")).toContain(
      'aria-pressed="true"',
    );
    expect(buttonTag(blockedHtml, "import-diff-action-replace-0")).toContain("disabled");
  });
});
