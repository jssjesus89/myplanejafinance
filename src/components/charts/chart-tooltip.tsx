"use client";

import * as React from "react";
import { useI18n } from "@/lib/i18n/provider";
import { usePrivacy } from "@/components/privacy/privacy-provider";
import { amountTonePrefix, resolveAmountTone, type AmountTone } from "@/lib/finance/amount-tone";
import { cn } from "@/lib/utils";

export type ChartTone = AmountTone | "signed";

export type ChartTooltipPayloadItem = {
  name?: string | number;
  value?: number | string | null;
  color?: string;
  dataKey?: string | number;
};

/**
 * Tooltip customizado dos gráficos Recharts: formata em BRL no locale ativo,
 * aplica cor semântica e sinal explícito (+ / − / ⇄) para acessibilidade.
 */
export function ChartTooltip({
  active,
  payload,
  label,
  tones,
  labelFormatter,
}: {
  active?: boolean;
  payload?: ChartTooltipPayloadItem[];
  label?: string | number;
  tones?: Record<string, ChartTone>;
  labelFormatter?: (label: string) => string;
}) {
  const { formatCurrency } = useI18n();
  const privacy = usePrivacy();
  if (!active || !payload?.length) return null;
  const safe = payload.filter((item) => {
    if (item.value === null || item.value === undefined) return false;
    return Number.isFinite(Number(item.value));
  });
  if (!safe.length) return null;

  const labelText =
    labelFormatter && label !== undefined ? labelFormatter(String(label)) : label;

  return (
    <div className="min-w-[160px] rounded-lg border bg-card px-3 py-2 text-xs shadow-soft">
      {labelText !== undefined ? (
        <p className="mb-1 font-medium capitalize">{labelText}</p>
      ) : null}
      {safe.map((item, index) => {
        const key = String(item.dataKey ?? item.name ?? index);
        const numeric = Number(item.value);
        const toneSetting = tones?.[key] ?? "signed";
        const tone: AmountTone =
          toneSetting === "signed"
            ? resolveAmountTone({ value: numeric, mode: "signed" })
            : toneSetting;
        const prefix = amountTonePrefix(tone);
        return (
          <p
            key={`${key}-${index}`}
            className="flex items-center justify-between gap-4 text-muted-foreground"
          >
            <span className="inline-flex items-center gap-1.5">
              <span
                className="size-2 rounded-full"
                style={{ backgroundColor: item.color }}
              />
              {item.name}
            </span>
            <span
              className={cn(
                "inline-flex items-center gap-1 whitespace-nowrap font-semibold tabular-nums",
                `money-${tone}`,
              )}
            >
              {prefix ? <span aria-hidden="true">{prefix}</span> : null}
              {privacy.maskAmounts ? privacy.maskedValue : formatCurrency(Math.abs(numeric))}
            </span>
          </p>
        );
      })}
    </div>
  );
}
