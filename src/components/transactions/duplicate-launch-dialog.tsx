"use client";

import * as React from "react";
import { AlertTriangle, ShieldAlert, X } from "lucide-react";
import { AmountValue } from "@/components/ui/amount-value";
import { Alert } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { useI18n } from "@/lib/i18n/provider";
import type { MessageKey } from "@/lib/i18n";
import type { DuplicateMatchDto } from "@/lib/repository";
import type { DuplicateConfidence } from "@/lib/transactions/duplicates";
import type {
  Category,
  PaymentMethod,
  TransactionScope,
  TransactionType,
} from "@/lib/types";
import { cn } from "@/lib/utils";

export type DuplicateLaunchProposed = {
  type: TransactionType;
  description: string;
  amount: number;
  date: string;
  categoryId: string | null;
  paymentMethod: PaymentMethod | null;
  scope: TransactionScope;
  accountAlias?: string | null;
};

function confidenceKey(confidence: DuplicateConfidence): MessageKey {
  return `duplicates.confidence.${confidence}` as MessageKey;
}

/**
 * Alerta pré-lançamento de duplicidade (manual/edição): mostra lado a lado o
 * que já existe no sistema × o novo lançamento. Foco inicial e ação padrão
 * segura em "Não lançar"; Esc/overlay também cancelam.
 */
