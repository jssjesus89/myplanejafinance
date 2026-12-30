"use client";

import Link from "next/link";
import { AlertTriangle, CheckCircle2, Loader2, ShieldCheck } from "lucide-react";
import { Alert } from "@/components/ui/alert";
import { AmountValue } from "@/components/ui/amount-value";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { useI18n } from "@/lib/i18n/provider";
import type { MessageKey } from "@/lib/i18n";
import {
  defaultResolutionForDiffItem,
  isProvisionalPayslipUpgrade,
} from "@/lib/import/diff-resolution";
import type {
  ImportDiffItem,
  ImportDocumentStatus,
  ImportDuplicateSummary,
  ImportMetadataDiffEntry,
  ImportResolutionAction,
} from "@/lib/import/diff";

export type ImportDiffPreviewResponse = {
  documentStatus: ImportDocumentStatus;
  previousImportAt: string | null;
  documentAlreadyImported: boolean;
  metadataDiff: ImportMetadataDiffEntry[];
  hasMetadataDiff: boolean;
  counts: {
    total: number;
    newCount: number;
    unchangedCount: number;
    diffCount: number;
  };
  items: ImportDiffItem[];
  duplicateSummary?: ImportDuplicateSummary;
  allUnchangedNoMetadata: boolean;
  targetAccount: { id: string; displayAlias: string } | null;
  targetAccountIsNew: boolean;
};

const DIFF_MONEY_FIELDS = new Set([
  "amount",
  "payoffBalance",
  "onTimeBalance",
  "installment",
  "closingBalance",
  "openingBalance",
  "overdraftLimit",
  "invoiceTotal",
  "chargesAmount",
  "totalPurchasesAmount",
  "futureCommitted",
  "futureInstallmentsTotal",
  "declaredPurchasesTotal",
  "nextInvoiceAmount",
  "otherInvoicesAmount",
  "previousInvoiceTotal",
  "lastPaymentAmount",
  "financedBalance",
  "creditLimitTotal",
  "creditLimitUsed",
  "creditLimitAvailable",
  "grossTotal",
  "deductionsTotal",
  "netTotal",
  "fgtsMonth",
  "fgts13",
  "fgtsBase",
  "fgts13Base",
  "inssBase",
  "irBase",
  "inssTotal",
  "irrfTotal",
  "consignadoTotal",
  "total",
  "boletos",
  "receipts",
]);

const DIFF_RATE_FIELDS = new Set(["cetMonthly", "cetAnnual"]);

function diffFieldLabelKey(field: string): MessageKey {
  return `import.diff.field.${field}` as MessageKey;
}

export function DiffFieldValue({
  field,
  value,
  kind,
}: {
  field: string;
  value: unknown;
  kind?: ImportMetadataDiffEntry["kind"];
}) {
  const { t, formatDate, formatPercent, paymentMethodLabel } = useI18n();
  if (value === null || value === undefined || value === "") {
    return <span className="text-muted-foreground">—</span>;
  }
  if (kind === "boolean" || typeof value === "boolean") {
    return <span>{t(value ? "import.diff.yes" : "import.diff.no")}</span>;
  }
  if (kind === "money" || DIFF_MONEY_FIELDS.has(field)) {
    const numeric = Number(value);
    if (!Number.isFinite(numeric)) return <span>—</span>;
    return (
      <AmountValue
        value={numeric}
        mode="signed"
        showSign
        showIcon={false}
        className="text-xs"
      />
    );
  }
  if (kind === "rate" || DIFF_RATE_FIELDS.has(field)) {
    const numeric = Number(value);
    return (
      <span>{Number.isFinite(numeric) ? formatPercent(numeric, 2) : String(value)}</span>
    );
  }
  if (field === "date" || field === "lastPaymentDate") {
    return <span>{formatDate(String(value))}</span>;
  }
  if (field === "paymentMethod") return <span>{paymentMethodLabel(value)}</span>;
  return <span className="break-words">{String(value)}</span>;
}

