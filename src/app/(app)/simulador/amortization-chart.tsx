"use client";

import {
  CartesianGrid,
  Line,
  LineChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { ChartTooltip } from "@/components/charts/chart-tooltip";
import { useI18n } from "@/lib/i18n/provider";
import { FINANCE_CHART_COLORS } from "@/lib/finance/amount-tone";

type Point = { month: number; baseline: number | null; accelerated: number | null };

export function AmortizationChart({ data }: { data: Point[] }) {
  const { t, locale } = useI18n();
  return (
    <div className="h-72 w-full">
      <ResponsiveContainer width="100%" height="100%">
        <LineChart data={data} margin={{ top: 10, right: 8, left: 0, bottom: 0 }}>
          <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="hsl(var(--border))" />
          <XAxis
            dataKey="month"
            tickLine={false}
            axisLine={false}
            tick={{ fontSize: 10, fill: "hsl(var(--muted-foreground))" }}
            tickFormatter={(value) => `${value}m`}
            interval="preserveStartEnd"
          />
          <YAxis
            tickLine={false}
            axisLine={false}
            tick={{ fontSize: 10, fill: "hsl(var(--muted-foreground))" }}
            tickFormatter={(value) =>
              new Intl.NumberFormat(locale, {
                style: "currency",
                currency: "BRL",
                notation: "compact",
                maximumFractionDigits: 1,
              }).format(Number(value))
            }
            width={64}
          />
          <Tooltip
            content={
              <ChartTooltip
                tones={{ baseline: "out", accelerated: "in" }}
                labelFormatter={(value) => t("chart.tooltip.month", { month: value })}
              />
            }
          />
          <Line
            type="monotone"
            dataKey="baseline"
            name={t("simulator.chartBase")}
            stroke={FINANCE_CHART_COLORS.expense}
            strokeWidth={2}
            dot={false}
            connectNulls
          />
          <Line
            type="monotone"
            dataKey="accelerated"
            name={t("simulator.chartAccelerated")}
            stroke={FINANCE_CHART_COLORS.income}
            strokeWidth={2}
            dot={false}
            connectNulls
          />
        </LineChart>
      </ResponsiveContainer>
    </div>
  );
}
