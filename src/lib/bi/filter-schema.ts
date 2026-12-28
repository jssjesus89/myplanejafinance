/**
 * Esquemas estritos do Estúdio BI (client + server).
 *
 * - Filtros cruzados, What-If e bookmarks são validados com Zod `.strict()`.
 * - Workspaces/bookmarks persistem apenas chaves de filtro validadas, layout
 *   (x, y, w, h) e preset de câmera: nunca valores monetários, nomes livres de
 *   transações, descrições ou PII.
 */
import { z } from "zod";

export const BI_DIMENSIONS = ["account", "category", "scope", "type", "month", "manual"] as const;
export type BiDimension = (typeof BI_DIMENSIONS)[number];

export const BI_WIDGET_IDS = [
  "kpiIncome",
  "kpiExpenses",
  "kpiResult",
  "waterfall",
  "pivot",
  "decomposition",
  "smallMultiples",
  "whatIf",
  "landscape3d",
  "accountFlow3d",
  "debtSurface3d",
] as const;
export type BiWidgetId = (typeof BI_WIDGET_IDS)[number];
export const biWidgetIdSchema = z.enum(BI_WIDGET_IDS);

/** Breakpoints responsivos e colunas do grid (mobile <768px usa pilha 1 coluna). */
export const BI_LAYOUT_COLS = { lg: 12, md: 8, sm: 4, xs: 2 } as const;
export const BI_LAYOUT_BREAKPOINT_KEYS = ["lg", "md", "sm", "xs"] as const;
export type BiLayoutBreakpoint = (typeof BI_LAYOUT_BREAKPOINT_KEYS)[number];

export const BI_CAMERA_PRESETS = ["isometric", "top", "front", "reset"] as const;
export type BiCameraPreset = (typeof BI_CAMERA_PRESETS)[number];
export const biCameraPresetSchema = z.enum(BI_CAMERA_PRESETS);

export const BI_SCOPES = ["PERSONAL", "PROFESSIONAL"] as const;
export const BI_TYPES = ["INCOME", "EXPENSE", "REFUND", "TRANSFER"] as const;
export const biScopeSchema = z.enum(BI_SCOPES);
export const biTransactionTypeSchema = z.enum(BI_TYPES);

const monthKeySchema = z.string().regex(/^\d{4}-\d{2}$/, "Mês inválido (use YYYY-MM).");
const idArraySchema = z.array(z.string().trim().min(1).max(64)).max(60);
const monthArraySchema = z.array(monthKeySchema).max(36);

export const biCrossFilterSchema = z
  .object({
    dimension: z.enum(BI_DIMENSIONS),
    values: z.array(z.string().trim().min(1).max(64)).min(1).max(20),
    multi: z.boolean(),
  })
  .strict();
export type BiCrossFilter = z.infer<typeof biCrossFilterSchema>;

export const biAmountRangeSchema = z
  .object({
    min: z.number().int().min(0).max(Number.MAX_SAFE_INTEGER).nullable(),
    max: z.number().int().min(0).max(Number.MAX_SAFE_INTEGER).nullable(),
  })
  .strict()
  .refine(
    (range) => range.min === null || range.max === null || range.min <= range.max,
    { message: "Faixa de valor inválida." },
  );
export type BiAmountRange = z.infer<typeof biAmountRangeSchema>;

/** Parâmetros What-If: percentuais e aporte adicional (unidade de exibição). */
export const biWhatIfSchema = z
  .object({
    variableCutPercent: z.number().min(0).max(100),
    extraDebtPayment: z.number().min(0).max(1_000_000),
    incomeChangePercent: z.number().min(-100).max(100),
  })
  .strict();
export type BiWhatIf = z.infer<typeof biWhatIfSchema>;
export const DEFAULT_BI_WHAT_IF: BiWhatIf = {
  variableCutPercent: 0,
  extraDebtPayment: 0,
  incomeChangePercent: 0,
};

export const biFiltersSchema = z
  .object({
    accounts: idArraySchema,
    categories: idArraySchema,
    scopes: z.array(biScopeSchema).max(2),
    types: z.array(biTransactionTypeSchema).max(4),
    months: monthArraySchema,
    amountRangeCents: biAmountRangeSchema.nullable(),
    search: z.string().max(80),
    crossFilterSource: biCrossFilterSchema.nullable(),
    whatIf: biWhatIfSchema,
    manualOnly: z.boolean(),
  })
  .strict();
export type BiFilters = z.infer<typeof biFiltersSchema>;

