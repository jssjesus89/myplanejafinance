"use client";

import * as React from "react";
import dynamic from "next/dynamic";
import { useSearchParams } from "next/navigation";
import useSWR from "swr";
import { AlertTriangle, FlaskConical, ShieldCheck, Sparkles } from "lucide-react";
import { Alert } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Card } from "@/components/ui/card";
import { usePrivacy } from "@/components/privacy/privacy-provider";
import { parseInsightsDataset, type InsightsDataset } from "@/lib/finance/chart-dtos";
import { parseBiDataset, type BiDataset } from "@/lib/bi/dataset";
import { BiStudio } from "@/components/bi/bi-studio";
import { useI18n } from "@/lib/i18n/provider";
import { cn } from "@/lib/utils";

function ChartSkeleton({ label }: { label: string }) {
  return (
    <Card className="p-5" aria-busy="true" aria-live="polite">
      <div className="h-4 w-40 animate-pulse rounded bg-muted" />
      <div className="mt-2 h-3 w-64 max-w-full animate-pulse rounded bg-muted" />
      <div className="mt-4 h-56 w-full animate-pulse rounded-xl bg-muted/70" />
      <span className="sr-only">{label}</span>
    </Card>
  );
}

function LoadingChart() {
  const { t } = useI18n();
  return <ChartSkeleton label={t("common.loading")} />;
}

const loadingChart = () => <LoadingChart />;

const ScopeMorphHeader = dynamic(
  () => import("@/components/charts/studio/scope-morph-header").then((mod) => mod.ScopeMorphHeader),
  { ssr: false, loading: loadingChart },
);
const LeakVortexChart = dynamic(
  () => import("@/components/charts/studio/leak-vortex-chart").then((mod) => mod.LeakVortexChart),
  { ssr: false, loading: loadingChart },
);
const InstallmentCliffChart = dynamic(
  () =>
    import("@/components/charts/studio/installment-cliff-chart").then(
      (mod) => mod.InstallmentCliffChart,
    ),
  { ssr: false, loading: loadingChart },
);
const CorporateFloatBridge = dynamic(
  () =>
    import("@/components/charts/studio/corporate-float-bridge").then(
      (mod) => mod.CorporateFloatBridge,
    ),
  { ssr: false, loading: loadingChart },
);
const DebtTerrainMatrix = dynamic(
  () => import("@/components/charts/studio/debt-terrain-matrix").then((mod) => mod.DebtTerrainMatrix),
  { ssr: false, loading: loadingChart },
);
const CashflowHeartbeatMap = dynamic(
  () =>
    import("@/components/charts/studio/cashflow-heartbeat-map").then(
      (mod) => mod.CashflowHeartbeatMap,
    ),
  { ssr: false, loading: loadingChart },
);
const PayslipWaterfallChart = dynamic(
  () =>
    import("@/components/charts/studio/payslip-waterfall-chart").then(
      (mod) => mod.PayslipWaterfallChart,
    ),
  { ssr: false, loading: loadingChart },
);
const WealthCompassGauge = dynamic(
  () => import("@/components/charts/studio/wealth-compass-gauge").then((mod) => mod.WealthCompassGauge),
  { ssr: false, loading: loadingChart },
);
const ScenarioSandbox = dynamic(
  () => import("@/components/charts/studio/scenario-sandbox").then((mod) => mod.ScenarioSandbox),
  { ssr: false, loading: loadingChart },
);
const ReconciliationPulseWidget = dynamic(
  () =>
    import("@/components/charts/studio/reconciliation-pulse-widget").then(
      (mod) => mod.ReconciliationPulseWidget,
    ),
  { ssr: false, loading: loadingChart },
);

type InitialQuery = {
  month: string | null;
  range: string | null;
  days: number | null;
  scopeView: "all" | "personal" | "professional";
  mode: "nominal" | "index";
};

type InsightsPayload = {
  dataset: InsightsDataset;
  bi: BiDataset | null;
};

async function fetchDataset(url: string): Promise<InsightsPayload> {
  const response = await fetch(url, {
    credentials: "same-origin",
    headers: { Accept: "application/json" },
    cache: "no-store",
  });
  if (!response.ok) throw new Error(`insights_${response.status}`);
  const payload = (await response.json()) as { dataset?: unknown; bi?: unknown };
  const parsed = parseInsightsDataset(payload.dataset);
  if (!parsed) throw new Error("insights_invalid_dto");
  return { dataset: parsed, bi: parseBiDataset(payload.bi) };
}

