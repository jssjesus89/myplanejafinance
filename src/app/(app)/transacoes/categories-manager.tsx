"use client";

import * as React from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { ArrowLeft, Check, Loader2, Pencil, Tag, Trash2 } from "lucide-react";
import { Alert } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Dialog } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { ApiError, deleteJson, patchJson } from "@/lib/client";
import type { Category } from "@/lib/types";
import { cn } from "@/lib/utils";

const COLOR_PALETTE = [
  "#16a34a",
  "#0d9488",
  "#f97316",
  "#eab308",
  "#0ea5e9",
  "#ec4899",
  "#22c55e",
  "#8b5cf6",
  "#10b981",
  "#64748b",
  "#a855f7",
  "#94a3b8",
  "#ef4444",
  "#3b82f6",
  "#14b8a6",
  "#f59e0b",
];

const KIND_LABELS: Record<Category["kind"], string> = {
  INCOME: "Receita",
  EXPENSE: "Despesa",
  BOTH: "Ambos",
};

export function CategoriesManager({ initialCategories }: { initialCategories: Category[] }) {
  const router = useRouter();
  const [categories, setCategories] = React.useState(initialCategories);
  const [editing, setEditing] = React.useState<Category | null>(null);
  const [deleting, setDeleting] = React.useState<Category | null>(null);
  const [name, setName] = React.useState("");
  const [color, setColor] = React.useState("#94a3b8");
  const [saving, setSaving] = React.useState(false);
  const [deletingBusy, setDeletingBusy] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);
  const [deleteError, setDeleteError] = React.useState<string | null>(null);
  const [notice, setNotice] = React.useState<string | null>(null);

  React.useEffect(() => {
    setCategories(initialCategories);
  }, [initialCategories]);

  const openEdit = (category: Category) => {
    setEditing(category);
    setName(category.name);
    setColor(category.color);
    setError(null);
    setNotice(null);
  };

  const saveEdit = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!editing) return;
    const trimmed = name.trim();
    if (!trimmed) {
      setError("Informe o nome da categoria.");
      return;
    }
    if (!/^#[0-9a-fA-F]{6}$/.test(color)) {
      setError("Selecione uma cor válida.");
      return;
    }
    setSaving(true);
    setError(null);
    try {
      const data = await patchJson<{ category: Category }>(`/api/categories/${editing.id}`, {
        name: trimmed,
        color,
      });
      setCategories((list) =>
        list.map((item) => (item.id === editing.id ? data.category : item)),
      );
      setNotice(`Categoria “${data.category.name}” atualizada.`);
      setEditing(null);
      router.refresh();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Não foi possível atualizar a categoria.");
    } finally {
      setSaving(false);
    }
  };

  const openDelete = (category: Category) => {
    setDeleting(category);
    setDeleteError(null);
    setNotice(null);
  };

  const confirmDelete = async () => {
    if (!deleting) return;
    setDeletingBusy(true);
    setDeleteError(null);
    try {
      const data = await deleteJson<{
        movedTransactions: number;
        movedRules: number;
        fallbackSlug: string;
      }>(`/api/categories/${deleting.id}`);
      setCategories((list) => list.filter((item) => item.id !== deleting.id));
      setNotice(
        `Categoria “${deleting.name}” excluída. ${data.movedTransactions} lançamento(s) e ${data.movedRules} regra(s) foram movidos para Outros.`,
      );
      setDeleting(null);
      router.refresh();
    } catch (err) {
      setDeleteError(err instanceof ApiError ? err.message : "Não foi possível excluir a categoria.");
    } finally {
      setDeletingBusy(false);
    }
  };

  const outrosCount = categories.filter((category) => category.slug === "outros").length;
  const customCount = categories.filter((category) => !category.isDefault).length;

  return (
    <div className="space-y-5" data-testid="categories-manager">
      <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <div className="flex flex-wrap items-center gap-2">
            <h1 className="text-2xl font-semibold tracking-tight sm:text-3xl">Categorias</h1>
            <Badge variant="outline" className="gap-1">
              <Tag className="size-3" /> {categories.length} categoria(s)
            </Badge>
          </div>
          <p className="mt-1 max-w-2xl text-sm text-muted-foreground">
            Edite nome e cor das suas categorias. Ao excluir uma categoria personalizada, os
            lançamentos e regras vinculados são movidos automaticamente para <strong>Outros</strong>.
          </p>
        </div>
        <div className="flex gap-2">
          <Button asChild variant="outline">
            <Link href="/transacoes">
              <ArrowLeft className="size-4" /> Voltar aos lançamentos
            </Link>
          </Button>
        </div>
      </div>

      {notice ? (
        <Alert variant="success" title="Categorias atualizadas">
          {notice}
        </Alert>
      ) : null}

      <Card
        className="border-primary/30 bg-primary/5"
        data-testid="category-highlight-outros"
      >
        <CardContent className="flex flex-col gap-2 p-4 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex items-start gap-3">
            <span
              className="mt-0.5 size-4 shrink-0 rounded-full border"
              style={{ backgroundColor: "#94a3b8" }}
            />
            <div>
              <p className="text-sm font-semibold">Outros — categoria padrão de fallback</p>
              <p className="text-[11px] text-muted-foreground">
                Recebe lançamentos genéricos/avulsos (saques, tarifas avulsas, transferências sem
                palavra-chave) e é o destino automático ao excluir categorias personalizadas.
                {outrosCount === 0 ? " Será provisionada automaticamente no próximo acesso." : ""}
              </p>
            </div>
          </div>
          <div className="flex items-center gap-2">
            <Badge variant="outline">slug: outros</Badge>
            <Badge variant="outline">#94a3b8</Badge>
          </div>
        </CardContent>
      </Card>

      {categories.length > 0 ? (
        <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
          {categories.map((category) => {
            const isOutros = category.slug === "outros";
            return (
              <Card
                key={category.id}
                data-testid={`category-item-${category.slug}`}
                className={cn(
                  "transition",
                  isOutros && "border-primary/50 bg-primary/5 ring-1 ring-primary/20",
                )}
              >
                <CardContent className="space-y-3 p-4">
                  <div className="flex items-start justify-between gap-2">
                    <div className="flex min-w-0 items-start gap-2.5">
                      <span
                        data-testid={`category-color-${category.slug}`}
                        className="mt-1 size-4 shrink-0 rounded-full border"
                        style={{ backgroundColor: category.color }}
                      />
                      <div className="min-w-0">
                        <p className="truncate text-sm font-semibold">{category.name}</p>
                        <p className="truncate font-mono text-[10px] text-muted-foreground">
                          {category.slug} · {category.color}
                        </p>
                      </div>
                    </div>
                    <div className="flex shrink-0 flex-col items-end gap-1">
                      <Badge variant={category.isDefault ? "secondary" : "outline"} className="text-[9px]">
                        {category.isDefault ? "Padrão" : "Personalizada"}
                      </Badge>
                      {isOutros ? (
                        <Badge variant="success" className="text-[9px]">
                          Fallback
                        </Badge>
                      ) : null}
                    </div>
                  </div>

                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[10px] uppercase tracking-wider text-muted-foreground">
                      {KIND_LABELS[category.kind] ?? category.kind}
                    </span>
                    <div className="flex items-center gap-1.5">
                      <Button
                        type="button"
                        size="sm"
                        variant="outline"
                        className="h-7 gap-1 text-[10px]"
                        onClick={() => openEdit(category)}
                        data-testid={`edit-category-${category.slug}`}
                      >
                        <Pencil className="size-3" /> Editar
                      </Button>
                      {!category.isDefault ? (
                        <Button
                          type="button"
                          size="sm"
                          variant="ghost"
                          className="h-7 gap-1 text-[10px] text-red-600 hover:bg-red-500/10 hover:text-red-700 dark:text-red-400"
                          onClick={() => openDelete(category)}
                          data-testid={`delete-category-${category.slug}`}
                        >
                          <Trash2 className="size-3" /> Excluir
                        </Button>
                      ) : null}
                    </div>
                  </div>
                </CardContent>
              </Card>
            );
          })}
        </div>
      ) : (
        <p className="rounded-xl border bg-muted/20 p-4 text-sm text-muted-foreground">
          Nenhuma categoria encontrada.
        </p>
      )}

      <p className="text-[10px] text-muted-foreground">
        {categories.length} categoria(s) · {customCount} personalizada(s) · categorias padrão do
        sistema não podem ser excluídas.
      </p>

      <Dialog
        open={Boolean(editing)}
        onOpenChange={(open) => {
          if (!open) setEditing(null);
        }}
        title="Editar categoria"
        description="Altere o nome e a cor. O slug interno é preservado para não quebrar regras e histórico."
      >
        <form onSubmit={saveEdit} className="space-y-4">
          {error ? <Alert variant="destructive">{error}</Alert> : null}
          <div className="space-y-2">
            <Label htmlFor="edit-category-name">Nome</Label>
            <Input
              id="edit-category-name"
              value={name}
              onChange={(event) => setName(event.target.value)}
              minLength={1}
              maxLength={60}
              required
              data-testid="edit-category-name"
            />
          </div>

          <div className="space-y-2">
            <Label>Cor</Label>
            <div className="flex flex-wrap gap-2" role="group" aria-label="Paleta de cores">
              {COLOR_PALETTE.map((swatch) => {
                const active = swatch.toLowerCase() === color.toLowerCase();
                return (
                  <button
                    key={swatch}
                    type="button"
                    onClick={() => setColor(swatch)}
                    aria-label={`Selecionar cor ${swatch}`}
                    aria-pressed={active}
                    data-testid={`color-swatch-${swatch.replace("#", "")}`}
                    className={cn(
                      "flex size-8 items-center justify-center rounded-full border-2 transition",
                      active ? "border-foreground scale-110" : "border-transparent hover:scale-105",
                    )}
                    style={{ backgroundColor: swatch }}
                  >
                    {active ? <Check className="size-3.5 text-white drop-shadow" /> : null}
                  </button>
                );
              })}
            </div>
            <div className="flex items-center gap-3 pt-1">
              <input
                type="color"
                aria-label="Cor personalizada"
                value={color}
                onChange={(event) => setColor(event.target.value)}
                className="h-9 w-14 cursor-pointer rounded-lg border bg-background p-1"
              />
              <span className="font-mono text-[11px] text-muted-foreground">{color}</span>
            </div>
          </div>

          <div className="flex justify-end gap-2">
            <Button type="button" variant="ghost" onClick={() => setEditing(null)}>
              Cancelar
            </Button>
            <Button type="submit" disabled={saving} data-testid="save-category">
              {saving ? <Loader2 className="size-4 animate-spin" /> : null}
              Salvar alterações
            </Button>
          </div>
        </form>
      </Dialog>

      <Dialog
        open={Boolean(deleting)}
        onOpenChange={(open) => {
          if (!open) setDeleting(null);
        }}
        title={`Excluir categoria “${deleting?.name ?? ""}”`}
        description="Os lançamentos e regras de comerciante vinculados serão movidos automaticamente para a categoria Outros antes da exclusão. Esta ação não pode ser desfeita."
      >
        {deleteError ? <Alert variant="destructive">{deleteError}</Alert> : null}
        <div className="mt-4 flex justify-end gap-2">
          <Button type="button" variant="ghost" onClick={() => setDeleting(null)}>
            Cancelar
          </Button>
          <Button
            type="button"
            variant="destructive"
            onClick={() => void confirmDelete()}
            disabled={deletingBusy}
            data-testid="confirm-delete-category"
          >
            {deletingBusy ? <Loader2 className="size-4 animate-spin" /> : <Trash2 className="size-4" />}
            Excluir e mover para Outros
          </Button>
        </div>
      </Dialog>
    </div>
  );
}
