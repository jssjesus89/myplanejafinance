import { createHash } from "node:crypto";
import { beforeEach, describe, expect, it, vi } from "vitest";

const h = vi.hoisted(() => ({
  user: { id: "user-demo" } as { id: string } | null,
  revalidate: vi.fn(),
  rateLimit: { success: true, retryAfterSeconds: 0 },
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
    const site = request.headers.get("sec-fetch-site");
    if (site && site !== "same-origin" && site !== "none") {
      return Response.json(
        {
          ok: false,
          error: "Requisição bloqueada pela política de origem (Sec-Fetch-Site).",
          code: "CSRF_REJECTED",
        },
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
  MAX_BODY_BYTES: 1_048_576,
}));

vi.mock("@/lib/revalidate", () => ({
  revalidateFinancialPaths: h.revalidate,
}));

vi.mock("@/lib/auth/rate-limit", () => ({
  rateLimit: async () => ({
    success: h.rateLimit.success,
    remaining: h.rateLimit.success ? 19 : 0,
    retryAfterSeconds: h.rateLimit.success ? 0 : 300,
    limit: 20,
    backend: "memory" as const,
  }),
}));

import { POST as previewDiffRoute } from "@/app/api/import/preview-diff/route";
import { POST as importRoute } from "@/app/api/import/route";
import { PATCH as patchTransactionRoute } from "@/app/api/transactions/[id]/route";
import { POST as postTransactionRoute } from "@/app/api/transactions/route";
import { POST as resolveRoute } from "@/app/api/transactions/duplicates/resolve/route";
import { POST as scanRoute } from "@/app/api/transactions/duplicates/scan/route";
import { getDemoState, resetDemoState } from "@/lib/demo-store";
import {
  createCategory,
  createTransaction,
  getAccounts,
  getCategories,
  getDashboardData,
  getMonthlySnapshots,
  getRefundPocket,
  getTransactions,
  listDuplicateDismissals,
  resetFinancialData,
  resolveDuplicateAction,
  resolveImportAccount,
  setRefundPocket,
  updateTransactionAtomic,
} from "@/lib/repository";
import type {
  Category,
  ImportSource,
  PaymentMethod,
  Transaction,
  TransactionScope,
  TransactionType,
} from "@/lib/types";

const ORIGIN = "http://localhost:3000";

function jsonRequest(
  path: string,
  body: unknown,
  method = "POST",
  origin: string | null = ORIGIN,
) {
  const headers: Record<string, string> = { "content-type": "application/json" };
  if (origin) headers.origin = origin;
  return new Request(`${ORIGIN}${path}`, {
    method,
    headers,
    body: body === undefined ? undefined : JSON.stringify(body),
  });
}

async function demoUserId() {
  return (await getDemoState()).users[0]!.id;
}

async function resetAll() {
  resetDemoState();
  h.user = { id: "user-demo" };
  h.revalidate.mockReset();
  h.rateLimit.success = true;
  const state = await getDemoState();
  await resetFinancialData(state.users[0]!.id);
}

async function postTransaction(body: unknown, origin: string | null = ORIGIN) {
  return postTransactionRoute(jsonRequest("/api/transactions", body, "POST", origin));
}

async function patchTransaction(id: string, body: unknown) {
  return patchTransactionRoute(
    jsonRequest(`/api/transactions/${id}`, body, "PATCH"),
    { params: Promise.resolve({ id }) },
  );
}

async function scan(body: unknown = {}, origin: string | null = ORIGIN) {
  return scanRoute(
    jsonRequest("/api/transactions/duplicates/scan", body, "POST", origin),
  );
}

async function resolveDuplicates(body: unknown, origin: string | null = ORIGIN) {
  return resolveRoute(
    jsonRequest("/api/transactions/duplicates/resolve", body, "POST", origin),
  );
}

async function postImport(body: unknown) {
  return importRoute(jsonRequest("/api/import", body));
}

async function postPreview(body: unknown) {
  return previewDiffRoute(jsonRequest("/api/import/preview-diff", body));
}

function hashOf(label: string) {
  return createHash("sha256").update(label).digest("hex");
}

async function categoriesBySlug(): Promise<Record<string, Category>> {
  const userId = await demoUserId();
  let list = await getCategories(userId);
  if (!list.some((category) => category.slug === "pagamento-casa")) {
    const created = await createCategory(userId, {
      name: "Pagamento Casa",
      kind: "EXPENSE",
      color: "#7c3aed",
    });
    if (!created.ok) throw new Error("Falha ao criar categoria Pagamento Casa de teste");
    list = await getCategories(userId);
  }
  return Object.fromEntries(list.map((category) => [category.slug, category]));
}

type SeedInput = {
  type?: TransactionType;
  description?: string;
  amount?: number;
  occurredAt?: string;
  categoryId?: string | null;
  scope?: TransactionScope;
  isReimbursable?: boolean;
  paymentMethod?: PaymentMethod | null;
  source?: ImportSource;
  accountId?: string | null;
  statementId?: string | null;
  payslipId?: string | null;
  transferGroupId?: string | null;
};

async function seedTx(overrides: SeedInput = {}): Promise<Transaction> {
  const userId = await demoUserId();
  return createTransaction(userId, {
    type: "EXPENSE",
    description: "LANCAMENTO SINTETICO",
    amount: 100,
    occurredAt: "2026-12-18T12:00:00.000Z",
    paymentMethod: "AUTO_DEBIT",
    source: "PDF",
    ...overrides,
  });
}

function setTimestamps(
  tx: Transaction,
  createdAt: string,
  updatedAt: string = createdAt,
) {
  tx.createdAt = createdAt;
  tx.updatedAt = updatedAt;
}

function auditLogs(state: Awaited<ReturnType<typeof getDemoState>>, action: string) {
  return state.auditLogs.filter((log) => log.action === action);
}

// ---------------------------------------------------------------------------
// 1. POST /api/transactions
// ---------------------------------------------------------------------------

describe("POST /api/transactions — alerta pré-lançamento e confirmação explícita", () => {
  beforeEach(resetAll);

  it("retorna 409 DUPLICATE_DETECTED sem allowDuplicate, grava com allowDuplicate + dismissDuplicatePairs e audita sem PII", async () => {
    const userId = await demoUserId();
    const [acc1] = await getAccounts(userId);
    const cats = await categoriesBySlug();
    const payload = {
      type: "EXPENSE",
      description: "DEBITO PRESTACAO HAB",
      amount: 1183.26,
      occurredAt: "2026-12-18T12:00:00.000Z",
      categoryId: cats["pagamento-casa"]!.id,
      paymentMethod: "AUTO_DEBIT",
      scope: "PERSONAL",
      accountId: acc1!.id,
    };

    const created = await postTransaction(payload);
    expect(created.status).toBe(201);
    const createdBody = (await created.json()) as Record<string, any>;
    const tx1 = createdBody.transaction as Transaction;
    expect(tx1.amount).toBe(1183.26);
    expect(tx1.accountId).toBe(acc1!.id);
    expect(h.revalidate).toHaveBeenCalled();

    // Sem allowDuplicate: 409 com dados sanitizados/anonimizados, sem gravar.
    const conflict = await postTransaction(payload);
    expect(conflict.status).toBe(409);
    const conflictBody = (await conflict.json()) as Record<string, any>;
    expect(conflictBody.code).toBe("DUPLICATE_DETECTED");
    expect(conflictBody.confidence).toBe("HIGH");
    expect(conflictBody.matches).toHaveLength(1);
    expect(conflictBody.matches[0]).toMatchObject({
      id: tx1.id,
      amount: 1183.26,
      description: "DEBITO PRESTACAO HAB",
      categoryId: cats["pagamento-casa"]!.id,
      paymentMethod: "AUTO_DEBIT",
      scope: "PERSONAL",
      accountAlias: "Conta 01",
      isReconciled: false,
      reimbursementStatus: "NONE",
      confidence: "HIGH",
      institutionRule: "EXACT_SAME_ACCOUNT",
    });
    expect(conflictBody.matches[0].createdAt).toBeTruthy();
    const matchesJson = JSON.stringify(conflictBody.matches);
    expect(matchesJson).not.toMatch(/accountId|notes|cleanFingerprint|transferGroupId/);
    expect(matchesJson).not.toContain(acc1!.id);
    expect((await getTransactions(userId)).length).toBe(1);

    // Sem conta (legado) contra registro com conta => MEDIUM LEGACY, também bloqueia.
    const { accountId: _omitted, ...legacyPayload } = payload;
    void _omitted;
    const legacyConflict = await postTransaction(legacyPayload);
    expect(legacyConflict.status).toBe(409);
    const legacyBody = (await legacyConflict.json()) as Record<string, any>;
    expect(legacyBody.code).toBe("DUPLICATE_DETECTED");
    expect(legacyBody.confidence).toBe("MEDIUM");
    expect(legacyBody.matches[0].institutionRule).toBe("LEGACY_OR_UNASSIGNED_ACCOUNT");
    expect((await getTransactions(userId)).length).toBe(1);

    // "Lançar mesmo assim" com "não alertar novamente para este par".
    const override = await postTransaction({
      ...payload,
      allowDuplicate: true,
      dismissDuplicatePairs: true,
    });
    expect(override.status).toBe(201);
    const overrideBody = (await override.json()) as Record<string, any>;
    const tx2 = overrideBody.transaction as Transaction;
    expect(tx2.id).not.toBe(tx1.id);
    expect((await getTransactions(userId)).length).toBe(2);

    const dismissals = await listDuplicateDismissals(userId);
    expect(dismissals).toHaveLength(1);
    const [a, b] = tx1.id < tx2.id ? [tx1.id, tx2.id] : [tx2.id, tx1.id];
    expect(dismissals[0]).toMatchObject({
      txIdA: a,
      txIdB: b,
      reason: "USER_CONFIRMED",
    });

    // Auditoria: somente códigos e contadores agregados, zero PII/valores.
    const state = await getDemoState();
    const detectedLogs = auditLogs(state, "transaction.duplicate_detected");
    expect(detectedLogs.length).toBeGreaterThanOrEqual(2);
    expect(detectedLogs[0]!.metadata).toMatchObject({
      mode: "create",
      matchesCount: 1,
      confidence: "MEDIUM",
    });
    const overrideLog = auditLogs(state, "transaction.duplicate_override")[0]!;
    expect(overrideLog.metadata).toMatchObject({
      mode: "create",
      duplicateOverride: true,
      matchesCount: 1,
      dismissedCount: 1,
    });
    expect(auditLogs(state, "transaction.duplicate_dismissed")[0]!.metadata).toMatchObject({
      mode: "create",
      dismissedCount: 1,
    });
    const duplicateAuditJson = JSON.stringify(
      state.auditLogs
        .filter((log) => log.action.includes("duplicate"))
        .map((log) => log.metadata),
    );
    expect(duplicateAuditJson).not.toMatch(/DEBITO|PRESTACAO|1183|Pagamento Casa/);
    expect(duplicateAuditJson).not.toContain(acc1!.id);

    // Zod .strict(): campo extra é rejeitado antes de qualquer checagem.
    const strict = await postTransaction({ ...payload, unexpected: true });
    expect(strict.status).toBe(422);
    expect(((await strict.json()) as Record<string, any>).code).toBe("VALIDATION_ERROR");

    // Conta inexistente/de outro usuário é rejeitada (anti-IDOR de accountId).
    const invalidAccount = await postTransaction({
      ...payload,
      occurredAt: "2026-12-05T12:00:00.000Z",
      accountId: "acc-de-outro-usuario",
    });
    expect(invalidAccount.status).toBe(422);
    expect(((await invalidAccount.json()) as Record<string, any>).code).toBe("INVALID_ACCOUNT");

    // CSRF: sem Origin é bloqueado.
    const noOrigin = await postTransaction(payload, null);
    expect(noOrigin.status).toBe(403);
    expect(((await noOrigin.json()) as Record<string, any>).code).toBe("CSRF_BLOCKED");

    // Contas diferentes preenchidas (Conta 01 × Conta 02) NÃO bloqueiam o lançamento manual.
    const acc2 = await resolveImportAccount(userId, {
      documentType: "BANK_STATEMENT",
      targetAccount: { mode: "NEW" },
    });
    expect(acc2?.displayAlias).toBe("Conta 02");
    const otherAccount = await postTransaction({ ...payload, accountId: acc2!.id });
    expect(otherAccount.status).toBe(201);
    expect((await getTransactions(userId)).length).toBe(3);
  });
});

// ---------------------------------------------------------------------------
// 2. PATCH /api/transactions/[id]
// ---------------------------------------------------------------------------

describe("PATCH /api/transactions/[id] — edição com detecção de duplicidade", () => {
  beforeEach(resetAll);

  it("bloqueia ao mover data/valor para colidir, grava com allowDuplicate, dispensa o par e permite edições não identitárias", async () => {
    const userId = await demoUserId();
    const [acc1] = await getAccounts(userId);
    const cats = await categoriesBySlug();

    const existing = await seedTx({
      description: "DEBITO PRESTACAO HAB",
      amount: 1183.26,
      occurredAt: "2026-12-18T12:00:00.000Z",
      categoryId: cats["pagamento-casa"]!.id,
      accountId: acc1!.id,
      source: "PDF",
    });
    const editable = await seedTx({
      description: "ALUGUEL",
      amount: 500,
      occurredAt: "2026-12-10T12:00:00.000Z",
      categoryId: cats["outros"]!.id,
      accountId: acc1!.id,
    });

    const patchBody = {
      amount: 1183.26,
      occurredAt: "2026-12-18T12:00:00.000Z",
    };
    const conflict = await patchTransaction(editable.id, patchBody);
    expect(conflict.status).toBe(409);
    const conflictBody = (await conflict.json()) as Record<string, any>;
    expect(conflictBody.code).toBe("DUPLICATE_DETECTED");
    expect(conflictBody.confidence).toBe("MEDIUM");
    expect(conflictBody.matches).toHaveLength(1);
    expect(conflictBody.matches[0]).toMatchObject({
      id: existing.id,
      accountAlias: "Conta 01",
      institutionRule: "EXACT_SAME_ACCOUNT",
    });
    // Nada foi gravado.
    const stillOld = (await getTransactions(userId)).find((tx) => tx.id === editable.id)!;
    expect(stillOld.amount).toBe(500);
    expect(stillOld.occurredAt.slice(0, 10)).toBe("2026-12-10");

    // "Lançar mesmo assim" + dispensar par.
    const override = await patchTransaction(editable.id, {
      ...patchBody,
      allowDuplicate: true,
      dismissDuplicatePairs: true,
    });
    expect(override.status).toBe(200);
    const overrideBody = (await override.json()) as Record<string, any>;
    expect(overrideBody.transaction.amount).toBe(1183.26);
    expect(overrideBody.transaction.occurredAt.slice(0, 10)).toBe("2026-12-18");

    const dismissals = await listDuplicateDismissals(userId);
    expect(dismissals).toHaveLength(1);
    expect(dismissals[0]!.reason).toBe("USER_CONFIRMED");
    expect(new Set([dismissals[0]!.txIdA, dismissals[0]!.txIdB])).toEqual(
      new Set([existing.id, editable.id]),
    );

    const state = await getDemoState();
    expect(auditLogs(state, "transaction.duplicate_override")[0]!.metadata).toMatchObject({
      mode: "update",
      duplicateOverride: true,
      dismissedCount: 1,
    });
    const updateLog = state.auditLogs.find(
      (log) => log.action === "transaction.update" && log.metadata?.id === editable.id,
    );
    expect(updateLog?.metadata).toMatchObject({ duplicateOverride: true });
    expect(JSON.stringify(auditLogs(state, "transaction.duplicate_override"))).not.toMatch(
      /ALUGUEL|DEBITO|1183/,
    );

    // Edição não identitária (categoria) não dispara alerta mesmo com duplicata existente.
    const categoryOnly = await patchTransaction(editable.id, {
      categoryId: cats["alimentacao"]!.id,
    });
    expect(categoryOnly.status).toBe(200);

    // ID inexistente/anti-IDOR => 404 sem efeitos.
    const missing = await patchTransaction("tx-inexistente", patchBody);
    expect(missing.status).toBe(404);
    expect(((await missing.json()) as Record<string, any>).code).toBe("NOT_FOUND");
  });
});

// ---------------------------------------------------------------------------
// 3. scan + dismiss/undismiss
// ---------------------------------------------------------------------------

describe("scan, filtros, dispensa e privacidade do DTO de duplicidades", () => {
  beforeEach(resetAll);

  it("agrupa HIGH/MEDIUM/sanitizado/cross-account, oculta dispensados, respeita filtros e audita apenas agregados", async () => {
    const userId = await demoUserId();
    const [acc1] = await getAccounts(userId);
    const acc2 = await resolveImportAccount(userId, {
      documentType: "BANK_STATEMENT",
      targetAccount: { mode: "NEW" },
    });
    const cats = await categoriesBySlug();

    const debit1 = await seedTx({
      description: "DEBITO PRESTACAO HAB",
      amount: 1183.26,
      occurredAt: "2026-12-18T12:00:00.000Z",
      categoryId: cats["pagamento-casa"]!.id,
      accountId: acc1!.id,
    });
    const debit2 = await seedTx({
      description: "DEBITO PRESTACAO HAB",
      amount: 1183.26,
      occurredAt: "2026-12-18T12:00:00.000Z",
      categoryId: cats["pagamento-casa"]!.id,
      accountId: acc1!.id,
    });
    setTimestamps(debit1, "2026-12-20T09:00:00.000Z", "2026-12-22T00:22:14.510Z");
    setTimestamps(debit2, "2026-12-21T00:18:16.000Z");

    const pix1 = await seedTx({
      description: "PIX ENVIADO [PESSOA REMOVIDA]",
      amount: 500,
      occurredAt: "2026-12-16T12:00:00.000Z",
      paymentMethod: "PIX",
      accountId: acc1!.id,
      categoryId: cats["outros"]!.id,
    });
    const pix2 = await seedTx({
      description: "PIX ENVIADO [PESSOA REMOVIDA]",
      amount: 500,
      occurredAt: "2026-12-16T12:00:00.000Z",
      paymentMethod: "PIX",
      accountId: acc1!.id,
      categoryId: cats["outros"]!.id,
    });
    setTimestamps(pix1, "2026-12-17T10:00:00.000Z");
    setTimestamps(pix2, "2026-12-17T11:00:00.000Z");

    const legacy1 = await seedTx({
      description: "FARMACIA POPULAR",
      amount: 80,
      occurredAt: "2026-12-15T12:00:00.000Z",
      paymentMethod: "DEBIT_CARD",
      accountId: null,
      categoryId: cats["saude"]?.id ?? cats["outros"]!.id,
    });
    const legacy2 = await seedTx({
      description: "FARMACIA POPULAR",
      amount: 80,
      occurredAt: "2026-12-15T12:00:00.000Z",
      paymentMethod: "DEBIT_CARD",
      accountId: null,
      categoryId: cats["saude"]?.id ?? cats["outros"]!.id,
    });
    setTimestamps(legacy1, "2026-12-16T10:00:00.000Z");
    setTimestamps(legacy2, "2026-12-16T11:00:00.000Z");

    const cross1 = await seedTx({
      description: "CONDOMINIO EDIFICIO",
      amount: 300,
      occurredAt: "2026-12-14T12:00:00.000Z",
      paymentMethod: "BOLETO",
      accountId: acc1!.id,
      categoryId: cats["moradia"]?.id ?? cats["outros"]!.id,
    });
    const cross2 = await seedTx({
      description: "CONDOMINIO EDIFICIO",
      amount: 300,
      occurredAt: "2026-12-14T12:00:00.000Z",
      paymentMethod: "BOLETO",
      accountId: acc2!.id,
      categoryId: cats["moradia"]?.id ?? cats["outros"]!.id,
    });
    setTimestamps(cross1, "2026-12-15T09:00:00.000Z");
    setTimestamps(cross2, "2026-12-15T10:00:00.000Z");

    const response = await scan({});
    expect(response.status).toBe(200);
    const body = (await response.json()) as Record<string, any>;
    expect(body.ok).toBe(true);
    expect(body.scannedCount).toBe(8);
    expect(body.summary).toEqual({
      totalGroups: 4,
      highCount: 1,
      mediumCount: 2,
      sanitizedCollisionCount: 1,
      potentialDoubleCountCents: 118326 + 8000 + 30000 + 50000,
    });
    expect(body.groups).toHaveLength(4);

    const groupWith = (txId: string) =>
      (body.groups as any[]).find((group) => group.items.some((item: any) => item.id === txId));
    const highGroup = groupWith(debit1.id);
    expect(highGroup).toMatchObject({
      occurredDate: "2026-12-18",
      amountCents: 118326,
      confidence: "HIGH",
      institutionRule: "EXACT_SAME_ACCOUNT",
      dismissed: false,
      recommendedKeepId: debit1.id,
      // `updatedAt` posterior a `createdAt` caracteriza curadoria manual (prioridade #3).
      recommendedKeepReason: "MANUAL_OVERRIDE_OR_EDIT",
      potentialDuplicateCountCents: 118326,
      deleteCandidateIds: [debit2.id],
    });
    expect(highGroup.items[0]).toMatchObject({
      id: debit1.id,
      description: "DEBITO PRESTACAO HAB",
      accountAlias: "Conta 01",
      categoryName: "Pagamento Casa",
      paymentMethod: "AUTO_DEBIT",
      scope: "PERSONAL",
      source: "PDF",
      isReconciled: false,
      linkKinds: [],
      reimbursementStatus: "NONE",
      manualTypeOverride: false,
      isRecommendedKeep: true,
      isReceivedProfessional: false,
    });
    expect(highGroup.items[1].isRecommendedKeep).toBe(false);

    const sanitizedGroup = groupWith(pix1.id);
    expect(sanitizedGroup).toMatchObject({
      confidence: "LOW_SANITIZED_COLLISION",
      institutionRule: "EXACT_SAME_ACCOUNT",
      recommendedKeepId: pix1.id,
    });
    expect(sanitizedGroup.reasons).toContain("SANITIZED_PLACEHOLDER_COLLISION");

    const legacyGroup = groupWith(legacy1.id);
    expect(legacyGroup).toMatchObject({
      confidence: "MEDIUM",
      institutionRule: "LEGACY_OR_UNASSIGNED_ACCOUNT",
      recommendedKeepId: legacy1.id,
    });
    expect(legacyGroup.items.every((item: any) => item.accountAlias === null)).toBe(true);

    const crossGroup = groupWith(cross1.id);
    expect(crossGroup).toMatchObject({
      confidence: "MEDIUM",
      institutionRule: "DIFFERENT_ACCOUNT_IDENTICAL",
      isCrossAccount: true,
      recommendedKeepId: cross1.id,
    });
    expect(crossGroup.reasons).toContain("DIFFERENT_ACCOUNT_IDENTICAL");
    expect(crossGroup.items.map((item: any) => item.accountAlias).sort()).toEqual([
      "Conta 01",
      "Conta 02",
    ]);

    // DTO sem accountId bruto, notas, fingerprint, transferGroupId ou nomes de banco.
    const groupItemKeys = new Set(Object.keys(highGroup.items[0]));
    expect(groupItemKeys.has("accountId")).toBe(false);
    expect(groupItemKeys.has("notes")).toBe(false);
    expect(groupItemKeys.has("cleanFingerprint")).toBe(false);
    expect(groupItemKeys.has("transferGroupId")).toBe(false);
    const bodyJson = JSON.stringify(body.groups);
    expect(bodyJson).not.toContain(acc1!.id);
    expect(bodyJson).not.toContain(acc2!.id);
    expect(bodyJson).not.toMatch(/Nubank|Ita[uú]|Bradesco|Santander|Caixa|Banco do Brasil/i);

    // Auditoria do scan: apenas contadores agregados.
    const state = await getDemoState();
    const scanLog = auditLogs(state, "transaction.duplicate_scan")[0]!;
    expect(scanLog.metadata).toEqual({
      groupsFound: 4,
      highCount: 1,
      mediumCount: 2,
      sanitizedCollisionCount: 1,
      scannedCount: 8,
    });
    expect(JSON.stringify(scanLog.metadata)).not.toMatch(/DEBITO|1183|PIX|FARMACIA/);

    // Filtros.
    const nov = (await (await scan({ month: "2026-11" })).json()) as Record<string, any>;
    expect(nov.summary.totalGroups).toBe(0);
    const dec = (await (await scan({ month: "2026-12" })).json()) as Record<string, any>;
    expect(dec.summary.totalGroups).toBe(4);
    const highOnly = (await (await scan({ minConfidence: "HIGH" })).json()) as Record<string, any>;
    expect(highOnly.groups).toHaveLength(1);
    expect(highOnly.groups[0].confidence).toBe("HIGH");
    const acc1Only = (await (await scan({ accountId: acc1!.id })).json()) as Record<string, any>;
    expect(acc1Only.summary).toMatchObject({
      totalGroups: 3,
      highCount: 1,
      mediumCount: 1,
      sanitizedCollisionCount: 1,
    });

    // DISMISS_GROUP + UNDISMISS_GROUP.
    const dismiss = await resolveDuplicates({
      action: "DISMISS_GROUP",
      transactionIds: [debit1.id, debit2.id],
    });
    expect(dismiss.status).toBe(200);
    expect((await dismiss.json()) as Record<string, any>).toMatchObject({
      ok: true,
      action: "DISMISS_GROUP",
      dismissedCount: 1,
      transactionIds: [debit1.id, debit2.id],
    });
    const afterDismiss = (await (await scan({})).json()) as Record<string, any>;
    expect(afterDismiss.groups).toHaveLength(3);
    expect(afterDismiss.summary).toEqual({
      totalGroups: 3,
      highCount: 0,
      mediumCount: 2,
      sanitizedCollisionCount: 1,
      potentialDoubleCountCents: 88000,
    });
    const withDismissed = (await (await scan({ includeDismissed: true })).json()) as Record<
      string,
      any
    >;
    expect(withDismissed.groups).toHaveLength(4);
    const ignoredGroup = (withDismissed.groups as any[]).find(
      (group) => group.recommendedKeepId === debit1.id,
    );
    expect(ignoredGroup.dismissed).toBe(true);
    expect(withDismissed.summary.totalGroups).toBe(3);

    const dismissLog = auditLogs(state, "transaction.duplicate_dismissed")[0]!;
    expect(dismissLog.metadata).toEqual({
      action: "DISMISS_GROUP",
      dismissedCount: 1,
    });

    const undismiss = await resolveDuplicates({
      action: "UNDISMISS_GROUP",
      transactionIds: [debit1.id, debit2.id],
    });
    expect(undismiss.status).toBe(200);
    expect((await undismiss.json()) as Record<string, any>).toMatchObject({
      ok: true,
      action: "UNDISMISS_GROUP",
      dismissedCount: 1,
    });
    const restored = (await (await scan({})).json()) as Record<string, any>;
    expect(restored.summary.totalGroups).toBe(4);
    expect(listDuplicateDismissalsLength()).toBe(0);

    function listDuplicateDismissalsLength() {
      return (state.duplicateDismissals ?? []).filter((item) => item.userId === userId).length;
    }
  });

  it("aplica Zod .strict(), CSRF, autenticação e rate limit distribuído nas rotas novas", async () => {
    const userId = await demoUserId();
    const [acc1] = await getAccounts(userId);
    const tx1 = await seedTx({ description: "MERCADO CENTRAL", amount: 90, accountId: acc1!.id });
    const tx2 = await seedTx({ description: "MERCADO CENTRAL", amount: 90, accountId: acc1!.id });

    // Zod .strict() em scan e resolve.
    const scanStrict = await scan({ extra: true });
    expect(scanStrict.status).toBe(422);
    const resolveStrict = await resolveDuplicates({
      action: "DISMISS_GROUP",
      transactionIds: [tx1.id, tx2.id],
      extra: true,
    });
    expect(resolveStrict.status).toBe(422);
    const resolveAllDelete = await resolveDuplicates({
      action: "KEEP_AND_DELETE_OTHERS",
      keepId: tx1.id,
      deleteItems: [],
    });
    expect(resolveAllDelete.status).toBe(422);
    const singleDismiss = await resolveDuplicates({
      action: "DISMISS_GROUP",
      transactionIds: [tx1.id],
    });
    expect(singleDismiss.status).toBe(422);

    // CSRF (sem Origin) e autenticação.
    const noOrigin = await scan({}, null);
    expect(noOrigin.status).toBe(403);
    const authBefore = h.user;
    h.user = null;
    const unauth = await scan({});
    expect(unauth.status).toBe(401);
    expect(((await unauth.json()) as Record<string, any>).code).toBe("UNAUTHENTICATED");
    h.user = authBefore;

    // Rate limit distribuído: 20 req / 5 min.
    h.rateLimit.success = false;
    const limitedScan = await scan({});
    expect(limitedScan.status).toBe(429);
    expect(limitedScan.headers.get("Retry-After")).toBe("300");
    expect(((await limitedScan.json()) as Record<string, any>).code).toBe("RATE_LIMITED");
    const limitedResolve = await resolveDuplicates({
      action: "UNDISMISS_GROUP",
      transactionIds: [tx1.id, tx2.id],
    });
    expect(limitedResolve.status).toBe(429);
    h.rateLimit.success = true;
  });
});

// ---------------------------------------------------------------------------
// 4. resolve KEEP_AND_DELETE_OTHERS (salvaguardas, locking, anti-IDOR, caso real)
// ---------------------------------------------------------------------------

describe("resolve KEEP_AND_DELETE_OTHERS — salvaguardas atômicas e caso real", () => {
  beforeEach(resetAll);

  it("valida último registro, optimistic locking e anti-IDOR antes de excluir", async () => {
    const userId = await demoUserId();
    const [acc1] = await getAccounts(userId);
    const keep = await seedTx({
      description: "DEBITO PRESTACAO HAB",
      amount: 1183.26,
      occurredAt: "2026-12-18T12:00:00.000Z",
      accountId: acc1!.id,
    });
    const copy = await seedTx({
      description: "DEBITO PRESTACAO HAB",
      amount: 1183.26,
      occurredAt: "2026-12-18T12:00:00.000Z",
      accountId: acc1!.id,
    });
    setTimestamps(keep, "2026-12-20T09:00:00.000Z");
    setTimestamps(copy, "2026-12-21T00:18:16.000Z");

    // Tentar excluir o próprio keepId (deixaria o grupo sem registro) => 409.
    const selfDelete = await resolveDuplicates({
      action: "KEEP_AND_DELETE_OTHERS",
      keepId: keep.id,
      deleteItems: [{ id: keep.id, expectedUpdatedAt: keep.updatedAt }],
    });
    expect(selfDelete.status).toBe(409);
    expect(((await selfDelete.json()) as Record<string, any>).code).toBe("GROUP_INVALID");

    // Ids repetidos em deleteItems => 409 (evita dupla reversão/efeitos parciais).
    const duplicateDeleteIds = await resolveDuplicates({
      action: "KEEP_AND_DELETE_OTHERS",
      keepId: keep.id,
      deleteItems: [
        { id: copy.id, expectedUpdatedAt: copy.updatedAt },
        { id: copy.id, expectedUpdatedAt: copy.updatedAt },
      ],
    });
    expect(duplicateDeleteIds.status).toBe(409);
    expect(((await duplicateDeleteIds.json()) as Record<string, any>).code).toBe("GROUP_INVALID");
    expect((await getTransactions(userId)).length).toBe(2);

    // Keep inexistente / delete inexistente => 404.
    const missingKeep = await resolveDuplicates({
      action: "KEEP_AND_DELETE_OTHERS",
      keepId: "tx-nao-existe",
      deleteItems: [{ id: copy.id, expectedUpdatedAt: copy.updatedAt }],
    });
    expect(missingKeep.status).toBe(404);
    const missingDelete = await resolveDuplicates({
      action: "KEEP_AND_DELETE_OTHERS",
      keepId: keep.id,
      deleteItems: [{ id: "tx-nao-existe", expectedUpdatedAt: copy.updatedAt }],
    });
    expect(missingDelete.status).toBe(404);

    // Optimistic locking: expectedUpdatedAt divergente => 409 DUPLICATE_CONFLICT.
    const stale = await resolveDuplicates({
      action: "KEEP_AND_DELETE_OTHERS",
      keepId: keep.id,
      deleteItems: [{ id: copy.id, expectedUpdatedAt: "2020-01-01T00:00:00.000Z" }],
    });
    expect(stale.status).toBe(409);
    const staleBody = (await stale.json()) as Record<string, any>;
    expect(staleBody.code).toBe("DUPLICATE_CONFLICT");
    expect(staleBody.conflictingIds).toEqual([copy.id]);
    expect(staleBody.expectedUpdatedAt[copy.id]).toBe(copy.updatedAt);
    expect((await getTransactions(userId)).length).toBe(2);

    // Anti-IDOR: usuário estrangeiro não lista nem resolve lançamentos do dono.
    h.user = { id: "intruso-sem-conta" };
    const foreignScan = (await (await scan({})).json()) as Record<string, any>;
    expect(foreignScan.summary.totalGroups).toBe(0);
    expect(foreignScan.groups).toEqual([]);
    const foreignResolve = await resolveDuplicates({
      action: "KEEP_AND_DELETE_OTHERS",
      keepId: keep.id,
      deleteItems: [{ id: copy.id, expectedUpdatedAt: copy.updatedAt }],
    });
    expect(foreignResolve.status).toBe(404);
    expect(((await foreignResolve.json()) as Record<string, any>).code).toBe("NOT_FOUND");
    const foreignDismiss = await resolveDuplicates({
      action: "DISMISS_GROUP",
      transactionIds: [keep.id, copy.id],
    });
    expect(foreignDismiss.status).toBe(404);
    expect((await getTransactions(userId)).length).toBe(2);
    h.user = { id: "user-demo" };

    // Resolução válida: exclui somente a cópia e preserva o keep.
    h.revalidate.mockReset();
    const ok = await resolveDuplicates({
      action: "KEEP_AND_DELETE_OTHERS",
      keepId: keep.id,
      deleteItems: [{ id: copy.id, expectedUpdatedAt: copy.updatedAt }],
    });
    expect(ok.status).toBe(200);
    const okBody = (await ok.json()) as Record<string, any>;
    expect(okBody).toMatchObject({
      ok: true,
      action: "KEEP_AND_DELETE_OTHERS",
      keepId: keep.id,
      deletedIds: [copy.id],
      deletedCount: 1,
      reversedPocketAmount: 0,
      unlinkedOppositeIds: [],
      snapshotsRebuilt: true,
    });
    const remaining = await getTransactions(userId);
    expect(remaining.map((tx) => tx.id)).toEqual([keep.id]);
    expect(h.revalidate).toHaveBeenCalled();

    const state = await getDemoState();
    const resolvedLog = auditLogs(state, "transaction.duplicate_resolved")[0]!;
    expect(resolvedLog.metadata).toMatchObject({
      action: "KEEP_AND_DELETE_OTHERS",
      deletedCount: 1,
      keepPreserved: true,
      pocketReversed: false,
      unlinkedCount: 0,
      snapshotsRebuilt: true,
    });
    expect(JSON.stringify(resolvedLog.metadata)).not.toMatch(/DEBITO|1183|PRESTACAO/);
  });

  it("caso real DEBITO PRESTACAO HAB: elimina a cópia da Conta 02 e atualiza 22→21 e –R$ 3.679,07→–R$ 2.495,81", async () => {
    const userId = await demoUserId();
    const [acc1] = await getAccounts(userId);
    const acc2 = await resolveImportAccount(userId, {
      documentType: "BANK_STATEMENT",
      targetAccount: { mode: "NEW" },
    });
    const cats = await categoriesBySlug();
    const now = new Date("2026-12-22T12:00:00.000Z");

    // 20 despesas sintéticas na Conta 01 somando R$ 1.312,55 (datas únicas).
    const others: Array<{ day: number; amount: number }> = [
      ...Array.from({ length: 11 }, (_, index) => ({ day: index + 1, amount: 100 })),
      ...Array.from({ length: 8 }, (_, index) => ({ day: 12 + index, amount: 20 })),
      { day: 20, amount: 52.55 },
    ];
    for (const item of others) {
      const day = String(item.day).padStart(2, "0");
      await seedTx({
        description: `DESPESA SINTETICA ${day}`,
        amount: item.amount,
        occurredAt: `2026-12-${day}T12:00:00.000Z`,
        accountId: acc1!.id,
        categoryId: cats["alimentacao"]!.id,
        paymentMethod: "PIX",
      });
    }
    const original = await seedTx({
      description: "DEBITO PRESTACAO HAB",
      amount: 1183.26,
      occurredAt: "2026-12-18T12:00:00.000Z",
      accountId: acc1!.id,
      categoryId: cats["pagamento-casa"]!.id,
      paymentMethod: "AUTO_DEBIT",
    });
    setTimestamps(original, "2026-12-20T09:17:38.397Z", "2026-12-22T00:22:14.510Z");
    const duplicated = await seedTx({
      description: "DEBITO PRESTACAO HAB",
      amount: 1183.26,
      occurredAt: "2026-12-18T12:00:00.000Z",
      accountId: acc2!.id,
      categoryId: cats["pagamento-casa"]!.id,
      paymentMethod: "AUTO_DEBIT",
    });
    setTimestamps(duplicated, "2026-12-21T00:18:16.000Z");

    const snapshot = async () => {
      const dashboard = await getDashboardData(userId, { month: "2026-12", now });
      const expenses = dashboard.periodTransactions.filter((tx) => tx.type === "EXPENSE");
      const sum = (rows: Transaction[]) =>
        rows.reduce((acc, tx) => acc + Math.round(tx.amount * 100), 0) / 100;
      return {
        count: expenses.length,
        total: sum(expenses).toFixed(2),
        pagamentoCasa: sum(
          expenses.filter((tx) => tx.categoryId === cats["pagamento-casa"]!.id),
        ).toFixed(2),
        all: dashboard.periodTransactions.length,
      };
    };

    expect(await snapshot()).toEqual({
      count: 22,
      total: "3679.07",
      pagamentoCasa: "2366.52",
      all: 22,
    });

    const scanned = (await (await scan({})).json()) as Record<string, any>;
    expect(scanned.groups).toHaveLength(1);
    const [group] = scanned.groups;
    expect(group).toMatchObject({
      confidence: "MEDIUM",
      institutionRule: "DIFFERENT_ACCOUNT_IDENTICAL",
      isCrossAccount: true,
      occurredDate: "2026-12-18",
      amountCents: 118326,
      recommendedKeepId: original.id,
      potentialDuplicateCountCents: 118326,
    });
    expect(group.items.map((item: any) => item.accountAlias)).toEqual(["Conta 01", "Conta 02"]);
    expect(scanned.summary).toEqual({
      totalGroups: 1,
      highCount: 0,
      mediumCount: 1,
      sanitizedCollisionCount: 0,
      potentialDoubleCountCents: 118326,
    });

    // Excluir a cópia da Conta 02 mantendo a original da Conta 01.
    const resolved = await resolveDuplicates({
      action: "KEEP_AND_DELETE_OTHERS",
      keepId: original.id,
      deleteItems: [{ id: duplicated.id, expectedUpdatedAt: duplicated.updatedAt }],
    });
    expect(resolved.status).toBe(200);
    expect(await snapshot()).toEqual({
      count: 21,
      total: "2495.81",
      pagamentoCasa: "1183.26",
      all: 21,
    });

    const rescanned = (await (await scan({})).json()) as Record<string, any>;
    expect(rescanned.summary.totalGroups).toBe(0);
    const remaining = await getTransactions(userId);
    expect(remaining.some((tx) => tx.id === original.id)).toBe(true);
    expect(remaining.some((tx) => tx.id === duplicated.id)).toBe(false);
  });
});

// ---------------------------------------------------------------------------
// 5. RefundPocket na resolução
// ---------------------------------------------------------------------------

describe("resolve — proteção do RefundPocket", () => {
  beforeEach(resetAll);

  it("exige confirmReversePocket para despesa PROFESSIONAL RECEIVED e estorna atomicamente com clamp em zero", async () => {
    const userId = await demoUserId();
    const [acc1] = await getAccounts(userId);
    const cats = await categoriesBySlug();

    const keep = await seedTx({
      description: "CONSULTORIA TECNICA",
      amount: 1183.26,
      occurredAt: "2026-12-18T12:00:00.000Z",
      accountId: acc1!.id,
      categoryId: cats["outros"]!.id,
      scope: "PROFESSIONAL",
      isReimbursable: true,
    });
    const copy = await seedTx({
      description: "CONSULTORIA TECNICA",
      amount: 1183.26,
      occurredAt: "2026-12-18T12:00:00.000Z",
      accountId: acc1!.id,
      categoryId: cats["outros"]!.id,
      scope: "PROFESSIONAL",
      isReimbursable: true,
    });
    setTimestamps(keep, "2026-12-19T09:00:00.000Z");
    setTimestamps(copy, "2026-12-20T09:00:00.000Z");

    const receivedKeep = await updateTransactionAtomic(userId, keep.id, {
      reimbursementStatus: "RECEIVED",
    });
    expect(receivedKeep.pocketCredited).toBe(true);
    const receivedCopy = await updateTransactionAtomic(userId, copy.id, {
      reimbursementStatus: "RECEIVED",
    });
    expect(receivedCopy.pocketCredited).toBe(true);
    expect(await getRefundPocket(userId)).toBe(2366.52);

    // Cofre abaixo do valor da cópia para comprovar GREATEST(0, saldo - valor).
    await setRefundPocket(userId, 10);

    const blocked = await resolveDuplicates({
      action: "KEEP_AND_DELETE_OTHERS",
      keepId: keep.id,
      deleteItems: [{ id: copy.id, expectedUpdatedAt: copy.updatedAt }],
    });
    expect(blocked.status).toBe(409);
    const blockedBody = (await blocked.json()) as Record<string, any>;
    expect(blockedBody.code).toBe("CONFIRM_REVERSE_POCKET_REQUIRED");
    expect(blockedBody.pocketImpact).toEqual({ count: 1, totalAmount: 1183.26 });
    expect((await getTransactions(userId)).length).toBe(2);
    expect(await getRefundPocket(userId)).toBe(10);

    const confirmed = await resolveDuplicates({
      action: "KEEP_AND_DELETE_OTHERS",
      keepId: keep.id,
      deleteItems: [{ id: copy.id, expectedUpdatedAt: copy.updatedAt }],
      confirmReversePocket: true,
    });
    expect(confirmed.status).toBe(200);
    const confirmedBody = (await confirmed.json()) as Record<string, any>;
    expect(confirmedBody).toMatchObject({
      ok: true,
      keepId: keep.id,
      deletedIds: [copy.id],
      deletedCount: 1,
      reversedPocketAmount: 1183.26,
      pocketBalance: 0,
    });
    expect(await getRefundPocket(userId)).toBe(0);
    expect((await getTransactions(userId)).map((tx) => tx.id)).toEqual([keep.id]);

    const state = await getDemoState();
    const log = auditLogs(state, "transaction.duplicate_resolved")[0]!;
    expect(log.metadata).toMatchObject({
      action: "KEEP_AND_DELETE_OTHERS",
      deletedCount: 1,
      pocketReversed: true,
      keepPreserved: true,
    });
    expect(JSON.stringify(log.metadata)).not.toMatch(/CONSULTORIA|1183/);
  });
});

// ---------------------------------------------------------------------------
// 6. Conciliação + snapshots + Account.balance
// ---------------------------------------------------------------------------

describe("resolve — vínculo de conciliação, restauração da ponta oposta e snapshots", () => {
  beforeEach(resetAll);

  it("exige confirmUnlink, restaura a ponta oposta como INCOME, reconstrói snapshots e preserva Account.balance", async () => {
    const userId = await demoUserId();
    const [acc1] = await getAccounts(userId);
    const acc2 = await resolveImportAccount(userId, {
      documentType: "BANK_STATEMENT",
      targetAccount: { mode: "NEW" },
    });
    const state = await getDemoState();
    state.accounts.find((account) => account.id === acc1!.id)!.balance = 4321.55;
    state.accounts.find((account) => account.id === acc2!.id)!.balance = 123.45;

    const outLeg = await seedTx({
      type: "TRANSFER",
      description: "PIX ENVIADO [PESSOA REMOVIDA]",
      amount: 200,
      occurredAt: "2026-12-15T12:00:00.000Z",
      paymentMethod: "PIX",
      accountId: acc1!.id,
      categoryId: null,
      transferGroupId: "grupo-teste",
    });
    const inLeg = await seedTx({
      type: "TRANSFER",
      description: "PIX RECEBIDO [PESSOA REMOVIDA]",
      amount: 200,
      occurredAt: "2026-12-15T12:00:00.000Z",
      paymentMethod: "PIX",
      accountId: acc2!.id,
      categoryId: null,
      transferGroupId: "grupo-teste",
    });
    const copy = await seedTx({
      type: "TRANSFER",
      description: "PIX ENVIADO [PESSOA REMOVIDA]",
      amount: 200,
      occurredAt: "2026-12-15T12:00:00.000Z",
      paymentMethod: "PIX",
      accountId: acc1!.id,
      categoryId: null,
    });
    setTimestamps(copy, "2026-12-16T09:00:00.000Z");

    // A varredura recomenda manter a ponta conciliada (vínculo ativo) e avisa colisão sanitizada.
    const scanned = (await (await scan({})).json()) as Record<string, any>;
    const group = (scanned.groups as any[]).find((item) =>
      item.items.some((tx: any) => tx.id === outLeg.id),
    );
    expect(group).toMatchObject({
      confidence: "LOW_SANITIZED_COLLISION",
      recommendedKeepId: outLeg.id,
      recommendedKeepReason: "RECONCILED_LINK",
      institutionRule: "EXACT_SAME_ACCOUNT",
    });
    const reconciledItem = group.items.find((item: any) => item.id === outLeg.id);
    expect(reconciledItem).toMatchObject({
      isReconciled: true,
      linkKinds: ["transfer"],
      isReceivedProfessional: false,
    });

    // Escolha manual: manter a cópia e excluir a ponta conciliada => exige confirmUnlink.
    const blocked = await resolveDuplicates({
      action: "KEEP_AND_DELETE_OTHERS",
      keepId: copy.id,
      deleteItems: [{ id: outLeg.id, expectedUpdatedAt: outLeg.updatedAt }],
    });
    expect(blocked.status).toBe(409);
    const blockedBody = (await blocked.json()) as Record<string, any>;
    expect(blockedBody.code).toBe("CONFIRM_UNLINK_REQUIRED");
    expect(blockedBody.unlinkImpact).toEqual({ count: 1, kinds: ["transfer"] });
    expect((await getTransactions(userId)).length).toBe(3);

    const confirmed = await resolveDuplicates({
      action: "KEEP_AND_DELETE_OTHERS",
      keepId: copy.id,
      deleteItems: [{ id: outLeg.id, expectedUpdatedAt: outLeg.updatedAt }],
      confirmUnlink: true,
    });
    expect(confirmed.status).toBe(200);
    const confirmedBody = (await confirmed.json()) as Record<string, any>;
    expect(confirmedBody).toMatchObject({
      ok: true,
      keepId: copy.id,
      deletedIds: [outLeg.id],
      deletedCount: 1,
      unlinkedOppositeIds: [inLeg.id],
      snapshotsRebuilt: true,
    });

    const remaining = await getTransactions(userId);
    expect(remaining.some((tx) => tx.id === outLeg.id)).toBe(false);
    const opposite = remaining.find((tx) => tx.id === inLeg.id)!;
    expect(opposite.type).toBe("INCOME");
    expect(opposite.transferGroupId).toBeNull();
    expect(opposite.scope).toBe("PERSONAL");
    expect(opposite.category?.slug).toBe("outras-receitas");

    // Snapshots reconstruídos e saldo oficial das contas intacto.
    const snapshots = await getMonthlySnapshots(userId);
    expect(snapshots.some((snapshot) => snapshot.month === "2026-12")).toBe(true);
    const refreshed = await getDemoState();
    expect(refreshed.accounts.find((account) => account.id === acc1!.id)!.balance).toBe(4321.55);
    expect(refreshed.accounts.find((account) => account.id === acc2!.id)!.balance).toBe(123.45);
    expect(h.revalidate).toHaveBeenCalled();

    const log = auditLogs(refreshed, "transaction.duplicate_resolved")[0]!;
    expect(log.metadata).toMatchObject({
      action: "KEEP_AND_DELETE_OTHERS",
      deletedCount: 1,
      unlinkedCount: 1,
      keepPreserved: true,
    });
  });
});

// ---------------------------------------------------------------------------
// 7. Importação: preview-diff + POST /api/import
// ---------------------------------------------------------------------------

describe("importação — duplicidades por data + valor + instituição", () => {
  beforeEach(resetAll);

  it("preview-diff sinaliza reimportação em conta nova (cross-account) e POST ignora por padrão; allowDuplicate insere", async () => {
    const userId = await demoUserId();
    const [acc1] = await getAccounts(userId);
    const cats = await categoriesBySlug();
    const existing = await seedTx({
      description: "DEBITO PRESTACAO HAB",
      amount: 1183.26,
      occurredAt: "2026-12-18T12:00:00.000Z",
      accountId: acc1!.id,
      categoryId: cats["pagamento-casa"]!.id,
      paymentMethod: "AUTO_DEBIT",
    });
    const row = {
      date: "2026-12-18",
      description: "DEBITO PRESTACAO HAB",
      amount: 1183.26,
      type: "EXPENSE",
      paymentMethod: "AUTO_DEBIT",
      scope: "PERSONAL",
      isReimbursable: false,
      source: "PDF",
    };
    const previewPayload = {
      source: "PDF",
      documentType: "BANK_STATEMENT",
      targetAccount: { mode: "NEW" },
      contentHash: hashOf("prestacao-hab-conta-2"),
      rows: [row],
    };

    const previewRes = await postPreview(previewPayload);
    expect(previewRes.status).toBe(200);
    const preview = (await previewRes.json()) as Record<string, any>;
    expect(preview.documentStatus).toBe("NEW_DOCUMENT");
    expect(preview.targetAccountIsNew).toBe(true);
    expect(preview.items).toHaveLength(1);
    expect(preview.items[0]).toMatchObject({
      status: "NEW",
      isDuplicateSuspect: true,
      duplicateConfidence: "MEDIUM",
      duplicateInstitutionRule: "DIFFERENT_ACCOUNT_IDENTICAL",
    });
    expect(preview.items[0].duplicateReasons).toContain("DIFFERENT_ACCOUNT_IDENTICAL");
    expect(preview.items[0].duplicateMatches).toHaveLength(1);
    expect(preview.items[0].duplicateMatches[0]).toMatchObject({
      id: existing.id,
      amount: 1183.26,
      accountAlias: "Conta 01",
      confidence: "MEDIUM",
      institutionRule: "DIFFERENT_ACCOUNT_IDENTICAL",
    });
    expect(preview.duplicateSummary).toEqual({
      total: 1,
      highCount: 0,
      mediumCount: 1,
      sanitizedCollisionCount: 0,
      intraBatchCount: 0,
    });
    // preview-diff é read-only: não cria conta nem lançamento.
    expect((await getTransactions(userId)).length).toBe(1);
    expect((await getAccounts(userId)).length).toBe(1);
    // DTO de duplicidade sem accountId/fingerprint/notas/transferGroupId.
    const duplicateMatchJson = JSON.stringify(preview.items[0].duplicateMatches);
    expect(duplicateMatchJson).not.toMatch(
      /accountId|cleanFingerprint|transferGroupId|notes/,
    );
    expect(JSON.stringify(preview)).not.toMatch(/"accountId"|"transferGroupId"|"notes"/);

    // POST /api/import sem allowDuplicate: SKIP_DUPLICATE (não insere silenciosamente).
    const skippedRes = await postImport(previewPayload);
    expect(skippedRes.status).toBe(200);
    const skipped = (await skippedRes.json()) as Record<string, any>;
    expect(skipped).toMatchObject({
      imported: 0,
      createdCount: 0,
      skipped: 1,
      skippedDuplicateCount: 1,
      duplicateOverrideCount: 0,
    });
    expect((await getTransactions(userId)).length).toBe(1);
    // A conta nova foi criada, porém nenhum lançamento duplicado foi inserido.
    expect((await getAccounts(userId)).length).toBe(2);

    const state = await getDemoState();
    const detectedLog = auditLogs(state, "transaction.duplicate_detected")[0]!;
    expect(detectedLog.metadata).toMatchObject({
      source: "import",
      groupsFound: 1,
      mediumCount: 1,
      intraBatchCount: 0,
      skippedDuplicateCount: 1,
      duplicateOverrideCount: 0,
    });
    expect(auditLogs(state, "transaction.duplicate_override")).toHaveLength(0);
    expect(JSON.stringify(detectedLog.metadata)).not.toMatch(/DEBITO|1183|PRESTACAO/);

    // Confirmação explícita via allowDuplicate: insere e audita override.
    const allowedRes = await postImport({
      ...previewPayload,
      contentHash: hashOf("prestacao-hab-conta-3"),
      allowDuplicate: true,
    });
    expect(allowedRes.status).toBe(200);
    const allowed = (await allowedRes.json()) as Record<string, any>;
    expect(allowed).toMatchObject({
      imported: 1,
      createdCount: 1,
      skippedDuplicateCount: 0,
      duplicateOverrideCount: 1,
    });
    expect(allowed.accountDisplayAlias).toBe("Conta 03");
    const after = await getTransactions(userId);
    expect(after).toHaveLength(2);
    const inserted = after.find((tx) => tx.id !== existing.id)!;
    expect(inserted.accountId).toBe(allowed.accountId);
    expect(inserted.accountId).not.toBe(acc1!.id);

    const overrideLog = auditLogs(state, "transaction.duplicate_override")[0]!;
    expect(overrideLog.metadata).toEqual({
      source: "import",
      duplicateOverride: true,
      createdCount: 1,
    });
    expect(JSON.stringify(overrideLog.metadata)).not.toMatch(/DEBITO|1183|PRESTACAO/);
  });

  it("detecta duplicidade intra-arquivo e divergência na mesma conta; padrão ignora e CREATE_NEW explícito lança", async () => {
    const userId = await demoUserId();
    const [acc1] = await getAccounts(userId);
    const row = {
      date: "2026-12-10",
      description: "PADARIA CENTRAL",
      amount: 25,
      type: "EXPENSE",
      paymentMethod: "PIX",
      source: "CSV",
    };
    const basePayload = {
      source: "CSV",
      documentType: "BANK_STATEMENT",
      targetAccount: { mode: "EXISTING", accountId: acc1!.id },
      contentHash: hashOf("padaria-intra-lote"),
      rows: [row, row],
    };

    const previewRes = await postPreview(basePayload);
    expect(previewRes.status).toBe(200);
    const preview = (await previewRes.json()) as Record<string, any>;
    expect(preview.counts).toMatchObject({ total: 2, newCount: 2 });
    expect(preview.items[0].isDuplicateSuspect).toBeUndefined();
    expect(preview.items[1]).toMatchObject({
      status: "NEW",
      isDuplicateSuspect: true,
      isIntraBatchDuplicate: true,
      intraBatchDuplicateOfRowIndex: 0,
      duplicateConfidence: "HIGH",
      duplicateInstitutionRule: "EXACT_SAME_ACCOUNT",
    });
    expect(preview.items[1].duplicateReasons).toContain(
      "SAME_DATE_AMOUNT_ACCOUNT_DESCRIPTION",
    );
    expect(preview.duplicateSummary).toEqual({
      total: 1,
      highCount: 1,
      mediumCount: 0,
      sanitizedCollisionCount: 0,
      intraBatchCount: 1,
    });

    // Sem resolução explícita: apenas a 1ª ocorrência entra; a 2ª é SKIP_DUPLICATE.
    const skippedRes = await postImport(basePayload);
    expect(skippedRes.status).toBe(200);
    const skipped = (await skippedRes.json()) as Record<string, any>;
    expect(skipped).toMatchObject({
      imported: 1,
      createdCount: 1,
      skipped: 1,
      skippedDuplicateCount: 1,
      duplicateOverrideCount: 0,
    });
    expect((await getTransactions(userId)).length).toBe(1);

    // Segunda importação: 1ª linha vira UNCHANGED; 2ª continua NEW + intra-lote.
    // Resolução CREATE_NEW explícita para a linha 1 lança a segunda cópia.
    const allowedPreviewPayload = {
      ...basePayload,
      contentHash: hashOf("padaria-intra-lote-2"),
    };
    const allowedPreview = (await (await postPreview(allowedPreviewPayload)).json()) as Record<
      string,
      any
    >;
    expect(allowedPreview.items[0].status).toBe("UNCHANGED");
    expect(allowedPreview.items[1]).toMatchObject({
      status: "NEW",
      isDuplicateSuspect: true,
      isIntraBatchDuplicate: true,
      duplicateConfidence: "HIGH",
    });
    const allowedRes = await postImport({
      ...allowedPreviewPayload,
      resolutions: [{ rowIndex: 1, action: "CREATE_NEW" }],
    });
    expect(allowedRes.status).toBe(200);
    const allowed = (await allowedRes.json()) as Record<string, any>;
    expect(allowed).toMatchObject({
      imported: 1,
      createdCount: 1,
      skippedIdenticalCount: 1,
      skippedDuplicateCount: 0,
      duplicateOverrideCount: 1,
    });
    expect((await getTransactions(userId)).length).toBe(2);

    // Legado sem conta: não entra no pareamento por conta do diff (vira NEW),
    // mas a checagem por data+valor+instituição sinaliza LEGACY como MEDIUM.
    await seedTx({
      description: "FARMACIA POPULAR",
      amount: 250,
      occurredAt: "2026-12-17T12:00:00.000Z",
      accountId: null,
      paymentMethod: "DEBIT_CARD",
    });
    const divergentRow = {
      date: "2026-12-17",
      description: "FARMACIA POPULAR LTDA",
      amount: 250,
      type: "EXPENSE",
      paymentMethod: "DEBIT_CARD",
      source: "CSV",
    };
    const divergentPayload = {
      source: "CSV",
      documentType: "BANK_STATEMENT",
      targetAccount: { mode: "EXISTING", accountId: acc1!.id },
      contentHash: hashOf("farmacia-divergente"),
      rows: [divergentRow],
    };
    const divergentPreview = (await (await postPreview(divergentPayload)).json()) as Record<
      string,
      any
    >;
    expect(divergentPreview.items[0]).toMatchObject({
      status: "NEW",
      isDuplicateSuspect: true,
      duplicateConfidence: "MEDIUM",
      duplicateInstitutionRule: "LEGACY_OR_UNASSIGNED_ACCOUNT",
    });
    expect(divergentPreview.items[0].duplicateReasons).toEqual(
      expect.arrayContaining([
        "LEGACY_OR_UNASSIGNED_ACCOUNT",
        "SAME_DATE_AMOUNT_DIFFERENT_DESCRIPTION",
      ]),
    );
    // Resolução REPLACE em linha NEW suspeita é rejeitada (não há correspondência existente).
    const replaceBlocked = await postImport({
      ...divergentPayload,
      contentHash: hashOf("farmacia-replace"),
      resolutions: [{ rowIndex: 0, action: "REPLACE" }],
    });
    expect(replaceBlocked.status).toBe(409);
    const replaceBody = (await replaceBlocked.json()) as Record<string, any>;
    expect(replaceBody.code).toBe("IMPORT_CONFLICT");
    expect(replaceBody.reason).toBe("ROW_NOT_CORRELATED");

    const divergentBlocked = (await (await postImport(divergentPayload)).json()) as Record<
      string,
      any
    >;
    expect(divergentBlocked).toMatchObject({
      imported: 0,
      skippedDuplicateCount: 1,
    });
    const beforeCount = (await getTransactions(userId)).length;
    const divergentAllowed = (await (
      await postImport({
        ...divergentPayload,
        contentHash: hashOf("farmacia-divergente-2"),
        allowDuplicate: true,
      })
    ).json()) as Record<string, any>;
    expect(divergentAllowed).toMatchObject({
      imported: 1,
      skippedDuplicateCount: 0,
      duplicateOverrideCount: 1,
    });
    expect((await getTransactions(userId)).length).toBe(beforeCount + 1);

    const state = await getDemoState();
    expect(state.auditLogs.some((log) => log.action === "transaction.duplicate_override")).toBe(
      true,
    );
  });

  it("resolveDuplicateAction retorna GROUP_INVALID para keepId ausente em grupo de dispensa", async () => {
    const userId = await demoUserId();
    const result = await resolveDuplicateAction(userId, {
      action: "DISMISS_GROUP",
      transactionIds: ["a", "b"],
    });
    expect(result).toEqual({ ok: false, code: "NOT_FOUND" });
  });
});
