/**
 * Dataset e helpers puros do drill-down do Dashboard (client + server).
 *
 * - Fonte única em centavos: cards, demonstrativo e Drawers leem o mesmo
 *   `DashboardDrilldownDataset` (somas inteiras em centavos, zero divergência).
 * - Regras de negócio preservadas:
 *   - Saldo consolidado = Σ saldos das contas ativas (filtradas/competência).
 *   - Saldos positivos = Σ saldos > 0 (não abate cheque especial de outras).
 *   - Cheque especial usado = Σ |saldo negativo| (nunca compensado por positivo).
 *   - Limite disponível = Σ max(0, limite + min(0, saldo)) por conta.
 *   - Entradas = Σ lançamentos INCOME do período; Saídas = Σ EXPENSE.
 *   - A receber (reembolsos) = EXPENSE + escopo PROFESSIONAL + status PENDING.
 *   - Custo líquido real = Saídas − A receber.
 *   - TRANSFER/REFUND são neutros: nunca entram nas somas de Entradas/Saídas,
 *     mas são listados com badge de conciliação e motivo explícito.
 * - LGPD/Zero-Leak: nunca expõe nome de banco, COMPE, ISPB, fingerprint,
 *   notas, referências de holerite/fatura ou descrições não sanitizadas.
 */
import { z } from "zod";
import {
  fromCents,
  toCents,
  type AccountsConsolidatedReport,
} from "@/lib/accounts/consolidated";
import { buildSafeCsv } from "@/lib/finance/export-safe";
import { normalizePaymentMethod } from "@/lib/finance/payment-method";
import { effectiveTransactionScope } from "@/lib/finance/scope";
import {
  reconciliationBadge,
  type TransactionTypeLinkKind,
} from "@/lib/reconciliation-display";
import { sanitizeDescription } from "@/lib/sanitizer";
import type {
  Category,
  DashboardPeriodComparison,
  PaymentMethod,
  ReimbursementStatus,
  Transaction,
  TransactionScope,
  TransactionType,
} from "@/lib/types";

/* -------------------------------------------------------------------------- */
/* Chaves, schema Zod estrito e navegação                                     */
/* -------------------------------------------------------------------------- */

export const DASHBOARD_DRILLDOWN_KEYS = [
  "saldo-consolidado",
  "saldos-positivos",
  "cheque-especial",
  "entradas",
  "saidas",
  "limite-total",
  "limite-disponivel",
  "resultado-periodo",
] as const;

export type DashboardDrilldownKey = (typeof DASHBOARD_DRILLDOWN_KEYS)[number];

export const dashboardDrilldownKeySchema = z.enum(DASHBOARD_DRILLDOWN_KEYS);

/** Schema estrito para validar `?detalhe=` (query string ou corpo fechado). */
export const dashboardDrilldownQuerySchema = z
  .object({ detalhe: dashboardDrilldownKeySchema.optional() })
  .strict();

/** Interpreta `?detalhe=`; valores desconhecidos são ignorados (`null`). */
export function parseDashboardDrilldownKey(value: unknown): DashboardDrilldownKey | null {
  const raw = Array.isArray(value) ? value[0] : value;
  if (typeof raw !== "string" || !raw) return null;
  const parsed = dashboardDrilldownKeySchema.safeParse(raw);
  return parsed.success ? parsed.data : null;
}

/** Valida a query estrita e devolve a chave (ou `null` se inválida). */
export function parseDashboardDrilldownQuery(
  input: Record<string, unknown> | URLSearchParams,
): DashboardDrilldownKey | null {
  const raw: Record<string, unknown> = {};
  if (input instanceof URLSearchParams) {
    for (const [key, value] of input.entries()) raw[key] = value;
  } else {
    Object.assign(raw, input);
  }
  const parsed = dashboardDrilldownQuerySchema.safeParse(raw);
  return parsed.success ? (parsed.data.detalhe ?? null) : null;
}

export function adjacentDashboardDrilldownKey(
  current: DashboardDrilldownKey,
  direction: -1 | 1,
): DashboardDrilldownKey | null {
  const index = DASHBOARD_DRILLDOWN_KEYS.indexOf(current);
  if (index < 0) return null;
  const next = DASHBOARD_DRILLDOWN_KEYS[index + direction];
  return next ?? null;
}

export function dashboardDrilldownIndex(key: DashboardDrilldownKey): number {
  return DASHBOARD_DRILLDOWN_KEYS.indexOf(key) + 1;
}

