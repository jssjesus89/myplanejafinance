"use client";

import * as React from "react";
import { ArrowDownCircle, ArrowUpCircle, Check, Loader2, Plus, X } from "lucide-react";
import { Alert } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Dialog } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { ApiError, postJson } from "@/lib/client";
import type { Category } from "@/lib/types";
import { cn } from "@/lib/utils";

/** Paleta de 12 cores de alto contraste para categorias. */
export const CATEGORY_COLOR_PALETTE = [
  "#16a34a",
  "#10b981",
  "#0ea5e9",
  "#3b82f6",
  "#6366f1",
  "#8b5cf6",
  "#ec4899",
  "#ef4444",
  "#f97316",
  "#eab308",
  "#64748b",
  "#94a3b8",
];

export const CATEGORY_DEFAULT_COLOR: Record<"INCOME" | "EXPENSE", string> = {
  INCOME: "#10b981",
  EXPENSE: "#64748b",
};

const KIND_EXAMPLES: Record<"INCOME" | "EXPENSE", { placeholder: string; helper: string }> = {
  INCOME: {
    placeholder: "Ex.: Freelas, Dividendos, Aluguel Recebido",
    helper: "Categorias de entrada agrupam salários, freelas, dividendos, aluguéis e outras receitas.",
  },
  EXPENSE: {
    placeholder: "Ex.: Educação, Lazer, Pets, Impostos",
    helper: "Categorias de saída agrupam contas, compras, educação, lazer, impostos e demais despesas.",
  },
};

export function normalizeKeywordTerm(value: string) {
  return value
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .trim();
}

/** Campo de tags para palavras-chave (Enter, vírgula ou perda de foco adiciona). */
export function KeywordsInput({
  value,
  onChange,
  inputTestId = "category-keywords-input",
  tagTestIdPrefix,
  placeholder = "Digite uma palavra-chave e pressione Enter ou vírgula (ex.: udemy, alura, curso)",
  max = 20,
}: {
  value: string[];
  onChange: (next: string[]) => void;
  inputTestId?: string;
  tagTestIdPrefix?: string;
  placeholder?: string;
  max?: number;
}) {
  const [draft, setDraft] = React.useState("");
  const [hint, setHint] = React.useState<string | null>(null);

  const commit = (raw: string) => {
    const parts = raw
      .split(",")
      .map((part) => normalizeKeywordTerm(part))
      .filter(Boolean);
    if (parts.length === 0) {
      setDraft("");
      return;
    }
    const next = [...value];
    let nextHint: string | null = null;
    for (const part of parts) {
      if (part.length < 2 || part.length > 40) {
        nextHint = "Cada palavra-chave deve ter entre 2 e 40 caracteres.";
        continue;
      }
      if (next.includes(part)) continue;
      if (next.length >= max) {
        nextHint = `Máximo de ${max} palavras-chave.`;
        break;
      }
      next.push(part);
    }
    onChange(next);
    setDraft("");
    setHint(nextHint);
  };

  return (
    <div className="space-y-2">
      <div className="flex flex-wrap items-center gap-1.5 rounded-lg border bg-background p-2 focus-within:ring-2 focus-within:ring-ring/40">
        {value.map((keyword, index) => (
          <span
            key={keyword}
            data-testid={tagTestIdPrefix ? `${tagTestIdPrefix}-${index}` : undefined}
            className="inline-flex items-center gap-1 rounded-full border bg-muted px-2 py-0.5 text-[10px] font-medium"
          >
            {keyword}
            <button
              type="button"
              aria-label={`Remover palavra-chave ${keyword}`}
              onClick={() => onChange(value.filter((item) => item !== keyword))}
              className="rounded-full p-0.5 text-muted-foreground transition hover:bg-background hover:text-foreground"
            >
              <X className="size-2.5" />
            </button>
          </span>
        ))}
        <input
          value={draft}
          data-testid={inputTestId}
          aria-label="Palavras-chave automáticas (opcional)"
          placeholder={value.length === 0 ? placeholder : "Adicionar palavra-chave…"}
          onChange={(event) => {
            const nextValue = event.target.value;
            if (nextValue.includes(",")) {
              commit(nextValue);
              return;
            }
            setDraft(nextValue);
            setHint(null);
          }}
          onKeyDown={(event) => {
            if (event.key === "Enter" || event.key === ",") {
              event.preventDefault();
              commit(draft);
            } else if (event.key === "Backspace" && !draft && value.length > 0) {
              onChange(value.slice(0, -1));
            }
          }}
          onBlur={() => {
            if (draft.trim()) commit(draft);
          }}
          className="min-w-[180px] flex-1 bg-transparent px-1 py-0.5 text-xs outline-none placeholder:text-muted-foreground"
        />
      </div>
      <p className="text-[10px] leading-snug text-muted-foreground">
        Opcional: até 20 termos (2–40 caracteres). Futuras importações que contenham o termo serão
        classificadas automaticamente nesta categoria.
      </p>
      {hint ? <p className="text-[10px] text-amber-600 dark:text-amber-400">{hint}</p> : null}
    </div>
  );
}

