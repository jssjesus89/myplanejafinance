import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const h = vi.hoisted(() => {
  const state: {
    row: any;
    creates: Array<{ data?: any }>;
    updates: Array<{ where?: any; data?: any }>;
  } = { row: null, creates: [], updates: [] };
  const client: any = {
    $transaction: async (callback: (tx: any) => Promise<unknown>) => callback(client),
    $queryRaw: async () => [],
    transaction: {
      create: async (args: { data?: any }) => {
        state.creates.push(args);
        const now = new Date("2026-09-07T12:00:00.000Z");
        const row = {
          id: "tx-import-prisma",
          userId: "user-prisma",
          type: args.data.type,
          description: args.data.description,
          merchant: args.data.merchant ?? null,
          amount: args.data.amount,
          occurredAt: args.data.occurredAt ?? now,
          categoryId: args.data.categoryId ?? null,
          category: null,
          scope: args.data.scope ?? "PERSONAL",
          isReimbursable: false,
          reimbursementStatus: "NONE",
          installmentCurrent: null,
          installmentTotal: null,
          source: args.data.source,
          paymentMethod: args.data.paymentMethod ?? null,
          statementId: null,
          payslipId: null,
          accountId: null,
          transferGroupId: null,
          city: null,
          cleanFingerprint: args.data.cleanFingerprint ?? null,
          manualTypeOverride: args.data.manualTypeOverride,
          manualAmountOverride: args.data.manualAmountOverride,
          notesEncrypted: null,
          createdAt: now,
          updatedAt: now,
        };
        state.row = row;
        return row;
      },
      findFirst: async () => state.row,
      update: async (args: { where?: any; data?: any }) => {
        state.updates.push(args);
        state.row = { ...state.row, ...(args.data ?? {}), updatedAt: new Date("2026-09-07T12:01:00.000Z") };
        return state.row;
      },
    },
    refundPocket: {
      findUnique: async () => null,
    },
  };
  return { state, client };
});

vi.mock("@/lib/prisma", () => ({ getPrisma: () => h.client }));

import { createTransaction, replaceImportedTransaction } from "@/lib/repository";

const previousEnv = {
  databaseUrl: process.env.DATABASE_URL,
  demoMode: process.env.DEMO_MODE,
};

function baseRow(overrides: Record<string, unknown> = {}) {
  return {
    id: "tx-import-prisma",
    userId: "user-prisma",
    type: "EXPENSE",
    description: "COMPRA PADARIA CENTRAL",
    merchant: null,
    amount: 100,
    occurredAt: new Date("2026-09-07T12:00:00.000Z"),
    categoryId: null,
    category: null,
    scope: "PERSONAL",
    isReimbursable: false,
    reimbursementStatus: "NONE",
    installmentCurrent: null,
    installmentTotal: null,
    source: "PDF",
    paymentMethod: "CREDIT_CARD",
    statementId: null,
    payslipId: null,
    accountId: null,
    transferGroupId: null,
    city: null,
    cleanFingerprint: null,
    manualTypeOverride: false,
    manualAmountOverride: false,
    notesEncrypted: null,
    createdAt: new Date("2026-09-07T12:00:00.000Z"),
    updatedAt: new Date("2026-09-07T12:00:00.000Z"),
    ...overrides,
  };
}

beforeEach(() => {
  process.env.DATABASE_URL = "postgresql://tester:secret@localhost:5432/testdb";
  delete process.env.DEMO_MODE;
  h.state.creates = [];
  h.state.updates = [];
  h.state.row = baseRow();
});

afterEach(() => {
  if (previousEnv.databaseUrl === undefined) delete process.env.DATABASE_URL;
  else process.env.DATABASE_URL = previousEnv.databaseUrl;
  if (previousEnv.demoMode === undefined) delete process.env.DEMO_MODE;
  else process.env.DEMO_MODE = previousEnv.demoMode;
});

describe("persistência Prisma dos overrides manuais da importação", () => {
  it("createTransaction grava manualAmountOverride e manualTypeOverride no PostgreSQL", async () => {
    const created = await createTransaction("user-prisma", {
      type: "REFUND",
      description: "ESTORNO PADARIA CENTRAL",
      amount: 145.91,
      occurredAt: "2026-09-07",
      source: "PDF",
      manualAmountOverride: true,
      manualTypeOverride: true,
    });

    expect(h.state.creates).toHaveLength(1);
    expect(h.state.creates[0]!.data).toMatchObject({
      type: "REFUND",
      amount: 145.91,
      source: "PDF",
      manualAmountOverride: true,
      manualTypeOverride: true,
    });
    expect(created).toMatchObject({
      type: "REFUND",
      amount: 145.91,
      manualAmountOverride: true,
      manualTypeOverride: true,
    });
  });

  it("replaceImportedTransaction grava os overrides do preview e protege manualTypeOverride existente", async () => {
    const replaced = await replaceImportedTransaction("user-prisma", {
      transactionId: "tx-import-prisma",
      expectedUpdatedAt: "2026-09-07T12:00:00.000Z",
      occurredAt: "2026-09-07",
      amount: 145.91,
      description: "COMPRA PADARIA CENTRAL",
      type: "INCOME",
      installmentCurrent: null,
      installmentTotal: null,
      paymentMethod: "CREDIT_CARD",
      cleanFingerprint: "fp-prisma",
      manualAmountOverride: true,
      manualTypeOverride: true,
      curation: { categoryId: null, scope: "PERSONAL", isReimbursable: false },
    });

    expect(replaced.ok).toBe(true);
    if (!replaced.ok) return;
    expect(h.state.updates).toHaveLength(1);
    expect(h.state.updates[0]!.data).toMatchObject({
      amount: 145.91,
      type: "INCOME",
      manualAmountOverride: true,
      manualTypeOverride: true,
    });
    expect(replaced.transaction).toMatchObject({
      type: "INCOME",
      amount: 145.91,
      manualAmountOverride: true,
      manualTypeOverride: true,
    });

    // Tipo manual preexistente nunca é sobrescrito por substituição assistida.
    h.state.updates = [];
    h.state.row = baseRow({
      type: "REFUND",
      amount: 145.91,
      manualTypeOverride: true,
      manualAmountOverride: true,
    });
    const protectedReplacement = await replaceImportedTransaction("user-prisma", {
      transactionId: "tx-import-prisma",
      expectedUpdatedAt: "2026-09-07T12:00:00.000Z",
      occurredAt: "2026-09-07",
      amount: 145.91,
      description: "COMPRA PADARIA CENTRAL",
      type: "EXPENSE",
      installmentCurrent: null,
      installmentTotal: null,
      paymentMethod: "CREDIT_CARD",
      cleanFingerprint: "fp-prisma-2",
      overwriteManualFields: true,
      manualTypeOverride: true,
      curation: { categoryId: null, scope: "PERSONAL", isReimbursable: false },
    });
    expect(protectedReplacement.ok).toBe(true);
    if (!protectedReplacement.ok) return;
    expect(h.state.updates[0]!.data).not.toHaveProperty("type");
    expect(h.state.updates[0]!.data).toMatchObject({
      manualTypeOverride: true,
      manualAmountOverride: true,
    });
    expect(protectedReplacement.transaction).toMatchObject({
      type: "REFUND",
      manualTypeOverride: true,
      manualAmountOverride: true,
    });
  });
});
