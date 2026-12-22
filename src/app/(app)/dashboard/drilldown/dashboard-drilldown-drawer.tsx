"use client";

import * as React from "react";
import { ChevronLeft, ChevronRight, Download, Loader2, X } from "lucide-react";
import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Drawer } from "@/components/ui/drawer";
import { Skeleton } from "@/components/ui/skeleton";
import { postJson } from "@/lib/client";
import {
  DASHBOARD_DRILLDOWN_KEYS,
  adjacentDashboardDrilldownKey,
  buildDashboardDrilldownCsv,
  dashboardDrilldownCsvFilename,
  dashboardDrilldownIndex,
  type DashboardDrilldownKey,
} from "@/lib/finance/dashboard-drilldown";
import type { MessageKey } from "@/lib/i18n";
import { useI18n } from "@/lib/i18n/provider";
import { useDashboardDrilldown } from "./dashboard-drilldown-provider";
import {
  ChequeEspecialDrawer,
  LimitsDrawer,
  SaldoConsolidadoDrawer,
  SaldosPositivosDrawer,
} from "./drilldown-accounts";
import { ResultadoDrawer, TransactionsDrawer } from "./drilldown-transactions";

const DRAWER_TITLE_KEYS: Record<DashboardDrilldownKey, MessageKey> = {
  "saldo-consolidado": "dashboard.metric.consolidatedBalance",
  "saldos-positivos": "dashboard.metric.positiveBalances",
  "cheque-especial": "dashboard.metric.overdraftUsedTotal",
  entradas: "dashboard.metric.totalIncome",
  saidas: "dashboard.metric.totalExpenses",
  "limite-total": "dashboard.metric.overdraftLimitTotal",
  "limite-disponivel": "dashboard.metric.limitAvailableTotal",
  "resultado-periodo": "dashboard.metric.periodResult",
};

function DrawerSkeleton({ label }: { label: string }) {
  return (
    <div
      className="space-y-4"
      role="status"
      aria-busy="true"
      aria-live="polite"
      data-testid="drilldown-skeleton"
    >
      <span className="sr-only">{label}</span>
      <Skeleton className="h-24 w-full rounded-2xl motion-reduce:animate-none" />
      <div className="grid gap-2 sm:grid-cols-3">
        <Skeleton className="h-16 rounded-xl motion-reduce:animate-none" />
        <Skeleton className="h-16 rounded-xl motion-reduce:animate-none" />
        <Skeleton className="h-16 rounded-xl motion-reduce:animate-none" />
      </div>
      <Skeleton className="h-40 w-full rounded-xl motion-reduce:animate-none" />
      <Skeleton className="h-28 w-full rounded-xl motion-reduce:animate-none" />
    </div>
  );
}

class DrawerErrorBoundary extends React.Component<
  {
    children: React.ReactNode;
    resetKey: string;
    title: string;
    text: string;
    retryLabel: string;
  },
  { hasError: boolean }
> {
  state = { hasError: false };

  static getDerivedStateFromError() {
    return { hasError: true };
  }

  componentDidUpdate(previous: { resetKey: string }) {
    if (previous.resetKey !== this.props.resetKey && this.state.hasError) {
      this.setState({ hasError: false });
    }
  }

  render() {
    if (this.state.hasError) {
      return (
        <Alert
          variant="destructive"
          title={this.props.title}
          data-testid="drilldown-error"
        >
          <div className="space-y-2">
            <p>{this.props.text}</p>
            <Button
              type="button"
              size="sm"
              variant="outline"
              onClick={() => this.setState({ hasError: false })}
              data-testid="drilldown-retry"
            >
              {this.props.retryLabel}
            </Button>
          </div>
        </Alert>
      );
    }
    return this.props.children;
  }
}

