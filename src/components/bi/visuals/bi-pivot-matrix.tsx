"use client";

import * as React from "react";
import { createPortal } from "react-dom";
import Link from "next/link";
import {
  ArrowDown,
  ArrowUp,
  ChevronDown,
  ChevronRight,
  ChevronsUpDown,
  ExternalLink,
  X,
} from "lucide-react";
import {
  createColumnHelper,
  createSortedRowModel,
  flexRender,
  rowSortingFeature,
  sortFn_alphanumeric,
  sortFn_basic,
  tableFeatures,
  useTable,
  type SortingState,
} from "@tanstack/react-table";
import { Button } from "@/components/ui/button";
import { useI18n } from "@/lib/i18n/provider";
import type { MessageKey } from "@/lib/i18n";
import {
  BI_PIVOT_HIERARCHIES,
  buildBiPivotTree,
  flattenBiPivotTree,
  rowsForPivotPath,
  type BiPivotFlatRow,
  type BiPivotHierarchy,
  type BiPivotTreeNode,
} from "@/lib/bi/engine";
import type { BiRow } from "@/lib/bi/dataset";
import { cn } from "@/lib/utils";
import { useBiFilters } from "../bi-filter-provider";
import { BiDataTable, useBiFormat } from "../bi-primitives";
import { BiWidgetFrame } from "../bi-widget-frame";

const pivotFeatures = tableFeatures({
  rowSortingFeature,
  sortedRowModel: createSortedRowModel(),
  sortFns: {
    basic: sortFn_basic,
    alphanumeric: sortFn_alphanumeric,
  },
});

const pivotColumnHelper = createColumnHelper<typeof pivotFeatures, BiPivotFlatRow>();

type DrillMetric = "income" | "expenses" | "result" | "count";
type DrillState = { row: BiPivotFlatRow; metric: DrillMetric } | null;

function collectAllKeys(node: BiPivotTreeNode, out: Set<string>) {
  for (const child of node.children) {
    out.add(child.key);
    collectAllKeys(child, out);
  }
}

function dimensionLabel(dimension: BiPivotFlatRow["dimension"], value: string, t: (key: MessageKey) => string, datasetLabel: string): string {
  if (dimension === "scope") {
    return value === "PROFESSIONAL" ? t("bi.scope.PROFESSIONAL") : t("bi.scope.PERSONAL");
  }
  if (dimension === "account" && !datasetLabel) return t("bi.noAccount");
  if (dimension === "category" && !datasetLabel) return t("bi.noCategory");
  return datasetLabel || "—";
}