/* -------------------------------------------------------------------------- */
/* Tipos do dataset                                                           */
/* -------------------------------------------------------------------------- */

export type DrilldownAccountRow = {
  id: string;
  displayAlias: string;
  sortOrder: number;
  balanceCents: number;
  balance: number;
  overdraftLimitCents: number | null;
  overdraftLimit: number | null;
  hasOverdraftLimit: boolean;
  usedOverdraftCents: number;
  usedOverdraft: number;
  availableOverdraftCents: number;
  availableOverdraft: number;
  lastStatementDate: string | null;
  lastBalanceVerified: boolean | null;
  checksumVerified: boolean;
  withoutHistoryUntilPeriod: boolean;
  classification: "LIQUIDITY" | "DEBT";
  usesOverdraft: boolean;
  positiveSharePercent: number;
  debtSharePercent: number;
  limitSharePercent: number;
  availableSharePercent: number;
  overdraftUsagePercent: number | null;
};

export type DrilldownNeutralReason = "transfer" | "refund";

export type DrilldownTransactionRow = {
  id: string;
  type: TransactionType;
  /** Descrição já sanitizada (PII removida, limite de 120 caracteres). */
  description: string;
  amountCents: number;
  amount: number;
  occurredAt: string;
  /** Conta ativa resolvida (transações legadas sem conta vão para a primária). */
  accountId: string | null;
  accountAlias: string | null;
  categoryId: string | null;
  categoryName: string | null;
  categorySlug: string | null;
  categoryIsDefault: boolean;
  categoryColor: string | null;
  scope: TransactionScope;
  reimbursementStatus: ReimbursementStatus;
  isReimbursable: boolean;
  paymentMethod: PaymentMethod | null;
  reconciliationKind: TransactionTypeLinkKind | null;
  neutralReason: DrilldownNeutralReason | null;
  manualTypeOverride: boolean;
  manualAmountOverride: boolean;
  /** `true` quando é ponta de transferência entre contas próprias (`transferGroupId`). */
  crossAccountTransfer: boolean;
};

export type DashboardDrilldownTotals = {
  accountCount: number;
  totalBalanceCents: number;
  totalPositiveCents: number;
  totalOverdraftUsedCents: number;
  totalOverdraftLimitCents: number;
  totalOverdraftAvailableCents: number;
  totalIncomeCents: number;
  totalExpensesCents: number;
  receivableCents: number;
  netExpensesCents: number;
  resultCents: number;
  incomeCount: number;
  expenseCount: number;
  neutralCount: number;
};

export type DashboardDrilldownDataset = {
  periodLabel: string;
  isRetroactive: boolean;
  report: AccountsConsolidatedReport;
  accounts: DrilldownAccountRow[];
  totals: DashboardDrilldownTotals;
  incomeRows: DrilldownTransactionRow[];
  expenseRows: DrilldownTransactionRow[];
  neutralRows: DrilldownTransactionRow[];
};

export type BuildDashboardDrilldownInput = {
  /** Demonstrativo consolidado já efetivo (inclui saldos históricos quando retroativo). */
  report: AccountsConsolidatedReport;
  /** Lançamentos do período/filtro ativo (inclui INCOME/EXPENSE/TRANSFER/REFUND). */
  transactions: Transaction[];
  /** Fallback de categorias quando a transação não traz `category` embutida. */
  categories?: Category[];
  periodLabel?: string;
  isRetroactive?: boolean;
};

/* -------------------------------------------------------------------------- */
/* Helpers puros                                                              */
/* -------------------------------------------------------------------------- */

const HEX_COLOR = /^#(?:[0-9a-fA-F]{3}|[0-9a-fA-F]{6}|[0-9a-fA-F]{8})$/;
const round2 = (value: number) => fromCents(toCents(value));

function safeColor(value: string | null | undefined): string | null {
  if (typeof value !== "string") return null;
  const trimmed = value.trim();
  return HEX_COLOR.test(trimmed) ? trimmed : null;
}

function sanitizedDescription(value: string | null | undefined): string {
  const result = sanitizeDescription(String(value ?? ""));
  return result.text.slice(0, 120);
}

export function sumRowAmountsCents(rows: Array<{ amountCents: number }>): number {
  return rows.reduce((acc, row) => acc + Math.round(row.amountCents), 0);
}

