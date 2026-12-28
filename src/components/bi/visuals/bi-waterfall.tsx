"use client";

import * as React from "react";
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { AlertTriangle, CheckCircle2 } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { useI18n } from "@/lib/i18n/provider";
import { FINANCE_CHART_COLORS } from "@/lib/finance/amount-tone";
import type { BiWaterfallStep } from "@/lib/bi/engine";
import { useBiFilters } from "../bi-filter-provider";
import { BiDataTable, BiTooltipCard, useBiFormat } from "../bi-primitives";
import { BiWidgetFrame } from "../bi-widget-frame";

const STEP_LABEL_KEYS = {
  opening: "bi.waterfall.opening",
  income: "bi.waterfall.income",
  fixed: "bi.waterfall.fixed",
  variable: "bi.waterfall.variable",
  charges: "bi.waterfall.charges",
  transfers: "bi.waterfall.transfers",
  closing: "bi.waterfall.closing",
} as const;

function stepColor(step: BiWaterfallStep): string {
  if (step.key === "income") return FINANCE_CHART_COLORS.income;
  if (step.key === "fixed") return "#be123c";
  if (step.key === "variable") return FINANCE_CHART_COLORS.expense;
  if (step.key === "charges") return "#f97316";
  if (step.key === "transfers") return FINANCE_CHART_COLORS.transfer;
  return "#64748b";
}

