"use client";

import * as React from "react";
import { ArrowLeftRight, ChevronDown, Search, X } from "lucide-react";
import { AmountValue } from "@/components/ui/amount-value";
import { Alert } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input, Select } from "@/components/ui/input";
import { PrivacyDeltaText } from "@/components/privacy/private-text";
import { fromCents } from "@/lib/accounts/consolidated";
import {
  buildResultComparison,
  subtotalRowsByAccount,
  sumRowAmountsCents,
  type DrilldownTransactionRow,
} from "@/lib/finance/dashboard-drilldown";
import type { MessageKey } from "@/lib/i18n";
import { useI18n } from "@/lib/i18n/provider";
import type { TransactionTypeLinkKind } from "@/lib/reconciliation-display";
import { cn, normalizeText } from "@/lib/utils";
import { useDashboardDrilldown } from "./dashboard-drilldown-provider";
import {
  AccountLink,
  DetailStat,
  DrawerSectionTitle,
  HeroTotal,
  ShareBar,
  SharePercent,
} from "./drilldown-ui";

type TxMode = "income" | "expense";
type SortKey = "dateDesc" | "dateAsc" | "valueDesc" | "valueAsc";
type ExpenseTab = "all" | "personal" | "professional" | "receivable";
type BadgeVariant = "default" | "secondary" | "outline" | "success" | "warning" | "destructive";

const SORT_OPTIONS: Array<{ value: SortKey; key: MessageKey }> = [
  { value: "dateDesc", key: "dashboard.drilldown.sort.dateDesc" },
  { value: "dateAsc", key: "dashboard.drilldown.sort.dateAsc" },
  { value: "valueDesc", key: "dashboard.drilldown.sort.valueDesc" },
  { value: "valueAsc", key: "dashboard.drilldown.sort.valueAsc" },
];

function reconciliationLabelKey(kind: TransactionTypeLinkKind): MessageKey {
  if (kind === "cross-account") return "badge.crossAccountReconciled";
  if (kind === "card") return "badge.cardReconciled";
  return "badge.salaryReconciled";
}

function expenseStatusMeta(row: DrilldownTransactionRow): {
  key: MessageKey;
  variant: BadgeVariant;
  code: string;
} {
  if (row.scope === "PERSONAL") {
    return { key: "dashboard.drilldown.statusPersonal", variant: "outline", code: "personal" };
  }
  switch (row.reimbursementStatus) {
    case "PENDING":
      return { key: "dashboard.drilldown.statusReceivable", variant: "warning", code: "receivable" };
    case "RECEIVED":
      return { key: "dashboard.drilldown.statusReimbursed", variant: "success", code: "reimbursed" };
    case "REJECTED":
      return { key: "dashboard.drilldown.statusRejected", variant: "destructive", code: "rejected" };
    default:
      return { key: "dashboard.drilldown.statusProfessional", variant: "default", code: "professional" };
  }
}

function useCategoryLabel() {
  const { t, categoryName } = useI18n();
  return React.useCallback(
    (row: Pick<DrilldownTransactionRow, "categoryName" | "categorySlug" | "categoryIsDefault">) => {
      if (row.categoryName || row.categorySlug) {
        const resolved = categoryName({
          slug: row.categorySlug,
          name: row.categoryName ?? "",
          isDefault: row.categoryIsDefault,
        });
        if (resolved && resolved.trim()) return resolved;
      }
      return t("dashboard.drilldown.uncategorized");
    },
    [categoryName, t],
  );
}

/* -------------------------------------------------------------------------- */
/* Resumo proporcional por categoria (Category.color) e por conta             */
/* -------------------------------------------------------------------------- */

type DistGroup = {
  key: string;
  label: string;
  color: string | null;
  totalCents: number;
  count: number;
  sharePercent: number;
};

function buildGroups(
  rows: DrilldownTransactionRow[],
  keyOf: (row: DrilldownTransactionRow) => string,
  metaOf: (row: DrilldownTransactionRow, key: string) => { label: string; color: string | null },
): DistGroup[] {
  const grandTotal = sumRowAmountsCents(rows);
  const map = new Map<string, DistGroup>();
  for (const row of rows) {
    const key = keyOf(row);
    const current = map.get(key);
    if (current) {
      current.totalCents += Math.round(row.amountCents);
      current.count += 1;
    } else {
      const meta = metaOf(row, key);
      map.set(key, {
        key,
        label: meta.label,
        color: meta.color,
        totalCents: Math.round(row.amountCents),
        count: 1,
        sharePercent: 0,
      });
    }
  }
  return Array.from(map.values())
    .map((group) => ({
      ...group,
      sharePercent:
        grandTotal > 0 ? Number(((group.totalCents / grandTotal) * 100).toFixed(2)) : 0,
    }))
    .sort((a, b) => b.totalCents - a.totalCents || a.label.localeCompare(b.label));
}

