"use client";

import * as React from "react";
import { createPortal } from "react-dom";
import { useRouter } from "next/navigation";
import { Check, ChevronDown, Loader2, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { NewCategoryDialog } from "@/components/category-form";
import { useI18n } from "@/lib/i18n/provider";
import { ApiError, patchJson, postJson } from "@/lib/client";
import { normalizeMerchantKey } from "@/lib/categorizer";
import type { Category, Transaction, TransactionType } from "@/lib/types";
import { cn } from "@/lib/utils";

/**
 * Dropdown compacto de categoria (badge clicável com a cor). Renderiza o menu
 * em portal com posição fixa para não ser cortado por tabelas com overflow.
 */
export function CategoryMenu({
  categories,
  value,
  onSelect,
  disabled,
  testId,
  align = "left",
  className,
  transactionType,
}: {
  categories: Category[];
  value: Category | null | undefined;
  onSelect: (category: Category) => void | Promise<void>;
  disabled?: boolean;
  testId?: string;
  align?: "left" | "right";
  className?: string;
  /** Tipo do lançamento: filtra o menu por Receitas (INCOME) ou Despesas (EXPENSE). */
  transactionType?: TransactionType | null;
}) {
  const router = useRouter();
  const { t, categoryName } = useI18n();
  const [open, setOpen] = React.useState(false);
  const [showOther, setShowOther] = React.useState(false);
  const [createdCategories, setCreatedCategories] = React.useState<Category[]>([]);
  const [newDialogOpen, setNewDialogOpen] = React.useState(false);
  const [position, setPosition] = React.useState<{ top: number; left: number } | null>(null);
  const buttonRef = React.useRef<HTMLButtonElement>(null);
  const menuRef = React.useRef<HTMLDivElement>(null);

  const allCategories = React.useMemo(() => {
    const byId = new Map<string, Category>();
    for (const category of categories) byId.set(category.id, category);
    for (const category of createdCategories) {
      if (!byId.has(category.id)) byId.set(category.id, category);
    }
    return Array.from(byId.values());
  }, [categories, createdCategories]);

  const context: "INCOME" | "EXPENSE" | "ALL" =
    transactionType === "INCOME"
      ? "INCOME"
      : !transactionType || transactionType === "TRANSFER"
        ? "ALL"
        : "EXPENSE";
  const incomeCategories = allCategories.filter((category) => category.kind === "INCOME");
  const expenseCategories = allCategories.filter((category) => category.kind !== "INCOME");
  const primary =
    context === "INCOME" ? incomeCategories : context === "EXPENSE" ? expenseCategories : [];
  const secondary =
    context === "INCOME" ? expenseCategories : context === "EXPENSE" ? incomeCategories : [];
  const visibleCount =
    context === "ALL" ? allCategories.length : primary.length + (showOther ? secondary.length : 0);
  const newCategoryKind: "INCOME" | "EXPENSE" = context === "INCOME" ? "INCOME" : "EXPENSE";

  const close = React.useCallback(() => setOpen(false), []);

  const computePosition = React.useCallback(() => {
    const rect = buttonRef.current?.getBoundingClientRect();
    if (!rect) return null;
    const width = 240;
    const estimatedHeight = Math.min(380, Math.max(170, visibleCount * 30 + 120));
    const left =
      align === "right"
        ? Math.max(8, Math.min(rect.right - width, window.innerWidth - width - 8))
        : Math.max(8, Math.min(rect.left, window.innerWidth - width - 8));
    const top =
      rect.bottom + 4 + estimatedHeight > window.innerHeight
        ? Math.max(8, rect.top - estimatedHeight - 4)
        : rect.bottom + 4;
    return { top, left };
  }, [align, visibleCount]);

  React.useEffect(() => {
    if (!open) return;
    const handlePointer = (event: MouseEvent | TouchEvent) => {
      const target = event.target as Node;
      if (buttonRef.current?.contains(target) || menuRef.current?.contains(target)) return;
      close();
    };
    const handleKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") close();
    };
    // Reposiciona em scroll/resize sem fechar (evita fechar durante rolagem
    // automática do navegador/scroll container ao abrir ou clicar).
    const handleViewport = () => {
      const next = computePosition();
      if (next) setPosition(next);
    };
    document.addEventListener("mousedown", handlePointer);
    document.addEventListener("touchstart", handlePointer);
    document.addEventListener("keydown", handleKey);
    window.addEventListener("resize", handleViewport);
    window.addEventListener("scroll", handleViewport, true);
    return () => {
      document.removeEventListener("mousedown", handlePointer);
      document.removeEventListener("touchstart", handlePointer);
      document.removeEventListener("keydown", handleKey);
      window.removeEventListener("resize", handleViewport);
      window.removeEventListener("scroll", handleViewport, true);
    };
  }, [open, close, computePosition]);

  const toggle = () => {
    if (open) {
      setOpen(false);
      return;
    }
    setShowOther(false);
    const next = computePosition();
    if (!next) return;
    setPosition(next);
    setOpen(true);
  };

  const renderOption = (category: Category) => {
    const selected = category.id === value?.id;
    const isFallback = category.slug === "outros" || category.slug === "outras-receitas";
    return (
      <button
        key={category.id}
        type="button"
        role="menuitemradio"
        aria-checked={selected}
        data-testid={`category-option-${category.slug}`}
        onClick={() => {
          setOpen(false);
          if (!selected) void onSelect(category);
        }}
        className={cn(
          "flex w-full items-center gap-2 rounded-lg px-2 py-1.5 text-left text-[11px] transition hover:bg-accent",
          selected && "bg-primary/5 font-medium text-primary",
        )}
      >
        <span
          className="size-2.5 shrink-0 rounded-full"
          style={{ backgroundColor: category.color }}
        />
        <span className="min-w-0 flex-1 truncate">{categoryName(category)}</span>
        {isFallback ? (
          <span className="text-[9px] uppercase tracking-wider text-muted-foreground">{t("category.menu.default")}</span>
        ) : null}
        {selected ? <Check className="size-3 shrink-0" /> : null}
      </button>
    );
  };

  return (
    <>
      <button
        ref={buttonRef}
        type="button"
        disabled={disabled}
        onClick={toggle}
        aria-haspopup="menu"
        aria-expanded={open}
        aria-label={value ? t("category.menu.ariaValue", { name: categoryName(value) }) : t("category.menu.aria")}
        data-testid={testId}
        className={cn(
          "inline-flex items-center gap-1.5 rounded-full border bg-background px-2 py-1 text-[11px] transition hover:border-primary/50 hover:bg-accent disabled:cursor-not-allowed disabled:opacity-50",
          className,
        )}
      >
        <span
          className="size-2 shrink-0 rounded-full"
          style={{ backgroundColor: value?.color ?? "#94a3b8" }}
        />
        <span className="max-w-[140px] truncate">{value ? categoryName(value) : t("category.menu.none")}</span>
        <ChevronDown className="size-3 shrink-0 text-muted-foreground" />
      </button>

      {open && position && typeof document !== "undefined"
        ? createPortal(
            <div
              ref={menuRef}
              role="menu"
              aria-label={t("category.menu.aria")}
              data-testid="category-menu-popover"
              style={{
                position: "fixed",
                top: position.top,
                left: position.left,
                width: 240,
              }}
              className="z-[90] max-h-[380px] overflow-auto rounded-xl border bg-card p-1 shadow-2xl"
            >
              {context === "ALL" ? (
                <>
                  <MenuGroup
                    label={t("category.menu.incomeGroup")}
                    categories={incomeCategories}
                    renderOption={renderOption}
                  />
                  <div className="mt-1 border-t pt-1">
                    <MenuGroup
                      label={t("category.menu.expenseGroup")}
                      categories={expenseCategories}
                      renderOption={renderOption}
                    />
                  </div>
                </>
              ) : (
                <>
                  <MenuGroup
                    label={
                      context === "INCOME"
                        ? t("category.menu.incomeGroup")
                        : t("category.menu.expenseGroup")
                    }
                    categories={primary}
                    renderOption={renderOption}
                  />
                  {showOther && secondary.length > 0 ? (
                    <div className="mt-1 border-t pt-1">
                      <MenuGroup
                        label={
                          context === "INCOME"
                            ? t("category.menu.expenseGroup")
                            : t("category.menu.incomeGroup")
                        }
                        categories={secondary}
                        renderOption={renderOption}
                      />
                    </div>
                  ) : null}
                </>
              )}
              <div className="mt-1 border-t pt-1">
                {context !== "ALL" && !showOther && secondary.length > 0 ? (
                  <button
                    type="button"
                    data-testid="category-menu-show-other"
                    onClick={() => setShowOther(true)}
                    className="flex w-full items-center rounded-lg px-2 py-1.5 text-left text-[10px] text-muted-foreground transition hover:bg-accent hover:text-foreground"
                  >
                    {context === "INCOME"
                      ? t("category.menu.showOtherIncome")
                      : t("category.menu.showOtherExpense")}
                  </button>
                ) : null}
                <button
                  type="button"
                  data-testid="category-menu-new"
                  onClick={() => {
                    setOpen(false);
                    setNewDialogOpen(true);
                  }}
                  className="flex w-full items-center rounded-lg px-2 py-1.5 text-left text-[11px] font-medium text-primary transition hover:bg-primary/10"
                >
                  {t("category.menu.new")}
                </button>
              </div>
            </div>,
            document.body,
          )
        : null}

      {newDialogOpen && typeof document !== "undefined"
        ? createPortal(
            <NewCategoryDialog
              open={newDialogOpen}
              onOpenChange={(next) => setNewDialogOpen(next)}
              initialKind={newCategoryKind}
              onCreated={(category) => {
                setCreatedCategories((current) => [
                  ...current.filter((item) => item.id !== category.id),
                  category,
                ]);
                void onSelect(category);
                router.refresh();
              }}
            />,
            document.body,
          )
        : null}
    </>
  );
}

