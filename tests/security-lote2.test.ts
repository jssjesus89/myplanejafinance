import { beforeEach, describe, expect, it } from "vitest";
import { hashLoginEmail, normalizeLoginEmail } from "@/lib/auth/login-lock-hash";
import { LOGIN_FAILURE_LOCK_TTL_MS } from "@/lib/auth/login-lock";
import { getDemoState, resetDemoState } from "@/lib/demo-store";
import {
  cleanupExpiredLoginFailureLocks,
  deleteUserAccount,
  markLoginPairFailure,
} from "@/lib/repository";

function lockRow(input: {
  id: string;
  email: string;
  ipHash?: string;
  lastFailedAt: string;
  lockedUntil?: string | null;
}) {
  return {
    id: input.id,
    emailHash: hashLoginEmail(input.email),
    ipHash: input.ipHash ?? "ip-hash",
    failedAttempts: 5,
    lockedUntil: input.lockedUntil ?? null,
    lastFailedAt: input.lastFailedAt,
    createdAt: input.lastFailedAt,
    updatedAt: input.lastFailedAt,
  };
}

describe("LoginFailureLock pseudonimizado e limpeza TTL", () => {
  beforeEach(() => {
    resetDemoState();
  });

  it("normaliza e gera hash SHA-256 determinístico sem armazenar o e-mail em claro", async () => {
    expect(normalizeLoginEmail("  Pessoa@Example.COM ")).toBe("pessoa@example.com");
    expect(hashLoginEmail("  Pessoa@Example.COM ")).toBe(hashLoginEmail("pessoa@example.com"));
    expect(hashLoginEmail("pessoa@example.com")).toMatch(/^[0-9a-f]{64}$/);

    const state = await getDemoState();
    const now = Date.now();
    await markLoginPairFailure("Pessoa@Example.COM", "ip-1", now);
    expect(state.loginFailureLocks).toHaveLength(1);
    const row = state.loginFailureLocks[0]!;
    expect(row.emailHash).toBe(hashLoginEmail("pessoa@example.com"));
    expect(row).not.toHaveProperty("email");
    expect(JSON.stringify(row)).not.toContain("pessoa@example.com");
  });

  it("remove registros expirados pelo TTL e preserva bloqueio ativo ou falha recente", async () => {
    const state = await getDemoState();
    const now = Date.now();
    const oldIso = new Date(now - LOGIN_FAILURE_LOCK_TTL_MS - 60_000).toISOString();
    state.loginFailureLocks.push(
      lockRow({
        id: "stale",
        email: "stale@example.com",
        lastFailedAt: oldIso,
        lockedUntil: new Date(now - 60_000).toISOString(),
      }),
      lockRow({
        id: "active-lock",
        email: "active@example.com",
        lastFailedAt: oldIso,
        lockedUntil: new Date(now + 5 * 60_000).toISOString(),
      }),
      lockRow({
        id: "recent",
        email: "recent@example.com",
        lastFailedAt: new Date(now - 60_000).toISOString(),
        lockedUntil: null,
      }),
    );

    const removed = await cleanupExpiredLoginFailureLocks(now);
    expect(removed).toBe(1);
    expect(state.loginFailureLocks.map((item) => item.id).sort()).toEqual([
      "active-lock",
      "recent",
    ]);
  });

  it("remove os registros de bloqueio ao excluir a conta", async () => {
    const state = await getDemoState();
    const user = state.users[0]!;
    await markLoginPairFailure(user.email, "ip-1");
    await markLoginPairFailure(user.email, "ip-2");
    expect(state.loginFailureLocks).toHaveLength(2);

    await deleteUserAccount(user.id);
    expect(state.loginFailureLocks).toHaveLength(0);
  });
});
