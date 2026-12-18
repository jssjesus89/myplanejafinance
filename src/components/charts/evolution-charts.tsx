"use client";

import {
  Bar,
  CartesianGrid,
  ComposedChart,
  Legend,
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

type CashflowPoint = {
  label: string;
  income: number;
  expenses: number;
  freeCashFlow: number;
  transfers?: number;
};

type WealthPoint = {
  label: string;
  debtBalance: number | null;
  investmentBalance: number | null;
  netWorth: number | null;
};

function compact(value: number, locale: "pt-BR" | "en-US") {
  return new Intl.NumberFormat(locale, {
    style: "currency",
    currency: "BRL",
    notation: "compact",
    maximumFractionDigits: 1,
  }).format(value);
}

export function EvolutionCashflowChart({ data }: { data: CashflowPoint[] }) {
  const { t, locale } = useI18n();
  return (
    <div className="h-72 w-full">
      <ResponsiveContainer width="100%" height="100%">
        <ComposedChart data={data} margin={{ top: 10, right: 8, left: 0, bottom: 0 }} barGap={2}>
          <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="hsl(var(--border))" />
          <XAxis
            dataKey="label"
            tickLine={false}
            axisLine={false}
            tick={{ fontSize: 11, fill: "hsl(var(--muted-foreground))" }}
          />
          <YAxis
            tickLine={false}
            axisLine={false}
            tick={{ fontSize: 10, fill: "hsl(var(--muted-foreground))" }}
            tickFormatter={(value) => compact(Number(value), locale)}
            width={64}
          />
          <Tooltip
            content={
              <ChartTooltip
                tones={{
                  income: "in",
                  expenses: "out",
                  transfers: "transfer",
                  freeCashFlow: "signed",
                }}
              />
            }
            cursor={{ fill: "hsl(var(--accent) / .35)" }}
          />
          <Legend wrapperStyle={{ fontSize: 11, paddingTop: 8 }} iconType="circle" iconSize={7} />
          <Bar
            dataKey="income"
            name={t("chart.cashflow.income")}
            fill={FINANCE_CHART_COLORS.income}
            radius={[4, 4, 0, 0]}
            maxBarSize={22}
          />
          <Bar
            dataKey="expenses"
            name={t("chart.cashflow.expenses")}
            fill={FINANCE_CHART_COLORS.expense}
            radius={[4, 4, 0, 0]}
            maxBarSize={22}
          />
          {data.some((point) => typeof point.transfers === "number") ? (
            <Bar
              dataKey="transfers"
              name={t("chart.cashflow.transfers")}
              fill={FINANCE_CHART_COLORS.transfer}
              radius={[4, 4, 0, 0]}
              maxBarSize={22}
            />
          ) : null}
          <Line
            dataKey="freeCashFlow"
            name={t("chart.cashflow.free")}
            stroke={FINANCE_CHART_COLORS.transfer}
            strokeWidth={2}
            dot={{ r: 2.5 }}
            type="monotone"
          />
        </ComposedChart>
      </ResponsiveContainer>
    </div>
  );
}

export function EvolutionWealthChart({ data }: { data: WealthPoint[] }) {
  const { t, locale } = useI18n();
  return (
    <div className="h-72 w-full">
      <ResponsiveContainer width="100%" height="100%">
        <LineChart data={data} margin={{ top: 10, right: 8, left: 0, bottom: 0 }}>
          <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="hsl(var(--border))" />
          <XAxis
            dataKey="label"
            tickLine={false}
            axisLine={false}
            tick={{ fontSize: 11, fill: "hsl(var(--muted-foreground))" }}
          />
          <YAxis
            tickLine={false}
            axisLine={false}
            tick={{ fontSize: 10, fill: "hsl(var(--muted-foreground))" }}
            tickFormatter={(value) => compact(Number(value), locale)}
            width={64}
          />
          <Tooltip
            content={
              <ChartTooltip
                tones={{
                  debtBalance: "out",
                  investmentBalance: "in",
                  netWorth: "signed",
                }}
              />
            }
          />
          <Legend wrapperStyle={{ fontSize: 11, paddingTop: 8 }} iconType="circle" iconSize={7} />
          <Line
            dataKey="debtBalance"
            name={t("chart.wealth.debts")}
            stroke={FINANCE_CHART_COLORS.expense}
            strokeWidth={2}
            dot={{ r: 2.5 }}
            type="monotone"
            connectNulls={false}
          />
          <Line
            dataKey="investmentBalance"
            name={t("chart.wealth.investments")}
            stroke={FINANCE_CHART_COLORS.income}
            strokeWidth={2}
            dot={{ r: 2.5 }}
            type="monotone"
            connectNulls={false}
          />
          <Line
            dataKey="netWorth"
            name={t("chart.wealth.netWorth")}
            stroke={FINANCE_CHART_COLORS.neutral}
            strokeWidth={2}
            dot={{ r: 2.5 }}
            type="monotone"
            connectNulls={false}
          />
        </LineChart>
      </ResponsiveContainer>
    </div>
  );
}
