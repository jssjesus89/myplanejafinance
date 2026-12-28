/**
 * DTOs estritos de visualização (Server → Client) com minimização de dados.
 *
 * - Toda a projeção é explícita: apenas números, enums, datas, slugs, cores e
 *   rótulos sanitizados. Nunca userId, e-mail, CPF/CNPJ, conta, agência,
 *   contractRef bruto, descrições cruas, nomes de terceiros ou AuditLog cru.
 * - Os schemas Zod `.strict()` impedem over-serialization / campos extras.
 * - O Modo Índice (Base 100) é aplicado no servidor: nenhum valor absoluto em
 *   reais precisa trafegar na resposta.
 */
import { z } from "zod";
import { categoryDisplayName } from "@/lib/i18n";
import type { Locale } from "@/lib/i18n/config";
import { getLaborLawForRubric, type LaborLawKey } from "@/lib/finance/labor-law";
import { summarizePayslipItems } from "@/lib/finance/payslip";
import { effectiveTransactionScope } from "@/lib/finance/scope";
import { classifyDebts, debtLevelsFor } from "@/lib/finance/debt-classifier";
import { isCardPaymentDescription } from "@/lib/import/reconcile";
import { isAdvanceDescription } from "@/lib/finance/payslip";
import {
  buildInstallmentCliff,
  splitScopeTotals,
  type InstallmentSource,
} from "@/lib/finance/scenario-engine";
import {
  indexValue,
  normalizeZero,
  ratioPercent,
  round2,
  roundTo,
  safeSum,
  scaleMoney,
  sharePercent,
  toFiniteNumber,
} from "@/lib/finance/normalize-index";
import { sanitizeDescription } from "@/lib/sanitizer";
import { importMetadataSchema } from "@/lib/validators";
import type {
  Account,
  Category,
  DashboardMetrics,
  DashboardMonthHistory,
  Debt,
  DebtKind,
  Indicators,
  MonthlySnapshot,
  Payslip,
  RecurringExpense,
  Transaction,
} from "@/lib/types";

/* -------------------------------------------------------------------------- */
/* Enums e helpers de sanitização                                             */
/* -------------------------------------------------------------------------- */

export const CHART_IDS = [
  "leakVortex",
  "installmentCliff",
  "corporateFloat",
  "debtTerrain",
  "cashflowHeartbeat",
  "scopeMorph",
  "payslipWaterfall",
  "wealthCompass",
  "scenarioSandbox",
  "reconciliationPulse",
] as const;
export const chartIdSchema = z.enum(CHART_IDS);
export type ChartId = z.infer<typeof chartIdSchema>;
/** Identificador de auditoria para exportação do demonstrativo consolidado. */
export const ACCOUNTS_CONSOLIDATED_EXPORT_ID = "accountsConsolidated" as const;
/** Identificadores de auditoria dos widgets do Estúdio BI (CSV/PNG/PRINT). */
export const BI_EXPORT_REPORT_IDS = [
  "biKpi",
  "biWaterfall",
  "biPivot",
  "biDecomposition",
  "biSmallMultiples",
  "biWhatIf",
  "biLandscape3D",
  "biDebtSurface3D",
  "biAccountFlow3D",
] as const;
export type BiExportReportId = (typeof BI_EXPORT_REPORT_IDS)[number];
export const exportReportIdSchema = z.enum([
  ...CHART_IDS,
  ACCOUNTS_CONSOLIDATED_EXPORT_ID,
  ...BI_EXPORT_REPORT_IDS,
]);
export type ExportReportId = z.infer<typeof exportReportIdSchema>;

export const insightsModeSchema = z.enum(["nominal", "index"]);
export type InsightsMode = z.infer<typeof insightsModeSchema>;

export const scopeViewSchema = z.enum(["all", "personal", "professional"]);
export type ScopeView = z.infer<typeof scopeViewSchema>;

const finiteNumber = z.number().refine((value) => Number.isFinite(value), {
  message: "Número inválido.",
});
const nonNegative = finiteNumber.refine((value) => value >= 0, { message: "Valor negativo." });
const nonNegativeInt = z.number().int().min(0);
const percentValue = finiteNumber.refine((value) => value >= 0 && value <= 100, {
  message: "Percentual fora de 0–100.",
});
const monthKeySchema = z.string().regex(/^\d{4}-\d{2}$/);
const isoDateSchema = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);
const isoDateTimeSchema = z.string().regex(/^\d{4}-\d{2}-\d{2}T/);
const idSchema = z.string().min(1).max(48);
const labelSchema = z.string().min(1).max(80);
const colorSchema = z.string().max(24);

export const LABOR_LAW_KEYS = [
  "INSS",
  "IRRF",
  "ADVANCE",
  "CONSIGNADO",
  "HEALTH",
  "FOOD",
  "INSALUBRITY",
  "VACATION",
  "PLR",
  "BASE_SALARY",
  "FGTS",
  "OTHER",
] as const satisfies readonly LaborLawKey[];

const lawKeySchema = z.enum(LABOR_LAW_KEYS);

const debtKindSchema = z.enum([
  "OVERDRAFT",
  "VEHICLE",
  "PAYROLL_LOAN",
  "CREDIT_CARD",
  "REAL_ESTATE",
  "OTHER",
]);

const debtLevelSchema = z.union([z.literal(1), z.literal(2), z.literal(3), z.literal(4)]);
const debtLevelKeySchema = z.enum(["N1", "N2", "N3", "N4"]);

/**
 * Remove PII e identificadores de rótulos exibidos em gráficos/exportações.
 * Nunca devolve string vazia (usa fallback genérico).
 */
export function sanitizePublicLabel(raw: unknown, fallback = "—"): string {
  const source = typeof raw === "string" ? raw : "";
  if (!source.trim()) return fallback;
  let safe = sanitizeDescription(source).text;
  safe = safe
    .replace(/\[[^\]]+\]/g, " ")
    .replace(/\b[\w.+-]+@[\w.-]+\.[A-Za-z]{2,}\b/g, " ")
    .replace(/\b\d{3}\.?\d{3}\.?\d{3}-?\d{2}\b/g, " ")
    .replace(/\b\d{2}\.?\d{3}\.?\d{3}\/?\d{4}-?\d{2}\b/g, " ")
    .replace(/\bc[0-9a-f]{16}\b/gi, " ")
    .replace(/\b[0-9a-f]{16,}\b/gi, " ")
    .replace(/\b\d{5,}\b/g, " ")
    .replace(/[\u0000-\u001f\u007f]/g, " ")
    .replace(/[<>]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  if (!safe) return fallback;
  if (safe.length > 56) safe = `${safe.slice(0, 55).trim()}…`;
  return safe || fallback;
}

function monthKeyOf(value: string | Date): string {
  if (typeof value === "string") return value.slice(0, 7);
  return `${value.getUTCFullYear()}-${String(value.getUTCMonth() + 1).padStart(2, "0")}`;
}