export function InsightsStudio({
  initialDataset,
  initialBiDataset = null,
  initialLoadError,
  initialQuery,
}: {
  initialDataset: InsightsDataset | null;
  initialBiDataset?: BiDataset | null;
  initialLoadError: boolean;
  initialQuery: InitialQuery;
}) {
  const { t } = useI18n();
  const privacy = usePrivacy();
  const searchParams = useSearchParams();

  // Sincroniza `?mode=index` inicial (link compartilhado) com o Modo Índice.
  const initialModeApplied = React.useRef(false);
  React.useEffect(() => {
    if (initialModeApplied.current) return;
    initialModeApplied.current = true;
    if (searchParams?.get("mode") === "index" && !privacy.indexMode) {
      privacy.setIndexMode(true);
    }
  }, [privacy, searchParams]);

  const scopeViewParam = searchParams?.get("scopeView");
  const scopeView: "all" | "personal" | "professional" =
    scopeViewParam === "personal" || scopeViewParam === "professional" ? scopeViewParam : "all";
  const month = searchParams?.get("month") || initialQuery.month || "";
  const range = searchParams?.get("range") || initialQuery.range || "";
  const days = searchParams?.get("days") || (initialQuery.days ? String(initialQuery.days) : "");
  const mode = privacy.indexMode ? "index" : "nominal";

  const query = new URLSearchParams();
  if (/^\d{4}-\d{2}$/.test(month)) query.set("month", month);
  if (range === "current" || range === "last") query.set("range", range);
  if (days && Number(days) >= 1 && Number(days) <= 365) query.set("days", String(Math.round(Number(days))));
  query.set("scopeView", scopeView);
  query.set("mode", mode);
  const key = `/api/insights/charts?${query.toString()}`;

  const { data, error, isValidating } = useSWR<InsightsPayload>(key, fetchDataset, {
    fallbackData: initialDataset
      ? { dataset: initialDataset, bi: initialBiDataset ?? null }
      : undefined,
    revalidateOnMount: false,
    revalidateOnFocus: false,
    shouldRetryOnError: false,
    keepPreviousData: true,
  });

  const dataset = data?.dataset ?? initialDataset;
  const biDataset = data?.bi ?? initialBiDataset ?? null;
  const loading = !dataset && !error && !initialLoadError;

  if (initialLoadError && !dataset) {
    return (
      <Alert variant="destructive" title={t("insights.errorTitle")} data-testid="insights-error">
        {t("insights.errorText")}
      </Alert>
    );
  }

  if (loading) {
    return (
      <div className="space-y-4" data-testid="insights-loading" aria-busy="true">
        <ChartSkeleton label={t("common.loading")} />
        <ChartSkeleton label={t("common.loading")} />
      </div>
    );
  }

  if (!dataset) {
    return (
      <Alert variant="destructive" title={t("insights.errorTitle")} data-testid="insights-error">
        {t("insights.errorText")}
      </Alert>
    );
  }

  const dataForView = dataset;

  return (
    <div
      data-testid="insights-studio"
      data-mode={privacy.indexMode ? "index" : "nominal"}
      data-stealth={privacy.stealth ? "true" : "false"}
      className={cn(
        "space-y-5 overflow-x-hidden transition-opacity motion-reduce:transition-none",
        isValidating && "opacity-90",
      )}
    >
      <div className="flex flex-col gap-2 sm:flex-row sm:items-start sm:justify-between">
        <div>
          <div className="flex flex-wrap items-center gap-2">
            <h1 className="flex items-center gap-2 text-2xl font-semibold tracking-tight sm:text-3xl">
              <Sparkles className="size-6 text-primary" aria-hidden="true" />
              {t("insights.title")}
            </h1>
            <Badge variant="success" className="gap-1 text-[10px]">
              <ShieldCheck className="size-3" aria-hidden="true" />
              {t("insights.lgpdBadge")}
            </Badge>
            <Badge variant="outline" className="gap-1 text-[10px]">
              <FlaskConical className="size-3" aria-hidden="true" />
              {t("insights.localBadge")}
            </Badge>
          </div>
          <p className="mt-1.5 max-w-3xl text-sm text-muted-foreground">{t("insights.subtitle")}</p>
        </div>
      </div>

      <div
        data-testid="insights-cvm-notice"
        className="flex items-start gap-2 rounded-xl border border-border/70 bg-muted/20 px-3 py-2 text-[11px] text-muted-foreground"
      >
        <AlertTriangle className="mt-0.5 size-3.5 shrink-0 text-amber-600" aria-hidden="true" />
        {t("insights.cvmNotice")}
      </div>

      {error ? (
        <Alert variant="warning" data-testid="insights-refresh-error">
          {t("insights.refreshError")}
        </Alert>
      ) : null}

      {biDataset ? <BiStudio dataset={biDataset} /> : null}

      <div className="flex items-center gap-2 pt-2">
        <h2 className="text-base font-semibold tracking-tight">{t("bi.classicSection")}</h2>
        <span className="h-px flex-1 bg-border/70" aria-hidden="true" />
      </div>

      <div className="grid min-w-0 gap-5 xl:grid-cols-2">
        <div className="min-w-0 xl:col-span-2">
          <ScopeMorphHeader data={dataForView.scopeMorph} />
        </div>
        <div className="min-w-0 xl:col-span-2">
          <LeakVortexChart data={dataForView.leaks} />
        </div>
        <div className="min-w-0">
          <InstallmentCliffChart data={dataForView.installments} />
        </div>
        <div className="min-w-0">
          <CorporateFloatBridge data={dataForView.corporateFloat} />
        </div>
        <div className="min-w-0">
          <DebtTerrainMatrix data={dataForView.debtTerrain} />
        </div>
        <div className="min-w-0">
          <CashflowHeartbeatMap data={dataForView.heartbeat} />
        </div>
        <div className="min-w-0">
          <PayslipWaterfallChart data={dataForView.payslip} />
        </div>
        <div className="min-w-0">
          <WealthCompassGauge data={dataForView.wealthCompass} />
        </div>
        <div className="min-w-0 xl:col-span-2">
          <ScenarioSandbox data={dataForView.scenarioSandbox} />
        </div>
        <div className="min-w-0 xl:col-span-2">
          <ReconciliationPulseWidget data={dataForView.reconciliation} />
        </div>
      </div>
    </div>
  );
}
