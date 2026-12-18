"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import { BriefcaseBusiness, ListFilter, Loader2, User } from "lucide-react";
import { Alert } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Dialog } from "@/components/ui/dialog";
import { AmountValue } from "@/components/ui/amount-value";
import { CategoryChart } from "@/components/charts/category-chart";
import {
  CategoryEditToast,
  CategoryMenu,
  useCategoryQuickEdit,
} from "@/components/category-picker";
import { ApiError, patchJson, postJson } from "@/lib/client";
import { buildCategoryBreakdownFor } from "@/lib/finance";
import { normalizeMerchantKey } from "@/lib/categorizer";
import {
  buildCategoryDrilldown,
  paymentMethodForTransaction,
} from "@/lib/finance/work-expenses";
import { useI18n } from "@/lib/i18n/provider";
import type { Category, ReimbursementStatus, Transaction } from "@/lib/types";
import { cn } from "@/lib/utils";

type Override = { isReimbursable?: boolean; reimbursementStatus?: ReimbursementStatus };

const ALL = "__ALL__";

export function CategoryDrilldown({
  periodTransactions,
  periodLabel,
  categories,
}: {
  periodTransactions: Transaction[];
  periodLabel: string;
  categories: Category[];
}) {
  const router = useRouter();
  const { t, locale, formatDate, categoryName, paymentMethodLabel, formatCurrency } = useI18n();
  const [open, setOpen] = React.useState(false);
  const [selected, setSelected] = React.useState<string>(ALL);
  const [memorize, setMemorize] = React.useState(false);
  const [busyId, setBusyId] = React.useState<string | null>(null);
  const [error, setError] = React.useState<string | null>(null);
  const [notice, setNotice] = React.useState<string | null>(null);
  const [overrides, setOverrides] = React.useState<Record<string, Override>>({});
  const categoryEdit = useCategoryQuickEdit({ transactions: periodTransactions });

  // Remove cada ajuste de escopo somente quando o servidor devolve o mesmo estado.
  React.useEffect(() => {
    setOverrides((current) => {
      let changed = false;
      const next = { ...current };
      for (const transaction of periodTransactions) {
        const override = next[transaction.id];
        if (!override) continue;
        const scopeMatches =
          override.isReimbursable === undefined ||
          transaction.isReimbursable === override.isReimbursable;
        const statusMatches =
          override.reimbursementStatus === undefined ||
          transaction.reimbursementStatus === override.reimbursementStatus;
        if (scopeMatches && statusMatches) {
          delete next[transaction.id];
          changed = true;
        }
      }
      return changed ? next : current;
    });
  }, [periodTransactions]);

  const mergedTransactions = React.useMemo(
    () =>
      categoryEdit.merged.map((transaction) => {
        const override = overrides[transaction.id];
        return override ? { ...transaction, ...override } : transaction;
      }),
    [categoryEdit.merged, overrides],
  );

  const drilldown = React.useMemo(
    () => buildCategoryDrilldown(mergedTransactions, selected === ALL ? null : selected),
    [mergedTransactions, selected],
  );

  const chartSlices = React.useMemo(
    () =>
      buildCategoryBreakdownFor(
        mergedTransactions.filter((transaction) => transaction.type === "EXPENSE"),
        categories,
      ),
    [mergedTransactions, categories],
  );

  const categoryByName = React.useMemo(
    () => new Map(categories.map((category) => [category.name, category])),
    [categories],
  );
  const displayNameFor = React.useCallback(
    (name: string) => {
      const category = categoryByName.get(name);
      if (category) return categoryName(category);
      if (name === "Sem categoria") return locale === "en-US" ? "No category" : name;
      if (name === "Outras Receitas") return t("categoryNames.outras-receitas");
      if (name === "Outros") return t("categoryNames.outros");
      return name;
    },
    [categoryByName, categoryName, locale, t],
  );
  const localizedSlices = React.useMemo(
    () => chartSlices.map((item) => ({ ...item, name: displayNameFor(item.name) })),
    [chartSlices, displayNameFor],
  );
  const canonicalByDisplay = React.useMemo(
    () => new Map(chartSlices.map((item) => [displayNameFor(item.name), item.name])),
    [chartSlices, displayNameFor],
  );

  const chartTotal = React.useMemo(
    () => Number(chartSlices.reduce((acc, item) => acc + item.value, 0).toFixed(2)),
    [chartSlices],
  );

  const openWith = (category: string) => {
    setSelected(category);
    setError(null);
    setNotice(null);
    setOpen(true);
  };

  const toggleScope = async (transaction: Transaction) => {
    const next = !transaction.isReimbursable;
    setBusyId(transaction.id);
    setError(null);
    setNotice(null);
    try {
      await patchJson(`/api/transactions/${transaction.id}`, {
        isReimbursable: next,
        reimbursementStatus: next ? "PENDING" : "NONE",
      });
      if (memorize) {
        await postJson("/api/merchant-rules", {
          merchantKey: normalizeMerchantKey(transaction.merchant || transaction.description),
          categorySlug: transaction.category?.slug ?? "compras-outros",
          reimbursable: next,
        });
      }
      const override: Override = {
        isReimbursable: next,
        reimbursementStatus: next ? "PENDING" : "NONE",
      };
      setOverrides((current) => ({ ...current, [transaction.id]: override }));
      setNotice(next ? t("drilldown.professionalDone") : t("drilldown.personalDone"));
      router.refresh();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : t("drilldown.scopeError"));
    } finally {
      setBusyId(null);
    }
  };

  const selectedLabel = drilldown.categoryName
    ? displayNameFor(drilldown.categoryName)
    : t("drilldown.all");

  return (
    <>
      <div className="space-y-2">
        <div className="flex justify-end">
          <Button
            type="button"
            size="sm"
            variant="outline"
            className="h-8 gap-1.5 text-[11px]"
            onClick={() => openWith(ALL)}
            data-testid="category-drilldown-button"
          >
            <ListFilter className="size-3.5" /> {t("drilldown.trigger")}
          </Button>
        </div>
        <CategoryChart
          data={localizedSlices}
          onSelect={(name) => openWith(canonicalByDisplay.get(name) ?? name)}
        />
        {chartSlices.length > 0 ? (
          <p className="text-center text-[10px] text-muted-foreground">
            {t("drilldown.chartHint")}
          </p>
        ) : null}
      </div>

      <Dialog
        open={open}
        onOpenChange={(next) => {
          setOpen(next);
          if (!next) categoryEdit.dismissNotice();
        }}
        title={t("drilldown.dialogTitle")}
        description={t("drilldown.dialogDesc", { period: periodLabel })}
        className="sm:max-w-5xl"
      >
        <div className="space-y-4">
          <div className="grid gap-2 sm:grid-cols-4">
            <div className="rounded-xl border bg-muted/20 p-3">
              <p className="text-[10px] uppercase tracking-wider text-muted-foreground">
                {t("drilldown.chartTotal")}
              </p>
              <AmountValue
                value={chartTotal}
                transactionType="EXPENSE"
                className="mt-1 text-sm"
                testId="drilldown-chart-total"
              />
            </div>
            <div className="rounded-xl border bg-primary/5 p-3">
              <p className="text-[10px] uppercase tracking-wider text-muted-foreground">
                {t("drilldown.categoryTotal")}
              </p>
              <AmountValue
                value={drilldown.total}
                transactionType="EXPENSE"
                className="mt-1 text-sm"
                testId="drilldown-top-total"
              />
            </div>
            <div className="rounded-xl border bg-muted/20 p-3">
              <p className="text-[10px] uppercase tracking-wider text-muted-foreground">
                {t("drilldown.personalSubtotal")}
              </p>
              <AmountValue
                value={drilldown.personalTotal}
                transactionType="EXPENSE"
                className="mt-1 text-sm"
                testId="drilldown-top-personal"
              />
            </div>
            <div className="rounded-xl border bg-amber-500/5 p-3">
              <p className="text-[10px] uppercase tracking-wider text-muted-foreground">
                {t("drilldown.professionalSubtotal")}
              </p>
              <AmountValue
                value={drilldown.professionalTotal}
                transactionType="EXPENSE"
                className="mt-1 text-sm"
                testId="drilldown-top-professional"
              />
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-1.5">
            <button
              type="button"
              onClick={() => setSelected(ALL)}
              className={cn(
                "rounded-full border px-2.5 py-1 text-[11px] transition",
                selected === ALL
                  ? "border-primary bg-primary/10 font-medium text-primary"
                  : "border-border text-muted-foreground hover:border-primary/40",
              )}
            >
              {t("drilldown.all")}
            </button>
            {chartSlices.map((item) => (
              <button
                key={item.name}
                type="button"
                onClick={() => setSelected(item.name)}
                data-testid={`drilldown-filter-${item.name}`}
                className={cn(
                  "inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-[11px] transition",
                  selected === item.name
                    ? "border-primary bg-primary/10 font-medium text-primary"
                    : "border-border text-muted-foreground hover:border-primary/40",
                )}
              >
                <span className="size-2 rounded-full" style={{ backgroundColor: item.color }} />
                {displayNameFor(item.name)}
                <AmountValue
                  value={item.value}
                  transactionType="EXPENSE"
                  showSign={false}
                  className="text-[10px] font-medium"
                />
              </button>
            ))}
          </div>

          <div className="flex flex-wrap items-center justify-between gap-1 rounded-xl border bg-muted/20 px-3 py-2">
            <label className="inline-flex cursor-pointer items-center gap-2 text-[11px] text-muted-foreground">
              <input
                type="checkbox"
                checked={memorize}
                onChange={(event) => setMemorize(event.target.checked)}
                data-testid="drilldown-memorize-rule"
                className="size-3.5 accent-primary"
              />
              {t("drilldown.memorizeToggle")}
            </label>
            <span className="text-[10px] text-muted-foreground">
              {t("drilldown.rowsIn", { count: drilldown.rows.length, category: selectedLabel })}
            </span>
          </div>

          {error ? <Alert variant="destructive">{error}</Alert> : null}
          {notice ? <Alert variant="success">{notice}</Alert> : null}

          <div className="scroll-thin max-h-[380px] overflow-auto rounded-xl border">
            <table className="w-full min-w-[900px] text-left text-xs">
              <thead className="sticky top-0 bg-muted/90 backdrop-blur">
                <tr className="text-[10px] uppercase tracking-wider text-muted-foreground">
                  <th className="px-3 py-2.5 font-medium">{t("drilldown.date")}</th>
                  <th className="px-3 py-2.5 font-medium">{t("drilldown.merchant")}</th>
                  <th className="px-3 py-2.5 font-medium">{t("drilldown.category")}</th>
                  <th className="px-3 py-2.5 font-medium">{t("drilldown.paymentMethod")}</th>
                  <th className="px-3 py-2.5 font-medium">{t("drilldown.scopeHeader")}</th>
                  <th className="px-3 py-2.5 text-right font-medium">{t("drilldown.value")}</th>
                </tr>
              </thead>
              <tbody>
                {drilldown.rows.map((transaction) => {
                  const method = paymentMethodForTransaction(transaction);
                  const busy = busyId === transaction.id;
                  return (
                    <tr key={transaction.id} className="border-t" data-testid={`drilldown-row-${transaction.id}`}>
                      <td className="whitespace-nowrap px-3 py-2.5 text-muted-foreground">
                        {formatDate(transaction.occurredAt)}
                      </td>
                      <td className="max-w-[220px] px-3 py-2.5">
                        <p className="truncate font-medium">{transaction.description}</p>
                        {transaction.merchant ? (
                          <p className="truncate text-[10px] text-muted-foreground">
                            {transaction.merchant}
                          </p>
                        ) : null}
                      </td>
                      <td className="whitespace-nowrap px-3 py-2.5">
                        <CategoryMenu
                          categories={categories}
                          value={transaction.category}
                          onSelect={(category) => categoryEdit.reassign(transaction, category)}
                          testId={`drilldown-category-${transaction.id}`}
                          transactionType={transaction.type}
                        />
                      </td>
                      <td className="whitespace-nowrap px-3 py-2.5">
                        <Badge variant="outline" title={paymentMethodLabel(method, { description: true })}>
                          {paymentMethodLabel(method)}
                        </Badge>
                      </td>
                      <td className="px-3 py-2.5">
                        <button
                          type="button"
                          onClick={() => void toggleScope(transaction)}
                          disabled={busy}
                          data-testid={`scope-toggle-${transaction.id}`}
                          aria-label={t("drilldown.scopeToggleAria", { description: transaction.description })}
                          className="disabled:opacity-60"
                        >
                          {transaction.isReimbursable ? (
                            <Badge variant="warning" className="cursor-pointer">
                              {busy ? (
                                <Loader2 className="size-3 animate-spin" />
                              ) : (
                                <BriefcaseBusiness className="size-3" />
                              )}
                              {t("drilldown.professional")}
                            </Badge>
                          ) : (
                            <Badge variant="outline" className="cursor-pointer">
                              {busy ? <Loader2 className="size-3 animate-spin" /> : <User className="size-3" />}
                              {t("drilldown.personal")}
                            </Badge>
                          )}
                        </button>
                      </td>
                      <td className="whitespace-nowrap px-3 py-2.5 text-right">
                        <AmountValue
                          value={transaction.amount}
                          transactionType="EXPENSE"
                          className="justify-end text-xs"
                        />
                      </td>
                    </tr>
                  );
                })}
                {drilldown.rows.length === 0 ? (
                  <tr>
                    <td colSpan={6} className="px-3 py-10 text-center text-muted-foreground">
                      {t("drilldown.emptyCategory")}
                    </td>
                  </tr>
                ) : null}
              </tbody>
              <tfoot className="sticky bottom-0 bg-muted/95 backdrop-blur">
                <tr className="border-t text-[11px]">
                  <td colSpan={5} className="px-3 py-2 text-muted-foreground">
                    {t("drilldown.personalSubtotal")}
                  </td>
                  <td className="px-3 py-2 text-right">
                    <AmountValue
                      value={drilldown.personalTotal}
                      transactionType="EXPENSE"
                      className="justify-end text-xs"
                      testId="drilldown-personal-total"
                    />
                  </td>
                </tr>
                <tr className="border-t text-[11px]">
                  <td colSpan={5} className="px-3 py-2 text-muted-foreground">
                    {t("drilldown.professionalSubtotal")}
                  </td>
                  <td className="px-3 py-2 text-right">
                    <AmountValue
                      value={drilldown.professionalTotal}
                      transactionType="EXPENSE"
                      className="justify-end text-xs"
                      testId="drilldown-professional-total"
                    />
                  </td>
                </tr>
                <tr className="border-t text-[11px]">
                  <td colSpan={5} className="px-3 py-2 font-medium">
                    {t("drilldown.categoryTotalFull")}
                  </td>
                  <td className="px-3 py-2 text-right">
                    <AmountValue
                      value={drilldown.total}
                      transactionType="EXPENSE"
                      className="justify-end text-xs"
                      testId="drilldown-category-total"
                    />
                  </td>
                </tr>
              </tfoot>
            </table>
          </div>
          {selected === ALL ? (
            <p className="text-[10px] text-muted-foreground">
              {t("drilldown.chartVsCategories", {
                chart: formatCurrency(chartTotal),
                total: formatCurrency(drilldown.total),
              })}
            </p>
          ) : null}
        </div>
      </Dialog>

      <CategoryEditToast
        notice={categoryEdit.notice}
        memoized={categoryEdit.memoized}
        busyAction={categoryEdit.busyAction}
        error={categoryEdit.error}
        onMemorize={() => void categoryEdit.memorize()}
        onApplySame={() => void categoryEdit.applyToSame()}
        onDismiss={categoryEdit.dismissNotice}
      />
    </>
  );
}
