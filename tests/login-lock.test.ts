import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  LOGIN_LOCK_MS,
  MAX_LOGIN_ATTEMPTS,
  clearExpiredLock,
  isLockActive,
  lockMessage,
  lockRemainingMinutes,
  nextFailureState,
  type LoginLockState,
} from "@/lib/auth/login-lock";
import {
  clearLoginFailures,
  createUser,
  findUserByEmail,
  markLoginFailure,
} from "@/lib/repository";
import { resetDemoState } from "@/lib/demo-store";

const START = new Date("2026-01-01T12:00:00.000Z");

describe("bloqueio temporário de login (UTC)", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(START);
    resetDemoState();
  });

  it("bloqueia na 5ª falha e informa 15 minutos restantes", () => {
    let state: LoginLockState = { failedLoginAttempts: 0, lockedUntil: null };

    for (let attempt = 1; attempt <= MAX_LOGIN_ATTEMPTS - 1; attempt += 1) {
      state = nextFailureState(state);
      expect(state.failedLoginAttempts).toBe(attempt);
      expect(state.lockedUntil).toBeNull();
    }

    state = nextFailureState(state);
    expect(state.failedLoginAttempts).toBe(MAX_LOGIN_ATTEMPTS);
    expect(state.lockedUntil?.toISOString()).toBe(
      new Date(START.getTime() + LOGIN_LOCK_MS).toISOString(),
    );
    expect(isLockActive(state.lockedUntil)).toBe(true);
    expect(lockRemainingMinutes(state.lockedUntil!)).toBe(15);
    expect(lockMessage(state.lockedUntil!)).toContain("15 minuto(s)");
  });

  it("não estende a janela enquanto o bloqueio está ativo", async () => {
    const user = await createUser({
      firstName: "Ana",
      email: "ana@example.com",
      passwordHash: "hash-inicial",
    });

    for (let attempt = 1; attempt <= MAX_LOGIN_ATTEMPTS; attempt += 1) {
      await markLoginFailure(user.id);
    }

    const first = await findUserByEmail(user.email);
    expect(first?.failedLoginAttempts).toBe(MAX_LOGIN_ATTEMPTS);
    const originalLock = first?.lockedUntil;
    expect(originalLock).toBeTruthy();

    // 10 minutos depois, uma nova tentativa não renova a janela nem soma falhas.
    vi.setSystemTime(new Date(START.getTime() + 10 * 60_000));
    const duringLock = await markLoginFailure(user.id);
    expect(duringLock.attempts).toBe(MAX_LOGIN_ATTEMPTS);
    expect(duringLock.lockedUntil).toBe(originalLock);
    expect(lockRemainingMinutes(new Date(duringLock.lockedUntil!), Date.now())).toBe(5);
  });

  it("expira após 15 minutos e reinicia o contador antes da nova tentativa", async () => {
    const user = await createUser({
      firstName: "Bruno",
      email: "bruno@example.com",
      passwordHash: "hash-inicial",
    });

    for (let attempt = 1; attempt <= MAX_LOGIN_ATTEMPTS; attempt += 1) {
      await markLoginFailure(user.id);
    }

    const locked = await findUserByEmail(user.email);
    expect(locked?.lockedUntil).toBeTruthy();

    // Exatamente 15 minutos depois o bloqueio deixa de estar ativo.
    vi.setSystemTime(new Date(START.getTime() + LOGIN_LOCK_MS));
    expect(isLockActive(new Date(locked!.lockedUntil!), Date.now())).toBe(false);

    const afterExpiry = await markLoginFailure(user.id);
    expect(afterExpiry.attempts).toBe(1);
    expect(afterExpiry.lockedUntil).toBeNull();

    const stored = await findUserByEmail(user.email);
    expect(stored?.failedLoginAttempts).toBe(1);
    expect(stored?.lockedUntil).toBeNull();
  });

  it("limpa contador e bloqueio em caso de sucesso", async () => {
    const user = await createUser({
      firstName: "Carla",
      email: "carla@example.com",
      passwordHash: "hash-inicial",
    });

    for (let attempt = 1; attempt <= MAX_LOGIN_ATTEMPTS; attempt += 1) {
      await markLoginFailure(user.id);
    }
    await clearLoginFailures(user.id);

    const stored = await findUserByEmail(user.email);
    expect(stored?.failedLoginAttempts).toBe(0);
    expect(stored?.lockedUntil).toBeNull();
  });

  it("clearExpiredLock devolve estado zerado somente quando vencido", () => {
    const active: LoginLockState = {
      failedLoginAttempts: 5,
      lockedUntil: new Date(START.getTime() + 60_000),
    };
    const stillActive = clearExpiredLock(active);
    expect(stillActive.expired).toBe(false);
    expect(stillActive.state.lockedUntil?.getTime()).toBe(active.lockedUntil?.getTime());

    vi.setSystemTime(new Date(START.getTime() + 2 * 60_000));
    const expired = clearExpiredLock(active);
    expect(expired.expired).toBe(true);
    expect(expired.state).toEqual({ failedLoginAttempts: 0, lockedUntil: null });
  });
});
