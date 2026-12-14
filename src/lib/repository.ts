import { randomUUID } from "node:crypto";
import { DEFAULT_CATEGORIES, MONTHLY_REFERENCE } from "@/lib/constants";
import { decryptSensitive, encryptSensitive } from "@/lib/crypto";
import {
  buildCategoryBreakdownFor,
  buildDebtCurve,
  computeMetrics,
} from "@/lib/finance";
import {
  buildPeriodCashflow,
  periodTransactions as filterPeriodTransactions,
  resolveBankPeriod,
  summarizeTransactions,
} from "@/lib/finance/periods";
import { env } from "@/lib/env";
import { clearExpiredLock, isLockActive, nextFailureState } from "@/lib/auth/login-lock";
import { generateRecoveryCodes, hashRecoveryCode } from "@/lib/auth/recovery";
import { getPrisma } from "@/lib/prisma";
import type { DocumentMetadata } from "@/lib/import/types";
import {
  createDemoUser,
  findDemoUserByEmail,
  findDemoUserById,
  getDemoState,
  toAppUser,
} from "@/lib/demo-store";
import type {
  Account,
  AppUser,
  Category,
  CreditCardStatement,
  DashboardData,
  Debt,
  ImportDocumentType,
  ImportSource,
  Investment,
  InvestmentKind,
  MonthlySnapshot,
  RecurringExpense,
  ReimbursementStatus,
  Transaction,
  TransactionType,
} from "@/lib/types";
import { normalizeText, monthKey } from "@/lib/utils";

export const isDemoMode = () => env.demoMode;

export type UserRecord = AppUser & {
  passwordHash: string;
  failedLoginAttempts: number;
  lockedUntil: string | null;
  sessionVersion: number;
  twoFactorSecret: string | null;
  totpLastUsedCounter?: number | null;
};

function db() {
  const client = getPrisma();
  if (!client) {
    throw new Error("Banco de dados não configurado. Defina DATABASE_URL ou use DEMO_MODE=true.");
  }
  return client;
}

const n = (value: unknown) => Number(value ?? 0);
const iso = (value: Date | string | null | undefined) =>
  value ? (typeof value === "string" ? value : value.toISOString()) : null;

function mapPrismaUser(user: any): UserRecord {
  return {
    id: user.id,
    firstName: user.firstName,
    email: user.email,
    emailVerified: iso(user.emailVerified),
    passwordUpdatedAt: iso(user.passwordUpdatedAt) ?? new Date().toISOString(),
    twoFactorEnabled: Boolean(user.twoFactorEnabled),
    createdAt: iso(user.createdAt) ?? new Date().toISOString(),
    passwordHash: user.passwordHash,
    failedLoginAttempts: user.failedLoginAttempts ?? 0,
    lockedUntil: iso(user.lockedUntil),
    sessionVersion: user.sessionVersion ?? 1,
    twoFactorSecret: user.twoFactorSecret ?? null,
    totpLastUsedCounter: user.totpLastUsedCounter ?? null,
  };
}

function mapDemoUser(user: any): UserRecord {
  return {
    ...toAppUser(user),
    passwordHash: user.passwordHash,
    failedLoginAttempts: user.failedLoginAttempts ?? 0,
    lockedUntil: user.lockedUntil ?? null,
    sessionVersion: user.sessionVersion ?? 1,
    twoFactorSecret: user.twoFactorSecret ?? null,
    totpLastUsedCounter: user.totpLastUsedCounter ?? null,
  };
}

function mapCategory(category: any): Category {
  return {
    id: category.id,
    name: category.name,
    slug: category.slug,
    color: category.color,
    icon: category.icon,
    kind: category.kind,
    isDefault: Boolean(category.isDefault),
  };
}

function mapTransaction(tx: any): Transaction {
  return {
    id: tx.id,
    type: tx.type,
    description: tx.description,
    merchant: tx.merchant ?? null,
    amount: n(tx.amount),
    occurredAt: iso(tx.occurredAt) ?? new Date().toISOString(),
    categoryId: tx.categoryId ?? null,
    category: tx.category ? mapCategory(tx.category) : null,
    isReimbursable: Boolean(tx.isReimbursable),
    reimbursementStatus: tx.reimbursementStatus ?? "NONE",
    installmentCurrent: tx.installmentCurrent ?? null,
    installmentTotal: tx.installmentTotal ?? null,
    source: tx.source ?? "MANUAL",
    paymentMethod: tx.paymentMethod ?? null,
    statementId: tx.statementId ?? null,
    city: tx.city ?? null,
    notes: tx.notesEncrypted ? decryptSensitive(tx.notesEncrypted) : tx.notes ?? null,
    createdAt: iso(tx.createdAt) ?? new Date().toISOString(),
  };
}

function mapDebt(debt: any): Debt {
  return {
    id: debt.id,
    name: debt.name,
    kind: debt.kind,
    outstandingBalance: n(debt.outstandingBalance),
    payoffBalance: debt.payoffBalance == null ? null : n(debt.payoffBalance),
    onTimeBalance: debt.onTimeBalance == null ? null : n(debt.onTimeBalance),
    installmentAmount: debt.installmentAmount == null ? null : n(debt.installmentAmount),
    monthlyRate: n(debt.monthlyRate),
    totalInstallments: debt.totalInstallments ?? null,
    paidInstallments: debt.paidInstallments ?? 0,
    creditLimit: debt.creditLimit == null ? null : n(debt.creditLimit),
    isActive: Boolean(debt.isActive),
    amortizationSystem: debt.amortizationSystem ?? null,
    cetMonthly: debt.cetMonthly == null ? null : n(debt.cetMonthly),
    cetAnnual: debt.cetAnnual == null ? null : n(debt.cetAnnual),
  };
}

export type DebtInput = {
  name: string;
  kind: Debt["kind"];
  outstandingBalance: number;
  payoffBalance?: number | null;
  onTimeBalance?: number | null;
  installmentAmount?: number | null;
  monthlyRate: number;
  totalInstallments?: number | null;
  paidInstallments?: number;
  creditLimit?: number | null;
  amortizationSystem?: "PRICE" | "SAC" | null;
  cetMonthly?: number | null;
  cetAnnual?: number | null;
};

export async function createDebt(userId: string, input: DebtInput): Promise<Debt> {
  if (isDemoMode()) {
    const state = await getDemoState();
    const debt: Debt = {
      id: `debt-${randomUUID()}`,
      name: input.name,
      kind: input.kind,
      outstandingBalance: Number(input.outstandingBalance.toFixed(2)),
      payoffBalance: input.payoffBalance ?? null,
      onTimeBalance: input.onTimeBalance ?? null,
      installmentAmount: input.installmentAmount ?? null,
      monthlyRate: input.monthlyRate,
      totalInstallments: input.totalInstallments ?? null,
      paidInstallments: input.paidInstallments ?? 0,
      creditLimit: input.creditLimit ?? null,
      isActive: true,
      amortizationSystem: input.amortizationSystem ?? null,
      cetMonthly: input.cetMonthly ?? null,
      cetAnnual: input.cetAnnual ?? null,
    };
    state.debts.unshift(debt);
    return { ...debt };
  }

  const row = await db().debt.create({
    data: {
      userId,
      name: input.name,
      kind: input.kind as any,
      outstandingBalance: input.outstandingBalance,
      payoffBalance: input.payoffBalance ?? null,
      onTimeBalance: input.onTimeBalance ?? null,
      installmentAmount: input.installmentAmount ?? null,
      monthlyRate: input.monthlyRate,
      totalInstallments: input.totalInstallments ?? null,
      paidInstallments: input.paidInstallments ?? 0,
      creditLimit: input.creditLimit ?? null,
      amortizationSystem: input.amortizationSystem ?? null,
      cetMonthly: input.cetMonthly ?? null,
      cetAnnual: input.cetAnnual ?? null,
    },
  });
  return mapDebt(row);
}

export async function updateDebt(
  userId: string,
  id: string,
  input: Partial<DebtInput>,
): Promise<Debt | null> {
  if (isDemoMode()) {
    const state = await getDemoState();
    if (!state.users.some((user) => user.id === userId)) return null;
    const debt = state.debts.find((item) => item.id === id);
    if (!debt) return null;
    if (input.name !== undefined) debt.name = input.name;
    if (input.kind !== undefined) debt.kind = input.kind;
    if (input.outstandingBalance !== undefined) debt.outstandingBalance = input.outstandingBalance;
    if (input.payoffBalance !== undefined) debt.payoffBalance = input.payoffBalance;
    if (input.onTimeBalance !== undefined) debt.onTimeBalance = input.onTimeBalance;
    if (input.installmentAmount !== undefined) debt.installmentAmount = input.installmentAmount;
    if (input.monthlyRate !== undefined) debt.monthlyRate = input.monthlyRate;
    if (input.totalInstallments !== undefined) debt.totalInstallments = input.totalInstallments;
    if (input.paidInstallments !== undefined) debt.paidInstallments = input.paidInstallments;
    if (input.creditLimit !== undefined) debt.creditLimit = input.creditLimit;
    if (input.amortizationSystem !== undefined) debt.amortizationSystem = input.amortizationSystem;
    if (input.cetMonthly !== undefined) debt.cetMonthly = input.cetMonthly;
    if (input.cetAnnual !== undefined) debt.cetAnnual = input.cetAnnual;
    return { ...debt };
  }

  const data: any = {};
  if (input.name !== undefined) data.name = input.name;
  if (input.kind !== undefined) data.kind = input.kind;
  if (input.outstandingBalance !== undefined) data.outstandingBalance = input.outstandingBalance;
  if (input.payoffBalance !== undefined) data.payoffBalance = input.payoffBalance;
  if (input.onTimeBalance !== undefined) data.onTimeBalance = input.onTimeBalance;
  if (input.installmentAmount !== undefined) data.installmentAmount = input.installmentAmount;
  if (input.monthlyRate !== undefined) data.monthlyRate = input.monthlyRate;
  if (input.totalInstallments !== undefined) data.totalInstallments = input.totalInstallments;
  if (input.paidInstallments !== undefined) data.paidInstallments = input.paidInstallments;
  if (input.creditLimit !== undefined) data.creditLimit = input.creditLimit;
  if (input.amortizationSystem !== undefined) data.amortizationSystem = input.amortizationSystem;
  if (input.cetMonthly !== undefined) data.cetMonthly = input.cetMonthly;
  if (input.cetAnnual !== undefined) data.cetAnnual = input.cetAnnual;

  const row = await db().debt.update({ where: { id, userId }, data });
  return mapDebt(row);
}

