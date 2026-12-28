/**
 * Motor puro do Estúdio BI (client + server, sem I/O).
 *
 * - Todos os agregados monetários são somados em centavos/unidades inteiras
 *   via `BigInt` (nunca soma ingênua em ponto flutuante).
 * - `TRANSFER` e `REFUND` são neutros (não inflam receitas/despesas), assim
 *   como no Dashboard/Drill-down oficiais.
 * - `manualAmountOverride` e `manualTypeOverride` são preservados para
 *   indicadores e para o slicer "Somente ajustados manualmente".
 * - Em `mode=index` os valores do dataset já vêm normalizados em Base-100 no
 *   servidor; o motor apenas agrega os mesmos inteiros e devolve pontos.
 */
import { simulateAvalanche } from "@/lib/finance/scenario-engine";
import { moneyToCentsBigInt, centsBigIntToNumber } from "@/lib/money";
import type { BiDataset, BiRow, BiMode } from "./dataset";
import { BI_NO_ACCOUNT_ID, BI_NO_CATEGORY_ID } from "./dataset";
import type { BiDimension, BiFilters, BiWhatIf } from "./filter-schema";

const ZERO = 0n;

function round2(value: number): number {
  if (!Number.isFinite(value)) return 0;
  const rounded = Math.round((value + Number.EPSILON) * 100) / 100;
  return Object.is(rounded, -0) ? 0 : rounded;
}

/** Converte unidades inteiras (centavos ou centésimos de índice) em número de exibição. */
export function biUnitsToNumber(units: bigint): number {
  return round2(centsBigIntToNumber(units));
}

export function biNumberToUnits(value: number): bigint {
  return moneyToCentsBigInt(value);
}

function sumUnits(rows: readonly BiRow[]): bigint {
  let total = ZERO;
  for (const row of rows) total += BigInt(row.value);
  return total;
}

function multiplyPercentUnits(units: bigint, percent: number): bigint {
  const factor = BigInt(Math.round(percent * 100));
  const negative = units < ZERO;
  const abs = negative ? -units : units;
  const scaled = (abs * (factor < 0n ? -factor : factor) + 5000n) / 10000n;
  const signed = (negative ? -scaled : scaled) * (factor < 0n ? -1n : 1n);
  return signed;
}

function percentChange(current: bigint, previous: bigint): number | null {
  if (previous === ZERO) return null;
  const denom = previous < ZERO ? -previous : previous;
  const value = Number(((current - previous) * 10000n) / denom) / 100;
  return round2(value);
}

function sharePercent(part: bigint, total: bigint): number {
  if (total === ZERO || part === ZERO) return 0;
  return round2((Number(part) / Number(total)) * 100);
}

export function shiftMonthKey(month: string, delta: number): string {
  const [year, mon] = month.split("-").map(Number);
  if (!Number.isFinite(year) || !Number.isFinite(mon)) return month;
  const date = new Date(Date.UTC(year, mon - 1 + delta, 1));
  return `${date.getUTCFullYear()}-${String(date.getUTCMonth() + 1).padStart(2, "0")}`;
}

function normalizeSearchText(value: string): string {
  return value
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .trim();
}

/** Valor do lançamento em uma dimensão de filtro cruzado. */
export function rowDimensionValue(row: BiRow, dimension: BiDimension): string {
  switch (dimension) {
    case "account":
      return row.accountId;
    case "category":
      return row.categoryId;
    case "scope":
      return row.scope;
    case "type":
      return row.type;
    case "month":
      return row.month;
    case "manual":
      return row.manualAmountOverride || row.manualTypeOverride ? "true" : "false";
    default:
      return "";
  }
}

export type BiFilterMatchOptions = {
  ignoreCrossFilter?: boolean;
  ignoreMonths?: boolean;
  ignoreAccount?: boolean;
};

export function matchesBiFilters(
  row: BiRow,
  filters: BiFilters,
  mode: BiMode,
  options?: BiFilterMatchOptions,
): boolean {
  if (!options?.ignoreAccount && filters.accounts.length > 0 && !filters.accounts.includes(row.accountId)) {
    return false;
  }
  if (filters.categories.length > 0 && !filters.categories.includes(row.categoryId)) {
    return false;
  }
  if (filters.scopes.length > 0 && !filters.scopes.includes(row.scope)) {
    return false;
  }
  if (filters.types.length > 0 && !filters.types.includes(row.type)) {
    return false;
  }
  if (!options?.ignoreMonths && filters.months.length > 0 && !filters.months.includes(row.month)) {
    return false;
  }
  if (filters.manualOnly && !(row.manualAmountOverride || row.manualTypeOverride)) {
    return false;
  }
  if (mode === "nominal" && filters.amountRangeCents) {
    const { min, max } = filters.amountRangeCents;
    if (min !== null && row.value < min) return false;
    if (max !== null && row.value > max) return false;
  }
  const search = normalizeSearchText(filters.search);
  if (search) {
    const haystack = normalizeSearchText(
      `${row.label} ${row.categoryLabel} ${row.accountAlias} ${row.categorySlug}`,
    );
    if (!haystack.includes(search)) return false;
  }
  const cross = filters.crossFilterSource;
  if (!options?.ignoreCrossFilter && cross) {
    const current = rowDimensionValue(row, cross.dimension);
    if (!cross.values.includes(current)) return false;
  }
  return true;
}

