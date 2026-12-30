import { randomUUID } from "node:crypto";
import { buildDemoSeed, type DemoState, type DemoUserRecord } from "@/lib/demo-data";
import { assertSharedDemoScope } from "@/lib/env";
import type { AppUser } from "@/lib/types";

const globalForDemo = globalThis as unknown as {
  __consultorDemoState?: DemoState;
  __consultorDemoSeed?: Promise<DemoState>;
};

/**
 * AVISO: o estado demo é single-tenant e compartilhado em memória entre todos os
 * usuários desta instância. Uso permitido somente em dev/test ou E2E local
 * explícito (DEMO_MODE=true + ALLOW_LOCAL_DEMO_MODE=true, fora da Vercel).
 */
export async function getDemoState(): Promise<DemoState> {
  assertSharedDemoScope();
  if (!globalForDemo.__consultorDemoState) {
    if (!globalForDemo.__consultorDemoSeed) {
      globalForDemo.__consultorDemoSeed = buildDemoSeed();
    }
    globalForDemo.__consultorDemoState = await globalForDemo.__consultorDemoSeed;
  }
  return globalForDemo.__consultorDemoState;
}

export function resetDemoState() {
  globalForDemo.__consultorDemoState = undefined;
  globalForDemo.__consultorDemoSeed = undefined;
}

export function toAppUser(user: DemoUserRecord): AppUser {
  return {
    id: user.id,
    firstName: user.firstName,
    email: user.email,
    emailVerified: user.emailVerified,
    passwordUpdatedAt: user.passwordUpdatedAt,
    twoFactorEnabled: user.twoFactorEnabled,
    createdAt: user.createdAt,
    locale: user.locale ?? "pt-BR",
  };
}

export async function findDemoUserByEmail(email: string) {
  const state = await getDemoState();
  return state.users.find((u) => u.email.toLowerCase() === email.toLowerCase()) ?? null;
}

export async function findDemoUserById(id: string) {
  const state = await getDemoState();
  return state.users.find((u) => u.id === id) ?? null;
}

export async function createDemoUser(data: {
  firstName: string;
  email: string;
  passwordHash: string;
  locale?: string;
}) {
  const state = await getDemoState();
  const now = new Date().toISOString();
  const user: DemoUserRecord = {
    id: `user-${randomUUID()}`,
    firstName: data.firstName,
    email: data.email.toLowerCase(),
    passwordHash: data.passwordHash,
    emailVerified: now,
    locale: data.locale ?? "pt-BR",
    failedLoginAttempts: 0,
    lockedUntil: null,
    passwordUpdatedAt: now,
    sessionVersion: 1,
    twoFactorEnabled: false,
    twoFactorSecret: null,
    totpLastUsedCounter: null,
    createdAt: now,
  };
  state.users.push(user);
  state.refundPockets.set(user.id, 0);
  state.passwordHistory.push({
    id: `pwd-${randomUUID()}`,
    userId: user.id,
    passwordHash: data.passwordHash,
    createdAt: now,
  });
  return user;
}
