"use client";

import * as React from "react";
import { AmountValue } from "@/components/ui/amount-value";
import { Badge } from "@/components/ui/badge";
import { usePrivacy } from "@/components/privacy/privacy-provider";
import { useI18n } from "@/lib/i18n/provider";
import { cn } from "@/lib/utils";
import { useDashboardDrilldown } from "./dashboard-drilldown-provider";

type ShareBarTone = "in" | "out" | "transfer" | "amber" | "primary";

const SHARE_BAR_TONE: Record<ShareBarTone, string> = {
  in: "bg-emerald-600 dark:bg-emerald-400",
  out: "bg-rose-600 dark:bg-rose-400",
  transfer: "bg-blue-600 dark:bg-blue-400",
  amber: "bg-amber-500 dark:bg-amber-400",
  primary: "bg-primary",
};

/**
 * Barra proporcional com Modo Discreto:
 * - Em Modo Discreto o DOM não recebe `width`, `aria-valuenow` nem o percentual
 *   real (o rótulo acessível vira `privacy.maskedLabel`), impedindo vazamento
 *   por atributo/style.
 * - `prefers-reduced-motion` desliga a animação de largura.
 */
export function ShareBar({
  percent,
  tone = "in",
  color,
  ariaLabel,
  testId,
  className,
}: {
  percent: number;
  tone?: ShareBarTone;
  color?: string | null;
  ariaLabel: string;
  testId?: string;
  className?: string;
}) {
  const privacy = usePrivacy();
  const masked = privacy.maskAmounts;
  const safe = Math.min(100, Math.max(0, Number.isFinite(percent) ? percent : 0));
  return (
    <div
      role="img"
      aria-label={masked ? privacy.maskedLabel : ariaLabel}
      data-testid={testId}
      data-masked={masked ? "true" : undefined}
      className={cn("h-1.5 w-full overflow-hidden rounded-full bg-secondary", className)}
    >
      <div
        className={cn(
          "h-full rounded-full transition-[width] duration-500 ease-out motion-reduce:transition-none",
          !color && SHARE_BAR_TONE[tone],
        )}
        style={
          masked
            ? undefined
            : {
                width: `${safe}%`,
                ...(color ? { backgroundColor: color } : {}),
              }
        }
      />
    </div>
  );
}

/** Selo de Checksum (`lastBalanceVerified`) com tooltip explicativo sem valores. */
export function ChecksumBadge({
  verified,
  testId,
}: {
  verified: boolean;
  testId?: string;
}) {
  const { t } = useI18n();
  const tip = verified
    ? t("dashboard.drilldown.checksumTipVerified")
    : t("dashboard.drilldown.checksumTipCheck");
  return (
    <Badge
      variant={verified ? "success" : "warning"}
      className="text-[10px]"
      title={tip}
      aria-label={tip}
      data-testid={testId}
    >
      {verified
        ? t("dashboard.accounts.checksumVerified")
        : t("dashboard.accounts.checksumCheck")}
    </Badge>
  );
}

/**
 * Nome de conta clicável: rola/destaca a linha correspondente no demonstrativo
 * consolidado (e fecha o Drawer apenas no mobile).
 */
export function AccountLink({
  accountId,
  alias,
  testId,
}: {
  accountId: string | null;
  alias: string | null;
  testId?: string;
}) {
  const { t } = useI18n();
  const { highlightAccount } = useDashboardDrilldown();
  const label = alias ?? t("dashboard.drilldown.otherAccount");
  if (!accountId) {
    return (
      <span className="font-semibold" data-testid={testId}>
        {label}
      </span>
    );
  }
  const aria = t("dashboard.drilldown.highlightAccountAria", { alias: label });
  return (
    <button
      type="button"
      onClick={() => highlightAccount(accountId)}
      title={aria}
      aria-label={aria}
      data-testid={testId}
      className="inline-flex max-w-[150px] cursor-pointer items-center gap-1 rounded-md text-left font-semibold text-foreground underline-offset-2 transition-colors hover:text-primary hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-card motion-reduce:transition-none"
    >
      <span className="truncate">{label}</span>
    </button>
  );
}

/** Bloco de destaque numérico do topo de cada Drawer (sempre via AmountValue). */
export function HeroTotal({
  label,
  value,
  transactionType,
  mode = "signed",
  showSign = true,
  tone = "neutral",
  testId = "drilldown-total",
  hint,
  children,
}: {
  label: string;
  value: number;
  transactionType?: "INCOME" | "EXPENSE" | "TRANSFER" | "REFUND";
  mode?: "signed" | "cashflow" | "debt" | "informative";
  showSign?: boolean;
  tone?: "neutral" | "positive" | "negative" | "warning";
  testId?: string;
  hint?: React.ReactNode;
  children?: React.ReactNode;
}) {
  const toneRing =
    tone === "positive"
      ? "border-emerald-500/25 bg-emerald-500/5"
      : tone === "negative"
        ? "border-rose-500/25 bg-rose-500/5"
        : tone === "warning"
          ? "border-amber-500/30 bg-amber-500/5"
          : "border-border bg-muted/30";
  return (
    <section className={cn("rounded-2xl border p-4", toneRing)} data-testid="drilldown-hero">
      <p className="text-[10px] font-medium uppercase tracking-wider text-muted-foreground">
        {label}
      </p>
      <AmountValue
        value={value}
        transactionType={transactionType}
        mode={mode}
        showSign={showSign}
        className="mt-1.5 text-2xl leading-tight tracking-tight"
        testId={testId}
      />
      {hint ? <div className="mt-1.5 text-[11px] leading-relaxed text-muted-foreground">{hint}</div> : null}
      {children}
    </section>
  );
}

/** Cartão estatístico compacto (valores sempre por AmountValue/PrivateMoney). */
export function DetailStat({
  label,
  children,
  tone = "neutral",
  testId,
}: {
  label: string;
  children: React.ReactNode;
  tone?: "neutral" | "warning" | "positive" | "negative";
  testId?: string;
}) {
  const toneClass =
    tone === "warning"
      ? "border-amber-500/30 bg-amber-500/5"
      : tone === "positive"
        ? "border-emerald-500/25 bg-emerald-500/5"
        : tone === "negative"
          ? "border-rose-500/25 bg-rose-500/5"
          : "border-border bg-muted/25";
  return (
    <div className={cn("rounded-xl border p-3", toneClass)} data-testid={testId}>
      <p className="text-[10px] font-medium uppercase tracking-wider text-muted-foreground">
        {label}
      </p>
      <div className="mt-1 text-sm font-semibold tabular-nums">{children}</div>
    </div>
  );
}

/** Título de seção interna do Drawer. */
export function DrawerSectionTitle({
  children,
  className,
}: {
  children: React.ReactNode;
  className?: string;
}) {
  return (
    <h3
      className={cn(
        "text-[10px] font-semibold uppercase tracking-[0.14em] text-muted-foreground",
        className,
      )}
    >
      {children}
    </h3>
  );
}

/** Percentual formatado com mascaramento do Modo Discreto. */
export function SharePercent({
  value,
  digits = 1,
  className,
  testId,
}: {
  value: number;
  digits?: number;
  className?: string;
  testId?: string;
}) {
  const privacy = usePrivacy();
  return (
    <span className={cn("font-semibold tabular-nums", className)} data-testid={testId}>
      {privacy.formatShare(value, digits)}
    </span>
  );
}
