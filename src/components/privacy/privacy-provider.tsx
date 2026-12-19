"use client";

import * as React from "react";
import { usePathname, useRouter } from "next/navigation";
import { useI18n } from "@/lib/i18n/provider";
import { formatCurrencyForLocale, formatPercentForLocale } from "@/lib/i18n";

const STORAGE_KEYS = {
  stealth: "cf_privacy_stealth_v1",
  index: "cf_privacy_index_v1",
  autoBlur: "cf_privacy_autoblur_v1",
} as const;

const INACTIVITY_MS = 3 * 60 * 1000;

export type PrivacyContextValue = {
  /** Modo Discreto: oculta valores monetários/absolutos no DOM, eixos e tooltips. */
  stealth: boolean;
  /** Modo Índice (Base 100): sem valores absolutos em reais. */
  indexMode: boolean;
  /** Ativa o Modo Discreto automaticamente ao trocar de aba, perder foco ou inatividade. */
  autoBlur: boolean;
  /** Preferências já hidratadas do localStorage (evita mismatch SSR). */
  hydrated: boolean;
  setStealth: (value: boolean) => void;
  setIndexMode: (value: boolean) => void;
  setAutoBlur: (value: boolean) => void;
  toggleStealth: () => void;
  toggleIndexMode: () => void;
  /** Qualquer exibição de valor monetário deve ser mascarada? */
  maskAmounts: boolean;
  /** Formata moeda BRL (ou máscara no Modo Discreto/Índice). */
  formatMoney: (value: number, options?: Intl.NumberFormatOptions) => string;
  /** Formata valor compacto para eixos (ou máscara). */
  formatCompactMoney: (value: number) => string;
  /** Formata índice Base-100 (ou máscara). */
  formatIndex: (value: number | null | undefined, digits?: number) => string;
  /** Formata percentual (ou máscara no Modo Discreto). */
  formatShare: (value: number, digits?: number) => string;
  /** Rótulo acessível sem valor quando mascarado. */
  maskedLabel: string;
  maskedValue: string;
  maskedNumber: string;
};

function createDefaultPrivacy(
  locale: "pt-BR" | "en-US",
  t: (key: any, vars?: Record<string, string | number>) => string,
  formatCurrency: (value: number, options?: Intl.NumberFormatOptions) => string,
  formatPercent: (value: number, digits?: number) => string,
): PrivacyContextValue {
  const maskedValue = t("privacy.maskedValue");
  const maskedNumber = t("privacy.maskedNumber");
  const maskedLabel = t("privacy.maskedAria");
  return {
    stealth: false,
    indexMode: false,
    autoBlur: false,
    hydrated: false,
    setStealth: () => {},
    setIndexMode: () => {},
    setAutoBlur: () => {},
    toggleStealth: () => {},
    toggleIndexMode: () => {},
    maskAmounts: false,
    formatMoney: (value, options) => {
      const numeric = Number.isFinite(value) ? value : 0;
      return options
        ? new Intl.NumberFormat(locale, { style: "currency", currency: "BRL", ...options }).format(numeric).replace(/\u00a0/g, " ").replace(/R\$\s*/g, "R$ ")
        : formatCurrencyForLocale(numeric, locale);
    },
    formatCompactMoney: (value) =>
      new Intl.NumberFormat(locale, {
        style: "currency",
        currency: "BRL",
        notation: "compact",
        maximumFractionDigits: 1,
      }).format(Number.isFinite(value) ? value : 0),
    formatIndex: (value, digits = 1) => {
      if (value === null || value === undefined || !Number.isFinite(value)) return "—";
      return `${new Intl.NumberFormat(locale, {
        minimumFractionDigits: digits,
        maximumFractionDigits: digits,
      }).format(value)} ${t("privacy.indexUnit")}`;
    },
    formatShare: (value, digits = 1) => formatPercent((Number.isFinite(value) ? value : 0) / 100, digits),
    maskedLabel,
    maskedValue,
    maskedNumber,
  };
}

const PrivacyContext = React.createContext<PrivacyContextValue | null>(null);

function readBoolean(key: string): boolean {
  try {
    return window.localStorage.getItem(key) === "1";
  } catch {
    return false;
  }
}