function lastMonths(anchorMonth: string, count: number): string[] {
  const [year, month] = anchorMonth.split("-").map(Number);
  if (!Number.isFinite(year) || !Number.isFinite(month)) return [];
  const months: string[] = [];
  for (let offset = count - 1; offset >= 0; offset -= 1) {
    const date = new Date(Date.UTC(year, month - 1 - offset, 1));
    months.push(monthKeyOf(date));
  }
  return months;
}

function dateKeyOf(value: string): string {
  return value.slice(0, 10);
}

/* -------------------------------------------------------------------------- */
/* Schemas estritos                                                           */
/* -------------------------------------------------------------------------- */

const leakItemSchema = z
  .object({
    id: z.enum([
      "overdraft_interest",
      "revolving",
      "iof",
      "bank_insurance",
      "subscriptions",
      "recurring_fees",
      "dining_out",
      "rideshare",
      "shopping",
    ]),
    severity: z.enum(["critical", "costly", "variable"]),
    amount: nonNegative,
    sharePercent: percentValue,
  })
  .strict();

const leaksSchema = z
  .object({
    items: z.array(leakItemSchema).max(20),
    totalMonthly: nonNegative,
    cdiNetMonthly: nonNegative,
  })
  .strict();

const installmentItemSchema = z
  .object({
    id: idSchema,
    label: labelSchema,
    categoryLabel: labelSchema,
    categoryColor: colorSchema,
    kind: z.enum(["CARD", "DEBT"]),
    installmentCurrent: nonNegativeInt,
    installmentTotal: nonNegativeInt,
    amount: nonNegative,
  })
  .strict();

const installmentMonthSchema = z
  .object({
    monthIndex: z.number().int().min(1).max(24),
    month: monthKeySchema,
    total: nonNegative,
    cliff: z.boolean(),
    freedAmount: nonNegative,
    items: z.array(installmentItemSchema).max(80),
  })
  .strict();

const installmentsSchema = z
  .object({
    months: z.array(installmentMonthSchema).max(24),
    cliffs: z
      .array(
        z
          .object({
            monthIndex: z.number().int().min(1).max(24),
            month: monthKeySchema,
            freedAmount: nonNegative,
          })
          .strict(),
      )
      .max(24),
    totalCommitted: nonNegative,
    peakMonth: monthKeySchema.nullable(),
    peakAmount: nonNegative,
  })
  .strict();

const flowNodeSchema = z
  .object({
    id: z.enum(["personal", "workPending", "workReceived", "pocket"]),
    value: nonNegative,
  })
  .strict();

const corporateFloatSchema = z
  .object({
    personalExpenses: nonNegative,
    professionalExpenses: nonNegative,
    totalExpenses: nonNegative,
    pending: nonNegative,
    received: nonNegative,
    rejected: nonNegative,
    pocketBalance: nonNegative,
    overdraftUsed: nonNegative,
    cardInvoice: nonNegative,
    effectMaskAmount: nonNegative,
    personalSharePercent: percentValue,
    professionalSharePercent: percentValue,
    effectMaskSharePercent: percentValue,
    flow: z.array(flowNodeSchema).max(6),
  })
  .strict();

const indicatorsSchema = z
  .object({
    selicAnnualPercent: nonNegative,
    cdiAnnualPercent: nonNegative,
    selicMonthlyPercent: nonNegative,
    cdiMonthlyPercent: nonNegative,
    cdiNetMonthlyPercent: nonNegative,
    source: z.enum(["live", "fallback"]),
    updatedAt: isoDateTimeSchema,
  })
  .strict();

const debtPointSchema = z
  .object({
    id: idSchema,
    label: labelSchema,
    kind: debtKindSchema,
    level: debtLevelSchema,
    levelKey: debtLevelKeySchema,
    balance: nonNegative,
    presentBalance: nonNegative,
    installmentAmount: nonNegative,
    cetMonthlyPercent: nonNegative,
    cetAnnualPercent: nonNegative,
    cdiNetMonthlyPercent: nonNegative,
    spreadMonthlyPercent: finiteNumber,
    incomeCommitmentPercent: nonNegative,
    monthlyInterestCost: nonNegative,
  })
  .strict();

const debtTerrainSchema = z
  .object({
    debts: z.array(debtPointSchema).max(40),
    reference: indicatorsSchema,
    totalDebt: nonNegative,
  })
  .strict();

const heartbeatDaySchema = z
  .object({
    date: isoDateSchema,
    day: z.number().int().min(1).max(31),
    level: z.number().int().min(0).max(5),
    income: nonNegative,
    expense: nonNegative,
    transfer: nonNegative,
    net: finiteNumber,
    scheduled: z.boolean(),
  })
  .strict();

const heartbeatSchema = z
  .object({
    month: monthKeySchema,
    days: z.array(heartbeatDaySchema).max(42),
    peakActivity: nonNegative,
    monthTotals: z
      .object({
        income: nonNegative,
        expense: nonNegative,
        transfer: nonNegative,
        net: finiteNumber,
      })
      .strict(),
  })
  .strict();

const scopeTotalsSchema = z
  .object({
    income: nonNegative,
    expenses: nonNegative,
    net: finiteNumber,
  })
  .strict();

const scopeMonthSchema = z
  .object({
    month: monthKeySchema,
    hasSnapshot: z.boolean(),
    incomePersonal: nonNegative,
    incomeProfessional: nonNegative,
    expensePersonal: nonNegative,
    expenseProfessional: nonNegative,
  })
  .strict();

const scopeMorphSchema = z
  .object({
    active: scopeViewSchema,
    totals: z
      .object({
        all: scopeTotalsSchema,
        personal: scopeTotalsSchema,
        professional: scopeTotalsSchema,
      })
      .strict(),
    apparentVsReal: z
      .object({
        apparent: nonNegative,
        real: nonNegative,
        deltaPercent: finiteNumber,
      })
      .strict(),
    monthly: z.array(scopeMonthSchema).max(12),
  })
  .strict();

const payslipItemSchema = z
  .object({
    id: idSchema,
    kind: z.enum(["EARNING", "DEDUCTION", "TRANSFER", "INFO"]),
    label: labelSchema,
    amount: nonNegative,
    lawKey: lawKeySchema.nullable(),
  })
  .strict();

const payslipSchema = z
  .object({
    available: z.boolean(),
    referenceMonth: monthKeySchema.nullable(),
    isProvisional: z.boolean(),
    grossTotal: nonNegative,
    deductionsTotal: nonNegative,
    advanceTotal: nonNegative,
    netTotal: nonNegative,
    fgtsMonth: nonNegative,
    fgtsBase: nonNegative,
    consignadoTotal: nonNegative,
    consignadoLimitPercent: nonNegative,
    consignadoUsedPercent: nonNegative,
    items: z.array(payslipItemSchema).max(120),
  })
  .strict();

