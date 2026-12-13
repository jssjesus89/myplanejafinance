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
import { formatBRL, formatBRLCompact } from "@/lib/utils";

type CashflowPoint = {
  label: string;
  income: number;
  expenses: number;
  freeCashFlow: number;
};

type WealthPoint = {
  label: string;
  debtBalance: number | null;
  investmentBalance: number | null;
  netWorth: number | null;
};

function ChartTooltip({
  active,
  payload,
  label,
}: {
  active?: boolean;
  payload?: Array<{ name: string; value: number; color: string }>;
  label?: string;
}) {
  if (!active || !payload?.length) return null;
  return (
    <div className="min-w-[160px] rounded-lg border bg-card px-3 py-2 text-xs shadow-soft">
      <p className="mb-1 font-medium capitalize">{label}</p>
      {payload
        .filter((item) => item.value !== null && item.value !== undefined)
        .map((item) => (
          <p key={item.name} className="flex items-center justify-between gap-4 text-muted-foreground">
            <span className="inline-flex items-center gap-1.5">
              <span className="size-2 rounded-full" style={{ backgroundColor: item.color }} />
              {item.name}
            </span>
            <span className="font-medium text-foreground">{formatBRL(item.value)}</span>
          </p>
        ))}
    </div>
  );
}

export function EvolutionCashflowChart({ data }: { data: CashflowPoint[] }) {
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
            tickFormatter={(value) => formatBRLCompact(Number(value))}
            width={64}
          />
          <Tooltip content={<ChartTooltip />} cursor={{ fill: "hsl(var(--accent) / .35)" }} />
          <Legend wrapperStyle={{ fontSize: 11, paddingTop: 8 }} iconType="circle" iconSize={7} />
          <Bar dataKey="income" name="Receitas" fill="#10b981" radius={[4, 4, 0, 0]} maxBarSize={22} />
          <Bar dataKey="expenses" name="Despesas" fill="#f43f5e" radius={[4, 4, 0, 0]} maxBarSize={22} />
          <Line
            dataKey="freeCashFlow"
            name="Fluxo livre"
            stroke="#0ea5e9"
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
            tickFormatter={(value) => formatBRLCompact(Number(value))}
            width={64}
          />
          <Tooltip content={<ChartTooltip />} />
          <Legend wrapperStyle={{ fontSize: 11, paddingTop: 8 }} iconType="circle" iconSize={7} />
          <Line
            dataKey="debtBalance"
            name="Dívidas"
            stroke="#f43f5e"
            strokeWidth={2}
            dot={{ r: 2.5 }}
            type="monotone"
            connectNulls={false}
          />
          <Line
            dataKey="investmentBalance"
            name="Investimentos"
            stroke="#10b981"
            strokeWidth={2}
            dot={{ r: 2.5 }}
            type="monotone"
            connectNulls={false}
          />
          <Line
            dataKey="netWorth"
            name="Patrimônio"
            stroke="#6366f1"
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
