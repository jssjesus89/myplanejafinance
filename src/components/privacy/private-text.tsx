"use client";

import * as React from "react";
import { usePrivacy } from "@/components/privacy/privacy-provider";
import { useI18n } from "@/lib/i18n/provider";
import type { MessageKey } from "@/lib/i18n";
import type { PeriodDelta } from "@/lib/types";
import { cn } from "@/lib/utils";

/** Valor monetário inline que respeita Modo Discreto/Índice no DOM. */
export function PrivateMoney({
  value,
  className,
  transactionType,
}: {
  value: number;
  className?: string;
  transactionType?: "INCOME" | "EXPENSE" | "TRANSFER" | "REFUND" | null;
}) {
  const privacy = usePrivacy();
  const toneClass = transactionType
    ? transactionType === "INCOME" || transactionType === "REFUND"
      ? "money-in"
      : transactionType === "TRANSFER"
        ? "money-transfer"
        : "money-out"
    : "";
  return (
    <span
      className={cn("tabular-nums", toneClass, className)}
      data-masked={privacy.maskAmounts ? "true" : undefined}
    >
      {privacy.formatMoney(value)}
    </span>
  );
}

export type PrivacyTemplateVar =
  | { kind: "money"; value: number }
  | { kind: "percentRatio"; value: number; digits?: number }
  | { kind: "text"; value: string | number };

/** Renderiza uma chave i18n com variáveis formatadas respeitando a privacidade. */
export function PrivacyTemplate({
  messageKey,
  vars,
}: {
  messageKey: MessageKey;
  vars: Record<string, PrivacyTemplateVar>;
}) {
  const privacy = usePrivacy();
  const { t } = useI18n();
  const resolved: Record<string, string | number> = {};
  for (const [key, variable] of Object.entries(vars)) {
    if (variable.kind === "money") resolved[key] = privacy.formatMoney(variable.value);
    else if (variable.kind === "percentRatio") {
      resolved[key] = privacy.formatShare(variable.value * 100, variable.digits ?? 0);
    } else resolved[key] = variable.value;
  }
  return <>{t(messageKey, resolved)}</>;
}

/** Texto de variação MoM que oculta valores em reais no Modo Discreto. */
export function PrivacyDeltaText({
  delta,
  kind,
}: {
  delta: PeriodDelta;
  kind: "income" | "expenses";
}) {
  const privacy = usePrivacy();
  const { t } = useI18n();
  const sign = delta.absolute > 0 ? "+" : delta.absolute < 0 ? "−" : "";
  const absolute = `${sign}${privacy.formatMoney(Math.abs(delta.absolute))}`;
  const positive =
    Math.abs(delta.absolute) < 0.005
      ? null
      : kind === "income"
        ? delta.absolute > 0
        : delta.absolute < 0;
  const tone =
    positive === null
      ? "text-muted-foreground"
      : positive
        ? "text-emerald-700 dark:text-emerald-400"
        : "text-rose-700 dark:text-rose-400";

  let content: string;
  if (delta.percent === null) {
    content =
      delta.absolute === 0
        ? t("dashboard.metric.noChange")
        : `${absolute} ${t("dashboard.metric.noBase")}`;
  } else {
    const percentSign = delta.percent > 0 ? "+" : delta.percent < 0 ? "−" : "";
    content = `${absolute} (${percentSign}${privacy.formatShare(Math.abs(delta.percent) * 100, 1)})`;
  }
  return (
    <span className={tone} data-masked={privacy.maskAmounts ? "true" : undefined}>
      {content}
    </span>
  );
}
