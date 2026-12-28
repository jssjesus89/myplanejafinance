"use client";

import * as React from "react";
import dynamic from "next/dynamic";
import {
  Bar,
  BarChart,
  CartesianGrid,
  Line,
  LineChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { AlertTriangle, Box, ShieldCheck } from "lucide-react";
import { Alert } from "@/components/ui/alert";
import { usePrivacy } from "@/components/privacy/privacy-provider";
import { useI18n } from "@/lib/i18n/provider";
import type { MessageKey } from "@/lib/i18n";
import { biUnitsToNumber } from "@/lib/bi/engine";
import type { BiCameraPreset, BiWidgetId } from "@/lib/bi/filter-schema";
import { FINANCE_CHART_COLORS } from "@/lib/finance/amount-tone";
import { simulateDebtPayoff } from "@/lib/finance/scenario-engine";
import { cn } from "@/lib/utils";
import { useBiFilters } from "../bi-filter-provider";
import { BiDataTable, BiTooltipCard, useBiFormat } from "../bi-primitives";
import { BiWidgetFrame } from "../bi-widget-frame";
import type { AccountFlowDatum, AccountFlowHover } from "./account-flow-scene";
import type { LandscapeBar } from "./cashflow-landscape-scene";
import type { DebtSurfaceHover, DebtSurfacePoint } from "./debt-surface-scene";

export type BiThreeKind = "landscape" | "debtSurface" | "accountFlow";

const sceneLoading = () => (
  <div
    className="flex h-full min-h-[180px] w-full items-center justify-center rounded-xl border border-dashed text-[11px] text-muted-foreground"
    aria-busy="true"
  >
    <span className="animate-pulse motion-reduce:animate-none">3D…</span>
  </div>
);

const CashflowLandscapeScene = dynamic(
  () => import("./cashflow-landscape-scene").then((mod) => mod.CashflowLandscapeScene),
  { ssr: false, loading: sceneLoading },
);
const DebtSurfaceScene = dynamic(
  () => import("./debt-surface-scene").then((mod) => mod.DebtSurfaceScene),
  { ssr: false, loading: sceneLoading },
);
const AccountFlowScene = dynamic(
  () => import("./account-flow-scene").then((mod) => mod.AccountFlowScene),
  { ssr: false, loading: sceneLoading },
);

const META: Record<
  BiThreeKind,
  {
    widgetId: BiWidgetId;
    titleKey: MessageKey;
    subtitleKey: MessageKey;
    emptyKey: MessageKey;
  }
> = {
  landscape: {
    widgetId: "landscape3d",
    titleKey: "bi.three.landscape.title",
    subtitleKey: "bi.three.landscape.subtitle",
    emptyKey: "bi.three.landscape.empty",
  },
  debtSurface: {
    widgetId: "debtSurface3d",
    titleKey: "bi.three.debt.title",
    subtitleKey: "bi.three.debt.subtitle",
    emptyKey: "bi.three.debt.empty",
  },
  accountFlow: {
    widgetId: "accountFlow3d",
    titleKey: "bi.three.accounts.title",
    subtitleKey: "bi.three.accounts.subtitle",
    emptyKey: "bi.three.accounts.empty",
  },
};

let cachedWebGLSupport: boolean | null = null;

/** Verifica WebGL uma única vez por sessão (sem texturas/HDRIs ou rede). */
export function detectWebGLSupport(): boolean {
  if (cachedWebGLSupport !== null) return cachedWebGLSupport;
  if (typeof window === "undefined") return false;
  try {
    if (typeof window.WebGLRenderingContext === "undefined") {
      cachedWebGLSupport = false;
      return false;
    }
    const canvas = document.createElement("canvas");
    const context =
      canvas.getContext("webgl2") ||
      canvas.getContext("webgl") ||
      canvas.getContext("experimental-webgl");
    cachedWebGLSupport = Boolean(context);
  } catch {
    cachedWebGLSupport = false;
  }
  return cachedWebGLSupport;
}

function useReducedMotion(): boolean {
  const [reduced, setReduced] = React.useState(false);
  React.useEffect(() => {
    const media = window.matchMedia("(prefers-reduced-motion: reduce)");
    const update = () => setReduced(media.matches);
    update();
    media.addEventListener?.("change", update);
    return () => media.removeEventListener?.("change", update);
  }, []);
  return reduced;
}

const FLOW_LABEL_KEYS: Record<AccountFlowHover["flow"], MessageKey> = {
  income: "bi.three.accounts.flow.income",
  expenses: "bi.three.accounts.flow.expenses",
  transfers: "bi.three.accounts.flow.transfers",
};

export function BiThreeWidget({ kind }: { kind: BiThreeKind }) {
  const { t } = useI18n();
  const privacy = usePrivacy();
  const reducedMotion = useReducedMotion();
  const { dataset, model, filters, cameraRequest, setCameraPreset, toggleCrossFilter } = useBiFilters();
  const { money, compact } = useBiFormat();
  const meta = META[kind];
  const [webglSupported, setWebglSupported] = React.useState<boolean | null>(null);
  const [contextLost, setContextLost] = React.useState(false);
  const [view, setView] = React.useState<"3d" | "2d" | "table">("3d");
  const [landscapeHover, setLandscapeHover] = React.useState<LandscapeBar | null>(null);
  const [accountHover, setAccountHover] = React.useState<AccountFlowHover | null>(null);
  const [debtHover, setDebtHover] = React.useState<DebtSurfaceHover | null>(null);

  React.useEffect(() => {
    setWebglSupported(detectWebGLSupport());
  }, []);

  React.useEffect(() => {
    setLandscapeHover(null);
    setAccountHover(null);
    setDebtHover(null);
  }, [model.filteredCount, model.mode]);

  const handleContextLost = React.useCallback(() => {
    setContextLost(true);
  }, []);

  /* ----------------------------- Dados por tipo ---------------------------- */

  const landscape = React.useMemo(() => {
    const months = model.smallMultiples.months;
    const series = model.smallMultiples.categories.series;
    const bars: LandscapeBar[] = [];
    for (const item of series) {
      item.values.forEach((value, index) => {
        const month = months[index];
        if (!month || value <= 0) return;
        bars.push({
          key: `${item.id}:${month}`,
          categoryId: item.id,
          categoryLabel: item.label || t("bi.noCategory"),
          month,
          value,
          color: item.color || "#0d9488",
        });
      });
    }
    const maxValue = Math.max(0.0001, ...bars.map((bar) => bar.value), model.smallMultiples.categories.maxValue);
    return {
      months,
      series,
      bars,
      categoryCount: new Set(bars.map((bar) => bar.categoryId)).size,
      maxValue,
    };
  }, [model.smallMultiples, t]);

  const accountData = React.useMemo(() => {
    const accounts: AccountFlowDatum[] = model.accountFlows
      .filter((account) => account.income > 0 || account.expenses > 0 || account.transfers > 0)
      .slice(0, 8);
    const maxValue = Math.max(
      0.0001,
      ...accounts.flatMap((account) => [account.income, account.expenses, account.transfers]),
    );
    return { accounts, maxValue };
  }, [model.accountFlows]);

  const debtData = React.useMemo(() => {
    const base = dataset.debts.map((debt) => {
      const balance = biUnitsToNumber(BigInt(debt.balanceValue));
      const installment = biUnitsToNumber(BigInt(debt.installmentValue));
      const scenario = simulateDebtPayoff({
        balance,
        monthlyRate: debt.monthlyRate,
        installment,
        extraMonthly: filters.whatIf.extraDebtPayment,
        maxMonths: 360,
      });
      return {
        id: debt.id,
        label: debt.label,
        monthlyRate: debt.monthlyRate,
        baselineMonths: debt.remainingMonths,
        scenarioMonths:
          filters.whatIf.extraDebtPayment > 0 ? scenario.months : null,
        balance: debt.balanceValue / 100,
        installment: debt.installmentValue / 100,
      };
    });
    const points: DebtSurfacePoint[] = base.map((debt) => ({
      id: debt.id,
      label: debt.label,
      monthlyRate: debt.monthlyRate,
      baselineMonths: debt.baselineMonths,
      scenarioMonths: debt.scenarioMonths,
    }));
    const maxRate = Math.max(0.02, ...base.map((debt) => debt.monthlyRate)) * 1.08;
    const maxMonths = Math.max(
      24,
      Math.min(
        360,
        ...base.map((debt) =>
          Math.max(debt.baselineMonths, debt.scenarioMonths ?? 0),
        ),
      ),
    );
    return { debts: base, points, maxRate, maxMonths };
  }, [dataset.debts, filters.whatIf.extraDebtPayment]);

  /* ------------------------------ Export/table ----------------------------- */

  const debtExportRows = React.useCallback((): unknown[][] => {
    const header = [
      t("bi.three.debt.currentDebts"),
      t("bi.three.debt.axis.rate"),
      t("bi.three.debt.axis.months"),
      t("bi.whatIf.scenario"),
      t("bi.drillThrough.amount"),
      "Parcela",
    ];
    const rows = debtData.debts.map((debt) => [
      debt.label,
      privacy.stealth ? privacy.maskedNumber : `${(debt.monthlyRate * 100).toFixed(2)}%`,
      privacy.stealth ? privacy.maskedNumber : String(debt.baselineMonths),
      debt.scenarioMonths === null
        ? "—"
        : privacy.stealth
          ? privacy.maskedNumber
          : t("bi.whatIf.months", { count: debt.scenarioMonths }),
      money(debt.balance),
      money(debt.installment),
    ]);
    return [header, ...rows];
  }, [debtData.debts, money, privacy.maskedNumber, privacy.stealth, t]);

  const landscapeExportRows = React.useCallback((): unknown[][] => {
    return [
      [t("bi.filter.dimension.category"), t("bi.filter.dimension.month"), t("bi.drillThrough.amount")],
      ...landscape.bars.map((bar) => [bar.categoryLabel, bar.month, money(bar.value)]),
    ];
  }, [landscape.bars, money, t]);

  const accountExportRows = React.useCallback((): unknown[][] => {
    return [
      [t("bi.filter.dimension.account"), t("bi.three.accounts.axis.flow"), t("bi.drillThrough.amount")],
      ...accountData.accounts.flatMap((account) => [
        [account.alias || t("bi.noAccount"), t("bi.three.accounts.flow.income"), money(account.income)],
        [account.alias || t("bi.noAccount"), t("bi.three.accounts.flow.expenses"), money(account.expenses)],
        [account.alias || t("bi.noAccount"), t("bi.three.accounts.flow.transfers"), money(account.transfers)],
      ]),
    ];
  }, [accountData.accounts, money, t]);

  const exportRows =
    kind === "landscape" ? landscapeExportRows : kind === "accountFlow" ? accountExportRows : debtExportRows;

  const accessibleTable =
    kind === "landscape" ? (
      <BiDataTable
        columns={[t("bi.filter.dimension.category"), t("bi.filter.dimension.month"), t("bi.drillThrough.amount")]}
        rows={landscape.bars.map((bar) => [bar.categoryLabel, bar.month, money(bar.value)])}
        caption={t("bi.three.tableHint")}
        emptyLabel={t(meta.emptyKey)}
        testId={`bi-three-table-${kind}`}
      />
    ) : kind === "accountFlow" ? (
      <BiDataTable
        columns={[t("bi.filter.dimension.account"), t("bi.three.accounts.axis.flow"), t("bi.drillThrough.amount")]}
        rows={accountData.accounts.flatMap((account) => [
          [account.alias || t("bi.noAccount"), t("bi.three.accounts.flow.income"), money(account.income)],
          [account.alias || t("bi.noAccount"), t("bi.three.accounts.flow.expenses"), money(account.expenses)],
          [account.alias || t("bi.noAccount"), t("bi.three.accounts.flow.transfers"), money(account.transfers)],
        ])}
        caption={t("bi.three.tableHint")}
        emptyLabel={t(meta.emptyKey)}
        testId={`bi-three-table-${kind}`}
      />
    ) : (
      <BiDataTable
        columns={[
          t("bi.three.debt.currentDebts"),
          t("bi.three.debt.axis.rate"),
          t("bi.three.debt.axis.months"),
          t("bi.whatIf.scenario"),
          t("bi.drillThrough.amount"),
          "Parcela",
        ]}
        rows={debtData.debts.map((debt) => [
          debt.label,
          privacy.stealth ? privacy.maskedNumber : `${(debt.monthlyRate * 100).toFixed(2)}%`,
          privacy.stealth ? privacy.maskedNumber : String(debt.baselineMonths),
          debt.scenarioMonths === null
            ? "—"
            : privacy.stealth
              ? privacy.maskedNumber
              : t("bi.whatIf.months", { count: debt.scenarioMonths }),
          money(debt.balance),
          money(debt.installment),
        ])}
        caption={t("bi.three.tableHint")}
        emptyLabel={t(meta.emptyKey)}
        testId={`bi-three-table-${kind}`}
      />
    );

  /* ------------------------------ Fallback 2D ------------------------------ */

  const renderFallback2D = () => {
    if (kind === "landscape") {
      if (landscape.bars.length === 0) {
        return <p className="flex h-full items-center justify-center text-[11px] text-muted-foreground">{t(meta.emptyKey)}</p>;
      }
      const data = landscape.months.map((month, index) => {
        const row: Record<string, string | number> = { month };
        for (const item of landscape.series) row[item.id] = item.values[index] ?? 0;
        return row;
      });
      return (
        <div className="h-full min-h-[190px] w-full" data-testid="bi-landscape-2d">
          <ResponsiveContainer width="100%" height="100%">
            <BarChart data={data} margin={{ top: 8, right: 8, left: 0, bottom: 0 }}>
              <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="hsl(var(--border))" opacity={0.4} />
              <XAxis dataKey="month" tick={{ fontSize: 9 }} tickLine={false} axisLine={false} />
              <YAxis width={46} tick={{ fontSize: 9 }} tickLine={false} axisLine={false} tickFormatter={(value: number) => compact(Number(value))} />
              <Tooltip
                content={(props) => {
                  if (!props.active || !props.payload?.length) return null;
                  return (
                    <div className="space-y-1 rounded-xl border bg-popover/95 px-2.5 py-2 text-[10px] shadow-lg backdrop-blur">
                      <p className="font-semibold">{String(props.label ?? "")}</p>
                      {props.payload.map((entry) => {
                        const item = landscape.series.find((series) => series.id === entry.dataKey);
                        return (
                          <p key={String(entry.dataKey)} className="flex items-center justify-between gap-3 tabular-nums">
                            <span className="flex items-center gap-1">
                              <span aria-hidden="true" className="inline-block size-2 rounded-full" style={{ backgroundColor: item?.color ?? "#64748b" }} />
                              {item?.label || "—"}
                            </span>
                            <span>{money(Number(entry.value ?? 0))}</span>
                          </p>
                        );
                      })}
                    </div>
                  );
                }}
              />
              {landscape.series.map((item) => (
                <Bar key={item.id} dataKey={item.id} fill={item.color || "#0d9488"} isAnimationActive={false} radius={[2, 2, 0, 0]} />
              ))}
            </BarChart>
          </ResponsiveContainer>
        </div>
      );
    }
    if (kind === "accountFlow") {
      if (accountData.accounts.length === 0) {
        return <p className="flex h-full items-center justify-center text-[11px] text-muted-foreground">{t(meta.emptyKey)}</p>;
      }
      const data = accountData.accounts.map((account) => ({
        alias: account.alias || t("bi.noAccount"),
        income: account.income,
        expenses: account.expenses,
        transfers: account.transfers,
      }));
      return (
        <div className="h-full min-h-[190px] w-full" data-testid="bi-account-flow-2d">
          <ResponsiveContainer width="100%" height="100%">
            <BarChart data={data} margin={{ top: 8, right: 8, left: 0, bottom: 0 }}>
              <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="hsl(var(--border))" opacity={0.4} />
              <XAxis dataKey="alias" tick={{ fontSize: 9 }} tickLine={false} axisLine={false} />
              <YAxis width={46} tick={{ fontSize: 9 }} tickLine={false} axisLine={false} tickFormatter={(value: number) => compact(Number(value))} />
              <Tooltip
                content={(props) => {
                  if (!props.active || !props.payload?.length) return null;
                  return (
                    <BiTooltipCard
                      title={String(props.label ?? "")}
                      value={money(Number(props.payload[0]?.value ?? 0))}
                      testId="bi-three-tooltip"
                    />
                  );
                }}
              />
              <Bar dataKey="income" fill={FINANCE_CHART_COLORS.income} isAnimationActive={false} radius={[2, 2, 0, 0]} />
              <Bar dataKey="expenses" fill={FINANCE_CHART_COLORS.expense} isAnimationActive={false} radius={[2, 2, 0, 0]} />
              <Bar dataKey="transfers" fill={FINANCE_CHART_COLORS.transfer} isAnimationActive={false} radius={[2, 2, 0, 0]} />
            </BarChart>
          </ResponsiveContainer>
        </div>
      );
    }
    const schedule = model.whatIf.schedule;
    if (!debtData.debts.length || schedule.length < 2) {
      return <p className="flex h-full items-center justify-center text-[11px] text-muted-foreground">{t(meta.emptyKey)}</p>;
    }
    return (
      <div className="h-full min-h-[190px] w-full" data-testid="bi-debt-surface-2d">
        <ResponsiveContainer width="100%" height="100%">
          <LineChart data={schedule} margin={{ top: 8, right: 8, left: 0, bottom: 0 }}>
            <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="hsl(var(--border))" opacity={0.4} />
            <XAxis
              dataKey="monthIndex"
              tick={{ fontSize: 9 }}
              tickLine={false}
              axisLine={false}
              tickFormatter={(value: number) => (privacy.stealth ? privacy.maskedNumber : `M${value}`)}
            />
            <YAxis width={46} tick={{ fontSize: 9 }} tickLine={false} axisLine={false} tickFormatter={(value: number) => compact(Number(value))} />
            <Tooltip
              content={(props) => {
                if (!props.active || !props.payload?.length) return null;
                const point = props.payload[0]!.payload as { monthIndex: number; base: number | null; projected: number | null };
                return (
                  <div className="space-y-1 rounded-xl border bg-popover/95 px-3 py-2 text-[10px] shadow-lg backdrop-blur">
                    <p className="font-semibold">{t("bi.whatIf.scenario")}</p>
                    <p className="tabular-nums">{money(point.projected ?? 0)}</p>
                    {!privacy.stealth && point.base !== null ? (
                      <p className="text-muted-foreground tabular-nums">{t("bi.whatIf.base")}: {money(point.base)}</p>
                    ) : null}
                  </div>
                );
              }}
            />
            <Line type="monotone" dataKey="base" stroke="#64748b" strokeDasharray="4 3" strokeWidth={1.5} dot={false} isAnimationActive={false} connectNulls />
            <Line type="monotone" dataKey="projected" stroke="#0d9488" strokeWidth={2} dot={false} isAnimationActive={false} connectNulls />
          </LineChart>
        </ResponsiveContainer>
      </div>
    );
  };

  /* --------------------------------- Render -------------------------------- */

  const isEmpty =
    kind === "landscape"
      ? landscape.bars.length === 0
      : kind === "accountFlow"
        ? accountData.accounts.length === 0
        : debtData.debts.length === 0;

  const checking = webglSupported === null;
  const canRender3D = webglSupported === true && !contextLost;
  const effectiveView: "3d" | "2d" | "table" = view === "table" ? "table" : view === "2d" ? "2d" : canRender3D ? "3d" : "2d";
  const showFallbackWarning = !privacy.stealth && view !== "table" && (contextLost || webglSupported === false);

  const hoverOverlay = (() => {
    if (kind === "landscape" && landscapeHover) {
      return (
        <div className="pointer-events-none absolute left-2 top-2 z-20">
          <BiTooltipCard
            title={`${landscapeHover.categoryLabel} · ${landscapeHover.month}`}
            value={money(landscapeHover.value)}
            color={landscapeHover.color}
            testId="bi-three-tooltip"
          />
        </div>
      );
    }
    if (kind === "accountFlow" && accountHover) {
      return (
        <div className="pointer-events-none absolute left-2 top-2 z-20">
          <BiTooltipCard
            title={`${accountHover.alias || t("bi.noAccount")} · ${t(FLOW_LABEL_KEYS[accountHover.flow])}`}
            value={money(accountHover.value)}
            testId="bi-three-tooltip"
          />
        </div>
      );
    }
    if (kind === "debtSurface" && debtHover) {
      return (
        <div className="pointer-events-none absolute left-2 top-2 z-20 space-y-1 rounded-xl border bg-popover/95 px-3 py-2 text-[11px] shadow-lg backdrop-blur">
          <p className="font-semibold">
            {debtHover.label} · {debtHover.kind === "scenario" ? t("bi.whatIf.scenario") : t("bi.three.debt.currentDebts")}
          </p>
          <p className="tabular-nums">{money(debtHover.costPer100)} / 100</p>
          <p className="text-muted-foreground tabular-nums">
            {privacy.stealth ? privacy.maskedNumber : t("bi.whatIf.months", { count: debtHover.months })}
          </p>
        </div>
      );
    }
    return null;
  })();

  const renderScene = () => {
    if (view === "table") {
      return <div className="scroll-thin h-full overflow-auto">{accessibleTable}</div>;
    }
    if (privacy.stealth) {
      return (
        <div
          data-testid="bi-three-masked"
          className="flex h-full min-h-[200px] flex-col items-center justify-center gap-2 rounded-xl border border-dashed bg-muted/20 p-4 text-center"
        >
          <ShieldCheck className="size-6 text-muted-foreground" aria-hidden="true" />
          <p className="text-xs font-semibold">{privacy.maskedLabel}</p>
          <p className="text-[10px] text-muted-foreground">{t("bi.three.masked")}</p>
        </div>
      );
    }
    if (checking) {
      return sceneLoading();
    }
    if (!canRender3D || view === "2d") {
      return (
        <div className="flex h-full min-h-0 flex-col gap-1.5">
          {showFallbackWarning ? (
            <Alert variant="warning" className="py-1.5 text-[10px]" data-testid="bi-webgl-fallback">
              <span className="flex items-center gap-1.5">
                <AlertTriangle className="size-3.5 shrink-0" aria-hidden="true" />
                {contextLost ? t("bi.three.webglLost") : t("bi.three.fallback")}
              </span>
            </Alert>
          ) : null}
          <div className="min-h-0 flex-1">{renderFallback2D()}</div>
        </div>
      );
    }
    if (isEmpty) {
      return <p className="flex h-full items-center justify-center text-[11px] text-muted-foreground" data-testid="bi-three-empty">{t(meta.emptyKey)}</p>;
    }
    return (
      <div className="relative h-full min-h-[220px] w-full" data-testid={`bi-three-${kind}`}>
        {hoverOverlay}
        {kind === "landscape" ? (
          <CashflowLandscapeScene
            bars={landscape.bars}
            months={landscape.months}
            categoryCount={landscape.categoryCount}
            maxValue={landscape.maxValue}
            preset={cameraRequest.preset}
            presetNonce={cameraRequest.nonce}
            reducedMotion={reducedMotion}
            onHover={setLandscapeHover}
            onSelect={(bar, multi) => toggleCrossFilter("category", bar.categoryId, multi)}
            onContextLost={handleContextLost}
          />
        ) : kind === "accountFlow" ? (
          <AccountFlowScene
            accounts={accountData.accounts}
            maxValue={accountData.maxValue}
            preset={cameraRequest.preset}
            presetNonce={cameraRequest.nonce}
            reducedMotion={reducedMotion}
            onHover={setAccountHover}
            onSelect={(accountId, multi) => toggleCrossFilter("account", accountId, multi)}
            onContextLost={handleContextLost}
          />
        ) : (
          <DebtSurfaceScene
            points={debtData.points}
            maxRate={debtData.maxRate}
            maxMonths={debtData.maxMonths}
            preset={cameraRequest.preset}
            presetNonce={cameraRequest.nonce}
            reducedMotion={reducedMotion}
            onHover={setDebtHover}
            onContextLost={handleContextLost}
          />
        )}
      </div>
    );
  };

  const actions = (
    <div className="flex items-center gap-0.5 print-hide">
      <div className="flex rounded-md border border-border/70 p-0.5" role="group" aria-label={t("bi.view.switch", { name: t(meta.titleKey) })}>
        {(["3d", "2d", "table"] as const).map((option) => (
          <button
            key={option}
            type="button"
            onClick={() => setView(option)}
            aria-pressed={view === option}
            className={cn(
              "rounded px-1.5 py-0.5 text-[9px] font-semibold transition-colors",
              view === option ? "bg-primary text-primary-foreground" : "text-muted-foreground hover:text-foreground",
            )}
            data-testid={`bi-view-${option}-${kind}`}
          >
            {option === "3d" ? t("bi.view.threeD") : option === "2d" ? t("bi.view.twoD") : t("bi.view.table")}
          </button>
        ))}
      </div>
      {effectiveView === "3d" && !privacy.stealth ? (
        <select
          aria-label={t("bi.three.cameraPresets")}
          value={cameraRequest.preset}
          onChange={(event) => setCameraPreset(event.target.value as BiCameraPreset)}
          className="h-6 max-w-[74px] rounded-md border bg-background px-1 text-[9px]"
          data-testid={`bi-camera-preset-${kind}`}
        >
          <option value="isometric">{t("bi.three.preset.isometric")}</option>
          <option value="top">{t("bi.three.preset.top")}</option>
          <option value="front">{t("bi.three.preset.front")}</option>
          <option value="reset">{t("bi.three.preset.reset")}</option>
        </select>
      ) : null}
    </div>
  );

  return (
    <BiWidgetFrame
      id={meta.widgetId}
      exportId={kind === "landscape" ? "biLandscape3D" : kind === "accountFlow" ? "biAccountFlow3D" : "biDebtSurface3D"}
      title={t(meta.titleKey)}
      subtitle={t(meta.subtitleKey)}
      icon={<Box className="size-3.5" aria-hidden="true" />}
      actions={actions}
      exportRows={exportRows}
      table={accessibleTable}
      showTableToggle={false}
      bodyClassName="relative flex min-h-0 flex-col gap-1.5 overflow-hidden"
    >
      <div
        className="relative min-h-0 flex-1"
        data-testid={`bi-three-widget-${kind}`}
        data-effective-view={effectiveView}
        data-webgl={webglSupported === null ? "checking" : canRender3D ? "supported" : "fallback"}
      >
        {renderScene()}
      </div>
      {!privacy.stealth && effectiveView === "3d" && !isEmpty ? (
        <p className="text-[9px] text-muted-foreground print-hide">{t("bi.three.hoverHint")}</p>
      ) : null}
      {effectiveView === "3d" && !privacy.stealth && kind === "debtSurface" && !isEmpty ? (
        <div className="flex flex-wrap items-center gap-2 text-[9px] text-muted-foreground print-hide">
          <span className="inline-flex items-center gap-1">
            <span aria-hidden="true" className="inline-block size-2 rounded-full bg-amber-500" />
            {t("bi.three.debt.currentDebts")}
          </span>
          {filters.whatIf.extraDebtPayment > 0 ? (
            <span className="inline-flex items-center gap-1">
              <span aria-hidden="true" className="inline-block size-2 rounded-full bg-emerald-500" />
              {t("bi.three.debt.scenario")}
            </span>
          ) : null}
        </div>
      ) : null}
    </BiWidgetFrame>
  );
}
