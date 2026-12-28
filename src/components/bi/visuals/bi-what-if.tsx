"use client";

import * as React from "react";
import {
  CartesianGrid,
  Line,
  LineChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { RotateCcw, SlidersHorizontal } from "lucide-react";
import { Button } from "@/components/ui/button";
import { useI18n } from "@/lib/i18n/provider";
import { useBiFilters } from "../bi-filter-provider";
import { BiDataTable, BiMoney, BiTooltipCard, useBiFormat } from "../bi-primitives";
import { BiWidgetFrame } from "../bi-widget-frame";

export function BiWhatIfWidget() {
  const { t } = useI18n();
  const { model, filters, dataset, setWhatIf, resetWhatIf } = useBiFilters();
  const { privacy, money, compact } = useBiFormat();
  const whatIf = filters.whatIf;
  const projection = model.whatIf;
  const isIndex = privacy.indexMode;
  const hasDebts = dataset.debts.length > 0;
  const extraMax = Math.max(
    isIndex ? 200 : 3000,
    Math.ceil(whatIf.extraDebtPayment / (isIndex ? 5 : 50)) * (isIndex ? 5 : 50),
  );
  const extraStep = isIndex ? 5 : 50;

  const exportRows = React.useCallback((): unknown[][] => {
    return [
      [t("bi.whatIf.title"), t("bi.drillThrough.amount")],
      [t("bi.whatIf.variableCut"), privacy.stealth ? privacy.maskedNumber : `${whatIf.variableCutPercent}%`],
      [t("bi.whatIf.extraDebt"), money(whatIf.extraDebtPayment)],
      [t("bi.whatIf.incomeChange"), privacy.stealth ? privacy.maskedNumber : `${whatIf.incomeChangePercent}%`],
      [t("bi.whatIf.baseFcf"), money(projection.baseMonthlyFreeCashFlow)],
      [t("bi.whatIf.projectedFcf"), money(projection.projectedMonthlyFreeCashFlow)],
      [
        t("bi.whatIf.debtMonths"),
        projection.projectedDebtMonths === null
          ? t("bi.whatIf.never")
          : t("bi.whatIf.months", { count: projection.projectedDebtMonths }),
      ],
      [t("bi.whatIf.interest"), money(projection.projectedDebtInterest)],
    ];
  }, [money, privacy.maskedNumber, privacy.stealth, projection, t, whatIf]);

  const table = (
    <BiDataTable
      columns={[t("bi.whatIf.title"), t("bi.drillThrough.amount")]}
      rows={[
        [t("bi.whatIf.baseFcf"), money(projection.baseMonthlyFreeCashFlow)],
        [t("bi.whatIf.projectedFcf"), money(projection.projectedMonthlyFreeCashFlow)],
        [
          t("bi.whatIf.debtMonths"),
          projection.baseDebtMonths === null
            ? t("bi.whatIf.never")
            : t("bi.whatIf.months", { count: projection.baseDebtMonths }),
        ],
        [
          t("bi.whatIf.debtMonths") + " · " + t("bi.whatIf.scenario"),
          projection.projectedDebtMonths === null
            ? t("bi.whatIf.never")
            : t("bi.whatIf.months", { count: projection.projectedDebtMonths }),
        ],
        [t("bi.whatIf.interest"), money(projection.projectedDebtInterest)],
      ]}
      testId="bi-whatif-table"
    />
  );

  const sliderLabel = (value: string) => (privacy.stealth ? privacy.maskedNumber : value);

  return (
    <BiWidgetFrame
      id="whatIf"
      exportId="biWhatIf"
      title={t("bi.whatIf.title")}
      subtitle={t("bi.whatIf.subtitle")}
      exportRows={exportRows}
      table={table}
      bodyClassName="flex flex-col gap-2 overflow-auto"
      actions={
        <Button
          type="button"
          size="icon"
          variant="ghost"
          className="size-7"
          onClick={resetWhatIf}
          aria-label={t("bi.whatIf.reset")}
          title={t("bi.whatIf.reset")}
          data-testid="bi-whatif-reset"
        >
          <RotateCcw className="size-3.5" aria-hidden="true" />
        </Button>
      }
    >
      <div className="grid gap-2" data-testid="bi-whatif">
        <label className="space-y-1 rounded-xl border border-border/60 bg-background/50 p-2 text-[10px]">
          <span className="flex items-center justify-between gap-2 font-medium">
            <span>{t("bi.whatIf.variableCut")}</span>
            <span className="tabular-nums text-muted-foreground">
              {sliderLabel(`${whatIf.variableCutPercent}%`)}
            </span>
          </span>
          <input
            type="range"
            min={0}
            max={100}
            step={5}
            value={whatIf.variableCutPercent}
            onChange={(event) => setWhatIf({ variableCutPercent: Number(event.target.value) })}
            className="w-full accent-teal-600"
            aria-label={t("bi.whatIf.variableCut")}
            aria-valuetext={sliderLabel(`${whatIf.variableCutPercent}%`)}
            data-testid="bi-whatif-variable-cut"
          />
        </label>

        <label className="space-y-1 rounded-xl border border-border/60 bg-background/50 p-2 text-[10px]">
          <span className="flex items-center justify-between gap-2 font-medium">
            <span>{t("bi.whatIf.extraDebt")}</span>
            <span className="tabular-nums text-muted-foreground">{money(whatIf.extraDebtPayment)}</span>
          </span>
          <input
            type="range"
            min={0}
            max={extraMax}
            step={extraStep}
            value={Math.min(whatIf.extraDebtPayment, extraMax)}
            onChange={(event) => setWhatIf({ extraDebtPayment: Number(event.target.value) })}
            className="w-full accent-teal-600"
            aria-label={t("bi.whatIf.extraDebt")}
            aria-valuetext={money(Number(whatIf.extraDebtPayment))}
            disabled={!hasDebts}
            data-testid="bi-whatif-extra-debt"
          />
        </label>

        <label className="space-y-1 rounded-xl border border-border/60 bg-background/50 p-2 text-[10px]">
          <span className="flex items-center justify-between gap-2 font-medium">
            <span>{t("bi.whatIf.incomeChange")}</span>
            <span className="tabular-nums text-muted-foreground">
              {sliderLabel(`${whatIf.incomeChangePercent > 0 ? "+" : ""}${whatIf.incomeChangePercent}%`)}
            </span>
          </span>
          <input
            type="range"
            min={-30}
            max={50}
            step={5}
            value={whatIf.incomeChangePercent}
            onChange={(event) => setWhatIf({ incomeChangePercent: Number(event.target.value) })}
            className="w-full accent-teal-600"
            aria-label={t("bi.whatIf.incomeChange")}
            aria-valuetext={sliderLabel(`${whatIf.incomeChangePercent}%`)}
            data-testid="bi-whatif-income-change"
          />
        </label>
      </div>

      <div className="grid grid-cols-2 gap-2">
        <div className="rounded-xl border border-border/60 bg-background/50 p-2">
          <p className="text-[9px] uppercase tracking-wider text-muted-foreground">{t("bi.whatIf.baseFcf")}</p>
          <BiMoney value={projection.baseMonthlyFreeCashFlow} mode="cashflow" className="mt-0.5 text-xs" testId="bi-whatif-base-fcf" />
        </div>
        <div className="rounded-xl border border-border/60 bg-background/50 p-2">
          <p className="text-[9px] uppercase tracking-wider text-muted-foreground">{t("bi.whatIf.projectedFcf")}</p>
          <BiMoney
            value={projection.projectedMonthlyFreeCashFlow}
            mode="cashflow"
            className="mt-0.5 text-xs"
            testId="bi-whatif-projected-fcf"
          />
        </div>
        <div className="rounded-xl border border-border/60 bg-background/50 p-2">
          <p className="text-[9px] uppercase tracking-wider text-muted-foreground">{t("bi.whatIf.debtMonths")}</p>
          <p className="mt-0.5 text-[11px] font-semibold tabular-nums" data-testid="bi-whatif-debt-months">
            {projection.projectedDebtMonths === null
              ? t("bi.whatIf.never")
              : t("bi.whatIf.months", { count: projection.projectedDebtMonths })}
          </p>
        </div>
        <div className="rounded-xl border border-border/60 bg-background/50 p-2">
          <p className="text-[9px] uppercase tracking-wider text-muted-foreground">{t("bi.whatIf.interest")}</p>
          <BiMoney value={projection.projectedDebtInterest} mode="debt" className="mt-0.5 text-xs" testId="bi-whatif-interest" />
        </div>
      </div>

      {hasDebts && projection.schedule.length > 1 ? (
        <div className="h-[112px] min-h-[112px] w-full" data-testid="bi-whatif-chart">
          <ResponsiveContainer width="100%" height="100%">
            <LineChart data={projection.schedule} margin={{ top: 4, right: 4, left: 0, bottom: 0 }}>
              <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="hsl(var(--border))" opacity={0.4} />
              <XAxis
                dataKey="monthIndex"
                tick={{ fontSize: 8 }}
                tickLine={false}
                axisLine={false}
                tickFormatter={(value: number) => (privacy.stealth ? privacy.maskedNumber : `M${value}`)}
              />
              <YAxis
                width={42}
                tick={{ fontSize: 8 }}
                tickLine={false}
                axisLine={false}
                tickFormatter={(value: number) => compact(Number(value))}
              />
              <Tooltip
                content={(props) => {
                  if (!props.active || !props.payload?.length) return null;
                  const point = props.payload[0]!.payload as { monthIndex: number; base: number | null; projected: number | null };
                  const scenario = props.payload.find((item) => item.dataKey === "projected");
                  return (
                    <div className="space-y-1 rounded-xl border bg-popover/95 px-3 py-2 text-[11px] shadow-lg backdrop-blur">
                      <BiTooltipCard
                        title={privacy.stealth ? privacy.maskedLabel : t("bi.whatIf.scenario")}
                        value={money(scenario?.value === null || scenario?.value === undefined ? 0 : Number(scenario.value))}
                        testId="bi-whatif-tooltip"
                      />
                      {!privacy.stealth && point.base !== null ? (
                        <p className="text-muted-foreground tabular-nums">
                          {t("bi.whatIf.base")}: {money(point.base)}
                        </p>
                      ) : null}
                    </div>
                  );
                }}
              />
              <Line
                type="monotone"
                dataKey="base"
                stroke="#64748b"
                strokeWidth={1.5}
                strokeDasharray="4 3"
                dot={false}
                isAnimationActive={false}
                connectNulls
              />
              <Line
                type="monotone"
                dataKey="projected"
                stroke="#0d9488"
                strokeWidth={2}
                dot={false}
                isAnimationActive={false}
                connectNulls
              />
            </LineChart>
          </ResponsiveContainer>
        </div>
      ) : (
        <p className="text-[10px] text-muted-foreground" data-testid="bi-whatif-empty">
          {t("bi.whatIf.noDebts")}
        </p>
      )}

      <p className="flex items-start gap-1.5 rounded-lg border border-amber-500/25 bg-amber-500/[0.06] px-2 py-1.5 text-[9px] leading-relaxed text-amber-800 dark:text-amber-300">
        <SlidersHorizontal className="mt-0.5 size-3 shrink-0" aria-hidden="true" />
        {t("bi.whatIf.notice")}
      </p>
    </BiWidgetFrame>
  );
}
