"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import {
  ArrowDownLeft,
  ArrowUpRight,
  Check,
  Filter,
  Loader2,
  Pencil,
  Plus,
  Search,
  Tag,
  Trash2,
  UploadCloud,
} from "lucide-react";
import { Alert } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import {
  CategoryEditToast,
  CategoryMenu,
  useCategoryQuickEdit,
} from "@/components/category-picker";
import { NewCategoryDialog } from "@/components/category-form";
import {
  canReconcileAsCardPayment,
  reconciliationBadge,
} from "@/lib/reconciliation-display";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Dialog } from "@/components/ui/dialog";
import { Input, Select, Textarea } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { AmountValue, MoneyColorLegend } from "@/components/ui/amount-value";
import { Switch } from "@/components/ui/switch";
import { ApiError, deleteJson, patchJson, postJson } from "@/lib/client";
import { useI18n } from "@/lib/i18n/provider";
import { PAYMENT_METHODS } from "@/lib/finance/payment-method";
import type {
  Category,
  PaymentMethod,
  ReimbursementStatus,
  Transaction,
  TransactionType,
} from "@/lib/types";
import { cn } from "@/lib/utils";

type FormState = {
  type: TransactionType;
  description: string;
  merchant: string;
  amount: string;
  date: string;
  categoryId: string;
  paymentMethod: PaymentMethod | "";
  isReimbursable: boolean;
  reimbursementStatus: ReimbursementStatus;
  installmentCurrent: string;
  installmentTotal: string;
  notes: string;
};

const emptyForm = (): FormState => ({
  type: "EXPENSE",
  description: "",
  merchant: "",
  amount: "",
  date: new Date().toISOString().slice(0, 10),
  categoryId: "",
  paymentMethod: "",
  isReimbursable: false,
  reimbursementStatus: "PENDING",
  installmentCurrent: "",
  installmentTotal: "",
  notes: "",
});

function toForm(tx: Transaction, locale: "pt-BR" | "en-US" = "pt-BR"): FormState {
  return {
    type: tx.type,
    description: tx.description,
    merchant: tx.merchant ?? "",
    amount: locale === "pt-BR" ? String(tx.amount).replace(".", ",") : String(tx.amount),
    date: tx.occurredAt.slice(0, 10),
    categoryId: tx.categoryId ?? "",
    paymentMethod: tx.paymentMethod ?? "",
    isReimbursable: tx.isReimbursable,
    reimbursementStatus: tx.reimbursementStatus,
    installmentCurrent: tx.installmentCurrent ? String(tx.installmentCurrent) : "",
    installmentTotal: tx.installmentTotal ? String(tx.installmentTotal) : "",
    notes: tx.notes ?? "",
  };
}