export type BiKpiMetric = {
  /** Valor principal (unidade de exibição: BRL no nominal ou pontos no índice). */
  value: number;
  previousValue: number | null;
  momPercent: number | null;
  yoyPercent: number | null;
  trend: number[];
  months: string[];
  savingsRatePercent: number | null;
  average6: number | null;
  /** Barra bullet (0–150): vs média de 6 meses ou vs meta de poupança (20%). */
  bulletPercent: number;
  bulletTarget: number;
};

export type BiTotals = {
  income: number;
  expenses: number;
  result: number;
  savingsRatePercent: number;
  fixedExpenses: number;
  variableExpenses: number;
  charges: number;
  transfers: number;
  transferCount: number;
  refundCount: number;
  manualCount: number;
  count: number;
};

export type BiWaterfallStep = {
  key: "opening" | "income" | "fixed" | "variable" | "charges" | "transfers" | "closing";
  kind: "total" | "positive" | "negative" | "neutral";
  value: number;
  start: number;
  end: number;
};

export type BiWaterfall = {
  opening: number;
  income: number;
  fixedExpenses: number;
  variableExpenses: number;
  charges: number;
  transfers: number;
  transferCount: number;
  closing: number;
  balanced: boolean;
  steps: BiWaterfallStep[];
};

export type BiCategorySummary = {
  id: string;
  slug: string;
  label: string;
  color: string;
  value: number;
  sharePercent: number;
  count: number;
  previousValue: number;
  deltaPercent: number | null;
  trend: number[];
};

export type BiAccountFlow = {
  id: string;
  alias: string;
  sortOrder: number;
  isActive: boolean;
  income: number;
  expenses: number;
  transfers: number;
  count: number;
};

export type BiSmallMultipleSeries = {
  id: string;
  label: string;
  color: string;
  values: number[];
  total: number;
};

export type BiSmallMultipleSet = {
  maxValue: number;
  series: BiSmallMultipleSeries[];
};

export type BiWhatIfProjection = {
  whatIf: BiWhatIf;
  baseMonthlyIncome: number;
  baseMonthlyExpenses: number;
  variableCutValue: number;
  incomeChangeValue: number;
  extraDebtPayment: number;
  baseMonthlyFreeCashFlow: number;
  projectedMonthlyFreeCashFlow: number;
  baseDebtMonths: number | null;
  projectedDebtMonths: number | null;
  baseDebtInterest: number;
  projectedDebtInterest: number;
  schedule: Array<{ monthIndex: number; base: number | null; projected: number | null }>;
};

export type BiModel = {
  mode: BiMode;
  unit: "cents" | "indexHundredths";
  months: string[];
  currentMonth: string;
  filtersActive: number;
  totalCount: number;
  filteredCount: number;
  rows: BiRow[];
  totals: BiTotals;
  kpis: { income: BiKpiMetric; expenses: BiKpiMetric; result: BiKpiMetric };
  waterfall: BiWaterfall;
  categoryBreakdown: BiCategorySummary[];
  incomeBreakdown: BiCategorySummary[];
  accountFlows: BiAccountFlow[];
  monthly: Array<{ month: string; income: number; expenses: number; result: number }>;
  smallMultiples: {
    months: string[];
    categories: BiSmallMultipleSet;
    accounts: BiSmallMultipleSet;
  };
  whatIf: BiWhatIfProjection;
  labels: {
    accounts: Record<string, string>;
    categories: Record<string, string>;
  };
};

function sumByNature(rows: readonly BiRow[], nature: BiRow["nature"]): bigint {
  let total = ZERO;
  for (const row of rows) {
    if (row.type === "EXPENSE" && row.nature === nature) total += BigInt(row.value);
  }
  return total;
}

function monthlyBuckets(
  rows: readonly BiRow[],
  months: readonly string[],
): Map<string, { income: bigint; expenses: bigint; fixed: bigint; variable: bigint; charges: bigint }> {
  const map = new Map<string, { income: bigint; expenses: bigint; fixed: bigint; variable: bigint; charges: bigint }>();
  for (const month of months) {
    map.set(month, { income: ZERO, expenses: ZERO, fixed: ZERO, variable: ZERO, charges: ZERO });
  }
  for (const row of rows) {
    const bucket = map.get(row.month);
    if (!bucket) continue;
    if (row.type === "INCOME") bucket.income += BigInt(row.value);
    if (row.type === "EXPENSE") {
      bucket.expenses += BigInt(row.value);
      if (row.nature === "expense_fixed") bucket.fixed += BigInt(row.value);
      else if (row.nature === "expense_variable") bucket.variable += BigInt(row.value);
      else if (row.nature === "expense_charges") bucket.charges += BigInt(row.value);
    }
  }
  return map;
}

