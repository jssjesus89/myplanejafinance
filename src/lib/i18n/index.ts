import {
  DEFAULT_LOCALE,
  SUPPORTED_LOCALES,
  detectLocaleFromAcceptLanguage,
  isSupportedLocale,
  localeToHtmlLang,
  normalizeLocale,
  type Locale,
} from "@/lib/i18n/config";
import { getMessages, type Messages } from "@/lib/i18n/messages";
import { normalizePaymentMethod } from "@/lib/finance/payment-method";

export {
  DEFAULT_LOCALE,
  SUPPORTED_LOCALES,
  detectLocaleFromAcceptLanguage,
  isSupportedLocale,
  localeToHtmlLang,
  normalizeLocale,
};
export type { Locale, Messages };
export { getMessages };
export {
  formatCompactCurrencyForLocale,
  normalizeCompactCurrency,
} from "@/lib/i18n/compact";

export type MessageKey = keyof Messages;

/** Substitui placeholders `{nome}` em uma mensagem do dicionário. */
export function translate(
  messages: Messages,
  key: MessageKey,
  vars?: Record<string, string | number>,
): string {
  const template = messages[key] ?? String(key);
  if (!vars) return template;
  return template.replace(/\{(\w+)\}/g, (match, name: string) =>
    Object.prototype.hasOwnProperty.call(vars, name) ? String(vars[name]) : match,
  );
}

export function translateKey(
  locale: Locale,
  key: MessageKey,
  vars?: Record<string, string | number>,
): string {
  return translate(getMessages(locale), key, vars);
}

export function formatCurrencyForLocale(
  value: number,
  locale: Locale,
  options?: Intl.NumberFormatOptions,
): string {
  const formatted = new Intl.NumberFormat(locale, {
    style: "currency",
    currency: "BRL",
    ...options,
  }).format(Number.isFinite(value) ? value : 0);
  // Normaliza o espaçamento entre o símbolo R$ e o número (varia por ICU/engine),
  // garantindo "R$ 2.501,66" (pt-BR) e "R$ 2,501.66" (en-US) de forma estável.
  return formatted.replace(/\u00a0/g, " ").replace(/R\$\s*/g, "R$ ");
}

export function formatPercentForLocale(
  value: number,
  locale: Locale,
  digits = 1,
): string {
  return new Intl.NumberFormat(locale, {
    style: "percent",
    minimumFractionDigits: digits,
    maximumFractionDigits: digits,
  }).format(Number.isFinite(value) ? value : 0);
}

export function formatDateForLocale(
  value: string | Date,
  locale: Locale,
  options?: Intl.DateTimeFormatOptions,
): string {
  const date = typeof value === "string" ? new Date(value) : value;
  if (Number.isNaN(date.getTime())) return typeof value === "string" ? value : "";
  return new Intl.DateTimeFormat(locale, options ?? { day: "2-digit", month: "short", year: "numeric" }).format(date);
}

export function formatMonthLabelForLocale(
  monthKey: string,
  locale: Locale,
  style: "long" | "short" = "long",
): string {
  const [year, monthNumber] = String(monthKey ?? "").split("-").map(Number);
  if (!Number.isFinite(year) || !Number.isFinite(monthNumber)) return String(monthKey ?? "");
  const date = new Date(year, monthNumber - 1, 1, 12);
  return new Intl.DateTimeFormat(locale, { month: style, year: "numeric" }).format(date);
}

/**
 * Nome de exibição de categoria: as 13 categorias padrão são traduzidas por
 * `slug`; categorias personalizadas (isDefault === false) preservam o nome do
 * usuário. O nome persistido no banco nunca é alterado.
 */
export function categoryDisplayName(
  category: { slug?: string | null; name: string; isDefault?: boolean },
  locale: Locale,
): string {
  if (locale === "pt-BR") return category.name;
  if (category.isDefault === false) return category.name;
  const slug = category.slug ?? "";
  const key = `categoryNames.${slug}` as MessageKey;
  const messages = getMessages(locale);
  if (slug && Object.prototype.hasOwnProperty.call(messages, key)) {
    return messages[key];
  }
  return category.name;
}

export function paymentMethodDisplayName(
  method: unknown,
  locale: Locale,
  options?: { description?: boolean },
): string {
  const normalized = normalizePaymentMethod(method) ?? "OTHER";
  const prefix = options?.description ? "paymentMethodDescription" : "paymentMethod";
  const key = `${prefix}.${normalized}` as MessageKey;
  const messages = getMessages(locale);
  return messages[key] ?? String(method ?? "");
}

export function apiErrorMessage(
  code: string | null | undefined,
  locale: Locale,
  fallback?: string,
): string {
  const messages = getMessages(locale);
  if (code) {
    const key = `errors.${code}` as MessageKey;
    if (Object.prototype.hasOwnProperty.call(messages, key)) return messages[key];
  }
  return fallback ?? messages["errors.GENERIC"];
}

const SHORT_MONTHS: Record<Locale, string[]> = {
  "pt-BR": ["Jan", "Fev", "Mar", "Abr", "Mai", "Jun", "Jul", "Ago", "Set", "Out", "Nov", "Dez"],
  "en-US": ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"],
};

const LONG_MONTHS: Record<Locale, string[]> = {
  "pt-BR": [
    "Janeiro", "Fevereiro", "Março", "Abril", "Maio", "Junho",
    "Julho", "Agosto", "Setembro", "Outubro", "Novembro", "Dezembro",
  ],
  "en-US": [
    "January", "February", "March", "April", "May", "June",
    "July", "August", "September", "October", "November", "December",
  ],
};

export function monthShortNameForLocale(monthNumber: number, locale: Locale): string {
  return SHORT_MONTHS[locale]?.[monthNumber - 1] ?? String(monthNumber);
}

export function monthLongNameForLocale(monthNumber: number, locale: Locale): string {
  return LONG_MONTHS[locale]?.[monthNumber - 1] ?? String(monthNumber);
}

export function monthShortLabelForLocale(monthKey: string, locale: Locale): string {
  const [year, monthNumber] = String(monthKey ?? "").split("-").map(Number);
  if (!Number.isFinite(year) || !Number.isFinite(monthNumber)) return String(monthKey ?? "");
  return `${monthShortNameForLocale(monthNumber, locale)}/${year}`;
}

export function monthFullLabelForLocale(monthKey: string, locale: Locale): string {
  const [year, monthNumber] = String(monthKey ?? "").split("-").map(Number);
  if (!Number.isFinite(year) || !Number.isFinite(monthNumber)) return String(monthKey ?? "");
  return `${monthLongNameForLocale(monthNumber, locale)}/${year}`;
}

export function periodLabelForLocale(
  period: { month?: string; days?: number },
  locale: Locale,
): string {
  if (period.days) {
    return translate(getMessages(locale), "period.lastDays", { days: period.days });
  }
  if (period.month) {
    return formatMonthLabelForLocale(period.month, locale, "long");
  }
  return "";
}

/** Lista achatada de chaves (usada nos testes de paridade). */
export function flattenMessages(messages: Messages): Record<string, string> {
  return { ...messages } as Record<string, string>;
}
