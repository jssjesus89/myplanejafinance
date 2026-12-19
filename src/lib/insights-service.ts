/**
 * Serviço server-side do Laboratório Visual: busca dados já escopados por
 * userId e devolve exclusivamente o DTO estrito (sem entidades Prisma brutas).
 */
import {
  buildInsightsDataset,
  type InsightsDataset,
  type InsightsMode,
  type ScopeView,
} from "@/lib/finance/chart-dtos";
import { getIndicators } from "@/lib/market";
import { getServerLocale } from "@/lib/i18n/server";
import {
  findUserById,
  getDashboardData,
  getLatestImportSummary,
  getMonthlySnapshots,
  getPayslipForMonth,
} from "@/lib/repository";

export type InsightsQueryOptions = {
  month?: string;
  range?: "current" | "last";
  days?: number;
  scopeView: ScopeView;
  mode: InsightsMode;
};

export async function getInsightsDatasetForUser(
  userId: string,
  options: InsightsQueryOptions,
): Promise<InsightsDataset> {
  const now = new Date();
  const data = await getDashboardData(userId, {
    month: options.month,
    range: options.range,
    days: options.days,
    now,
  });
  const referenceMonth = data.referenceMonth;
  const selectedMonth =
    options.month && /^\d{4}-\d{2}$/.test(options.month) ? options.month : referenceMonth;

  const [indicators, latestImport, payslipMonth, snapshots, user, locale] = await Promise.all([
    getIndicators(),
    getLatestImportSummary(userId),
    getPayslipForMonth(userId, selectedMonth),
    getMonthlySnapshots(userId, 24),
    findUserById(userId),
    getServerLocale(),
  ]);

  return buildInsightsDataset({
    now,
    month: selectedMonth,
    scopeView: options.scopeView,
    mode: options.mode,
    locale,
    period: {
      start: data.period.start,
      end: data.period.end,
      days: data.period.days ?? null,
      range: data.period.range ?? null,
    },
    transactions: data.transactions,
    periodTransactions: data.periodTransactions,
    categories: data.categories,
    accounts: data.accounts,
    debts: data.debts,
    recurring: data.recurring,
    refundPocket: data.refundPocket,
    latestPayslip: options.month ? (payslipMonth ?? data.latestPayslip) : data.latestPayslip,
    monthHistory: data.monthHistory,
    metrics: data.metrics,
    indicators,
    latestImport: latestImport
      ? { documentType: latestImport.documentType, metadata: latestImport.metadata }
      : null,
    twoFactorEnabled: Boolean(user?.twoFactorEnabled),
    snapshots,
  });
}
