"use client";

import * as React from "react";
import { PanelRightOpen } from "lucide-react";
import { AmountValue } from "@/components/ui/amount-value";
import type { AmountMode } from "@/lib/finance/amount-tone";
import type { DashboardDrilldownKey } from "@/lib/finance/dashboard-drilldown";
import { useI18n } from "@/lib/i18n/provider";
import { cn } from "@/lib/utils";
import { useDashboardDrilldown } from "./dashboard-drilldown-provider";

export type DrilldownMetricAmount = {
  value: number;
  transactionType?: string | null;
  payslipItemKind?: string | null;
  mode?: AmountMode;
  showSign?: boolean;
  showIcon?: boolean;
};

/**
 * Card de indicador 100% clicável (botão nativo: clique, Enter e Space abrem
 * o Drawer de composição). O `aria-label` e o tooltip são traduzidos e nunca
 * carregam valores monetários — no Modo Discreto o DOM não expõe montantes.
 */
export function DrilldownMetricCard({
  detail,
  title,
  value,
  amount,
  hint,
  icon,
  tone = "neutral",
  footer,
  testId,
}: {
  detail: DashboardDrilldownKey;
  title: string;
  value?: string;
  amount?: DrilldownMetricAmount;
  hint: React.ReactNode;
  icon: React.ReactNode;
  tone?: "neutral" | "positive" | "negative" | "warning";
  footer?: React.ReactNode;
  testId?: string;
}) {
  const { active, open } = useDashboardDrilldown();
  const { t } = useI18n();
  const isOpen = active === detail;
  const toneClass =
    tone === "positive"
      ? "text-emerald-700 dark:text-emerald-400"
      : tone === "negative"
        ? "text-rose-700 dark:text-rose-400"
        : tone === "warning"
          ? "text-amber-600 dark:text-amber-400"
          : "text-foreground";

  return (
    <button
      type="button"
      onClick={() => open(detail)}
      data-testid={testId}
      data-drilldown-card={detail}
      data-state={isOpen ? "open" : "closed"}
      aria-haspopup="dialog"
      aria-expanded={isOpen}
      aria-label={t("dashboard.drilldown.cardAria", { title })}
      title={t("dashboard.drilldown.cardTooltip")}
      className={cn(
        "group relative flex w-full cursor-pointer flex-col rounded-2xl border bg-card p-5 text-left text-card-foreground shadow-soft",
        "transition-[border-color,background-color,box-shadow] duration-200 hover:border-primary/45 hover:bg-accent/20 hover:shadow-md",
        "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background",
        "motion-reduce:transition-none dark:hover:border-primary/60 dark:hover:bg-accent/15",
        isOpen && "border-primary/60 ring-1 ring-primary/30",
      )}
    >
      <span className="flex items-start justify-between gap-2">
        <span className="text-[11px] font-medium uppercase tracking-wider text-muted-foreground">
          {title}
        </span>
        <span className="flex shrink-0 items-center gap-1.5">
          <PanelRightOpen
            className="size-3.5 text-muted-foreground/60 transition-colors group-hover:text-primary group-focus-visible:text-primary motion-reduce:transition-none"
            aria-hidden="true"
            data-testid={testId ? `${testId}-expand` : undefined}
          />
          <span className="flex size-8 items-center justify-center rounded-lg bg-muted text-muted-foreground transition-colors group-hover:bg-primary/10 group-hover:text-primary motion-reduce:transition-none">
            {icon}
          </span>
        </span>
      </span>
      {amount ? (
        <AmountValue
          value={amount.value}
          transactionType={amount.transactionType}
          payslipItemKind={amount.payslipItemKind}
          mode={amount.mode}
          showSign={amount.showSign}
          showIcon={amount.showIcon}
          className="mt-3 text-[22px] leading-tight tracking-tight"
        />
      ) : (
        <span
          className={cn(
            "mt-3 text-[22px] font-semibold leading-tight tracking-tight",
            toneClass,
          )}
        >
          {value}
        </span>
      )}
      <span className="mt-1 block text-[11px] leading-relaxed text-muted-foreground">{hint}</span>
      {footer ? <span className="mt-3 block">{footer}</span> : null}
    </button>
  );
}