function buildKpiMetric(input: {
  key: "income" | "expenses" | "result";
  contextRows: readonly BiRow[];
  periodRows: readonly BiRow[];
  months: readonly string[];
  trendMonths: readonly string[];
  selectedMonths: readonly string[];
  anchorMonth: string;
}): BiKpiMetric {
  const { months, trendMonths, contextRows, periodRows, selectedMonths, anchorMonth } = input;
  const monthly = monthlyBuckets(contextRows, months);
  const periodTotals = (() => {
    let income = ZERO;
    let expenses = ZERO;
    for (const row of periodRows) {
      if (row.type === "INCOME") income += BigInt(row.value);
      else if (row.type === "EXPENSE") expenses += BigInt(row.value);
    }
    return { income, expenses, result: income - expenses };
  })();
  const anchor = monthly.get(anchorMonth) ?? { income: ZERO, expenses: ZERO, fixed: ZERO, variable: ZERO, charges: ZERO };
  const anchorValues =
    selectedMonths.length > 0
      ? periodTotals
      : {
          income: anchor.income,
          expenses: anchor.expenses,
          result: anchor.income - anchor.expenses,
        };
  const current = input.key === "income" ? anchorValues.income : input.key === "expenses" ? anchorValues.expenses : anchorValues.result;
  const prevKey = shiftMonthKey(anchorMonth, -1);
  const prevBucket = monthly.get(prevKey);
  const prevValue =
    prevBucket === undefined
      ? null
      : input.key === "income"
        ? prevBucket.income
        : input.key === "expenses"
          ? prevBucket.expenses
          : prevBucket.income - prevBucket.expenses;
  const yoyKey = shiftMonthKey(anchorMonth, -12);
  const yoyBucket = monthly.get(yoyKey);
  const yoyValue =
    yoyBucket === undefined
      ? null
      : input.key === "income"
        ? yoyBucket.income
        : input.key === "expenses"
          ? yoyBucket.expenses
          : yoyBucket.income - yoyBucket.expenses;
  const trend = trendMonths.map((month) => {
    const bucket = monthly.get(month);
    if (!bucket) return 0;
    const value =
      input.key === "income"
        ? bucket.income
        : input.key === "expenses"
          ? bucket.expenses
          : bucket.income - bucket.expenses;
    return biUnitsToNumber(value);
  });
  const last6 = months.slice(-6).map((month) => {
    const bucket = monthly.get(month);
    if (!bucket) return ZERO;
    return input.key === "income"
      ? bucket.income
      : input.key === "expenses"
        ? bucket.expenses
        : bucket.income - bucket.expenses;
  });
  const avg6 = last6.length
    ? last6.reduce((acc, value) => acc + value, ZERO) / BigInt(last6.length)
    : null;
  const savingsRatePercent =
    anchorValues.income !== ZERO
      ? round2((Number(anchorValues.result) / Number(anchorValues.income)) * 100)
      : null;
  let bulletPercent = 0;
  let bulletTarget = 100;
  if (input.key === "result") {
    bulletTarget = 20;
    bulletPercent = Math.max(0, Math.min(150, ((savingsRatePercent ?? 0) / 20) * 100));
  } else if (avg6 !== null && avg6 > ZERO) {
    bulletPercent = Math.max(0, Math.min(150, (Number(current) / Number(avg6)) * 100));
  }
  return {
    value: biUnitsToNumber(current),
    previousValue: prevValue === null ? null : biUnitsToNumber(prevValue),
    momPercent: prevValue === null ? null : percentChange(current, prevValue),
    yoyPercent: yoyValue === null ? null : percentChange(current, yoyValue),
    trend,
    months: [...trendMonths],
    savingsRatePercent,
    average6: avg6 === null ? null : biUnitsToNumber(avg6),
    bulletPercent: round2(bulletPercent),
    bulletTarget,
  };
}

function buildCategoryBreakdown(input: {
  rows: readonly BiRow[];
  contextRows: readonly BiRow[];
  trendMonths: readonly string[];
  anchorMonth: string;
  type: "INCOME" | "EXPENSE";
}): BiCategorySummary[] {
  const { rows, contextRows, trendMonths, anchorMonth, type } = input;
  const totals = new Map<string, { value: bigint; count: number; label: string; color: string; slug: string }>();
  let total = ZERO;
  for (const row of rows) {
    if (row.type !== type) continue;
    total += BigInt(row.value);
    const existing = totals.get(row.categoryId);
    if (existing) {
      existing.value += BigInt(row.value);
      existing.count += 1;
    } else {
      totals.set(row.categoryId, {
        value: BigInt(row.value),
        count: 1,
        label: row.categoryLabel,
        color: row.categoryColor,
        slug: row.categorySlug,
      });
    }
  }
  const monthlyByCategory = new Map<string, Map<string, bigint>>();
  for (const row of contextRows) {
    if (row.type !== type) continue;
    let byMonth = monthlyByCategory.get(row.categoryId);
    if (!byMonth) {
      byMonth = new Map();
      monthlyByCategory.set(row.categoryId, byMonth);
    }
    byMonth.set(row.month, (byMonth.get(row.month) ?? ZERO) + BigInt(row.value));
  }
  const prevMonth = shiftMonthKey(anchorMonth, -1);
  const summaries: Array<BiCategorySummary & { sortValue: bigint }> = [];
  for (const [id, item] of totals) {
    const byMonth = monthlyByCategory.get(id);
    const prev = byMonth?.get(prevMonth) ?? ZERO;
    const trend = trendMonths.map((month) => biUnitsToNumber(byMonth?.get(month) ?? ZERO));
    summaries.push({
      id,
      slug: item.slug,
      label: item.label || "Outros",
      color: item.color,
      value: biUnitsToNumber(item.value),
      sharePercent: sharePercent(item.value, total),
      count: item.count,
      previousValue: biUnitsToNumber(prev),
      deltaPercent: percentChange(item.value, prev),
      trend,
      sortValue: item.value,
    });
  }
  summaries.sort((a, b) => (b.sortValue > a.sortValue ? 1 : b.sortValue < a.sortValue ? -1 : a.id.localeCompare(b.id)));
  return summaries.map(({ sortValue: _sortValue, ...rest }) => rest);
}