export function buildDrilldownAccountRows(report: AccountsConsolidatedReport): DrilldownAccountRow[] {
  const limitTotalCents = report.accounts.reduce(
    (acc, account) => acc + Math.max(0, toCents(account.overdraftLimit)),
    0,
  );
  const availableTotalCents = report.accounts.reduce(
    (acc, account) => acc + toCents(account.availableOverdraft),
    0,
  );
  const positiveTotalCents = toCents(report.consolidated.totalPositiveBalances);
  const usedTotalCents = toCents(report.consolidated.totalOverdraftUsed);

  return report.accounts.map((account) => {
    const balanceCents = toCents(account.balance);
    const limitCents = account.overdraftLimit == null ? null : toCents(account.overdraftLimit);
    const hasOverdraftLimit = limitCents !== null && limitCents > 0;
    const usedCents = Math.max(0, toCents(account.usedOverdraft));
    const availableCents = toCents(account.availableOverdraft);
    const usesOverdraft = balanceCents < 0;
    return {
      id: account.id,
      displayAlias: account.displayAlias,
      sortOrder: account.sortOrder,
      balanceCents,
      balance: fromCents(balanceCents),
      overdraftLimitCents: limitCents,
      overdraftLimit: limitCents === null ? null : fromCents(limitCents),
      hasOverdraftLimit,
      usedOverdraftCents: usedCents,
      usedOverdraft: fromCents(usedCents),
      availableOverdraftCents: availableCents,
      availableOverdraft: fromCents(availableCents),
      lastStatementDate: account.lastStatementDate ?? null,
      lastBalanceVerified: account.lastBalanceVerified ?? null,
      checksumVerified: account.checksumVerified === true,
      withoutHistoryUntilPeriod: account.withoutHistoryUntilPeriod === true,
      classification: balanceCents < 0 ? "DEBT" : "LIQUIDITY",
      usesOverdraft,
      positiveSharePercent:
        balanceCents > 0 && positiveTotalCents > 0
          ? round2((balanceCents / positiveTotalCents) * 100)
          : 0,
      debtSharePercent:
        balanceCents < 0 && usedTotalCents > 0
          ? round2((Math.abs(balanceCents) / usedTotalCents) * 100)
          : 0,
      limitSharePercent:
        hasOverdraftLimit && limitTotalCents > 0
          ? round2((limitCents / limitTotalCents) * 100)
          : 0,
      availableSharePercent:
        availableCents > 0 && availableTotalCents > 0
          ? round2((availableCents / availableTotalCents) * 100)
          : 0,
      overdraftUsagePercent:
        hasOverdraftLimit && limitCents > 0 ? round2((usedCents / limitCents) * 100) : null,
    };
  });
}

type TransactionBuildContext = {
  aliasById: Map<string, string>;
  primary: { id: string; displayAlias: string } | null;
  categoryById: Map<string, Category>;
};

function buildTransactionRow(
  transaction: Transaction,
  context: TransactionBuildContext,
): DrilldownTransactionRow {
  const category =
    transaction.category ??
    (transaction.categoryId ? context.categoryById.get(transaction.categoryId) ?? null : null);
  const categorySlug = category?.slug ?? null;
  const scope = effectiveTransactionScope({
    type: transaction.type,
    scope: transaction.scope,
    isReimbursable: transaction.isReimbursable,
    categorySlug,
    category,
    paymentMethod: transaction.paymentMethod,
  });

  let accountId: string | null = null;
  let accountAlias: string | null = null;
  if (transaction.accountId) {
    const alias = context.aliasById.get(transaction.accountId);
    if (alias !== undefined) {
      accountId = transaction.accountId;
      accountAlias = alias;
    }
  } else if (context.primary) {
    // Transações legadas/manuais sem conta são atribuídas à conta primária.
    accountId = context.primary.id;
    accountAlias = context.primary.displayAlias;
  }

  const badge = reconciliationBadge({
    type: transaction.type,
    description: transaction.description ?? "",
    payslipId: transaction.payslipId ?? null,
    statementId: transaction.statementId ?? null,
    paymentMethod: transaction.paymentMethod ?? null,
    transferGroupId: transaction.transferGroupId ?? null,
    notes: transaction.notes ?? null,
  });

  const amountCents = toCents(transaction.amount);
  const neutralReason: DrilldownNeutralReason | null =
    transaction.type === "TRANSFER" ? "transfer" : transaction.type === "REFUND" ? "refund" : null;

  return {
    id: transaction.id,
    type: transaction.type,
    description: sanitizedDescription(transaction.description),
    amountCents,
    amount: fromCents(amountCents),
    occurredAt: transaction.occurredAt,
    accountId,
    accountAlias,
    categoryId: category?.id ?? transaction.categoryId ?? null,
    categoryName: category?.name ?? null,
    categorySlug,
    categoryIsDefault: category?.isDefault !== false,
    categoryColor: safeColor(category?.color),
    scope,
    reimbursementStatus: transaction.reimbursementStatus ?? "NONE",
    isReimbursable: Boolean(transaction.isReimbursable),
    paymentMethod: normalizePaymentMethod(transaction.paymentMethod),
    reconciliationKind: badge?.kind ?? null,
    neutralReason,
    manualTypeOverride: transaction.manualTypeOverride === true,
    manualAmountOverride: transaction.manualAmountOverride === true,
    crossAccountTransfer: transaction.type === "TRANSFER" && Boolean(transaction.transferGroupId),
  };
}