function mapAccount(account: any): Account {
  return {
    id: account.id,
    name: account.name,
    kind: account.kind,
    balance: n(account.balance),
    overdraftLimit: account.overdraftLimit == null ? null : n(account.overdraftLimit),
    monthlyRate: n(account.monthlyRate),
  };
}

function mapRecurring(item: any): RecurringExpense {
  return {
    id: item.id,
    name: item.name,
    amount: n(item.amount),
    frequency: item.frequency,
    alertLevel: item.alertLevel,
    categoryId: item.categoryId ?? null,
    isActive: Boolean(item.isActive),
  };
}

// ---------------------------------------------------------------------------
// Usuários e autenticação
// ---------------------------------------------------------------------------

export async function findUserByEmail(email: string): Promise<UserRecord | null> {
  if (isDemoMode()) {
    const user = await findDemoUserByEmail(email);
    return user ? mapDemoUser(user) : null;
  }
  const user = await db().user.findUnique({ where: { email: email.toLowerCase() } });
  return user ? mapPrismaUser(user) : null;
}

export async function findUserById(id: string): Promise<UserRecord | null> {
  if (isDemoMode()) {
    const user = await findDemoUserById(id);
    return user ? mapDemoUser(user) : null;
  }
  const user = await db().user.findUnique({ where: { id } });
  return user ? mapPrismaUser(user) : null;
}

export async function createUser(data: {
  firstName: string;
  email: string;
  passwordHash: string;
}): Promise<UserRecord> {
  if (isDemoMode()) {
    const user = await createDemoUser(data);
    return mapDemoUser(user);
  }
  const user = await db().user.create({
    data: {
      firstName: data.firstName,
      email: data.email.toLowerCase(),
      passwordHash: data.passwordHash,
      emailVerified: new Date(),
      passwordHistory: { create: { passwordHash: data.passwordHash } },
    },
  });
  return mapPrismaUser(user);
}

export async function markLoginFailure(userId: string) {
  const now = Date.now();
  if (isDemoMode()) {
    const state = await getDemoState();
    const user = state.users.find((u) => u.id === userId);
    if (!user) return { attempts: 0, lockedUntil: null };
    const lockedUntil = user.lockedUntil ? new Date(user.lockedUntil) : null;
    // Enquanto o bloqueio está ativo, não soma falhas nem estende a janela.
    if (isLockActive(lockedUntil, now)) {
      return { attempts: user.failedLoginAttempts, lockedUntil: user.lockedUntil };
    }
    const normalized = clearExpiredLock(
      { failedLoginAttempts: user.failedLoginAttempts, lockedUntil },
      now,
    ).state;
    const next = nextFailureState(normalized, now);
    user.failedLoginAttempts = next.failedLoginAttempts;
    user.lockedUntil = next.lockedUntil?.toISOString() ?? null;
    return { attempts: next.failedLoginAttempts, lockedUntil: user.lockedUntil };
  }
  const user = await db().user.findUnique({ where: { id: userId } });
  if (!user) return { attempts: 0, lockedUntil: null };
  if (isLockActive(user.lockedUntil, now)) {
    return {
      attempts: user.failedLoginAttempts,
      lockedUntil: user.lockedUntil?.toISOString() ?? null,
    };
  }
  const baseAttempts = user.lockedUntil ? 0 : user.failedLoginAttempts;
  const next = nextFailureState(
    { failedLoginAttempts: baseAttempts, lockedUntil: null },
    now,
  );
  await db().user.update({
    where: { id: userId },
    data: {
      failedLoginAttempts: next.failedLoginAttempts,
      lockedUntil: next.lockedUntil,
    },
  });
  return {
    attempts: next.failedLoginAttempts,
    lockedUntil: next.lockedUntil?.toISOString() ?? null,
  };
}

export async function clearLoginFailures(userId: string) {
  if (isDemoMode()) {
    const state = await getDemoState();
    const user = state.users.find((u) => u.id === userId);
    if (user) {
      user.failedLoginAttempts = 0;
      user.lockedUntil = null;
    }
    return;
  }
  await db().user.update({
    where: { id: userId },
    data: { failedLoginAttempts: 0, lockedUntil: null },
  });
}

export async function getRecentPasswordHashes(userId: string, limit = 3): Promise<string[]> {
  if (isDemoMode()) {
    const state = await getDemoState();
    const user = state.users.find((u) => u.id === userId);
    const history = state.passwordHistory
      .filter((p) => p.userId === userId)
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
      .slice(0, limit)
      .map((p) => p.passwordHash);
    return user ? [user.passwordHash, ...history].slice(0, limit) : history;
  }
  const user = await db().user.findUnique({ where: { id: userId } });
  const history = await db().passwordHistory.findMany({
    where: { userId },
    orderBy: { createdAt: "desc" },
    take: limit,
  });
  return [user?.passwordHash, ...history.map((h: any) => h.passwordHash)]
    .filter(Boolean)
    .slice(0, limit) as string[];
}

export async function updateUserPassword(userId: string, passwordHash: string) {
  if (isDemoMode()) {
    const state = await getDemoState();
    const user = state.users.find((u) => u.id === userId);
    if (!user) return;
    user.passwordHash = passwordHash;
    user.passwordUpdatedAt = new Date().toISOString();
    user.sessionVersion += 1;
    user.failedLoginAttempts = 0;
    user.lockedUntil = null;
    state.passwordHistory.push({
      id: `pwd-${randomUUID()}`,
      userId,
      passwordHash,
      createdAt: new Date().toISOString(),
    });
    return;
  }
  await db().$transaction(async (tx: any) => {
    await tx.user.update({
      where: { id: userId },
      data: {
        passwordHash,
        passwordUpdatedAt: new Date(),
        sessionVersion: { increment: 1 },
        failedLoginAttempts: 0,
        lockedUntil: null,
      },
    });
    await tx.passwordHistory.create({ data: { userId, passwordHash } });
    const old = await tx.passwordHistory.findMany({
      where: { userId },
      orderBy: { createdAt: "desc" },
      skip: 10,
      select: { id: true },
    });
    if (old.length) {
      await tx.passwordHistory.deleteMany({ where: { id: { in: old.map((o: any) => o.id) } } });
    }
  });
}

export async function bumpSessionVersion(userId: string): Promise<number> {
  if (isDemoMode()) {
    const state = await getDemoState();
    const user = state.users.find((u) => u.id === userId);
    if (!user) return 0;
    user.sessionVersion += 1;
    return user.sessionVersion;
  }
  const user = await db().user.update({
    where: { id: userId },
    data: { sessionVersion: { increment: 1 } },
  });
  return user.sessionVersion;
}

export async function deleteUserAccount(userId: string): Promise<void> {
  if (isDemoMode()) {
    const state = await getDemoState();
    // O modo demo é um sandbox de usuário único: limpar os dados equivale a
    // excluir a conta e o seed é reconstruído no próximo acesso.
    state.users = state.users.filter((u) => u.id !== userId);
    state.categories = [];
    state.transactions = [];
    state.accounts = [];
    state.debts = [];
    state.recurring = [];
    state.refundPockets.clear();
    state.merchantRules = [];
    state.importBatches = [];
    state.tokens = [];
    state.passwordHistory = [];
    state.recoveryCodes = [];
    state.auditLogs = state.auditLogs.map((log) =>
      log.userId === userId ? { ...log, userId: null, metadata: null } : log,
    );
    return;
  }
  await db().user.delete({ where: { id: userId } });
}

export async function replaceRecoveryCodes(userId: string, codeHashes: string[]) {
  if (isDemoMode()) {
    const state = await getDemoState();
    state.recoveryCodes = state.recoveryCodes.filter((code) => code.userId !== userId);
    const now = new Date().toISOString();
    state.recoveryCodes.push(
      ...codeHashes.map((codeHash) => ({
        id: `rc-${randomUUID()}`,
        userId,
        codeHash,
        usedAt: null,
        createdAt: now,
      })),
    );
    return;
  }
  await db().$transaction(async (tx: any) => {
    await tx.recoveryCode.deleteMany({ where: { userId } });
    await tx.recoveryCode.createMany({
      data: codeHashes.map((codeHash) => ({ userId, codeHash })),
    });
  });
}

/**
 * Gera códigos legíveis e persiste apenas os hashes. Os valores em texto puro
 * são devolvidos uma única vez para exibição ao usuário.
 */
export async function issueRecoveryCodes(userId: string, count = 10): Promise<string[]> {
  const codes = generateRecoveryCodes(count);
  await replaceRecoveryCodes(
    userId,
    codes.map((code) => hashRecoveryCode(userId, code)),
  );
  return codes;
}

export async function countUnusedRecoveryCodes(userId: string): Promise<number> {
  if (isDemoMode()) {
    const state = await getDemoState();
    return state.recoveryCodes.filter((code) => code.userId === userId && !code.usedAt).length;
  }
  return db().recoveryCode.count({ where: { userId, usedAt: null } });
}

/**
 * Verifica se um código de recuperação ainda está disponível, sem consumi-lo.
 * Usado antes da checagem de histórico de senhas para não criar um oráculo de
 * senha a partir de um código inválido.
 */
export async function verifyRecoveryCode(userId: string, codeHash: string): Promise<boolean> {
  if (isDemoMode()) {
    const state = await getDemoState();
    return state.recoveryCodes.some(
      (item) => item.userId === userId && item.codeHash === codeHash && !item.usedAt,
    );
  }
  const code = await db().recoveryCode.findFirst({
    where: { userId, codeHash, usedAt: null },
    select: { id: true },
  });
  return Boolean(code);
}

/**
 * Consome um código de forma atômica: apenas a primeira requisição que
 * encontrar `usedAt: null` consegue marcá-lo como usado.
 */
export async function consumeRecoveryCode(userId: string, codeHash: string): Promise<boolean> {
  if (isDemoMode()) {
    const state = await getDemoState();
    const code = state.recoveryCodes.find(
      (item) => item.userId === userId && item.codeHash === codeHash && !item.usedAt,
    );
    if (!code) return false;
    code.usedAt = new Date().toISOString();
    return true;
  }
  const result = await db().recoveryCode.updateMany({
    where: { userId, codeHash, usedAt: null },
    data: { usedAt: new Date() },
  });
  return result.count === 1;
}

/**
 * Proteção anti-replay do TOTP: registra o contador de 30s já utilizado.
 * Códigos de janelas anteriores ou iguais são rejeitados.
 */