export function DuplicateLaunchDialog({
  open,
  proposed,
  matches,
  confidence,
  categories,
  busy = false,
  onCancel,
  onConfirm,
}: {
  open: boolean;
  proposed: DuplicateLaunchProposed;
  matches: DuplicateMatchDto[];
  confidence: DuplicateConfidence;
  categories: Category[];
  busy?: boolean;
  onCancel: () => void;
  onConfirm: (options: { dismissPair: boolean }) => void;
}) {
  const { t, formatDate, categoryName, paymentMethodLabel } = useI18n();
  const titleId = React.useId();
  const safeButtonRef = React.useRef<HTMLButtonElement>(null);
  const panelRef = React.useRef<HTMLDivElement>(null);
  const [dismissPair, setDismissPair] = React.useState(false);

  React.useEffect(() => {
    if (!open) return;
    setDismissPair(false);
  }, [open, matches]);

  React.useEffect(() => {
    if (!open) return;
    const previousActive =
      document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    const focusTimer = window.setTimeout(() => {
      safeButtonRef.current?.focus({ preventScroll: true });
    }, 0);

    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.preventDefault();
        event.stopPropagation();
        if (!busy) onCancel();
        return;
      }
      if (event.key !== "Tab") return;
      const panel = panelRef.current;
      if (!panel) return;
      const focusable = Array.from(
        panel.querySelectorAll<HTMLElement>(
          'button:not([disabled]), input:not([disabled]), [href], [tabindex]:not([tabindex="-1"])',
        ),
      ).filter((node) => node.getClientRects().length > 0);
      if (focusable.length === 0) {
        event.preventDefault();
        panel.focus();
        return;
      }
      const first = focusable[0]!;
      const last = focusable[focusable.length - 1]!;
      const active = document.activeElement;
      const inside = active instanceof Node && panel.contains(active);
      if (event.shiftKey) {
        if (!inside || active === first) {
          event.preventDefault();
          last.focus();
        }
      } else if (!inside || active === last) {
        event.preventDefault();
        first.focus();
      }
    };
    document.addEventListener("keydown", onKeyDown, true);
    return () => {
      window.clearTimeout(focusTimer);
      document.removeEventListener("keydown", onKeyDown, true);
      document.body.style.overflow = previousOverflow;
      if (previousActive && previousActive.isConnected) {
        previousActive.focus({ preventScroll: true });
      }
    };
  }, [open, busy, onCancel]);

  if (!open) return null;

  const title =
    proposed.type === "EXPENSE"
      ? t("transactions.duplicate.titleExpense")
      : t("transactions.duplicate.titleGeneric");
  const sanitizedCollision =
    confidence === "LOW_SANITIZED_COLLISION" ||
    matches.some((match) => match.reasons.includes("SANITIZED_PLACEHOLDER_COLLISION"));
  const categoryLabelFor = (categoryId: string | null) => {
    if (!categoryId) return t("dashboard.drilldown.uncategorized");
    const category = categories.find((item) => item.id === categoryId);
    return category ? categoryName(category) : t("dashboard.drilldown.uncategorized");
  };
  const proposedCategoryLabel = categoryLabelFor(proposed.categoryId);

  return (
    <div className="fixed inset-0 z-[85] flex items-center justify-center p-3 print-hide sm:p-6">
      <div
        className="absolute inset-0 bg-slate-950/60 backdrop-blur-sm animate-fade-in motion-reduce:animate-none"
        onClick={() => {
          if (!busy) onCancel();
        }}
        aria-hidden="true"
        data-testid="tx-duplicate-overlay"
      />
      <div
        ref={panelRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        tabIndex={-1}
        data-testid="tx-duplicate-dialog"
        data-confidence={confidence}
        className="relative z-10 max-h-[92vh] w-full max-w-3xl overflow-y-auto rounded-2xl border border-amber-500/40 bg-card p-4 text-card-foreground shadow-2xl outline-none sm:p-5"
      >
        <div className="flex items-start justify-between gap-3">
          <div className="flex min-w-0 items-start gap-2">
            <span className="mt-0.5 flex size-8 shrink-0 items-center justify-center rounded-lg bg-amber-500/15 text-amber-700 dark:text-amber-300">
              <AlertTriangle className="size-4" aria-hidden="true" />
            </span>
            <div className="min-w-0">
              <h2 id={titleId} className="text-base font-semibold tracking-tight">
                {title}
              </h2>
              <p className="mt-1 text-[11px] leading-relaxed text-muted-foreground">
                {t("transactions.duplicate.criteria")}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => {
              if (!busy) onCancel();
            }}
            aria-label={t("common.close")}
            title={t("common.close")}
            data-testid="tx-duplicate-close"
            className="inline-flex size-8 shrink-0 cursor-pointer items-center justify-center rounded-lg border bg-background text-muted-foreground transition hover:bg-accent hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-card"
          >
            <X className="size-4" aria-hidden="true" />
          </button>
        </div>

        <div className="mt-3 space-y-3">
          <Alert variant="warning" className="py-2.5 text-xs">
            <p>{t("transactions.duplicate.description")}</p>
            <p className="mt-1 font-medium">
              {t("transactions.duplicate.confidence", {
                confidence: t(confidenceKey(confidence)),
              })}
            </p>
          </Alert>

          {sanitizedCollision ? (
            <Alert
              variant="warning"
              className="py-2.5 text-[11px]"
              data-testid="tx-duplicate-sanitized-warning"
            >
              <span className="flex items-start gap-1.5">
                <ShieldAlert className="mt-0.5 size-3.5 shrink-0" aria-hidden="true" />
                {t("duplicates.sanitizedWarning")}
              </span>
            </Alert>
          ) : null}

          <div className="grid gap-3 md:grid-cols-2">
            <section
              className="space-y-2 rounded-xl border bg-muted/20 p-3"
              data-testid="tx-duplicate-existing"
            >
              <div className="flex items-center justify-between gap-2">
                <h3 className="text-[10px] font-semibold uppercase tracking-wider text-muted-foreground">
                  {t("transactions.duplicate.existing")}
                </h3>
                <Badge variant="outline" className="text-[9px]">
                  {t("transactions.duplicate.matchesCount", { count: matches.length })}
                </Badge>
              </div>
              <div className="space-y-2">
                {matches.map((match) => (
                  <div
                    key={match.id}
                    className="space-y-1.5 rounded-lg border bg-card p-2.5 text-[11px]"
                    data-testid={`tx-duplicate-match-${match.id}`}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <p className="min-w-0 break-words font-semibold">
                        {match.description || "—"}
                      </p>
                      <AmountValue
                        value={match.amount}
                        transactionType={proposed.type}
                        mode="signed"
                        showSign
                        showIcon={false}
                        className="shrink-0 text-xs"
                      />
                    </div>
                    <p className="text-[10px] text-muted-foreground">
                      {formatDate(match.occurredAt)} ·{" "}
                      {match.accountAlias ?? t("duplicates.noAccount")} ·{" "}
                      {categoryLabelFor(match.categoryId)} ·{" "}
                      {paymentMethodLabel(match.paymentMethod ?? "OTHER")}
                    </p>
                    <div className="flex flex-wrap items-center gap-1">
                      <Badge
                        variant={match.scope === "PROFESSIONAL" ? "warning" : "outline"}
                        className="text-[9px]"
                      >
                        {t(
                          match.scope === "PROFESSIONAL"
                            ? "scope.professional"
                            : "scope.personal",
                        )}
                      </Badge>
                      {match.isReconciled ? (
                        <Badge variant="outline" className="text-[9px] text-blue-700 dark:text-blue-300">
                          {t("duplicates.badge.reconciled")}
                        </Badge>
                      ) : null}
                      {match.reimbursementStatus === "RECEIVED" ? (
                        <Badge variant="warning" className="text-[9px]">
                          {t("duplicates.badge.received")}
                        </Badge>
                      ) : match.reimbursementStatus === "PENDING" ? (
                        <Badge variant="warning" className="text-[9px]">
                          {t("duplicates.badge.pending")}
                        </Badge>
                      ) : null}
                      <Badge variant="outline" className="text-[9px]">
                        {t(confidenceKey(match.confidence))}
                      </Badge>
                    </div>
                  </div>
                ))}
              </div>
            </section>

            <section
              className="space-y-2 rounded-xl border border-amber-500/35 bg-amber-500/5 p-3"
              data-testid="tx-duplicate-proposed"
            >
              <h3 className="text-[10px] font-semibold uppercase tracking-wider text-muted-foreground">
                {t("transactions.duplicate.new")}
              </h3>
              <div className="space-y-1.5 rounded-lg border bg-card p-2.5 text-[11px]">
                <div className="flex items-start justify-between gap-2">
                  <p className="min-w-0 break-words font-semibold">
                    {proposed.description || "—"}
                  </p>
                  <AmountValue
                    value={proposed.amount}
                    transactionType={proposed.type}
                    mode="signed"
                    showSign
                    showIcon={false}
                    className="shrink-0 text-xs"
                    testId="tx-duplicate-proposed-amount"
                  />
                </div>
                <p className="text-[10px] text-muted-foreground">
                  {formatDate(`${proposed.date}T12:00:00.000Z`)} ·{" "}
                  {proposed.accountAlias ?? t("duplicates.noAccount")} · {proposedCategoryLabel} ·{" "}
                  {paymentMethodLabel(proposed.paymentMethod ?? "OTHER")}
                </p>
                <div className="flex flex-wrap items-center gap-1">
                  <Badge
                    variant={proposed.scope === "PROFESSIONAL" ? "warning" : "outline"}
                    className="text-[9px]"
                  >
                    {t(
                      proposed.scope === "PROFESSIONAL" ? "scope.professional" : "scope.personal",
                    )}
                  </Badge>
                </div>
              </div>
            </section>
          </div>

          <p className="text-sm font-semibold" data-testid="tx-duplicate-question">
            {t("transactions.duplicate.question")}
          </p>

          <label className="flex cursor-pointer items-start gap-2 text-[11px] text-muted-foreground">
            <input
              type="checkbox"
              checked={dismissPair}
              onChange={(event) => setDismissPair(event.target.checked)}
              data-testid="tx-duplicate-dismiss-pair"
              className="mt-0.5 size-3.5 accent-primary"
            />
            {t("transactions.duplicate.dismissPair")}
          </label>

          <div className="flex flex-col-reverse gap-2 pt-1 sm:flex-row sm:justify-end">
            <Button
              ref={safeButtonRef}
              type="button"
              variant="default"
              onClick={onCancel}
              disabled={busy}
              data-testid="tx-duplicate-cancel"
              className="sm:min-w-[140px]"
            >
              {t("transactions.duplicate.doNotLaunch")}
            </Button>
            <Button
              type="button"
              variant="outline"
              onClick={() => onConfirm({ dismissPair })}
              disabled={busy}
              data-testid="tx-duplicate-confirm"
              className={cn(
                "border-amber-500/50 text-amber-800 hover:bg-amber-500/10 dark:text-amber-200",
              )}
            >
              {t("transactions.duplicate.launchAnyway")}
            </Button>
          </div>
        </div>
      </div>
    </div>
  );
}