function buildWhatIf(
  dataset: BiDataset,
  effectiveRows: readonly BiRow[],
  whatIf: BiWhatIf,
): BiWhatIfProjection {
  const income = sumUnits(effectiveRows.filter((row) => row.type === "INCOME"));
  const fixed = sumByNature(effectiveRows, "expense_fixed");
  const variable = sumByNature(effectiveRows, "expense_variable");
  const charges = sumByNature(effectiveRows, "expense_charges");
  const baseExpenses = fixed + variable + charges;
  const baseFcf = income - baseExpenses;

  const variableCut =
    whatIf.variableCutPercent > 0 ? multiplyPercentUnits(variable, whatIf.variableCutPercent) : ZERO;
  const incomeChange =
    whatIf.incomeChangePercent !== 0 ? multiplyPercentUnits(income, whatIf.incomeChangePercent) : ZERO;
  const extraUnits = biNumberToUnits(Math.max(0, whatIf.extraDebtPayment));
  const projectedIncome = income + incomeChange;
  const projectedExpenses = fixed + charges + (variable - variableCut);
  const projectedFcf = projectedIncome - projectedExpenses - extraUnits;

  const debts = dataset.debts.map((debt) => ({
    id: debt.id,
    balance: biUnitsToNumber(BigInt(debt.balanceValue)),
    monthlyRate: debt.monthlyRate,
    installment: biUnitsToNumber(BigInt(debt.installmentValue)),
  }));
  const extraMonthly = whatIf.extraDebtPayment;
  const baseSim = simulateAvalanche({ debts, extraMonthly: 0, maxMonths: 360 });
  const scenarioSim = simulateAvalanche({ debts, extraMonthly, maxMonths: 360 });
  const maxPoints = Math.min(
    120,
    Math.max(baseSim.schedule.length, scenarioSim.schedule.length),
  );
  const schedule: BiWhatIfProjection["schedule"] = [];
  for (let index = 0; index < maxPoints; index += 1) {
    const baseVal = baseSim.schedule[index];
    const projVal = scenarioSim.schedule[index];
    schedule.push({
      monthIndex: index,
      base: baseVal === undefined ? null : biUnitsToNumber(moneyToCentsBigInt(baseVal)),
      projected: projVal === undefined ? null : biUnitsToNumber(moneyToCentsBigInt(projVal)),
    });
  }
  return {
    whatIf: { ...whatIf },
    baseMonthlyIncome: biUnitsToNumber(income),
    baseMonthlyExpenses: biUnitsToNumber(baseExpenses),
    variableCutValue: biUnitsToNumber(variableCut),
    incomeChangeValue: biUnitsToNumber(incomeChange),
    extraDebtPayment: biUnitsToNumber(extraUnits),
    baseMonthlyFreeCashFlow: biUnitsToNumber(baseFcf),
    projectedMonthlyFreeCashFlow: biUnitsToNumber(projectedFcf),
    baseDebtMonths: baseSim.months,
    projectedDebtMonths: scenarioSim.months,
    baseDebtInterest: biUnitsToNumber(moneyToCentsBigInt(baseSim.totalInterest)),
    projectedDebtInterest: biUnitsToNumber(moneyToCentsBigInt(scenarioSim.totalInterest)),
    schedule,
  };
}

/**
 * Calcula o modelo agregado completo do Estúdio BI a partir de um dataset e
 * dos filtros ativos. Todos os widgets 2D/3D consomem o mesmo modelo.
 */