/** Monta o dataset único do drill-down (cards + Drawers) a partir do período ativo. */
export function buildDashboardDrilldown(
  input: BuildDashboardDrilldownInput,
): DashboardDrilldownDataset {
  const accounts = buildDrilldownAccountRows(input.report);
  const aliasById = new Map(input.report.accounts.map((account) => [account.id, account.displayAlias]));
  const primaryAccount = input.report.accounts[0];
  const primary = primaryAccount
    ? { id: primaryAccount.id, displayAlias: primaryAccount.displayAlias }
    : null;
  const categoryById = new Map((input.categories ?? []).map((category) => [category.id, category]));
  const context: TransactionBuildContext = { aliasById, primary, categoryById };

  const rows = input.transactions
    .filter(
      (transaction) =>
        transaction.type === "INCOME" ||
        transaction.type === "EXPENSE" ||
        transaction.type === "TRANSFER" ||
        transaction.type === "REFUND",
    )
    .map((transaction) => buildTransactionRow(transaction, context))
    .sort((a, b) => b.occurredAt.localeCompare(a.occurredAt) || a.id.localeCompare(b.id));

  const incomeRows = rows.filter((row) => row.type === "INCOME");
  const expenseRows = rows.filter((row) => row.type === "EXPENSE");
  const neutralRows = rows.filter((row) => row.neutralReason !== null);

  const totalIncomeCents = sumRowAmountsCents(incomeRows);
  const totalExpensesCents = sumRowAmountsCents(expenseRows);
  const receivableCents = sumRowAmountsCents(
    expenseRows.filter(
      (row) => row.scope === "PROFESSIONAL" && row.reimbursementStatus === "PENDING",
    ),
  );

  const consolidated = input.report.consolidated;
  const totals: DashboardDrilldownTotals = {
    accountCount: consolidated.accountCount,
    totalBalanceCents: toCents(consolidated.totalBalance),
    totalPositiveCents: toCents(consolidated.totalPositiveBalances),
    totalOverdraftUsedCents: toCents(consolidated.totalOverdraftUsed),
    totalOverdraftLimitCents: toCents(consolidated.totalOverdraftLimit),
    totalOverdraftAvailableCents: toCents(consolidated.totalOverdraftAvailable),
    totalIncomeCents,
    totalExpensesCents,
    receivableCents,
    netExpensesCents: totalExpensesCents - receivableCents,
    resultCents: totalIncomeCents - totalExpensesCents,
    incomeCount: incomeRows.length,
    expenseCount: expenseRows.length,
    neutralCount: neutralRows.length,
  };

  return {
    periodLabel: input.periodLabel ?? "",
    isRetroactive: input.isRetroactive === true,
    report: input.report,
    accounts,
    totals,
    incomeRows,
    expenseRows,
    neutralRows,
  };
}

/* -------------------------------------------------------------------------- */
/* Agrupamentos e comparativo MoM (somente histórico real)                    */
/* -------------------------------------------------------------------------- */

export type DrilldownAccountSubtotal = {
  accountId: string | null;
  accountAlias: string | null;
  totalCents: number;
  count: number;
  sharePercent: number;
};