/** Formulário completo de cadastro de categoria (Entrada/Receita ou Saída/Despesa). */
export function CategoryCreateForm({
  initialKind = "EXPENSE",
  onCreated,
  testIdPrefix = "new-category",
  submitLabel = "Cadastrar categoria",
  autoFocusName = false,
}: {
  initialKind?: "INCOME" | "EXPENSE";
  onCreated: (category: Category) => void | Promise<void>;
  testIdPrefix?: string;
  submitLabel?: string;
  autoFocusName?: boolean;
}) {
  const [kind, setKind] = React.useState<"INCOME" | "EXPENSE">(initialKind);
  const [name, setName] = React.useState("");
  const [color, setColor] = React.useState<string>(CATEGORY_DEFAULT_COLOR[initialKind]);
  const [colorTouched, setColorTouched] = React.useState(false);
  const [hexDraft, setHexDraft] = React.useState<string>(CATEGORY_DEFAULT_COLOR[initialKind]);
  const [keywords, setKeywords] = React.useState<string[]>([]);
  const [saving, setSaving] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);

  const chooseKind = (nextKind: "INCOME" | "EXPENSE") => {
    setKind(nextKind);
    if (!colorTouched) {
      setColor(CATEGORY_DEFAULT_COLOR[nextKind]);
      setHexDraft(CATEGORY_DEFAULT_COLOR[nextKind]);
    }
    setError(null);
  };

  const chooseColor = (next: string) => {
    const normalized = next.toLowerCase();
    setColor(normalized);
    setHexDraft(normalized);
    setColorTouched(true);
  };

  const onHexChange = (value: string) => {
    setHexDraft(value);
    if (/^#[0-9a-fA-F]{6}$/.test(value.trim())) {
      setColor(value.trim().toLowerCase());
      setColorTouched(true);
    }
  };

  const submit = async (event: React.FormEvent) => {
    event.preventDefault();
    setError(null);
    const trimmed = name.trim();
    if (!trimmed) {
      setError("Informe o nome da categoria.");
      return;
    }
    if (trimmed.length > 60) {
      setError("O nome deve ter no máximo 60 caracteres.");
      return;
    }
    if (!/^#[0-9a-fA-F]{6}$/.test(color)) {
      setError("Selecione uma cor válida (#RRGGBB).");
      return;
    }
    setSaving(true);
    try {
      const data = await postJson<{ ok: boolean; category: Category }>("/api/categories", {
        name: trimmed,
        kind,
        color,
        keywords,
      });
      setName("");
      setKeywords([]);
      setColorTouched(false);
      setColor(CATEGORY_DEFAULT_COLOR[kind]);
      setHexDraft(CATEGORY_DEFAULT_COLOR[kind]);
      await onCreated(data.category);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Não foi possível cadastrar a categoria.");
    } finally {
      setSaving(false);
    }
  };

  return (
    <form onSubmit={submit} className="space-y-4" data-testid={`${testIdPrefix}-form`}>
      {error ? <Alert variant="destructive">{error}</Alert> : null}

      <div className="space-y-2">
        <Label>Tipo da categoria</Label>
        <div className="grid gap-2 sm:grid-cols-2" role="group" aria-label="Tipo da categoria">
          <button
            type="button"
            onClick={() => chooseKind("INCOME")}
            aria-pressed={kind === "INCOME"}
            data-testid={`${testIdPrefix}-kind-income`}
            className={cn(
              "flex items-start gap-2.5 rounded-xl border p-3 text-left transition",
              kind === "INCOME"
                ? "border-emerald-500 bg-emerald-500/10 ring-1 ring-emerald-500/30"
                : "border-border hover:border-emerald-500/40 hover:bg-emerald-500/5",
            )}
          >
            <ArrowUpCircle
              className={cn(
                "mt-0.5 size-5 shrink-0",
                kind === "INCOME" ? "text-emerald-600 dark:text-emerald-400" : "text-muted-foreground",
              )}
            />
            <span>
              <span className="block text-xs font-semibold">Entrada (Receita)</span>
              <span className="mt-0.5 block text-[10px] leading-snug text-muted-foreground">
                Salários, freelas, dividendos, aluguéis e reembolsos.
              </span>
            </span>
          </button>
          <button
            type="button"
            onClick={() => chooseKind("EXPENSE")}
            aria-pressed={kind === "EXPENSE"}
            data-testid={`${testIdPrefix}-kind-expense`}
            className={cn(
              "flex items-start gap-2.5 rounded-xl border p-3 text-left transition",
              kind === "EXPENSE"
                ? "border-red-500 bg-red-500/10 ring-1 ring-red-500/30"
                : "border-border hover:border-red-500/40 hover:bg-red-500/5",
            )}
          >
            <ArrowDownCircle
              className={cn(
                "mt-0.5 size-5 shrink-0",
                kind === "EXPENSE" ? "text-red-600 dark:text-red-400" : "text-muted-foreground",
              )}
            />
            <span>
              <span className="block text-xs font-semibold">Saída (Despesa)</span>
              <span className="mt-0.5 block text-[10px] leading-snug text-muted-foreground">
                Contas, compras, educação, lazer e impostos.
              </span>
            </span>
          </button>
        </div>
      </div>

      <div className="space-y-2">
        <Label htmlFor={`${testIdPrefix}-name`}>Nome da categoria</Label>
        <Input
          id={`${testIdPrefix}-name`}
          data-testid={`${testIdPrefix}-name`}
          value={name}
          onChange={(event) => {
            setName(event.target.value);
            setError(null);
          }}
          placeholder={KIND_EXAMPLES[kind].placeholder}
          minLength={1}
          maxLength={60}
          required
          autoFocus={autoFocusName}
        />
        <p className="text-[10px] leading-snug text-muted-foreground">{KIND_EXAMPLES[kind].helper}</p>
      </div>

      <div className="space-y-2">
        <Label>Cor</Label>
        <div className="flex flex-wrap gap-2" role="group" aria-label="Paleta de cores">
          {CATEGORY_COLOR_PALETTE.map((swatch) => {
            const active = swatch.toLowerCase() === color.toLowerCase();
            return (
              <button
                key={swatch}
                type="button"
                onClick={() => chooseColor(swatch)}
                aria-label={`Selecionar cor ${swatch}`}
                aria-pressed={active}
                data-testid={`${testIdPrefix}-color-${swatch.replace("#", "")}`}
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
        <div className="flex flex-wrap items-center gap-2 pt-1">
          <input
            type="color"
            aria-label="Seletor de cor"
            value={/^#[0-9a-fA-F]{6}$/.test(color) ? color : CATEGORY_DEFAULT_COLOR[kind]}
            onChange={(event) => chooseColor(event.target.value)}
            className="h-9 w-12 cursor-pointer rounded-lg border bg-background p-1"
            data-testid={`${testIdPrefix}-color-picker`}
          />
          <Input
            value={hexDraft}
            onChange={(event) => onHexChange(event.target.value)}
            maxLength={7}
            aria-label="Cor hexadecimal (#RRGGBB)"
            data-testid={`${testIdPrefix}-color-hex`}
            className="h-9 w-28 font-mono text-xs uppercase"
          />
          <div
            className="flex flex-wrap items-center gap-2 rounded-full border bg-muted/20 px-3 py-1.5"
            data-testid={`${testIdPrefix}-preview`}
          >
            <span className="text-[9px] uppercase tracking-wider text-muted-foreground">Prévia</span>
            <span
              className="inline-flex items-center gap-1.5 rounded-full border px-2 py-0.5 text-[11px] font-medium"
              style={{ borderColor: color }}
            >
              <span className="size-2.5 rounded-full" style={{ backgroundColor: color }} />
              {name.trim() || "Nome da categoria"}
            </span>
            <Badge variant={kind === "INCOME" ? "success" : "outline"} className="text-[9px]">
              {kind === "INCOME" ? "Entrada" : "Saída"}
            </Badge>
          </div>
        </div>
      </div>

      <div className="space-y-2">
        <Label>Palavras-chave automáticas (opcional)</Label>
        <KeywordsInput
          value={keywords}
          onChange={setKeywords}
          inputTestId={`${testIdPrefix}-keywords`}
          tagTestIdPrefix={`${testIdPrefix}-keyword`}
        />
      </div>

      <div className="flex justify-end gap-2">
        <Button type="submit" disabled={saving} data-testid={`${testIdPrefix}-submit`}>
          {saving ? <Loader2 className="size-4 animate-spin" /> : <Plus className="size-4" />}
          {saving ? "Salvando..." : submitLabel}
        </Button>
      </div>
    </form>
  );
}

/** Mini-modal de cadastro rápido usado pelo CategoryMenu e pelo modal de lançamento. */
export function NewCategoryDialog({
  open,
  onOpenChange,
  initialKind = "EXPENSE",
  onCreated,
  title = "Nova categoria",
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  initialKind?: "INCOME" | "EXPENSE";
  onCreated: (category: Category) => void | Promise<void>;
  title?: string;
}) {
  return (
    <Dialog
      open={open}
      onOpenChange={onOpenChange}
      title={title}
      description="Crie uma categoria personalizada de Entrada (Receita) ou Saída (Despesa). Ela fica disponível imediatamente."
      className="sm:max-w-xl"
    >
      <CategoryCreateForm
        key={`${initialKind}-${open ? "open" : "closed"}`}
        initialKind={initialKind}
        testIdPrefix="new-category"
        onCreated={async (category) => {
          await onCreated(category);
          onOpenChange(false);
        }}
      />
    </Dialog>
  );
}
