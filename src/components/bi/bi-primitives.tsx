"use client";

import * as React from "react";
import { AmountValue } from "@/components/ui/amount-value";
import { usePrivacy } from "@/components/privacy/privacy-provider";
import { amountTonePrefix, resolveAmountTone } from "@/lib/finance/amount-tone";
import { cn } from "@/lib/utils";
import type { TransactionType } from "@/lib/types";

/**
 * Valor monetário/índice do BI: usa `<AmountValue />` no modo nominal e
 * `formatIndex` (pts) no Modo Índice — nunca exibe R$ quando o modo índice
 * está ativo e mascara tudo no Modo Discreto.
 */
export function BiMoney({
  value,
  transactionType,
  mode,
  showSign = false,
  className,
  testId,
  as = "span",
}: {
  value: number;
  transactionType?: TransactionType | string | null;
  mode?: "signed" | "cashflow" | "debt" | "informative";
  showSign?: boolean;
  className?: string;
  testId?: string;
  as?: "span" | "div" | "p";
}) {
  const privacy = usePrivacy();
  if (!privacy.indexMode) {
    return (
      <AmountValue
        value={value}
        transactionType={transactionType}
        mode={mode}
        showSign={showSign}
        className={className}
        testId={testId}
        as={as}
      />
    );
  }
  const tone = resolveAmountTone({ value, transactionType, mode });
  const masked = privacy.stealth;
  const formatted = masked ? privacy.maskedValue : privacy.formatIndex(Math.abs(value), 2);
  const prefix = showSign ? amountTonePrefix(tone) : "";
  const Tag = as;
  return (
    <Tag
      data-amount-tone={tone}
      data-masked={masked ? "true" : undefined}
      data-testid={testId}
      aria-label={masked ? privacy.maskedLabel : `${prefix}${formatted}`}
      title={masked ? privacy.maskedLabel : undefined}
      className={cn(
        `money-${tone}`,
        "inline-flex items-center gap-1 whitespace-nowrap font-semibold tabular-nums",
        className,
      )}
    >
      {prefix ? <span aria-hidden="true">{prefix}</span> : null}
      <span>{formatted}</span>
    </Tag>
  );
}

/** Texto formatado para eixos/tabelas/CSV respeitando Modo Índice/Discreto. */
export function useBiFormat() {
  const privacy = usePrivacy();
  const money = React.useCallback(
    (value: number, digits = 2) => {
      if (privacy.stealth) return privacy.maskedNumber;
      if (privacy.indexMode) return privacy.formatIndex(value, digits);
      return privacy.formatMoney(value);
    },
    [privacy],
  );
  const compact = React.useCallback(
    (value: number) => {
      if (privacy.stealth) return privacy.maskedNumber;
      if (privacy.indexMode) return privacy.formatIndex(value, 0);
      return privacy.formatCompactMoney(value);
    },
    [privacy],
  );
  const share = React.useCallback(
    (value: number, digits = 1) => {
      if (privacy.stealth) return privacy.maskedNumber;
      return privacy.formatShare(value, digits);
    },
    [privacy],
  );
  const percent = React.useCallback(
    (value: number | null, digits = 1) => {
      if (value === null || !Number.isFinite(value)) return privacy.stealth ? privacy.maskedNumber : "—";
      if (privacy.stealth) return privacy.maskedNumber;
      return privacy.formatShare(value, digits);
    },
    [privacy],
  );
  return { privacy, money, compact, share, percent };
}

/** Mini-gráfico de tendência em SVG puro (sem texto/eixos — nunca vaza valores). */
export function BiSparkline({
  values,
  className,
  tone = "primary",
  ariaLabel,
  width = 120,
  height = 34,
}: {
  values: readonly number[];
  className?: string;
  tone?: "primary" | "in" | "out" | "transfer" | "neutral";
  ariaLabel?: string;
  width?: number;
  height?: number;
}) {
  const stroke =
    tone === "in"
      ? "currentColor"
      : tone === "out"
        ? "currentColor"
        : tone === "transfer"
          ? "currentColor"
          : tone === "neutral"
            ? "currentColor"
            : "currentColor";
  const toneClass =
    tone === "in"
      ? "text-emerald-600 dark:text-emerald-400"
      : tone === "out"
        ? "text-rose-600 dark:text-rose-400"
        : tone === "transfer"
          ? "text-blue-600 dark:text-blue-400"
          : tone === "neutral"
            ? "text-slate-500 dark:text-slate-400"
            : "text-primary";
  const points = React.useMemo(() => {
    const source = values.length > 1 ? values : [0, values[0] ?? 0];
    const min = Math.min(0, ...source);
    const max = Math.max(0, ...source);
    const span = max - min || 1;
    const pad = 2;
    return source
      .map((value, index) => {
        const x = (index / Math.max(1, source.length - 1)) * (width - pad * 2) + pad;
        const y = height - pad - ((value - min) / span) * (height - pad * 2);
        return `${x.toFixed(1)},${y.toFixed(1)}`;
      })
      .join(" ");
  }, [values, width, height]);
  return (
    <svg
      role="img"
      aria-label={ariaLabel}
      viewBox={`0 0 ${width} ${height}`}
      width={width}
      height={height}
      className={cn("overflow-visible", toneClass, className)}
      focusable="false"
      aria-hidden={ariaLabel ? undefined : true}
    >
      <polyline
        points={points}
        fill="none"
        stroke={stroke}
        strokeWidth="2"
        strokeLinecap="round"
        strokeLinejoin="round"
        vectorEffect="non-scaling-stroke"
      />
    </svg>
  );
}

