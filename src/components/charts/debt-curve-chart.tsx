"use client";

import {
  Area,
  AreaChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { ChartTooltip } from "@/components/charts/chart-tooltip";
import { useI18n } from "@/lib/i18n/provider";
import { formatMonthLabelForLocale, monthShortNameForLocale } from "@/lib/i18n";
import { FINANCE_CHART_COLORS } from "@/lib/finance/amount-tone";

type Point = { month: string; monthKey?: string; saldo: number; cenario: number };

function axisMonthLabel(value: string | number, locale: "pt-BR" | "en-US") {
  const raw = String(value ?? "");
  const match = /^(\d{4})-(\d{2})$/.exec(raw);
  if (match) return monthShortNameForLocale(Number(match[2]), locale);
  return raw;
}

function tooltipMonthLabel(value: string, locale: "pt-BR" | "en-US") {
  return /^\d{4}-\d{2}$/.test(value) ? formatMonthLabelForLocale(value, locale, "short") : value;
}

export function DebtCurveChart({ data }: { data: Point[] }) {
  const { t, locale } = useI18n();
  const series = data.map((point) => ({
    ...point,
    monthKey: point.monthKey ?? point.month,
  })) as Array<Point & { monthKey: string }>;

  return (
    <div className="h-72 w-full">
      <ResponsiveContainer width="100%" height="100%">
        <AreaChart data={series} margin={{ top: 10, right: 8, left: 0, bottom: 0 }}>
          <defs>
            <linearGradient id="debtBase" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor={FINANCE_CHART_COLORS.expense} stopOpacity={0.3} />
              <stop offset="100%" stopColor={FINANCE_CHART_COLORS.expense} stopOpacity={0.02} />
            </linearGradient>
            <linearGradient id="debtScenario" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor={FINANCE_CHART_COLORS.income} stopOpacity={0.35} />
              <stop offset="100%" stopColor={FINANCE_CHART_COLORS.income} stopOpacity={0.02} />
            </linearGradient>
          </defs>
          <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="hsl(var(--border))" />
          <XAxis
            dataKey="monthKey"
            tickLine={false}
            axisLine={false}
            tick={{ fontSize: 10, fill: "hsl(var(--muted-foreground))" }}
            interval={5}
            tickFormatter={(value) => axisMonthLabel(value, locale)}
            className="capitalize"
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
                tones={{ saldo: "out", cenario: "in" }}
                labelFormatter={(value) => tooltipMonthLabel(value, locale)}
              />
            }
          />
          <Area
            type="monotone"
            dataKey="saldo"
            name={t("chart.debt.base")}
            stroke={FINANCE_CHART_COLORS.expense}
            strokeWidth={2}
            fill="url(#debtBase)"
          />
          <Area
            type="monotone"
            dataKey="cenario"
            name={t("chart.debt.accelerated")}
            stroke={FINANCE_CHART_COLORS.income}
            strokeWidth={2}
            fill="url(#debtScenario)"
          />
        </AreaChart>
      </ResponsiveContainer>
    </div>
  );
}