const wealthCompassSchema = z
  .object({
    phase: z.union([z.literal(1), z.literal(2), z.literal(3)]),
    progressPercent: percentValue,
    phaseProgressPercent: percentValue,
    reserveMonths: nonNegative,
    reserveTargetMonths: nonNegative,
    emergencyFund: nonNegative,
    monthlyExpenses: nonNegative,
    freeCashFlow: finiteNumber,
    toxicBalance: nonNegative,
    toxicMonthlyInterest: nonNegative,
    totalDebt: nonNegative,
    netWorth: finiteNumber,
    nextStepKey: z.enum([
      "clear_toxic_debt",
      "initial_reserve",
      "complete_reserve",
      "attack_n2",
      "diversify",
      "maintain",
    ]),
    indicators: indicatorsSchema,
  })
  .strict();

const scenarioDebtSchema = z
  .object({
    id: idSchema,
    label: labelSchema,
    balance: nonNegative,
    monthlyRate: nonNegative,
    installment: nonNegative,
  })
  .strict();

const scenarioSandboxSchema = z
  .object({
    debts: z.array(scenarioDebtSchema).max(32),
    monthlyIncome: nonNegative,
    monthlyExpenses: nonNegative,
    recurringNonEssential: nonNegative,
    variableExpenses: nonNegative,
    newInstallmentMonthly: nonNegative,
    newInstallmentRate: nonNegative,
    cdiMonthly: nonNegative,
    defaults: z
      .object({
        extraDebtPayment: nonNegative,
        recurringCutPercent: percentValue,
        variableCutPercent: percentValue,
        freezeNewInstallments: z.boolean(),
      })
      .strict(),
  })
  .strict();

const reconciliationSchema = z
  .object({
    cardPaymentsReconciled: nonNegativeInt,
    payslipCreditsReconciled: nonNegativeInt,
    reviewCount: nonNegativeInt,
    snapshotCompleteCount: nonNegativeInt,
    snapshotGapCount: nonNegativeInt,
    snapshotGapMonths: z.array(monthKeySchema).max(24),
    health: z
      .object({
        twoFactorEnabled: z.boolean(),
        lastImportSanitized: z.boolean(),
        lastImportDocumentType: z.string().max(40).nullable(),
        piiRemovedLocalCount: nonNegativeInt,
        score: percentValue,
      })
      .strict(),
  })
  .strict();

export const insightsDatasetSchema = z
  .object({
    meta: z
      .object({
        generatedAt: isoDateTimeSchema,
        month: monthKeySchema,
        periodStart: isoDateSchema,
        periodEnd: isoDateSchema,
        days: z.number().int().min(1).max(365).nullable(),
        range: z.enum(["current", "last"]).nullable(),
        scopeView: scopeViewSchema,
        mode: insightsModeSchema,
      })
      .strict(),
    leaks: leaksSchema,
    installments: installmentsSchema,
    corporateFloat: corporateFloatSchema,
    debtTerrain: debtTerrainSchema,
    heartbeat: heartbeatSchema,
    scopeMorph: scopeMorphSchema,
    payslip: payslipSchema,
    wealthCompass: wealthCompassSchema,
    scenarioSandbox: scenarioSandboxSchema,
    reconciliation: reconciliationSchema,
  })
  .strict();

export type InsightsDataset = z.infer<typeof insightsDatasetSchema>;
export type InsightsLeaks = z.infer<typeof leaksSchema>;
export type InsightsInstallments = z.infer<typeof installmentsSchema>;
export type InsightsCorporateFloat = z.infer<typeof corporateFloatSchema>;
export type InsightsDebtTerrain = z.infer<typeof debtTerrainSchema>;
export type InsightsHeartbeat = z.infer<typeof heartbeatSchema>;
export type InsightsScopeMorph = z.infer<typeof scopeMorphSchema>;
export type InsightsPayslip = z.infer<typeof payslipSchema>;
export type InsightsWealthCompass = z.infer<typeof wealthCompassSchema>;
export type InsightsScenarioSandbox = z.infer<typeof scenarioSandboxSchema>;
export type InsightsReconciliation = z.infer<typeof reconciliationSchema>;

/* -------------------------------------------------------------------------- */
/* Entrada da projeção (dados já escopados por userId)                        */
/* -------------------------------------------------------------------------- */

export type InsightsSourceInput = {
  now?: Date;
  month: string;
  scopeView: ScopeView;
  mode: InsightsMode;
  locale?: Locale;
  period: {
    start: string;
    end: string;
    days?: number | null;
    range?: string | null;
  };
  transactions: Transaction[];
  periodTransactions: Transaction[];
  categories: Category[];
  accounts: Account[];
  debts: Debt[];
  recurring: RecurringExpense[];
  refundPocket: number;
  latestPayslip: Payslip | null;
  monthHistory: DashboardMonthHistory[];
  metrics: DashboardMetrics;
  indicators: Indicators;
  latestImport?: { documentType: string | null; metadata: unknown } | null;
  twoFactorEnabled: boolean;
  snapshots?: MonthlySnapshot[];
};

/* -------------------------------------------------------------------------- */
/* Projeções                                                                  */
/* -------------------------------------------------------------------------- */

function categoryInfo(transaction: Transaction, locale: Locale | undefined) {
  if (!transaction.category) {
    return { label: "Outros", color: "#64748b" };
  }
  const label = sanitizePublicLabel(
    categoryDisplayName(transaction.category, locale ?? "pt-BR"),
    "Outros",
  );
  return {
    label,
    color: /^#[0-9a-fA-F]{6}$/.test(transaction.category.color ?? "")
      ? transaction.category.color
      : "#64748b",
  };
}

