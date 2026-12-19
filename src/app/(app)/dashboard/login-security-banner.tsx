"use client";

import * as React from "react";
import Link from "next/link";
import { ShieldAlert, X } from "lucide-react";
import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { useI18n } from "@/lib/i18n/provider";

/**
 * Banner dispensável exibido quando houve tentativas de login inválidas entre
 * o login bem-sucedido anterior e a sessão atual.
 */
export function LoginSecurityBanner({ show }: { show: boolean }) {
  const { t } = useI18n();
  const [dismissed, setDismissed] = React.useState(false);
  if (!show || dismissed) return null;
  return (
    <Alert
      variant="warning"
      title={t("dashboard.securityAlert.title")}
      data-testid="dashboard-login-alert"
      className="items-start"
    >
      <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
        <p className="text-xs leading-relaxed">{t("dashboard.securityAlert.text")}</p>
        <div className="flex shrink-0 items-center gap-2">
          <Button asChild size="sm" variant="outline" className="h-7 text-[11px]">
            <Link href="/configuracoes#security-events" data-testid="dashboard-login-alert-link">
              <ShieldAlert className="size-3.5" /> {t("dashboard.securityAlert.action")}
            </Link>
          </Button>
          <button
            type="button"
            onClick={() => setDismissed(true)}
            aria-label={t("dashboard.securityAlert.dismiss")}
            data-testid="dashboard-login-alert-dismiss"
            className="rounded p-1 text-muted-foreground transition hover:bg-accent"
          >
            <X className="size-3.5" />
          </button>
        </div>
      </div>
    </Alert>
  );
}
