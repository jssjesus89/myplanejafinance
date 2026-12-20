/**
 * Consolidação pura de contas bancárias anonimizadas (client + server).
 *
 * Regras invioláveis:
 * - Saldo Consolidado = Σ balance das contas ativas.
 * - Total de Saldos Positivos = Σ balance onde balance > 0.
 * - Uso Total de Cheque Especial = Σ |balance| onde balance < 0 (NUNCA abate
 *   saldo positivo de outra conta).
 * - Limite Total de Cheque Especial = Σ overdraftLimit (onde > 0).
 * - Limite Disponível Total = Σ max(0, overdraftLimit + min(0, balance))
 *   calculado individualmente por conta (saldo positivo de conta sem limite não
 *   compensa o saldo devedor de outra).
 * - Nenhum campo de instituição/banco/COMPE/ISPB/fingerprint nos DTOs.
 */
import { buildSafeCsv } from "@/lib/finance/export-safe";
import { accumulatedBalanceUntil } from "@/lib/finance/history";
import type { Account, Transaction } from "@/lib/types";

const round2 = (value: number) => Number(value.toFixed(2));
const finite = (value: unknown) => {
  const parsed = Number(value ?? 0);
  return Number.isFinite(parsed) ? parsed : 0;
};

export type PublicAccountDto = {
  id: string;
  displayAlias: string;
  sortOrder: number;
  isActive: boolean;
  balance: number;
  overdraftLimit: number | null;
  usedOverdraft: number;
  availableOverdraft: number;
  openingBalance: number | null;
  lastStatementDate: string | null;
  lastBalanceVerified: boolean | null;
};

export type AccountsConsolidatedSummary = {
  accountCount: number;
  totalBalance: number;
  totalPositiveBalances: number;
  totalOverdraftUsed: number;
  totalOverdraftLimit: number;
  totalOverdraftAvailable: number;
  hasCutoffDivergence: boolean;
  cutoffGapDays: number | null;
  oldestCutoffDate: string | null;
  newestCutoffDate: string | null;
};

export type AccountConsolidatedRow = PublicAccountDto & {
  checksumVerified: boolean;
  liquiditySharePercent: number;
  debtSharePercent: number;
  /** Em competência retroativa: conta sem movimentação/extrato até a data de corte. */
  withoutHistoryUntilPeriod: boolean;
};

export type AccountsConsolidatedReport = {
  accounts: AccountConsolidatedRow[];
  consolidated: AccountsConsolidatedSummary;
};

export function accountUsedOverdraft(balance: number) {
  return round2(Math.max(0, -finite(balance)));
}

/** Limite disponível individual: nunca usa saldo positivo de outra conta. */
export function accountAvailableOverdraft(account: {
  balance: number;
  overdraftLimit?: number | null;
}) {
  const limit = Math.max(0, finite(account.overdraftLimit));
  const negativeBalance = Math.min(0, finite(account.balance));
  return round2(Math.max(0, limit + negativeBalance));
}

export function isAccountActive(account: Pick<Account, "isActive">) {
  return account.isActive !== false;
}

export function toPublicAccountDto(account: Account): PublicAccountDto {
  const balance = round2(finite(account.balance));
  return {
    id: account.id,
    displayAlias: account.displayAlias ?? "Conta 01",
    sortOrder: finite(account.sortOrder) || 1,
    isActive: account.isActive !== false,
    balance,
    overdraftLimit: account.overdraftLimit == null ? null : round2(finite(account.overdraftLimit)),
    usedOverdraft: accountUsedOverdraft(balance),
    availableOverdraft: accountAvailableOverdraft({
      balance,
      overdraftLimit: account.overdraftLimit,
    }),
    openingBalance: account.openingBalance == null ? null : round2(finite(account.openingBalance)),
    lastStatementDate: account.lastStatementDate ?? null,
    lastBalanceVerified:
      typeof account.lastBalanceVerified === "boolean" ? account.lastBalanceVerified : null,
  };
}

export function activeAccountsSorted(accounts: Account[]) {
  return accounts
    .filter(isAccountActive)
    .slice()
    .sort(
      (a, b) =>
        (finite(a.sortOrder) || 1) - (finite(b.sortOrder) || 1) || a.id.localeCompare(b.id),
    );
}

