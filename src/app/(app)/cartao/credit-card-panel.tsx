"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  ArrowLeft,
  CalendarRange,
  CreditCard,
  ReceiptText,
  ShieldCheck,
  Wallet,
} from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Progress } from "@/components/ui/progress";
import { AmountValue, MoneyColorLegend } from "@/components/ui/amount-value";
import { CategoryChart } from "@/components/charts/category-chart";
import { CardStatementsChart } from "@/components/charts/card-statements-chart";
import {
  CategoryEditToast,
  CategoryMenu,
  useCategoryQuickEdit,
} from "@/components/category-picker";
import { useI18n } from "@/lib/i18n/provider";
import { usePrivacy } from "@/components/privacy/privacy-provider";
import { monthFullLabelForLocale } from "@/lib/i18n";
import type { Locale } from "@/lib/i18n/config";
import type { Category, CreditCardStatement, Transaction } from "@/lib/types";
import { cn } from "@/lib/utils";

function statementLabel(statement: CreditCardStatement, locale: Locale) {
  const [year, month] = statement.referenceMonth.split("-").map(Number);
  return new Intl.DateTimeFormat(locale, { month: "short", year: "2-digit" }).format(
    new Date(year, month - 1, 1, 12),
  );
}

export function CreditCardPanel({
  statements,
  selected,
  transactions,
  categories: allCategories,
  emptyMessage,
  periodMonth,
}: {
  statements: CreditCardStatement[];
  selected: CreditCardStatement | null;
  transactions: Transaction[];
  categories: Category[];
  emptyMessage?: string;
  periodMonth?: string | null;
}) {
  const router = useRouter();
  const { t, locale, formatDate, formatPercent, categoryName } = useI18n();
  const { formatMoney } = usePrivacy();
  const quickEdit = useCategoryQuickEdit({ transactions });
  const mergedTransactions = quickEdit.merged;

  if (!selected) {
    return (
      <div className="space-y-6">
        <Header />
        <Card data-testid="card-empty">
          <CardContent className="flex flex-col items-center gap-3 p-10 text-center">
            <span className="flex size-12 items-center justify-center rounded-2xl bg-primary/10 text-primary">
              <CreditCard className="size-6" />
            </span>
            <div>
              <p className="font-semibold" data-testid="card-empty-title">
                {periodMonth
                  ? t("card.emptyTitleMonth", { month: monthFullLabelForLocale(periodMonth, locale) })
                  : t("card.emptyTitle")}
              </p>
              <p className="mt-1 text-sm text-muted-foreground" data-testid="card-empty-message">
                {emptyMessage ?? t("card.emptyMessage")}
              </p>
            </div>
            <Button asChild>
              <Link href="/importar">
                {t("card.import")} <ReceiptText className="size-4" />
              </Link>
            </Button>
          </CardContent>
        </Card>
      </div>
    );
  }

  const categoryMap = new Map<string, { name: string; value: number; color: string }>();
  for (const transaction of mergedTransactions) {
    const name = transaction.category ? categoryName(transaction.category) : t("category.menu.none");
    const current = categoryMap.get(name) ?? {
      name,
      value: 0,
      color: transaction.category?.color ?? "#94a3b8",
    };
    current.value += transaction.amount;
    categoryMap.set(name, current);
  }
  const categorySlices = Array.from(categoryMap.values()).sort((a, b) => b.value - a.value);
  const purchasesTotal = mergedTransactions.reduce((acc, transaction) => acc + transaction.amount, 0);
  const categoryBase = purchasesTotal > 0 ? purchasesTotal : selected.totalPurchasesAmount;
  const limitTotal = selected.creditLimitTotal ?? 0;
  const limitUsed = selected.creditLimitUsed ?? selected.totalInvoiceAmount;
  const limitAvailable =
    selected.creditLimitAvailable ?? Math.max(0, limitTotal - limitUsed);
  const limitUsage = limitTotal > 0 ? Math.min(100, (limitUsed / limitTotal) * 100) : 0;
  const selectedLabel = statementLabel(selected, locale);

  const history = [...statements].reverse().map((statement) => ({
    label: statementLabel(statement, locale),
    totalInvoiceAmount: statement.totalInvoiceAmount,
    totalPurchasesAmount: statement.totalPurchasesAmount,
  }));

  return (
    <div className="space-y-6">
      <Header />

      <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
        <div className="flex flex-wrap items-center gap-2">
          <span className="text-[11px] font-medium uppercase tracking-wider text-muted-foreground">
            {t("card.invoices")}
          </span>
          {statements.map((statement) => (
            <button
              key={statement.id}
              type="button"
              onClick={() => router.push(`/cartao?statement=${statement.id}`)}
              className={cn(
                "rounded-full border px-3 py-1.5 text-[11px] transition",
                statement.id === selected.id
                  ? "border-primary bg-primary/10 font-medium text-primary"
                  : "border-border text-muted-foreground hover:border-primary/40",
              )}
            >
              {statementLabel(statement, locale)}
            </button>
          ))}
        </div>
        <div className="flex gap-2">
          <Button
            type="button"
            variant="outline"
            size="sm"
            disabled={!statements[0] || statements[0].id === selected.id}
            onClick={() => statements[0] && router.push(`/cartao?statement=${statements[0].id}`)}
          >
            {t("card.currentInvoice")}
          </Button>
          <Button
            type="button"
            variant="outline"
            size="sm"
            disabled={!statements[1]}
            onClick={() => statements[1] && router.push(`/cartao?statement=${statements[1].id}`)}
          >
            {t("card.previousInvoice")}
          </Button>
        </div>
      </div>

      <MoneyColorLegend testId="card-money-legend" />

      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <Card className="p-4">
          <div className="flex items-center gap-2 text-[10px] uppercase tracking-wider text-muted-foreground">
            <ReceiptText className="size-3.5 text-primary" /> {t("card.totalInvoice")}
          </div>
          <AmountValue
            value={selected.totalInvoiceAmount}
            transactionType="EXPENSE"
            className="mt-1.5 text-lg"
          />
          <p className="mt-0.5 flex flex-wrap items-center gap-1 text-[10px] text-muted-foreground">
            {t("card.purchases")}{" "}
            <AmountValue value={selected.totalPurchasesAmount} transactionType="EXPENSE" className="text-[10px]" />
            · {t("card.chargesLabel")}{" "}
            <AmountValue value={selected.chargesAmount} transactionType="EXPENSE" className="text-[10px]" />
          </p>
        </Card>
        <Card className="p-4">
          <div className="flex items-center gap-2 text-[10px] uppercase tracking-wider text-muted-foreground">
            <Wallet className="size-3.5 text-amber-500" /> {t("card.limitUsed")}
          </div>
          <AmountValue value={limitUsed} mode="debt" className="mt-1.5 text-lg" />
          <Progress value={limitUsage} className="mt-2 h-1.5" indicatorClassName="bg-amber-500" />
          <p className="mt-1 text-[10px] text-muted-foreground">
            {t("card.limitUsedPercent", { percent: formatPercent(limitUsage / 100) })}
          </p>
        </Card>
        <Card className="p-4">
          <div className="flex items-center gap-2 text-[10px] uppercase tracking-wider text-muted-foreground">
            <ShieldCheck className="size-3.5 text-emerald-600" /> {t("card.limitAvailable")}
          </div>
          <AmountValue value={limitAvailable} mode="signed" className="mt-1.5 text-lg" />
          <p className="text-[10px] text-muted-foreground">
            {t("card.limitOf", {
              value: formatMoney(limitTotal),
            })}
          </p>
        </Card>
        <Card className="p-4">
          <div className="flex items-center gap-2 text-[10px] uppercase tracking-wider text-muted-foreground">
            <CalendarRange className="size-3.5 text-sky-500" /> {t("card.cycleDates")}
          </div>
          <p className="mt-1 text-[11px] text-muted-foreground">
            {t("card.opening")}{" "}
            <strong className="text-foreground">{formatDate(selected.openingDate)}</strong>
          </p>
          <p className="text-[11px] text-muted-foreground">
            {t("card.closing")}{" "}
            <strong className="text-foreground">{formatDate(selected.closingDate)}</strong>
          </p>
          <p className="text-[11px] text-muted-foreground">
            {t("card.due")}{" "}
            <strong className="text-foreground">{formatDate(selected.dueDate)}</strong>
          </p>
        </Card>
      </div>

      <Card data-testid="card-statement-info">
        <CardHeader className="pb-2">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <CardTitle className="text-base">{t("card.infoTitle")}</CardTitle>
            <Badge variant="outline" className="text-[9px]">
              {t("card.infoBadge")}
            </Badge>
          </div>
          <CardDescription>{t("card.infoDesc")}</CardDescription>
        </CardHeader>
        <CardContent className="grid gap-x-6 gap-y-2 text-[11px] sm:grid-cols-2 lg:grid-cols-4">
          <div className="flex items-center justify-between gap-2">
            <span className="text-muted-foreground">{t("card.infoNextInvoice")}</span>
            <strong className="tabular-nums" data-testid="card-info-next-invoice">
              {selected.nextInvoiceAmount == null ? "—" : formatMoney(selected.nextInvoiceAmount)}
            </strong>
          </div>
          <div className="flex items-center justify-between gap-2">
            <span className="text-muted-foreground">{t("card.infoOtherInvoices")}</span>
            <strong className="tabular-nums" data-testid="card-info-other-invoices">
              {selected.otherInvoicesAmount == null
                ? "—"
                : formatMoney(selected.otherInvoicesAmount)}
            </strong>
          </div>
          <div className="flex items-center justify-between gap-2">
            <span className="text-muted-foreground">{t("card.infoFutureTotal")}</span>
            <strong className="tabular-nums" data-testid="card-info-future-total">
              {selected.futureInstallmentsTotal == null
                ? "—"
                : formatMoney(selected.futureInstallmentsTotal)}
            </strong>
          </div>
          <div className="flex items-center justify-between gap-2">
            <span className="text-muted-foreground">{t("card.infoDeclaredPurchases")}</span>
            <strong className="tabular-nums" data-testid="card-info-declared-purchases">
              {selected.declaredPurchasesTotal == null
                ? "—"
                : formatMoney(selected.declaredPurchasesTotal)}
            </strong>
          </div>
          <div className="flex items-center justify-between gap-2">
            <span className="text-muted-foreground">{t("card.infoPreviousInvoice")}</span>
            <strong className="tabular-nums" data-testid="card-info-previous-invoice">
              {selected.previousInvoiceTotal == null
                ? "—"
                : formatMoney(selected.previousInvoiceTotal)}
            </strong>
          </div>
          <div className="flex items-center justify-between gap-2">
            <span className="text-muted-foreground">{t("card.infoLastPayment")}</span>
            <strong className="tabular-nums" data-testid="card-info-last-payment">
              {selected.lastPaymentAmount == null
                ? "—"
                : `${formatMoney(selected.lastPaymentAmount)}${
                    selected.lastPaymentDate
                      ? ` · ${formatDate(
                          /^\d{4}-\d{2}-\d{2}$/.test(selected.lastPaymentDate)
                            ? `${selected.lastPaymentDate}T12:00:00.000Z`
                            : selected.lastPaymentDate,
                        )}`
                      : ""
                  }`}
            </strong>
          </div>
          <div className="flex items-center justify-between gap-2">
            <span className="text-muted-foreground">{t("card.infoFinancedBalance")}</span>
            <strong className="tabular-nums" data-testid="card-info-financed">
              {selected.financedBalance == null ? "—" : formatMoney(selected.financedBalance)}
            </strong>
          </div>
          <div className="flex items-center justify-between gap-2">
            <span className="text-muted-foreground">{t("card.infoCharges")}</span>
            <strong className="tabular-nums" data-testid="card-info-charges">
              {formatMoney(selected.chargesAmount)}
            </strong>
          </div>
        </CardContent>
      </Card>

      <div className="grid gap-4 lg:grid-cols-[1fr_1fr]">
        <Card>
          <CardHeader className="pb-2">
            <CardTitle className="text-base">{t("card.byCategory")}</CardTitle>
            <CardDescription>{t("card.byCategoryDesc", { period: selectedLabel })}</CardDescription>
          </CardHeader>
          <CardContent>
            <CategoryChart data={categorySlices} />
            {categorySlices.length > 0 ? (
              <div className="mt-3 space-y-1.5">
                {categorySlices.map((category) => (
                  <div
                    key={category.name}
                    className="flex items-center justify-between gap-2 text-[11px]"
                  >
                    <span className="inline-flex items-center gap-1.5 text-muted-foreground">
                      <span
                        className="size-2 rounded-full"
                        style={{ backgroundColor: category.color }}
                      />
                      {category.name}
                    </span>
                    <span className="inline-flex items-center gap-1">
                      <AmountValue value={category.value} transactionType="EXPENSE" className="text-[11px]" />
                      <span className="text-muted-foreground">
                        ({categoryBase > 0 ? formatPercent(category.value / categoryBase, 0) : "0%"})
                      </span>
                    </span>
                  </div>
                ))}
              </div>
            ) : null}
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="pb-2">
            <CardTitle className="text-base">{t("card.history")}</CardTitle>
            <CardDescription>{t("card.historyDesc")}</CardDescription>
          </CardHeader>
          <CardContent>
            <CardStatementsChart data={history} />
          </CardContent>
        </Card>
      </div>

      <Card>
        <CardHeader className="flex-row items-start justify-between space-y-0">
          <div>
            <CardTitle>{t("card.detailedTitle")}</CardTitle>
            <CardDescription>
              {formatDate(selected.openingDate)} — {formatDate(selected.closingDate)} ·{" "}
              {t("card.purchasesCount", { count: mergedTransactions.length })}
            </CardDescription>
          </div>
          <Badge variant="outline">{selectedLabel}</Badge>
        </CardHeader>
        <CardContent>
          <MoneyColorLegend className="mb-2" testId="card-detail-money-legend" />
          <div className="scroll-thin max-h-[560px] overflow-auto rounded-xl border">
            <table className="w-full min-w-[900px] text-left text-xs">
              <thead className="sticky top-0 bg-muted/90 backdrop-blur">
                <tr className="text-[10px] uppercase tracking-wider text-muted-foreground">
                  <th className="px-3 py-2.5 font-medium">{t("common.date")}</th>
                  <th className="px-3 py-2.5 font-medium">{t("drilldown.merchant")}</th>
                  <th className="px-3 py-2.5 font-medium">{t("card.city")}</th>
                  <th className="px-3 py-2.5 font-medium">{t("card.installment")}</th>
                  <th className="px-3 py-2.5 font-medium">{t("common.category")}</th>
                  <th className="px-3 py-2.5 font-medium">{t("card.reimbursement")}</th>
                  <th className="px-3 py-2.5 text-right font-medium">{t("common.value")}</th>
                </tr>
              </thead>
              <tbody>
                {mergedTransactions.map((transaction) => (
                  <tr key={transaction.id} className="border-t">
                    <td className="whitespace-nowrap px-3 py-2.5 text-muted-foreground">
                      {formatDate(transaction.occurredAt)}
                    </td>
                    <td className="max-w-[260px] px-3 py-2.5">
                      <p className="truncate font-medium">{transaction.description}</p>
                    </td>
                    <td className="whitespace-nowrap px-3 py-2.5 text-muted-foreground">
                      {transaction.city ?? "—"}
                    </td>
                    <td className="whitespace-nowrap px-3 py-2.5 text-muted-foreground">
                      {transaction.installmentTotal
                        ? `${transaction.installmentCurrent ?? 1}/${transaction.installmentTotal}`
                        : t("card.cash")}
                    </td>
                    <td className="whitespace-nowrap px-3 py-2.5">
                      <CategoryMenu
                        categories={allCategories}
                        value={transaction.category}
                        onSelect={(category) => quickEdit.reassign(transaction, category)}
                        testId={`card-category-${transaction.id}`}
                        transactionType={transaction.type}
                      />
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
                  </tr>
                ))}
                {mergedTransactions.length === 0 ? (
                  <tr>
                    <td colSpan={7} className="px-3 py-10 text-center text-muted-foreground">
                      {t("card.noPurchasesLinked")}
                    </td>
                  </tr>
                ) : null}
              </tbody>
              <tfoot className="sticky bottom-0 bg-muted/95 backdrop-blur">
                <tr className="border-t text-[11px]">
                  <td colSpan={6} className="px-3 py-2.5 font-medium">
                    {t("card.totalPurchasesShort")}
                  </td>
                  <td className="px-3 py-2.5 text-right">
                    <AmountValue
                      value={purchasesTotal || selected.totalPurchasesAmount}
                      transactionType="EXPENSE"
                      className="justify-end text-xs"
                      testId="card-total-purchases"
                    />
                  </td>
                </tr>
              </tfoot>
            </table>
          </div>
          <p className="mt-2 text-[10px] text-muted-foreground">
            {t("card.totalChargesNote", {
              charges: formatMoney(selected.chargesAmount),
              total: formatMoney(selected.totalInvoiceAmount),
            })}
          </p>
        </CardContent>
      </Card>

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

function Header() {
  const { t } = useI18n();
  return (
    <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
      <div>
        <div className="flex flex-wrap items-center gap-2">
          <h1 className="text-2xl font-semibold tracking-tight sm:text-3xl">{t("card.title")}</h1>
          <Badge variant="success" className="gap-1">
            <CreditCard className="size-3" /> {t("card.invoiceBadge")}
          </Badge>
        </div>
        <p className="mt-1 max-w-2xl text-sm text-muted-foreground">{t("card.subtitle")}</p>
      </div>
      <div className="flex gap-2">
        <Button asChild variant="outline">
          <Link href="/dashboard">
            <ArrowLeft className="size-4" /> {t("card.backToAccount")}
          </Link>
        </Button>
        <Button asChild>
          <Link href="/importar">
            <ReceiptText className="size-4" /> {t("card.import")}
          </Link>
        </Button>
      </div>
    </div>
  );
}
