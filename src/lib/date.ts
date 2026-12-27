/**
 * Utilidades de data civil (YYYY-MM-DD), sem dependência de banco ou UI.
 *
 * Regras:
 * - Lançamentos de data civil são persistidos ao meio-dia UTC (`T12:00:00.000Z`)
 *   para que a data exibida em fusos brasileiros (UTC-3) e em servidores UTC
 *   seja sempre a mesma, sem recuar um dia.
 * - Comparações de "hoje/futuro" e de período são feitas por data civil no
 *   fuso de São Paulo, não por instante exato: um lançamento de hoje conta
 *   desde o início do dia, mesmo que o horário armazenado seja o meio-dia UTC.
 * - Aritmética de meses faz clamp do dia ao último dia do mês destino
 *   (31/03 - 1 mês = 28/02, nunca 03/03) e nunca gera abertura posterior ao
 *   fechamento do ciclo.
 */

const SAO_PAULO_TIME_ZONE = "America/Sao_Paulo";

const saoPauloDateFormatter = new Intl.DateTimeFormat("en-CA", {
  timeZone: SAO_PAULO_TIME_ZONE,
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
});

const DAY_MS = 86_400_000;

export function isValidCivilDateParts(year: number, month: number, day: number): boolean {
  if (
    !Number.isInteger(year) ||
    !Number.isInteger(month) ||
    !Number.isInteger(day) ||
    year < 1 ||
    year > 9999 ||
    month < 1 ||
    month > 12 ||
    day < 1 ||
    day > 31
  ) {
    return false;
  }
  const date = new Date(Date.UTC(year, month - 1, day));
  return (
    date.getUTCFullYear() === year &&
    date.getUTCMonth() === month - 1 &&
    date.getUTCDate() === day
  );
}

export function isValidCivilDateString(value: string): boolean {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
  if (!match) return false;
  return isValidCivilDateParts(Number(match[1]), Number(match[2]), Number(match[3]));
}

/** Data civil (YYYY-MM-DD) de um instante no fuso de São Paulo. */
export function civilDateInBrazil(value: string | Date | null | undefined): string | null {
  if (value === null || value === undefined || value === "") return null;
  if (typeof value === "string") {
    const trimmed = value.trim();
    const dateOnly = /^(\d{4}-\d{2}-\d{2})$/.exec(trimmed);
    if (dateOnly) return isValidCivilDateString(dateOnly[1]) ? dateOnly[1] : null;
  }
  const date = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(date.getTime())) return null;
  const parts = saoPauloDateFormatter.formatToParts(date);
  const year = parts.find((part) => part.type === "year")?.value;
  const month = parts.find((part) => part.type === "month")?.value;
  const day = parts.find((part) => part.type === "day")?.value;
  if (!year || !month || !day) return null;
  return `${year}-${month}-${day}`;
}

/** Instante canônico de uma data civil (meio-dia UTC) ou `Date` original. */
export function civilDateToNoonUtc(value: string | Date): Date {
  if (value instanceof Date) return new Date(value);
  const trimmed = value.trim();
  if (/^\d{4}-\d{2}-\d{2}$/.test(trimmed)) {
    return isValidCivilDateString(trimmed)
      ? new Date(`${trimmed}T12:00:00.000Z`)
      : new Date(Number.NaN);
  }
  return new Date(trimmed);
}

export function civilDateToNoonUtcIso(value: string | Date): string | null {
  const date = civilDateToNoonUtc(value);
  return Number.isNaN(date.getTime()) ? null : date.toISOString();
}

/** Soma meses a uma data civil, ajustando o dia ao último dia do mês destino. */
export function addMonthsToCivilDate(isoDate: string, months: number): string | null {
  if (!isValidCivilDateString(isoDate)) return null;
  const [year, month, day] = isoDate.split("-").map(Number) as [number, number, number];
  const totalMonths = year * 12 + (month - 1) + months;
  const targetYear = Math.floor(totalMonths / 12);
  const targetMonthIndex = ((totalMonths % 12) + 12) % 12;
  if (targetYear < 1 || targetYear > 9999) return null;
  const lastDay = new Date(Date.UTC(targetYear, targetMonthIndex + 1, 0)).getUTCDate();
  const targetDay = Math.min(day, lastDay);
  return `${String(targetYear).padStart(4, "0")}-${String(targetMonthIndex + 1).padStart(2, "0")}-${String(targetDay).padStart(2, "0")}`;
}

function shiftCivilDateByDays(isoDate: string, days: number): string | null {
  if (!isValidCivilDateString(isoDate)) return null;
  const [year, month, day] = isoDate.split("-").map(Number) as [number, number, number];
  const shifted = new Date(Date.UTC(year, month - 1, day) + days * DAY_MS);
  if (Number.isNaN(shifted.getTime())) return null;
  return `${String(shifted.getUTCFullYear()).padStart(4, "0")}-${String(shifted.getUTCMonth() + 1).padStart(2, "0")}-${String(shifted.getUTCDate()).padStart(2, "0")}`;
}

/**
 * Início do ciclo da fatura a partir do fechamento: dia seguinte ao mesmo dia
 * do mês anterior (com clamp de fim de mês), sempre anterior ao fechamento.
 */
export function deriveCycleOpeningDate(closingDate: string): string | null {
  const previous = addMonthsToCivilDate(closingDate, -1);
  if (!previous) return null;
  return shiftCivilDateByDays(previous, 1);
}
