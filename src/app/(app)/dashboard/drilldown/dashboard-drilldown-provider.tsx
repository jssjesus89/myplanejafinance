"use client";

import * as React from "react";
import {
  adjacentDashboardDrilldownKey,
  parseDashboardDrilldownKey,
  type DashboardDrilldownDataset,
  type DashboardDrilldownKey,
} from "@/lib/finance/dashboard-drilldown";
import type { DashboardPeriodComparison } from "@/lib/types";

const HIGHLIGHT_MS = 2600;

export type DashboardDrilldownContextValue = {
  dataset: DashboardDrilldownDataset;
  active: DashboardDrilldownKey | null;
  periodComparison: DashboardPeriodComparison | null;
  initialQuery: Record<string, string>;
  highlightedAccountId: string | null;
  highlightTick: number;
  open: (key: DashboardDrilldownKey) => void;
  close: () => void;
  navigate: (direction: -1 | 1) => void;
  highlightAccount: (accountId: string) => void;
  buildAccountFilterHref: (accountId: string) => string;
};

const DashboardDrilldownContext = React.createContext<DashboardDrilldownContextValue | null>(
  null,
);

function syncDetailInUrl(next: DashboardDrilldownKey | null) {
  if (typeof window === "undefined") return;
  const url = new URL(window.location.href);
  if (next) url.searchParams.set("detalhe", next);
  else url.searchParams.delete("detalhe");
  const target = `${url.pathname}${url.search}${url.hash}`;
  const current = `${window.location.pathname}${window.location.search}${window.location.hash}`;
  if (target === current) return;
  window.history.replaceState(null, "", target);
}

function readDetailFromLocation(): DashboardDrilldownKey | null {
  if (typeof window === "undefined") return null;
  return parseDashboardDrilldownKey(new URLSearchParams(window.location.search).get("detalhe"));
}

/**
 * Provider client do drill-down do Dashboard.
 *
 * - Mantém o Drawer ativo sincronizado com `?detalhe=` via `URLSearchParams`
 *   (`history.replaceState`), preservando `account`, `month`, `range`, `days`,
 *   `view` e `statement` existentes.
 * - `initialDetail` vem do servidor (deep link/refresh); válido apenas para as
 *   chaves fechadas — valores desconhecidos são ignorados.
 * - Ao clicar numa conta dentro do Drawer, rola até a linha da tabela
 *   consolidada (`consolidated-account-row-${index}`), aplica destaque
 *   temporário e só fecha o Drawer no mobile (onde o overlay cobre a tabela).
 */