export async function consumeTotpCounter(userId: string, counter: number): Promise<boolean> {
  if (isDemoMode()) {
    const state = await getDemoState();
    const user = state.users.find((item) => item.id === userId);
    if (!user) return false;
    const last = user.totpLastUsedCounter ?? null;
    if (last !== null && counter <= last) return false;
    user.totpLastUsedCounter = counter;
    return true;
  }
  const result = await db().user.updateMany({
    where: {
      id: userId,
      OR: [{ totpLastUsedCounter: null }, { totpLastUsedCounter: { lt: counter } }],
    },
    data: { totpLastUsedCounter: counter },
  });
  return result.count === 1;
}

export async function clearRecoveryCodes(userId: string) {
  if (isDemoMode()) {
    const state = await getDemoState();
    state.recoveryCodes = state.recoveryCodes.filter((code) => code.userId !== userId);
    return;
  }
  await db().recoveryCode.deleteMany({ where: { userId } });
}

export async function setTwoFactor(userId: string, enabled: boolean, encryptedSecret: string | null) {
  if (isDemoMode()) {
    const state = await getDemoState();
    const user = state.users.find((u) => u.id === userId);
    if (user) {
      user.twoFactorEnabled = enabled;
      user.twoFactorSecret = encryptedSecret;
    }
    return;
  }
  await db().user.update({
    where: { id: userId },
    data: { twoFactorEnabled: enabled, twoFactorSecret: encryptedSecret },
  });
}

// ---------------------------------------------------------------------------
// Tokens de e-mail / OTP
// ---------------------------------------------------------------------------

export async function createEmailToken(data: {
  userId: string;
  tokenHash: string;
  otpHash: string;
  purpose: "VERIFY_EMAIL" | "RESET_PASSWORD" | "TWO_FACTOR";
  expiresAt: Date;
}) {
  if (isDemoMode()) {
    const state = await getDemoState();
    state.tokens.push({
      id: `tok-${randomUUID()}`,
      userId: data.userId,
      tokenHash: data.tokenHash,
      otpHash: data.otpHash,
      purpose: data.purpose,
      expiresAt: data.expiresAt.toISOString(),
      usedAt: null,
    });
    return;
  }
  await db().emailToken.create({
    data: {
      userId: data.userId,
      tokenHash: data.tokenHash,
      otpHash: data.otpHash,
      purpose: data.purpose as any,
      expiresAt: data.expiresAt,
    },
  });
}

export async function consumeEmailToken(tokenHash: string, purpose: "VERIFY_EMAIL" | "RESET_PASSWORD") {
  if (isDemoMode()) {
    const state = await getDemoState();
    const token = state.tokens.find(
      (t) =>
        t.tokenHash === tokenHash &&
        t.purpose === purpose &&
        !t.usedAt &&
        new Date(t.expiresAt).getTime() > Date.now(),
    );
    if (!token) return null;
    token.usedAt = new Date().toISOString();
    return { userId: token.userId };
  }
  const token = await db().emailToken.findUnique({ where: { tokenHash } });
  if (!token || token.usedAt || token.purpose !== purpose || token.expiresAt.getTime() < Date.now()) {
    return null;
  }
  await db().emailToken.update({ where: { id: token.id }, data: { usedAt: new Date() } });
  return { userId: token.userId };
}

export async function consumeEmailOtp(
  userId: string,
  otpHash: string,
  purpose: "VERIFY_EMAIL" | "RESET_PASSWORD",
) {
  if (isDemoMode()) {
    const state = await getDemoState();
    const token = state.tokens
      .filter(
        (t) =>
          t.userId === userId &&
          t.purpose === purpose &&
          !t.usedAt &&
          new Date(t.expiresAt).getTime() > Date.now(),
      )
      .sort((a, b) => b.expiresAt.localeCompare(a.expiresAt))
      .find((t) => t.otpHash === otpHash);
    if (!token) return false;
    token.usedAt = new Date().toISOString();
    return true;
  }
  const token = await db().emailToken.findFirst({
    where: {
      userId,
      purpose: purpose as any,
      otpHash,
      usedAt: null,
      expiresAt: { gt: new Date() },
    },
    orderBy: { createdAt: "desc" },
  });
  if (!token) return false;
  await db().emailToken.update({ where: { id: token.id }, data: { usedAt: new Date() } });
  return true;
}

// ---------------------------------------------------------------------------
// Provisionamento do template financeiro (na criação da conta)
// ---------------------------------------------------------------------------

export async function provisionUserData(userId: string) {
  if (isDemoMode()) return; // dataset compartilhado de demonstração
  const client = db();
  const existing = await client.category.count({ where: { userId } });
  if (existing > 0) return;

  await client.$transaction(async (tx: any) => {
    const categoryIds = new Map<string, string>();
    for (const category of DEFAULT_CATEGORIES) {
      const created = await tx.category.create({
        data: {
          userId,
          name: category.name,
          slug: category.slug,
          color: category.color,
          icon: category.icon,
          kind: (category.kind ?? "EXPENSE") as any,
          isDefault: true,
        },
      });
      categoryIds.set(category.slug, created.id);
    }

    await tx.account.create({
      data: {
        userId,
        name: "Conta corrente",
        kind: "checking",
        balance: MONTHLY_REFERENCE.overdraftBalance,
        overdraftLimit: MONTHLY_REFERENCE.overdraftLimit,
        monthlyRate: MONTHLY_REFERENCE.overdraftMonthlyRate,
      },
    });

    await tx.debt.createMany({
      data: [
        {
          userId,
          name: "Financiamento veicular (hatch compacto)",
          kind: "VEHICLE" as any,
          outstandingBalance: MONTHLY_REFERENCE.vehiclePayoff,
          payoffBalance: MONTHLY_REFERENCE.vehiclePayoff,
          onTimeBalance: MONTHLY_REFERENCE.vehicleOnTime,
          installmentAmount: MONTHLY_REFERENCE.vehicleInstallment,
          monthlyRate: MONTHLY_REFERENCE.vehicleRate,
          totalInstallments: MONTHLY_REFERENCE.vehicleTotal,
          paidInstallments: MONTHLY_REFERENCE.vehiclePaid,
        },
        {
          userId,
          name: "Empréstimo consignado CLT",
          kind: "PAYROLL_LOAN" as any,
          outstandingBalance: 24300,
          payoffBalance: 24300,
          onTimeBalance: MONTHLY_REFERENCE.payrollMax,
          installmentAmount: 620,
          monthlyRate: MONTHLY_REFERENCE.payrollRateMax,
          totalInstallments: 48,
          paidInstallments: 12,
        },
        {
          userId,
          name: "Cartão de crédito — fatura atual",
          kind: "CREDIT_CARD" as any,
          outstandingBalance: MONTHLY_REFERENCE.cardInvoice,
          payoffBalance: MONTHLY_REFERENCE.cardInvoice,
          installmentAmount: MONTHLY_REFERENCE.cardInvoice,
          monthlyRate: 0.149,
        },
        {
          userId,
          name: "Parcelas futuras cartão (4 meses)",
          kind: "CREDIT_CARD" as any,
          outstandingBalance: MONTHLY_REFERENCE.futureInstallments,
          payoffBalance: MONTHLY_REFERENCE.futureInstallments,
          installmentAmount: 349.36,
          monthlyRate: 0.03,
          totalInstallments: 4,
        },
      ],
    });

    await tx.recurringExpense.createMany({
      data: [
        {
          userId,
          name: "Seguros bancários",
          amount: MONTHLY_REFERENCE.insurance,
          alertLevel: "cut",
          categoryId: categoryIds.get("seguros-taxas-assinaturas"),
        },
        {
          userId,
          name: "Doações recorrentes",
          amount: MONTHLY_REFERENCE.donations,
          alertLevel: "review",
          categoryId: categoryIds.get("seguros-taxas-assinaturas"),
        },
      ],
    });

    await tx.refundPocket.create({ data: { userId, balance: 0 } });

    await tx.merchantRule.createMany({
      data: [
        {
          userId,
          merchantKey: "uber",
          categoryId: categoryIds.get("deslocamento-uber"),
          reimbursable: true,
        },
        {
          userId,
          merchantKey: "posto shell",
          categoryId: categoryIds.get("combustivel"),
          reimbursable: false,
        },
      ],
    });

    const now = new Date();
    const atDay = (day: number) =>
      new Date(now.getFullYear(), now.getMonth(), Math.min(day, Math.max(1, now.getDate())), 12, 0, 0);

    const template = [
      { type: "INCOME" as const, description: "Salário base — empregador principal", merchant: "Empregador Principal", amount: MONTHLY_REFERENCE.salary, day: 5, slug: "salario" },
      { type: "INCOME" as const, description: "Adiantamento quinzenal", merchant: "Empregador Principal", amount: MONTHLY_REFERENCE.biweeklyAdvance, day: 20, slug: "salario" },
      { type: "EXPENSE" as const, description: "Parcela financiamento veicular", merchant: "Banco Financiador", amount: MONTHLY_REFERENCE.vehicleInstallment, day: 10, slug: "manutencao-carro" },
      { type: "EXPENSE" as const, description: "Pagamento fatura cartão de crédito", merchant: "Cartão de Crédito", amount: MONTHLY_REFERENCE.cardInvoice, day: 12, slug: "compras-outros" },
      { type: "EXPENSE" as const, description: "Uber — deslocamento a trabalho", merchant: "Uber", amount: 192, day: 6, slug: "deslocamento-uber", reimbursable: true },
      { type: "EXPENSE" as const, description: "Posto Shell — combustível", merchant: "Posto Shell", amount: 486, day: 3, slug: "combustivel" },
      { type: "EXPENSE" as const, description: "Supermercado Carrefour", merchant: "Carrefour", amount: 968, day: 7, slug: "alimentacao" },
      { type: "EXPENSE" as const, description: "Restaurante e delivery", merchant: "Restaurante", amount: 562, day: 9, slug: "refeicao" },
      { type: "EXPENSE" as const, description: "Seguro bancário — débito recorrente", merchant: "Seguros Banco", amount: MONTHLY_REFERENCE.insurance, day: 15, slug: "seguros-taxas-assinaturas" },
      { type: "EXPENSE" as const, description: "Doação recorrente", merchant: "ONG", amount: MONTHLY_REFERENCE.donations, day: 16, slug: "seguros-taxas-assinaturas" },
    ];

    for (const item of template) {
      await tx.transaction.create({
        data: {
          userId,
          type: item.type as any,
          description: item.description,
          merchant: item.merchant,
          amount: item.amount,
          occurredAt: atDay(item.day),
          categoryId: categoryIds.get(item.slug),
          isReimbursable: Boolean(item.reimbursable),
          reimbursementStatus: item.reimbursable ? ("PENDING" as any) : ("NONE" as any),
          source: "MANUAL" as any,
        },
      });
    }
  });
}