function DistributionSummary({
  rows,
  mode,
}: {
  rows: DrilldownTransactionRow[];
  mode: TxMode;
}) {
  const { t } = useI18n();
  const categoryLabel = useCategoryLabel();
  const isIncome = mode === "income";

  const categoryGroups = React.useMemo(
    () =>
      buildGroups(
        rows,
        (row) => row.categoryId ?? "__none__",
        (row) => ({
          label: categoryLabel(row),
          color: row.categoryColor,
        }),
      ),
    [rows, categoryLabel],
  );
  const accountGroups = React.useMemo(
    () =>
      buildGroups(
        rows,
        (row) => row.accountId ?? "__other__",
        (row) => ({
          label: row.accountAlias ?? t("dashboard.drilldown.otherAccount"),
          color: null,
        }),
      ),
    [rows, t],
  );

  if (rows.length === 0) return null;

  return (
    <div className="grid gap-3 lg:grid-cols-2" data-testid={`drilldown-${mode}-summary`}>
      <section className="rounded-xl border bg-muted/15 p-3" data-testid={`drilldown-${mode}-category-summary`}>
        <DrawerSectionTitle>{t("dashboard.drilldown.categorySummary")}</DrawerSectionTitle>
        <ul className="mt-2.5 space-y-2.5">
          {categoryGroups.map((group, index) => (
            <li
              key={group.key}
              className="space-y-1"
              data-testid={`drilldown-${mode}-category-row-${index}`}
            >
              <div className="flex items-center justify-between gap-2 text-[11px]">
                <span className="flex min-w-0 items-center gap-1.5">
                  <span
                    className="size-2 shrink-0 rounded-full bg-muted-foreground/40"
                    style={group.color ? { backgroundColor: group.color } : undefined}
                    aria-hidden="true"
                    data-testid={`drilldown-${mode}-category-dot-${index}`}
                  />
                  <span className="truncate font-medium">{group.label}</span>
                  <span className="shrink-0 text-[10px] tabular-nums text-muted-foreground">
                    ({group.count})
                  </span>
                </span>
                <span className="flex shrink-0 items-center gap-2">
                  <AmountValue
                    value={fromCents(group.totalCents)}
                    transactionType={isIncome ? "INCOME" : "EXPENSE"}
                    showSign={false}
                    showIcon={false}
                    className="text-[11px]"
                    testId={`drilldown-${mode}-category-amount-${index}`}
                  />
                  <SharePercent
                    value={group.sharePercent}
                    digits={1}
                    className="text-[10px] text-muted-foreground"
                    testId={`drilldown-${mode}-category-share-${index}`}
                  />
                </span>
              </div>
              <ShareBar
                percent={group.sharePercent}
                color={group.color}
                tone={isIncome ? "in" : "out"}
                ariaLabel={t("dashboard.drilldown.shareAria", { label: group.label })}
                testId={`drilldown-${mode}-category-bar-${index}`}
              />
            </li>
          ))}
        </ul>
      </section>

      <section className="rounded-xl border bg-muted/15 p-3" data-testid={`drilldown-${mode}-account-summary`}>
        <DrawerSectionTitle>{t("dashboard.drilldown.accountSummary")}</DrawerSectionTitle>
        <ul className="mt-2.5 space-y-2.5">
          {accountGroups.map((group, index) => (
            <li
              key={group.key}
              className="space-y-1"
              data-testid={`drilldown-${mode}-dist-account-${index}`}
            >
              <div className="flex items-center justify-between gap-2 text-[11px]">
                <span className="flex min-w-0 items-center gap-1.5">
                  <span className="truncate font-medium">{group.label}</span>
                  <span className="shrink-0 text-[10px] tabular-nums text-muted-foreground">
                    ({group.count})
                  </span>
                </span>
                <span className="flex shrink-0 items-center gap-2">
                  <AmountValue
                    value={fromCents(group.totalCents)}
                    transactionType={isIncome ? "INCOME" : "EXPENSE"}
                    showSign={false}
                    showIcon={false}
                    className="text-[11px]"
                    testId={`drilldown-${mode}-account-amount-${index}`}
                  />
                  <SharePercent
                    value={group.sharePercent}
                    digits={1}
                    className="text-[10px] text-muted-foreground"
                    testId={`drilldown-${mode}-account-share-${index}`}
                  />
                </span>
              </div>
              <ShareBar
                percent={group.sharePercent}
                tone={isIncome ? "in" : "out"}
                ariaLabel={t("dashboard.drilldown.shareAria", { label: group.label })}
                testId={`drilldown-${mode}-account-bar-${index}`}
              />
            </li>
          ))}
        </ul>
      </section>
    </div>
  );
}

/* -------------------------------------------------------------------------- */
/* Lançamentos neutros (TRANSFER/REFUND) — explicitamente fora da soma        */
/* -------------------------------------------------------------------------- */

