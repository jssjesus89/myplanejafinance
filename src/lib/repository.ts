import { logFailure } from "@/lib/logger";
import { randomUUID } from "node:crypto";
import { Prisma } from "@prisma/client";
import { DEFAULT_CATEGORIES, MONTHLY_REFERENCE } from "@/lib/constants";
import { decryptSensitive, encryptSensitive } from "@/lib/crypto";
import { civilDateToNoonUtc, deriveCycleOpeningDate } from "@/lib/date";
import {
  correlateImportItems,
  extractRubricCode,
  makeMetadataDiffEntry,
  resolveImportDocumentStatus,
  roundDiffMoney,
  transactionCleanFingerprint,
  type DiffExistingTransaction,
  type DiffNewItem,
  type FinancingContractSnapshot,
  type ImportDiffCounts,
  type ImportDiffItem,
  type ImportDocumentStatus,
  type ImportDuplicateMatch,
  type ImportDuplicateSummary,
  type ImportMetadataDiffEntry,
} from "@/lib/import/diff";
import {
  categorize,
  inferScopeWithReason,
  normalizeMerchantKey,
} from "@/lib/categorizer";
import {
  buildCategoryBreakdownFor,
  buildDebtCurve,
  computeMetrics,
} from "@/lib/finance";
import {
  buildPeriodCashflow,
  periodActivityTransactions,
  periodTransactions as filterPeriodTransactions,
  resolveBankPeriod,
  summarizeTransactions,
} from "@/lib/finance/periods";
import {
  buildMonthHistory,
  buildPeriodComparison,
  isRetroactiveMonth,
} from "@/lib/finance/history";
import { payslipDeductionCategorySlug } from "@/lib/finance/labor-law";
import { isAdvanceRubric, summarizePayslipItems } from "@/lib/finance/payslip";
import {
  inferPaymentMethod,
  normalizePaymentMethod,
} from "@/lib/finance/payment-method";
import {
  effectiveTransactionScope,
  needsPocketReversal,
  resolveScopeFields,
} from "@/lib/finance/scope";
import {
  CROSS_ACCOUNT_TRANSFER_NOTE,
  findCrossAccountTransferPairs,
  isCardPaymentDescription,
  matchCardPaymentToStatement,
  type CardPaymentStatementMatch,
  type CardStatementPaymentCandidate,
} from "@/lib/import/reconcile";
import {
  SALARY_RECONCILED_NOTE,
  hasActiveTypeLinks,
  isAutomatedReconciliationNote,
  transactionTypeLinkKinds,
  type TransactionTypeLinkKind,
} from "@/lib/reconciliation-display";
import {
  findFallbackCategory,
  isCategoryKindCompatible,
  oppositeTypeAfterUnlink,
} from "@/lib/finance/type-change";
import { nextAccountAlias, nextAccountSortOrder } from "@/lib/accounts/alias";
import {
  computeAccountFingerprintHash,
  normalizeAccountMatchKey,
} from "@/lib/accounts/privacy";
import {
  activeAccountsSorted,
  buildAccountsConsolidatedReport,
  summarizeConsolidatedAccounts,
  toPublicAccountDto,
  type AccountsConsolidatedSummary,
  type PublicAccountDto,
} from "@/lib/accounts/consolidated";
import {
  confidenceSeverity,
  detectDuplicateGroups,
  detectIntraBatchDuplicates,
  duplicateCandidateFromRowId,
  findDuplicateMatches,
  isIntraBatchDuplicateForRow,
  moneyToCents,
  pairKey,
  summarizeDuplicateGroups,
  type DuplicateCandidate,
  type DuplicateConfidence,
  type DuplicateGroup,
  type DuplicateGroupItem,
  type DuplicateInstitutionRule,
  type DuplicateKeepReason,
  type DuplicateLinkKind,
  type DuplicateReason,
  type DuplicateSummary,
} from "@/lib/transactions/duplicates";
import { sanitizeLegacyImportMetadata } from "@/lib/import/metadata";
import { sanitizeDescription } from "@/lib/sanitizer";
import { env } from "@/lib/env";
import { hashLoginEmail } from "@/lib/auth/login-lock-hash";
import {
  GLOBAL_LOCK_MS,
  LOGIN_GLOBAL_BACKOFF_MS,
  LOGIN_GLOBAL_FAILURE_THRESHOLD,
  LOGIN_GLOBAL_FAILURE_WINDOW_MS,
  LOGIN_FAILURE_LOCK_TTL_MS,
  LOGIN_HARD_CAP_MS,
  LOGIN_WINDOW_MS,
  clearExpiredLock,
  evaluateLockDeadline,
  isLockActive,
  isLoginWindowExpired,
  isStaleLoginFailureLock,
  nextFailureState,
  nextPairFailureState,
} from "@/lib/auth/login-lock";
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
  PaymentMethod,
  Payslip,
  PayslipItem,
  PayslipItemKind,
  PayslipKind,
  PayslipLoan,
  RecurringExpense,
  ReimbursementStatus,
  Transaction,
  TransactionScope,
  TransactionType,
} from "@/lib/types";
import type { PayslipLoanItem, PayslipMetadata, PayslipRubricItem } from "@/lib/import/types";
import { normalizeText, monthKey } from "@/lib/utils";
import { normalizeLocale } from "@/lib/i18n/config";

/**
 * Modo demo é single-tenant/compartilhado (memória) e só é permitido em
 * dev/test ou E2E local explícito; `env.demoMode` aplica a guarda de escopo.
 */
export const isDemoMode = () => env.demoMode;

export type UserRecord = AppUser & {
  passwordHash: string;
  failedLoginAttempts: number;
  lockedUntil: string | null;
  sessionVersion: number;
  twoFactorSecret: string | null;
  totpLastUsedCounter?: number | null;
};

/** Versão monotônica (ms) para optimistic locking no modo demo. */
function nextUpdatedAt(previous?: string | null): string {
  const previousMs = previous ? Date.parse(previous) : Number.NaN;
  let now = Date.now();
  if (Number.isFinite(previousMs) && now <= previousMs) now = previousMs + 1;
  return new Date(now).toISOString();
}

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
    locale: normalizeLocale(user.locale ?? "pt-BR"),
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
    keywords: Array.isArray(category.keywords) ? category.keywords.map(String) : [],
  };
}