export function BiWaterfallWidget() {
  const { t } = useI18n();
  const { model, toggleCrossFilter } = useBiFilters();
  const { privacy, money, compact, share } = useBiFormat();
  const [includeTransfers, setIncludeTransfers] = React.useState(true);
  const waterfall = model.waterfall;

  const steps = waterfall.steps.filter((step) => includeTransfers || step.key !== "transfers");
  const values = steps.flatMap((step) => [step.start, step.end, step.key === "opening" || step.key === "closing" ? 0 : step.end]);
  const domainMin = Math.min(0, ...values);
  const domainMax = Math.max(0, ...values);
  const span = Math.max(1e-9, domainMax - domainMin);

  const chartData = steps.map((step) => {
    const lower = step.key === "opening" || step.key === "closing" ? Math.min(0, step.end) : Math.min(step.start, step.end);
    const upper = step.key === "opening" || step.key === "closing" ? Math.max(0, step.end) : Math.max(step.start, step.end);
    return {
      key: step.key,
      name: t(STEP_LABEL_KEYS[step.key]),
      base: lower - domainMin,
      bar: Math.max(0, upper - lower),
      fill: stepColor(step),
      step,
    };
  });
  const stackMax = span;

  const lastMonths = model.monthly.slice(-2);
  const current = lastMonths[1];
  const previous = lastMonths[0];
  const expenseDelta =
    current && previous && previous.expenses > 0
      ? ((current.expenses - previous.expenses) / previous.expenses) * 100
      : null;
  const incomeDelta =
    current && previous && previous.income > 0
      ? ((current.income - previous.income) / previous.income) * 100
      : null;

  const rows = React.useMemo<unknown[][]>(() => {
    return [
      [t("bi.waterfall.title"), t("bi.drillThrough.amount"), t("bi.tooltip.previous")],
      ...steps.map((step) => [
        t(STEP_LABEL_KEYS[step.key]),
        money(step.value),
        `${money(step.start)} → ${money(step.end)}`,
      ]),
    ];
  }, [steps, money, t]);

  const table = (
    <BiDataTable
      columns={[t("bi.waterfall.title"), t("bi.drillThrough.amount"), "Δ"]}
      rows={steps.map((step) => [
        t(STEP_LABEL_KEYS[step.key]),
        money(step.value),
        `${money(step.start)} → ${money(step.end)}`,
      ])}
      caption={privacy.stealth ? privacy.maskedLabel : t("bi.waterfall.subtitle")}
      testId="bi-waterfall-table"
    />
  );

  const exportRows = React.useCallback(() => rows, [rows]);

  return (
    <BiWidgetFrame
      id="waterfall"
      exportId="biWaterfall"
      title={t("bi.waterfall.title")}
      subtitle={t("bi.waterfall.subtitle")}
      table={table}
      exportRows={exportRows}
      bodyClassName="flex flex-col gap-2 overflow-hidden"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <Badge
          variant={waterfall.balanced ? "success" : "destructive"}
          className="gap-1 text-[10px]"
          data-testid="bi-waterfall-balanced"
        >
          {waterfall.balanced ? (
            <CheckCircle2 className="size-3" aria-hidden="true" />
          ) : (
            <AlertTriangle className="size-3" aria-hidden="true" />
          )}
          {waterfall.balanced ? t("bi.waterfall.balanced") : t("bi.waterfall.unbalanced")}
        </Badge>
        <label className="flex cursor-pointer items-center gap-1.5 text-[10px] text-muted-foreground">
          <input
            type="checkbox"
            checked={includeTransfers}
            onChange={(event) => setIncludeTransfers(event.target.checked)}
            data-testid="bi-waterfall-toggle-transfers"
          />
          {t("bi.waterfall.includeTransfers")}
          {waterfall.transferCount > 0 ? (
            <span className="tabular-nums">({waterfall.transferCount})</span>
          ) : null}
        </label>
      </div>

      <div className="min-h-0 flex-1" data-testid="bi-waterfall-chart">
        <div className="h-full min-h-[180px] w-full">
          <ResponsiveContainer width="100%" height="100%">
            <BarChart data={chartData} margin={{ top: 8, right: 8, left: 0, bottom: 0 }}>
              <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="hsl(var(--border))" opacity={0.45} />
              <XAxis
                dataKey="name"
                tick={{ fontSize: 9 }}
                interval={0}
                tickLine={false}
                axisLine={false}
                height={36}
                tickFormatter={(value: string) => (value.length > 16 ? `${value.slice(0, 15)}…` : value)}
              />
              <YAxis
                width={52}
                tick={{ fontSize: 9 }}
                tickLine={false}
                axisLine={false}
                domain={[0, stackMax]}
                tickFormatter={(value: number) => compact(domainMin + Number(value))}
              />
              <Tooltip
                cursor={{ fill: "hsl(var(--muted) / 0.3)" }}
                content={(props) => {
                  if (!props.active || !props.payload?.length) return null;
                  const item = props.payload[0]!.payload as (typeof chartData)[number];
                  const step = item.step;
                  const isExpense = step.key === "fixed" || step.key === "variable" || step.key === "charges";
                  const sharePercent =
                    isExpense && waterfall.fixedExpenses + waterfall.variableExpenses + waterfall.charges > 0
                      ? (step.value /
                          (waterfall.fixedExpenses + waterfall.variableExpenses + waterfall.charges)) *
                        100
                      : undefined;
                  return (
                    <BiTooltipCard
                      title={item.name}
                      value={money(step.value)}
                      sharePercent={sharePercent}
                      deltaPercent={
                        privacy.stealth
                          ? null
                          : isExpense
                            ? expenseDelta
                            : step.key === "income"
                              ? incomeDelta
                              : null
                      }
                      trend={model.monthly.map((month) => (isExpense ? month.expenses : month.income))}
                      color={item.fill}
                      testId="bi-waterfall-tooltip"
                    />
                  );
                }}
              />
              <Bar dataKey="base" stackId="wf" fill="transparent" isAnimationActive={false} />
              <Bar
                dataKey="bar"
                stackId="wf"
                isAnimationActive={false}
                radius={[4, 4, 0, 0]}
                onClick={(entry: any) => {
                  const key = entry?.key as BiWaterfallStep["key"] | undefined;
                  const native = entry?.event as React.MouseEvent | undefined;
                  const multi = Boolean(native?.ctrlKey || native?.metaKey);
                  if (key === "income") toggleCrossFilter("type", "INCOME", multi);
                  else if (key === "transfers") toggleCrossFilter("type", "TRANSFER", multi);
                }}
              >
                {chartData.map((entry) => (
                  <Cell
                    key={entry.key}
                    fill={entry.fill}
                    cursor={entry.key === "income" || entry.key === "transfers" ? "pointer" : "default"}
                  />
                ))}
              </Bar>
            </BarChart>
          </ResponsiveContainer>
        </div>
      </div>

      <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[10px] text-muted-foreground print-hide">
        <span className="tabular-nums">
          {t("bi.waterfall.opening")}: <strong>{money(waterfall.opening)}</strong>
        </span>
        <span className="tabular-nums">
          {t("bi.waterfall.closing")}: <strong>{money(waterfall.closing)}</strong>
        </span>
        {!privacy.stealth ? (
          <span className="tabular-nums">
            {share(model.totals.savingsRatePercent, 1)}
          </span>
        ) : null}
      </div>
    </BiWidgetFrame>
  );
}
