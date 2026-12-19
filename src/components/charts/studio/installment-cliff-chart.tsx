"use client";

import * as React from "react";
import { PartyPopper, X } from "lucide-react";
import {
  Bar,
  CartesianGrid,
  ComposedChart,
  Line,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { ChartCard } from "@/components/charts/studio/chart-card";
import { useStudioFormat } from "@/components/charts/studio/use-studio-format";
import type { InsightsInstallments } from "@/lib/finance/chart-dtos";

type MonthPoint = {
  month: string;
  monthLabel: string;
  total: number;
  cliff: boolean;
  freedAmount: number;
  [key: string]: string | number | boolean;
};

const STREAM_COLORS = ["#2563eb", "#0d9488", "#d97706", "#7c3aed", "#dc2626", "#475569"];

/**
 * 2. Túnel de Alívio dos Parcelamentos: barras empilhadas + linha de total,
 * marcadores de "penhascos de alívio" e drawer lateral sanitizado.
 */
export function InstallmentCliffChart({ data }: { data: InsightsInstallments }) {
  const fmt = useStudioFormat();
  const { t } = fmt;
  const [selectedMonth, setSelectedMonth] = React.useState<string | null>(null);

  const streams = React.useMemo(() => {
    const map = new Map<string, { id: string; label: string; color: string }>();
    for (const month of data.months) {
      for (const item of month.items) {
        if (!map.has(item.id)) {
          map.set(item.id, {
            id: item.id,
            label: item.label,
            color: item.categoryColor,
          });
        }
      }
    }
    return Array.from(map.values()).slice(0, 6);
  }, [data.months]);

  const chartData = React.useMemo<MonthPoint[]>(
    () =>
      data.months.map((month) => {
        const point: MonthPoint = {
          month: month.month,
          monthLabel: fmt.formatMonthLabel(month.month, "short"),
          total: month.total,
          cliff: month.cliff,
          freedAmount: month.freedAmount,
        };
        streams.forEach((stream) => {
          const item = month.items.find((entry) => entry.id === stream.id);
          point[stream.id] = item ? item.amount : 0;
        });
        return point;
      }),
    [data.months, streams, fmt],
  );

  const selected = selectedMonth
    ? data.months.find((month) => month.month === selectedMonth) ?? null
    : null;

  const summary = t("insights.installments.summary", {
    committed: fmt.money(data.totalCommitted),
    cliffs: data.cliffs.length,
    peak: data.peakMonth ? fmt.formatMonthLabel(data.peakMonth, "short") : "—",
  });

  const table = {
    columns: [
      t("insights.table.month"),
      t("insights.table.installments"),
      t("insights.table.total"),
      t("insights.table.cliff"),
    ],
    rows: data.months.map((month) => [
      fmt.formatMonthLabel(month.month, "short"),
      month.items.length,
      fmt.money(month.total),
      month.cliff ? fmt.money(month.freedAmount) : "—",
    ]),
  };

  // Exportação detalhada inclui os rótulos sanitizados (protegidos contra
  // CSV Formula Injection por buildSafeCsv no ChartCard).
  const exportRows = [
    [t("insights.table.month"), t("insights.table.label"), t("insights.table.type"), t("insights.table.value")],
    ...data.months.flatMap((month) =>
      month.items.map((item) => [
        fmt.formatMonthLabel(month.month, "short"),
        item.label,
        t(`insights.installments.kind.${item.kind}`),
        fmt.money(item.amount),
      ]),
    ),
  ];

  return (
    <ChartCard
      id="installmentCliff"
      title={t("insights.installments.title")}
      description={t("insights.installments.description")}
      summary={summary}
      processing="server"
      table={table}
      exportRows={exportRows}
    >
      <div data-testid="installment-cliff-chart" className="space-y-3">
        <div className="h-72 w-full min-w-0">
          <ResponsiveContainer width="100%" height="100%">
            <ComposedChart
              data={chartData}
              margin={{ top: 8, right: 8, left: 0, bottom: 0 }}
              onClick={(state: unknown) => {
                const active = (state as { activePayload?: Array<{ payload?: MonthPoint }> })
                  ?.activePayload?.[0]?.payload;
                if (active?.month) setSelectedMonth(active.month);
              }}
            >
              <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="hsl(var(--border))" />
              <XAxis
                dataKey="month"
                tickLine={false}
                axisLine={false}
                tick={{ fontSize: 10, fill: "hsl(var(--muted-foreground))" }}
                tickFormatter={(value) => fmt.formatMonthLabel(String(value), "short")}
              />
              <YAxis
                tickLine={false}
                axisLine={false}
                width={58}
                tick={{ fontSize: 10, fill: "hsl(var(--muted-foreground))" }}
                tickFormatter={(value) => fmt.compact(Number(value))}
              />
              {data.cliffs.map((cliff) => (
                <ReferenceLine
                  key={cliff.month}
                  x={cliff.month}
                  stroke="#d97706"
                  strokeDasharray="4 4"
                  ifOverflow="extendDomain"
                />
              ))}
              <Tooltip
                formatter={(value: number, name: string) => [fmt.money(Number(value)), name]}
                labelFormatter={(value) => fmt.formatMonthLabel(String(value), "long")}
                contentStyle={{
                  borderRadius: 12,
                  borderColor: "hsl(var(--border))",
                  background: "hsl(var(--card))",
                  fontSize: 11,
                }}
              />
              {streams.map((stream, index) => (
                <Bar
                  key={stream.id}
                  dataKey={stream.id}
                  name={stream.label}
                  stackId="installments"
                  fill={index < STREAM_COLORS.length ? stream.color || STREAM_COLORS[index] : STREAM_COLORS[index % STREAM_COLORS.length]}
                  radius={index === streams.length - 1 ? [3, 3, 0, 0] : [0, 0, 0, 0]}
                  maxBarSize={26}
                  isAnimationActive={!fmt.reducedMotion}
                />
              ))}
              <Line
                type="monotone"
                dataKey="total"
                name={t("insights.installments.totalLine")}
                stroke="#0f172a"
                strokeWidth={2}
                strokeDasharray="6 4"
                dot={{ r: 2 }}
                isAnimationActive={!fmt.reducedMotion}
              />
            </ComposedChart>
          </ResponsiveContainer>
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          <span className="text-[10px] font-semibold uppercase tracking-wider text-muted-foreground">
            {t("insights.installments.cliffsLabel")}
          </span>
          {data.cliffs.length === 0 ? (
            <span className="text-[11px] text-muted-foreground">{t("insights.installments.noCliffs")}</span>
          ) : (
            data.cliffs.slice(0, 8).map((cliff) => (
              <button
                key={cliff.month}
                type="button"
                onClick={() => setSelectedMonth(cliff.month)}
                data-testid={`installment-cliff-${cliff.month}`}
                className="inline-flex items-center gap-1 rounded-full border border-amber-500/40 bg-amber-500/10 px-2 py-0.5 text-[10px] font-medium text-amber-800 transition hover:bg-amber-500/20 dark:text-amber-200"
              >
                <PartyPopper className="size-3" aria-hidden="true" />
                {fmt.formatMonthLabel(cliff.month, "short")} · {fmt.money(cliff.freedAmount)}
              </button>
            ))
          )}
        </div>

        <div className="flex flex-wrap gap-1.5">
          {data.months.slice(0, 12).map((month) => (
            <button
              key={month.month}
              type="button"
              onClick={() => setSelectedMonth(month.month)}
              data-testid={`installment-month-${month.month}`}
              className="rounded-md border bg-background px-2 py-1 text-[10px] text-muted-foreground transition hover:bg-accent"
            >
              {fmt.formatMonthLabel(month.month, "short")}
            </button>
          ))}
        </div>

        {selected ? (
          <div
            role="dialog"
            aria-label={t("insights.installments.drawerTitle")}
            data-testid="installment-drawer"
            className="fixed inset-y-0 right-0 z-50 flex w-[min(24rem,100vw)] flex-col border-l bg-card shadow-2xl"
          >
            <div className="flex items-center justify-between border-b px-4 py-3">
              <div>
                <p className="text-sm font-semibold">
                  {fmt.formatMonthLabel(selected.month, "long")}
                </p>
                <p className="text-[11px] text-muted-foreground">
                  {t("insights.installments.drawerSubtitle")}
                </p>
              </div>
              <Button
                type="button"
                size="sm"
                variant="ghost"
                onClick={() => setSelectedMonth(null)}
                aria-label={t("insights.actions.close")}
                data-testid="installment-drawer-close"
              >
                <X className="size-4" aria-hidden="true" />
              </Button>
            </div>
            <div className="scroll-thin flex-1 space-y-2 overflow-y-auto p-4">
              <div className="flex items-center justify-between rounded-lg border bg-muted/30 px-3 py-2 text-xs">
                <span className="text-muted-foreground">{t("insights.installments.drawerTotal")}</span>
                <span className="font-semibold tabular-nums">{fmt.money(selected.total)}</span>
              </div>
              {selected.cliff ? (
                <Badge variant="warning" className="text-[10px]">
                  {t("insights.installments.drawerCliff", { value: fmt.money(selected.freedAmount) })}
                </Badge>
              ) : null}
              {selected.items.length === 0 ? (
                <p className="text-xs text-muted-foreground">{t("insights.installments.drawerEmpty")}</p>
              ) : (
                selected.items.map((item) => (
                  <div
                    key={item.id}
                    data-testid={`installment-drawer-item-${item.id}`}
                    className="rounded-xl border p-2.5 text-xs"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <p className="min-w-0 truncate font-medium">{item.label}</p>
                      <span className="shrink-0 font-semibold tabular-nums">{fmt.money(item.amount)}</span>
                    </div>
                    <div className="mt-1 flex flex-wrap items-center gap-1.5 text-[10px] text-muted-foreground">
                      <span className="inline-flex items-center gap-1">
                        <span
                          className="size-2 rounded-full"
                          style={{ backgroundColor: item.categoryColor }}
                          aria-hidden="true"
                        />
                        {item.categoryLabel}
                      </span>
                      <Badge variant="outline" className="text-[9px]">
                        {String(item.installmentCurrent).padStart(2, "0")}/{String(item.installmentTotal).padStart(2, "0")}
                      </Badge>
                      <Badge variant="outline" className="text-[9px]">
                        {t(`insights.installments.kind.${item.kind}`)}
                      </Badge>
                    </div>
                  </div>
                ))
              )}
            </div>
          </div>
        ) : null}
      </div>
    </ChartCard>
  );
}
