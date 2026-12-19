import { getMessages } from "@/lib/i18n/messages";
import { translate } from "@/lib/i18n";
import type { Locale } from "@/lib/i18n/config";

/** Helpers de conversão explícita entre milissegundos e segundos (nunca misturar unidades). */
export const MS_PER_SECOND = 1000;
export const SECONDS_PER_MINUTE = 60;
export const SECONDS_PER_HOUR = 3600;

/**
 * Converte tempo restante em milissegundos para o header padrão `Retry-After`
 * (sempre inteiro em segundos, mínimo 1).
 */
export function retryAfterSecondsFromMs(remainingMs: number): number {
  const safeMs = Number.isFinite(remainingMs) ? remainingMs : 0;
  return Math.max(1, Math.ceil(safeMs / MS_PER_SECOND));
}

export type RetryAfterParts =
  | { unit: "seconds"; seconds: number }
  | { unit: "minutes"; minutes: number }
  | { unit: "hours"; hours: number; minutes: number };

/**
 * Decompõe o tempo restante (em segundos) para exibição coerente:
 * `< 60s` → segundos; `>= 60s` → minutos; `>= 3600s` → horas (e minutos).
 */
export function decomposeRetryAfterSeconds(retryAfterSeconds: number): RetryAfterParts {
  const totalSeconds = Math.max(
    1,
    Math.ceil(Number.isFinite(retryAfterSeconds) ? retryAfterSeconds : 1),
  );
  if (totalSeconds < SECONDS_PER_MINUTE) {
    return { unit: "seconds", seconds: totalSeconds };
  }
  if (totalSeconds < SECONDS_PER_HOUR) {
    return { unit: "minutes", minutes: Math.ceil(totalSeconds / SECONDS_PER_MINUTE) };
  }
  const totalMinutes = Math.ceil(totalSeconds / SECONDS_PER_MINUTE);
  const hours = Math.floor(totalMinutes / SECONDS_PER_MINUTE);
  const minutes = totalMinutes % SECONDS_PER_MINUTE;
  return { unit: "hours", hours, minutes };
}

/** Formatação pt-BR usada nas mensagens do backend (sem depender de i18n do cliente). */
export function formatRetryAfterPtBr(retryAfterSeconds: number): string {
  const parts = decomposeRetryAfterSeconds(retryAfterSeconds);
  if (parts.unit === "seconds") return `${parts.seconds} segundo(s)`;
  if (parts.unit === "minutes") return `${parts.minutes} minuto(s)`;
  return parts.minutes > 0
    ? `${parts.hours} hora(s) e ${parts.minutes} minuto(s)`
    : `${parts.hours} hora(s)`;
}

/**
 * Formatação localizada (pt-BR/en-US) a partir da mesma decomposição usada no
 * backend — garante que o texto exibido bata com `retryAfterSeconds`.
 */
export function formatRetryAfterLocalized(retryAfterSeconds: number, locale: Locale): string {
  const messages = getMessages(locale);
  const parts = decomposeRetryAfterSeconds(retryAfterSeconds);
  if (parts.unit === "seconds") {
    return translate(messages, "duration.seconds", { count: parts.seconds });
  }
  if (parts.unit === "minutes") {
    return translate(messages, "duration.minutes", { count: parts.minutes });
  }
  if (parts.minutes > 0) {
    return translate(messages, "duration.hoursMinutes", {
      hours: parts.hours,
      minutes: parts.minutes,
    });
  }
  return translate(messages, "duration.hours", { count: parts.hours });
}

/** Relógio regressivo `MM:SS` (ou `HH:MM:SS` quando >= 1h) para a tela de login. */
export function formatCountdownClock(totalSeconds: number): string {
  const safe = Math.max(0, Math.ceil(Number.isFinite(totalSeconds) ? totalSeconds : 0));
  const hours = Math.floor(safe / SECONDS_PER_HOUR);
  const minutes = Math.floor((safe % SECONDS_PER_HOUR) / SECONDS_PER_MINUTE);
  const seconds = safe % SECONDS_PER_MINUTE;
  const mm = String(minutes).padStart(2, "0");
  const ss = String(seconds).padStart(2, "0");
  return hours > 0 ? `${String(hours).padStart(2, "0")}:${mm}:${ss}` : `${mm}:${ss}`;
}