function mapTransaction(tx: any): Transaction {
  const paymentMethod = normalizePaymentMethod(tx.paymentMethod);
  const isReimbursable = Boolean(tx.isReimbursable);
  const category = tx.category ? mapCategory(tx.category) : null;
  const scope = effectiveTransactionScope({
    type: tx.type,
    scope: tx.scope ?? null,
    isReimbursable,
    categorySlug: category?.slug ?? null,
    paymentMethod,
  });
  const occurredAt = iso(tx.occurredAt) ?? new Date().toISOString();
  const createdAt = iso(tx.createdAt) ?? new Date().toISOString();
  const cleanFingerprint =
    typeof tx.cleanFingerprint === "string" && tx.cleanFingerprint
      ? tx.cleanFingerprint
      : transactionCleanFingerprint({
          date: occurredAt.slice(0, 10),
          amount: n(tx.amount),
          description: tx.description,
        });
  return {
    id: tx.id,
    type: tx.type,
    description: tx.description,
    merchant: tx.merchant ?? null,
    amount: n(tx.amount),
    occurredAt,
    categoryId: tx.categoryId ?? null,
    category,
    isReimbursable,
    reimbursementStatus: tx.reimbursementStatus ?? "NONE",
    scope,
    installmentCurrent: tx.installmentCurrent ?? null,
    installmentTotal: tx.installmentTotal ?? null,
    source: tx.source ?? "MANUAL",
    paymentMethod,
    statementId: tx.statementId ?? null,
    payslipId: tx.payslipId ?? null,
    accountId: tx.accountId ?? null,
    transferGroupId: tx.transferGroupId ?? null,
    city: tx.city ?? null,
    notes: tx.notesEncrypted ? decryptSensitive(tx.notesEncrypted) : tx.notes ?? null,
    cleanFingerprint,
    manualTypeOverride: Boolean(tx.manualTypeOverride),
    manualAmountOverride: Boolean(tx.manualAmountOverride),
    updatedAt: iso(tx.updatedAt) ?? createdAt,
    createdAt,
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
    externalRef: debt.externalRef ?? null,
    updatedAt: iso(debt.updatedAt) ?? iso(debt.createdAt) ?? undefined,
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
  externalRef?: string | null;
  isActive?: boolean;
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
      isActive: input.isActive ?? true,
      amortizationSystem: input.amortizationSystem ?? null,
      cetMonthly: input.cetMonthly ?? null,
      cetAnnual: input.cetAnnual ?? null,
      externalRef: input.externalRef ?? null,
      updatedAt: new Date().toISOString(),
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
      externalRef: input.externalRef ?? null,
      isActive: input.isActive ?? true,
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
    if (input.externalRef !== undefined) debt.externalRef = input.externalRef;
    if (input.isActive !== undefined) debt.isActive = input.isActive;
    debt.updatedAt = new Date().toISOString();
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
  if (input.externalRef !== undefined) data.externalRef = input.externalRef;
  if (input.isActive !== undefined) data.isActive = input.isActive;

  const row = await db().debt.update({ where: { id, userId }, data });
  return mapDebt(row);
}

function mapAccount(account: any): Account {
  return {
    id: account.id,
    name: account.name,
    kind: account.kind,
    displayAlias: account.displayAlias ?? "Conta 01",
    sortOrder: Number.isFinite(account.sortOrder) ? Number(account.sortOrder) : 1,
    isActive: account.isActive !== false,
    balance: n(account.balance),
    overdraftLimit: account.overdraftLimit == null ? null : n(account.overdraftLimit),
    monthlyRate: n(account.monthlyRate),
    openingBalance: account.openingBalance == null ? null : n(account.openingBalance),
    lastStatementDate: iso(account.lastStatementDate),
    lastBalanceVerified:
      typeof account.lastBalanceVerified === "boolean" ? account.lastBalanceVerified : null,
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
  locale?: string;
}): Promise<UserRecord> {
  const locale = normalizeLocale(data.locale ?? "pt-BR");
  if (isDemoMode()) {
    const user = await createDemoUser({ ...data, locale });
    return mapDemoUser(user);
  }
  const user = await db().user.create({
    data: {
      firstName: data.firstName,
      email: data.email.toLowerCase(),
      passwordHash: data.passwordHash,
      emailVerified: new Date(),
      locale,
      passwordHistory: { create: { passwordHash: data.passwordHash } },
    },
  });
  return mapPrismaUser(user);
}

/** Atualiza a preferência de idioma do usuário (escopo estrito por userId). */
export async function updateUserLocale(userId: string, locale: string): Promise<string | null> {
  const normalized = normalizeLocale(locale);
  if (isDemoMode()) {
    const state = await getDemoState();
    const user = state.users.find((item) => item.id === userId);
    if (!user) return null;
    user.locale = normalized;
    return normalized;
  }
  const existing = await db().user.findUnique({ where: { id: userId }, select: { id: true } });
  if (!existing) return null;
  await db().user.update({ where: { id: userId }, data: { locale: normalized } });
  return normalized;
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

// ---------------------------------------------------------------------------
// Lockout por par (email normalizado, ipHash) — anti account lockout DoS
// ---------------------------------------------------------------------------

export type LoginPairFailureState = {
  attempts: number;
  lockedUntil: string | null;
  lastFailedAt: string | null;
};

export type ResolvedLoginPairFailure = LoginPairFailureState & {
  activeLock: boolean;
  hardCapApplied: boolean;
  rawRemainingMs: number | null;
  remainingMs: number;
  expiredReset: boolean;
  windowReset: boolean;
};

function loginEmailHash(email: string) {
  return hashLoginEmail(email);
}

function emptyResolvedPairFailure(): ResolvedLoginPairFailure {
  return {
    attempts: 0,
    lockedUntil: null,
    lastFailedAt: null,
    activeLock: false,
    hardCapApplied: false,
    rawRemainingMs: null,
    remainingMs: 0,
    expiredReset: false,
    windowReset: false,
  };
}

type PairRowLike = {
  failedAttempts: number;
  lockedUntil: Date | null;
  lastFailedAt: Date | null;
};

type PairResolutionPlan = {
  resolved: Pick<
    ResolvedLoginPairFailure,
    | "activeLock"
    | "hardCapApplied"
    | "rawRemainingMs"
    | "remainingMs"
    | "expiredReset"
    | "windowReset"
  >;
  state: { failedAttempts: number; lockedUntil: Date | null; lastFailedAt: Date };
  mutated: boolean;
};

/**
 * Plano puro de resolução do par antes de validar credenciais:
 * - bloqueio ativo dentro do teto: mantém (sem estender);
 * - bloqueio ativo acima do hard cap (registro corrompido): limita a `now + LOGIN_HARD_CAP_MS`;
 * - bloqueio vencido: zera contador e limpa `lockedUntil` (expiração atômica);
 * - janela vencida sem bloqueio: zera contador antes da nova tentativa.
 */
function planPairResolution(row: PairRowLike, now: number): PairResolutionPlan {
  const nowDate = new Date(now);
  const locked = row.lockedUntil;
  if (locked) {
    const evaluation = evaluateLockDeadline(locked, now, LOGIN_HARD_CAP_MS);
    if (evaluation.active) {
      return {
        resolved: {
          activeLock: true,
          hardCapApplied: evaluation.hardCapApplied,
          rawRemainingMs: evaluation.rawRemainingMs,
          remainingMs: evaluation.remainingMs,
          expiredReset: false,
          windowReset: false,
        },
        state: {
          failedAttempts: row.failedAttempts,
          lockedUntil: evaluation.effectiveLockedUntil,
          lastFailedAt: row.lastFailedAt ?? nowDate,
        },
        mutated: evaluation.hardCapApplied,
      };
    }
    return {
      resolved: {
        activeLock: false,
        hardCapApplied: false,
        rawRemainingMs: evaluation.rawRemainingMs,
        remainingMs: 0,
        expiredReset: true,
        windowReset: true,
      },
      state: { failedAttempts: 0, lockedUntil: null, lastFailedAt: nowDate },
      mutated: true,
    };
  }
  if (row.failedAttempts > 0 && isLoginWindowExpired(row.lastFailedAt, now, LOGIN_WINDOW_MS)) {
    return {
      resolved: {
        activeLock: false,
        hardCapApplied: false,
        rawRemainingMs: null,
        remainingMs: 0,
        expiredReset: false,
        windowReset: true,
      },
      state: { failedAttempts: 0, lockedUntil: null, lastFailedAt: nowDate },
      mutated: true,
    };
  }
  return {
    resolved: {
      activeLock: false,
      hardCapApplied: false,
      rawRemainingMs: null,
      remainingMs: 0,
      expiredReset: false,
      windowReset: false,
    },
    state: {
      failedAttempts: row.failedAttempts,
      lockedUntil: null,
      lastFailedAt: row.lastFailedAt ?? nowDate,
    },
    mutated: false,
  };
}

export async function getLoginPairFailure(
  email: string,
  ipHash: string,
): Promise<LoginPairFailureState | null> {
  const normalizedEmail = loginEmailHash(email);
  if (isDemoMode()) {
    const state = await getDemoState();
    const row = state.loginFailureLocks.find(
      (item) => item.emailHash === normalizedEmail && item.ipHash === ipHash,
    );
    if (!row) return null;
    return {
      attempts: row.failedAttempts,
      lockedUntil: row.lockedUntil,
      lastFailedAt: row.lastFailedAt,
    };
  }
  const row = await db().loginFailureLock.findUnique({
    where: { emailHash_ipHash: { emailHash: normalizedEmail, ipHash } },
  });
  if (!row) return null;
  return {
    attempts: row.failedAttempts,
    lockedUntil: iso(row.lockedUntil),
    lastFailedAt: iso(row.lastFailedAt),
  };
}

/**
 * Resolve o estado do par de forma atômica ANTES de validar a senha:
 * expira bloqueios vencidos, aplica o hard cap em registros corrompidos e
 * reinicia a janela vencida. Se o bloqueio estiver ativo, retorna o prazo
 * efetivo sem incrementar nem estender.
 */
export async function resolveLoginPairFailure(
  email: string,
  ipHash: string,
  now = Date.now(),
): Promise<ResolvedLoginPairFailure> {
  const normalizedEmail = loginEmailHash(email);
  if (isDemoMode()) {
    const state = await getDemoState();
    state.loginFailureLocks = state.loginFailureLocks.filter(
      (item) => !(item.emailHash === normalizedEmail && isStaleLoginFailureLock(item, now)),
    );
    const existing = state.loginFailureLocks.find(
      (item) => item.emailHash === normalizedEmail && item.ipHash === ipHash,
    );
    if (!existing) return emptyResolvedPairFailure();
    const plan = planPairResolution(
      {
        failedAttempts: existing.failedAttempts,
        lockedUntil: existing.lockedUntil ? new Date(existing.lockedUntil) : null,
        lastFailedAt: existing.lastFailedAt ? new Date(existing.lastFailedAt) : null,
      },
      now,
    );
    if (plan.mutated) {
      const isoNow = new Date(now).toISOString();
      existing.failedAttempts = plan.state.failedAttempts;
      existing.lockedUntil = plan.state.lockedUntil ? plan.state.lockedUntil.toISOString() : null;
      existing.lastFailedAt = plan.state.lastFailedAt.toISOString();
      existing.updatedAt = isoNow;
    }
    return {
      attempts: plan.state.failedAttempts,
      lockedUntil: plan.state.lockedUntil ? plan.state.lockedUntil.toISOString() : null,
      lastFailedAt: plan.state.lastFailedAt.toISOString(),
      ...plan.resolved,
    };
  }
  return db().$transaction(async (tx) => {
    const nowDate = new Date(now);
    await tx.loginFailureLock.deleteMany({
      where: {
        emailHash: normalizedEmail,
        lastFailedAt: { lt: new Date(now - LOGIN_FAILURE_LOCK_TTL_MS) },
        OR: [{ lockedUntil: null }, { lockedUntil: { lt: nowDate } }],
      },
    });
    const existing = await tx.loginFailureLock.findUnique({
      where: { emailHash_ipHash: { emailHash: normalizedEmail, ipHash } },
    });
    if (!existing) return emptyResolvedPairFailure();
    const plan = planPairResolution(
      {
        failedAttempts: existing.failedAttempts,
        lockedUntil: existing.lockedUntil,
        lastFailedAt: existing.lastFailedAt,
      },
      now,
    );
    if (plan.mutated) {
      await tx.loginFailureLock.update({
        where: { id: existing.id },
        data: {
          failedAttempts: plan.state.failedAttempts,
          lockedUntil: plan.state.lockedUntil,
          lastFailedAt: plan.state.lastFailedAt,
        },
      });
    }
    return {
      attempts: plan.state.failedAttempts,
      lockedUntil: plan.state.lockedUntil ? plan.state.lockedUntil.toISOString() : null,
      lastFailedAt: plan.state.lastFailedAt.toISOString(),
      ...plan.resolved,
    };
  });
}

export async function markLoginPairFailure(
  email: string,
  ipHash: string,
  now = Date.now(),
): Promise<{
  attempts: number;
  lockedUntil: string | null;
  newlyLocked: boolean;
  hardCapApplied?: boolean;
}> {
  const normalizedEmail = loginEmailHash(email);
  if (isDemoMode()) {
    const state = await getDemoState();
    const existing = state.loginFailureLocks.find(
      (item) => item.emailHash === normalizedEmail && item.ipHash === ipHash,
    );
    const transition = nextPairFailureState(
      {
        failedAttempts: existing?.failedAttempts ?? 0,
        lockedUntil: existing?.lockedUntil ? new Date(existing.lockedUntil) : null,
        lastFailedAt: existing?.lastFailedAt ? new Date(existing.lastFailedAt) : null,
      },
      now,
    );
    const isoNow = new Date(now).toISOString();
    if (transition.activeLock && transition.lockedUntil) {
      const evaluation = evaluateLockDeadline(transition.lockedUntil, now, LOGIN_HARD_CAP_MS);
      const effectiveIso = evaluation.effectiveLockedUntil.toISOString();
      if (existing && evaluation.hardCapApplied) {
        existing.lockedUntil = effectiveIso;
        existing.updatedAt = isoNow;
      }
      return {
        attempts: existing?.failedAttempts ?? transition.attempts,
        lockedUntil: effectiveIso,
        newlyLocked: false,
        hardCapApplied: evaluation.hardCapApplied,
      };
    }
    const nextLockedIso = transition.lockedUntil ? transition.lockedUntil.toISOString() : null;
    if (existing) {
      existing.failedAttempts = transition.attempts;
      existing.lockedUntil = nextLockedIso;
      existing.lastFailedAt = isoNow;
      existing.updatedAt = isoNow;
    } else {
      state.loginFailureLocks.push({
        id: `lfl-${randomUUID()}`,
        emailHash: normalizedEmail,
        ipHash,
        failedAttempts: transition.attempts,
        lockedUntil: nextLockedIso,
        lastFailedAt: isoNow,
        createdAt: isoNow,
        updatedAt: isoNow,
      });
    }
    return {
      attempts: transition.attempts,
      lockedUntil: nextLockedIso,
      newlyLocked: transition.newlyLocked,
      hardCapApplied: false,
    };
  }
  return db().$transaction(async (tx) => {
    const existing = await tx.loginFailureLock.findUnique({
      where: { emailHash_ipHash: { emailHash: normalizedEmail, ipHash } },
    });
    const transition = nextPairFailureState(
      {
        failedAttempts: existing?.failedAttempts ?? 0,
        lockedUntil: existing?.lockedUntil ?? null,
        lastFailedAt: existing?.lastFailedAt ?? null,
      },
      now,
    );
    const nowDate = new Date(now);
    if (transition.activeLock && transition.lockedUntil && existing) {
      const evaluation = evaluateLockDeadline(transition.lockedUntil, now, LOGIN_HARD_CAP_MS);
      if (evaluation.hardCapApplied) {
        await tx.loginFailureLock.update({
          where: { id: existing.id },
          data: { lockedUntil: evaluation.effectiveLockedUntil },
        });
      }
      return {
        attempts: existing.failedAttempts,
        lockedUntil: evaluation.effectiveLockedUntil.toISOString(),
        newlyLocked: false,
        hardCapApplied: evaluation.hardCapApplied,
      };
    }
    const saved = await tx.loginFailureLock.upsert({
      where: { emailHash_ipHash: { emailHash: normalizedEmail, ipHash } },
      create: {
        emailHash: normalizedEmail,
        ipHash,
        failedAttempts: transition.attempts,
        lockedUntil: transition.lockedUntil,
        lastFailedAt: nowDate,
      },
      update: {
        failedAttempts: transition.attempts,
        lockedUntil: transition.lockedUntil,
        lastFailedAt: nowDate,
      },
    });
    return {
      attempts: saved.failedAttempts,
      lockedUntil: iso(saved.lockedUntil),
      newlyLocked: Boolean(saved.lockedUntil),
      hardCapApplied: false,
    };
  });
}

export async function clearLoginPairFailures(email: string, ipHash: string): Promise<void> {
  const normalizedEmail = loginEmailHash(email);
  if (isDemoMode()) {
    const state = await getDemoState();
    state.loginFailureLocks = state.loginFailureLocks.filter(
      (item) => !(item.emailHash === normalizedEmail && item.ipHash === ipHash),
    );
    return;
  }
  await db().loginFailureLock.deleteMany({
    where: { emailHash: normalizedEmail, ipHash },
  });
}

export async function clearLoginFailuresForEmail(email: string): Promise<void> {
  const normalizedEmail = loginEmailHash(email);
  if (isDemoMode()) {
    const state = await getDemoState();
    state.loginFailureLocks = state.loginFailureLocks.filter(
      (item) => item.emailHash !== normalizedEmail,
    );
    return;
  }
  await db().loginFailureLock.deleteMany({ where: { emailHash: normalizedEmail } });
}

/**
 * Rotina de limpeza de registros expirados (TTL): remove lockouts sem bloqueio
 * ativo cuja última falha está fora da janela global de 60 minutos.
 */
export async function cleanupExpiredLoginFailureLocks(now = Date.now()): Promise<number> {
  const nowDate = new Date(now);
  const cutoff = new Date(now - LOGIN_FAILURE_LOCK_TTL_MS);
  if (isDemoMode()) {
    const state = await getDemoState();
    const before = state.loginFailureLocks.length;
    state.loginFailureLocks = state.loginFailureLocks.filter(
      (item) => !isStaleLoginFailureLock(item, now),
    );
    return before - state.loginFailureLocks.length;
  }
  const result = await db().loginFailureLock.deleteMany({
    where: {
      lastFailedAt: { lt: cutoff },
      OR: [{ lockedUntil: null }, { lockedUntil: { lt: nowDate } }],
    },
  });
  return result.count;
}

export async function getGlobalLoginFailureStats(
  email: string,
  now = Date.now(),
  windowMs = LOGIN_GLOBAL_FAILURE_WINDOW_MS,
): Promise<{ count: number; latestFailedAt: string | null }> {
  const normalizedEmail = loginEmailHash(email);
  const cutoff = new Date(now - windowMs);
  if (isDemoMode()) {
    const state = await getDemoState();
    const rows = state.loginFailureLocks.filter(
      (item) =>
        item.emailHash === normalizedEmail &&
        item.failedAttempts > 0 &&
        new Date(item.lastFailedAt).getTime() >= cutoff.getTime(),
    );
    const count = rows.reduce((acc, item) => acc + item.failedAttempts, 0);
    const latest = rows
      .map((item) => item.lastFailedAt)
      .sort((a, b) => b.localeCompare(a))[0] ?? null;
    return { count, latestFailedAt: latest };
  }
  const aggregate = await db().loginFailureLock.aggregate({
    where: {
      emailHash: normalizedEmail,
      lastFailedAt: { gte: cutoff },
      failedAttempts: { gt: 0 },
    },
    _sum: { failedAttempts: true },
    _max: { lastFailedAt: true },
  });
  return {
    count: aggregate._sum.failedAttempts ?? 0,
    latestFailedAt: iso(aggregate._max.lastFailedAt),
  };
}

// Compatibilidade: constantes canônicas vivem em `src/lib/auth/login-lock.ts`.
export {
  GLOBAL_LOCK_MS,
  LOGIN_GLOBAL_BACKOFF_MS,
  LOGIN_GLOBAL_FAILURE_THRESHOLD,
  LOGIN_GLOBAL_FAILURE_WINDOW_MS,
};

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
    state.loginFailureLocks = state.loginFailureLocks.filter(
      (item) => item.emailHash !== loginEmailHash(user.email),
    );
    state.passwordHistory.push({
      id: `pwd-${randomUUID()}`,
      userId,
      passwordHash,
      createdAt: new Date().toISOString(),
    });
    return;
  }
  await db().$transaction(async (tx: any) => {
    const currentUser = await tx.user.findUnique({
      where: { id: userId },
      select: { email: true },
    });
    if (currentUser?.email) {
      await tx.loginFailureLock.deleteMany({
        where: { emailHash: loginEmailHash(currentUser.email) },
      });
    }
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
    state.accountFingerprints = {};
    state.debts = [];
    state.recurring = [];
    state.refundPockets.clear();
    state.merchantRules = [];
    state.importBatches = [];
    state.tokens = [];
    state.passwordHistory = [];
    state.recoveryCodes = [];
    state.loginFailureLocks = [];
    state.auditLogs = state.auditLogs.map((log) =>
      log.userId === userId ? { ...log, userId: null, metadata: null } : log,
    );
    return;
  }
  await db().$transaction(async (tx: any) => {
    const currentUser = await tx.user.findUnique({
      where: { id: userId },
      select: { email: true },
    });
    if (currentUser?.email) {
      await tx.loginFailureLock.deleteMany({
        where: { emailHash: loginEmailHash(currentUser.email) },
      });
    }
    await tx.user.delete({ where: { id: userId } });
  });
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
  if (existing > 0) {
    // Contas antigas recebem categorias padrão novas (ex.: Outros) sem perder
    // personalizações existentes.
    await ensureDefaultCategories(userId);
    return;
  }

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
          keywords: [...category.keywords],
        },
      });
      categoryIds.set(category.slug, created.id);
    }

    await tx.account.create({
      data: {
        userId,
        name: "Conta corrente",
        kind: "checking",
        displayAlias: "Conta 01",
        sortOrder: 1,
        isActive: true,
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
          scope: item.reimbursable ? ("PROFESSIONAL" as any) : ("PERSONAL" as any),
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

/**
 * Provisionamento idempotente das categorias padrão. Cria somente as que
 * faltam (ex.: "Outros" e "Outras Receitas" em contas antigas), sem
 * sobrescrever nome/cor personalizados, e garante as palavras-chave embutidas
 * nas categorias padrão que ainda estejam sem termos.
 */
export async function ensureDefaultCategories(userId: string): Promise<void> {
  if (isDemoMode()) {
    const state = await getDemoState();
    for (const seed of DEFAULT_CATEGORIES) {
      const existing = state.categories.find((category) => category.slug === seed.slug);
      if (!existing) {
        state.categories.push({
          id: `cat-${seed.slug}`,
          name: seed.name,
          slug: seed.slug,
          color: seed.color,
          icon: seed.icon,
          kind: seed.kind ?? "EXPENSE",
          isDefault: true,
          keywords: [...seed.keywords],
        });
        continue;
      }
      if (
        existing.isDefault &&
        seed.keywords.length > 0 &&
        (!existing.keywords || existing.keywords.length === 0)
      ) {
        existing.keywords = [...seed.keywords];
      }
    }
    return;
  }

  const client = db();
  const existing = await client.category.findMany({
    where: { userId },
    select: { slug: true, keywords: true, isDefault: true },
  });
  const have = new Set(existing.map((row: any) => String(row.slug)));
  const missing = DEFAULT_CATEGORIES.filter((category) => !have.has(category.slug));
  if (missing.length > 0) {
    await client.category.createMany({
      data: missing.map((category) => ({
        userId,
        name: category.name,
        slug: category.slug,
        color: category.color,
        icon: category.icon,
        kind: (category.kind ?? "EXPENSE") as any,
        isDefault: true,
        keywords: [...category.keywords],
      })),
      skipDuplicates: true,
    });
  }

  // Backfill de palavras-chave em categorias padrão antigas (migração de dados).
  for (const row of existing as any[]) {
    if (!row.isDefault) continue;
    if (Array.isArray(row.keywords) && row.keywords.length > 0) continue;
    const seed = DEFAULT_CATEGORIES.find((category) => category.slug === row.slug);
    if (!seed || seed.keywords.length === 0) continue;
    await client.category.updateMany({
      where: { userId, slug: row.slug, isDefault: true },
      data: { keywords: [...seed.keywords] },
    });
  }
}

export async function getCategories(userId: string): Promise<Category[]> {
  await ensureDefaultCategories(userId);
  if (isDemoMode()) {
    const state = await getDemoState();
    return state.categories.map((c) => ({ ...c }));
  }
  const rows = await db().category.findMany({ where: { userId }, orderBy: { name: "asc" } });
  return rows.map(mapCategory);
}

/** Alias explícito usado por APIs/testes para listar com provisionamento. */
export async function listCategories(userId: string): Promise<Category[]> {
  return getCategories(userId);
}

const CATEGORY_DEFAULT_COLOR: Record<"INCOME" | "EXPENSE", string> = {
  INCOME: "#10b981",
  EXPENSE: "#64748b",
};

const FALLBACK_CATEGORY_SLUG: Record<"INCOME" | "EXPENSE", string> = {
  INCOME: "outras-receitas",
  EXPENSE: "outros",
};

function normalizeCategoryKeywords(values?: string[] | null): string[] {
  const result: string[] = [];
  for (const raw of values ?? []) {
    const value = normalizeText(String(raw ?? ""));
    if (value.length < 2 || value.length > 40) continue;
    if (result.includes(value)) continue;
    if (result.length >= 20) break;
    result.push(value);
  }
  return result;
}

function slugifyCategoryName(name: string): string {
  return (
    normalizeText(name)
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/(^-|-$)/g, "") || "categoria"
  );
}

export type CategoryCreateInput = {
  name: string;
  kind: "INCOME" | "EXPENSE";
  color?: string;
  keywords?: string[];
};

export type CategoryCreateResult =
  | { ok: true; category: Category }
  | { ok: false; code: "DUPLICATE_NAME" | "NOT_FOUND" };

export async function createCategory(
  userId: string,
  data: CategoryCreateInput,
): Promise<CategoryCreateResult> {
  const name = data.name.trim();
  const color = (data.color ?? CATEGORY_DEFAULT_COLOR[data.kind]).toLowerCase();
  const keywords = normalizeCategoryKeywords(data.keywords);
  const baseSlug = slugifyCategoryName(name);

  if (isDemoMode()) {
    const state = await getDemoState();
    if (!state.users.some((user) => user.id === userId)) {
      return { ok: false, code: "NOT_FOUND" };
    }
    if (state.categories.some((item) => normalizeText(item.name) === normalizeText(name))) {
      return { ok: false, code: "DUPLICATE_NAME" };
    }
    let slug = baseSlug;
    let suffix = 2;
    while (state.categories.some((item) => item.slug === slug)) {
      slug = `${baseSlug}-${suffix}`;
      suffix += 1;
    }
    const category: Category = {
      id: `cat-${randomUUID()}`,
      name,
      slug,
      color,
      icon: "Tag",
      kind: data.kind,
      isDefault: false,
      keywords,
    };
    state.categories.push(category);
    return { ok: true, category: { ...category, keywords: [...category.keywords] } };
  }

  const client = db();
  const duplicate = await client.category.findFirst({
    where: { userId, name: { equals: name, mode: "insensitive" } },
  });
  if (duplicate) return { ok: false, code: "DUPLICATE_NAME" };

  const existing = await client.category.findMany({
    where: { userId },
    select: { slug: true },
  });
  const used = new Set(existing.map((row: any) => String(row.slug)));
  let slug = baseSlug;
  let suffix = 2;
  while (used.has(slug)) {
    slug = `${baseSlug}-${suffix}`;
    suffix += 1;
  }

  const row = await client.category.create({
    data: {
      userId,
      name,
      slug,
      color,
      icon: "Tag",
      kind: data.kind as any,
      isDefault: false,
      keywords,
    },
  });
  return { ok: true, category: mapCategory(row) };
}

/** Quantidade de lançamentos vinculados por categoria (para o gerenciador). */
export async function getCategoryTransactionCounts(
  userId: string,
): Promise<Record<string, number>> {
  if (isDemoMode()) {
    const state = await getDemoState();
    const counts: Record<string, number> = {};
    for (const transaction of state.transactions) {
      if (!transaction.categoryId) continue;
      counts[transaction.categoryId] = (counts[transaction.categoryId] ?? 0) + 1;
    }
    return counts;
  }
  const rows = await db().transaction.groupBy({
    by: ["categoryId"],
    where: { userId, categoryId: { not: null } },
    _count: { _all: true },
  });
  const counts: Record<string, number> = {};
  for (const row of rows as any[]) {
    if (row.categoryId) counts[String(row.categoryId)] = Number(row._count?._all ?? 0);
  }
  return counts;
}

export type CategoryUpdateResult =
  | { ok: true; category: Category }
  | { ok: false; code: "NOT_FOUND" | "DUPLICATE_NAME" };

export async function updateCategory(
  userId: string,
  id: string,
  input: { name?: string; color?: string; keywords?: string[] },
): Promise<CategoryUpdateResult> {
  const nextName = input.name?.trim();
  const nextColor = input.color?.toLowerCase();
  const nextKeywords =
    input.keywords !== undefined ? normalizeCategoryKeywords(input.keywords) : undefined;

  if (isDemoMode()) {
    const state = await getDemoState();
    if (!state.users.some((user) => user.id === userId)) {
      return { ok: false, code: "NOT_FOUND" };
    }
    const category = state.categories.find((item) => item.id === id);
    if (!category) return { ok: false, code: "NOT_FOUND" };
    if (
      nextName &&
      state.categories.some(
        (item) => item.id !== id && normalizeText(item.name) === normalizeText(nextName),
      )
    ) {
      return { ok: false, code: "DUPLICATE_NAME" };
    }
    if (nextName) category.name = nextName;
    if (nextColor) category.color = nextColor;
    if (nextKeywords !== undefined) category.keywords = nextKeywords;
    return { ok: true, category: { ...category, keywords: [...category.keywords] } };
  }

  const client = db();
  const existing = await client.category.findFirst({ where: { id, userId } });
  if (!existing) return { ok: false, code: "NOT_FOUND" };
  if (nextName) {
    const duplicate = await client.category.findFirst({
      where: { userId, id: { not: id }, name: { equals: nextName, mode: "insensitive" } },
    });
    if (duplicate) return { ok: false, code: "DUPLICATE_NAME" };
  }
  const row = await client.category.update({
    where: { id: existing.id, userId },
    data: {
      ...(nextName ? { name: nextName } : {}),
      ...(nextColor ? { color: nextColor } : {}),
      ...(nextKeywords !== undefined ? { keywords: nextKeywords } : {}),
    },
  });
  return { ok: true, category: mapCategory(row) };
}

export type CategoryDeleteResult =
  | {
      ok: true;
      movedTransactions: number;
      movedRules: number;
      fallbackCategoryId: string;
      fallbackSlug: string;
    }
  | { ok: false; code: "NOT_FOUND" | "DEFAULT_CATEGORY" };

export async function deleteCategory(userId: string, id: string): Promise<CategoryDeleteResult> {
  if (isDemoMode()) {
    const state = await getDemoState();
    if (!state.users.some((user) => user.id === userId)) {
      return { ok: false, code: "NOT_FOUND" };
    }
    const category = state.categories.find((item) => item.id === id);
    if (!category) return { ok: false, code: "NOT_FOUND" };
    if (category.isDefault) return { ok: false, code: "DEFAULT_CATEGORY" };
    await ensureDefaultCategories(userId);
    const fallbackSlug = FALLBACK_CATEGORY_SLUG[category.kind === "INCOME" ? "INCOME" : "EXPENSE"];
    const fallback = state.categories.find((item) => item.slug === fallbackSlug);
    if (!fallback) return { ok: false, code: "NOT_FOUND" };

    let movedTransactions = 0;
    for (const transaction of state.transactions) {
      if (transaction.categoryId !== id) continue;
      transaction.categoryId = fallback.id;
      transaction.category = { ...fallback };
      movedTransactions += 1;
    }
    let movedRules = 0;
    for (const rule of state.merchantRules) {
      if (rule.categoryId !== id) continue;
      rule.categoryId = fallback.id;
      movedRules += 1;
    }
    state.categories = state.categories.filter((item) => item.id !== id);
    return {
      ok: true,
      movedTransactions,
      movedRules,
      fallbackCategoryId: fallback.id,
      fallbackSlug: fallback.slug,
    };
  }

  const client = db();
  const existing = await client.category.findFirst({ where: { id, userId } });
  if (!existing) return { ok: false, code: "NOT_FOUND" };
  if (existing.isDefault) return { ok: false, code: "DEFAULT_CATEGORY" };
  await ensureDefaultCategories(userId);
  const fallbackSlug = FALLBACK_CATEGORY_SLUG[existing.kind === "INCOME" ? "INCOME" : "EXPENSE"];
  const fallback = await client.category.findFirst({ where: { userId, slug: fallbackSlug } });
  if (!fallback) return { ok: false, code: "NOT_FOUND" };

  const moved = await client.$transaction(async (tx: any) => {
    const transactions = await tx.transaction.updateMany({
      where: { userId, categoryId: existing.id },
      data: { categoryId: fallback.id },
    });
    const rules = await tx.merchantRule.updateMany({
      where: { userId, categoryId: existing.id },
      data: { categoryId: fallback.id },
    });
    await tx.category.delete({ where: { id: existing.id, userId } });
    return { movedTransactions: transactions.count, movedRules: rules.count };
  });

  return {
    ok: true,
    ...moved,
    fallbackCategoryId: fallback.id,
    fallbackSlug,
  };
}

export type BulkCategoryUpdateResult =
  | { ok: true; updated: number; transactions: Transaction[] }
  | { ok: false; code: "INVALID_CATEGORY" | "NOT_FOUND" };

export async function updateTransactionsCategory(
  userId: string,
  transactionIds: string[],
  categoryId: string,
): Promise<BulkCategoryUpdateResult> {
  const ids = Array.from(new Set(transactionIds));
  if (ids.length === 0) return { ok: true, updated: 0, transactions: [] };

  if (isDemoMode()) {
    const state = await getDemoState();
    if (!state.users.some((user) => user.id === userId)) {
      return { ok: false, code: "NOT_FOUND" };
    }
    const category = state.categories.find((item) => item.id === categoryId);
    if (!category) return { ok: false, code: "INVALID_CATEGORY" };
    const affected = state.transactions.filter((transaction) => ids.includes(transaction.id));
    if (affected.length !== ids.length) return { ok: false, code: "NOT_FOUND" };
    for (const transaction of affected) {
      transaction.categoryId = category.id;
      transaction.category = { ...category };
    }
    return {
      ok: true,
      updated: affected.length,
      transactions: affected.map((transaction) => ({ ...transaction })),
    };
  }

  const client = db();
  const category = await client.category.findFirst({ where: { id: categoryId, userId } });
  if (!category) return { ok: false, code: "INVALID_CATEGORY" };
  const existing = await client.transaction.findMany({
    where: { userId, id: { in: ids } },
    include: { category: true },
  });
  if (existing.length !== ids.length) return { ok: false, code: "NOT_FOUND" };
  await client.transaction.updateMany({
    where: { userId, id: { in: ids } },
    data: { categoryId: category.id },
  });
  return {
    ok: true,
    updated: existing.length,
    transactions: existing.map((row: any) => mapTransaction({ ...row, category })),
  };
}

export async function getTransactions(userId: string, options?: { limit?: number }): Promise<Transaction[]> {
  if (isDemoMode()) {
    const state = await getDemoState();
    return state.transactions
      .slice()
      .sort((a, b) => b.occurredAt.localeCompare(a.occurredAt))
      .slice(0, options?.limit ?? 500)
      .map((tx) => ({ ...tx, scope: effectiveTransactionScope(tx) }));
  }
  const rows = await db().transaction.findMany({
    where: { userId },
    include: { category: true },
    orderBy: { occurredAt: "desc" },
    take: options?.limit ?? 500,
  });
  return rows.map(mapTransaction);
}

export async function getTransactionById(userId: string, id: string): Promise<Transaction | null> {
  if (isDemoMode()) {
    const state = await getDemoState();
    const tx = state.transactions.find((item) => item.id === id);
    if (!tx) return null;
    return { ...tx, scope: effectiveTransactionScope(tx) };
  }
  const row = await db().transaction.findFirst({
    where: { id, userId },
    include: { category: true },
  });
  return row ? mapTransaction(row) : null;
}

export type TransactionUnlinkContext = {
  kinds: TransactionTypeLinkKind[];
  transferGroupId: string | null;
  statementId: string | null;
  payslipId: string | null;
  hasOppositeLeg: boolean;
  oppositeTransactionId: string | null;
  oppositeCount: number;
};

/**
 * Contexto read-only de vínculos ativos de conciliação para o 409
 * `CONFIRM_UNLINK_REQUIRED` e para o modal de confirmação da UI.
 */
export async function getTransactionUnlinkContext(
  userId: string,
  transaction: Transaction,
): Promise<TransactionUnlinkContext> {
  const kinds = transactionTypeLinkKinds(transaction);
  let oppositeTransactionId: string | null = null;
  let oppositeCount = 0;
  if (transaction.transferGroupId) {
    if (isDemoMode()) {
      const state = await getDemoState();
      const opposites = state.transactions.filter(
        (item) =>
          item.id !== transaction.id &&
          item.transferGroupId === transaction.transferGroupId,
      );
      oppositeCount = opposites.length;
      oppositeTransactionId = opposites[0]?.id ?? null;
    } else {
      const opposites = await db().transaction.findMany({
        where: {
          userId,
          transferGroupId: transaction.transferGroupId,
          id: { not: transaction.id },
        },
        select: { id: true },
      });
      oppositeCount = opposites.length;
      oppositeTransactionId = opposites[0]?.id ?? null;
    }
  }
  return {
    kinds,
    transferGroupId: transaction.transferGroupId ?? null,
    statementId: transaction.statementId ?? null,
    payslipId: transaction.payslipId ?? null,
    hasOppositeLeg: oppositeCount > 0,
    oppositeTransactionId,
    oppositeCount,
  };
}

export type TransactionInput = {
  type?: TransactionType;
  description: string;
  merchant?: string | null;
  amount: number;
  occurredAt?: string | Date;
  categoryId?: string | null;
  scope?: TransactionScope;
  isReimbursable?: boolean;
  reimbursementStatus?: ReimbursementStatus;
  installmentCurrent?: number | null;
  installmentTotal?: number | null;
  source?: ImportSource;
  paymentMethod?: PaymentMethod | null;
  statementId?: string | null;
  payslipId?: string | null;
  accountId?: string | null;
  transferGroupId?: string | null;
  city?: string | null;
  notes?: string | null;
  /** Parâmetro explícito para marcar/desmarcar valor ajustado manualmente. */
  manualAmountOverride?: boolean;
  /** Tipo escolhido manualmente na revisão (não é revertido por conciliação). */
  manualTypeOverride?: boolean;
};

export async function createTransaction(userId: string, input: TransactionInput): Promise<Transaction> {
  const occurredAt = input.occurredAt ? civilDateToNoonUtc(input.occurredAt) : new Date();
  const type = (input.type ?? "EXPENSE") as TransactionType;
  const source = input.source ?? "MANUAL";
  const isManualSource = source === "MANUAL";
  const manualAmountOverride = !isManualSource && input.manualAmountOverride === true;
  const manualTypeOverride = !isManualSource && input.manualTypeOverride === true;
  const resolved = resolveScopeFields({
    type,
    scope: input.scope ?? null,
    isReimbursable: input.isReimbursable ?? null,
    reimbursementStatus: input.reimbursementStatus ?? null,
    existingType: type,
  });
  const nowIso = new Date().toISOString();
  const cleanFingerprint = transactionCleanFingerprint({
    date: occurredAt.toISOString().slice(0, 10),
    amount: Number(input.amount.toFixed(2)),
    description: input.description,
  });
  if (isDemoMode()) {
    const state = await getDemoState();
    const category = state.categories.find((c) => c.id === input.categoryId) ?? null;
    const tx: Transaction = {
      id: `txn-${randomUUID()}`,
      type,
      description: input.description,
      merchant: input.merchant ?? null,
      amount: Number(input.amount.toFixed(2)),
      occurredAt: occurredAt.toISOString(),
      categoryId: input.categoryId ?? null,
      category,
      isReimbursable: resolved.isReimbursable,
      reimbursementStatus: resolved.reimbursementStatus,
      scope: resolved.scope,
      installmentCurrent: input.installmentCurrent ?? null,
      installmentTotal: input.installmentTotal ?? null,
      source,
      paymentMethod: normalizePaymentMethod(input.paymentMethod),
      statementId: input.statementId ?? null,
      payslipId: input.payslipId ?? null,
      accountId: input.accountId ?? null,
      transferGroupId: input.transferGroupId ?? null,
      city: input.city ?? null,
      notes: input.notes ?? null,
      cleanFingerprint,
      manualTypeOverride,
      manualAmountOverride,
      updatedAt: nowIso,
      createdAt: nowIso,
    };
    state.transactions.unshift(tx);
    return tx;
  }
  const row = await db().transaction.create({
    data: {
      userId,
      type: type as any,
      description: input.description,
      merchant: input.merchant ?? null,
      amount: input.amount,
      occurredAt,
      categoryId: input.categoryId ?? null,
      scope: resolved.scope as any,
      isReimbursable: resolved.isReimbursable,
      reimbursementStatus: resolved.reimbursementStatus as any,
      installmentCurrent: input.installmentCurrent ?? null,
      installmentTotal: input.installmentTotal ?? null,
      source: source as any,
      paymentMethod: (normalizePaymentMethod(input.paymentMethod) ?? null) as any,
      statementId: input.statementId ?? null,
      payslipId: input.payslipId ?? null,
      accountId: input.accountId ?? null,
      transferGroupId: input.transferGroupId ?? null,
      city: input.city ?? null,
      cleanFingerprint,
      manualTypeOverride,
      manualAmountOverride,
      notesEncrypted: input.notes ? encryptSensitive(input.notes) : null,
    },
    include: { category: true },
  });
  return mapTransaction(row);
}

type TransactionScopeResolutionInput = {
  existing: Transaction;
  input: Partial<TransactionInput>;
};

function resolveTransactionUpdate({ existing, input }: TransactionScopeResolutionInput) {
  const existingScope = effectiveTransactionScope(existing);
  const existingStatus = (existing.reimbursementStatus ?? "NONE") as ReimbursementStatus;
  const nextType = (input.type ?? existing.type) as TransactionType;
  const resolved = resolveScopeFields({
    type: nextType,
    scope: input.scope ?? null,
    isReimbursable: input.isReimbursable ?? null,
    existingScope,
    existingIsReimbursable: existing.isReimbursable ?? false,
    existingStatus,
    existingType: existing.type,
    reimbursementStatus: input.reimbursementStatus ?? null,
  });
  const reversalNeeded = needsPocketReversal(
    { ...existing, scope: existingScope },
    {
      type: nextType,
      scope: input.scope ?? null,
      isReimbursable: input.isReimbursable ?? null,
    },
  );
  return { nextType, resolved, reversalNeeded };
}

export type TransactionMutationOutcome = {
  transaction: Transaction | null;
  pocketReversed: boolean;
  reversedAmount: number;
  pocketCredited: boolean;
  creditedAmount: number;
  pocketBalance: number | null;
  unlinkedOppositeId: string | null;
};

export type TransactionUpdateAtomicOptions = {
  reversePocket?: boolean;
  /**
   * Desvinculação confirmada de conciliação (`confirmUnlink: true`): limpa
   * `transferGroupId`/`statementId`/`payslipId` e, se houver par
   * `transferGroupId`, restaura a ponta oposta atomicamente.
   */
  unlink?: { restoreOppositeAs?: TransactionType | null } | null;
  /** Marca override manual do tipo (aplicado somente quando o tipo muda). */
  setManualTypeOverride?: boolean;
};

/**
 * Resolve o indicador de valor ajustado manualmente:
 * - lançamento de origem manual (`source === "MANUAL"`) nunca recebe o
 *   indicador: o valor já não veio de documento importado;
 * - alterar `amount` de lançamento importado marca automaticamente como
 *   manual (não pode ser suprimido por `manualAmountOverride: false`);
 * - sem alteração de valor, `manualAmountOverride` explícito marca/desmarca;
 * - caso contrário, preserva o indicador existente.
 */
function resolveManualAmountOverride(
  existing: Pick<Transaction, "amount" | "source" | "manualAmountOverride">,
  input: Partial<TransactionInput>,
): boolean {
  if ((existing.source ?? "MANUAL") === "MANUAL") return false;
  const existingFlag = existing.manualAmountOverride === true;
  if (input.amount === undefined) {
    return input.manualAmountOverride !== undefined
      ? Boolean(input.manualAmountOverride)
      : existingFlag;
  }
  const amountChanged =
    Math.round(Number(input.amount) * 100) !== Math.round(Number(existing.amount) * 100);
  if (amountChanged) return true;
  if (input.manualAmountOverride !== undefined) return Boolean(input.manualAmountOverride);
  return existingFlag;
}

/**
 * Atualiza um lançamento com normalização determinística de escopo.
 * Se uma despesa PROFISSIONAL já recebida sair do escopo profissional (ou o
 * tipo mudar), exige `options.reversePocket: true` e estorna atomicamente o
 * RefundPocket (`max(0, saldo - valor)`). Se o tipo de um lançamento vinculado
 * mudar, exige `options.unlink` e desvincula a conciliação (incluindo a ponta
 * oposta do par `transferGroupId`) na mesma transação.
 */
export async function updateTransactionAtomic(
  userId: string,
  id: string,
  input: Partial<TransactionInput>,
  options?: TransactionUpdateAtomicOptions,
): Promise<TransactionMutationOutcome> {
  const emptyOutcome: TransactionMutationOutcome = {
    transaction: null,
    pocketReversed: false,
    reversedAmount: 0,
    pocketCredited: false,
    creditedAmount: 0,
    pocketBalance: null,
    unlinkedOppositeId: null,
  };

  if (isDemoMode()) {
    const state = await getDemoState();
    const tx = state.transactions.find((t) => t.id === id);
    if (!tx) return emptyOutcome;
    const existing: Transaction = { ...tx, scope: effectiveTransactionScope(tx) };
    const existingScope = effectiveTransactionScope(existing);
    const existingStatus = (existing.reimbursementStatus ?? "NONE") as ReimbursementStatus;
    const { nextType, resolved, reversalNeeded } = resolveTransactionUpdate({
      existing,
      input,
    });
    const typeChanged = nextType !== existing.type;
    const initialTransferGroupId = existing.transferGroupId ?? null;
    if (typeChanged && hasActiveTypeLinks(existing) && !options?.unlink) {
      throw new Error("CONFIRM_UNLINK_REQUIRED");
    }

    let pocketReversed = false;
    let reversedAmount = 0;
    let pocketCredited = false;
    let creditedAmount = 0;

    if (reversalNeeded) {
      if (!options?.reversePocket) {
        throw new Error("CONFIRM_REVERSE_POCKET_REQUIRED");
      }
      pocketReversed = true;
      reversedAmount = existing.amount;
      demoAdjustRefundPocket(state, userId, -existing.amount);
    } else if (
      existing.type === "EXPENSE" &&
      existingScope === "PROFESSIONAL" &&
      existingStatus === "PENDING" &&
      resolved.scope === "PROFESSIONAL" &&
      resolved.reimbursementStatus === "RECEIVED"
    ) {
      pocketCredited = true;
      creditedAmount = existing.amount;
      demoAdjustRefundPocket(state, userId, existing.amount);
    } else if (
      existing.type === "EXPENSE" &&
      existingScope === "PROFESSIONAL" &&
      existingStatus === "RECEIVED" &&
      resolved.reimbursementStatus !== "RECEIVED"
    ) {
      pocketReversed = true;
      reversedAmount = existing.amount;
      demoAdjustRefundPocket(state, userId, -existing.amount);
    }

    if (input.description !== undefined) tx.description = input.description;
    if (input.merchant !== undefined) tx.merchant = input.merchant;
    if (input.amount !== undefined) tx.amount = Number(input.amount.toFixed(2));
    if (input.occurredAt !== undefined) tx.occurredAt = civilDateToNoonUtc(input.occurredAt).toISOString();
    if (input.categoryId !== undefined) {
      tx.categoryId = input.categoryId;
      tx.category = state.categories.find((c) => c.id === input.categoryId) ?? null;
    }
    tx.type = nextType;
    tx.scope = resolved.scope;
    tx.isReimbursable = resolved.isReimbursable;
    tx.reimbursementStatus = resolved.reimbursementStatus;
    if (input.installmentCurrent !== undefined) tx.installmentCurrent = input.installmentCurrent;
    if (input.installmentTotal !== undefined) tx.installmentTotal = input.installmentTotal;
    if (input.paymentMethod !== undefined) {
      tx.paymentMethod = normalizePaymentMethod(input.paymentMethod);
    }
    if (input.accountId !== undefined) tx.accountId = input.accountId;
    if (input.statementId !== undefined) tx.statementId = input.statementId;
    if (input.payslipId !== undefined) tx.payslipId = input.payslipId;
    if (input.notes !== undefined) tx.notes = input.notes;
    if (options?.setManualTypeOverride) tx.manualTypeOverride = true;
    tx.manualAmountOverride = resolveManualAmountOverride(existing, input);

    let unlinkedOppositeId: string | null = null;
    if (options?.unlink) {
      if (initialTransferGroupId) {
        const oppositeType =
          options.unlink.restoreOppositeAs ?? oppositeTypeAfterUnlink(nextType);
        const opposites = state.transactions.filter(
          (item) => item.id !== tx.id && item.transferGroupId === initialTransferGroupId,
        );
        for (const opposite of opposites) {
          opposite.type = oppositeType;
          opposite.scope = "PERSONAL";
          opposite.isReimbursable = false;
          opposite.reimbursementStatus = "NONE";
          opposite.transferGroupId = null;
          if (oppositeType !== "TRANSFER") {
            const oppositeCategory =
              state.categories.find((category) => category.id === opposite.categoryId) ?? null;
            if (
              !oppositeCategory ||
              !isCategoryKindCompatible(oppositeType, oppositeCategory.kind)
            ) {
              const fallback = findFallbackCategory(state.categories, oppositeType);
              opposite.categoryId = fallback?.id ?? null;
              opposite.category = fallback ? { ...fallback } : null;
            }
          }
          if (isAutomatedReconciliationNote(opposite.notes)) opposite.notes = null;
          opposite.updatedAt = nextUpdatedAt(opposite.updatedAt);
          unlinkedOppositeId = unlinkedOppositeId ?? opposite.id;
        }
      }
      tx.transferGroupId = null;
      tx.statementId = null;
      tx.payslipId = null;
      const incomingNoteIsUserAuthored =
        input.notes !== undefined &&
        input.notes !== existing.notes &&
        !isAutomatedReconciliationNote(input.notes);
      const currentNote = tx.notes ?? null;
      if (!incomingNoteIsUserAuthored && isAutomatedReconciliationNote(currentNote)) {
        tx.notes = null;
      }
    }

    tx.cleanFingerprint = transactionCleanFingerprint({
      date: tx.occurredAt.slice(0, 10),
      amount: tx.amount,
      description: tx.description,
    });
    tx.updatedAt = nextUpdatedAt(tx.updatedAt);
    return {
      transaction: { ...tx },
      pocketReversed,
      reversedAmount,
      pocketCredited,
      creditedAmount,
      pocketBalance: state.refundPockets.get(userId) ?? 0,
      unlinkedOppositeId,
    };
  }

  const client = db();
  return client.$transaction(async (tx: any) => {
    // Serializa mutações concorrentes do mesmo lançamento (anti-TOCTOU).
    await tx.$queryRaw`SELECT "id" FROM "Transaction" WHERE "id" = ${id} AND "userId" = ${userId} FOR UPDATE`;
    const currentRow = await tx.transaction.findFirst({
      where: { id, userId },
      include: { category: true },
    });
    if (!currentRow) return emptyOutcome;
    const existing = mapTransaction(currentRow);
    const existingScope = effectiveTransactionScope(existing);
    const existingStatus = (existing.reimbursementStatus ?? "NONE") as ReimbursementStatus;
    const { nextType, resolved, reversalNeeded } = resolveTransactionUpdate({
      existing,
      input,
    });
    const typeChanged = nextType !== existing.type;
    if (typeChanged && hasActiveTypeLinks(existing) && !options?.unlink) {
      throw new Error("CONFIRM_UNLINK_REQUIRED");
    }
    if (reversalNeeded && !options?.reversePocket) {
      throw new Error("CONFIRM_REVERSE_POCKET_REQUIRED");
    }

    const data: any = {
      type: nextType as any,
      scope: resolved.scope as any,
      isReimbursable: resolved.isReimbursable,
      reimbursementStatus: resolved.reimbursementStatus as any,
    };
    if (input.description !== undefined) data.description = input.description;
    if (input.merchant !== undefined) data.merchant = input.merchant;
    if (input.amount !== undefined) data.amount = input.amount;
    if (input.occurredAt !== undefined) data.occurredAt = civilDateToNoonUtc(input.occurredAt);
    if (input.categoryId !== undefined) data.categoryId = input.categoryId;
    if (input.installmentCurrent !== undefined) data.installmentCurrent = input.installmentCurrent;
    if (input.installmentTotal !== undefined) data.installmentTotal = input.installmentTotal;
    if (input.paymentMethod !== undefined) {
      data.paymentMethod = normalizePaymentMethod(input.paymentMethod) as any;
    }
    if (input.accountId !== undefined) data.accountId = input.accountId;
    if (input.statementId !== undefined) data.statementId = input.statementId;
    if (input.payslipId !== undefined) data.payslipId = input.payslipId;
    if (input.notes !== undefined) {
      data.notesEncrypted = input.notes ? encryptSensitive(input.notes) : null;
    }
    if (options?.setManualTypeOverride) data.manualTypeOverride = true;
    data.manualAmountOverride = resolveManualAmountOverride(existing, input);
    if (options?.unlink) {
      data.transferGroupId = null;
      data.statementId = null;
      data.payslipId = null;
      const incomingNoteIsUserAuthored =
        input.notes !== undefined &&
        input.notes !== existing.notes &&
        !isAutomatedReconciliationNote(input.notes);
      const currentNote = input.notes !== undefined ? input.notes : existing.notes;
      if (!incomingNoteIsUserAuthored && isAutomatedReconciliationNote(currentNote)) {
        data.notesEncrypted = null;
      }
    }
    const nextDescription = input.description ?? existing.description;
    const nextAmount = input.amount !== undefined ? Number(input.amount.toFixed(2)) : existing.amount;
    const nextOccurredAt =
      input.occurredAt !== undefined
        ? civilDateToNoonUtc(input.occurredAt)
        : new Date(existing.occurredAt);
    data.cleanFingerprint = transactionCleanFingerprint({
      date: nextOccurredAt.toISOString().slice(0, 10),
      amount: nextAmount,
      description: nextDescription,
    });
    data.updatedAt = new Date(nextUpdatedAt(existing.updatedAt));

    let pocketReversed = false;
    let reversedAmount = 0;
    let pocketCredited = false;
    let creditedAmount = 0;
    let pocketBalance: number | null = null;
    let transitionCount: number | null = null;

    if (reversalNeeded) {
      const updated = await tx.transaction.updateMany({
        where: {
          id,
          userId,
          type: "EXPENSE",
          scope: "PROFESSIONAL",
          reimbursementStatus: "RECEIVED",
        },
        data,
      });
      transitionCount = updated.count;
      if (updated.count === 1) {
        pocketReversed = true;
        reversedAmount = existing.amount;
        pocketBalance = await adjustRefundPocketInTx(tx, userId, -existing.amount);
      }
    } else if (
      existing.type === "EXPENSE" &&
      existingScope === "PROFESSIONAL" &&
      existingStatus === "PENDING" &&
      resolved.scope === "PROFESSIONAL" &&
      resolved.reimbursementStatus === "RECEIVED"
    ) {
      const updated = await tx.transaction.updateMany({
        where: {
          id,
          userId,
          type: "EXPENSE",
          scope: "PROFESSIONAL",
          reimbursementStatus: "PENDING",
        },
        data,
      });
      transitionCount = updated.count;
      if (updated.count === 1) {
        pocketCredited = true;
        creditedAmount = existing.amount;
        pocketBalance = await adjustRefundPocketInTx(tx, userId, existing.amount);
      }
    } else if (
      existing.type === "EXPENSE" &&
      existingScope === "PROFESSIONAL" &&
      existingStatus === "RECEIVED" &&
      resolved.reimbursementStatus !== "RECEIVED"
    ) {
      const updated = await tx.transaction.updateMany({
        where: {
          id,
          userId,
          type: "EXPENSE",
          scope: "PROFESSIONAL",
          reimbursementStatus: "RECEIVED",
        },
        data,
      });
      transitionCount = updated.count;
      if (updated.count === 1) {
        pocketReversed = true;
        reversedAmount = existing.amount;
        pocketBalance = await adjustRefundPocketInTx(tx, userId, -existing.amount);
      }
    }

    // Edições comuns (sem transição de cofre) gravam `data` diretamente.
    // Se a transição condicional não afetou linha (corrida já resolveu o
    // estado), reaplica os demais campos sem novo débito/crédito.
    if (transitionCount === null || transitionCount === 0) {
      await tx.transaction.updateMany({ where: { id, userId }, data });
    }

    // Desvinculação atômica do par de transferência entre contas próprias:
    // a ponta oposta é desvinculada e restaurada com o tipo oposto coerente.
    let unlinkedOppositeId: string | null = null;
    if (options?.unlink && existing.transferGroupId) {
      const groupId = existing.transferGroupId;
      await tx.$queryRaw`SELECT "id" FROM "Transaction" WHERE "userId" = ${userId} AND "transferGroupId" = ${groupId} ORDER BY "id" FOR UPDATE`;
      const opposites = await tx.transaction.findMany({
        where: { userId, transferGroupId: groupId, id: { not: id } },
        include: { category: true },
      });
      const oppositeType =
        options.unlink.restoreOppositeAs ?? oppositeTypeAfterUnlink(nextType);
      const fallbackCategories: Array<{ id: string; slug: string; kind: string }> =
        oppositeType !== "TRANSFER"
          ? await tx.category.findMany({
              where: { userId, slug: { in: ["outras-receitas", "outros"] } },
            })
          : [];
      for (const row of opposites) {
        const opposite = mapTransaction(row);
        const oppositeData: any = {
          type: oppositeType as any,
          scope: "PERSONAL" as any,
          isReimbursable: false,
          reimbursementStatus: "NONE" as any,
          transferGroupId: null,
          updatedAt: new Date(nextUpdatedAt(opposite.updatedAt)),
        };
        if (oppositeType !== "TRANSFER") {
          const oppositeCategory = opposite.category ?? null;
          if (
            !oppositeCategory ||
            !isCategoryKindCompatible(oppositeType, oppositeCategory.kind)
          ) {
            const fallback = findFallbackCategory(fallbackCategories, oppositeType);
            oppositeData.categoryId = fallback?.id ?? null;
          }
        }
        if (isAutomatedReconciliationNote(opposite.notes)) oppositeData.notesEncrypted = null;
        await tx.transaction.updateMany({
          where: { id: row.id, userId, transferGroupId: groupId },
          data: oppositeData,
        });
        unlinkedOppositeId = unlinkedOppositeId ?? row.id;
      }
    }

    const row = await tx.transaction.findFirst({
      where: { id, userId },
      include: { category: true },
    });
    if (!row) return emptyOutcome;
    return {
      transaction: mapTransaction(row),
      pocketReversed,
      reversedAmount,
      pocketCredited,
      creditedAmount,
      pocketBalance,
      unlinkedOppositeId,
    };
  });
}

/**
 * Compatibilidade: atualiza o lançamento com normalização determinística de
 * escopo e proteção atômica do RefundPocket (crédito em PENDING→RECEIVED,
 * estorno em RECEIVED→PERSONAL/status não recebido).
 */
export async function updateTransaction(
  userId: string,
  id: string,
  input: Partial<TransactionInput>,
  options?: TransactionUpdateAtomicOptions,
): Promise<Transaction | null> {
  const outcome = await updateTransactionAtomic(userId, id, input, options);
  return outcome.transaction;
}

export type BulkScopeUpdateResult =
  | {
      ok: true;
      updated: number;
      transactions: Transaction[];
      reversedCount: number;
      reversedTotal: number;
      pocketBalance: number;
    }
  | { ok: false; code: "NOT_FOUND" | "CONFIRM_REVERSE_POCKET_REQUIRED" };

/**
 * Atualização em lote de escopo Pessoal x Profissional.
 * - Valida que todos os IDs existem (sem atualização parcial).
 * - Ignora TRANSFER (neutro/N/A).
 * - Se alguma despesa PROFISSIONAL RECEIVED virar PERSONAL, exige
 *   `confirmReversePocket: true` e estorna o cofre atomicamente
 *   (`max(0, saldo - totalEstornado)`), contabilizando apenas as transições
 *   efetivamente aplicadas via update condicional (anti double reversal).
 */
export async function bulkUpdateTransactionScope(
  userId: string,
  input: {
    transactionIds: string[];
    scope: TransactionScope;
    confirmReversePocket?: boolean;
  },
): Promise<BulkScopeUpdateResult> {
  const ids = Array.from(new Set(input.transactionIds));
  if (ids.length === 0) {
    return {
      ok: true,
      updated: 0,
      transactions: [],
      reversedCount: 0,
      reversedTotal: 0,
      pocketBalance: 0,
    };
  }

  const computePlan = (rows: Transaction[]) => {
    return rows.map((existing) => {
      const normalized: Transaction = {
        ...existing,
        scope: effectiveTransactionScope(existing),
      };
      if (normalized.type === "TRANSFER") {
        return { existing: normalized, skip: true as const };
      }
      const resolved = resolveScopeFields({
        type: normalized.type,
        scope: input.scope,
        existingScope: normalized.scope,
        existingIsReimbursable: normalized.isReimbursable ?? false,
        existingStatus: (normalized.reimbursementStatus ?? "NONE") as ReimbursementStatus,
        existingType: normalized.type,
      });
      const reversalNeeded = needsPocketReversal(normalized, {
        type: normalized.type,
        scope: input.scope,
      });
      return { existing: normalized, skip: false as const, resolved, reversalNeeded };
    });
  };

  if (isDemoMode()) {
    const state = await getDemoState();
    const affected = state.transactions.filter((transaction) => ids.includes(transaction.id));
    if (affected.length !== ids.length) return { ok: false, code: "NOT_FOUND" };
    const plan = computePlan(
      affected.map((tx) => ({ ...tx, scope: effectiveTransactionScope(tx) })),
    );
    const reversals = plan.filter(
      (item) => !item.skip && item.reversalNeeded,
    ) as Array<Extract<(typeof plan)[number], { skip: false }>>;
    const reversedTotal = Number(
      reversals.reduce((acc, item) => acc + item.existing.amount, 0).toFixed(2),
    );
    if (reversals.length > 0 && !input.confirmReversePocket) {
      return { ok: false, code: "CONFIRM_REVERSE_POCKET_REQUIRED" };
    }
    const nextBalance =
      reversals.length > 0
        ? demoAdjustRefundPocket(state, userId, -reversedTotal)
        : state.refundPockets.get(userId) ?? 0;

    const updatedTransactions: Transaction[] = [];
    for (const item of plan) {
      if (item.skip) continue;
      const tx = state.transactions.find((row) => row.id === item.existing.id);
      if (!tx) continue;
      tx.scope = item.resolved.scope;
      tx.isReimbursable = item.resolved.isReimbursable;
      tx.reimbursementStatus = item.resolved.reimbursementStatus;
      updatedTransactions.push({ ...tx, category: tx.category ? { ...tx.category } : tx.category });
    }
    return {
      ok: true,
      updated: updatedTransactions.length,
      transactions: updatedTransactions,
      reversedCount: reversals.length,
      reversedTotal,
      pocketBalance: nextBalance,
    };
  }

  const client = db();
  return client.$transaction(async (tx: any): Promise<BulkScopeUpdateResult> => {
    // Serializa em ordem determinística os lançamentos e o cofre para evitar
    // corridas entre bulk-scope e PATCH individual.
    await tx.$queryRaw`SELECT "id" FROM "Transaction" WHERE "userId" = ${userId} AND "id" IN (${Prisma.join(ids)}) ORDER BY "id" FOR UPDATE`;
    const rows = await tx.transaction.findMany({
      where: { userId, id: { in: ids } },
      include: { category: true },
    });
    if (rows.length !== ids.length) return { ok: false, code: "NOT_FOUND" };
    const mapped = rows.map((row: any) => mapTransaction(row));
    const plan = computePlan(mapped);
    const reversalCandidates = plan.filter(
      (item) => !item.skip && item.reversalNeeded,
    ) as Array<Extract<(typeof plan)[number], { skip: false }>>;
    if (reversalCandidates.length > 0 && !input.confirmReversePocket) {
      return { ok: false, code: "CONFIRM_REVERSE_POCKET_REQUIRED" };
    }

    let reversedCount = 0;
    let reversedTotalRaw = 0;
    for (const item of plan) {
      if (item.skip) continue;
      const data = {
        scope: item.resolved.scope as any,
        isReimbursable: item.resolved.isReimbursable,
        reimbursementStatus: item.resolved.reimbursementStatus as any,
      };
      if (item.reversalNeeded) {
        const updated = await tx.transaction.updateMany({
          where: {
            id: item.existing.id,
            userId,
            type: "EXPENSE",
            scope: "PROFESSIONAL",
            reimbursementStatus: "RECEIVED",
          },
          data,
        });
        if (updated.count === 1) {
          reversedCount += 1;
          reversedTotalRaw += item.existing.amount;
        } else {
          // Corrida já alterou o estado: aplica o destino sem novo estorno.
          await tx.transaction.updateMany({
            where: { id: item.existing.id, userId },
            data,
          });
        }
      } else {
        await tx.transaction.updateMany({
          where: { id: item.existing.id, userId },
          data,
        });
      }
    }

    const reversedTotal = Number(reversedTotalRaw.toFixed(2));
    let pocketBalance: number;
    if (reversedCount > 0 && reversedTotal > 0) {
      pocketBalance = await adjustRefundPocketInTx(tx, userId, -reversedTotal);
    } else {
      const pocket = await tx.refundPocket.findUnique({ where: { userId } });
      pocketBalance = pocket ? n(pocket.balance) : 0;
    }

    const freshRows = await tx.transaction.findMany({
      where: { userId, id: { in: ids } },
      include: { category: true },
    });
    const byId = new Map<string, Transaction>(
      freshRows.map((row: any) => [row.id, mapTransaction(row)]),
    );
    const updatedTransactions = plan
      .filter((item) => !item.skip)
      .map((item) => byId.get(item.existing.id))
      .filter((item): item is Transaction => Boolean(item));

    return {
      ok: true as const,
      updated: updatedTransactions.length,
      transactions: updatedTransactions,
      reversedCount,
      reversedTotal,
      pocketBalance,
    };
  });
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

/**
 * Fatura de cartão correspondente a um mês `YYYY-MM` (referenceMonth do
 * fechamento com prioridade; fallback pelo mês do vencimento `dueDate`).
 */
export async function getCreditCardStatementForMonth(
  userId: string,
  month: string,
): Promise<CreditCardStatement | null> {
  if (!/^\d{4}-\d{2}$/.test(month)) return null;
  const statements = await getCreditCardStatements(userId, 120);
  return (
    statements.find((statement) => statement.referenceMonth === month) ??
    statements.find((statement) => monthKey(statement.dueDate) === month) ??
    null
  );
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

// ---------------------------------------------------------------------------
// Holerites: persistência, substituição provisório → definitivo, consignados
// e reconciliação com TEDs salariais do extrato.
// ---------------------------------------------------------------------------

function mapPayslipItem(row: any): PayslipItem {
  return {
    code: row.code,
    description: row.description,
    amount: n(row.amount),
    quantity: row.quantity == null ? null : n(row.quantity),
    kind: row.kind as PayslipItemKind,
  };
}

function mapPayslipLoan(row: any): PayslipLoan {
  return {
    bank: row.bank,
    contractRef: row.contractRef,
    totalAmount: n(row.totalAmount),
    discountedAmount: n(row.discountedAmount),
    outstandingReported: n(row.outstandingReported),
  };
}

function mapPayslip(row: any): Payslip {
  const items: PayslipItem[] = Array.isArray(row.items)
    ? row.items
        .slice()
        .sort((a: any, b: any) => (a.sortOrder ?? 0) - (b.sortOrder ?? 0))
        .map(mapPayslipItem)
    : [];
  const loans: PayslipLoan[] = Array.isArray(row.loans) ? row.loans.map(mapPayslipLoan) : [];
  return {
    id: row.id,
    referenceMonth: row.referenceMonth,
    referenceLabel: row.referenceLabel ?? null,
    kind: (row.kind ?? "MONTHLY") as PayslipKind,
    isProvisional: Boolean(row.isProvisional),
    payDate: iso(row.payDate) ?? new Date().toISOString(),
    grossTotal: n(row.grossTotal),
    deductionsTotal: n(row.deductionsTotal),
    netTotal: n(row.netTotal),
    fgtsMonth: row.fgtsMonth == null ? null : n(row.fgtsMonth),
    fgts13: row.fgts13 == null ? null : n(row.fgts13),
    fgtsBase: row.fgtsBase == null ? null : n(row.fgtsBase),
    fgts13Base: row.fgts13Base == null ? null : n(row.fgts13Base),
    inssBase: row.inssBase == null ? null : n(row.inssBase),
    irBase: row.irBase == null ? null : n(row.irBase),
    inssTotal: row.inssTotal == null ? null : n(row.inssTotal),
    irrfTotal: row.irrfTotal == null ? null : n(row.irrfTotal),
    consignadoTotal: row.consignadoTotal == null ? null : n(row.consignadoTotal),
    items,
    loans,
    createdAt: iso(row.createdAt) ?? new Date().toISOString(),
  };
}

function sortPayslips(list: Payslip[]): Payslip[] {
  return list
    .slice()
    .sort(
      (a, b) =>
        b.payDate.localeCompare(a.payDate) ||
        b.referenceMonth.localeCompare(a.referenceMonth) ||
        b.createdAt.localeCompare(a.createdAt),
    )
    .map((payslip) => ({
      ...payslip,
      items: payslip.items.map((item) => ({ ...item })),
      loans: payslip.loans.map((loan) => ({ ...loan })),
    }));
}

export async function getPayslips(userId: string, limit = 24): Promise<Payslip[]> {
  if (isDemoMode()) {
    const state = await getDemoState();
    return sortPayslips(state.payslips).slice(0, limit);
  }
  const rows = await db().payslip.findMany({
    where: { userId },
    include: { items: true, loans: true },
    orderBy: [{ payDate: "desc" }, { referenceMonth: "desc" }, { createdAt: "desc" }],
    take: limit,
  });
  return rows.map(mapPayslip);
}

export async function getLatestPayslip(userId: string): Promise<Payslip | null> {
  const list = await getPayslips(userId, 1);
  return list[0] ?? null;
}

/**
 * Holerite correspondente a um mês `YYYY-MM` (competência `referenceMonth`
 * com prioridade; fallback pelo mês da data de pagamento/caixa `payDate`).
 */
export async function getPayslipForMonth(userId: string, month: string): Promise<Payslip | null> {
  if (!/^\d{4}-\d{2}$/.test(month)) return null;
  const list = await getPayslips(userId, 60);
  return (
    list.find((payslip) => payslip.referenceMonth === month) ??
    list.find((payslip) => monthKey(payslip.payDate) === month) ??
    null
  );
}

export type PayslipImportInput = {
  metadata: PayslipMetadata;
  source: ImportSource;
};

export type PayslipImportResult = {
  payslipId: string | null;
  replacedProvisional: boolean;
  keptDefinitive: boolean;
  imported: number;
  incomeImported: number;
  expenseImported: number;
  transferImported: number;
  skipped: number;
  loansCreated: number;
  loansUpdated: number;
  loansClosed: number;
  bankReconciled: number;
};

type PayslipPlan = {
  referenceMonth: string;
  referenceLabel: string;
  kind: PayslipKind;
  isProvisional: boolean;
  payDate: string;
  grossTotal: number;
  deductionsTotal: number;
  netTotal: number;
  fgtsMonth: number | null;
  fgts13: number | null;
  fgtsBase: number | null;
  fgts13Base: number | null;
  inssBase: number | null;
  irBase: number | null;
  inssTotal: number | null;
  irrfTotal: number | null;
  consignadoTotal: number | null;
  source: ImportSource;
  items: PayslipRubricItem[];
  loans: PayslipLoanItem[];
  reconcileLoans: boolean;
  transactions: Array<{
    type: TransactionType;
    description: string;
    amount: number;
    categorySlug: string | null;
  }>;
};

function buildPayslipPlan(input: PayslipImportInput): PayslipPlan {
  const meta = input.metadata;
  const items = (meta.items ?? [])
    .filter((item) => item.kind !== "INFO")
    .map((item) => {
      const sanitized = sanitizeDescription(item.description, { transactionContext: false }).text;
      // Blindagem server-side: adiantamento quinzenal/salarial/13º é sempre
      // persistido como TRANSFER (nunca DEDUCTION/EXPENSE), mesmo que o
      // payload chegue com classificação divergente.
      const kind: PayslipItemKind =
        item.kind === "TRANSFER" || isAdvanceRubric(item) ? "TRANSFER" : item.kind;
      return {
        code: item.code,
        description: (sanitized || item.description).slice(0, 80),
        amount: round2(item.amount),
        quantity: item.quantity ?? null,
        kind,
      } satisfies PayslipRubricItem;
    });

  const loans: PayslipLoanItem[] = (meta.loans ?? []).map((loan) => ({
    bank: loan.bank,
    contractRef: loan.contractRef,
    totalAmount: round2(loan.totalAmount),
    discountedAmount: round2(loan.discountedAmount),
    outstandingReported: round2(loan.outstandingReported),
  }));

  const kind: PayslipKind = meta.kind === "VACATION" ? "VACATION" : "MONTHLY";
  const payDate =
    meta.payDate && /^\d{4}-\d{2}-\d{2}$/.test(meta.payDate)
      ? meta.payDate
      : new Date().toISOString().slice(0, 10);
  const referenceMonth =
    meta.referenceMonth && /^\d{4}-\d{2}$/.test(meta.referenceMonth)
      ? meta.referenceMonth
      : payDate.slice(0, 7);
  const referenceLabel =
    meta.referenceLabel ?? `${referenceMonth.slice(5, 7)}/${referenceMonth.slice(0, 4)}`;

  const earnings = items.filter((item) => item.kind === "EARNING");
  const deductions = items.filter((item) => item.kind === "DEDUCTION");
  const transfers = items.filter((item) => item.kind === "TRANSFER");

  const grossTotal = round2(
    meta.grossTotal ?? earnings.reduce((acc, item) => acc + item.amount, 0),
  );
  const deductionsTotal = round2(
    meta.deductionsTotal ??
      deductions.reduce((acc, item) => acc + item.amount, 0) +
        transfers.reduce((acc, item) => acc + item.amount, 0),
  );
  const netTotal = round2(meta.netTotal ?? grossTotal - deductionsTotal);

  const transactions: PayslipPlan["transactions"] = items.map((item) => {
    const description = `${item.code} ${item.description}`.slice(0, 120);
    if (item.kind === "EARNING") {
      return { type: "INCOME" as const, description, amount: item.amount, categorySlug: "salario" };
    }
    if (item.kind === "TRANSFER") {
      return { type: "TRANSFER" as const, description, amount: item.amount, categorySlug: null };
    }
    return {
      type: "EXPENSE" as const,
      description,
      amount: item.amount,
      categorySlug: payslipDeductionCategorySlug(item),
    };
  });

  return {
    referenceMonth,
    referenceLabel,
    kind,
    isProvisional: Boolean(meta.isProvisional),
    payDate,
    grossTotal,
    deductionsTotal,
    netTotal,
    fgtsMonth: meta.fgtsMonth == null ? null : round2(meta.fgtsMonth),
    fgts13: meta.fgts13 == null ? null : round2(meta.fgts13),
    fgtsBase: meta.fgtsBase == null ? null : round2(meta.fgtsBase),
    fgts13Base: meta.fgts13Base == null ? null : round2(meta.fgts13Base),
    inssBase: meta.inssBase == null ? null : round2(meta.inssBase),
    irBase: meta.irBase == null ? null : round2(meta.irBase),
    inssTotal: meta.inssTotal == null ? null : round2(meta.inssTotal),
    irrfTotal: meta.irrfTotal == null ? null : round2(meta.irrfTotal),
    consignadoTotal: meta.consignadoTotal == null ? null : round2(meta.consignadoTotal),
    source: input.source,
    items,
    loans,
    reconcileLoans: kind === "MONTHLY" && (meta.loans !== undefined || meta.consignadoTotal !== undefined),
    transactions,
  };
}

function payslipData(plan: PayslipPlan) {
  return {
    referenceLabel: plan.referenceLabel,
    isProvisional: plan.isProvisional,
    payDate: civilDateToNoonUtc(plan.payDate),
    grossTotal: plan.grossTotal,
    deductionsTotal: plan.deductionsTotal,
    netTotal: plan.netTotal,
    fgtsMonth: plan.fgtsMonth,
    fgts13: plan.fgts13,
    fgtsBase: plan.fgtsBase,
    fgts13Base: plan.fgts13Base,
    inssBase: plan.inssBase,
    irBase: plan.irBase,
    inssTotal: plan.inssTotal,
    irrfTotal: plan.irrfTotal,
    consignadoTotal: plan.consignadoTotal,
  };
}

function consignadoEstimateValues(discountedAmount: number, outstandingReported = 0) {
  // Prioriza o "Valor devedor" informado no holerite; só estima 12 parcelas
  // quando o documento traz 0,00/ausente (nunca zera o saldo por 0,00).
  const reported = Number.isFinite(outstandingReported) ? round2(outstandingReported) : 0;
  const estimate = reported > 0 ? reported : round2(discountedAmount * 12);
  return {
    outstandingBalance: estimate,
    payoffBalance: estimate,
    onTimeBalance: estimate,
    monthlyRate: 0.02,
    totalInstallments: 12,
    paidInstallments: 0,
    cetMonthly: 0.02,
    cetAnnual: Number((Math.pow(1.02, 12) - 1).toFixed(6)),
  };
}

/**
 * Persiste o holerite estruturado (itens, loans, transações e dívidas de
 * consignado). Um definitivo substitui o provisório da mesma competência/tipo
 * sem duplicar lançamentos; um provisório nunca sobrescreve um definitivo.
 */
export async function importPayslip(
  userId: string,
  input: PayslipImportInput,
): Promise<PayslipImportResult> {
  const plan = buildPayslipPlan(input);
  const baseResult: PayslipImportResult = {
    payslipId: null,
    replacedProvisional: false,
    keptDefinitive: false,
    imported: 0,
    incomeImported: 0,
    expenseImported: 0,
    transferImported: 0,
    skipped: 0,
    loansCreated: 0,
    loansUpdated: 0,
    loansClosed: 0,
    bankReconciled: 0,
  };

  if (isDemoMode()) {
    const state = await getDemoState();
    if (!state.users.some((user) => user.id === userId)) {
      throw new Error("Conta não encontrada.");
    }
    const existing = state.payslips.find(
      (payslip) =>
        payslip.referenceMonth === plan.referenceMonth && payslip.kind === plan.kind,
    );
    if (existing && !existing.isProvisional && plan.isProvisional) {
      return {
        ...baseResult,
        payslipId: existing.id,
        keptDefinitive: true,
        skipped: plan.transactions.length,
      };
    }

    const now = new Date().toISOString();
    const replacedProvisional = Boolean(existing && existing.isProvisional && !plan.isProvisional);
    const payslipId = existing?.id ?? `payslip-${randomUUID()}`;
    const items: PayslipItem[] = plan.items.map((item) => ({
      code: item.code,
      description: item.description,
      amount: item.amount,
      quantity: item.quantity ?? null,
      kind: item.kind,
    }));
    const loans: PayslipLoan[] = plan.loans.map((loan) => ({ ...loan }));
    const record: Payslip = {
      id: payslipId,
      referenceMonth: plan.referenceMonth,
      referenceLabel: plan.referenceLabel,
      kind: plan.kind,
      isProvisional: plan.isProvisional,
      payDate: `${plan.payDate}T12:00:00.000Z`,
      grossTotal: plan.grossTotal,
      deductionsTotal: plan.deductionsTotal,
      netTotal: plan.netTotal,
      fgtsMonth: plan.fgtsMonth,
      fgts13: plan.fgts13,
      fgtsBase: plan.fgtsBase,
      fgts13Base: plan.fgts13Base,
      inssBase: plan.inssBase,
      irBase: plan.irBase,
      inssTotal: plan.inssTotal,
      irrfTotal: plan.irrfTotal,
      consignadoTotal: plan.consignadoTotal,
      items,
      loans,
      createdAt: existing?.createdAt ?? now,
    };

    if (existing) {
      state.transactions = state.transactions.filter((tx) => tx.payslipId !== existing.id);
      const index = state.payslips.findIndex((payslip) => payslip.id === existing.id);
      if (index >= 0) state.payslips[index] = record;
      else state.payslips.push(record);
    } else {
      state.payslips.push(record);
    }

    const categoryBySlug = new Map(state.categories.map((category) => [category.slug, category]));
    let incomeImported = 0;
    let expenseImported = 0;
    let transferImported = 0;
    for (const row of plan.transactions) {
      const category =
        row.type === "INCOME"
          ? categoryBySlug.get("salario") ?? null
          : row.categorySlug
            ? categoryBySlug.get(row.categorySlug) ?? categoryBySlug.get("compras-outros") ?? null
            : null;
      const tx: Transaction = {
        id: `txn-${randomUUID()}`,
        type: row.type,
        description: row.description,
        merchant: null,
        amount: row.amount,
        occurredAt: `${plan.payDate}T12:00:00.000Z`,
        categoryId: category?.id ?? null,
        category,
        scope: "PERSONAL",
        isReimbursable: false,
        reimbursementStatus: "NONE",
        installmentCurrent: null,
        installmentTotal: null,
        source: plan.source,
        paymentMethod: "PAYROLL",
        statementId: null,
        payslipId,
        city: null,
        notes: null,
        cleanFingerprint: transactionCleanFingerprint({
          date: plan.payDate,
          amount: row.amount,
          description: row.description,
        }),
        updatedAt: now,
        createdAt: now,
      };
      state.transactions.unshift(tx);
      if (row.type === "INCOME") incomeImported += 1;
      else if (row.type === "EXPENSE") expenseImported += 1;
      else if (row.type === "TRANSFER") transferImported += 1;
    }

    let loansCreated = 0;
    let loansUpdated = 0;
    let loansClosed = 0;
    const activeLoans = state.debts.filter((debt) => debt.isActive && debt.kind === "PAYROLL_LOAN");
    const matched = new Set<string>();
    for (const loan of plan.loans) {
      let existingDebt = activeLoans.find(
        (debt) => debt.externalRef === loan.contractRef && !matched.has(debt.id),
      );
      if (!existingDebt) {
        existingDebt = activeLoans.find(
          (debt) =>
            !debt.externalRef &&
            !matched.has(debt.id) &&
            (debt.name.includes(loan.bank) ||
              Math.abs((debt.installmentAmount ?? 0) - loan.discountedAmount) < 0.02),
        );
      }
      if (existingDebt) {
        matched.add(existingDebt.id);
        existingDebt.installmentAmount = loan.discountedAmount;
        existingDebt.externalRef = loan.contractRef;
        existingDebt.isActive = true;
        if (Number.isFinite(loan.outstandingReported) && loan.outstandingReported > 0) {
          const reported = round2(loan.outstandingReported);
          existingDebt.outstandingBalance = reported;
          existingDebt.payoffBalance = reported;
          existingDebt.onTimeBalance = reported;
        }
        loansUpdated += 1;
      } else {
        const debt: Debt = {
          id: `debt-${randomUUID()}`,
          name: `Empréstimo consignado (Banco ${loan.bank})`,
          kind: "PAYROLL_LOAN",
          ...consignadoEstimateValues(loan.discountedAmount, loan.outstandingReported),
          installmentAmount: loan.discountedAmount,
          creditLimit: null,
          isActive: true,
          amortizationSystem: null,
          externalRef: loan.contractRef,
        };
        state.debts.push(debt);
        matched.add(debt.id);
        loansCreated += 1;
      }
    }
    if (plan.reconcileLoans) {
      for (const debt of activeLoans) {
        if (matched.has(debt.id)) continue;
        debt.isActive = false;
        loansClosed += 1;
      }
    }

    return {
      ...baseResult,
      payslipId,
      replacedProvisional,
      imported: plan.transactions.length,
      incomeImported,
      expenseImported,
      transferImported,
      loansCreated,
      loansUpdated,
      loansClosed,
    };
  }

  return db().$transaction(async (tx) => {
    const categories = await tx.category.findMany({ where: { userId } });
    const bySlug = new Map(categories.map((category: any) => [category.slug as string, category.id as string]));
    const existing = await tx.payslip.findUnique({
      where: {
        userId_referenceMonth_kind: {
          userId,
          referenceMonth: plan.referenceMonth,
          kind: plan.kind,
        },
      },
    });

    if (existing && !existing.isProvisional && plan.isProvisional) {
      return {
        ...baseResult,
        payslipId: existing.id,
        keptDefinitive: true,
        skipped: plan.transactions.length,
      };
    }

    const replacedProvisional = Boolean(existing && existing.isProvisional && !plan.isProvisional);
    const data = payslipData(plan);
    let payslipId: string;
    if (existing) {
      await tx.transaction.deleteMany({ where: { userId, payslipId: existing.id } });
      await tx.payslipItem.deleteMany({ where: { payslipId: existing.id } });
      await tx.payslipLoan.deleteMany({ where: { payslipId: existing.id } });
      await tx.payslip.update({ where: { id: existing.id }, data });
      payslipId = existing.id;
    } else {
      const created = await tx.payslip.create({
        data: {
          userId,
          referenceMonth: plan.referenceMonth,
          kind: plan.kind,
          ...data,
        },
      });
      payslipId = created.id;
    }

    if (plan.items.length > 0) {
      await tx.payslipItem.createMany({
        data: plan.items.map((item, index) => ({
          payslipId,
          code: item.code,
          description: item.description,
          amount: item.amount,
          quantity: item.quantity ?? null,
          kind: item.kind as any,
          sortOrder: index,
        })),
      });
    }
    if (plan.loans.length > 0) {
      await tx.payslipLoan.createMany({
        data: plan.loans.map((loan) => ({
          payslipId,
          bank: loan.bank,
          contractRef: loan.contractRef,
          totalAmount: loan.totalAmount,
          discountedAmount: loan.discountedAmount,
          outstandingReported: loan.outstandingReported,
        })),
      });
    }

    let incomeImported = 0;
    let expenseImported = 0;
    let transferImported = 0;
    for (const row of plan.transactions) {
      const categoryId =
        row.type === "INCOME"
          ? bySlug.get("salario") ?? null
          : row.categorySlug
            ? bySlug.get(row.categorySlug) ?? bySlug.get("compras-outros") ?? null
            : null;
      await tx.transaction.create({
        data: {
          userId,
          type: row.type as any,
          description: row.description,
          merchant: null,
          amount: row.amount,
          occurredAt: civilDateToNoonUtc(plan.payDate),
          categoryId,
          scope: "PERSONAL" as any,
          isReimbursable: false,
          reimbursementStatus: "NONE",
          installmentCurrent: null,
          installmentTotal: null,
          source: plan.source as any,
          paymentMethod: "PAYROLL" as any,
          payslipId,
          city: null,
          cleanFingerprint: transactionCleanFingerprint({
            date: plan.payDate,
            amount: row.amount,
            description: row.description,
          }),
        },
      });
      if (row.type === "INCOME") incomeImported += 1;
      else if (row.type === "EXPENSE") expenseImported += 1;
      else if (row.type === "TRANSFER") transferImported += 1;
    }

    let loansCreated = 0;
    let loansUpdated = 0;
    let loansClosed = 0;
    const activeLoans = await tx.debt.findMany({
      where: { userId, kind: "PAYROLL_LOAN", isActive: true },
    });
    const matched = new Set<string>();
    for (const loan of plan.loans) {
      let existingDebt = activeLoans.find(
        (debt: any) => debt.externalRef === loan.contractRef && !matched.has(debt.id),
      );
      if (!existingDebt) {
        existingDebt = activeLoans.find(
          (debt: any) =>
            !debt.externalRef &&
            !matched.has(debt.id) &&
            (String(debt.name ?? "").includes(loan.bank) ||
              Math.abs(Number(debt.installmentAmount ?? 0) - loan.discountedAmount) < 0.02),
        );
      }
      if (existingDebt) {
        matched.add(existingDebt.id);
        const updateData: Record<string, unknown> = {
          installmentAmount: loan.discountedAmount,
          externalRef: loan.contractRef,
          isActive: true,
        };
        if (Number.isFinite(loan.outstandingReported) && loan.outstandingReported > 0) {
          const reported = round2(loan.outstandingReported);
          updateData.outstandingBalance = reported;
          updateData.payoffBalance = reported;
          updateData.onTimeBalance = reported;
        }
        await tx.debt.update({
          where: { id: existingDebt.id },
          data: updateData,
        });
        loansUpdated += 1;
      } else {
        const createdDebt = await tx.debt.create({
          data: {
            userId,
            name: `Empréstimo consignado (Banco ${loan.bank})`,
            kind: "PAYROLL_LOAN" as any,
            ...consignadoEstimateValues(loan.discountedAmount, loan.outstandingReported),
            installmentAmount: loan.discountedAmount,
            externalRef: loan.contractRef,
            isActive: true,
          },
        });
        matched.add(createdDebt.id);
        loansCreated += 1;
      }
    }
    if (plan.reconcileLoans) {
      for (const debt of activeLoans) {
        if (matched.has(debt.id)) continue;
        await tx.debt.update({ where: { id: debt.id }, data: { isActive: false } });
        loansClosed += 1;
      }
    }

    return {
      ...baseResult,
      payslipId,
      replacedProvisional,
      imported: plan.transactions.length,
      incomeImported,
      expenseImported,
      transferImported,
      loansCreated,
      loansUpdated,
      loansClosed,
    };
  });
}

const SALARY_CREDIT_HINTS =
  /\b(ted|doc|pix|transferencia|salario|remuneracao|folha|adiantamento|decimo|13|ferias|recebida|recebido|credito|vencimento|pagamento)\b|cnpj removido|pessoa removida/;
const SALARY_BANK_METHODS = new Set(["PIX", "TED_DOC"]);

function payslipReconcileTargets(payslip: Payslip): number[] {
  const targets: number[] = [];
  const addTarget = (value: number) => {
    const rounded = round2(value);
    if (rounded > 0 && !targets.includes(rounded)) targets.push(rounded);
  };
  // Adiantamento quinzenal/salarial/13º (rubricas TRANSFER) e líquido.
  const summary = summarizePayslipItems(payslip.items);
  addTarget(summary.advanceTotal);
  addTarget(payslip.netTotal);
  // 1ª parcela/adiantamento do 13º via base 1301 ou rubrica correspondente.
  if (payslip.fgts13Base) addTarget(payslip.fgts13Base);
  for (const item of payslip.items) {
    if (item.kind === "TRANSFER") continue;
    const text = normalizeText(item.description);
    if (/\b(13|decimo|decima)\b/.test(text) || isAdvanceRubric(item)) addTarget(item.amount);
  }
  return targets;
}

function daysBetweenIsoDates(later: string, earlier: string): number | null {
  const toMs = (value: string) => {
    const match = String(value ?? "").match(/^(\d{4})-(\d{2})-(\d{2})/);
    if (!match) return null;
    return Date.UTC(Number(match[1]), Number(match[2]) - 1, Number(match[3]));
  };
  const a = toMs(later);
  const b = toMs(earlier);
  if (a === null || b === null) return null;
  return Math.round((a - b) / 86_400_000);
}

function isSalaryTEDCandidate(transaction: Transaction, targets: number[], payDate: string) {
  if (transaction.type !== "INCOME" || transaction.payslipId) return false;
  const method = normalizePaymentMethod(transaction.paymentMethod);
  if (!method || !SALARY_BANK_METHODS.has(method)) return false;
  if (!targets.some((target) => Math.abs(transaction.amount - target) <= 0.05 + 1e-9)) {
    return false;
  }
  const description = normalizeText(transaction.description);
  if (!SALARY_CREDIT_HINTS.test(description)) return false;
  const diff = daysBetweenIsoDates(transaction.occurredAt, payDate);
  if (diff === null) return false;
  // Crédito do adiantamento (dia 15) ou do líquido: janela de -20 a +5 dias da data de pagamento.
  return diff >= -20 && diff <= 5;
}

/**
 * Detecta TEDs/Pix salariais no extrato (adiantamento, líquido e 1ª parcela do
 * 13º, base 1301) e os converte em TRANSFER para não duplicar receitas.
 */
export async function reconcilePayslipBankTransactions(
  userId: string,
  options?: { respectManualOverride?: boolean },
): Promise<number> {
  const respectManualOverride = options?.respectManualOverride ?? true;
  if (isDemoMode()) {
    const state = await getDemoState();
    const payslips = sortPayslips(state.payslips).reverse();
    if (payslips.length === 0) return 0;
    const used = new Set<string>();
    let reconciled = 0;
    for (const payslip of payslips) {
      const targets = payslipReconcileTargets(payslip);
      if (targets.length === 0) continue;
      for (const transaction of state.transactions) {
        if (used.has(transaction.id)) continue;
        if (respectManualOverride && transaction.manualTypeOverride) continue;
        const normalizedTx = {
          ...transaction,
          paymentMethod: normalizePaymentMethod(transaction.paymentMethod),
        };
        if (!isSalaryTEDCandidate(normalizedTx, targets, payslip.payDate)) continue;
        transaction.type = "TRANSFER";
        transaction.scope = "PERSONAL";
        transaction.isReimbursable = false;
        transaction.reimbursementStatus = "NONE";
        transaction.notes = SALARY_RECONCILED_NOTE;
        transaction.manualTypeOverride = false;
        used.add(transaction.id);
        reconciled += 1;
      }
    }
    return reconciled;
  }

  const client = db();
  const rows = await client.payslip.findMany({
    where: { userId },
    include: { items: true, loans: true },
    orderBy: { payDate: "asc" },
  });
  if (rows.length === 0) return 0;
  const payslips = rows.map(mapPayslip);
  const candidates = await client.transaction.findMany({
    where: {
      userId,
      type: "INCOME",
      payslipId: null,
      ...(respectManualOverride ? { manualTypeOverride: false } : {}),
    },
    orderBy: { occurredAt: "asc" },
    include: { category: true },
  });
  const used = new Set<string>();
  const ids: string[] = [];
  for (const payslip of payslips) {
    const targets = payslipReconcileTargets(payslip);
    if (targets.length === 0) continue;
    for (const candidate of candidates) {
      if (used.has(candidate.id)) continue;
      const mapped = mapTransaction(candidate);
      if (!isSalaryTEDCandidate(mapped, targets, payslip.payDate)) continue;
      used.add(candidate.id);
      ids.push(candidate.id);
    }
  }
  if (ids.length > 0) {
    await client.transaction.updateMany({
      where: { id: { in: ids }, userId },
      data: {
        type: "TRANSFER",
        scope: "PERSONAL",
        isReimbursable: false,
        reimbursementStatus: "NONE",
        manualTypeOverride: false,
        notesEncrypted: encryptSensitive(SALARY_RECONCILED_NOTE),
      },
    });
  }
  return ids.length;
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
  payslips: number;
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
      payslips: state.payslips.length,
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
    state.payslips = [];
    state.refundPockets.set(userId, 0);
    state.accountFingerprints = {};
    state.duplicateDismissals = [];
    state.biWorkspaces = [];
    state.biBookmarks = [];
    const primaryDemoAccount =
      state.accounts
        .slice()
        .sort(
          (a, b) =>
            (a.sortOrder ?? 1) - (b.sortOrder ?? 1) || a.id.localeCompare(b.id),
        )[0] ??
      ({
        id: `acc-${randomUUID()}`,
        name: "Conta corrente",
        kind: "checking",
        displayAlias: "Conta 01",
        sortOrder: 1,
        isActive: true,
        balance: 0,
        overdraftLimit: null,
        monthlyRate: 0.08,
        openingBalance: null,
        lastStatementDate: null,
        lastBalanceVerified: null,
      } satisfies Account);
    Object.assign(primaryDemoAccount, {
      name: "Conta corrente",
      kind: "checking",
      displayAlias: "Conta 01",
      sortOrder: 1,
      isActive: true,
      balance: 0,
      openingBalance: null,
      lastStatementDate: null,
      lastBalanceVerified: null,
    });
    state.accounts = [primaryDemoAccount];
    return counts;
  }

  return db().$transaction(async (tx) => {
    const pocketBefore = await tx.refundPocket.findUnique({ where: { userId } });
    const accountsWithBalance = await tx.account.count({
      where: { userId, NOT: { balance: 0 } },
    });
    const existingAccounts = await tx.account.findMany({
      where: { userId },
      orderBy: [{ sortOrder: "asc" }, { createdAt: "asc" }, { id: "asc" }],
    });
    const primaryAccount = existingAccounts[0] ?? null;
    await tx.duplicateDismissal?.deleteMany({ where: { userId } });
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
    const payslips = await tx.payslip.deleteMany({ where: { userId } });
    await tx.biBookmark.deleteMany({ where: { userId } });
    await tx.biWorkspace.deleteMany({ where: { userId } });
    await tx.refundPocket.upsert({
      where: { userId },
      create: { userId, balance: 0 },
      update: { balance: 0 },
    });
    if (primaryAccount) {
      await tx.account.deleteMany({
        where: { userId, id: { not: primaryAccount.id } },
      });
      await tx.account.update({
        where: { id: primaryAccount.id },
        data: {
          displayAlias: "Conta 01",
          sortOrder: 1,
          isActive: true,
          balance: 0,
          accountFingerprintHash: null,
          fingerprintKeyVersion: 1,
          openingBalance: null,
          lastStatementDate: null,
          lastBalanceVerified: null,
        },
      });
    } else {
      await tx.account.create({
        data: {
          userId,
          name: "Conta corrente",
          kind: "checking",
          displayAlias: "Conta 01",
          sortOrder: 1,
          isActive: true,
          balance: 0,
          monthlyRate: 0.08,
        },
      });
    }

    return {
      transactions: transactions.count,
      debts: debts.count,
      recurring: recurring.count,
      importBatches: importBatches.count,
      merchantRules: merchantRules.count,
      investments: investments.count,
      snapshots: snapshots.count,
      creditCardStatements: creditCardStatements.count,
      payslips: payslips.count,
      refundPocket: pocketBefore ? 1 : 0,
      accounts: accountsWithBalance,
    };
  });
}

export type DeleteTransactionResult =
  | {
      ok: true;
      reversedPocketAmount: number;
      pocketBalance: number;
    }
  | {
      ok: false;
      code: "NOT_FOUND" | "CONFIRM_REVERSE_POCKET_REQUIRED";
    };

/**
 * Exclui um lançamento com proteção atômica do cofre:
 * - Se `EXPENSE PROFESSIONAL RECEIVED`, exige `confirmReversePocket` e estorna
 *   `max(0, saldo - valor)` somente se a exclusão condicional ocorreu (count=1).
 */
export async function deleteTransactionWithPocket(
  userId: string,
  id: string,
  options?: { confirmReversePocket?: boolean },
): Promise<DeleteTransactionResult> {
  if (isDemoMode()) {
    const state = await getDemoState();
    const index = state.transactions.findIndex((t) => t.id === id);
    if (index < 0) return { ok: false, code: "NOT_FOUND" };
    const tx = state.transactions[index];
    const scope = effectiveTransactionScope(tx);
    const isReceivedProfessional =
      tx.type === "EXPENSE" && scope === "PROFESSIONAL" && tx.reimbursementStatus === "RECEIVED";
    if (isReceivedProfessional && !options?.confirmReversePocket) {
      return { ok: false, code: "CONFIRM_REVERSE_POCKET_REQUIRED" };
    }
    state.transactions.splice(index, 1);
    if (Array.isArray(state.duplicateDismissals)) {
      state.duplicateDismissals = state.duplicateDismissals.filter(
        (item) => item.txIdA !== id && item.txIdB !== id,
      );
    }
    let reversedPocketAmount = 0;
    let pocketBalance = state.refundPockets.get(userId) ?? 0;
    if (isReceivedProfessional) {
      reversedPocketAmount = tx.amount;
      pocketBalance = demoAdjustRefundPocket(state, userId, -tx.amount);
    }
    return { ok: true, reversedPocketAmount, pocketBalance };
  }

  const client = db();
  return client.$transaction(async (tx: any) => {
    await tx.$queryRaw`SELECT "id" FROM "Transaction" WHERE "id" = ${id} AND "userId" = ${userId} FOR UPDATE`;
    const currentRow = await tx.transaction.findFirst({
      where: { id, userId },
      include: { category: true },
    });
    if (!currentRow) return { ok: false as const, code: "NOT_FOUND" as const };
    const existing = mapTransaction(currentRow);
    const scope = effectiveTransactionScope(existing);
    const isReceivedProfessional =
      existing.type === "EXPENSE" &&
      scope === "PROFESSIONAL" &&
      existing.reimbursementStatus === "RECEIVED";
    if (isReceivedProfessional && !options?.confirmReversePocket) {
      return { ok: false as const, code: "CONFIRM_REVERSE_POCKET_REQUIRED" as const };
    }

    const deleted = isReceivedProfessional
      ? await tx.transaction.deleteMany({
          where: {
            id,
            userId,
            type: "EXPENSE",
            scope: "PROFESSIONAL",
            reimbursementStatus: "RECEIVED",
          },
        })
      : await tx.transaction.deleteMany({ where: { id, userId } });

    if (deleted.count === 0) {
      // Corrida: estado mudou ou já foi excluído. Reavalia sem duplo estorno.
      const still = await tx.transaction.findFirst({ where: { id, userId } });
      if (!still) return { ok: false as const, code: "NOT_FOUND" as const };
      const fallbackDeleted = await tx.transaction.deleteMany({ where: { id, userId } });
      if (fallbackDeleted.count === 0) {
        return { ok: false as const, code: "NOT_FOUND" as const };
      }
      const pocket = await tx.refundPocket.findUnique({ where: { userId } });
      return {
        ok: true as const,
        reversedPocketAmount: 0,
        pocketBalance: pocket ? n(pocket.balance) : 0,
      };
    }

    if (isReceivedProfessional) {
      const pocketBalance = await adjustRefundPocketInTx(tx, userId, -existing.amount);
      return {
        ok: true as const,
        reversedPocketAmount: existing.amount,
        pocketBalance,
      };
    }
    const pocket = await tx.refundPocket.findUnique({ where: { userId } });
    return {
      ok: true as const,
      reversedPocketAmount: 0,
      pocketBalance: pocket ? n(pocket.balance) : 0,
    };
  });
}

export async function deleteTransaction(userId: string, id: string) {
  const result = await deleteTransactionWithPocket(userId, id, {
    confirmReversePocket: false,
  });
  return result.ok;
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
    declaredPurchasesTotal:
      row.declaredPurchasesTotal == null ? null : n(row.declaredPurchasesTotal),
    nextInvoiceAmount: row.nextInvoiceAmount == null ? null : n(row.nextInvoiceAmount),
    otherInvoicesAmount: row.otherInvoicesAmount == null ? null : n(row.otherInvoicesAmount),
    previousInvoiceTotal:
      row.previousInvoiceTotal == null ? null : n(row.previousInvoiceTotal),
    lastPaymentAmount: row.lastPaymentAmount == null ? null : n(row.lastPaymentAmount),
    lastPaymentDate: iso(row.lastPaymentDate),
    financedBalance: row.financedBalance == null ? null : n(row.financedBalance),
  };
}

export async function getAccounts(userId: string): Promise<Account[]> {
  if (isDemoMode()) {
    const state = await getDemoState();
    return state.accounts
      .slice()
      .sort(
        (a, b) =>
          (a.sortOrder ?? 1) - (b.sortOrder ?? 1) || a.id.localeCompare(b.id),
      )
      .map((a) => ({ ...a }));
  }
  const rows = await db().account.findMany({
    where: { userId },
    orderBy: [{ sortOrder: "asc" }, { createdAt: "asc" }, { id: "asc" }],
  });
  return rows.map(mapAccount);
}

export type AccountUpdateInput = {
  displayAlias?: string;
  sortOrder?: number;
  isActive?: boolean;
};

export type PublicAccountsOverview = {
  accounts: PublicAccountDto[];
  consolidated: AccountsConsolidatedSummary;
};

/** DTO público de contas: somente rótulo neutro e números (zero marca/banco/hash). */
export async function getPublicAccountsOverview(
  userId: string,
): Promise<PublicAccountsOverview> {
  const accounts = await getAccounts(userId);
  const sorted = accounts
    .slice()
    .sort(
      (a, b) => (a.sortOrder ?? 1) - (b.sortOrder ?? 1) || a.id.localeCompare(b.id),
    );
  return {
    accounts: sorted.map(toPublicAccountDto),
    consolidated: summarizeConsolidatedAccounts(sorted),
  };
}

export async function updateAccountForUser(
  userId: string,
  id: string,
  input: AccountUpdateInput,
): Promise<PublicAccountDto | null> {
  if (isDemoMode()) {
    const state = await getDemoState();
    const account = state.accounts.find((item) => item.id === id);
    if (!account) return null;
    if (input.displayAlias !== undefined) account.displayAlias = input.displayAlias;
    if (input.sortOrder !== undefined) account.sortOrder = input.sortOrder;
    if (input.isActive !== undefined) account.isActive = input.isActive;
    return toPublicAccountDto(account);
  }
  const existing = await db().account.findFirst({ where: { id, userId } });
  if (!existing) return null;
  const updated = await db().account.update({
    where: { id: existing.id },
    data: {
      ...(input.displayAlias !== undefined ? { displayAlias: input.displayAlias } : {}),
      ...(input.sortOrder !== undefined ? { sortOrder: input.sortOrder } : {}),
      ...(input.isActive !== undefined ? { isActive: input.isActive } : {}),
    },
  });
  return toPublicAccountDto(mapAccount(updated));
}

export type ResolveImportAccountInput = {
  documentType?: ImportDocumentType | null;
  metadata?: DocumentMetadata | null;
  targetAccount?:
    | { mode: "EXISTING"; accountId: string }
    | { mode: "NEW" }
    | null;
  /** Token efêmero (em memória) usado apenas para calcular o HMAC. */
  accountMatchKey?: string | null;
};

export type ResolvedImportAccount = {
  id: string;
  displayAlias: string;
  sortOrder: number;
  isActive: boolean;
  created: boolean;
  fingerprintKeyVersion: number;
};

function resolvedAccountDto(
  account: Account,
  created: boolean,
): ResolvedImportAccount {
  return {
    id: account.id,
    displayAlias: account.displayAlias ?? "Conta 01",
    sortOrder: account.sortOrder ?? 1,
    isActive: account.isActive !== false,
    created,
    fingerprintKeyVersion: 1,
  };
}

function ensureNotArchived(account: Account) {
  if (account.isActive === false) {
    const error = new Error("Conta arquivada. Reative a conta antes de importar.");
    (error as Error & { code?: string }).code = "ACCOUNT_INACTIVE";
    throw error;
  }
}

function createDemoAnonymousAccount(
  state: Awaited<ReturnType<typeof getDemoState>>,
  matchHash: string | null,
): Account {
  state.accountFingerprints ??= {};
  const alias = nextAccountAlias(state.accounts);
  const sortOrder = nextAccountSortOrder(state.accounts);
  if (matchHash) {
    for (const [accountId, fp] of Object.entries(state.accountFingerprints)) {
      if (fp.hash === matchHash) delete state.accountFingerprints[accountId];
    }
  }
  const account: Account = {
    id: `acc-${randomUUID()}`,
    name: alias,
    kind: "checking",
    displayAlias: alias,
    sortOrder,
    isActive: true,
    balance: 0,
    overdraftLimit: null,
    monthlyRate: 0.08,
    openingBalance: null,
    lastStatementDate: null,
    lastBalanceVerified: null,
  };
  state.accounts.push(account);
  if (matchHash) {
    state.accountFingerprints[account.id] = { hash: matchHash, keyVersion: 1 };
  }
  return account;
}

function bindDemoFingerprint(
  state: Awaited<ReturnType<typeof getDemoState>>,
  account: Account,
  matchHash: string | null,
) {
  if (!matchHash) return;
  state.accountFingerprints ??= {};
  if (state.accountFingerprints[account.id]) return;
  for (const [accountId, fp] of Object.entries(state.accountFingerprints)) {
    if (accountId !== account.id && fp.hash === matchHash) {
      delete state.accountFingerprints[accountId];
    }
  }
  state.accountFingerprints[account.id] = { hash: matchHash, keyVersion: 1 };
}

async function createPrismaAnonymousAccount(
  client: any,
  userId: string,
  matchHash: string | null,
): Promise<Account> {
  const accounts = await client.account.findMany({
    where: { userId },
    select: { id: true, displayAlias: true, sortOrder: true, createdAt: true },
  });
  const alias = nextAccountAlias(accounts);
  const sortOrder = nextAccountSortOrder(accounts);
  if (matchHash) {
    // Evita colisão no índice único (userId, accountFingerprintHash) quando o
    // usuário escolhe criar nova conta mesmo com token semelhante.
    await client.account.updateMany({
      where: { userId, accountFingerprintHash: matchHash },
      data: { accountFingerprintHash: null },
    });
  }
  const created = await client.account.create({
    data: {
      userId,
      name: alias,
      kind: "checking",
      displayAlias: alias,
      sortOrder,
      isActive: true,
      balance: 0,
      overdraftLimit: null,
      monthlyRate: 0.08,
      accountFingerprintHash: matchHash,
      fingerprintKeyVersion: 1,
    },
  });
  return mapAccount(created);
}

/**
 * Resolve a conta anonimizada alvo de uma importação BANK_STATEMENT:
 * 1) seleção explícita EXISTING/NEW do wizard;
 * 2) `metadata.bank.accountId` (compatibilidade/API);
 * 3) correspondência por HMAC do token efêmero (conta ativa);
 * 4) fallback legado para a conta primária ativa (ou cria Conta 01).
 * O token efêmero nunca é persistido nem logado; apenas o HMAC opaco é salvo.
 */
export async function resolveImportAccount(
  userId: string,
  input: ResolveImportAccountInput,
): Promise<ResolvedImportAccount | null> {
  if (input.documentType !== "BANK_STATEMENT") return null;
  const normalizedKey = normalizeAccountMatchKey(input.accountMatchKey ?? "");
  const matchHash = normalizedKey
    ? computeAccountFingerprintHash(userId, normalizedKey)
    : null;
  const target = input.targetAccount ?? null;

  if (isDemoMode()) {
    const state = await getDemoState();
    state.accountFingerprints ??= {};
    state.accounts.forEach((account) => {
      if (account.displayAlias == null) {
        account.displayAlias = `Conta ${String(account.sortOrder ?? 1).padStart(2, "0")}`;
      }
      if (account.sortOrder == null) account.sortOrder = 1;
      if (account.isActive == null) account.isActive = true;
    });

    if (target?.mode === "EXISTING") {
      const account = state.accounts.find((item) => item.id === target.accountId);
      if (!account) {
        const error = new Error("Conta não encontrada.");
        (error as Error & { code?: string }).code = "ACCOUNT_NOT_FOUND";
        throw error;
      }
      ensureNotArchived(account);
      bindDemoFingerprint(state, account, matchHash);
      return resolvedAccountDto(account, false);
    }
    if (target?.mode === "NEW") {
      const account = createDemoAnonymousAccount(state, matchHash);
      return resolvedAccountDto(account, true);
    }
    const metadataAccountId = input.metadata?.bank?.accountId ?? null;
    if (metadataAccountId) {
      const account = state.accounts.find((item) => item.id === metadataAccountId);
      if (!account) {
        const error = new Error("Conta não encontrada.");
        (error as Error & { code?: string }).code = "ACCOUNT_NOT_FOUND";
        throw error;
      }
      ensureNotArchived(account);
      bindDemoFingerprint(state, account, matchHash);
      return resolvedAccountDto(account, false);
    }
    if (matchHash) {
      const matchedId = Object.entries(state.accountFingerprints).find(
        ([accountId, fp]) =>
          fp.hash === matchHash &&
          state.accounts.some((item) => item.id === accountId && item.isActive !== false),
      )?.[0];
      const matched = matchedId
        ? state.accounts.find((item) => item.id === matchedId)
        : null;
      if (matched) return resolvedAccountDto(matched, false);
    }
    const primary =
      activeAccountsSorted(state.accounts)[0] ??
      createDemoAnonymousAccount(state, null);
    return resolvedAccountDto(primary, false);
  }

  const client = db();
  if (target?.mode === "EXISTING") {
    const existing = await client.account.findFirst({ where: { id: target.accountId, userId } });
    if (!existing) {
      const error = new Error("Conta não encontrada.");
      (error as Error & { code?: string }).code = "ACCOUNT_NOT_FOUND";
      throw error;
    }
    const mapped = mapAccount(existing);
    ensureNotArchived(mapped);
    let updated = existing;
    if (matchHash && !existing.accountFingerprintHash) {
      await client.account.updateMany({
        where: { userId, accountFingerprintHash: matchHash, id: { not: existing.id } },
        data: { accountFingerprintHash: null },
      });
      updated = await client.account.update({
        where: { id: existing.id },
        data: { accountFingerprintHash: matchHash, fingerprintKeyVersion: 1 },
      });
    }
    return resolvedAccountDto(mapAccount(updated), false);
  }
  if (target?.mode === "NEW") {
    const created = await createPrismaAnonymousAccount(client, userId, matchHash);
    return resolvedAccountDto(created, true);
  }
  const metadataAccountId = input.metadata?.bank?.accountId ?? null;
  if (metadataAccountId) {
    const existing = await client.account.findFirst({ where: { id: metadataAccountId, userId } });
    if (!existing) {
      const error = new Error("Conta não encontrada.");
      (error as Error & { code?: string }).code = "ACCOUNT_NOT_FOUND";
      throw error;
    }
    const mapped = mapAccount(existing);
    ensureNotArchived(mapped);
    let updated = existing;
    if (matchHash && !existing.accountFingerprintHash) {
      await client.account.updateMany({
        where: { userId, accountFingerprintHash: matchHash, id: { not: existing.id } },
        data: { accountFingerprintHash: null },
      });
      updated = await client.account.update({
        where: { id: existing.id },
        data: { accountFingerprintHash: matchHash, fingerprintKeyVersion: 1 },
      });
    }
    return resolvedAccountDto(mapAccount(updated), false);
  }
  if (matchHash) {
    const matched = await client.account.findFirst({
      where: { userId, isActive: true, accountFingerprintHash: matchHash },
    });
    if (matched) return resolvedAccountDto(mapAccount(matched), false);
  }
  const primaryRow = await client.account.findFirst({
    where: { userId, isActive: true },
    orderBy: [{ sortOrder: "asc" }, { createdAt: "asc" }, { id: "asc" }],
  });
  if (primaryRow) return resolvedAccountDto(mapAccount(primaryRow), false);
  const created = await createPrismaAnonymousAccount(client, userId, null);
  return resolvedAccountDto(created, true);
}

/** Resolve token efêmero → id de conta ativa correspondente (sem expor hash/banco). */
export async function findAccountIdByMatchKey(
  userId: string,
  rawMatchKey: string,
): Promise<{ accountId: string } | null> {
  const normalizedKey = normalizeAccountMatchKey(rawMatchKey);
  if (!normalizedKey) return null;
  const matchHash = computeAccountFingerprintHash(userId, normalizedKey);
  if (isDemoMode()) {
    const state = await getDemoState();
    state.accountFingerprints ??= {};
    const matchedId = Object.entries(state.accountFingerprints).find(
      ([accountId, fp]) =>
        fp.hash === matchHash &&
        state.accounts.some((item) => item.id === accountId && item.isActive !== false),
    )?.[0];
    return matchedId ? { accountId: matchedId } : null;
  }
  const matched = await db().account.findFirst({
    where: { userId, isActive: true, accountFingerprintHash: matchHash },
    select: { id: true },
  });
  return matched ? { accountId: matched.id } : null;
}

export async function getDebts(userId: string): Promise<Debt[]> {
  if (isDemoMode()) {
    const state = await getDemoState();
    return state.debts.filter((debt) => debt.isActive).map((d) => ({ ...d }));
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

function demoAdjustRefundPocket(state: any, userId: string, delta: number): number {
  const current = state.refundPockets.get(userId) ?? 0;
  const next =
    delta >= 0
      ? Number((current + delta).toFixed(2))
      : Number(Math.max(0, current - Math.abs(delta)).toFixed(2));
  state.refundPockets.set(userId, next);
  return next;
}

/**
 * Ajuste atômico do cofre dentro de uma transação Prisma:
 * - delta > 0: crédito (`balance = balance + delta`)
 * - delta < 0: débito limitado a zero (`GREATEST(0, balance - |delta|)`)
 * O UPDATE atômico no PostgreSQL evita lost updates/TOCTOU entre chamadas.
 */
async function adjustRefundPocketInTx(tx: any, userId: string, delta: number): Promise<number> {
  await tx.refundPocket.upsert({
    where: { userId },
    create: { userId, balance: 0 },
    update: { updatedAt: new Date() },
  });
  const amount = Math.abs(delta).toFixed(2);
  const rows =
    delta >= 0
      ? await tx.$queryRaw`UPDATE "RefundPocket" SET "balance" = "balance" + ${amount}::numeric, "updatedAt" = NOW() WHERE "userId" = ${userId} RETURNING "balance"`
      : await tx.$queryRaw`UPDATE "RefundPocket" SET "balance" = GREATEST(0, "balance" - ${amount}::numeric), "updatedAt" = NOW() WHERE "userId" = ${userId} RETURNING "balance"`;
  const row = Array.isArray(rows) ? rows[0] : rows;
  return n(row?.balance ?? 0);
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
  meta?: { ipHash?: string | null },
): Promise<{ action: "create" | "update" }> {
  if (isDemoMode()) {
    const state = await getDemoState();
    const category = state.categories.find((c) => c.slug === data.categorySlug);
    const existing = state.merchantRules.find((r) => r.merchantKey === data.merchantKey);
    let action: "create" | "update" = "create";
    let hits = 1;
    if (existing) {
      action = "update";
      existing.categoryId = category?.id ?? existing.categoryId;
      existing.reimbursable = data.reimbursable;
      existing.hits += 1;
      hits = existing.hits;
    } else {
      state.merchantRules.push({
        id: `rule-${randomUUID()}`,
        merchantKey: data.merchantKey,
        categoryId: category?.id ?? null,
        reimbursable: data.reimbursable,
        hits: 1,
      });
    }
    await addAuditLog({
      userId,
      action: action === "create" ? "merchant_rule.create" : "merchant_rule.update",
      ipHash: meta?.ipHash ?? null,
      metadata: {
        categorySlug: data.categorySlug,
        reimbursable: data.reimbursable,
        hits,
      },
    });
    return { action };
  }
  const client = db();
  const category = await client.category.findFirst({ where: { userId, slug: data.categorySlug } });
  const existing = await client.merchantRule.findUnique({
    where: { userId_merchantKey: { userId, merchantKey: data.merchantKey } },
    select: { id: true },
  });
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
  const action: "create" | "update" = existing ? "update" : "create";
  await addAuditLog({
    userId,
    action: action === "create" ? "merchant_rule.create" : "merchant_rule.update",
    ipHash: meta?.ipHash ?? null,
    metadata: {
      categorySlug: data.categorySlug,
      reimbursable: data.reimbursable,
      hits: existing ? undefined : 1,
    },
  });
  return { action };
}

export async function deleteMerchantRule(
  userId: string,
  merchantKey: string,
  meta?: { ipHash?: string | null },
): Promise<boolean> {
  if (isDemoMode()) {
    const state = await getDemoState();
    const before = state.merchantRules.length;
    state.merchantRules = state.merchantRules.filter((rule) => rule.merchantKey !== merchantKey);
    const deleted = state.merchantRules.length < before;
    if (deleted) {
      await addAuditLog({
        userId,
        action: "merchant_rule.delete",
        ipHash: meta?.ipHash ?? null,
        metadata: { deleted: true },
      });
    }
    return deleted;
  }
  const result = await db().merchantRule.deleteMany({ where: { userId, merchantKey } });
  const deleted = result.count > 0;
  if (deleted) {
    await addAuditLog({
      userId,
      action: "merchant_rule.delete",
      ipHash: meta?.ipHash ?? null,
      metadata: { deleted: true },
    });
  }
  return deleted;
}

export type ImportSyncInput = {
  documentType?: ImportDocumentType | null;
  metadata?: DocumentMetadata | null;
  rows?: Array<{ description: string; amount: number; type?: TransactionType; date?: string }>;
  /** Evita duplicar o contrato quando `contracts` explícitos foram enviados. */
  skipFinancingDebt?: boolean;
  /** Conta alvo resolvida no servidor (BANK_STATEMENT). */
  accountId?: string | null;
  /** Data de corte do extrato (YYYY-MM-DD); derivada de `rows[].date` se ausente. */
  statementDate?: string | null;
  /**
   * Quando `false`, o usuário recusou atualizar os metadados do cabeçalho no
   * diff: a sincronização de conta/cartão/dívidas/recorrências é ignorada
   * (os lançamentos já tratados continuam válidos). Default `true` preserva o
   * comportamento legado das chamadas sem `replaceDocumentMetadata`.
   */
  updateMetadata?: boolean;
};

export type ImportSyncResult = {
  accountUpdated: boolean;
  accountBalance: number | null;
  overdraftLimit: number | null;
  accountId?: string | null;
  accountDisplayAlias?: string | null;
  retroactiveStatement?: boolean;
  recurringUpserted: number;
  debtsCreated: number;
  debtsUpdated: number;
  cardPaymentsReconciled: number;
  creditCardStatementId: string | null;
  payslipId?: string | null;
  payslipReplaced?: boolean;
  payslipKeptDefinitive?: boolean;
  payslipBankReconciled?: number;
  payslipLoansClosed?: number;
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
  declaredPurchasesTotal: number | null;
  nextInvoiceAmount: number | null;
  otherInvoicesAmount: number | null;
  previousInvoiceTotal: number | null;
  lastPaymentAmount: number | null;
  lastPaymentDate: string | null;
  financedBalance: number | null;
};

type SyncPlan = {
  account: {
    targetAccountId?: string | null;
    balance?: number;
    overdraftLimit?: number;
    openingBalance?: number | null;
    lastStatementDate?: string | null;
    lastBalanceVerified?: boolean | null;
  } | null;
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
  return deriveCycleOpeningDate(closingDate) ?? closingDate;
}

function optionalRound2(value: unknown): number | null {
  return typeof value === "number" && Number.isFinite(value) ? round2(value) : null;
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
    // Encargos nunca são fabricados por resíduo (`invoice - purchases`):
    // somente o valor real extraído da seção própria da fatura (0 se ausente).
    chargesAmount: round2(card.chargesAmount ?? 0),
    creditLimitTotal: optionalRound2(card.creditLimitTotal ?? card.creditLimit),
    creditLimitUsed: optionalRound2(card.creditLimitUsed),
    creditLimitAvailable: optionalRound2(card.creditLimitAvailable),
    futureInstallmentsTotal: optionalRound2(
      card.futureInstallmentsTotal ?? card.futureCommitted,
    ),
    declaredPurchasesTotal: optionalRound2(card.declaredPurchasesTotal),
    nextInvoiceAmount: optionalRound2(card.nextInvoiceAmount),
    otherInvoicesAmount: optionalRound2(card.otherInvoicesAmount),
    previousInvoiceTotal: optionalRound2(card.previousInvoiceTotal),
    lastPaymentAmount: optionalRound2(card.lastPaymentAmount),
    lastPaymentDate: card.lastPaymentDate ? card.lastPaymentDate.slice(0, 10) : null,
    financedBalance: optionalRound2(card.financedBalance),
  };
}

const round2 = (value: number) => Number(value.toFixed(2));

function matchesInvoicePayment(amount: number, invoiceTotal: number) {
  if (!Number.isFinite(invoiceTotal) || invoiceTotal <= 0) return false;
  return Math.abs(amount - invoiceTotal) <= Math.max(1, invoiceTotal * 0.02) + 1e-9;
}

/**
 * Faturas do usuário enriquecidas com a soma/quantidade de compras
 * `CREDIT_CARD` já vinculadas (statementId ou dentro do ciclo).
 */
function loadStatementCandidatesDemo(state: any): CardStatementPaymentCandidate[] {
  return (state.creditCardStatements ?? []).map((statement: CreditCardStatement) => {
    const opening = new Date(statement.openingDate);
    const closing = new Date(statement.closingDate);
    closing.setHours(23, 59, 59, 999);
    const linked = (state.transactions as Transaction[]).filter((transaction) => {
      if (
        transaction.type !== "EXPENSE" ||
        normalizePaymentMethod(transaction.paymentMethod) !== "CREDIT_CARD"
      ) {
        return false;
      }
      if (transaction.statementId) return transaction.statementId === statement.id;
      const date = new Date(transaction.occurredAt);
      return date >= opening && date <= closing;
    });
    return {
      id: statement.id,
      referenceMonth: statement.referenceMonth,
      closingDate: statement.closingDate,
      dueDate: statement.dueDate,
      totalAmount: statement.totalInvoiceAmount,
      linkedTransactionsTotal: round2(linked.reduce((acc, transaction) => acc + transaction.amount, 0)),
      linkedTransactionsCount: linked.length,
    };
  });
}

async function loadStatementCandidatesPrisma(
  client: any,
  userId: string,
): Promise<CardStatementPaymentCandidate[]> {
  const statements = await client.creditCardStatement.findMany({ where: { userId } });
  if (statements.length === 0) return [];
  const statementIds = statements.map((statement: any) => statement.id);
  const starts = statements.map((statement: any) => new Date(statement.openingDate).getTime());
  const ends = statements.map((statement: any) => new Date(statement.closingDate).getTime());
  const rangeStart = new Date(Math.min(...starts));
  const rangeEnd = new Date(Math.max(...ends));
  rangeEnd.setHours(23, 59, 59, 999);
  const purchases = await client.transaction.findMany({
    where: {
      userId,
      type: "EXPENSE",
      paymentMethod: "CREDIT_CARD",
      OR: [
        { statementId: { in: statementIds } },
        { statementId: null, occurredAt: { gte: rangeStart, lte: rangeEnd } },
      ],
    },
    select: { statementId: true, occurredAt: true, amount: true },
  });
  return statements.map((statement: any) => {
    const opening = new Date(statement.openingDate);
    const closing = new Date(statement.closingDate);
    closing.setHours(23, 59, 59, 999);
    const linked = purchases.filter((purchase: any) => {
      if (purchase.statementId) return purchase.statementId === statement.id;
      const date = new Date(purchase.occurredAt);
      return date >= opening && date <= closing;
    });
    const total = linked.reduce((acc: number, purchase: any) => acc + Number(purchase.amount), 0);
    return {
      id: statement.id,
      referenceMonth: statement.referenceMonth,
      closingDate: iso(statement.closingDate) ?? "",
      dueDate: iso(statement.dueDate) ?? "",
      totalAmount: n(statement.totalInvoiceAmount),
      linkedTransactionsTotal: round2(total),
      linkedTransactionsCount: linked.length,
    };
  });
}

function reconcileCardPaymentsInDemo(
  state: any,
  options?: { respectManualOverride?: boolean },
): number {
  const respectManualOverride = options?.respectManualOverride ?? true;
  const statements = loadStatementCandidatesDemo(state);
  if (statements.length === 0) return 0;
  let converted = 0;
  for (const transaction of state.transactions as Transaction[]) {
    if (respectManualOverride && transaction.manualTypeOverride) continue;
    const isExpense = transaction.type === "EXPENSE";
    const isTransferCandidate =
      transaction.type === "TRANSFER" && !transaction.statementId && !transaction.payslipId;
    if (!isExpense && !isTransferCandidate) continue;
    const match = matchCardPaymentToStatement(
      {
        description: transaction.description,
        amount: transaction.amount,
        occurredAt: transaction.occurredAt,
        type: transaction.type,
        paymentMethod: transaction.paymentMethod,
      },
      statements,
      { acceptTransfer: isTransferCandidate },
    );
    if (!match) continue;
    transaction.statementId = match.statementId;
    if (isExpense) {
      transaction.type = "TRANSFER";
      transaction.scope = "PERSONAL";
      transaction.isReimbursable = false;
      transaction.reimbursementStatus = "NONE";
    }
    transaction.manualTypeOverride = false;
    converted += 1;
  }
  return converted;
}

async function reconcileCardPaymentsPrisma(
  client: any,
  userId: string,
  options?: { respectManualOverride?: boolean },
): Promise<number> {
  const respectManualOverride = options?.respectManualOverride ?? true;
  const statements = await loadStatementCandidatesPrisma(client, userId);
  if (statements.length === 0) return 0;
  const candidates = await client.transaction.findMany({
    where: {
      userId,
      ...(respectManualOverride ? { manualTypeOverride: false } : {}),
      OR: [{ type: "EXPENSE" }, { type: "TRANSFER", statementId: null }],
    },
    select: {
      id: true,
      description: true,
      amount: true,
      occurredAt: true,
      paymentMethod: true,
      type: true,
      payslipId: true,
      statementId: true,
    },
  });
  let converted = 0;
  for (const row of candidates) {
    const method = normalizePaymentMethod(row.paymentMethod);
    if (method === "CREDIT_CARD") continue;
    const isExpense = row.type === "EXPENSE";
    const isTransferCandidate =
      row.type === "TRANSFER" && !row.statementId && !row.payslipId;
    if (!isExpense && !isTransferCandidate) continue;
    const match = matchCardPaymentToStatement(
      {
        description: row.description,
        amount: n(row.amount),
        occurredAt: iso(row.occurredAt) ?? "",
        type: row.type,
        paymentMethod: row.paymentMethod,
      },
      statements,
      { acceptTransfer: isTransferCandidate },
    );
    if (!match) continue;
    await client.transaction.update({
      where: { id: row.id },
      data: {
        ...(isExpense
          ? { type: "TRANSFER", scope: "PERSONAL", isReimbursable: false, reimbursementStatus: "NONE" }
          : {}),
        manualTypeOverride: false,
        statementId: match.statementId,
      },
    });
    converted += 1;
  }
  return converted;
}

async function rebuildSnapshotsAfterReconcile(userId: string) {
  try {
    const { rebuildMonthlySnapshots } = await import("@/lib/monthly-snapshots");
    await rebuildMonthlySnapshots(userId);
  } catch (error) {
    logFailure("warn", "reconcile.monthly_snapshots_failed", error);
  }
}

/**
 * Encontra a fatura compatível para um lançamento específico (usado na ação
 * manual "Conciliar como pagamento de fatura" via PATCH /api/transactions/[id]).
 * No modo manual o padrão de descrição não é obrigatório.
 */
export async function findCardStatementMatchForTransaction(
  userId: string,
  transaction: Pick<Transaction, "description" | "amount" | "occurredAt" | "type" | "paymentMethod">,
): Promise<CardPaymentStatementMatch | null> {
  if (transaction.type !== "EXPENSE") return null;
  const payment = {
    description: transaction.description,
    amount: transaction.amount,
    occurredAt: transaction.occurredAt,
    type: transaction.type,
    paymentMethod: transaction.paymentMethod,
  };
  if (isDemoMode()) {
    const state = await getDemoState();
    return matchCardPaymentToStatement(payment, loadStatementCandidatesDemo(state), {
      requirePattern: false,
    });
  }
  const statements = await loadStatementCandidatesPrisma(db(), userId);
  return matchCardPaymentToStatement(payment, statements, { requirePattern: false });
}

/**
 * Saneamento retroativo idempotente: varre os lançamentos do usuário,
 * converte pagamentos de fatura duplicados (EXPENSE que casam com
 * CreditCardStatement) em TRANSFER vinculados à fatura e reconstrói os
 * MonthlySnapshots afetados. Executado após importações e exposto em
 * POST /api/transactions/reconcile.
 */
export async function reconcileExistingUserDuplicates(
  userId: string,
  options?: { respectManualOverride?: boolean },
): Promise<number> {
  if (isDemoMode()) {
    const state = await getDemoState();
    if (!state.users.some((user) => user.id === userId)) return 0;
    const converted = reconcileCardPaymentsInDemo(state, options);
    await rebuildSnapshotsAfterReconcile(userId);
    return converted;
  }
  const converted = await reconcileCardPaymentsPrisma(db(), userId, options);
  await rebuildSnapshotsAfterReconcile(userId);
  return converted;
}

/**
 * Reconciliação cross-account: pareia saídas EXPENSE (PIX/TED_DOC) de uma
 * conta própria com entradas INCOME (PIX/TED_DOC) de OUTRA conta do mesmo
 * usuário, mesmo valor exato e data a ±1 dia. Correspondências únicas e não
 * ambíguas convertem ambas as pontas em TRANSFER com o mesmo transferGroupId,
 * sem duplicar receitas/despesas; os snapshots mensais são reconstruídos.
 * Retorna a quantidade de pares reconciliados (2 transações por par).
 */
export async function reconcileCrossAccountTransfers(
  userId: string,
  options?: { respectManualOverride?: boolean },
): Promise<number> {
  const respectManualOverride = options?.respectManualOverride ?? true;
  if (isDemoMode()) {
    const state = await getDemoState();
    if (!state.users.some((user) => user.id === userId)) return 0;
    const pairs = findCrossAccountTransferPairs(
      state.transactions.map((tx) => ({
        id: tx.id,
        type: tx.type,
        amount: tx.amount,
        occurredAt: tx.occurredAt,
        paymentMethod: tx.paymentMethod,
        accountId: tx.accountId ?? null,
        transferGroupId: tx.transferGroupId ?? null,
        manualTypeOverride: respectManualOverride ? Boolean(tx.manualTypeOverride) : false,
      })),
    );
    if (pairs.length === 0) return 0;
    for (const pair of pairs) {
      const groupId = `tgrp-${randomUUID()}`;
      for (const id of [pair.outId, pair.inId]) {
        const tx = state.transactions.find((item) => item.id === id);
        if (!tx) continue;
        tx.type = "TRANSFER";
        tx.scope = "PERSONAL";
        tx.isReimbursable = false;
        tx.reimbursementStatus = "NONE";
        tx.transferGroupId = groupId;
        tx.notes = CROSS_ACCOUNT_TRANSFER_NOTE;
        tx.manualTypeOverride = false;
      }
    }
    await rebuildSnapshotsAfterReconcile(userId);
    return pairs.length;
  }

  const client = db();
  const candidates = await client.transaction.findMany({
    where: {
      userId,
      accountId: { not: null },
      transferGroupId: null,
      type: { in: ["EXPENSE", "INCOME"] },
      paymentMethod: { in: ["PIX", "TED_DOC"] },
      ...(respectManualOverride ? { manualTypeOverride: false } : {}),
    },
    select: {
      id: true,
      type: true,
      amount: true,
      occurredAt: true,
      paymentMethod: true,
      accountId: true,
      transferGroupId: true,
    },
  });
  const pairs = findCrossAccountTransferPairs(
    candidates.map((tx: any) => ({
      id: tx.id,
      type: tx.type,
      amount: Number(tx.amount),
      occurredAt:
        tx.occurredAt instanceof Date ? tx.occurredAt.toISOString() : String(tx.occurredAt),
      paymentMethod: tx.paymentMethod,
      accountId: tx.accountId ?? null,
      transferGroupId: tx.transferGroupId ?? null,
    })),
  );
  if (pairs.length === 0) return 0;

  await client.$transaction(async (tx: any) => {
    for (const pair of pairs) {
      const groupId = `tgrp-${randomUUID()}`;
      for (const id of [pair.outId, pair.inId]) {
        await tx.transaction.updateMany({
          where: {
            id,
            userId,
            accountId: { not: null },
            type: { in: ["EXPENSE", "INCOME"] },
            ...(respectManualOverride ? { manualTypeOverride: false } : {}),
          },
          data: {
            type: "TRANSFER",
            scope: "PERSONAL",
            isReimbursable: false,
            reimbursementStatus: "NONE",
            transferGroupId: groupId,
            manualTypeOverride: false,
            notesEncrypted: encryptSensitive(CROSS_ACCOUNT_TRANSFER_NOTE),
          },
        });
      }
    }
  });
  await rebuildSnapshotsAfterReconcile(userId);
  return pairs.length;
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
    const account: NonNullable<SyncPlan["account"]> = {};
    const targetAccountId = input.accountId ?? bank.accountId ?? null;
    if (targetAccountId) account.targetAccountId = targetAccountId;
    if (typeof bank.closingBalance === "number") account.balance = round2(bank.closingBalance);
    if (typeof bank.overdraftLimit === "number" && bank.overdraftLimit > 0) {
      account.overdraftLimit = round2(bank.overdraftLimit);
    }
    if (typeof bank.openingBalance === "number") {
      account.openingBalance = round2(bank.openingBalance);
    }
    if (typeof bank.balanceVerified === "boolean" || bank.balanceVerified === null) {
      account.lastBalanceVerified = bank.balanceVerified ?? null;
    }
    const rowDates = (input.rows ?? [])
      .map((row) => (typeof row.date === "string" ? row.date.slice(0, 10) : ""))
      .filter((date) => /^\d{4}-\d{2}-\d{2}$/.test(date))
      .sort();
    const statementDateRaw =
      (typeof input.statementDate === "string" ? input.statementDate.slice(0, 10) : "") ||
      rowDates[rowDates.length - 1] ||
      "";
    if (/^\d{4}-\d{2}-\d{2}$/.test(statementDateRaw)) {
      account.lastStatementDate = statementDateRaw;
    }
    const hasFinancialField =
      account.balance !== undefined ||
      account.overdraftLimit !== undefined ||
      account.openingBalance !== undefined ||
      account.lastStatementDate !== undefined ||
      account.lastBalanceVerified !== undefined ||
      Boolean(account.targetAccountId);
    if (hasFinancialField) plan.account = account;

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
    // Holerites estruturados têm os consignados sincronizados por contrato
    // (banco + hash) em importPayslip; aqui fica apenas o fallback legado.
    const structuredLoans = Array.isArray(metadata.payslip.loans);
    const loans = structuredLoans ? 0 : metadata.payslip.payrollLoans ?? 0;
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
        externalRef: financing.externalRef ?? null,
      });
    }
  }

  return plan;
}

