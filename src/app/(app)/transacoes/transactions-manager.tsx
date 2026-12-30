"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import {
  ArrowDownLeft,
  ArrowUpRight,
  Briefcase,
  Check,
  Link2,
  Loader2,
  Pencil,
  Plus,
  Search,
  Tag,
  Trash2,
  UploadCloud,
  User,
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
  ScopeEditToast,
  ScopeToggle,
  scopeLabelKey,
  scopeTooltipKey,
  type ScopeToastNotice,
} from "@/components/transaction-scope";
import {
  canReconcileAsCardPayment,
  reconciliationBadge,
  transactionTypeLinkKinds,
  type TransactionTypeLinkKind,
} from "@/lib/reconciliation-display";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Dialog } from "@/components/ui/dialog";
import { Input, Select, Textarea } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { AmountValue, MoneyColorLegend } from "@/components/ui/amount-value";
import { DuplicateLaunchDialog } from "@/components/transactions/duplicate-launch-dialog";
import { ApiError, deleteJson, patchJson, postJson } from "@/lib/client";
import { civilDateInBrazil } from "@/lib/date";
import type { DuplicateMatchDto } from "@/lib/repository";
import type { DuplicateConfidence } from "@/lib/transactions/duplicates";
import { useI18n } from "@/lib/i18n/provider";
import { usePrivacy } from "@/components/privacy/privacy-provider";
import { normalizeMerchantKey } from "@/lib/categorizer";
import {
  effectiveTransactionScope,
  needsPocketReversal,
  predictScopeUpdate,
} from "@/lib/finance/scope";
import {
  findFallbackCategory,
  isCategoryKindCompatible,
  isTypeFlowChange,
} from "@/lib/finance/type-change";
import type { MessageKey } from "@/lib/i18n";
import { PAYMENT_METHODS } from "@/lib/finance/payment-method";
import type {
  Category,
  PaymentMethod,
  ReimbursementStatus,
  Transaction,
  TransactionScope,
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
  scope: TransactionScope;
  reimbursementStatus: ReimbursementStatus;
  installmentCurrent: string;
  installmentTotal: string;
  notes: string;
};

/** Data civil atual no fuso do usuário (Brasil), nunca o dia UTC seguinte à noite. */
function todayCivilDate(): string {
  return civilDateInBrazil(new Date()) ?? new Date().toISOString().slice(0, 10);
}

const emptyForm = (): FormState => ({
  type: "EXPENSE",
  description: "",
  merchant: "",
  amount: "",
  date: todayCivilDate(),
  categoryId: "",
  paymentMethod: "",
  scope: "PERSONAL",
  reimbursementStatus: "PENDING",
  installmentCurrent: "",
  installmentTotal: "",
  notes: "",
});

function parseDisplayAmount(raw: string): number | null {
  const trimmed = raw.trim();
  if (!trimmed) return null;
  const value = trimmed.includes(",")
    ? Number(trimmed.replace(/\./g, "").replace(",", "."))
    : Number(trimmed);
  return Number.isFinite(value) ? value : null;
}

function toForm(tx: Transaction, locale: "pt-BR" | "en-US" = "pt-BR"): FormState {
  return {
    type: tx.type,
    description: tx.description,
    merchant: tx.merchant ?? "",
    amount: locale === "pt-BR" ? String(tx.amount).replace(".", ",") : String(tx.amount),
    date: tx.occurredAt.slice(0, 10),
    categoryId: tx.categoryId ?? "",
    paymentMethod: tx.paymentMethod ?? "",
    scope: effectiveTransactionScope(tx),
    reimbursementStatus:
      tx.reimbursementStatus === "NONE" || !tx.reimbursementStatus
        ? "PENDING"
        : tx.reimbursementStatus,
    installmentCurrent: tx.installmentCurrent ? String(tx.installmentCurrent) : "",
    installmentTotal: tx.installmentTotal ? String(tx.installmentTotal) : "",
    notes: tx.notes ?? "",
  };
}

type ScopeOverride = {
  scope: TransactionScope;
  isReimbursable: boolean;
  reimbursementStatus: ReimbursementStatus;
};

type ReverseDialogState =
  | {
      kind: "inline";
      tx: Transaction;
      nextScope: TransactionScope;
      sameIds: string[];
      total: number;
    }
  | { kind: "same"; ids: string[]; scope: TransactionScope; total: number; count: number }
  | { kind: "bulk"; ids: string[]; scope: TransactionScope; total: number; count: number }
  | { kind: "edit"; payload: Record<string, unknown>; total: number };

type UnlinkConfirmState = {
  payload: Record<string, unknown>;
  kinds: TransactionTypeLinkKind[];
  hasOppositeLeg: boolean;
};

type TypeChangeNotice = {
  typeLabel: string;
  categoryName: string | null;
  unlinked: boolean;
};

const TRANSACTION_ERROR_KEYS: Record<string, MessageKey> = {
  CONFIRM_REVERSE_POCKET_REQUIRED: "transactions.errors.confirmReversePocket",
  CONFIRM_UNLINK_REQUIRED: "transactions.errors.confirmUnlink",
  CATEGORY_KIND_MISMATCH: "transactions.errors.categoryKindMismatch",
  INVALID_CATEGORY: "transactions.errors.invalidCategory",
  NOT_FOUND: "transactions.errors.notFound",
  VALIDATION_ERROR: "transactions.errors.validation",
};

function transactionErrorText(
  err: unknown,
  t: (key: MessageKey) => string,
  fallbackKey: MessageKey,
): string {
  if (err instanceof ApiError) {
    const key = err.code ? TRANSACTION_ERROR_KEYS[err.code] : undefined;
    if (key) return t(key);
    if (err.status === 400 || err.status === 409 || err.status === 422) {
      return t("transactions.errors.validation");
    }
    return err.message || t(fallbackKey);
  }
  return t("transactions.errors.network");
}

