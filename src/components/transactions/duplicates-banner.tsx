"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import { AlertTriangle, ScanSearch } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { ApiError, postJson } from "@/lib/client";
import { useI18n } from "@/lib/i18n/provider";
import {
  DuplicateReviewDrawer,
  type DuplicateScanResponse,
} from "./duplicate-review-drawer";

export function DuplicatesBanner({
  variant = "dashboard",
  initialMonth,
  initialAccountId,
}: {
  variant?: "dashboard" | "transactions" | "settings";
  initialMonth?: string;
  initialAccountId?: string;
}) {
  const router = useRouter();
  const { t } = useI18n();
  const [open, setOpen] = React.useState(false);
  const [totalGroups, setTotalGroups] = React.useState<number | null>(null);
  const [tick, setTick] = React.useState(0);

  React.useEffect(() => {
    let cancelled = false;
    void postJson<DuplicateScanResponse>("/api/transactions/duplicates/scan", {
      includeDismissed: false,
      ...(initialMonth ? { month: initialMonth } : {}),
      ...(initialAccountId ? { accountId: initialAccountId } : {}),
    })
      .then((response) => {
        if (!cancelled) setTotalGroups(response.summary.totalGroups);
      })
      .catch((err) => {
        if (cancelled) return;
        if (err instanceof ApiError) return;
        setTotalGroups(null);
      });
    return () => {
      cancelled = true;
    };
  }, [tick, initialMonth, initialAccountId]);

  const count = totalGroups ?? 0;
  const showBanner = count > 0;

  const banner = showBanner ? (
    <div
      className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-amber-500/35 bg-amber-500/8 px-3 py-2 text-xs text-amber-900 dark:text-amber-100"
      role="status"
      data-testid="duplicates-banner"
    >
      <span className="flex items-center gap-2 font-medium">
        <AlertTriangle className="size-4 shrink-0 text-amber-600 dark:text-amber-400" aria-hidden="true" />
        {t("duplicates.bannerText", { count })}
      </span>
      <Button
        type="button"
        size="sm"
        variant="outline"
        onClick={() => setOpen(true)}
        data-testid="duplicates-banner-open"
        className="h-7 border-amber-500/40 text-[11px]"
      >
        {t("duplicates.bannerAction")}
      </Button>
    </div>
  ) : null;

  const drawer = (
    <DuplicateReviewDrawer
      open={open}
      onOpenChange={(next) => {
        setOpen(next);
        if (!next) {
          setTick((value) => value + 1);
          router.refresh();
        }
      }}
      initialMonth={initialMonth}
      initialAccountId={initialAccountId}
      onResolved={() => {
        router.refresh();
        setTick((value) => value + 1);
      }}
    />
  );

  if (variant === "settings") {
    return (
      <>
        <Card data-testid="settings-duplicates-card">
          <CardHeader className="pb-3">
            <CardTitle className="flex items-center gap-2 text-base">
              <ScanSearch className="size-4 text-primary" aria-hidden="true" />
              {t("settings.duplicates.title")}
            </CardTitle>
            <CardDescription>{t("settings.duplicates.description")}</CardDescription>
          </CardHeader>
          <CardContent className="space-y-3">
            {banner}
            <Button
              type="button"
              size="sm"
              variant="outline"
              onClick={() => setOpen(true)}
              data-testid="duplicates-scan-open"
            >
              <ScanSearch className="size-3.5" aria-hidden="true" />
              {t("duplicates.scanButton")}
            </Button>
          </CardContent>
        </Card>
        {drawer}
      </>
    );
  }

  if (variant === "transactions") {
    return (
      <>
        <div className="flex flex-col gap-2" data-testid="transactions-duplicates-bar">
          {banner}
          <div className="flex justify-end">
            <Button
              type="button"
              size="sm"
              variant="outline"
              onClick={() => setOpen(true)}
              data-testid="duplicates-scan-open"
              className="h-8 gap-1.5 text-[11px]"
            >
              <ScanSearch className="size-3.5" aria-hidden="true" />
              {t("duplicates.scanButton")}
            </Button>
          </div>
        </div>
        {drawer}
      </>
    );
  }

  if (!showBanner) {
    return drawer;
  }
  return (
    <>
      {banner}
      {drawer}
    </>
  );
}