async function applySyncPlanPrisma(client: any, userId: string, plan: SyncPlan): Promise<ImportSyncResult> {
  let accountBalance: number | null = null;
  let overdraftLimit: number | null = null;
  let accountUpdated = false;
  let resolvedAccountId: string | null = null;
  let accountDisplayAlias: string | null = null;
  let retroactiveStatement = false;

  if (plan.account) {
    let account: any = null;
    if (plan.account.targetAccountId) {
      account = await client.account.findFirst({
        where: { id: plan.account.targetAccountId, userId },
      });
    }
    if (!account) {
      account = await client.account.findFirst({
        where: { userId, isActive: true },
        orderBy: [{ sortOrder: "asc" }, { createdAt: "asc" }, { id: "asc" }],
      });
    }
    if (!account) {
      const allAccounts = await client.account.findMany({
        where: { userId },
        select: { id: true, displayAlias: true, sortOrder: true },
      });
      const alias = nextAccountAlias(allAccounts);
      account = await client.account.create({
        data: {
          userId,
          name: alias,
          kind: "checking",
          displayAlias: alias,
          sortOrder: nextAccountSortOrder(allAccounts),
          isActive: true,
          balance: plan.account.balance ?? 0,
          overdraftLimit: plan.account.overdraftLimit ?? null,
          monthlyRate: 0.08,
        },
      });
    } else {
      const incomingDate = plan.account.lastStatementDate?.slice(0, 10) ?? null;
      const currentDate = account.lastStatementDate
        ? new Date(account.lastStatementDate).toISOString().slice(0, 10)
        : null;
      retroactiveStatement = Boolean(
        incomingDate && currentDate && incomingDate < currentDate,
      );
      const updateData: Record<string, unknown> = {};
      if (!retroactiveStatement) {
        if (plan.account.balance !== undefined) updateData.balance = plan.account.balance;
        if (plan.account.openingBalance !== undefined) {
          updateData.openingBalance = plan.account.openingBalance;
        }
        if (plan.account.lastStatementDate !== undefined) {
          updateData.lastStatementDate = plan.account.lastStatementDate
            ? new Date(`${plan.account.lastStatementDate.slice(0, 10)}T12:00:00.000Z`)
            : null;
        }
        if (plan.account.lastBalanceVerified !== undefined) {
          updateData.lastBalanceVerified = plan.account.lastBalanceVerified;
        }
      }
      // Limite explícito positivo atualiza a conta alvo; null/ausente preserva o atual.
      if (plan.account.overdraftLimit !== undefined) {
        updateData.overdraftLimit = plan.account.overdraftLimit;
      }
      if (Object.keys(updateData).length > 0) {
        account = await client.account.update({ where: { id: account.id }, data: updateData });
      }
    }
    resolvedAccountId = account.id;
    accountDisplayAlias = account.displayAlias ?? null;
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
      ...(input.externalRef ? { externalRef: input.externalRef } : {}),
    };
    if (existing) {
      await client.debt.update({ where: { id: existing.id }, data });
      debtsUpdated += 1;
    } else {
      await client.debt.create({ data: { userId, ...data } });
      debtsCreated += 1;
    }
  }

  let creditCardStatementId: string | null = null;
  if (plan.cardStatement) {
    const statementData = {
      openingDate: civilDateToNoonUtc(plan.cardStatement.openingDate),
      closingDate: civilDateToNoonUtc(plan.cardStatement.closingDate),
      nextClosingDate: plan.cardStatement.nextClosingDate
        ? civilDateToNoonUtc(plan.cardStatement.nextClosingDate)
        : null,
      dueDate: civilDateToNoonUtc(plan.cardStatement.dueDate),
      totalInvoiceAmount: plan.cardStatement.totalInvoiceAmount,
      totalPurchasesAmount: plan.cardStatement.totalPurchasesAmount,
      chargesAmount: plan.cardStatement.chargesAmount,
      creditLimitTotal: plan.cardStatement.creditLimitTotal,
      creditLimitUsed: plan.cardStatement.creditLimitUsed,
      creditLimitAvailable: plan.cardStatement.creditLimitAvailable,
      futureInstallmentsTotal: plan.cardStatement.futureInstallmentsTotal,
      declaredPurchasesTotal: plan.cardStatement.declaredPurchasesTotal,
      nextInvoiceAmount: plan.cardStatement.nextInvoiceAmount,
      otherInvoicesAmount: plan.cardStatement.otherInvoicesAmount,
      previousInvoiceTotal: plan.cardStatement.previousInvoiceTotal,
      lastPaymentAmount: plan.cardStatement.lastPaymentAmount,
      lastPaymentDate: plan.cardStatement.lastPaymentDate
        ? civilDateToNoonUtc(plan.cardStatement.lastPaymentDate)
        : null,
      financedBalance: plan.cardStatement.financedBalance,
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

    const start = new Date(`${plan.cardStatement.openingDate}T00:00:00.000Z`);
    const end = new Date(`${plan.cardStatement.closingDate}T23:59:59.999Z`);
    await client.transaction.updateMany({
      where: {
        userId,
        type: "EXPENSE",
        paymentMethod: "CREDIT_CARD",
        occurredAt: { gte: start, lte: end },
        OR: [{ statementId: null }, { statementId: statement.id }],
      },
      data: { statementId: statement.id, paymentMethod: "CREDIT_CARD" },
    });
  }

  // Reconciliação bidirecional Extrato ↔ Fatura (qualquer ordem de importação):
  // pagamentos de fatura no extrato viram TRANSFER vinculados ao statementId.
  let cardPaymentsReconciled = await reconcileCardPaymentsPrisma(client, userId);
  // Compatibilidade: faturas sem datas de ciclo (sem CreditCardStatement) ainda
  // reconciliam pelo valor total informado no metadata.
  if (plan.reconcileCardPayment && !plan.cardStatement) {
    const candidates = await client.transaction.findMany({
      where: { userId, type: "EXPENSE" },
      select: { id: true, description: true, amount: true, paymentMethod: true },
    });
    const ids = candidates
      .filter(
        (row: any) =>
          normalizePaymentMethod(row.paymentMethod) !== "CREDIT_CARD" &&
          isCardPaymentDescription(row.description) &&
          matchesInvoicePayment(Number(row.amount), plan.reconcileCardPayment!),
      )
      .map((row: any) => row.id);
    if (ids.length > 0) {
      await client.transaction.updateMany({
        where: { id: { in: ids } },
        data: { type: "TRANSFER", scope: "PERSONAL", isReimbursable: false, reimbursementStatus: "NONE" },
      });
      cardPaymentsReconciled += ids.length;
    }
  }

  return {
    accountUpdated,
    accountBalance,
    overdraftLimit,
    accountId: resolvedAccountId,
    accountDisplayAlias,
    retroactiveStatement,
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
  const plan: SyncPlan =
    input.updateMetadata === false
      ? {
          account: null,
          recurring: [],
          debts: [],
          reconcileCardPayment: null,
          cardStatement: null,
        }
      : buildImportSyncPlan(input);

  if (isDemoMode()) {
    const state = await getDemoState();
    if (!state.users.some((user) => user.id === userId)) {
      throw new Error("Conta não encontrada.");
    }

    let account = plan.account?.targetAccountId
      ? state.accounts.find((item) => item.id === plan.account?.targetAccountId)
      : undefined;
    if (!account) account = activeAccountsSorted(state.accounts)[0];
    let accountBalance: number | null = null;
    let overdraftLimit: number | null = null;
    let resolvedAccountId: string | null = null;
    let accountDisplayAlias: string | null = null;
    let retroactiveStatement = false;
    if (plan.account) {
      if (!account) {
        account = createDemoAnonymousAccount(state, null);
        if (plan.account.balance !== undefined) account.balance = plan.account.balance;
        if (plan.account.overdraftLimit !== undefined) {
          account.overdraftLimit = plan.account.overdraftLimit;
        }
        if (plan.account.openingBalance !== undefined) {
          account.openingBalance = plan.account.openingBalance;
        }
        if (plan.account.lastStatementDate !== undefined) {
          account.lastStatementDate = plan.account.lastStatementDate;
        }
        if (plan.account.lastBalanceVerified !== undefined) {
          account.lastBalanceVerified = plan.account.lastBalanceVerified;
        }
      } else {
        const incomingDate = plan.account.lastStatementDate?.slice(0, 10) ?? null;
        const currentDate = account.lastStatementDate
          ? account.lastStatementDate.slice(0, 10)
          : null;
        retroactiveStatement = Boolean(
          incomingDate && currentDate && incomingDate < currentDate,
        );
        if (!retroactiveStatement) {
          if (plan.account.balance !== undefined) account.balance = plan.account.balance;
          if (plan.account.openingBalance !== undefined) {
            account.openingBalance = plan.account.openingBalance;
          }
          if (plan.account.lastStatementDate !== undefined) {
            account.lastStatementDate = plan.account.lastStatementDate;
          }
          if (plan.account.lastBalanceVerified !== undefined) {
            account.lastBalanceVerified = plan.account.lastBalanceVerified;
          }
        }
        if (plan.account.overdraftLimit !== undefined) {
          account.overdraftLimit = plan.account.overdraftLimit;
        }
      }
      resolvedAccountId = account.id;
      accountDisplayAlias = account.displayAlias ?? null;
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
        ...(input.externalRef ? { externalRef: input.externalRef } : {}),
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
        declaredPurchasesTotal: plan.cardStatement.declaredPurchasesTotal,
        nextInvoiceAmount: plan.cardStatement.nextInvoiceAmount,
        otherInvoicesAmount: plan.cardStatement.otherInvoicesAmount,
        previousInvoiceTotal: plan.cardStatement.previousInvoiceTotal,
        lastPaymentAmount: plan.cardStatement.lastPaymentAmount,
        lastPaymentDate: plan.cardStatement.lastPaymentDate
          ? `${plan.cardStatement.lastPaymentDate}T12:00:00.000Z`
          : null,
        financedBalance: plan.cardStatement.financedBalance,
      };
      if (existingStatement) Object.assign(existingStatement, statement);
      else state.creditCardStatements.push(statement);
      creditCardStatementId = statement.id;

      const start = new Date(statement.openingDate);
      start.setHours(0, 0, 0, 0);
      const end = new Date(statement.closingDate);
      end.setHours(23, 59, 59, 999);
      for (const transaction of state.transactions) {
        const date = new Date(transaction.occurredAt);
        if (
          transaction.type === "EXPENSE" &&
          transaction.paymentMethod === "CREDIT_CARD" &&
          date >= start &&
          date <= end &&
          (!transaction.statementId || transaction.statementId === statement.id)
        ) {
          transaction.statementId = statement.id;
          transaction.paymentMethod = "CREDIT_CARD";
        }
      }
    }

    // Reconciliação bidirecional Extrato ↔ Fatura (qualquer ordem de importação).
    let cardPaymentsReconciled = reconcileCardPaymentsInDemo(state);
    if (plan.reconcileCardPayment && !plan.cardStatement) {
      for (const transaction of state.transactions) {
        if (
          transaction.type === "EXPENSE" &&
          normalizePaymentMethod(transaction.paymentMethod) !== "CREDIT_CARD" &&
          isCardPaymentDescription(transaction.description) &&
          matchesInvoicePayment(transaction.amount, plan.reconcileCardPayment)
        ) {
          transaction.type = "TRANSFER";
          transaction.scope = "PERSONAL";
          transaction.isReimbursable = false;
          transaction.reimbursementStatus = "NONE";
          cardPaymentsReconciled += 1;
        }
      }
    }

    if (cardPaymentsReconciled > 0) {
      await rebuildSnapshotsAfterReconcile(userId);
    }

    return {
      accountUpdated: Boolean(plan.account),
      accountBalance,
      overdraftLimit,
      accountId: resolvedAccountId,
      accountDisplayAlias,
      retroactiveStatement,
      recurringUpserted: plan.recurring.length,
      debtsCreated,
      debtsUpdated,
      cardPaymentsReconciled,
      creditCardStatementId,
    };
  }

  const result = await db().$transaction(async (tx) => applySyncPlanPrisma(tx, userId, plan));
  if (result.cardPaymentsReconciled > 0) {
    await rebuildSnapshotsAfterReconcile(userId);
  }
  return result;
}

