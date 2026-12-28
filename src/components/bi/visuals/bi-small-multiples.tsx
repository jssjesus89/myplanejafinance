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
import { Button } from "@/components/ui/button";
import { useI18n } from "@/lib/i18n/provider";
import { useBiFilters } from "../bi-filter-provider";
import { BiDataTable, BiTooltipCard, useBiFormat } from "../bi-primitives";
import { BiWidgetFrame } from "../bi-widget-frame";

type SmallMode = "categories" | "accounts";

export function BiSmallMultiplesWidget() {
  const { t } = useI18n();
  const { model, filters, toggleCrossFilter } = useBiFilters();
  const { privacy, money, compact } = useBiFormat();
  const [mode, setMode] = React.useState<SmallMode>("categories");
  const { months } = model.smallMultiples;
  const set = mode === "categories" ? model.smallMultiples.categories : model.smallMultiples.accounts;
  const series = set.series;
  const domainMax = Math.max(1, set.maxValue);

  const exportRows = React.useCallback((): unknown[][] => {
    return [
      ["Mês", ...series.map((item) => item.label || "—")],
      ...months.map((month, index) => [
        month,
        ...series.map((item) => money(item.values[index] ?? 0)),
      ]),
    ];
  }, [money, months, series]);

  const table = (
    <BiDataTable
      columns={["Mês", ...series.map((item) => item.label || "—")]}
      rows={months.map((month, index) => [
        month,
        ...series.map((item) => money(item.values[index] ?? 0)),
      ])}
      emptyLabel={t("bi.smallMultiples.empty")}
      testId="bi-small-multiples-table"
    />
  );

  return (
    <BiWidgetFrame
      id="smallMultiples"
      exportId="biSmallMultiples"
      title={t("bi.smallMultiples.title")}
      subtitle={t("bi.smallMultiples.subtitle")}
      exportRows={exportRows}
      table={table}
      bodyClassName="flex flex-col gap-2 overflow-hidden"
    >
      <div className="flex flex-wrap items-center justify-between gap-2 print-hide">
        <div className="flex items-center gap-1" role="group" aria-label={t("bi.smallMultiples.title")}>
          <Button
            type="button"
            size="sm"
            className="h-7 px-2 text-[10px]"
            variant={mode === "categories" ? "default" : "outline"}
            onClick={() => setMode("categories")}
            aria-pressed={mode === "categories"}
            data-testid="bi-small-multiples-mode-categories"
          >
            {t("bi.smallMultiples.categories")}
          </Button>
          <Button
            type="button"
            size="sm"
            className="h-7 px-2 text-[10px]"
            variant={mode === "accounts" ? "default" : "outline"}
            onClick={() => setMode("accounts")}
            aria-pressed={mode === "accounts"}
            data-testid="bi-small-multiples-mode-accounts"
          >
            {t("bi.smallMultiples.accounts")}
          </Button>
        </div>
        <span className="text-[9px] text-muted-foreground tabular-nums">
          {t("bi.smallMultiples.sameScale")} · {compact(domainMax)}
        </span>
      </div>

      {series.length === 0 ? (
        <p className="flex flex-1 items-center justify-center text-[11px] text-muted-foreground" data-testid="bi-small-multiples-empty">
          {t("bi.smallMultiples.empty")}
        </p>
      ) : (
        <div
          className="scroll-thin grid min-h-0 flex-1 grid-cols-1 gap-2 overflow-y-auto sm:grid-cols-2"
          data-testid="bi-small-multiples"
        >
          {series.map((item) => {
            const chartData = months.map((month, index) => ({
              month,
              index,
              value: item.values[index] ?? 0,
              label: item.label || (mode === "accounts" ? t("bi.noAccount") : t("bi.noCategory")),
            }));
            return (
              <div
                key={item.id}
                className="flex min-h-[112px] min-w-0 flex-col rounded-xl border border-border/60 bg-background/50 p-2"
                data-testid={`bi-small-multiple-${mode}-${item.id}`}
              >
                <div className="mb-1 flex items-center justify-between gap-1">
                  <button
                    type="button"
                    onClick={(event) =>
                      toggleCrossFilter(
                        mode === "categories" ? "category" : "account",
                        item.id,
                        event.ctrlKey || event.metaKey || event.shiftKey,
                      )
                    }
                    aria-pressed={Boolean(
                      filters.crossFilterSource &&
                        filters.crossFilterSource.dimension === (mode === "categories" ? "category" : "account") &&
                        filters.crossFilterSource.values.includes(item.id),
                    )}
                    title={t("bi.crossFilter.hint")}
                    className="flex min-w-0 items-center gap-1.5 rounded text-left text-[10px] font-medium hover:text-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                    data-testid={`bi-small-multiple-filter-${mode}-${item.id}`}
                  >
                    <span
                      aria-hidden="true"
                      className="inline-block size-2 shrink-0 rounded-full"
                      style={{ backgroundColor: item.color }}
                    />
                    <span className="truncate">
                      {item.label || (mode === "accounts" ? t("bi.noAccount") : t("bi.noCategory"))}
                    </span>
                  </button>
                  <span className="shrink-0 text-[10px] font-semibold tabular-nums">{money(item.total)}</span>
                </div>
                <div className="min-h-0 flex-1">
                  <ResponsiveContainer width="100%" height={78}>
                    <LineChart
                      data={chartData}
                      syncId="bi-small-multiples-sync"
                      margin={{ top: 4, right: 4, left: 0, bottom: 0 }}
                    >
                      <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="hsl(var(--border))" opacity={0.35} />
                      <XAxis dataKey="month" hide />
                      <YAxis
                        width={30}
                        domain={[0, domainMax]}
                        tick={{ fontSize: 8 }}
                        tickLine={false}
                        axisLine={false}
                        tickFormatter={(value: number) => compact(Number(value))}
                      />
                      <Tooltip
                        cursor={{ stroke: "hsl(var(--border))" }}
                        content={(props) => {
                          if (!props.active || !props.payload?.length) return null;
                          const point = props.payload[0]!.payload as (typeof chartData)[number];
                          const previous = point.index > 0 ? item.values[point.index - 1] ?? 0 : null;
                          const deltaPercent =
                            previous !== null && previous > 0
                              ? ((point.value - previous) / previous) * 100
                              : null;
                          const monthTotal = set.series.reduce(
                            (acc, entry) => acc + (entry.values[point.index] ?? 0),
                            0,
                          );
                          const sharePercent = monthTotal > 0 ? (point.value / monthTotal) * 100 : undefined;
                          return (
                            <BiTooltipCard
                              title={`${point.label} · ${point.month}`}
                              value={money(point.value)}
                              sharePercent={sharePercent}
                              previousValue={previous === null ? undefined : `${t("bi.tooltip.previous")}: ${money(previous)}`}
                              deltaPercent={privacy.stealth ? null : deltaPercent}
                              trend={item.values}
                              color={item.color}
                              testId="bi-small-multiples-tooltip"
                            />
                          );
                        }}
                      />
                      <Line
                        type="monotone"
                        dataKey="value"
                        stroke={item.color}
                        strokeWidth={2}
                        dot={false}
                        isAnimationActive={false}
                      />
                    </LineChart>
                  </ResponsiveContainer>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </BiWidgetFrame>
  );
}
