import type { EnvLike } from "@/lib/env";

export const SESSION_MAX_AGE_HOURS_DEFAULT = 24;
export const SESSION_MAX_AGE_HOURS_MIN = 1;
export const SESSION_MAX_AGE_HOURS_MAX = 168;

/**
 * Validade da sessão em horas (padrão 24h), configurável por
 * SESSION_MAX_AGE_HOURS. Valores inválidos ou fora de 1..168 usam o padrão.
 */
export function getSessionMaxAgeHours(source: EnvLike = process.env): number {
  const raw = Number(source.SESSION_MAX_AGE_HOURS);
  if (!Number.isFinite(raw)) return SESSION_MAX_AGE_HOURS_DEFAULT;
  const rounded = Math.floor(raw);
  if (rounded < SESSION_MAX_AGE_HOURS_MIN || rounded > SESSION_MAX_AGE_HOURS_MAX) {
    return SESSION_MAX_AGE_HOURS_DEFAULT;
  }
  return rounded;
}

export function getSessionMaxAgeSeconds(source: EnvLike = process.env): number {
  return getSessionMaxAgeHours(source) * 60 * 60;
}
