"use client";

import * as React from "react";
import {
  CartesianGrid,
  Cell,
  ReferenceLine,
  ResponsiveContainer,
  Scatter,
  ScatterChart,
  Tooltip,
  XAxis,
  YAxis,
  ZAxis,
} from "recharts";
import { AlertTriangle, ArrowLeftRight, CheckCircle2 } from "lucide-react";
import { ChartCard } from "@/components/charts/studio/chart-card";
import { useStudioFormat } from "@/components/charts/studio/use-studio-format";
import type { InsightsDebtTerrain } from "@/lib/finance/chart-dtos";
import { cn } from "@/lib/utils";

const LEVEL_COLOR: Record<number, string> = {
  1: "#dc2626",
  2: "#d97706",
  3: "#2563eb",
  4: "#059669",
};

type DebtPoint = InsightsDebtTerrain["debts"][number];

function DebtTooltip({
  active,
  payload,
}: {
  active?: boolean;
  payload?: Array<{ payload?: DebtPoint }>;
}) {
  const fmt = useStudioFormat();
  const point = payload?.[0]?.payload;
  if (!active || !point) return null;
  return (
    <div className="min-w-[170px] rounded-lg border bg-card px-3 py-2 text-[11px] shadow-soft">
      <p className="font-semibold">{point.label}</p>
      <p className="text-muted-foreground">
        {point.levelKey} · {fmt.t(`insights.debt.levels.${point.levelKey}`)}
      </p>
      <p className="mt-1 flex justify-between gap-3">
        <span>CET</span>
        <span className="font-semibold tabular-nums">{fmt.rate(point.cetMonthlyPercent)}</span>
      </p>
      <p className="flex justify-between gap-3">
        <span>{fmt.t("insights.debt.balance")}</span>
        <span className="font-semibold tabular-nums">{fmt.money(point.balance)}</span>
      </p>
      <p className="flex justify-between gap-3">
        <span>{fmt.t("insights.debt.commitment")}</span>
        <span className="font-semibold tabular-nums">{fmt.rate(point.incomeCommitmentPercent)}</span>
      </p>
    </div>
  );
}

/**
 * 4. Mapa de Batalha da Dívida: CET × CDI líquido (bolhas por comprometimento
 * da renda) + comparador "Troca Inteligente vs. Troca Furada".
 */
