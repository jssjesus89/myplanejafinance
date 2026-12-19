"use client";

import * as React from "react";
import { Download, FileText, Image as ImageIcon, Printer, Table2 } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { ChartPrivacyBadge } from "@/components/charts/studio/chart-privacy-badge";
import {
  downloadSafeCsv,
  downloadSafePng,
  downloadSafeSvg,
  printSafeReport,
} from "@/components/charts/studio/export-utils";
import { usePrivacy } from "@/components/privacy/privacy-provider";
import type { ChartId } from "@/lib/finance/chart-dtos";
import { PRINT_SANITIZED_SEAL } from "@/lib/finance/export-safe";
import { useI18n } from "@/lib/i18n/provider";
import { cn } from "@/lib/utils";

export type ChartTableData = {
  columns: string[];
  rows: Array<Array<string | number>>;
  caption?: string;
};

/**
 * Card padrão do Laboratório Visual: título, descrição, Raio-X de Privacidade,
 * exportações seguras (CSV/SVG/PNG/Impressão) e equivalente tabular acessível.
 */
export function ChartCard({
  id,
  title,
  description,
  summary,
  processing = "server",
  publicIndicatorsSource,
  table,
  exportRows,
  children,
  className,
  actions,
}: {
  id: ChartId;
  title: string;
  description?: string;
  summary: string;
  processing?: "local" | "server";
  publicIndicatorsSource?: "live" | "fallback" | null;
  table: ChartTableData;
  exportRows?: unknown[][];
  children: React.ReactNode;
  className?: string;
  actions?: React.ReactNode;
}) {
  const { t } = useI18n();
  const privacy = usePrivacy();
  const [showTable, setShowTable] = React.useState(false);
  const [exportingPng, setExportingPng] = React.useState(false);
  const chartRef = React.useRef<HTMLDivElement>(null);
  const anonymizedIndex = privacy.indexMode;
  const fileNameBase = `consultor-financeiro-${id}${anonymizedIndex ? "-base100" : ""}`;

  const rowsForCsv = React.useMemo<unknown[][]>(() => {
    if (exportRows) return exportRows;
    return [table.columns, ...table.rows];
  }, [exportRows, table.columns, table.rows]);

  const handlePng = async () => {
    setExportingPng(true);
    try {
      await downloadSafePng({
        chartId: id,
        filename: fileNameBase,
        container: chartRef.current,
        anonymizedIndex,
      });
    } finally {
      setExportingPng(false);
    }
  };

  return (
    <Card
      data-testid={`chart-card-${id}`}
      data-chart-mode={privacy.indexMode ? "index" : "nominal"}
      data-chart-stealth={privacy.stealth ? "true" : "false"}
      className={cn("print-card overflow-visible", className)}
    >
      <CardHeader className="space-y-2 pb-3">
        <div className="flex items-start justify-between gap-2">
          <div className="min-w-0 space-y-1">
            <CardTitle className="flex flex-wrap items-center gap-2 text-base">
              <span>{title}</span>
              {anonymizedIndex ? (
                <Badge variant="secondary" className="text-[9px]" data-testid={`chart-index-badge-${id}`}>
                  {t("privacy.bar.indexActive")}
                </Badge>
              ) : null}
              {privacy.stealth ? (
                <Badge variant="warning" className="text-[9px]">
                  {t("privacy.bar.stealthActive")}
                </Badge>
              ) : null}
            </CardTitle>
            {description ? <CardDescription>{description}</CardDescription> : null}
          </div>
          <ChartPrivacyBadge
            chartId={id}
            processing={processing}
            publicIndicatorsSource={publicIndicatorsSource ?? null}
          />
        </div>

        <div className="print-hide flex flex-wrap items-center gap-1.5">
          <Button
            type="button"
            size="sm"
            variant="outline"
            className="h-8 gap-1.5 text-[11px]"
            onClick={() => setShowTable((value) => !value)}
            aria-expanded={showTable}
            aria-controls={`chart-table-${id}`}
            data-testid={`chart-table-toggle-${id}`}
          >
            <Table2 className="size-3.5" aria-hidden="true" />
            {showTable ? t("insights.card.hideTable") : t("insights.card.showTable")}
          </Button>
          <Button
            type="button"
            size="sm"
            variant="ghost"
            className="h-8 gap-1.5 text-[11px]"
            onClick={() =>
              downloadSafeCsv({
                chartId: id,
                filename: `${fileNameBase}.csv`,
                rows: rowsForCsv,
                anonymizedIndex,
              })
            }
            data-testid={`export-csv-${id}`}
          >
            <Download className="size-3.5" aria-hidden="true" />
            CSV
          </Button>
          <Button
            type="button"
            size="sm"
            variant="ghost"
            className="h-8 gap-1.5 text-[11px]"
            onClick={() =>
              downloadSafeSvg({
                chartId: id,
                filename: `${fileNameBase}.svg`,
                container: chartRef.current,
                anonymizedIndex,
              })
            }
            data-testid={`export-svg-${id}`}
          >
            <FileText className="size-3.5" aria-hidden="true" />
            SVG
          </Button>
          <Button
            type="button"
            size="sm"
            variant="ghost"
            className="h-8 gap-1.5 text-[11px]"
            onClick={() => void handlePng()}
            disabled={exportingPng}
            data-testid={`export-png-${id}`}
          >
            <ImageIcon className="size-3.5" aria-hidden="true" />
            PNG
          </Button>
          <Button
            type="button"
            size="sm"
            variant="ghost"
            className="h-8 gap-1.5 text-[11px]"
            onClick={() => printSafeReport(id, anonymizedIndex)}
            data-testid={`export-print-${id}`}
          >
            <Printer className="size-3.5" aria-hidden="true" />
            {t("insights.card.print")}
          </Button>
          {actions}
        </div>
      </CardHeader>

      <CardContent className="space-y-4">
        <div className="hidden print:block" data-testid={`print-seal-${id}`}>
          <p className="mb-2 rounded border border-emerald-300 bg-emerald-50 px-2 py-1 text-[10px] font-medium text-emerald-800">
            {PRINT_SANITIZED_SEAL}
            {anonymizedIndex ? ` — ${t("privacy.watermark")}` : ""}
          </p>
        </div>

        <div
          ref={chartRef}
          role="img"
          aria-label={summary}
          data-testid={`chart-figure-${id}`}
          className="min-w-0 max-w-full overflow-hidden"
        >
          {children}
        </div>

        {showTable ? (
          <div
            id={`chart-table-${id}`}
            className="max-h-80 overflow-auto rounded-xl border"
            data-testid={`chart-data-table-${id}`}
          >
            <table className="w-full border-collapse text-left text-[11px]">
              <caption className="sr-only">{table.caption ?? title}</caption>
              <thead className="sticky top-0 bg-muted/90 backdrop-blur">
                <tr>
                  {table.columns.map((column) => (
                    <th
                      key={column}
                      scope="col"
                      className="whitespace-nowrap border-b px-2.5 py-2 font-semibold text-muted-foreground"
                    >
                      {column}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {table.rows.map((row, rowIndex) => (
                  <tr key={rowIndex} className="border-b last:border-0 odd:bg-muted/20">
                    {row.map((cell, cellIndex) => (
                      <td key={cellIndex} className="whitespace-nowrap px-2.5 py-1.5 tabular-nums">
                        {cell}
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : null}
      </CardContent>
    </Card>
  );
}
