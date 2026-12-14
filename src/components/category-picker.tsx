"use client";

import * as React from "react";
import { createPortal } from "react-dom";
import { useRouter } from "next/navigation";
import { Check, ChevronDown, Loader2, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { ApiError, patchJson, postJson } from "@/lib/client";
import { normalizeMerchantKey } from "@/lib/categorizer";
import type { Category, Transaction } from "@/lib/types";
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
}: {
  categories: Category[];
  value: Category | null | undefined;
  onSelect: (category: Category) => void | Promise<void>;
  disabled?: boolean;
  testId?: string;
  align?: "left" | "right";
  className?: string;
}) {
  const [open, setOpen] = React.useState(false);
  const [position, setPosition] = React.useState<{ top: number; left: number } | null>(null);
  const buttonRef = React.useRef<HTMLButtonElement>(null);
  const menuRef = React.useRef<HTMLDivElement>(null);

  const close = React.useCallback(() => setOpen(false), []);

  const computePosition = React.useCallback(() => {
    const rect = buttonRef.current?.getBoundingClientRect();
    if (!rect) return null;
    const width = 224;
    const estimatedHeight = Math.min(288, Math.max(120, categories.length * 30 + 12));
    const left =
      align === "right"
        ? Math.max(8, Math.min(rect.right - width, window.innerWidth - width - 8))
        : Math.max(8, Math.min(rect.left, window.innerWidth - width - 8));
    const top =
      rect.bottom + 4 + estimatedHeight > window.innerHeight
        ? Math.max(8, rect.top - estimatedHeight - 4)
        : rect.bottom + 4;
    return { top, left };
  }, [align, categories.length]);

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
    const next = computePosition();
    if (!next) return;
    setPosition(next);
    setOpen(true);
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
        aria-label={value ? `Categoria: ${value.name}. Clique para alterar` : "Selecionar categoria"}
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
        <span className="max-w-[140px] truncate">{value?.name ?? "Sem categoria"}</span>
        <ChevronDown className="size-3 shrink-0 text-muted-foreground" />
      </button>
      {open && position && typeof document !== "undefined"
        ? createPortal(
            <div
              ref={menuRef}
              role="menu"
              aria-label="Selecionar categoria"
              data-testid="category-menu-popover"
              style={{
                position: "fixed",
                top: position.top,
                left: position.left,
                width: 224,
              }}
              className="z-[90] max-h-72 overflow-auto rounded-xl border bg-card p-1 shadow-2xl"
            >
              {categories.map((category) => {
                const selected = category.id === value?.id;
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
                    <span className="min-w-0 flex-1 truncate">{category.name}</span>
                    {category.slug === "outros" ? (
                      <span className="text-[9px] uppercase tracking-wider text-muted-foreground">
                        padrão
                      </span>
                    ) : null}
                    {selected ? <Check className="size-3 shrink-0" /> : null}
                  </button>
                );
              })}
            </div>,
            document.body,
          )
        : null}
    </>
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
            Categoria alterada para{" "}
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
          aria-label="Fechar aviso"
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
          {memoized ? "Regra memorizada" : "Memorizar para este estabelecimento"}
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
            Aplicar aos demais iguais ({notice.sameIds.length})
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
        setError(err instanceof ApiError ? err.message : "Não foi possível alterar a categoria.");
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
      setError(err instanceof ApiError ? err.message : "Não foi possível memorizar a regra.");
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
        err instanceof ApiError ? err.message : "Não foi possível aplicar aos demais lançamentos.",
      );
    } finally {
      setBusyAction(null);
    }
  }, [notice, router]);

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