export function DebtTerrainMatrix({ data }: { data: InsightsDebtTerrain }) {
  const fmt = useStudioFormat();
  const { t } = fmt;
  const debts = data.debts;
  const [debtA, setDebtA] = React.useState<string>(debts[0]?.id ?? "");
  const [debtB, setDebtB] = React.useState<string>(debts[1]?.id ?? debts[0]?.id ?? "");

  React.useEffect(() => {
    if (!debts.some((debt) => debt.id === debtA)) setDebtA(debts[0]?.id ?? "");
    if (!debts.some((debt) => debt.id === debtB)) setDebtB(debts[1]?.id ?? debts[0]?.id ?? "");
  }, [debts, debtA, debtB]);

  const pointA = debts.find((debt) => debt.id === debtA) ?? debts[0] ?? null;
  const pointB = debts.find((debt) => debt.id === debtB) ?? debts[1] ?? debts[0] ?? null;

  const rateDiff = pointA && pointB ? pointA.cetMonthlyPercent - pointB.cetMonthlyPercent : 0;
  const monthlyImpact =
    pointA && pointB ? (pointA.balance * rateDiff) / 100 : 0;
  const annualImpact = monthlyImpact * 12;
  const smartSwap = rateDiff > 0;

  const points = debts.map((debt) => ({
    ...debt,
    x: debt.cetMonthlyPercent,
    y: debt.balance,
    z: Math.max(1, debt.incomeCommitmentPercent),
  }));

  const summary = t("insights.debt.summary", {
    count: debts.length,
    cdi: fmt.rate(data.reference.cdiNetMonthlyPercent),
  });

  const table = {
    columns: [
      t("insights.table.debt"),
      t("insights.table.level"),
      t("insights.table.cet"),
      t("insights.table.spread"),
      t("insights.table.balance"),
      t("insights.table.commitment"),
    ],
    rows: debts.map((debt) => [
      debt.label,
      debt.levelKey,
      fmt.rate(debt.cetMonthlyPercent),
      fmt.rate(debt.spreadMonthlyPercent),
      fmt.money(debt.balance),
      fmt.rate(debt.incomeCommitmentPercent),
    ]),
  };

  return (
    <ChartCard
      id="debtTerrain"
      title={t("insights.debt.title")}
      description={t("insights.debt.description")}
      summary={summary}
      processing="server"
      publicIndicatorsSource={data.reference.source}
      table={table}
    >
      <div data-testid="debt-terrain-matrix" className="space-y-4">
        {debts.length === 0 ? (
          <p className="flex h-56 items-center justify-center text-sm text-muted-foreground">
            {t("insights.debt.empty")}
          </p>
        ) : (
          <>
            <div className="h-72 w-full min-w-0">
              <ResponsiveContainer width="100%" height="100%">
                <ScatterChart margin={{ top: 12, right: 14, left: 0, bottom: 4 }}>
                  <CartesianGrid strokeDasharray="3 3" stroke="hsl(var(--border))" />
                  <XAxis
                    type="number"
                    dataKey="x"
                    name={t("insights.debt.cetAxis")}
                    domain={[0, "auto"]}
                    tick={{ fontSize: 10, fill: "hsl(var(--muted-foreground))" }}
                    tickFormatter={(value) => `${Number(value).toFixed(1)}%`}
                  />
                  <YAxis
                    type="number"
                    dataKey="y"
                    name={t("insights.debt.balance")}
                    tick={{ fontSize: 10, fill: "hsl(var(--muted-foreground))" }}
                    tickFormatter={(value) => fmt.compact(Number(value))}
                    width={62}
                  />
                  <ZAxis type="number" dataKey="z" range={[70, 260]} />
                  <ReferenceLine
                    x={data.reference.cdiNetMonthlyPercent}
                    stroke="#0d9488"
                    strokeDasharray="5 4"
                    label={{
                      value: t("insights.debt.cdiNet"),
                      position: "insideTopRight",
                      fontSize: 9,
                      fill: "#0f766e",
                    }}
                  />
                  <ReferenceLine x={1} stroke="#2563eb" strokeDasharray="3 3" strokeOpacity={0.5} />
                  <ReferenceLine x={1.9} stroke="#d97706" strokeDasharray="3 3" strokeOpacity={0.5} />
                  <ReferenceLine x={5} stroke="#dc2626" strokeDasharray="3 3" strokeOpacity={0.5} />
                  <Tooltip content={<DebtTooltip />} />
                  <Scatter
                    name={t("insights.debt.legendName")}
                    data={points}
                    isAnimationActive={!fmt.reducedMotion}
                  >
                    {points.map((point) => (
                      <Cell key={point.id} fill={LEVEL_COLOR[point.level]} fillOpacity={0.82} />
                    ))}
                  </Scatter>
                </ScatterChart>
              </ResponsiveContainer>
            </div>

            <div className="grid gap-2 sm:grid-cols-4">
              {(["N1", "N2", "N3", "N4"] as const).map((levelKey, index) => (
                <div key={levelKey} className="flex items-center gap-1.5 rounded-lg border bg-muted/20 px-2 py-1 text-[10px]">
                  <span
                    className="size-2.5 rounded-full"
                    style={{ backgroundColor: LEVEL_COLOR[index + 1] }}
                    aria-hidden="true"
                  />
                  <span className="font-semibold">{levelKey}</span>
                  <span className="truncate text-muted-foreground">{t(`insights.debt.levels.${levelKey}`)}</span>
                </div>
              ))}
            </div>

            <div className="space-y-2 rounded-xl border bg-muted/20 p-3" data-testid="debt-comparator">
              <p className="flex items-center gap-1.5 text-xs font-semibold">
                <ArrowLeftRight className="size-3.5 text-primary" aria-hidden="true" />
                {t("insights.debt.comparatorTitle")}
              </p>
              <div className="grid gap-2 sm:grid-cols-2">
                <label className="space-y-1 text-[10px] text-muted-foreground">
                  <span>{t("insights.debt.debtA")}</span>
                  <select
                    value={debtA}
                    onChange={(event) => setDebtA(event.target.value)}
                    data-testid="debt-compare-a"
                    className="h-9 w-full rounded-lg border bg-background px-2 text-xs text-foreground"
                  >
                    {debts.map((debt) => (
                      <option key={debt.id} value={debt.id}>
                        {debt.label} · {debt.levelKey}
                      </option>
                    ))}
                  </select>
                </label>
                <label className="space-y-1 text-[10px] text-muted-foreground">
                  <span>{t("insights.debt.debtB")}</span>
                  <select
                    value={debtB}
                    onChange={(event) => setDebtB(event.target.value)}
                    data-testid="debt-compare-b"
                    className="h-9 w-full rounded-lg border bg-background px-2 text-xs text-foreground"
                  >
                    {debts.map((debt) => (
                      <option key={debt.id} value={debt.id}>
                        {debt.label} · {debt.levelKey}
                      </option>
                    ))}
                  </select>
                </label>
              </div>
              {pointA && pointB ? (
                <div
                  data-testid="debt-comparator-result"
                  className={cn(
                    "rounded-lg border px-3 py-2 text-[11px]",
                    smartSwap
                      ? "border-emerald-500/30 bg-emerald-500/10 text-emerald-800 dark:text-emerald-200"
                      : "border-red-500/30 bg-red-500/10 text-red-800 dark:text-red-200",
                  )}
                >
                  <p className="flex items-center gap-1.5 font-semibold">
                    {smartSwap ? (
                      <CheckCircle2 className="size-3.5" aria-hidden="true" />
                    ) : (
                      <AlertTriangle className="size-3.5" aria-hidden="true" />
                    )}
                    {smartSwap ? t("insights.debt.smartSwap") : t("insights.debt.badSwap")}
                  </p>
                  <p className="mt-1 leading-relaxed">
                    {smartSwap
                      ? t("insights.debt.swapGain", {
                          spread: fmt.rate(Math.abs(rateDiff)),
                          monthly: fmt.money(Math.abs(monthlyImpact)),
                          annual: fmt.money(Math.abs(annualImpact)),
                        })
                      : t("insights.debt.swapLoss", {
                          spread: fmt.rate(Math.abs(rateDiff)),
                          monthly: fmt.money(Math.abs(monthlyImpact)),
                          annual: fmt.money(Math.abs(annualImpact)),
                        })}
                  </p>
                </div>
              ) : null}
            </div>
          </>
        )}
      </div>
    </ChartCard>
  );
}
