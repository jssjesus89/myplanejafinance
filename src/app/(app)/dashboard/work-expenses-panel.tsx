"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import {
  BriefcaseBusiness,
  Check,
  Download,
  FileText,
  HandCoins,
  Link2,
  Loader2,
  PiggyBank,
  Percent,
  RefreshCw,
  Wallet,
} from "lucide-react";
import { Alert } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Dialog } from "@/components/ui/dialog";
import { AmountValue, MoneyColorLegend } from "@/components/ui/amount-value";
import { CategoryChart } from "@/components/charts/category-chart";
import {
  CategoryEditToast,
  CategoryMenu,
  useCategoryQuickEdit,
} from "@/components/category-picker";
import { ApiError, patchJson } from "@/lib/client";
import { sanitizeDescription } from "@/lib/sanitizer";
import { effectiveTransactionScope } from "@/lib/finance/scope";
import { useI18n } from "@/lib/i18n/provider";
import { usePrivacy } from "@/components/privacy/privacy-provider";
import {
  buildReimbursementCsv,
  buildWorkExpensesSummary,
  paymentMethodForTransaction,
  reimbursementCreditCandidates,
} from "@/lib/finance/work-expenses";
import type { Category, ReimbursementStatus, Transaction } from "@/lib/types";
import { cn } from "@/lib/utils";

type Override = {
  isReimbursable?: boolean;
  reimbursementStatus?: ReimbursementStatus;
  notes?: string | null;
};

const round2 = (value: number) => Number(value.toFixed(2));

