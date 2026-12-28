"use client";

import * as React from "react";
import { GitBranch, RotateCcw } from "lucide-react";
import { Button } from "@/components/ui/button";
import { useI18n } from "@/lib/i18n/provider";
import type { MessageKey } from "@/lib/i18n";
import {
  BI_DECOMPOSITION_DIMENSIONS,
  decomposeBiRows,
  type BiDecompositionDimension,
  type BiDecompositionNode,
  type BiDecompositionStep,
} from "@/lib/bi/engine";
import { cn } from "@/lib/utils";
import { useBiFilters } from "../bi-filter-provider";
import { BiDataTable, useBiFormat } from "../bi-primitives";
import { BiWidgetFrame } from "../bi-widget-frame";

type RootType = "EXPENSE" | "INCOME";

function nodeDisplayLabel(node: BiDecompositionNode, t: (key: MessageKey) => string): string {
  if (node.dimension === "scope") {
    return node.value === "PROFESSIONAL" ? t("bi.scope.PROFESSIONAL") : t("bi.scope.PERSONAL");
  }
  if (node.dimension === "nature") {
    return t(`bi.nature.${node.value}` as MessageKey);
  }
  if (node.dimension === "reimbursable") {
    return node.value === "true" ? t("bi.value.true") : t("bi.value.false");
  }
  if (node.dimension === "account" && !node.label) return t("bi.noAccount");
  if (node.dimension === "category" && !node.label) return t("bi.noCategory");
  return node.label || "—";
}

