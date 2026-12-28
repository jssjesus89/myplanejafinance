"use client";

import * as React from "react";
import type { BiDataset } from "@/lib/bi/dataset";
import { computeBiModel, type BiModel } from "@/lib/bi/engine";
import {
  applyPersistedBiFilters,
  biFiltersToUrlParams,
  cloneBiFilters,
  createDefaultBiFilters,
  parseBiFiltersFromSearch,
  type BiCameraPreset,
  type BiCrossFilter,
  type BiDimension,
  type BiFilters,
  type BiPersistedFilters,
  type BiWhatIf,
} from "@/lib/bi/filter-schema";
import { BI_CLEAR_EVENT } from "@/lib/bi/client-state";

export type BiFilterContextValue = {
  dataset: BiDataset;
  filters: BiFilters;
  model: BiModel;
  hydrated: boolean;
  cameraRequest: { preset: BiCameraPreset; nonce: number };
  setCameraPreset: (preset: BiCameraPreset) => void;
  setFilters: React.Dispatch<React.SetStateAction<BiFilters>>;
  updateFilters: (patch: Partial<BiFilters>) => void;
  toggleArrayFilter: (
    key: "accounts" | "categories" | "scopes" | "types" | "months",
    value: string,
  ) => void;
  toggleCrossFilter: (dimension: BiDimension, value: string, multiSelect?: boolean) => void;
  setCrossFilter: (cross: BiCrossFilter | null) => void;
  clearCrossFilter: () => void;
  clearAllFilters: () => void;
  setWhatIf: (patch: Partial<BiWhatIf>) => void;
  resetWhatIf: () => void;
  applyBookmarkFilters: (persisted: BiPersistedFilters) => void;
};

const BiFilterContext = React.createContext<BiFilterContextValue | null>(null);

function syncUrlWithFilters(filters: BiFilters) {
  if (typeof window === "undefined") return;
  const url = new URL(window.location.href);
  for (const key of Array.from(url.searchParams.keys())) {
    if (key.startsWith("bi_")) url.searchParams.delete(key);
  }
  const biParams = biFiltersToUrlParams(filters);
  for (const [key, value] of biParams.entries()) url.searchParams.set(key, value);
  const next = `${url.pathname}${url.search}${url.hash}`;
  const current = `${window.location.pathname}${window.location.search}${window.location.hash}`;
  if (next !== current) {
    window.history.replaceState(window.history.state, "", next);
  }
}

