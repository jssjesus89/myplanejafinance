"use client";

import * as React from "react";
import { Download, Printer, Scale } from "lucide-react";
import { Alert } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { AmountValue } from "@/components/ui/amount-value";
import { usePrivacy } from "@/components/privacy/privacy-provider";
import { postJson } from "@/lib/client";
import { useI18n } from "@/lib/i18n/provider";
import { formatDateForLocale } from "@/lib/i18n";
import {
  buildConsolidatedAccountsCsv,
  type AccountsConsolidatedReport,
} from "@/lib/accounts/consolidated";
import { cn } from "@/lib/utils";
import { useDashboardDrilldownOptional } from "./drilldown/dashboard-drilldown-provider";

/**
 * Demonstrativo Consolidado por Conta (Anonimizado).
 *
 * - Exibe apenas `displayAlias` neutro (Conta 01, Conta 02...; Account 01 em
 *   en-US), sem nome/sigla/COMPE/ISPB/logotipo/cor de instituição.
 * - Valores monetários usam <AmountValue /> (Modo Discreto mascara DOM,
 *   aria-label e title via PrivacyShieldBar).
 * - Exportação CSV (CWE-1236) e impressão/PDF auditam `privacy.report_exported`
 *   via POST /api/insights/export-audit, sem enviar valores.
 */
