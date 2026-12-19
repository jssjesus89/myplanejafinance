"use client";

import * as React from "react";
import { AlertTriangle, ArrowDownRight, Check, Scissors } from "lucide-react";
import { Button } from "@/components/ui/button";
import { ChartCard } from "@/components/charts/studio/chart-card";
import { useStudioFormat } from "@/components/charts/studio/use-studio-format";
import type { InsightsLeaks } from "@/lib/finance/chart-dtos";
import {
  annualCompoundedSavings,
  simulateLeakCuts,
  type LeakDecision,
} from "@/lib/finance/scenario-engine";
import { cn } from "@/lib/utils";

const SEVERITY_COLOR: Record<InsightsLeaks["items"][number]["severity"], string> = {
  critical: "#dc2626",
  costly: "#d97706",
  variable: "#2563eb",
};
const SEVERITY_ORDER: InsightsLeaks["items"][number]["severity"][] = [
  "critical",
  "costly",
  "variable",
];

type LeakItem = InsightsLeaks["items"][number];

function leakLabelKey(id: LeakItem["id"]) {
  return `insights.leaks.item.${id}` as const;
}

/**
 * 1. Vórtice de Vazamentos & "E se eu cortar hoje?" — simulação 100% local.
 * Bolhas radiais por gravidade + decisões Cortar / Reduzir 50% / Manter.
 */