export function subtotalRowsByAccount(
  rows: DrilldownTransactionRow[],
): DrilldownAccountSubtotal[] {
  const grandTotal = sumRowAmountsCents(rows);
  const buckets = new Map<string, DrilldownAccountSubtotal>();
  for (const row of rows) {
    const key = row.accountId ?? "__unassigned__";
    const current = buckets.get(key) ?? {
      accountId: row.accountId,
      accountAlias: row.accountAlias,
      totalCents: 0,
      count: 0,
      sharePercent: 0,
    };
    current.totalCents += Math.round(row.amountCents);
    current.count += 1;
    buckets.set(key, current);
  }
  return Array.from(buckets.values())
    .map((bucket) => ({
      ...bucket,
      sharePercent:
        grandTotal > 0 ? round2((bucket.totalCents / grandTotal) * 100) : 0,
    }))
    .sort(
      (a, b) =>
        b.totalCents - a.totalCents ||
        (a.accountAlias ?? "").localeCompare(b.accountAlias ?? ""),
    );
}

export type DrilldownResultComparison = {
  previousMonth: string;
  previousCents: number;
  absoluteCents: number;
  percent: number | null;
};

/**
 * Comparativo do Resultado do Período vs. mês anterior — retorna `null`
 * quando não existe histórico real (`hasPreviousData === false`).
 */
export function buildResultComparison(
  comparison: DashboardPeriodComparison | null | undefined,
): DrilldownResultComparison | null {
  if (!comparison || !comparison.hasPreviousData) return null;
  const previousIncomeCents = toCents(comparison.income.previous);
  const previousExpensesCents = toCents(comparison.expenses.previous);
  const previousCents = previousIncomeCents - previousExpensesCents;
  const absoluteCents = toCents(comparison.income.absolute) - toCents(comparison.expenses.absolute);
  const percent =
    previousCents === 0 ? null : Number((absoluteCents / Math.abs(previousCents)).toFixed(4));
  return {
    previousMonth: comparison.previousMonth,
    previousCents,
    absoluteCents,
    percent,
  };
}

/* -------------------------------------------------------------------------- */
/* Exportação CSV segura (CWE-1236) por indicador                             */
/* -------------------------------------------------------------------------- */

/** Nome de arquivo estático (sem dados do usuário/banco). */
export function dashboardDrilldownCsvFilename(
  key: DashboardDrilldownKey,
  locale: "pt-BR" | "en-US" = "pt-BR",
): string {
  return locale === "en-US" ? `dashboard-drilldown-${key}.csv` : `detalhamento-${key}.csv`;
}

function checksumLabel(verified: boolean, locale: "pt-BR" | "en-US"): string {
  if (locale === "en-US") return verified ? "Verified" : "Check";
  return verified ? "Verificado" : "Verificar";
}

function cutoffLabel(date: string | null, locale: "pt-BR" | "en-US"): string {
  if (date) return date.slice(0, 10);
  return locale === "en-US" ? "No statement" : "Sem extrato";
}

/**
 * Gera o CSV do Drawer ativo via `buildSafeCsv` (sanitização anti-fórmula em
 * todas as células textuais, BOM UTF-8, delimitador `;`).
 *
 * - Nunca inclui nome/sigla/COMPE/ISPB de banco, fingerprint ou PII.
 * - Colunas monetárias são números em reais (2 casas derivadas de centavos).
 */