function buildLeaks(
  input: InsightsSourceInput,
  mode: InsightsMode,
): InsightsLeaks {
  const now = input.now ?? new Date();
  const metaParsed = input.latestImport?.metadata
    ? importMetadataSchema.safeParse(input.latestImport.metadata)
    : null;
  const bank = metaParsed?.success ? metaParsed.data.bank : undefined;
  const activeAccounts = input.accounts.filter((account) => account.isActive !== false);
  const overdraftUsed = activeAccounts.reduce(
    (acc, account) => acc + Math.max(0, -toFiniteNumber(account.balance, 0)),
    0,
  );
  const accountRate = Math.max(
    0,
    ...activeAccounts.map((account) => toFiniteNumber(account.monthlyRate, 0)),
  );

  const period = input.periodTransactions;
  const expensesBySlug = new Map<string, number>();
  let periodExpenses = 0;
  for (const tx of period) {
    if (tx.type !== "EXPENSE") continue;
    const slug = tx.category?.slug ?? "outros";
    const amount = Math.max(0, toFiniteNumber(tx.amount, 0));
    expensesBySlug.set(slug, (expensesBySlug.get(slug) ?? 0) + amount);
    periodExpenses += amount;
  }
  const daysInPeriod = Math.max(1, input.period.days ?? 30);
  // Normaliza o total do período para base mensal (30 dias): períodos maiores
  // que 30 dias reduzem proporcionalmente (90 dias => 1/3), menores aumentam.
  const monthlyFactor = 30 / daysInPeriod;

  const recurringActive = input.recurring.filter((item) => item.isActive);
  const insuranceRecurring = recurringActive
    .filter((item) => /seguro|prote[cç][aã]o/i.test(item.name))
    .reduce((acc, item) => acc + item.amount, 0);
  const subscriptionRecurring = recurringActive
    .filter((item) =>
      /assinatura|streaming|netflix|spotify|prime|disney|celular|internet|academia/i.test(item.name),
    )
    .reduce((acc, item) => acc + item.amount, 0);
  const nonEssentialRecurring = recurringActive
    .filter((item) => item.alertLevel !== "keep")
    .reduce((acc, item) => acc + item.amount, 0);

  const creditCardDebt = input.debts
    .filter((debt) => debt.isActive && debt.kind === "CREDIT_CARD")
    .reduce((acc, debt) => acc + Math.max(0, debt.outstandingBalance) * Math.max(0, debt.monthlyRate), 0);

  const rawBase: Array<{
    id: InsightsLeaks["items"][number]["id"];
    severity: InsightsLeaks["items"][number]["severity"];
    value: number;
  }> = [
    {
      id: "overdraft_interest",
      severity: "critical",
      value: Math.max(
        0,
        toFiniteNumber(bank?.overdraftInterest, 0) || overdraftUsed * accountRate,
      ),
    },
    {
      id: "revolving",
      severity: "critical",
      value: Math.max(0, creditCardDebt),
    },
    {
      id: "iof",
      severity: "critical",
      value: Math.max(0, toFiniteNumber(bank?.iof, 0)),
    },
    {
      id: "bank_insurance",
      severity: "costly",
      value: Math.max(0, toFiniteNumber(bank?.insurance, 0) || insuranceRecurring),
    },
    {
      id: "subscriptions",
      severity: "costly",
      value: Math.max(0, toFiniteNumber(bank?.subscriptions, 0) || subscriptionRecurring),
    },
    {
      id: "recurring_fees",
      severity: "costly",
      value: Math.max(
        0,
        Math.max(0, nonEssentialRecurring - insuranceRecurring - subscriptionRecurring) ||
          (bank?.autoDebits ? Math.max(0, bank.autoDebits - insuranceRecurring - subscriptionRecurring) : 0),
      ),
    },
    {
      id: "dining_out",
      severity: "variable",
      value:
        ((expensesBySlug.get("alimentacao") ?? 0) + (expensesBySlug.get("refeicao") ?? 0)) *
        (periodExpenses > 0 ? monthlyFactor : 1),
    },
    {
      id: "rideshare",
      severity: "variable",
      value: (expensesBySlug.get("deslocamento-uber") ?? 0) * (periodExpenses > 0 ? monthlyFactor : 1),
    },
    {
      id: "shopping",
      severity: "variable",
      value: (expensesBySlug.get("compras-outros") ?? 0) * (periodExpenses > 0 ? monthlyFactor : 1),
    },
  ];
  const raw = rawBase.map((item) => ({
    ...item,
    value: Math.max(0, round2(item.value)),
  }));

  const totalRaw = safeSum(raw.map((item) => item.value));
  void now;

  if (mode === "index") {
    const items = raw.map((item) => ({
      id: item.id,
      severity: item.severity,
      amount: totalRaw > 0 ? normalizeZero(round2((item.value / totalRaw) * 100)) : 0,
      sharePercent: sharePercent(item.value, totalRaw),
    }));
    return {
      items,
      totalMonthly: totalRaw > 0 ? 100 : 0,
      cdiNetMonthly: normalizeZero(round2(input.indicators.cdiMonthly * 0.85)),
    };
  }

  return {
    items: raw.map((item) => ({
      id: item.id,
      severity: item.severity,
      amount: normalizeZero(round2(item.value)),
      sharePercent: sharePercent(item.value, totalRaw),
    })),
    totalMonthly: normalizeZero(round2(totalRaw)),
    cdiNetMonthly: normalizeZero(round2(input.indicators.cdiMonthly * 0.85)),
  };
}

function buildInstallments(
  input: InsightsSourceInput,
  mode: InsightsMode,
): InsightsInstallments {
  const now = input.now ?? new Date();
  const transactions = input.transactions.filter((tx) => {
    if (tx.type === "TRANSFER") return false;
    if (input.scopeView === "all") return true;
    return effectiveTransactionScope(tx) === input.scopeView.toUpperCase();
  });

  const sources: InstallmentSource[] = [];
  transactions.forEach((tx, index) => {
    const total = Math.round(toFiniteNumber(tx.installmentTotal, 0));
    const current = Math.max(0, Math.round(toFiniteNumber(tx.installmentCurrent, 0))) || 0;
    if (total < 2 || current >= total) return;
    const amount = Math.max(0, toFiniteNumber(tx.amount, 0));
    if (amount <= 0) return;
    const category = categoryInfo(tx, input.locale);
    const rawLabel = tx.merchant || tx.description || "Compra";
    sources.push({
      id: `card-${index + 1}`,
      label:
        mode === "index"
          ? `Categoria #${sources.length + 1}`
          : sanitizePublicLabel(rawLabel, `Compra #${sources.length + 1}`),
      categoryLabel: category.label,
      categoryColor: category.color,
      kind: "CARD",
      current,
      total,
      amount,
    });
  });

  input.debts
    .filter((debt) => debt.isActive)
    .forEach((debt, index) => {
      const total = Math.round(toFiniteNumber(debt.totalInstallments, 0));
      const current = Math.max(0, Math.round(toFiniteNumber(debt.paidInstallments, 0)));
      const amount = Math.max(0, toFiniteNumber(debt.installmentAmount, 0));
      if (total < 2 || current >= total || amount <= 0) return;
      const level = debt.monthlyRate >= 0.05 ? 1 : debt.monthlyRate >= 0.019 ? 2 : debt.monthlyRate >= 0.01 ? 3 : 4;
      sources.push({
        id: `debt-${index + 1}`,
        label:
          mode === "index"
            ? `Dívida N${level}`
            : sanitizePublicLabel(debt.name, `Dívida #${index + 1}`),
        categoryLabel: input.locale === "en-US" ? "Debt" : "Dívida",
        categoryColor: "#475569",
        kind: "DEBT",
        current,
        total,
        amount,
      });
    });

  const projection = buildInstallmentCliff({
    sources: sources.slice(0, 80),
    now,
    months: 24,
  });

  if (mode === "nominal") {
    return projection as InsightsInstallments;
  }

  const baseRaw =
    projection.months.find((month) => month.total > 0)?.total ??
    projection.peakAmount ??
    0;
  const scale = (value: number) => scaleMoney(value, baseRaw, "index");
  return {
    months: projection.months.map((month) => ({
      ...month,
      total: scale(month.total),
      freedAmount: scale(month.freedAmount),
      items: month.items.map((item) => ({ ...item, amount: scale(item.amount) })),
    })),
    cliffs: projection.cliffs.map((cliff) => ({
      ...cliff,
      freedAmount: scale(cliff.freedAmount),
    })),
    totalCommitted: scale(projection.totalCommitted),
    peakMonth: projection.peakMonth,
    peakAmount: scale(projection.peakAmount),
  };
}