// ---------------------------------------------------------------------------
// Dados financeiros
// ---------------------------------------------------------------------------

export async function getCategories(userId: string): Promise<Category[]> {
  if (isDemoMode()) {
    const state = await getDemoState();
    return state.categories.map((c) => ({ ...c }));
  }
  const rows = await db().category.findMany({ where: { userId }, orderBy: { name: "asc" } });
  return rows.map(mapCategory);
}

export async function createCategory(userId: string, data: { name: string; color?: string; kind?: "INCOME" | "EXPENSE" | "BOTH" }) {
  const slug = normalizeText(data.name).replace(/[^a-z0-9]+/g, "-").replace(/(^-|-$)/g, "");
  if (isDemoMode()) {
    const state = await getDemoState();
    const category: Category = {
      id: `cat-${randomUUID()}`,
      name: data.name,
      slug,
      color: data.color ?? "#64748b",
      icon: "Tag",
      kind: data.kind ?? "EXPENSE",
      isDefault: false,
    };
    state.categories.push(category);
    return category;
  }
  const row = await db().category.upsert({
    where: { userId_slug: { userId, slug } },
    create: {
      userId,
      name: data.name,
      slug,
      color: data.color ?? "#64748b",
      icon: "Tag",
      kind: (data.kind ?? "EXPENSE") as any,
    },
    update: { name: data.name, color: data.color ?? "#64748b" },
  });
  return mapCategory(row);
}

export async function getTransactions(userId: string, options?: { limit?: number }): Promise<Transaction[]> {
  if (isDemoMode()) {
    const state = await getDemoState();
    return state.transactions
      .slice()
      .sort((a, b) => b.occurredAt.localeCompare(a.occurredAt))
      .slice(0, options?.limit ?? 500);
  }
  const rows = await db().transaction.findMany({
    where: { userId },
    include: { category: true },
    orderBy: { occurredAt: "desc" },
    take: options?.limit ?? 500,
  });
  return rows.map(mapTransaction);
}

export type TransactionInput = {
  type?: TransactionType;
  description: string;
  merchant?: string | null;
  amount: number;
  occurredAt?: string | Date;
  categoryId?: string | null;
  isReimbursable?: boolean;
  reimbursementStatus?: ReimbursementStatus;
  installmentCurrent?: number | null;
  installmentTotal?: number | null;
  source?: ImportSource;
  paymentMethod?: string | null;
  statementId?: string | null;
  city?: string | null;
  notes?: string | null;
};

export async function createTransaction(userId: string, input: TransactionInput): Promise<Transaction> {
  const occurredAt = input.occurredAt ? new Date(input.occurredAt) : new Date();
  if (isDemoMode()) {
    const state = await getDemoState();
    const category = state.categories.find((c) => c.id === input.categoryId) ?? null;
    const tx: Transaction = {
      id: `txn-${randomUUID()}`,
      type: input.type ?? "EXPENSE",
      description: input.description,
      merchant: input.merchant ?? null,
      amount: Number(input.amount.toFixed(2)),
      occurredAt: occurredAt.toISOString(),
      categoryId: input.categoryId ?? null,
      category,
      isReimbursable: Boolean(input.isReimbursable),
      reimbursementStatus: input.reimbursementStatus ?? "NONE",
      installmentCurrent: input.installmentCurrent ?? null,
      installmentTotal: input.installmentTotal ?? null,
      source: input.source ?? "MANUAL",
      paymentMethod: input.paymentMethod ?? null,
      statementId: input.statementId ?? null,
      city: input.city ?? null,
      notes: input.notes ?? null,
      createdAt: new Date().toISOString(),
    };
    state.transactions.unshift(tx);
    return tx;
  }
  const row = await db().transaction.create({
    data: {
      userId,
      type: (input.type ?? "EXPENSE") as any,
      description: input.description,
      merchant: input.merchant ?? null,
      amount: input.amount,
      occurredAt,
      categoryId: input.categoryId ?? null,
      isReimbursable: Boolean(input.isReimbursable),
      reimbursementStatus: (input.reimbursementStatus ?? "NONE") as any,
      installmentCurrent: input.installmentCurrent ?? null,
      installmentTotal: input.installmentTotal ?? null,
      source: (input.source ?? "MANUAL") as any,
      paymentMethod: input.paymentMethod ?? null,
      statementId: input.statementId ?? null,
      city: input.city ?? null,
      notesEncrypted: input.notes ? encryptSensitive(input.notes) : null,
    },
    include: { category: true },
  });
  return mapTransaction(row);
}

export async function updateTransaction(
  userId: string,
  id: string,
  input: Partial<TransactionInput>,
): Promise<Transaction | null> {
  if (isDemoMode()) {
    const state = await getDemoState();
    const tx = state.transactions.find((t) => t.id === id);
    if (!tx) return null;
    if (input.description !== undefined) tx.description = input.description;
    if (input.merchant !== undefined) tx.merchant = input.merchant;
    if (input.amount !== undefined) tx.amount = Number(input.amount.toFixed(2));
    if (input.occurredAt !== undefined) tx.occurredAt = new Date(input.occurredAt).toISOString();
    if (input.categoryId !== undefined) {
      tx.categoryId = input.categoryId;
      tx.category = state.categories.find((c) => c.id === input.categoryId) ?? null;
    }
    if (input.isReimbursable !== undefined) tx.isReimbursable = input.isReimbursable;
    if (input.reimbursementStatus !== undefined) tx.reimbursementStatus = input.reimbursementStatus;
    if (input.notes !== undefined) tx.notes = input.notes;
    return { ...tx };
  }
  const data: any = {};
  if (input.description !== undefined) data.description = input.description;
  if (input.merchant !== undefined) data.merchant = input.merchant;
  if (input.amount !== undefined) data.amount = input.amount;
  if (input.occurredAt !== undefined) data.occurredAt = new Date(input.occurredAt);
  if (input.categoryId !== undefined) data.categoryId = input.categoryId;
  if (input.isReimbursable !== undefined) data.isReimbursable = input.isReimbursable;
  if (input.reimbursementStatus !== undefined) data.reimbursementStatus = input.reimbursementStatus as any;
  if (input.type !== undefined) data.type = input.type as any;
  if (input.notes !== undefined) data.notesEncrypted = input.notes ? encryptSensitive(input.notes) : null;
  const row = await db().transaction.update({
    where: { id, userId },
    data,
    include: { category: true },
  });
  return mapTransaction(row);
}

export type InvestmentInput = {
  name: string;
  kind: InvestmentKind;
  principal: number;
  currentValue: number;
  monthlyContribution?: number;
  startedAt?: string;
  isActive?: boolean;
};

export async function getInvestments(userId: string): Promise<Investment[]> {
  if (isDemoMode()) {
    const state = await getDemoState();
    return state.investments.filter((investment) => investment.isActive).map((investment) => ({ ...investment }));
  }
  const rows = await db().investment.findMany({
    where: { userId, isActive: true },
    orderBy: { createdAt: "asc" },
  });
  return rows.map(mapInvestment);
}

export async function createInvestment(userId: string, input: InvestmentInput): Promise<Investment> {
  if (isDemoMode()) {
    const state = await getDemoState();
    const investment: Investment = {
      id: `inv-${randomUUID()}`,
      name: input.name,
      kind: input.kind,
      principal: Number(input.principal.toFixed(2)),
      currentValue: Number(input.currentValue.toFixed(2)),
      monthlyContribution: Number((input.monthlyContribution ?? 0).toFixed(2)),
      startedAt: input.startedAt ? new Date(input.startedAt).toISOString() : new Date().toISOString(),
      isActive: input.isActive ?? true,
    };
    state.investments.push(investment);
    return { ...investment };
  }
  const row = await db().investment.create({
    data: {
      userId,
      name: input.name,
      kind: input.kind as any,
      principal: input.principal,
      currentValue: input.currentValue,
      monthlyContribution: input.monthlyContribution ?? 0,
      startedAt: input.startedAt ? new Date(input.startedAt) : new Date(),
      isActive: input.isActive ?? true,
    },
  });
  return mapInvestment(row);
}

export async function updateInvestment(
  userId: string,
  id: string,
  input: Partial<Omit<InvestmentInput, "kind">> & { kind?: InvestmentKind },
): Promise<Investment | null> {
  if (isDemoMode()) {
    const state = await getDemoState();
    const investment = state.investments.find((item) => item.id === id);
    if (!investment) return null;
    if (input.name !== undefined) investment.name = input.name;
    if (input.kind !== undefined) investment.kind = input.kind;
    if (input.principal !== undefined) investment.principal = input.principal;
    if (input.currentValue !== undefined) investment.currentValue = input.currentValue;
    if (input.monthlyContribution !== undefined) investment.monthlyContribution = input.monthlyContribution;
    if (input.startedAt !== undefined) investment.startedAt = new Date(input.startedAt).toISOString();
    if (input.isActive !== undefined) investment.isActive = input.isActive;
    return { ...investment };
  }
  const data: any = {};
  if (input.name !== undefined) data.name = input.name;
  if (input.kind !== undefined) data.kind = input.kind;
  if (input.principal !== undefined) data.principal = input.principal;
  if (input.currentValue !== undefined) data.currentValue = input.currentValue;
  if (input.monthlyContribution !== undefined) data.monthlyContribution = input.monthlyContribution;
  if (input.startedAt !== undefined) data.startedAt = new Date(input.startedAt);
  if (input.isActive !== undefined) data.isActive = input.isActive;
  const row = await db().investment.update({ where: { id, userId }, data });
  return mapInvestment(row);
}

export async function deleteInvestment(userId: string, id: string) {
  if (isDemoMode()) {
    const state = await getDemoState();
    const index = state.investments.findIndex((item) => item.id === id);
    if (index >= 0) state.investments.splice(index, 1);
    return index >= 0;
  }
  await db().investment.delete({ where: { id, userId } });
  return true;
}

