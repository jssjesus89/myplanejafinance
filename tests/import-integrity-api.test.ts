import { beforeEach, describe, expect, it, vi } from "vitest";

const h = vi.hoisted(() => ({
  user: { id: "user-demo" } as { id: string } | null,
  revalidate: vi.fn(),
}));

vi.mock("@/lib/api", () => ({
  guardRequest: async (request: Request) => {
    if (!request.headers.get("origin")) {
      return Response.json(
        { ok: false, error: "Origem bloqueada.", code: "CSRF_BLOCKED" },
        { status: 403 },
      );
    }
    return null;
  },
  requireApiUser: async () => {
    if (!h.user) {
      return {
        response: Response.json({ ok: false, error: "Não autenticado." }, { status: 401 }),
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
  ) => Response.json({ ok: false, error: message, code, ...(extra ?? {}) }, { status }),
  readJsonLimited: async (request: Request) => {
    try {
      return { ok: true as const, data: JSON.parse(await request.text()) };
    } catch {
      return { ok: false as const, status: 400 as const, code: "INVALID_BODY", message: "Inválido." };
    }
  },
  rateLimitError: (result: { retryAfterSeconds: number }, message: string, code = "RATE_LIMITED") =>
    Response.json(
      { ok: false, error: message, code },
      { status: 429, headers: { "Retry-After": String(Math.max(1, result.retryAfterSeconds)) } },
    ),
  clientIpHash: () => "test-ip-hash",
}));

vi.mock("@/lib/revalidate", () => ({ revalidateFinancialPaths: h.revalidate }));

vi.mock("@/lib/auth/rate-limit", () => ({
  rateLimit: async () => ({
    success: true,
    remaining: 10,
    retryAfterSeconds: 0,
    limit: 10,
    backend: "memory" as const,
  }),
}));

vi.mock("@/lib/i18n/server", () => ({ getServerLocale: async () => "pt-BR" }));

import { POST as importRoute } from "@/app/api/import/route";
import { POST as previewDiffRoute } from "@/app/api/import/preview-diff/route";
import { cleanFingerprintFor } from "@/lib/import/diff";
import { getDemoState, resetDemoState } from "@/lib/demo-store";
import { getTransactions, resetFinancialData } from "@/lib/repository";

const ORIGIN = "http://localhost:3000";

function jsonRequest(path: string, body: unknown) {
  return new Request(`${ORIGIN}${path}`, {
    method: "POST",
    headers: { "content-type": "application/json", origin: ORIGIN },
    body: JSON.stringify(body),
  });
}

async function resetAll() {
  resetDemoState();
  h.user = { id: "user-demo" };
  h.revalidate.mockReset();
  const state = await getDemoState();
  await resetFinancialData(state.users[0]!.id);
}

const creditCardBody = {
  source: "PDF" as const,
  documentType: "CREDIT_CARD" as const,
  metadata: {
    creditCard: {
      invoiceTotal: 161.24,
      declaredInvoiceTotal: 161.24,
      chargesAmount: 0,
      totalPurchasesAmount: 145.91,
    },
  },
  rows: [
    {
      date: "2026-09-07",
      description: "PADARIA CENTRAL",
      amount: 145.91,
      type: "EXPENSE" as const,
      manualAmountOverride: true,
      categorySlug: "alimentacao",
      scope: "PERSONAL" as const,
      paymentMethod: "CREDIT_CARD" as const,
      reconciliationKind: null,
      source: "PDF" as const,
    },
    {
      date: "2026-09-02",
      description: "PAGAMENTO FATURA CARTAO",
      amount: 15.33,
      type: "INCOME" as const,
      manualTypeOverride: true,
      categorySlug: "outras-receitas",
      scope: "PERSONAL" as const,
      paymentMethod: "CREDIT_CARD" as const,
      reconciliationKind: null,
      source: "PDF" as const,
    },
  ],
};

describe("API /api/import e /api/import/preview-diff — overrides manuais", () => {
  beforeEach(resetAll);

  it("preview-diff aceita flags e usa o valor editado no cleanFingerprint", async () => {
    const response = await previewDiffRoute(
      jsonRequest("/api/import/preview-diff", creditCardBody),
    );
    expect(response.status).toBe(200);
    const body = (await response.json()) as {
      ok: boolean;
      items: Array<{ after: { amount: number; cleanFingerprint: string } }>;
    };
    expect(body.ok).toBe(true);
    expect(body.items[0]!.after.amount).toBe(145.91);
    expect(body.items[0]!.after.cleanFingerprint).toBe(
      cleanFingerprintFor("2026-09-07", 145.91, "PADARIA CENTRAL"),
    );
  });

  it("POST /api/import (modo demo) persiste manualAmountOverride/manualTypeOverride sem sobrescrever", async () => {
    const response = await importRoute(jsonRequest("/api/import", creditCardBody));
    expect(response.status).toBe(200);
    const body = (await response.json()) as {
      ok: boolean;
      imported: number;
      createdCount: number;
    };
    expect(body).toMatchObject({ ok: true, imported: 2, createdCount: 2 });

    const userId = (await getDemoState()).users[0]!.id;
    const transactions = await getTransactions(userId, { limit: 50 });
    const bread = transactions.find((tx) => tx.description === "PADARIA CENTRAL")!;
    expect(bread).toMatchObject({
      amount: 145.91,
      type: "EXPENSE",
      source: "PDF",
      manualAmountOverride: true,
      manualTypeOverride: false,
    });
    const payment = transactions.find((tx) => tx.description === "PAGAMENTO FATURA CARTAO")!;
    expect(payment).toMatchObject({
      amount: 15.33,
      type: "INCOME",
      source: "PDF",
      manualAmountOverride: false,
      manualTypeOverride: true,
    });

    const state = await getDemoState();
    const audit = state.auditLogs.find((log) => log.action === "import.confirmed")!;
    expect(audit.metadata).toMatchObject({
      manualAmountOverrideCount: 1,
      manualTypeOverrideCount: 1,
      reconciliationMismatchIgnored: true,
    });
    expect(JSON.stringify(audit.metadata)).not.toMatch(
      /PADARIA|PAGAMENTO|145\.91|15\.33|2026-09-07/,
    );
  });

  it("rejeita campos extras, flags não booleanas e valores fora do contrato com 422", async () => {
    const withExtra = await importRoute(
      jsonRequest("/api/import", {
        ...creditCardBody,
        rows: [{ ...creditCardBody.rows[0], originalRawLine: "texto bruto do PDF" }],
      }),
    );
    expect(withExtra.status).toBe(422);

    const badFlag = await importRoute(
      jsonRequest("/api/import", {
        ...creditCardBody,
        rows: [{ ...creditCardBody.rows[0], manualAmountOverride: "true" }],
      }),
    );
    expect(badFlag.status).toBe(422);

    const badType = await importRoute(
      jsonRequest("/api/import", {
        ...creditCardBody,
        rows: [{ ...creditCardBody.rows[0], manualTypeOverride: true, type: "PIX" }],
      }),
    );
    expect(badType.status).toBe(422);

    const badAmount = await importRoute(
      jsonRequest("/api/import", {
        ...creditCardBody,
        rows: [{ ...creditCardBody.rows[0], amount: 10.005 }],
      }),
    );
    expect(badAmount.status).toBe(422);
  });
});