function buildCorporateFloat(
  input: InsightsSourceInput,
  mode: InsightsMode,
): InsightsCorporateFloat {
  const period = input.periodTransactions.filter((tx) => tx.type === "EXPENSE");
  let personalRaw = 0;
  let professionalRaw = 0;
  let pendingRaw = 0;
  let receivedRaw = 0;
  let rejectedRaw = 0;
  for (const tx of period) {
    const amount = Math.max(0, toFiniteNumber(tx.amount, 0));
    const scope = effectiveTransactionScope(tx);
    if (scope === "PROFESSIONAL") {
      professionalRaw += amount;
      if (tx.reimbursementStatus === "RECEIVED") receivedRaw += amount;
      else if (tx.reimbursementStatus === "REJECTED") rejectedRaw += amount;
      else pendingRaw += amount;
    } else {
      personalRaw += amount;
    }
  }
  const totalRaw = personalRaw + professionalRaw;
  const activeAccounts = input.accounts.filter((account) => account.isActive !== false);
  const overdraftUsedRaw = activeAccounts.reduce(
    (acc, account) => acc + Math.max(0, -toFiniteNumber(account.balance, 0)),
    0,
  );
  const cardInvoiceRaw = Math.max(0, toFiniteNumber(input.metrics.cardInvoice, 0));
  const pocketRaw = Math.max(0, toFiniteNumber(input.refundPocket, 0));
  const maskRaw = Math.min(pendingRaw, overdraftUsedRaw + cardInvoiceRaw);
  const personalSharePercent = sharePercent(personalRaw, totalRaw);
  const professionalSharePercent = sharePercent(professionalRaw, totalRaw);
  const effectMaskSharePercent = sharePercent(maskRaw, Math.max(overdraftUsedRaw + cardInvoiceRaw, 0));

  const base = totalRaw > 0 ? totalRaw : Math.max(1, pendingRaw + receivedRaw + pocketRaw);
  const m = (value: number) => scaleMoney(value, base, mode);
  const scaleShare = (value: number) => (mode === "nominal" ? normalizeZero(round2(value)) : m(value));

  return {
    personalExpenses: scaleShare(personalRaw),
    professionalExpenses: scaleShare(professionalRaw),
    totalExpenses: scaleShare(totalRaw),
    pending: scaleShare(pendingRaw),
    received: scaleShare(receivedRaw),
    rejected: scaleShare(rejectedRaw),
    pocketBalance: scaleShare(pocketRaw),
    overdraftUsed: scaleShare(overdraftUsedRaw),
    cardInvoice: scaleShare(cardInvoiceRaw),
    effectMaskAmount: scaleShare(maskRaw),
    personalSharePercent,
    professionalSharePercent,
    effectMaskSharePercent,
    flow: [
      { id: "personal", value: scaleShare(personalRaw) },
      { id: "workPending", value: scaleShare(pendingRaw) },
      { id: "workReceived", value: scaleShare(receivedRaw) },
      { id: "pocket", value: scaleShare(pocketRaw) },
    ],
  };
}

function indicatorsDto(indicators: Indicators): InsightsDataset["debtTerrain"]["reference"] {
  return {
    selicAnnualPercent: normalizeZero(round2(indicators.selicAnnual * 100)),
    cdiAnnualPercent: normalizeZero(round2(indicators.cdiAnnual * 100)),
    selicMonthlyPercent: normalizeZero(roundTo(indicators.selicMonthly * 100, 3)),
    cdiMonthlyPercent: normalizeZero(roundTo(indicators.cdiMonthly * 100, 3)),
    cdiNetMonthlyPercent: normalizeZero(roundTo(indicators.cdiMonthly * 0.85 * 100, 3)),
    source: indicators.source === "bcb" ? "live" : "fallback",
    updatedAt: indicators.updatedAt,
  };
}

function debtClassification(input: InsightsSourceInput) {
  return classifyDebts({
    accounts: input.accounts,
    debts: input.debts,
    monthlyIncome: Math.max(0, input.metrics.monthlyIncome),
    cdiMonthly: input.indicators.cdiMonthly,
    cdiAnnual: input.indicators.cdiAnnual,
    locale: input.locale,
  });
}

function buildDebtTerrain(
  input: InsightsSourceInput,
  mode: InsightsMode,
): InsightsDebtTerrain {
  const classification = debtClassification(input);
  const totalPresentRaw = classification.totals.totalPresent;
  const base = totalPresentRaw > 0 ? totalPresentRaw : Math.max(1, classification.totals.totalBalance);
  const m = (value: number) => scaleMoney(value, base, mode);
  void debtLevelsFor;

  return {
    debts: classification.items.map((item, index) => ({
      id: `debt-${index + 1}`,
      label:
        mode === "index"
          ? `Dívida N${item.level} #${index + 1}`
          : sanitizePublicLabel(item.name, `Dívida #${index + 1}`),
      kind: item.kind as DebtKind,
      level: item.level,
      levelKey: `N${item.level}` as "N1" | "N2" | "N3" | "N4",
      balance: m(item.balance),
      presentBalance: m(item.presentBalance),
      installmentAmount: m(item.installmentAmount),
      cetMonthlyPercent: normalizeZero(roundTo(item.cetMonthly * 100, 3)),
      cetAnnualPercent: normalizeZero(roundTo(item.cetAnnual * 100, 3)),
      cdiNetMonthlyPercent: normalizeZero(roundTo(item.cdiNetMonthly * 100, 3)),
      spreadMonthlyPercent: normalizeZero(roundTo(item.spreadMonthly * 100, 3)),
      incomeCommitmentPercent: normalizeZero(roundTo(item.incomeCommitment * 100, 2)),
      monthlyInterestCost: m(item.monthlyInterestCost),
    })),
    reference: indicatorsDto(input.indicators),
    totalDebt: m(classification.totals.totalBalance),
  };
}