export async function getMonthlySnapshots(userId: string, months = 24): Promise<MonthlySnapshot[]> {
  if (isDemoMode()) {
    const state = await getDemoState();
    return state.monthlySnapshots
      .slice()
      .sort((a, b) => a.month.localeCompare(b.month))
      .slice(-months)
      .map((snapshot) => ({ ...snapshot }));
  }
  const rows = await db().monthlySnapshot.findMany({
    where: { userId },
    orderBy: { month: "desc" },
    take: months,
  });
  return rows.map(mapSnapshot).reverse();
}

export async function upsertMonthlySnapshot(userId: string, snapshot: MonthlySnapshot) {
  if (isDemoMode()) {
    const state = await getDemoState();
    const index = state.monthlySnapshots.findIndex((item) => item.month === snapshot.month);
    if (index >= 0) state.monthlySnapshots[index] = { ...snapshot };
    else state.monthlySnapshots.push({ ...snapshot });
    return;
  }
  await db().monthlySnapshot.upsert({
    where: { userId_month: { userId, month: snapshot.month } },
    create: {
      userId,
      month: snapshot.month,
      income: snapshot.income,
      expenses: snapshot.expenses,
      freeCashFlow: snapshot.freeCashFlow,
      savingsRate: snapshot.savingsRate,
      debtBalance: snapshot.debtBalance,
      debtPayments: snapshot.debtPayments,
      investmentBalance: snapshot.investmentBalance,
      netWorth: snapshot.netWorth,
      reserveMonths: snapshot.reserveMonths,
    },
    update: {
      income: snapshot.income,
      expenses: snapshot.expenses,
      freeCashFlow: snapshot.freeCashFlow,
      savingsRate: snapshot.savingsRate,
      debtBalance: snapshot.debtBalance,
      debtPayments: snapshot.debtPayments,
      investmentBalance: snapshot.investmentBalance,
      netWorth: snapshot.netWorth,
      reserveMonths: snapshot.reserveMonths,
    },
  });
}

export async function deleteMonthlySnapshots(userId: string) {
  if (isDemoMode()) {
    const state = await getDemoState();
    state.monthlySnapshots = [];
    return;
  }
  await db().monthlySnapshot.deleteMany({ where: { userId } });
}

export async function getCreditCardStatements(
  userId: string,
  limit = 6,
): Promise<CreditCardStatement[]> {
  if (isDemoMode()) {
    const state = await getDemoState();
    return state.creditCardStatements
      .slice()
      .sort((a, b) => b.closingDate.localeCompare(a.closingDate))
      .slice(0, limit)
      .map((statement) => ({ ...statement }));
  }
  const rows = await db().creditCardStatement.findMany({
    where: { userId },
    orderBy: { closingDate: "desc" },
    take: limit,
  });
  return rows.map(mapCreditCardStatement);
}

/** Compras vinculadas à fatura (statementId) com fallback pelo ciclo de datas. */
export async function getCreditCardStatementTransactions(
  userId: string,
  statement: CreditCardStatement,
): Promise<Transaction[]> {
  const start = new Date(statement.openingDate);
  const end = new Date(statement.closingDate);
  end.setHours(23, 59, 59, 999);

  if (isDemoMode()) {
    const state = await getDemoState();
    return state.transactions
      .filter((transaction) => {
        const date = new Date(transaction.occurredAt);
        return (
          transaction.type === "EXPENSE" &&
          (transaction.statementId === statement.id ||
            (!transaction.statementId &&
              transaction.paymentMethod === "CREDIT_CARD" &&
              date >= start &&
              date <= end))
        );
      })
      .sort((a, b) => b.occurredAt.localeCompare(a.occurredAt))
      .map((transaction) => ({ ...transaction }));
  }

  const rows = await db().transaction.findMany({
    where: {
      userId,
      type: "EXPENSE",
      occurredAt: { gte: start, lte: end },
      OR: [
        { statementId: statement.id },
        { statementId: null, paymentMethod: "CREDIT_CARD" },
      ],
    },
    include: { category: true },
    orderBy: { occurredAt: "desc" },
  });
  return rows.map(mapTransaction);
}

export type ResetFinancialCounts = {
  transactions: number;
  debts: number;
  recurring: number;
  importBatches: number;
  merchantRules: number;
  investments: number;
  snapshots: number;
  creditCardStatements: number;
  refundPocket: number;
  accounts: number;
};

/**
 * Zera somente os dados financeiros do usuário. Preserva conta, segurança,
 * categorias, sessões e auditoria. Executado em transação no Prisma.
 */
export async function resetFinancialData(
  userId: string,
  options?: { includeMerchantRules?: boolean },
): Promise<ResetFinancialCounts> {
  const includeMerchantRules = options?.includeMerchantRules ?? true;

  if (isDemoMode()) {
    const state = await getDemoState();
    if (!state.users.some((user) => user.id === userId)) {
      throw new Error("Conta não encontrada.");
    }
    const counts: ResetFinancialCounts = {
      transactions: state.transactions.length,
      debts: state.debts.length,
      recurring: state.recurring.length,
      importBatches: state.importBatches.length,
      merchantRules: includeMerchantRules ? state.merchantRules.length : 0,
      investments: state.investments.length,
      snapshots: state.monthlySnapshots.length,
      creditCardStatements: state.creditCardStatements.length,
      refundPocket: state.refundPockets.has(userId) ? 1 : 0,
      accounts: state.accounts.filter((account) => account.balance !== 0).length,
    };
    state.transactions = [];
    state.debts = [];
    state.recurring = [];
    state.importBatches = [];
    if (includeMerchantRules) state.merchantRules = [];
    state.investments = [];
    state.monthlySnapshots = [];
    state.creditCardStatements = [];
    state.refundPockets.set(userId, 0);
    for (const account of state.accounts) account.balance = 0;
    return counts;
  }

  return db().$transaction(async (tx) => {
    const pocketBefore = await tx.refundPocket.findUnique({ where: { userId } });
    const accountsWithBalance = await tx.account.count({
      where: { userId, NOT: { balance: 0 } },
    });
    const transactions = await tx.transaction.deleteMany({ where: { userId } });
    const debts = await tx.debt.deleteMany({ where: { userId } });
    const recurring = await tx.recurringExpense.deleteMany({ where: { userId } });
    const importBatches = await tx.importBatch.deleteMany({ where: { userId } });
    const merchantRules = includeMerchantRules
      ? await tx.merchantRule.deleteMany({ where: { userId } })
      : { count: 0 };
    const investments = await tx.investment.deleteMany({ where: { userId } });
    const snapshots = await tx.monthlySnapshot.deleteMany({ where: { userId } });
    const creditCardStatements = await tx.creditCardStatement.deleteMany({ where: { userId } });
    await tx.refundPocket.upsert({
      where: { userId },
      create: { userId, balance: 0 },
      update: { balance: 0 },
    });
    await tx.account.updateMany({ where: { userId }, data: { balance: 0 } });

    return {
      transactions: transactions.count,
      debts: debts.count,
      recurring: recurring.count,
      importBatches: importBatches.count,
      merchantRules: merchantRules.count,
      investments: investments.count,
      snapshots: snapshots.count,
      creditCardStatements: creditCardStatements.count,
      refundPocket: pocketBefore ? 1 : 0,
      accounts: accountsWithBalance,
    };
  });
}

export async function deleteTransaction(userId: string, id: string) {
  if (isDemoMode()) {
    const state = await getDemoState();
    const index = state.transactions.findIndex((t) => t.id === id);
    if (index >= 0) state.transactions.splice(index, 1);
    return index >= 0;
  }
  await db().transaction.delete({ where: { id, userId } });
  return true;
}

function mapInvestment(row: any): Investment {
  return {
    id: row.id,
    name: row.name,
    kind: row.kind,
    principal: n(row.principal),
    currentValue: n(row.currentValue),
    monthlyContribution: n(row.monthlyContribution),
    startedAt: iso(row.startedAt) ?? new Date().toISOString(),
    isActive: Boolean(row.isActive),
  };
}

function mapSnapshot(row: any): MonthlySnapshot {
  return {
    month: row.month,
    income: n(row.income),
    expenses: n(row.expenses),
    freeCashFlow: n(row.freeCashFlow),
    savingsRate: n(row.savingsRate),
    debtBalance: row.debtBalance == null ? null : n(row.debtBalance),
    debtPayments: row.debtPayments == null ? null : n(row.debtPayments),
    investmentBalance: row.investmentBalance == null ? null : n(row.investmentBalance),
    netWorth: row.netWorth == null ? null : n(row.netWorth),
    reserveMonths: row.reserveMonths == null ? null : n(row.reserveMonths),
  };
}

function mapCreditCardStatement(row: any): CreditCardStatement {
  return {
    id: row.id,
    referenceMonth: row.referenceMonth,
    openingDate: iso(row.openingDate) ?? new Date().toISOString(),
    closingDate: iso(row.closingDate) ?? new Date().toISOString(),
    nextClosingDate: iso(row.nextClosingDate),
    dueDate: iso(row.dueDate) ?? new Date().toISOString(),
    totalInvoiceAmount: n(row.totalInvoiceAmount),
    totalPurchasesAmount: n(row.totalPurchasesAmount),
    chargesAmount: n(row.chargesAmount),
    creditLimitTotal: row.creditLimitTotal == null ? null : n(row.creditLimitTotal),
    creditLimitUsed: row.creditLimitUsed == null ? null : n(row.creditLimitUsed),
    creditLimitAvailable: row.creditLimitAvailable == null ? null : n(row.creditLimitAvailable),
    futureInstallmentsTotal:
      row.futureInstallmentsTotal == null ? null : n(row.futureInstallmentsTotal),
  };
}

export async function getAccounts(userId: string): Promise<Account[]> {
  if (isDemoMode()) {
    const state = await getDemoState();
    return state.accounts.map((a) => ({ ...a }));
  }
  const rows = await db().account.findMany({ where: { userId } });
  return rows.map(mapAccount);
}

export async function getDebts(userId: string): Promise<Debt[]> {
  if (isDemoMode()) {
    const state = await getDemoState();
    return state.debts.map((d) => ({ ...d }));
  }
  const rows = await db().debt.findMany({ where: { userId, isActive: true } });
  return rows.map(mapDebt);
}

export async function getRecurring(userId: string): Promise<RecurringExpense[]> {
  if (isDemoMode()) {
    const state = await getDemoState();
    return state.recurring.map((r) => ({ ...r }));
  }
  const rows = await db().recurringExpense.findMany({ where: { userId, isActive: true } });
  return rows.map(mapRecurring);
}