export function computeBiModel(dataset: BiDataset, filters: BiFilters): BiModel {
  const mode = dataset.meta.mode;
  const months = dataset.meta.months.length > 0 ? dataset.meta.months : [dataset.meta.currentMonth];
  const trendMonths = months.slice(-12);
  const baseRows = dataset.rows.filter((row) => matchesBiFilters(row, filters, mode, { ignoreCrossFilter: true }));
  const rows = baseRows.filter((row) => matchesBiFilters(row, filters, mode));
  const contextRows = dataset.rows.filter((row) =>
    matchesBiFilters(row, filters, mode, { ignoreMonths: true }),
  );
  // Contexto sem cross-filter (o widget de origem do cross-filter mantém as
  // demais séries visíveis para permitir Ctrl/Cmd+clique acumulativo).
  const baseNoMonthRows = dataset.rows.filter((row) =>
    matchesBiFilters(row, filters, mode, { ignoreMonths: true, ignoreCrossFilter: true }),
  );
  const noMonthRows = contextRows;

  const income = sumUnits(rows.filter((row) => row.type === "INCOME"));
  const fixed = sumByNature(rows, "expense_fixed");
  const variable = sumByNature(rows, "expense_variable");
  const charges = sumByNature(rows, "expense_charges");
  const expenses = sumUnits(rows.filter((row) => row.type === "EXPENSE"));
  const result = income - expenses;
  const transferRows = rows.filter((row) => row.type === "TRANSFER");
  const transfers = sumUnits(transferRows);
  const manualCount = rows.filter((row) => row.manualAmountOverride || row.manualTypeOverride).length;
  const refundCount = rows.filter((row) => row.type === "REFUND").length;

  const openingUnits = dataset.accounts
    .filter((account) => filters.accounts.length === 0 || filters.accounts.includes(account.id))
    .filter((account) => filters.accounts.length > 0 || account.isActive)
    .reduce((acc, account) => acc + BigInt(account.openingValue), ZERO);
  const closingUnits = openingUnits + income - fixed - variable - charges;
  const proof = openingUnits + income - expenses;
  const waterfall: BiWaterfall = {
    opening: biUnitsToNumber(openingUnits),
    income: biUnitsToNumber(income),
    fixedExpenses: biUnitsToNumber(fixed),
    variableExpenses: biUnitsToNumber(variable),
    charges: biUnitsToNumber(charges),
    transfers: biUnitsToNumber(transfers),
    transferCount: transferRows.length,
    closing: biUnitsToNumber(closingUnits),
    balanced: closingUnits === proof,
    steps: (() => {
      let cursor = openingUnits;
      const steps: BiWaterfallStep[] = [
        {
          key: "opening",
          kind: "total",
          value: biUnitsToNumber(openingUnits),
          start: 0,
          end: biUnitsToNumber(openingUnits),
        },
      ];
      const push = (
        key: BiWaterfallStep["key"],
        kind: BiWaterfallStep["kind"],
        delta: bigint,
      ) => {
        const start = cursor;
        cursor += delta;
        steps.push({
          key,
          kind,
          value: biUnitsToNumber(delta === ZERO ? ZERO : delta < ZERO ? -delta : delta),
          start: biUnitsToNumber(start),
          end: biUnitsToNumber(cursor),
        });
      };
      push("income", "positive", income);
      push("fixed", "negative", -fixed);
      push("variable", "negative", -variable);
      push("charges", "negative", -charges);
      push("transfers", "neutral", ZERO);
      steps.push({
        key: "closing",
        kind: "total",
        value: biUnitsToNumber(closingUnits),
        start: 0,
        end: biUnitsToNumber(closingUnits),
      });
      return steps;
    })(),
  };

  // Mês-âncora: último mês selecionado (ou último mês com dados no contexto).
  const monthsWithData = months.filter((month) =>
    noMonthRows.some((row) => row.month === month && (row.type === "INCOME" || row.type === "EXPENSE")),
  );
  const selectedLatest = [...filters.months].sort().at(-1);
  const anchorMonth =
    selectedLatest ??
    monthsWithData.at(-1) ??
    months.at(-1) ??
    dataset.meta.currentMonth;

  const kpis = {
    income: buildKpiMetric({
      key: "income",
      contextRows,
      periodRows: rows,
      months,
      trendMonths,
      selectedMonths: filters.months,
      anchorMonth,
    }),
    expenses: buildKpiMetric({
      key: "expenses",
      contextRows,
      periodRows: rows,
      months,
      trendMonths,
      selectedMonths: filters.months,
      anchorMonth,
    }),
    result: buildKpiMetric({
      key: "result",
      contextRows,
      periodRows: rows,
      months,
      trendMonths,
      selectedMonths: filters.months,
      anchorMonth,
    }),
  };

  const categoryBreakdown = buildCategoryBreakdown({
    rows,
    contextRows,
    trendMonths,
    anchorMonth,
    type: "EXPENSE",
  });
  const incomeBreakdown = buildCategoryBreakdown({
    rows,
    contextRows,
    trendMonths,
    anchorMonth,
    type: "INCOME",
  });

  const monthly = months.map((month) => {
    let mIncome = ZERO;
    let mExpenses = ZERO;
    for (const row of contextRows) {
      if (row.month !== month) continue;
      if (row.type === "INCOME") mIncome += BigInt(row.value);
      else if (row.type === "EXPENSE") mExpenses += BigInt(row.value);
    }
    return {
      month,
      income: biUnitsToNumber(mIncome),
      expenses: biUnitsToNumber(mExpenses),
      result: biUnitsToNumber(mIncome - mExpenses),
    };
  });

  const accountMeta = new Map(dataset.accounts.map((account) => [account.id, account]));
  const accountIds = new Set<string>(dataset.accounts.map((account) => account.id));
  if (rows.some((row) => row.accountId === BI_NO_ACCOUNT_ID)) accountIds.add(BI_NO_ACCOUNT_ID);
  const accountFlows: BiAccountFlow[] = Array.from(accountIds)
    .map((accountId) => {
      const meta = accountMeta.get(accountId);
      const accountRows = rows.filter((row) => row.accountId === accountId);
      return {
        id: accountId,
        alias: meta?.alias ?? "",
        sortOrder: meta?.sortOrder ?? 999,
        isActive: meta?.isActive ?? accountId !== BI_NO_ACCOUNT_ID,
        income: biUnitsToNumber(sumUnits(accountRows.filter((row) => row.type === "INCOME"))),
        expenses: biUnitsToNumber(sumUnits(accountRows.filter((row) => row.type === "EXPENSE"))),
        transfers: biUnitsToNumber(sumUnits(accountRows.filter((row) => row.type === "TRANSFER"))),
        count: accountRows.length,
      };
    })
    .sort((a, b) => a.sortOrder - b.sortOrder || a.id.localeCompare(b.id));

  const baseCategorySummaries = buildCategoryBreakdown({
    rows: baseRows,
    contextRows: baseNoMonthRows,
    trendMonths,
    anchorMonth,
    type: "EXPENSE",
  });
  const categorySeries = baseCategorySummaries.slice(0, 6).map((category) => {
    const values = trendMonths.map((month) => {
      let units = ZERO;
      for (const row of baseNoMonthRows) {
        if (row.categoryId === category.id && row.month === month && row.type === "EXPENSE") {
          units += BigInt(row.value);
        }
      }
      return biUnitsToNumber(units);
    });
    return {
      id: category.id,
      label: category.label,
      color: category.color,
      values,
      total: category.value,
    };
  });
  const baseAccountTotals = new Map<string, { total: bigint; count: number; alias: string }>();
  for (const row of baseRows) {
    if (row.type !== "EXPENSE") continue;
    const existing = baseAccountTotals.get(row.accountId);
    const meta = accountMeta.get(row.accountId);
    if (existing) {
      existing.total += BigInt(row.value);
      existing.count += 1;
    } else {
      baseAccountTotals.set(row.accountId, {
        total: BigInt(row.value),
        count: 1,
        alias: meta?.alias ?? row.accountAlias,
      });
    }
  }
  const accountSeries = Array.from(baseAccountTotals.entries())
    .sort((a, b) => (b[1].total > a[1].total ? 1 : b[1].total < a[1].total ? -1 : a[0].localeCompare(b[0])))
    .slice(0, 6)
    .map(([accountId, entry]) => {
      const values = trendMonths.map((month) => {
        let units = ZERO;
        for (const row of baseNoMonthRows) {
          if (row.accountId === accountId && row.month === month && row.type === "EXPENSE") {
            units += BigInt(row.value);
          }
        }
        return biUnitsToNumber(units);
      });
      return {
        id: accountId,
        label: entry.alias || "",
        color: "#0f766e",
        values,
        total: biUnitsToNumber(entry.total),
      };
    });
  const maxOf = (sets: BiSmallMultipleSeries[]) =>
    sets.reduce((max, series) => Math.max(max, ...series.values), 0);

  const effectiveRows = filters.months.length > 0
    ? rows
    : contextRows.filter((row) => row.month === anchorMonth);

  const labels = {
    accounts: Object.fromEntries(dataset.accounts.map((account) => [account.id, account.alias])),
    categories: Object.fromEntries(dataset.categories.map((category) => [category.id, category.label])),
  };

  let filtersActive = 0;
  if (filters.accounts.length) filtersActive += 1;
  if (filters.categories.length) filtersActive += 1;
  if (filters.scopes.length) filtersActive += 1;
  if (filters.types.length) filtersActive += 1;
  if (filters.months.length) filtersActive += 1;
  if (filters.amountRangeCents) filtersActive += 1;
  if (filters.search.trim()) filtersActive += 1;
  if (filters.crossFilterSource) filtersActive += 1;
  if (filters.manualOnly) filtersActive += 1;

  return {
    mode,
    unit: dataset.meta.unit,
    months: [...months],
    currentMonth: dataset.meta.currentMonth,
    filtersActive,
    totalCount: dataset.rows.length,
    filteredCount: rows.length,
    rows,
    totals: {
      income: biUnitsToNumber(income),
      expenses: biUnitsToNumber(expenses),
      result: biUnitsToNumber(result),
      savingsRatePercent: income !== ZERO ? round2((Number(result) / Number(income)) * 100) : 0,
      fixedExpenses: biUnitsToNumber(fixed),
      variableExpenses: biUnitsToNumber(variable),
      charges: biUnitsToNumber(charges),
      transfers: biUnitsToNumber(transfers),
      transferCount: transferRows.length,
      refundCount,
      manualCount,
      count: rows.length,
    },
    kpis,
    waterfall,
    categoryBreakdown,
    incomeBreakdown,
    accountFlows,
    monthly,
    smallMultiples: {
      months: [...trendMonths],
      categories: { maxValue: maxOf(categorySeries), series: categorySeries },
      accounts: { maxValue: maxOf(accountSeries), series: accountSeries },
    },
    whatIf: buildWhatIf(dataset, effectiveRows, filters.whatIf),
    labels,
  };
}