function buildHeartbeat(input: InsightsSourceInput, mode: InsightsMode): InsightsHeartbeat {
  const now = input.now ?? new Date();
  const todayKey = dateKeyOf(now.toISOString());
  const [year, monthNumber] = input.month.split("-").map(Number);
  const daysInMonth = Number.isFinite(year) && Number.isFinite(monthNumber)
    ? new Date(Date.UTC(year, monthNumber, 0)).getUTCDate()
    : 31;
  const buckets = new Map<
    string,
    { income: number; expense: number; transfer: number; scheduled: boolean }
  >();
  for (let day = 1; day <= daysInMonth; day += 1) {
    const key = `${input.month}-${String(day).padStart(2, "0")}`;
    buckets.set(key, { income: 0, expense: 0, transfer: 0, scheduled: false });
  }
  for (const tx of input.transactions) {
    const key = dateKeyOf(tx.occurredAt);
    if (!buckets.has(key)) continue;
    const bucket = buckets.get(key)!;
    const amount = Math.max(0, toFiniteNumber(tx.amount, 0));
    if (tx.type === "INCOME" || tx.type === "REFUND") bucket.income += amount;
    else if (tx.type === "TRANSFER") bucket.transfer += amount;
    else bucket.expense += amount;
    if (key > todayKey) bucket.scheduled = true;
  }
  let peakActivity = 0;
  for (const bucket of buckets.values()) {
    peakActivity = Math.max(peakActivity, bucket.income + bucket.expense + bucket.transfer);
  }
  const base = peakActivity > 0 ? peakActivity : 1;

  let totalIncome = 0;
  let totalExpense = 0;
  let totalTransfer = 0;
  const days = Array.from(buckets.entries()).map(([date, bucket]) => {
    const activity = bucket.income + bucket.expense + bucket.transfer;
    const level = activity > 0 && peakActivity > 0 ? Math.max(1, Math.min(5, Math.ceil((activity / peakActivity) * 5))) : 0;
    totalIncome += bucket.income;
    totalExpense += bucket.expense;
    totalTransfer += bucket.transfer;
    const scale = (value: number) => scaleMoney(value, base, mode);
    const income = scale(bucket.income);
    const expense = scale(bucket.expense);
    const transfer = scale(bucket.transfer);
    return {
      date,
      day: Number(date.slice(8, 10)),
      level,
      income,
      expense,
      transfer,
      net: normalizeZero(round2(income - expense)),
      scheduled: bucket.scheduled,
    };
  });

  const scaleTotal = (value: number) => scaleMoney(value, base, mode);
  return {
    month: input.month,
    days,
    peakActivity: mode === "index" && peakActivity > 0 ? 100 : normalizeZero(round2(peakActivity)),
    monthTotals: {
      income: scaleTotal(totalIncome),
      expense: scaleTotal(totalExpense),
      transfer: scaleTotal(totalTransfer),
      net: normalizeZero(round2(scaleTotal(totalIncome) - scaleTotal(totalExpense))),
    },
  };
}

function buildScopeMorph(input: InsightsSourceInput): InsightsScopeMorph {
  const rawPeriod = splitScopeTotals(input.periodTransactions);
  const snapshotMonths = new Set(
    input.monthHistory.filter((item) => item.hasSnapshot).map((item) => item.month),
  );
  const months = lastMonths(input.month, 12);
  const byMonth = new Map<string, Transaction[]>();
  for (const tx of input.transactions) {
    const key = monthKeyOf(tx.occurredAt);
    if (!months.includes(key)) continue;
    const list = byMonth.get(key) ?? [];
    list.push(tx);
    byMonth.set(key, list);
  }
  const rawMonthly = months.map((month) => {
    const totals = splitScopeTotals(byMonth.get(month) ?? []);
    return {
      month,
      hasSnapshot: snapshotMonths.has(month),
      incomePersonal: totals.income.personal,
      incomeProfessional: totals.income.professional,
      expensePersonal: totals.expenses.personal,
      expenseProfessional: totals.expenses.professional,
    };
  });

  const baseRaw =
    rawPeriod.income.total > 0
      ? rawPeriod.income.total
      : rawPeriod.expenses.total > 0
        ? rawPeriod.expenses.total
        : 1;
  const mode = input.mode;
  const m = (value: number) => scaleMoney(value, baseRaw, mode);
  const allIncome = m(rawPeriod.income.total);
  const allExpenses = m(rawPeriod.expenses.total);
  const personalIncome = m(rawPeriod.income.personal);
  const personalExpenses = m(rawPeriod.expenses.personal);
  const professionalIncome = m(rawPeriod.income.professional);
  const professionalExpenses = m(rawPeriod.expenses.professional);

  return {
    active: input.scopeView,
    totals: {
      all: {
        income: allIncome,
        expenses: allExpenses,
        net: normalizeZero(round2(allIncome - allExpenses)),
      },
      personal: {
        income: personalIncome,
        expenses: personalExpenses,
        net: normalizeZero(round2(personalIncome - personalExpenses)),
      },
      professional: {
        income: professionalIncome,
        expenses: professionalExpenses,
        net: normalizeZero(round2(professionalIncome - professionalExpenses)),
      },
    },
    apparentVsReal: {
      apparent: allExpenses,
      real: personalExpenses,
      deltaPercent:
        rawPeriod.expenses.total > 0
          ? normalizeZero(
              round2(
                ((rawPeriod.expenses.total - rawPeriod.expenses.personal) /
                  rawPeriod.expenses.total) *
                  100,
              ),
            )
          : 0,
    },
    monthly: rawMonthly.map((month) =>
      mode === "index"
        ? {
            month: month.month,
            hasSnapshot: month.hasSnapshot,
            incomePersonal: m(month.incomePersonal),
            incomeProfessional: m(month.incomeProfessional),
            expensePersonal: m(month.expensePersonal),
            expenseProfessional: m(month.expenseProfessional),
          }
        : month,
    ),
  };
}

function buildPayslip(input: InsightsSourceInput, mode: InsightsMode): InsightsPayslip {
  const payslip = input.latestPayslip;
  if (!payslip) {
    return {
      available: false,
      referenceMonth: null,
      isProvisional: false,
      grossTotal: 0,
      deductionsTotal: 0,
      advanceTotal: 0,
      netTotal: 0,
      fgtsMonth: 0,
      fgtsBase: 0,
      consignadoTotal: 0,
      consignadoLimitPercent: 35,
      consignadoUsedPercent: 0,
      items: [],
    };
  }

  const summary = summarizePayslipItems(payslip.items);
  const grossRaw = Math.max(0, toFiniteNumber(payslip.grossTotal, 0));
  const deductionsRaw = Math.max(
    0,
    summary.effectiveDeductions > 0 ? summary.effectiveDeductions : payslip.deductionsTotal,
  );
  const advanceRaw = Math.max(0, summary.advanceTotal);
  const netRaw = Math.max(0, toFiniteNumber(payslip.netTotal, 0));
  const fgtsRaw = Math.max(0, toFiniteNumber(payslip.fgtsMonth, 0));
  const fgtsBaseRaw = Math.max(0, toFiniteNumber(payslip.fgtsBase, 0));
  const consignadoRaw = Math.max(
    0,
    toFiniteNumber(
      payslip.consignadoTotal ??
        payslip.loans.reduce((acc, loan) => acc + Math.max(0, loan.discountedAmount), 0),
      0,
    ),
  );
  const base = grossRaw > 0 ? grossRaw : 1;
  const m = (value: number) => scaleMoney(value, base, mode);

  return {
    available: true,
    referenceMonth: payslip.referenceMonth,
    isProvisional: Boolean(payslip.isProvisional),
    grossTotal: m(grossRaw),
    deductionsTotal: m(deductionsRaw),
    advanceTotal: m(advanceRaw),
    netTotal: m(netRaw),
    fgtsMonth: m(fgtsRaw),
    fgtsBase: m(fgtsBaseRaw),
    consignadoTotal: m(consignadoRaw),
    consignadoLimitPercent: 35,
    consignadoUsedPercent: ratioPercent(consignadoRaw, grossRaw, 2),
    items: payslip.items.slice(0, 120).map((item, index) => {
      const law = getLaborLawForRubric(
        { code: item.code, description: item.description },
        input.locale,
      );
      return {
        id: `item-${index + 1}`,
        kind: item.kind,
        label: sanitizePublicLabel(item.description, `Rubrica #${index + 1}`),
        amount: m(Math.max(0, toFiniteNumber(item.amount, 0))),
        lawKey: (law?.key ?? null) as LaborLawKey | null,
      };
    }),
  };
}

