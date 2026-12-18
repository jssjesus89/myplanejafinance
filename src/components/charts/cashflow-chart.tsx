"use client";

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
import { ChartTooltip } from "@/components/charts/chart-tooltip";
import { useI18n } from "@/lib/i18n/provider";
import { formatMonthLabelForLocale, monthShortNameForLocale } from "@/lib/i18n";
import { FINANCE_CHART_COLORS } from "@/lib/finance/amount-tone";

type Point = {
  month: string;
  monthKey?: string;
  receitas: number;
  despesas: number;
  trabalho: number;
};

function axisMonthLabel(value: string | number, locale: "pt-BR" | "en-US") {
  const raw = String(value ?? "");
  const match = /^(\d{4})-(\d{2})$/.exec(raw);
  if (match) return monthShortNameForLocale(Number(match[2]), locale);
  return raw;
}

function tooltipMonthLabel(value: string, locale: "pt-BR" | "en-US") {
  return /^\d{4}-\d{2}$/.test(value) ? formatMonthLabelForLocale(value, locale, "short") : value;
}

export function CashflowChart({ data }: { data: Point[] }) {
  const { t, locale } = useI18n();
  const series = data.map((point) => ({
    ...point,
    monthKey: point.monthKey ?? point.month,
  })) as Array<Point & { monthKey: string }>;

  return (
    <div className="h-72 w-full">
      <ResponsiveContainer width="100%" height="100%">
        <BarChart data={series} margin={{ top: 10, right: 8, left: 0, bottom: 0 }} barGap={2}>
          <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="hsl(var(--border))" />
          <XAxis
            dataKey="monthKey"
            tickLine={false}
            axisLine={false}
            tick={{ fontSize: 11, fill: "hsl(var(--muted-foreground))" }}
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
                tones={{ receitas: "in", despesas: "out", trabalho: "out" }}
                labelFormatter={(value) => tooltipMonthLabel(value, locale)}
              />
            }
            cursor={{ fill: "hsl(var(--accent) / .35)" }}
          />
          <Legend
            wrapperStyle={{ fontSize: 11, paddingTop: 8 }}
            iconType="circle"
            iconSize={7}
          />
          <Bar
            dataKey="receitas"
            name={t("chart.cashflow.income")}
            fill={FINANCE_CHART_COLORS.income}
            radius={[4, 4, 0, 0]}
            maxBarSize={22}
          />
          <Bar
            dataKey="despesas"
            name={t("chart.cashflow.expenses")}
            fill={FINANCE_CHART_COLORS.expense}
            radius={[4, 4, 0, 0]}
            maxBarSize={22}
          />
          <Bar
            dataKey="trabalho"
            name={t("chart.cashflow.work")}
            fill={FINANCE_CHART_COLORS.expense}
            fillOpacity={0.5}
            radius={[4, 4, 0, 0]}
            maxBarSize={22}
          />
        </BarChart>
      </ResponsiveContainer>
    </div>
  );
}
