"use client";

/** Preferências locais (não financeiras) da UI do Estúdio BI. */
export const BI_UI_STORAGE_KEY = "cf_bi_ui_v1";
export const BI_CLEAR_EVENT = "cf:bi-clear";

export type BiUiPreferences = {
  slicersCollapsed?: boolean;
  galleryOpen?: boolean;
};

export function readBiUiPreferences(): BiUiPreferences {
  if (typeof window === "undefined") return {};
  try {
    const raw = window.localStorage.getItem(BI_UI_STORAGE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as BiUiPreferences;
    return {
      slicersCollapsed: parsed.slicersCollapsed === true,
      galleryOpen: parsed.galleryOpen === true,
    };
  } catch {
    return {};
  }
}

export function writeBiUiPreferences(prefs: BiUiPreferences): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(BI_UI_STORAGE_KEY, JSON.stringify(prefs));
  } catch {
    /* armazenamento indisponível */
  }
}

/**
 * Limpa preferências/estado local do BI (chamado em logout, logout-all,
 * exclusão de conta e reset financeiro junto com `clearSwrCache`).
 */
export function clearBiClientState(): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.removeItem(BI_UI_STORAGE_KEY);
    window.dispatchEvent(new Event(BI_CLEAR_EVENT));
  } catch {
    /* armazenamento/dispatch indisponível */
  }
}