export async function createImportBatch(
  userId: string,
  data: {
    rows: number;
    source: ImportSource;
    documentType?: ImportDocumentType | null;
    metadata?: Record<string, unknown> | null;
    accountId?: string | null;
    contentHash?: string | null;
  },
) {
  const safeMetadata = sanitizeLegacyImportMetadata(data.metadata ?? null);
  const contentHash =
    typeof data.contentHash === "string" && /^[0-9a-f]{64}$/.test(data.contentHash)
      ? data.contentHash
      : null;
  if (isDemoMode()) {
    const state = await getDemoState();
    state.importBatches.unshift({
      id: `batch-${randomUUID()}`,
      userId,
      accountId: data.accountId ?? null,
      contentHash,
      rows: data.rows,
      source: data.source,
      documentType: data.documentType ?? null,
      metadata: safeMetadata,
      createdAt: new Date().toISOString(),
    });
    return;
  }
  await db().importBatch.create({
    data: {
      userId,
      accountId: data.accountId ?? null,
      contentHash,
      rows: data.rows,
      source: data.source as any,
      documentType: (data.documentType ?? null) as any,
      metadata: (safeMetadata ?? undefined) as any,
    },
  });
}

// ---------------------------------------------------------------------------
// Diff assistido de importação (detecção de documento/lançamentos já importados)
// ---------------------------------------------------------------------------

