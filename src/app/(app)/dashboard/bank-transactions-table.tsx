"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import { Link2, Loader2, Search } from "lucide-react";
import { Alert } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input, Select } from "@/components/ui/input";
import {
  CategoryEditToast,
  CategoryMenu,
  useCategoryQuickEdit,
} from "@/components/category-picker";
import { ApiError, patchJson } from "@/lib/client";
import {
  LEDGER_FILTERS,
  canReconcileAsCardPayment,
  matchesLedgerFilter,
  reconciliationBadge,
  transactionTypeLabel,
  type LedgerFilter,
} from "@/lib/reconciliation-display";
import type { Category, Transaction } from "@/lib/types";
import { cn, formatBRL, formatDate } from "@/lib/utils";

type View = "ALL" | "INCOME" | "EXPENSE";

export function BankTransactionsTable({
  transactions,
  categories,
}: {
  transactions: Transaction[];
  categories: Category[];
}) {
  const router = useRouter();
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
      setReconcileNotice(
        "Lançamento conciliado como pagamento de fatura (Transferência — não somado nas despesas).",
      );
      router.refresh();
    } catch (err) {
      setReconcileError(
        err instanceof ApiError ? err.message : "Não foi possível conciliar o lançamento.",
      );
    } finally {
      setBusyReconcileId(null);
    }
  };

  return (
    <div className="space-y-3">
      <div className="space-y-2">
        <div
          className="flex flex-wrap items-center gap-1.5"
          role="group"
          aria-label="Filtro de origem dos lançamentos"
        >
          {LEDGER_FILTERS.map((filter) => (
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
              {filter.label}
            </button>
          ))}
        </div>

        <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex flex-wrap items-center gap-2">
            <Select
              value={view}
              onChange={(event) => setView(event.target.value as View)}
              aria-label="Filtro de lançamentos"
              className="h-8 w-auto text-[11px]"
            >
              <option value="ALL">Todas</option>
              <option value="INCOME">Entradas</option>
              <option value="EXPENSE">Saídas</option>
            </Select>
            <div className="relative">
              <Search className="pointer-events-none absolute left-2.5 top-1/2 size-3.5 -translate-y-1/2 text-muted-foreground" />
              <Input
                value={search}
                onChange={(event) => setSearch(event.target.value)}
                placeholder="Buscar descrição ou categoria"
                aria-label="Buscar lançamento"
                className="h-8 w-56 pl-8 text-[11px]"
              />
            </div>
          </div>
          <span className="text-[10px] text-muted-foreground">{rows.length} lançamento(s)</span>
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
              <th className="px-3 py-2.5 font-medium">Data</th>
              <th className="px-3 py-2.5 font-medium">Descrição</th>
              <th className="px-3 py-2.5 font-medium">Categoria</th>
              <th className="px-3 py-2.5 font-medium">Tipo</th>
              <th className="px-3 py-2.5 font-medium">Reemb.</th>
              <th className="px-3 py-2.5 text-right font-medium">Valor</th>
              <th className="px-3 py-2.5 text-right font-medium">Ações</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((transaction) => {
              const badge = reconciliationBadge(transaction);
              const canReconcile = canReconcileAsCardPayment(transaction);
              return (
                <tr key={transaction.id} className="border-t" data-testid={`ledger-row-${transaction.id}`}>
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
                      <Badge
                        variant={
                          transaction.type === "INCOME"
                            ? "success"
                            : transaction.type === "TRANSFER"
                              ? "secondary"
                              : "outline"
                        }
                        data-testid={`ledger-type-${transaction.id}`}
                      >
                        {transactionTypeLabel(transaction.type)}
                      </Badge>
                      {badge ? (
                        <Badge
                          variant={badge.kind === "card" ? "default" : "secondary"}
                          className="max-w-[220px] whitespace-normal text-left text-[9px] leading-snug"
                          data-testid={`reconciled-badge-${transaction.id}`}
                          data-reconciliation={badge.kind}
                        >
                          {badge.label}
                        </Badge>
                      ) : null}
                    </div>
                  </td>
                  <td className="px-3 py-2.5">
                    {transaction.isReimbursable ? (
                      <Badge variant="warning" className="text-[9px]">
                        {transaction.reimbursementStatus === "PENDING" ? "pendente" : "recebido"}
                      </Badge>
                    ) : (
                      <span className="text-[10px] text-muted-foreground">—</span>
                    )}
                  </td>
                  <td
                    className={cn(
                      "whitespace-nowrap px-3 py-2.5 text-right font-semibold",
                      transaction.type === "INCOME"
                        ? "text-emerald-600 dark:text-emerald-400"
                        : "text-foreground",
                    )}
                  >
                    {transaction.type === "INCOME" ? "+" : transaction.type === "EXPENSE" ? "−" : "↔"}{" "}
                    {formatBRL(transaction.amount)}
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
                        Conciliar como pagamento de fatura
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
                  Nenhum lançamento no período selecionado.
                </td>
              </tr>
            ) : null}
          </tbody>
          <tfoot className="sticky bottom-0 bg-muted/95 backdrop-blur">
            <tr className="border-t text-[11px]">
              <td colSpan={5} className="px-3 py-2.5 text-muted-foreground">
                Soma total das entradas
              </td>
              <td className="px-3 py-2.5 text-right font-semibold text-emerald-600 dark:text-emerald-400">
                {formatBRL(income)}
              </td>
              <td className="px-3 py-2.5" />
            </tr>
            <tr className="border-t text-[11px]">
              <td colSpan={5} className="px-3 py-2.5 text-muted-foreground">
                Soma total das saídas
              </td>
              <td className="px-3 py-2.5 text-right font-semibold text-red-600 dark:text-red-400">
                {formatBRL(expenses)}
              </td>
              <td className="px-3 py-2.5" />
            </tr>
            <tr className="border-t text-[11px]">
              <td colSpan={5} className="px-3 py-2.5 font-medium">
                Saldo líquido do período
              </td>
              <td
                className={cn(
                  "px-3 py-2.5 text-right font-semibold",
                  income - expenses >= 0
                    ? "text-emerald-600 dark:text-emerald-400"
                    : "text-red-600 dark:text-red-400",
                )}
              >
                {formatBRL(income - expenses)}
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
