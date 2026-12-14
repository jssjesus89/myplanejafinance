"use client";

import * as React from "react";
import { Search } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Input, Select } from "@/components/ui/input";
import {
  CategoryEditToast,
  CategoryMenu,
  useCategoryQuickEdit,
} from "@/components/category-picker";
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
  const [view, setView] = React.useState<View>("ALL");
  const [search, setSearch] = React.useState("");
  const quickEdit = useCategoryQuickEdit({ transactions });

  const rows = React.useMemo(() => {
    const term = search.trim().toLowerCase();
    return quickEdit.merged.filter((transaction) => {
      if (view === "INCOME" && transaction.type !== "INCOME") return false;
      if (view === "EXPENSE" && transaction.type !== "EXPENSE") return false;
      if (!term) return true;
      return (
        transaction.description.toLowerCase().includes(term) ||
        (transaction.category?.name ?? "").toLowerCase().includes(term)
      );
    });
  }, [quickEdit.merged, view, search]);

  const income = rows
    .filter((row) => row.type === "INCOME")
    .reduce((acc, row) => acc + row.amount, 0);
  const expenses = rows
    .filter((row) => row.type === "EXPENSE")
    .reduce((acc, row) => acc + row.amount, 0);

  return (
    <div className="space-y-3">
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
              className="h-8 w-64 pl-8 text-[11px]"
            />
          </div>
        </div>
        <span className="text-[10px] text-muted-foreground">{rows.length} lançamento(s)</span>
      </div>

      <div className="scroll-thin max-h-[520px] overflow-auto rounded-xl border">
        <table className="w-full min-w-[820px] text-left text-xs">
          <thead className="sticky top-0 bg-muted/90 backdrop-blur">
            <tr className="text-[10px] uppercase tracking-wider text-muted-foreground">
              <th className="px-3 py-2.5 font-medium">Data</th>
              <th className="px-3 py-2.5 font-medium">Descrição</th>
              <th className="px-3 py-2.5 font-medium">Categoria</th>
              <th className="px-3 py-2.5 font-medium">Tipo</th>
              <th className="px-3 py-2.5 font-medium">Reemb.</th>
              <th className="px-3 py-2.5 text-right font-medium">Valor</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((transaction) => (
              <tr key={transaction.id} className="border-t">
                <td className="whitespace-nowrap px-3 py-2.5 text-muted-foreground">
                  {formatDate(transaction.occurredAt)}
                </td>
                <td className="max-w-[280px] px-3 py-2.5">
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
                  <Badge variant={transaction.type === "INCOME" ? "success" : "outline"}>
                    {transaction.type === "INCOME" ? "Entrada" : "Saída"}
                  </Badge>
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
                  {transaction.type === "INCOME" ? "+" : "−"} {formatBRL(transaction.amount)}
                </td>
              </tr>
            ))}
            {rows.length === 0 ? (
              <tr>
                <td colSpan={6} className="px-3 py-10 text-center text-muted-foreground">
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
            </tr>
            <tr className="border-t text-[11px]">
              <td colSpan={5} className="px-3 py-2.5 text-muted-foreground">
                Soma total das saídas
              </td>
              <td className="px-3 py-2.5 text-right font-semibold text-red-600 dark:text-red-400">
                {formatBRL(expenses)}
              </td>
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