type CardStatementSnapshot = {
  id: string;
  referenceMonth: string;
  openingDate: string;
  closingDate: string;
  totalInvoiceAmount: number;
  totalPurchasesAmount: number;
  chargesAmount: number;
  creditLimitTotal: number | null;
  creditLimitUsed: number | null;
  creditLimitAvailable: number | null;
  futureInstallmentsTotal: number | null;
  declaredPurchasesTotal: number | null;
  nextInvoiceAmount: number | null;
  otherInvoicesAmount: number | null;
  previousInvoiceTotal: number | null;
  lastPaymentAmount: number | null;
  lastPaymentDate: string | null;
  financedBalance: number | null;
};

function toCardStatementSnapshot(raw: any): CardStatementSnapshot {
  return {
    id: raw.id,
    referenceMonth: raw.referenceMonth,
    openingDate: iso(raw.openingDate) ?? `${raw.referenceMonth}-01T12:00:00.000Z`,
    closingDate: iso(raw.closingDate) ?? `${raw.referenceMonth}-28T12:00:00.000Z`,
    totalInvoiceAmount: n(raw.totalInvoiceAmount),
    totalPurchasesAmount: n(raw.totalPurchasesAmount),
    chargesAmount: n(raw.chargesAmount),
    creditLimitTotal: raw.creditLimitTotal == null ? null : n(raw.creditLimitTotal),
    creditLimitUsed: raw.creditLimitUsed == null ? null : n(raw.creditLimitUsed),
    creditLimitAvailable: raw.creditLimitAvailable == null ? null : n(raw.creditLimitAvailable),
    futureInstallmentsTotal:
      raw.futureInstallmentsTotal == null ? null : n(raw.futureInstallmentsTotal),
    declaredPurchasesTotal:
      raw.declaredPurchasesTotal == null ? null : n(raw.declaredPurchasesTotal),
    nextInvoiceAmount: raw.nextInvoiceAmount == null ? null : n(raw.nextInvoiceAmount),
    otherInvoicesAmount: raw.otherInvoicesAmount == null ? null : n(raw.otherInvoicesAmount),
    previousInvoiceTotal:
      raw.previousInvoiceTotal == null ? null : n(raw.previousInvoiceTotal),
    lastPaymentAmount: raw.lastPaymentAmount == null ? null : n(raw.lastPaymentAmount),
    lastPaymentDate: iso(raw.lastPaymentDate),
    financedBalance: raw.financedBalance == null ? null : n(raw.financedBalance),
  };
}

function toDiffExistingCandidate(
  raw: any,
  extras?: Partial<DiffExistingTransaction>,
): DiffExistingTransaction {
  const occurredAt = iso(raw.occurredAt) ?? `${String(raw.date ?? "").slice(0, 10)}T12:00:00.000Z`;
  const type = (raw.type ?? "EXPENSE") as TransactionType;
  const paymentMethod = normalizePaymentMethod(raw.paymentMethod);
  const scope = effectiveTransactionScope({
    type,
    scope: raw.scope ?? null,
    isReimbursable: raw.isReimbursable ?? null,
    categorySlug: raw.category?.slug ?? null,
    category: raw.category ?? null,
    paymentMethod,
  });
  return {
    id: raw.id,
    date: occurredAt.slice(0, 10),
    occurredAt,
    description: raw.description ?? "",
    amount: n(raw.amount),
    type,
    installmentCurrent: raw.installmentCurrent ?? null,
    installmentTotal: raw.installmentTotal ?? null,
    paymentMethod,
    updatedAt: iso(raw.updatedAt) ?? iso(raw.createdAt) ?? occurredAt,
    accountId: raw.accountId ?? null,
    statementId: raw.statementId ?? null,
    payslipId: raw.payslipId ?? null,
    transferGroupId: raw.transferGroupId ?? null,
    categoryId: raw.categoryId ?? null,
    scope,
    isReimbursable: Boolean(raw.isReimbursable),
    reimbursementStatus: raw.reimbursementStatus ?? "NONE",
    merchant: raw.merchant ?? null,
    notes: raw.notesEncrypted
      ? decryptSensitive(raw.notesEncrypted)
      : raw.notes ?? null,
    manualTypeOverride: Boolean(raw.manualTypeOverride),
    manualAmountOverride: Boolean(raw.manualAmountOverride),
    ...(extras ?? {}),
  };
}

function dateOnly(value: string | null | undefined): string {
  return String(value ?? "").slice(0, 10);
}

function inDateRange(occurredAt: string, start: string, end: string): boolean {
  const day = dateOnly(occurredAt);
  const from = dateOnly(start);
  const to = dateOnly(end);
  return Boolean(day && from && to && day >= from && day <= to);
}

async function findImportBatchByContentHash(
  userId: string,
  params: {
    documentType: ImportDocumentType | null;
    contentHash: string;
    accountId?: string | null;
    ignoreAccount?: boolean;
  },
): Promise<{ createdAt: string } | null> {
  if (params.documentType === "BANK_STATEMENT") {
    if (params.ignoreAccount || !params.accountId) return null;
  }
  if (isDemoMode()) {
    const state = await getDemoState();
    const batch = state.importBatches
      .filter((item) => {
        if (item.userId !== userId) return false;
        if ((item.documentType ?? null) !== params.documentType) return false;
        if (item.contentHash !== params.contentHash) return false;
        if (
          params.documentType === "BANK_STATEMENT" &&
          (item.accountId ?? null) !== (params.accountId ?? null)
        ) {
          return false;
        }
        return true;
      })
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt))[0];
    return batch ? { createdAt: batch.createdAt } : null;
  }
  const row = await db().importBatch.findFirst({
    where: {
      userId,
      documentType: (params.documentType ?? null) as any,
      contentHash: params.contentHash,
      ...(params.documentType === "BANK_STATEMENT" ? { accountId: params.accountId } : {}),
    },
    orderBy: { createdAt: "desc" },
    select: { createdAt: true },
  });
  return row ? { createdAt: iso(row.createdAt) ?? row.createdAt.toISOString() } : null;
}

async function findLatestImportBatchAt(
  userId: string,
  documentType: ImportDocumentType | null,
  params?: { accountId?: string | null; ignoreAccount?: boolean },
): Promise<string | null> {
  if (isDemoMode()) {
    const state = await getDemoState();
    const batch = state.importBatches
      .filter((item) => {
        if (item.userId !== userId) return false;
        if ((item.documentType ?? null) !== documentType) return false;
        if (documentType === "BANK_STATEMENT") {
          if (params?.ignoreAccount) return false;
          if ((item.accountId ?? null) !== (params?.accountId ?? null)) return false;
        }
        return true;
      })
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt))[0];
    return batch?.createdAt ?? null;
  }
  if (documentType === "BANK_STATEMENT" && (params?.ignoreAccount || !params?.accountId)) {
    return null;
  }
  const row = await db().importBatch.findFirst({
    where: {
      userId,
      documentType: (documentType ?? null) as any,
      ...(documentType === "BANK_STATEMENT" ? { accountId: params?.accountId ?? null } : {}),
    },
    orderBy: { createdAt: "desc" },
    select: { createdAt: true },
  });
  return row ? iso(row.createdAt) ?? row.createdAt.toISOString() : null;
}

/**
 * Resolve a conta anonimizada para o preview SEM criar conta nem vincular
 * fingerprint (operação estritamente read-only).
 */
export async function resolvePreviewImportAccount(
  userId: string,
  input: ResolveImportAccountInput,
): Promise<ResolvedImportAccount | null> {
  if (input.documentType !== "BANK_STATEMENT") return null;
  const normalizedKey = normalizeAccountMatchKey(input.accountMatchKey ?? "");
  const matchHash = normalizedKey
    ? computeAccountFingerprintHash(userId, normalizedKey)
    : null;
  const target = input.targetAccount ?? null;
  const notFound = () => {
    const error = new Error("Conta não encontrada.");
    (error as Error & { code?: string }).code = "ACCOUNT_NOT_FOUND";
    return error;
  };

  if (isDemoMode()) {
    const state = await getDemoState();
    if (target?.mode === "NEW") return null;
    if (target?.mode === "EXISTING") {
      const account = state.accounts.find((item) => item.id === target.accountId);
      if (!account) throw notFound();
      ensureNotArchived(account);
      return resolvedAccountDto(account, false);
    }
    const metadataAccountId = input.metadata?.bank?.accountId ?? null;
    if (metadataAccountId) {
      const account = state.accounts.find((item) => item.id === metadataAccountId);
      if (!account) throw notFound();
      ensureNotArchived(account);
      return resolvedAccountDto(account, false);
    }
    if (matchHash) {
      state.accountFingerprints ??= {};
      const matchedId = Object.entries(state.accountFingerprints).find(
        ([accountId, fp]) =>
          fp.hash === matchHash &&
          state.accounts.some((item) => item.id === accountId && item.isActive !== false),
      )?.[0];
      const matched = matchedId
        ? state.accounts.find((item) => item.id === matchedId)
        : null;
      if (matched) return resolvedAccountDto(matched, false);
    }
    const primary = activeAccountsSorted(state.accounts)[0] ?? null;
    return primary ? resolvedAccountDto(primary, false) : null;
  }

  const client = db();
  if (target?.mode === "NEW") return null;
  if (target?.mode === "EXISTING") {
    const existing = await client.account.findFirst({ where: { id: target.accountId, userId } });
    if (!existing) throw notFound();
    const mapped = mapAccount(existing);
    ensureNotArchived(mapped);
    return resolvedAccountDto(mapped, false);
  }
  const metadataAccountId = input.metadata?.bank?.accountId ?? null;
  if (metadataAccountId) {
    const existing = await client.account.findFirst({ where: { id: metadataAccountId, userId } });
    if (!existing) throw notFound();
    const mapped = mapAccount(existing);
    ensureNotArchived(mapped);
    return resolvedAccountDto(mapped, false);
  }
  if (matchHash) {
    const matched = await client.account.findFirst({
      where: { userId, isActive: true, accountFingerprintHash: matchHash },
    });
    if (matched) return resolvedAccountDto(mapAccount(matched), false);
  }
  const primary = await client.account.findFirst({
    where: { userId, isActive: true },
    orderBy: [{ sortOrder: "asc" }, { createdAt: "asc" }, { id: "asc" }],
  });
  return primary ? resolvedAccountDto(mapAccount(primary), false) : null;
}

export type ImportDiffPreviewInput = {
  documentType: ImportDocumentType | null;
  metadata?: DocumentMetadata | null;
  contracts?: Array<{ mode: "CREATE" | "UPDATE"; debtId?: string }> | null;
  rows: Array<{
    date: string;
    description: string;
    amount: number;
    type?: TransactionType;
    manualAmountOverride?: boolean;
    manualTypeOverride?: boolean;
    installmentCurrent?: number | null;
    installmentTotal?: number | null;
    paymentMethod?: PaymentMethod | null;
  }>;
  contentHash?: string | null;
  targetAccountId?: string | null;
  targetAccountIsNew?: boolean;
};

export type ImportDiffPreviewResult = {
  documentStatus: ImportDocumentStatus;
  previousImportAt: string | null;
  documentAlreadyImported: boolean;
  metadataDiff: ImportMetadataDiffEntry[];
  hasMetadataDiff: boolean;
  counts: ImportDiffCounts;
  items: ImportDiffItem[];
  duplicateSummary: ImportDuplicateSummary;
  allUnchangedNoMetadata: boolean;
  targetAccount: { id: string; displayAlias: string } | null;
  targetAccountIsNew: boolean;
};

function financingContractAfter(
  meta: DocumentMetadata["financing"] | null | undefined,
): FinancingContractSnapshot | null {
  if (!meta) return null;
  return {
    payoffBalance: meta.payoffBalance ?? null,
    onTimeBalance: meta.onTimeBalance ?? null,
    installment: meta.installment ?? null,
    totalInstallments: meta.totalInstallments ?? null,
    paidInstallments: meta.paidInstallments ?? null,
    system: meta.system ?? null,
    cetMonthly: meta.cetMonthly ?? null,
    cetAnnual: meta.cetAnnual ?? null,
  };
}

function financingContractFromDebt(debt: Debt): FinancingContractSnapshot {
  return {
    payoffBalance: debt.payoffBalance ?? debt.outstandingBalance ?? null,
    onTimeBalance: debt.onTimeBalance ?? null,
    installment: debt.installmentAmount ?? null,
    totalInstallments: debt.totalInstallments ?? null,
    paidInstallments: debt.paidInstallments ?? null,
    system: (debt.amortizationSystem as "PRICE" | "SAC" | null) ?? null,
    cetMonthly: debt.cetMonthly ?? null,
    cetAnnual: debt.cetAnnual ?? null,
  };
}

function detectManualEditedIds(
  transactions: DiffExistingTransaction[],
  categories: Category[],
  rules: Array<{ merchantKey: string; categorySlug: string }>,
): Set<string> {
  const bySlug = new Map(categories.map((category) => [category.slug, category]));
  const manual = new Set<string>();
  for (const tx of transactions) {
    try {
      const kind = tx.type === "INCOME" ? "INCOME" : "EXPENSE";
      const categorization = categorize({
        description: tx.description,
        amount: tx.amount,
        merchantRules: rules as any,
        categories,
        type: kind,
      });
      let predicted: Category | undefined;
      if (tx.type === "INCOME") {
        const candidate = bySlug.get(categorization.categorySlug);
        predicted =
          (candidate && candidate.kind === "INCOME" ? candidate : undefined) ??
          bySlug.get("outras-receitas") ??
          bySlug.get("salario") ??
          categories.find((category) => category.kind === "INCOME");
      } else if (tx.type === "EXPENSE" || tx.type === "REFUND") {
        const candidate = bySlug.get(categorization.categorySlug);
        predicted =
          (candidate && candidate.kind !== "INCOME" ? candidate : undefined) ??
          bySlug.get("outros") ??
          bySlug.get("compras-outros") ??
          categories.find((category) => category.kind !== "INCOME");
      }
      const categoryManual = Boolean(
        tx.categoryId && predicted && tx.categoryId !== predicted.id,
      );
      const merchantKey = normalizeMerchantKey(tx.description);
      const compatibleRules = rules.filter((rule) => {
        const ruleCategory = bySlug.get(rule.categorySlug);
        if (!ruleCategory) return false;
        return tx.type === "INCOME"
          ? ruleCategory.kind === "INCOME"
          : ruleCategory.kind !== "INCOME";
      });
      const inference = inferScopeWithReason({
        type: tx.type as TransactionType,
        description: tx.description,
        merchant: merchantKey,
        categorySlug: predicted?.slug ?? categorization.categorySlug,
        paymentMethod: tx.paymentMethod,
        merchantRules: compatibleRules as any,
      });
      const effectiveScope = tx.scope ?? "PERSONAL";
      const scopeManual =
        tx.type !== "TRANSFER" &&
        Boolean(effectiveScope) &&
        effectiveScope !== inference.scope;
      const statusManual =
        tx.reimbursementStatus === "RECEIVED" || tx.reimbursementStatus === "REJECTED";
      if (categoryManual || scopeManual || statusManual) manual.add(tx.id);
    } catch {
      // Detecção de curadoria é apenas indicativa; nunca bloqueia o diff.
    }
  }
  return manual;
}