function buildWealthCompass(
  input: InsightsSourceInput,
  mode: InsightsMode,
): InsightsWealthCompass {
  const classification = debtClassification(input);
  const activeAccounts = input.accounts.filter((account) => account.isActive !== false);
  const emergencyFundRaw =
    Math.max(0, input.refundPocket) +
    activeAccounts.reduce(
      (acc, account) => acc + Math.max(0, toFiniteNumber(account.balance, 0)),
      0,
    );
  const monthlyExpensesRaw = Math.max(0, toFiniteNumber(input.metrics.monthlyExpenses, 0));
  const monthlyIncomeRaw = Math.max(0, toFiniteNumber(input.metrics.monthlyIncome, 0));
  const freeCashFlowRaw = normalizeZero(
    round2(monthlyIncomeRaw - monthlyExpensesRaw),
  );
  const reserveMonths =
    monthlyExpensesRaw > 0 ? normalizeZero(round2(emergencyFundRaw / monthlyExpensesRaw)) : 0;
  const toxicBalance = Math.max(0, classification.totals.toxicsBalance);
  const toxicInterest = Math.max(0, classification.totals.toxicMonthlyInterest);
  const n2Balance = classification.items
    .filter((item) => item.level === 2)
    .reduce((acc, item) => acc + Math.max(0, item.balance), 0);
  const n2Cleared = n2Balance < 0.005;
  const reserveTargetMonths = 6;

  let phase: 1 | 2 | 3 = 3;
  let nextStepKey: InsightsWealthCompass["nextStepKey"] = "maintain";
  if (toxicBalance >= 0.005 || reserveMonths < 1) {
    phase = 1;
    nextStepKey = toxicBalance >= 0.005 ? "clear_toxic_debt" : "initial_reserve";
  } else if (reserveMonths < reserveTargetMonths || !n2Cleared) {
    phase = 2;
    nextStepKey = reserveMonths < 3 ? "complete_reserve" : "attack_n2";
  } else {
    phase = 3;
    nextStepKey = "diversify";
  }

  const toxicCleared = toxicBalance < 0.005;
  const overallProgress = Math.min(
    100,
    Math.max(
      0,
      (toxicCleared ? 25 : 0) +
        Math.min(1, reserveMonths / reserveTargetMonths) * 45 +
        (n2Cleared ? 15 : 0) +
        (input.metrics.netWorth > 0 ? 15 : 0),
    ),
  );
  const phaseProgress =
    phase === 1
      ? Math.min(100, (toxicCleared ? 50 : 0) + Math.min(1, reserveMonths / 1) * 50)
      : phase === 2
        ? Math.min(100, Math.min(1, reserveMonths / reserveTargetMonths) * 70 + (n2Cleared ? 30 : 0))
        : Math.min(100, 100);

  const base = monthlyIncomeRaw > 0 ? monthlyIncomeRaw : Math.max(1, monthlyExpensesRaw);
  const m = (value: number) => scaleMoney(value, base, mode);

  return {
    phase,
    progressPercent: normalizeZero(round2(overallProgress)),
    phaseProgressPercent: normalizeZero(round2(phaseProgress)),
    reserveMonths,
    reserveTargetMonths,
    emergencyFund: m(emergencyFundRaw),
    monthlyExpenses: m(monthlyExpensesRaw),
    freeCashFlow: scaleMoney(freeCashFlowRaw, base, mode),
    toxicBalance: m(toxicBalance),
    toxicMonthlyInterest: m(toxicInterest),
    totalDebt: m(classification.totals.totalBalance),
    netWorth: scaleMoney(input.metrics.netWorth, base, mode),
    nextStepKey,
    indicators: indicatorsDto(input.indicators),
  };
}

function buildScenarioSandbox(
  input: InsightsSourceInput,
  mode: InsightsMode,
): InsightsScenarioSandbox {
  const monthlyIncomeRaw = Math.max(0, toFiniteNumber(input.metrics.monthlyIncome, 0));
  const monthlyExpensesRaw = Math.max(0, toFiniteNumber(input.metrics.monthlyExpenses, 0));
  const base = monthlyIncomeRaw > 0 ? monthlyIncomeRaw : Math.max(1, monthlyExpensesRaw);
  const m = (value: number) => scaleMoney(value, base, mode);

  const classification = debtClassification(input);
  const debts = classification.items
    .filter((item) => item.balance > 0)
    .slice(0, 32)
    .map((item, index) => ({
      id: `debt-${index + 1}`,
      label:
        mode === "index"
          ? `Dívida N${item.level} #${index + 1}`
          : sanitizePublicLabel(item.name, `Dívida #${index + 1}`),
      balance: m(item.balance),
      monthlyRate: item.cetMonthly,
      installment: m(item.installmentAmount),
    }));

  const recurringNonEssentialRaw = input.recurring
    .filter((item) => item.isActive && item.alertLevel !== "keep")
    .reduce((acc, item) => acc + Math.max(0, item.amount), 0);

  const variableSlugs = new Set(["alimentacao", "refeicao", "compras-outros", "deslocamento-uber"]);
  const variableRaw = input.periodTransactions
    .filter((tx) => tx.type === "EXPENSE" && variableSlugs.has(tx.category?.slug ?? ""))
    .reduce((acc, tx) => acc + Math.max(0, tx.amount), 0);

  // Média mensal de NOVAS parcelas de cartão nos últimos 3 meses (sem PII).
  // Apenas compras parceladas entram aqui — é o que o switch "Congelar novas
  // parcelas" efetivamente zera na projeção.
  const cutoff = new Date(input.now ?? new Date());
  cutoff.setUTCMonth(cutoff.getUTCMonth() - 3);
  const cutoffIso = cutoff.toISOString();
  const cardRecent = input.transactions.filter(
    (tx) =>
      tx.type === "EXPENSE" &&
      tx.paymentMethod === "CREDIT_CARD" &&
      (tx.installmentTotal ?? 0) > 1 &&
      tx.occurredAt >= cutoffIso,
  );
  const newInstallmentRaw =
    cardRecent.reduce((acc, tx) => acc + Math.max(0, tx.amount), 0) / 3;

  return {
    debts,
    monthlyIncome: m(monthlyIncomeRaw),
    monthlyExpenses: m(monthlyExpensesRaw),
    recurringNonEssential: m(recurringNonEssentialRaw),
    variableExpenses: m(variableRaw),
    newInstallmentMonthly: m(newInstallmentRaw),
    newInstallmentRate: 0.0399,
    cdiMonthly: normalizeZero(roundTo(input.indicators.cdiMonthly * 0.85, 6)),
    defaults: {
      extraDebtPayment: 0,
      recurringCutPercent: 0,
      variableCutPercent: 0,
      freezeNewInstallments: false,
    },
  };
}