function cutoffInfo(activeAccounts: PublicAccountDto[]) {
  if (activeAccounts.length === 0) {
    return {
      hasCutoffDivergence: false,
      cutoffGapDays: null,
      oldestCutoffDate: null,
      newestCutoffDate: null,
    } as const;
  }
  const dates = activeAccounts
    .map((account) => (account.lastStatementDate ? account.lastStatementDate.slice(0, 10) : null))
    .filter((date): date is string => Boolean(date && /^\d{4}-\d{2}-\d{2}$/.test(date)));
  if (dates.length === 0) {
    return {
      hasCutoffDivergence: false,
      cutoffGapDays: null,
      oldestCutoffDate: null,
      newestCutoffDate: null,
    } as const;
  }
  const sorted = dates.slice().sort();
  const oldest = sorted[0];
  const newest = sorted[sorted.length - 1];
  const oldestMs = Date.parse(`${oldest}T00:00:00Z`);
  const newestMs = Date.parse(`${newest}T00:00:00Z`);
  const cutoffGapDays = Math.round(Math.abs(newestMs - oldestMs) / 86_400_000);
  const distinctDates = new Set(dates);
  const distinctMonths = new Set(dates.map((date) => date.slice(0, 7)));
  const hasMissingCutoff = activeAccounts.some((account) => !account.lastStatementDate);
  const hasCutoffDivergence =
    activeAccounts.length > 1 &&
    (hasMissingCutoff ||
      distinctDates.size > 1 ||
      distinctMonths.size > 1 ||
      cutoffGapDays > 3);
  return {
    hasCutoffDivergence,
    cutoffGapDays: distinctDates.size > 1 ? cutoffGapDays : 0,
    oldestCutoffDate: oldest,
    newestCutoffDate: newest,
  };
}

/** Resumo consolidado das contas ativas (ignora contas arquivadas). */
export function summarizeConsolidatedAccounts(accounts: Account[]): AccountsConsolidatedSummary {
  const dtos = activeAccountsSorted(accounts).map(toPublicAccountDto);
  const totalBalance = round2(dtos.reduce((acc, account) => acc + account.balance, 0));
  const totalPositiveBalances = round2(
    dtos.filter((account) => account.balance > 0).reduce((acc, account) => acc + account.balance, 0),
  );
  const totalOverdraftUsed = round2(
    dtos.reduce((acc, account) => acc + account.usedOverdraft, 0),
  );
  const totalOverdraftLimit = round2(
    dtos.reduce((acc, account) => acc + Math.max(0, finite(account.overdraftLimit)), 0),
  );
  const totalOverdraftAvailable = round2(
    dtos.reduce((acc, account) => acc + account.availableOverdraft, 0),
  );
  return {
    accountCount: dtos.length,
    totalBalance,
    totalPositiveBalances,
    totalOverdraftUsed,
    totalOverdraftLimit,
    totalOverdraftAvailable,
    ...cutoffInfo(dtos),
  };
}

export type ConsolidatedReportOptions = {
  /** Filtro opcional por conta específica (`null`/ausente = todas as contas ativas). */
  selectedAccountId?: string | null;
  /**
   * Competência retroativa: recalcula o saldo histórico individual de cada
   * conta até `periodEnd` usando `accumulatedBalanceUntil` com as transações
   * vinculadas à conta (`accountId`).
   */
  historical?: {
    transactions: Transaction[];
    periodEnd: string;
    now?: Date;
  } | null;
};

function effectiveAccountBalance(
  account: Account,
  historical: ConsolidatedReportOptions["historical"],
  isPrimaryAccount: boolean,
): { balance: number; withoutHistoryUntilPeriod: boolean } {
  if (!historical) {
    return { balance: round2(finite(account.balance)), withoutHistoryUntilPeriod: false };
  }
  const endMs = new Date(`${historical.periodEnd}T23:59:59.999`).getTime();
  // Transações legadas/manuais sem accountId são atribuídas à conta primária
  // (mantém compatibilidade com o histórico de conta única).
  const accountTransactions = historical.transactions.filter(
    (transaction) =>
      transaction.accountId === account.id || (!transaction.accountId && isPrimaryAccount),
  );
  const hasMovementUntilPeriod = accountTransactions.some((transaction) => {
    const when = new Date(transaction.occurredAt).getTime();
    return Number.isFinite(when) && when <= endMs;
  });
  const historicalBalance = accumulatedBalanceUntil({
    transactions: accountTransactions,
    currentBalance: finite(account.balance),
    periodEnd: historical.periodEnd,
    now: historical.now,
  });
  return {
    balance: round2(historicalBalance),
    withoutHistoryUntilPeriod: !hasMovementUntilPeriod,
  };
}