export async function getRefundPocket(userId: string): Promise<number> {
  if (isDemoMode()) {
    const state = await getDemoState();
    return state.refundPockets.get(userId) ?? 0;
  }
  const pocket = await db().refundPocket.findUnique({ where: { userId } });
  if (pocket) return n(pocket.balance);
  await db().refundPocket.create({ data: { userId, balance: 0 } });
  return 0;
}

export async function setRefundPocket(userId: string, balance: number) {
  if (isDemoMode()) {
    const state = await getDemoState();
    state.refundPockets.set(userId, Number(balance.toFixed(2)));
    return Number(balance.toFixed(2));
  }
  const pocket = await db().refundPocket.upsert({
    where: { userId },
    create: { userId, balance },
    update: { balance },
  });
  return n(pocket.balance);
}

export async function getMerchantRules(userId: string) {
  if (isDemoMode()) {
    const state = await getDemoState();
    return state.merchantRules.map((rule) => ({
      merchantKey: rule.merchantKey,
      categorySlug: state.categories.find((c) => c.id === rule.categoryId)?.slug ?? "compras-outros",
      isReimbursable: rule.reimbursable,
      hits: rule.hits,
    }));
  }
  const rows = await db().merchantRule.findMany({
    where: { userId },
    include: { category: true },
    orderBy: { hits: "desc" },
  });
  return rows.map((rule: any) => ({
    merchantKey: rule.merchantKey,
    categorySlug: rule.category?.slug ?? "compras-outros",
    isReimbursable: rule.reimbursable,
    hits: rule.hits,
  }));
}

export async function upsertMerchantRule(
  userId: string,
  data: { merchantKey: string; categorySlug: string; reimbursable: boolean },
) {
  if (isDemoMode()) {
    const state = await getDemoState();
    const category = state.categories.find((c) => c.slug === data.categorySlug);
    const existing = state.merchantRules.find((r) => r.merchantKey === data.merchantKey);
    if (existing) {
      existing.categoryId = category?.id ?? existing.categoryId;
      existing.reimbursable = data.reimbursable;
      existing.hits += 1;
    } else {
      state.merchantRules.push({
        id: `rule-${randomUUID()}`,
        merchantKey: data.merchantKey,
        categoryId: category?.id ?? null,
        reimbursable: data.reimbursable,
        hits: 1,
      });
    }
    return;
  }
  const client = db();
  const category = await client.category.findFirst({ where: { userId, slug: data.categorySlug } });
  await client.merchantRule.upsert({
    where: { userId_merchantKey: { userId, merchantKey: data.merchantKey } },
    create: {
      userId,
      merchantKey: data.merchantKey,
      categoryId: category?.id ?? null,
      reimbursable: data.reimbursable,
    },
    update: {
      categoryId: category?.id ?? null,
      reimbursable: data.reimbursable,
      hits: { increment: 1 },
    },
  });
}

export type ImportSyncInput = {
  documentType?: ImportDocumentType | null;
  metadata?: DocumentMetadata | null;
  rows?: Array<{ description: string; amount: number; type?: TransactionType }>;
  /** Evita duplicar o contrato quando `contracts` explícitos foram enviados. */
  skipFinancingDebt?: boolean;
};

export type ImportSyncResult = {
  accountUpdated: boolean;
  accountBalance: number | null;
  overdraftLimit: number | null;
  recurringUpserted: number;
  debtsCreated: number;
  debtsUpdated: number;
  cardPaymentsReconciled: number;
  creditCardStatementId: string | null;
};

type CardStatementPlan = {
  referenceMonth: string;
  openingDate: string;
  closingDate: string;
  nextClosingDate: string | null;
  dueDate: string;
  totalInvoiceAmount: number;
  totalPurchasesAmount: number;
  chargesAmount: number;
  creditLimitTotal: number | null;
  creditLimitUsed: number | null;
  creditLimitAvailable: number | null;
  futureInstallmentsTotal: number | null;
};

type SyncPlan = {
  account: { balance?: number; overdraftLimit?: number } | null;
  recurring: Array<{
    name: string;
    amount: number;
    categorySlug: string;
    alertLevel: "review" | "cut" | "keep";
  }>;
  debts: DebtInput[];
  reconcileCardPayment: number | null;
  cardStatement: CardStatementPlan | null;
};

function deriveOpeningFromClosing(closingDate: string): string {
  const date = new Date(`${closingDate}T12:00:00`);
  const day = date.getDate();
  date.setMonth(date.getMonth() - 1);
  date.setDate(day + 1);
  return date.toISOString().slice(0, 10);
}

function buildCardStatementPlan(card: NonNullable<DocumentMetadata["creditCard"]>): CardStatementPlan | null {
  const closingDate = card.closingDate ?? card.dueDate ?? null;
  if (!closingDate) return null;
  const dueDate = card.dueDate ?? closingDate;
  const openingDate = card.openingDate ?? deriveOpeningFromClosing(closingDate);
  const invoice = round2(card.invoiceTotal ?? 0);
  const purchases = round2(card.totalPurchasesAmount ?? invoice);
  return {
    referenceMonth: closingDate.slice(0, 7),
    openingDate,
    closingDate,
    nextClosingDate: card.nextClosingDate ?? null,
    dueDate,
    totalInvoiceAmount: invoice,
    totalPurchasesAmount: purchases,
    chargesAmount: round2(card.chargesAmount ?? Math.max(0, invoice - purchases)),
    creditLimitTotal: card.creditLimitTotal ?? card.creditLimit ?? null,
    creditLimitUsed: card.creditLimitUsed ?? null,
    creditLimitAvailable: card.creditLimitAvailable ?? null,
    futureInstallmentsTotal:
      card.futureInstallmentsTotal ?? card.futureCommitted ?? null,
  };
}

const round2 = (value: number) => Number(value.toFixed(2));

function isCardPaymentDescription(description: string) {
  const normalized = normalizeText(description);
  return normalized.includes("pagamento") && (normalized.includes("fatura") || normalized.includes("cartao"));
}

function matchesInvoicePayment(amount: number, invoiceTotal: number) {
  if (!Number.isFinite(invoiceTotal) || invoiceTotal <= 0) return false;
  return Math.abs(amount - invoiceTotal) <= Math.max(0.05, invoiceTotal * 0.02);
}

function buildImportSyncPlan(input: ImportSyncInput): SyncPlan {
  const plan: SyncPlan = {
    account: null,
    recurring: [],
    debts: [],
    reconcileCardPayment: null,
    cardStatement: null,
  };
  const documentType = input.documentType;
  const metadata = input.metadata;
  if (!documentType || !metadata) return plan;

  const addRecurring = (name: string, amount: number, categorySlug: string) => {
    if (!Number.isFinite(amount) || amount <= 0) return;
    const key = normalizeText(name);
    if (plan.recurring.some((item) => normalizeText(item.name) === key)) return;
    plan.recurring.push({ name, amount: round2(amount), categorySlug, alertLevel: "review" });
  };

  if (documentType === "BANK_STATEMENT" && metadata.bank) {
    const bank = metadata.bank;
    const account: { balance?: number; overdraftLimit?: number } = {};
    if (typeof bank.closingBalance === "number") account.balance = round2(bank.closingBalance);
    if (typeof bank.overdraftLimit === "number" && bank.overdraftLimit > 0) {
      account.overdraftLimit = round2(bank.overdraftLimit);
    }
    if (Object.keys(account).length > 0) plan.account = account;

    addRecurring("Seguros bancários", bank.insurance, "seguros-taxas-assinaturas");
    addRecurring("Assinaturas e serviços", bank.subscriptions, "seguros-taxas-assinaturas");
    const otherAutoDebits = bank.autoDebits - bank.insurance - bank.subscriptions;
    addRecurring("Débitos automáticos", otherAutoDebits, "seguros-taxas-assinaturas");

    const donations = (input.rows ?? []).reduce((acc, row) => {
      if (row.type === "INCOME") return acc;
      const description = normalizeText(row.description);
      return /doa|dizimo|contribuicao/.test(description) ? acc + row.amount : acc;
    }, 0);
    addRecurring("Doações recorrentes", donations, "compras-outros");
  }

  if (documentType === "PAYSLIP" && metadata.payslip) {
    const loans = metadata.payslip.payrollLoans ?? 0;
    if (loans > 0) {
      const monthlyRate = 0.02;
      plan.debts.push({
        name: "Empréstimo consignado (folha)",
        kind: "PAYROLL_LOAN",
        outstandingBalance: round2(loans * 12),
        payoffBalance: round2(loans * 12),
        onTimeBalance: round2(loans * 12),
        installmentAmount: round2(loans),
        monthlyRate,
        totalInstallments: 12,
        paidInstallments: 0,
        cetMonthly: monthlyRate,
        cetAnnual: Number((Math.pow(1 + monthlyRate, 12) - 1).toFixed(6)),
      });
    }
  }

  if (documentType === "CREDIT_CARD" && metadata.creditCard) {
    const card = metadata.creditCard;
    const total = round2((card.invoiceTotal ?? 0) + (card.futureCommitted ?? 0));
    if (total > 0) {
      const monthlyRate = card.cetMonthly ?? 0.08;
      plan.reconcileCardPayment = card.invoiceTotal > 0 ? card.invoiceTotal : total;
      plan.cardStatement = buildCardStatementPlan(card);
      plan.debts.push({
        name: "Fatura de cartão de crédito",
        kind: "CREDIT_CARD",
        outstandingBalance: total,
        payoffBalance: total,
        onTimeBalance: total,
        installmentAmount:
          card.installmentTotal && card.installmentTotal > 0 ? round2(card.installmentTotal) : total,
        monthlyRate,
        totalInstallments: null,
        paidInstallments: 0,
        creditLimit: card.creditLimit ?? null,
        cetMonthly: monthlyRate,
        cetAnnual:
          card.cetAnnual ?? Number((Math.pow(1 + monthlyRate, 12) - 1).toFixed(6)),
      });
    }
  }

  if (
    (documentType === "FINANCING_VEHICLE" || documentType === "FINANCING_REAL_ESTATE") &&
    metadata.financing &&
    !input.skipFinancingDebt
  ) {
    const financing = metadata.financing;
    const remaining =
      financing.totalInstallments !== null && financing.paidInstallments !== null
        ? Math.max(0, financing.totalInstallments - financing.paidInstallments)
        : null;
    const present =
      financing.payoffBalance ??
      financing.onTimeBalance ??
      (financing.installment !== null && remaining !== null
        ? round2(financing.installment * remaining)
        : 0);
    if (present > 0 || financing.installment !== null) {
      const monthlyRate = financing.cetMonthly ?? financing.monthlyRate ?? 0;
      plan.debts.push({
        name:
          documentType === "FINANCING_REAL_ESTATE"
            ? "Financiamento imobiliário importado"
            : "Financiamento de veículo importado",
        kind: documentType === "FINANCING_REAL_ESTATE" ? "REAL_ESTATE" : "VEHICLE",
        outstandingBalance: round2(present),
        payoffBalance: financing.payoffBalance ?? round2(present),
        onTimeBalance: financing.onTimeBalance ?? round2(present),
        installmentAmount: financing.installment ?? null,
        monthlyRate,
        totalInstallments: financing.totalInstallments ?? null,
        paidInstallments: financing.paidInstallments ?? 0,
        amortizationSystem: financing.system ?? null,
        cetMonthly: financing.cetMonthly ?? null,
        cetAnnual: financing.cetAnnual ?? null,
      });
    }
  }

  return plan;
}