function DrawerContent({ detail }: { detail: DashboardDrilldownKey }) {
  switch (detail) {
    case "saldo-consolidado":
      return <SaldoConsolidadoDrawer />;
    case "saldos-positivos":
      return <SaldosPositivosDrawer />;
    case "cheque-especial":
      return <ChequeEspecialDrawer />;
    case "entradas":
      return <TransactionsDrawer mode="income" />;
    case "saidas":
      return <TransactionsDrawer mode="expense" />;
    case "limite-total":
      return <LimitsDrawer variant="limit" />;
    case "limite-disponivel":
      return <LimitsDrawer variant="available" />;
    case "resultado-periodo":
      return <ResultadoDrawer />;
    default:
      return null;
  }
}

/**
 * Drawer lateral do drill-down do Dashboard.
 *
 * - Cabeçalho com título traduzido, navegação *Anterior / Próximo* (sem fechar
 *   o painel), posição e botão X; `Esc`, overlay e X fecham.
 * - `aria-label`/`aria-labelledby` traduzidos e sem valores monetários.
 * - Exportar CSV: audita `privacy.report_exported` via
 *   `POST /api/insights/export-audit` (chartId fechado `accountsConsolidated`,
 *   nunca valores/descrições) e gera o arquivo com `buildSafeCsv` (CWE-1236).
 * - Skeleton com `aria-busy` na troca de indicador e error boundary com
 *   *Tentar novamente*; estado vazio tratado em cada Drawer.
 */