const sameMerchantIdsFor = (tx: Transaction, list: Transaction[]): string[] => {
  if (tx.type === "TRANSFER") return [];
  const merchantKey = normalizeMerchantKey(tx.merchant || tx.description);
  return list
    .filter(
      (candidate) =>
        candidate.id !== tx.id &&
        candidate.type === tx.type &&
        candidate.type !== "TRANSFER" &&
        normalizeMerchantKey(candidate.merchant || candidate.description) === merchantKey,
    )
    .map((candidate) => candidate.id);
};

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
  const { t, locale, formatDate, categoryName, paymentMethodLabel } = useI18n();
  const { formatMoney: formatCurrency } = usePrivacy();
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
  const [scopeFilter, setScopeFilter] = React.useState<"ALL" | TransactionScope>("ALL");
  const [deletingId, setDeletingId] = React.useState<string | null>(null);
  const [deleteTarget, setDeleteTarget] = React.useState<Transaction | null>(null);
  const [deleteError, setDeleteError] = React.useState<string | null>(null);
  const [deleteNotice, setDeleteNotice] = React.useState<string | null>(null);
  const [selectedIds, setSelectedIds] = React.useState<Set<string>>(new Set());
  const [bulkCategoryId, setBulkCategoryId] = React.useState("");
  const [bulkMemorize, setBulkMemorize] = React.useState(false);
  const [bulkScopeMemorize, setBulkScopeMemorize] = React.useState(false);
  const [bulkBusy, setBulkBusy] = React.useState(false);
  const [bulkError, setBulkError] = React.useState<string | null>(null);
  const [bulkNotice, setBulkNotice] = React.useState<string | null>(null);
  const [reconcileBusyId, setReconcileBusyId] = React.useState<string | null>(null);
  const [reconcileNotice, setReconcileNotice] = React.useState<string | null>(null);
  const [reconcileError, setReconcileError] = React.useState<string | null>(null);
  const [scopeOverrides, setScopeOverrides] = React.useState<Record<string, ScopeOverride>>({});
  const [scopeNotice, setScopeNotice] = React.useState<ScopeToastNotice | null>(null);
  const [scopeMemoized, setScopeMemoized] = React.useState(false);
  const [scopeBusyAction, setScopeBusyAction] = React.useState<"memorize" | "apply" | null>(
    null,
  );
  const [scopeToastError, setScopeToastError] = React.useState<string | null>(null);
  const [scopeActionError, setScopeActionError] = React.useState<string | null>(null);
  const [reverseDialog, setReverseDialog] = React.useState<ReverseDialogState | null>(null);
  const [reverseBusy, setReverseBusy] = React.useState(false);
  const [unlinkDialog, setUnlinkDialog] = React.useState<UnlinkConfirmState | null>(null);
  const [typeNotice, setTypeNotice] = React.useState<{
    type: TransactionType;
    categoryName: string;
  } | null>(null);
  const [typeChangeNotice, setTypeChangeNotice] = React.useState<TypeChangeNotice | null>(null);
  const [duplicateDialog, setDuplicateDialog] = React.useState<{
    payload: Record<string, unknown>;
    confirmReversePocket: boolean;
    type: TransactionType;
    matches: DuplicateMatchDto[];
    confidence: DuplicateConfidence;
  } | null>(null);
  const [duplicateBusy, setDuplicateBusy] = React.useState(false);
  const quickEdit = useCategoryQuickEdit({ transactions });

  React.useEffect(() => {
    setTransactions(initialTransactions);
  }, [initialTransactions]);

  React.useEffect(() => {
    setCategories(initialCategories);
  }, [initialCategories]);

  React.useEffect(() => {
    setSelectedIds(new Set());
  }, [search, typeFilter, categoryFilter, scopeFilter]);

  // Remove overrides otimistas quando o servidor (RSC) devolve o mesmo estado.
  React.useEffect(() => {
    setScopeOverrides((current) => {
      let changed = false;
      const next = { ...current };
      for (const transaction of initialTransactions) {
        const override = next[transaction.id];
        if (!override) continue;
        const serverScope = effectiveTransactionScope(transaction);
        if (
          serverScope === override.scope &&
          transaction.isReimbursable === override.isReimbursable &&
          transaction.reimbursementStatus === override.reimbursementStatus
        ) {
          delete next[transaction.id];
          changed = true;
        }
      }
      return changed ? next : current;
    });
  }, [initialTransactions]);

  const displayedTransactions = React.useMemo(
    () =>
      quickEdit.merged.map((transaction) => {
        const override = scopeOverrides[transaction.id];
        if (!override) return transaction;
        return { ...transaction, ...override, scope: override.scope };
      }),
    [quickEdit.merged, scopeOverrides],
  );

  const filtered = React.useMemo(() => {
    const term = search.trim().toLowerCase();
    return displayedTransactions.filter((tx) => {
      if (typeFilter !== "ALL" && tx.type !== typeFilter) return false;
      if (categoryFilter !== "ALL" && tx.categoryId !== categoryFilter) return false;
      if (scopeFilter !== "ALL") {
        if (tx.type === "TRANSFER") return false;
        const txScope = effectiveTransactionScope(tx);
        if (txScope !== scopeFilter) return false;
      }
      if (term && !`${tx.description} ${tx.merchant ?? ""} ${tx.category?.name ?? ""}`.toLowerCase().includes(term)) {
        return false;
      }
      return true;
    });
  }, [displayedTransactions, search, typeFilter, categoryFilter, scopeFilter]);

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

  const applyServerTransactions = React.useCallback((updated: Transaction[]) => {
    if (updated.length === 0) return;
    const byId = new Map(updated.map((transaction) => [transaction.id, transaction]));
    setTransactions((list) => list.map((item) => byId.get(item.id) ?? item));
    setScopeOverrides((current) => {
      let changed = false;
      const next = { ...current };
      for (const transaction of updated) {
        if (next[transaction.id]) {
          delete next[transaction.id];
          changed = true;
        }
      }
      return changed ? next : current;
    });
  }, []);

  const scopeLabel = React.useCallback(
    (scope: TransactionScope) => t(scopeLabelKey(scope)),
    [t],
  );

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

  const performScopeUpdate = React.useCallback(
    async (
      tx: Transaction,
      nextScope: TransactionScope,
      confirmReversePocket: boolean,
      sameIds: string[],
    ): Promise<boolean> => {
      const prediction = predictScopeUpdate(tx, nextScope);
      const merchantKey = normalizeMerchantKey(tx.merchant || tx.description);
      setScopeActionError(null);
      setScopeToastError(null);
      setScopeMemoized(false);
      setScopeNotice({
        transactionId: tx.id,
        description: tx.description,
        merchantKey,
        scope: nextScope,
        sameIds,
      });
      setScopeOverrides((current) => ({
        ...current,
        [tx.id]: {
          scope: nextScope,
          isReimbursable: prediction.isReimbursable,
          reimbursementStatus: prediction.reimbursementStatus,
        },
      }));
      try {
        const data = await patchJson<{
          transaction: Transaction;
          ruleSaved?: boolean;
          pocketReversed?: boolean;
          pocketBalance?: number;
        }>(`/api/transactions/${tx.id}`, {
          scope: nextScope,
          ...(confirmReversePocket ? { confirmReversePocket: true } : {}),
        });
        const updated = data.transaction;
        setTransactions((list) =>
          list.map((item) => (item.id === tx.id ? updated : item)),
        );
        setScopeOverrides((current) => {
          const next = { ...current };
          delete next[tx.id];
          return next;
        });
        setScopeNotice({
          transactionId: updated.id,
          description: updated.description,
          merchantKey: normalizeMerchantKey(updated.merchant || updated.description),
          scope: effectiveTransactionScope(updated),
          sameIds,
        });
        router.refresh();
        return true;
      } catch (err) {
        setScopeOverrides((current) => {
          const next = { ...current };
          delete next[tx.id];
          return next;
        });
        setScopeNotice(null);
        const message = err instanceof ApiError ? err.message : t("scope.toast.error");
        setScopeActionError(message);
        return false;
      }
    },
    [router, t],
  );

  const changeScopeInline = React.useCallback(
    (tx: Transaction, nextScope: TransactionScope) => {
      if (tx.type === "TRANSFER") return;
      if (effectiveTransactionScope(tx) === nextScope) return;
      const sameIds = sameMerchantIdsFor(tx, displayedTransactions);
      setScopeActionError(null);
      if (needsPocketReversal(tx, { scope: nextScope })) {
        setReverseDialog({ kind: "inline", tx, nextScope, sameIds, total: tx.amount });
        return;
      }
      void performScopeUpdate(tx, nextScope, false, sameIds);
    },
    [displayedTransactions, performScopeUpdate],
  );

  const memorizeScopeFromToast = React.useCallback(async () => {
    if (!scopeNotice) return;
    if (scopeNotice.merchantKey.length < 2) {
      setScopeToastError(t("scope.toast.ruleSkipped"));
      return;
    }
    setScopeBusyAction("memorize");
    setScopeToastError(null);
    try {
      const data = await patchJson<{ ruleSaved?: boolean }>(
        `/api/transactions/${scopeNotice.transactionId}`,
        { memorizeScopeRule: true },
      );
      if (data.ruleSaved === false) {
        setScopeToastError(t("scope.toast.ruleSkipped"));
        return;
      }
      setScopeMemoized(true);
    } catch (err) {
      setScopeToastError(
        err instanceof ApiError ? err.message : t("scope.toast.memorizeError"),
      );
    } finally {
      setScopeBusyAction(null);
    }
  }, [scopeNotice, t]);

  const applyBulkScopeFromToast = React.useCallback(
    async (
      ids: string[],
      scope: TransactionScope,
      confirmReversePocket: boolean,
    ): Promise<boolean> => {
      setScopeBusyAction("apply");
      setScopeToastError(null);
      setScopeActionError(null);
      try {
        const data = await patchJson<{ transactions: Transaction[] }>(
          "/api/transactions/bulk-scope",
          {
            transactionIds: ids,
            scope,
            memorizeRules: false,
            ...(confirmReversePocket ? { confirmReversePocket: true } : {}),
          },
        );
        applyServerTransactions(data.transactions);
        setScopeNotice((current) => (current ? { ...current, sameIds: [] } : current));
        router.refresh();
        return true;
      } catch (err) {
        const message =
          err instanceof ApiError ? err.message : t("scope.toast.applySameError");
        setScopeToastError(message);
        setScopeActionError(message);
        return false;
      } finally {
        setScopeBusyAction(null);
      }
    },
    [applyServerTransactions, router, t],
  );

  const applyScopeToSameFromToast = React.useCallback(() => {
    if (!scopeNotice || scopeNotice.sameIds.length === 0) return;
    const ids = scopeNotice.sameIds;
    const scope = scopeNotice.scope;
    const reversalItems = displayedTransactions.filter(
      (tx) => ids.includes(tx.id) && needsPocketReversal(tx, { scope }),
    );
    if (reversalItems.length > 0) {
      setScopeActionError(null);
      setReverseDialog({
        kind: "same",
        ids,
        scope,
        total: reversalItems.reduce((acc, tx) => acc + tx.amount, 0),
        count: reversalItems.length,
      });
      return;
    }
    void applyBulkScopeFromToast(ids, scope, false);
  }, [applyBulkScopeFromToast, displayedTransactions, scopeNotice]);

  const runBulkScope = React.useCallback(
    async (
      ids: string[],
      scope: TransactionScope,
      confirmReversePocket: boolean,
      memorizeRules: boolean,
    ): Promise<boolean> => {
      setBulkBusy(true);
      setBulkError(null);
      setBulkNotice(null);
      setScopeActionError(null);
      try {
        const data = await patchJson<{
          updated: number;
          rulesSaved: number;
          reversedCount: number;
          reversedTotal: number;
          transactions: Transaction[];
          pocketBalance?: number;
        }>("/api/transactions/bulk-scope", {
          transactionIds: ids,
          scope,
          memorizeRules,
          ...(confirmReversePocket ? { confirmReversePocket: true } : {}),
        });
        applyServerTransactions(data.transactions);
        const rules =
          data.rulesSaved > 0
            ? t("transactions.bulk.rulesMemorized", { count: data.rulesSaved })
            : "";
        const reversed =
          data.reversedCount > 0
            ? ` ${t("scope.bulk.reversedNotice", {
                count: data.reversedCount,
                value: formatCurrency(data.reversedTotal),
              })}`
            : "";
        setBulkNotice(
          `${t("scope.bulk.notice", {
            count: data.updated,
            scope: scopeLabel(scope),
            rules,
          })}${reversed}`,
        );
        setSelectedIds(new Set());
        router.refresh();
        return true;
      } catch (err) {
        setBulkError(err instanceof ApiError ? err.message : t("scope.bulk.error"));
        return false;
      } finally {
        setBulkBusy(false);
      }
    },
    [applyServerTransactions, formatCurrency, router, scopeLabel, t],
  );

  const applyBulkScope = React.useCallback(
    (scope: TransactionScope) => {
      if (selectedIds.size === 0 || bulkBusy) return;
      const ids = Array.from(selectedIds);
      const reversalItems = displayedTransactions.filter(
        (tx) => ids.includes(tx.id) && needsPocketReversal(tx, { scope }),
      );
      if (reversalItems.length > 0) {
        setScopeActionError(null);
        setReverseDialog({
          kind: "bulk",
          ids,
          scope,
          total: reversalItems.reduce((acc, tx) => acc + tx.amount, 0),
          count: reversalItems.length,
        });
        return;
      }
      void runBulkScope(ids, scope, false, bulkScopeMemorize);
    },
    [bulkBusy, bulkScopeMemorize, displayedTransactions, runBulkScope, selectedIds],
  );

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

  const scopeSummary = React.useMemo(() => {
    let incomePersonal = 0;
    let incomeProfessional = 0;
    let expensePersonal = 0;
    let expenseProfessional = 0;
    let pendingProfessional = 0;
    for (const tx of filtered) {
      if (tx.type !== "INCOME" && tx.type !== "EXPENSE") continue;
      const scope = effectiveTransactionScope(tx);
      if (tx.type === "INCOME") {
        if (scope === "PROFESSIONAL") incomeProfessional += tx.amount;
        else incomePersonal += tx.amount;
      } else if (scope === "PROFESSIONAL") {
        expenseProfessional += tx.amount;
        if (tx.reimbursementStatus === "PENDING") pendingProfessional += tx.amount;
      } else {
        expensePersonal += tx.amount;
      }
    }
    return {
      incomePersonal,
      incomeProfessional,
      expensePersonal,
      expenseProfessional,
      pendingProfessional,
    };
  }, [filtered]);

  const openCreate = () => {
    setEditing(null);
    setForm(emptyForm());
    setError(null);
    setReverseDialog(null);
    setUnlinkDialog(null);
    setDuplicateDialog(null);
    setTypeNotice(null);
    setTypeChangeNotice(null);
    setScopeActionError(null);
    setDialogOpen(true);
  };

  const openEdit = (tx: Transaction) => {
    setEditing(tx);
    const nextForm = toForm(tx, locale);
    // Normaliza categoria legada incompatível com o tipo para a fallback.
    const currentCategory = categories.find((item) => item.id === nextForm.categoryId) ?? null;
    if (
      currentCategory &&
      nextForm.type !== "TRANSFER" &&
      !isCategoryKindCompatible(nextForm.type, currentCategory.kind)
    ) {
      nextForm.categoryId = findFallbackCategory(categories, nextForm.type)?.id ?? "";
    }
    setForm(nextForm);
    setError(null);
    setReverseDialog(null);
    setUnlinkDialog(null);
    setDuplicateDialog(null);
    setTypeNotice(null);
    setTypeChangeNotice(null);
    setScopeActionError(null);
    setDialogOpen(true);
  };

  const saveTransaction = React.useCallback(
    async (
      payload: Record<string, unknown>,
      confirmReversePocket: boolean,
      duplicateOptions?: { allowDuplicate?: boolean; dismissDuplicatePairs?: boolean },
    ): Promise<boolean> => {
      setSaving(true);
      setError(null);
      const requestPayload: Record<string, unknown> = {
        ...payload,
        ...(confirmReversePocket ? { confirmReversePocket: true } : {}),
        ...(duplicateOptions?.allowDuplicate ? { allowDuplicate: true } : {}),
        ...(duplicateOptions?.dismissDuplicatePairs ? { dismissDuplicatePairs: true } : {}),
      };
      try {
        if (editing) {
          const data = await patchJson<{
            transaction: Transaction;
            categoryAutoMapped?: boolean;
            typeChanged?: boolean;
            unlinkedKinds?: string[];
          }>(`/api/transactions/${editing.id}`, requestPayload);
          setTransactions((list) =>
            list.map((item) => (item.id === editing.id ? data.transaction : item)),
          );
          if (data.typeChanged) {
            const appliedCategoryName =
              data.categoryAutoMapped && data.transaction.category
                ? categoryName(data.transaction.category)
                : typeNotice && typeNotice.type === data.transaction.type
                  ? typeNotice.categoryName
                  : null;
            setTypeChangeNotice({
              typeLabel: t(`transactionType.${data.transaction.type}` as MessageKey),
              categoryName: appliedCategoryName,
              unlinked: Array.isArray(data.unlinkedKinds) && data.unlinkedKinds.length > 0,
            });
          } else {
            setTypeChangeNotice(null);
          }
        } else {
          const data = await postJson<{ transaction: Transaction }>(
            "/api/transactions",
            requestPayload,
          );
          setTransactions((list) => [data.transaction, ...list]);
        }
        setDialogOpen(false);
        setReverseDialog(null);
        setUnlinkDialog(null);
        setDuplicateDialog(null);
        setScopeActionError(null);
        router.refresh();
        return true;
      } catch (err) {
        if (err instanceof ApiError && err.status === 409 && err.code === "DUPLICATE_DETECTED") {
          const matches = Array.isArray(err.data.matches)
            ? (err.data.matches as DuplicateMatchDto[])
            : [];
          const confidence = (err.data.confidence as DuplicateConfidence | undefined) ?? "MEDIUM";
          setDuplicateDialog({
            payload: requestPayload,
            confirmReversePocket,
            type: (payload.type as TransactionType | undefined) ?? editing?.type ?? "EXPENSE",
            matches,
            confidence,
          });
          return false;
        }
        setError(transactionErrorText(err, t, "transactions.saveError"));
        return false;
      } finally {
        setSaving(false);
      }
    },
    [categoryName, editing, router, t, typeNotice],
  );

  const confirmDuplicateLaunch = async ({ dismissPair }: { dismissPair: boolean }) => {
    if (!duplicateDialog) return;
    setDuplicateBusy(true);
    try {
      const ok = await saveTransaction(
        duplicateDialog.payload,
        duplicateDialog.confirmReversePocket,
        { allowDuplicate: true, dismissDuplicatePairs: dismissPair },
      );
      setDuplicateDialog(null);
      if (!ok) setDuplicateBusy(false);
    } finally {
      setDuplicateBusy(false);
    }
  };

  const finalizeSubmit = async (payload: Record<string, unknown>) => {
    const scope: TransactionScope = form.type === "TRANSFER" ? "PERSONAL" : form.scope;
    // Edição que tira uma despesa PROFISSIONAL já recebida do escopo
    // profissional (ou muda o tipo) exige confirmação explícita do cofre.
    if (
      editing &&
      needsPocketReversal(editing, {
        type: form.type,
        scope,
        isReimbursable: Boolean(payload.isReimbursable),
      })
    ) {
      setReverseDialog({ kind: "edit", payload, total: editing.amount });
      return;
    }
    await saveTransaction(payload, false);
  };

  const submit = async (event: React.FormEvent) => {
    event.preventDefault();
    setError(null);

    const amount = parseDisplayAmount(form.amount);
    if (amount === null || amount <= 0) {
      setError(t("transactions.amountError"));
      return;
    }

    const scope: TransactionScope = form.type === "TRANSFER" ? "PERSONAL" : form.scope;
    const payload: Record<string, unknown> = {
      type: form.type,
      description: form.description.trim(),
      merchant: form.merchant.trim() || null,
      amount,
      occurredAt: form.date,
      categoryId: form.categoryId || null,
      paymentMethod: form.paymentMethod || null,
      scope,
      isReimbursable: form.type === "EXPENSE" && scope === "PROFESSIONAL",
      reimbursementStatus:
        form.type === "EXPENSE" && scope === "PROFESSIONAL" ? form.reimbursementStatus : "NONE",
      installmentCurrent: form.installmentCurrent ? Number(form.installmentCurrent) : null,
      installmentTotal: form.installmentTotal ? Number(form.installmentTotal) : null,
      notes: form.notes.trim() || null,
    };
    if (editing && editing.source !== "MANUAL" && editingAmountChanged) {
      payload.manualAmountOverride = true;
    }

    // Alterar o tipo de lançamento vinculado a conciliação exige confirmação
    // explícita de desvinculação (modal próprio) antes do envio.
    const editingLinkKinds = editing ? transactionTypeLinkKinds(editing) : [];
    const editingTypeChanged = Boolean(editing && form.type !== editing.type);
    const needsUnlinkConfirm = editingTypeChanged && editingLinkKinds.length > 0;
    if (needsUnlinkConfirm && payload.confirmUnlink !== true) {
      setUnlinkDialog({
        payload,
        kinds: editingLinkKinds,
        hasOppositeLeg: Boolean(editing?.transferGroupId),
      });
      return;
    }

    await finalizeSubmit(payload);
  };

  const confirmUnlinkAndSubmit = async () => {
    if (!unlinkDialog) return;
    const payload = { ...unlinkDialog.payload, confirmUnlink: true };
    setUnlinkDialog(null);
    await finalizeSubmit(payload);
  };

  const handleFormTypeSelect = (nextType: TransactionType) => {
    setError(null);
    setUnlinkDialog(null);
    const flowChanged = isTypeFlowChange(form.type, nextType);
    const current = categories.find((category) => category.id === form.categoryId) ?? null;
    const compatible = current ? isCategoryKindCompatible(nextType, current.kind) : false;
    let nextCategoryId = form.categoryId;
    let appliedFallbackName: string | null = null;
    if (nextType === "TRANSFER") {
      if (current && current.kind === "INCOME") nextCategoryId = "";
    } else if (flowChanged) {
      // Troca de fluxo: sempre pré-seleciona a categoria fallback do novo tipo
      // (Outras Receitas para Entrada; Outros para Saída/Estorno) com aviso.
      const fallback = findFallbackCategory(categories, nextType);
      if (fallback) {
        nextCategoryId = fallback.id;
        appliedFallbackName = categoryName(fallback);
      } else {
        nextCategoryId = "";
      }
    } else if (!compatible) {
      nextCategoryId = "";
    }
    setForm((state) => ({
      ...state,
      type: nextType,
      scope: nextType === "TRANSFER" ? "PERSONAL" : state.scope,
      categoryId: nextCategoryId,
    }));
    setTypeNotice(
      appliedFallbackName ? { type: nextType, categoryName: appliedFallbackName } : null,
    );
  };

  const executeReverseConfirm = async () => {
    if (!reverseDialog) return;
    setReverseBusy(true);
    setScopeActionError(null);
    try {
      let ok = false;
      if (reverseDialog.kind === "inline") {
        ok = await performScopeUpdate(
          reverseDialog.tx,
          reverseDialog.nextScope,
          true,
          reverseDialog.sameIds,
        );
      } else if (reverseDialog.kind === "same") {
        ok = await applyBulkScopeFromToast(reverseDialog.ids, reverseDialog.scope, true);
      } else if (reverseDialog.kind === "bulk") {
        ok = await runBulkScope(
          reverseDialog.ids,
          reverseDialog.scope,
          true,
          bulkScopeMemorize,
        );
      } else {
        ok = await saveTransaction(reverseDialog.payload, true);
      }
      if (ok) setReverseDialog(null);
    } finally {
      setReverseBusy(false);
    }
  };

  const openDeleteDialog = (tx: Transaction) => {
    setDeleteError(null);
    setDeleteTarget(tx);
  };

  const confirmDelete = async () => {
    if (!deleteTarget) return;
    const tx = deleteTarget;
    const requiresReverse =
      tx.type === "EXPENSE" &&
      effectiveTransactionScope(tx) === "PROFESSIONAL" &&
      tx.reimbursementStatus === "RECEIVED";
    setDeletingId(tx.id);
    setDeleteError(null);
    try {
      const data = await deleteJson<{ reversedPocketAmount?: number }>(
        `/api/transactions/${tx.id}${
          requiresReverse ? "?confirmReversePocket=true" : ""
        }`,
        requiresReverse ? { confirmReversePocket: true } : undefined,
      );
      setTransactions((list) => list.filter((item) => item.id !== tx.id));
      setSelectedIds((current) => {
        const next = new Set(current);
        next.delete(tx.id);
        return next;
      });
      setDeleteTarget(null);
      if (requiresReverse && (data.reversedPocketAmount ?? 0) > 0) {
        setDeleteNotice(
          t("transactions.deleteReverseDone", {
            value: formatCurrency(data.reversedPocketAmount ?? tx.amount),
          }),
        );
      } else {
        setDeleteNotice(t("transactions.deleteDone"));
      }
      router.refresh();
    } catch (err) {
      setDeleteError(err instanceof ApiError ? err.message : t("transactions.deleteError"));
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

  const corporateCategory = React.useMemo(
    () => categories.find((category) => category.kind === "INCOME" && category.slug === "reembolsos"),
    [categories],
  );

  const editingLinkKinds = React.useMemo(
    () => (editing ? transactionTypeLinkKinds(editing) : []),
    [editing],
  );
  const editingTypeChanged = Boolean(editing && form.type !== editing.type);
  const editingAmountChanged = React.useMemo(() => {
    if (!editing) return false;
    const parsed = parseDisplayAmount(form.amount);
    return (
      parsed !== null &&
      Math.round(parsed * 100) !== Math.round(editing.amount * 100)
    );
  }, [editing, form.amount]);
  const needsUnlinkConfirm = editingTypeChanged && editingLinkKinds.length > 0;
  const linkContextText = editingLinkKinds
    .map((kind) => t(`transactions.link.${kind}` as MessageKey))
    .join(" ");
  const duplicateProposed = duplicateDialog
    ? {
        type: duplicateDialog.type,
        description: String(duplicateDialog.payload.description ?? ""),
        amount: Number(duplicateDialog.payload.amount ?? 0),
        date: String(duplicateDialog.payload.occurredAt ?? "").slice(0, 10) || todayCivilDate(),
        categoryId: (duplicateDialog.payload.categoryId as string | null) ?? null,
        paymentMethod: (duplicateDialog.payload.paymentMethod as PaymentMethod | null) ?? null,
        scope: (duplicateDialog.payload.scope as TransactionScope) ?? "PERSONAL",
        accountAlias: null,
      }
    : null;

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
      {deleteNotice ? (
        <Alert variant="success" data-testid="delete-tx-notice">
          {deleteNotice}
        </Alert>
      ) : null}
      {bulkError ? <Alert variant="destructive">{bulkError}</Alert> : null}
      {scopeActionError && !reverseDialog ? (
        <Alert variant="destructive" data-testid="scope-action-error">
          {scopeActionError}
        </Alert>
      ) : null}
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
      {typeChangeNotice ? (
        <Alert variant="success" data-testid="type-change-notice">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span>
              {t("transactions.typeChange.saved", { type: typeChangeNotice.typeLabel })}
              {typeChangeNotice.categoryName
                ? ` ${t("transactions.typeChange.categoryApplied", {
                    category: typeChangeNotice.categoryName,
                  })}`
                : ""}
              {typeChangeNotice.unlinked
                ? ` ${t("transactions.typeChange.unlinked")}`
                : ""}
            </span>
            <button
              type="button"
              onClick={() => setTypeChangeNotice(null)}
              className="text-[11px] font-medium underline"
              aria-label={t("common.closeAria")}
            >
              {t("common.closeAria")}
            </button>
          </div>
        </Alert>
      ) : null}

      <Card data-testid="transactions-scope-summary" className="p-4">
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
          <p className="text-[10px] font-semibold uppercase tracking-wider text-muted-foreground">
            {t("scope.summary.filteredTitle")}
          </p>
          <div className="flex items-center gap-3 text-[10px] text-muted-foreground">
            <span className="inline-flex items-center gap-1">
              <User className="size-3 text-slate-600 dark:text-slate-300" /> {t("scope.personal")}
            </span>
            <span className="inline-flex items-center gap-1">
              <Briefcase className="size-3 text-indigo-700 dark:text-indigo-300" />{" "}
              {t("scope.professional")}
            </span>
          </div>
        </div>
        <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
          <div className="rounded-xl border bg-muted/20 p-3" data-testid="scope-summary-income-personal">
            <div className="flex items-center gap-1.5 text-[10px] uppercase tracking-wider text-muted-foreground">
              <ArrowUpRight className="size-3.5 text-emerald-600" /> {t("scope.summary.incomePersonal")}
            </div>
            <AmountValue
              value={scopeSummary.incomePersonal}
              transactionType="INCOME"
              className="mt-1.5 text-lg"
            />
          </div>
          <div className="rounded-xl border bg-muted/20 p-3" data-testid="scope-summary-income-professional">
            <div className="flex items-center gap-1.5 text-[10px] uppercase tracking-wider text-muted-foreground">
              <Briefcase className="size-3.5 text-indigo-700 dark:text-indigo-300" />{" "}
              {t("scope.summary.incomeProfessional")}
            </div>
            <AmountValue
              value={scopeSummary.incomeProfessional}
              transactionType="INCOME"
              className="mt-1.5 text-lg"
            />
          </div>
          <div className="rounded-xl border bg-muted/20 p-3" data-testid="scope-summary-expense-personal">
            <div className="flex items-center gap-1.5 text-[10px] uppercase tracking-wider text-muted-foreground">
              <ArrowDownLeft className="size-3.5 text-red-500" /> {t("scope.summary.expensePersonal")}
            </div>
            <AmountValue
              value={scopeSummary.expensePersonal}
              transactionType="EXPENSE"
              className="mt-1.5 text-lg"
            />
          </div>
          <div className="rounded-xl border bg-muted/20 p-3" data-testid="scope-summary-expense-professional">
            <div className="flex items-center gap-1.5 text-[10px] uppercase tracking-wider text-muted-foreground">
              <Briefcase className="size-3.5 text-indigo-700 dark:text-indigo-300" />{" "}
              {t("scope.summary.expenseProfessional")}
            </div>
            <AmountValue
              value={scopeSummary.expenseProfessional}
              transactionType="EXPENSE"
              className="mt-1.5 text-lg"
            />
            {scopeSummary.pendingProfessional > 0 ? (
              <p className="mt-1 text-[10px] text-amber-700 dark:text-amber-300" data-testid="scope-summary-pending">
                {t("scope.summary.pendingLabel", {
                  value: formatCurrency(scopeSummary.pendingProfessional),
                })}
              </p>
            ) : null}
          </div>
        </div>
      </Card>

      <Card>
        <CardContent className="p-4">
          <div className="flex flex-col gap-3 xl:flex-row xl:items-center">
            <div className="relative flex-1">
              <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
              <Input
                placeholder={t("transactions.searchPlaceholder")}
                className="pl-9"
                value={search}
                onChange={(event) => setSearch(event.target.value)}
              />
            </div>
            <Select value={typeFilter} onChange={(event) => setTypeFilter(event.target.value as typeof typeFilter)} className="xl:w-40">
              <option value="ALL">{t("transactions.allTypes")}</option>
              <option value="INCOME">{t("transactions.income")}</option>
              <option value="EXPENSE">{t("transactions.expense")}</option>
              <option value="REFUND">{t("transactions.refund")}</option>
              <option value="TRANSFER">{t("transactions.transfer")}</option>
            </Select>
            <Select value={categoryFilter} onChange={(event) => setCategoryFilter(event.target.value)} className="xl:w-48">
              <option value="ALL">{t("transactions.allCategories")}</option>
              {categories.map((category) => (
                <option key={category.id} value={category.id}>
                  {categoryName(category)}
                </option>
              ))}
            </Select>
            <div
              role="group"
              aria-label={t("scope.filter.groupAria")}
              data-testid="scope-filter"
              className="inline-flex shrink-0 items-center gap-0.5 rounded-full border bg-muted/30 p-0.5"
            >
              {(["ALL", "PERSONAL", "PROFESSIONAL"] as const).map((option) => {
                const active = scopeFilter === option;
                const label =
                  option === "ALL"
                    ? t("scope.filter.all")
                    : option === "PERSONAL"
                      ? t("scope.filter.personal")
                      : t("scope.filter.professional");
                return (
                  <button
                    key={option}
                    type="button"
                    data-testid={`scope-filter-${option.toLowerCase()}`}
                    aria-pressed={active}
                    onClick={() => setScopeFilter(option)}
                    className={cn(
                      "rounded-full px-2.5 py-1 text-[11px] font-medium transition",
                      active
                        ? option === "PROFESSIONAL"
                          ? "bg-indigo-50 text-indigo-700 shadow-sm dark:bg-indigo-950/60 dark:text-indigo-200"
                          : "bg-slate-100 text-slate-700 shadow-sm dark:bg-slate-800 dark:text-slate-100"
                        : "text-muted-foreground hover:text-foreground",
                    )}
                  >
                    {label}
                  </button>
                );
              })}
            </div>
          </div>
        </CardContent>
      </Card>

      <Card>
        <div className="px-3 pt-3">
          <MoneyColorLegend testId="transactions-money-legend" />
        </div>
        <div className="scroll-thin overflow-x-auto">
          <table className="w-full min-w-[1080px] text-left text-xs">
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
                <th className="px-4 py-3 font-medium">{t("scope.label")}</th>
                <th className="px-4 py-3 font-medium">{t("transactions.reimbursementCol")}</th>
                <th className="px-4 py-3 text-right font-medium">{t("common.actions")}</th>
              </tr>
            </thead>
            <tbody>
              {filtered.map((tx) => {
                const txScope = effectiveTransactionScope(tx);
                return (
                <tr
                  key={tx.id}
                  data-testid={`tx-row-${tx.id}`}
                  data-type={tx.type}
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
                    {tx.manualTypeOverride ? (
                      <Badge
                        variant="outline"
                        className="mt-1 text-[9px] font-medium"
                        data-testid={`tx-manual-type-${tx.id}`}
                      >
                        {t("transactions.manualTypeBadge")}
                      </Badge>
                    ) : null}
                    {tx.manualAmountOverride ? (
                      <Badge
                        variant="warning"
                        className="mt-1 text-[9px] font-medium"
                        data-testid={`tx-manual-amount-${tx.id}`}
                      >
                        {t("transactions.manualAmountBadge")}
                      </Badge>
                    ) : null}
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
                            : reconciliationBadge(tx)!.kind === "cross-account"
                              ? "badge.crossAccountReconciled"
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
                      testId={`tx-amount-${tx.id}`}
                    />
                  </td>
                  <td className="whitespace-nowrap px-4 py-3">
                    <ScopeToggle
                      value={txScope}
                      type={tx.type}
                      onChange={(next) => changeScopeInline(tx, next)}
                      disabled={tx.type === "TRANSFER"}
                      size="sm"
                      description={tx.description}
                      testId={`tx-scope-${tx.id}`}
                    />
                  </td>
                  <td className="whitespace-nowrap px-4 py-3" data-testid={`tx-reimbursement-${tx.id}`}>
                    {tx.type === "INCOME" && txScope === "PROFESSIONAL" ? (
                      <div className="flex flex-col items-start gap-0.5">
                        <Badge
                          variant="secondary"
                          className="border border-indigo-200 bg-indigo-50 text-[9px] text-indigo-700 dark:border-indigo-900 dark:bg-indigo-950/60 dark:text-indigo-200"
                          data-testid={`tx-corporate-badge-${tx.id}`}
                        >
                          <Briefcase className="size-3" /> {t("scope.professionalIncome")}
                        </Badge>
                        <span className="text-[9px] text-muted-foreground">
                          {t("scope.corporateBadge")}
                        </span>
                      </div>
                    ) : tx.type === "EXPENSE" && tx.isReimbursable ? (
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
                    ) : tx.type === "REFUND" && txScope === "PROFESSIONAL" ? (
                      <Badge
                        variant="secondary"
                        className="border border-indigo-200 bg-indigo-50 text-[9px] text-indigo-700 dark:border-indigo-900 dark:bg-indigo-950/60 dark:text-indigo-200"
                      >
                        {t("scope.corporateBadge")}
                      </Badge>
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
                        data-testid={`tx-edit-${tx.id}`}
                      >
                        <Pencil className="size-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => openDeleteDialog(tx)}
                        disabled={deletingId === tx.id}
                        className="rounded p-1.5 text-muted-foreground transition hover:bg-red-500/10 hover:text-red-600 disabled:opacity-50"
                        aria-label={t("transactions.delete")}
                      >
                        {deletingId === tx.id ? <Loader2 className="size-3.5 animate-spin" /> : <Trash2 className="size-3.5" />}
                      </button>
                    </div>
                  </td>
                </tr>
                );
              })}
              {filtered.length === 0 ? (
                <tr>
                  <td colSpan={9} className="px-4 py-12 text-center text-sm text-muted-foreground">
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
          className="fixed bottom-4 left-1/2 z-40 flex w-[min(96vw,980px)] -translate-x-1/2 flex-col gap-2 rounded-2xl border bg-card p-3 shadow-2xl"
          data-testid="bulk-category-bar"
        >
          <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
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
          <div className="flex flex-wrap items-center gap-2 border-t border-border/60 pt-2">
            <span className="whitespace-nowrap text-xs font-medium">{t("scope.bulk.title")}</span>
            <Button
              type="button"
              size="sm"
              variant="outline"
              className="h-8 gap-1 text-[11px] text-slate-700 dark:text-slate-200"
              disabled={bulkBusy}
              onClick={() => applyBulkScope("PERSONAL")}
              data-testid="bulk-scope-personal"
            >
              <User className="size-3.5" /> {t("scope.personal")}
            </Button>
            <Button
              type="button"
              size="sm"
              variant="outline"
              className="h-8 gap-1 text-[11px] text-indigo-700 dark:text-indigo-200"
              disabled={bulkBusy}
              onClick={() => applyBulkScope("PROFESSIONAL")}
              data-testid="bulk-scope-professional"
            >
              <Briefcase className="size-3.5" /> {t("scope.professional")}
            </Button>
            <label className="flex items-center gap-1.5 whitespace-nowrap text-[10px] text-muted-foreground">
              <input
                type="checkbox"
                checked={bulkScopeMemorize}
                onChange={(event) => setBulkScopeMemorize(event.target.checked)}
                data-testid="bulk-scope-memorize"
                className="size-3.5 accent-primary"
              />
              {t("scope.bulk.memorize")}
            </label>
          </div>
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

      <ScopeEditToast
        notice={scopeNotice}
        memoized={scopeMemoized}
        busyAction={scopeBusyAction}
        error={scopeToastError}
        onMemorize={() => void memorizeScopeFromToast()}
        onApplySame={() => applyScopeToSameFromToast()}
        onDismiss={() => {
          setScopeNotice(null);
          setScopeToastError(null);
          setScopeMemoized(false);
        }}
      />

      <Dialog
        open={Boolean(deleteTarget)}
        onOpenChange={(open) => {
          if (!open && !deletingId) {
            setDeleteTarget(null);
            setDeleteError(null);
          }
        }}
        title={t("transactions.deleteTitle")}
        description={
          deleteTarget
            ? t("transactions.deleteConfirm", { description: deleteTarget.description })
            : undefined
        }
      >
        {deleteTarget ? (
          <div className="space-y-4" data-testid="delete-tx-dialog">
            {deleteTarget.type === "EXPENSE" &&
            effectiveTransactionScope(deleteTarget) === "PROFESSIONAL" &&
            deleteTarget.reimbursementStatus === "RECEIVED" ? (
              <Alert
                variant="warning"
                title={t("transactions.deleteReverseTitle")}
                data-testid="delete-tx-reverse-warning"
              >
                <p>{t("transactions.deleteReverseWarning")}</p>
                <div className="mt-2 flex items-center justify-between gap-2 rounded-lg border bg-background px-3 py-2">
                  <span className="text-[10px] uppercase tracking-wider text-muted-foreground">
                    {t("scope.reverse.amountLabel")}
                  </span>
                  <AmountValue
                    value={deleteTarget.amount}
                    transactionType="EXPENSE"
                    className="text-sm"
                  />
                </div>
              </Alert>
            ) : null}
            {deleteError ? <Alert variant="destructive">{deleteError}</Alert> : null}
            <div className="flex justify-end gap-2">
              <Button
                type="button"
                variant="ghost"
                onClick={() => {
                  if (!deletingId) {
                    setDeleteTarget(null);
                    setDeleteError(null);
                  }
                }}
                disabled={Boolean(deletingId)}
                data-testid="delete-tx-cancel"
              >
                {t("common.cancel")}
              </Button>
              <Button
                type="button"
                variant="destructive"
                onClick={() => void confirmDelete()}
                disabled={Boolean(deletingId)}
                data-testid="delete-tx-confirm"
              >
                {deletingId ? <Loader2 className="size-4 animate-spin" /> : <Trash2 className="size-4" />}
                {deleteTarget.type === "EXPENSE" &&
                effectiveTransactionScope(deleteTarget) === "PROFESSIONAL" &&
                deleteTarget.reimbursementStatus === "RECEIVED"
                  ? t("transactions.deleteConfirmReverse")
                  : t("transactions.deleteConfirmAction")}
              </Button>
            </div>
          </div>
        ) : null}
      </Dialog>

      <Dialog
        open={Boolean(reverseDialog && reverseDialog.kind !== "edit")}
        onOpenChange={(open) => {
          if (!open && !reverseBusy) {
            setReverseDialog(null);
            setScopeActionError(null);
          }
        }}
        title={t("scope.reverse.title")}
        description={t("scope.reverse.description")}
      >
        {reverseDialog && reverseDialog.kind !== "edit" ? (
          <div className="space-y-4" data-testid="reverse-pocket-dialog">
            <div className="flex items-center justify-between gap-2 rounded-lg border bg-muted/20 px-3 py-2">
              <span className="text-[10px] uppercase tracking-wider text-muted-foreground">
                {t("scope.reverse.amountLabel")}
              </span>
              <AmountValue
                value={reverseDialog.total}
                transactionType="EXPENSE"
                className="text-sm"
              />
            </div>
            {scopeActionError ? <Alert variant="destructive">{scopeActionError}</Alert> : null}
            <div className="flex justify-end gap-2">
              <Button
                type="button"
                variant="ghost"
                onClick={() => {
                  if (!reverseBusy) {
                    setReverseDialog(null);
                    setScopeActionError(null);
                  }
                }}
                disabled={reverseBusy}
                data-testid="reverse-pocket-cancel"
              >
                {t("scope.reverse.cancel")}
              </Button>
              <Button
                type="button"
                onClick={() => void executeReverseConfirm()}
                disabled={reverseBusy}
                data-testid="reverse-pocket-confirm"
              >
                {reverseBusy ? <Loader2 className="size-4 animate-spin" /> : null}
                {reverseBusy ? t("scope.reverse.busy") : t("scope.reverse.confirm")}
              </Button>
            </div>
          </div>
        ) : null}
      </Dialog>

      <Dialog
        open={dialogOpen}
        onOpenChange={(open) => {
          setDialogOpen(open);
          if (!open) {
            setReverseDialog(null);
            setUnlinkDialog(null);
            setDuplicateDialog(null);
            setTypeNotice(null);
            setScopeActionError(null);
          }
        }}
        title={editing ? t("transactions.editTitle") : t("transactions.newTitle")}
        description={t("transactions.dialogDesc")}
      >
        {error ? (
          <div
            className="mb-4 rounded-lg border border-red-500/30 bg-red-500/8 p-3 text-xs text-red-700 dark:text-red-300"
            data-testid="tx-form-error"
            role="alert"
          >
            {error}
          </div>
        ) : null}

        <form onSubmit={submit} className="space-y-4">
          {editing?.manualTypeOverride || editing?.manualAmountOverride ? (
            <div className="flex flex-wrap justify-end gap-1.5">
              {editing?.manualTypeOverride ? (
                <Badge
                  variant="outline"
                  className="text-[9px] font-medium"
                  data-testid="tx-manual-type-badge"
                >
                  {t("transactions.manualTypeBadge")}
                </Badge>
              ) : null}
              {editing?.manualAmountOverride ? (
                <Badge
                  variant="warning"
                  className="text-[9px] font-medium"
                  data-testid="tx-manual-amount-badge"
                >
                  {t("transactions.manualAmountBadge")}
                </Badge>
              ) : null}
            </div>
          ) : null}

          {editing && editing.source !== "MANUAL" && (editingAmountChanged || editing.manualAmountOverride) ? (
            <Alert
              variant={editingAmountChanged ? "warning" : "info"}
              className="py-2.5 text-[11px]"
              data-testid="tx-manual-amount-alert"
            >
              {editingAmountChanged
                ? t("transactions.manualAmountChangeHint")
                : t("transactions.manualAmountRecordedHint")}
            </Alert>
          ) : null}

          {editing && editingLinkKinds.length > 0 ? (
            <div
              className="rounded-xl border border-blue-500/30 bg-blue-500/5 p-3 text-[11px]"
              data-testid="tx-linked-notice"
              data-link-kinds={editingLinkKinds.join(",")}
            >
              <p className="flex items-center gap-1.5 font-semibold text-blue-800 dark:text-blue-200">
                <Link2 className="size-3.5" /> {t("transactions.link.title")}
              </p>
              <p className="mt-1 text-muted-foreground">{linkContextText}</p>
              {needsUnlinkConfirm ? (
                <p
                  className="mt-1 font-medium text-amber-700 dark:text-amber-300"
                  data-testid="tx-unlink-warning"
                >
                  {t("transactions.link.changeHint")}
                </p>
              ) : null}
            </div>
          ) : null}

          <div className="grid gap-4 sm:grid-cols-2">
            <div className="space-y-2">
              <Label htmlFor="tx-type">{t("transactions.field.type")}</Label>
              <Select
                id="tx-type"
                data-testid="tx-type"
                value={form.type}
                onChange={(event) => handleFormTypeSelect(event.target.value as TransactionType)}
              >
                <option value="EXPENSE">{t("transactions.field.expense")}</option>
                <option value="INCOME">{t("transactions.field.income")}</option>
                <option value="REFUND">{t("transactions.field.refund")}</option>
                <option value="TRANSFER">{t("transactions.field.transfer")}</option>
              </Select>
              {typeNotice ? (
                <p
                  className="text-[10px] font-medium text-emerald-700 dark:text-emerald-300"
                  data-testid="tx-type-category-notice"
                >
                  {t("transactions.typeChange.categoryApplied", {
                    category: typeNotice.categoryName,
                  })}
                </p>
              ) : null}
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
            <p className="text-[10px] leading-snug text-muted-foreground" data-testid="free-text-pii-notice">
              {t("privacy.freeTextPiiNotice")}
            </p>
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
              onChange={(event) => {
                setTypeNotice(null);
                setForm((state) => ({ ...state, categoryId: event.target.value }));
              }}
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

          <div className="space-y-2 rounded-xl border bg-muted/30 px-3 py-2.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="min-w-0 flex-1">
                <p className="text-xs font-medium">{t("scope.label")}</p>
                <p className="text-[10px] text-muted-foreground">{t(scopeTooltipKey(form.type))}</p>
              </div>
              <ScopeToggle
                value={form.scope}
                type={form.type}
                onChange={(next) => setForm((state) => ({ ...state, scope: next }))}
                disabled={form.type === "TRANSFER"}
                size="md"
                description={form.description}
                testId="tx-scope-toggle"
              />
            </div>
            {form.type === "EXPENSE" && form.scope === "PROFESSIONAL" ? (
              <p
                className="text-[10px] font-medium text-indigo-700 dark:text-indigo-300"
                data-testid="tx-scope-expense-hint"
              >
                {t("scope.hint.expenseProfessional")}
              </p>
            ) : null}
            {form.type === "INCOME" && form.scope === "PROFESSIONAL" ? (
              <div
                className="flex flex-wrap items-center gap-2 text-[10px] font-medium text-indigo-700 dark:text-indigo-300"
                data-testid="tx-scope-income-hint"
              >
                <span>{t("scope.hint.incomeProfessional")}</span>
                {corporateCategory && form.categoryId !== corporateCategory.id ? (
                  <button
                    type="button"
                    className="rounded-full border border-indigo-300 px-2 py-0.5 text-[10px] font-semibold hover:bg-indigo-50 dark:border-indigo-800 dark:hover:bg-indigo-950/60"
                    onClick={() => {
                      setTypeNotice(null);
                      setForm((state) => ({ ...state, categoryId: corporateCategory.id }));
                    }}
                    data-testid="tx-use-corporate-category"
                  >
                    {t("scope.hint.useCorporateCategory")}
                  </button>
                ) : null}
              </div>
            ) : null}
            {form.type === "TRANSFER" ? (
              <p className="text-[10px] text-muted-foreground" data-testid="tx-scope-transfer-hint">
                {t("scope.hint.transfer")}
              </p>
            ) : null}
            {form.type === "REFUND" ? (
              <p className="text-[10px] text-muted-foreground">{t("scope.hint.refund")}</p>
            ) : null}
          </div>

          {form.type === "EXPENSE" && form.scope === "PROFESSIONAL" ? (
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
            <p className="text-[10px] leading-snug text-muted-foreground" data-testid="free-text-pii-notice">
              {t("privacy.freeTextPiiNotice")}
            </p>
          </div>

          {reverseDialog && reverseDialog.kind === "edit" ? (
            <div
              className="space-y-3 rounded-xl border border-amber-500/40 bg-amber-500/5 p-3"
              data-testid="reverse-pocket-dialog"
            >
              <p className="text-sm font-semibold">{t("scope.reverse.title")}</p>
              <p className="text-[11px] text-muted-foreground">{t("scope.reverse.description")}</p>
              <div className="flex items-center justify-between gap-2 rounded-lg border bg-background px-3 py-2">
                <span className="text-[10px] uppercase tracking-wider text-muted-foreground">
                  {t("scope.reverse.amountLabel")}
                </span>
                <AmountValue
                  value={reverseDialog.total}
                  transactionType="EXPENSE"
                  className="text-sm"
                />
              </div>
              {scopeActionError ? (
                <p className="text-[10px] text-red-600 dark:text-red-400">{scopeActionError}</p>
              ) : null}
              <div className="flex justify-end gap-2">
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  onClick={() => {
                    setReverseDialog(null);
                    setScopeActionError(null);
                  }}
                  disabled={reverseBusy || saving}
                  data-testid="reverse-pocket-cancel"
                >
                  {t("scope.reverse.cancel")}
                </Button>
                <Button
                  type="button"
                  size="sm"
                  onClick={() => void executeReverseConfirm()}
                  disabled={reverseBusy || saving}
                  data-testid="reverse-pocket-confirm"
                >
                  {reverseBusy ? <Loader2 className="size-3.5 animate-spin" /> : null}
                  {reverseBusy ? t("scope.reverse.busy") : t("scope.reverse.confirm")}
                </Button>
              </div>
            </div>
          ) : null}

          <div className="flex justify-end gap-2 pt-1">
            <Button
              type="button"
              variant="ghost"
              onClick={() => {
                setDialogOpen(false);
                setReverseDialog(null);
                setUnlinkDialog(null);
                setDuplicateDialog(null);
                setTypeNotice(null);
                setScopeActionError(null);
              }}
            >
              {t("transactions.cancel")}
            </Button>
            <Button
              type="submit"
              disabled={saving || reverseDialog?.kind === "edit"}
              data-testid="tx-submit"
            >
              {saving ? <Loader2 className="size-4 animate-spin" /> : null}
              {editing
                ? needsUnlinkConfirm
                  ? t("transactions.unlinkAndChange")
                  : t("transactions.save")
                : t("transactions.create")}
            </Button>
          </div>
        </form>
      </Dialog>

      <Dialog
        open={Boolean(unlinkDialog)}
        onOpenChange={(open) => {
          if (!open) setUnlinkDialog(null);
        }}
        title={t("transactions.unlinkDialog.title")}
        description={t("transactions.unlinkDialog.description")}
      >
        {unlinkDialog ? (
          <div className="space-y-3" data-testid="unlink-dialog">
            <ul className="space-y-1 text-xs text-muted-foreground">
              {unlinkDialog.kinds.map((kind) => (
                <li key={kind} className="flex items-start gap-1.5">
                  <span aria-hidden="true">•</span>
                  <span>{t(`transactions.link.${kind}` as MessageKey)}</span>
                </li>
              ))}
            </ul>
            {unlinkDialog.hasOppositeLeg ? (
              <p
                className="rounded-lg border border-amber-500/40 bg-amber-500/5 p-2 text-[11px] text-amber-800 dark:text-amber-200"
                data-testid="unlink-opposite-note"
              >
                {t("transactions.unlinkDialog.opposite")}
              </p>
            ) : null}
            <div className="flex justify-end gap-2 pt-1">
              <Button
                type="button"
                variant="ghost"
                onClick={() => setUnlinkDialog(null)}
                data-testid="unlink-cancel"
              >
                {t("transactions.cancel")}
              </Button>
              <Button
                type="button"
                onClick={() => void confirmUnlinkAndSubmit()}
                data-testid="unlink-confirm"
              >
                {t("transactions.unlinkAndChange")}
              </Button>
            </div>
          </div>
        ) : null}
      </Dialog>

      <NewCategoryDialog
        open={categoryDialogOpen}
        onOpenChange={setCategoryDialogOpen}
        initialKind={form.type === "INCOME" ? "INCOME" : "EXPENSE"}
        onCreated={(category) => {
          setCategories((list) => [...list.filter((item) => item.id !== category.id), category]);
          setForm((state) => ({ ...state, categoryId: category.id }));
          setTypeNotice(null);
          router.refresh();
        }}
      />

      {duplicateDialog && duplicateProposed ? (
        <DuplicateLaunchDialog
          open
          proposed={duplicateProposed}
          matches={duplicateDialog.matches}
          confidence={duplicateDialog.confidence}
          categories={categories}
          busy={duplicateBusy || saving}
          onCancel={() => {
            if (duplicateBusy) return;
            setDuplicateDialog(null);
          }}
          onConfirm={(options) => void confirmDuplicateLaunch(options)}
        />
      ) : null}
    </div>
  );
}
