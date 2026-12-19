"use client";

import * as React from "react";
import Link from "next/link";
import { Eye, EyeOff, FileDown, Gauge, LockKeyhole, ShieldCheck } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { usePrivacy } from "@/components/privacy/privacy-provider";
import { useI18n } from "@/lib/i18n/provider";
import { cn } from "@/lib/utils";

/**
 * Barra de Privacidade Global do Dashboard: Modo Discreto (anti-shoulder
 * surfing), Modo Índice (Base 100) e atalhos LGPD.
 */
export function PrivacyShieldBar({ compact = false }: { compact?: boolean }) {
  const { t } = useI18n();
  const privacy = usePrivacy();
  const [isMac, setIsMac] = React.useState(false);

  React.useEffect(() => {
    setIsMac(/Mac|iPhone|iPad/i.test(navigator.platform || navigator.userAgent));
  }, []);

  const shortcut = isMac ? "⌘⇧H" : "Ctrl+Shift+H";

  return (
    <div
      data-testid="privacy-shield-bar"
      role="region"
      aria-label={t("privacy.bar.title")}
      className={cn(
        "print-hide flex flex-wrap items-center justify-between gap-2 rounded-2xl border bg-card/90 px-3 py-2 shadow-soft backdrop-blur",
        compact ? "mb-3" : "mb-5",
      )}
    >
      <div className="flex min-w-0 flex-wrap items-center gap-2">
        <span className="inline-flex items-center gap-1.5 text-xs font-semibold">
          <ShieldCheck className="size-4 text-primary" aria-hidden="true" />
          {t("privacy.bar.title")}
        </span>
        <Badge variant="success" className="gap-1 text-[9px]">
          <LockKeyhole className="size-2.5" aria-hidden="true" />
          {t("privacy.bar.lgpdBadge")}
        </Badge>
        {privacy.stealth ? (
          <Badge variant="warning" className="text-[9px]" data-testid="privacy-stealth-active">
            {t("privacy.bar.stealthActive")}
          </Badge>
        ) : null}
        {privacy.indexMode ? (
          <Badge variant="secondary" className="text-[9px]" data-testid="privacy-index-active">
            {t("privacy.bar.indexActive")}
          </Badge>
        ) : null}
        {privacy.autoBlur ? (
          <Badge variant="default" className="text-[9px]" data-testid="privacy-autoblur-active">
            {t("privacy.bar.autoBlurActive")}
          </Badge>
        ) : null}
      </div>

      <div className="flex flex-wrap items-center gap-1.5">
        <Button
          type="button"
          size="sm"
          variant={privacy.stealth ? "default" : "outline"}
          className="h-8 gap-1.5 text-[11px]"
          onClick={privacy.toggleStealth}
          aria-pressed={privacy.stealth}
          title={t("privacy.bar.stealthHint", { shortcut })}
          data-testid="privacy-toggle-stealth"
        >
          {privacy.stealth ? <EyeOff className="size-3.5" aria-hidden="true" /> : <Eye className="size-3.5" aria-hidden="true" />}
          {privacy.stealth ? t("privacy.bar.stealthOn") : t("privacy.bar.stealthOff")}
        </Button>
        <Button
          type="button"
          size="sm"
          variant={privacy.indexMode ? "default" : "outline"}
          className="h-8 gap-1.5 text-[11px]"
          onClick={privacy.toggleIndexMode}
          aria-pressed={privacy.indexMode}
          title={t("privacy.bar.indexHint")}
          data-testid="privacy-toggle-index"
        >
          <Gauge className="size-3.5" aria-hidden="true" />
          {t("privacy.bar.indexButton")}
        </Button>
        <Button
          asChild
          size="sm"
          variant="ghost"
          className="h-8 gap-1.5 text-[11px]"
          data-testid="privacy-export-link"
        >
          <Link href="/configuracoes#privacy-preference">
            <FileDown className="size-3.5" aria-hidden="true" />
            <span className="hidden sm:inline">{t("privacy.bar.exportData")}</span>
          </Link>
        </Button>
        <span className="hidden text-[10px] text-muted-foreground xl:inline" data-testid="privacy-shortcut-hint">
          {shortcut}
        </span>
      </div>
    </div>
  );
}
