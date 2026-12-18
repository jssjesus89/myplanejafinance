"use client";

import * as React from "react";
import { Briefcase, Check, Loader2, User, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { useI18n } from "@/lib/i18n/provider";
import type { MessageKey } from "@/lib/i18n";
import type { ScopeReason, TransactionScope, TransactionType } from "@/lib/types";
import { cn } from "@/lib/utils";

const SCOPE_ORDER: TransactionScope[] = ["PERSONAL", "PROFESSIONAL"];

export function scopeTooltipKey(type?: TransactionType | null): MessageKey {
  const normalized = type === "INCOME" || type === "TRANSFER" || type === "REFUND" ? type : "EXPENSE";
  return `scope.tooltip.${normalized}` as MessageKey;
}

export function scopeLabelKey(scope: TransactionScope): MessageKey {
  return scope === "PROFESSIONAL" ? "scope.professional" : "scope.personal";
}

export type ScopeToggleProps = {
  value: TransactionScope;
  type?: TransactionType | null;
  onChange: (next: TransactionScope) => void | Promise<void>;
  disabled?: boolean;
  size?: "sm" | "md";
  /** Descrição do lançamento para rótulo acessível. */
  description?: string;
  testId?: string;
  className?: string;
};

/**
 * Segmented pill acessível (`radiogroup`) para alternar escopo Pessoal x
 * Profissional. Cores próprias (slate para Pessoal, indigo para Profissional)
 * não colidem com os tons semânticos `money-*` nem com `Category.color`.
 * Para `TRANSFER` renderiza badge neutro N/A (escopo não aplicável).
 */
export function ScopeToggle({
  value,
  type,
  onChange,
  disabled = false,
  size = "sm",
  description,
  testId,
  className,
}: ScopeToggleProps) {
  const { t } = useI18n();
  const rootRef = React.useRef<HTMLDivElement>(null);
  const baseId = testId ?? "scope-toggle";
  const tooltip = t(scopeTooltipKey(type));

  if (type === "TRANSFER") {
    return (
      <span
        data-testid={baseId}
        data-scope="NA"
        role="note"
        aria-disabled="true"
        aria-label={t("scope.notApplicableAria")}
        title={t("scope.tooltip.TRANSFER")}
        className={cn(
          "inline-flex items-center rounded-full border border-dashed border-border bg-muted/40 px-2 py-0.5 font-medium text-muted-foreground",
          size === "sm" ? "text-[10px]" : "text-xs",
          className,
        )}
      >
        <span data-testid={`${baseId}-na`}>{t("scope.na")}</span>
      </span>
    );
  }

  const handleKeyDown = (event: React.KeyboardEvent<HTMLDivElement>) => {
    if (disabled) return;
    const keys = ["ArrowLeft", "ArrowRight", "ArrowUp", "ArrowDown", "Home", "End"];
    if (!keys.includes(event.key)) return;
    event.preventDefault();
    let next: TransactionScope = value === "PERSONAL" ? "PROFESSIONAL" : "PERSONAL";
    if (event.key === "Home") next = "PERSONAL";
    if (event.key === "End") next = "PROFESSIONAL";
    if (next === value) return;
    const target = rootRef.current?.querySelector<HTMLButtonElement>(
      `[data-scope-value="${next}"]`,
    );
    target?.focus();
    void onChange(next);
  };

  const ariaLabel = description
    ? t("scope.toggleAria", { description })
    : t("scope.groupAria");

  return (
    <div
      ref={rootRef}
      role="radiogroup"
      aria-label={ariaLabel}
      aria-disabled={disabled}
      title={tooltip}
      data-testid={baseId}
      data-scope={value}
      onKeyDown={handleKeyDown}
      className={cn(
        "inline-flex items-center gap-0.5 rounded-full border bg-muted/40 p-0.5",
        disabled && "opacity-60",
        className,
      )}
    >
      {SCOPE_ORDER.map((scope) => {
        const selected = value === scope;
        const isPersonal = scope === "PERSONAL";
        const Icon = isPersonal ? User : Briefcase;
        const label = t(scopeLabelKey(scope));
        return (
          <button
            key={scope}
            type="button"
            role="radio"
            aria-checked={selected}
            aria-label={label}
            tabIndex={selected ? 0 : -1}
            disabled={disabled}
            data-scope-value={scope}
            data-testid={`${baseId}-${scope.toLowerCase()}`}
            onClick={() => {
              if (!selected && !disabled) void onChange(scope);
            }}
            className={cn(
              "inline-flex items-center gap-1 whitespace-nowrap rounded-full font-semibold transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500/50 disabled:cursor-not-allowed",
              size === "sm" ? "px-2 py-0.5 text-[10px]" : "px-2.5 py-1 text-xs",
              isPersonal
                ? selected
                  ? "bg-slate-100 text-slate-700 shadow-sm dark:bg-slate-800 dark:text-slate-100"
                  : "text-slate-600 hover:bg-slate-100/70 hover:text-slate-700 dark:text-slate-300 dark:hover:bg-slate-800/60"
                : selected
                  ? "bg-indigo-50 text-indigo-700 shadow-sm dark:bg-indigo-950/60 dark:text-indigo-200"
                  : "text-indigo-700/70 hover:bg-indigo-50/70 hover:text-indigo-700 dark:text-indigo-300 dark:hover:bg-indigo-950/40",
            )}
          >
            <Icon className={size === "sm" ? "size-3" : "size-3.5"} aria-hidden="true" />
            {label}
          </button>
        );
      })}
    </div>
  );
}

/** Micro-badge discreto do motivo da pré-classificação de escopo. */
export function ScopeReasonBadge({
  reason,
  className,
  testId,
}: {
  reason?: ScopeReason | null;
  className?: string;
  testId?: string;
}) {
  const { t } = useI18n();
  if (!reason) return null;
  const label = t(`scope.reason.${reason}` as MessageKey);
  return (
    <span
      data-testid={testId}
      data-scope-reason={reason}
      title={t("scope.reasonAria", { reason: label })}
      aria-label={t("scope.reasonAria", { reason: label })}
      className={cn(
        "inline-flex w-fit items-center rounded-full border border-border/70 bg-muted/40 px-1.5 py-0.5 text-[9px] font-medium leading-none text-muted-foreground",
        className,
      )}
    >
      {label}
    </span>
  );
}

export type ScopeToastNotice = {
  transactionId: string;
  description: string;
  merchantKey: string;
  scope: TransactionScope;
  sameIds: string[];
};

/** Toast reutilizável com ações de memorizar regra e aplicar aos iguais. */
export function ScopeEditToast({
  notice,
  memoized,
  busyAction,
  error,
  onMemorize,
  onApplySame,
  onDismiss,
}: {
  notice: ScopeToastNotice | null;
  memoized: boolean;
  busyAction: "memorize" | "apply" | null;
  error: string | null;
  onMemorize: () => void;
  onApplySame?: () => void;
  onDismiss: () => void;
}) {
  const { t } = useI18n();
  if (!notice) return null;
  return (
    <div
      role="status"
      data-testid="scope-edit-toast"
      className="fixed bottom-6 right-4 z-[95] w-[min(92vw,420px)] rounded-2xl border bg-card p-3.5 shadow-2xl"
    >
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0">
          <p className="text-xs font-semibold">
            {t("scope.toast.updated")}{" "}
            <span
              data-testid="scope-edit-toast-value"
              className={cn(
                notice.scope === "PROFESSIONAL" ? "text-indigo-700 dark:text-indigo-300" : "text-slate-700 dark:text-slate-200",
              )}
            >
              {t(scopeLabelKey(notice.scope))}
            </span>
          </p>
          <p className="mt-0.5 truncate text-[10px] text-muted-foreground">{notice.description}</p>
        </div>
        <button
          type="button"
          aria-label={t("common.closeAria")}
          data-testid="scope-toast-dismiss"
          onClick={onDismiss}
          className="rounded p-1 text-muted-foreground transition hover:bg-accent"
        >
          <X className="size-3.5" />
        </button>
      </div>
      {error ? <p className="mt-2 text-[10px] text-red-600 dark:text-red-400">{error}</p> : null}
      <div className="mt-2.5 flex flex-wrap gap-1.5">
        <Button
          type="button"
          size="sm"
          variant="outline"
          className="h-7 gap-1 text-[10px]"
          onClick={onMemorize}
          disabled={busyAction !== null || memoized}
          data-testid="scope-toast-memorize"
        >
          {busyAction === "memorize" ? (
            <Loader2 className="size-3 animate-spin" />
          ) : memoized ? (
            <Check className="size-3" />
          ) : null}
          {memoized ? t("scope.toast.memorized") : t("scope.toast.memorize")}
        </Button>
        {onApplySame && notice.sameIds.length > 0 ? (
          <Button
            type="button"
            size="sm"
            variant="outline"
            className="h-7 gap-1 text-[10px]"
            onClick={onApplySame}
            disabled={busyAction !== null}
            data-testid="scope-toast-apply-same"
          >
            {busyAction === "apply" ? <Loader2 className="size-3 animate-spin" /> : null}
            {t("scope.toast.applySame", { count: notice.sameIds.length })}
          </Button>
        ) : null}
      </div>
    </div>
  );
}