/**
 * Leituras auxiliares estritamente read-only para o preview de diff: não
 * provisionam categorias padrão nem criam RefundPocket ausente.
 */
async function getCategoriesReadOnly(userId: string): Promise<Category[]> {
  if (isDemoMode()) {
    const state = await getDemoState();
    return state.categories.map((category) => ({ ...category }));
  }
  const rows = await db().category.findMany({ where: { userId }, orderBy: { name: "asc" } });
  return rows.map(mapCategory);
}

async function getRefundPocketBalanceReadOnly(userId: string): Promise<number> {
  if (isDemoMode()) {
    const state = await getDemoState();
    return state.refundPockets.get(userId) ?? 0;
  }
  const pocket = await db().refundPocket.findUnique({ where: { userId } });
  return pocket ? n(pocket.balance) : 0;
}

/**
 * Monta o preview de diff (estritamente read-only) para o wizard/API.
 * Re-sanitiza descrições no servidor e nunca persiste nada.
 */
function diffExistingToDuplicateCandidate(
  tx: DiffExistingTransaction,
  aliasMap: Map<string, string>,
): DuplicateCandidate {
  return {
    id: tx.id,
    type: tx.type,
    description: tx.description,
    amount: tx.amount,
    occurredAt: tx.occurredAt,
    accountId: tx.accountId ?? null,
    accountAlias: tx.accountId ? aliasMap.get(tx.accountId) ?? null : null,
    categoryId: tx.categoryId ?? null,
    categoryName: null,
    categorySlug: null,
    categoryIsDefault: true,
    paymentMethod: normalizePaymentMethod(tx.paymentMethod),
    scope: tx.scope ?? null,
    isReimbursable: Boolean(tx.isReimbursable),
    reimbursementStatus: tx.reimbursementStatus ?? "NONE",
    source: null,
    statementId: tx.statementId ?? null,
    payslipId: tx.payslipId ?? null,
    transferGroupId: tx.transferGroupId ?? null,
    manualTypeOverride: Boolean(tx.manualTypeOverride),
    manualAmountOverride: Boolean(tx.manualAmountOverride),
    manuallyEdited: Boolean(tx.manualTypeOverride) || Boolean(tx.manualAmountOverride),
    installmentCurrent: tx.installmentCurrent ?? null,
    installmentTotal: tx.installmentTotal ?? null,
    referenceMonth: tx.referenceMonth ?? null,
    createdAt: tx.updatedAt,
    updatedAt: tx.updatedAt,
  };
}

/**
 * Anota os itens NEW do diff com duplicidades suspeitas por data + valor +
 * instituição (accountId), incluindo legado/sem conta e duplicidade
 * intra-arquivo. Nunca altera `status`/contagens existentes do diff.
 */
async function annotateImportDuplicateSuspects(input: {
  userId: string;
  documentType: ImportDocumentType | null;
  newItems: DiffNewItem[];
  items: ImportDiffItem[];
  existingTransactions: DiffExistingTransaction[];
  targetAccountId: string | null;
  targetAccountIsNew: boolean;
  accounts: Account[];
}): Promise<ImportDuplicateSummary> {
  const summary: ImportDuplicateSummary = {
    total: 0,
    highCount: 0,
    mediumCount: 0,
    sanitizedCollisionCount: 0,
    intraBatchCount: 0,
  };
  const { documentType, newItems, items } = input;
  if (!documentType || documentType === "PAYSLIP" || newItems.length === 0) {
    return summary;
  }
  const aliasMap = new Map(
    input.accounts.map((account) => [account.id, account.displayAlias ?? "Conta 01"]),
  );

  let existingCandidates: DuplicateCandidate[] = [];
  if (documentType === "BANK_STATEMENT") {
    const hasTarget = Boolean(input.targetAccountId) || input.targetAccountIsNew;
    if (hasTarget) {
      if (isDemoMode()) {
        const state = await getDemoState();
        const statementMonthById = new Map(
          state.creditCardStatements.map((statement) => [statement.id, statement.referenceMonth]),
        );
        existingCandidates = state.transactions
          .filter((tx) => {
            if (tx.statementId || tx.payslipId) return false;
            const method = normalizePaymentMethod(tx.paymentMethod);
            return method !== "CREDIT_CARD" && method !== "PAYROLL";
          })
          .map((tx) => mapDemoDuplicateCandidate(tx, aliasMap, statementMonthById));
      } else {
        const rows = await db().transaction.findMany({
          where: {
            userId: input.userId,
            statementId: null,
            payslipId: null,
            OR: [{ paymentMethod: null }, { paymentMethod: { notIn: ["CREDIT_CARD", "PAYROLL"] } }],
          },
          include: {
            category: { select: { name: true, slug: true, isDefault: true } },
            statement: { select: { referenceMonth: true } },
          },
        });
        existingCandidates = rows.map((row: any) =>
          mapPrismaDuplicateCandidate(row, aliasMap),
        );
      }
    }
  } else {
    existingCandidates = input.existingTransactions.map((tx) =>
      diffExistingToDuplicateCandidate(tx, aliasMap),
    );
  }

  const newAccountId =
    documentType === "BANK_STATEMENT"
      ? input.targetAccountId ?? (input.targetAccountIsNew ? "__new_account__" : "__unassigned__")
      : null;
  const includeCross =
    documentType === "BANK_STATEMENT" && input.targetAccountIsNew === true;

  const intraDuplicates =
    documentType === "BANK_STATEMENT" || documentType === "CREDIT_CARD" || documentType === "OTHER_EXPENSE"
      ? detectIntraBatchDuplicates(
          newItems.map((item) => ({
            rowIndex: item.rowIndex,
            date: item.date,
            occurredAt: item.occurredAt,
            description: item.description,
            amount: item.amount,
            type: item.type,
            accountId: newAccountId,
            paymentMethod: item.paymentMethod ?? null,
            installmentCurrent: item.installmentCurrent ?? null,
            installmentTotal: item.installmentTotal ?? null,
            referenceMonth: item.referenceMonth ?? null,
          })),
        )
      : [];
  const intraByRow = new Map(intraDuplicates.map((entry) => [entry.rowIndex, entry]));
  const newByRow = new Map(newItems.map((item) => [item.rowIndex, item]));

  for (const item of items) {
    if (item.status !== "NEW") continue;
    const newItem = newByRow.get(item.rowIndex);
    if (!newItem) continue;
    const intra = intraByRow.get(item.rowIndex) ?? null;
    const candidate: DuplicateCandidate = {
      id: duplicateCandidateFromRowId(item.rowIndex),
      type: newItem.type,
      description: newItem.description,
      amount: newItem.amount,
      occurredAt: newItem.occurredAt ?? `${newItem.date}T12:00:00.000Z`,
      accountId: newAccountId,
      accountAlias: newAccountId && aliasMap.has(newAccountId) ? aliasMap.get(newAccountId) ?? null : null,
      paymentMethod: newItem.paymentMethod ?? null,
      installmentCurrent: newItem.installmentCurrent ?? null,
      installmentTotal: newItem.installmentTotal ?? null,
      referenceMonth: newItem.referenceMonth ?? null,
      source: "IMPORT",
    };
    const found =
      existingCandidates.length > 0
        ? findDuplicateMatches(candidate, existingCandidates, {
            includeCrossAccountIdentical: includeCross,
          })
        : null;
    if (!found && !intra) continue;

    let confidence: DuplicateConfidence | null = found?.confidence ?? null;
    const reasons = new Set<DuplicateReason>();
    let institutionRule: DuplicateInstitutionRule | null = null;
    if (found) {
      let worstMatchSeverity = -1;
      for (const match of found.matches) {
        for (const reason of match.reasons) reasons.add(reason);
        const severity = confidenceSeverity(match.confidence);
        if (severity > worstMatchSeverity) {
          worstMatchSeverity = severity;
          institutionRule = match.institutionRule;
        }
      }
      if (!institutionRule) institutionRule = found.matches[0]?.institutionRule ?? null;
    }
    if (intra) {
      for (const reason of intra.reasons) reasons.add(reason);
      if (
        !confidence ||
        confidenceSeverity(intra.confidence) > confidenceSeverity(confidence)
      ) {
        confidence = intra.confidence;
      }
      if (!institutionRule) institutionRule = intra.institutionRule;
    }
    const matches: ImportDuplicateMatch[] = found
      ? found.matches.map((match) => ({
          id: match.candidate.id,
          occurredAt: duplicateIso(match.candidate.occurredAt),
          amount: n(match.candidate.amount),
          description: sanitizeDuplicateDescription(match.candidate.description),
          categoryId: match.candidate.categoryId ?? null,
          accountAlias: match.candidate.accountAlias ?? null,
          paymentMethod: normalizePaymentMethod(match.candidate.paymentMethod),
          isReconciled: Boolean(
            match.candidate.statementId ||
              match.candidate.payslipId ||
              match.candidate.transferGroupId,
          ),
          reimbursementStatus: match.candidate.reimbursementStatus ?? "NONE",
          createdAt: duplicateIso(match.candidate.createdAt ?? match.candidate.occurredAt),
          confidence: match.confidence,
          institutionRule: match.institutionRule,
          reasons: match.reasons,
        }))
      : [];

    item.isDuplicateSuspect = true;
    item.duplicateConfidence = confidence ?? "MEDIUM";
    item.duplicateInstitutionRule = institutionRule;
    item.duplicateReasons = Array.from(reasons);
    item.duplicateMatches = matches;
    if (intra) {
      item.isIntraBatchDuplicate = true;
      item.intraBatchDuplicateOfRowIndex = intra.duplicateOfRowIndex;
    }
    summary.total += 1;
    if (item.duplicateConfidence === "HIGH") summary.highCount += 1;
    else if (item.duplicateConfidence === "MEDIUM") summary.mediumCount += 1;
    else summary.sanitizedCollisionCount += 1;
    if (item.isIntraBatchDuplicate) summary.intraBatchCount += 1;
  }
  return summary;
}

export async function buildImportDiffPreview(
  userId: string,
  input: ImportDiffPreviewInput,
): Promise<ImportDiffPreviewResult> {
  const documentType = input.documentType ?? input.metadata?.documentType ?? null;
  const metadata = input.metadata ?? null;
  const documentMeta =
    metadata && (!documentType || metadata.documentType === documentType)
      ? metadata
      : metadata;
  const cardPlan = documentMeta?.creditCard
    ? buildCardStatementPlan(documentMeta.creditCard)
    : null;
  const cardReferenceMonth = cardPlan?.referenceMonth ?? null;
  const payslipMeta = documentType === "PAYSLIP" ? documentMeta?.payslip ?? null : null;
  const payslipKind: PayslipKind = payslipMeta?.kind === "VACATION" ? "VACATION" : "MONTHLY";
  const payslipReferenceMonth =
    payslipMeta?.referenceMonth && /^\d{4}-\d{2}$/.test(payslipMeta.referenceMonth)
      ? payslipMeta.referenceMonth
      : payslipMeta?.payDate
        ? payslipMeta.payDate.slice(0, 7)
        : null;

  const newItems: DiffNewItem[] = [];
  for (let index = 0; index < input.rows.length; index += 1) {
    const row = input.rows[index];
    const sanitized = sanitizeDescription(row.description, { transactionContext: true });
    if (!sanitized.text) continue;
    const date = /^\d{4}-\d{2}-\d{2}$/.test(row.date) ? row.date : dateOnly(row.date);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) continue;
    const occurredAt = civilDateToNoonUtc(date).toISOString();
    const paymentMethod: PaymentMethod | null =
      documentType === "PAYSLIP"
        ? "PAYROLL"
        : documentType === "CREDIT_CARD"
          ? "CREDIT_CARD"
          : normalizePaymentMethod(row.paymentMethod) ??
            inferPaymentMethod({ documentType, description: sanitized.text });
    newItems.push({
      rowIndex: index,
      date,
      occurredAt,
      description: sanitized.text,
      amount: roundDiffMoney(row.amount),
      type: row.type ?? "EXPENSE",
      installmentCurrent: row.installmentCurrent ?? null,
      installmentTotal: row.installmentTotal ?? null,
      paymentMethod,
      referenceMonth: cardReferenceMonth,
      payslipCode:
        documentType === "PAYSLIP" ? extractRubricCode(sanitized.text) : null,
      payslipReferenceMonth,
      payslipKind: documentType === "PAYSLIP" ? payslipKind : null,
    });
  }

  const [categories, rules, allDebts, pocketBalance, accounts] = await Promise.all([
    getCategoriesReadOnly(userId),
    getMerchantRules(userId),
    getDebts(userId),
    getRefundPocketBalanceReadOnly(userId),
    documentType === "BANK_STATEMENT" ? getAccounts(userId) : Promise.resolve([] as Account[]),
  ]);
  const targetAccountId =
    documentType === "BANK_STATEMENT" && input.targetAccountId
      ? input.targetAccountId
      : null;
  const targetAccount = targetAccountId
    ? accounts.find((account) => account.id === targetAccountId) ?? null
    : null;
  const targetAccountIsNew = Boolean(input.targetAccountIsNew);
  const payslips = documentType === "PAYSLIP" ? await getPayslips(userId, 240) : [];
  const existingPayslip =
    documentType === "PAYSLIP" && payslipReferenceMonth
      ? payslips.find(
          (payslip) =>
            payslip.referenceMonth === payslipReferenceMonth && payslip.kind === payslipKind,
        ) ?? null
      : null;

  const contentHash =
    typeof input.contentHash === "string" && /^[0-9a-f]{64}$/.test(input.contentHash)
      ? input.contentHash
      : null;
  const hashBatch = contentHash
    ? await findImportBatchByContentHash(userId, {
        documentType,
        contentHash,
        accountId: documentType === "BANK_STATEMENT" ? targetAccountId : null,
        ignoreAccount: targetAccountIsNew,
      })
    : null;
  const contentHashMatched = Boolean(hashBatch);
  const latestBatchAt = await findLatestImportBatchAt(userId, documentType, {
    accountId: documentType === "BANK_STATEMENT" ? targetAccountId : null,
    ignoreAccount: targetAccountIsNew,
  });

  let existingTransactions: DiffExistingTransaction[] = [];
  let existingCardStatement: CardStatementSnapshot | null = null;
  let existingOtherMeta: Record<string, unknown> | null = null;

  if (isDemoMode()) {
    const state = await getDemoState();
    if (documentType === "BANK_STATEMENT") {
      const candidates = targetAccountId
        ? state.transactions.filter((tx) => tx.accountId === targetAccountId)
        : [];
      existingTransactions = candidates
        .map((tx) => toDiffExistingCandidate(tx))
        .filter(
          (tx) =>
            tx.paymentMethod !== "CREDIT_CARD" && tx.paymentMethod !== "PAYROLL",
        )
        .sort((a, b) => a.occurredAt.localeCompare(b.occurredAt) || a.id.localeCompare(b.id));
    } else if (documentType === "CREDIT_CARD") {
      const statementRaw = cardReferenceMonth
        ? state.creditCardStatements.find(
            (statement) => statement.referenceMonth === cardReferenceMonth,
          ) ?? null
        : null;
      existingCardStatement = statementRaw ? toCardStatementSnapshot(statementRaw) : null;
      const rawCard = state.transactions.filter(
        (tx) => normalizePaymentMethod(tx.paymentMethod) === "CREDIT_CARD",
      );
      const filtered = rawCard.filter((tx) => {
        if (existingCardStatement) {
          if (tx.statementId) return tx.statementId === existingCardStatement.id;
          return inDateRange(
            tx.occurredAt,
            existingCardStatement.openingDate,
            existingCardStatement.closingDate,
          );
        }
        if (cardPlan) return inDateRange(tx.occurredAt, cardPlan.openingDate, cardPlan.closingDate);
        if (cardReferenceMonth) return tx.occurredAt.slice(0, 7) === cardReferenceMonth;
        return false;
      });
      existingTransactions = filtered
        .map((tx) =>
          toDiffExistingCandidate(tx, {
            referenceMonth: existingCardStatement?.referenceMonth ?? cardReferenceMonth,
          }),
        )
        .sort((a, b) => a.occurredAt.localeCompare(b.occurredAt) || a.id.localeCompare(b.id));
    } else if (documentType === "PAYSLIP") {
      if (existingPayslip) {
        existingTransactions = state.transactions
          .filter((tx) => tx.payslipId === existingPayslip.id)
          .map((tx) =>
            toDiffExistingCandidate(tx, {
              referenceMonth: existingPayslip.referenceMonth,
              payslipKind: existingPayslip.kind,
              rubricCode: extractRubricCode(tx.description),
            }),
          )
          .sort((a, b) => a.occurredAt.localeCompare(b.occurredAt) || a.id.localeCompare(b.id));
      }
    } else {
      const rawLoose = state.transactions.filter((tx) => {
        if (tx.accountId || tx.statementId || tx.payslipId) return false;
        const method = normalizePaymentMethod(tx.paymentMethod);
        return method !== "CREDIT_CARD" && method !== "PAYROLL";
      });
      existingTransactions = rawLoose
        .map((tx) => toDiffExistingCandidate(tx))
        .sort((a, b) => a.occurredAt.localeCompare(b.occurredAt) || a.id.localeCompare(b.id));
      if (documentType === "OTHER_EXPENSE") {
        const latest = state.importBatches
          .filter((batch) => batch.userId === userId && batch.documentType === "OTHER_EXPENSE")
          .sort((a, b) => b.createdAt.localeCompare(a.createdAt))[0];
        existingOtherMeta = latest
          ? sanitizeLegacyImportMetadata(latest.metadata ?? {}) ?? {}
          : null;
      }
    }
  } else {
    const client = db();
    const baseOrder = [
      { occurredAt: "asc" as const },
      { createdAt: "asc" as const },
      { id: "asc" as const },
    ];
    if (documentType === "BANK_STATEMENT") {
      const rows = targetAccountId
        ? await client.transaction.findMany({
            where: { userId, accountId: targetAccountId },
            orderBy: baseOrder,
          })
        : [];
      existingTransactions = rows
        .map((row: any) => toDiffExistingCandidate(row))
        .filter(
          (tx: DiffExistingTransaction) =>
            tx.paymentMethod !== "CREDIT_CARD" && tx.paymentMethod !== "PAYROLL",
        );
    } else if (documentType === "CREDIT_CARD") {
      const statementRaw = cardReferenceMonth
        ? await client.creditCardStatement.findUnique({
            where: {
              userId_referenceMonth: { userId, referenceMonth: cardReferenceMonth },
            },
          })
        : null;
      existingCardStatement = statementRaw ? toCardStatementSnapshot(statementRaw) : null;
      const rows = await client.transaction.findMany({
        where: { userId, paymentMethod: "CREDIT_CARD" },
        orderBy: baseOrder,
      });
      existingTransactions = rows
        .filter((row: any) => {
          if (existingCardStatement) {
            if (row.statementId) return row.statementId === existingCardStatement.id;
            return inDateRange(
              iso(row.occurredAt) ?? "",
              existingCardStatement.openingDate,
              existingCardStatement.closingDate,
            );
          }
          if (cardPlan) {
            return inDateRange(
              iso(row.occurredAt) ?? "",
              cardPlan.openingDate,
              cardPlan.closingDate,
            );
          }
          if (cardReferenceMonth) {
            return (iso(row.occurredAt) ?? "").slice(0, 7) === cardReferenceMonth;
          }
          return false;
        })
        .map((row: any) =>
          toDiffExistingCandidate(row, {
            referenceMonth: existingCardStatement?.referenceMonth ?? cardReferenceMonth,
          }),
        );
    } else if (documentType === "PAYSLIP") {
      if (existingPayslip) {
        const rows = await client.transaction.findMany({
          where: { userId, payslipId: existingPayslip.id },
          orderBy: baseOrder,
        });
        existingTransactions = rows.map((row: any) =>
          toDiffExistingCandidate(row, {
            referenceMonth: existingPayslip.referenceMonth,
            payslipKind: existingPayslip.kind,
            rubricCode: extractRubricCode(row.description),
          }),
        );
      }
    } else {
      const rows = await client.transaction.findMany({
        where: { userId, accountId: null, statementId: null, payslipId: null },
        orderBy: baseOrder,
      });
      existingTransactions = rows
        .map((row: any) => toDiffExistingCandidate(row))
        .filter(
          (tx: DiffExistingTransaction) =>
            tx.paymentMethod !== "CREDIT_CARD" && tx.paymentMethod !== "PAYROLL",
        );
      if (documentType === "OTHER_EXPENSE") {
        const latest = await client.importBatch.findFirst({
          where: { userId, documentType: "OTHER_EXPENSE" },
          orderBy: { createdAt: "desc" },
          select: { metadata: true },
        });
        existingOtherMeta = latest
          ? sanitizeLegacyImportMetadata(latest.metadata) ?? {}
          : null;
      }
    }
  }

  // Financiamento: correlação pelo externalRef (hash do contrato) com
  // fallback apenas quando existe uma única dívida ativa do mesmo tipo.
  let matchedFinancingDebt: Debt | null = null;
  let financingContract:
    | {
        before: FinancingContractSnapshot | null;
        after: FinancingContractSnapshot | null;
        updatedAt?: string | null;
      }
    | null = null;
  if (
    documentType === "FINANCING_VEHICLE" ||
    documentType === "FINANCING_REAL_ESTATE"
  ) {
    const financingKind: Debt["kind"] =
      documentType === "FINANCING_REAL_ESTATE" ? "REAL_ESTATE" : "VEHICLE";
    const activeFinancing = allDebts.filter(
      (debt) => debt.isActive && debt.kind === financingKind,
    );
    const explicitUpdate = (input.contracts ?? []).find(
      (contract) => contract.mode === "UPDATE" && contract.debtId,
    );
    if (explicitUpdate?.debtId) {
      matchedFinancingDebt =
        allDebts.find((debt) => debt.id === explicitUpdate.debtId) ?? null;
    }
    const afterRef = documentMeta?.financing?.externalRef ?? null;
    if (!matchedFinancingDebt && afterRef) {
      matchedFinancingDebt =
        activeFinancing.find((debt) => debt.externalRef === afterRef) ?? null;
      if (!matchedFinancingDebt && activeFinancing.length === 1) {
        matchedFinancingDebt = activeFinancing[0];
      }
    }
    if (!matchedFinancingDebt && activeFinancing.length === 1) {
      matchedFinancingDebt = activeFinancing[0];
    }
    const afterContract = financingContractAfter(documentMeta?.financing);
    const beforeContract = matchedFinancingDebt
      ? financingContractFromDebt(matchedFinancingDebt)
      : null;
    if (afterContract) {
      financingContract = {
        before: beforeContract,
        after: afterContract,
        updatedAt: matchedFinancingDebt?.updatedAt ?? null,
      };
    }
  }

  const manualEditedIds = detectManualEditedIds(existingTransactions, categories, rules);
  const items = correlateImportItems(newItems, {
    documentType: documentType ?? "OTHER_EXPENSE",
    existingTransactions,
    accountId: targetAccountId,
    referenceMonth: cardReferenceMonth,
    payslip:
      documentType === "PAYSLIP"
        ? {
            referenceMonth: payslipReferenceMonth,
            kind: payslipKind,
            existingDefinitive: Boolean(existingPayslip && !existingPayslip.isProvisional),
            newProvisional: Boolean(payslipMeta?.isProvisional),
          }
        : null,
    financingContract,
    manualEditedIds,
  });

  const duplicateSummary = await annotateImportDuplicateSuspects({
    userId,
    documentType,
    newItems,
    items,
    existingTransactions,
    targetAccountId,
    targetAccountIsNew,
    accounts,
  });

  const roundedPocketBalance = roundDiffMoney(pocketBalance);
  for (const item of items) {
    if (item.affectsRefundPocket && item.refundPocketImpact) {
      item.refundPocketImpact = {
        ...item.refundPocketImpact,
        currentPocketBalance: roundedPocketBalance,
        projectedPocketBalance: roundDiffMoney(
          Math.max(0, roundedPocketBalance + item.refundPocketImpact.delta),
        ),
      };
    }
  }

  const metadataDiff: ImportMetadataDiffEntry[] = [];
  const pushMeta = (entry: ImportMetadataDiffEntry | null) => {
    if (entry) metadataDiff.push(entry);
  };

  if (!contentHashMatched) {
    if (documentType === "BANK_STATEMENT" && documentMeta?.bank && targetAccount) {
      const hasPriorStatement = Boolean(
        targetAccount.lastStatementDate ||
          latestBatchAt ||
          existingTransactions.length > 0,
      );
      if (hasPriorStatement) {
        const bank = documentMeta.bank;
        pushMeta(
          makeMetadataDiffEntry(
            "closingBalance",
            targetAccount.balance,
            typeof bank.closingBalance === "number" ? bank.closingBalance : null,
            "money",
          ),
        );
        pushMeta(
          makeMetadataDiffEntry(
            "openingBalance",
            targetAccount.openingBalance ?? null,
            typeof bank.openingBalance === "number" ? bank.openingBalance : null,
            "money",
          ),
        );
        pushMeta(
          makeMetadataDiffEntry(
            "overdraftLimit",
            targetAccount.overdraftLimit ?? null,
            typeof bank.overdraftLimit === "number" && bank.overdraftLimit > 0
              ? bank.overdraftLimit
              : null,
            "money",
          ),
        );
        if (typeof bank.balanceVerified === "boolean") {
          pushMeta(
            makeMetadataDiffEntry(
              "balanceVerified",
              targetAccount.lastBalanceVerified ?? null,
              bank.balanceVerified,
              "boolean",
            ),
          );
        }
      }
    } else if (
      documentType === "CREDIT_CARD" &&
      documentMeta?.creditCard &&
      existingCardStatement
    ) {
      const card = documentMeta.creditCard;
      pushMeta(
        makeMetadataDiffEntry(
          "invoiceTotal",
          existingCardStatement.totalInvoiceAmount,
          typeof card.invoiceTotal === "number" ? card.invoiceTotal : null,
          "money",
        ),
      );
      pushMeta(
        makeMetadataDiffEntry(
          "chargesAmount",
          existingCardStatement.chargesAmount,
          typeof card.chargesAmount === "number" ? card.chargesAmount : null,
          "money",
        ),
      );
      pushMeta(
        makeMetadataDiffEntry(
          "totalPurchasesAmount",
          existingCardStatement.totalPurchasesAmount,
          typeof card.totalPurchasesAmount === "number" ? card.totalPurchasesAmount : null,
          "money",
        ),
      );
      pushMeta(
        makeMetadataDiffEntry(
          "futureInstallmentsTotal",
          existingCardStatement.futureInstallmentsTotal ?? null,
          typeof card.futureInstallmentsTotal === "number"
            ? card.futureInstallmentsTotal
            : null,
          "money",
        ),
      );
      pushMeta(
        makeMetadataDiffEntry(
          "declaredPurchasesTotal",
          existingCardStatement.declaredPurchasesTotal ?? null,
          typeof card.declaredPurchasesTotal === "number"
            ? card.declaredPurchasesTotal
            : null,
          "money",
        ),
      );
      pushMeta(
        makeMetadataDiffEntry(
          "nextInvoiceAmount",
          existingCardStatement.nextInvoiceAmount ?? null,
          typeof card.nextInvoiceAmount === "number" ? card.nextInvoiceAmount : null,
          "money",
        ),
      );
      pushMeta(
        makeMetadataDiffEntry(
          "otherInvoicesAmount",
          existingCardStatement.otherInvoicesAmount ?? null,
          typeof card.otherInvoicesAmount === "number" ? card.otherInvoicesAmount : null,
          "money",
        ),
      );
      pushMeta(
        makeMetadataDiffEntry(
          "previousInvoiceTotal",
          existingCardStatement.previousInvoiceTotal ?? null,
          typeof card.previousInvoiceTotal === "number" ? card.previousInvoiceTotal : null,
          "money",
        ),
      );
      pushMeta(
        makeMetadataDiffEntry(
          "lastPaymentAmount",
          existingCardStatement.lastPaymentAmount ?? null,
          typeof card.lastPaymentAmount === "number" ? card.lastPaymentAmount : null,
          "money",
        ),
      );
      pushMeta(
        makeMetadataDiffEntry(
          "lastPaymentDate",
          existingCardStatement.lastPaymentDate
            ? existingCardStatement.lastPaymentDate.slice(0, 10)
            : null,
          typeof card.lastPaymentDate === "string" ? card.lastPaymentDate : null,
          "text",
        ),
      );
      pushMeta(
        makeMetadataDiffEntry(
          "financedBalance",
          existingCardStatement.financedBalance ?? null,
          typeof card.financedBalance === "number" ? card.financedBalance : null,
          "money",
        ),
      );
      pushMeta(
        makeMetadataDiffEntry(
          "creditLimitTotal",
          existingCardStatement.creditLimitTotal ?? null,
          typeof card.creditLimitTotal === "number"
            ? card.creditLimitTotal
            : typeof card.creditLimit === "number"
              ? card.creditLimit
              : null,
          "money",
        ),
      );
      pushMeta(
        makeMetadataDiffEntry(
          "creditLimitUsed",
          existingCardStatement.creditLimitUsed ?? null,
          typeof card.creditLimitUsed === "number" ? card.creditLimitUsed : null,
          "money",
        ),
      );
      pushMeta(
        makeMetadataDiffEntry(
          "creditLimitAvailable",
          existingCardStatement.creditLimitAvailable ?? null,
          typeof card.creditLimitAvailable === "number" ? card.creditLimitAvailable : null,
          "money",
        ),
      );
    } else if (documentType === "PAYSLIP" && payslipMeta && existingPayslip) {
      if (Boolean(payslipMeta.isProvisional) !== Boolean(existingPayslip.isProvisional)) {
        pushMeta(
          makeMetadataDiffEntry(
            "isProvisional",
            Boolean(existingPayslip.isProvisional),
            Boolean(payslipMeta.isProvisional),
            "boolean",
          ),
        );
      }
      const numericFields: Array<[keyof Payslip, string]> = [
        ["grossTotal", "grossTotal"],
        ["deductionsTotal", "deductionsTotal"],
        ["netTotal", "netTotal"],
        ["fgtsMonth", "fgtsMonth"],
        ["fgts13", "fgts13"],
        ["fgtsBase", "fgtsBase"],
        ["fgts13Base", "fgts13Base"],
        ["inssBase", "inssBase"],
        ["irBase", "irBase"],
        ["inssTotal", "inssTotal"],
        ["irrfTotal", "irrfTotal"],
        ["consignadoTotal", "consignadoTotal"],
      ];
      for (const [recordKey, metaKey] of numericFields) {
        const after = (payslipMeta as unknown as Record<string, unknown>)[metaKey];
        const before = existingPayslip[recordKey] as number | null | undefined;
        if (typeof after === "number") {
          pushMeta(makeMetadataDiffEntry(metaKey, before ?? null, after, "money"));
        }
      }
    } else if (
      (documentType === "FINANCING_VEHICLE" ||
        documentType === "FINANCING_REAL_ESTATE") &&
      matchedFinancingDebt &&
      financingContract?.after
    ) {
      const before = financingContract.before;
      const after = financingContract.after;
      pushMeta(makeMetadataDiffEntry("payoffBalance", before?.payoffBalance ?? null, after.payoffBalance, "money"));
      pushMeta(makeMetadataDiffEntry("onTimeBalance", before?.onTimeBalance ?? null, after.onTimeBalance, "money"));
      pushMeta(makeMetadataDiffEntry("installment", before?.installment ?? null, after.installment, "money"));
      pushMeta(makeMetadataDiffEntry("totalInstallments", before?.totalInstallments ?? null, after.totalInstallments, "number"));
      pushMeta(makeMetadataDiffEntry("paidInstallments", before?.paidInstallments ?? null, after.paidInstallments, "number"));
      pushMeta(makeMetadataDiffEntry("system", before?.system ?? null, after.system, "text"));
      pushMeta(makeMetadataDiffEntry("cetMonthly", before?.cetMonthly ?? null, after.cetMonthly, "rate"));
      pushMeta(makeMetadataDiffEntry("cetAnnual", before?.cetAnnual ?? null, after.cetAnnual, "rate"));
    } else if (documentType === "OTHER_EXPENSE" && documentMeta?.other && existingOtherMeta) {
      const previous = (existingOtherMeta.other ?? null) as Record<string, unknown> | null;
      if (previous) {
        pushMeta(
          makeMetadataDiffEntry(
            "total",
            typeof previous.total === "number" ? previous.total : null,
            typeof documentMeta.other.total === "number" ? documentMeta.other.total : null,
            "money",
          ),
        );
        pushMeta(
          makeMetadataDiffEntry(
            "boletos",
            typeof previous.boletos === "number" ? previous.boletos : null,
            typeof documentMeta.other.boletos === "number" ? documentMeta.other.boletos : null,
            "money",
          ),
        );
        pushMeta(
          makeMetadataDiffEntry(
            "receipts",
            typeof previous.receipts === "number" ? previous.receipts : null,
            typeof documentMeta.other.receipts === "number" ? documentMeta.other.receipts : null,
            "money",
          ),
        );
      }
    }
  }

  const resolved = resolveImportDocumentStatus({
    contentHashMatched,
    items,
    metadataDiffCount: metadataDiff.length,
  });
  const previousImportAt =
    resolved.documentStatus === "NEW_DOCUMENT"
      ? null
      : hashBatch?.createdAt ?? latestBatchAt ?? null;

  return {
    documentStatus: resolved.documentStatus,
    previousImportAt,
    documentAlreadyImported: resolved.documentAlreadyImported,
    metadataDiff,
    hasMetadataDiff: metadataDiff.length > 0,
    counts: resolved.counts,
    items,
    duplicateSummary,
    allUnchangedNoMetadata: resolved.allUnchangedNoMetadata,
    targetAccount: targetAccount
      ? { id: targetAccount.id, displayAlias: targetAccount.displayAlias ?? "Conta 01" }
      : null,
    targetAccountIsNew,
  };
}

export type ReplaceImportedTransactionResult =
  | {
      ok: true;
      transaction: Transaction;
      pocketAdjusted: boolean;
      pocketDelta: number;
      pocketBalance: number | null;
    }
  | {
      ok: false;
      code:
        | "NOT_FOUND"
        | "EXPECTED_UPDATED_AT_MISMATCH"
        | "CONFIRM_REVERSE_POCKET_REQUIRED";
      expectedUpdatedAt?: string | null;
      refundPocketImpact?: {
        previousAmount: number;
        newAmount: number;
        delta: number;
        currentPocketBalance?: number | null;
        projectedPocketBalance?: number | null;
      };
    };

export type ReplaceImportedTransactionInput = {
  transactionId: string;
  expectedUpdatedAt?: string | null;
  occurredAt: string;
  amount: number;
  description: string;
  type: TransactionType;
  installmentCurrent: number | null;
  installmentTotal: number | null;
  paymentMethod: PaymentMethod | null;
  cleanFingerprint: string;
  /** Marcações manuais do preview de importação (v1.12/v1.8). */
  manualAmountOverride?: boolean;
  manualTypeOverride?: boolean;
  overwriteManualFields?: boolean;
  curation?: {
    categoryId?: string | null;
    merchant?: string | null;
    scope?: TransactionScope;
    isReimbursable?: boolean;
  } | null;
  confirmReversePocket?: boolean;
};