export function ConsolidatedAccountsCard({
  report,
  periodLabel,
  isRetroactive = false,
}: {
  report: AccountsConsolidatedReport;
  periodLabel?: string;
  isRetroactive?: boolean;
}) {
  const { t, locale } = useI18n();
  const privacy = usePrivacy();
  const drilldown = useDashboardDrilldownOptional();
  const highlightedAccountId = drilldown?.highlightedAccountId ?? null;
  const [busy, setBusy] = React.useState<"csv" | "print" | null>(null);
  const total = report.consolidated;

  const auditExport = async (format: "CSV" | "PRINT") => {
    await postJson("/api/insights/export-audit", {
      chartId: "accountsConsolidated",
      format,
      anonymizedIndex: false,
    });
  };

  const handleExportCsv = async () => {
    setBusy("csv");
    try {
      await auditExport("CSV");
      const csv = buildConsolidatedAccountsCsv(report, { locale });
      const blob = new Blob([csv], { type: "text/csv;charset=utf-8" });
      const url = URL.createObjectURL(blob);
      const anchor = document.createElement("a");
      anchor.href = url;
      anchor.download = locale === "en-US" ? "consolidated-accounts.csv" : "demonstrativo-contas.csv";
      anchor.rel = "noopener";
      document.body.appendChild(anchor);
      anchor.click();
      anchor.remove();
      URL.revokeObjectURL(url);
    } finally {
      setBusy(null);
    }
  };

  const handlePrint = async () => {
    setBusy("print");
    try {
      await auditExport("PRINT");
      window.print();
    } finally {
      setBusy(null);
    }
  };

  return (
    <Card data-testid="consolidated-accounts-card">
      <CardHeader className="flex-col gap-3 sm:flex-row sm:items-start sm:justify-between sm:space-y-0">
        <div>
          <CardTitle className="flex items-center gap-2 text-base">
            <Scale className="size-4 text-primary" />
            {t("dashboard.accounts.title")}
          </CardTitle>
          <CardDescription>
            {t("dashboard.accounts.description", {
              period: periodLabel ?? t("dashboard.accounts.currentPeriod"),
            })}
          </CardDescription>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => void handleExportCsv()}
            disabled={busy !== null}
            data-testid="consolidated-export-csv"
          >
            <Download className="size-3.5" /> {t("dashboard.accounts.exportCsv")}
          </Button>
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => void handlePrint()}
            disabled={busy !== null}
            data-testid="consolidated-print"
          >
            <Printer className="size-3.5" /> {t("dashboard.accounts.print")}
          </Button>
        </div>
      </CardHeader>
      <CardContent className="space-y-3">
        {total.hasCutoffDivergence ? (
          <Alert
            variant="warning"
            title={t("dashboard.accounts.cutoffWarningTitle")}
            data-testid="consolidated-cutoff-warning"
          >
            {t("dashboard.accounts.cutoffWarningText")}
          </Alert>
        ) : null}
        {isRetroactive ? (
          <p className="text-[11px] text-muted-foreground" data-testid="consolidated-retroactive-note">
            {t("dashboard.accounts.retroactiveNote")}
          </p>
        ) : null}

        <div className="scroll-thin overflow-x-auto rounded-xl border">
          <table className="w-full min-w-[980px] text-left text-xs">
            <thead className="bg-muted/50 text-[10px] uppercase tracking-wider text-muted-foreground">
              <tr>
                <th className="px-3 py-2 font-medium">{t("dashboard.accounts.col.account")}</th>
                <th className="px-3 py-2 font-medium">{t("dashboard.accounts.col.cutoff")}</th>
                <th className="px-3 py-2 font-medium">{t("dashboard.accounts.col.checksum")}</th>
                <th className="px-3 py-2 text-right font-medium">{t("dashboard.accounts.col.balance")}</th>
                <th className="px-3 py-2 text-right font-medium">{t("dashboard.accounts.col.overdraftUsed")}</th>
                <th className="px-3 py-2 text-right font-medium">{t("dashboard.accounts.col.availableLimit")}</th>
                <th className="px-3 py-2 text-right font-medium">{t("dashboard.accounts.col.share")}</th>
              </tr>
            </thead>
            <tbody>
              {report.accounts.map((account, index) => {
                const isHighlighted = highlightedAccountId === account.id;
                return (
                <tr
                  key={account.id}
                  tabIndex={-1}
                  className={cn(
                    "border-t outline-none transition-colors duration-500 motion-reduce:transition-none",
                    isHighlighted && "bg-primary/10",
                  )}
                  data-testid={`consolidated-account-row-${index}`}
                  data-highlighted={isHighlighted ? "true" : undefined}
                  data-amount-tone={account.balance > 0 ? "in" : account.balance < 0 ? "out" : "neutral"}
                >
                  <td className="px-3 py-2.5">
                    <p className="font-semibold">{account.displayAlias}</p>
                    {account.withoutHistoryUntilPeriod ? (
                      <p className="text-[10px] text-muted-foreground">
                        {t("dashboard.accounts.noHistoryUntilPeriod")}
                      </p>
                    ) : null}
                  </td>
                  <td className="px-3 py-2.5 text-muted-foreground">
                    {account.lastStatementDate
                      ? formatDateForLocale(account.lastStatementDate, locale)
                      : t("dashboard.accounts.noCutoff")}
                  </td>
                  <td className="px-3 py-2.5">
                    <Badge
                      variant={account.checksumVerified ? "success" : "warning"}
                      className="text-[10px]"
                      data-testid={`consolidated-checksum-${index}`}
                    >
                      {account.checksumVerified
                        ? t("dashboard.accounts.checksumVerified")
                        : t("dashboard.accounts.checksumCheck")}
                    </Badge>
                  </td>
                  <td className="px-3 py-2.5 text-right">
                    <AmountValue
                      value={account.balance}
                      mode="signed"
                      showSign
                      showIcon={false}
                      className="justify-end text-xs"
                      testId={`consolidated-balance-${index}`}
                    />
                  </td>
                  <td className="px-3 py-2.5 text-right">
                    <AmountValue
                      value={account.usedOverdraft}
                      mode="debt"
                      showSign={account.usedOverdraft > 0}
                      showIcon={false}
                      className="justify-end text-xs"
                      testId={`consolidated-overdraft-used-${index}`}
                    />
                  </td>
                  <td className="px-3 py-2.5 text-right">
                    <AmountValue
                      value={account.availableOverdraft}
                      mode="signed"
                      showSign={false}
                      showIcon={false}
                      className="justify-end text-xs"
                      testId={`consolidated-available-${index}`}
                    />
                  </td>
                  <td className="px-3 py-2.5 text-right">
                    <span className="inline-flex flex-col items-end leading-tight">
                      <span className="text-[9px] uppercase tracking-wider text-muted-foreground">
                        {account.balance >= 0
                          ? t("dashboard.accounts.liquidityShare")
                          : t("dashboard.accounts.debtShare")}
                      </span>
                      <span className="font-semibold tabular-nums" data-testid={`consolidated-share-${index}`}>
                        {privacy.formatShare(
                          account.balance >= 0
                            ? account.liquiditySharePercent
                            : account.debtSharePercent,
                          1,
                        )}
                      </span>
                    </span>
                  </td>
                </tr>
                );
              })}
              {report.accounts.length === 0 ? (
                <tr className="border-t">
                  <td colSpan={7} className="px-3 py-6 text-center text-muted-foreground">
                    {t("dashboard.accounts.empty")}
                  </td>
                </tr>
              ) : null}
            </tbody>
            <tfoot>
              <tr
                className="border-t-2 border-border bg-muted/40 font-semibold"
                data-testid="consolidated-total-row"
              >
                <td className="px-3 py-3" colSpan={3}>
                  {t("dashboard.accounts.totalLabel")}
                </td>
                <td className="px-3 py-3 text-right">
                  <AmountValue
                    value={total.totalBalance}
                    mode="signed"
                    showSign
                    showIcon={false}
                    className="justify-end text-xs"
                    testId="consolidated-total-balance"
                  />
                </td>
                <td className="px-3 py-3 text-right">
                  <AmountValue
                    value={total.totalOverdraftUsed}
                    mode="debt"
                    showSign={total.totalOverdraftUsed > 0}
                    showIcon={false}
                    className="justify-end text-xs"
                    testId="consolidated-total-overdraft-used"
                  />
                </td>
                <td className="px-3 py-3 text-right">
                  <AmountValue
                    value={total.totalOverdraftAvailable}
                    mode="signed"
                    showSign={false}
                    showIcon={false}
                    className="justify-end text-xs"
                    testId="consolidated-total-available"
                  />
                </td>
                <td className="px-3 py-3" aria-hidden="true" />
              </tr>
            </tfoot>
          </table>
        </div>
        <p className="text-[10px] text-muted-foreground">{t("dashboard.accounts.privacyNote")}</p>
      </CardContent>
    </Card>
  );
}
