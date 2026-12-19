"use client";

import * as React from "react";
import { EyeOff } from "lucide-react";
import { Button } from "@/components/ui/button";
import { usePrivacy } from "@/components/privacy/privacy-provider";
import { useI18n } from "@/lib/i18n/provider";

/**
 * Preferência local (sem dados sensíveis) de auto-proteção do Modo Discreto:
 * ativa a máscara em troca de aba, perda de foco ou inatividade > 3 minutos.
 */
export function PrivacyAutoBlurPreference() {
  const { t } = useI18n();
  const privacy = usePrivacy();
  return (
    <div
      id="privacy-preference"
      data-testid="privacy-preference"
      className="mt-4 flex flex-col gap-3 rounded-xl border bg-muted/30 p-3 sm:flex-row sm:items-center sm:justify-between"
    >
      <div className="min-w-0 space-y-0.5">
        <p className="flex items-center gap-1.5 text-xs font-semibold">
          <EyeOff className="size-3.5 text-primary" aria-hidden="true" />
          {t("privacy.settings.autoBlurTitle")}
        </p>
        <p className="text-[11px] leading-relaxed text-muted-foreground">
          {t("privacy.settings.autoBlurDescription")}
        </p>
      </div>
      <Button
        type="button"
        size="sm"
        variant={privacy.autoBlur ? "default" : "outline"}
        role="switch"
        aria-checked={privacy.autoBlur}
        aria-label={t("privacy.settings.autoBlurTitle")}
        onClick={() => privacy.setAutoBlur(!privacy.autoBlur)}
        data-testid="privacy-autoblur-toggle"
        className="shrink-0 text-[11px]"
      >
        {privacy.autoBlur
          ? t("privacy.settings.autoBlurOn")
          : t("privacy.settings.autoBlurOff")}
      </Button>
    </div>
  );
}
