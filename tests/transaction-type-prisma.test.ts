import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

/**
 * Regressão do caminho Prisma (PostgreSQL) de `updateTransactionAtomic`.
 * O modo demo (Vitest/E2E) não reproduzia o bug em que edições comuns — sem
 * transição de RefundPocket — retornavam 200 sem executar o UPDATE.
 */
const h = vi.hoisted(() => {
  const state: {
    row: any;
    opposites: any[];
    updates: Array<{ where?: any; data?: any }>;
  } = {
    row: null,
    opposites: [],
    updates: [],
  };
  const client: any = {
    $transaction: async (callback: (tx: any) => Promise<unknown>) => callback(client),
    $queryRaw: async () => [],
    transaction: {
      findFirst: async () => state.row,
      findMany: async () => state.opposites,
      updateMany: async (args: { where?: any; data?: any }) => {
        state.updates.push(args);
        if (state.row && args.where?.id === state.row.id) {
          state.row = { ...state.row, ...(args.data ?? {}) };
        }
        return { count: 1 };
      },
      update: async (args: { data?: any }) => {
        state.updates.push(args);
        if (state.row) state.row = { ...state.row, ...(args.data ?? {}) };
        return state.row;
      },
    },
    category: {
      findMany: async () => [],
    },
    refundPocket: {
      findUnique: async () => null,
      upsert: async () => ({}),
      create: async () => ({}),
      update: async () => ({}),
    },
  };
  return { state, client };
});

vi.mock("@/lib/prisma", () => ({
  getPrisma: () => h.client,
}));

import { updateTransactionAtomic } from "@/lib/repository";

const USER_ID = "user-prisma";

function baseRow(overrides: Record<string, unknown> = {}) {
  return {
    id: "tx-prisma-1",
    userId: USER_ID,
    type: "EXPENSE",
    description: "LANCAMENTO PRISMA SINTETICO",
    merchant: null,
    amount: 100,
    occurredAt: new Date("2026-12-07T12:00:00.000Z"),
    categoryId: null,
    category: null,
    scope: "PERSONAL",
    isReimbursable: false,
    reimbursementStatus: "NONE",
    installmentCurrent: null,
    installmentTotal: null,
    source: "CSV",
    paymentMethod: "PIX",
    statementId: null,
    payslipId: null,
    accountId: null,
    transferGroupId: null,
    city: null,
    cleanFingerprint: null,
    manualTypeOverride: false,
    manualAmountOverride: false,
    notesEncrypted: null,
    createdAt: new Date("2026-12-07T12:00:00.000Z"),
    updatedAt: new Date("2026-12-07T12:00:00.000Z"),
    ...overrides,
  };
}

const previousEnv = {
  databaseUrl: process.env.DATABASE_URL,
  demoMode: process.env.DEMO_MODE,
};

beforeEach(() => {
  process.env.DATABASE_URL = "postgresql://tester:secret@localhost:5432/testdb";
  delete process.env.DEMO_MODE;
  h.state.row = baseRow();
  h.state.opposites = [];
  h.state.updates = [];
});

afterEach(() => {
  if (previousEnv.databaseUrl === undefined) delete process.env.DATABASE_URL;
  else process.env.DATABASE_URL = previousEnv.databaseUrl;
  if (previousEnv.demoMode === undefined) delete process.env.DEMO_MODE;
  else process.env.DEMO_MODE = previousEnv.demoMode;
});