/** Tooltip rico (Report Page Tooltip): valor, participação, variação e sparkline. */
export function BiTooltipCard({
  title,
  value,
  sharePercent,
  previousValue,
  deltaPercent,
  trend,
  color,
  testId,
}: {
  title: string;
  value: string;
  sharePercent?: number;
  previousValue?: string;
  deltaPercent?: number | null;
  trend?: readonly number[];
  color?: string;
  testId?: string;
}) {
  const { privacy, share: formatShare } = useBiFormat();
  if (privacy.stealth) {
    return (
      <div
        data-testid={testId}
        className="pointer-events-none rounded-xl border bg-popover/95 px-3 py-2 text-[11px] text-popover-foreground shadow-lg backdrop-blur"
      >
        <p className="font-semibold">{title}</p>
        <p className="text-muted-foreground">{privacy.maskedLabel}</p>
      </div>
    );
  }
  return (
    <div
      data-testid={testId}
      className="pointer-events-none min-w-[168px] space-y-1.5 rounded-xl border bg-popover/95 px-3 py-2 text-[11px] text-popover-foreground shadow-lg backdrop-blur"
    >
      <p className="flex items-center gap-1.5 font-semibold">
        <span
          aria-hidden="true"
          className="inline-block size-2 rounded-full"
          style={{ backgroundColor: color ?? "hsl(var(--primary))" }}
        />
        {title}
      </p>
      <p className="text-sm font-semibold tabular-nums">{value}</p>
      {sharePercent !== undefined ? (
        <p className="text-muted-foreground tabular-nums">
          {formatShare(sharePercent, 1)}
        </p>
      ) : null}
      {previousValue ? (
        <p className="text-muted-foreground tabular-nums">{previousValue}</p>
      ) : null}
      {deltaPercent !== undefined && deltaPercent !== null ? (
        <p
          className={cn(
            "tabular-nums font-medium",
            deltaPercent > 0
              ? "text-emerald-700 dark:text-emerald-400"
              : deltaPercent < 0
                ? "text-rose-700 dark:text-rose-400"
                : "text-muted-foreground",
          )}
        >
          {deltaPercent > 0 ? "+" : ""}
          {privacy.formatShare(deltaPercent, 1)}
        </p>
      ) : null}
      {trend && trend.length > 1 ? (
        <BiSparkline values={trend} className="mt-1" tone="neutral" width={132} height={26} />
      ) : null}
    </div>
  );
}

/** Tabela acessível genérica usada como alternativa 2D/3D (já formatada). */
export function BiDataTable({
  columns,
  rows,
  caption,
  testId,
  emptyLabel,
}: {
  columns: string[];
  rows: Array<Array<string | number>>;
  caption?: string;
  testId?: string;
  emptyLabel?: string;
}) {
  return (
    <div
      className="scroll-thin max-h-full max-w-full overflow-auto rounded-lg border bg-background/60"
      data-testid={testId ? `${testId}-wrap` : undefined}
    >
      <table className="w-full min-w-[420px] border-collapse text-left text-[11px]" data-testid={testId}>
        {caption ? <caption className="px-2 py-1.5 text-left text-[10px] text-muted-foreground">{caption}</caption> : null}
        <thead className="sticky top-0 z-10 bg-muted/90 backdrop-blur">
          <tr>
            {columns.map((column) => (
              <th key={column} scope="col" className="whitespace-nowrap border-b px-2 py-1.5 font-semibold">
                {column}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.length === 0 ? (
            <tr>
              <td colSpan={Math.max(1, columns.length)} className="px-2 py-3 text-center text-muted-foreground">
                {emptyLabel ?? "—"}
              </td>
            </tr>
          ) : (
            rows.map((row, rowIndex) => (
              <tr key={rowIndex} className="border-b last:border-0">
                {row.map((cell, cellIndex) => (
                  <td key={cellIndex} className="whitespace-nowrap px-2 py-1.5 tabular-nums">
                    {cell}
                  </td>
                ))}
              </tr>
            ))
          )}
        </tbody>
      </table>
    </div>
  );
}
