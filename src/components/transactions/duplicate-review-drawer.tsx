"use client";

import * as React from "react";
import { AlertTriangle, Loader2, RefreshCw, ShieldAlert, X } from "lucide-react";
import { AmountValue } from "@/components/ui/amount-value";
import { Alert } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Drawer } from "@/components/ui/drawer";
import { usePrivacy } from "@/components/privacy/privacy-provider";
import { ApiError, postJson } from "@/lib/client";
import { fromCents } from "@/lib/accounts/consolidated";
import type { MessageKey } from "@/lib/i18n";
import { useI18n } from "@/lib/i18n/provider";
import type {
  DuplicateGroupDto,
  DuplicateResolveResult,
  DuplicateScanResult,
  DuplicateTransactionDto,
} from "@/lib/repository";
import type { DuplicateConfidence, DuplicateLinkKind } from "@/lib/transactions/duplicates";
import { cn } from "@/lib/utils";

export type DuplicateFilter = "all" | "high" | "medium" | "sanitized" | "ignored";
export type DuplicateScanResponse = DuplicateScanResult & { ok: true };

const FILTERS: Array<{ value: DuplicateFilter; key: MessageKey; testId: string }> = [
  { value: "all", key: "duplicates.filters.all", testId: "duplicates-filter-all" },
  { value: "high", key: "duplicates.filters.high", testId: "duplicates-filter-high" },
  { value: "medium", key: "duplicates.filters.medium", testId: "duplicates-filter-medium" },
  { value: "sanitized", key: "duplicates.filters.sanitized", testId: "duplicates-filter-sanitized" },
  { value: "ignored", key: "duplicates.filters.ignored", testId: "duplicates-filter-ignored" },
];

function confidenceKey(confidence: DuplicateConfidence): MessageKey {
  return `duplicates.confidence.${confidence}` as MessageKey;
}

function reasonKey(reason: string): MessageKey {
  return `duplicates.reason.${reason}` as MessageKey;
}

function keepReasonKey(reason: string): MessageKey {
  return `duplicates.keepReason.${reason}` as MessageKey;
}

function linkKindKey(kind: DuplicateLinkKind): MessageKey {
  return `duplicates.links.${kind}` as MessageKey;
}

function isBatchEligibleGroup(group: DuplicateGroupDto): boolean {
  if (group.dismissed || group.confidence !== "HIGH") return false;
  if (group.institutionRule !== "EXACT_SAME_ACCOUNT") return false;
  const deleteItems = group.items.filter((item) => item.id !== group.recommendedKeepId);
  if (deleteItems.length === 0) return false;
  const hasRisk = group.items.some(
    (item) =>
      item.isReceivedProfessional ||
      item.reimbursementStatus === "RECEIVED" ||
      item.isReconciled ||
      item.linkKinds.length > 0,
  );
  if (hasRisk) return false;
  return true;
}