function sameVersionTimestamp(expected?: string | null, current?: string | null): boolean {
  if (!expected) return true;
  if (!current) return false;
  const expectedMs = Date.parse(expected);
  const currentMs = Date.parse(current);
  if (Number.isFinite(expectedMs) && Number.isFinite(currentMs)) {
    return expectedMs === currentMs;
  }
  return expected === current;
}

/**
 * Substitui um lançamento existente pelos campos de origem do documento:
 * - atualiza por padrão apenas occurredAt, amount, description, cleanFingerprint,
 *   parcelas e paymentMethod; categoria/escopo/reembolso/conciliação ficam
 *   preservados (salvo `overwriteManualFields`);
 * - optimistic locking por `expectedUpdatedAt` dentro de transação com
 *   `SELECT ... FOR UPDATE`;
 * - se o valor de despesa PROFESSIONAL RECEIVED mudar, exige
 *   `confirmReversePocket` e ajusta o RefundPocket atomicamente.
 */
export async function replaceImportedTransaction(
  userId: string,
  input: ReplaceImportedTransactionInput,
): Promise<ReplaceImportedTransactionResult> {
  const newAmount = roundDiffMoney(input.amount);
  const nextOccurredAt = civilDateToNoonUtc(input.occurredAt);
  const normalizedMethod = normalizePaymentMethod(input.paymentMethod);

  if (isDemoMode()) {
    const state = await getDemoState();
    const tx = state.transactions.find((item) => item.id === input.transactionId);
    if (!tx) return { ok: false, code: "NOT_FOUND" };
    const currentUpdatedAt = tx.updatedAt ?? tx.createdAt;
    if (!sameVersionTimestamp(input.expectedUpdatedAt, currentUpdatedAt)) {
      return { ok: false, code: "EXPECTED_UPDATED_AT_MISMATCH", expectedUpdatedAt: currentUpdatedAt };
    }
    const effectiveScope = effectiveTransactionScope(tx);
    const receivedProfessional =
      tx.type === "EXPENSE" &&
      effectiveScope === "PROFESSIONAL" &&
      tx.reimbursementStatus === "RECEIVED";
    const previousAmount = roundDiffMoney(tx.amount);
    const amountChanged = roundDiffMoney(previousAmount) !== newAmount;
    const previousManualAmountOverride = tx.manualAmountOverride === true;
    const previousManualTypeOverride = tx.manualTypeOverride === true;
    const pocketBalanceBefore = roundDiffMoney(state.refundPockets.get(userId) ?? 0);
    if (receivedProfessional && amountChanged && !input.confirmReversePocket) {
      const delta = roundDiffMoney(newAmount - previousAmount);
      return {
        ok: false,
        code: "CONFIRM_REVERSE_POCKET_REQUIRED",
        refundPocketImpact: {
          previousAmount,
          newAmount,
          delta,
          currentPocketBalance: pocketBalanceBefore,
          projectedPocketBalance: roundDiffMoney(Math.max(0, pocketBalanceBefore + delta)),
        },
      };
    }
    const reconciliationLinked =
      tx.type === "TRANSFER" ||
      Boolean(tx.statementId || tx.payslipId || tx.transferGroupId);
    tx.description = input.description;
    tx.amount = newAmount;
    tx.occurredAt = nextOccurredAt.toISOString();
    tx.installmentCurrent = input.installmentCurrent ?? null;
    tx.installmentTotal = input.installmentTotal ?? null;
    tx.paymentMethod = normalizedMethod;
    tx.cleanFingerprint = input.cleanFingerprint;
    // Substituição pelo documento: se o valor mudou, volta a ser valor
    // importado; se o valor não mudou, preserva o indicador manual existente
    // (lançamento de origem manual nunca carrega o indicador). Um override
    // manual explícito vindo do preview de importação é sempre preservado.
    tx.manualAmountOverride =
      (tx.source ?? "MANUAL") === "MANUAL"
        ? false
        : input.manualAmountOverride === true
          ? true
          : amountChanged
            ? false
            : previousManualAmountOverride;
    tx.manualTypeOverride = previousManualTypeOverride || input.manualTypeOverride === true;
    // Override manual do tipo protege também a curadoria (categoria/escopo):
    // a substituição assistida nunca reverte um lançamento ajustado à mão.
    if (
      (input.overwriteManualFields || input.manualTypeOverride === true) &&
      input.curation &&
      !previousManualTypeOverride
    ) {
      if (input.curation.categoryId !== undefined) {
        tx.categoryId = input.curation.categoryId;
        tx.category = state.categories.find((category) => category.id === input.curation!.categoryId) ?? null;
      }
      if (input.curation.merchant !== undefined) tx.merchant = input.curation.merchant;
      if (!receivedProfessional && input.curation.scope) {
        tx.scope = input.curation.scope;
        tx.isReimbursable = Boolean(input.curation.isReimbursable);
      }
      if (!reconciliationLinked) tx.type = input.type;
    }
    tx.updatedAt = nextUpdatedAt(currentUpdatedAt);
    let pocketAdjusted = false;
    let pocketDelta = 0;
    let pocketBalance: number | null = pocketBalanceBefore;
    if (receivedProfessional && amountChanged) {
      pocketDelta = roundDiffMoney(newAmount - previousAmount);
      pocketBalance = demoAdjustRefundPocket(state, userId, pocketDelta);
      pocketAdjusted = true;
    }
    return {
      ok: true,
      transaction: { ...tx, scope: effectiveTransactionScope(tx) },
      pocketAdjusted,
      pocketDelta,
      pocketBalance,
    };
  }

  const client = db();
  return client.$transaction(async (tx: any) => {
    await tx.$queryRaw`SELECT "id" FROM "Transaction" WHERE "id" = ${input.transactionId} AND "userId" = ${userId} FOR UPDATE`;
    const currentRow = await tx.transaction.findFirst({
      where: { id: input.transactionId, userId },
      include: { category: true },
    });
    if (!currentRow) return { ok: false as const, code: "NOT_FOUND" as const };
    const existing = mapTransaction(currentRow);
    const currentUpdatedAt = iso(currentRow.updatedAt) ?? existing.updatedAt ?? null;
    if (!sameVersionTimestamp(input.expectedUpdatedAt, currentUpdatedAt)) {
      return {
        ok: false as const,
        code: "EXPECTED_UPDATED_AT_MISMATCH" as const,
        expectedUpdatedAt: currentUpdatedAt,
      };
    }
    const effectiveScope = effectiveTransactionScope(existing);
    const receivedProfessional =
      existing.type === "EXPENSE" &&
      effectiveScope === "PROFESSIONAL" &&
      existing.reimbursementStatus === "RECEIVED";
    const previousAmount = roundDiffMoney(existing.amount);
    const amountChanged = previousAmount !== newAmount;
    const pocket = await tx.refundPocket.findUnique({ where: { userId } });
    const pocketBalanceBefore = pocket ? roundDiffMoney(n(pocket.balance)) : 0;
    if (receivedProfessional && amountChanged && !input.confirmReversePocket) {
      const delta = roundDiffMoney(newAmount - previousAmount);
      return {
        ok: false as const,
        code: "CONFIRM_REVERSE_POCKET_REQUIRED" as const,
        refundPocketImpact: {
          previousAmount,
          newAmount,
          delta,
          currentPocketBalance: pocketBalanceBefore,
          projectedPocketBalance: roundDiffMoney(Math.max(0, pocketBalanceBefore + delta)),
        },
      };
    }
    const reconciliationLinked =
      existing.type === "TRANSFER" ||
      Boolean(existing.statementId || existing.payslipId || existing.transferGroupId);
    const data: any = {
      description: input.description,
      amount: newAmount,
      occurredAt: nextOccurredAt,
      installmentCurrent: input.installmentCurrent ?? null,
      installmentTotal: input.installmentTotal ?? null,
      paymentMethod: normalizedMethod as any,
      cleanFingerprint: input.cleanFingerprint,
      manualAmountOverride:
        (existing.source ?? "MANUAL") === "MANUAL"
          ? false
          : input.manualAmountOverride === true
            ? true
            : amountChanged
              ? false
              : Boolean(existing.manualAmountOverride),
      manualTypeOverride: Boolean(existing.manualTypeOverride) || input.manualTypeOverride === true,
      updatedAt: new Date(nextUpdatedAt(currentUpdatedAt)),
    };
    // Override manual do tipo protege também a curadoria (categoria/escopo):
    // a substituição assistida nunca reverte um lançamento ajustado à mão.
    if (
      (input.overwriteManualFields || input.manualTypeOverride === true) &&
      input.curation &&
      !existing.manualTypeOverride
    ) {
      if (input.curation.categoryId !== undefined) data.categoryId = input.curation.categoryId;
      if (input.curation.merchant !== undefined) data.merchant = input.curation.merchant;
      if (!receivedProfessional && input.curation.scope) {
        data.scope = input.curation.scope as any;
        data.isReimbursable = Boolean(input.curation.isReimbursable);
      }
      if (!reconciliationLinked) {
        data.type = input.type as any;
      }
    }
    let pocketAdjusted = false;
    let pocketDelta = 0;
    let pocketBalance: number | null = pocketBalanceBefore;
    if (receivedProfessional && amountChanged) {
      await tx.$queryRaw`SELECT "id" FROM "RefundPocket" WHERE "userId" = ${userId} FOR UPDATE`;
      pocketDelta = roundDiffMoney(newAmount - previousAmount);
      pocketBalance = await adjustRefundPocketInTx(tx, userId, pocketDelta);
      pocketAdjusted = true;
    }
    const updated = await tx.transaction.update({
      where: { id: existing.id },
      data,
      include: { category: true },
    });
    return {
      ok: true as const,
      transaction: mapTransaction(updated),
      pocketAdjusted,
      pocketDelta,
      pocketBalance,
    };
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
      metadata: sanitizeLegacyImportMetadata(batch.metadata ?? {}) ?? {},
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
    metadata: sanitizeLegacyImportMetadata(row.metadata) ?? {},
  };
}

export async function getSecurityEventsForUser(
  userId: string,
  currentIpHash?: string | null,
  limit = 30,
): Promise<import("@/lib/security/events").SecurityEventPublic[]> {
  const {
    SECURITY_EVENT_ACTIONS,
    toPublicSecurityEvent,
  } = await import("@/lib/security/events");
  const actions = [...SECURITY_EVENT_ACTIONS];
  if (isDemoMode()) {
    const state = await getDemoState();
    return state.auditLogs
      .filter((log) => log.userId === userId && actions.includes(log.action as any))
      .slice()
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
      .slice(0, limit)
      .map((log) =>
        toPublicSecurityEvent(
          { action: log.action, createdAt: log.createdAt, ipHash: log.ipHash },
          currentIpHash,
        ),
      )
      .filter((item): item is NonNullable<typeof item> => Boolean(item));
  }
  const rows = await db().auditLog.findMany({
    where: { userId, action: { in: actions } },
    orderBy: { createdAt: "desc" },
    take: limit,
    select: { action: true, createdAt: true, ipHash: true },
  });
  return rows
    .map((row: any) =>
      toPublicSecurityEvent(
        {
          action: row.action,
          createdAt: iso(row.createdAt) ?? new Date().toISOString(),
          ipHash: row.ipHash,
        },
        currentIpHash,
      ),
    )
    .filter((item): item is NonNullable<typeof item> => Boolean(item));
}

export async function hasRecentLoginFailuresBeforeCurrent(userId: string): Promise<boolean> {
  const { hasLoginFailuresBetweenLogins } = await import("@/lib/security/events");
  const actions = [
    "auth.login_success",
    "auth.login_failed",
    "auth.register",
    "auth.login_password_expired",
  ];
  let events: Array<{ action: string }> = [];
  if (isDemoMode()) {
    const state = await getDemoState();
    events = state.auditLogs
      .filter((log) => log.userId === userId && actions.includes(log.action))
      .slice()
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
      .slice(0, 100)
      .map((log) => ({ action: log.action }));
  } else {
    const rows = await db().auditLog.findMany({
      where: { userId, action: { in: actions } },
      orderBy: { createdAt: "desc" },
      take: 100,
      select: { action: true },
    });
    events = rows.map((row: any) => ({ action: row.action }));
  }
  return hasLoginFailuresBetweenLogins(events);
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

export async function getDashboardData(
  userId: string,
  options?: {
    month?: string;
    range?: "current" | "last";
    days?: number;
    now?: Date;
    account?: string | null;
  },
): Promise<DashboardData> {
  const now = options?.now ?? new Date();
  const period = resolveBankPeriod(options, now);
  const retroactive = isRetroactiveMonth(period.month, now);

  if (isDemoMode()) {
    const state = await getDemoState();
    const user = state.users.find((u) => u.id === userId) ?? state.users[0];
    const transactions = state.transactions.slice().sort((a, b) => b.occurredAt.localeCompare(a.occurredAt));
    const refundPocket = state.refundPockets.get(user?.id ?? userId) ?? 0;
    const investments = state.investments.filter((investment) => investment.isActive);
    const activeDebts = state.debts.filter((debt) => debt.isActive);
    const metrics = computeMetrics({
      transactions,
      debts: activeDebts,
      accounts: state.accounts,
      recurring: state.recurring,
      refundPocket,
      investments,
      now,
    });
    const activeList = activeAccountsSorted(state.accounts);
    const selectedAccountId =
      options?.account && activeList.some((account) => account.id === options.account)
        ? options.account
        : null;
    const primaryAccountId = activeList[0]?.id ?? null;
    const transactionsForFilter = selectedAccountId
      ? transactions.filter(
          (tx) =>
            tx.accountId === selectedAccountId ||
            (!tx.accountId && selectedAccountId === primaryAccountId),
        )
      : transactions;
    const periodRows = filterPeriodTransactions(transactionsForFilter, period, now);
    const periodSummary = summarizeTransactions(periodRows);
    const referenceMonth = period.month ?? period.end.slice(0, 7);
    const accountsConsolidated = buildAccountsConsolidatedReport(state.accounts, {
      selectedAccountId,
      historical: retroactive
        ? { transactions, periodEnd: period.end, now }
        : null,
    });
    const historicalBalance = retroactive
      ? accountsConsolidated.consolidated.totalBalance
      : null;
    const monthHistory = buildMonthHistory({
      transactions,
      statements: state.creditCardStatements,
      payslips: state.payslips,
      snapshots: state.monthlySnapshots,
      referenceMonth,
      now,
    });
    return {
      user: toAppUser(user),
      metrics,
      transactions,
      categories: state.categories,
      accounts: state.accounts,
      debts: activeDebts,
      recurring: state.recurring,
      refundPocket,
      referenceMonth,
      availableMonths: monthHistory.map((item) => item.month),
      period,
      periodSummary,
      periodTransactions: periodActivityTransactions(transactionsForFilter, period, now),
      latestPayslip: sortPayslips(state.payslips)[0] ?? null,
      monthHistory,
      isRetroactive: retroactive,
      historicalBalance,
      accountsConsolidated,
      selectedAccountId,
      periodComparison: buildPeriodComparison({
        period,
        current: periodSummary,
        transactions: transactionsForFilter,
        now,
      }),
      series: {
        byCategory: buildCategoryBreakdownFor(periodRows, state.categories),
        cashflow: buildPeriodCashflow(periodRows),
        debtCurve: buildDebtCurve(activeDebts),
      },
      isDemo: true,
    };
  }

  const client = db();
  const [
    user,
    transactions,
    categories,
    accounts,
    debts,
    recurring,
    pocket,
    investments,
    payslipRows,
    statementRows,
    snapshotRows,
  ] = await Promise.all([
    client.user.findUnique({ where: { id: userId } }),
    client.transaction.findMany({
      where: { userId },
      include: { category: true },
      orderBy: { occurredAt: "desc" },
    }),
    client.category.findMany({ where: { userId }, orderBy: { name: "asc" } }),
    client.account.findMany({ where: { userId } }),
    client.debt.findMany({ where: { userId, isActive: true } }),
    client.recurringExpense.findMany({ where: { userId, isActive: true } }),
    client.refundPocket.findUnique({ where: { userId } }),
    client.investment.findMany({ where: { userId, isActive: true } }),
    client.payslip.findMany({
      where: { userId },
      include: { items: true, loans: true },
      orderBy: [{ payDate: "desc" }, { referenceMonth: "desc" }, { createdAt: "desc" }],
      take: 60,
    }),
    client.creditCardStatement.findMany({
      where: { userId },
      orderBy: { closingDate: "desc" },
      take: 60,
    }),
    client.monthlySnapshot.findMany({
      where: { userId },
      orderBy: { month: "desc" },
      take: 60,
    }),
  ]);

  if (!user) throw new Error("Usuário não encontrado.");

  const mappedTransactions = transactions.map(mapTransaction);
  const mappedCategories = categories.map(mapCategory);
  const mappedDebts = debts.map(mapDebt);
  const mappedAccounts = accounts.map(mapAccount);
  const mappedRecurring = recurring.map(mapRecurring);
  const mappedPayslips = payslipRows.map(mapPayslip);
  const mappedStatements = statementRows.map(mapCreditCardStatement);
  const mappedSnapshots = snapshotRows.map(mapSnapshot);
  const refundPocket = n(pocket?.balance);

  const metrics = computeMetrics({
    transactions: mappedTransactions,
    debts: mappedDebts,
    accounts: mappedAccounts,
    recurring: mappedRecurring,
    refundPocket,
    investments: investments.map(mapInvestment),
    now,
  });
  const activeList = activeAccountsSorted(mappedAccounts);
  const selectedAccountId =
    options?.account && activeList.some((account) => account.id === options.account)
      ? options.account
      : null;
  const primaryAccountId = activeList[0]?.id ?? null;
  const transactionsForFilter = selectedAccountId
    ? mappedTransactions.filter(
        (tx) =>
          tx.accountId === selectedAccountId ||
          (!tx.accountId && selectedAccountId === primaryAccountId),
      )
    : mappedTransactions;
  const periodRows = filterPeriodTransactions(transactionsForFilter, period, now);
  const periodSummary = summarizeTransactions(periodRows);
  const referenceMonth = period.month ?? period.end.slice(0, 7);
  const accountsConsolidated = buildAccountsConsolidatedReport(mappedAccounts, {
    selectedAccountId,
    historical: retroactive
      ? { transactions: mappedTransactions, periodEnd: period.end, now }
      : null,
  });
  const monthHistory = buildMonthHistory({
    transactions: mappedTransactions,
    statements: mappedStatements,
    payslips: mappedPayslips,
    snapshots: mappedSnapshots,
    referenceMonth,
    now,
  });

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
    availableMonths: monthHistory.map((item) => item.month),
    period,
    periodSummary,
    periodTransactions: periodActivityTransactions(transactionsForFilter, period, now),
    latestPayslip: sortPayslips(mappedPayslips)[0] ?? null,
    monthHistory,
    isRetroactive: retroactive,
    historicalBalance: retroactive ? accountsConsolidated.consolidated.totalBalance : null,
    accountsConsolidated,
    selectedAccountId,
    periodComparison: buildPeriodComparison({
      period,
      current: periodSummary,
      transactions: transactionsForFilter,
      now,
    }),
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
    payslips,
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
    getPayslips(userId, 120),
  ]);

  if (!user) throw new Error("Conta não encontrada.");

  return {
    exportedAt: new Date().toISOString(),
    formatVersion: 3,
    user: {
      id: user.id,
      firstName: user.firstName,
      email: user.email,
      emailVerified: user.emailVerified,
      twoFactorEnabled: user.twoFactorEnabled,
      createdAt: user.createdAt,
      locale: normalizeLocale(user.locale ?? "pt-BR"),
    },
    refundPocket,
    categories,
    transactions,
    accounts: accounts.map(toPublicAccountDto),
    debts,
    recurring,
    merchantRules,
    investments,
    monthlySnapshots,
    creditCardStatements,
    payslips,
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

/* ========================================================================== */
/* Duplicidades de lançamentos — serviço server-side (demo + Prisma)           */
/* ========================================================================== */

export type DuplicateTransactionDto = {
  id: string;
  type: TransactionType;
  occurredAt: string;
  occurredDate: string;
  amount: number;
  description: string;
  categoryId: string | null;
  categoryName: string | null;
  categorySlug: string | null;
  categoryIsDefault: boolean;
  paymentMethod: PaymentMethod | null;
  scope: TransactionScope;
  isReimbursable: boolean;
  accountAlias: string | null;
  source: ImportSource;
  isReconciled: boolean;
  linkKinds: DuplicateLinkKind[];
  reimbursementStatus: ReimbursementStatus;
  manualTypeOverride: boolean;
  manualAmountOverride: boolean;
  installmentCurrent: number | null;
  installmentTotal: number | null;
  createdAt: string;
  updatedAt: string;
  isRecommendedKeep: boolean;
  isReceivedProfessional: boolean;
  isIntraBatchDuplicate?: boolean;
  intraBatchDuplicateOfRowIndex?: number | null;
};

export type DuplicateGroupDto = {
  key: string;
  type: TransactionType;
  occurredDate: string;
  amount: number;
  amountCents: number;
  confidence: DuplicateConfidence;
  institutionRule: DuplicateInstitutionRule;
  reasons: DuplicateReason[];
  dismissed: boolean;
  recommendedKeepId: string;
  recommendedKeepReason: DuplicateKeepReason;
  items: DuplicateTransactionDto[];
  deleteCandidateIds: string[];
  potentialDuplicateCountCents: number;
  potentialDuplicateCents: number;
  isCrossAccount: boolean;
};

export type DuplicateScanResult = {
  groups: DuplicateGroupDto[];
  summary: DuplicateSummary;
  scannedCount: number;
};

export type DuplicateMatchDto = {
  id: string;
  occurredAt: string;
  amount: number;
  description: string;
  categoryId: string | null;
  paymentMethod: PaymentMethod | null;
  scope: TransactionScope;
  accountAlias: string | null;
  isReconciled: boolean;
  reimbursementStatus: ReimbursementStatus;
  createdAt: string;
  confidence: DuplicateConfidence;
  institutionRule: DuplicateInstitutionRule;
  reasons: DuplicateReason[];
};

export type DuplicateResolveInput =
  | {
      action: "KEEP_AND_DELETE_OTHERS";
      keepId: string;
      deleteItems: Array<{ id: string; expectedUpdatedAt: string }>;
      confirmReversePocket?: boolean;
      confirmUnlink?: boolean;
    }
  | {
      action: "DISMISS_GROUP";
      transactionIds: string[];
      reason?: "NOT_DUPLICATE" | "USER_CONFIRMED";
    }
  | {
      action: "UNDISMISS_GROUP";
      transactionIds: string[];
    };

export type DuplicateResolveResult =
  | {
      ok: true;
      action: "KEEP_AND_DELETE_OTHERS";
      keepId: string;
      deletedIds: string[];
      deletedCount: number;
      reversedPocketAmount: number;
      pocketBalance: number | null;
      unlinkedOppositeIds: string[];
      reconciledCrossAccountPairs: number;
      reconciledPayslipTransactions: number;
      snapshotsRebuilt: true;
    }
  | {
      ok: true;
      action: "DISMISS_GROUP" | "UNDISMISS_GROUP";
      dismissedCount: number;
      transactionIds: string[];
    }
  | {
      ok: false;
      code:
        | "NOT_FOUND"
        | "GROUP_INVALID"
        | "DUPLICATE_CONFLICT"
        | "CONFIRM_REVERSE_POCKET_REQUIRED"
        | "CONFIRM_UNLINK_REQUIRED";
      conflictingIds?: string[];
      expectedUpdatedAt?: Record<string, string>;
      pocketImpact?: { count: number; totalAmount: number };
      unlinkImpact?: { count: number; kinds: DuplicateLinkKind[] };
    };

function duplicateIso(value: unknown, fallback?: string): string {
  if (value instanceof Date) return value.toISOString();
  if (typeof value === "string" && value) {
    const parsed = new Date(value);
    return Number.isNaN(parsed.getTime()) ? value : parsed.toISOString();
  }
  return fallback ?? new Date(0).toISOString();
}

const DUPLICATE_BANK_NAME_PATTERN =
  /\b(?:itau|itaú|unibanco|uniclass|iti|caixa(?:\s+econ[oô]mica)?|nubank|nu\s+pagamentos|bradesco|next(?:\s+pagamentos)?|santander|banco\s+do\s+brasil|bb|banrisul|inter(?:\s+medium)?|btg(?:\s+pactual)?|pagbank|pagseguro|mercado\s+pago|mercadopago|c6(?:\s+bank)?|picpay|cora|safra|sicredi|sicoob|bancoob|neon|stone|original|digio|agibank|will\s+bank|xp\s+investimentos)\b/gi;
const DUPLICATE_BANK_CODE_PATTERN = /\b(?:compe|ispb)\s*[:#-]?\s*\d+\b/gi;

function sanitizeDuplicateDescription(description: string): string {
  const result = sanitizeDescription(String(description ?? ""), { transactionContext: true });
  // Descrições legadas podem conter nome de instituição (ex.: "FATURA PAGA ITAU");
  // o DTO de duplicidades nunca expõe nome de banco/COMPE/ISPB.
  const scrubbed = result.text
    .replace(DUPLICATE_BANK_NAME_PATTERN, "[BANCO REMOVIDO]")
    .replace(DUPLICATE_BANK_CODE_PATTERN, "[BANCO REMOVIDO]");
  return scrubbed.slice(0, 120);
}

function isReceivedProfessionalTransaction(tx: Transaction): boolean {
  const scope = effectiveTransactionScope({
    type: tx.type,
    scope: tx.scope ?? null,
    isReimbursable: tx.isReimbursable ?? false,
    categorySlug: tx.category?.slug ?? null,
    category: tx.category ?? null,
    paymentMethod: tx.paymentMethod ?? null,
  });
  return (
    tx.type === "EXPENSE" && scope === "PROFESSIONAL" && tx.reimbursementStatus === "RECEIVED"
  );
}

function manuallyEditedFlag(createdAt: unknown, updatedAt: unknown, manualOverride: boolean) {
  if (manualOverride) return true;
  const created = createdAt instanceof Date ? createdAt.getTime() : Date.parse(String(createdAt ?? ""));
  const updated = updatedAt instanceof Date ? updatedAt.getTime() : Date.parse(String(updatedAt ?? ""));
  return Number.isFinite(created) && Number.isFinite(updated) && updated - created > 60_000;
}

function mapDemoDuplicateCandidate(
  tx: Transaction,
  aliasMap: Map<string, string>,
  statementMonthById: Map<string, string>,
): DuplicateCandidate {
  return {
    id: tx.id,
    type: tx.type,
    description: tx.description,
    amount: tx.amount,
    occurredAt: tx.occurredAt,
    accountId: tx.accountId ?? null,
    accountAlias: tx.accountId ? aliasMap.get(tx.accountId) ?? null : null,
    categoryId: tx.categoryId ?? tx.category?.id ?? null,
    categoryName: tx.category?.name ?? null,
    categorySlug: tx.category?.slug ?? null,
    categoryIsDefault: tx.category?.isDefault !== false,
    paymentMethod: normalizePaymentMethod(tx.paymentMethod),
    scope: tx.scope ?? effectiveTransactionScope(tx),
    isReimbursable: Boolean(tx.isReimbursable),
    reimbursementStatus: tx.reimbursementStatus ?? "NONE",
    source: tx.source ?? "MANUAL",
    statementId: tx.statementId ?? null,
    payslipId: tx.payslipId ?? null,
    transferGroupId: tx.transferGroupId ?? null,
    manualTypeOverride: Boolean(tx.manualTypeOverride),
    manualAmountOverride: Boolean(tx.manualAmountOverride),
    manuallyEdited: manuallyEditedFlag(
      tx.createdAt,
      tx.updatedAt ?? tx.createdAt,
      Boolean(tx.manualTypeOverride) || Boolean(tx.manualAmountOverride),
    ),
    installmentCurrent: tx.installmentCurrent ?? null,
    installmentTotal: tx.installmentTotal ?? null,
    referenceMonth: tx.statementId ? statementMonthById.get(tx.statementId) ?? null : null,
    cleanFingerprint: tx.cleanFingerprint ?? null,
    createdAt: tx.createdAt,
    updatedAt: tx.updatedAt ?? tx.createdAt,
  };
}

function mapPrismaDuplicateCandidate(
  raw: any,
  aliasMap: Map<string, string>,
): DuplicateCandidate {
  const category = raw.category ?? null;
  const scope = effectiveTransactionScope({
    type: raw.type,
    scope: raw.scope ?? null,
    isReimbursable: raw.isReimbursable ?? false,
    categorySlug: category?.slug ?? null,
    category,
    paymentMethod: normalizePaymentMethod(raw.paymentMethod),
  });
  return {
    id: raw.id,
    type: raw.type,
    description: raw.description ?? "",
    amount: n(raw.amount),
    occurredAt: duplicateIso(raw.occurredAt),
    accountId: raw.accountId ?? null,
    accountAlias: raw.accountId ? aliasMap.get(raw.accountId) ?? null : null,
    categoryId: raw.categoryId ?? null,
    categoryName: category?.name ?? null,
    categorySlug: category?.slug ?? null,
    categoryIsDefault: category?.isDefault !== false,
    paymentMethod: normalizePaymentMethod(raw.paymentMethod),
    scope,
    isReimbursable: Boolean(raw.isReimbursable),
    reimbursementStatus: raw.reimbursementStatus ?? "NONE",
    source: raw.source ?? "MANUAL",
    statementId: raw.statementId ?? null,
    payslipId: raw.payslipId ?? null,
    transferGroupId: raw.transferGroupId ?? null,
    manualTypeOverride: Boolean(raw.manualTypeOverride),
    manualAmountOverride: Boolean(raw.manualAmountOverride),
    manuallyEdited: manuallyEditedFlag(
      raw.createdAt,
      raw.updatedAt ?? raw.createdAt,
      Boolean(raw.manualTypeOverride) || Boolean(raw.manualAmountOverride),
    ),
    installmentCurrent: raw.installmentCurrent ?? null,
    installmentTotal: raw.installmentTotal ?? null,
    referenceMonth: raw.statement?.referenceMonth ?? null,
    cleanFingerprint: raw.cleanFingerprint ?? null,
    createdAt: duplicateIso(raw.createdAt),
    updatedAt: duplicateIso(raw.updatedAt ?? raw.createdAt),
  };
}

async function loadDuplicateAliasMap(userId: string): Promise<Map<string, string>> {
  if (isDemoMode()) {
    const state = await getDemoState();
    return new Map(state.accounts.map((account) => [account.id, account.displayAlias ?? "Conta 01"]));
  }
  const rows = await db().account.findMany({
    where: { userId },
    select: { id: true, displayAlias: true },
  });
  return new Map(rows.map((row: any) => [row.id, row.displayAlias ?? "Conta 01"]));
}

function isMissingDuplicateDismissalTable(error: unknown) {
  const candidate = error as { code?: string; message?: string } | null;
  if (!candidate) return false;
  if (candidate.code === "P2021") return true;
  const message = String(candidate.message ?? "");
  return (
    message.includes("DuplicateDismissal") &&
    /does not exist|não existe|nao existe/i.test(message)
  );
}

export async function listDuplicateDismissals(userId: string): Promise<
  Array<{ txIdA: string; txIdB: string; reason: string | null; createdAt: string }>
> {
  if (isDemoMode()) {
    const state = await getDemoState();
    return (state.duplicateDismissals ?? [])
      .filter((item) => item.userId === userId)
      .map((item) => ({
        txIdA: item.txIdA,
        txIdB: item.txIdB,
        reason: item.reason,
        createdAt: item.createdAt,
      }));
  }
  try {
    // Antes de `prisma migrate deploy` a tabela pode não existir. `to_regclass`
    // evita erro/log ruidoso do Prisma em leituras (varredura/CLI dry-run).
    const tableRows = await db().$queryRaw<
      Array<{ tableName: string | null }>
    >`SELECT to_regclass('"DuplicateDismissal"')::text AS "tableName"`;
    const tableName = Array.isArray(tableRows) ? tableRows[0]?.tableName ?? null : null;
    if (!tableName) return [];
    const rows = await db().duplicateDismissal.findMany({
      where: { userId },
      select: { txIdA: true, txIdB: true, reason: true, createdAt: true },
    });
    return rows.map((row: any) => ({
      txIdA: row.txIdA,
      txIdB: row.txIdB,
      reason: row.reason ?? null,
      createdAt: duplicateIso(row.createdAt),
    }));
  } catch (error) {
    // Fail-safe de implantação: corrida entre checagem e criação da tabela.
    if (isMissingDuplicateDismissalTable(error)) return [];
    throw error;
  }
}

async function loadDismissedPairKeys(userId: string): Promise<Set<string>> {
  const rows = await listDuplicateDismissals(userId);
  return new Set(rows.map((row) => pairKey(row.txIdA, row.txIdB)));
}

function normalizeDismissalPairs(
  idsOrPairs: string[] | Array<{ a: string; b: string }>,
): Array<{ txIdA: string; txIdB: string }> {
  const pairs: Array<{ txIdA: string; txIdB: string }> = [];
  const seen = new Set<string>();
  const addPair = (a: string, b: string) => {
    if (!a || !b || a === b) return;
    const txIdA = a < b ? a : b;
    const txIdB = a < b ? b : a;
    const key = `${txIdA}::${txIdB}`;
    if (seen.has(key)) return;
    seen.add(key);
    pairs.push({ txIdA, txIdB });
  };
  if (idsOrPairs.length > 0 && typeof idsOrPairs[0] === "string") {
    const ids = Array.from(new Set(idsOrPairs as string[]));
    for (let i = 0; i < ids.length; i += 1) {
      for (let j = i + 1; j < ids.length; j += 1) addPair(ids[i]!, ids[j]!);
    }
  } else {
    for (const pair of idsOrPairs as Array<{ a: string; b: string }>) {
      addPair(pair.a, pair.b);
    }
  }
  return pairs;
}

export async function createDuplicateDismissals(
  userId: string,
  pairs: Array<{ a: string; b: string }>,
  reason?: string | null,
): Promise<number> {
  const normalized = normalizeDismissalPairs(pairs);
  if (normalized.length === 0) return 0;
  const safeReason =
    reason === "NOT_DUPLICATE" || reason === "USER_CONFIRMED" ? reason : "NOT_DUPLICATE";
  if (isDemoMode()) {
    const state = await getDemoState();
    if (!Array.isArray(state.duplicateDismissals)) state.duplicateDismissals = [];
    let created = 0;
    const now = new Date().toISOString();
    for (const pair of normalized) {
      const exists = state.duplicateDismissals.some(
        (item) =>
          item.userId === userId &&
          item.txIdA === pair.txIdA &&
          item.txIdB === pair.txIdB,
      );
      if (exists) continue;
      state.duplicateDismissals.push({
        id: `dup-${randomUUID()}`,
        userId,
        txIdA: pair.txIdA,
        txIdB: pair.txIdB,
        reason: safeReason,
        createdAt: now,
      });
      created += 1;
    }
    return created;
  }
  const data = normalized.map((pair) => ({
    userId,
    txIdA: pair.txIdA,
    txIdB: pair.txIdB,
    reason: safeReason,
  }));
  const result = await db().duplicateDismissal.createMany({ data, skipDuplicates: true });
  return result.count ?? 0;
}

export async function removeDuplicateDismissals(
  userId: string,
  transactionIds: string[],
): Promise<number> {
  const pairs = normalizeDismissalPairs(transactionIds);
  if (pairs.length === 0) return 0;
  if (isDemoMode()) {
    const state = await getDemoState();
    const before = (state.duplicateDismissals ?? []).length;
    state.duplicateDismissals = (state.duplicateDismissals ?? []).filter((item) => {
      if (item.userId !== userId) return true;
      return !pairs.some((pair) => pair.txIdA === item.txIdA && pair.txIdB === item.txIdB);
    });
    return before - (state.duplicateDismissals?.length ?? 0);
  }
  const result = await db().duplicateDismissal.deleteMany({
    where: {
      userId,
      OR: pairs.map((pair) => ({ txIdA: pair.txIdA, txIdB: pair.txIdB })),
    },
  });
  return result.count ?? 0;
}

function duplicateCandidateInputFromTransaction(
  tx: Partial<Transaction> & {
    id?: string;
    description?: string;
    amount?: number;
    occurredAt?: string | Date;
  },
): DuplicateCandidate {
  const amount = Number(tx.amount ?? 0);
  const occurredAt = duplicateIso(tx.occurredAt ?? new Date());
  return {
    id: tx.id ?? "__candidate__",
    type: (tx.type ?? "EXPENSE") as TransactionType,
    description: tx.description ?? "",
    amount,
    occurredAt,
    accountId: tx.accountId ?? null,
    accountAlias: null,
    categoryId: tx.categoryId ?? tx.category?.id ?? null,
    categoryName: tx.category?.name ?? null,
    categorySlug: tx.category?.slug ?? null,
    categoryIsDefault: tx.category?.isDefault !== false,
    paymentMethod: normalizePaymentMethod(tx.paymentMethod),
    scope: tx.scope ?? effectiveTransactionScope(tx),
    isReimbursable: Boolean(tx.isReimbursable),
    reimbursementStatus: tx.reimbursementStatus ?? "NONE",
    source: tx.source ?? "MANUAL",
    statementId: tx.statementId ?? null,
    payslipId: tx.payslipId ?? null,
    transferGroupId: tx.transferGroupId ?? null,
    manualTypeOverride: Boolean(tx.manualTypeOverride),
    manualAmountOverride: Boolean(tx.manualAmountOverride),
    manuallyEdited: Boolean(tx.manualTypeOverride) || Boolean(tx.manualAmountOverride),
    installmentCurrent: tx.installmentCurrent ?? null,
    installmentTotal: tx.installmentTotal ?? null,
    referenceMonth: null,
    cleanFingerprint: tx.cleanFingerprint ?? null,
    createdAt: tx.createdAt ?? occurredAt,
    updatedAt: tx.updatedAt ?? tx.createdAt ?? occurredAt,
  };
}

export function buildDuplicateCandidateFromInput(input: {
  id?: string;
  type?: TransactionType | string | null;
  description?: string;
  amount?: number;
  occurredAt?: string | Date | null;
  accountId?: string | null;
  categoryId?: string | null;
  paymentMethod?: PaymentMethod | string | null;
  scope?: TransactionScope | string | null;
  isReimbursable?: boolean | null;
  reimbursementStatus?: ReimbursementStatus | string | null;
  source?: ImportSource | string | null;
  statementId?: string | null;
  payslipId?: string | null;
  transferGroupId?: string | null;
  manualTypeOverride?: boolean | null;
  manualAmountOverride?: boolean | null;
  installmentCurrent?: number | null;
  installmentTotal?: number | null;
  createdAt?: string | Date | null;
  updatedAt?: string | Date | null;
  accountAlias?: string | null;
}): DuplicateCandidate {
  const occurredAt = duplicateIso(input.occurredAt ?? new Date());
  return {
    id: input.id ?? "__new_candidate__",
    type: (input.type ?? "EXPENSE") as TransactionType,
    description: input.description ?? "",
    amount: Number(input.amount ?? 0),
    occurredAt,
    accountId: input.accountId ?? null,
    accountAlias: input.accountAlias ?? null,
    categoryId: input.categoryId ?? null,
    paymentMethod: normalizePaymentMethod(input.paymentMethod),
    scope: input.scope ?? effectiveTransactionScope({ type: input.type ?? "EXPENSE", scope: input.scope ?? null, isReimbursable: Boolean(input.isReimbursable) }),
    isReimbursable: Boolean(input.isReimbursable),
    reimbursementStatus: input.reimbursementStatus ?? "NONE",
    source: input.source ?? "MANUAL",
    statementId: input.statementId ?? null,
    payslipId: input.payslipId ?? null,
    transferGroupId: input.transferGroupId ?? null,
    manualTypeOverride: Boolean(input.manualTypeOverride),
    manualAmountOverride: Boolean(input.manualAmountOverride),
    manuallyEdited: Boolean(input.manualTypeOverride) || Boolean(input.manualAmountOverride),
    installmentCurrent: input.installmentCurrent ?? null,
    installmentTotal: input.installmentTotal ?? null,
    referenceMonth: null,
    createdAt: input.createdAt ?? occurredAt,
    updatedAt: input.updatedAt ?? input.createdAt ?? occurredAt,
  };
}

export function mergeDuplicateCandidateWithPatch(
  existing: Transaction,
  patch: Partial<TransactionInput>,
): DuplicateCandidate {
  const base = duplicateCandidateInputFromTransaction(existing);
  return {
    ...base,
    type: (patch.type ?? existing.type) as TransactionType,
    description: patch.description ?? existing.description,
    amount: patch.amount !== undefined ? Number(patch.amount) : existing.amount,
    occurredAt:
      patch.occurredAt !== undefined ? duplicateIso(patch.occurredAt) : base.occurredAt,
    accountId:
      patch.accountId !== undefined ? patch.accountId ?? null : existing.accountId ?? null,
    paymentMethod:
      patch.paymentMethod !== undefined
        ? normalizePaymentMethod(patch.paymentMethod)
        : normalizePaymentMethod(existing.paymentMethod),
    scope:
      patch.scope ??
      (patch.type !== undefined
        ? effectiveTransactionScope({
            type: patch.type,
            scope: patch.scope ?? null,
            isReimbursable: patch.isReimbursable ?? existing.isReimbursable,
          })
        : existing.scope ?? effectiveTransactionScope(existing)),
    isReimbursable:
      patch.isReimbursable !== undefined ? Boolean(patch.isReimbursable) : existing.isReimbursable,
    reimbursementStatus:
      patch.reimbursementStatus ?? existing.reimbursementStatus ?? "NONE",
    statementId:
      patch.statementId !== undefined ? patch.statementId : existing.statementId ?? null,
    payslipId: patch.payslipId !== undefined ? patch.payslipId : existing.payslipId ?? null,
    installmentCurrent:
      patch.installmentCurrent !== undefined
        ? patch.installmentCurrent
        : existing.installmentCurrent ?? null,
    installmentTotal:
      patch.installmentTotal !== undefined
        ? patch.installmentTotal
        : existing.installmentTotal ?? null,
    manualTypeOverride:
      patch.type !== undefined && patch.type !== existing.type
        ? true
        : Boolean(existing.manualTypeOverride),
    manualAmountOverride:
      (existing.source ?? "MANUAL") === "MANUAL"
        ? false
        : patch.amount !== undefined &&
            Math.round(Number(patch.amount) * 100) !==
              Math.round(Number(existing.amount) * 100)
          ? true
          : patch.manualAmountOverride !== undefined
            ? Boolean(patch.manualAmountOverride)
            : Boolean(existing.manualAmountOverride),
    updatedAt: existing.updatedAt,
    createdAt: existing.createdAt,
  };
}

function mapDuplicateMatchDto(candidate: DuplicateCandidate): DuplicateMatchDto {
  const scope = effectiveTransactionScope({
    type: candidate.type,
    scope: candidate.scope ?? null,
    isReimbursable: candidate.isReimbursable ?? false,
  });
  return {
    id: candidate.id,
    occurredAt: duplicateIso(candidate.occurredAt),
    amount: n(candidate.amount),
    description: sanitizeDuplicateDescription(candidate.description),
    categoryId: candidate.categoryId ?? null,
    paymentMethod: normalizePaymentMethod(candidate.paymentMethod),
    scope,
    accountAlias: candidate.accountAlias ?? null,
    isReconciled: Boolean(candidate.statementId || candidate.payslipId || candidate.transferGroupId),
    reimbursementStatus: (candidate.reimbursementStatus as ReimbursementStatus) ?? "NONE",
    createdAt: duplicateIso(candidate.createdAt ?? candidate.occurredAt),
    confidence: "HIGH",
    institutionRule: "EXACT_SAME_ACCOUNT",
    reasons: [],
  };
}

export type DuplicateCheckResult = {
  confidence: DuplicateConfidence;
  matches: DuplicateMatchDto[];
  rawMatches: DuplicateCandidate[];
};

async function loadDuplicateCandidatesForDay(
  userId: string,
  civilDate: string,
  excludeId?: string | null,
): Promise<DuplicateCandidate[]> {
  const start = new Date(`${civilDate}T00:00:00.000Z`);
  const end = new Date(start.getTime() + 86_400_000);
  const aliasMap = await loadDuplicateAliasMap(userId);
  if (isDemoMode()) {
    const state = await getDemoState();
    if (!state.users.some((user) => user.id === userId)) return [];
    const statementMonthById = new Map(
      state.creditCardStatements.map((statement) => [statement.id, statement.referenceMonth]),
    );
    return state.transactions
      .filter((tx) => tx.id !== excludeId)
      .filter((tx) => {
        const when = new Date(tx.occurredAt).getTime();
        return Number.isFinite(when) && when >= start.getTime() && when < end.getTime();
      })
      .map((tx) => mapDemoDuplicateCandidate(tx, aliasMap, statementMonthById));
  }
  const rows = await db().transaction.findMany({
    where: {
      userId,
      ...(excludeId ? { id: { not: excludeId } } : {}),
      occurredAt: { gte: start, lt: end },
    },
    include: {
      category: { select: { name: true, slug: true, isDefault: true } },
      statement: { select: { referenceMonth: true } },
    },
  });
  return rows.map((row: any) => mapPrismaDuplicateCandidate(row, aliasMap));
}

/**
 * Checagem pré-lançamento (criação/edição): compara o candidato contra os
 * lançamentos do usuário na mesma data civil UTC. Nunca cruza contas diferentes
 * preenchidas (a menos que `includeCrossAccountIdentical` seja true em revisão).
 */
export async function findTransactionDuplicateMatches(
  userId: string,
  candidate: DuplicateCandidate,
  options?: { excludeId?: string | null; includeCrossAccountIdentical?: boolean },
): Promise<DuplicateCheckResult | null> {
  const civilDate = candidate.occurredAt ? duplicateIso(candidate.occurredAt).slice(0, 10) : "";
  if (!civilDate) return null;
  const existing = await loadDuplicateCandidatesForDay(userId, civilDate, options?.excludeId);
  if (existing.length === 0) return null;
  const dismissedPairKeys = await loadDismissedPairKeys(userId);
  const result = findDuplicateMatches(candidate, existing, {
    includeCrossAccountIdentical: options?.includeCrossAccountIdentical === true,
    dismissedPairKeys,
  });
  if (!result) return null;
  const matches: DuplicateMatchDto[] = result.matches.map((match) => ({
    ...mapDuplicateMatchDto({ ...match.candidate, accountAlias: match.candidate.accountAlias ?? null }),
    confidence: match.confidence,
    institutionRule: match.institutionRule,
    reasons: match.reasons,
  }));
  return {
    confidence: result.confidence,
    matches,
    rawMatches: result.matches.map((match) => match.candidate),
  };
}

function duplicateItemToDto(item: DuplicateGroupItem): DuplicateTransactionDto {
  const c = item.candidate;
  const scope = effectiveTransactionScope({
    type: c.type,
    scope: c.scope ?? null,
    isReimbursable: c.isReimbursable ?? false,
  });
  return {
    id: c.id,
    type: c.type as TransactionType,
    occurredAt: duplicateIso(c.occurredAt),
    occurredDate: item.occurredDate,
    amount: item.amount,
    description: sanitizeDuplicateDescription(c.description),
    categoryId: c.categoryId ?? null,
    categoryName: c.categoryName ?? null,
    categorySlug: c.categorySlug ?? null,
    categoryIsDefault: c.categoryIsDefault !== false,
    paymentMethod: normalizePaymentMethod(c.paymentMethod),
    scope,
    isReimbursable: Boolean(c.isReimbursable),
    accountAlias: c.accountAlias ?? null,
    source: (c.source as ImportSource) ?? "MANUAL",
    isReconciled: item.isReconciled,
    linkKinds: item.linkKinds,
    reimbursementStatus: (c.reimbursementStatus as ReimbursementStatus) ?? "NONE",
    manualTypeOverride: Boolean(c.manualTypeOverride),
    manualAmountOverride: Boolean(c.manualAmountOverride),
    installmentCurrent: c.installmentCurrent ?? null,
    installmentTotal: c.installmentTotal ?? null,
    createdAt: duplicateIso(c.createdAt ?? c.occurredAt),
    updatedAt: duplicateIso(c.updatedAt ?? c.createdAt ?? c.occurredAt),
    isRecommendedKeep: item.isRecommendedKeep,
    isReceivedProfessional: item.isReceivedProfessional,
  };
}

function duplicateGroupToDto(group: DuplicateGroup): DuplicateGroupDto {
  return {
    key: group.key,
    type: group.type as TransactionType,
    occurredDate: group.occurredDate,
    amount: group.amount,
    amountCents: group.amountCents,
    confidence: group.confidence,
    institutionRule: group.institutionRule,
    reasons: group.reasons,
    dismissed: group.dismissed,
    recommendedKeepId: group.recommendedKeepId,
    recommendedKeepReason: group.recommendedKeepReason,
    items: group.items.map(duplicateItemToDto),
    deleteCandidateIds: group.deleteCandidateIds,
    potentialDuplicateCountCents: group.potentialDuplicateCountCents,
    potentialDuplicateCents: group.potentialDuplicateCents,
    isCrossAccount: group.isCrossAccount,
  };
}

function filterGroupsByMinConfidence(
  groups: DuplicateGroup[],
  minConfidence?: DuplicateConfidence,
): DuplicateGroup[] {
  if (!minConfidence) return groups;
  const quality: Record<DuplicateConfidence, number> = {
    HIGH: 3,
    MEDIUM: 2,
    LOW_SANITIZED_COLLISION: 1,
  };
  const minimum = quality[minConfidence] ?? 1;
  return groups.filter((group) => quality[group.confidence] >= minimum);
}

/**
 * Varredura completa dos lançamentos do usuário (ou filtrada por competência/
 * conta). Inclui grupos entre contas diferentes apenas quando os dados são
 * idênticos (possível reimportação em conta duplicada), sempre como MEDIUM e
 * sem auto-exclusão.
 */
export async function scanDuplicateGroups(
  userId: string,
  options?: {
    includeDismissed?: boolean;
    month?: string;
    accountId?: string;
    minConfidence?: DuplicateConfidence;
  },
): Promise<DuplicateScanResult> {
  const aliasMap = await loadDuplicateAliasMap(userId);
  const dismissals = await listDuplicateDismissals(userId);
  const dismissedPairKeys = new Set(
    dismissals.map((item) => pairKey(item.txIdA, item.txIdB)),
  );
  let candidates: DuplicateCandidate[] = [];

  if (isDemoMode()) {
    const state = await getDemoState();
    const emptySummary: DuplicateSummary = {
      totalGroups: 0,
      highCount: 0,
      mediumCount: 0,
      sanitizedCollisionCount: 0,
      potentialDoubleCountCents: 0,
    };
    if (!state.users.some((user) => user.id === userId)) {
      return { groups: [], summary: emptySummary, scannedCount: 0 };
    }
    const statementMonthById = new Map(
      state.creditCardStatements.map((statement) => [statement.id, statement.referenceMonth]),
    );
    candidates = state.transactions
      .filter((tx) => {
        if (options?.accountId) {
          if (tx.accountId && tx.accountId !== options.accountId) return false;
        }
        if (options?.month) {
          if (!tx.occurredAt.startsWith(options.month)) return false;
        }
        return true;
      })
      .map((tx) => mapDemoDuplicateCandidate(tx, aliasMap, statementMonthById));
  } else {
    const where: any = { userId };
    if (options?.accountId) {
      where.OR = [{ accountId: options.accountId }, { accountId: null }];
    }
    if (options?.month) {
      const [year, monthNumber] = options.month.split("-").map(Number);
      const start = new Date(Date.UTC(year!, monthNumber! - 1, 1));
      const end = new Date(Date.UTC(year!, monthNumber!, 1));
      where.occurredAt = { gte: start, lt: end };
    }
    const rows = await db().transaction.findMany({
      where,
      include: {
        category: { select: { name: true, slug: true, isDefault: true } },
        statement: { select: { referenceMonth: true } },
      },
    });
    candidates = rows.map((row: any) => mapPrismaDuplicateCandidate(row, aliasMap));
  }

  const includeDismissed = options?.includeDismissed === true;
  const detected = detectDuplicateGroups(candidates, {
    includeCrossAccountIdentical: true,
    dismissedPairKeys,
    includeDismissed,
  });
  const filtered = filterGroupsByMinConfidence(detected, options?.minConfidence);
  const summary = summarizeDuplicateGroups(filtered);
  return {
    groups: filtered.map(duplicateGroupToDto),
    summary,
    scannedCount: candidates.length,
  };
}

/**
 * Resolve uma decisão explícita de duplicidade (exclusão com preservação de ao
 * menos 1 registro, dispensa ou revisão de par dispensado). Tudo é validado
 * antes de mutar; a exclusão roda em transação com locks `FOR UPDATE`.
 */
export async function resolveDuplicateAction(
  userId: string,
  input: DuplicateResolveInput,
): Promise<DuplicateResolveResult> {
  if (input.action === "DISMISS_GROUP" || input.action === "UNDISMISS_GROUP") {
    const uniqueIds = Array.from(new Set(input.transactionIds));
    if (uniqueIds.length < 2) return { ok: false, code: "GROUP_INVALID" };
    if (isDemoMode()) {
      const state = await getDemoState();
      if (!state.users.some((user) => user.id === userId)) {
        return { ok: false, code: "NOT_FOUND" };
      }
      const found = state.transactions.filter((tx) => uniqueIds.includes(tx.id));
      if (found.length !== uniqueIds.length) return { ok: false, code: "NOT_FOUND" };
    } else {
      const count = await db().transaction.count({
        where: { userId, id: { in: uniqueIds } },
      });
      if (count !== uniqueIds.length) return { ok: false, code: "NOT_FOUND" };
    }
    if (input.action === "DISMISS_GROUP") {
      const pairs = normalizeDismissalPairs(uniqueIds).map((pair) => ({
        a: pair.txIdA,
        b: pair.txIdB,
      }));
      const dismissedCount = await createDuplicateDismissals(
        userId,
        pairs,
        input.reason ?? "NOT_DUPLICATE",
      );
      return {
        ok: true,
        action: "DISMISS_GROUP",
        dismissedCount,
        transactionIds: uniqueIds,
      };
    }
    const dismissedCount = await removeDuplicateDismissals(userId, uniqueIds);
    return {
      ok: true,
      action: "UNDISMISS_GROUP",
      dismissedCount,
      transactionIds: uniqueIds,
    };
  }

  const deleteIds = Array.from(new Set(input.deleteItems.map((item) => item.id)));
  if (
    !input.keepId ||
    deleteIds.length === 0 ||
    deleteIds.length !== input.deleteItems.length ||
    deleteIds.includes(input.keepId)
  ) {
    return { ok: false, code: "GROUP_INVALID" };
  }
  const deleteSet = new Set(deleteIds);
  if (isDemoMode()) {
    const state = await getDemoState();
    if (!state.users.some((user) => user.id === userId)) {
      return { ok: false, code: "NOT_FOUND" };
    }
    const keep = state.transactions.find((tx) => tx.id === input.keepId);
    if (!keep) return { ok: false, code: "NOT_FOUND" };
    const deleteRows: Transaction[] = [];
    const conflictingIds: string[] = [];
    const expectedUpdatedAt: Record<string, string> = {};
    for (const item of input.deleteItems) {
      const tx = state.transactions.find((row) => row.id === item.id);
      if (!tx) return { ok: false, code: "NOT_FOUND" };
      const currentUpdated = tx.updatedAt ?? tx.createdAt;
      if (!sameVersionTimestamp(item.expectedUpdatedAt, currentUpdated)) {
        conflictingIds.push(tx.id);
        expectedUpdatedAt[tx.id] = currentUpdated;
      }
      deleteRows.push(tx);
    }
    if (conflictingIds.length > 0) {
      return {
        ok: false,
        code: "DUPLICATE_CONFLICT",
        conflictingIds,
        expectedUpdatedAt,
      };
    }
    const receivedRows = deleteRows.filter((tx) => isReceivedProfessionalTransaction(tx));
    if (receivedRows.length > 0 && input.confirmReversePocket !== true) {
      return {
        ok: false,
        code: "CONFIRM_REVERSE_POCKET_REQUIRED",
        pocketImpact: {
          count: receivedRows.length,
          totalAmount: roundDiffMoney(
            receivedRows.reduce((acc, tx) => acc + Math.abs(tx.amount), 0),
          ),
        },
      };
    }
    const linkedRows = deleteRows.filter(
      (tx) => Boolean(tx.statementId || tx.payslipId || tx.transferGroupId),
    );
    if (linkedRows.length > 0 && input.confirmUnlink !== true) {
      const kinds = new Set<DuplicateLinkKind>();
      for (const tx of linkedRows) {
        if (tx.statementId) kinds.add("statement");
        if (tx.payslipId) kinds.add("payslip");
        if (tx.transferGroupId) kinds.add("transfer");
      }
      return {
        ok: false,
        code: "CONFIRM_UNLINK_REQUIRED",
        unlinkImpact: { count: linkedRows.length, kinds: Array.from(kinds) },
      };
    }

    let reversedPocketAmount = 0;
    for (const tx of receivedRows) {
      reversedPocketAmount = roundDiffMoney(reversedPocketAmount + Math.abs(tx.amount));
      demoAdjustRefundPocket(state, userId, -Math.abs(tx.amount));
    }
    const unlinkedOppositeIds: string[] = [];
    if (input.confirmUnlink === true) {
      for (const tx of deleteRows) {
        if (!tx.transferGroupId) continue;
        const groupId = tx.transferGroupId;
        const oppositeType = oppositeTypeAfterUnlink(tx.type);
        for (const opposite of state.transactions) {
          if (opposite.id === tx.id || deleteSet.has(opposite.id)) continue;
          if (opposite.transferGroupId !== groupId) continue;
          opposite.type = oppositeType;
          opposite.scope = "PERSONAL";
          opposite.isReimbursable = false;
          opposite.reimbursementStatus = "NONE";
          opposite.transferGroupId = null;
          if (oppositeType !== "TRANSFER") {
            const category =
              state.categories.find((item) => item.id === opposite.categoryId) ?? null;
            if (!category || !isCategoryKindCompatible(oppositeType, category.kind)) {
              const fallback = findFallbackCategory(state.categories, oppositeType);
              opposite.categoryId = fallback?.id ?? null;
              opposite.category = fallback ? { ...fallback } : null;
            }
          }
          if (isAutomatedReconciliationNote(opposite.notes)) opposite.notes = null;
          opposite.updatedAt = nextUpdatedAt(opposite.updatedAt);
          if (!unlinkedOppositeIds.includes(opposite.id)) unlinkedOppositeIds.push(opposite.id);
        }
      }
    }
    const deletedIds: string[] = [];
    state.transactions = state.transactions.filter((tx) => {
      if (!deleteSet.has(tx.id)) return true;
      deletedIds.push(tx.id);
      return false;
    });
    if (Array.isArray(state.duplicateDismissals)) {
      state.duplicateDismissals = state.duplicateDismissals.filter(
        (item) => !deleteSet.has(item.txIdA) && !deleteSet.has(item.txIdB),
      );
    }
    if (!state.transactions.some((tx) => tx.id === input.keepId)) {
      // Salvaguarda: jamais permitir grupo sem registro remanescente.
      return { ok: false, code: "GROUP_INVALID" };
    }
    let reconciledCrossAccountPairs = 0;
    let reconciledPayslipTransactions = 0;
    try {
      reconciledCrossAccountPairs = await reconcileCrossAccountTransfers(userId);
    } catch (error) {
      logFailure("warn", "duplicates.cross_account_reconcile_failed", error);
    }
    try {
      reconciledPayslipTransactions = await reconcilePayslipBankTransactions(userId);
    } catch (error) {
      logFailure("warn", "duplicates.payslip_reconcile_failed", error);
    }
    await rebuildSnapshotsAfterReconcile(userId);
    return {
      ok: true,
      action: "KEEP_AND_DELETE_OTHERS",
      keepId: input.keepId,
      deletedIds,
      deletedCount: deletedIds.length,
      reversedPocketAmount,
      pocketBalance: state.refundPockets.get(userId) ?? 0,
      unlinkedOppositeIds,
      reconciledCrossAccountPairs,
      reconciledPayslipTransactions,
      snapshotsRebuilt: true,
    };
  }

  const client = db();
  type KeepDeleteCoreOutcome =
    | Extract<DuplicateResolveResult, { ok: false }>
    | {
        ok: true;
        keepId: string;
        deletedIds: string[];
        deletedCount: number;
        reversedPocketAmount: number;
        pocketBalance: number | null;
        unlinkedOppositeIds: string[];
      };
  let outcome: KeepDeleteCoreOutcome;
  try {
    outcome = await client.$transaction(async (tx: any) => {
      const allIds = Array.from(new Set([input.keepId, ...deleteIds]));
      await tx.$queryRaw`SELECT "id" FROM "Transaction" WHERE "userId" = ${userId} AND "id" IN (${Prisma.join(allIds)}) ORDER BY "id" FOR UPDATE`;
      const rows = await tx.transaction.findMany({
        where: { userId, id: { in: allIds } },
        include: { category: true },
      });
      const byId = new Map<string, any>(rows.map((row: any) => [row.id, row]));
      if (!byId.has(input.keepId) || byId.size !== allIds.length) {
        return { ok: false as const, code: "NOT_FOUND" as const };
      }
      const conflictingIds: string[] = [];
      const expectedUpdatedAt: Record<string, string> = {};
      const deleteRows: Transaction[] = [];
      for (const item of input.deleteItems) {
        const row = byId.get(item.id);
        if (!row) return { ok: false as const, code: "NOT_FOUND" as const };
        const currentUpdated = duplicateIso(row.updatedAt ?? row.createdAt);
        if (!sameVersionTimestamp(item.expectedUpdatedAt, currentUpdated)) {
          conflictingIds.push(item.id);
          expectedUpdatedAt[item.id] = currentUpdated;
        }
        deleteRows.push(mapTransaction(row));
      }
      if (conflictingIds.length > 0) {
        return {
          ok: false as const,
          code: "DUPLICATE_CONFLICT" as const,
          conflictingIds,
          expectedUpdatedAt,
        };
      }
      const receivedRows = deleteRows.filter((row) => isReceivedProfessionalTransaction(row));
      if (receivedRows.length > 0 && input.confirmReversePocket !== true) {
        return {
          ok: false as const,
          code: "CONFIRM_REVERSE_POCKET_REQUIRED" as const,
          pocketImpact: {
            count: receivedRows.length,
            totalAmount: roundDiffMoney(
              receivedRows.reduce((acc, row) => acc + Math.abs(row.amount), 0),
            ),
          },
        };
      }
      const linkedRows = deleteRows.filter((row) =>
        Boolean(row.statementId || row.payslipId || row.transferGroupId),
      );
      if (linkedRows.length > 0 && input.confirmUnlink !== true) {
        const kinds = new Set<DuplicateLinkKind>();
        for (const row of linkedRows) {
          if (row.statementId) kinds.add("statement");
          if (row.payslipId) kinds.add("payslip");
          if (row.transferGroupId) kinds.add("transfer");
        }
        return {
          ok: false as const,
          code: "CONFIRM_UNLINK_REQUIRED" as const,
          unlinkImpact: { count: linkedRows.length, kinds: Array.from(kinds) },
        };
      }

      const unlinkedOppositeIds: string[] = [];
      const fallbackCategories: Array<{ id: string; slug: string; kind: string }> = [];
      const ensureFallbackCategories = async () => {
        if (fallbackCategories.length > 0) return;
        const found = await tx.category.findMany({
          where: { userId, slug: { in: ["outras-receitas", "outros"] } },
        });
        fallbackCategories.push(...found);
      };
      if (input.confirmUnlink === true) {
        for (const deleted of deleteRows) {
          if (!deleted.transferGroupId) continue;
          const groupId = deleted.transferGroupId;
          await tx.$queryRaw`SELECT "id" FROM "Transaction" WHERE "userId" = ${userId} AND "transferGroupId" = ${groupId} ORDER BY "id" FOR UPDATE`;
          const opposites = await tx.transaction.findMany({
            where: { userId, transferGroupId: groupId, id: { notIn: deleteIds } },
            include: { category: true },
          });
          if (opposites.length > 0) await ensureFallbackCategories();
          const oppositeType = oppositeTypeAfterUnlink(deleted.type);
          for (const row of opposites) {
            const opposite = mapTransaction(row);
            const oppositeData: any = {
              type: oppositeType as any,
              scope: "PERSONAL" as any,
              isReimbursable: false,
              reimbursementStatus: "NONE" as any,
              transferGroupId: null,
              updatedAt: new Date(nextUpdatedAt(opposite.updatedAt)),
            };
            if (oppositeType !== "TRANSFER") {
              const category = opposite.category ?? null;
              if (!category || !isCategoryKindCompatible(oppositeType, category.kind)) {
                const fallback = findFallbackCategory(fallbackCategories, oppositeType);
                oppositeData.categoryId = fallback?.id ?? null;
              }
            }
            if (isAutomatedReconciliationNote(opposite.notes)) {
              oppositeData.notesEncrypted = null;
            }
            await tx.transaction.updateMany({
              where: { id: row.id, userId, transferGroupId: groupId },
              data: oppositeData,
            });
            if (!unlinkedOppositeIds.includes(row.id)) unlinkedOppositeIds.push(row.id);
          }
        }
      }

      for (const deleted of deleteRows) {
        const result = await tx.transaction.deleteMany({
          where: { id: deleted.id, userId },
        });
        if (result.count !== 1) throw new Error("DUPLICATE_CONFLICT_RACE");
      }
      await tx.duplicateDismissal?.deleteMany({
        where: {
          userId,
          OR: [{ txIdA: { in: deleteIds } }, { txIdB: { in: deleteIds } }],
        },
      });

      let reversedPocketAmount = 0;
      let pocketBalance: number | null = null;
      for (const deleted of receivedRows) {
        await tx.refundPocket.upsert({
          where: { userId },
          create: { userId, balance: 0 },
          update: { updatedAt: new Date() },
        });
        await tx.$queryRaw`SELECT "id" FROM "RefundPocket" WHERE "userId" = ${userId} FOR UPDATE`;
        pocketBalance = await adjustRefundPocketInTx(tx, userId, -Math.abs(deleted.amount));
        reversedPocketAmount = roundDiffMoney(
          reversedPocketAmount + Math.abs(deleted.amount),
        );
      }
      if (receivedRows.length === 0) {
        const pocket = await tx.refundPocket.findUnique({ where: { userId } });
        pocketBalance = pocket ? n(pocket.balance) : 0;
      }
      const remaining = await tx.transaction.count({
        where: { userId, id: input.keepId },
      });
      if (remaining < 1) throw new Error("GROUP_INVALID_KEEP_MISSING");

      return {
        ok: true as const,
        keepId: input.keepId,
        deletedIds: deleteIds,
        deletedCount: deleteIds.length,
        reversedPocketAmount,
        pocketBalance,
        unlinkedOppositeIds,
      };
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    if (message === "DUPLICATE_CONFLICT_RACE") {
      return { ok: false, code: "DUPLICATE_CONFLICT" };
    }
    if (message === "GROUP_INVALID_KEEP_MISSING") {
      return { ok: false, code: "GROUP_INVALID" };
    }
    throw error;
  }

  if (!outcome.ok) return outcome;

  let reconciledCrossAccountPairs = 0;
  let reconciledPayslipTransactions = 0;
  try {
    reconciledCrossAccountPairs = await reconcileCrossAccountTransfers(userId);
  } catch (error) {
    logFailure("warn", "duplicates.cross_account_reconcile_failed", error);
  }
  try {
    reconciledPayslipTransactions = await reconcilePayslipBankTransactions(userId);
  } catch (error) {
    logFailure("warn", "duplicates.payslip_reconcile_failed", error);
  }
  await rebuildSnapshotsAfterReconcile(userId);

  return {
    ok: true,
    action: "KEEP_AND_DELETE_OTHERS",
    keepId: outcome.keepId,
    deletedIds: outcome.deletedIds,
    deletedCount: outcome.deletedCount,
    reversedPocketAmount: outcome.reversedPocketAmount,
    pocketBalance: outcome.pocketBalance,
    unlinkedOppositeIds: outcome.unlinkedOppositeIds,
    reconciledCrossAccountPairs,
    reconciledPayslipTransactions,
    snapshotsRebuilt: true,
  };
}

export async function findActiveAccountForUser(
  userId: string,
  accountId: string,
): Promise<{ id: string; displayAlias: string } | null> {
  if (isDemoMode()) {
    const state = await getDemoState();
    const account = state.accounts.find(
      (item) => item.id === accountId && item.isActive !== false,
    );
    return account ? { id: account.id, displayAlias: account.displayAlias ?? "Conta 01" } : null;
  }
  const row = await db().account.findFirst({
    where: { id: accountId, userId, isActive: true },
    select: { id: true, displayAlias: true },
  });
  return row ? { id: row.id, displayAlias: row.displayAlias ?? "Conta 01" } : null;
}

export {
  confidenceSeverity as duplicateConfidenceSeverity,
  detectIntraBatchDuplicates,
  duplicateCandidateFromRowId,
  isIntraBatchDuplicateForRow,
  moneyToCents as duplicateMoneyToCents,
  type DuplicateCandidate,
};