async function applySyncPlanPrisma(client: any, userId: string, plan: SyncPlan): Promise<ImportSyncResult> {
  let accountBalance: number | null = null;
  let overdraftLimit: number | null = null;
  let accountUpdated = false;

  if (plan.account) {
    let account = await client.account.findFirst({
      where: { userId },
      orderBy: { createdAt: "asc" },
    });
    if (!account) {
      account = await client.account.create({
        data: {
          userId,
          name: "Conta principal",
          kind: "checking",
          balance: plan.account.balance ?? 0,
          overdraftLimit: plan.account.overdraftLimit ?? null,
          monthlyRate: 0.08,
        },
      });
    } else {
      account = await client.account.update({
        where: { id: account.id },
        data: {
          ...(plan.account.balance !== undefined ? { balance: plan.account.balance } : {}),
          ...(plan.account.overdraftLimit !== undefined
            ? { overdraftLimit: plan.account.overdraftLimit }
            : {}),
        },
      });
    }
    accountBalance = Number(account.balance);
    overdraftLimit = account.overdraftLimit == null ? null : Number(account.overdraftLimit);
    accountUpdated = true;
  }

  for (const item of plan.recurring) {
    const category = await client.category.findFirst({
      where: { userId, slug: item.categorySlug },
    });
    const existing = await client.recurringExpense.findFirst({
      where: { userId, name: { equals: item.name, mode: "insensitive" } },
    });
    if (existing) {
      await client.recurringExpense.update({
        where: { id: existing.id },
        data: {
          amount: item.amount,
          isActive: true,
          alertLevel: item.alertLevel,
          frequency: "monthly",
          categoryId: category?.id ?? existing.categoryId,
        },
      });
    } else {
      await client.recurringExpense.create({
        data: {
          userId,
          name: item.name,
          amount: item.amount,
          frequency: "monthly",
          alertLevel: item.alertLevel,
          categoryId: category?.id ?? null,
        },
      });
    }
  }

  let debtsCreated = 0;
  let debtsUpdated = 0;
  for (const input of plan.debts) {
    const existing = await client.debt.findFirst({
      where: { userId, isActive: true, kind: input.kind },
      orderBy: { createdAt: "asc" },
    });
    const data = {
      name: input.name,
      kind: input.kind,
      outstandingBalance: input.outstandingBalance,
      payoffBalance: input.payoffBalance ?? null,
      onTimeBalance: input.onTimeBalance ?? null,
      installmentAmount: input.installmentAmount ?? null,
      monthlyRate: input.monthlyRate,
      totalInstallments: input.totalInstallments ?? null,
      paidInstallments: input.paidInstallments ?? 0,
      creditLimit: input.creditLimit ?? null,
      amortizationSystem: input.amortizationSystem ?? null,
      cetMonthly: input.cetMonthly ?? null,
      cetAnnual: input.cetAnnual ?? null,
    };
    if (existing) {
      await client.debt.update({ where: { id: existing.id }, data });
      debtsUpdated += 1;
    } else {
      await client.debt.create({ data: { userId, ...data } });
      debtsCreated += 1;
    }
  }

  let cardPaymentsReconciled = 0;
  if (plan.reconcileCardPayment) {
    const candidates = await client.transaction.findMany({
      where: { userId, type: "EXPENSE" },
      select: { id: true, description: true, amount: true },
    });
    const ids = candidates
      .filter(
        (row: any) =>
          isCardPaymentDescription(row.description) &&
          matchesInvoicePayment(Number(row.amount), plan.reconcileCardPayment!),
      )
      .map((row: any) => row.id);
    if (ids.length > 0) {
      await client.transaction.updateMany({
        where: { id: { in: ids } },
        data: { type: "TRANSFER", isReimbursable: false, reimbursementStatus: "NONE" },
      });
      cardPaymentsReconciled = ids.length;
    }
  }

  let creditCardStatementId: string | null = null;
  if (plan.cardStatement) {
    const statementData = {
      openingDate: new Date(`${plan.cardStatement.openingDate}T12:00:00`),
      closingDate: new Date(`${plan.cardStatement.closingDate}T12:00:00`),
      nextClosingDate: plan.cardStatement.nextClosingDate
        ? new Date(`${plan.cardStatement.nextClosingDate}T12:00:00`)
        : null,
      dueDate: new Date(`${plan.cardStatement.dueDate}T12:00:00`),
      totalInvoiceAmount: plan.cardStatement.totalInvoiceAmount,
      totalPurchasesAmount: plan.cardStatement.totalPurchasesAmount,
      chargesAmount: plan.cardStatement.chargesAmount,
      creditLimitTotal: plan.cardStatement.creditLimitTotal,
      creditLimitUsed: plan.cardStatement.creditLimitUsed,
      creditLimitAvailable: plan.cardStatement.creditLimitAvailable,
      futureInstallmentsTotal: plan.cardStatement.futureInstallmentsTotal,
    };
    const statement = await client.creditCardStatement.upsert({
      where: {
        userId_referenceMonth: {
          userId,
          referenceMonth: plan.cardStatement.referenceMonth,
        },
      },
      create: {
        userId,
        referenceMonth: plan.cardStatement.referenceMonth,
        ...statementData,
      },
      update: statementData,
    });
    creditCardStatementId = statement.id;

    const end = new Date(`${plan.cardStatement.closingDate}T23:59:59`);
    await client.transaction.updateMany({
      where: {
        userId,
        type: "EXPENSE",
        paymentMethod: "CREDIT_CARD",
        occurredAt: { lte: end },
        OR: [{ statementId: null }, { statementId: statement.id }],
      },
      data: { statementId: statement.id, paymentMethod: "CREDIT_CARD" },
    });
  }

  return {
    accountUpdated,
    accountBalance,
    overdraftLimit,
    recurringUpserted: plan.recurring.length,
    debtsCreated,
    debtsUpdated,
    cardPaymentsReconciled,
    creditCardStatementId,
  };
}

/**
 * Sincroniza as entidades que alimentam o Dashboard após uma importação.
 * No Prisma roda em transação; no modo demo altera o estado em memória.
 */
export async function syncEntitiesFromImport(
  userId: string,
  input: ImportSyncInput,
): Promise<ImportSyncResult> {
  const plan = buildImportSyncPlan(input);

  if (isDemoMode()) {
    const state = await getDemoState();
    if (!state.users.some((user) => user.id === userId)) {
      throw new Error("Conta não encontrada.");
    }

    let account = state.accounts.find((item) => item.kind === "checking") ?? state.accounts[0];
    let accountBalance: number | null = null;
    let overdraftLimit: number | null = null;
    if (plan.account) {
      if (!account) {
        account = {
          id: `acc-${randomUUID()}`,
          name: "Conta principal",
          kind: "checking",
          balance: plan.account.balance ?? 0,
          overdraftLimit: plan.account.overdraftLimit ?? null,
          monthlyRate: 0.08,
        };
        state.accounts.push(account);
      } else {
        if (plan.account.balance !== undefined) account.balance = plan.account.balance;
        if (plan.account.overdraftLimit !== undefined) {
          account.overdraftLimit = plan.account.overdraftLimit;
        }
      }
      accountBalance = account.balance;
      overdraftLimit = account.overdraftLimit;
    }

    for (const item of plan.recurring) {
      const key = normalizeText(item.name);
      const category = state.categories.find((c) => c.slug === item.categorySlug);
      const existing = state.recurring.find((r) => normalizeText(r.name) === key);
      if (existing) {
        existing.amount = item.amount;
        existing.isActive = true;
        existing.alertLevel = item.alertLevel;
        existing.categoryId = category?.id ?? existing.categoryId;
      } else {
        state.recurring.push({
          id: `rec-${randomUUID()}`,
          name: item.name,
          amount: item.amount,
          frequency: "monthly",
          alertLevel: item.alertLevel,
          categoryId: category?.id ?? null,
          isActive: true,
        });
      }
    }

    let debtsCreated = 0;
    let debtsUpdated = 0;
    for (const input of plan.debts) {
      const existing = state.debts.find((d) => d.isActive && d.kind === input.kind);
      const data = {
        name: input.name,
        kind: input.kind,
        outstandingBalance: input.outstandingBalance,
        payoffBalance: input.payoffBalance ?? null,
        onTimeBalance: input.onTimeBalance ?? null,
        installmentAmount: input.installmentAmount ?? null,
        monthlyRate: input.monthlyRate,
        totalInstallments: input.totalInstallments ?? null,
        paidInstallments: input.paidInstallments ?? 0,
        creditLimit: input.creditLimit ?? null,
        amortizationSystem: input.amortizationSystem ?? null,
        cetMonthly: input.cetMonthly ?? null,
        cetAnnual: input.cetAnnual ?? null,
        isActive: true,
      };
      if (existing) {
        Object.assign(existing, data);
        debtsUpdated += 1;
      } else {
        state.debts.push({ id: `debt-${randomUUID()}`, ...data });
        debtsCreated += 1;
      }
    }

    let cardPaymentsReconciled = 0;
    if (plan.reconcileCardPayment) {
      for (const transaction of state.transactions) {
        if (
          transaction.type === "EXPENSE" &&
          isCardPaymentDescription(transaction.description) &&
          matchesInvoicePayment(transaction.amount, plan.reconcileCardPayment)
        ) {
          transaction.type = "TRANSFER";
          transaction.isReimbursable = false;
          transaction.reimbursementStatus = "NONE";
          cardPaymentsReconciled += 1;
        }
      }
    }

    let creditCardStatementId: string | null = null;
    if (plan.cardStatement) {
      const existingStatement = state.creditCardStatements.find(
        (statement) => statement.referenceMonth === plan.cardStatement!.referenceMonth,
      );
      const statement: CreditCardStatement = {
        id: existingStatement?.id ?? `statement-${randomUUID()}`,
        referenceMonth: plan.cardStatement.referenceMonth,
        openingDate: `${plan.cardStatement.openingDate}T12:00:00.000Z`,
        closingDate: `${plan.cardStatement.closingDate}T12:00:00.000Z`,
        nextClosingDate: plan.cardStatement.nextClosingDate
          ? `${plan.cardStatement.nextClosingDate}T12:00:00.000Z`
          : null,
        dueDate: `${plan.cardStatement.dueDate}T12:00:00.000Z`,
        totalInvoiceAmount: plan.cardStatement.totalInvoiceAmount,
        totalPurchasesAmount: plan.cardStatement.totalPurchasesAmount,
        chargesAmount: plan.cardStatement.chargesAmount,
        creditLimitTotal: plan.cardStatement.creditLimitTotal,
        creditLimitUsed: plan.cardStatement.creditLimitUsed,
        creditLimitAvailable: plan.cardStatement.creditLimitAvailable,
        futureInstallmentsTotal: plan.cardStatement.futureInstallmentsTotal,
      };
      if (existingStatement) Object.assign(existingStatement, statement);
      else state.creditCardStatements.push(statement);
      creditCardStatementId = statement.id;

      const end = new Date(statement.closingDate);
      end.setHours(23, 59, 59, 999);
      for (const transaction of state.transactions) {
        const date = new Date(transaction.occurredAt);
        if (
          transaction.type === "EXPENSE" &&
          transaction.paymentMethod === "CREDIT_CARD" &&
          date <= end &&
          (!transaction.statementId || transaction.statementId === statement.id)
        ) {
          transaction.statementId = statement.id;
          transaction.paymentMethod = "CREDIT_CARD";
        }
      }
    }

    return {
      accountUpdated: Boolean(plan.account),
      accountBalance,
      overdraftLimit,
      recurringUpserted: plan.recurring.length,
      debtsCreated,
      debtsUpdated,
      cardPaymentsReconciled,
      creditCardStatementId,
    };
  }

  return db().$transaction(async (tx) => applySyncPlanPrisma(tx, userId, plan));
}

