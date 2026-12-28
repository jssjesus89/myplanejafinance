/**
 * Validação pura do layout do grid BI (client + server).
 *
 * A entrada passa primeiro por Zod `.strict()` (rejeita chaves extras,
 * ids desconhecidos e coordenadas negativas) e depois por `validateLayoutInput`
 * do `react-grid-layout/core`, que normaliza limites/colunas por breakpoint.
 */
import { validateLayoutInput, type Layout } from "react-grid-layout/core";
import {
  BI_LAYOUT_BREAKPOINT_KEYS,
  BI_LAYOUT_COLS,
  biLayoutsSchema,
  biLayoutItemSchema,
  createDefaultBiLayouts,
  type BiLayouts,
  type BiWidgetId,
} from "./filter-schema";

export function validateBiLayouts(input: unknown): BiLayouts | null {
  const parsed = biLayoutsSchema.safeParse(input);
  if (!parsed.success) return null;
  const result = {} as BiLayouts;
  for (const breakpoint of BI_LAYOUT_BREAKPOINT_KEYS) {
    const items = parsed.data[breakpoint];
    const ids = new Set<string>();
    for (const item of items) {
      if (ids.has(item.i)) return null;
      ids.add(item.i);
    }
    const normalized = validateLayoutInput(items as Layout, {
      cols: BI_LAYOUT_COLS[breakpoint],
      maxRows: 400,
    });
    const cleaned: BiLayouts[typeof breakpoint] = [];
    for (const item of normalized) {
      const safe = biLayoutItemSchema.safeParse({
        i: item.i,
        x: Math.max(0, Math.round(item.x)),
        y: Math.max(0, Math.round(item.y)),
        w: Math.max(1, Math.round(item.w)),
        h: Math.max(2, Math.round(item.h)),
      });
      if (!safe.success) return null;
      cleaned.push(safe.data);
    }
    result[breakpoint] = cleaned;
  }
  return result;
}

/** Garante que todo widget visível tenha um item de layout em cada breakpoint. */
export function ensureLayoutsForWidgets(
  layouts: BiLayouts,
  visibleWidgets: readonly BiWidgetId[],
): BiLayouts {
  const defaults = createDefaultBiLayouts();
  const result = {} as BiLayouts;
  for (const breakpoint of BI_LAYOUT_BREAKPOINT_KEYS) {
    const cols = BI_LAYOUT_COLS[breakpoint];
    const existing = new Map(layouts[breakpoint].map((item) => [item.i, item]));
    const defaultsMap = new Map(defaults[breakpoint].map((item) => [item.i, item]));
    let bottom = 0;
    for (const item of layouts[breakpoint]) bottom = Math.max(bottom, item.y + item.h);
    const next: BiLayouts[typeof breakpoint] = [];
    for (const widgetId of visibleWidgets) {
      const found = existing.get(widgetId) ?? defaultsMap.get(widgetId);
      if (found) {
        next.push({ ...found, w: Math.min(found.w, cols), x: Math.min(found.x, Math.max(0, cols - 1)) });
      } else {
        next.push({ i: widgetId, x: 0, y: bottom, w: Math.min(4, cols), h: 6 });
        bottom += 6;
      }
    }
    result[breakpoint] = next;
  }
  return validateBiLayouts(result) ?? createDefaultBiLayouts();
}

/** Faz merge do layout retornado pelo RGL (somente visíveis) preservando ocultos. */
export function mergeVisibleLayout(
  stored: readonly BiLayouts["lg"][number][],
  changed: readonly BiLayouts["lg"][number][],
  visibleWidgets: readonly BiWidgetId[],
): BiLayouts["lg"][number][] {
  const visible = new Set<string>(visibleWidgets);
  const byId = new Map(stored.map((item) => [item.i, item]));
  for (const item of changed) {
    if (visible.has(item.i)) byId.set(item.i, { ...item });
  }
  return Array.from(byId.values());
}
