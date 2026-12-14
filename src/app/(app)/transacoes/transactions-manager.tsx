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
  Trash2,
  UploadCloud,
} from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Dialog } from "@/components/ui/dialog";
import { Input, Select, Textarea } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { ApiError, deleteJson, patchJson, postJson } from "@/lib/client";
import {
  PAYMENT_METHODS,
  PAYMENT_METHOD_DESCRIPTIONS,
} from "@/lib/finance/payment-method";
import type {
  Category,
  PaymentMethod,
  ReimbursementStatus,
  Transaction,
  TransactionType,
} from "@/lib/types";
import { cn, formatBRL, formatDate } from "@/lib/utils";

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

function toForm(tx: Transaction): FormState {
  return {
    type: tx.type,
    description: tx.description,
    merchant: tx.merchant ?? "",
    amount: String(tx.amount).replace(".", ","),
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
  const [categoryDraft, setCategoryDraft] = React.useState({ name: "", color: "#0f766e", kind: "EXPENSE" });
  const [categorySaving, setCategorySaving] = React.useState(false);
  const [categoryError, setCategoryError] = React.useState<string | null>(null);

  React.useEffect(() => {
    setTransactions(initialTransactions);
  }, [initialTransactions]);

  React.useEffect(() => {
    setCategories(initialCategories);
  }, [initialCategories]);

  const filtered = React.useMemo(() => {
    const term = search.trim().toLowerCase();
    return transactions.filter((tx) => {
      if (typeFilter !== "ALL" && tx.type !== typeFilter) return false;
      if (categoryFilter !== "ALL" && tx.categoryId !== categoryFilter) return false;
      if (reimbursableOnly && !tx.isReimbursable) return false;
      if (term && !`${tx.description} ${tx.merchant ?? ""} ${tx.category?.name ?? ""}`.toLowerCase().includes(term)) {
        return false;
      }
      return true;
    });
  }, [transactions, search, typeFilter, categoryFilter, reimbursableOnly]);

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
    setForm(toForm(tx));
    setError(null);
    setDialogOpen(true);
  };

  const submit = async (event: React.FormEvent) => {
    event.preventDefault();
    setError(null);

    const amount = Number(form.amount.replace(/\./g, "").replace(",", "."));
    if (!Number.isFinite(amount) || amount <= 0) {
      setError("Informe um valor maior que zero.");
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
      setError(err instanceof ApiError ? err.message : "Não foi possível salvar o lançamento.");
    } finally {
      setSaving(false);
    }
  };

  const remove = async (tx: Transaction) => {
    if (!window.confirm(`Excluir "${tx.description}"? Esta ação não pode ser desfeita.`)) return;
    setDeletingId(tx.id);
    try {
      await deleteJson(`/api/transactions/${tx.id}`);
      setTransactions((list) => list.filter((item) => item.id !== tx.id));
      router.refresh();
    } catch (err) {
      window.alert(err instanceof ApiError ? err.message : "Não foi possível excluir.");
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
      window.alert(err instanceof ApiError ? err.message : "Não foi possível atualizar.");
    }
  };

  const createCategory = async (event: React.FormEvent) => {
    event.preventDefault();
    setCategoryError(null);
    setCategorySaving(true);
    try {
      const data = await postJson<{ category: Category }>("/api/categories", {
        name: categoryDraft.name,
        color: categoryDraft.color,
        kind: categoryDraft.kind,
      });
      setCategories((list) => [...list, data.category]);
      setForm((state) => ({ ...state, categoryId: data.category.id }));
      setCategoryDialogOpen(false);
      setCategoryDraft({ name: "", color: "#0f766e", kind: "EXPENSE" });
      router.refresh();
    } catch (err) {
      setCategoryError(err instanceof ApiError ? err.message : "Não foi possível criar a categoria.");
    } finally {
      setCategorySaving(false);
    }
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight sm:text-3xl">Lançamentos</h1>
          <p className="mt-1 text-sm text-muted-foreground">
            CRUD completo de receitas, despesas, compras parceladas e reembolsos.
          </p>
        </div>
        <div className="flex gap-2">
          <Button asChild variant="outline">
            <Link href="/importar">
              <UploadCloud className="size-4" /> Importar
            </Link>
          </Button>
          <Button onClick={openCreate}>
            <Plus className="size-4" /> Novo lançamento
          </Button>
        </div>
      </div>

      <div className="grid gap-3 sm:grid-cols-3">
        <Card className="p-4">
          <div className="flex items-center gap-2 text-xs text-muted-foreground">
            <ArrowUpRight className="size-3.5 text-emerald-500" /> Receitas filtradas
          </div>
          <p className="mt-1.5 text-lg font-semibold text-emerald-600 dark:text-emerald-400">{formatBRL(totals.income)}</p>
        </Card>
        <Card className="p-4">
          <div className="flex items-center gap-2 text-xs text-muted-foreground">
            <ArrowDownLeft className="size-3.5 text-red-500" /> Despesas filtradas
          </div>
          <p className="mt-1.5 text-lg font-semibold">{formatBRL(totals.expense)}</p>
        </Card>
        <Card className="p-4">
          <div className="flex items-center gap-2 text-xs text-muted-foreground">
            <Filter className="size-3.5 text-sky-500" /> Reembolsável pendente
          </div>
          <p className="mt-1.5 text-lg font-semibold text-sky-600 dark:text-sky-400">{formatBRL(totals.reimbursable)}</p>
        </Card>
      </div>

      <Card>
        <CardContent className="p-4">
          <div className="flex flex-col gap-3 lg:flex-row lg:items-center">
            <div className="relative flex-1">
              <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
              <Input
                placeholder="Buscar descrição, estabelecimento ou categoria..."
                className="pl-9"
                value={search}
                onChange={(event) => setSearch(event.target.value)}
              />
            </div>
            <Select value={typeFilter} onChange={(event) => setTypeFilter(event.target.value as typeof typeFilter)} className="lg:w-40">
              <option value="ALL">Todos os tipos</option>
              <option value="INCOME">Receitas</option>
              <option value="EXPENSE">Despesas</option>
              <option value="REFUND">Estornos</option>
              <option value="TRANSFER">Transferências</option>
            </Select>
            <Select value={categoryFilter} onChange={(event) => setCategoryFilter(event.target.value)} className="lg:w-52">
              <option value="ALL">Todas as categorias</option>
              {categories.map((category) => (
                <option key={category.id} value={category.id}>
                  {category.name}
                </option>
              ))}
            </Select>
            <label className="flex items-center gap-2 whitespace-nowrap text-xs text-muted-foreground">
              <Switch checked={reimbursableOnly} onCheckedChange={setReimbursableOnly} label="Somente reembolsáveis" />
              Reembolsáveis
            </label>
          </div>
        </CardContent>
      </Card>

      <Card>
        <div className="scroll-thin overflow-x-auto">
          <table className="w-full min-w-[820px] text-left text-xs">
            <thead>
              <tr className="border-b text-[10px] uppercase tracking-wider text-muted-foreground">
                <th className="px-4 py-3 font-medium">Data</th>
                <th className="px-4 py-3 font-medium">Descrição</th>
                <th className="px-4 py-3 font-medium">Categoria</th>
                <th className="px-4 py-3 font-medium">Parcela</th>
                <th className="px-4 py-3 text-right font-medium">Valor</th>
                <th className="px-4 py-3 font-medium">Reembolso</th>
                <th className="px-4 py-3 text-right font-medium">Ações</th>
              </tr>
            </thead>
            <tbody>
              {filtered.map((tx) => (
                <tr key={tx.id} className="border-b border-border/60 transition hover:bg-muted/30 last:border-0">
                  <td className="whitespace-nowrap px-4 py-3 text-muted-foreground">{formatDate(tx.occurredAt)}</td>
                  <td className="px-4 py-3">
                    <p className="max-w-[260px] truncate font-medium">{tx.description}</p>
                    <p className="text-[10px] text-muted-foreground">
                      {tx.merchant ?? "—"} · {tx.source}
                    </p>
                  </td>
                  <td className="whitespace-nowrap px-4 py-3">
                    <span className="inline-flex items-center gap-1.5 text-muted-foreground">
                      <span className="size-2 rounded-full" style={{ backgroundColor: tx.category?.color ?? "#94a3b8" }} />
                      {tx.category?.name ?? "Sem categoria"}
                    </span>
                  </td>
                  <td className="whitespace-nowrap px-4 py-3 text-muted-foreground">
                    {tx.installmentCurrent && tx.installmentTotal
                      ? `${tx.installmentCurrent}/${tx.installmentTotal}`
                      : "—"}
                  </td>
                  <td
                    className={cn(
                      "whitespace-nowrap px-4 py-3 text-right font-semibold",
                      tx.type === "INCOME" ? "text-emerald-600 dark:text-emerald-400" : "",
                    )}
                  >
                    {tx.type === "INCOME" ? "+" : "−"} {formatBRL(tx.amount)}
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
                          {tx.reimbursementStatus.toLowerCase()}
                        </Badge>
                        {tx.reimbursementStatus === "PENDING" ? (
                          <button
                            type="button"
                            onClick={() => markReceived(tx)}
                            className="rounded p-1 text-emerald-600 hover:bg-emerald-500/10"
                            title="Marcar como recebido"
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
                      <button
                        type="button"
                        onClick={() => openEdit(tx)}
                        className="rounded p-1.5 text-muted-foreground transition hover:bg-accent hover:text-foreground"
                        aria-label="Editar"
                      >
                        <Pencil className="size-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => remove(tx)}
                        disabled={deletingId === tx.id}
                        className="rounded p-1.5 text-muted-foreground transition hover:bg-red-500/10 hover:text-red-600 disabled:opacity-50"
                        aria-label="Excluir"
                      >
                        {deletingId === tx.id ? <Loader2 className="size-3.5 animate-spin" /> : <Trash2 className="size-3.5" />}
                      </button>
                    </div>
                  </td>
                </tr>
              ))}
              {filtered.length === 0 ? (
                <tr>
                  <td colSpan={7} className="px-4 py-12 text-center text-sm text-muted-foreground">
                    Nenhum lançamento encontrado com os filtros atuais.
                  </td>
                </tr>
              ) : null}
            </tbody>
          </table>
        </div>
      </Card>

      <Dialog
        open={dialogOpen}
        onOpenChange={setDialogOpen}
        title={editing ? "Editar lançamento" : "Novo lançamento"}
        description="Os valores são vinculados apenas à sua conta. Nenhum dado bancário é solicitado."
      >
        {error ? (
          <div className="mb-4 rounded-lg border border-red-500/30 bg-red-500/8 p-3 text-xs text-red-700 dark:text-red-300">
            {error}
          </div>
        ) : null}

        <form onSubmit={submit} className="space-y-4">
          <div className="grid gap-4 sm:grid-cols-2">
            <div className="space-y-2">
              <Label htmlFor="tx-type">Tipo</Label>
              <Select
                id="tx-type"
                value={form.type}
                onChange={(event) => setForm((state) => ({ ...state, type: event.target.value as TransactionType }))}
              >
                <option value="EXPENSE">Despesa</option>
                <option value="INCOME">Receita</option>
                <option value="REFUND">Estorno / reembolso recebido</option>
                <option value="TRANSFER">Transferência</option>
              </Select>
            </div>
            <div className="space-y-2">
              <Label htmlFor="tx-date">Data</Label>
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
            <Label htmlFor="tx-description">Descrição</Label>
            <Input
              id="tx-description"
              maxLength={120}
              placeholder="Ex.: Supermercado, Uber a trabalho..."
              value={form.description}
              onChange={(event) => setForm((state) => ({ ...state, description: event.target.value }))}
              required
            />
          </div>

          <div className="grid gap-4 sm:grid-cols-2">
            <div className="space-y-2">
              <Label htmlFor="tx-amount">Valor (R$)</Label>
              <Input
                id="tx-amount"
                inputMode="decimal"
                placeholder="0,00"
                value={form.amount}
                onChange={(event) => setForm((state) => ({ ...state, amount: event.target.value }))}
                required
              />
            </div>
            <div className="space-y-2">
              <Label htmlFor="tx-merchant">Estabelecimento</Label>
              <Input
                id="tx-merchant"
                maxLength={80}
                placeholder="Opcional"
                value={form.merchant}
                onChange={(event) => setForm((state) => ({ ...state, merchant: event.target.value }))}
              />
            </div>
          </div>

          <div className="space-y-2">
            <div className="flex items-center justify-between">
              <Label htmlFor="tx-category">Categoria</Label>
              <button
                type="button"
                onClick={() => setCategoryDialogOpen(true)}
                className="text-[11px] font-medium text-primary hover:underline"
              >
                + Nova categoria
              </button>
            </div>
            <Select
              id="tx-category"
              value={form.categoryId}
              onChange={(event) => setForm((state) => ({ ...state, categoryId: event.target.value }))}
            >
              <option value="">Sem categoria</option>
              {categories.map((category) => (
                <option key={category.id} value={category.id}>
                  {category.name}
                </option>
              ))}
            </Select>
          </div>

          <div className="space-y-2">
            <Label htmlFor="tx-payment-method">Forma de pagamento</Label>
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
              <option value="">Não informada</option>
              {PAYMENT_METHODS.map((method) => (
                <option key={method} value={method}>
                  {PAYMENT_METHOD_DESCRIPTIONS[method]}
                </option>
              ))}
            </Select>
          </div>

          {form.type === "EXPENSE" ? (
            <div className="grid gap-4 sm:grid-cols-2">
              <div className="space-y-2">
                <Label htmlFor="tx-inst-current">Parcela atual</Label>
                <Input
                  id="tx-inst-current"
                  inputMode="numeric"
                  placeholder="Opcional"
                  value={form.installmentCurrent}
                  onChange={(event) =>
                    setForm((state) => ({ ...state, installmentCurrent: event.target.value.replace(/\D/g, "") }))
                  }
                />
              </div>
              <div className="space-y-2">
                <Label htmlFor="tx-inst-total">Total de parcelas</Label>
                <Input
                  id="tx-inst-total"
                  inputMode="numeric"
                  placeholder="Opcional"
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
              <p className="text-xs font-medium">Despesa reembolsável</p>
              <p className="text-[10px] text-muted-foreground">Uber e viagens corporativas entram no cofre blindado.</p>
            </div>
            <Switch
              checked={form.isReimbursable}
              onCheckedChange={(checked) => setForm((state) => ({ ...state, isReimbursable: checked }))}
              label="Reembolsável"
            />
          </div>

          {form.isReimbursable ? (
            <div className="space-y-2">
              <Label htmlFor="tx-status">Status do reembolso</Label>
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
                <option value="PENDING">Pendente</option>
                <option value="RECEIVED">Recebido</option>
                <option value="REJECTED">Rejeitado</option>
              </Select>
            </div>
          ) : null}

          <div className="space-y-2">
            <Label htmlFor="tx-notes">Observações (criptografadas)</Label>
            <Textarea
              id="tx-notes"
              maxLength={500}
              placeholder="Campo opcional, armazenado com AES-256-GCM."
              value={form.notes}
              onChange={(event) => setForm((state) => ({ ...state, notes: event.target.value }))}
            />
          </div>

          <div className="flex justify-end gap-2 pt-1">
            <Button type="button" variant="ghost" onClick={() => setDialogOpen(false)}>
              Cancelar
            </Button>
            <Button type="submit" disabled={saving}>
              {saving ? <Loader2 className="size-4 animate-spin" /> : null}
              {editing ? "Salvar alterações" : "Criar lançamento"}
            </Button>
          </div>
        </form>
      </Dialog>

      <Dialog
        open={categoryDialogOpen}
        onOpenChange={setCategoryDialogOpen}
        title="Nova categoria"
        description="Categorias personalizadas ficam disponíveis para lançamentos e aprendizado."
      >
        {categoryError ? <p className="mb-3 text-xs text-red-600">{categoryError}</p> : null}
        <form onSubmit={createCategory} className="space-y-4">
          <div className="space-y-2">
            <Label htmlFor="cat-name">Nome</Label>
            <Input
              id="cat-name"
              value={categoryDraft.name}
              onChange={(event) => setCategoryDraft((state) => ({ ...state, name: event.target.value }))}
              minLength={2}
              maxLength={40}
              required
            />
          </div>
          <div className="grid gap-4 sm:grid-cols-2">
            <div className="space-y-2">
              <Label htmlFor="cat-color">Cor</Label>
              <input
                id="cat-color"
                type="color"
                value={categoryDraft.color}
                onChange={(event) => setCategoryDraft((state) => ({ ...state, color: event.target.value }))}
                className="h-10 w-full cursor-pointer rounded-lg border bg-background p-1"
              />
            </div>
            <div className="space-y-2">
              <Label htmlFor="cat-kind">Tipo</Label>
              <Select
                id="cat-kind"
                value={categoryDraft.kind}
                onChange={(event) => setCategoryDraft((state) => ({ ...state, kind: event.target.value }))}
              >
                <option value="EXPENSE">Despesa</option>
                <option value="INCOME">Receita</option>
                <option value="BOTH">Ambos</option>
              </Select>
            </div>
          </div>
          <div className="flex justify-end gap-2">
            <Button type="button" variant="ghost" onClick={() => setCategoryDialogOpen(false)}>
              Cancelar
            </Button>
            <Button type="submit" disabled={categorySaving}>
              {categorySaving ? <Loader2 className="size-4 animate-spin" /> : <Plus className="size-4" />}
              Criar categoria
            </Button>
          </div>
        </form>
      </Dialog>
    </div>
  );
}
