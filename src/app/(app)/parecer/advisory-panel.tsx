"use client";

import * as React from "react";
import useSWR from "swr";
import {
  AlertTriangle,
  ArrowDownRight,
  BadgePercent,
  CircleDollarSign,
  Landmark,
  Loader2,
  LockKeyhole,
  PieChart,
  Printer,
  RefreshCw,
  ShieldCheck,
  Sparkles,
  Target,
  TrendingDown,
  Wallet,
} from "lucide-react";
import { Alert } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { AmountValue, MoneyColorLegend } from "@/components/ui/amount-value";
import { getJson } from "@/lib/client";
import { useI18n } from "@/lib/i18n/provider";
import { usePrivacy } from "@/components/privacy/privacy-provider";
import type { MessageKey } from "@/lib/i18n";
import type { AdvisoryReport } from "@/lib/types";
import { cn } from "@/lib/utils";

type AdvisoryResponse = { ok: boolean; report: AdvisoryReport };

const fetcher = (url: string) => getJson<AdvisoryResponse>(url);

const severityVariant = {
  high: "destructive",
  medium: "warning",
  low: "secondary",
} as const;

const severityKey: Record<string, MessageKey> = {
  high: "advisory.severity.high",
  medium: "advisory.severity.medium",
  low: "advisory.severity.low",
};

const levelVariant = {
  1: "destructive",
  2: "warning",
  3: "default",
  4: "success",
} as const;