function MenuGroup({
  label,
  categories,
  renderOption,
}: {
  label: string;
  categories: Category[];
  renderOption: (category: Category) => React.ReactNode;
}) {
  const { t } = useI18n();
  return (
    <div className="py-0.5">
      <p className="px-2 pb-1 pt-1 text-[9px] font-semibold uppercase tracking-wider text-muted-foreground">
        {label}
      </p>
      {categories.length === 0 ? (
        <p className="px-2 py-1.5 text-[10px] text-muted-foreground">
          {t("category.menu.empty")}
        </p>
      ) : (
        categories.map(renderOption)
      )}
    </div>
  );
}

export type CategoryChangeNotice = {
  transactionId: string;
  description: string;
  merchantKey: string;
  category: Category;
  sameIds: string[];
  reimbursable: boolean;
};

/** Toast/banner rápido com ações de memorizar regra e aplicar aos iguais. */
export function CategoryEditToast({
  notice,
  memoized,
  busyAction,
  error,
  onMemorize,
  onApplySame,
  onDismiss,
}: {
  notice: CategoryChangeNotice | null;
  memoized: boolean;
  busyAction: "memorize" | "apply" | null;
  error: string | null;
  onMemorize: () => void;
  onApplySame?: () => void;
  onDismiss: () => void;
}) {
  const { t } = useI18n();
  if (!notice) return null;
  return (
    <div
      role="status"
      data-testid="category-edit-toast"
      className="fixed bottom-6 right-4 z-[95] w-[min(92vw,420px)] rounded-2xl border bg-card p-3.5 shadow-2xl"
    >
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0">
          <p className="text-xs font-semibold">
            {t("toast.categoryChanged")}{" "}
            <span className="inline-flex items-center gap-1">
              <span
                className="size-2 rounded-full"
                style={{ backgroundColor: notice.category.color }}
              />
              {notice.category.name}
            </span>
          </p>
          <p className="mt-0.5 truncate text-[10px] text-muted-foreground">{notice.description}</p>
        </div>
        <button
          type="button"
          aria-label={t("common.closeAria")}
          onClick={onDismiss}
          className="rounded p-1 text-muted-foreground transition hover:bg-accent"
        >
          <X className="size-3.5" />
        </button>
      </div>
      {error ? <p className="mt-2 text-[10px] text-red-600 dark:text-red-400">{error}</p> : null}
      <div className="mt-2.5 flex flex-wrap gap-1.5">
        <Button
          type="button"
          size="sm"
          variant="outline"
          className="h-7 gap-1 text-[10px]"
          onClick={onMemorize}
          disabled={busyAction !== null || memoized}
          data-testid="category-toast-memorize"
        >
          {busyAction === "memorize" ? (
            <Loader2 className="size-3 animate-spin" />
          ) : memoized ? (
            <Check className="size-3" />
          ) : null}
          {memoized ? t("toast.memorized") : t("toast.memorize")}
        </Button>
        {onApplySame && notice.sameIds.length > 0 ? (
          <Button
            type="button"
            size="sm"
            variant="outline"
            className="h-7 gap-1 text-[10px]"
            onClick={onApplySame}
            disabled={busyAction !== null}
            data-testid="category-toast-apply-same"
          >
            {busyAction === "apply" ? <Loader2 className="size-3 animate-spin" /> : null}
            {t("toast.applySame", { count: notice.sameIds.length })}
          </Button>
        ) : null}
      </div>
    </div>
  );
}

