import { beforeEach, describe, expect, it, vi } from "vitest";

const h = vi.hoisted(() => ({
  user: { id: "user-demo" } as { id: string } | null,
  revalidate: vi.fn(),
}));

vi.mock("@/lib/api", () => ({
  guardRequest: async () => null,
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
  apiError: (message: string, status = 400, code?: string) =>
    Response.json({ ok: false, error: message, code }, { status }),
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

import { PATCH as patchTransactionRoute, DELETE as deleteTransactionRoute } from "@/app/api/transactions/[id]/route";
import { PATCH as bulkScopeRoute } from "@/app/api/transactions/bulk-scope/route";
import { getDemoState, resetDemoState } from "@/lib/demo-store";
import {
  createTransaction,
  getRefundPocket,
  getTransactionById,
  resetFinancialData,
  setRefundPocket,
} from "@/lib/repository";
import type { Transaction } from "@/lib/types";

const ORIGIN = "http://localhost:3000";

function request(
  path: string,
  method: "PATCH" | "DELETE",
  body?: unknown,
  headers?: Record<string, string>,
) {
  return new Request(`${ORIGIN}${path}`, {
    method,
    headers: {
      ...(body !== undefined ? { "content-type": "application/json" } : {}),
      origin: ORIGIN,
      ...(headers ?? {}),
    },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
}

async function demoUserId() {
  const state = await getDemoState();
  return state.users[0]!.id;
}

async function seedProfessionalExpense(amount = 30, scope: "PROFESSIONAL" | "PERSONAL" = "PROFESSIONAL") {
  const userId = await demoUserId();
  return createTransaction(userId, {
    type: "EXPENSE",
    description: "DESPESA ATOMICA CONFIDENCIAL",
    merchant: "Fornecedor Confidencial",
    amount,
    occurredAt: new Date().toISOString(),
    scope,
    source: "MANUAL",
    paymentMethod: "PIX",
  });
}

async function markReceived(tx: Transaction) {
  const response = await patchTransactionRoute(
    request(`/api/transactions/${tx.id}`, "PATCH", { reimbursementStatus: "RECEIVED" }),
    { params: Promise.resolve({ id: tx.id }) },
  );
  expect(response.status).toBe(200);
  return response;
}

describe("RefundPocket atômico — concorrência e estorno", () => {
  beforeEach(async () => {
    resetDemoState();
    h.user = { id: "user-demo" };
    h.revalidate.mockReset();
    const state = await getDemoState();
    await resetFinancialData(state.users[0]!.id);
    await setRefundPocket(state.users[0]!.id, 0);
  });

  it("duas baixas concorrentes PENDING→RECEIVED creditam o cofre exatamente uma vez", async () => {
    const userId = await demoUserId();
    const tx = await seedProfessionalExpense(30);
    expect(tx.reimbursementStatus).toBe("PENDING");
    expect(await getRefundPocket(userId)).toBe(0);

    const [first, second] = await Promise.all([
      patchTransactionRoute(
        request(`/api/transactions/${tx.id}`, "PATCH", { reimbursementStatus: "RECEIVED" }),
        { params: Promise.resolve({ id: tx.id }) },
      ),
      patchTransactionRoute(
        request(`/api/transactions/${tx.id}`, "PATCH", { reimbursementStatus: "RECEIVED" }),
        { params: Promise.resolve({ id: tx.id }) },
      ),
    ]);

    expect(first.status).toBe(200);
    expect(second.status).toBe(200);
    expect(await getRefundPocket(userId)).toBe(30);
    const stored = await getTransactionById(userId, tx.id);
    expect(stored?.reimbursementStatus).toBe("RECEIVED");
    expect(stored?.scope).toBe("PROFESSIONAL");

    const state = await getDemoState();
    const updateLogs = state.auditLogs.filter(
      (log) =>
        log.action === "transaction.update" &&
        (log.metadata as { id?: string } | null)?.id === tx.id,
    );
    expect(updateLogs.some((log) => (log.metadata as { pocketCredited?: boolean } | null)?.pocketCredited === true)).toBe(true);
    for (const log of updateLogs) {
      const metadata = (log.metadata ?? {}) as Record<string, unknown>;
      expect(metadata).not.toHaveProperty("creditedPocketAmount");
      expect(metadata).not.toHaveProperty("reversedPocketAmount");
    }
  });

  it("duas reversões concorrentes RECEIVED→PERSONAL debitam o cofre exatamente uma vez", async () => {
    const userId = await demoUserId();
    const tx = await seedProfessionalExpense(30);
    await markReceived(tx);
    expect(await getRefundPocket(userId)).toBe(30);
    expect((await getTransactionById(userId, tx.id))?.reimbursementStatus).toBe("RECEIVED");

    const [first, second] = await Promise.all([
      patchTransactionRoute(
        request(`/api/transactions/${tx.id}`, "PATCH", {
          scope: "PERSONAL",
          confirmReversePocket: true,
        }),
        { params: Promise.resolve({ id: tx.id }) },
      ),
      patchTransactionRoute(
        request(`/api/transactions/${tx.id}`, "PATCH", {
          scope: "PERSONAL",
          confirmReversePocket: true,
        }),
        { params: Promise.resolve({ id: tx.id }) },
      ),
    ]);

    expect(first.status).toBe(200);
    expect(second.status).toBe(200);
    expect(await getRefundPocket(userId)).toBe(0);
    const stored = await getTransactionById(userId, tx.id);
    expect(stored?.scope).toBe("PERSONAL");
    expect(stored?.isReimbursable).toBe(false);
    expect(stored?.reimbursementStatus).toBe("NONE");

    const state = await getDemoState();
    const updateLogs = state.auditLogs.filter(
      (log) =>
        log.action === "transaction.update" &&
        (log.metadata as { id?: string } | null)?.id === tx.id,
    );
    expect(updateLogs.some((log) => (log.metadata as { pocketReversed?: boolean } | null)?.pocketReversed === true)).toBe(true);
    for (const log of updateLogs) {
      const metadata = (log.metadata ?? {}) as Record<string, unknown>;
      expect(metadata).not.toHaveProperty("reversedPocketAmount");
      expect(metadata).not.toHaveProperty("creditedPocketAmount");
    }
  });

  it("PATCH individual + bulk-scope concorrentes não causam double reversal", async () => {
    const userId = await demoUserId();
    const tx = await seedProfessionalExpense(40);
    await markReceived(tx);
    expect(await getRefundPocket(userId)).toBe(40);

    const [individual, bulk] = await Promise.all([
      patchTransactionRoute(
        request(`/api/transactions/${tx.id}`, "PATCH", {
          scope: "PERSONAL",
          confirmReversePocket: true,
        }),
        { params: Promise.resolve({ id: tx.id }) },
      ),
      bulkScopeRoute(
        request("/api/transactions/bulk-scope", "PATCH", {
          transactionIds: [tx.id],
          scope: "PERSONAL",
          confirmReversePocket: true,
        }),
      ),
    ]);

    expect(individual.status).toBe(200);
    expect(bulk.status).toBe(200);
    expect(await getRefundPocket(userId)).toBe(0);
    const stored = await getTransactionById(userId, tx.id);
    expect(stored?.scope).toBe("PERSONAL");
    expect(stored?.reimbursementStatus).toBe("NONE");

    const state = await getDemoState();
    const relevantLogs = state.auditLogs.filter(
      (log) => log.action === "transaction.update" || log.action === "transaction.bulk_scope",
    );
    expect(relevantLogs.length).toBeGreaterThan(0);
    for (const log of relevantLogs) {
      const metadata = (log.metadata ?? {}) as Record<string, unknown>;
      expect(metadata).not.toHaveProperty("reversedPocketAmount");
      expect(metadata).not.toHaveProperty("reversedTotal");
    }
    expect(
      relevantLogs.some((log) => {
        const metadata = (log.metadata ?? {}) as {
          pocketReversed?: boolean;
          reversedCount?: number;
        };
        return metadata.pocketReversed === true || (metadata.reversedCount ?? 0) > 0;
      }),
    ).toBe(true);
  });

  it("DELETE de despesa PROFESSIONAL RECEIVED exige confirmação, estorna atomicamente e audita", async () => {
    const userId = await demoUserId();
    const tx = await seedProfessionalExpense(30);
    await markReceived(tx);
    expect(await getRefundPocket(userId)).toBe(30);
    h.revalidate.mockClear();

    const withoutConfirm = await deleteTransactionRoute(
      request(`/api/transactions/${tx.id}`, "DELETE"),
      { params: Promise.resolve({ id: tx.id }) },
    );
    expect(withoutConfirm.status).toBe(409);
    expect(((await withoutConfirm.json()) as { code?: string }).code).toBe(
      "CONFIRM_REVERSE_POCKET_REQUIRED",
    );
    expect(await getTransactionById(userId, tx.id)).not.toBeNull();
    expect(await getRefundPocket(userId)).toBe(30);
    expect(h.revalidate).not.toHaveBeenCalled();

    const withQueryConfirm = await deleteTransactionRoute(
      request(`/api/transactions/${tx.id}?confirmReversePocket=true`, "DELETE"),
      { params: Promise.resolve({ id: tx.id }) },
    );
    expect(withQueryConfirm.status).toBe(200);
    const body = (await withQueryConfirm.json()) as {
      ok: boolean;
      reversedPocketAmount: number;
      pocketBalance: number;
    };
    expect(body.ok).toBe(true);
    expect(body.reversedPocketAmount).toBe(30);
    expect(body.pocketBalance).toBe(0);
    expect(await getTransactionById(userId, tx.id)).toBeNull();
    expect(await getRefundPocket(userId)).toBe(0);
    expect(h.revalidate).toHaveBeenCalled();

    const state = await getDemoState();
    const log = state.auditLogs.find(
      (item) =>
        item.action === "transaction.delete" &&
        (item.metadata as { id?: string } | null)?.id === tx.id,
    );
    expect(log?.metadata).toMatchObject({ id: tx.id, pocketReversed: true });
    expect(log?.metadata as Record<string, unknown>).not.toHaveProperty("reversedPocketAmount");
    expect(JSON.stringify(log?.metadata ?? {})).not.toContain("DESPESA ATOMICA CONFIDENCIAL");
    expect(JSON.stringify(log?.metadata ?? {})).not.toContain("Fornecedor Confidencial");

    // Confirmação via corpo JSON + clamp em zero (cofre 10, despesa 50).
    const second = await seedProfessionalExpense(50);
    await markReceived(second);
    await setRefundPocket(userId, 10);
    const withBodyConfirm = await deleteTransactionRoute(
      request(`/api/transactions/${second.id}`, "DELETE", { confirmReversePocket: true }),
      { params: Promise.resolve({ id: second.id }) },
    );
    expect(withBodyConfirm.status).toBe(200);
    expect(((await withBodyConfirm.json()) as { pocketBalance: number }).pocketBalance).toBe(0);
    expect(await getRefundPocket(userId)).toBe(0);

    // Corpo com campo extra é rejeitado pelo Zod.strict sem excluir.
    const third = await seedProfessionalExpense(20);
    const extraBody = await deleteTransactionRoute(
      request(`/api/transactions/${third.id}`, "DELETE", {
        confirmReversePocket: true,
        extra: "x",
      }),
      { params: Promise.resolve({ id: third.id }) },
    );
    expect(extraBody.status).toBe(422);
    expect(await getTransactionById(userId, third.id)).not.toBeNull();
  });

  it("DELETE concorrente com confirmação estorna o cofre uma única vez", async () => {
    const userId = await demoUserId();
    const tx = await seedProfessionalExpense(35);
    await markReceived(tx);
    expect(await getRefundPocket(userId)).toBe(35);

    const [first, second] = await Promise.all([
      deleteTransactionRoute(
        request(`/api/transactions/${tx.id}?confirmReversePocket=true`, "DELETE"),
        { params: Promise.resolve({ id: tx.id }) },
      ),
      deleteTransactionRoute(
        request(`/api/transactions/${tx.id}?confirmReversePocket=true`, "DELETE"),
        { params: Promise.resolve({ id: tx.id }) },
      ),
    ]);
    const statuses = [first.status, second.status].sort();
    expect(statuses).toEqual([200, 404]);
    expect(await getRefundPocket(userId)).toBe(0);
    const state = await getDemoState();
    const deleteLogs = state.auditLogs.filter(
      (log) =>
        log.action === "transaction.delete" &&
        (log.metadata as { id?: string } | null)?.id === tx.id,
    );
    expect(deleteLogs).toHaveLength(1);
    expect((deleteLogs[0]?.metadata as { pocketReversed?: boolean }).pocketReversed).toBe(true);
    expect(deleteLogs[0]?.metadata as Record<string, unknown>).not.toHaveProperty("reversedPocketAmount");
  });
});