export async function createImportBatch(
  userId: string,
  data: {
    rows: number;
    source: ImportSource;
    documentType?: ImportDocumentType | null;
    metadata?: Record<string, unknown> | null;
  },
) {
  if (isDemoMode()) {
    const state = await getDemoState();
    state.importBatches.unshift({
      id: `batch-${randomUUID()}`,
      userId,
      rows: data.rows,
      source: data.source,
      documentType: data.documentType ?? null,
      metadata: data.metadata ?? null,
      createdAt: new Date().toISOString(),
    });
    return;
  }
  await db().importBatch.create({
    data: {
      userId,
      rows: data.rows,
      source: data.source as any,
      documentType: (data.documentType ?? null) as any,
      metadata: (data.metadata ?? null) as any,
    },
  });
}

export type ImportSummary = {
  documentType: ImportDocumentType;
  metadata: Record<string, unknown>;
};

/**
 * Recupera o último lote importado com metadados agregados (sem PII) para
 * enriquecer o Parecer do Consultor.
 */
export async function getLatestImportSummary(userId: string): Promise<ImportSummary | null> {
  if (isDemoMode()) {
    const state = await getDemoState();
    const batch = state.importBatches.find((item) => item.userId === userId && item.documentType);
    if (!batch?.documentType) return null;
    return {
      documentType: batch.documentType as ImportDocumentType,
      metadata: batch.metadata ?? {},
    };
  }

  const row = await db().importBatch.findFirst({
    where: { userId, documentType: { not: null } },
    orderBy: { createdAt: "desc" },
    select: { documentType: true, metadata: true },
  });
  if (!row?.documentType) return null;
  return {
    documentType: row.documentType as ImportDocumentType,
    metadata: (row.metadata as Record<string, unknown> | null) ?? {},
  };
}

export async function addAuditLog(data: {
  userId?: string | null;
  action: string;
  ipHash?: string | null;
  metadata?: Record<string, unknown>;
}) {
  if (isDemoMode()) {
    const state = await getDemoState();
    state.auditLogs.unshift({
      id: `audit-${randomUUID()}`,
      userId: data.userId ?? null,
      action: data.action,
      ipHash: data.ipHash ?? null,
      metadata: data.metadata ?? null,
      createdAt: new Date().toISOString(),
    });
    return;
  }
  await db().auditLog.create({
    data: {
      userId: data.userId ?? null,
      action: data.action,
      ipHash: data.ipHash ?? null,
      metadata: data.metadata as any,
    },
  });
}

function dashboardMonths(transactions: Transaction[], referenceMonth: string) {
  const currentMonth = monthKey(new Date());
  const months = new Set(
    transactions
      .map((transaction) => monthKey(transaction.occurredAt))
      .filter((month) => month <= currentMonth),
  );
  months.add(referenceMonth);
  return Array.from(months).sort((a, b) => b.localeCompare(a));
}

export async function getDashboardData(
  userId: string,
  options?: { month?: string; range?: "current" | "last"; days?: number },
): Promise<DashboardData> {
  const period = resolveBankPeriod(options);
  if (isDemoMode()) {
    const state = await getDemoState();
    const user = state.users.find((u) => u.id === userId) ?? state.users[0];
    const transactions = state.transactions.slice().sort((a, b) => b.occurredAt.localeCompare(a.occurredAt));
    const refundPocket = state.refundPockets.get(user?.id ?? userId) ?? 0;
    const investments = state.investments.filter((investment) => investment.isActive);
    const metrics = computeMetrics({
      transactions,
      debts: state.debts,
      accounts: state.accounts,
      recurring: state.recurring,
      refundPocket,
      investments,
    });
    const periodRows = filterPeriodTransactions(transactions, period);
    const periodSummary = summarizeTransactions(periodRows);
    const referenceMonth = period.month ?? period.end.slice(0, 7);
    return {
      user: toAppUser(user),
      metrics,
      transactions,
      categories: state.categories,
      accounts: state.accounts,
      debts: state.debts,
      recurring: state.recurring,
      refundPocket,
      referenceMonth,
      availableMonths: dashboardMonths(transactions, referenceMonth),
      period,
      periodSummary,
      periodTransactions: periodRows,
      series: {
        byCategory: buildCategoryBreakdownFor(periodRows, state.categories),
        cashflow: buildPeriodCashflow(periodRows),
        debtCurve: buildDebtCurve(state.debts),
      },
      isDemo: true,
    };
  }

  const client = db();
  const [user, transactions, categories, accounts, debts, recurring, pocket, investments] =
    await Promise.all([
      client.user.findUnique({ where: { id: userId } }),
      client.transaction.findMany({
        where: { userId },
        include: { category: true },
        orderBy: { occurredAt: "desc" },
        take: 500,
      }),
      client.category.findMany({ where: { userId }, orderBy: { name: "asc" } }),
      client.account.findMany({ where: { userId } }),
      client.debt.findMany({ where: { userId, isActive: true } }),
      client.recurringExpense.findMany({ where: { userId, isActive: true } }),
      client.refundPocket.findUnique({ where: { userId } }),
      client.investment.findMany({ where: { userId, isActive: true } }),
    ]);

  if (!user) throw new Error("Usuário não encontrado.");

  const mappedTransactions = transactions.map(mapTransaction);
  const mappedCategories = categories.map(mapCategory);
  const mappedDebts = debts.map(mapDebt);
  const mappedAccounts = accounts.map(mapAccount);
  const mappedRecurring = recurring.map(mapRecurring);
  const refundPocket = n(pocket?.balance);

  const metrics = computeMetrics({
    transactions: mappedTransactions,
    debts: mappedDebts,
    accounts: mappedAccounts,
    recurring: mappedRecurring,
    refundPocket,
    investments: investments.map(mapInvestment),
  });
  const periodRows = filterPeriodTransactions(mappedTransactions, period);
  const periodSummary = summarizeTransactions(periodRows);
  const referenceMonth = period.month ?? period.end.slice(0, 7);

  return {
    user: mapPrismaUser(user),
    metrics,
    transactions: mappedTransactions,
    categories: mappedCategories,
    accounts: mappedAccounts,
    debts: mappedDebts,
    recurring: mappedRecurring,
    refundPocket,
    referenceMonth,
    availableMonths: dashboardMonths(mappedTransactions, referenceMonth),
    period,
    periodSummary,
    periodTransactions: periodRows,
    series: {
      byCategory: buildCategoryBreakdownFor(periodRows, mappedCategories),
      cashflow: buildPeriodCashflow(periodRows),
      debtCurve: buildDebtCurve(mappedDebts),
    },
    isDemo: false,
  };
}

export async function exportUserData(userId: string) {
  const [
    user,
    categories,
    transactions,
    accounts,
    debts,
    recurring,
    refundPocket,
    merchantRules,
    investments,
    monthlySnapshots,
    creditCardStatements,
  ] = await Promise.all([
    findUserById(userId),
    getCategories(userId),
    getTransactions(userId, { limit: 5000 }),
    getAccounts(userId),
    getDebts(userId),
    getRecurring(userId),
    getRefundPocket(userId),
    getMerchantRules(userId),
    getInvestments(userId),
    getMonthlySnapshots(userId, 120),
    getCreditCardStatements(userId, 24),
  ]);

  if (!user) throw new Error("Conta não encontrada.");

  return {
    exportedAt: new Date().toISOString(),
    formatVersion: 2,
    user: {
      id: user.id,
      firstName: user.firstName,
      email: user.email,
      emailVerified: user.emailVerified,
      twoFactorEnabled: user.twoFactorEnabled,
      createdAt: user.createdAt,
    },
    refundPocket,
    categories,
    transactions,
    accounts,
    debts,
    recurring,
    merchantRules,
    investments,
    monthlySnapshots,
    creditCardStatements,
  };
}

export async function getAdminStats() {
  if (isDemoMode()) {
    const state = await getDemoState();
    return { users: state.users.length, transactions: state.transactions.length };
  }
  const [users, transactions] = await Promise.all([db().user.count(), db().transaction.count()]);
  return { users, transactions };
}