export function createDefaultBiFilters(): BiFilters {
  return {
    accounts: [],
    categories: [],
    scopes: [],
    types: [],
    months: [],
    amountRangeCents: null,
    search: "",
    crossFilterSource: null,
    whatIf: { ...DEFAULT_BI_WHAT_IF },
    manualOnly: false,
  };
}

/**
 * Subconjunto persistível em `BiBookmark`/URL: apenas chaves de filtro
 * validadas. Nunca inclui busca livre, faixa monetária, What-If ou cross-filter.
 */
export const biPersistedFiltersSchema = z
  .object({
    accounts: idArraySchema,
    categories: idArraySchema,
    scopes: z.array(biScopeSchema).max(2),
    types: z.array(biTransactionTypeSchema).max(4),
    months: monthArraySchema,
    manualOnly: z.boolean(),
  })
  .strict();
export type BiPersistedFilters = z.infer<typeof biPersistedFiltersSchema>;

export function pickPersistedBiFilters(filters: BiFilters): BiPersistedFilters {
  return biPersistedFiltersSchema.parse({
    accounts: filters.accounts,
    categories: filters.categories,
    scopes: filters.scopes,
    types: filters.types,
    months: filters.months,
    manualOnly: filters.manualOnly,
  });
}

export function applyPersistedBiFilters(
  current: BiFilters,
  persisted: BiPersistedFilters,
): BiFilters {
  const safe = biPersistedFiltersSchema.parse(persisted);
  return {
    ...createDefaultBiFilters(),
    ...safe,
    // What-If e busca são sempre locais/sessão; cross-filter é limpo ao carregar bookmark.
    whatIf: { ...current.whatIf },
  };
}

export function countActiveBiFilters(filters: BiFilters): number {
  let count = 0;
  if (filters.accounts.length) count += 1;
  if (filters.categories.length) count += 1;
  if (filters.scopes.length) count += 1;
  if (filters.types.length) count += 1;
  if (filters.months.length) count += 1;
  if (filters.amountRangeCents) count += 1;
  if (filters.search.trim()) count += 1;
  if (filters.crossFilterSource) count += 1;
  if (filters.manualOnly) count += 1;
  return count;
}

export function cloneBiFilters(filters: BiFilters): BiFilters {
  return {
    accounts: [...filters.accounts],
    categories: [...filters.categories],
    scopes: [...filters.scopes],
    types: [...filters.types],
    months: [...filters.months],
    amountRangeCents: filters.amountRangeCents ? { ...filters.amountRangeCents } : null,
    search: filters.search,
    crossFilterSource: filters.crossFilterSource
      ? {
          dimension: filters.crossFilterSource.dimension,
          values: [...filters.crossFilterSource.values],
          multi: filters.crossFilterSource.multi,
        }
      : null,
    whatIf: { ...filters.whatIf },
    manualOnly: filters.manualOnly,
  };
}

/* -------------------------------------------------------------------------- */
/* Sincronização com a URL (prefixo `bi_` para não colidir com `?detalhe=`,   */
/* `?month=`, `?view=`, `?account=`, `?mode=`, `?scopeView=`)                  */
/* -------------------------------------------------------------------------- */

const BI_QUERY_PREFIX = "bi_";

function splitCsv(value: string | null): string[] {
  if (!value) return [];
  const out: string[] = [];
  for (const part of value.split(",")) {
    const item = part.trim();
    if (item && !out.includes(item)) out.push(item);
  }
  return out;
}

function joinCsv(values: readonly string[]): string {
  return values.join(",");
}

export function biFiltersToUrlParams(filters: BiFilters): URLSearchParams {
  const params = new URLSearchParams();
  if (filters.accounts.length) params.set(`${BI_QUERY_PREFIX}acc`, joinCsv(filters.accounts));
  if (filters.categories.length) params.set(`${BI_QUERY_PREFIX}cat`, joinCsv(filters.categories));
  if (filters.scopes.length) params.set(`${BI_QUERY_PREFIX}scope`, joinCsv(filters.scopes));
  if (filters.types.length) params.set(`${BI_QUERY_PREFIX}type`, joinCsv(filters.types));
  if (filters.months.length) params.set(`${BI_QUERY_PREFIX}months`, joinCsv(filters.months));
  if (filters.manualOnly) params.set(`${BI_QUERY_PREFIX}manual`, "1");
  if (filters.amountRangeCents) {
    if (filters.amountRangeCents.min !== null) {
      params.set(`${BI_QUERY_PREFIX}min`, String(filters.amountRangeCents.min));
    }
    if (filters.amountRangeCents.max !== null) {
      params.set(`${BI_QUERY_PREFIX}max`, String(filters.amountRangeCents.max));
    }
  }
  if (filters.search.trim()) params.set(`${BI_QUERY_PREFIX}q`, filters.search.trim().slice(0, 80));
  if (filters.crossFilterSource) {
    const cf = filters.crossFilterSource;
    params.set(
      `${BI_QUERY_PREFIX}xf`,
      `${cf.dimension}:${cf.multi ? "m:" : "s:"}${encodeURIComponent(cf.values.join("|"))}`,
    );
  }
  return params;
}

