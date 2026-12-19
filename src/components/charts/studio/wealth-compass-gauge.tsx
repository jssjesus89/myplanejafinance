"use client";

import * as React from "react";
import { Compass, Info, TrendingUp } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { ChartCard } from "@/components/charts/studio/chart-card";
import { useStudioFormat } from "@/components/charts/studio/use-studio-format";
import type { InsightsWealthCompass } from "@/lib/finance/chart-dtos";
import { cn } from "@/lib/utils";

const PHASE_COLOR = { 1: "#dc2626", 2: "#d97706", 3: "#059669" } as const;

/**
 * 8. Bússola das 3 Fases Patrimoniais: gauge radial progressivo, próximo passo
 * matemático (educativo — aviso CVM) e comparação com Selic/CDI públicos.
 */
export function WealthCompassGauge({ data }: { data: InsightsWealthCompass }) {
  const fmt = useStudioFormat();
  const { t } = fmt;
  const radius = 64;
  const circumference = 2 * Math.PI * radius;
  const progressOffset = circumference * (1 - Math.min(100, Math.max(0, data.progressPercent)) / 100);
  const activeColor = PHASE_COLOR[data.phase];

  const nextStepText = t(`insights.compass.nextStep.${data.nextStepKey}`, {
    reserve: data.reserveMonths.toFixed(1),
    target: data.reserveTargetMonths,
  });

  const summary = t("insights.compass.summary", {
    phase: data.phase,
    progress: fmt.share(data.progressPercent),
    reserve: data.reserveMonths.toFixed(1),
  });

  const table = {
    columns: [t("insights.table.indicator"), t("insights.table.value")],
    rows: [
      [t("insights.compass.phaseLabel"), `${data.phase} / 3`],
      [t("insights.compass.progressLabel"), fmt.share(data.progressPercent)],
      [t("insights.compass.reserveMonthsLabel"), `${data.reserveMonths.toFixed(1)} / ${data.reserveTargetMonths}`],
      [t("insights.compass.emergencyFund"), fmt.money(data.emergencyFund)],
      [t("insights.compass.toxicBalance"), fmt.money(data.toxicBalance)],
      [t("insights.compass.toxicInterest"), fmt.money(data.toxicMonthlyInterest)],
      [t("insights.compass.totalDebt"), fmt.money(data.totalDebt)],
      [t("insights.compass.netWorth"), fmt.money(data.netWorth)],
      [t("insights.compass.selic"), fmt.rate(data.indicators.selicAnnualPercent)],
      [t("insights.compass.cdi"), fmt.rate(data.indicators.cdiAnnualPercent)],
      [t("insights.compass.cdiNet"), fmt.rate(data.indicators.cdiNetMonthlyPercent)],
    ],
  };

  return (
    <ChartCard
      id="wealthCompass"
      title={t("insights.compass.title")}
      description={t("insights.compass.description")}
      summary={summary}
      processing="server"
      publicIndicatorsSource={data.indicators.source}
      table={table}
    >
      <div data-testid="wealth-compass-gauge" className="grid gap-4 sm:grid-cols-[minmax(0,220px)_minmax(0,1fr)]">
        <div className="flex flex-col items-center gap-2">
          <svg
            data-export-svg
            viewBox="0 0 180 180"
            className="size-44"
            role="img"
            aria-label={summary}
          >
            <circle cx="90" cy="90" r={radius} fill="none" stroke="hsl(var(--border))" strokeWidth="12" />
            <circle
              cx="90"
              cy="90"
              r={radius}
              fill="none"
              stroke={activeColor}
              strokeWidth="12"
              strokeLinecap="round"
              strokeDasharray={circumference}
              strokeDashoffset={progressOffset}
              transform="rotate(-90 90 90)"
              className="transition-all duration-700 motion-reduce:transition-none"
            />
            {[1, 2, 3].map((phase) => {
              const angle = ((phase / 3) * Math.PI * 2) - Math.PI / 2;
              const x = 90 + Math.cos(angle) * radius;
              const y = 90 + Math.sin(angle) * radius;
              return (
                <circle
                  key={phase}
                  cx={x}
                  cy={y}
                  r="5"
                  fill={PHASE_COLOR[phase as 1 | 2 | 3]}
                  stroke="#ffffff"
                  strokeWidth="1.5"
                />
              );
            })}
            <text x="90" y="82" textAnchor="middle" fontSize="9" fill="hsl(var(--muted-foreground))">
              {t("insights.compass.phaseLabel")}
            </text>
            <text x="90" y="106" textAnchor="middle" fontSize="26" fontWeight="700" fill={activeColor}>
              {data.phase}
            </text>
            <text x="90" y="122" textAnchor="middle" fontSize="10" fontWeight="600" fill="hsl(var(--foreground))">
              {fmt.share(data.progressPercent, 0)}
            </text>
          </svg>
          <Badge variant={data.phase === 1 ? "destructive" : data.phase === 2 ? "warning" : "success"}>
            {t(`insights.compass.phase.${data.phase}`)}
          </Badge>
        </div>

        <div className="space-y-3">
          <div className="rounded-xl border border-primary/25 bg-primary/5 p-3">
            <p className="flex items-center gap-1.5 text-xs font-semibold">
              <Compass className="size-3.5 text-primary" aria-hidden="true" />
              {t("insights.compass.nextStepTitle")}
            </p>
            <p className="mt-1 text-[11px] leading-relaxed text-muted-foreground" data-testid="wealth-compass-next-step">
              {nextStepText}
            </p>
          </div>

          <div className="grid grid-cols-2 gap-2 text-[11px]">
            <div className="rounded-lg border bg-muted/20 p-2">
              <p className="text-muted-foreground">{t("insights.compass.reserveMonthsLabel")}</p>
              <p className="font-semibold tabular-nums">
                {data.reserveMonths.toFixed(1)} / {data.reserveTargetMonths}
              </p>
            </div>
            <div className="rounded-lg border bg-muted/20 p-2">
              <p className="text-muted-foreground">{t("insights.compass.emergencyFund")}</p>
              <p className="font-semibold tabular-nums">{fmt.money(data.emergencyFund)}</p>
            </div>
            <div className="rounded-lg border bg-muted/20 p-2">
              <p className="text-muted-foreground">{t("insights.compass.toxicBalance")}</p>
              <p className="font-semibold tabular-nums money-out">{fmt.money(data.toxicBalance)}</p>
            </div>
            <div className="rounded-lg border bg-muted/20 p-2">
              <p className="text-muted-foreground">{t("insights.compass.toxicInterest")}</p>
              <p className="font-semibold tabular-nums money-out">{fmt.money(data.toxicMonthlyInterest)}</p>
            </div>
          </div>

          <div className="space-y-1.5 rounded-xl border bg-muted/20 p-3" data-testid="wealth-compass-indicators">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <p className="flex items-center gap-1.5 text-[11px] font-semibold">
                <TrendingUp className="size-3.5 text-primary" aria-hidden="true" />
                {t("insights.compass.indicatorsTitle")}
              </p>
              <Badge variant={data.indicators.source === "live" ? "success" : "warning"} className="text-[9px]">
                {data.indicators.source === "live"
                  ? t("privacy.xray.sourceLive")
                  : t("privacy.xray.sourceFallback")}
              </Badge>
            </div>
            <div className="grid grid-cols-3 gap-2 text-[10px] text-muted-foreground">
              <div>
                <p>{t("insights.compass.selic")}</p>
                <p className="font-semibold tabular-nums text-foreground">{fmt.rate(data.indicators.selicAnnualPercent)}</p>
              </div>
              <div>
                <p>{t("insights.compass.cdi")}</p>
                <p className="font-semibold tabular-nums text-foreground">{fmt.rate(data.indicators.cdiAnnualPercent)}</p>
              </div>
              <div>
                <p>{t("insights.compass.cdiNet")}</p>
                <p className="font-semibold tabular-nums text-foreground">{fmt.rate(data.indicators.cdiNetMonthlyPercent)}</p>
              </div>
            </div>
            <div className="space-y-1">
              {[
                { label: "Selic", value: data.indicators.selicAnnualPercent, color: "#0d9488" },
                { label: "CDI", value: data.indicators.cdiAnnualPercent, color: "#2563eb" },
              ].map((item) => (
                <div key={item.label} className="flex items-center gap-2 text-[9px]">
                  <span className="w-8 text-muted-foreground">{item.label}</span>
                  <div className="h-1.5 flex-1 rounded-full bg-muted">
                    <div
                      className="h-full rounded-full"
                      style={{ width: `${Math.min(100, Math.max(0, item.value))}%`, backgroundColor: item.color }}
                    />
                  </div>
                  <span className="w-12 text-right tabular-nums">{fmt.rate(item.value)}</span>
                </div>
              ))}
            </div>
          </div>
        </div>
      </div>

      <div
        className={cn(
          "mt-3 flex items-start gap-1.5 rounded-lg border border-border/70 bg-muted/20 px-2.5 py-1.5 text-[10px] text-muted-foreground",
        )}
        data-testid="cvm-notice"
      >
        <Info className="mt-0.5 size-3 shrink-0" aria-hidden="true" />
        {t("insights.cvmNotice")}
      </div>
    </ChartCard>
  );
}