/* -------------------------------------------------------------------------- */
/* Matriz dinâmica (Pivot)                                                     */
/* -------------------------------------------------------------------------- */

export const BI_PIVOT_HIERARCHIES = ["scope-category-account", "year-quarter-month"] as const;
export type BiPivotHierarchy = (typeof BI_PIVOT_HIERARCHIES)[number];

export type BiPivotDimension = "scope" | "category" | "account" | "year" | "quarter" | "month";

export type BiPivotTreeNode = {
  key: string;
  path: string[];
  dimension: BiPivotDimension;
  value: string;
  label: string;
  depth: number;
  income: number;
  expense: number;
  result: number;
  count: number;
  children: BiPivotTreeNode[];
};

type PivotAccumulator = {
  income: bigint;
  expense: bigint;
  count: number;
  children: Map<string, PivotAccumulator & { value: string; label: string }>;
};

function emptyAccumulator(): PivotAccumulator {
  return { income: ZERO, expense: ZERO, count: 0, children: new Map() };
}

function addToAccumulator(acc: PivotAccumulator, row: BiRow) {
  if (row.type === "INCOME") acc.income += BigInt(row.value);
  else if (row.type === "EXPENSE") acc.expense += BigInt(row.value);
  acc.count += 1;
}

export function pivotDimensions(hierarchy: BiPivotHierarchy): BiPivotDimension[] {
  return hierarchy === "scope-category-account"
    ? ["scope", "category", "account"]
    : ["year", "quarter", "month"];
}