/**
 * Extrai filtros BI de uma URL/query. Parâmetros desconhecidos são ignorados
 * (nunca quebram a página), e valores inválidos são descartados.
 */
export function parseBiFiltersFromSearch(search: string | URLSearchParams): BiFilters {
  const params = typeof search === "string" ? new URLSearchParams(search) : search;
  const defaults = createDefaultBiFilters();
  const get = (key: string) => params.get(`${BI_QUERY_PREFIX}${key}`);
  const accounts = splitCsv(get("acc")).filter((item) => item.length <= 64).slice(0, 60);
  const categories = splitCsv(get("cat")).filter((item) => item.length <= 64).slice(0, 60);
  const scopes = splitCsv(get("scope")).filter(
    (item): item is (typeof BI_SCOPES)[number] => (BI_SCOPES as readonly string[]).includes(item),
  );
  const types = splitCsv(get("type")).filter(
    (item): item is (typeof BI_TYPES)[number] => (BI_TYPES as readonly string[]).includes(item),
  );
  const months = splitCsv(get("months"))
    .filter((item) => /^\d{4}-\d{2}$/.test(item))
    .slice(0, 36);
  const manualOnly = get("manual") === "1";
  const minRaw = get("min");
  const maxRaw = get("max");
  const min = minRaw !== null && /^\d+$/.test(minRaw) ? Number(minRaw) : null;
  const max = maxRaw !== null && /^\d+$/.test(maxRaw) ? Number(maxRaw) : null;
  let amountRangeCents: BiAmountRange | null = null;
  if (min !== null || max !== null) {
    const parsedRange = biAmountRangeSchema.safeParse({ min, max });
    if (parsedRange.success) amountRangeCents = parsedRange.data;
  }
  const searchText = (get("q") ?? "").trim().slice(0, 80);
  let crossFilterSource: BiCrossFilter | null = null;
  const rawXf = get("xf");
  if (rawXf) {
    const match = /^([a-z]+):(s|m):(.+)$/.exec(rawXf);
    if (match) {
      const dimension = match[1]!;
      let decoded: string[] = [];
      try {
        decoded = decodeURIComponent(match[3]!)
          .split("|")
          .map((item) => item.trim())
          .filter((item) => item.length > 0 && item.length <= 64)
          .slice(0, 20);
      } catch {
        decoded = [];
      }
      const parsedXf = biCrossFilterSchema.safeParse({
        dimension,
        values: decoded,
        multi: match[2] === "m",
      });
      if (parsedXf.success) crossFilterSource = parsedXf.data;
    }
  }
  const candidate: BiFilters = {
    ...defaults,
    accounts,
    categories,
    scopes,
    types,
    months,
    amountRangeCents,
    search: searchText,
    crossFilterSource,
    manualOnly,
  };
  const parsed = biFiltersSchema.safeParse(candidate);
  return parsed.success ? parsed.data : defaults;
}

/* -------------------------------------------------------------------------- */
/* Layout do grid dinâmico                                                    */
/* -------------------------------------------------------------------------- */

export const biLayoutItemSchema = z
  .object({
    i: biWidgetIdSchema,
    x: z.number().int().min(0).max(48),
    y: z.number().int().min(0).max(400),
    w: z.number().int().min(1).max(12),
    h: z.number().int().min(2).max(30),
  })
  .strict();
export type BiLayoutItem = z.infer<typeof biLayoutItemSchema>;

export const biLayoutsSchema = z
  .object({
    lg: z.array(biLayoutItemSchema).max(40),
    md: z.array(biLayoutItemSchema).max(40),
    sm: z.array(biLayoutItemSchema).max(40),
    xs: z.array(biLayoutItemSchema).max(40),
  })
  .strict();
export type BiLayouts = z.infer<typeof biLayoutsSchema>;

export const visibleWidgetsSchema = z
  .array(biWidgetIdSchema)
  .min(1)
  .max(BI_WIDGET_IDS.length)
  .refine((items) => new Set(items).size === items.length, { message: "Widgets duplicados." });