export function BiDecompositionTreeWidget() {
  const { t } = useI18n();
  const { model } = useBiFilters();
  const { privacy, money, share } = useBiFormat();
  const [rootType, setRootType] = React.useState<RootType>("EXPENSE");
  const [path, setPath] = React.useState<BiDecompositionStep[]>([]);
  const [activeDimension, setActiveDimension] = React.useState<BiDecompositionDimension>("category");

  const usedDimensions = React.useMemo(() => new Set(path.map((step) => step.dimension)), [path]);
  const availableDimensions = BI_DECOMPOSITION_DIMENSIONS.filter((dimension) => !usedDimensions.has(dimension));

  const reset = () => {
    setPath([]);
    setActiveDimension("category");
  };

  const changeRoot = (next: RootType) => {
    setRootType(next);
    reset();
  };

  const levels = React.useMemo(() => {
    const result: Array<{
      parentPath: BiDecompositionStep[];
      dimension: BiDecompositionDimension;
      total: number;
      count: number;
      nodes: BiDecompositionNode[];
      selectedValue: string | null;
      isActive: boolean;
    }> = [];
    for (let index = 0; index <= path.length; index += 1) {
      const parentPath = path.slice(0, index);
      const dimension = index < path.length ? path[index]!.dimension : activeDimension;
      const breakdown = decomposeBiRows(model.rows, rootType, parentPath, dimension);
      result.push({
        parentPath,
        dimension,
        total: breakdown.total,
        count: breakdown.count,
        nodes: breakdown.nodes,
        selectedValue: index < path.length ? path[index]!.value : null,
        isActive: index === path.length,
      });
    }
    return result;
  }, [activeDimension, model.rows, path, rootType]);

  const handleSelectNode = (levelIndex: number, node: BiDecompositionNode, dimension: BiDecompositionDimension) => {
    const nextPath = [...path.slice(0, levelIndex), { dimension, value: node.value }];
    setPath(nextPath);
    const used = new Set(nextPath.map((step) => step.dimension));
    const nextDimension = BI_DECOMPOSITION_DIMENSIONS.find((candidate) => !used.has(candidate));
    if (nextDimension) setActiveDimension(nextDimension);
  };

  const rootTotal = React.useMemo(
    () => decomposeBiRows(model.rows, rootType, [], "scope").total,
    [model.rows, rootType],
  );

  const exportRows = React.useCallback((): unknown[][] => {
    const columns = [
      t("bi.decomposition.chooseDimension"),
      t("bi.drillThrough.description"),
      t("bi.decomposition.total"),
      "Share",
      t("bi.pivot.col.count"),
    ];
    const rows: unknown[][] = [columns];
    for (const level of levels) {
      for (const node of level.nodes) {
        rows.push([
          t(`bi.dimension.${level.dimension}` as MessageKey),
          nodeDisplayLabel(node, t),
          money(node.total),
          share(node.sharePercent, 1),
          node.count,
        ]);
      }
    }
    return rows;
  }, [levels, money, share, t]);

  const table = (
    <BiDataTable
      columns={[
        t("bi.decomposition.chooseDimension"),
        t("bi.drillThrough.description"),
        t("bi.decomposition.total"),
        "Share",
        t("bi.pivot.col.count"),
      ]}
      rows={levels.flatMap((level) =>
        level.nodes.map((node) => [
          t(`bi.dimension.${level.dimension}` as MessageKey),
          nodeDisplayLabel(node, t),
          money(node.total),
          share(node.sharePercent, 1),
          privacy.stealth ? privacy.maskedNumber : node.count,
        ]),
      )}
      emptyLabel={t("bi.decomposition.empty")}
      testId="bi-decomposition-table"
    />
  );

  return (
    <BiWidgetFrame
      id="decomposition"
      exportId="biDecomposition"
      title={t("bi.decomposition.title")}
      subtitle={t("bi.decomposition.subtitle")}
      exportRows={exportRows}
      table={table}
      bodyClassName="flex flex-col gap-2 overflow-hidden"
    >
      <div className="flex flex-wrap items-center justify-between gap-1.5 print-hide">
        <div className="flex items-center gap-1" role="group" aria-label={t("bi.decomposition.title")}>
          <Button
            type="button"
            size="sm"
            className="h-7 px-2 text-[10px]"
            variant={rootType === "EXPENSE" ? "default" : "outline"}
            onClick={() => changeRoot("EXPENSE")}
            aria-pressed={rootType === "EXPENSE"}
            data-testid="bi-decomposition-root-expense"
          >
            {t("bi.decomposition.expenses")}
          </Button>
          <Button
            type="button"
            size="sm"
            className="h-7 px-2 text-[10px]"
            variant={rootType === "INCOME" ? "default" : "outline"}
            onClick={() => changeRoot("INCOME")}
            aria-pressed={rootType === "INCOME"}
            data-testid="bi-decomposition-root-income"
          >
            {t("bi.decomposition.income")}
          </Button>
        </div>
        <Button
          type="button"
          size="sm"
          variant="ghost"
          className="h-7 gap-1 px-2 text-[10px]"
          onClick={reset}
          disabled={path.length === 0}
          data-testid="bi-decomposition-reset"
        >
          <RotateCcw className="size-3" aria-hidden="true" />
          {t("bi.decomposition.reset")}
        </Button>
      </div>

      <div className="scroll-thin flex min-h-0 flex-1 gap-2 overflow-x-auto pb-1" data-testid="bi-decomposition">
        <div className="flex w-[132px] shrink-0 flex-col justify-center rounded-xl border bg-muted/30 p-2">
          <p className="text-[9px] uppercase tracking-wider text-muted-foreground">
            {rootType === "EXPENSE" ? t("bi.decomposition.expenses") : t("bi.decomposition.income")}
          </p>
          <p className={cn("mt-1 text-sm font-semibold tabular-nums", rootType === "EXPENSE" ? "money-out" : "money-in")}>
            {money(rootTotal)}
          </p>
          <p className="mt-0.5 text-[9px] text-muted-foreground">
            {t("bi.decomposition.total")} · {t("bi.drillThrough.count", { count: levels[0]?.count ?? 0 })}
          </p>
        </div>

        {levels.map((level, levelIndex) => (
          <div
            key={`${levelIndex}:${level.parentPath.map((step) => step.value).join("|")}:${level.dimension}`}
            className={cn(
              "flex w-[176px] shrink-0 flex-col rounded-xl border p-2",
              level.isActive ? "border-primary/40 bg-primary/[0.03]" : "bg-background/50",
            )}
          >
            <div className="mb-1.5 flex items-center justify-between gap-1">
              <span className="inline-flex items-center gap-1 text-[9px] font-semibold uppercase tracking-wider text-muted-foreground">
                <GitBranch className="size-3" aria-hidden="true" />
                {t(`bi.dimension.${level.dimension}` as MessageKey)}
              </span>
              {level.isActive && availableDimensions.length > 0 ? (
                <select
                  aria-label={t("bi.decomposition.chooseDimension")}
                  value={activeDimension}
                  onChange={(event) => setActiveDimension(event.target.value as BiDecompositionDimension)}
                  className="max-w-[96px] rounded border bg-background px-1 py-0.5 text-[9px]"
                  data-testid="bi-decomposition-dimension"
                >
                  {availableDimensions.map((dimension) => (
                    <option key={dimension} value={dimension}>
                      {t(`bi.dimension.${dimension}` as MessageKey)}
                    </option>
                  ))}
                </select>
              ) : null}
            </div>

            {level.nodes.length === 0 ? (
              <p className="mt-2 text-[10px] text-muted-foreground">{t("bi.decomposition.empty")}</p>
            ) : (
              <div className="scroll-thin flex min-h-0 flex-1 flex-col gap-1 overflow-y-auto pr-0.5">
                {level.nodes.slice(0, 12).map((node, nodeIndex) => {
                  const label = nodeDisplayLabel(node, t);
                  const selected = level.selectedValue === node.value;
                  const isLeaf = level.nodes.length <= 1 && levelIndex === path.length;
                  return (
                    <button
                      key={`${node.dimension}:${node.value}`}
                      type="button"
                      onClick={() => {
                        if (isLeaf) return;
                        handleSelectNode(levelIndex, node, level.dimension);
                      }}
                      disabled={isLeaf}
                      className={cn(
                        "group relative w-full overflow-hidden rounded-lg border px-2 py-1.5 text-left transition-colors hover:border-primary/40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:cursor-default",
                        selected ? "border-primary/60 bg-primary/10" : "bg-card/70",
                      )}
                      data-testid={`bi-decomposition-node-${levelIndex}-${nodeIndex}`}
                      aria-label={t("bi.decomposition.explore", { name: label })}
                    >
                      <span
                        aria-hidden="true"
                        className="pointer-events-none absolute inset-y-0 left-0 bg-primary/10"
                        style={{ width: `${Math.max(2, Math.min(100, node.sharePercent))}%` }}
                      />
                      <span className="relative flex items-center justify-between gap-1">
                        <span className="truncate text-[10px] font-medium">{label}</span>
                        <span className="shrink-0 text-[10px] font-semibold tabular-nums">{money(node.total)}</span>
                      </span>
                      <span className="relative mt-0.5 flex items-center justify-between text-[9px] text-muted-foreground">
                        <span className="tabular-nums">{share(node.sharePercent, 1)}</span>
                        <span className="tabular-nums">{privacy.stealth ? privacy.maskedNumber : node.count}</span>
                      </span>
                    </button>
                  );
                })}
              </div>
            )}
          </div>
        ))}
      </div>
    </BiWidgetFrame>
  );
}
