"use client";

import * as React from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  ArrowDownCircle,
  ArrowLeft,
  ArrowUpCircle,
  Check,
  Loader2,
  Pencil,
  PlusCircle,
  Tag,
  Trash2,
} from "lucide-react";
import { Alert } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Dialog } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  CATEGORY_COLOR_PALETTE,
  CategoryCreateForm,
  KeywordsInput,
} from "@/components/category-form";
import { ApiError, deleteJson, patchJson } from "@/lib/client";
import { useI18n } from "@/lib/i18n/provider";
import type { Category } from "@/lib/types";
import { cn } from "@/lib/utils";

const KIND_LABELS: Record<Category["kind"], string> = {
  INCOME: "Entrada",
  EXPENSE: "Saída",
  BOTH: "Entrada/Saída",
};

export function CategoriesManager({
  initialCategories,
  initialCounts = {},
}: {
  initialCategories: Category[];
  initialCounts?: Record<string, number>;
}) {
  const router = useRouter();
  const { t, categoryName } = useI18n();
  const kindLabel = (kind: Category["kind"]) =>
    kind === "INCOME" ? t("kind.INCOME") : kind === "BOTH" ? t("kind.BOTH") : t("kind.EXPENSE");
  const [categories, setCategories] = React.useState(initialCategories);
  const [counts, setCounts] = React.useState<Record<string, number>>(initialCounts);
  const [editing, setEditing] = React.useState<Category | null>(null);
  const [deleting, setDeleting] = React.useState<Category | null>(null);
  const [name, setName] = React.useState("");
  const [color, setColor] = React.useState("#94a3b8");
  const [keywords, setKeywords] = React.useState<string[]>([]);
  const [saving, setSaving] = React.useState(false);
  const [deletingBusy, setDeletingBusy] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);
  const [deleteError, setDeleteError] = React.useState<string | null>(null);
  const [notice, setNotice] = React.useState<string | null>(null);

  React.useEffect(() => {
    setCategories(initialCategories);
  }, [initialCategories]);

  React.useEffect(() => {
    setCounts(initialCounts);
  }, [initialCounts]);

  const handleCreated = (category: Category) => {
    setCategories((list) => [...list.filter((item) => item.id !== category.id), category]);
    setCounts((current) => ({ ...current, [category.id]: current[category.id] ?? 0 }));
    setNotice(t("category.manager.created", { name: categoryName(category), kind: kindLabel(category.kind) }));
    router.refresh();
  };

  const openEdit = (category: Category) => {
    setEditing(category);
    setName(category.name);
    setColor(category.color);
    setKeywords([...(category.keywords ?? [])]);
    setError(null);
    setNotice(null);
  };

  const saveEdit = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!editing) return;
    const trimmed = name.trim();
    if (!trimmed) {
      setError(t("category.form.nameError"));
      return;
    }
    if (!/^#[0-9a-fA-F]{6}$/.test(color)) {
      setError(t("category.form.colorError"));
      return;
    }
    setSaving(true);
    setError(null);
    try {
      const data = await patchJson<{ category: Category }>(`/api/categories/${editing.id}`, {
        name: trimmed,
        color,
        keywords,
      });
      setCategories((list) =>
        list.map((item) => (item.id === editing.id ? data.category : item)),
      );
      setNotice(t("category.manager.updated", { name: categoryName(data.category) }));
      setEditing(null);
      router.refresh();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : t("category.manager.editError"));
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
        fallbackCategoryId?: string;
        fallbackName?: string;
      }>(`/api/categories/${deleting.id}`);
      const fallbackName =
        data.fallbackName ??
        (deleting.kind === "INCOME" || data.fallbackSlug === "outras-receitas"
          ? t("categoryNames.outras-receitas")
          : t("categoryNames.outros"));
      setCategories((list) => list.filter((item) => item.id !== deleting.id));
      setCounts((current) => {
        const next = { ...current };
        delete next[deleting.id];
        if (data.fallbackCategoryId) {
          next[data.fallbackCategoryId] =
            (next[data.fallbackCategoryId] ?? 0) + data.movedTransactions;
        }
        return next;
      });
      setNotice(
        t("category.manager.deleted", {
          name: categoryName(deleting),
          transactions: data.movedTransactions,
          rules: data.movedRules,
          fallback: fallbackName,
        }),
      );
      setDeleting(null);
      router.refresh();
    } catch (err) {
      setDeleteError(err instanceof ApiError ? err.message : t("category.manager.deleteError"));
    } finally {
      setDeletingBusy(false);
    }
  };

  const incomeCategories = categories.filter((category) => category.kind === "INCOME");
  const expenseCategories = categories.filter((category) => category.kind !== "INCOME");
  const customCount = categories.filter((category) => !category.isDefault).length;
  const deletingFallbackName =
    deleting?.kind === "INCOME" ? t("categoryNames.outras-receitas") : t("categoryNames.outros");

  const renderCategoryCard = (category: Category) => {
    const isFallback = category.slug === "outros" || category.slug === "outras-receitas";
    const categoryKeywords = category.keywords ?? [];
    const linked = counts[category.id] ?? 0;
    const isIncome = category.kind === "INCOME";
    return (
      <Card
        key={category.id}
        data-testid={`category-item-${category.slug}`}
        className={cn(
          "transition",
          isFallback && "border-primary/50 bg-primary/5 ring-1 ring-primary/20",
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
                <p className="truncate text-sm font-semibold">{categoryName(category)}</p>
                <p className="truncate font-mono text-[10px] text-muted-foreground">
                  {category.slug} · {category.color}
                </p>
              </div>
            </div>
            <div className="flex shrink-0 flex-col items-end gap-1">
              <Badge variant={category.isDefault ? "secondary" : "outline"} className="text-[9px]">
                {category.isDefault ? t("category.manager.default") : t("category.manager.custom")}
              </Badge>
              {isFallback ? (
                <Badge variant="success" className="text-[9px]">
                  {t("category.manager.fallback")}
                </Badge>
              ) : null}
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-1.5">
            <Badge
              variant={isIncome ? "success" : "outline"}
              className="gap-1 text-[9px]"
              data-testid={`category-kind-${category.slug}`}
            >
              {isIncome ? (
                <ArrowUpCircle className="size-3" />
              ) : (
                <ArrowDownCircle className="size-3" />
              )}
              {kindLabel(category.kind)}
            </Badge>
            <span className="text-[10px] text-muted-foreground">
              {KIND_LABELS[category.kind] ?? category.kind}
            </span>
          </div>

          <div
            data-testid={`category-keywords-${category.slug}`}
            className="flex min-h-[20px] flex-wrap gap-1"
          >
            {categoryKeywords.length > 0 ? (
              categoryKeywords.map((keyword) => (
                <span
                  key={keyword}
                  className="rounded-full border bg-muted/40 px-1.5 py-0.5 text-[9px] text-muted-foreground"
                >
                  {keyword}
                </span>
              ))
            ) : (
              <span className="text-[10px] text-muted-foreground">{t("category.manager.noKeywords")}</span>
            )}
          </div>

          <div className="flex items-center justify-between gap-2">
            <span
              data-testid={`category-count-${category.slug}`}
              className="text-[10px] text-muted-foreground"
            >
              {t("category.manager.linked", { count: linked })}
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
                <Pencil className="size-3" /> {t("category.manager.edit")}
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
                  <Trash2 className="size-3" /> {t("category.manager.delete")}
                </Button>
              ) : null}
            </div>
          </div>
        </CardContent>
      </Card>
    );
  };

  return (
    <div className="space-y-5" data-testid="categories-manager">
      <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <div className="flex flex-wrap items-center gap-2">
            <h1 className="text-2xl font-semibold tracking-tight sm:text-3xl">{t("category.manager.title")}</h1>
            <Badge variant="outline" className="gap-1">
              <Tag className="size-3" /> {t("category.manager.count", { count: categories.length })}
            </Badge>
          </div>
          <p className="mt-1 max-w-2xl text-sm text-muted-foreground">
            {t("category.manager.subtitle")}
          </p>
        </div>
        <div className="flex gap-2">
          <Button asChild variant="outline">
            <Link href="/transacoes">
              <ArrowLeft className="size-4" /> {t("category.manager.back")}
            </Link>
          </Button>
        </div>
      </div>

      {notice ? (
        <Alert variant="success" title={t("category.manager.title")}>
          {notice}
        </Alert>
      ) : null}

      <Card className="border-primary/30" data-testid="new-category-card">
        <CardHeader className="pb-2">
          <CardTitle className="flex items-center gap-2 text-base">
            <PlusCircle className="size-4 text-primary" /> {t("category.manager.newCardTitle")}
          </CardTitle>
          <CardDescription>
            {t("category.manager.newCardDesc")}
          </CardDescription>
        </CardHeader>
        <CardContent>
          <CategoryCreateForm
            initialKind="EXPENSE"
            onCreated={handleCreated}
            testIdPrefix="new-category"
            submitLabel="Cadastrar categoria"
          />
        </CardContent>
      </Card>

      <div className="grid gap-3 sm:grid-cols-2">
        <Card
          className="border-emerald-500/30 bg-emerald-500/5"
          data-testid="category-highlight-outras-receitas"
        >
          <CardContent className="flex items-start justify-between gap-3 p-4">
            <div className="flex items-start gap-3">
              <span
                className="mt-0.5 size-4 shrink-0 rounded-full border"
                style={{ backgroundColor: "#10b981" }}
              />
              <div>
                <p className="text-sm font-semibold">{t("category.manager.fallbackIncomeTitle")}</p>
                <p className="text-[11px] text-muted-foreground">
                  {t("category.manager.fallbackIncomeDesc")}
                </p>
              </div>
            </div>
            <div className="flex shrink-0 flex-col items-end gap-1">
              <Badge variant="outline">slug: outras-receitas</Badge>
              <Badge variant="outline">#10b981</Badge>
            </div>
          </CardContent>
        </Card>

        <Card className="border-primary/30 bg-primary/5" data-testid="category-highlight-outros">
          <CardContent className="flex items-start justify-between gap-3 p-4">
            <div className="flex items-start gap-3">
              <span
                className="mt-0.5 size-4 shrink-0 rounded-full border"
                style={{ backgroundColor: "#94a3b8" }}
              />
              <div>
                <p className="text-sm font-semibold">{t("category.manager.fallbackExpenseTitle")}</p>
                <p className="text-[11px] text-muted-foreground">
                  {t("category.manager.fallbackExpenseDesc")}
                </p>
              </div>
            </div>
            <div className="flex shrink-0 flex-col items-end gap-1">
              <Badge variant="outline">slug: outros</Badge>
              <Badge variant="outline">#94a3b8</Badge>
            </div>
          </CardContent>
        </Card>
      </div>

      <section className="space-y-3" data-testid="category-section-income">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="flex items-center gap-2 text-sm font-semibold">
              <ArrowUpCircle className="size-4 text-emerald-600 dark:text-emerald-400" />
              {t("category.manager.sectionIncomeTitle")}
            </h2>
            <p className="text-[11px] text-muted-foreground">
              {t("category.manager.sectionIncomeDesc")}
            </p>
          </div>
          <Badge variant="outline">{t("category.manager.count", { count: incomeCategories.length })}</Badge>
        </div>
        {incomeCategories.length > 0 ? (
          <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
            {incomeCategories.map(renderCategoryCard)}
          </div>
        ) : (
          <p className="rounded-xl border bg-muted/20 p-4 text-sm text-muted-foreground">
            {t("category.manager.emptyIncome")}
          </p>
        )}
      </section>

      <section className="space-y-3" data-testid="category-section-expense">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="flex items-center gap-2 text-sm font-semibold">
              <ArrowDownCircle className="size-4 text-red-600 dark:text-red-400" />
              {t("category.manager.sectionExpenseTitle")}
            </h2>
            <p className="text-[11px] text-muted-foreground">
              {t("category.manager.sectionExpenseDesc")}
            </p>
          </div>
          <Badge variant="outline">{t("category.manager.count", { count: expenseCategories.length })}</Badge>
        </div>
        {expenseCategories.length > 0 ? (
          <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
            {expenseCategories.map(renderCategoryCard)}
          </div>
        ) : (
          <p className="rounded-xl border bg-muted/20 p-4 text-sm text-muted-foreground">
            {t("category.manager.emptyExpense")}
          </p>
        )}
      </section>

      <p className="text-[10px] text-muted-foreground">
        {t("category.manager.footer", { total: categories.length, custom: customCount })}
      </p>

      <Dialog
        open={Boolean(editing)}
        onOpenChange={(open) => {
          if (!open) setEditing(null);
        }}
        title={t("category.manager.editTitle")}
        description={t("category.manager.editDesc")}
      >
        <form onSubmit={saveEdit} className="space-y-4">
          {error ? <Alert variant="destructive">{error}</Alert> : null}
          {editing ? (
            <div className="flex items-center gap-2 rounded-xl border bg-muted/20 px-3 py-2 text-[11px]">
              {editing.kind === "INCOME" ? (
                <ArrowUpCircle className="size-4 text-emerald-600" />
              ) : (
                <ArrowDownCircle className="size-4 text-red-600" />
              )}
              {t("category.manager.editType")} <strong>{kindLabel(editing.kind)}</strong>
              <span className="text-muted-foreground">(slug: {editing.slug})</span>
            </div>
          ) : null}
          <div className="space-y-2">
            <Label htmlFor="edit-category-name">{t("category.manager.editName")}</Label>
            <Input
              id="edit-category-name"
              value={name}
              onChange={(event) => setName(event.target.value)}
              minLength={1}
              maxLength={60}
              required
              data-testid="edit-category-name"
            />
            <p className="text-[10px] leading-snug text-muted-foreground" data-testid="free-text-pii-notice">
              {t("privacy.freeTextPiiNotice")}
            </p>
          </div>

          <div className="space-y-2">
            <Label>{t("category.form.color")}</Label>
            <div className="flex flex-wrap gap-2" role="group" aria-label="Paleta de cores">
              {CATEGORY_COLOR_PALETTE.map((swatch) => {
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
                      active ? "scale-110 border-foreground" : "border-transparent hover:scale-105",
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
                value={/^#[0-9a-fA-F]{6}$/.test(color) ? color : "#94a3b8"}
                onChange={(event) => setColor(event.target.value)}
                className="h-9 w-14 cursor-pointer rounded-lg border bg-background p-1"
              />
              <span className="font-mono text-[11px] text-muted-foreground">{color}</span>
            </div>
          </div>

          <div className="space-y-2">
            <Label>{t("category.form.keywords")}</Label>
            <KeywordsInput
              value={keywords}
              onChange={setKeywords}
              inputTestId="edit-category-keywords"
              tagTestIdPrefix="edit-category-keyword"
            />
          </div>

          <div className="flex justify-end gap-2">
            <Button type="button" variant="ghost" onClick={() => setEditing(null)}>
              {t("common.cancel")}
            </Button>
            <Button type="submit" disabled={saving} data-testid="save-category">
              {saving ? <Loader2 className="size-4 animate-spin" /> : null}
              {t("category.manager.editSave")}
            </Button>
          </div>
        </form>
      </Dialog>

      <Dialog
        open={Boolean(deleting)}
        onOpenChange={(open) => {
          if (!open) setDeleting(null);
        }}
        title={t("category.manager.deleteTitle", { name: deleting ? categoryName(deleting) : "" })}
        description={t("category.manager.deleteDesc", { fallback: deletingFallbackName })}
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
            {t("category.manager.deleteConfirm", { fallback: deletingFallbackName })}
          </Button>
        </div>
      </Dialog>
    </div>
  );
}
