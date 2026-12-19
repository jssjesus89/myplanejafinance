/**
 * Normalização Base-100 e proporções para o "Modo Índice" (compartilhamento
 * seguro sem valores absolutos em reais).
 *
 * Regras:
 * - Nunca produz NaN, Infinity ou -0.
 * - Lacunas (`null`) permanecem `null` (não inventamos dados ausentes).
 * - Séries temporais usam o primeiro valor finito e não nulo como base 100.
 * - Valores negativos preservam o sinal (índice negativo).
 * - Sem base válida (zero/ausente), o índice é `null` (divisão por zero tratada).
 */

export const INDEX_BASE = 100;
const EPSILON = 0.005;

export function toFiniteNumber(value: unknown, fallback = 0): number {
  const numeric = typeof value === "number" ? value : Number(value);
  if (!Number.isFinite(numeric)) return fallback;
  return Object.is(numeric, -0) ? 0 : numeric;
}

export function roundTo(value: number, digits = 2): number {
  const numeric = toFiniteNumber(value, 0);
  const factor = 10 ** digits;
  const rounded = Math.round((numeric + Number.EPSILON) * factor) / factor;
  return Object.is(rounded, -0) ? 0 : rounded;
}

export function round2(value: number): number {
  return roundTo(value, 2);
}

export function isValidNumber(value: unknown): value is number {
  return typeof value === "number" && Number.isFinite(value);
}

/** Evita `-0` em qualquer saída numérica. */
export function normalizeZero(value: number): number {
  const numeric = toFiniteNumber(value, 0);
  return Object.is(numeric, -0) || Math.abs(numeric) < 1e-12 ? 0 : numeric;
}

/** Índice Base-100 de um valor em relação a uma base. `null` se não houver base. */
export function indexValue(
  value: number | null | undefined,
  base: number | null | undefined,
  digits = 2,
): number | null {
  if (value === null || value === undefined || !Number.isFinite(value)) return null;
  if (base === null || base === undefined || !Number.isFinite(base) || Math.abs(base) < EPSILON) {
    return null;
  }
  return normalizeZero(roundTo((value / Math.abs(base)) * INDEX_BASE, digits));
}

/**
 * Renormaliza uma série temporal para Base 100 no primeiro valor disponível e
 * diferente de zero. Lacunas `null` são preservadas na mesma posição.
 */
export function indexSeries(
  values: Array<number | null | undefined>,
  options?: { base?: number | null; digits?: number },
): Array<number | null> {
  const digits = options?.digits ?? 2;
  const firstValid = values.find(
    (value): value is number =>
      typeof value === "number" && Number.isFinite(value) && Math.abs(value) >= EPSILON,
  );
  const base = options?.base !== undefined ? options.base : firstValid;
  if (base === null || base === undefined || !Number.isFinite(base) || Math.abs(base) < EPSILON) {
    return values.map(() => null);
  }
  return values.map((value) => indexValue(value, base, digits));
}

/** Converte uma parte em percentual (0–100) de um total, protegendo divisão por zero. */
export function sharePercent(
  value: number,
  total: number,
  digits = 2,
): number {
  const v = toFiniteNumber(value, 0);
  const t = toFiniteNumber(total, 0);
  if (Math.abs(t) < EPSILON) return 0;
  return normalizeZero(roundTo((v / t) * 100, digits));
}

/** Converte uma fração (0–1) em percentual proporcional; retorna 0 para total zero. */
export function ratioPercent(part: number, total: number, digits = 2): number {
  const p = toFiniteNumber(part, 0);
  const t = toFiniteNumber(total, 0);
  if (Math.abs(t) < EPSILON) return 0;
  return normalizeZero(roundTo((p / t) * 100, digits));
}

export type CompositionItem = {
  id: string;
  value: number;
};

/**
 * Transforma uma composição em percentuais que somam 100 (quando o total > 0).
 * O resíduo de arredondamento é ajustado no maior item para fechar 100,00.
 */
export function toComposition(items: CompositionItem[]): Array<CompositionItem & { percent: number }> {
  const safe = items.map((item) => ({
    id: item.id,
    value: Math.max(0, toFiniteNumber(item.value, 0)),
  }));
  const total = safe.reduce((acc, item) => acc + item.value, 0);
  if (total < EPSILON) {
    return safe.map((item) => ({ ...item, percent: 0 }));
  }
  const withPercent = safe.map((item) => ({
    ...item,
    percent: round2((item.value / total) * 100),
  }));
  if (withPercent.length > 0) {
    const sum = withPercent.reduce((acc, item) => acc + item.percent, 0);
    const diff = round2(100 - sum);
    if (Math.abs(diff) >= 0.005) {
      const largest = withPercent.reduce((best, item, index) =>
        item.percent > withPercent[best].percent ? index : best,
      0);
      withPercent[largest] = {
        ...withPercent[largest],
        percent: normalizeZero(round2(withPercent[largest].percent + diff)),
      };
    }
  }
  return withPercent;
}

/**
 * Escala um valor monetário por uma base comum (ex.: renda mensal = 100).
 * Em modo nominal devolve o valor arredondado; em modo índice devolve o índice.
 */
export function scaleMoney(
  value: number,
  base: number,
  mode: "nominal" | "index",
): number {
  const numeric = toFiniteNumber(value, 0);
  if (mode === "nominal") return normalizeZero(round2(numeric));
  return indexValue(numeric, base, 2) ?? 0;
}

/** Escala uma lista de valores monetários por uma base comum (modo nominal ou índice). */
export function scaleMoneyList(
  values: number[],
  base: number,
  mode: "nominal" | "index",
): number[] {
  return values.map((value) => scaleMoney(value, base, mode));
}

/** Soma segura de uma lista, ignorando não finitos e normalizando -0. */
export function safeSum(values: Array<number | null | undefined>): number {
  let total = 0;
  for (const value of values) {
    if (typeof value === "number" && Number.isFinite(value)) total += value;
  }
  return normalizeZero(total);
}
