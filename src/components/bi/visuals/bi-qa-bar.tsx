"use client";

import * as React from "react";
import { MessageSquareText, Sparkles, X } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { useI18n } from "@/lib/i18n/provider";
import type { MessageKey } from "@/lib/i18n";
import { getBiQaSuggestions, parseBiQuestion, type BiQaCatalog, type BiQaParseResult } from "@/lib/bi/qa-parser";
import { useBiFilters } from "../bi-filter-provider";

function translateQaError(error: string, t: (key: MessageKey, vars?: Record<string, string | number>) => string): string {
  const separator = error.indexOf(":");
  const key = (separator >= 0 ? error.slice(0, separator) : error) as MessageKey;
  const detail = separator >= 0 ? error.slice(separator + 1).slice(0, 40) : "";
  const translated = t(key, { detail });
  return translated === key ? t("bi.qa.error.invalid") : translated;
}

export function BiQaBar() {
  const { t } = useI18n();
  const { dataset, filters, setFilters } = useBiFilters();
  const [question, setQuestion] = React.useState("");
  const [errors, setErrors] = React.useState<string[]>([]);
  const [applied, setApplied] = React.useState<string[]>([]);
  const [suggestionsOpen, setSuggestionsOpen] = React.useState(false);

  const catalog = React.useMemo<BiQaCatalog>(
    () => ({
      accounts: dataset.accounts
        .map((account) => ({ id: account.id, alias: account.alias }))
        .filter((account) => account.alias.length > 0),
      categories: dataset.categories.map((category) => ({
        id: category.id,
        slug: category.slug,
        label: category.label,
      })),
      months: dataset.meta.months,
      currentMonth: dataset.meta.currentMonth,
    }),
    [dataset],
  );

  const suggestions = React.useMemo(() => getBiQaSuggestions(catalog, question), [catalog, question]);

  const submit = (event: React.FormEvent) => {
    event.preventDefault();
    const result: BiQaParseResult = parseBiQuestion(question, catalog, filters);
    setApplied(result.applied.map((item) => item.raw));
    if (!result.ok) {
      setErrors(result.errors.length > 0 ? result.errors : ["bi.qa.error.invalid"]);
      return;
    }
    setErrors([]);
    setFilters(result.filters);
    setSuggestionsOpen(false);
  };

  const clear = () => {
    setQuestion("");
    setErrors([]);
    setApplied([]);
  };

  return (
    <section
      aria-label={t("bi.qa.title")}
      className="bento-card rounded-2xl border border-border/60 bg-card/85 p-3 shadow-soft backdrop-blur-sm"
      data-testid="bi-qa"
    >
      <form onSubmit={submit} className="flex flex-col gap-2 sm:flex-row sm:items-center">
        <label htmlFor="bi-qa-input" className="flex shrink-0 items-center gap-1.5 text-xs font-semibold">
          <Sparkles className="size-4 text-primary" aria-hidden="true" />
          {t("bi.qa.title")}
        </label>
        <div className="relative min-w-0 flex-1">
          <Input
            id="bi-qa-input"
            data-testid="bi-qa-input"
            value={question}
            onChange={(event) => {
              setQuestion(event.target.value.slice(0, 160));
              setSuggestionsOpen(true);
            }}
            onFocus={() => setSuggestionsOpen(true)}
            placeholder={t("bi.qa.placeholder")}
            autoComplete="off"
            maxLength={160}
            className="h-9 pr-8 text-xs"
            aria-describedby="bi-qa-help"
          />
          {question ? (
            <button
              type="button"
              onClick={clear}
              aria-label={t("bi.qa.clear")}
              className="absolute right-2 top-1/2 -translate-y-1/2 rounded p-1 text-muted-foreground hover:bg-accent"
              data-testid="bi-qa-clear"
            >
              <X className="size-3.5" aria-hidden="true" />
            </button>
          ) : null}
        </div>
        <Button type="submit" size="sm" className="h-9 gap-1.5 text-xs" data-testid="bi-qa-submit">
          <MessageSquareText className="size-3.5" aria-hidden="true" />
          {t("bi.qa.apply")}
        </Button>
      </form>

      <span id="bi-qa-help" className="sr-only">
        {t("bi.qa.placeholder")}
      </span>

      {suggestionsOpen && suggestions.length > 0 ? (
        <div className="mt-2 flex flex-wrap items-center gap-1.5" data-testid="bi-qa-suggestions">
          <span className="text-[9px] uppercase tracking-wider text-muted-foreground">{t("bi.qa.suggestions")}</span>
          {suggestions.map((suggestion, index) => (
            <button
              key={suggestion}
              type="button"
              onClick={() => {
                setQuestion((current) => {
                  const trimmed = current.trim();
                  if (!trimmed) return suggestion;
                  const tokens = trimmed.split(/\s+/);
                  if (tokens.includes(suggestion)) return trimmed;
                  const baseKey = suggestion.split(":")[0];
                  const filtered = tokens.filter((token) => !token.startsWith(`${baseKey}:`));
                  return [...filtered, suggestion].join(" ").slice(0, 160);
                });
                setSuggestionsOpen(false);
              }}
              className="rounded-full border bg-background px-2 py-0.5 text-[10px] text-muted-foreground transition hover:border-primary/40 hover:text-foreground"
              data-testid={`bi-qa-suggestion-${index}`}
            >
              {suggestion}
            </button>
          ))}
        </div>
      ) : null}

      {errors.length > 0 ? (
        <div className="mt-2 space-y-0.5" role="alert" data-testid="bi-qa-errors">
          {errors.map((error, index) => (
            <p key={`${error}:${index}`} className="text-[10px] font-medium text-rose-700 dark:text-rose-300">
              {translateQaError(error, t)}
            </p>
          ))}
        </div>
      ) : null}

      {applied.length > 0 && errors.length === 0 ? (
        <div className="mt-2 flex flex-wrap items-center gap-1.5" data-testid="bi-qa-applied">
          <span className="text-[9px] uppercase tracking-wider text-muted-foreground">{t("bi.qa.applied")}:</span>
          {applied.map((token) => (
            <Badge key={token} variant="secondary" className="text-[9px] font-normal">
              {token}
            </Badge>
          ))}
        </div>
      ) : null}
    </section>
  );
}