export function buildDashboardDrilldownCsv(
  dataset: DashboardDrilldownDataset,
  key: DashboardDrilldownKey,
  options?: { locale?: "pt-BR" | "en-US" },
): string {
  const locale = options?.locale ?? "pt-BR";
  const en = locale === "en-US";
  const totals = dataset.totals;

  if (key === "saldo-consolidado") {
    const rows: unknown[][] = [
      en
        ? ["Account", "Statement cutoff", "Checksum", "Balance", "Classification", "Share %"]
        : ["Conta", "Data de corte", "Checksum", "Saldo", "Classificação", "% de participação"],
    ];
    for (const account of dataset.accounts) {
      rows.push([
        account.displayAlias,
        cutoffLabel(account.lastStatementDate, locale),
        checksumLabel(account.checksumVerified, locale),
        account.balance,
        account.classification === "LIQUIDITY"
          ? en
            ? "LIQUIDITY"
            : "LIQUIDEZ"
          : en
            ? "DEBT"
            : "DÍVIDA",
        account.balance >= 0 ? account.positiveSharePercent : account.debtSharePercent,
      ]);
    }
    rows.push([
      en ? "CONSOLIDATED TOTAL" : "TOTAL CONSOLIDADO",
      "",
      "",
      fromCents(totals.totalBalanceCents),
      "",
      "",
    ]);
    rows.push([]);
    rows.push([
      en ? "Positive balances" : "Total de saldos positivos",
      fromCents(totals.totalPositiveCents),
    ]);
    rows.push([
      en ? "Overdraft used" : "Uso total de cheque especial",
      fromCents(totals.totalOverdraftUsedCents),
    ]);
    return buildSafeCsv(rows);
  }

  if (key === "saldos-positivos") {
    const rows: unknown[][] = [
      en
        ? ["Account", "Statement cutoff", "Checksum", "Positive balance", "% of positive balances"]
        : ["Conta", "Data de corte", "Checksum", "Saldo positivo", "% dos saldos positivos"],
    ];
    for (const account of dataset.accounts.filter((item) => item.balanceCents > 0)) {
      rows.push([
        account.displayAlias,
        cutoffLabel(account.lastStatementDate, locale),
        checksumLabel(account.checksumVerified, locale),
        account.balance,
        account.positiveSharePercent,
      ]);
    }
    rows.push([
      en ? "TOTAL POSITIVE BALANCES" : "TOTAL DE SALDOS POSITIVOS",
      "",
      "",
      fromCents(totals.totalPositiveCents),
      "",
    ]);
    const excluded = dataset.accounts.filter((item) => item.balanceCents <= 0);
    if (excluded.length > 0) {
      rows.push([]);
      rows.push([
        en ? "Excluded accounts (zero or negative balance)" : "Contas excluídas (saldo zerado ou negativo)",
        en ? "Balance" : "Saldo",
        en ? "Reason" : "Motivo",
      ]);
      for (const account of excluded) {
        rows.push([
          account.displayAlias,
          account.balance,
          account.balanceCents === 0
            ? en
              ? "Zero balance"
              : "Saldo zerado"
            : en
              ? "Negative balance"
              : "Saldo negativo",
        ]);
      }
    }
    return buildSafeCsv(rows);
  }

  if (key === "cheque-especial") {
    const rows: unknown[][] = [
      en
        ? [
            "Account",
            "Statement cutoff",
            "Checksum",
            "Overdraft limit",
            "Overdraft used",
            "Available limit",
            "Usage %",
          ]
        : [
            "Conta",
            "Data de corte",
            "Checksum",
            "Limite contratado",
            "Cheque especial utilizado",
            "Limite disponível",
            "% de uso",
          ],
    ];
    for (const account of dataset.accounts.filter((item) => item.usesOverdraft)) {
      rows.push([
        account.displayAlias,
        cutoffLabel(account.lastStatementDate, locale),
        checksumLabel(account.checksumVerified, locale),
        account.overdraftLimit,
        account.usedOverdraft,
        account.availableOverdraft,
        account.overdraftUsagePercent,
      ]);
    }
    rows.push([
      en ? "TOTAL OVERDRAFT USED" : "TOTAL DE CHEQUE ESPECIAL USADO",
      "",
      "",
      fromCents(totals.totalOverdraftLimitCents),
      fromCents(totals.totalOverdraftUsedCents),
      fromCents(totals.totalOverdraftAvailableCents),
      "",
    ]);
    return buildSafeCsv(rows);
  }

  if (key === "entradas" || key === "saidas") {
    const isIncome = key === "entradas";
    const sourceRows = isIncome ? dataset.incomeRows : dataset.expenseRows;
    const expenseStatus = (row: DrilldownTransactionRow) => {
      if (row.scope === "PERSONAL") return en ? "Personal" : "Própria";
      switch (row.reimbursementStatus) {
        case "PENDING":
          return en ? "Receivable" : "A receber";
        case "RECEIVED":
          return en ? "Reimbursed" : "Reembolsada";
        case "REJECTED":
          return en ? "Rejected" : "Rejeitada";
        default:
          return en ? "Work" : "Profissional";
      }
    };
    const headers = en
      ? isIncome
        ? ["Date", "Description", "Account", "Category", "Payment method", "Scope", "Value"]
        : [
            "Date",
            "Description",
            "Account",
            "Category",
            "Payment method",
            "Scope",
            "Status",
            "Value",
          ]
      : isIncome
        ? ["Data", "Descrição", "Conta", "Categoria", "Forma de pagamento", "Escopo", "Valor"]
        : [
            "Data",
            "Descrição",
            "Conta",
            "Categoria",
            "Forma de pagamento",
            "Escopo",
            "Status",
            "Valor",
          ];
    const rows: unknown[][] = [headers];
    for (const row of sourceRows) {
      const base = [
        row.occurredAt.slice(0, 10),
        row.description,
        row.accountAlias ?? (en ? "Other account" : "Outra conta"),
        row.categoryName ?? (en ? "No category" : "Sem categoria"),
        row.paymentMethod ?? "",
        row.scope === "PROFESSIONAL" ? (en ? "Work" : "Profissional") : en ? "Personal" : "Pessoal",
      ];
      if (isIncome) rows.push([...base, row.amount]);
      else rows.push([...base, expenseStatus(row), row.amount]);
    }
    const totalLabel = isIncome
      ? en
        ? "TOTAL INCOME"
        : "TOTAL DE ENTRADAS"
      : en
        ? "TOTAL EXPENSES"
        : "TOTAL DE SAÍDAS";
    const trailingBlanks = isIncome ? 5 : 6;
    rows.push([
      totalLabel,
      ...Array.from({ length: trailingBlanks }, () => ""),
      fromCents(isIncome ? totals.totalIncomeCents : totals.totalExpensesCents),
    ]);
    if (!isIncome) {
      rows.push([
        en ? "Receivable (reimbursements)" : "A receber (reembolsos)",
        ...Array.from({ length: trailingBlanks }, () => ""),
        fromCents(totals.receivableCents),
      ]);
      rows.push([
        en ? "Net real cost" : "Custo líquido real",
        ...Array.from({ length: trailingBlanks }, () => ""),
        fromCents(totals.netExpensesCents),
      ]);
    }
    if (dataset.neutralRows.length > 0) {
      rows.push([]);
      rows.push([
        en
          ? "Neutral transactions excluded from total (TRANSFER/REFUND)"
          : "Lançamentos neutros excluídos do total (TRANSFER/REFUND)",
      ]);
      for (const row of dataset.neutralRows) {
        rows.push([
          row.occurredAt.slice(0, 10),
          row.description,
          row.accountAlias ?? (en ? "Other account" : "Outra conta"),
          row.type,
          row.amount,
        ]);
      }
    }
    return buildSafeCsv(rows);
  }

  if (key === "limite-total" || key === "limite-disponivel") {
    const rows: unknown[][] = [
      en
        ? [
            "Account",
            "Statement cutoff",
            "Checksum",
            "Overdraft limit",
            "Overdraft used",
            "Available limit",
          ]
        : ["Conta", "Data de corte", "Checksum", "Limite contratado", "Cheque usado", "Limite disponível"],
    ];
    for (const account of dataset.accounts.filter((item) => item.hasOverdraftLimit)) {
      rows.push([
        account.displayAlias,
        cutoffLabel(account.lastStatementDate, locale),
        checksumLabel(account.checksumVerified, locale),
        account.overdraftLimit,
        account.usedOverdraft,
        account.availableOverdraft,
      ]);
    }
    rows.push([
      key === "limite-total"
        ? en
          ? "TOTAL OVERDRAFT LIMIT"
          : "LIMITE TOTAL DE CHEQUE ESPECIAL"
        : en
          ? "TOTAL AVAILABLE LIMIT"
          : "LIMITE DISPONÍVEL TOTAL",
      "",
      "",
      fromCents(totals.totalOverdraftLimitCents),
      fromCents(totals.totalOverdraftUsedCents),
      fromCents(totals.totalOverdraftAvailableCents),
    ]);
    return buildSafeCsv(rows);
  }

  // resultado-periodo
  const rows: unknown[][] = [
    en ? ["Indicator", "Value"] : ["Indicador", "Valor"],
    [en ? "Total income" : "Total de entradas", fromCents(totals.totalIncomeCents)],
    [en ? "Total expenses" : "Total de saídas", fromCents(totals.totalExpensesCents)],
    [en ? "Receivable (reimbursements)" : "A receber (reembolsos)", fromCents(totals.receivableCents)],
    [en ? "Net real cost" : "Custo líquido real", fromCents(totals.netExpensesCents)],
    [en ? "Period result (income - expenses)" : "Resultado do período (entradas − saídas)", fromCents(totals.resultCents)],
  ];
  return buildSafeCsv(rows);
}