export function DashboardDrilldownDrawer() {
  const { active, close, navigate, dataset } = useDashboardDrilldown();
  const { t, locale } = useI18n();
  const titleId = React.useId();
  const descId = React.useId();
  const [busy, setBusy] = React.useState(false);
  const [exportError, setExportError] = React.useState<string | null>(null);
  const [exported, setExported] = React.useState(false);
  const [readyKey, setReadyKey] = React.useState<DashboardDrilldownKey | null>(null);

  React.useEffect(() => {
    if (!active) {
      setReadyKey(null);
      return;
    }
    setReadyKey(null);
    const frame = window.requestAnimationFrame(() => setReadyKey(active));
    return () => window.cancelAnimationFrame(frame);
  }, [active]);

  React.useEffect(() => {
    setExportError(null);
    setExported(false);
    setBusy(false);
  }, [active]);

  if (!active) {
    return null;
  }

  const title = t(DRAWER_TITLE_KEYS[active]);
  const previous = adjacentDashboardDrilldownKey(active, -1);
  const next = adjacentDashboardDrilldownKey(active, 1);
  const loading = readyKey !== active;

  const handleExportCsv = async () => {
    setBusy(true);
    setExportError(null);
    setExported(false);
    try {
      await postJson("/api/insights/export-audit", {
        chartId: "accountsConsolidated",
        format: "CSV",
        anonymizedIndex: false,
      });
      const csv = buildDashboardDrilldownCsv(dataset, active, { locale });
      const blob = new Blob([csv], { type: "text/csv;charset=utf-8" });
      const url = URL.createObjectURL(blob);
      const anchor = document.createElement("a");
      anchor.href = url;
      anchor.download = dashboardDrilldownCsvFilename(active, locale);
      anchor.rel = "noopener";
      document.body.appendChild(anchor);
      anchor.click();
      anchor.remove();
      URL.revokeObjectURL(url);
      setExported(true);
    } catch {
      setExportError(t("dashboard.drilldown.exportError"));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Drawer
      open
      onClose={close}
      ariaLabel={t("dashboard.drilldown.drawerAria", { title })}
      labelledBy={titleId}
      describedBy={descId}
      testId="drilldown-drawer"
    >
      <header className="shrink-0 border-b px-4 pb-3 pt-3 sm:px-5">
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0">
            <h2
              id={titleId}
              className="text-base font-semibold leading-tight tracking-tight sm:text-lg"
              data-testid="drilldown-title"
            >
              {title}
            </h2>
            <p id={descId} className="mt-1 text-[11px] text-muted-foreground">
              {dataset.periodLabel
                ? t("dashboard.drilldown.period", { period: dataset.periodLabel })
                : t("dashboard.drilldown.privacyNote")}
            </p>
          </div>
          <button
            type="button"
            onClick={close}
            aria-label={t("common.close")}
            title={t("common.close")}
            data-drawer-initial-focus
            data-testid="drilldown-close"
            className="inline-flex size-8 shrink-0 cursor-pointer items-center justify-center rounded-lg border bg-background text-muted-foreground transition hover:bg-accent hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-card motion-reduce:transition-none"
          >
            <X className="size-4" aria-hidden="true" />
          </button>
        </div>

        <nav
          className="mt-3 flex items-center justify-between gap-2"
          aria-label={t("dashboard.drilldown.navAria")}
        >
          <Button
            type="button"
            size="sm"
            variant="outline"
            onClick={() => navigate(-1)}
            disabled={!previous}
            aria-label={t("dashboard.drilldown.prevAria")}
            data-testid="drilldown-prev"
            className="h-7 gap-1 px-2 text-[11px]"
          >
            <ChevronLeft className="size-3.5" aria-hidden="true" />
            {t("dashboard.drilldown.prev")}
          </Button>
          <span
            className="text-[10px] font-medium tabular-nums text-muted-foreground"
            data-testid="drilldown-position"
          >
            {t("dashboard.drilldown.position", {
              current: dashboardDrilldownIndex(active),
              total: DASHBOARD_DRILLDOWN_KEYS.length,
            })}
          </span>
          <Button
            type="button"
            size="sm"
            variant="outline"
            onClick={() => navigate(1)}
            disabled={!next}
            aria-label={t("dashboard.drilldown.nextAria")}
            data-testid="drilldown-next"
            className="h-7 gap-1 px-2 text-[11px]"
          >
            {t("dashboard.drilldown.next")}
            <ChevronRight className="size-3.5" aria-hidden="true" />
          </Button>
        </nav>
      </header>

      <div
        className="scroll-thin flex-1 overflow-y-auto px-4 py-4 sm:px-5"
        aria-busy={loading ? "true" : undefined}
        data-testid="drilldown-body"
      >
        <DrawerErrorBoundary
          resetKey={active}
          title={t("dashboard.drilldown.errorTitle")}
          text={t("dashboard.drilldown.errorText")}
          retryLabel={t("dashboard.drilldown.retry")}
        >
          {loading ? (
            <DrawerSkeleton label={t("dashboard.drilldown.loading")} />
          ) : (
            <DrawerContent detail={active} />
          )}
        </DrawerErrorBoundary>
        <p
          className="mt-4 text-[10px] leading-relaxed text-muted-foreground"
          data-testid="drilldown-privacy-note"
        >
          {t("dashboard.drilldown.privacyNote")}
        </p>
      </div>

      <footer className="shrink-0 border-t bg-card/95 px-4 py-3 sm:px-5">
        {exportError ? (
          <Alert
            variant="destructive"
            className="mb-2 py-2 text-[11px]"
            data-testid="drilldown-export-error"
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span>{exportError}</span>
              <Button
                type="button"
                size="sm"
                variant="outline"
                onClick={() => void handleExportCsv()}
                disabled={busy}
                data-testid="drilldown-export-retry"
                className="h-7 text-[11px]"
              >
                {t("dashboard.drilldown.retry")}
              </Button>
            </div>
          </Alert>
        ) : null}
        <div className="flex flex-wrap items-center justify-between gap-2">
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => void handleExportCsv()}
            disabled={busy}
            data-testid="drilldown-export-csv"
          >
            {busy ? (
              <Loader2 className="size-3.5 animate-spin motion-reduce:animate-none" aria-hidden="true" />
            ) : (
              <Download className="size-3.5" aria-hidden="true" />
            )}
            {busy ? t("dashboard.drilldown.exportBusy") : t("dashboard.accounts.exportCsv")}
          </Button>
          <span
            className="text-[10px] text-muted-foreground"
            role="status"
            aria-live="polite"
            data-testid="drilldown-export-status"
          >
            {exported ? t("dashboard.drilldown.exportSuccess") : ""}
          </span>
        </div>
      </footer>
    </Drawer>
  );
}
