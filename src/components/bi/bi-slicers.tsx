"use client";

import * as React from "react";
import { Check, Eye, EyeOff, Filter, Search, SlidersHorizontal, X } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { useI18n } from "@/lib/i18n/provider";
import type { MessageKey } from "@/lib/i18n";
import {
  BI_TYPES,
  BI_WIDGET_IDS,
  type BiWidgetId,
} from "@/lib/bi/filter-schema";
import { cn } from "@/lib/utils";
import { useBiFilters } from "./bi-filter-provider";

export const BI_WIDGET_TITLE_KEYS: Record<BiWidgetId, MessageKey> = {
  kpiIncome: "bi.kpi.income.title",
  kpiExpenses: "bi.kpi.expenses.title",
  kpiResult: "bi.kpi.result.title",
  waterfall: "bi.waterfall.title",
  pivot: "bi.pivot.title",
  decomposition: "bi.decomposition.title",
  smallMultiples: "bi.smallMultiples.title",
  whatIf: "bi.whatIf.title",
  landscape3d: "bi.three.landscape.title",
  accountFlow3d: "bi.three.accounts.title",
  debtSurface3d: "bi.three.debt.title",
};

type Chip = { key: string; label: string; onRemove: () => void; testId?: string };

export function BiFilterChips() {
  const { t } = useI18n();
  const { dataset, filters, model, updateFilters, clearAllFilters, clearCrossFilter, toggleArrayFilter } = useBiFilters();
  const [expanded, setExpanded] = React.useState(false);
  const accountLabel = (id: string) =>
    dataset.accounts.find((account) => account.id === id)?.alias || t("bi.noAccount");
  const categoryLabel = (id: string) =>
    dataset.categories.find((category) => category.id === id)?.label || t("bi.noCategory");

  const chips: Chip[] = [];
  for (const account of filters.accounts) {
    chips.push({
      key: `account:${account}`,
      label: t("bi.filter.chip.account", { value: accountLabel(account) }),
      onRemove: () => toggleArrayFilter("accounts", account),
    });
  }
  for (const category of filters.categories) {
    chips.push({
      key: `category:${category}`,
      label: t("bi.filter.chip.category", { value: categoryLabel(category) }),
      onRemove: () => toggleArrayFilter("categories", category),
    });
  }
  for (const scope of filters.scopes) {
    chips.push({
      key: `scope:${scope}`,
      label: t("bi.filter.chip.scope", { value: t(`bi.scope.${scope}` as MessageKey) }),
      onRemove: () => toggleArrayFilter("scopes", scope),
    });
  }
  for (const type of filters.types) {
    chips.push({
      key: `type:${type}`,
      label: t("bi.filter.chip.type", { value: t(`bi.type.${type}` as MessageKey) }),
      onRemove: () => toggleArrayFilter("types", type),
    });
  }
  for (const month of filters.months) {
    chips.push({
      key: `month:${month}`,
      label: t("bi.filter.chip.month", { value: month }),
      onRemove: () => toggleArrayFilter("months", month),
    });
  }
  if (filters.manualOnly) {
    chips.push({
      key: "manual",
      label: t("bi.filter.chip.manual"),
      onRemove: () => updateFilters({ manualOnly: false }),
    });
  }
  if (filters.search.trim()) {
    chips.push({
      key: "search",
      label: t("bi.filter.chip.search", { value: filters.search.trim() }),
      onRemove: () => updateFilters({ search: "" }),
    });
  }
  if (filters.amountRangeCents) {
    chips.push({
      key: "range",
      label: t("bi.filter.chip.range"),
      onRemove: () => updateFilters({ amountRangeCents: null }),
    });
  }
  if (filters.crossFilterSource) {
    const cross = filters.crossFilterSource;
    const valueLabel = cross.values
      .map((value) => {
        if (cross.dimension === "account") return accountLabel(value);
        if (cross.dimension === "category") return categoryLabel(value);
        if (cross.dimension === "scope") return t(`bi.scope.${value}` as MessageKey);
        if (cross.dimension === "type") return t(`bi.type.${value}` as MessageKey);
        if (cross.dimension === "manual") return t(value === "true" ? "bi.value.true" : "bi.value.false");
        return value;
      })
      .join(", ");
    chips.push({
      key: "cross",
      label: t("bi.filter.chip.cross", { value: valueLabel }),
      onRemove: clearCrossFilter,
    });
  }

  const visibleChips = expanded ? chips : chips.slice(0, 6);

  return (
    <div
      className="bento-card flex min-h-[2.25rem] flex-wrap items-center gap-1.5 rounded-2xl border border-border/60 bg-card/85 px-3 py-2 shadow-soft backdrop-blur-sm"
      data-testid="bi-filter-chips"
      aria-live="polite"
    >
      <span className="inline-flex items-center gap-1 text-[10px] font-semibold uppercase tracking-wider text-muted-foreground">
        <Filter className="size-3" aria-hidden="true" />
        {t("bi.filter.title")}
      </span>
      {chips.length === 0 ? (
        <span className="text-[10px] text-muted-foreground">{t("bi.filter.none")}</span>
      ) : (
        <>
          <Badge variant="secondary" className="text-[9px]" data-testid="bi-filter-active-count">
            {model.filtersActive}
          </Badge>
          {visibleChips.map((chip, index) => (
            <span
              key={chip.key}
              className="inline-flex max-w-full items-center gap-1 rounded-full border border-primary/25 bg-primary/[0.06] px-2 py-0.5 text-[10px] font-medium"
              data-testid={`bi-filter-chip-${index}`}
            >
              <span className="max-w-[220px] truncate">{chip.label}</span>
              <button
                type="button"
                onClick={chip.onRemove}
                aria-label={t("bi.filter.remove", { label: chip.label })}
                className="rounded-full p-0.5 text-muted-foreground hover:bg-background hover:text-foreground"
                data-testid={`bi-filter-chip-remove-${index}`}
              >
                <X className="size-3" aria-hidden="true" />
              </button>
            </span>
          ))}
          {chips.length > 6 ? (
            <button
              type="button"
              className="text-[10px] font-medium text-primary underline-offset-2 hover:underline"
              onClick={() => setExpanded((value) => !value)}
              data-testid="bi-filter-chips-toggle"
            >
              {expanded ? "−" : `+${chips.length - 6}`}
            </button>
          ) : null}
        </>
      )}
      {chips.length > 0 ? (
        <Button
          type="button"
          size="sm"
          variant="ghost"
          className="ml-auto h-6 px-2 text-[10px]"
          onClick={clearAllFilters}
          data-testid="bi-filter-clear-all"
        >
          {t("bi.filter.clearAll")}
        </Button>
      ) : null}
      <span className="sr-only" data-testid="bi-filter-cross-hint">
        {t("bi.crossFilter.hint")}
      </span>
    </div>
  );
}

