import { getSessionMaxAgeSeconds } from "@/lib/auth/session-policy";
import { isVercelProduction, type EnvLike } from "@/lib/env";

/**
 * Cookies de sessão:
 * - Produção HTTPS: `__Host-cf_session` (HttpOnly, Secure, SameSite=Strict,
 *   Path=/, sem Domain, maxAge padrão 24h configurável por SESSION_MAX_AGE_HOURS).
 * - Desenvolvimento/E2E local em HTTP: fallback `cf_session` sem Secure.
 * - Em produção o cookie legado `cf_session` nunca é aceito como credencial.
 */
export const LEGACY_SESSION_COOKIE = "cf_session";
export const HOST_SESSION_COOKIE = "__Host-cf_session";

export function isSecureCookieContext(source: EnvLike = process.env): boolean {
  if (isVercelProduction(source)) return true;
  // Allowlist local de E2E (HTTP em 127.0.0.1/localhost) nunca é aceita em produção.
  if (source.ALLOW_LOCAL_DEMO_MODE === "true") return false;
  const appUrl = source.APP_URL || source.NEXT_PUBLIC_APP_URL || "";
  if (/^https:\/\//i.test(appUrl.trim())) return true;
  if (source.NODE_ENV === "production") return true;
  return false;
}

export function getSessionCookieName(source: EnvLike = process.env): string {
  return isSecureCookieContext(source) ? HOST_SESSION_COOKIE : LEGACY_SESSION_COOKIE;
}

export function getSessionCookieOptions(
  source: EnvLike = process.env,
  maxAge = getSessionMaxAgeSeconds(source),
) {
  return {
    httpOnly: true,
    secure: isSecureCookieContext(source),
    sameSite: "strict" as const,
    path: "/",
    maxAge,
  };
}

export function getSessionCookieClearNames(source: EnvLike = process.env): string[] {
  return isSecureCookieContext(source)
    ? [HOST_SESSION_COOKIE, LEGACY_SESSION_COOKIE]
    : [LEGACY_SESSION_COOKIE];
}