export function DashboardDrilldownProvider({
  dataset,
  initialDetail = null,
  initialQuery = {},
  periodComparison = null,
  children,
}: {
  dataset: DashboardDrilldownDataset;
  initialDetail?: DashboardDrilldownKey | null;
  initialQuery?: Record<string, string>;
  periodComparison?: DashboardPeriodComparison | null;
  children: React.ReactNode;
}) {
  const [active, setActive] = React.useState<DashboardDrilldownKey | null>(initialDetail);
  const [highlight, setHighlight] = React.useState<{
    accountId: string;
    tick: number;
  } | null>(null);
  const activeRef = React.useRef<DashboardDrilldownKey | null>(initialDetail);
  const lastInitialDetailRef = React.useRef<DashboardDrilldownKey | null>(initialDetail);
  const highlightTimerRef = React.useRef<ReturnType<typeof setTimeout> | null>(null);

  // Deep link / navegação do servidor: sincroniza o estado sem sobrescrever
  // uma interação local que já esteja no mesmo valor.
  React.useEffect(() => {
    if (initialDetail === lastInitialDetailRef.current) return;
    lastInitialDetailRef.current = initialDetail;
    if (initialDetail !== activeRef.current) {
      activeRef.current = initialDetail;
      setActive(initialDetail);
    }
  }, [initialDetail]);

  // Back/forward do navegador (quando houver entradas de histórico).
  React.useEffect(() => {
    const onPopState = () => {
      const next = readDetailFromLocation();
      if (next === activeRef.current) return;
      activeRef.current = next;
      lastInitialDetailRef.current = next;
      setActive(next);
    };
    window.addEventListener("popstate", onPopState);
    return () => window.removeEventListener("popstate", onPopState);
  }, []);

  React.useEffect(
    () => () => {
      if (highlightTimerRef.current) clearTimeout(highlightTimerRef.current);
    },
    [],
  );

  const open = React.useCallback((key: DashboardDrilldownKey) => {
    activeRef.current = key;
    setActive(key);
    syncDetailInUrl(key);
  }, []);

  const close = React.useCallback(() => {
    activeRef.current = null;
    setActive(null);
    syncDetailInUrl(null);
  }, []);

  const navigate = React.useCallback((direction: -1 | 1) => {
    const current = activeRef.current;
    if (!current) return;
    const next = adjacentDashboardDrilldownKey(current, direction);
    if (!next) return;
    activeRef.current = next;
    setActive(next);
    syncDetailInUrl(next);
  }, []);

  const highlightAccount = React.useCallback((accountId: string) => {
    if (!accountId) return;
    const isMobile =
      typeof window !== "undefined" && window.matchMedia("(max-width: 767px)").matches;
    if (isMobile && activeRef.current) {
      activeRef.current = null;
      setActive(null);
      syncDetailInUrl(null);
    }
    if (highlightTimerRef.current) clearTimeout(highlightTimerRef.current);
    setHighlight({ accountId, tick: Date.now() });
    highlightTimerRef.current = setTimeout(() => setHighlight(null), HIGHLIGHT_MS);
  }, []);

  // Rola até a linha correspondente no Demonstrativo Consolidado e destaca.
  React.useEffect(() => {
    if (!highlight) return;
    const index = dataset.report.accounts.findIndex(
      (account) => account.id === highlight.accountId,
    );
    if (index < 0) return;
    const raf = window.requestAnimationFrame(() => {
      const row = document.querySelector<HTMLElement>(
        `[data-testid="consolidated-account-row-${index}"]`,
      );
      if (!row) return;
      const reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
      row.scrollIntoView({
        behavior: reducedMotion ? "auto" : "smooth",
        block: "center",
      });
      row.focus({ preventScroll: true });
    });
    return () => window.cancelAnimationFrame(raf);
  }, [highlight, dataset.report.accounts]);

  const buildAccountFilterHref = React.useCallback(
    (accountId: string) => {
      const params = new URLSearchParams();
      for (const [key, value] of Object.entries(initialQuery)) {
        if (value) params.set(key, value);
      }
      params.set("account", accountId);
      if (activeRef.current) params.set("detalhe", activeRef.current);
      else params.delete("detalhe");
      return `/dashboard?${params.toString()}`;
    },
    [initialQuery],
  );

  const value = React.useMemo<DashboardDrilldownContextValue>(
    () => ({
      dataset,
      active,
      periodComparison,
      initialQuery,
      highlightedAccountId: highlight?.accountId ?? null,
      highlightTick: highlight?.tick ?? 0,
      open,
      close,
      navigate,
      highlightAccount,
      buildAccountFilterHref,
    }),
    [
      dataset,
      active,
      periodComparison,
      initialQuery,
      highlight,
      open,
      close,
      navigate,
      highlightAccount,
      buildAccountFilterHref,
    ],
  );

  return (
    <DashboardDrilldownContext.Provider value={value}>
      {children}
    </DashboardDrilldownContext.Provider>
  );
}

export function useDashboardDrilldown(): DashboardDrilldownContextValue {
  const context = React.useContext(DashboardDrilldownContext);
  if (!context) {
    throw new Error("useDashboardDrilldown deve ser usado dentro de DashboardDrilldownProvider.");
  }
  return context;
}

/** Versão tolerante para componentes reutilizados fora do Dashboard. */
export function useDashboardDrilldownOptional(): DashboardDrilldownContextValue | null {
  return React.useContext(DashboardDrilldownContext);
}