function escapeHtml(value: string) {
  return String(value ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function anonymizedDescription(description: string) {
  const sanitized = sanitizeDescription(description, { transactionContext: false }).text;
  return sanitized || description;
}

export function WorkExpensesPanel({
  periodTransactions,
  allTransactions,
  refundPocket,
  periodLabel,
  categories,
}: {
  periodTransactions: Transaction[];
  allTransactions: Transaction[];
  refundPocket: number;
  periodLabel: string;
  categories: Category[];
}) {
  const router = useRouter();
  const { t, locale, formatDate, formatPercent, categoryName, paymentMethodLabel } =
    useI18n();
  const { formatMoney: formatCurrency } = usePrivacy();
  const categoryEdit = useCategoryQuickEdit({ transactions: periodTransactions });
  const [overrides, setOverrides] = React.useState<Record<string, Override>>({});
  const [pocket, setPocket] = React.useState(refundPocket);
  const [busyId, setBusyId] = React.useState<string | null>(null);
  const [error, setError] = React.useState<string | null>(null);
  const [notice, setNotice] = React.useState<string | null>(null);
  const [exportOpen, setExportOpen] = React.useState(false);
  const [linkOpen, setLinkOpen] = React.useState(false);
  const [selectedCreditId, setSelectedCreditId] = React.useState<string>("");
  const [selectedExpenseIds, setSelectedExpenseIds] = React.useState<string[]>([]);
  const [linking, setLinking] = React.useState(false);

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
        const notesMatches =
          override.notes === undefined || (transaction.notes ?? null) === (override.notes ?? null);
        if (scopeMatches && statusMatches && notesMatches) {
          delete next[transaction.id];
          changed = true;
        }
      }
      return changed ? next : current;
    });
  }, [periodTransactions]);

  React.useEffect(() => {
    setPocket(refundPocket);
  }, [refundPocket]);

  const applyOverrides = React.useCallback(
    (list: Transaction[]) =>
      list.map((transaction) => {
        const override = overrides[transaction.id];
        return override ? { ...transaction, ...override } : transaction;
      }),
    [overrides],
  );

  const mergedPeriod = React.useMemo(
    () => applyOverrides(categoryEdit.merged),
    [applyOverrides, categoryEdit.merged],
  );
  const mergedAll = React.useMemo(
    () => applyOverrides(allTransactions),
    [applyOverrides, allTransactions],
  );

  const summary = React.useMemo(
    () => buildWorkExpensesSummary(mergedPeriod, new Date(), locale),
    [mergedPeriod, locale],
  );
  const workTransactions = summary.transactions;
  const chartData = summary.byCategory.map((item) => ({
    name: item.name,
    value: item.value,
    color: item.color ?? "#94a3b8",
  }));

  const creditCandidates = React.useMemo(
    () => reimbursementCreditCandidates(mergedAll),
    [mergedAll],
  );
  const creditsWithAvailability = React.useMemo(
    () =>
      creditCandidates
        .map((credit) => {
          const marker = `Reembolso vinculado ao crédito ${credit.id}`;
          const used = mergedAll
            .filter(
              (transaction) =>
                transaction.isReimbursable &&
                transaction.reimbursementStatus === "RECEIVED" &&
                (transaction.notes ?? "").includes(marker),
            )
            .reduce((acc, transaction) => acc + transaction.amount, 0);
          return { credit, available: round2(Math.max(0, credit.amount - used)) };
        })
        .filter((item) => item.available > 0.005),
    [creditCandidates, mergedAll],
  );
  const pendingWork = workTransactions.filter(
    (transaction) => transaction.reimbursementStatus === "PENDING",
  );
  const selectedCredit =
    creditsWithAvailability.find((item) => item.credit.id === selectedCreditId) ??
    creditsWithAvailability[0] ??
    null;
  const selectedTotal = round2(
    pendingWork
      .filter((transaction) => selectedExpenseIds.includes(transaction.id))
      .reduce((acc, transaction) => acc + transaction.amount, 0),
  );

  React.useEffect(() => {
    if (!linkOpen) return;
    if (!creditsWithAvailability.some((item) => item.credit.id === selectedCreditId)) {
      setSelectedCreditId(creditsWithAvailability[0]?.credit.id ?? "");
    }
  }, [linkOpen, creditsWithAvailability, selectedCreditId]);

  const confirmReceipt = async (transaction: Transaction) => {
    setBusyId(transaction.id);
    setError(null);
    setNotice(null);
    try {
      // O servidor faz o update condicional PENDING→RECEIVED e credita o
      // RefundPocket atomicamente (sem duplo crédito no cliente).
      const data = await patchJson<{
        transaction?: Transaction;
        pocketBalance?: number;
        pocketCredited?: boolean;
      }>(`/api/transactions/${transaction.id}`, {
        reimbursementStatus: "RECEIVED",
      });
      if (typeof data.pocketBalance === "number") {
        setPocket(data.pocketBalance);
      }
      setOverrides((current) => ({
        ...current,
        [transaction.id]: {
          ...current[transaction.id],
          isReimbursable: true,
          reimbursementStatus: "RECEIVED",
        },
      }));
      setNotice(t("work.receiptConfirmed", { value: formatCurrency(transaction.amount) }));
      router.refresh();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : t("work.receiptError"));
    } finally {
      setBusyId(null);
    }
  };

  const toggleToPersonal = async (transaction: Transaction) => {
    const alreadyReceived = transaction.reimbursementStatus === "RECEIVED";
    if (
      alreadyReceived &&
      !window.confirm(
        t("scope.reverse.confirmMessage", { value: formatCurrency(transaction.amount) }),
      )
    ) {
      return;
    }
    setBusyId(transaction.id);
    setError(null);
    setNotice(null);
    try {
      // Estorno atômico no servidor: o PATCH reverte o RefundPocket dentro da
      // mesma transação e devolve o saldo atualizado (sem duplo estorno aqui).
      const data = await patchJson<{
        transaction?: Transaction;
        pocketBalance?: number;
        pocketReversed?: boolean;
      }>(`/api/transactions/${transaction.id}`, {
        scope: "PERSONAL",
        ...(alreadyReceived ? { confirmReversePocket: true } : {}),
      });
      if (typeof data.pocketBalance === "number") {
        setPocket(data.pocketBalance);
      }
      setOverrides((current) => ({
        ...current,
        [transaction.id]: {
          ...current[transaction.id],
          isReimbursable: false,
          reimbursementStatus: "NONE",
        },
      }));
      setNotice(alreadyReceived ? t("scope.reverse.personalDone") : t("work.personalDone"));
      router.refresh();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : t("work.reclassifyError"));
    } finally {
      setBusyId(null);
    }
  };

  const selectedRowsForExport = React.useMemo(
    () =>
      workTransactions.map((transaction) => ({
        ...transaction,
        description: anonymizedDescription(transaction.description),
      })),
    [workTransactions],
  );

  const downloadCsv = () => {
    const csv = buildReimbursementCsv(selectedRowsForExport, { periodLabel, locale });
    const blob = new Blob([`\uFEFF${csv}`], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement("a");
    anchor.href = url;
    anchor.download = `${t("work.csvFilePrefix")}-${periodLabel
      .normalize("NFD")
      .replace(/[\u0300-\u036f]/g, "")
      .replace(/[^a-zA-Z0-9]+/g, "-")
      .toLowerCase()}.csv`;
    document.body.appendChild(anchor);
    anchor.click();
    anchor.remove();
    URL.revokeObjectURL(url);
  };

  const openPdfReport = () => {
    const win = window.open("", "_blank", "width=920,height=720");
    if (!win) {
      setError(t("work.pdfPopups"));
      return;
    }
    const rowsHtml = selectedRowsForExport
      .map((transaction) => {
        const method = paymentMethodForTransaction(transaction);
        const status =
          transaction.reimbursementStatus === "RECEIVED"
            ? t("reimbursementStatus.RECEIVED")
            : transaction.reimbursementStatus === "REJECTED"
              ? t("reimbursementStatus.REJECTED")
              : t("reimbursementStatus.PENDING");
        const category = transaction.category
          ? categoryName(transaction.category)
          : t("category.menu.none");
        return `<tr>
          <td>${escapeHtml(formatDate(transaction.occurredAt))}</td>
          <td>${escapeHtml(transaction.description)}</td>
          <td>${escapeHtml(category)}</td>
          <td>${escapeHtml(paymentMethodLabel(method))}</td>
          <td>${escapeHtml(status)}</td>
          <td class="num out">− ${escapeHtml(formatCurrency(transaction.amount))}</td>
        </tr>`;
      })
      .join("");
    const generatedAt = new Date().toLocaleString(locale === "en-US" ? "en-US" : "pt-BR");
    const html = `<!doctype html><html lang="${locale === "en-US" ? "en" : "pt-BR"}"><head><meta charset="utf-8" />
      <title>${escapeHtml(t("work.pdfTitle"))}</title>
      <style>
        html, body { -webkit-print-color-adjust: exact !important; print-color-adjust: exact !important; }
        body { font-family: Arial, Helvetica, sans-serif; margin: 32px; color: #0f172a; }
        h1 { font-size: 18px; margin: 0 0 4px; }
        p { font-size: 11px; color: #475569; margin: 4px 0; }
        table { width: 100%; border-collapse: collapse; margin-top: 16px; font-size: 11px; }
        th, td { border-bottom: 1px solid #e2e8f0; padding: 6px 8px; text-align: left; }
        th { background: #f1f5f9; text-transform: uppercase; font-size: 9px; letter-spacing: .04em; }
        .num { text-align: right; white-space: nowrap; font-variant-numeric: tabular-nums; font-weight: 600; }
        tfoot td { font-weight: bold; }
        .in { color: #065f46; }
        .out { color: #991b1b; }
        .pend { color: #92400e; }
        .note { margin-top: 18px; font-size: 10px; color: #64748b; }
        .legend { margin-top: 8px; font-size: 10px; color: #334155; }
      </style></head><body>
      <h1>${escapeHtml(t("work.pdfTitle"))}</h1>
      <p>${escapeHtml(t("work.pdfPeriod", { period: periodLabel, date: generatedAt }))}</p>
      <p>${escapeHtml(t("work.pdfAnonymized"))}</p>
      <table>
        <thead><tr><th>${escapeHtml(t("common.date"))}</th><th>${escapeHtml(t("drilldown.merchant"))}</th><th>${escapeHtml(t("common.category"))}</th><th>${escapeHtml(t("drilldown.paymentMethod"))}</th><th>${escapeHtml(t("common.status"))}</th><th class="num">${escapeHtml(t("common.value"))}</th></tr></thead>
        <tbody>${rowsHtml || `<tr><td colspan="6">${escapeHtml(t("work.pdfNone"))}</td></tr>`}</tbody>
        <tfoot>
          <tr><td colspan="5">${escapeHtml(t("common.total"))}</td><td class="num out">− ${escapeHtml(formatCurrency(summary.total))}</td></tr>
          <tr><td colspan="5">${escapeHtml(t("reimbursementStatus.PENDING"))}</td><td class="num pend">${escapeHtml(formatCurrency(summary.pending))}</td></tr>
          <tr><td colspan="5">${escapeHtml(t("reimbursementStatus.RECEIVED"))}</td><td class="num in">+ ${escapeHtml(formatCurrency(summary.received))}</td></tr>
        </tfoot>
      </table>
      <p class="legend">${escapeHtml(t("refunds.pdfNote"))}</p>
      <p class="note">${escapeHtml(t("work.pdfFooter"))}</p>
      </body></html>`;
    win.document.open();
    win.document.write(html);
    win.document.close();
    win.focus();
    setTimeout(() => {
      try {
        win.print();
      } catch {
        // Alguns navegadores bloqueiam print automático; o usuário pode usar Ctrl+P.
      }
    }, 250);
  };

  const toggleExpenseSelection = (id: string) => {
    setSelectedExpenseIds((current) =>
      current.includes(id) ? current.filter((item) => item !== id) : [...current, id],
    );
  };

  const linkReimbursement = async () => {
    if (!selectedCredit) return;
    if (selectedExpenseIds.length === 0) return;
    if (selectedTotal > selectedCredit.available + 0.005) {
      setError(t("work.exceedsCredit"));
      return;
    }
    setLinking(true);
    setError(null);
    setNotice(null);
    try {
      const marker = `Reembolso vinculado ao crédito ${selectedCredit.credit.id}`;
      let latestPocketBalance: number | undefined;
      for (const id of selectedExpenseIds) {
        const data = await patchJson<{
          transaction?: Transaction;
          pocketBalance?: number;
        }>(`/api/transactions/${id}`, {
          reimbursementStatus: "RECEIVED",
          notes: marker,
        });
        if (typeof data.pocketBalance === "number") {
          latestPocketBalance = data.pocketBalance;
        }
      }
      if (typeof latestPocketBalance === "number") {
        setPocket(latestPocketBalance);
      }
      setOverrides((current) => {
        const next = { ...current };
        for (const id of selectedExpenseIds) {
          next[id] = {
            ...next[id],
            isReimbursable: true,
            reimbursementStatus: "RECEIVED",
            notes: marker,
          };
        }
        return next;
      });
      setNotice(
        t("work.linkNotice", {
          value: formatCurrency(selectedTotal),
          credit: formatCurrency(selectedCredit.credit.amount),
        }),
      );
      setLinkOpen(false);
      setSelectedExpenseIds([]);
      router.refresh();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : t("work.linkError"));
    } finally {
      setLinking(false);
    }
  };

  const displayPeriod = locale === "pt-BR" ? periodLabel.toLowerCase() : periodLabel;

  return (
    <div className="space-y-4" data-testid="work-expenses-panel">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h2 className="text-xl font-semibold tracking-tight">{t("work.title")}</h2>
          <p className="mt-1 text-sm text-muted-foreground">
            {t("work.periodSubtitle", { period: displayPeriod })}
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Button
            type="button"
            variant="outline"
            size="sm"
            className="gap-1.5"
            onClick={() => setExportOpen(true)}
            data-testid="work-export-button"
          >
            <Download className="size-3.5" /> {t("work.exportReport")}
          </Button>
          <Button
            type="button"
            size="sm"
            className="gap-1.5"
            onClick={() => {
              setError(null);
              setNotice(null);
              setSelectedExpenseIds([]);
              setLinkOpen(true);
            }}
            data-testid="work-link-button"
          >
            <Link2 className="size-3.5" /> {t("work.linkReimbursement")}
          </Button>
        </div>
      </div>

      {error ? <Alert variant="destructive">{error}</Alert> : null}
      {notice ? <Alert variant="success">{notice}</Alert> : null}

      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <Card className="p-4" data-testid="work-total">
          <div className="flex items-center gap-2 text-[10px] uppercase tracking-wider text-muted-foreground">
            <BriefcaseBusiness className="size-3.5 text-primary" /> {t("work.totalLabel")}
          </div>
          <AmountValue
            value={summary.total}
            transactionType="EXPENSE"
            className="mt-1.5 text-xl"
          />
          <p className="text-[10px] text-muted-foreground">
            {t("work.countPeriod", { count: summary.transactions.length })}
          </p>
        </Card>
        <Card className="p-4" data-testid="work-pending">
          <div className="flex items-center gap-2 text-[10px] uppercase tracking-wider text-muted-foreground">
            <HandCoins className="size-3.5 text-amber-500" /> {t("work.pendingReceivable")}
          </div>
          <p className="mt-1.5 whitespace-nowrap text-xl font-semibold tabular-nums text-amber-700 dark:text-amber-300">
            {formatCurrency(summary.pending)}
          </p>
          <p className="text-[10px] text-muted-foreground">
            {t("work.pendingCount", { count: summary.pendingCount })}
          </p>
        </Card>
        <Card className="p-4" data-testid="work-received">
          <div className="flex items-center gap-2 text-[10px] uppercase tracking-wider text-muted-foreground">
            <PiggyBank className="size-3.5 text-emerald-600" /> {t("work.reimbursedPocket")}
          </div>
          <AmountValue
            value={summary.received}
            transactionType="INCOME"
            className="mt-1.5 text-xl"
          />
          <p className="text-[10px] text-muted-foreground">
            {t("work.pocketValue", { value: formatCurrency(pocket) })}
          </p>
        </Card>
        <Card className="p-4" data-testid="work-share">
          <div className="flex items-center gap-2 text-[10px] uppercase tracking-wider text-muted-foreground">
            <Percent className="size-3.5 text-sky-500" /> {t("work.shareExpenses")}
          </div>
          <p className="mt-1.5 text-xl font-semibold tabular-nums">
            {formatPercent(summary.shareOfExpenses)}
          </p>
          <p className="text-[10px] text-muted-foreground">
            {t("work.shareOfExpenses", { value: formatCurrency(summary.totalExpensesInPeriod) })}
          </p>
        </Card>
      </div>

      <div className="grid gap-4 lg:grid-cols-[1.1fr_.9fr]">
        <Card>
          <CardHeader className="flex-row items-start justify-between space-y-0">
            <div>
              <CardTitle className="text-base">{t("work.byCategoryTitle")}</CardTitle>
              <CardDescription>{t("work.byCategoryDesc")}</CardDescription>
            </div>
            <Badge variant="outline">{periodLabel}</Badge>
          </CardHeader>
          <CardContent>
            <CategoryChart data={chartData} />
          </CardContent>
        </Card>
        <Card>
          <CardHeader className="pb-2">
            <CardTitle className="text-base">{t("work.byPaymentTitle")}</CardTitle>
            <CardDescription>{t("work.byPaymentDesc")}</CardDescription>
          </CardHeader>
          <CardContent>
            {summary.byPaymentMethod.length === 0 ? (
              <p className="flex h-56 items-center justify-center text-sm text-muted-foreground">
                {t("work.nonePeriod")}
              </p>
            ) : (
              <div className="space-y-3" data-testid="work-payment-methods">
                {summary.byPaymentMethod.map((item) => (
                  <div key={item.method} data-testid={`work-method-${item.method}`}>
                    <div className="flex items-center justify-between gap-2 text-[11px]">
                      <span className="inline-flex items-center gap-1.5 font-medium">
                        <Wallet className="size-3 text-muted-foreground" />
                        {item.label}
                      </span>
                      <span className="inline-flex items-center gap-1 text-muted-foreground">
                        <AmountValue
                          value={item.value}
                          transactionType="EXPENSE"
                          className="text-[11px]"
                        />
                        · {formatPercent(item.share, 0)}
                      </span>
                    </div>
                    <div className="mt-1 h-2 overflow-hidden rounded-full bg-muted">
                      <div
                        className="h-full rounded-full bg-primary"
                        style={{ width: `${Math.max(2, item.share * 100)}%` }}
                      />
                    </div>
                  </div>
                ))}
              </div>
            )}
          </CardContent>
        </Card>
      </div>

      <Card>
        <CardHeader className="flex-row items-start justify-between space-y-0">
          <div>
            <CardTitle>{t("work.detailedTitle")}</CardTitle>
            <CardDescription>{t("work.detailedDesc")}</CardDescription>
          </div>
          <Badge variant="outline">
            {t("table.count", { count: workTransactions.length })}
          </Badge>
        </CardHeader>
        <CardContent>
          <MoneyColorLegend className="mb-2" testId="work-money-legend" />
          <div className="scroll-thin max-h-[520px] overflow-auto rounded-xl border">
            <table className="w-full min-w-[980px] text-left text-xs">
              <thead className="sticky top-0 bg-muted/90 backdrop-blur">
                <tr className="text-[10px] uppercase tracking-wider text-muted-foreground">
                  <th className="px-3 py-2.5 font-medium">{t("common.date")}</th>
                  <th className="px-3 py-2.5 font-medium">{t("drilldown.merchant")}</th>
                  <th className="px-3 py-2.5 font-medium">{t("common.category")}</th>
                  <th className="px-3 py-2.5 font-medium">{t("drilldown.paymentMethod")}</th>
                  <th className="px-3 py-2.5 font-medium">{t("work.scopeHeader")}</th>
                  <th className="px-3 py-2.5 font-medium">{t("work.reimbursementStatus")}</th>
                  <th className="px-3 py-2.5 text-right font-medium">{t("common.value")}</th>
                </tr>
              </thead>
              <tbody>
                {workTransactions.map((transaction) => {
                  const method = paymentMethodForTransaction(transaction);
                  const busy = busyId === transaction.id;
                  return (
                    <tr key={transaction.id} className="border-t" data-testid={`work-row-${transaction.id}`}>
                      <td className="whitespace-nowrap px-3 py-2.5 text-muted-foreground">
                        {formatDate(transaction.occurredAt)}
                      </td>
                      <td className="max-w-[240px] px-3 py-2.5">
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
                          testId={`work-category-${transaction.id}`}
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
                          onClick={() => void toggleToPersonal(transaction)}
                          disabled={busy}
                          data-testid={`work-personal-toggle-${transaction.id}`}
                          aria-label={t("work.togglePersonalAria", { description: transaction.description })}
                          title={t("work.togglePersonalTitle")}
                          className="disabled:opacity-60"
                        >
                          <Badge variant="warning" className="cursor-pointer">
                            {busy ? (
                              <Loader2 className="size-3 animate-spin" />
                            ) : (
                              <BriefcaseBusiness className="size-3" />
                            )}
                            {t("work.professional")}
                          </Badge>
                        </button>
                      </td>
                      <td className="px-3 py-2.5">
                        {transaction.reimbursementStatus === "RECEIVED" ? (
                          <Badge variant="success">
                            <Check className="size-3" /> {t("reimbursementStatus.RECEIVED")}
                          </Badge>
                        ) : transaction.reimbursementStatus === "REJECTED" ? (
                          <Badge variant="destructive">{t("reimbursementStatus.REJECTED")}</Badge>
                        ) : (
                          <div className="flex items-center gap-2">
                            <Badge variant="warning">{t("reimbursementStatus.PENDING")}</Badge>
                            <Button
                              type="button"
                              size="sm"
                              variant="outline"
                              className="h-7 gap-1 text-[10px] text-emerald-700 dark:text-emerald-300"
                              onClick={() => void confirmReceipt(transaction)}
                              disabled={busy}
                              data-testid={`confirm-receipt-${transaction.id}`}
                            >
                              {busy ? (
                                <Loader2 className="size-3 animate-spin" />
                              ) : (
                                <Check className="size-3" />
                              )}
                              {t("work.confirmReceipt")}
                            </Button>
                          </div>
                        )}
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
                {workTransactions.length === 0 ? (
                  <tr>
                    <td colSpan={7} className="px-3 py-10 text-center text-sm text-muted-foreground">
                      {t("work.emptyLong")}
                    </td>
                  </tr>
                ) : null}
              </tbody>
              <tfoot className="sticky bottom-0 bg-muted/95 backdrop-blur">
                <tr className="border-t text-[11px]">
                  <td colSpan={6} className="px-3 py-2.5 font-medium">
                    {t("work.totalPeriodFooter")}
                  </td>
                  <td className="px-3 py-2.5 text-right" data-testid="work-total-footer">
                    <AmountValue
                      value={summary.total}
                      transactionType="EXPENSE"
                      className="justify-end text-xs"
                    />
                  </td>
                </tr>
              </tfoot>
            </table>
          </div>
        </CardContent>
      </Card>

      <Dialog
        open={exportOpen}
        onOpenChange={setExportOpen}
        title={t("work.exportReport")}
        description={t("work.exportDialogDesc")}
      >
        <div className="space-y-4">
          <div className="grid gap-2 sm:grid-cols-3">
            <div className="rounded-xl border bg-muted/20 p-3">
              <p className="text-[10px] uppercase tracking-wider text-muted-foreground">
                {t("work.entries")}
              </p>
              <p className="mt-1 text-sm font-semibold">{workTransactions.length}</p>
            </div>
            <div className="rounded-xl border bg-muted/20 p-3">
              <p className="text-[10px] uppercase tracking-wider text-muted-foreground">
                {t("common.total")}
              </p>
              <AmountValue
                value={summary.total}
                transactionType="EXPENSE"
                className="mt-1 text-sm"
              />
            </div>
            <div className="rounded-xl border bg-muted/20 p-3">
              <p className="text-[10px] uppercase tracking-wider text-muted-foreground">
                {t("work.pendingSlashReceived")}
              </p>
              <p className="mt-1 text-sm font-semibold tabular-nums">
                <span className="text-amber-700 dark:text-amber-300">
                  {formatCurrency(summary.pending)}
                </span>{" "}
                /{" "}
                <span className="text-emerald-700 dark:text-emerald-300">
                  {formatCurrency(summary.received)}
                </span>
              </p>
            </div>
          </div>
          <p className="text-[11px] leading-relaxed text-muted-foreground">
            {t("work.exportDialogNote", { period: periodLabel })}
          </p>
          <div className="flex flex-wrap justify-end gap-2">
            <Button type="button" variant="outline" onClick={downloadCsv} data-testid="work-download-csv">
              <Download className="size-4" /> {t("work.downloadCsv")}
            </Button>
            <Button type="button" onClick={openPdfReport} data-testid="work-download-pdf">
              <FileText className="size-4" /> {t("work.generatePdf")}
            </Button>
          </div>
        </div>
      </Dialog>

      <Dialog
        open={linkOpen}
        onOpenChange={setLinkOpen}
        title={t("work.linkReimbursement")}
        description={t("work.linkDialogDesc")}
        className="sm:max-w-2xl"
      >
        <div className="space-y-4">
          {error ? <Alert variant="destructive">{error}</Alert> : null}
          <div>
            <p className="mb-1.5 text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
              {t("work.step1")}
            </p>
            {creditsWithAvailability.length === 0 ? (
              <p className="rounded-xl border bg-muted/20 p-3 text-[11px] text-muted-foreground">
                {t("work.noCredits")}
              </p>
            ) : (
              <div className="scroll-thin max-h-[180px] space-y-1.5 overflow-auto rounded-xl border p-2">
                {creditsWithAvailability.map(({ credit, available }) => (
                  <label
                    key={credit.id}
                    className={cn(
                      "flex cursor-pointer items-center justify-between gap-2 rounded-lg border px-2.5 py-2 text-[11px] transition",
                      selectedCredit?.credit.id === credit.id
                        ? "border-primary bg-primary/5"
                        : "border-transparent hover:bg-muted/40",
                    )}
                    data-testid={`credit-option-${credit.id}`}
                  >
                    <span className="inline-flex items-center gap-2">
                      <input
                        type="radio"
                        name="reimbursement-credit"
                        checked={selectedCredit?.credit.id === credit.id}
                        onChange={() => setSelectedCreditId(credit.id)}
                        className="accent-primary"
                      />
                      <span className="min-w-0">
                        <span className="block font-medium">{credit.description}</span>
                        <span className="text-[10px] text-muted-foreground">
                          {t("work.availableOf", {
                            date: formatDate(credit.occurredAt),
                            available: formatCurrency(available),
                            total: formatCurrency(credit.amount),
                          })}
                        </span>
                        {effectiveTransactionScope(credit) === "PROFESSIONAL" ? (
                          <span
                            className="mt-0.5 inline-flex items-center gap-1 rounded-full border border-indigo-200 bg-indigo-50 px-1.5 py-0.5 text-[9px] font-medium leading-none text-indigo-700 dark:border-indigo-900 dark:bg-indigo-950/60 dark:text-indigo-200"
                            data-testid={`credit-corporate-badge-${credit.id}`}
                          >
                            <BriefcaseBusiness className="size-2.5" />{" "}
                            {t("scope.corporateCandidate")}
                          </span>
                        ) : null}
                      </span>
                    </span>
                    <AmountValue
                      value={credit.amount}
                      transactionType="INCOME"
                      className="text-[11px]"
                    />
                  </label>
                ))}
              </div>
            )}
          </div>

          <div>
            <p className="mb-1.5 text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
              {t("work.step2")}
            </p>
            {pendingWork.length === 0 ? (
              <p className="rounded-xl border bg-muted/20 p-3 text-[11px] text-muted-foreground">
                {t("work.noPending")}
              </p>
            ) : (
              <div className="scroll-thin max-h-[200px] space-y-1.5 overflow-auto rounded-xl border p-2">
                {pendingWork.map((transaction) => {
                  const checked = selectedExpenseIds.includes(transaction.id);
                  return (
                    <label
                      key={transaction.id}
                      className={cn(
                        "flex cursor-pointer items-center justify-between gap-2 rounded-lg border px-2.5 py-2 text-[11px] transition",
                        checked ? "border-primary bg-primary/5" : "border-transparent hover:bg-muted/40",
                      )}
                      data-testid={`link-expense-${transaction.id}`}
                    >
                      <span className="inline-flex items-center gap-2">
                        <input
                          type="checkbox"
                          checked={checked}
                          onChange={() => toggleExpenseSelection(transaction.id)}
                          className="accent-primary"
                        />
                        <span>
                          <span className="block font-medium">{transaction.description}</span>
                          <span className="text-[10px] text-muted-foreground">
                            {formatDate(transaction.occurredAt)} ·{" "}
                            {transaction.category
                              ? categoryName(transaction.category)
                              : t("category.menu.none")}
                          </span>
                        </span>
                      </span>
                      <AmountValue
                        value={transaction.amount}
                        transactionType="EXPENSE"
                        className="text-[11px]"
                      />
                    </label>
                  );
                })}
              </div>
            )}
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border bg-muted/20 px-3 py-2 text-[11px]">
            <span className="inline-flex flex-wrap items-center gap-1 text-muted-foreground">
              {t("work.selected")}{" "}
              <AmountValue
                value={selectedTotal}
                transactionType="EXPENSE"
                className="text-[11px]"
              />
              {selectedCredit ? (
                <>
                  {" "}
                  · {t("work.creditAvailable")}{" "}
                  <AmountValue
                    value={selectedCredit.available}
                    transactionType="INCOME"
                    className="text-[11px]"
                  />
                </>
              ) : null}
            </span>
            {selectedCredit && selectedTotal > selectedCredit.available + 0.005 ? (
              <span className="text-red-600 dark:text-red-400">{t("work.exceedsCredit")}</span>
            ) : null}
          </div>

          <div className="flex justify-end gap-2">
            <Button type="button" variant="ghost" onClick={() => setLinkOpen(false)}>
              {t("common.cancel")}
            </Button>
            <Button
              type="button"
              onClick={() => void linkReimbursement()}
              disabled={
                linking ||
                !selectedCredit ||
                selectedExpenseIds.length === 0 ||
                selectedTotal > (selectedCredit?.available ?? 0) + 0.005
              }
              data-testid="work-link-confirm"
            >
              {linking ? (
                <Loader2 className="size-4 animate-spin" />
              ) : (
                <RefreshCw className="size-4" />
              )}
              {t("work.linkConfirm")}
            </Button>
          </div>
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
    </div>
  );
}