export function DuplicateReviewDrawer({
  open,
  onOpenChange,
  initialFilter = "all",
  initialMonth,
  initialAccountId,
  onResolved,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  initialFilter?: DuplicateFilter;
  initialMonth?: string;
  initialAccountId?: string;
  onResolved?: (deletedIds: string[], result?: DuplicateResolveResult) => void;
}) {
  const { t, formatDate, categoryName, paymentMethodLabel } = useI18n();
  const privacy = usePrivacy();
  const titleId = React.useId();

  const [loading, setLoading] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);
  const [data, setData] = React.useState<DuplicateScanResponse | null>(null);
  const [filter, setFilter] = React.useState<DuplicateFilter>(initialFilter);
  const [selectedKeep, setSelectedKeep] = React.useState<Record<string, string>>({});
  const [busyKey, setBusyKey] = React.useState<string | null>(null);
  const [busyBatch, setBusyBatch] = React.useState(false);
  const [actionError, setActionError] = React.useState<string | null>(null);
  const [notice, setNotice] = React.useState<string | null>(null);
  const [reloadTick, setReloadTick] = React.useState(0);
  const [pendingConfirm, setPendingConfirm] = React.useState<{
    group: DuplicateGroupDto;
    keepId: string;
    deleteItems: Array<{ id: string; expectedUpdatedAt: string }>;
    confirmReversePocket: boolean;
    confirmUnlink: boolean;
    kind: "pocket" | "unlink";
    pocketImpact?: { count: number; totalAmount: number };
  } | null>(null);

  const scanPayload = React.useMemo(
    () => ({
      includeDismissed: true,
      ...(initialMonth ? { month: initialMonth } : {}),
      ...(initialAccountId ? { accountId: initialAccountId } : {}),
    }),
    [initialMonth, initialAccountId],
  );

  React.useEffect(() => {
    if (!open) return;
    let cancelled = false;
    setLoading(true);
    setError(null);
    setPendingConfirm(null);
    void postJson<DuplicateScanResponse>("/api/transactions/duplicates/scan", scanPayload)
      .then((response) => {
        if (cancelled) return;
        setData(response);
        setSelectedKeep((current) => {
          const next = { ...current };
          for (const group of response.groups) {
            const currentId = next[group.key];
            if (!currentId || !group.items.some((item) => item.id === currentId)) {
              next[group.key] = group.recommendedKeepId;
            }
          }
          return next;
        });
      })
      .catch((err) => {
        if (cancelled) return;
        setData(null);
        setError(err instanceof ApiError ? err.message : t("duplicates.error"));
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [open, reloadTick, scanPayload, t]);

  React.useEffect(() => {
    if (!open) return;
    setFilter(initialFilter);
  }, [open, initialFilter]);

  const reload = React.useCallback(() => {
    setReloadTick((value) => value + 1);
  }, []);

  const groups = React.useMemo(() => data?.groups ?? [], [data]);
  const activeGroups = React.useMemo(() => groups.filter((group) => !group.dismissed), [groups]);
  const ignoredGroups = React.useMemo(() => groups.filter((group) => group.dismissed), [groups]);
  const counts = React.useMemo(
    () => ({
      all: activeGroups.length,
      high: activeGroups.filter((group) => group.confidence === "HIGH").length,
      medium: activeGroups.filter((group) => group.confidence === "MEDIUM").length,
      sanitized: activeGroups.filter((group) => group.confidence === "LOW_SANITIZED_COLLISION")
        .length,
      ignored: ignoredGroups.length,
    }),
    [activeGroups, ignoredGroups],
  );
  const visibleGroups = React.useMemo(() => {
    if (filter === "ignored") return ignoredGroups;
    if (filter === "high") return activeGroups.filter((group) => group.confidence === "HIGH");
    if (filter === "medium") return activeGroups.filter((group) => group.confidence === "MEDIUM");
    if (filter === "sanitized") {
      return activeGroups.filter((group) => group.confidence === "LOW_SANITIZED_COLLISION");
    }
    return activeGroups;
  }, [activeGroups, filter, ignoredGroups]);
  const eligibleBatchGroups = React.useMemo(
    () => activeGroups.filter(isBatchEligibleGroup),
    [activeGroups],
  );
  const summary = data?.summary;

  const categoryLabelFor = React.useCallback(
    (item: DuplicateTransactionDto) => {
      if (item.categoryName || item.categorySlug) {
        const resolved = categoryName({
          slug: item.categorySlug,
          name: item.categoryName ?? "",
          isDefault: item.categoryIsDefault,
        });
        if (resolved && resolved.trim()) return resolved;
      }
      return t("dashboard.drilldown.uncategorized");
    },
    [categoryName, t],
  );

  const resolveErrorMessage = React.useCallback(
    (err: unknown) => {
      if (err instanceof ApiError) {
        if (err.code === "DUPLICATE_CONFLICT") {
          return t("duplicates.error");
        }
        return err.message || t("duplicates.error");
      }
      return t("duplicates.error");
    },
    [t],
  );

  const submitDelete = React.useCallback(
    async (
      group: DuplicateGroupDto,
      keepId: string,
      flags: { confirmReversePocket: boolean; confirmUnlink: boolean },
    ): Promise<boolean> => {
      const deleteItems = group.items
        .filter((item) => item.id !== keepId)
        .map((item) => ({ id: item.id, expectedUpdatedAt: item.updatedAt }));
      if (deleteItems.length === 0) return false;
      setBusyKey(group.key);
      setActionError(null);
      setNotice(null);
      try {
        const result = await postJson<DuplicateResolveResult>(
          "/api/transactions/duplicates/resolve",
          {
            action: "KEEP_AND_DELETE_OTHERS",
            keepId,
            deleteItems,
            ...(flags.confirmReversePocket ? { confirmReversePocket: true } : {}),
            ...(flags.confirmUnlink ? { confirmUnlink: true } : {}),
          },
        );
        setPendingConfirm(null);
        setNotice(t("duplicates.resolvedToast"));
        if ("deletedIds" in result && Array.isArray(result.deletedIds)) {
          onResolved?.(result.deletedIds, result);
        }
        reload();
        return true;
      } catch (err) {
        if (err instanceof ApiError && err.code === "CONFIRM_REVERSE_POCKET_REQUIRED") {
          setPendingConfirm({
            group,
            keepId,
            deleteItems,
            confirmReversePocket: false,
            confirmUnlink: flags.confirmUnlink,
            kind: "pocket",
            pocketImpact: (err.data.pocketImpact as { count: number; totalAmount: number } | undefined) ?? {
              count: deleteItems.length,
              totalAmount: 0,
            },
          });
          return false;
        }
        if (err instanceof ApiError && err.code === "CONFIRM_UNLINK_REQUIRED") {
          setPendingConfirm({
            group,
            keepId,
            deleteItems,
            confirmReversePocket: flags.confirmReversePocket,
            confirmUnlink: false,
            kind: "unlink",
          });
          return false;
        }
        if (err instanceof ApiError && err.code === "DUPLICATE_CONFLICT") {
          setPendingConfirm(null);
          reload();
        }
        setActionError(resolveErrorMessage(err));
        return false;
      } finally {
        setBusyKey(null);
      }
    },
    [onResolved, reload, resolveErrorMessage, t],
  );

  const handleDeleteGroup = (group: DuplicateGroupDto) => {
    const keepId = selectedKeep[group.key] ?? group.recommendedKeepId;
    void submitDelete(group, keepId, { confirmReversePocket: false, confirmUnlink: false });
  };

  const handleConfirmPending = () => {
    if (!pendingConfirm) return;
    const flags = {
      confirmReversePocket:
        pendingConfirm.confirmReversePocket || pendingConfirm.kind === "pocket",
      confirmUnlink: pendingConfirm.confirmUnlink || pendingConfirm.kind === "unlink",
    };
    void submitDelete(pendingConfirm.group, pendingConfirm.keepId, flags);
  };

  const handleGroupDismissAction = async (
    group: DuplicateGroupDto,
    action: "DISMISS_GROUP" | "UNDISMISS_GROUP",
  ) => {
    setBusyKey(group.key);
    setActionError(null);
    setNotice(null);
    try {
      await postJson("/api/transactions/duplicates/resolve", {
        action,
        transactionIds: group.items.map((item) => item.id),
      });
      setNotice(
        t(action === "DISMISS_GROUP" ? "duplicates.dismissedToast" : "duplicates.undismissedToast"),
      );
      reload();
    } catch (err) {
      setActionError(resolveErrorMessage(err));
    } finally {
      setBusyKey(null);
    }
  };

  const handleBatchDeleteHigh = async () => {
    if (eligibleBatchGroups.length === 0) return;
    setBusyBatch(true);
    setActionError(null);
    setNotice(null);
    const allDeleted: string[] = [];
    let lastResult: DuplicateResolveResult | undefined;
    try {
      for (const group of eligibleBatchGroups) {
        const deleteItems = group.items
          .filter((item) => item.id !== group.recommendedKeepId)
          .map((item) => ({ id: item.id, expectedUpdatedAt: item.updatedAt }));
        if (deleteItems.length === 0) continue;
        try {
          const result = await postJson<DuplicateResolveResult>(
            "/api/transactions/duplicates/resolve",
            {
              action: "KEEP_AND_DELETE_OTHERS",
              keepId: group.recommendedKeepId,
              deleteItems,
            },
          );
          lastResult = result;
          if ("deletedIds" in result && Array.isArray(result.deletedIds)) {
            allDeleted.push(...result.deletedIds);
          }
        } catch (err) {
          setActionError(resolveErrorMessage(err));
          break;
        }
      }
      if (allDeleted.length > 0) {
        setNotice(t("duplicates.resolvedToast"));
        onResolved?.(allDeleted, lastResult);
      }
      reload();
    } finally {
      setBusyBatch(false);
    }
  };

  const busy = loading || busyBatch || busyKey !== null;
  const impactText = privacy.formatMoney(
    fromCents(summary?.potentialDoubleCountCents ?? 0),
  );

  return (
    <Drawer
      open={open}
      onClose={() => onOpenChange(false)}
      ariaLabel={t("duplicates.drawerAria")}
      labelledBy={titleId}
      testId="duplicates-drawer"
    >
      <header className="shrink-0 border-b px-4 pb-3 pt-3 sm:px-5">
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0">
            <h2 id={titleId} className="text-base font-semibold tracking-tight sm:text-lg">
              {t("duplicates.title")}
            </h2>
            <p className="mt-1 text-[11px] text-muted-foreground">{t("duplicates.privacyNote")}</p>
          </div>
          <button
            type="button"
            onClick={() => onOpenChange(false)}
            aria-label={t("common.close")}
            title={t("common.close")}
            data-drawer-initial-focus
            data-testid="duplicates-close"
            className="inline-flex size-8 shrink-0 cursor-pointer items-center justify-center rounded-lg border bg-background text-muted-foreground transition hover:bg-accent hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-card motion-reduce:transition-none"
          >
            <X className="size-4" aria-hidden="true" />
          </button>
        </div>
        <div className="mt-3 flex flex-wrap items-center justify-between gap-2">
          <Button
            type="button"
            size="sm"
            variant="outline"
            onClick={reload}
            disabled={busy}
            data-testid="duplicates-refresh"
            className="h-7 gap-1 px-2 text-[11px]"
          >
            {loading ? (
              <Loader2 className="size-3.5 animate-spin motion-reduce:animate-none" aria-hidden="true" />
            ) : (
              <RefreshCw className="size-3.5" aria-hidden="true" />
            )}
            {t("duplicates.refresh")}
          </Button>
          <span className="text-[10px] font-medium tabular-nums text-muted-foreground">
            {t("duplicates.groupCount", { count: activeGroups.length })}
          </span>
        </div>
      </header>

      <div className="scroll-thin flex-1 overflow-y-auto px-4 py-4 sm:px-5">
        {error ? (
          <Alert variant="destructive" data-testid="duplicates-error">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span>{error}</span>
              <Button
                type="button"
                size="sm"
                variant="outline"
                onClick={reload}
                data-testid="duplicates-error-retry"
              >
                {t("duplicates.retry")}
              </Button>
            </div>
          </Alert>
        ) : null}

        {summary ? (
          <section
            className="mb-3 space-y-2 rounded-2xl border border-amber-500/30 bg-amber-500/5 p-3"
            data-testid="duplicates-summary"
          >
            <p
              className="text-sm font-semibold text-amber-900 dark:text-amber-200"
              data-testid="duplicates-summary-impact"
            >
              {t("duplicates.summaryImpact", {
                amount: impactText,
                groups: summary.totalGroups,
              })}
            </p>
            <p className="text-[10px] text-muted-foreground">
              {t("duplicates.summaryCounts", {
                high: summary.highCount,
                medium: summary.mediumCount,
                sanitized: summary.sanitizedCollisionCount,
              })}
            </p>
          </section>
        ) : null}

        <div
          role="group"
          aria-label={t("duplicates.filterGroupAria")}
          className="mb-3 flex flex-wrap gap-1.5"
        >
          {FILTERS.map((item) => {
            const active = filter === item.value;
            return (
              <button
                key={item.value}
                type="button"
                aria-pressed={active}
                data-testid={item.testId}
                onClick={() => setFilter(item.value)}
                className={cn(
                  "inline-flex cursor-pointer items-center gap-1.5 rounded-full border px-2.5 py-1 text-[11px] transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-card motion-reduce:transition-none",
                  active
                    ? "border-primary bg-primary/10 font-medium text-primary"
                    : "border-border text-muted-foreground hover:border-primary/40 hover:text-foreground",
                )}
              >
                {t(item.key)}
                <span className="rounded-full bg-muted px-1.5 text-[10px] tabular-nums">
                  {counts[item.value]}
                </span>
              </button>
            );
          })}
        </div>

        {notice ? (
          <Alert variant="success" className="mb-3 py-2 text-[11px]" data-testid="duplicates-notice">
            {notice}
          </Alert>
        ) : null}
        {actionError ? (
          <Alert variant="destructive" className="mb-3 py-2 text-[11px]" data-testid="duplicates-action-error">
            {actionError}
          </Alert>
        ) : null}
        {pendingConfirm ? (
          <Alert
            variant="warning"
            title={
              pendingConfirm.kind === "pocket"
                ? t("duplicates.confirmPocketTitle")
                : t("duplicates.confirmUnlinkTitle")
            }
            className="mb-3"
            data-testid="duplicates-confirm-panel"
          >
            <div className="space-y-2">
              <p className="text-[11px]">
                {pendingConfirm.kind === "pocket"
                  ? t("duplicates.confirmPocketText", {
                      count: pendingConfirm.pocketImpact?.count ?? pendingConfirm.deleteItems.length,
                      amount: privacy.formatMoney(
                        pendingConfirm.pocketImpact?.totalAmount ?? 0,
                      ),
                    })
                  : t("duplicates.confirmUnlinkText")}
              </p>
              <div className="flex flex-wrap gap-2">
                <Button
                  type="button"
                  size="sm"
                  variant="destructive"
                  onClick={handleConfirmPending}
                  disabled={busy}
                  data-testid="duplicates-confirm-action"
                >
                  {t("duplicates.confirmAction")}
                </Button>
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  onClick={() => setPendingConfirm(null)}
                  disabled={busy}
                  data-testid="duplicates-confirm-cancel"
                >
                  {t("duplicates.cancel")}
                </Button>
              </div>
            </div>
          </Alert>
        ) : null}

        {loading && !data ? (
          <div
            className="flex items-center gap-2 rounded-xl border bg-muted/20 p-4 text-xs text-muted-foreground"
            role="status"
            aria-busy="true"
            data-testid="duplicates-loading"
          >
            <Loader2 className="size-4 animate-spin motion-reduce:animate-none" aria-hidden="true" />
            {t("duplicates.loading")}
          </div>
        ) : null}

        {!loading && !error && visibleGroups.length === 0 ? (
          <div
            className="rounded-xl border border-emerald-500/25 bg-emerald-500/5 p-4 text-xs text-emerald-800 dark:text-emerald-200"
            data-testid="duplicates-empty"
          >
            {filter === "ignored"
              ? t("duplicates.emptyIgnored")
              : activeGroups.length === 0
                ? t("duplicates.empty")
                : t("duplicates.emptyFiltered")}
          </div>
        ) : null}

        <div className="space-y-3">
          {visibleGroups.map((group, groupIndex) => {
            const keepId = selectedKeep[group.key] ?? group.recommendedKeepId;
            const groupBusy = busyKey === group.key || busyBatch;
            const isIgnored = filter === "ignored" || group.dismissed;
            const isSanitized = group.confidence === "LOW_SANITIZED_COLLISION";
            const isCrossAccount = group.institutionRule === "DIFFERENT_ACCOUNT_IDENTICAL";
            const isLegacy = group.institutionRule === "LEGACY_OR_UNASSIGNED_ACCOUNT";
            return (
              <article
                key={group.key}
                className={cn(
                  "space-y-3 rounded-2xl border bg-card p-3 shadow-soft",
                  isSanitized && "border-amber-500/45 bg-amber-500/5",
                  isIgnored && "opacity-80",
                )}
                data-testid={`duplicates-group-${groupIndex}`}
                data-confidence={group.confidence}
                data-institution-rule={group.institutionRule}
              >
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <Badge
                      variant={isSanitized ? "warning" : isCrossAccount || isLegacy ? "outline" : "destructive"}
                      className="text-[10px]"
                    >
                      {t(confidenceKey(group.confidence))}
                    </Badge>
                    <Badge variant="outline" className="text-[10px]">
                      {t(`transactionType.${group.type}` as MessageKey)}
                    </Badge>
                    {isCrossAccount ? (
                      <Badge variant="warning" className="text-[10px]">
                        {t("duplicates.badge.crossAccount")}
                      </Badge>
                    ) : null}
                    {isLegacy ? (
                      <Badge variant="outline" className="text-[10px]">
                        {t("duplicates.badge.legacy")}
                      </Badge>
                    ) : null}
                    {group.dismissed ? (
                      <Badge variant="secondary" className="text-[10px]">
                        {t("duplicates.filters.ignored")}
                      </Badge>
                    ) : null}
                  </div>
                  <div className="text-right">
                    <p className="text-[10px] text-muted-foreground">
                      {formatDate(`${group.occurredDate}T12:00:00.000Z`)}
                    </p>
                    <AmountValue
                      value={group.amount}
                      transactionType={group.type}
                      mode="signed"
                      showSign
                      showIcon={false}
                      className="justify-end text-sm"
                      testId={`duplicates-group-amount-${groupIndex}`}
                    />
                  </div>
                </div>

                <p className="text-[10px] leading-relaxed text-muted-foreground">
                  {group.reasons
                    .map((reason) => t(reasonKey(reason)))
                    .filter((value, index, list) => value && list.indexOf(value) === index)
                    .join(" · ")}
                </p>

                {isSanitized ? (
                  <Alert
                    variant="warning"
                    className="py-2 text-[11px]"
                    data-testid={`duplicates-sanitized-warning-${groupIndex}`}
                  >
                    <span className="flex items-start gap-1.5">
                      <AlertTriangle className="mt-0.5 size-3.5 shrink-0" aria-hidden="true" />
                      {t("duplicates.sanitizedWarning")}
                    </span>
                  </Alert>
                ) : null}
                {isCrossAccount && !isSanitized ? (
                  <Alert
                    variant="warning"
                    className="py-2 text-[11px]"
                    data-testid={`duplicates-cross-warning-${groupIndex}`}
                  >
                    <span className="flex items-start gap-1.5">
                      <ShieldAlert className="mt-0.5 size-3.5 shrink-0" aria-hidden="true" />
                      {t("duplicates.crossAccountWarning")}
                    </span>
                  </Alert>
                ) : null}
                {isLegacy && !isSanitized ? (
                  <Alert
                    variant="warning"
                    className="py-2 text-[11px]"
                    data-testid={`duplicates-legacy-warning-${groupIndex}`}
                  >
                    {t("duplicates.legacyWarning")}
                  </Alert>
                ) : null}

                <div className="space-y-2">
                  {group.items.map((item, itemIndex) => {
                    const selected = keepId === item.id;
                    const originLabel =
                      item.source === "MANUAL"
                        ? t("duplicates.origin.manual")
                        : t("duplicates.origin.imported");
                    return (
                      <label
                        key={item.id}
                        className={cn(
                          "flex cursor-pointer flex-col gap-2 rounded-xl border p-2.5 text-[11px] transition has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-ring",
                          selected ? "border-primary/60 bg-primary/5" : "border-border bg-muted/15",
                          isIgnored && "cursor-default",
                        )}
                        data-testid={`duplicates-item-${groupIndex}-${itemIndex}`}
                      >
                        <span className="flex items-start justify-between gap-2">
                          <span className="flex min-w-0 items-start gap-2">
                            <input
                              type="radio"
                              name={`duplicate-keep-${group.key}`}
                              checked={selected}
                              disabled={isIgnored || groupBusy}
                              onChange={() =>
                                setSelectedKeep((current) => ({
                                  ...current,
                                  [group.key]: item.id,
                                }))
                              }
                              aria-label={t("duplicates.chooseKeepAria")}
                              data-testid={`duplicates-keep-${groupIndex}-${itemIndex}`}
                              className="mt-0.5 size-3.5 shrink-0 accent-primary"
                            />
                            <span className="min-w-0">
                              <span className="block break-words font-semibold text-foreground">
                                {item.description || "—"}
                              </span>
                              <span className="mt-0.5 flex flex-wrap items-center gap-1">
                                {item.isRecommendedKeep ? (
                                  <Badge variant="success" className="text-[9px]">
                                    {t("duplicates.recommendedKeep")}
                                  </Badge>
                                ) : null}
                                {item.isReimbursable || item.reimbursementStatus === "RECEIVED" ? (
                                  <Badge variant="warning" className="text-[9px]">
                                    {t(
                                      item.reimbursementStatus === "RECEIVED"
                                        ? "duplicates.badge.received"
                                        : "duplicates.badge.pending",
                                    )}
                                  </Badge>
                                ) : null}
                                {item.isReconciled ? (
                                  <Badge variant="outline" className="text-[9px] text-blue-700 dark:text-blue-300">
                                    {t("duplicates.badge.reconciled")}
                                  </Badge>
                                ) : null}
                                {item.linkKinds.map((kind) => (
                                  <Badge key={kind} variant="outline" className="text-[9px]">
                                    {t(linkKindKey(kind))}
                                  </Badge>
                                ))}
                                {item.manualTypeOverride ? (
                                  <Badge variant="outline" className="text-[9px]">
                                    {t("duplicates.badge.manualOverride")}
                                  </Badge>
                                ) : null}
                                {item.manualAmountOverride ? (
                                  <Badge
                                    variant="warning"
                                    className="text-[9px]"
                                    data-testid={`duplicates-item-manual-amount-${groupIndex}-${itemIndex}`}
                                  >
                                    {t("duplicates.badge.manualAmountOverride")}
                                  </Badge>
                                ) : null}
                              </span>
                            </span>
                          </span>
                          <AmountValue
                            value={item.amount}
                            transactionType={group.type}
                            mode="signed"
                            showSign
                            showIcon={false}
                            className="shrink-0 justify-end text-xs"
                            testId={`duplicates-item-amount-${groupIndex}-${itemIndex}`}
                          />
                        </span>

                        <span className="grid grid-cols-2 gap-x-3 gap-y-1 pl-5 text-[10px] text-muted-foreground sm:grid-cols-3">
                          <span>
                            <span className="block uppercase tracking-wider opacity-70">
                              {t("duplicates.field.date")}
                            </span>
                            <span className="text-foreground/90">{formatDate(item.occurredAt)}</span>
                          </span>
                          <span>
                            <span className="block uppercase tracking-wider opacity-70">
                              {t("duplicates.field.account")}
                            </span>
                            <span className="text-foreground/90">
                              {item.accountAlias ?? t("duplicates.noAccount")}
                            </span>
                          </span>
                          <span>
                            <span className="block uppercase tracking-wider opacity-70">
                              {t("duplicates.field.category")}
                            </span>
                            <span className="text-foreground/90">{categoryLabelFor(item)}</span>
                          </span>
                          <span>
                            <span className="block uppercase tracking-wider opacity-70">
                              {t("duplicates.field.payment")}
                            </span>
                            <span className="text-foreground/90">
                              {paymentMethodLabel(item.paymentMethod ?? "OTHER")}
                            </span>
                          </span>
                          <span>
                            <span className="block uppercase tracking-wider opacity-70">
                              {t("duplicates.field.scope")}
                            </span>
                            <span className="text-foreground/90">
                              {t(
                                item.scope === "PROFESSIONAL"
                                  ? "scope.professional"
                                  : "scope.personal",
                              )}
                            </span>
                          </span>
                          <span>
                            <span className="block uppercase tracking-wider opacity-70">
                              {t("duplicates.field.origin")}
                            </span>
                            <span className="text-foreground/90">
                              {t("duplicates.originCreatedAt", {
                                origin: originLabel,
                                date: formatDate(item.createdAt),
                              })}
                            </span>
                          </span>
                        </span>

                        {selected && item.isRecommendedKeep ? (
                          <span className="pl-5 text-[10px] text-muted-foreground">
                            {t(keepReasonKey(group.recommendedKeepReason))}
                          </span>
                        ) : null}
                      </label>
                    );
                  })}
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  {isIgnored ? (
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      onClick={() => void handleGroupDismissAction(group, "UNDISMISS_GROUP")}
                      disabled={groupBusy}
                      data-testid={`duplicates-undismiss-group-${groupIndex}`}
                      className="h-7 text-[11px]"
                    >
                      {t("duplicates.undismissGroup")}
                    </Button>
                  ) : (
                    <>
                      <Button
                        type="button"
                        size="sm"
                        variant="destructive"
                        onClick={() => handleDeleteGroup(group)}
                        disabled={groupBusy || pendingConfirm?.group.key === group.key}
                        data-testid={`duplicates-delete-group-${groupIndex}`}
                        className="h-7 gap-1 text-[11px]"
                      >
                        {busyKey === group.key ? (
                          <Loader2 className="size-3.5 animate-spin motion-reduce:animate-none" aria-hidden="true" />
                        ) : null}
                        {t("duplicates.deleteGroup")}
                      </Button>
                      <Button
                        type="button"
                        size="sm"
                        variant="outline"
                        onClick={() => void handleGroupDismissAction(group, "DISMISS_GROUP")}
                        disabled={groupBusy}
                        data-testid={`duplicates-dismiss-group-${groupIndex}`}
                        className="h-7 text-[11px]"
                      >
                        {t("duplicates.dismissGroup")}
                      </Button>
                    </>
                  )}
                </div>
              </article>
            );
          })}
        </div>
      </div>

      <footer className="shrink-0 space-y-2 border-t bg-card/95 px-4 py-3 sm:px-5">
        <Button
          type="button"
          size="sm"
          variant="destructive"
          onClick={() => void handleBatchDeleteHigh()}
          disabled={busy || eligibleBatchGroups.length === 0}
          data-testid="duplicates-batch-delete-high"
          className="h-8 w-full gap-1.5 text-[11px]"
        >
          {busyBatch ? (
            <Loader2 className="size-3.5 animate-spin motion-reduce:animate-none" aria-hidden="true" />
          ) : null}
          {t("duplicates.batchDeleteHigh")} ({eligibleBatchGroups.length})
        </Button>
        <p className="text-[10px] leading-relaxed text-muted-foreground">{t("duplicates.batchNote")}</p>
      </footer>
    </Drawer>
  );
}
