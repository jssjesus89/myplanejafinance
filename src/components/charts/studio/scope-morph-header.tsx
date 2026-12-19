"use client";

import * as React from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import {
  Bar,
  BarChart,
  CartesianGrid,
  Legend,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { Layers, TriangleAlert } from "lucide-react";
import { ChartCard } from "@/components/charts/studio/chart-card";
import { useStudioFormat } from "@/components/charts/studio/use-studio-format";
import type { InsightsScopeMorph, ScopeView } from "@/lib/finance/chart-dtos";
import { cn } from "@/lib/utils";

const SCOPE_TABS: ScopeView[] = ["all", "personal", "professional"];

/**
 * 6. Lente Morfológica: Pessoal × Profissional × Total sincronizada à URL
 * (`?scopeView=all|personal|professional`), recalculando KPIs e gráfico.
 */
export function ScopeMorphHeader({ data }: { data: InsightsScopeMorph }) {
  const fmt = useStudioFormat();
  const { t } = fmt;
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const [pending, startTransition] = React.useTransition();

  const selectScope = (scope: ScopeView) => {
    const params = new URLSearchParams(searchParams?.toString() ?? "");
    params.set("scopeView", scope);
    startTransition(() => {
      router.replace(`${pathname}?${params.toString()}`, { scroll: false });
    });
  };

  const active = data.totals[data.active];
  const chartData = data.monthly.map((month) => ({
    month: month.month,
    label: fmt.formatMonthLabel(month.month, "short"),
    incomePersonal: month.incomePersonal,
    incomeProfessional: month.incomeProfessional,
    expensePersonal: month.expensePersonal,
    expenseProfessional: month.expenseProfessional,
    hasSnapshot: month.hasSnapshot,
  }));

  const summary = t("insights.scope.summary", {
    scope: t(`insights.scope.tabs.${data.active}`),
    income: fmt.money(active.income),
    expenses: fmt.money(active.expenses),
    net: fmt.money(active.net),
  });

  const table = {
    columns: [
      t("insights.table.month"),
      t("insights.table.snapshot"),
      t("insights.scope.incomePersonal"),
      t("insights.scope.incomeProfessional"),
      t("insights.scope.expensePersonal"),
      t("insights.scope.expenseProfessional"),
    ],
    rows: data.monthly.map((month) => [
      fmt.formatMonthLabel(month.month, "short"),
      month.hasSnapshot ? t("insights.scope.snapshotComplete") : t("insights.scope.snapshotGap"),
      fmt.money(month.incomePersonal),
      fmt.money(month.incomeProfessional),
      fmt.money(month.expensePersonal),
      fmt.money(month.expenseProfessional),
    ]),
  };

  const gapMonths = data.monthly.filter((month) => !month.hasSnapshot);

  return (
    <ChartCard
      id="scopeMorph"
      title={t("insights.scope.title")}
      description={t("insights.scope.description")}
      summary={summary}
      processing="server"
      table={table}
    >
      <div
        data-testid="scope-morph-header"
        aria-busy={pending}
        className={cn("space-y-4 transition-opacity", pending && "opacity-60")}
      >
        <div
          role="tablist"
          aria-label={t("insights.scope.tabsLabel")}
          className="inline-flex flex-wrap gap-1 rounded-xl border bg-muted/30 p-1"
        >
          {SCOPE_TABS.map((scope) => (
            <button
              key={scope}
              type="button"
              role="tab"
              aria-selected={data.active === scope}
              aria-pressed={data.active === scope}
              onClick={() => selectScope(scope)}
              data-testid={`scope-morph-tab-${scope}`}
              className={cn(
                "rounded-lg px-3 py-1.5 text-[11px] font-medium transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring motion-reduce:transition-none",
                data.active === scope
                  ? "bg-primary text-primary-foreground shadow-sm"
                  : "text-muted-foreground hover:bg-accent hover:text-foreground",
              )}
            >
              {t(`insights.scope.tabs.${scope}`)}
            </button>
          ))}
        </div>

        <div className="grid gap-2 sm:grid-cols-3">
          <div className="rounded-xl border bg-emerald-500/5 p-3">
            <p className="text-[10px] uppercase tracking-wider text-muted-foreground">
              {t("insights.scope.income")}
            </p>
            <p className="mt-1 text-lg font-semibold tabular-nums money-in" data-testid="scope-morph-income">
              {fmt.money(active.income)}
            </p>
          </div>
          <div className="rounded-xl border bg-rose-500/5 p-3">
            <p className="text-[10px] uppercase tracking-wider text-muted-foreground">
              {t("insights.scope.expenses")}
            </p>
            <p className="mt-1 text-lg font-semibold tabular-nums money-out" data-testid="scope-morph-expenses">
              {fmt.money(active.expenses)}
            </p>
          </div>
          <div className="rounded-xl border bg-muted/30 p-3">
            <p className="text-[10px] uppercase tracking-wider text-muted-foreground">
              {t("insights.scope.net")}
            </p>
            <p
              className={cn(
                "mt-1 text-lg font-semibold tabular-nums",
                active.net >= 0 ? "money-in" : "money-out",
              )}
              data-testid="scope-morph-net"
            >
              {fmt.money(active.net)}
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2 rounded-xl border border-amber-500/25 bg-amber-500/5 px-3 py-2 text-[11px]">
          <Layers className="size-3.5 text-amber-700 dark:text-amber-300" aria-hidden="true" />
          <span className="text-muted-foreground">{t("insights.scope.apparentLabel")}</span>
          <span className="font-semibold tabular-nums">{fmt.money(data.apparentVsReal.apparent)}</span>
          <span className="text-muted-foreground">→</span>
          <span className="text-muted-foreground">{t("insights.scope.realLabel")}</span>
          <span className="font-semibold tabular-nums">{fmt.money(data.apparentVsReal.real)}</span>
          <span className="rounded-full bg-amber-500/15 px-2 py-0.5 text-[10px] font-semibold text-amber-800 dark:text-amber-200">
            {t("insights.scope.deltaLabel", {
              delta: fmt.share(Math.abs(data.apparentVsReal.deltaPercent)),
            })}
          </span>
        </div>

        <div className="h-64 w-full min-w-0">
          <ResponsiveContainer width="100%" height="100%">
            <BarChart data={chartData} margin={{ top: 6, right: 8, left: 0, bottom: 0 }} barGap={1}>
              <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="hsl(var(--border))" />
              <XAxis
                dataKey="label"
                tickLine={false}
                axisLine={false}
                tick={{ fontSize: 10, fill: "hsl(var(--muted-foreground))" }}
              />
              <YAxis
                tickLine={false}
                axisLine={false}
                width={56}
                tick={{ fontSize: 10, fill: "hsl(var(--muted-foreground))" }}
                tickFormatter={(value) => fmt.compact(Number(value))}
              />
              <Tooltip
                formatter={(value: number, name: string) => [fmt.money(Number(value)), name]}
                contentStyle={{
                  borderRadius: 12,
                  borderColor: "hsl(var(--border))",
                  background: "hsl(var(--card))",
                  fontSize: 11,
                }}
              />
              <Legend wrapperStyle={{ fontSize: 10 }} iconType="circle" iconSize={7} />
              <Bar dataKey="incomePersonal" name={t("insights.scope.incomePersonal")} fill="#059669" radius={[3, 3, 0, 0]} maxBarSize={14} isAnimationActive={!fmt.reducedMotion} />
              <Bar dataKey="incomeProfessional" name={t("insights.scope.incomeProfessional")} fill="#34d399" radius={[3, 3, 0, 0]} maxBarSize={14} isAnimationActive={!fmt.reducedMotion} />
              <Bar dataKey="expensePersonal" name={t("insights.scope.expensePersonal")} fill="#dc2626" radius={[3, 3, 0, 0]} maxBarSize={14} isAnimationActive={!fmt.reducedMotion} />
              <Bar dataKey="expenseProfessional" name={t("insights.scope.expenseProfessional")} fill="#fb923c" radius={[3, 3, 0, 0]} maxBarSize={14} isAnimationActive={!fmt.reducedMotion} />
            </BarChart>
          </ResponsiveContainer>
        </div>

        <p className="flex items-start gap-1.5 text-[10px] text-muted-foreground">
          <TriangleAlert className="mt-0.5 size-3 shrink-0 text-amber-600" aria-hidden="true" />
          {gapMonths.length > 0
            ? t("insights.scope.gapLegend", {
                count: gapMonths.length,
                months: gapMonths.map((item) => fmt.formatMonthLabel(item.month, "short")).join(", "),
              })
            : t("insights.scope.noGaps")}
        </p>
      </div>
    </ChartCard>
  );
}