type CategoryOverride = {
  categoryId: string | null;
  category: Category | null;
};

/**
 * Estado otimista de reclassificação de categoria com toast de aprendizado.
 * O override é removido quando o servidor devolve o mesmo categoryId.
 */
export function useCategoryQuickEdit({ transactions }: { transactions: Transaction[] }) {
  const router = useRouter();
  const { t } = useI18n();
  const [overrides, setOverrides] = React.useState<Record<string, CategoryOverride>>({});
  const [notice, setNotice] = React.useState<CategoryChangeNotice | null>(null);
  const [memoized, setMemoized] = React.useState(false);
  const [busyAction, setBusyAction] = React.useState<"memorize" | "apply" | null>(null);
  const [error, setError] = React.useState<string | null>(null);

  React.useEffect(() => {
    setOverrides((current) => {
      let changed = false;
      const next = { ...current };
      for (const transaction of transactions) {
        const override = next[transaction.id];
        if (!override) continue;
        if (transaction.categoryId === override.categoryId) {
          delete next[transaction.id];
          changed = true;
        }
      }
      return changed ? next : current;
    });
  }, [transactions]);

  const merged = React.useMemo(
    () =>
      transactions.map((transaction) => {
        const override = overrides[transaction.id];
        if (!override) return transaction;
        return {
          ...transaction,
          categoryId: override.categoryId,
          category: override.category,
        };
      }),
    [transactions, overrides],
  );

  const reassign = React.useCallback(
    async (transaction: Transaction, category: Category) => {
      if (transaction.categoryId === category.id) return;
      const previous: CategoryOverride = {
        categoryId: transaction.categoryId ?? null,
        category: transaction.category ?? null,
      };
      const merchantKey = normalizeMerchantKey(transaction.merchant || transaction.description);
      const sameIds = transactions
        .filter(
          (candidate) =>
            candidate.id !== transaction.id &&
            candidate.type === transaction.type &&
            normalizeMerchantKey(candidate.merchant || candidate.description) === merchantKey,
        )
        .map((candidate) => candidate.id);

      setError(null);
      setMemoized(false);
      setNotice({
        transactionId: transaction.id,
        description: transaction.description,
        merchantKey,
        category,
        sameIds,
        reimbursable: transaction.isReimbursable,
      });
      setOverrides((current) => ({
        ...current,
        [transaction.id]: { categoryId: category.id, category },
      }));

      try {
        await patchJson(`/api/transactions/${transaction.id}`, { categoryId: category.id });
        router.refresh();
      } catch (err) {
        setOverrides((current) => {
          const next = { ...current };
          if (previous.categoryId) {
            next[transaction.id] = previous;
          } else {
            delete next[transaction.id];
          }
          return next;
        });
        setNotice(null);
        setError(err instanceof ApiError ? err.message : t("toast.changeError"));
      }
    },
    [router, transactions],
  );

  const memorize = React.useCallback(async () => {
    if (!notice) return;
    if (notice.merchantKey.length < 2) {
      setError("Estabelecimento sem identificador suficiente para memorizar.");
      return;
    }
    setBusyAction("memorize");
    setError(null);
    try {
      await postJson("/api/merchant-rules", {
        merchantKey: notice.merchantKey,
        categorySlug: notice.category.slug,
        reimbursable: Boolean(notice.reimbursable),
      });
      setMemoized(true);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : t("toast.memorizeError"));
    } finally {
      setBusyAction(null);
    }
  }, [notice]);

  const applyToSame = React.useCallback(async () => {
    if (!notice || notice.sameIds.length === 0) return;
    setBusyAction("apply");
    setError(null);
    try {
      await patchJson("/api/transactions/bulk-category", {
        transactionIds: notice.sameIds,
        categoryId: notice.category.id,
      });
      setOverrides((current) => {
        const next = { ...current };
        for (const id of notice.sameIds) {
          next[id] = { categoryId: notice.category.id, category: notice.category };
        }
        return next;
      });
      setNotice({ ...notice, sameIds: [] });
      router.refresh();
    } catch (err) {
      setError(
        err instanceof ApiError ? err.message : t("toast.applySameError"),
      );
    } finally {
      setBusyAction(null);
    }
  }, [notice, router, t]);

  const dismissNotice = React.useCallback(() => {
    setNotice(null);
    setError(null);
    setMemoized(false);
  }, []);

  return {
    merged,
    notice,
    memoized,
    busyAction,
    error,
    reassign,
    memorize,
    applyToSame,
    dismissNotice,
  };
}
