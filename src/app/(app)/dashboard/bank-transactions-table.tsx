"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import { Link2, Loader2, Search } from "lucide-react";
import { Alert } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input, Select } from "@/components/ui/input";
import { AmountTypeBadge, AmountValue, MoneyColorLegend } from "@/components/ui/amount-value";
import {
  CategoryEditToast,
  CategoryMenu,
  useCategoryQuickEdit,
} from "@/components/category-picker";
import { ApiError, patchJson } from "@/lib/client";
import {
  canReconcileAsCardPayment,
  matchesLedgerFilter,
  reconciliationBadge,
  type LedgerFilter,
} from "@/lib/reconciliation-display";
import { useI18n } from "@/lib/i18n/provider";
import type { MessageKey } from "@/lib/i18n";
import type { Category, Transaction } from "@/lib/types";
import { cn } from "@/lib/utils";

type View = "ALL" | "INCOME" | "EXPENSE";

const LEDGER_FILTER_KEYS: Array<{ value: LedgerFilter; key: MessageKey }> = [
  { value: "ALL", key: "table.filter.all" },
  { value: "BANK", key: "table.filter.bank" },
  { value: "CARD", key: "table.filter.card" },
  { value: "RECONCILED", key: "table.filter.reconciled" },
];

export function BankTransactionsTable({
  transactions,
  categories,
}: {
  transactions: Transaction[];
  categories: Category[];
}) {
  const router = useRouter();
  const { t, formatDate } = useI18n();
  const [view, setView] = React.useState<View>("ALL");
  const [ledgerFilter, setLedgerFilter] = React.useState<LedgerFilter>("ALL");
  const [search, setSearch] = React.useState("");
  const [reconcileOverrides, setReconcileOverrides] = React.useState<
    Record<string, Partial<Transaction>>
  >({});
  const [busyReconcileId, setBusyReconcileId] = React.useState<string | null>(null);
  const [reconcileNotice, setReconcileNotice] = React.useState<string | null>(null);
  const [reconcileError, setReconcileError] = React.useState<string | null>(null);
  const quickEdit = useCategoryQuickEdit({ transactions });

  const merged = React.useMemo(
    () =>
      quickEdit.merged.map((transaction) => {
        const override = reconcileOverrides[transaction.id];
        return override ? { ...transaction, ...override } : transaction;
      }),
    [quickEdit.merged, reconcileOverrides],
  );

  const rows = React.useMemo(() => {
    const term = search.trim().toLowerCase();
    return merged.filter((transaction) => {
      if (!matchesLedgerFilter(transaction, ledgerFilter)) return false;
      if (view === "INCOME" && transaction.type !== "INCOME") return false;
      if (view === "EXPENSE" && transaction.type !== "EXPENSE") return false;
      if (!term) return true;
      return (
        transaction.description.toLowerCase().includes(term) ||
        (transaction.category?.name ?? "").toLowerCase().includes(term)
      );
    });
  }, [merged, ledgerFilter, view, search]);

  const income = rows
    .filter((row) => row.type === "INCOME")
    .reduce((acc, row) => acc + row.amount, 0);
  const expenses = rows
    .filter((row) => row.type === "EXPENSE")
    .reduce((acc, row) => acc + row.amount, 0);

  const reconcileAsCardPayment = async (transaction: Transaction) => {
    setBusyReconcileId(transaction.id);
    setReconcileError(null);
    setReconcileNotice(null);
    try {
      const data = await patchJson<{ ok: boolean; transaction: Transaction }>(
        `/api/transactions/${transaction.id}`,
        { type: "TRANSFER" },
      );
      setReconcileOverrides((current) => ({
        ...current,
        [transaction.id]: {
          type: data.transaction.type,
          statementId: data.transaction.statementId ?? null,
          isReimbursable: data.transaction.isReimbursable,
          reimbursementStatus: data.transaction.reimbursementStatus,
          notes: data.transaction.notes ?? null,
        },
      }));
      setReconcileNotice(t("table.reconcileNotice"));
      router.refresh();
    } catch (err) {
      setReconcileError(err instanceof ApiError ? err.message : t("table.reconcileError"));
    } finally {
      setBusyReconcileId(null);
    }
  };

  return (
    <div className="space-y-3">
      <MoneyColorLegend testId="ledger-money-legend" />
      <div className="space-y-2">
        <div
          className="flex flex-wrap items-center gap-1.5"
          role="group"
          aria-label={t("table.filter.group")}
        >
          {LEDGER_FILTER_KEYS.map((filter) => (
            <button
              key={filter.value}
              type="button"
              aria-pressed={ledgerFilter === filter.value}
              data-testid={`ledger-filter-${filter.value.toLowerCase()}`}
              onClick={() => setLedgerFilter(filter.value)}
              className={cn(
                "rounded-full border px-2.5 py-1 text-[10px] transition",
                ledgerFilter === filter.value
                  ? "border-primary bg-primary/10 font-medium text-primary"
                  : "border-border text-muted-foreground hover:border-primary/40",
              )}
            >
              {t(filter.key)}
            </button>
          ))}
        </div>

        <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex flex-wrap items-center gap-2">
            <Select
              value={view}
              onChange={(event) => setView(event.target.value as View)}
              aria-label={t("table.filter.typeAria")}
              className="h-8 w-auto text-[11px]"
            >
              <option value="ALL">{t("table.filter.typeAll")}</option>
              <option value="INCOME">{t("table.filter.income")}</option>
              <option value="EXPENSE">{t("table.filter.expense")}</option>
            </Select>
            <div className="relative">
              <Search className="pointer-events-none absolute left-2.5 top-1/2 size-3.5 -translate-y-1/2 text-muted-foreground" />
              <Input
                value={search}
                onChange={(event) => setSearch(event.target.value)}
                placeholder={t("table.searchPlaceholder")}
                aria-label={t("table.searchAria")}
                className="h-8 w-56 pl-8 text-[11px]"
              />
            </div>
          </div>
          <span className="text-[10px] text-muted-foreground">
            {t("table.count", { count: rows.length })}
          </span>
        </div>
      </div>

      {reconcileNotice ? (
        <Alert variant="success" data-testid="reconcile-notice" className="py-2 text-[11px]">
          {reconcileNotice}
        </Alert>
      ) : null}
      {reconcileError ? (
        <Alert variant="destructive" data-testid="reconcile-error" className="py-2 text-[11px]">
          {reconcileError}
        </Alert>
      ) : null}

      <div className="scroll-thin max-h-[520px] overflow-auto rounded-xl border">
        <table className="w-full min-w-[980px] text-left text-xs">
          <thead className="sticky top-0 bg-muted/90 backdrop-blur">
            <tr className="text-[10px] uppercase tracking-wider text-muted-foreground">
              <th className="px-3 py-2.5 font-medium">{t("common.date")}</th>
              <th className="px-3 py-2.5 font-medium">{t("common.description")}</th>
              <th className="px-3 py-2.5 font-medium">{t("common.category")}</th>
              <th className="px-3 py-2.5 font-medium">{t("common.type")}</th>
              <th className="px-3 py-2.5 font-medium">{t("table.reimbursed")}</th>
              <th className="px-3 py-2.5 text-right font-medium">{t("common.value")}</th>
              <th className="px-3 py-2.5 text-right font-medium">{t("common.actions")}</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((transaction) => {
              const badge = reconciliationBadge(transaction);
              const canReconcile = canReconcileAsCardPayment(transaction);
              return (
                <tr
                  key={transaction.id}
                  className={cn(
                    "border-t",
                    transaction.type === "TRANSFER" && "bg-blue-50/40 dark:bg-blue-500/5",
                  )}
                  data-testid={`ledger-row-${transaction.id}`}
                  data-amount-tone={transaction.type === "TRANSFER" ? "transfer" : undefined}
                >
                  <td className="whitespace-nowrap px-3 py-2.5 text-muted-foreground">
                    {formatDate(transaction.occurredAt)}
                  </td>
                  <td className="max-w-[260px] px-3 py-2.5">
                    <p className="truncate font-medium">{transaction.description}</p>
                    {transaction.merchant ? (
                      <p className="truncate text-[10px] text-muted-foreground">{transaction.merchant}</p>
                    ) : null}
                  </td>
                  <td className="whitespace-nowrap px-3 py-2.5">
                    <CategoryMenu
                      categories={categories}
                      value={transaction.category}
                      onSelect={(category) => quickEdit.reassign(transaction, category)}
                      testId={`bank-category-${transaction.id}`}
                      transactionType={transaction.type}
                    />
                  </td>
                  <td className="px-3 py-2.5">
                    <div className="flex flex-col items-start gap-1">
                      <AmountTypeBadge type={transaction.type} testId={`ledger-type-${transaction.id}`} />
                      {transaction.manualTypeOverride ? (
                        <Badge
                          variant="outline"
                          className="text-[9px] font-medium"
                          data-testid={`ledger-manual-type-${transaction.id}`}
                        >
                          {t("transactions.manualTypeBadge")}
                        </Badge>
                      ) : null}
                      {transaction.manualAmountOverride ? (
                        <Badge
                          variant="warning"
                          className="text-[9px] font-medium"
                          data-testid={`ledger-manual-amount-${transaction.id}`}
                        >
                          {t("transactions.manualAmountBadge")}
                        </Badge>
                      ) : null}
                      {badge ? (
                        <Badge
                          variant={badge.kind === "card" ? "default" : "secondary"}
                          className={cn(
                            "max-w-[220px] whitespace-normal text-left text-[9px] leading-snug",
                            badge.kind === "card"
                              ? "money-surface-transfer money-transfer"
                              : "money-surface-transfer money-transfer",
                          )}
                          data-testid={`reconciled-badge-${transaction.id}`}
                          data-reconciliation={badge.kind}
                        >
                          {t(
                            badge.kind === "card"
                              ? "badge.cardReconciled"
                              : badge.kind === "cross-account"
                                ? "badge.crossAccountReconciled"
                                : "badge.salaryReconciled",
                          )}
                        </Badge>
                      ) : null}
                    </div>
                  </td>
                  <td className="px-3 py-2.5">
                    {transaction.isReimbursable ? (
                      <Badge variant="warning" className="text-[9px]">
                        {transaction.reimbursementStatus === "PENDING"
                          ? t("table.reimbursementPending")
                          : t("table.reimbursementReceived")}
                      </Badge>
                    ) : (
                      <span className="text-[10px] text-muted-foreground">—</span>
                    )}
                  </td>
                  <td className="whitespace-nowrap px-3 py-2.5 text-right">
                    <AmountValue
                      value={transaction.amount}
                      transactionType={transaction.type}
                      className="justify-end text-xs"
                    />
                  </td>
                  <td className="px-3 py-2.5 text-right">
                    {canReconcile ? (
                      <Button
                        type="button"
                        size="sm"
                        variant="outline"
                        className="h-auto max-w-[150px] whitespace-normal px-2 py-1 text-left text-[9px] leading-tight"
                        disabled={busyReconcileId === transaction.id}
                        onClick={() => void reconcileAsCardPayment(transaction)}
                        data-testid={`reconcile-card-payment-${transaction.id}`}
                      >
                        {busyReconcileId === transaction.id ? (
                          <Loader2 className="size-3 animate-spin" />
                        ) : (
                          <Link2 className="size-3" />
                        )}
                        {t("table.reconcileAction")}
                      </Button>
                    ) : (
                      <span className="text-[10px] text-muted-foreground">—</span>
                    )}
                  </td>
                </tr>
              );
            })}
            {rows.length === 0 ? (
              <tr>
                <td colSpan={7} className="px-3 py-10 text-center text-muted-foreground">
                  {t("table.empty")}
                </td>
              </tr>
            ) : null}
          </tbody>
          <tfoot className="sticky bottom-0 bg-muted/95 backdrop-blur">
            <tr className="border-t text-[11px]">
              <td colSpan={5} className="px-3 py-2.5 text-muted-foreground">
                {t("table.sumIncome")}
              </td>
              <td className="px-3 py-2.5 text-right">
                <AmountValue
                  value={income}
                  transactionType="INCOME"
                  className="justify-end text-xs"
                  testId="ledger-total-income"
                />
              </td>
              <td className="px-3 py-2.5" />
            </tr>
            <tr className="border-t text-[11px]">
              <td colSpan={5} className="px-3 py-2.5 text-muted-foreground">
                {t("table.sumExpenses")}
              </td>
              <td className="px-3 py-2.5 text-right">
                <AmountValue
                  value={expenses}
                  transactionType="EXPENSE"
                  className="justify-end text-xs"
                  testId="ledger-total-expenses"
                />
              </td>
              <td className="px-3 py-2.5" />
            </tr>
            <tr className="border-t text-[11px]">
              <td colSpan={5} className="px-3 py-2.5 font-medium">
                {t("table.net")}
              </td>
              <td className="px-3 py-2.5 text-right">
                <AmountValue
                  value={income - expenses}
                  mode="signed"
                  className="justify-end text-xs"
                  testId="ledger-net"
                />
              </td>
              <td className="px-3 py-2.5" />
            </tr>
          </tfoot>
        </table>
      </div>

      <CategoryEditToast
        notice={quickEdit.notice}
        memoized={quickEdit.memoized}
        busyAction={quickEdit.busyAction}
        error={quickEdit.error}
        onMemorize={() => void quickEdit.memorize()}
        onApplySame={() => void quickEdit.applyToSame()}
        onDismiss={quickEdit.dismissNotice}
      />
    </div>
  );
}