function rowPivotParts(row: BiRow, hierarchy: BiPivotHierarchy): Array<{ dimension: BiPivotDimension; value: string; label: string }> {
  if (hierarchy === "scope-category-account") {
    return [
      { dimension: "scope", value: row.scope, label: row.scope },
      {
        dimension: "category",
        value: row.categoryId,
        label: row.categoryLabel || (row.categoryId === BI_NO_CATEGORY_ID ? "Outros" : "Outros"),
      },
      {
        dimension: "account",
        value: row.accountId,
        label: row.accountAlias || (row.accountId === BI_NO_ACCOUNT_ID ? "" : ""),
      },
    ];
  }
  const year = row.date.slice(0, 4);
  const monthNumber = Number(row.date.slice(5, 7));
  const quarter = `Q${Math.max(1, Math.min(4, Math.ceil(monthNumber / 3)))}`;
  return [
    { dimension: "year", value: year, label: year },
    { dimension: "quarter", value: quarter, label: `${year} ${quarter}` },
    { dimension: "month", value: row.month, label: row.month },
  ];
}

/**
 * Agrega as linhas filtradas em uma árvore hierárquica (BigInt em centavos).
 * O componente de matriz usa TanStack Table para ordenação/renderização.
 */
export function buildBiPivotTree(
  rows: readonly BiRow[],
  hierarchy: BiPivotHierarchy,
): BiPivotTreeNode {
  const root: PivotAccumulator & { value: string; label: string } = {
    ...emptyAccumulator(),
    value: "total",
    label: "Total",
  };
  for (const row of rows) {
    addToAccumulator(root, row);
    const parts = rowPivotParts(row, hierarchy);
    let cursor: PivotAccumulator & { value: string; label: string } = root;
    let pathKey = "";
    for (const part of parts) {
      pathKey = pathKey ? `${pathKey}/${part.dimension}:${part.value}` : `${part.dimension}:${part.value}`;
      let child = cursor.children.get(part.value) as
        | (PivotAccumulator & { value: string; label: string; key?: string; pathKey?: string })
        | undefined;
      if (!child) {
        child = {
          ...emptyAccumulator(),
          value: part.value,
          label: part.label,
          key: pathKey,
          pathKey,
        };
        cursor.children.set(part.value, child);
      }
      addToAccumulator(child, row);
      cursor = child;
    }
  }
  const build = (
    acc: PivotAccumulator & { value: string; label: string; pathKey?: string },
    depth: number,
    pathKey: string,
  ): BiPivotTreeNode => {
    const dimension = pivotDimensions(hierarchy)[depth] ?? "month";
    const children: BiPivotTreeNode[] = Array.from(acc.children.values())
      .sort((a, b) => {
        const aTotal = a.income + a.expense;
        const bTotal = b.income + b.expense;
        if (bTotal !== aTotal) return bTotal > aTotal ? 1 : -1;
        return a.label.localeCompare(b.label);
      })
      .map((child) => build(child, depth + 1, `${pathKey}/${child.value}`));
    return {
      key: pathKey,
      path: pathKey.split("/").filter(Boolean).slice(1),
      dimension,
      value: acc.value,
      label: acc.label,
      depth,
      income: biUnitsToNumber(acc.income),
      expense: biUnitsToNumber(acc.expense),
      result: biUnitsToNumber(acc.income - acc.expense),
      count: acc.count,
      children,
    };
  };
  const rootKey = "root";
  return {
    key: rootKey,
    path: [],
    dimension: pivotDimensions(hierarchy)[0]!,
    value: "total",
    label: "Total",
    depth: 0,
    income: biUnitsToNumber(root.income),
    expense: biUnitsToNumber(root.expense),
    result: biUnitsToNumber(root.income - root.expense),
    count: root.count,
    children: Array.from(root.children.values())
      .sort((a, b) => {
        const aTotal = a.income + a.expense;
        const bTotal = b.income + b.expense;
        if (bTotal !== aTotal) return bTotal > aTotal ? 1 : -1;
        return a.label.localeCompare(b.label);
      })
      .map((child) => build(child, 1, `${rootKey}/${child.value}`)),
  };
}

