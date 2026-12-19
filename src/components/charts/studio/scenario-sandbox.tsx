"use client";

import * as React from "react";
import {
  Area,
  AreaChart,
  CartesianGrid,
  Legend,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { FlaskConical, Leaf, RotateCcw } from "lucide-react";
import { Button } from "@/components/ui/button";
import { ChartCard } from "@/components/charts/studio/chart-card";
import { useStudioFormat } from "@/components/charts/studio/use-studio-format";
import type { InsightsScenarioSandbox } from "@/lib/finance/chart-dtos";
import { simulateScenario } from "@/lib/finance/scenario-engine";
import { cn } from "@/lib/utils";

/**
 * 9. Simulador de Cenários "E-Se" — 100% client-side em memória. Nenhum
 * slider dispara requisição; nada é persistido ou enviado ao servidor.
 */
export function ScenarioSandbox({ data }: { data: InsightsScenarioSandbox }) {
  const fmt = useStudioFormat();
  const { t } = fmt;
  const [extra, setExtra] = React.useState(data.defaults.extraDebtPayment);
  const [recurringCut, setRecurringCut] = React.useState(data.defaults.recurringCutPercent);
  const [variableCut, setVariableCut] = React.useState(data.defaults.variableCutPercent);
  const [freeze, setFreeze] = React.useState(data.defaults.freezeNewInstallments);
  const nowRef = React.useRef<Date>(new Date());

  const extraMax = fmt.indexMode ? 40 : Math.max(100, Math.round(data.monthlyIncome * 0.4));
  const extraStep = Math.max(1, Math.round(extraMax / 80));

  React.useEffect(() => {
    setExtra(data.defaults.extraDebtPayment);
    setRecurringCut(data.defaults.recurringCutPercent);
    setVariableCut(data.defaults.variableCutPercent);
    setFreeze(data.defaults.freezeNewInstallments);
  }, [data]);

  const result = React.useMemo(
    () =>
      simulateScenario({
        debts: data.debts.map((debt) => ({
          id: debt.id,
          label: debt.label,
          balance: debt.balance,
          monthlyRate: debt.monthlyRate,
          installment: debt.installment,
        })),
        monthlyIncome: data.monthlyIncome,
        monthlyExpenses: data.monthlyExpenses,
        recurringNonEssential: data.recurringNonEssential,
        variableExpenses: data.variableExpenses,
        newInstallmentMonthly: data.newInstallmentMonthly,
        newInstallmentRate: data.newInstallmentRate,
        extraDebtPayment: extra,
        recurringCutPercent: recurringCut,
        variableCutPercent: variableCut,
        freezeNewInstallments: freeze,
        horizonMonths: 24,
        maxMonths: 360,
        now: nowRef.current,
      }),
    [data, extra, recurringCut, variableCut, freeze],
  );

  const chartData = React.useMemo(
    () =>
      result.series.map((point) => ({
        ...point,
        label: fmt.formatMonthLabel(point.month, "short"),
      })),
    [result.series, fmt],
  );

  const reset = () => {
    setExtra(data.defaults.extraDebtPayment);
    setRecurringCut(data.defaults.recurringCutPercent);
    setVariableCut(data.defaults.variableCutPercent);
    setFreeze(data.defaults.freezeNewInstallments);
  };

  const summary = t("insights.scenario.summary", {
    months: result.monthsSaved,
    saved: fmt.money(result.interestSaved),
    freed: fmt.money(result.monthlyFreedCash),
  });

  const table = {
    columns: [
      t("insights.table.month"),
      t("insights.scenario.baseline"),
      t("insights.scenario.optimized"),
    ],
    rows: result.series.map((point) => [
      fmt.formatMonthLabel(point.month, "short"),
      fmt.money(point.baselineDebt),
      fmt.money(point.optimizedDebt),
    ]),
  };

  const freedomText =
    result.optimizedMonths === null
      ? t("insights.scenario.noFreedom")
      : result.optimizedMonths === 0
        ? t("insights.scenario.freedomNow")
        : result.freedomDate
          ? fmt.formatDate(result.freedomDate, { month: "short", year: "numeric" })
          : "—";

  return (
    <ChartCard
      id="scenarioSandbox"
      title={t("insights.scenario.title")}
      description={t("insights.scenario.description")}
      summary={summary}
      processing="local"
      table={table}
      actions={
        <Button
          type="button"
          size="sm"
          variant="outline"
          className="h-8 gap-1.5 text-[11px]"
          onClick={reset}
          data-testid="scenario-reset"
        >
          <RotateCcw className="size-3.5" aria-hidden="true" />
          {t("insights.scenario.reset")}
        </Button>
      }
    >
      <div data-testid="scenario-sandbox" className="space-y-4">
        <div
          data-testid="scenario-local-banner"
          className="flex items-center gap-2 rounded-xl border border-emerald-500/30 bg-emerald-500/10 px-3 py-2 text-[11px] font-medium text-emerald-800 dark:text-emerald-200"
        >
          <Leaf className="size-3.5 shrink-0" aria-hidden="true" />
          {t("insights.scenario.localBanner")}
        </div>

        <div className="grid gap-3 sm:grid-cols-2">
          <label className="space-y-1 rounded-xl border bg-muted/20 p-3 text-[11px]">
            <span className="flex items-center justify-between gap-2 font-medium">
              <span>{t("insights.scenario.extraLabel")}</span>
              <span className="tabular-nums text-primary">{fmt.money(extra)}</span>
            </span>
            <input
              type="range"
              min={0}
              max={extraMax}
              step={extraStep}
              value={extra}
              onChange={(event) => setExtra(Number(event.target.value))}
              data-testid="scenario-extra"
              aria-valuetext={fmt.money(extra)}
              className="w-full accent-emerald-600"
            />
          </label>

          <label className="space-y-1 rounded-xl border bg-muted/20 p-3 text-[11px]">
            <span className="flex items-center justify-between gap-2 font-medium">
              <span>{t("insights.scenario.recurringLabel")}</span>
              <span className="tabular-nums text-primary">
                {fmt.stealth ? fmt.maskedNumber : `${Math.round(recurringCut)}%`}
              </span>
            </span>
            <input
              type="range"
              min={0}
              max={100}
              step={5}
              value={recurringCut}
              onChange={(event) => setRecurringCut(Number(event.target.value))}
              data-testid="scenario-recurring-cut"
              className="w-full accent-emerald-600"
            />
          </label>

          <label className="space-y-1 rounded-xl border bg-muted/20 p-3 text-[11px]">
            <span className="flex items-center justify-between gap-2 font-medium">
              <span>{t("insights.scenario.variableLabel")}</span>
              <span className="tabular-nums text-primary">
                {fmt.stealth ? fmt.maskedNumber : `${Math.round(variableCut)}%`}
              </span>
            </span>
            <input
              type="range"
              min={0}
              max={100}
              step={5}
              value={variableCut}
              onChange={(event) => setVariableCut(Number(event.target.value))}
              data-testid="scenario-variable-cut"
              className="w-full accent-emerald-600"
            />
          </label>

          <div className="flex items-center justify-between gap-3 rounded-xl border bg-muted/20 p-3 text-[11px]">
            <div>
              <p className="font-medium">{t("insights.scenario.freezeLabel")}</p>
              <p className="text-[10px] text-muted-foreground">{t("insights.scenario.freezeHint")}</p>
            </div>
            <button
              type="button"
              role="switch"
              aria-checked={freeze}
              aria-label={t("insights.scenario.freezeLabel")}
              onClick={() => setFreeze((value) => !value)}
              data-testid="scenario-freeze"
              className={cn(
                "relative h-6 w-11 shrink-0 rounded-full border transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                freeze ? "border-emerald-600 bg-emerald-600" : "border-border bg-muted",
              )}
            >
              <span
                className={cn(
                  "absolute top-0.5 size-4 rounded-full bg-white shadow transition-all motion-reduce:transition-none",
                  freeze ? "left-6" : "left-0.5",
                )}
              />
            </button>
          </div>
        </div>

        <div className="h-64 w-full min-w-0">
          <ResponsiveContainer width="100%" height="100%">
            <AreaChart data={chartData} margin={{ top: 8, right: 8, left: 0, bottom: 0 }}>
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
                width={58}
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
              <Area
                type="monotone"
                dataKey="baselineDebt"
                name={t("insights.scenario.baseline")}
                stroke="#dc2626"
                strokeWidth={2}
                strokeDasharray="6 4"
                fill="#dc2626"
                fillOpacity={0.06}
                isAnimationActive={!fmt.reducedMotion}
              />
              <Area
                type="monotone"
                dataKey="optimizedDebt"
                name={t("insights.scenario.optimized")}
                stroke="#059669"
                strokeWidth={2.5}
                fill="#059669"
                fillOpacity={0.16}
                isAnimationActive={!fmt.reducedMotion}
              />
            </AreaChart>
          </ResponsiveContainer>
        </div>

        <div className="grid grid-cols-2 gap-2 text-[11px] sm:grid-cols-4">
          <div className="rounded-xl border bg-muted/20 p-2.5">
            <p className="text-[10px] text-muted-foreground">{t("insights.scenario.monthsSaved")}</p>
            <p className="mt-0.5 text-base font-semibold tabular-nums text-emerald-700 dark:text-emerald-300" data-testid="scenario-months-saved">
              {result.monthsSaved}
            </p>
          </div>
          <div className="rounded-xl border bg-muted/20 p-2.5">
            <p className="text-[10px] text-muted-foreground">{t("insights.scenario.interestSaved")}</p>
            <p className="mt-0.5 text-base font-semibold tabular-nums text-emerald-700 dark:text-emerald-300" data-testid="scenario-interest-saved">
              {fmt.money(result.interestSaved)}
            </p>
          </div>
          <div className="rounded-xl border bg-muted/20 p-2.5">
            <p className="text-[10px] text-muted-foreground">{t("insights.scenario.freedCash")}</p>
            <p className="mt-0.5 text-base font-semibold tabular-nums" data-testid="scenario-freed-cash">
              {fmt.money(result.monthlyFreedCash)}
            </p>
          </div>
          <div className="rounded-xl border bg-muted/20 p-2.5">
            <p className="text-[10px] text-muted-foreground">{t("insights.scenario.freedomDate")}</p>
            <p className="mt-0.5 text-base font-semibold" data-testid="scenario-freedom-date">
              {freedomText}
            </p>
          </div>
        </div>

        <p className="flex items-start gap-1.5 text-[10px] text-muted-foreground">
          <FlaskConical className="mt-0.5 size-3 shrink-0" aria-hidden="true" />
          {t("insights.scenario.methodNote")}
        </p>
      </div>
    </ChartCard>
  );
}