export function TransactionsManager({
  initialTransactions,
  categories: initialCategories,
  openNew,
}: {
  initialTransactions: Transaction[];
  categories: Category[];
  openNew: boolean;
}) {
  const router = useRouter();
  const { t, locale, formatDate, formatCurrency, categoryName, paymentMethodLabel } = useI18n();
  const [transactions, setTransactions] = React.useState(initialTransactions);
  const [categories, setCategories] = React.useState(initialCategories);
  const [dialogOpen, setDialogOpen] = React.useState(openNew);
  const [categoryDialogOpen, setCategoryDialogOpen] = React.useState(false);
  const [editing, setEditing] = React.useState<Transaction | null>(null);
  const [form, setForm] = React.useState<FormState>(emptyForm());
  const [saving, setSaving] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);
  const [search, setSearch] = React.useState("");
  const [typeFilter, setTypeFilter] = React.useState<"ALL" | TransactionType>("ALL");
  const [categoryFilter, setCategoryFilter] = React.useState("ALL");
  const [reimbursableOnly, setReimbursableOnly] = React.useState(false);
  const [deletingId, setDeletingId] = React.useState<string | null>(null);
  const [selectedIds, setSelectedIds] = React.useState<Set<string>>(new Set());
  const [bulkCategoryId, setBulkCategoryId] = React.useState("");
  const [bulkMemorize, setBulkMemorize] = React.useState(false);
  const [bulkBusy, setBulkBusy] = React.useState(false);
  const [bulkError, setBulkError] = React.useState<string | null>(null);
  const [bulkNotice, setBulkNotice] = React.useState<string | null>(null);
  const [reconcileBusyId, setReconcileBusyId] = React.useState<string | null>(null);
  const [reconcileNotice, setReconcileNotice] = React.useState<string | null>(null);
  const [reconcileError, setReconcileError] = React.useState<string | null>(null);
  const quickEdit = useCategoryQuickEdit({ transactions });

  React.useEffect(() => {
    setTransactions(initialTransactions);
  }, [initialTransactions]);

  React.useEffect(() => {
    setCategories(initialCategories);
  }, [initialCategories]);

  React.useEffect(() => {
    setSelectedIds(new Set());
  }, [search, typeFilter, categoryFilter, reimbursableOnly]);

  const filtered = React.useMemo(() => {
    const term = search.trim().toLowerCase();
    return quickEdit.merged.filter((tx) => {
      if (typeFilter !== "ALL" && tx.type !== typeFilter) return false;
      if (categoryFilter !== "ALL" && tx.categoryId !== categoryFilter) return false;
      if (reimbursableOnly && !tx.isReimbursable) return false;
      if (term && !`${tx.description} ${tx.merchant ?? ""} ${tx.category?.name ?? ""}`.toLowerCase().includes(term)) {
        return false;
      }
      return true;
    });
  }, [quickEdit.merged, search, typeFilter, categoryFilter, reimbursableOnly]);

  const allVisibleSelected =
    filtered.length > 0 && filtered.every((transaction) => selectedIds.has(transaction.id));

  const toggleSelect = (id: string) => {
    setSelectedIds((current) => {
      const next = new Set(current);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const toggleSelectAll = () => {
    if (allVisibleSelected) {
      setSelectedIds(new Set());
    } else {
      setSelectedIds(new Set(filtered.map((transaction) => transaction.id)));
    }
  };

  const applyBulkCategory = async () => {
    if (selectedIds.size === 0 || !bulkCategoryId) return;
    setBulkBusy(true);
    setBulkError(null);
    setBulkNotice(null);
    try {
      const data = await patchJson<{
        updated: number;
        category: Category;
        rulesSaved: number;
      }>("/api/transactions/bulk-category", {
        transactionIds: Array.from(selectedIds),
        categoryId: bulkCategoryId,
        memorizeRules: bulkMemorize,
      });
      setTransactions((list) =>
        list.map((item) =>
          selectedIds.has(item.id)
            ? { ...item, categoryId: data.category.id, category: data.category }
            : item,
        ),
      );
      setBulkNotice(
        t("transactions.bulk.notice", {
          count: data.updated,
          category: categoryName(data.category),
          rules:
            data.rulesSaved > 0
              ? t("transactions.bulk.rulesMemorized", { count: data.rulesSaved })
              : "",
        }),
      );
      setSelectedIds(new Set());
      router.refresh();
    } catch (err) {
      setBulkError(
        err instanceof ApiError ? err.message : t("transactions.bulk.error"),
      );
    } finally {
      setBulkBusy(false);
    }
  };

  const reconcileCardPayment = async (tx: Transaction) => {
    setReconcileBusyId(tx.id);
    setReconcileError(null);
    setReconcileNotice(null);
    try {
      const data = await patchJson<{ ok: boolean; transaction: Transaction }>(
        `/api/transactions/${tx.id}`,
        { type: "TRANSFER" },
      );
      setTransactions((list) =>
        list.map((item) => (item.id === tx.id ? data.transaction : item)),
      );
      setReconcileNotice(t("table.reconcileNotice"));
      router.refresh();
    } catch (err) {
      setReconcileError(
        err instanceof ApiError ? err.message : t("table.reconcileError"),
      );
    } finally {
      setReconcileBusyId(null);
    }
  };

  const totals = React.useMemo(() => {
    const income = filtered.filter((t) => t.type === "INCOME").reduce((acc, t) => acc + t.amount, 0);
    const expense = filtered.filter((t) => t.type === "EXPENSE").reduce((acc, t) => acc + t.amount, 0);
    const reimbursable = filtered
      .filter((t) => t.isReimbursable && t.reimbursementStatus === "PENDING")
      .reduce((acc, t) => acc + t.amount, 0);
    return { income, expense, reimbursable };
  }, [filtered]);

  const openCreate = () => {
    setEditing(null);
    setForm(emptyForm());
    setError(null);
    setDialogOpen(true);
  };

  const openEdit = (tx: Transaction) => {
    setEditing(tx);
    setForm(toForm(tx, locale));
    setError(null);
    setDialogOpen(true);
  };

  const submit = async (event: React.FormEvent) => {
    event.preventDefault();
    setError(null);

    const rawAmount = form.amount.trim();
    const amount = rawAmount.includes(",")
      ? Number(rawAmount.replace(/\./g, "").replace(",", "."))
      : Number(rawAmount);
    if (!Number.isFinite(amount) || amount <= 0) {
      setError(t("transactions.amountError"));
      return;
    }

    const payload = {
      type: form.type,
      description: form.description.trim(),
      merchant: form.merchant.trim() || null,
      amount,
      occurredAt: form.date,
      categoryId: form.categoryId || null,
      paymentMethod: form.paymentMethod || null,
      isReimbursable: form.isReimbursable,
      reimbursementStatus: form.isReimbursable ? form.reimbursementStatus : "NONE",
      installmentCurrent: form.installmentCurrent ? Number(form.installmentCurrent) : null,
      installmentTotal: form.installmentTotal ? Number(form.installmentTotal) : null,
      notes: form.notes.trim() || null,
    };

    setSaving(true);
    try {
      if (editing) {
        const data = await patchJson<{ transaction: Transaction }>(`/api/transactions/${editing.id}`, payload);
        setTransactions((list) => list.map((item) => (item.id === editing.id ? data.transaction : item)));
      } else {
        const data = await postJson<{ transaction: Transaction }>("/api/transactions", payload);
        setTransactions((list) => [data.transaction, ...list]);
      }
      setDialogOpen(false);
      router.refresh();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : t("transactions.saveError"));
    } finally {
      setSaving(false);
    }
  };

  const remove = async (tx: Transaction) => {
    if (!window.confirm(t("transactions.deleteConfirm", { description: tx.description }))) return;
    setDeletingId(tx.id);
    try {
      await deleteJson(`/api/transactions/${tx.id}`);
      setTransactions((list) => list.filter((item) => item.id !== tx.id));
      setSelectedIds((current) => {
        const next = new Set(current);
        next.delete(tx.id);
        return next;
      });
      router.refresh();
    } catch (err) {
      window.alert(err instanceof ApiError ? err.message : t("transactions.deleteError"));
    } finally {
      setDeletingId(null);
    }
  };

  const markReceived = async (tx: Transaction) => {
    try {
      const data = await patchJson<{ transaction: Transaction }>(`/api/transactions/${tx.id}`, {
        reimbursementStatus: "RECEIVED",
      });
      setTransactions((list) => list.map((item) => (item.id === tx.id ? data.transaction : item)));
      router.refresh();
    } catch (err) {
      window.alert(err instanceof ApiError ? err.message : t("transactions.updateError"));
    }
  };

  const compatibleFormCategories = React.useMemo(
    () =>
      categories.filter((category) =>
        form.type === "INCOME" ? category.kind === "INCOME" : category.kind !== "INCOME",
      ),
    [categories, form.type],
  );

  return (
    <div className="space-y-5">
      <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight sm:text-3xl">{t("transactions.title")}</h1>
          <p className="mt-1 text-sm text-muted-foreground">{t("transactions.subtitleFull")}</p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Button asChild variant="outline">
            <Link href="/transacoes?tab=categorias">
              <Tag className="size-4" /> {t("transactions.tab.categories")}
            </Link>
          </Button>
          <Button asChild variant="outline">
            <Link href="/importar">
              <UploadCloud className="size-4" /> {t("transactions.import")}
            </Link>
          </Button>
          <Button onClick={openCreate}>
            <Plus className="size-4" /> {t("transactions.new")}
          </Button>
        </div>
      </div>

      {bulkNotice ? <Alert variant="success">{bulkNotice}</Alert> : null}
      {bulkError ? <Alert variant="destructive">{bulkError}</Alert> : null}
      {reconcileNotice ? (
        <Alert variant="success" data-testid="reconcile-notice">
          {reconcileNotice}
        </Alert>
      ) : null}
      {reconcileError ? (
        <Alert variant="destructive" data-testid="reconcile-error">
          {reconcileError}
        </Alert>
      ) : null}

      <div className="grid gap-3 sm:grid-cols-3">
        <Card className="p-4">
          <div className="flex items-center gap-2 text-xs text-muted-foreground">
            <ArrowUpRight className="size-3.5 text-emerald-600" /> {t("transactions.incomeFiltered")}
          </div>
          <AmountValue value={totals.income} transactionType="INCOME" className="mt-1.5 text-lg" />
        </Card>
        <Card className="p-4">
          <div className="flex items-center gap-2 text-xs text-muted-foreground">
            <ArrowDownLeft className="size-3.5 text-red-500" /> {t("transactions.expenseFiltered")}
          </div>
          <AmountValue value={totals.expense} transactionType="EXPENSE" className="mt-1.5 text-lg" />
        </Card>
        <Card className="p-4">
          <div className="flex items-center gap-2 text-xs text-muted-foreground">
            <Filter className="size-3.5 text-amber-500" /> {t("transactions.reimbursablePending")}
          </div>
          <p className="mt-1.5 whitespace-nowrap text-lg font-semibold tabular-nums text-amber-700 dark:text-amber-300">
            {formatCurrency(totals.reimbursable)}
          </p>
        </Card>
      </div>

      <Card>
        <CardContent className="p-4">
          <div className="flex flex-col gap-3 lg:flex-row lg:items-center">
            <div className="relative flex-1">
              <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
              <Input
                placeholder={t("transactions.searchPlaceholder")}
                className="pl-9"
                value={search}
                onChange={(event) => setSearch(event.target.value)}
              />
            </div>
            <Select value={typeFilter} onChange={(event) => setTypeFilter(event.target.value as typeof typeFilter)} className="lg:w-40">
              <option value="ALL">{t("transactions.allTypes")}</option>
              <option value="INCOME">{t("transactions.income")}</option>
              <option value="EXPENSE">{t("transactions.expense")}</option>
              <option value="REFUND">{t("transactions.refund")}</option>
              <option value="TRANSFER">{t("transactions.transfer")}</option>
            </Select>
            <Select value={categoryFilter} onChange={(event) => setCategoryFilter(event.target.value)} className="lg:w-52">
              <option value="ALL">{t("transactions.allCategories")}</option>
              {categories.map((category) => (
                <option key={category.id} value={category.id}>
                  {categoryName(category)}
                </option>
              ))}
            </Select>
            <label className="flex items-center gap-2 whitespace-nowrap text-xs text-muted-foreground">
              <Switch
                checked={reimbursableOnly}
                onCheckedChange={setReimbursableOnly}
                label={t("transactions.reimbursableOnlyAria")}
              />
              {t("transactions.reimbursablesOnly")}
            </label>
          </div>
        </CardContent>
      </Card>

      <Card>
        <div className="px-3 pt-3">
          <MoneyColorLegend testId="transactions-money-legend" />
        </div>
        <div className="scroll-thin overflow-x-auto">
          <table className="w-full min-w-[900px] text-left text-xs">
            <thead>
              <tr className="border-b text-[10px] uppercase tracking-wider text-muted-foreground">
                <th className="w-10 px-3 py-3 font-medium">
                  <input
                    type="checkbox"
                    aria-label={t("transactions.selectAllAria")}
                    data-testid="select-all-transactions"
                    checked={allVisibleSelected}
                    onChange={toggleSelectAll}
                    className="size-3.5 accent-primary"
                  />
                </th>
                <th className="px-4 py-3 font-medium">{t("common.date")}</th>
                <th className="px-4 py-3 font-medium">{t("common.description")}</th>
                <th className="px-4 py-3 font-medium">{t("common.category")}</th>
                <th className="px-4 py-3 font-medium">{t("card.installment")}</th>
                <th className="px-4 py-3 text-right font-medium">{t("common.value")}</th>
                <th className="px-4 py-3 font-medium">{t("transactions.reimbursementCol")}</th>
                <th className="px-4 py-3 text-right font-medium">{t("common.actions")}</th>
              </tr>
            </thead>
            <tbody>
              {filtered.map((tx) => (
                <tr
                  key={tx.id}
                  className={cn(
                    "border-b border-border/60 transition hover:bg-muted/30 last:border-0",
                    selectedIds.has(tx.id) && "bg-primary/5",
                  )}
                >
                  <td className="px-3 py-3">
                    <input
                      type="checkbox"
                      aria-label={t("transactions.selectAria", { description: tx.description })}
                      data-testid={`select-tx-${tx.id}`}
                      checked={selectedIds.has(tx.id)}
                      onChange={() => toggleSelect(tx.id)}
                      className="size-3.5 accent-primary"
                    />
                  </td>
                  <td className="whitespace-nowrap px-4 py-3 text-muted-foreground">{formatDate(tx.occurredAt)}</td>
                  <td className="px-4 py-3">
                    <p className="max-w-[260px] truncate font-medium">{tx.description}</p>
                    <p className="text-[10px] text-muted-foreground">
                      {tx.merchant ?? "—"} · {tx.source} ·{" "}
                      {t(`transactionType.${tx.type}` as Parameters<typeof t>[0])}
                    </p>
                    {reconciliationBadge(tx) ? (
                      <Badge
                        variant="secondary"
                        className="money-surface-transfer money-transfer mt-1 max-w-[280px] whitespace-normal text-left text-[9px] leading-snug"
                        data-testid={`tx-reconciled-badge-${tx.id}`}
                        data-reconciliation={reconciliationBadge(tx)!.kind}
                      >
                        {t(
                          reconciliationBadge(tx)!.kind === "card"
                            ? "badge.cardReconciled"
                            : "badge.salaryReconciled",
                        )}
                      </Badge>
                    ) : null}
                  </td>
                  <td className="whitespace-nowrap px-3 py-3">
                    <CategoryMenu
                      categories={categories}
                      value={tx.category}
                      onSelect={(category) => quickEdit.reassign(tx, category)}
                      testId={`tx-category-${tx.id}`}
                      transactionType={tx.type}
                    />
                  </td>
                  <td className="whitespace-nowrap px-4 py-3 text-muted-foreground">
                    {tx.installmentCurrent && tx.installmentTotal
                      ? `${tx.installmentCurrent}/${tx.installmentTotal}`
                      : "—"}
                  </td>
                  <td className="whitespace-nowrap px-4 py-3 text-right">
                    <AmountValue
                      value={tx.amount}
                      transactionType={tx.type}
                      className="justify-end text-xs"
                    />
                  </td>
                  <td className="whitespace-nowrap px-4 py-3">
                    {tx.isReimbursable ? (
                      <div className="flex items-center gap-1.5">
                        <Badge
                          variant={
                            tx.reimbursementStatus === "PENDING"
                              ? "warning"
                              : tx.reimbursementStatus === "RECEIVED"
                                ? "success"
                                : "destructive"
                          }
                          className="text-[9px]"
                        >
                          {t(`reimbursementStatus.${tx.reimbursementStatus}` as Parameters<typeof t>[0])}
                        </Badge>
                        {tx.reimbursementStatus === "PENDING" ? (
                          <button
                            type="button"
                            onClick={() => markReceived(tx)}
                            className="rounded p-1 text-emerald-600 hover:bg-emerald-500/10"
                            title={t("transactions.markReceivedTitle")}
                          >
                            <Check className="size-3.5" />
                          </button>
                        ) : null}
                      </div>
                    ) : (
                      <span className="text-[10px] text-muted-foreground">—</span>
                    )}
                  </td>
                  <td className="whitespace-nowrap px-4 py-3 text-right">
                    <div className="inline-flex items-center gap-1">
                      {canReconcileAsCardPayment(tx) ? (
                        <button
                          type="button"
                          onClick={() => void reconcileCardPayment(tx)}
                          disabled={reconcileBusyId === tx.id}
                          title={t("table.reconcileAction")}
                          aria-label={t("table.reconcileAction")}
                          data-testid={`reconcile-card-payment-${tx.id}`}
                          className="rounded p-1.5 text-[10px] font-medium text-primary transition hover:bg-primary/10 disabled:opacity-50"
                        >
                          {reconcileBusyId === tx.id ? (
                            <Loader2 className="size-3.5 animate-spin" />
                          ) : (
                            t("table.reconcileAction")
                          )}
                        </button>
                      ) : null}
                      <button
                        type="button"
                        onClick={() => openEdit(tx)}
                        className="rounded p-1.5 text-muted-foreground transition hover:bg-accent hover:text-foreground"
                        aria-label={t("transactions.edit")}
                      >
                        <Pencil className="size-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => remove(tx)}
                        disabled={deletingId === tx.id}
                        className="rounded p-1.5 text-muted-foreground transition hover:bg-red-500/10 hover:text-red-600 disabled:opacity-50"
                        aria-label={t("transactions.delete")}
                      >
                        {deletingId === tx.id ? <Loader2 className="size-3.5 animate-spin" /> : <Trash2 className="size-3.5" />}
                      </button>
                    </div>
                  </td>
                </tr>
              ))}
              {filtered.length === 0 ? (
                <tr>
                  <td colSpan={8} className="px-4 py-12 text-center text-sm text-muted-foreground">
                    {t("transactions.empty")}
                  </td>
                </tr>
              ) : null}
            </tbody>
          </table>
        </div>
      </Card>

      {selectedIds.size > 0 ? (
        <div
          className="fixed bottom-4 left-1/2 z-40 flex w-[min(96vw,760px)] -translate-x-1/2 flex-col gap-2 rounded-2xl border bg-card p-3 shadow-2xl sm:flex-row sm:items-center"
          data-testid="bulk-category-bar"
        >
          <span className="whitespace-nowrap text-xs font-medium">
            {t("transactions.bulk.bar", { count: selectedIds.size })}
          </span>
          <Select
            value={bulkCategoryId}
            onChange={(event) => setBulkCategoryId(event.target.value)}
            aria-label={t("transactions.bulk.categoryAria")}
            data-testid="bulk-category-select"
            className="h-8 flex-1 text-[11px]"
          >
            <option value="">{t("transactions.bulk.placeholder")}</option>
            {categories.map((category) => (
              <option key={category.id} value={category.id}>
                {categoryName(category)}
              </option>
            ))}
          </Select>
          <label className="flex items-center gap-1.5 whitespace-nowrap text-[10px] text-muted-foreground">
            <input
              type="checkbox"
              checked={bulkMemorize}
              onChange={(event) => setBulkMemorize(event.target.checked)}
              data-testid="bulk-memorize-rules"
              className="size-3.5 accent-primary"
            />
            {t("transactions.bulk.memorize")}
          </label>
          <Button
            type="button"
            size="sm"
            className="h-8 text-[11px]"
            disabled={!bulkCategoryId || bulkBusy}
            onClick={() => void applyBulkCategory()}
            data-testid="bulk-apply-category"
          >
            {bulkBusy ? <Loader2 className="size-3.5 animate-spin" /> : null}
            {t("transactions.bulk.apply")}
          </Button>
          <Button
            type="button"
            size="sm"
            variant="ghost"
            className="h-8 text-[11px]"
            onClick={() => setSelectedIds(new Set())}
          >
            {t("transactions.bulk.clear")}
          </Button>
        </div>
      ) : null}

      <CategoryEditToast
        notice={quickEdit.notice}
        memoized={quickEdit.memoized}
        busyAction={quickEdit.busyAction}
        error={quickEdit.error}
        onMemorize={() => void quickEdit.memorize()}
        onApplySame={() => void quickEdit.applyToSame()}
        onDismiss={quickEdit.dismissNotice}
      />

      <Dialog
        open={dialogOpen}
        onOpenChange={setDialogOpen}
        title={editing ? t("transactions.editTitle") : t("transactions.newTitle")}
        description={t("transactions.dialogDesc")}
      >
        {error ? (
          <div className="mb-4 rounded-lg border border-red-500/30 bg-red-500/8 p-3 text-xs text-red-700 dark:text-red-300">
            {error}
          </div>
        ) : null}

        <form onSubmit={submit} className="space-y-4">
          <div className="grid gap-4 sm:grid-cols-2">
            <div className="space-y-2">
              <Label htmlFor="tx-type">{t("transactions.field.type")}</Label>
              <Select
                id="tx-type"
                value={form.type}
                onChange={(event) => {
                  const nextType = event.target.value as TransactionType;
                  setForm((state) => {
                    const current = categories.find((category) => category.id === state.categoryId);
                    const stillCompatible = current
                      ? nextType === "INCOME"
                        ? current.kind === "INCOME"
                        : current.kind !== "INCOME"
                      : true;
                    return {
                      ...state,
                      type: nextType,
                      categoryId: stillCompatible ? state.categoryId : "",
                    };
                  });
                }}
              >
                <option value="EXPENSE">{t("transactions.field.expense")}</option>
                <option value="INCOME">{t("transactions.field.income")}</option>
                <option value="REFUND">{t("transactions.field.refund")}</option>
                <option value="TRANSFER">{t("transactions.field.transfer")}</option>
              </Select>
            </div>
            <div className="space-y-2">
              <Label htmlFor="tx-date">{t("transactions.field.date")}</Label>
              <Input
                id="tx-date"
                type="date"
                value={form.date}
                onChange={(event) => setForm((state) => ({ ...state, date: event.target.value }))}
                required
              />
            </div>
          </div>

          <div className="space-y-2">
            <Label htmlFor="tx-description">{t("transactions.field.description")}</Label>
            <Input
              id="tx-description"
              maxLength={120}
              placeholder={t("transactions.field.descriptionPlaceholder")}
              value={form.description}
              onChange={(event) => setForm((state) => ({ ...state, description: event.target.value }))}
              required
            />
          </div>

          <div className="grid gap-4 sm:grid-cols-2">
            <div className="space-y-2">
              <Label htmlFor="tx-amount">{t("transactions.field.amount")}</Label>
              <Input
                id="tx-amount"
                inputMode="decimal"
                placeholder={locale === "en-US" ? "0.00" : "0,00"}
                value={form.amount}
                onChange={(event) => setForm((state) => ({ ...state, amount: event.target.value }))}
                required
              />
            </div>
            <div className="space-y-2">
              <Label htmlFor="tx-merchant">{t("transactions.field.merchant")}</Label>
              <Input
                id="tx-merchant"
                maxLength={80}
                placeholder={t("transactions.field.merchantPlaceholder")}
                value={form.merchant}
                onChange={(event) => setForm((state) => ({ ...state, merchant: event.target.value }))}
              />
            </div>
          </div>

          <div className="space-y-2">
            <div className="flex items-center justify-between">
              <Label htmlFor="tx-category">
                {form.type === "INCOME"
                  ? t("transactions.field.categoryIncome")
                  : t("transactions.field.categoryExpense")}
              </Label>
              <button
                type="button"
                onClick={() => setCategoryDialogOpen(true)}
                data-testid="open-new-category"
                className="text-[11px] font-medium text-primary hover:underline"
              >
                {t("transactions.field.newCategory")}
              </button>
            </div>
            <Select
              id="tx-category"
              data-testid="tx-category-select"
              value={form.categoryId}
              onChange={(event) => setForm((state) => ({ ...state, categoryId: event.target.value }))}
            >
              <option value="">{t("transactions.field.categoryNone")}</option>
              {compatibleFormCategories.map((category) => (
                <option key={category.id} value={category.id}>
                  {categoryName(category)}
                </option>
              ))}
            </Select>
            <p className="text-[10px] text-muted-foreground">
              {form.type === "INCOME"
                ? t("transactions.field.categoryIncomeHint")
                : t("transactions.field.categoryExpenseHint")}
            </p>
          </div>

          <div className="space-y-2">
            <Label htmlFor="tx-payment-method">{t("transactions.field.paymentMethod")}</Label>
            <Select
              id="tx-payment-method"
              value={form.paymentMethod}
              onChange={(event) =>
                setForm((state) => ({
                  ...state,
                  paymentMethod: event.target.value as PaymentMethod | "",
                }))
              }
            >
              <option value="">{t("transactions.paymentNotInformed")}</option>
              {PAYMENT_METHODS.map((method) => (
                <option key={method} value={method}>
                  {paymentMethodLabel(method, { description: true })}
                </option>
              ))}
            </Select>
          </div>

          {form.type === "EXPENSE" ? (
            <div className="grid gap-4 sm:grid-cols-2">
              <div className="space-y-2">
                <Label htmlFor="tx-inst-current">{t("transactions.field.installmentCurrent")}</Label>
                <Input
                  id="tx-inst-current"
                  inputMode="numeric"
                  placeholder={t("transactions.field.merchantPlaceholder")}
                  value={form.installmentCurrent}
                  onChange={(event) =>
                    setForm((state) => ({ ...state, installmentCurrent: event.target.value.replace(/\D/g, "") }))
                  }
                />
              </div>
              <div className="space-y-2">
                <Label htmlFor="tx-inst-total">{t("transactions.field.installmentTotal")}</Label>
                <Input
                  id="tx-inst-total"
                  inputMode="numeric"
                  placeholder={t("transactions.field.merchantPlaceholder")}
                  value={form.installmentTotal}
                  onChange={(event) =>
                    setForm((state) => ({ ...state, installmentTotal: event.target.value.replace(/\D/g, "") }))
                  }
                />
              </div>
            </div>
          ) : null}

          <div className="flex items-center justify-between rounded-xl border bg-muted/30 px-3 py-2.5">
            <div>
              <p className="text-xs font-medium">{t("transactions.reimbursableTitle")}</p>
              <p className="text-[10px] text-muted-foreground">{t("transactions.reimbursableHint")}</p>
            </div>
            <Switch
              checked={form.isReimbursable}
              onCheckedChange={(checked) => setForm((state) => ({ ...state, isReimbursable: checked }))}
              label={t("transactions.field.reimbursable")}
            />
          </div>

          {form.isReimbursable ? (
            <div className="space-y-2">
              <Label htmlFor="tx-status">{t("work.reimbursementStatus")}</Label>
              <Select
                id="tx-status"
                value={form.reimbursementStatus}
                onChange={(event) =>
                  setForm((state) => ({
                    ...state,
                    reimbursementStatus: event.target.value as ReimbursementStatus,
                  }))
                }
              >
                <option value="PENDING">{t("reimbursementStatus.PENDING")}</option>
                <option value="RECEIVED">{t("reimbursementStatus.RECEIVED")}</option>
                <option value="REJECTED">{t("reimbursementStatus.REJECTED")}</option>
              </Select>
            </div>
          ) : null}

          <div className="space-y-2">
            <Label htmlFor="tx-notes">{t("transactions.notesEncrypted")}</Label>
            <Textarea
              id="tx-notes"
              maxLength={500}
              placeholder={t("transactions.notesPlaceholder")}
              value={form.notes}
              onChange={(event) => setForm((state) => ({ ...state, notes: event.target.value }))}
            />
          </div>

          <div className="flex justify-end gap-2 pt-1">
            <Button type="button" variant="ghost" onClick={() => setDialogOpen(false)}>
              {t("transactions.cancel")}
            </Button>
            <Button type="submit" disabled={saving}>
              {saving ? <Loader2 className="size-4 animate-spin" /> : null}
              {editing ? t("transactions.save") : t("transactions.create")}
            </Button>
          </div>
        </form>
      </Dialog>

      <NewCategoryDialog
        open={categoryDialogOpen}
        onOpenChange={setCategoryDialogOpen}
        initialKind={form.type === "INCOME" ? "INCOME" : "EXPENSE"}
        onCreated={(category) => {
          setCategories((list) => [...list.filter((item) => item.id !== category.id), category]);
          setForm((state) => ({ ...state, categoryId: category.id }));
          router.refresh();
        }}
      />
    </div>
  );
}
