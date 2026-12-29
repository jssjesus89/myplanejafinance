import type { Locale } from "@/lib/i18n/config";

/**
 * Normaliza a saída de moeda compacta para que SSR (Node.js) e cliente
 * (navegador) produzam exatamente o mesmo texto em qualquer versão de ICU.
 *
 * Versões mais antigas do ICU (ex.: Node 20) mantêm o zero decimal em valores
 * redondos (`R$ 1,0`, `R$ 1,0 mil`, `R$ 1.0K`), enquanto versões mais novas
 * (Chromium moderno) omitem (`R$ 1`, `R$ 1 mil`, `R$ 1K`). Sem essa
 * normalização o React acusa erro de hidratação (#418) no Laboratório Visual.
 */
export function normalizeCompactCurrency(formatted: string): string {
  return formatted
    .replace(/[\u00a0\u202f\u2009\u2007]/g, " ")
    .replace(/R\$\s*/g, "R$ ")
    .replace(/([.,])0(?=$|\s*[A-Za-z])/g, "");
}

/** Formata moeda BRL compacta (ex.: `R$ 12,3 mil`) de forma determinística. */
export function formatCompactCurrencyForLocale(value: number, locale: Locale): string {
  const formatted = new Intl.NumberFormat(locale, {
    style: "currency",
    currency: "BRL",
    notation: "compact",
    maximumFractionDigits: 1,
  }).format(Number.isFinite(value) ? value : 0);
  return normalizeCompactCurrency(formatted);
}