/* -------------------------------------------------------------------------- */
/* Payloads das rotas /api/bi/workspaces e /api/bi/bookmarks                  */
/* -------------------------------------------------------------------------- */

export const biWorkspaceCreateSchema = z
  .object({
    name: z.string().trim().min(1).max(40),
    isDefault: z.boolean().optional(),
    visibleWidgets: visibleWidgetsSchema,
    layout: biLayoutsSchema,
  })
  .strict();
export type BiWorkspaceCreateInput = z.infer<typeof biWorkspaceCreateSchema>;

export const biWorkspaceUpdateSchema = z
  .object({
    id: z.string().trim().min(1).max(64),
    name: z.string().trim().min(1).max(40).optional(),
    isDefault: z.boolean().optional(),
    visibleWidgets: visibleWidgetsSchema.optional(),
    layout: biLayoutsSchema.optional(),
  })
  .strict();
export type BiWorkspaceUpdateInput = z.infer<typeof biWorkspaceUpdateSchema>;

export const biIdSchema = z.object({ id: z.string().trim().min(1).max(64) }).strict();

export const biBookmarkCreateSchema = z
  .object({
    name: z.string().trim().min(1).max(40),
    workspaceId: z.string().trim().min(1).max(64).nullable().optional(),
    filters: biPersistedFiltersSchema,
    cameraPreset: biCameraPresetSchema.nullable().optional(),
  })
  .strict();
export type BiBookmarkCreateInput = z.infer<typeof biBookmarkCreateSchema>;

export const biBookmarkUpdateSchema = z
  .object({
    id: z.string().trim().min(1).max(64),
    name: z.string().trim().min(1).max(40).optional(),
    workspaceId: z.string().trim().min(1).max(64).nullable().optional(),
    filters: biPersistedFiltersSchema.optional(),
    cameraPreset: biCameraPresetSchema.nullable().optional(),
  })
  .strict();
export type BiBookmarkUpdateInput = z.infer<typeof biBookmarkUpdateSchema>;

/** Layout padrão (11 widgets) — 12 colunas no desktop, 8 no tablet. */
export function createDefaultBiLayouts(): BiLayouts {
  const lg: BiLayoutItem[] = [
    { i: "kpiIncome", x: 0, y: 0, w: 4, h: 4 },
    { i: "kpiExpenses", x: 4, y: 0, w: 4, h: 4 },
    { i: "kpiResult", x: 8, y: 0, w: 4, h: 4 },
    { i: "waterfall", x: 0, y: 4, w: 7, h: 7 },
    { i: "pivot", x: 7, y: 4, w: 5, h: 7 },
    { i: "decomposition", x: 0, y: 11, w: 5, h: 7 },
    { i: "smallMultiples", x: 5, y: 11, w: 7, h: 7 },
    { i: "whatIf", x: 0, y: 18, w: 5, h: 8 },
    { i: "landscape3d", x: 5, y: 18, w: 7, h: 8 },
    { i: "accountFlow3d", x: 0, y: 26, w: 6, h: 8 },
    { i: "debtSurface3d", x: 6, y: 26, w: 6, h: 8 },
  ];
  const mdItems: Array<[BiWidgetId, number, number, number, number]> = [
    ["kpiIncome", 0, 0, 4, 4],
    ["kpiExpenses", 4, 0, 4, 4],
    ["kpiResult", 0, 4, 8, 4],
    ["waterfall", 0, 8, 8, 7],
    ["pivot", 0, 15, 8, 7],
    ["decomposition", 0, 22, 8, 7],
    ["smallMultiples", 0, 29, 8, 7],
    ["whatIf", 0, 36, 8, 8],
    ["landscape3d", 0, 44, 8, 8],
    ["accountFlow3d", 0, 52, 8, 8],
    ["debtSurface3d", 0, 60, 8, 8],
  ];
  const md: BiLayoutItem[] = mdItems.map(([i, x, y, w, h]) => ({ i, x, y, w, h }));
  const stack = (cols: number): BiLayoutItem[] => {
    let y = 0;
    return lg.map((item) => {
      const row: BiLayoutItem = {
        i: item.i,
        x: 0,
        y,
        w: cols,
        h: Math.max(2, Math.min(30, item.h)),
      };
      y += row.h;
      return row;
    });
  };
  return {
    lg,
    md,
    sm: stack(BI_LAYOUT_COLS.sm),
    xs: stack(BI_LAYOUT_COLS.xs),
  };
}