function NeutralTransactionsSection() {
  const { dataset } = useDashboardDrilldown();
  const { t, formatDate } = useI18n();
  const [open, setOpen] = React.useState(false);
  const neutralRows = dataset.neutralRows;
  const sectionId = "drilldown-neutral-section";

  return (
    <section className="rounded-xl border bg-muted/20 p-3" data-testid="drilldown-neutral-box">
      <button
        type="button"
        onClick={() => setOpen((current) => !current)}
        aria-expanded={open}
        aria-controls={sectionId}
        disabled={neutralRows.length === 0}
        data-testid="drilldown-neutral-toggle"
        className="flex w-full cursor-pointer items-center justify-between gap-2 rounded-md text-left text-[11px] font-medium text-foreground/90 transition hover:text-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-card disabled:cursor-default disabled:opacity-70 motion-reduce:transition-none"
      >
        <span className="flex min-w-0 items-center gap-1.5">
          <ArrowLeftRight className="size-3.5 shrink-0 text-blue-700 dark:text-blue-400" aria-hidden="true" />
          <span className="min-w-0">
            {t("dashboard.drilldown.neutralToggle", { count: neutralRows.length })}
          </span>
        </span>
        <ChevronDown
          className={cn(
            "size-3.5 shrink-0 text-muted-foreground transition-transform motion-reduce:transition-none",
            open && "rotate-180",
          )}
          aria-hidden="true"
        />
      </button>
      {open && neutralRows.length > 0 ? (
        <div id={sectionId} data-testid="drilldown-neutral-section" className="mt-3 space-y-2">
          <p className="text-[10px] leading-relaxed text-muted-foreground">
            {t("dashboard.drilldown.neutralNote")}
          </p>
          <div className="scroll-thin overflow-x-auto rounded-lg border">
            <table className="w-full min-w-[700px] text-left text-xs">
              <thead className="bg-muted/60 text-[10px] uppercase tracking-wider text-muted-foreground">
                <tr>
                  <th className="px-2.5 py-2 font-medium">{t("common.date")}</th>
                  <th className="px-2.5 py-2 font-medium">{t("common.description")}</th>
                  <th className="px-2.5 py-2 font-medium">{t("dashboard.accounts.col.account")}</th>
                  <th className="px-2.5 py-2 font-medium">{t("dashboard.drilldown.col.reconciliation")}</th>
                  <th className="px-2.5 py-2 text-right font-medium">{t("common.value")}</th>
                </tr>
              </thead>
              <tbody>
                {neutralRows.map((row, index) => (
                  <tr
                    key={row.id}
                    className="border-t bg-card/40"
                    data-testid={`drilldown-neutral-row-${index}`}
                  >
                    <td className="whitespace-nowrap px-2.5 py-2 text-muted-foreground">
                      {formatDate(row.occurredAt)}
                    </td>
                    <td className="max-w-[190px] px-2.5 py-2">
                      <p className="break-words font-medium">{row.description || "—"}</p>
                      <span className="mt-0.5 inline-flex flex-wrap items-center gap-1">
                        <Badge
                          variant="outline"
                          className="text-[9px] text-blue-700 dark:text-blue-300"
                          title={t("amount.tooltip.transfer")}
                        >
                          {row.type === "TRANSFER"
                            ? t("dashboard.drilldown.neutralTransfer")
                            : t("dashboard.drilldown.neutralRefund")}
                        </Badge>
                        {row.manualTypeOverride ? (
                          <Badge
                            variant="warning"
                            className="text-[9px]"
                            data-testid={`drilldown-neutral-manual-${index}`}
                          >
                            {t("transactions.manualTypeBadge")}
                          </Badge>
                        ) : null}
                        {row.manualAmountOverride ? (
                          <Badge
                            variant="warning"
                            className="text-[9px]"
                            data-testid={`drilldown-neutral-manual-amount-${index}`}
                          >
                            {t("transactions.manualAmountBadge")}
                          </Badge>
                        ) : null}
                      </span>
                    </td>
                    <td className="px-2.5 py-2">
                      <AccountLink
                        accountId={row.accountId}
                        alias={row.accountAlias}
                        testId={`drilldown-neutral-account-${index}`}
                      />
                    </td>
                    <td className="px-2.5 py-2">
                      {row.reconciliationKind ? (
                        <Badge
                          variant="outline"
                          className="whitespace-normal text-left text-[9px] text-blue-700 dark:text-blue-300"
                          title={t("amount.tooltip.transfer")}
                          data-testid={`drilldown-neutral-reconciliation-${index}`}
                        >
                          {t(reconciliationLabelKey(row.reconciliationKind))}
                        </Badge>
                      ) : (
                        <span className="text-[10px] text-muted-foreground">—</span>
                      )}
                    </td>
                    <td className="whitespace-nowrap px-2.5 py-2 text-right">
                      <AmountValue
                        value={row.amount}
                        transactionType="TRANSFER"
                        showSign
                        showIcon={false}
                        className="justify-end text-xs"
                        testId={`drilldown-neutral-amount-${index}`}
                      />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      ) : null}
    </section>
  );
}

/* -------------------------------------------------------------------------- */
/* D. Total de Entradas / E. Total de Saídas                                  */
/* -------------------------------------------------------------------------- */

const EXPENSE_TABS: Array<{ value: ExpenseTab; key: MessageKey }> = [
  { value: "all", key: "dashboard.drilldown.expenseTabAll" },
  { value: "personal", key: "dashboard.drilldown.expenseTabPersonal" },
  { value: "professional", key: "dashboard.drilldown.expenseTabProfessional" },
  { value: "receivable", key: "dashboard.drilldown.expenseTabReceivable" },
];

export function TransactionsDrawer({ mode }: { mode: TxMode }) {
  const { dataset } = useDashboardDrilldown();
  const { t, formatDate, paymentMethodLabel } = useI18n();
  const categoryLabel = useCategoryLabel();
  const isIncome = mode === "income";
  const sourceRows = isIncome ? dataset.incomeRows : dataset.expenseRows;
  const totals = dataset.totals;

  const [expenseTab, setExpenseTab] = React.useState<ExpenseTab>("all");
  const [accountFilter, setAccountFilter] = React.useState("all");
  const [categoryFilter, setCategoryFilter] = React.useState("all");
  const [search, setSearch] = React.useState("");
  const [sort, setSort] = React.useState<SortKey>("dateDesc");

  const tabRows = React.useMemo(() => {
    if (isIncome || expenseTab === "all") return sourceRows;
    if (expenseTab === "personal") return sourceRows.filter((row) => row.scope === "PERSONAL");
    if (expenseTab === "professional") {
      return sourceRows.filter((row) => row.scope === "PROFESSIONAL");
    }
    return sourceRows.filter(
      (row) => row.scope === "PROFESSIONAL" && row.reimbursementStatus === "PENDING",
    );
  }, [expenseTab, isIncome, sourceRows]);

  const accountOptions = React.useMemo(() => {
    const map = new Map<string, string>();
    for (const row of sourceRows) {
      map.set(
        row.accountId ?? "__other__",
        row.accountAlias ?? t("dashboard.drilldown.otherAccount"),
      );
    }
    return Array.from(map.entries()).sort((a, b) => a[1].localeCompare(b[1]));
  }, [sourceRows, t]);

  const categoryOptions = React.useMemo(() => {
    const map = new Map<string, string>();
    for (const row of sourceRows) {
      map.set(row.categoryId ?? "__none__", categoryLabel(row));
    }
    return Array.from(map.entries()).sort((a, b) => a[1].localeCompare(b[1]));
  }, [categoryLabel, sourceRows]);

  const filteredRows = React.useMemo(() => {
    const term = normalizeText(search.trim());
    const list = tabRows.filter((row) => {
      if (accountFilter !== "all" && (row.accountId ?? "__other__") !== accountFilter) return false;
      if (categoryFilter !== "all" && (row.categoryId ?? "__none__") !== categoryFilter) {
        return false;
      }
      if (term && !normalizeText(row.description).includes(term)) return false;
      return true;
    });
    return list.slice().sort((a, b) => {
      switch (sort) {
        case "dateAsc":
          return a.occurredAt.localeCompare(b.occurredAt) || a.id.localeCompare(b.id);
        case "valueDesc":
          return b.amountCents - a.amountCents || b.occurredAt.localeCompare(a.occurredAt);
        case "valueAsc":
          return a.amountCents - b.amountCents || b.occurredAt.localeCompare(a.occurredAt);
        default:
          return b.occurredAt.localeCompare(a.occurredAt) || a.id.localeCompare(b.id);
      }
    });
  }, [accountFilter, categoryFilter, search, sort, tabRows]);

  const filteredTotalCents = sumRowAmountsCents(filteredRows);
  const incomeSubtotals = React.useMemo(
    () => (isIncome ? subtotalRowsByAccount(dataset.incomeRows) : []),
    [dataset.incomeRows, isIncome],
  );

  const filtersActive =
    accountFilter !== "all" ||
    categoryFilter !== "all" ||
    search.trim().length > 0 ||
    sort !== "dateDesc" ||
    (!isIncome && expenseTab !== "all");

  const clearFilters = () => {
    setAccountFilter("all");
    setCategoryFilter("all");
    setSearch("");
    setSort("dateDesc");
    if (!isIncome) setExpenseTab("all");
  };

  const tabCount = (tab: ExpenseTab) => {
    if (tab === "all") return sourceRows.length;
    if (tab === "personal") {
      return sourceRows.filter((row) => row.scope === "PERSONAL").length;
    }
    if (tab === "professional") {
      return sourceRows.filter((row) => row.scope === "PROFESSIONAL").length;
    }
    return sourceRows.filter(
      (row) => row.scope === "PROFESSIONAL" && row.reimbursementStatus === "PENDING",
    ).length;
  };

  const totalExpenses = fromCents(totals.totalExpensesCents);
  const receivable = fromCents(totals.receivableCents);
  const netExpenses = fromCents(totals.netExpensesCents);
  const totalIncome = fromCents(totals.totalIncomeCents);

  return (
    <div className="space-y-4">
      {isIncome ? (
        <HeroTotal
          label={t("dashboard.metric.totalIncome")}
          value={totalIncome}
          transactionType="INCOME"
          mode="signed"
          showSign
          tone={totalIncome > 0 ? "positive" : "neutral"}
          testId="drilldown-total"
          hint={
            <span className="flex flex-col gap-0.5">
              <span>{t("dashboard.metric.incomeHint", { period: dataset.periodLabel })}</span>
              <span data-testid="drilldown-transactions-count">
                {t("dashboard.drilldown.incomeCount", { count: totals.incomeCount })}
              </span>
            </span>
          }
        />
      ) : (
        <>
          <HeroTotal
            label={t("dashboard.metric.totalExpenses")}
            value={totalExpenses}
            transactionType="EXPENSE"
            mode="signed"
            showSign
            tone={totalExpenses > 0 ? "negative" : "neutral"}
            testId="drilldown-total"
            hint={
              <span className="flex flex-col gap-0.5">
                <span>{t("dashboard.metric.expensesHint", { period: dataset.periodLabel })}</span>
                <span data-testid="drilldown-transactions-count">
                  {t("dashboard.drilldown.expenseCount", { count: totals.expenseCount })}
                </span>
              </span>
            }
          />
          <div className="grid gap-2 sm:grid-cols-3">
            <DetailStat label={t("dashboard.metric.totalExpenses")} tone="negative" testId="drilldown-expenses-total-stat">
              <AmountValue
                value={totalExpenses}
                transactionType="EXPENSE"
                mode="signed"
                showSign
                showIcon={false}
                className="text-xs"
                testId="drilldown-expenses-total-stat-value"
              />
            </DetailStat>
            <DetailStat label={t("dashboard.drilldown.receivable")} tone="warning" testId="drilldown-expenses-receivable-stat">
              <AmountValue
                value={receivable}
                mode="informative"
                showSign={false}
                showIcon={false}
                className="text-xs"
                testId="drilldown-expenses-receivable"
              />
            </DetailStat>
            <DetailStat label={t("dashboard.drilldown.netRealCost")} testId="drilldown-expenses-net-stat">
              <AmountValue
                value={netExpenses}
                transactionType="EXPENSE"
                mode="signed"
                showSign
                showIcon={false}
                className="text-xs"
                testId="drilldown-expenses-net"
              />
            </DetailStat>
          </div>
          <div
            role="tablist"
            aria-label={t("dashboard.drilldown.expenseTabsAria")}
            className="flex flex-wrap items-center gap-1.5"
            data-testid="drilldown-expense-tabs"
          >
            {EXPENSE_TABS.map((tab) => {
              const active = expenseTab === tab.value;
              return (
                <button
                  key={tab.value}
                  type="button"
                  role="tab"
                  aria-selected={active}
                  data-testid={`drilldown-expense-tab-${tab.value}`}
                  onClick={() => setExpenseTab(tab.value)}
                  className={cn(
                    "inline-flex cursor-pointer items-center gap-1.5 rounded-full border px-2.5 py-1 text-[11px] transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-card motion-reduce:transition-none",
                    active
                      ? "border-primary bg-primary/10 font-medium text-primary"
                      : "border-border text-muted-foreground hover:border-primary/40 hover:text-foreground",
                  )}
                >
                  {t(tab.key)}
                  <span className="rounded-full bg-muted px-1.5 text-[10px] tabular-nums">
                    {tabCount(tab.value)}
                  </span>
                </button>
              );
            })}
          </div>
        </>
      )}

      {isIncome && incomeSubtotals.length > 0 ? (
        <section className="space-y-2" data-testid="drilldown-income-subtotals">
          <DrawerSectionTitle>{t("dashboard.drilldown.byAccountTitle")}</DrawerSectionTitle>
          <div className="flex flex-wrap gap-1.5">
            {incomeSubtotals.map((subtotal, index) => (
              <span
                key={subtotal.accountId ?? "__other__"}
                className="inline-flex items-center gap-1.5 rounded-full border bg-muted/20 px-2.5 py-1 text-[11px]"
                data-testid={`drilldown-income-account-subtotal-${index}`}
              >
                <AccountLink
                  accountId={subtotal.accountId}
                  alias={subtotal.accountAlias}
                  testId={`drilldown-income-subtotal-account-${index}`}
                />
                <span className="text-[10px] tabular-nums text-muted-foreground">
                  ({subtotal.count})
                </span>
                <AmountValue
                  value={fromCents(subtotal.totalCents)}
                  transactionType="INCOME"
                  showSign={false}
                  showIcon={false}
                  className="text-[11px]"
                  testId={`drilldown-income-subtotal-amount-${index}`}
                />
              </span>
            ))}
          </div>
        </section>
      ) : null}

      {sourceRows.length === 0 ? (
        <Alert variant="info" data-testid="drilldown-empty">
          {isIncome
            ? t("dashboard.drilldown.incomeEmpty")
            : t("dashboard.drilldown.expensesEmpty")}
        </Alert>
      ) : (
        <>
          <DistributionSummary rows={filteredRows} mode={mode} />

          <section className="space-y-2.5 rounded-xl border bg-muted/15 p-3" data-testid="drilldown-controls">
            <div className="grid gap-2 sm:grid-cols-2">
              <label className="flex flex-col gap-1 text-[10px] font-medium uppercase tracking-wider text-muted-foreground">
                {t("dashboard.drilldown.controls.account")}
                <Select
                  value={accountFilter}
                  onChange={(event) => setAccountFilter(event.target.value)}
                  aria-label={t("dashboard.drilldown.controls.account")}
                  data-testid="drilldown-filter-account"
                  className="h-8 text-[11px]"
                >
                  <option value="all">{t("dashboard.drilldown.controls.allAccounts")}</option>
                  {accountOptions.map(([value, label]) => (
                    <option key={value} value={value}>
                      {label}
                    </option>
                  ))}
                </Select>
              </label>
              <label className="flex flex-col gap-1 text-[10px] font-medium uppercase tracking-wider text-muted-foreground">
                {t("dashboard.drilldown.controls.category")}
                <Select
                  value={categoryFilter}
                  onChange={(event) => setCategoryFilter(event.target.value)}
                  aria-label={t("dashboard.drilldown.controls.category")}
                  data-testid="drilldown-filter-category"
                  className="h-8 text-[11px]"
                >
                  <option value="all">{t("dashboard.drilldown.controls.allCategories")}</option>
                  {categoryOptions.map(([value, label]) => (
                    <option key={value} value={value}>
                      {label}
                    </option>
                  ))}
                </Select>
              </label>
              <label className="flex flex-col gap-1 text-[10px] font-medium uppercase tracking-wider text-muted-foreground">
                {t("dashboard.drilldown.controls.search")}
                <span className="relative block">
                  <Search
                    className="pointer-events-none absolute left-2.5 top-1/2 size-3.5 -translate-y-1/2 text-muted-foreground"
                    aria-hidden="true"
                  />
                  <Input
                    type="search"
                    value={search}
                    onChange={(event) => setSearch(event.target.value)}
                    placeholder={t("dashboard.drilldown.controls.searchPlaceholder")}
                    aria-label={t("dashboard.drilldown.controls.search")}
                    data-testid="drilldown-search"
                    className="h-8 pl-8 text-[11px]"
                  />
                </span>
              </label>
              <label className="flex flex-col gap-1 text-[10px] font-medium uppercase tracking-wider text-muted-foreground">
                {t("dashboard.drilldown.controls.sort")}
                <Select
                  value={sort}
                  onChange={(event) => setSort(event.target.value as SortKey)}
                  aria-label={t("dashboard.drilldown.controls.sort")}
                  data-testid="drilldown-sort"
                  className="h-8 text-[11px]"
                >
                  {SORT_OPTIONS.map((option) => (
                    <option key={option.value} value={option.value}>
                      {t(option.key)}
                    </option>
                  ))}
                </Select>
              </label>
            </div>
            <div className="flex flex-wrap items-center justify-between gap-2 border-t pt-2.5 text-[11px]">
              <span className="text-muted-foreground" data-testid="drilldown-rows-count">
                {t("dashboard.drilldown.controls.rows", {
                  count: filteredRows.length,
                  total: sourceRows.length,
                })}
              </span>
              <span className="inline-flex items-center gap-2">
                <span className="text-muted-foreground">
                  {t("dashboard.drilldown.controls.filteredTotal")}:
                </span>
                <AmountValue
                  value={fromCents(filteredTotalCents)}
                  transactionType={isIncome ? "INCOME" : "EXPENSE"}
                  showSign={false}
                  showIcon={false}
                  className="text-[11px]"
                  testId="drilldown-filtered-total"
                />
              </span>
              {filtersActive ? (
                <Button
                  type="button"
                  size="sm"
                  variant="ghost"
                  onClick={clearFilters}
                  data-testid="drilldown-clear-filters"
                  className="h-6 gap-1 px-2 text-[10px]"
                >
                  <X className="size-3" aria-hidden="true" />
                  {t("dashboard.drilldown.controls.clear")}
                </Button>
              ) : null}
            </div>
          </section>

          <div className="scroll-thin max-h-[420px] overflow-auto rounded-xl border">
            <table
              className="w-full min-w-[900px] text-left text-xs"
              data-testid={`drilldown-${mode}-table`}
            >
              <thead className="sticky top-0 z-10 bg-muted/90 text-[10px] uppercase tracking-wider text-muted-foreground backdrop-blur">
                <tr>
                  <th className="px-3 py-2.5 font-medium">{t("common.date")}</th>
                  <th className="px-3 py-2.5 font-medium">{t("common.description")}</th>
                  <th className="px-3 py-2.5 font-medium">{t("dashboard.accounts.col.account")}</th>
                  <th className="px-3 py-2.5 font-medium">{t("common.category")}</th>
                  <th className="px-3 py-2.5 font-medium">{t("dashboard.drilldown.col.method")}</th>
                  <th className="px-3 py-2.5 font-medium">
                    {isIncome
                      ? t("dashboard.drilldown.col.scope")
                      : t("dashboard.drilldown.col.status")}
                  </th>
                  <th className="px-3 py-2.5 font-medium">
                    {t("dashboard.drilldown.col.reconciliation")}
                  </th>
                  <th className="px-3 py-2.5 text-right font-medium">{t("common.value")}</th>
                </tr>
              </thead>
              <tbody>
                {filteredRows.map((row, index) => {
                  const status = expenseStatusMeta(row);
                  return (
                    <tr
                      key={row.id}
                      className="border-t"
                      data-testid={`drilldown-${mode}-row-${index}`}
                    >
                      <td className="whitespace-nowrap px-3 py-2.5 text-muted-foreground">
                        {formatDate(row.occurredAt)}
                      </td>
                      <td className="max-w-[220px] px-3 py-2.5">
                        <p className="break-words font-medium">{row.description || "—"}</p>
                        {row.manualTypeOverride ? (
                          <Badge
                            variant="warning"
                            className="mt-1 text-[9px]"
                            data-testid={`drilldown-${mode}-manual-${index}`}
                          >
                            {t("transactions.manualTypeBadge")}
                          </Badge>
                        ) : null}
                        {row.manualAmountOverride ? (
                          <Badge
                            variant="warning"
                            className="mt-1 ml-1 text-[9px]"
                            data-testid={`drilldown-${mode}-manual-amount-${index}`}
                          >
                            {t("transactions.manualAmountBadge")}
                          </Badge>
                        ) : null}
                      </td>
                      <td className="whitespace-nowrap px-3 py-2.5">
                        <AccountLink
                          accountId={row.accountId}
                          alias={row.accountAlias}
                          testId={`drilldown-${mode}-account-${index}`}
                        />
                      </td>
                      <td className="px-3 py-2.5">
                        <span className="inline-flex items-center gap-1.5">
                          <span
                            className="size-2 shrink-0 rounded-full bg-muted-foreground/40"
                            style={row.categoryColor ? { backgroundColor: row.categoryColor } : undefined}
                            aria-hidden="true"
                          />
                          <span className="max-w-[150px] truncate">{categoryLabel(row)}</span>
                        </span>
                      </td>
                      <td className="whitespace-nowrap px-3 py-2.5">
                        <Badge variant="outline" className="text-[10px]">
                          {paymentMethodLabel(row.paymentMethod ?? "OTHER")}
                        </Badge>
                      </td>
                      <td className="whitespace-nowrap px-3 py-2.5">
                        {isIncome ? (
                          <Badge
                            variant={row.scope === "PROFESSIONAL" ? "warning" : "outline"}
                            className="text-[10px]"
                            data-testid={`drilldown-${mode}-scope-${index}`}
                          >
                            {row.scope === "PROFESSIONAL"
                              ? t("scope.professional")
                              : t("scope.personal")}
                          </Badge>
                        ) : (
                          <Badge
                            variant={status.variant}
                            className="text-[10px]"
                            data-testid={`drilldown-${mode}-status-${index}`}
                            data-status={status.code}
                          >
                            {t(status.key)}
                          </Badge>
                        )}
                      </td>
                      <td className="px-3 py-2.5">
                        {row.reconciliationKind ? (
                          <Badge
                            variant="outline"
                            className="whitespace-normal text-left text-[9px] text-blue-700 dark:text-blue-300"
                            title={t("amount.tooltip.transfer")}
                            data-testid={`drilldown-${mode}-reconciliation-${index}`}
                          >
                            {t(reconciliationLabelKey(row.reconciliationKind))}
                          </Badge>
                        ) : (
                          <span className="text-[10px] text-muted-foreground">—</span>
                        )}
                      </td>
                      <td className="whitespace-nowrap px-3 py-2.5 text-right">
                        <AmountValue
                          value={row.amount}
                          transactionType={isIncome ? "INCOME" : "EXPENSE"}
                          showSign
                          showIcon={false}
                          className="justify-end text-xs"
                          testId={`drilldown-${mode}-amount-${index}`}
                        />
                      </td>
                    </tr>
                  );
                })}
                {filteredRows.length === 0 ? (
                  <tr>
                    <td
                      colSpan={8}
                      className="px-3 py-8 text-center text-muted-foreground"
                      data-testid="drilldown-empty-rows"
                    >
                      {t("dashboard.drilldown.controls.noRows")}
                    </td>
                  </tr>
                ) : null}
              </tbody>
            </table>
          </div>
        </>
      )}

      <NeutralTransactionsSection />
    </div>
  );
}

/* -------------------------------------------------------------------------- */
/* Resultado do Período (Total de Entradas − Total de Saídas)                 */
/* -------------------------------------------------------------------------- */

export function ResultadoDrawer() {
  const { dataset, open, periodComparison } = useDashboardDrilldown();
  const { t, formatMonthLabel } = useI18n();
  const totals = dataset.totals;
  const income = fromCents(totals.totalIncomeCents);
  const expenses = fromCents(totals.totalExpensesCents);
  const net = fromCents(totals.resultCents);
  const resultComparison = buildResultComparison(periodComparison);

  return (
    <div className="space-y-4">
      <HeroTotal
        label={t("dashboard.metric.periodResult")}
        value={net}
        mode="signed"
        showSign
        tone={net > 0 ? "positive" : net < 0 ? "negative" : "neutral"}
        testId="drilldown-total"
        hint={
          <span className="flex flex-col gap-0.5">
            <span>{t("dashboard.metric.periodResultHint")}</span>
            {dataset.periodLabel ? (
              <span className="text-[10px]">
                {t("dashboard.drilldown.period", { period: dataset.periodLabel })}
              </span>
            ) : null}
          </span>
        }
      />

      <section
        className="rounded-2xl border bg-muted/20 p-3.5"
        aria-label={t("dashboard.drilldown.formulaTitle")}
        data-testid="drilldown-result-formula"
      >
        <DrawerSectionTitle>{t("dashboard.drilldown.formulaTitle")}</DrawerSectionTitle>
        <div className="mt-2.5 flex flex-col gap-2 sm:flex-row sm:items-stretch">
          <div className="flex-1 rounded-xl border border-emerald-500/25 bg-emerald-500/5 p-3">
            <p className="text-[10px] font-medium uppercase tracking-wider text-muted-foreground">
              {t("dashboard.drilldown.incomeFormulaLabel")}
            </p>
            <AmountValue
              value={income}
              transactionType="INCOME"
              mode="signed"
              showSign
              className="mt-1 text-sm"
              testId="drilldown-result-income"
            />
          </div>
          <span
            className="flex items-center justify-center px-1 text-base font-semibold text-muted-foreground"
            aria-hidden="true"
          >
            −
          </span>
          <div className="flex-1 rounded-xl border border-rose-500/25 bg-rose-500/5 p-3">
            <p className="text-[10px] font-medium uppercase tracking-wider text-muted-foreground">
              {t("dashboard.drilldown.expensesFormulaLabel")}
            </p>
            <AmountValue
              value={expenses}
              transactionType="EXPENSE"
              mode="signed"
              showSign={false}
              className="mt-1 text-sm"
              testId="drilldown-result-expenses"
            />
          </div>
          <span
            className="flex items-center justify-center px-1 text-base font-semibold text-muted-foreground"
            aria-hidden="true"
          >
            =
          </span>
          <div className="flex-1 rounded-xl border border-primary/25 bg-primary/5 p-3">
            <p className="text-[10px] font-medium uppercase tracking-wider text-muted-foreground">
              {t("dashboard.drilldown.resultFormulaLabel")}
            </p>
            <AmountValue
              value={net}
              mode="signed"
              showSign
              className="mt-1 text-sm"
              testId="drilldown-result-net"
            />
          </div>
        </div>
      </section>

      <section className="space-y-2.5" data-testid="drilldown-result-composition">
        <DrawerSectionTitle>{t("dashboard.drilldown.resultComposition")}</DrawerSectionTitle>
        <div className="grid gap-2 sm:grid-cols-2">
          <div className="flex items-center justify-between gap-2 rounded-xl border bg-muted/20 p-3">
            <span className="flex flex-col gap-0.5">
              <span className="text-[10px] font-medium uppercase tracking-wider text-muted-foreground">
                {t("dashboard.metric.totalIncome")}
              </span>
              <AmountValue
                value={income}
                transactionType="INCOME"
                mode="signed"
                showSign
                className="text-sm"
                testId="drilldown-result-composition-income"
              />
              <span className="text-[10px] text-muted-foreground">
                {t("dashboard.drilldown.incomeCount", { count: totals.incomeCount })}
              </span>
            </span>
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => open("entradas")}
              data-testid="drilldown-result-open-income"
            >
              {t("dashboard.drilldown.resultViewIncome")}
            </Button>
          </div>
          <div className="flex items-center justify-between gap-2 rounded-xl border bg-muted/20 p-3">
            <span className="flex flex-col gap-0.5">
              <span className="text-[10px] font-medium uppercase tracking-wider text-muted-foreground">
                {t("dashboard.metric.totalExpenses")}
              </span>
              <AmountValue
                value={expenses}
                transactionType="EXPENSE"
                mode="signed"
                showSign={false}
                className="text-sm"
                testId="drilldown-result-composition-expenses"
              />
              <span className="text-[10px] text-muted-foreground">
                {t("dashboard.drilldown.expenseCount", { count: totals.expenseCount })}
              </span>
            </span>
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => open("saidas")}
              data-testid="drilldown-result-open-expenses"
            >
              {t("dashboard.drilldown.resultViewExpenses")}
            </Button>
          </div>
        </div>
        {dataset.neutralRows.length > 0 ? (
          <p className="text-[10px] text-muted-foreground" data-testid="drilldown-result-neutral-note">
            {t("dashboard.drilldown.resultNeutralNote")} ({dataset.neutralRows.length})
          </p>
        ) : null}
      </section>

      <section
        className="rounded-2xl border bg-muted/20 p-3.5"
        data-testid="drilldown-result-mom"
      >
        <DrawerSectionTitle>{t("dashboard.drilldown.previousComparisonTitle")}</DrawerSectionTitle>
        {resultComparison ? (
          <div className="mt-2 flex flex-wrap items-center justify-between gap-2 text-[11px]">
            <span className="flex flex-col gap-0.5">
              <span className="text-[10px] text-muted-foreground">
                {t("dashboard.drilldown.resultPrevious", {
                  month: formatMonthLabel(resultComparison.previousMonth, "short"),
                })}
              </span>
              <AmountValue
                value={fromCents(resultComparison.previousCents)}
                mode="signed"
                showSign
                showIcon={false}
                className="text-xs"
                testId="drilldown-result-previous"
              />
            </span>
            <span className="rounded-full border bg-card px-2.5 py-1 text-xs">
              <PrivacyDeltaText
                delta={{
                  previous: fromCents(resultComparison.previousCents),
                  absolute: fromCents(resultComparison.absoluteCents),
                  percent: resultComparison.percent,
                }}
                kind="income"
              />
            </span>
          </div>
        ) : (
          <p className="mt-2 text-[11px] text-muted-foreground" data-testid="drilldown-result-no-history">
            {t("dashboard.drilldown.resultNoHistory")}
          </p>
        )}
      </section>
    </div>
  );
}
