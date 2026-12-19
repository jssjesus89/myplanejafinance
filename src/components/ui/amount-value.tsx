"use client";

import * as React from "react";
import { ArrowDownRight, ArrowLeftRight, ArrowUpRight } from "lucide-react";
import {
  formatCurrencyForLocale,
  translate,
  type MessageKey,
} from "@/lib/i18n";
import { normalizeLocale, type Locale } from "@/lib/i18n/config";
import { getMessages } from "@/lib/i18n/messages";
import { useI18n } from "@/lib/i18n/provider";
import { usePrivacy } from "@/components/privacy/privacy-provider";
import {
  amountTonePrefix,
  resolveAmountTone,
  type AmountMode,
  type AmountTone,
} from "@/lib/finance/amount-tone";
import type { PayslipItemKind, TransactionType } from "@/lib/types";
import { cn } from "@/lib/utils";

const TONE_ICON: Record<AmountTone, React.ElementType | null> = {
  in: ArrowUpRight,
  out: ArrowDownRight,
  transfer: ArrowLeftRight,
  neutral: null,
};

export type AmountValueProps = {
  value: number;
  transactionType?: TransactionType | string | null;
  payslipItemKind?: PayslipItemKind | string | null;
  mode?: AmountMode;
  showIcon?: boolean;
  showSign?: boolean;
  /** Override opcional do locale (renderização isolada/testes). */
  locale?: Locale;
  className?: string;
  testId?: string;
  title?: string;
  as?: "span" | "div" | "p";
};

/**
 * Valor monetário em BRL com cor semântica, sinal explícito (+ / − / ⇄),
 * ícone acessível e aria-label traduzido. O idioma altera apenas a formatação
 * Intl (separadores/datas); a moeda contábil permanece BRL (R$).
 */
export function AmountValue({
  value,
  transactionType,
  payslipItemKind,
  mode,
  showIcon = false,
  showSign = true,
  locale: localeOverride,
  className,
  testId,
  title,
  as = "span",
}: AmountValueProps) {
  const context = useI18n();
  const privacy = usePrivacy();
  const locale = localeOverride ? normalizeLocale(localeOverride) : context.locale;
  const messages = React.useMemo(
    () => (localeOverride && locale !== context.locale ? getMessages(locale) : context.messages),
    [localeOverride, locale, context.locale, context.messages],
  );
  const tLocal = React.useCallback(
    (key: MessageKey, vars?: Record<string, string | number>) => translate(messages, key, vars),
    [messages],
  );

  const numeric = Number.isFinite(value) ? value : 0;
  const tone = resolveAmountTone({ value: numeric, transactionType, payslipItemKind, mode });
  const masked = privacy.maskAmounts;
  const absoluteValue = Math.abs(numeric);
  const formatted = masked
    ? privacy.maskedValue
    : formatCurrencyForLocale(absoluteValue, locale);
  const prefix = showSign ? amountTonePrefix(tone) : "";
  const Icon = showIcon ? TONE_ICON[tone] : null;
  const ariaLabel = masked
    ? tLocal("amount.aria.masked" as MessageKey, { tone: tLocal(`amount.tooltip.${tone}` as MessageKey) })
    : tLocal(`amount.aria.${tone}` as MessageKey, {
        value: formatted.replace(/\u00a0/g, " "),
      });
  const tooltip = masked
    ? tLocal("privacy.maskedTooltip" as MessageKey)
    : title ?? tLocal(`amount.tooltip.${tone}` as MessageKey);
  const Tag = as;

  return (
    <Tag
      data-amount-tone={tone}
      data-masked={masked ? "true" : undefined}
      data-testid={testId}
      aria-label={ariaLabel}
      title={tooltip}
      className={cn(
        `money-${tone}`,
        "inline-flex items-center gap-1 whitespace-nowrap font-semibold tabular-nums",
        className,
      )}
    >
      {Icon ? <Icon className="size-3.5 shrink-0" aria-hidden="true" /> : null}
      {prefix ? <span aria-hidden="true">{prefix}</span> : null}
      <span>{formatted}</span>
    </Tag>
  );
}

const TYPE_TONE: Record<string, AmountTone> = {
  INCOME: "in",
  REFUND: "in",
  EXPENSE: "out",
  TRANSFER: "transfer",
};

/** Badge de tipo de lançamento com rótulo e cor semânticos traduzidos. */
export function AmountTypeBadge({
  type,
  className,
  testId,
}: {
  type: TransactionType | string;
  className?: string;
  testId?: string;
}) {
  const { t } = useI18n();
  const key = `transactionType.${type}` as MessageKey;
  const label = t(key);
  const tone = TYPE_TONE[type] ?? "neutral";
  const palette: Record<AmountTone, string> = {
    in: "money-surface-in",
    out: "money-surface-out",
    transfer: "money-surface-transfer",
    neutral: "money-surface-neutral",
  };
  const textPalette: Record<AmountTone, string> = {
    in: "money-in",
    out: "money-out",
    transfer: "money-transfer",
    neutral: "money-neutral",
  };
  return (
    <span
      data-amount-tone={tone}
      data-testid={testId}
      className={cn(
        "inline-flex items-center gap-1 whitespace-nowrap rounded-full border px-2 py-0.5 text-[10px] font-semibold",
        palette[tone],
        textPalette[tone],
        className,
      )}
    >
      {label}
    </span>
  );
}

/** Micro-legenda de cores semânticas exibida no topo das tabelas financeiras. */
export function MoneyColorLegend({
  className,
  showAttention = true,
  testId = "money-color-legend",
}: {
  className?: string;
  showAttention?: boolean;
  testId?: string;
}) {
  const { t } = useI18n();
  return (
    <div
      data-testid={testId}
      aria-label={t("legend.title")}
      role="note"
      className={cn(
        "flex flex-wrap items-center gap-x-3 gap-y-1 text-[10px] text-muted-foreground",
        className,
      )}
    >
      <span className="inline-flex items-center gap-1 whitespace-nowrap">
        <span aria-hidden className="money-dot-in size-2 rounded-full" />
        <span className="money-in font-semibold" aria-hidden>+</span>
        {t("legend.in")}
      </span>
      <span className="inline-flex items-center gap-1 whitespace-nowrap">
        <span aria-hidden className="money-dot-out size-2 rounded-full" />
        <span className="money-out font-semibold" aria-hidden>−</span>
        {t("legend.out")}
      </span>
      <span className="inline-flex items-center gap-1 whitespace-nowrap">
        <span aria-hidden className="money-dot-transfer size-2 rounded-full" />
        <span className="money-transfer font-semibold" aria-hidden>⇄</span>
        {t("legend.transfer")}
      </span>
      <span className="inline-flex items-center gap-1 whitespace-nowrap">
        <span aria-hidden className="money-dot-neutral size-2 rounded-full" />
        {t("legend.neutral")}
      </span>
      {showAttention ? (
        <span className="inline-flex items-center gap-1 whitespace-nowrap">
          <span aria-hidden className="size-2 rounded-full bg-amber-500" />
          {t("legend.attention")}
        </span>
      ) : null}
    </div>
  );
}