describe("updateTransactionAtomic — caminho Prisma (produção)", () => {
  it("edição comum de tipo grava o UPDATE no banco e retorna o registro atualizado", async () => {
    const outcome = await updateTransactionAtomic(
      USER_ID,
      "tx-prisma-1",
      { type: "INCOME" },
      { setManualTypeOverride: true },
    );

    expect(outcome.transaction).toMatchObject({
      id: "tx-prisma-1",
      type: "INCOME",
      isReimbursable: false,
      reimbursementStatus: "NONE",
      manualTypeOverride: true,
    });
    const mainWrites = h.state.updates.filter(
      (update) => update.where?.id === "tx-prisma-1" && !update.where?.type,
    );
    expect(mainWrites).toHaveLength(1);
    expect(mainWrites[0]!.data).toMatchObject({
      type: "INCOME",
      scope: "PERSONAL",
      isReimbursable: false,
      reimbursementStatus: "NONE",
      manualTypeOverride: true,
    });
    expect(h.state.row.type).toBe("INCOME");
    expect(h.state.row.manualTypeOverride).toBe(true);
  });

  it("edição comum de descrição/categoria também persiste (sem transição de cofre)", async () => {
    const outcome = await updateTransactionAtomic(USER_ID, "tx-prisma-1", {
      description: "DESCRICAO ATUALIZADA",
      categoryId: "cat-outros",
      installmentCurrent: 2,
      installmentTotal: 6,
    });

    expect(outcome.transaction).toMatchObject({
      description: "DESCRICAO ATUALIZADA",
      categoryId: "cat-outros",
      type: "EXPENSE",
      manualTypeOverride: false,
    });
    const mainWrites = h.state.updates.filter(
      (update) => update.where?.id === "tx-prisma-1" && !update.where?.type,
    );
    expect(mainWrites).toHaveLength(1);
    expect(mainWrites[0]!.data).toMatchObject({
      description: "DESCRICAO ATUALIZADA",
      categoryId: "cat-outros",
      installmentCurrent: 2,
      installmentTotal: 6,
    });
  });

  it("desvinculação atômica de transferGroupId limpa a ponta editada e restaura a oposta na mesma transação", async () => {
    h.state.row = baseRow({
      type: "TRANSFER",
      transferGroupId: "grp-prisma-1",
      manualTypeOverride: false,
    });
    h.state.opposites = [
      baseRow({
        id: "tx-prisma-2",
        type: "TRANSFER",
        transferGroupId: "grp-prisma-1",
        scope: "PERSONAL",
      }),
    ];

    const outcome = await updateTransactionAtomic(
      USER_ID,
      "tx-prisma-1",
      { type: "INCOME" },
      { setManualTypeOverride: true, unlink: {} },
    );

    expect(outcome.unlinkedOppositeId).toBe("tx-prisma-2");
    expect(outcome.transaction).toMatchObject({
      id: "tx-prisma-1",
      type: "INCOME",
      transferGroupId: null,
      statementId: null,
      payslipId: null,
      manualTypeOverride: true,
    });

    const editedWrite = h.state.updates.find(
      (update) => update.where?.id === "tx-prisma-1" && !update.where?.type,
    );
    expect(editedWrite?.data).toMatchObject({
      type: "INCOME",
      transferGroupId: null,
      statementId: null,
      payslipId: null,
      manualTypeOverride: true,
    });

    const oppositeWrite = h.state.updates.find(
      (update) => update.where?.id === "tx-prisma-2",
    );
    expect(oppositeWrite?.data).toMatchObject({
      type: "EXPENSE",
      scope: "PERSONAL",
      isReimbursable: false,
      reimbursementStatus: "NONE",
      transferGroupId: null,
    });
  });

  it("mudar o tipo de lançamento vinculado sem opção de desvínculo é rejeitado no repositório", async () => {
    h.state.row = baseRow({
      type: "TRANSFER",
      transferGroupId: "grp-prisma-1",
    });
    await expect(
      updateTransactionAtomic(USER_ID, "tx-prisma-1", { type: "EXPENSE" }),
    ).rejects.toThrow("CONFIRM_UNLINK_REQUIRED");
    expect(h.state.updates).toHaveLength(0);
    expect(h.state.row.type).toBe("TRANSFER");
  });

  it("alterar valor de lançamento importado grava manualAmountOverride=true mesmo com false explícito", async () => {
    h.state.row = baseRow({ source: "CSV", amount: 538, manualAmountOverride: false });

    const outcome = await updateTransactionAtomic(USER_ID, "tx-prisma-1", {
      amount: 5.38,
      manualAmountOverride: false,
    });

    expect(outcome.transaction).toMatchObject({
      amount: 5.38,
      manualAmountOverride: true,
    });
    const mainWrites = h.state.updates.filter(
      (update) => update.where?.id === "tx-prisma-1" && !update.where?.type,
    );
    expect(mainWrites).toHaveLength(1);
    expect(mainWrites[0]!.data).toMatchObject({
      amount: 5.38,
      manualAmountOverride: true,
    });
    expect(h.state.row.manualAmountOverride).toBe(true);
  });

  it("parâmetro explícito marca/desmarca sem mudar o valor e lançamento MANUAL nunca recebe o indicador", async () => {
    h.state.row = baseRow({ source: "PDF", amount: 100, manualAmountOverride: false });

    const marked = await updateTransactionAtomic(USER_ID, "tx-prisma-1", {
      manualAmountOverride: true,
    });
    expect(marked.transaction?.manualAmountOverride).toBe(true);
    expect(h.state.row.manualAmountOverride).toBe(true);

    const cleared = await updateTransactionAtomic(USER_ID, "tx-prisma-1", {
      manualAmountOverride: false,
    });
    expect(cleared.transaction?.manualAmountOverride).toBe(false);
    expect(h.state.row.manualAmountOverride).toBe(false);

    h.state.updates = [];
    h.state.row = baseRow({ source: "MANUAL", amount: 100, manualAmountOverride: false });
    const manual = await updateTransactionAtomic(
      USER_ID,
      "tx-prisma-1",
      { amount: 12.5, manualAmountOverride: true },
    );
    expect(manual.transaction).toMatchObject({ amount: 12.5, manualAmountOverride: false });
    expect(h.state.row.manualAmountOverride).toBe(false);
  });
});