export type BiPivotFlatRow = {
  key: string;
  path: string[];
  depth: number;
  dimension: BiPivotDimension;
  label: string;
  value: string;
  income: number;
  expense: number;
  result: number;
  count: number;
  hasChildren: boolean;
};

/** Expande a árvore conforme o conjunto de chaves abertas (para a tabela). */
export function flattenBiPivotTree(
  root: BiPivotTreeNode,
  expandedKeys: ReadonlySet<string>,
): BiPivotFlatRow[] {
  const rows: BiPivotFlatRow[] = [];
  const visit = (node: BiPivotTreeNode) => {
    if (node.depth > 0) {
      rows.push({
        key: node.key,
        path: node.path,
        depth: node.depth,
        dimension: node.dimension,
        label: node.label,
        value: node.value,
        income: node.income,
        expense: node.expense,
        result: node.result,
        count: node.count,
        hasChildren: node.children.length > 0,
      });
    }
    if (node.depth === 0 || expandedKeys.has(node.key)) {
      for (const child of node.children) visit(child);
    }
  };
  visit(root);
  return rows;
}

/** Filtra linhas correspondentes ao caminho de um nó da matriz (drill-through). */
export function rowsForPivotPath(
  rows: readonly BiRow[],
  hierarchy: BiPivotHierarchy,
  pathKeys: readonly string[],
): BiRow[] {
  if (pathKeys.length === 0) return [...rows];
  return rows.filter((row) => {
    const parts = rowPivotParts(row, hierarchy).slice(0, pathKeys.length);
    return parts.every((part, index) => part.value === pathKeys[index]);
  });
}

/* -------------------------------------------------------------------------- */
/* Árvore de decomposição                                                      */
/* -------------------------------------------------------------------------- */

export const BI_DECOMPOSITION_DIMENSIONS = [
  "scope",
  "category",
  "account",
  "nature",
  "reimbursable",
] as const;
export type BiDecompositionDimension = (typeof BI_DECOMPOSITION_DIMENSIONS)[number];

export type BiDecompositionStep = { dimension: BiDecompositionDimension; value: string };

export type BiDecompositionNode = {
  dimension: BiDecompositionDimension;
  value: string;
  label: string;
  total: number;
  sharePercent: number;
  count: number;
};

function decompositionValue(row: BiRow, dimension: BiDecompositionDimension): { value: string; label: string } {
  switch (dimension) {
    case "scope":
      return { value: row.scope, label: row.scope };
    case "category":
      return { value: row.categoryId, label: row.categoryLabel || "Outros" };
    case "account":
      return { value: row.accountId, label: row.accountAlias || "" };
    case "nature":
      return { value: row.nature, label: row.nature };
    case "reimbursable":
      return { value: row.reimbursable ? "true" : "false", label: row.reimbursable ? "true" : "false" };
    default:
      return { value: "", label: "" };
  }
}

function rowMatchesDecompositionPath(
  row: BiRow,
  rootType: "INCOME" | "EXPENSE",
  path: readonly BiDecompositionStep[],
): boolean {
  if (row.type !== rootType) return false;
  for (const step of path) {
    if (decompositionValue(row, step.dimension).value !== step.value) return false;
  }
  return true;
}

export function decomposeBiRows(
  rows: readonly BiRow[],
  rootType: "INCOME" | "EXPENSE",
  path: readonly BiDecompositionStep[],
  dimension: BiDecompositionDimension,
): { total: number; count: number; nodes: BiDecompositionNode[] } {
  const matching = rows.filter((row) => rowMatchesDecompositionPath(row, rootType, path));
  let total = ZERO;
  const groups = new Map<string, { value: bigint; count: number; label: string }>();
  for (const row of matching) {
    total += BigInt(row.value);
    const part = decompositionValue(row, dimension);
    const existing = groups.get(part.value);
    if (existing) {
      existing.value += BigInt(row.value);
      existing.count += 1;
    } else {
      groups.set(part.value, { value: BigInt(row.value), count: 1, label: part.label });
    }
  }
  const nodes: Array<BiDecompositionNode & { sortValue: bigint }> = Array.from(groups.entries()).map(
    ([value, item]) => ({
      dimension,
      value,
      label: item.label,
      total: biUnitsToNumber(item.value),
      sharePercent: sharePercent(item.value, total),
      count: item.count,
      sortValue: item.value,
    }),
  );
  nodes.sort((a, b) => (b.sortValue > a.sortValue ? 1 : b.sortValue < a.sortValue ? -1 : a.value.localeCompare(b.value)));
  return {
    total: biUnitsToNumber(total),
    count: matching.length,
    nodes: nodes.map(({ sortValue: _sortValue, ...rest }) => rest),
  };
}

/** Rótulos para as dimensões fixas (a UI traduz via i18n). */
export function decompositionDimensionLabelKey(dimension: BiDecompositionDimension): string {
  return `bi.dimension.${dimension}`;
}
