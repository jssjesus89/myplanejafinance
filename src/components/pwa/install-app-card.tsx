"use client";

import * as React from "react";
import { CheckCircle2, Download, MoreVertical, Share, Smartphone, SquarePlus } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { useI18n } from "@/lib/i18n/provider";

type BeforeInstallPromptEvent = Event & {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: "accepted" | "dismissed" }>;
};

/**
 * Experiência discreta de instalação do PWA (sem popups bloqueando a tela):
 * - Já instalado (standalone): mostra status discreto.
 * - Android/Chrome/Edge: captura `beforeinstallprompt` e exibe botão "Instalar app".
 * - iOS Safari: passo a passo visual "Compartilhar → Adicionar à Tela de Início".
 */
export function InstallAppCard() {
  const { t } = useI18n();
  const [hydrated, setHydrated] = React.useState(false);
  const [installed, setInstalled] = React.useState(false);
  const [isIos, setIsIos] = React.useState(false);
  const [deferredPrompt, setDeferredPrompt] = React.useState<BeforeInstallPromptEvent | null>(null);
  const [installing, setInstalling] = React.useState(false);

  React.useEffect(() => {
    const media = window.matchMedia("(display-mode: standalone)");
    const checkStandalone = () =>
      media.matches ||
      Boolean((navigator as Navigator & { standalone?: boolean }).standalone === true);
    setInstalled(checkStandalone());
    setIsIos(
      /iphone|ipad|ipod/i.test(navigator.userAgent) ||
        (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1),
    );
    setHydrated(true);

    const onMediaChange = () => setInstalled(checkStandalone());
    media.addEventListener?.("change", onMediaChange);

    const onBeforeInstallPrompt = (event: Event) => {
      event.preventDefault();
      setDeferredPrompt(event as BeforeInstallPromptEvent);
    };
    const onAppInstalled = () => {
      setInstalled(true);
      setDeferredPrompt(null);
    };
    window.addEventListener("beforeinstallprompt", onBeforeInstallPrompt);
    window.addEventListener("appinstalled", onAppInstalled);
    return () => {
      media.removeEventListener?.("change", onMediaChange);
      window.removeEventListener("beforeinstallprompt", onBeforeInstallPrompt);
      window.removeEventListener("appinstalled", onAppInstalled);
    };
  }, []);

  const handleInstall = async () => {
    if (!deferredPrompt || installing) return;
    setInstalling(true);
    try {
      await deferredPrompt.prompt();
      await deferredPrompt.userChoice.catch(() => ({ outcome: "dismissed" as const }));
      setDeferredPrompt(null);
    } catch {
      /* prompt indisponível/cancelado */
    } finally {
      setInstalling(false);
    }
  };

  return (
    <Card data-testid="install-app-card">
      <CardHeader className="pb-2">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <CardTitle className="flex items-center gap-2 text-base">
            <Smartphone className="size-4 text-primary" aria-hidden="true" />
            {t("settings.pwa.title")}
          </CardTitle>
          {hydrated && installed ? (
            <Badge variant="success" className="gap-1" data-testid="install-app-installed">
              <CheckCircle2 className="size-3" aria-hidden="true" />
              {t("settings.pwa.installed")}
            </Badge>
          ) : null}
        </div>
        <CardDescription>{t("settings.pwa.description")}</CardDescription>
      </CardHeader>
      <CardContent className="space-y-3">
        {installed ? (
          <p className="text-xs text-muted-foreground" data-testid="install-app-installed-hint">
            {t("settings.pwa.installedHint")}
          </p>
        ) : deferredPrompt ? (
          <div className="flex flex-wrap items-center gap-2">
            <Button
              type="button"
              size="sm"
              onClick={() => void handleInstall()}
              disabled={installing}
              data-testid="install-app-button"
            >
              <Download className="size-3.5" aria-hidden="true" />
              {installing ? t("settings.pwa.installing") : t("settings.pwa.installButton")}
            </Button>
            <span className="text-[11px] text-muted-foreground">{t("settings.pwa.androidHint")}</span>
          </div>
        ) : isIos ? (
          <div className="rounded-xl border bg-muted/30 p-3" data-testid="install-app-ios-steps">
            <p className="text-xs font-semibold">{t("settings.pwa.iosTitle")}</p>
            <ol className="mt-2 space-y-1.5 text-[11px] text-muted-foreground">
              <li className="flex items-start gap-2">
                <Share className="mt-0.5 size-3.5 shrink-0 text-primary" aria-hidden="true" />
                <span>{t("settings.pwa.iosStep1")}</span>
              </li>
              <li className="flex items-start gap-2">
                <SquarePlus className="mt-0.5 size-3.5 shrink-0 text-primary" aria-hidden="true" />
                <span>{t("settings.pwa.iosStep2")}</span>
              </li>
              <li className="flex items-start gap-2">
                <CheckCircle2 className="mt-0.5 size-3.5 shrink-0 text-primary" aria-hidden="true" />
                <span>{t("settings.pwa.iosStep3")}</span>
              </li>
            </ol>
          </div>
        ) : (
          <div className="flex items-start gap-2 rounded-xl border bg-muted/30 p-3 text-[11px] text-muted-foreground" data-testid="install-app-hint">
            <MoreVertical className="mt-0.5 size-3.5 shrink-0 text-primary" aria-hidden="true" />
            <span>{t("settings.pwa.androidHint")}</span>
          </div>
        )}
        <p className="text-[10px] leading-relaxed text-muted-foreground">
          {t("settings.pwa.privacyNote")}
        </p>
      </CardContent>
    </Card>
  );
}
