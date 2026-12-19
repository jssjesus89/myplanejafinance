"use client";

import * as React from "react";
import { LineChart, RefreshCw, ShieldCheck, WifiOff } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  DEFAULT_LOCALE,
  LOCALE_COOKIE_NAME,
  normalizeLocale,
  type Locale,
} from "@/lib/i18n/config";
import { getMessages } from "@/lib/i18n/messages";
import { translate } from "@/lib/i18n";

/**
 * Conteúdo da página offline: escolhe idioma pelo cookie `cf_locale`
 * (fallback pt-BR) sem qualquer chamada de rede ou consulta ao banco.
 */
export function OfflineContent() {
  const [locale, setLocale] = React.useState<Locale>(DEFAULT_LOCALE);

  React.useEffect(() => {
    try {
      const cookie = document.cookie
        .split(";")
        .map((part) => part.trim())
        .find((part) => part.startsWith(`${LOCALE_COOKIE_NAME}=`));
      const value = cookie ? decodeURIComponent(cookie.split("=").slice(1).join("=")) : "";
      if (value === "en-US" || value === "pt-BR") setLocale(normalizeLocale(value));
    } catch {
      /* cookie indisponível */
    }
  }, []);

  const messages = React.useMemo(() => getMessages(locale), [locale]);
  const t = React.useCallback(
    (key: keyof typeof messages) => translate(messages, key),
    [messages],
  );

  return (
    <main
      data-testid="offline-page"
      data-locale={locale}
      className="flex min-h-[100dvh] flex-col items-center justify-center gap-5 bg-background px-5 py-10 text-center text-foreground"
      style={{
        paddingTop: "calc(2.5rem + env(safe-area-inset-top))",
        paddingBottom: "calc(2.5rem + env(safe-area-inset-bottom))",
      }}
    >
      <div className="inline-flex items-center gap-2.5">
        <span className="flex size-10 items-center justify-center rounded-xl bg-primary text-primary-foreground shadow-sm">
          <LineChart className="size-5" strokeWidth={2.4} aria-hidden="true" />
        </span>
        <span className="flex flex-col items-start leading-none">
          <span className="text-sm font-semibold tracking-tight">Consultor Financeiro</span>
          <span className="mt-1 text-[9px] font-medium uppercase tracking-[0.18em] text-muted-foreground">
            Wealth &amp; Privacy
          </span>
        </span>
      </div>

      <div className="w-full max-w-md rounded-2xl border bg-card p-6 shadow-soft">
        <div className="mx-auto flex size-14 items-center justify-center rounded-2xl bg-amber-500/10 text-amber-700 dark:text-amber-300">
          <WifiOff className="size-7" aria-hidden="true" />
        </div>
        <p className="mt-4 text-[10px] font-semibold uppercase tracking-[0.18em] text-muted-foreground">
          {t("offline.status")}
        </p>
        <h1 className="mt-1 text-2xl font-semibold tracking-tight">{t("offline.title")}</h1>
        <p className="mt-2 text-sm leading-relaxed text-muted-foreground">
          {t("offline.description")}
        </p>

        <Button
          type="button"
          className="mt-5 w-full"
          size="lg"
          onClick={() => window.location.reload()}
          data-testid="offline-retry"
        >
          <RefreshCw className="size-4" aria-hidden="true" />
          {t("offline.retry")}
        </Button>

        <p className="mt-4 flex items-start justify-center gap-1.5 text-[11px] leading-relaxed text-muted-foreground">
          <ShieldCheck className="mt-0.5 size-3.5 shrink-0 text-primary" aria-hidden="true" />
          {t("offline.privacy")}
        </p>
      </div>
    </main>
  );
}