export function BiFilterProvider({
  dataset,
  children,
}: {
  dataset: BiDataset;
  children: React.ReactNode;
}) {
  const [filters, setFilters] = React.useState<BiFilters>(() => createDefaultBiFilters());
  const [hydrated, setHydrated] = React.useState(false);
  const [cameraRequest, setCameraRequest] = React.useState<{ preset: BiCameraPreset; nonce: number }>({
    preset: "isometric",
    nonce: 0,
  });

  // Hidrata a partir da URL (?bi_acc=...&bi_cat=...&bi_xf=...).
  React.useEffect(() => {
    const parsed = parseBiFiltersFromSearch(window.location.search);
    setFilters(parsed);
    setHydrated(true);
    const onClear = () => {
      setFilters(createDefaultBiFilters());
      setCameraRequest((previous) => ({ preset: "isometric", nonce: previous.nonce + 1 }));
    };
    window.addEventListener(BI_CLEAR_EVENT, onClear);
    return () => window.removeEventListener(BI_CLEAR_EVENT, onClear);
  }, []);

  // Mantém a URL sincronizada sem disparar navegação RSC.
  React.useEffect(() => {
    if (!hydrated) return;
    syncUrlWithFilters(filters);
  }, [filters, hydrated]);

  const model = React.useMemo(() => computeBiModel(dataset, filters), [dataset, filters]);

  const setCameraPreset = React.useCallback((preset: BiCameraPreset) => {
    setCameraRequest((previous) => ({ preset, nonce: previous.nonce + 1 }));
  }, []);

  const updateFilters = React.useCallback((patch: Partial<BiFilters>) => {
    setFilters((previous) => {
      const next = { ...cloneBiFilters(previous), ...patch };
      return next;
    });
  }, []);

  const toggleArrayFilter = React.useCallback(
    (key: "accounts" | "categories" | "scopes" | "types" | "months", value: string) => {
      setFilters((previous) => {
        const next = cloneBiFilters(previous);
        const current = next[key] as string[];
        const exists = current.includes(value);
        (next[key] as string[]) = exists
          ? current.filter((item) => item !== value)
          : [...current, value];
        // Filtro de mês/escopo/tipo não mexe no cross-filter.
        return next;
      });
    },
    [],
  );

  const toggleCrossFilter = React.useCallback(
    (dimension: BiDimension, value: string, multiSelect = false) => {
      setFilters((previous) => {
        const current = previous.crossFilterSource;
        if (!current || current.dimension !== dimension) {
          return {
            ...previous,
            crossFilterSource: { dimension, values: [value], multi: Boolean(multiSelect) },
          };
        }
        if (!multiSelect) {
          if (current.values.length === 1 && current.values[0] === value && !current.multi) {
            return { ...previous, crossFilterSource: null };
          }
          return { ...previous, crossFilterSource: { dimension, values: [value], multi: false } };
        }
        const exists = current.values.includes(value);
        const values = exists
          ? current.values.filter((item) => item !== value)
          : [...current.values, value];
        return {
          ...previous,
          crossFilterSource: values.length
            ? { dimension, values, multi: true }
            : null,
        };
      });
    },
    [],
  );

  const setCrossFilter = React.useCallback((cross: BiCrossFilter | null) => {
    setFilters((previous) => ({ ...previous, crossFilterSource: cross }));
  }, []);

  const clearCrossFilter = React.useCallback(() => {
    setFilters((previous) => ({ ...previous, crossFilterSource: null }));
  }, []);

  const clearAllFilters = React.useCallback(() => {
    setFilters((previous) => ({
      ...createDefaultBiFilters(),
      whatIf: { ...previous.whatIf },
    }));
  }, []);

  const setWhatIf = React.useCallback((patch: Partial<BiWhatIf>) => {
    setFilters((previous) => ({ ...previous, whatIf: { ...previous.whatIf, ...patch } }));
  }, []);

  const resetWhatIf = React.useCallback(() => {
    setFilters((previous) => ({
      ...previous,
      whatIf: { variableCutPercent: 0, extraDebtPayment: 0, incomeChangePercent: 0 },
    }));
  }, []);

  const applyBookmarkFilters = React.useCallback((persisted: BiPersistedFilters) => {
    setFilters((previous) => applyPersistedBiFilters(previous, persisted));
  }, []);

  const value = React.useMemo<BiFilterContextValue>(
    () => ({
      dataset,
      filters,
      model,
      hydrated,
      cameraRequest,
      setCameraPreset,
      setFilters,
      updateFilters,
      toggleArrayFilter,
      toggleCrossFilter,
      setCrossFilter,
      clearCrossFilter,
      clearAllFilters,
      setWhatIf,
      resetWhatIf,
      applyBookmarkFilters,
    }),
    [
      dataset,
      filters,
      model,
      hydrated,
      cameraRequest,
      setCameraPreset,
      updateFilters,
      toggleArrayFilter,
      toggleCrossFilter,
      setCrossFilter,
      clearCrossFilter,
      clearAllFilters,
      setWhatIf,
      resetWhatIf,
      applyBookmarkFilters,
    ],
  );

  return <BiFilterContext.Provider value={value}>{children}</BiFilterContext.Provider>;
}

export function useBiFilters(): BiFilterContextValue {
  const context = React.useContext(BiFilterContext);
  if (!context) throw new Error("useBiFilters deve ser usado dentro de BiFilterProvider.");
  return context;
}

export function useBiModel(): BiModel {
  return useBiFilters().model;
}