function writeBoolean(key: string, value: boolean) {
  try {
    if (value) window.localStorage.setItem(key, "1");
    else window.localStorage.removeItem(key);
  } catch {
    /* armazenamento indisponível (modo privado) */
  }
}

export function PrivacyPreferencesProvider({
  children,
  initialPreferences,
}: {
  children: React.ReactNode;
  /** Uso opcional em testes SSR; em runtime as preferências vêm do localStorage. */
  initialPreferences?: { stealth?: boolean; indexMode?: boolean; autoBlur?: boolean };
}) {
  const { locale, t, formatCurrency, formatPercent } = useI18n();
  const router = useRouter();
  const pathname = usePathname();
  const [stealth, setStealthState] = React.useState(Boolean(initialPreferences?.stealth));
  const [indexMode, setIndexModeState] = React.useState(Boolean(initialPreferences?.indexMode));
  const [autoBlur, setAutoBlurState] = React.useState(Boolean(initialPreferences?.autoBlur));
  const [hydrated, setHydrated] = React.useState(false);
  const inactivityTimer = React.useRef<ReturnType<typeof setTimeout> | null>(null);

  React.useEffect(() => {
    const storedStealth = readBoolean(STORAGE_KEYS.stealth);
    const storedIndex = readBoolean(STORAGE_KEYS.index);
    const storedAutoBlur = readBoolean(STORAGE_KEYS.autoBlur);
    setStealthState(storedStealth);
    setIndexModeState(storedIndex);
    setAutoBlurState(storedAutoBlur);
    setHydrated(true);
  }, []);

  const setStealth = React.useCallback((value: boolean) => {
    setStealthState(value);
    writeBoolean(STORAGE_KEYS.stealth, value);
  }, []);

  const setIndexMode = React.useCallback((value: boolean) => {
    setIndexModeState(value);
    writeBoolean(STORAGE_KEYS.index, value);
  }, []);

  const setAutoBlur = React.useCallback((value: boolean) => {
    setAutoBlurState(value);
    writeBoolean(STORAGE_KEYS.autoBlur, value);
  }, []);

  const toggleStealth = React.useCallback(() => {
    setStealthState((current) => {
      const next = !current;
      writeBoolean(STORAGE_KEYS.stealth, next);
      return next;
    });
  }, []);

  const toggleIndexMode = React.useCallback(() => {
    setIndexModeState((current) => {
      const next = !current;
      writeBoolean(STORAGE_KEYS.index, next);
      return next;
    });
  }, []);

  // Recharts mantém um <span id="recharts_measurement_span"> oculto com o texto
  // medido; ao entrar em Modo Discreto/Índice ele poderia conservar um rótulo
  // monetário antigo no DOM. Limpamos qualquer resíduo em R$ imediatamente.
  React.useEffect(() => {
    if (!stealth && !indexMode) return;
    const scrub = () => {
      document
        .querySelectorAll<HTMLElement>("#recharts_measurement_span")
        .forEach((node) => {
          if (node.textContent && /R\$\s*[\d\u00a0]/i.test(node.textContent)) {
            node.textContent = "";
          }
        });
    };
    scrub();
    const observer = new MutationObserver(scrub);
    observer.observe(document.body, { childList: true, subtree: true, characterData: true });
    return () => observer.disconnect();
  }, [stealth, indexMode]);

  // Atalho global Ctrl/Cmd + Shift + H.
  React.useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.repeat) return;
      if (!(event.ctrlKey || event.metaKey) || !event.shiftKey) return;
      if (event.key.toLowerCase() !== "h") return;
      event.preventDefault();
      toggleStealth();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [toggleStealth]);

  // Auto-proteção: aba oculta, perda de foco e inatividade > 3 min.
  React.useEffect(() => {
    if (!autoBlur) return;
    const activate = () => setStealth(true);
    const onVisibility = () => {
      if (document.visibilityState === "hidden") activate();
    };
    const resetInactivity = () => {
      if (inactivityTimer.current) clearTimeout(inactivityTimer.current);
      inactivityTimer.current = setTimeout(activate, INACTIVITY_MS);
    };
    document.addEventListener("visibilitychange", onVisibility);
    window.addEventListener("blur", activate);
    const activityEvents: Array<keyof WindowEventMap> = ["pointerdown", "keydown", "scroll"];
    activityEvents.forEach((name) => window.addEventListener(name, resetInactivity, { passive: true }));
    resetInactivity();
    return () => {
      document.removeEventListener("visibilitychange", onVisibility);
      window.removeEventListener("blur", activate);
      activityEvents.forEach((name) => window.removeEventListener(name, resetInactivity));
      if (inactivityTimer.current) clearTimeout(inactivityTimer.current);
    };
  }, [autoBlur, setStealth]);

  // Ao ativar Modo Índice fora do laboratório, abre o laboratório para exibir
  // os gráficos normalizados (e recarrega os dados server-side).
  React.useEffect(() => {
    if (!hydrated || !indexMode) return;
    if (pathname && pathname !== "/laboratorio" && pathname !== "/login" && pathname !== "/cadastro") {
      router.push("/laboratorio?mode=index");
    }
  }, [hydrated, indexMode, pathname, router]);

  const value = React.useMemo<PrivacyContextValue>(() => {
    const maskedValue = t("privacy.maskedValue");
    const maskedNumber = t("privacy.maskedNumber");
    const maskedLabel = t("privacy.maskedAria");
    const maskAmounts = stealth || indexMode;
    const formatMoney = (amount: number, options?: Intl.NumberFormatOptions) => {
      // Em Modo Índice os gráficos usam formatIndex; valores BRL genéricos são
      // ocultados para nunca exibir reais fora do laboratório.
      if (stealth || indexMode) return maskedValue;
      const numeric = Number.isFinite(amount) ? amount : 0;
      if (options) {
        return new Intl.NumberFormat(locale, {
          style: "currency",
          currency: "BRL",
          ...options,
        })
          .format(numeric)
          .replace(/\u00a0/g, " ")
          .replace(/R\$\s*/g, "R$ ");
      }
      return formatCurrencyForLocale(numeric, locale);
    };
    const formatCompactMoney = (amount: number) => {
      if (maskAmounts) return maskedNumber;
      return new Intl.NumberFormat(locale, {
        style: "currency",
        currency: "BRL",
        notation: "compact",
        maximumFractionDigits: 1,
      }).format(Number.isFinite(amount) ? amount : 0);
    };
    const formatIndex = (amount: number | null | undefined, digits = 1) => {
      if (stealth) return maskedNumber;
      if (amount === null || amount === undefined || !Number.isFinite(amount)) return "—";
      return `${new Intl.NumberFormat(locale, {
        minimumFractionDigits: digits,
        maximumFractionDigits: digits,
      }).format(amount)} ${t("privacy.indexUnit")}`;
    };
    const formatShare = (share: number, digits = 1) => {
      if (stealth) return maskedNumber;
      return formatPercentForLocale((Number.isFinite(share) ? share : 0) / 100, locale, digits);
    };
    void formatCurrency;
    void formatPercent;
    return {
      stealth,
      indexMode,
      autoBlur,
      hydrated,
      setStealth,
      setIndexMode,
      setAutoBlur,
      toggleStealth,
      toggleIndexMode,
      maskAmounts,
      formatMoney,
      formatCompactMoney,
      formatIndex,
      formatShare,
      maskedLabel,
      maskedValue,
      maskedNumber,
    };
  }, [
    stealth,
    indexMode,
    autoBlur,
    hydrated,
    setStealth,
    setIndexMode,
    setAutoBlur,
    toggleStealth,
    toggleIndexMode,
    locale,
    t,
    formatCurrency,
    formatPercent,
  ]);

  return <PrivacyContext.Provider value={value}>{children}</PrivacyContext.Provider>;
}

/** Fallback seguro fora do provider (testes SSR/isolados): tudo visível. */
export function usePrivacy(): PrivacyContextValue {
  const context = React.useContext(PrivacyContext);
  const { locale, t, formatCurrency, formatPercent } = useI18n();
  if (context) return context;
  return createDefaultPrivacy(locale, t as any, formatCurrency, formatPercent);
}
