"use client";

import * as React from "react";
import { CheckCircle2, ShieldAlert, ShieldCheck, TriangleAlert } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { ChartCard } from "@/components/charts/studio/chart-card";
import { useStudioFormat } from "@/components/charts/studio/use-studio-format";
import type { InsightsReconciliation } from "@/lib/finance/chart-dtos";
import { cn } from "@/lib/utils";

/**
 * 10. Painel de Integridade & Conciliação Contábil: confiança dos dados sem
 * PII (conciliações, itens a revisar, lacunas de snapshot e saúde LGPD).
 */
export function ReconciliationPulseWidget({ data }: { data: InsightsReconciliation }) {
  const fmt = useStudioFormat();
  const { t } = fmt;
  const radius = 42;
  const circumference = 2 * Math.PI * radius;
  const offset = circumference * (1 - Math.min(100, Math.max(0, data.health.score)) / 100);
  const scoreColor = data.health.score >= 80 ? "#059669" : data.health.score >= 60 ? "#d97706" : "#dc2626";

  const summary = t("insights.reconciliation.summary", {
    score: fmt.share(data.health.score, 0),
    reconciled: data.cardPaymentsReconciled + data.payslipCreditsReconciled,
    review: data.reviewCount,
  });

  const metrics: Array<{ key: string; label: string; value: string; ok: boolean; testId: string }> = [
    {
      key: "card",
      label: t("insights.reconciliation.cardReconciled"),
      value: String(data.cardPaymentsReconciled),
      ok: data.cardPaymentsReconciled > 0,
      testId: "reconciliation-card-count",
    },
    {
      key: "payslip",
      label: t("insights.reconciliation.payslipReconciled"),
      value: String(data.payslipCreditsReconciled),
      ok: data.payslipCreditsReconciled > 0,
      testId: "reconciliation-payslip-count",
    },
    {
      key: "review",
      label: t("insights.reconciliation.reviewCount"),
      value: String(data.reviewCount),
      ok: data.reviewCount === 0,
      testId: "reconciliation-review-count",
    },
    {
      key: "snapshots",
      label: t("insights.reconciliation.snapshotsComplete"),
      value: `${data.snapshotCompleteCount} / ${data.snapshotCompleteCount + data.snapshotGapCount}`,
      ok: data.snapshotGapCount === 0,
      testId: "reconciliation-snapshot-count",
    },
  ];

  const table = {
    columns: [t("insights.table.indicator"), t("insights.table.value"), t("insights.table.status")],
    rows: [
      ...metrics.map((metric) => [
        metric.label,
        metric.value,
        metric.ok ? t("insights.reconciliation.ok") : t("insights.reconciliation.attention"),
      ]),
      [
        t("insights.reconciliation.twoFactor"),
        data.health.twoFactorEnabled ? t("insights.reconciliation.yes") : t("insights.reconciliation.no"),
        data.health.twoFactorEnabled ? t("insights.reconciliation.ok") : t("insights.reconciliation.attention"),
      ],
      [
        t("insights.reconciliation.lastImport"),
        data.health.lastImportDocumentType ?? "—",
        data.health.lastImportSanitized
          ? t("insights.reconciliation.ok")
          : t("insights.reconciliation.attention"),
      ],
      [
        t("insights.reconciliation.piiRemoved"),
        String(data.health.piiRemovedLocalCount),
        data.health.piiRemovedLocalCount > 0 || !data.health.lastImportDocumentType
          ? t("insights.reconciliation.ok")
          : t("insights.reconciliation.attention"),
      ],
    ],
  };

  return (
    <ChartCard
      id="reconciliationPulse"
      title={t("insights.reconciliation.title")}
      description={t("insights.reconciliation.description")}
      summary={summary}
      processing="server"
      table={table}
    >
      <div data-testid="reconciliation-pulse-widget" className="grid gap-4 sm:grid-cols-[minmax(0,180px)_minmax(0,1fr)]">
        <div className="flex flex-col items-center justify-center gap-2">
          <svg
            data-export-svg
            viewBox="0 0 120 120"
            className="size-32"
            role="img"
            aria-label={summary}
          >
            <circle cx="60" cy="60" r={radius} fill="none" stroke="hsl(var(--border))" strokeWidth="10" />
            <circle
              cx="60"
              cy="60"
              r={radius}
              fill="none"
              stroke={scoreColor}
              strokeWidth="10"
              strokeLinecap="round"
              strokeDasharray={circumference}
              strokeDashoffset={offset}
              transform="rotate(-90 60 60)"
            />
            <text x="60" y="58" textAnchor="middle" fontSize="18" fontWeight="700" fill={scoreColor} data-testid="reconciliation-score">
              {fmt.share(data.health.score, 0)}
            </text>
            <text x="60" y="74" textAnchor="middle" fontSize="7" fill="hsl(var(--muted-foreground))">
              {t("insights.reconciliation.scoreLabel")}
            </text>
          </svg>
          <p className="text-center text-[10px] text-muted-foreground">
            {data.snapshotGapCount === 0
              ? t("insights.reconciliation.noGaps")
              : t("insights.reconciliation.gaps", { count: data.snapshotGapCount })}
          </p>
        </div>

        <div className="space-y-3">
          <div className="grid grid-cols-2 gap-2">
            {metrics.map((metric) => (
              <div
                key={metric.key}
                data-testid={metric.testId}
                className={cn(
                  "rounded-xl border p-2.5 text-[11px]",
                  metric.ok ? "border-emerald-500/25 bg-emerald-500/5" : "border-amber-500/30 bg-amber-500/5",
                )}
              >
                <p className="flex items-center gap-1 text-[10px] text-muted-foreground">
                  {metric.ok ? (
                    <CheckCircle2 className="size-3 text-emerald-600" aria-hidden="true" />
                  ) : (
                    <TriangleAlert className="size-3 text-amber-600" aria-hidden="true" />
                  )}
                  {metric.label}
                </p>
                <p className="mt-1 text-base font-semibold tabular-nums">{metric.value}</p>
              </div>
            ))}
          </div>

          <div className="flex flex-wrap items-center gap-1.5">
            <Badge variant={data.health.twoFactorEnabled ? "success" : "warning"} className="gap-1 text-[10px]">
              {data.health.twoFactorEnabled ? (
                <ShieldCheck className="size-3" aria-hidden="true" />
              ) : (
                <ShieldAlert className="size-3" aria-hidden="true" />
              )}
              {data.health.twoFactorEnabled
                ? t("insights.reconciliation.twoFactorOn")
                : t("insights.reconciliation.twoFactorOff")}
            </Badge>
            <Badge
              variant={data.health.lastImportSanitized ? "success" : data.health.lastImportDocumentType ? "warning" : "default"}
              className="text-[10px]"
            >
              {data.health.lastImportSanitized
                ? t("insights.reconciliation.importSanitized")
                : data.health.lastImportDocumentType
                  ? t("insights.reconciliation.importCheck")
                  : t("insights.reconciliation.noImport")}
            </Badge>
            <Badge variant="outline" className="text-[10px]">
              {t("insights.reconciliation.piiRemovedBadge", { count: data.health.piiRemovedLocalCount })}
            </Badge>
          </div>

          {data.snapshotGapMonths.length > 0 ? (
            <div className="flex flex-wrap items-center gap-1 text-[10px] text-muted-foreground" data-testid="reconciliation-gap-months">
              <span>{t("insights.reconciliation.gapMonthsLabel")}:</span>
              {data.snapshotGapMonths.slice(0, 8).map((month) => (
                <span key={month} className="rounded-full border border-amber-500/40 bg-amber-500/10 px-1.5 py-0.5 text-amber-800 dark:text-amber-200">
                  {fmt.formatMonthLabel(month, "short")}
                </span>
              ))}
            </div>
          ) : null}
        </div>
      </div>
    </ChartCard>
  );
}
