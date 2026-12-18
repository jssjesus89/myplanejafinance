"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import {
  DEFAULT_LOCALE,
  LOCALE_COOKIE_MAX_AGE,
  LOCALE_COOKIE_NAME,
  normalizeLocale,
  type Locale,
} from "@/lib/i18n/config";
import { getMessages, type Messages } from "@/lib/i18n/messages";
import {
  categoryDisplayName,
  formatCurrencyForLocale,
  formatDateForLocale,
  formatMonthLabelForLocale,
  formatPercentForLocale,
  paymentMethodDisplayName,
  translate,
  type MessageKey,
} from "@/lib/i18n";

export type I18nContextValue = {
  locale: Locale;
  messages: Messages;
  t: (key: MessageKey, vars?: Record<string, string | number>) => string;
  setLocale: (next: Locale) => Promise<void>;
  formatCurrency: (value: number, options?: Intl.NumberFormatOptions) => string;
  formatDate: (value: string | Date, options?: Intl.DateTimeFormatOptions) => string;
  formatMonthLabel: (monthKey: string, style?: "long" | "short") => string;
  formatPercent: (value: number, digits?: number) => string;
  categoryName: (category: { slug?: string | null; name: string; isDefault?: boolean }) => string;
  paymentMethodLabel: (method: unknown, options?: { description?: boolean }) => string;
};

function buildContextValue(
  locale: Locale,
  t: I18nContextValue["t"],
  setLocale: I18nContextValue["setLocale"],
): I18nContextValue {
  const messages = getMessages(locale);
  return {
    locale,
    messages,
    t,
    setLocale,
    formatCurrency: (value, options) => formatCurrencyForLocale(value, locale, options),
    formatDate: (value, options) => formatDateForLocale(value, locale, options),
    formatMonthLabel: (monthKey, style) => formatMonthLabelForLocale(monthKey, locale, style),
    formatPercent: (value, digits) => formatPercentForLocale(value, locale, digits),
    categoryName: (category) => categoryDisplayName(category, locale),
    paymentMethodLabel: (method, options) => paymentMethodDisplayName(method, locale, options),
  };
}

const I18nContext = React.createContext<I18nContextValue | null>(null);

export function LocaleProvider({
  locale: initialLocale = DEFAULT_LOCALE,
  messages: initialMessages,
  children,
}: {
  locale?: Locale;
  messages?: Messages;
  children: React.ReactNode;
}) {
  const router = useRouter();
  const [locale, setLocaleState] = React.useState<Locale>(normalizeLocale(initialLocale));

  React.useEffect(() => {
    setLocaleState(normalizeLocale(initialLocale));
  }, [initialLocale]);

  const activeMessages = React.useMemo(() => {
    if (initialMessages && locale === normalizeLocale(initialLocale)) return initialMessages;
    return getMessages(locale);
  }, [initialMessages, initialLocale, locale]);

  const t = React.useCallback<I18nContextValue["t"]>(
    (key, vars) => translate(activeMessages, key, vars),
    [activeMessages],
  );

  const setLocale = React.useCallback<I18nContextValue["setLocale"]>(
    async (next) => {
      const normalized = normalizeLocale(next);
      if (normalized === locale) return;
      setLocaleState(normalized);
      if (typeof document !== "undefined") {
        const secure = window.location.protocol === "https:" ? "; Secure" : "";
        document.cookie = `${LOCALE_COOKIE_NAME}=${normalized}; Path=/; Max-Age=${LOCALE_COOKIE_MAX_AGE}; SameSite=Strict${secure}`;
      }
      try {
        await fetch("/api/account/locale", {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          credentials: "same-origin",
          body: JSON.stringify({ locale: normalized }),
        });
      } catch {
        // Visitantes não autenticados seguem apenas com o cookie cf_locale.
      }
      router.refresh();
    },
    [locale, router],
  );

  const value = React.useMemo<I18nContextValue>(() => {
    const base = buildContextValue(locale, t, setLocale);
    return { ...base, messages: activeMessages };
  }, [locale, activeMessages, t, setLocale]);

  return <I18nContext.Provider value={value}>{children}</I18nContext.Provider>;
}

/**
 * Hook de i18n. Quando usado fora do provider (ex.: renderização isolada em
 * testes), retorna o contexto padrão pt-BR com as mesmas funções.
 */
export function useI18n(): I18nContextValue {
  const context = React.useContext(I18nContext);
  if (context) return context;
  const locale = DEFAULT_LOCALE;
  const messages = getMessages(locale);
  const t: I18nContextValue["t"] = (key, vars) => translate(messages, key, vars);
  const setLocale: I18nContextValue["setLocale"] = async () => {};
  return buildContextValue(locale, t, setLocale);
}