function latestMetadataValid(metadata: unknown): { valid: boolean; documentType: string | null } {
  if (!metadata || typeof metadata !== "object") return { valid: false, documentType: null };
  const parsed = importMetadataSchema.safeParse(metadata);
  if (!parsed.success) return { valid: false, documentType: null };
  // Verificação defensiva adicional: metadata nunca deve conter texto livre/PII.
  const forbidden = ["cpf", "cnpj", "email", "description", "merchant", "contractRef", "raw"];
  const stack: unknown[] = [parsed.data];
  while (stack.length) {
    const current = stack.pop();
    if (Array.isArray(current)) {
      stack.push(...current);
    } else if (current && typeof current === "object") {
      for (const [key, value] of Object.entries(current)) {
        if (forbidden.includes(key)) return { valid: false, documentType: null };
        stack.push(value);
      }
    }
  }
  return { valid: true, documentType: null };
}

function buildReconciliation(input: InsightsSourceInput): InsightsReconciliation {
  const transactions = input.transactions;
  const cardPaymentsReconciled = transactions.filter(
    (tx) =>
      tx.type === "TRANSFER" &&
      (Boolean(tx.statementId) || isCardPaymentDescription(tx.description)),
  ).length;
  const payslipCreditsReconciled = transactions.filter(
    (tx) =>
      tx.type === "TRANSFER" &&
      (Boolean(tx.payslipId) || isAdvanceDescription(tx.description)),
  ).length;

  const reviewSlugs = new Set([
    "alimentacao",
    "refeicao",
    "deslocamento-uber",
    "manutencao-carro",
    "viagens-hospedagem",
    "combustivel",
  ]);
  const reviewCount = transactions.filter((tx) => {
    if (tx.type === "TRANSFER") return false;
    const scope = effectiveTransactionScope(tx);
    if (tx.type === "EXPENSE") {
      return scope === "PROFESSIONAL" && reviewSlugs.has(tx.category?.slug ?? "");
    }
    return (
      tx.type === "INCOME" &&
      scope === "PROFESSIONAL" &&
      tx.paymentMethod !== "PAYROLL" &&
      tx.category?.slug !== "reembolsos"
    );
  }).length;

  const history = input.monthHistory.slice(0, 12);
  const snapshotCompleteCount = history.filter((item) => item.hasSnapshot).length;
  const snapshotGapMonths = history.filter((item) => !item.hasSnapshot).map((item) => item.month);
  const snapshotGapCount = snapshotGapMonths.length;

  const importCheck = input.latestImport
    ? latestMetadataValid(input.latestImport.metadata)
    : { valid: false, documentType: null };
  const lastImportDocumentType = input.latestImport?.documentType ?? null;
  const piiRemovedLocalCount = (() => {
    if (!input.latestImport?.metadata || typeof input.latestImport.metadata !== "object") return 0;
    const privacy = (input.latestImport.metadata as { privacy?: { piiRedactedCount?: unknown } }).privacy;
    const count = Number(privacy?.piiRedactedCount ?? 0);
    return Number.isFinite(count) && count > 0 ? Math.round(count) : 0;
  })();

  let score = 40;
  if (input.twoFactorEnabled) score += 25;
  if (input.latestImport ? importCheck.valid : false) score += 20;
  if (snapshotGapCount === 0 && snapshotCompleteCount > 0) score += 15;
  else if (snapshotCompleteCount > 0) score += 8;
  if (reviewCount === 0) score += 10;
  score = Math.max(0, Math.min(100, score));

  return {
    cardPaymentsReconciled,
    payslipCreditsReconciled,
    reviewCount,
    snapshotCompleteCount,
    snapshotGapCount,
    snapshotGapMonths,
    health: {
      twoFactorEnabled: input.twoFactorEnabled,
      lastImportSanitized: importCheck.valid,
      lastImportDocumentType,
      piiRemovedLocalCount,
      score,
    },
  };
}

/**
 * Constrói o dataset estrito de visualizações a partir de dados escopados por
 * userId. Não inclui nenhum identificador de usuário ou campo sensível.
 */
export function buildInsightsDataset(input: InsightsSourceInput): InsightsDataset {
  const now = input.now ?? new Date();
  const candidate = {
    meta: {
      generatedAt: now.toISOString(),
      month: input.month,
      periodStart: input.period.start.slice(0, 10),
      periodEnd: input.period.end.slice(0, 10),
      days:
        typeof input.period.days === "number" && Number.isFinite(input.period.days)
          ? Math.min(365, Math.max(1, Math.round(input.period.days)))
          : null,
      range:
        input.period.range === "current" || input.period.range === "last"
          ? input.period.range
          : null,
      scopeView: input.scopeView,
      mode: input.mode,
    },
    leaks: buildLeaks(input, input.mode),
    installments: buildInstallments(input, input.mode),
    corporateFloat: buildCorporateFloat(input, input.mode),
    debtTerrain: buildDebtTerrain(input, input.mode),
    heartbeat: buildHeartbeat(input, input.mode),
    scopeMorph: buildScopeMorph(input),
    payslip: buildPayslip(input, input.mode),
    wealthCompass: buildWealthCompass(input, input.mode),
    scenarioSandbox: buildScenarioSandbox(input, input.mode),
    reconciliation: buildReconciliation(input),
  };
  return insightsDatasetSchema.parse(candidate);
}

/** Valida um payload vindo da rede contra o schema estrito. */
export function parseInsightsDataset(payload: unknown): InsightsDataset | null {
  const parsed = insightsDatasetSchema.safeParse(payload);
  return parsed.success ? parsed.data : null;
}

/** Utilitário para testes: garante que nenhum campo proibido escapou no DTO. */
export function findSensitiveKeysDeep(value: unknown): string[] {
  const forbidden = new Set([
    "userId",
    "email",
    "passwordHash",
    "twoFactorSecret",
    "contractRef",
    "cpf",
    "cnpj",
    "accountNumber",
    "agency",
    "rawDescription",
    "description",
    "merchant",
    "notes",
    "ipHash",
    "metadata",
    "auditLogs",
  ]);
  const found: string[] = [];
  const stack: unknown[] = [value];
  while (stack.length) {
    const current = stack.pop();
    if (Array.isArray(current)) {
      stack.push(...current);
    } else if (current && typeof current === "object") {
      for (const [key, child] of Object.entries(current)) {
        if (forbidden.has(key)) found.push(key);
        stack.push(child);
      }
    }
  }
  return Array.from(new Set(found));
}

// Mantém `indexValue` referenciado para utilitários públicos do módulo.
export { indexValue };