function SlicerSection({
  title,
  count,
  onClear,
  clearTestId,
  children,
}: {
  title: string;
  count: number;
  onClear?: () => void;
  clearTestId?: string;
  children: React.ReactNode;
}) {
  const { t } = useI18n();
  return (
    <section className="space-y-1.5">
      <div className="flex items-center justify-between gap-1">
        <h4 className="text-[10px] font-semibold uppercase tracking-wider text-muted-foreground">{title}</h4>
        {count > 0 && onClear ? (
          <button
            type="button"
            onClick={onClear}
            className="text-[9px] text-primary underline-offset-2 hover:underline"
            data-testid={clearTestId}
          >
            {t("bi.slicer.all")} ({count})
          </button>
        ) : null}
      </div>
      {children}
    </section>
  );
}

export function BiSlicerPanel({
  visibleWidgets,
  onToggleWidget,
  onShowAllWidgets,
  onCloseMobile,
}: {
  visibleWidgets: BiWidgetId[];
  onToggleWidget: (id: BiWidgetId) => void;
  onShowAllWidgets: () => void;
  onCloseMobile?: () => void;
}) {
  const { t } = useI18n();
  const { dataset, filters, toggleArrayFilter, updateFilters } = useBiFilters();
  const [searchOpen, setSearchOpen] = React.useState(false);
  const months = [...dataset.meta.months].reverse().slice(0, 12);
  const visibleSet = new Set(visibleWidgets);

  return (
    <div className="scroll-thin flex h-full flex-col gap-4 overflow-y-auto p-3" data-testid="bi-slicer-panel">
      <div className="flex items-center justify-between gap-2">
        <h3 className="flex items-center gap-1.5 text-xs font-semibold">
          <SlidersHorizontal className="size-4 text-primary" aria-hidden="true" />
          {t("bi.slicer.title")}
        </h3>
        {onCloseMobile ? (
          <Button
            type="button"
            size="icon"
            variant="ghost"
            className="size-7 lg:hidden"
            onClick={onCloseMobile}
            aria-label={t("bi.slicer.close")}
            data-testid="bi-slicer-close"
          >
            <X className="size-4" aria-hidden="true" />
          </Button>
        ) : null}
      </div>

      <SlicerSection
        title={t("bi.slicer.accounts")}
        count={filters.accounts.length}
        onClear={() => updateFilters({ accounts: [] })}
        clearTestId="bi-slicer-accounts-all"
      >
        <div className="flex flex-wrap gap-1">
          {dataset.accounts.map((account) => {
            const active = filters.accounts.includes(account.id);
            return (
              <button
                key={account.id}
                type="button"
                onClick={() => toggleArrayFilter("accounts", account.id)}
                aria-pressed={active}
                className={cn(
                  "inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[10px] transition-colors",
                  active
                    ? "border-primary bg-primary text-primary-foreground"
                    : "border-border bg-background text-muted-foreground hover:border-primary/40 hover:text-foreground",
                )}
                data-testid={`bi-slicer-account-${account.id}`}
              >
                {active ? <Check className="size-2.5" aria-hidden="true" /> : null}
                {account.alias || t("bi.noAccount")}
              </button>
            );
          })}
        </div>
      </SlicerSection>

      <SlicerSection
        title={t("bi.slicer.scopes")}
        count={filters.scopes.length}
        onClear={() => updateFilters({ scopes: [] })}
        clearTestId="bi-slicer-scopes-all"
      >
        <div className="flex flex-wrap gap-1">
          {(["PERSONAL", "PROFESSIONAL"] as const).map((scope) => {
            const active = filters.scopes.includes(scope);
            return (
              <button
                key={scope}
                type="button"
                onClick={() => toggleArrayFilter("scopes", scope)}
                aria-pressed={active}
                className={cn(
                  "rounded-full border px-2 py-0.5 text-[10px] transition-colors",
                  active
                    ? "border-primary bg-primary text-primary-foreground"
                    : "border-border bg-background text-muted-foreground hover:border-primary/40 hover:text-foreground",
                )}
                data-testid={`bi-slicer-scope-${scope}`}
              >
                {t(`bi.scope.${scope}` as MessageKey)}
              </button>
            );
          })}
        </div>
      </SlicerSection>

      <SlicerSection
        title={t("bi.slicer.types")}
        count={filters.types.length}
        onClear={() => updateFilters({ types: [] })}
        clearTestId="bi-slicer-types-all"
      >
        <div className="flex flex-wrap gap-1">
          {BI_TYPES.map((type) => {
            const active = filters.types.includes(type);
            return (
              <button
                key={type}
                type="button"
                onClick={() => toggleArrayFilter("types", type)}
                aria-pressed={active}
                className={cn(
                  "rounded-full border px-2 py-0.5 text-[10px] transition-colors",
                  active
                    ? "border-primary bg-primary text-primary-foreground"
                    : "border-border bg-background text-muted-foreground hover:border-primary/40 hover:text-foreground",
                )}
                data-testid={`bi-slicer-type-${type}`}
              >
                {t(`bi.type.${type}` as MessageKey)}
              </button>
            );
          })}
        </div>
      </SlicerSection>

      <SlicerSection
        title={t("bi.slicer.period")}
        count={filters.months.length}
        onClear={() => updateFilters({ months: [] })}
        clearTestId="bi-slicer-months-all"
      >
        <div className="flex max-h-28 flex-wrap gap-1 overflow-y-auto pr-1">
          {months.map((month) => {
            const active = filters.months.includes(month);
            return (
              <button
                key={month}
                type="button"
                onClick={() => toggleArrayFilter("months", month)}
                aria-pressed={active}
                className={cn(
                  "rounded-md border px-1.5 py-0.5 text-[10px] tabular-nums transition-colors",
                  active
                    ? "border-primary bg-primary text-primary-foreground"
                    : "border-border bg-background text-muted-foreground hover:border-primary/40 hover:text-foreground",
                )}
                data-testid={`bi-slicer-month-${month}`}
              >
                {month}
              </button>
            );
          })}
        </div>
      </SlicerSection>

      <SlicerSection
        title={t("bi.slicer.categories")}
        count={filters.categories.length}
        onClear={() => updateFilters({ categories: [] })}
        clearTestId="bi-slicer-categories-all"
      >
        <div className="scroll-thin flex max-h-36 flex-col gap-1 overflow-y-auto pr-1">
          {[...dataset.categories]
            .sort((a, b) => a.label.localeCompare(b.label))
            .map((category) => {
              const active = filters.categories.includes(category.id);
              return (
                <button
                  key={category.id}
                  type="button"
                  onClick={() => toggleArrayFilter("categories", category.id)}
                  aria-pressed={active}
                  className={cn(
                    "flex items-center gap-1.5 rounded-md border px-2 py-1 text-left text-[10px] transition-colors",
                    active
                      ? "border-primary/60 bg-primary/10 font-semibold text-foreground"
                      : "border-transparent text-muted-foreground hover:bg-accent hover:text-foreground",
                  )}
                  data-testid={`bi-slicer-category-${category.id}`}
                >
                  <span
                    aria-hidden="true"
                    className="inline-block size-2 shrink-0 rounded-full"
                    style={{ backgroundColor: category.color }}
                  />
                  <span className="truncate">{category.label}</span>
                  {active ? <Check className="ml-auto size-3 shrink-0 text-primary" aria-hidden="true" /> : null}
                </button>
              );
            })}
        </div>
      </SlicerSection>

      <SlicerSection title={t("bi.slicer.manualOnly")} count={filters.manualOnly ? 1 : 0}>
        <label className="flex cursor-pointer items-start gap-2 rounded-lg border border-border/60 bg-background/60 p-2 text-[10px]">
          <input
            type="checkbox"
            checked={filters.manualOnly}
            onChange={(event) => updateFilters({ manualOnly: event.target.checked })}
            className="mt-0.5 accent-teal-600"
            aria-describedby="bi-slicer-manual-hint"
            data-testid="bi-slicer-manual"
          />
          <span>
            <span className="block font-medium">{t("bi.slicer.manualOnly")}</span>
            <span id="bi-slicer-manual-hint" className="block text-[9px] leading-relaxed text-muted-foreground">
              {t("bi.slicer.manualHint")}
            </span>
          </span>
        </label>
      </SlicerSection>

      <SlicerSection title={t("bi.slicer.search")} count={filters.search.trim() ? 1 : 0} onClear={() => updateFilters({ search: "" })} clearTestId="bi-slicer-search-clear">
        <div className="relative">
          <Search className="pointer-events-none absolute left-2 top-1/2 size-3 -translate-y-1/2 text-muted-foreground" aria-hidden="true" />
          <Input
            value={filters.search}
            onChange={(event) => {
              setSearchOpen(true);
              updateFilters({ search: event.target.value.slice(0, 80) });
            }}
            onFocus={() => setSearchOpen(true)}
            placeholder={t("bi.slicer.searchPlaceholder")}
            maxLength={80}
            className="h-8 pl-7 text-[11px]"
            aria-label={t("bi.slicer.search")}
            data-testid="bi-slicer-search"
          />
        </div>
        {searchOpen ? null : null}
      </SlicerSection>

      <section className="space-y-1.5 border-t border-border/60 pt-3">
        <div className="flex items-center justify-between gap-1">
          <h4 className="text-[10px] font-semibold uppercase tracking-wider text-muted-foreground">
            {t("bi.slicer.gallery")}
          </h4>
          <button
            type="button"
            onClick={onShowAllWidgets}
            className="text-[9px] text-primary underline-offset-2 hover:underline"
            data-testid="bi-gallery-show-all"
          >
            {t("bi.slicer.all")}
          </button>
        </div>
        <p className="text-[9px] leading-relaxed text-muted-foreground">{t("bi.slicer.galleryHint")}</p>
        <div className="flex flex-col gap-1" data-testid="bi-widget-gallery">
          {BI_WIDGET_IDS.map((widgetId) => {
            const visible = visibleSet.has(widgetId);
            const isLastVisible = visible && visibleWidgets.length === 1;
            return (
              <button
                key={widgetId}
                type="button"
                onClick={() => onToggleWidget(widgetId)}
                disabled={isLastVisible}
                aria-pressed={visible}
                className={cn(
                  "flex items-center justify-between gap-1.5 rounded-md border px-2 py-1 text-left text-[10px] transition-colors disabled:opacity-50",
                  visible
                    ? "border-primary/40 bg-primary/[0.06] text-foreground"
                    : "border-transparent text-muted-foreground hover:bg-accent",
                )}
                data-testid={`bi-gallery-toggle-${widgetId}`}
              >
                <span className="truncate">{t(BI_WIDGET_TITLE_KEYS[widgetId])}</span>
                {visible ? (
                  <Eye className="size-3 shrink-0 text-primary" aria-hidden="true" />
                ) : (
                  <EyeOff className="size-3 shrink-0 opacity-60" aria-hidden="true" />
                )}
              </button>
            );
          })}
        </div>
      </section>
    </div>
  );
}
