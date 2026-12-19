"use client";

import * as React from "react";
import Link from "next/link";
import { ShieldCheck, X } from "lucide-react";
import { useI18n } from "@/lib/i18n/provider";
import { cn } from "@/lib/utils";

/**
 * "Raio-X de Privacidade" (LGPD Art. 6º, VI e Art. 9º) exibido em cada card:
 * origem, finalidade, dados excluídos, processamento e direitos do titular.
 */
export function ChartPrivacyBadge({
  chartId,
  processing = "server",
  publicIndicatorsSource,
  className,
}: {
  chartId: string;
  processing?: "local" | "server";
  publicIndicatorsSource?: "live" | "fallback" | null;
  className?: string;
}) {
  const { t } = useI18n();
  const [open, setOpen] = React.useState(false);
  const panelId = `privacy-xray-${chartId}`;

  React.useEffect(() => {
    if (!open) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") setOpen(false);
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [open]);

  return (
    <div className={cn("relative print-hide", className)}>
      <button
        type="button"
        onClick={() => setOpen((value) => !value)}
        aria-expanded={open}
        aria-controls={panelId}
        aria-label={t("privacy.xray.buttonLabel")}
        title={t("privacy.xray.buttonLabel")}
        data-testid={`chart-privacy-badge-${chartId}`}
        className="inline-flex size-8 items-center justify-center rounded-lg border bg-background/80 text-muted-foreground transition hover:border-primary/40 hover:text-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
      >
        <ShieldCheck className="size-4" aria-hidden="true" />
      </button>

      {open ? (
        <div
          id={panelId}
          role="dialog"
          aria-label={t("privacy.xray.title")}
          data-testid={`chart-privacy-popover-${chartId}`}
          className="absolute right-0 top-10 z-50 w-[min(20rem,calc(100vw-2.5rem))] rounded-2xl border bg-popover p-4 text-xs text-popover-foreground shadow-xl"
        >
          <div className="mb-2 flex items-start justify-between gap-2">
            <p className="flex items-center gap-1.5 font-semibold">
              <ShieldCheck className="size-4 text-primary" aria-hidden="true" />
              {t("privacy.xray.title")}
            </p>
            <button
              type="button"
              onClick={() => setOpen(false)}
              aria-label={t("common.closeAria")}
              className="rounded p-0.5 text-muted-foreground hover:bg-accent"
            >
              <X className="size-3.5" aria-hidden="true" />
            </button>
          </div>

          <dl className="space-y-2 leading-relaxed">
            <div>
              <dt className="font-semibold text-foreground">{t("privacy.xray.originTitle")}</dt>
              <dd className="text-muted-foreground">
                {t("privacy.xray.originText")}
                {publicIndicatorsSource ? (
                  <span className="mt-1 block text-[10px] font-medium">
                    {t("privacy.xray.publicIndicators")}:{" "}
                    {publicIndicatorsSource === "live"
                      ? t("privacy.xray.sourceLive")
                      : t("privacy.xray.sourceFallback")}
                  </span>
                ) : null}
              </dd>
            </div>
            <div>
              <dt className="font-semibold text-foreground">{t("privacy.xray.purposeTitle")}</dt>
              <dd className="text-muted-foreground">{t("privacy.xray.purposeText")}</dd>
            </div>
            <div>
              <dt className="font-semibold text-foreground">{t("privacy.xray.excludedTitle")}</dt>
              <dd className="text-muted-foreground">{t("privacy.xray.excludedText")}</dd>
            </div>
            <div>
              <dt className="font-semibold text-foreground">{t("privacy.xray.processingTitle")}</dt>
              <dd className="text-muted-foreground" data-testid={`chart-privacy-processing-${chartId}`}>
                {processing === "local"
                  ? t("privacy.xray.processingLocal")
                  : t("privacy.xray.processingServer")}
              </dd>
            </div>
            <div>
              <dt className="font-semibold text-foreground">{t("privacy.xray.rightsTitle")}</dt>
              <dd className="mt-1 flex flex-col gap-1">
                <Link
                  href="/configuracoes#privacy-preference"
                  className="font-medium text-primary underline-offset-4 hover:underline"
                  data-testid={`chart-privacy-settings-${chartId}`}
                >
                  {t("privacy.xray.rightsSettings")}
                </Link>
                <Link
                  href="/configuracoes"
                  className="font-medium text-primary underline-offset-4 hover:underline"
                  data-testid={`chart-privacy-export-${chartId}`}
                >
                  {t("privacy.xray.rightsExport")}
                </Link>
              </dd>
            </div>
          </dl>
        </div>
      ) : null}
    </div>
  );
}
