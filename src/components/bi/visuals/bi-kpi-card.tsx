"use client";

import * as React from "react";
import { ArrowDownRight, ArrowUpRight, Minus } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { useI18n } from "@/lib/i18n/provider";
import { cn } from "@/lib/utils";
import type { BiKpiMetric } from "@/lib/bi/engine";
import { useBiFilters } from "../bi-filter-provider";
import { BiDataTable, BiMoney, BiSparkline, useBiFormat } from "../bi-primitives";
import { BiWidgetFrame } from "../bi-widget-frame";

type KpiKey = "income" | "expenses" | "result";

function deltaTone(metric: KpiKey, delta: number | null): "good" | "bad" | "neutral" {
  if (delta === null || Math.abs(delta) < 0.005) return "neutral";
  const good = metric === "expenses" ? delta < 0 : delta > 0;
  return good ? "good" : "bad";
}

function DeltaBadge({
  label,
  delta,
  metric,
  testId,
}: {
  label: string;
  delta: number | null;
  metric: KpiKey;
  testId?: string;
}) {
  const { privacy, share } = useBiFormat();
  const tone = deltaTone(metric, delta);
  const Icon = delta === null || Math.abs(delta) < 0.005 ? Minus : delta > 0 ? ArrowUpRight : ArrowDownRight;
  return (
    <span
      data-testid={testId}
      data-delta-tone={tone}
      className={cn(
        "inline-flex items-center gap-1 rounded-full border px-1.5 py-0.5 text-[10px] font-semibold tabular-nums",
        tone === "good"
          ? "border-emerald-500/25 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300"
          : tone === "bad"
            ? "border-rose-500/25 bg-rose-500/10 text-rose-700 dark:text-rose-300"
            : "border-border bg-muted/40 text-muted-foreground",
      )}
    >
      <Icon className="size-3" aria-hidden="true" />
      <span className="text-muted-foreground">{label}</span>
      <span>{delta === null ? (privacy.stealth ? privacy.maskedNumber : "—") : `${delta > 0 ? "+" : ""}${share(delta, 1)}`}</span>
    </span>
  );
}

function buildKpiExport(
  title: string,
  metric: BiKpiMetric,
  formatMoney: (value: number) => string,
): unknown[][] {
  return [
    [title, "Valor", "MoM", "YoY", "Média 6m"],
    [
      title,
      formatMoney(metric.value),
      metric.momPercent === null ? "—" : `${metric.momPercent}%`,
      metric.yoyPercent === null ? "—" : `${metric.yoyPercent}%`,
      metric.average6 === null ? "—" : formatMoney(metric.average6),
    ],
  ];
}

export function BiKpiCard({ metric }: { metric: KpiKey }) {
  const { t } = useI18n();
  const { model } = useBiFilters();
  const { privacy, money, share } = useBiFormat();
  const data = model.kpis[metric];
  const title = t(`bi.kpi.${metric}.title` as const);
  const subtitle = t(`bi.kpi.${metric}.subtitle` as const);
  const transactionType = metric === "income" ? "INCOME" : metric === "expenses" ? "EXPENSE" : undefined;
  const tone = metric === "income" ? "in" : metric === "expenses" ? "out" : data.value >= 0 ? "in" : "out";
  const sparkTone = tone === "in" ? "in" : "out";

  const bulletLabel =
    metric === "result"
      ? t("bi.kpi.savingsTarget")
      : `${t("bi.kpi.vsAverage")}: ${data.average6 === null ? "—" : money(data.average6)}`;
  const bulletVisual = Math.max(0, Math.min(100, (data.bulletPercent / 150) * 100));
  const targetMarker = (100 / 150) * 100;

  const exportRows = React.useCallback(
    () => buildKpiExport(title, data, (value) => money(value)),
    [title, data, money],
  );

  const table = (
    <BiDataTable
      columns={[title, t("bi.kpi.mom"), t("bi.kpi.yoy"), t("bi.kpi.average6")]}
      rows={[
        [
          money(data.value),
          data.momPercent === null ? "—" : share(data.momPercent, 1),
          data.yoyPercent === null ? "—" : share(data.yoyPercent, 1),
          data.average6 === null ? "—" : money(data.average6),
        ],
      ]}
      caption={privacy.stealth ? privacy.maskedLabel : undefined}
      testId={`bi-kpi-table-${metric}`}
    />
  );

  return (
    <BiWidgetFrame
      id={`kpi${metric.charAt(0).toUpperCase()}${metric.slice(1)}`}
      exportId="biKpi"
      title={title}
      subtitle={subtitle}
      table={table}
      exportRows={exportRows}
      bodyClassName="flex flex-col justify-between gap-2 overflow-hidden"
    >
      <div className="flex items-start justify-between gap-2" data-testid={`bi-kpi-${metric}`}>
        <BiMoney
          value={data.value}
          transactionType={transactionType}
          showSign={metric === "result"}
          className="text-xl font-bold tracking-tight sm:text-2xl"
          testId={`bi-kpi-value-${metric}`}
        />
        <BiSparkline
          values={data.trend}
          tone={sparkTone}
          width={104}
          height={32}
          ariaLabel={t("bi.kpi.sparklineAria", { name: title })}
          className="shrink-0"
        />
      </div>

      <div className="flex flex-wrap items-center gap-1.5 print-hide">
        <DeltaBadge label={t("bi.kpi.mom")} delta={data.momPercent} metric={metric} testId={`bi-kpi-mom-${metric}`} />
        {data.yoyPercent !== null ? (
          <DeltaBadge label={t("bi.kpi.yoy")} delta={data.yoyPercent} metric={metric} testId={`bi-kpi-yoy-${metric}`} />
        ) : null}
        {metric === "result" && data.savingsRatePercent !== null ? (
          <Badge variant="secondary" className="text-[10px] tabular-nums">
            {share(data.savingsRatePercent, 1)}
          </Badge>
        ) : null}
      </div>

      <div className="space-y-1">
        <div className="flex items-center justify-between gap-2 text-[10px] text-muted-foreground">
          <span className="truncate">{bulletLabel}</span>
          <span className="tabular-nums print-hide">{privacy.stealth ? privacy.maskedNumber : `${Math.round(data.bulletPercent)}%`}</span>
        </div>
        <div
          role="img"
          aria-label={t("bi.kpi.bulletAria", { name: title })}
          className="relative h-1.5 w-full overflow-hidden rounded-full bg-muted"
          data-testid={`bi-kpi-bullet-${metric}`}
        >
          <div
            className={cn(
              "h-full rounded-full transition-[width] duration-500 motion-reduce:transition-none",
              tone === "in" ? "bg-emerald-500" : tone === "out" ? "bg-rose-500" : "bg-slate-400",
            )}
            style={{ width: `${bulletVisual}%` }}
          />
          <span
            aria-hidden="true"
            className="absolute top-0 h-full w-px bg-foreground/50"
            style={{ left: `${targetMarker}%` }}
          />
        </div>
      </div>
    </BiWidgetFrame>
  );
}