export function AdvisoryPanel() {
  const { t, locale, formatDate, formatPercent } = useI18n();
  const { formatMoney: formatCurrency } = usePrivacy();
  const { data, error, isLoading, isValidating, mutate } = useSWR<AdvisoryResponse>(
    `/api/advisory?locale=${locale}`,
    fetcher,
    { revalidateOnFocus: true },
  );

  if (isLoading) {
    return (
      <div className="flex h-72 items-center justify-center rounded-2xl border bg-card">
        <Loader2 className="size-6 animate-spin text-muted-foreground" />
      </div>
    );
  }

  if (error || !data?.report) {
    return (
      <div className="space-y-4">
        <h1 className="text-2xl font-semibold tracking-tight">{t("advisory.pageTitle")}</h1>
        <Alert variant="destructive" title={t("advisory.loadErrorTitle")}>
          {t("advisory.loadErrorText")}
        </Alert>
        <Button variant="outline" onClick={() => mutate()}>
          <RefreshCw className="size-4" /> {t("advisory.retry")}
        </Button>
      </div>
    );
  }

  const report = data.report;
  const { diagnosis, leaks, debtPlan, investments } = report;
  const generatedAt = formatDate(report.generatedAt, { dateStyle: "short", timeStyle: "short" });
  const perMonth = locale === "en-US" ? "/month" : "/mês";
  const perYear = locale === "en-US" ? "/year" : "/ano";

  return (
    <div className="space-y-6">
      <div className="print-only mb-4 hidden">
        <h1 className="text-xl font-semibold">{t("advisory.printTitle")}</h1>
        <p className="text-xs text-muted-foreground">
          {t("advisory.generatedAt", { date: generatedAt })}
        </p>
      </div>

      <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <div className="flex flex-wrap items-center gap-2">
            <h1 className="text-2xl font-semibold tracking-tight sm:text-3xl">
              {t("advisory.pageTitle")}
            </h1>
            <Badge variant="success" className="gap-1">
              <Sparkles className="size-3" /> {t("advisory.realtimeBadge")}
            </Badge>
            <Badge variant="outline" className="gap-1">
              <LockKeyhole className="size-3" /> {t("advisory.sanitizedBadge")}
            </Badge>
          </div>
          <p className="mt-1 max-w-3xl text-sm text-muted-foreground">{t("advisory.pageSubtitle")}</p>
          <p className="mt-1 text-[11px] text-muted-foreground">
            {t("advisory.generatedLine", {
              date: generatedAt,
              selic: formatPercent(report.indicators.selicAnnual, 2),
              cdi: formatPercent(report.indicators.cdiAnnual, 2),
              source: report.indicators.source === "bcb" ? "BCB" : t("investments.sourceFallback"),
            })}
          </p>
        </div>
        <div className="print-hide flex gap-2">
          <Button variant="outline" size="sm" onClick={() => mutate()} disabled={isValidating}>
            {isValidating ? <Loader2 className="size-3.5 animate-spin" /> : <RefreshCw className="size-3.5" />}
            {t("advisory.recalculate")}
          </Button>
          <Button size="sm" onClick={() => window.print()}>
            <Printer className="size-3.5" /> {t("advisory.exportPrint")}
          </Button>
        </div>
      </div>

      <section className="space-y-3">
        <h2 className="text-sm font-semibold uppercase tracking-wider text-muted-foreground">
          {t("advisory.section.diagnosis")}
        </h2>
        <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
          <MetricCard
            icon={Wallet}
            label={t("advisory.metric.netRealIncome")}
            value={<AmountValue value={diagnosis.netRealIncome} transactionType="INCOME" className="text-lg" />}
            hint={
              diagnosis.importedDocument === "PAYSLIP"
                ? t("advisory.metric.hintPayslip")
                : t("advisory.metric.hintTransactions")
            }
          />
          <MetricCard
            icon={CircleDollarSign}
            label={t("advisory.metric.freeCashFlow")}
            value={<AmountValue value={diagnosis.freeCashFlow} mode="signed" className="text-lg" />}
            hint={t("advisory.metric.hintSavingsRate", {
              rate: formatPercent(diagnosis.savingsRate, 1),
            })}
          />
          <MetricCard
            icon={Landmark}
            label={t("advisory.metric.totalDebt")}
            value={<AmountValue value={diagnosis.totalDebt} mode="debt" className="text-lg" />}
            hint={t("advisory.metric.hintDebtIncome", {
              pct: formatPercent(diagnosis.debtToAnnualIncome, 1),
            })}
          />
          <MetricCard
            icon={ShieldCheck}
            label={t("advisory.metric.netWorth")}
            value={<AmountValue value={diagnosis.netWorth} mode="signed" className="text-lg" />}
            hint={t("advisory.metric.hintEmergencyMonths", {
              months: diagnosis.emergencyMonths.toFixed(1),
            })}
          />
          <MetricCard
            icon={TrendingDown}
            label={t("advisory.metric.personalExpenses")}
            value={<AmountValue value={diagnosis.personalExpenses} transactionType="EXPENSE" className="text-lg" />}
            hint={t("advisory.metric.hintPersonal")}
          />
          <MetricCard
            icon={PieChart}
            label={t("advisory.metric.corporateExpenses")}
            value={<AmountValue value={diagnosis.corporateExpenses} transactionType="EXPENSE" className="text-lg" />}
            hint={t("advisory.metric.hintCorporate", {
              value: formatCurrency(diagnosis.reimbursementsPending),
            })}
          />
          <MetricCard
            icon={Target}
            label={t("advisory.metric.reservePocket")}
            value={<AmountValue value={diagnosis.emergencyFund} mode="signed" className="text-lg" />}
            hint={t("advisory.metric.hintReserve")}
          />
          <MetricCard
            icon={BadgePercent}
            label={t("advisory.metric.cdiNet")}
            value={
              <span className="tabular-nums">
                {formatPercent(investments.cdiNetMonthly, 2)}{" "}
                {locale === "en-US" ? "per month" : "a.m."}
              </span>
            }
            hint={`${formatPercent(investments.cdiNetAnnual, 2)} ${locale === "en-US" ? "p.a." : "a.a."}`}
          />
        </div>
      </section>

      <section className="space-y-3">
        <h2 className="text-sm font-semibold uppercase tracking-wider text-muted-foreground">
          {t("advisory.section.leaks")}
        </h2>
        {leaks.length === 0 ? (
          <Alert variant="success" title={t("advisory.noLeaksTitle")}>
            {t("advisory.noLeaksText")}
          </Alert>
        ) : (
          <div className="grid gap-3 lg:grid-cols-2">
            {leaks.map((leak) => (
              <Card key={leak.id} className="print-card">
                <CardContent className="p-4">
                  <div className="flex items-start justify-between gap-3">
                    <div className="flex items-start gap-2">
                      <span
                        className={cn(
                          "mt-0.5 flex size-8 shrink-0 items-center justify-center rounded-lg",
                          leak.severity === "high"
                            ? "bg-red-500/10 text-red-600 dark:text-red-400"
                            : leak.severity === "medium"
                              ? "bg-amber-500/10 text-amber-600 dark:text-amber-400"
                              : "bg-slate-500/10 text-slate-600 dark:text-slate-300",
                        )}
                      >
                        <AlertTriangle className="size-4" />
                      </span>
                      <div>
                        <p className="text-sm font-semibold">{leak.title}</p>
                        <p className="mt-1 text-xs leading-relaxed text-muted-foreground">
                          {leak.description}
                        </p>
                      </div>
                    </div>
                    <Badge variant={severityVariant[leak.severity]}>
                      {t(severityKey[leak.severity] ?? "advisory.severity.low")}
                    </Badge>
                  </div>
                  <div className="mt-3 flex items-center justify-between gap-3 rounded-lg bg-muted/40 px-3 py-2">
                    <span className="text-[11px] text-muted-foreground">
                      {t("advisory.estimatedImpact")}
                    </span>
                    <AmountValue
                      value={leak.amount}
                      transactionType="EXPENSE"
                      className="text-sm"
                    />
                  </div>
                  <p className="mt-2 text-[11px] leading-relaxed text-muted-foreground">
                    <strong className="text-foreground">{t("advisory.actionLabel")}</strong>{" "}
                    {leak.recommendation}
                  </p>
                </CardContent>
              </Card>
            ))}
          </div>
        )}
      </section>

      <section className="space-y-3">
        <h2 className="text-sm font-semibold uppercase tracking-wider text-muted-foreground">
          {t("advisory.section.debtPlan")}
        </h2>
        <div className="grid gap-3 lg:grid-cols-2">
          {debtPlan.steps.map((step) => (
            <Card key={step.order} className="print-card">
              <CardContent className="flex items-start gap-3 p-4">
                <span className="flex size-8 shrink-0 items-center justify-center rounded-full bg-primary text-xs font-semibold text-primary-foreground">
                  {step.order}
                </span>
                <div>
                  <p className="text-sm font-semibold">{step.title}</p>
                  <p className="mt-1 text-xs leading-relaxed text-muted-foreground">{step.description}</p>
                  <p className="mt-2 text-[11px] font-medium text-emerald-700 dark:text-emerald-300">
                    {step.impact}
                  </p>
                  <p className="mt-1 flex flex-wrap items-center gap-1 text-[10px] text-muted-foreground">
                    {t("advisory.referenceValue", { value: formatCurrency(step.amount) })}
                  </p>
                </div>
              </CardContent>
            </Card>
          ))}
        </div>

        <Card className="print-card">
          <CardHeader>
            <CardTitle className="flex items-center gap-2">
              <ArrowDownRight className="size-4 text-primary" /> {t("advisory.avalancheTitle")}
            </CardTitle>
            <CardDescription>{t("advisory.avalancheDesc")}</CardDescription>
          </CardHeader>
          <CardContent>
            <MoneyColorLegend className="mb-2" testId="advisory-money-legend" />
            <div className="scroll-thin overflow-x-auto">
              <table className="w-full min-w-[980px] text-left text-xs">
                <thead>
                  <tr className="border-b text-[10px] uppercase tracking-wider text-muted-foreground">
                    <th className="px-2 py-2 font-medium">#</th>
                    <th className="px-2 py-2 font-medium">{t("advisory.table.debt")}</th>
                    <th className="px-2 py-2 font-medium">{t("advisory.table.level")}</th>
                    <th className="px-2 py-2 text-right font-medium">{t("advisory.table.cetMonthly")}</th>
                    <th className="px-2 py-2 text-right font-medium">{t("advisory.table.cetAnnual")}</th>
                    <th className="px-2 py-2 text-right font-medium">{t("advisory.table.spread")}</th>
                    <th className="px-2 py-2 text-right font-medium">{t("advisory.table.present")}</th>
                    <th className="px-2 py-2 text-right font-medium">{t("advisory.table.future")}</th>
                    <th className="px-2 py-2 text-right font-medium">{t("advisory.table.income")}</th>
                    <th className="px-2 py-2 text-right font-medium">{t("advisory.table.monthlyInterest")}</th>
                  </tr>
                </thead>
                <tbody>
                  {debtPlan.classification.avalanche.map((item) => (
                    <tr key={item.id} className="border-b border-border/60 last:border-0">
                      <td className="px-2 py-2.5 font-semibold">{item.avalancheOrder}</td>
                      <td className="max-w-[220px] px-2 py-2.5">
                        <p className="truncate font-medium">{item.name}</p>
                        <p className="text-[10px] text-muted-foreground">{item.classification}</p>
                      </td>
                      <td className="px-2 py-2.5">
                        <Badge variant={levelVariant[item.level]}>{item.level}</Badge>
                      </td>
                      <td className="px-2 py-2.5 text-right font-semibold tabular-nums">
                        {formatPercent(item.cetMonthly, 2)}
                      </td>
                      <td className="px-2 py-2.5 text-right tabular-nums text-muted-foreground">
                        {formatPercent(item.cetAnnual, 2)}
                      </td>
                      <td
                        className={cn(
                          "px-2 py-2.5 text-right tabular-nums",
                          item.spreadMonthly > 0
                            ? "text-red-600 dark:text-red-400"
                            : "text-emerald-700 dark:text-emerald-400",
                        )}
                      >
                        {formatPercent(item.spreadMonthly, 2)}
                      </td>
                      <td className="px-2 py-2.5 text-right">
                        <AmountValue
                          value={item.presentBalance}
                          mode="debt"
                          className="justify-end text-xs"
                        />
                      </td>
                      <td className="px-2 py-2.5 text-right">
                        <AmountValue
                          value={item.futureBalance}
                          mode="debt"
                          className="justify-end text-xs"
                        />
                      </td>
                      <td className="px-2 py-2.5 text-right tabular-nums">
                        {formatPercent(item.incomeCommitment, 1)}
                      </td>
                      <td className="px-2 py-2.5 text-right">
                        <AmountValue
                          value={item.monthlyInterestCost}
                          transactionType="EXPENSE"
                          className="justify-end text-xs"
                        />
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </CardContent>
        </Card>

        <div className="grid gap-3 lg:grid-cols-2">
          {debtPlan.classification.items.map((item) => (
            <Card key={`detail-${item.id}`} className="print-card">
              <CardHeader className="pb-2">
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <CardTitle className="text-sm">{item.name}</CardTitle>
                    <CardDescription>{item.levelLabel}</CardDescription>
                  </div>
                  <Badge variant={levelVariant[item.level]}>
                    {t("advisory.levelN", { n: item.level })}
                  </Badge>
                </div>
              </CardHeader>
              <CardContent className="space-y-2">
                <div className="grid grid-cols-3 gap-2 text-[10px]">
                  <MiniStat
                    label={t("advisory.mini.cetMonthly")}
                    value={formatPercent(item.cetMonthly, 2)}
                  />
                  <MiniStat
                    label={t("advisory.mini.spread")}
                    value={formatPercent(item.spreadMonthly, 2)}
                  />
                  <MiniStat
                    label={t("advisory.mini.commitment")}
                    value={formatPercent(item.incomeCommitment, 1)}
                  />
                </div>
                {item.recommendations.map((recommendation) => (
                  <p key={recommendation} className="text-[11px] leading-relaxed text-muted-foreground">
                    • {recommendation}
                  </p>
                ))}
                {item.alerts.map((alert) => (
                  <p
                    key={alert}
                    className="rounded-lg bg-amber-500/10 px-2 py-1.5 text-[11px] leading-relaxed text-amber-800 dark:text-amber-200"
                  >
                    {alert}
                  </p>
                ))}
              </CardContent>
            </Card>
          ))}
        </div>
      </section>

      <section className="space-y-3">
        <h2 className="text-sm font-semibold uppercase tracking-wider text-muted-foreground">
          {t("advisory.section.investments")}
        </h2>
        <Alert variant="info" title={t("advisory.recommendationTitle")}>
          {investments.recommendation}
        </Alert>
        <div className="grid gap-4 lg:grid-cols-3">
          {investments.phases.map((phase) => (
            <Card key={phase.phase} className="print-card flex flex-col">
              <CardHeader className="pb-3">
                <div className="flex items-center justify-between">
                  <Badge
                    variant={
                      phase.phase === 1 ? "destructive" : phase.phase === 2 ? "warning" : "success"
                    }
                  >
                    {t("investments.phaseN", { n: phase.phase })}
                  </Badge>
                  <span className="text-[10px] text-muted-foreground">{phase.horizon}</span>
                </div>
                <CardTitle className="mt-2 text-sm leading-snug">{phase.title}</CardTitle>
                <CardDescription>{phase.objective}</CardDescription>
              </CardHeader>
              <CardContent className="flex flex-1 flex-col gap-3">
                <div className="grid grid-cols-2 gap-2 text-[11px]">
                  <MiniStat
                    label={t("advisory.mini.target")}
                    value={
                      phase.targetAmount > 0 ? (
                        <AmountValue
                          value={phase.targetAmount}
                          mode="informative"
                          className="text-[11px]"
                        />
                      ) : (
                        t("advisory.mini.freeTarget")
                      )
                    }
                  />
                  <MiniStat
                    label={t("advisory.mini.monthlyContribution")}
                    value={
                      <AmountValue
                        value={phase.monthlyContribution}
                        mode="informative"
                        className="text-[11px]"
                      />
                    }
                  />
                  <MiniStat
                    label={t("advisory.mini.estimatedTime")}
                    value={
                      phase.monthsToTarget === null
                        ? t("advisory.mini.noCashflow")
                        : phase.monthsToTarget === 0
                          ? t("advisory.mini.reached")
                          : t("advisory.mini.months", { n: phase.monthsToTarget })
                    }
                  />
                  <MiniStat
                    label={t("advisory.mini.netCdi")}
                    value={`${formatPercent(investments.cdiNetMonthly, 2)} ${
                      locale === "en-US" ? "per month" : "a.m."
                    }`}
                  />
                </div>
                <p className="text-[11px] leading-relaxed text-muted-foreground">{phase.rationale}</p>
                <div className="space-y-2">
                  {phase.products.map((product) => (
                    <div key={product.name} className="rounded-lg border bg-muted/20 p-2.5">
                      <p className="text-[11px] font-semibold">{product.name}</p>
                      <p className="text-[10px] text-muted-foreground">
                        {product.liquidity} · {product.risk}
                      </p>
                      <p className="mt-1 inline-flex flex-wrap items-center gap-1 text-[10px]">
                        <AmountValue
                          value={product.expectedMonthly}
                          transactionType="INCOME"
                          className="text-[10px]"
                        />
                        <span className="text-muted-foreground">{perMonth} ·</span>
                        <AmountValue
                          value={product.expectedAnnual}
                          transactionType="INCOME"
                          className="text-[10px]"
                        />
                        <span className="text-muted-foreground">{perYear}</span>
                      </p>
                      <p className="text-[10px] text-muted-foreground">{product.taxNote}</p>
                    </div>
                  ))}
                </div>
              </CardContent>
            </Card>
          ))}
        </div>
      </section>

      <Alert variant="info" className="text-[11px] print-card">
        <span className="inline-flex items-start gap-1.5">
          <ShieldCheck className="mt-0.5 size-3.5 shrink-0" />
          {report.privacy.notice} {t("advisory.disclaimerExtra")}
        </span>
      </Alert>
    </div>
  );
}

function MetricCard({
  icon: Icon,
  label,
  value,
  hint,
}: {
  icon: React.ComponentType<{ className?: string }>;
  label: string;
  value: React.ReactNode;
  hint?: string;
}) {
  return (
    <Card className="print-card p-4">
      <div className="flex items-center gap-2 text-[10px] uppercase tracking-wider text-muted-foreground">
        <Icon className="size-3.5 text-primary" /> {label}
      </div>
      <div className="mt-1.5 text-lg font-semibold">{value}</div>
      {hint ? <p className="text-[10px] text-muted-foreground">{hint}</p> : null}
    </Card>
  );
}

function MiniStat({ label, value }: { label: string; value: React.ReactNode }) {
  return (
    <div className="rounded-lg bg-muted/40 p-2">
      <p className="text-muted-foreground">{label}</p>
      <div className="mt-0.5 font-semibold">{value}</div>
    </div>
  );
}
