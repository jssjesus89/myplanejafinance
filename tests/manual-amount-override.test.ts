import { beforeEach, describe, expect, it, vi } from "vitest";

const h = vi.hoisted(() => ({
  user: { id: "user-demo" } as { id: string } | null,
  revalidate: vi.fn(),
}));

vi.mock("@/lib/api", () => ({
  guardRequest: async (request: Request) => {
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
    result: { retryAfterSeconds: number },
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

import { PATCH as patchTransactionRoute } from "@/app/api/transactions/[id]/route";
import { getDemoState, resetDemoState } from "@/lib/demo-store";
import { rebuildMonthlySnapshots } from "@/lib/monthly-snapshots";
import {
  buildImportDiffPreview,
  createTransaction,
  getAccounts,
  getMonthlySnapshots,
  getTransactionById,
  mergeDuplicateCandidateWithPatch,
  replaceImportedTransaction,
  resetFinancialData,
} from "@/lib/repository";
import type { ImportSource, Transaction } from "@/lib/types";

const ORIGIN = "http://localhost:3000";

async function demoUserId() {
  return (await getDemoState()).users[0]!.id;
}

async function resetAll() {
  resetDemoState();
  h.user = { id: "user-demo" };
  h.revalidate.mockReset();
  const state = await getDemoState();
  await resetFinancialData(state.users[0]!.id);
}

async function seedTx(
  overrides: Partial<{
    description: string;
    amount: number;
    occurredAt: string;
    source: ImportSource;
    accountId: string | null;
  }> = {},
): Promise<Transaction> {
  const userId = await demoUserId();
  return createTransaction(userId, {
    type: "EXPENSE",
    description: "LANCAMENTO IMPORTADO SINTETICO",
    amount: 538,
    occurredAt: "2026-08-28T12:00:00.000Z",
    paymentMethod: "PIX",
    source: "CSV",
    ...overrides,
  });
}

async function patchTx(id: string, body: unknown) {
  return patchTransactionRoute(
    new Request(`${ORIGIN}/api/transactions/${id}`, {
      method: "PATCH",
      headers: { "content-type": "application/json", origin: ORIGIN },
      body: JSON.stringify(body),
    }),
    { params: Promise.resolve({ id }) },
  );
}

async function patchOk(id: string, body: unknown) {
  const response = await patchTx(id, body);
  expect(response.status).toBe(200);
  return (await response.json()) as Record<string, any>;
}

function latestUpdateAudit(state: Awaited<ReturnType<typeof getDemoState>>) {
  return state.auditLogs.find((log) => log.action === "transaction.update");
}

describe("correção manual de valor — parâmetro, indicador e proteções", () => {
  beforeEach(resetAll);

  it("alterar o valor de lançamento importado marca manualAmountOverride automaticamente e não pode ser suprimido por false", async () => {
    const userId = await demoUserId();
    const tx = await seedTx();
    const before = (await getTransactionById(userId, tx.id))!;

    const changed = await patchOk(tx.id, {
      amount: 5.38,
      manualAmountOverride: false,
    });
    expect(changed).toMatchObject({
      ok: true,
      amountChanged: true,
      manualAmountOverride: true,
      transaction: {
        id: tx.id,
        amount: 5.38,
        manualAmountOverride: true,
        source: "CSV",
      },
    });

    const current = (await getTransactionById(userId, tx.id))!;
    expect(current).toMatchObject({ amount: 5.38, manualAmountOverride: true });
    // cleanFingerprint é recalculado com o valor corrigido.
    expect(current.cleanFingerprint).not.toBe(before.cleanFingerprint);

    // Auditoria: apenas flags/contadores, sem descrição nem valores individuais.
    const state = await getDemoState();
    const audit = latestUpdateAudit(state)!;
    expect(audit.metadata).toMatchObject({
      id: tx.id,
      amountChanged: true,
      manualAmountOverride: true,
    });
    const auditJson = JSON.stringify(audit.metadata);
    expect(auditJson).not.toMatch(/LANCAMENTO IMPORTADO|SINTETICO|538|5\.38/);
  });

  it("parâmetro explícito marca/desmarca sem alterar o valor; outras edições preservam o indicador", async () => {
    const userId = await demoUserId();
    const tx = await seedTx();

    // Marca explícita sem mudar o valor.
    const marked = await patchOk(tx.id, { manualAmountOverride: true });
    expect(marked).toMatchObject({
      amountChanged: false,
      manualAmountOverride: true,
      transaction: { amount: 538, manualAmountOverride: true },
    });

    // Edição comum (descrição) preserva o indicador.
    const descriptionOnly = await patchOk(tx.id, { description: "DESCRICAO AJUSTADA" });
    expect(descriptionOnly).toMatchObject({
      amountChanged: false,
      manualAmountOverride: true,
      transaction: { amount: 538, manualAmountOverride: true },
    });

    // Limpeza explícita só é aceita quando o valor não mudou.
    const cleared = await patchOk(tx.id, { manualAmountOverride: false });
    expect(cleared).toMatchObject({
      amountChanged: false,
      manualAmountOverride: false,
      transaction: { amount: 538, manualAmountOverride: false },
    });

    // Novo valor (mesmo centavos após formatação) não marca.
    const sameValue = await patchOk(tx.id, { amount: 538.0 });
    expect(sameValue).toMatchObject({ amountChanged: false, manualAmountOverride: false });

    // Alterar valor importado com false explícito volta a marcar.
    const changed = await patchOk(tx.id, { amount: 123.45, manualAmountOverride: false });
    expect(changed).toMatchObject({
      amountChanged: true,
      manualAmountOverride: true,
      transaction: { amount: 123.45, manualAmountOverride: true },
    });
    const current = (await getTransactionById(userId, tx.id))!;
    expect(current.manualAmountOverride).toBe(true);
  });

  it("lançamento de origem MANUAL nunca recebe o indicador de valor importado ajustado", async () => {
    const userId = await demoUserId();
    const manual = await seedTx({ source: "MANUAL", description: "GASTO MANUAL SINTETICO" });

    const changed = await patchOk(manual.id, { amount: 12.5, manualAmountOverride: true });
    expect(changed).toMatchObject({
      amountChanged: true,
      manualAmountOverride: false,
      transaction: { amount: 12.5, manualAmountOverride: false, source: "MANUAL" },
    });

    const explicit = await patchOk(manual.id, { manualAmountOverride: true });
    expect(explicit.transaction.manualAmountOverride).toBe(false);
    expect((await getTransactionById(userId, manual.id))!.manualAmountOverride).toBe(false);
  });

  it("reconstrói snapshots mensais ao corrigir valor/data de lançamento importado", async () => {
    const userId = await demoUserId();
    const tx = await seedTx({ amount: 538, occurredAt: "2026-08-28T12:00:00.000Z" });
    await rebuildMonthlySnapshots(userId);
    const before = (await getMonthlySnapshots(userId, 120)).find((s) => s.month === "2026-08")!;
    expect(before.expenses).toBe(538);
    expect(before.freeCashFlow).toBe(-538);

    const fixed = await patchOk(tx.id, { amount: 5.38 });
    expect(fixed.transaction).toMatchObject({ amount: 5.38, manualAmountOverride: true });

    const after = (await getMonthlySnapshots(userId, 120)).find((s) => s.month === "2026-08")!;
    expect(after.expenses).toBe(5.38);
    expect(after.freeCashFlow).toBe(-5.38);

    // Mover para outro mês também reconstrói os snapshots (mês antigo zera e novo recebe).
    await patchOk(tx.id, { occurredAt: "2026-09-10" });
    const oldMonth = (await getMonthlySnapshots(userId, 120)).find((s) => s.month === "2026-08")!;
    const newMonth = (await getMonthlySnapshots(userId, 120)).find((s) => s.month === "2026-09")!;
    expect(oldMonth.expenses).toBe(0);
    expect(newMonth.expenses).toBe(5.38);
  });

  it("Zod .strict() rejeita manualAmountOverride de tipo inválido sem efeitos", async () => {
    const userId = await demoUserId();
    const tx = await seedTx();
    const invalid = await patchTx(tx.id, { manualAmountOverride: "sim" });
    expect(invalid.status).toBe(422);
    expect(((await invalid.json()) as Record<string, any>).code).toBe("VALIDATION_ERROR");
    const current = (await getTransactionById(userId, tx.id))!;
    expect(current.manualAmountOverride).toBe(false);
    expect(current.amount).toBe(538);
  });
});

describe("diff de importação — preserva indicador de valor ajustado manualmente", () => {
  beforeEach(resetAll);

  it("preview sinaliza preservesManualAmount; substituição mantém o indicador se o valor não muda e limpa se o documento muda o valor", async () => {
    const userId = await demoUserId();
    const account = (await getAccounts(userId))[0]!;
    const tx = await seedTx({ amount: 538, accountId: account.id });

    const fixed = await patchOk(tx.id, { amount: 5.38 });
    expect(fixed.transaction).toMatchObject({ amount: 5.38, manualAmountOverride: true });

    const previewSameAmount = await buildImportDiffPreview(userId, {
      documentType: "BANK_STATEMENT",
      rows: [
        {
          date: "2026-08-28",
          description: "LANCAMENTO IMPORTADO SINTETICO",
          amount: 5.38,
          type: "EXPENSE",
          paymentMethod: "PIX",
        },
      ],
      targetAccountId: account.id,
    });
    expect(previewSameAmount.items[0]).toMatchObject({
      status: "UNCHANGED",
      existingTransactionId: tx.id,
      preservesManualAmount: true,
    });

    // Documento com descrição divergente, mas mesmo valor: substituição preserva o indicador.
    const previewDescription = await buildImportDiffPreview(userId, {
      documentType: "BANK_STATEMENT",
      rows: [
        {
          date: "2026-08-28",
          description: "LANCAMENTO IMPORTADO SINTETICO AJUSTADO",
          amount: 5.38,
          type: "EXPENSE",
          paymentMethod: "PIX",
        },
      ],
      targetAccountId: account.id,
    });
    const descriptionItem = previewDescription.items[0]!;
    expect(descriptionItem).toMatchObject({
      status: "DIFF_FOUND",
      diffFields: ["description"],
      preservesManualAmount: true,
    });
    const sameAmountReplace = await replaceImportedTransaction(userId, {
      transactionId: tx.id,
      expectedUpdatedAt: (await getTransactionById(userId, tx.id))!.updatedAt,
      occurredAt: descriptionItem.after.occurredAt,
      amount: descriptionItem.after.amount,
      description: descriptionItem.after.description,
      type: "EXPENSE",
      installmentCurrent: null,
      installmentTotal: null,
      paymentMethod: "PIX",
      cleanFingerprint: descriptionItem.after.cleanFingerprint,
    });
    expect(sameAmountReplace.ok).toBe(true);
    if (!sameAmountReplace.ok) return;
    expect(sameAmountReplace.transaction).toMatchObject({
      amount: 5.38,
      manualAmountOverride: true,
    });

    // Documento com valor diferente: substituição assume o valor do documento e limpa o indicador.
    const previewDocValue = await buildImportDiffPreview(userId, {
      documentType: "BANK_STATEMENT",
      rows: [
        {
          date: "2026-08-28",
          description: "LANCAMENTO IMPORTADO SINTETICO AJUSTADO",
          amount: 7.77,
          type: "EXPENSE",
          paymentMethod: "PIX",
        },
      ],
      targetAccountId: account.id,
    });
    const docValueItem = previewDocValue.items[0]!;
    expect(docValueItem).toMatchObject({
      status: "DIFF_FOUND",
      diffFields: ["amount"],
      preservesManualAmount: true,
    });
    const docValueReplace = await replaceImportedTransaction(userId, {
      transactionId: tx.id,
      expectedUpdatedAt: (await getTransactionById(userId, tx.id))!.updatedAt,
      occurredAt: docValueItem.after.occurredAt,
      amount: docValueItem.after.amount,
      description: docValueItem.after.description,
      type: "EXPENSE",
      installmentCurrent: null,
      installmentTotal: null,
      paymentMethod: "PIX",
      cleanFingerprint: docValueItem.after.cleanFingerprint,
    });
    expect(docValueReplace.ok).toBe(true);
    if (!docValueReplace.ok) return;
    expect(docValueReplace.transaction).toMatchObject({
      amount: 7.77,
      manualAmountOverride: false,
    });
  });
});

describe("duplicidades — prioridade e candidato com valor ajustado manualmente", () => {
  beforeEach(resetAll);

  it("mergeDuplicateCandidateWithPatch marca valor ajustado em importado, mas não em MANUAL", async () => {
    const imported = await seedTx({ amount: 100 });
    const merged = mergeDuplicateCandidateWithPatch(imported, { amount: 5.38 });
    expect(merged).toMatchObject({ amount: 5.38, manualAmountOverride: true });
    expect(mergeDuplicateCandidateWithPatch(imported, { amount: 100 })).toMatchObject({
      manualAmountOverride: false,
    });

    const manual = await seedTx({ amount: 100, source: "MANUAL" });
    expect(mergeDuplicateCandidateWithPatch(manual, { amount: 5.38 })).toMatchObject({
      amount: 5.38,
      manualAmountOverride: false,
    });
    expect(mergeDuplicateCandidateWithPatch(manual, { manualAmountOverride: true })).toMatchObject({
      manualAmountOverride: false,
      manuallyEdited: false,
    });
  });
});