/**
 * Monta o demonstrativo consolidado por conta (anonimizado). As contas são
 * filtradas para ativas; quando `selectedAccountId` é informado, considera
 * apenas aquela conta (se ativa), e o total do rodapé reflete o filtro.
 */
export function buildAccountsConsolidatedReport(
  accounts: Account[],
  options?: ConsolidatedReportOptions,
): AccountsConsolidatedReport {
  const selectedId = options?.selectedAccountId ?? null;
  const allActive = activeAccountsSorted(accounts);
  const primaryAccountId = allActive[0]?.id ?? null;
  const active = allActive.filter((account) => !selectedId || account.id === selectedId);

  const effectiveBalances = new Map<string, { balance: number; withoutHistoryUntilPeriod: boolean }>();
  for (const account of active) {
    effectiveBalances.set(
      account.id,
      effectiveAccountBalance(account, options?.historical ?? null, account.id === primaryAccountId),
    );
  }

  // DTOs com saldo efetivo do período (histórico quando retroativo).
  const periodAccounts: Account[] = active.map((account) => ({
    ...account,
    balance: effectiveBalances.get(account.id)!.balance,
  }));
  const summary = summarizeConsolidatedAccounts(periodAccounts);

  const totalPositive = summary.totalPositiveBalances;
  const totalUsed = summary.totalOverdraftUsed;

  const rows: AccountConsolidatedRow[] = periodAccounts.map((account) => {
    const dto = toPublicAccountDto(account);
    return {
      ...dto,
      checksumVerified: dto.lastBalanceVerified === true,
      liquiditySharePercent:
        dto.balance > 0 && totalPositive > 0
          ? round2((dto.balance / totalPositive) * 100)
          : 0,
      debtSharePercent:
        dto.balance < 0 && totalUsed > 0
          ? round2((Math.abs(dto.balance) / totalUsed) * 100)
          : 0,
      withoutHistoryUntilPeriod:
        effectiveBalances.get(account.id)?.withoutHistoryUntilPeriod ?? false,
    };
  });

  return { accounts: rows, consolidated: summary };
}

/** Exportação CSV segura do demonstrativo (sem nomes de bancos; CWE-1236). */
export function buildConsolidatedAccountsCsv(
  report: AccountsConsolidatedReport,
  options?: { locale?: "pt-BR" | "en-US" },
): string {
  const locale = options?.locale ?? "pt-BR";
  const headers =
    locale === "en-US"
      ? [
          "Account",
          "Statement cutoff",
          "Checksum",
          "Current balance",
          "Overdraft used",
          "Available limit",
          "Liquidity / account debt %",
        ]
      : [
          "Conta",
          "Data de corte",
          "Checksum",
          "Saldo atual",
          "Cheque especial usado",
          "Limite disponível",
          "% da liquidez / dívida de conta",
        ];
  const rows: unknown[][] = [headers];
  for (const account of report.accounts) {
    rows.push([
      account.displayAlias,
      account.lastStatementDate ? account.lastStatementDate.slice(0, 10) : "",
      account.checksumVerified
        ? locale === "en-US"
          ? "Verified"
          : "Verificado"
        : locale === "en-US"
          ? "Check"
          : "Verificar",
      account.balance,
      account.usedOverdraft,
      account.availableOverdraft,
      account.balance >= 0 ? account.liquiditySharePercent : account.debtSharePercent,
    ]);
  }
  rows.push([
    locale === "en-US" ? "CONSOLIDATED TOTAL" : "TOTAL CONSOLIDADO",
    "",
    "",
    report.consolidated.totalBalance,
    report.consolidated.totalOverdraftUsed,
    report.consolidated.totalOverdraftAvailable,
    "",
  ]);
  return buildSafeCsv(rows);
}
