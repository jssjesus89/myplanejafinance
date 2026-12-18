export const SUPPORTED_LOCALES = ["pt-BR", "en-US"] as const;
export type Locale = (typeof SUPPORTED_LOCALES)[number];

export const DEFAULT_LOCALE: Locale = "pt-BR";
export const LOCALE_COOKIE_NAME = "cf_locale";
export const LOCALE_COOKIE_MAX_AGE = 60 * 60 * 24 * 365;

export function isSupportedLocale(value: unknown): value is Locale {
  return typeof value === "string" && (SUPPORTED_LOCALES as readonly string[]).includes(value);
}

/**
 * Normaliza variantes comuns (`pt`, `pt_BR`, `pt-br`, `en`, `en_US`, `en-us`)
 * para um locale suportado. Entradas desconhecidas caem no padrão pt-BR.
 */
export function normalizeLocale(input: unknown): Locale {
  if (typeof input !== "string") return DEFAULT_LOCALE;
  const cleaned = input.trim().replace(/_/g, "-").toLowerCase();
  if (!cleaned) return DEFAULT_LOCALE;
  if (cleaned === "en" || cleaned === "en-us" || cleaned.startsWith("en-")) return "en-US";
  if (cleaned === "pt" || cleaned === "pt-br" || cleaned.startsWith("pt-")) return "pt-BR";
  if (isSupportedLocale(input.trim())) return input.trim() as Locale;
  return DEFAULT_LOCALE;
}

/**
 * Detecta o idioma a partir do cabeçalho `Accept-Language`, respeitando q-values.
 * Quando nenhum idioma suportado é aceito, retorna o padrão pt-BR.
 */
export function detectLocaleFromAcceptLanguage(header: string | null | undefined): Locale {
  if (!header || typeof header !== "string") return DEFAULT_LOCALE;
  const entries = header
    .split(",")
    .map((part) => {
      const [tag, ...params] = part.trim().split(";");
      let q = 1;
      for (const param of params) {
        const match = param.trim().match(/^q=([0-9.]+)$/i);
        if (match) {
          const parsed = Number(match[1]);
          if (Number.isFinite(parsed)) q = parsed;
        }
      }
      return { tag: tag.trim().toLowerCase(), q };
    })
    .filter((entry) => entry.tag && entry.q > 0)
    .sort((a, b) => b.q - a.q);

  for (const entry of entries) {
    if (entry.tag === "en" || entry.tag.startsWith("en-")) return "en-US";
    if (entry.tag === "pt" || entry.tag.startsWith("pt-")) return "pt-BR";
    if (entry.tag === "*") return DEFAULT_LOCALE;
  }
  return DEFAULT_LOCALE;
}

/** Converte o locale da aplicação para o atributo `<html lang>`. */
export function localeToHtmlLang(locale: Locale): "pt-BR" | "en" {
  return locale === "en-US" ? "en" : "pt-BR";
}

export function localeShortLabel(locale: Locale): "PT" | "EN" {
  return locale === "en-US" ? "EN" : "PT";
}
