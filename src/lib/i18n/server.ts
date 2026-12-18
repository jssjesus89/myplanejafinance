import { cookies, headers } from "next/headers";
import { getAuthStatus } from "@/lib/auth/session";
import {
  DEFAULT_LOCALE,
  LOCALE_COOKIE_NAME,
  detectLocaleFromAcceptLanguage,
  isSupportedLocale,
  normalizeLocale,
  type Locale,
} from "@/lib/i18n/config";

/**
 * Resolve o idioma no servidor:
 * 1) `User.locale` quando autenticado;
 * 2) cookie `cf_locale`;
 * 3) cabeçalho `Accept-Language`;
 * 4) fallback `pt-BR`.
 */
export async function getServerLocale(): Promise<Locale> {
  let userLocale: unknown = null;
  try {
    const auth = await getAuthStatus();
    if (auth.status !== "unauthenticated") {
      userLocale = (auth.user as { locale?: unknown }).locale;
    }
  } catch {
    // Fora de contexto de requisição (ex.: testes unitários): segue para cookie/header.
  }
  if (isSupportedLocale(userLocale)) return normalizeLocale(userLocale);

  try {
    const jar = await cookies();
    const cookieLocale = jar.get(LOCALE_COOKIE_NAME)?.value;
    if (isSupportedLocale(cookieLocale)) return normalizeLocale(cookieLocale);
  } catch {
    // Sem cookies disponíveis.
  }

  try {
    const headerStore = await headers();
    const detected = detectLocaleFromAcceptLanguage(headerStore.get("accept-language"));
    if (detected) return detected;
  } catch {
    // Sem headers disponíveis.
  }

  return DEFAULT_LOCALE;
}