export function LeakVortexChart({ data }: { data: InsightsLeaks }) {
  const fmt = useStudioFormat();
  const { t } = fmt;
  const [decisions, setDecisions] = React.useState<Record<string, LeakDecision>>({});

  const items = React.useMemo(
    () =>
      [...data.items].sort(
        (a, b) => SEVERITY_ORDER.indexOf(a.severity) - SEVERITY_ORDER.indexOf(b.severity),
      ),
    [data.items],
  );

  const cycleDecision = (id: string) => {
    setDecisions((current) => {
      const value = current[id] ?? "keep";
      const next: LeakDecision = value === "keep" ? "cut" : value === "cut" ? "half" : "keep";
      return { ...current, [id]: next };
    });
  };
  const setDecision = (id: string, decision: LeakDecision) => {
    setDecisions((current) => ({ ...current, [id]: decision }));
  };
  const reset = () => setDecisions({});

  const simulation = React.useMemo(
    () =>
      simulateLeakCuts({
        items: data.items.map((item) => ({ id: item.id, amount: item.amount })),
        decisions,
        monthlyReturnRate: data.cdiNetMonthly,
        dailyBurn: Math.max(data.totalMonthly / 30, 1),
      }),
    [data, decisions],
  );

  const maxShare = Math.max(1, ...items.map((item) => item.sharePercent));
  const ringRadius: Record<LeakItem["severity"], number> = {
    critical: 52,
    costly: 104,
    variable: 148,
  };

  const bubbles = items.map((item, index) => {
    const sameSeverity = items.filter((entry) => entry.severity === item.severity);
    const indexInRing = sameSeverity.findIndex((entry) => entry.id === item.id);
    const angle = (indexInRing / Math.max(1, sameSeverity.length)) * Math.PI * 2 - Math.PI / 2;
    const radius = Math.max(7, Math.min(26, 7 + (item.sharePercent / maxShare) * 19));
    return {
      item,
      cx: 190 + Math.cos(angle) * ringRadius[item.severity],
      cy: 170 + Math.sin(angle) * ringRadius[item.severity],
      radius,
      angle,
      index,
    };
  });

  const summary = t("insights.leaks.summary", {
    total: fmt.money(data.totalMonthly),
    count: items.length,
  });
  const severityLabel = (severity: LeakItem["severity"]) => t(`insights.leaks.severity.${severity}`);

  const table = {
    columns: [t("insights.table.label"), t("insights.table.severity"), t("insights.table.value"), t("insights.table.share"), t("insights.table.decision")],
    rows: items.map((item) => [
      t(leakLabelKey(item.id)),
      severityLabel(item.severity),
      fmt.money(item.amount),
      fmt.share(item.sharePercent),
      t(`insights.leaks.decision.${decisions[item.id] ?? "keep"}`),
    ]),
  };

  return (
    <ChartCard
      id="leakVortex"
      title={t("insights.leaks.title")}
      description={t("insights.leaks.description")}
      summary={summary}
      processing="local"
      table={table}
    >
      <div data-testid="leak-vortex-chart" className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_minmax(0,0.95fr)]">
        <div className="relative mx-auto w-full max-w-[380px]">
          <svg
            data-export-svg
            viewBox="0 0 380 340"
            className="h-auto w-full"
            role="group"
            aria-label={summary}
          >
            {SEVERITY_ORDER.map((severity) => (
              <g key={severity}>
                <circle
                  cx="190"
                  cy="170"
                  r={ringRadius[severity]}
                  fill="none"
                  stroke={SEVERITY_COLOR[severity]}
                  strokeOpacity="0.28"
                  strokeDasharray="4 5"
                  strokeWidth="1.5"
                />
                <text
                  x="190"
                  y={170 - ringRadius[severity] - 4}
                  textAnchor="middle"
                  fontSize="9"
                  fill={SEVERITY_COLOR[severity]}
                  fontWeight="600"
                >
                  {severityLabel(severity)}
                </text>
              </g>
            ))}
            <circle cx="190" cy="170" r="26" fill="#f8fafc" stroke="#cbd5e1" />
            <text x="190" y="165" textAnchor="middle" fontSize="8" fill="#475569">
              {t("insights.leaks.center")}
            </text>
            <text x="190" y="180" textAnchor="middle" fontSize="11" fontWeight="700" fill="#0f766e">
              {fmt.money(data.totalMonthly)}
            </text>

            {bubbles.map(({ item, cx, cy, radius }) => {
              const decision = decisions[item.id] ?? "keep";
              const selected = decision !== "keep";
              return (
                <g
                  key={item.id}
                  role="button"
                  tabIndex={0}
                  aria-label={`${t(leakLabelKey(item.id))}: ${fmt.money(item.amount)} — ${t(
                    `insights.leaks.decision.${decision}`,
                  )}`}
                  data-testid={`leak-bubble-${item.id}`}
                  className="cursor-pointer focus-visible:outline-none"
                  onClick={() => cycleDecision(item.id)}
                  onKeyDown={(event) => {
                    if (event.key === "Enter" || event.key === " ") {
                      event.preventDefault();
                      cycleDecision(item.id);
                    }
                  }}
                >
                  <circle
                    cx={cx}
                    cy={cy}
                    r={radius}
                    fill={SEVERITY_COLOR[item.severity]}
                    fillOpacity={selected ? 0.9 : 0.42}
                    stroke={selected ? "#0f172a" : SEVERITY_COLOR[item.severity]}
                    strokeWidth={selected ? 2 : 1}
                    className="transition-all duration-500 motion-reduce:transition-none"
                  />
                  {decision === "cut" ? (
                    <text x={cx} y={cy + 3} textAnchor="middle" fontSize="10" fill="#ffffff" fontWeight="700">
                      ✓
                    </text>
                  ) : decision === "half" ? (
                    <text x={cx} y={cy + 3} textAnchor="middle" fontSize="9" fill="#ffffff" fontWeight="700">
                      ½
                    </text>
                  ) : null}
                </g>
              );
            })}
          </svg>
        </div>

        <div className="space-y-3">
          <ul className="scroll-thin max-h-64 space-y-1.5 overflow-y-auto pr-1">
            {items.map((item) => {
              const decision = decisions[item.id] ?? "keep";
              return (
                <li
                  key={item.id}
                  className="flex flex-wrap items-center justify-between gap-1.5 rounded-lg border bg-muted/20 px-2.5 py-1.5 text-[11px]"
                >
                  <span className="flex min-w-0 items-center gap-1.5">
                    <span
                      aria-hidden="true"
                      className="size-2 shrink-0 rounded-full"
                      style={{ backgroundColor: SEVERITY_COLOR[item.severity] }}
                    />
                    <span className="truncate font-medium">{t(leakLabelKey(item.id))}</span>
                    <span className="money-out whitespace-nowrap tabular-nums">
                      {fmt.money(item.amount)}
                    </span>
                  </span>
                  <span className="flex items-center gap-1" role="group" aria-label={t("insights.leaks.decisionLabel")}>
                    {(["keep", "half", "cut"] as LeakDecision[]).map((option) => (
                      <button
                        key={option}
                        type="button"
                        onClick={() => setDecision(item.id, option)}
                        data-testid={`leak-decision-${item.id}-${option}`}
                        aria-pressed={decision === option}
                        className={cn(
                          "rounded-md border px-1.5 py-0.5 text-[10px] transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                          decision === option
                            ? "border-primary bg-primary text-primary-foreground"
                            : "bg-background text-muted-foreground hover:bg-accent",
                        )}
                      >
                        {option === "cut" ? (
                          <Scissors className="mr-0.5 inline size-2.5" aria-hidden="true" />
                        ) : option === "half" ? (
                          <ArrowDownRight className="mr-0.5 inline size-2.5" aria-hidden="true" />
                        ) : (
                          <Check className="mr-0.5 inline size-2.5" aria-hidden="true" />
                        )}
                        {t(`insights.leaks.short.${option}`)}
                      </button>
                    ))}
                  </span>
                </li>
              );
            })}
          </ul>

          <div className="rounded-xl border border-emerald-500/25 bg-emerald-500/5 p-3" data-testid="leak-simulation-meter">
            <p className="flex items-center gap-1.5 text-xs font-semibold text-emerald-800 dark:text-emerald-300">
              <AlertTriangle className="size-3.5" aria-hidden="true" />
              {t("insights.leaks.meterTitle")}
            </p>
            <div className="mt-2 grid grid-cols-2 gap-2 text-[11px]">
              <div>
                <p className="text-muted-foreground">{t("insights.leaks.monthlySaved")}</p>
                <p className="font-semibold tabular-nums text-emerald-700 dark:text-emerald-300" data-testid="leak-monthly-saved">
                  {fmt.money(simulation.monthlySaved)}
                </p>
              </div>
              <div>
                <p className="text-muted-foreground">{t("insights.leaks.annualCompounded")}</p>
                <p className="font-semibold tabular-nums text-emerald-700 dark:text-emerald-300" data-testid="leak-annual-savings">
                  {fmt.money(simulation.annualCompounded)}
                </p>
              </div>
              <div>
                <p className="text-muted-foreground">{t("insights.leaks.daysLess")}</p>
                <p className="font-semibold tabular-nums" data-testid="leak-days-less">
                  {Math.round(simulation.daysLessInDebt)}
                </p>
              </div>
              <div>
                <p className="text-muted-foreground">{t("insights.leaks.activeCuts")}</p>
                <p className="font-semibold tabular-nums">{simulation.activeCuts}</p>
              </div>
            </div>
            <p className="mt-2 text-[10px] text-muted-foreground">
              {t("insights.leaks.localNote", {
                rate: fmt.share(data.cdiNetMonthly * 100, 2),
                annual: fmt.money(annualCompoundedSavings(simulation.monthlySaved, data.cdiNetMonthly)),
              })}
            </p>
            <Button
              type="button"
              size="sm"
              variant="outline"
              className="mt-2 h-7 text-[10px]"
              onClick={reset}
              data-testid="leak-reset"
            >
              {t("insights.actions.reset")}
            </Button>
          </div>
        </div>
      </div>
    </ChartCard>
  );
}
