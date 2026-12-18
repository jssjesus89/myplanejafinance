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
import { FINANCE_CHART_COLORS } from "@/lib/finance/amount-tone";

type Point = {
  label: string;
  totalInvoiceAmount: number;
  totalPurchasesAmount: number;
};

export function CardStatementsChart({ data }: { data: Point[] }) {
  const { t, locale } = useI18n();
  return (
    <div className="h-64 w-full">
      <ResponsiveContainer width="100%" height="100%">
        <BarChart data={data} margin={{ top: 10, right: 8, left: 0, bottom: 0 }} barGap={2}>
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
                tones={{ totalInvoiceAmount: "out", totalPurchasesAmount: "out" }}
              />
            }
            cursor={{ fill: "hsl(var(--accent) / .35)" }}
          />
          <Legend wrapperStyle={{ fontSize: 11, paddingTop: 8 }} iconType="circle" iconSize={7} />
          <Bar
            dataKey="totalInvoiceAmount"
            name={t("chart.card.invoiceTotal")}
            fill={FINANCE_CHART_COLORS.expense}
            radius={[4, 4, 0, 0]}
            maxBarSize={26}
          />
          <Bar
            dataKey="totalPurchasesAmount"
            name={t("chart.card.purchases")}
            fill={FINANCE_CHART_COLORS.expense}
            fillOpacity={0.5}
            radius={[4, 4, 0, 0]}
            maxBarSize={26}
          />
        </BarChart>
      </ResponsiveContainer>
    </div>
  );
}