export function ImportDiffReviewPanel({
  preview,
  loading,
  error,
  actions,
  onAction,
  onKeepAll,
  onReplaceAll,
  replaceMetadata,
  onReplaceMetadataChange,
  confirmPocket,
  onConfirmPocketChange,
  duplicateBlocked,
  onDiscardExactDuplicates,
  onRetry,
}: {
  preview: ImportDiffPreviewResponse | null;
  loading: boolean;
  error: string | null;
  actions: Record<number, ImportResolutionAction>;
  onAction: (rowIndex: number, action: ImportResolutionAction) => void;
  onKeepAll: () => void;
  onReplaceAll: () => void;
  replaceMetadata: boolean;
  onReplaceMetadataChange: (value: boolean) => void;
  confirmPocket: boolean;
  onConfirmPocketChange: (value: boolean) => void;
  duplicateBlocked: boolean;
  onDiscardExactDuplicates?: () => void;
  onRetry: () => void;
}) {
  const { t, formatDate, paymentMethodLabel } = useI18n();

  if (loading) {
    return (
      <Card data-testid="import-diff-loading-card">
        <CardContent className="flex items-center gap-2 p-4 text-xs text-muted-foreground">
          <Loader2 className="size-4 animate-spin" />
          <span data-testid="import-diff-loading">{t("import.diff.loading")}</span>
        </CardContent>
      </Card>
    );
  }

  if (error) {
    return (
      <Alert
        variant="destructive"
        title={t("import.diff.errorTitle")}
        data-testid="import-diff-error"
      >
        <div className="flex flex-wrap items-center justify-between gap-2">
          <span>{error}</span>
          <Button
            type="button"
            size="sm"
            variant="outline"
            onClick={onRetry}
            data-testid="import-diff-retry"
          >
            {t("import.diff.retry")}
          </Button>
        </div>
      </Alert>
    );
  }

  if (!preview) return null;

  const counts = preview.counts;
  const provisionalUpgrade = isProvisionalPayslipUpgrade(preview.metadataDiff);
  const resolveAction = (item: ImportDiffItem): ImportResolutionAction =>
    actions[item.rowIndex] ??
    defaultResolutionForDiffItem(item, { provisionalUpgrade });
  const conflictItems = preview.items.filter((item) => item.status === "DIFF_FOUND");
  const pocketReplaceItems = conflictItems.filter(
    (item) => item.affectsRefundPocket && resolveAction(item) === "REPLACE",
  );
  const statusLabel =
    preview.documentStatus === "NEW_DOCUMENT"
      ? t("import.diff.status.new")
      : preview.documentStatus === "IDENTICAL_DOCUMENT"
        ? preview.previousImportAt
          ? t("import.diff.status.identicalWithDate", {
              date: formatDate(preview.previousImportAt),
            })
          : t("import.diff.status.identical")
        : t("import.diff.status.diff");
  const StatusIcon =
    preview.documentStatus === "IDENTICAL_DOCUMENT"
      ? CheckCircle2
      : preview.documentStatus === "DOCUMENT_WITH_DIFFS"
        ? AlertTriangle
        : ShieldCheck;
  const allBlocked =
    conflictItems.length > 0 && conflictItems.every((item) => item.provisionalBlocked);
  const duplicateItems = preview.items.filter(
    (item) => item.status === "NEW" && item.isDuplicateSuspect === true,
  );
  const duplicateSummary = preview.duplicateSummary ?? {
    total: duplicateItems.length,
    highCount: duplicateItems.filter((item) => item.duplicateConfidence === "HIGH").length,
    mediumCount: duplicateItems.filter((item) => item.duplicateConfidence === "MEDIUM").length,
    sanitizedCollisionCount: duplicateItems.filter(
      (item) => item.duplicateConfidence === "LOW_SANITIZED_COLLISION",
    ).length,
    intraBatchCount: duplicateItems.filter((item) => item.isIntraBatchDuplicate).length,
  };

  return (
    <Card data-testid="import-diff-section" data-document-status={preview.documentStatus}>
      <CardHeader className="pb-3">
        <div className="flex flex-wrap items-start justify-between gap-2">
          <div>
            <CardTitle className="flex items-center gap-2 text-base">
              <StatusIcon className="size-4 text-primary" /> {t("import.diff.title")}
            </CardTitle>
            <CardDescription>{t("import.diff.description")}</CardDescription>
          </div>
          <div className="flex flex-wrap items-center gap-2" data-testid="import-diff-summary">
            <div
              data-testid="import-diff-status"
              data-status={preview.documentStatus}
              className={
                preview.documentStatus === "NEW_DOCUMENT"
                  ? "rounded-full border border-sky-500/30 bg-sky-500/10 px-3 py-1 text-[11px] font-medium text-sky-800 dark:text-sky-200"
                  : preview.documentStatus === "IDENTICAL_DOCUMENT"
                    ? "rounded-full border border-emerald-500/30 bg-emerald-500/10 px-3 py-1 text-[11px] font-medium text-emerald-800 dark:text-emerald-200"
                    : "rounded-full border border-amber-500/30 bg-amber-500/10 px-3 py-1 text-[11px] font-medium text-amber-800 dark:text-amber-200"
              }
            >
              {statusLabel}
            </div>
          </div>
        </div>
      </CardHeader>
      <CardContent className="space-y-4">
        <p
          className="text-xs font-medium text-muted-foreground"
          data-testid="import-diff-counts"
        >
          {t("import.diff.counts", {
            newCount: counts.newCount,
            unchangedCount: counts.unchangedCount,
            diffCount: counts.diffCount,
          })}
        </p>

        {duplicateBlocked ? (
          <Alert
            variant="success"
            title={t("import.diff.duplicateTitle")}
            data-testid="import-diff-duplicate-notice"
          >
            <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
              <span>{t("import.diff.duplicateNotice")}</span>
              <Button asChild size="sm" variant="outline">
                <Link href="/dashboard" data-testid="import-diff-back-dashboard">
                  {t("import.diff.backToDashboard")}
                </Link>
              </Button>
            </div>
          </Alert>
        ) : null}

        {duplicateItems.length > 0 ? (
          <Alert
            variant="warning"
            title={t("import.duplicate.title")}
            data-testid="import-duplicate-banner"
          >
            <div className="space-y-3">
              <p className="text-xs">{t("import.duplicate.description")}</p>
              <p
                className="text-[11px] text-muted-foreground"
                data-testid="import-duplicate-summary"
              >
                {t("import.duplicate.summary", {
                  count: duplicateSummary.total,
                  high: duplicateSummary.highCount,
                  medium: duplicateSummary.mediumCount,
                  sanitized: duplicateSummary.sanitizedCollisionCount,
                  intra: duplicateSummary.intraBatchCount,
                })}
              </p>
              <div className="flex flex-wrap gap-2">
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  onClick={() => onDiscardExactDuplicates?.()}
                  data-testid="import-duplicate-discard-all"
                >
                  {t("import.duplicate.discardAll")}
                </Button>
              </div>
              <div className="space-y-2.5">
                {duplicateItems.map((item) => {
                  const action = resolveAction(item);
                  const allowed = action === "CREATE_NEW";
                  const sanitizedCollision =
                    item.duplicateConfidence === "LOW_SANITIZED_COLLISION" ||
                    (item.duplicateReasons ?? []).includes("SANITIZED_PLACEHOLDER_COLLISION");
                  const matches = item.duplicateMatches ?? [];
                  return (
                    <div
                      key={item.rowIndex}
                      className="space-y-2 rounded-xl border border-amber-500/35 bg-card p-3 text-xs"
                      data-testid={`import-duplicate-item-${item.rowIndex}`}
                      data-confidence={item.duplicateConfidence ?? "MEDIUM"}
                    >
                      <div className="flex flex-wrap items-center gap-1.5">
                        <Badge variant="warning" className="text-[10px]">
                          {t("import.duplicate.badge")}
                        </Badge>
                        {item.duplicateConfidence ? (
                          <Badge variant="outline" className="text-[10px]">
                            {t(`duplicates.confidence.${item.duplicateConfidence}` as MessageKey)}
                          </Badge>
                        ) : null}
                        {item.isIntraBatchDuplicate ? (
                          <Badge variant="outline" className="text-[10px]">
                            {t("duplicates.badge.intraBatch")}
                          </Badge>
                        ) : null}
                        <Badge
                          variant={allowed ? "warning" : "secondary"}
                          className="text-[10px]"
                          data-testid={`import-duplicate-decision-${item.rowIndex}`}
                        >
                          {allowed ? t("import.duplicate.allowedRow") : t("import.duplicate.keptRow")}
                        </Badge>
                      </div>
                      {item.isIntraBatchDuplicate ? (
                        <p
                          className="text-[11px] font-medium text-amber-800 dark:text-amber-200"
                          data-testid={`import-duplicate-intra-${item.rowIndex}`}
                        >
                          {t("import.duplicate.intraBatch", {
                            row: (item.intraBatchDuplicateOfRowIndex ?? 0) + 1,
                          })}
                        </p>
                      ) : null}
                      {sanitizedCollision ? (
                        <p
                          className="text-[11px] font-medium text-amber-800 dark:text-amber-200"
                          data-testid={`import-duplicate-sanitized-${item.rowIndex}`}
                        >
                          {t("duplicates.sanitizedWarning")}
                        </p>
                      ) : null}
                      <div className="grid gap-2 md:grid-cols-2">
                        <div className="rounded-lg border bg-muted/20 p-2.5">
                          <p className="mb-1.5 text-[10px] font-semibold uppercase tracking-wider text-muted-foreground">
                            {t("import.duplicate.existing")}
                          </p>
                          {matches.length > 0 ? (
                            <ul className="space-y-2">
                              {matches.map((match) => (
                                <li
                                  key={match.id}
                                  className="space-y-0.5 rounded-md border bg-card p-2 text-[11px]"
                                  data-testid={`import-duplicate-match-${item.rowIndex}-${match.id}`}
                                >
                                  <span className="flex items-start justify-between gap-2">
                                    <span className="min-w-0 break-words font-medium">
                                      {match.description || "—"}
                                    </span>
                                    <AmountValue
                                      value={match.amount}
                                      mode="signed"
                                      showSign
                                      showIcon={false}
                                      className="shrink-0 text-[11px]"
                                    />
                                  </span>
                                  <span className="block text-[10px] text-muted-foreground">
                                    {formatDate(match.occurredAt)} ·{" "}
                                    {match.accountAlias ?? t("duplicates.noAccount")} ·{" "}
                                    {paymentMethodLabel(match.paymentMethod ?? "OTHER")}
                                  </span>
                                  <span className="flex flex-wrap items-center gap-1">
                                    <Badge variant="outline" className="text-[9px]">
                                      {t(`duplicates.confidence.${match.confidence}` as MessageKey)}
                                    </Badge>
                                    {match.isReconciled ? (
                                      <Badge variant="outline" className="text-[9px]">
                                        {t("duplicates.badge.reconciled")}
                                      </Badge>
                                    ) : null}
                                  </span>
                                </li>
                              ))}
                            </ul>
                          ) : (
                            <p className="text-[11px] text-muted-foreground">
                              {t("import.duplicate.intraBatch", {
                                row: (item.intraBatchDuplicateOfRowIndex ?? 0) + 1,
                              })}
                            </p>
                          )}
                        </div>
                        <div className="rounded-lg border border-amber-500/35 bg-amber-500/5 p-2.5">
                          <p className="mb-1.5 text-[10px] font-semibold uppercase tracking-wider text-muted-foreground">
                            {t("import.duplicate.new")}
                          </p>
                          <div className="space-y-0.5 text-[11px]">
                            <span className="flex items-start justify-between gap-2">
                              <span className="min-w-0 break-words font-medium">
                                {item.after.description || "—"}
                              </span>
                              <AmountValue
                                value={item.after.amount}
                                mode="signed"
                                showSign
                                showIcon={false}
                                className="shrink-0 text-[11px]"
                              />
                            </span>
                            <span className="block text-[10px] text-muted-foreground">
                              {formatDate(`${item.after.date}T12:00:00.000Z`)} ·{" "}
                              {item.after.paymentMethod
                                ? paymentMethodLabel(item.after.paymentMethod)
                                : t("transactions.paymentNotInformed")}
                            </span>
                          </div>
                        </div>
                      </div>
                      <div className="flex flex-wrap gap-2">
                        <Button
                          type="button"
                          size="sm"
                          variant={!allowed ? "default" : "outline"}
                          aria-pressed={!allowed}
                          onClick={() => onAction(item.rowIndex, "KEEP_EXISTING")}
                          data-testid={`import-duplicate-skip-${item.rowIndex}`}
                        >
                          {t("import.duplicate.skip")}
                        </Button>
                        <Button
                          type="button"
                          size="sm"
                          variant={allowed ? "default" : "outline"}
                          aria-pressed={allowed}
                          onClick={() => onAction(item.rowIndex, "CREATE_NEW")}
                          data-testid={`import-duplicate-allow-${item.rowIndex}`}
                        >
                          {t("import.duplicate.allow")}
                        </Button>
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          </Alert>
        ) : null}

        {preview.hasMetadataDiff ? (
          <Alert
            variant="warning"
            title={t("import.diff.metadata.title")}
            data-testid="import-diff-metadata-alert"
          >
            <div className="space-y-3">
              <p className="text-xs">{t("import.diff.metadata.description")}</p>
              <ul className="space-y-1">
                {preview.metadataDiff.map((entry) => (
                  <li
                    key={entry.field}
                    data-testid={`import-diff-meta-${entry.field}`}
                    className="flex flex-wrap items-center gap-2 text-xs"
                  >
                    <span className="font-medium">{t(diffFieldLabelKey(entry.field))}</span>
                    <span className="rounded-md border bg-background/70 px-1.5 py-0.5">
                      <DiffFieldValue
                        field={entry.field}
                        value={entry.before}
                        kind={entry.kind}
                      />
                    </span>
                    <span aria-hidden="true">→</span>
                    <span className="rounded-md border bg-background/70 px-1.5 py-0.5">
                      <DiffFieldValue
                        field={entry.field}
                        value={entry.after}
                        kind={entry.kind}
                      />
                    </span>
                  </li>
                ))}
              </ul>
              <div className="space-y-2">
                <p className="text-xs font-semibold">{t("import.diff.metadata.question")}</p>
                <div
                  role="group"
                  aria-label={t("import.diff.metadata.question")}
                  className="flex flex-wrap gap-2"
                >
                  <Button
                    type="button"
                    size="sm"
                    variant={replaceMetadata ? "default" : "outline"}
                    aria-pressed={replaceMetadata}
                    onClick={() => onReplaceMetadataChange(true)}
                    data-testid="import-diff-metadata-update"
                  >
                    {t("import.diff.metadata.update")}
                  </Button>
                  <Button
                    type="button"
                    size="sm"
                    variant={!replaceMetadata ? "default" : "outline"}
                    aria-pressed={!replaceMetadata}
                    onClick={() => onReplaceMetadataChange(false)}
                    data-testid="import-diff-metadata-keep"
                  >
                    {t("import.diff.metadata.keep")}
                  </Button>
                </div>
              </div>
            </div>
          </Alert>
        ) : null}

        {conflictItems.length > 0 ? (
          <div
            className="space-y-3 rounded-xl border border-amber-500/30 bg-amber-500/5 p-3"
            data-testid="import-diff-panel"
          >
            <div className="flex flex-wrap items-start justify-between gap-2">
              <div>
                <p className="text-sm font-semibold">{t("import.diff.panelTitle")}</p>
                <p className="text-[11px] text-muted-foreground">{t("import.diff.panelDesc")}</p>
              </div>
              <div className="flex flex-wrap gap-2">
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  onClick={onKeepAll}
                  data-testid="import-diff-keep-all"
                >
                  {t("import.diff.keepAll")}
                </Button>
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  onClick={onReplaceAll}
                  disabled={allBlocked}
                  data-testid="import-diff-replace-all"
                >
                  {t("import.diff.replaceAll")}
                </Button>
              </div>
            </div>

            <div className="space-y-3">
              {conflictItems.map((item) => {
                const action = resolveAction(item);
                const diffFields =
                  item.diffFields.length > 0
                    ? item.diffFields
                    : Object.keys(item.after).filter(
                        (field) =>
                          item.before &&
                          JSON.stringify(
                            (item.before as unknown as Record<string, unknown>)[field] ?? null,
                          ) !==
                            JSON.stringify(
                              (item.after as unknown as Record<string, unknown>)[field] ?? null,
                            ) &&
                          !["cleanFingerprint", "occurredAt"].includes(field),
                      );
                const beforeRecord = (item.before ?? {}) as unknown as Record<string, unknown>;
                const afterRecord = item.after as unknown as Record<string, unknown>;
                const amountDelta =
                  item.before &&
                  diffFields.includes("amount") &&
                  typeof item.before.amount === "number" &&
                  typeof item.after.amount === "number"
                    ? Number((item.after.amount - item.before.amount).toFixed(2))
                    : null;
                return (
                  <div
                    key={item.rowIndex}
                    className="space-y-3 rounded-xl border bg-card p-3"
                    data-testid={`import-diff-item-${item.rowIndex}`}
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <Badge variant="warning" className="text-[10px]">
                          {t("import.diff.itemBadge")}
                        </Badge>
                        {item.preservesManualEdits ? (
                          <Badge
                            variant="outline"
                            className="text-[10px]"
                            data-testid={`import-diff-manual-${item.rowIndex}`}
                          >
                            {t("import.diff.badge.manual")}
                          </Badge>
                        ) : null}
                        {item.preservesManualType ? (
                          <Badge
                            variant="outline"
                            className="text-[10px]"
                            data-testid={`import-diff-manual-type-${item.rowIndex}`}
                          >
                            {t("import.diff.badge.manualType")}
                          </Badge>
                        ) : null}
                        {item.preservesManualAmount ? (
                          <Badge
                            variant="warning"
                            className="text-[10px]"
                            data-testid={`import-diff-manual-amount-${item.rowIndex}`}
                          >
                            {t("import.diff.badge.manualAmount")}
                          </Badge>
                        ) : null}
                        {item.affectsReconciliation ? (
                          <Badge
                            variant="outline"
                            className="text-[10px]"
                            data-testid={`import-diff-reconciliation-${item.rowIndex}`}
                          >
                            {t("import.diff.badge.reconciliation")}
                          </Badge>
                        ) : null}
                        {item.affectsRefundPocket ? (
                          <Badge
                            variant="warning"
                            className="text-[10px]"
                            data-testid={`import-diff-pocket-flag-${item.rowIndex}`}
                          >
                            {t("import.diff.badge.pocket")}
                          </Badge>
                        ) : null}
                        {item.provisionalBlocked ? (
                          <Badge
                            variant="destructive"
                            className="text-[10px]"
                            data-testid={`import-diff-provisional-${item.rowIndex}`}
                          >
                            {t("import.diff.badge.provisional")}
                          </Badge>
                        ) : null}
                      </div>
                      {amountDelta !== null ? (
                        <div
                          className="inline-flex items-center gap-1.5 text-[11px] text-muted-foreground"
                          data-testid={`import-diff-delta-${item.rowIndex}`}
                        >
                          <span>{t("import.diff.delta")}</span>
                          <AmountValue
                            value={amountDelta}
                            mode="signed"
                            showSign
                            showIcon={false}
                            className="text-xs"
                          />
                        </div>
                      ) : null}
                    </div>

                    {item.provisionalBlocked ? (
                      <Alert
                        variant="warning"
                        data-testid={`import-diff-provisional-alert-${item.rowIndex}`}
                      >
                        {t("import.diff.provisionalBlocked")}
                      </Alert>
                    ) : null}

                    <div className="grid gap-3 md:grid-cols-2">
                      <div
                        className="rounded-lg border bg-muted/20 p-2.5"
                        data-testid={`import-diff-before-${item.rowIndex}`}
                      >
                        <p className="mb-2 text-[10px] font-semibold uppercase tracking-wider text-muted-foreground">
                          {t("import.diff.before")}
                        </p>
                        <dl className="space-y-1.5">
                          {diffFields.map((field) => (
                            <div
                              key={`before-${field}`}
                              data-testid={`import-diff-before-field-${item.rowIndex}-${field}`}
                              className="flex flex-wrap items-start justify-between gap-2 text-xs"
                            >
                              <dt className="text-muted-foreground">
                                {t(diffFieldLabelKey(field))}
                              </dt>
                              <dd className="font-medium">
                                <DiffFieldValue field={field} value={beforeRecord[field]} />
                              </dd>
                            </div>
                          ))}
                        </dl>
                      </div>
                      <div
                        className="rounded-lg border border-emerald-500/25 bg-emerald-500/5 p-2.5"
                        data-testid={`import-diff-after-${item.rowIndex}`}
                      >
                        <p className="mb-2 text-[10px] font-semibold uppercase tracking-wider text-muted-foreground">
                          {t("import.diff.after")}
                        </p>
                        <dl className="space-y-1.5">
                          {diffFields.map((field) => (
                            <div
                              key={`after-${field}`}
                              data-testid={`import-diff-after-field-${item.rowIndex}-${field}`}
                              className="flex flex-wrap items-start justify-between gap-2 text-xs"
                            >
                              <dt className="text-muted-foreground">
                                {t(diffFieldLabelKey(field))}
                              </dt>
                              <dd className="font-medium">
                                <DiffFieldValue field={field} value={afterRecord[field]} />
                              </dd>
                            </div>
                          ))}
                        </dl>
                      </div>
                    </div>

                    <div
                      role="group"
                      aria-label={t("import.diff.actionsAria")}
                      className="flex flex-wrap gap-2"
                    >
                      <Button
                        type="button"
                        size="sm"
                        variant={action === "KEEP_EXISTING" ? "default" : "outline"}
                        aria-pressed={action === "KEEP_EXISTING"}
                        onClick={() => onAction(item.rowIndex, "KEEP_EXISTING")}
                        data-testid={`import-diff-action-keep-${item.rowIndex}`}
                      >
                        {t("import.diff.keep")}
                      </Button>
                      <Button
                        type="button"
                        size="sm"
                        variant={action === "REPLACE" ? "default" : "outline"}
                        aria-pressed={action === "REPLACE"}
                        onClick={() => onAction(item.rowIndex, "REPLACE")}
                        disabled={item.provisionalBlocked}
                        data-testid={`import-diff-action-replace-${item.rowIndex}`}
                      >
                        {t("import.diff.replace")}
                      </Button>
                      <Button
                        type="button"
                        size="sm"
                        variant={action === "CREATE_NEW" ? "default" : "outline"}
                        aria-pressed={action === "CREATE_NEW"}
                        onClick={() => onAction(item.rowIndex, "CREATE_NEW")}
                        disabled={item.provisionalBlocked}
                        data-testid={`import-diff-action-new-${item.rowIndex}`}
                      >
                        {t("import.diff.createNew")}
                      </Button>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        ) : null}

        {pocketReplaceItems.length > 0 ? (
          <Alert
            variant="warning"
            title={t("import.diff.pocket.title")}
            data-testid="import-diff-pocket-warning"
          >
            <div className="space-y-2">
              <p className="text-xs">{t("import.diff.pocket.description")}</p>
              {pocketReplaceItems.map((item) =>
                item.refundPocketImpact ? (
                  <p
                    key={`pocket-${item.rowIndex}`}
                    className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs"
                    data-testid={`import-diff-pocket-impact-${item.rowIndex}`}
                  >
                    <span>{t("import.diff.pocket.current")}</span>
                    <AmountValue
                      value={item.refundPocketImpact.currentPocketBalance ?? 0}
                      mode="signed"
                      showSign
                      showIcon={false}
                      className="text-xs"
                    />
                    <span>· {t("import.diff.pocket.delta")}</span>
                    <AmountValue
                      value={item.refundPocketImpact.delta}
                      mode="signed"
                      showSign
                      showIcon={false}
                      className="text-xs"
                    />
                    <span>· {t("import.diff.pocket.projected")}</span>
                    <AmountValue
                      value={item.refundPocketImpact.projectedPocketBalance ?? 0}
                      mode="signed"
                      showSign
                      showIcon={false}
                      className="text-xs"
                    />
                  </p>
                ) : null,
              )}
              <label className="flex items-start gap-2 text-xs font-medium">
                <input
                  type="checkbox"
                  className="mt-0.5 size-4 rounded border-input"
                  checked={confirmPocket}
                  onChange={(event) => onConfirmPocketChange(event.target.checked)}
                  data-testid="import-diff-confirm-pocket"
                />
                <span>{t("import.diff.pocket.confirm")}</span>
              </label>
            </div>
          </Alert>
        ) : null}
      </CardContent>
    </Card>
  );
}
