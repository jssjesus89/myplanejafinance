"use client";

import * as React from "react";
import { useI18n } from "@/lib/i18n/provider";
import { cn } from "@/lib/utils";
import type { Locale } from "@/lib/i18n/config";

const OPTIONS: Array<{ value: Locale; short: string; labelKey: "common.languagePt" | "common.languageEn" }> = [
  { value: "pt-BR", short: "PT", labelKey: "common.languagePt" },
  { value: "en-US", short: "EN", labelKey: "common.languageEn" },
];

/** Seletor acessível de idioma (PT | EN) — cookie cf_locale + preferência do usuário. */
export function LanguageSwitcher({
  className,
  testId = "language-switcher",
}: {
  className?: string;
  testId?: string;
}) {
  const { locale, setLocale, t } = useI18n();
  const [busy, setBusy] = React.useState(false);

  const change = async (next: Locale) => {
    if (next === locale || busy) return;
    setBusy(true);
    try {
      await setLocale(next);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div
      role="group"
      aria-label={t("common.selectLanguage")}
      data-testid={testId}
      className={cn(
        "inline-flex items-center rounded-lg border bg-background p-0.5 text-[11px] shadow-sm",
        className,
      )}
    >
      {OPTIONS.map((option, index) => {
        const active = locale === option.value;
        return (
          <React.Fragment key={option.value}>
            {index > 0 ? <span aria-hidden className="text-[9px] text-muted-foreground">|</span> : null}
            <button
              type="button"
              aria-pressed={active}
              aria-label={t(option.labelKey)}
              title={t(option.labelKey)}
              data-testid={`locale-${option.value}`}
              disabled={busy}
              onClick={() => void change(option.value)}
              className={cn(
                "rounded-md px-1.5 py-0.5 font-semibold transition disabled:opacity-60",
                active
                  ? "bg-primary/10 text-primary"
                  : "text-muted-foreground hover:bg-accent hover:text-foreground",
              )}
            >
              {option.short}
            </button>
          </React.Fragment>
        );
      })}
    </div>
  );
}