export function BiPivotMatrixWidget() {
  const { t } = useI18n();
  const { model } = useBiFilters();
  const { privacy, money } = useBiFormat();
  const [hierarchy, setHierarchy] = React.useState<BiPivotHierarchy>("scope-category-account");
  const [expanded, setExpanded] = React.useState<Set<string>>(new Set());
  const [sorting, setSorting] = React.useState<SortingState>([]);
  const [drill, setDrill] = React.useState<DrillState>(null);
  const drawerCloseRef = React.useRef<HTMLButtonElement>(null);

  const tree = React.useMemo(() => buildBiPivotTree(model.rows, hierarchy), [model.rows, hierarchy]);
  const flatRows = React.useMemo(() => flattenBiPivotTree(tree, expanded), [tree, expanded]);

  React.useEffect(() => {
    setExpanded(new Set());
    setSorting([{ id: "expenses", desc: true }]);
  }, [hierarchy]);

  React.useEffect(() => {
    if (!drill) return;
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    drawerCloseRef.current?.focus();
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") setDrill(null);
    };
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("keydown", onKey);
      document.body.style.overflow = previousOverflow;
    };
  }, [drill]);

  const maxValue = React.useMemo(
    () =>
      Math.max(
        1,
        ...flatRows.map((row) => Math.max(Math.abs(row.income), Math.abs(row.expense), Math.abs(row.result))),
      ),
    [flatRows],
  );

  const toggleExpanded = React.useCallback((key: string) => {
    setExpanded((previous) => {
      const next = new Set(previous);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
  }, []);

  const columns = React.useMemo(
    () =>
      pivotColumnHelper.columns([
      pivotColumnHelper.accessor("label", {
        id: "item",
        header: t("bi.pivot.col.item"),
        sortFn: "alphanumeric",
        enableSorting: true,
        cell: (context) => {
          const row = context.row.original;
          const label = dimensionLabel(row.dimension, row.value, t, row.label);
          return (
            <div
              className="flex items-center gap-1"
              style={{ paddingLeft: `${Math.max(0, row.depth - 1) * 14}px` }}
            >
              {row.hasChildren ? (
                <button
                  type="button"
                  onClick={(event) => {
                    event.stopPropagation();
                    toggleExpanded(row.key);
                  }}
                  className="inline-flex size-5 shrink-0 items-center justify-center rounded text-muted-foreground hover:bg-accent hover:text-foreground"
                  aria-label={t(expanded.has(row.key) ? "bi.pivot.collapse" : "bi.pivot.expand", { name: label })}
                  aria-expanded={expanded.has(row.key)}
                  data-testid={`bi-pivot-toggle-${row.path.join("__")}`}
                >
                  {expanded.has(row.key) ? (
                    <ChevronDown className="size-3.5" aria-hidden="true" />
                  ) : (
                    <ChevronRight className="size-3.5" aria-hidden="true" />
                  )}
                </button>
              ) : (
                <span className="inline-block size-5 shrink-0" aria-hidden="true" />
              )}
              <span className="truncate text-[11px] font-medium">{label}</span>
            </div>
          );
        },
      }),
      pivotColumnHelper.accessor("income", {
        id: "income",
        header: t("bi.pivot.col.income"),
        sortFn: "basic",
        cell: (context) => {
          const row = context.row.original;
          return (
            <button
              type="button"
              onClick={() => setDrill({ row, metric: "income" })}
              className="group relative flex h-7 w-full min-w-[78px] items-center justify-end overflow-hidden rounded px-1.5 text-right text-[11px] tabular-nums hover:bg-accent/60"
              aria-label={`${t("bi.pivot.drillThrough", { name: `${context.getValue()}` })}`}
              data-testid={`bi-pivot-cell-income-${row.path.join("__")}`}
            >
              <span
                aria-hidden="true"
                className="pointer-events-none absolute inset-y-0 right-0 rounded bg-emerald-500/10"
                style={{ width: `${(Math.abs(row.income) / maxValue) * 100}%` }}
              />
              <span className="money-in relative">{money(row.income)}</span>
            </button>
          );
        },
      }),
      pivotColumnHelper.accessor("expense", {
        id: "expenses",
        header: t("bi.pivot.col.expenses"),
        sortFn: "basic",
        cell: (context) => {
          const row = context.row.original;
          return (
            <button
              type="button"
              onClick={() => setDrill({ row, metric: "expenses" })}
              className="group relative flex h-7 w-full min-w-[78px] items-center justify-end overflow-hidden rounded px-1.5 text-right text-[11px] tabular-nums hover:bg-accent/60"
              aria-label={`${t("bi.pivot.drillThrough", { name: `${context.getValue()}` })}`}
              data-testid={`bi-pivot-cell-expenses-${row.path.join("__")}`}
            >
              <span
                aria-hidden="true"
                className="pointer-events-none absolute inset-y-0 right-0 rounded bg-rose-500/10"
                style={{ width: `${(Math.abs(row.expense) / maxValue) * 100}%` }}
              />
              <span className="money-out relative">{money(row.expense)}</span>
            </button>
          );
        },
      }),
      pivotColumnHelper.accessor("result", {
        id: "result",
        header: t("bi.pivot.col.result"),
        sortFn: "basic",
        cell: (context) => {
          const row = context.row.original;
          return (
            <button
              type="button"
              onClick={() => setDrill({ row, metric: "result" })}
              className={cn(
                "flex h-7 w-full min-w-[78px] items-center justify-end rounded px-1.5 text-right text-[11px] font-semibold tabular-nums hover:bg-accent/60",
                row.result > 0 ? "money-in" : row.result < 0 ? "money-out" : "money-neutral",
              )}
              aria-label={t("bi.pivot.drillThrough", { name: `${context.getValue()}` })}
              data-testid={`bi-pivot-cell-result-${row.path.join("__")}`}
            >
              {money(row.result)}
            </button>
          );
        },
      }),
      pivotColumnHelper.accessor("count", {
        id: "count",
        header: t("bi.pivot.col.count"),
        sortFn: "basic",
        cell: (context) => {
          const row = context.row.original;
          return (
            <button
              type="button"
              onClick={() => setDrill({ row, metric: "count" })}
              className="flex h-7 w-full min-w-[48px] items-center justify-end rounded px-1.5 text-right text-[11px] tabular-nums text-muted-foreground hover:bg-accent/60"
              aria-label={t("bi.pivot.drillThrough", { name: `${context.getValue()}` })}
              data-testid={`bi-pivot-cell-count-${row.path.join("__")}`}
            >
              {privacy.stealth ? privacy.maskedNumber : row.count}
            </button>
          );
        },
      }),
      ]),
    [expanded, maxValue, money, privacy.maskedNumber, privacy.stealth, t, toggleExpanded],
  );

  const table = useTable({
    features: pivotFeatures,
    columns,
    data: flatRows,
    state: { sorting },
    onSortingChange: setSorting,
  });

  const sortedRows = table.getSortedRowModel().rows;

  const drillRows = React.useMemo(() => {
    if (!drill) return [] as BiRow[];
    const matched = rowsForPivotPath(model.rows, hierarchy, drill.row.path);
    if (drill.metric === "income") return matched.filter((row) => row.type === "INCOME");
    if (drill.metric === "expenses") return matched.filter((row) => row.type === "EXPENSE");
    if (drill.metric === "result") return matched.filter((row) => row.type === "INCOME" || row.type === "EXPENSE");
    return matched;
  }, [drill, hierarchy, model.rows]);

  const allKeys = React.useMemo(() => {
    const set = new Set<string>();
    collectAllKeys(tree, set);
    return set;
  }, [tree]);

  const exportRows = React.useCallback((): unknown[][] => {
    const header = [
      t("bi.pivot.col.item"),
      t("bi.pivot.col.income"),
      t("bi.pivot.col.expenses"),
      t("bi.pivot.col.result"),
      t("bi.pivot.col.count"),
    ];
    const allRows = flattenBiPivotTree(tree, allKeys);
    return [
      header,
      ...allRows.map((row) => [
        `${"—".repeat(Math.max(0, row.depth - 1))}${dimensionLabel(row.dimension, row.value, t, row.label)}`,
        money(row.income),
        money(row.expense),
        money(row.result),
        row.count,
      ]),
      [t("bi.pivot.total"), money(tree.income), money(tree.expense), money(tree.result), tree.count],
    ];
  }, [allKeys, money, t, tree]);

  const accessibleTable = (
    <BiDataTable
      columns={[t("bi.pivot.col.item"), t("bi.pivot.col.income"), t("bi.pivot.col.expenses"), t("bi.pivot.col.result"), t("bi.pivot.col.count")]}
      rows={flatRows.map((row) => [
        `${"—".repeat(Math.max(0, row.depth - 1))}${dimensionLabel(row.dimension, row.value, t, row.label)}`,
        money(row.income),
        money(row.expense),
        money(row.result),
        privacy.stealth ? privacy.maskedNumber : row.count,
      ])}
      testId="bi-pivot-table"
      emptyLabel={t("bi.pivot.empty")}
    />
  );

  return (
    <BiWidgetFrame
      id="pivot"
      exportId="biPivot"
      title={t("bi.pivot.title")}
      subtitle={t("bi.pivot.subtitle")}
      table={accessibleTable}
      exportRows={exportRows}
      bodyClassName="flex flex-col gap-2 overflow-hidden"
    >
      <div className="flex flex-wrap items-center justify-between gap-2 print-hide">
        <div className="flex flex-wrap items-center gap-1" role="group" aria-label={t("bi.pivot.title")}>
          {BI_PIVOT_HIERARCHIES.map((option) => (
            <Button
              key={option}
              type="button"
              size="sm"
              variant={hierarchy === option ? "default" : "outline"}
              className="h-7 px-2 text-[10px]"
              onClick={() => setHierarchy(option)}
              aria-pressed={hierarchy === option}
              data-testid={`bi-pivot-hierarchy-${option}`}
            >
              {t(option === "scope-category-account" ? "bi.pivot.hierarchy.scopeCategoryAccount" : "bi.pivot.hierarchy.yearQuarterMonth")}
            </Button>
          ))}
        </div>
        <span className="text-[9px] text-muted-foreground">{t("bi.pivot.sortHint")}</span>
      </div>

      <div className="scroll-thin min-h-0 flex-1 overflow-auto rounded-lg border bg-background/60">
        <table className="w-full min-w-[520px] border-collapse text-left text-[11px]" data-testid="bi-pivot-table-interactive">
          <thead className="sticky top-0 z-20 bg-muted/95 backdrop-blur">
            {table.getHeaderGroups().map((group) => (
              <tr key={group.id}>
                {group.headers.map((header, index) => {
                  const sorted = header.column.getIsSorted();
                  return (
                    <th
                      key={header.id}
                      scope="col"
                      className={cn(
                        "border-b px-2 py-1.5 text-[10px] font-semibold",
                        index === 0 &&
                          "sticky left-0 z-30 min-w-[150px] max-w-[210px] bg-muted/95 shadow-[1px_0_0_hsl(var(--border))]",
                        index > 0 && "text-right",
                      )}
                    >
                      <button
                        type="button"
                        onClick={(event) =>
                          header.column.toggleSorting(
                            undefined,
                            event.shiftKey || event.ctrlKey || event.metaKey,
                          )
                        }
                        className={cn(
                          "inline-flex items-center gap-1 rounded px-0.5 hover:text-foreground",
                          index > 0 && "justify-end",
                        )}
                        data-testid={`bi-pivot-sort-${header.column.id}`}
                      >
                        {flexRender(header.column.columnDef.header, header.getContext())}
                        {sorted === "asc" ? (
                          <ArrowUp className="size-3" aria-hidden="true" />
                        ) : sorted === "desc" ? (
                          <ArrowDown className="size-3" aria-hidden="true" />
                        ) : (
                          <ChevronsUpDown className="size-3 opacity-40" aria-hidden="true" />
                        )}
                      </button>
                    </th>
                  );
                })}
              </tr>
            ))}
          </thead>
          <tbody>
            {sortedRows.length === 0 ? (
              <tr>
                <td colSpan={5} className="px-3 py-6 text-center text-muted-foreground">
                  {t("bi.pivot.empty")}
                </td>
              </tr>
            ) : (
              sortedRows.map((row) => {
                const original = row.original;
                return (
                  <tr
                    key={row.id}
                    className="border-b last:border-0 hover:bg-muted/30"
                    data-testid={`bi-pivot-row-${original.path.join("__")}`}
                  >
                    {row.getAllCells().map((cell, index) => (
                      <td
                        key={cell.id}
                        className={cn(
                          "px-1.5 py-1",
                          index === 0 &&
                            "sticky left-0 z-10 bg-card/95 shadow-[1px_0_0_hsl(var(--border))]",
                          index > 0 && "text-right",
                        )}
                      >
                        {flexRender(cell.column.columnDef.cell, cell.getContext())}
                      </td>
                    ))}
                  </tr>
                );
              })
            )}
          </tbody>
          <tfoot className="sticky bottom-0 bg-muted/95 backdrop-blur">
            <tr data-testid="bi-pivot-total">
              <td className="sticky left-0 bg-muted/95 px-2 py-1.5 text-[10px] font-semibold">{t("bi.pivot.total")}</td>
              <td className="px-2 py-1.5 text-right text-[11px] font-semibold tabular-nums money-in">{money(tree.income)}</td>
              <td className="px-2 py-1.5 text-right text-[11px] font-semibold tabular-nums money-out">{money(tree.expense)}</td>
              <td className={cn("px-2 py-1.5 text-right text-[11px] font-semibold tabular-nums", tree.result >= 0 ? "money-in" : "money-out")}>{money(tree.result)}</td>
              <td className="px-2 py-1.5 text-right text-[11px] tabular-nums text-muted-foreground">{privacy.stealth ? privacy.maskedNumber : tree.count}</td>
            </tr>
          </tfoot>
        </table>
      </div>

      {drill && typeof document !== "undefined"
        ? createPortal(
            <div
              role="dialog"
              aria-modal="true"
              aria-label={t("bi.drillThrough.title")}
              className="fixed inset-0 z-[85] flex justify-end bg-slate-950/45 backdrop-blur-sm"
            >
              <div
                data-testid="bi-drillthrough-drawer"
                className="flex h-full w-full max-w-xl flex-col border-l border-border bg-card shadow-2xl"
              >
                <div className="flex items-start justify-between gap-2 border-b px-4 py-3">
                  <div className="min-w-0">
                    <p className="text-sm font-semibold">{t("bi.drillThrough.title")}</p>
                    <p className="truncate text-[11px] text-muted-foreground">{t("bi.drillThrough.subtitle")}</p>
                    <p className="mt-1 text-[10px] text-muted-foreground">
                      {dimensionLabel(drill.row.dimension, drill.row.value, t, drill.row.label)} ·{" "}
                      {t(`bi.pivot.col.${drill.metric === "count" ? "count" : drill.metric}` as MessageKey)}
                    </p>
                  </div>
                  <Button ref={drawerCloseRef} type="button" variant="ghost" size="icon" onClick={() => setDrill(null)} aria-label={t("bi.drillThrough.close")} data-testid="bi-drillthrough-close">
                    <X className="size-4" aria-hidden="true" />
                  </Button>
                </div>
                <div className="min-h-0 flex-1 overflow-auto p-3">
                  <p className="mb-2 text-[10px] text-muted-foreground">{t("bi.drillThrough.neutralNote")}</p>
                  <BiDataTable
                    columns={[
                      t("bi.drillThrough.date"),
                      t("bi.drillThrough.description"),
                      t("bi.drillThrough.category"),
                      t("bi.drillThrough.account"),
                      t("bi.drillThrough.amount"),
                    ]}
                    rows={drillRows
                      .slice()
                      .sort((a, b) => b.date.localeCompare(a.date))
                      .map((row) => [
                        privacy.stealth ? privacy.maskedNumber : row.date,
                        row.manualAmountOverride ? `${row.label} (${t("bi.drillThrough.manualBadge")})` : row.label,
                        row.categoryLabel || t("bi.noCategory"),
                        row.accountAlias || t("bi.noAccount"),
                        money(row.value),
                      ])}
                    caption={t("bi.drillThrough.count", { count: drillRows.length })}
                    emptyLabel={t("bi.drillThrough.empty")}
                    testId="bi-drillthrough-table"
                  />
                </div>
                <div className="flex items-center justify-between gap-2 border-t px-4 py-2.5">
                  <span className="text-[10px] text-muted-foreground">
                    {t("bi.pivot.selectedMetric", {
                      metric: t(`bi.pivot.col.${drill.metric === "count" ? "count" : drill.metric}` as MessageKey),
                    })}
                  </span>
                  <Button asChild size="sm" variant="outline" className="h-7 text-[11px]">
                    <Link href="/transacoes" data-testid="bi-drillthrough-open-transactions">
                      <ExternalLink className="size-3.5" aria-hidden="true" />
                      {t("bi.drillThrough.openTransactions")}
                    </Link>
                  </Button>
                </div>
              </div>
            </div>,
            document.body,
          )
        : null}
    </BiWidgetFrame>
  );
}
