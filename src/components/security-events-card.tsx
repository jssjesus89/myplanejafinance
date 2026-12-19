"use client";

import * as React from "react";
import { CheckCircle2, Loader2, RefreshCw, ShieldAlert, ShieldCheck } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { getJson } from "@/lib/client";
import { useI18n } from "@/lib/i18n/provider";
import type { MessageKey } from "@/lib/i18n";
import { cn } from "@/lib/utils";

type SecurityEvent = {
  action: string;
  createdAt: string;
  success: boolean;
  status: "success" | "failure";
  fromDifferentIp: boolean;
};

export function SecurityEventsCard() {
  const { t, formatDate } = useI18n();
  const [events, setEvents] = React.useState<SecurityEvent[]>([]);
  const [loading, setLoading] = React.useState(true);
  const [error, setError] = React.useState<string | null>(null);

  const load = React.useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const data = await getJson<{ events?: SecurityEvent[] }>("/api/account/security-events");
      setEvents(Array.isArray(data.events) ? data.events : []);
    } catch {
      setError(t("settings.securityEvents.loadError"));
    } finally {
      setLoading(false);
    }
  }, [t]);

  React.useEffect(() => {
    void load();
  }, [load]);

  const actionLabel = (action: string) => {
    const key = `settings.securityEvents.action.${action}` as MessageKey;
    return t(key);
  };

  return (
    <Card data-testid="security-events-card" id="security-events">
      <CardHeader className="flex-row items-start justify-between space-y-0">
        <div>
          <CardTitle className="flex items-center gap-2 text-base">
            <ShieldCheck className="size-4 text-primary" />{" "}
            {t("settings.securityEvents.title")}
          </CardTitle>
          <CardDescription>{t("settings.securityEvents.description")}</CardDescription>
        </div>
        <Button
          type="button"
          variant="outline"
          size="sm"
          onClick={() => void load()}
          disabled={loading}
          data-testid="security-events-refresh"
        >
          {loading ? (
            <Loader2 className="size-3.5 animate-spin" />
          ) : (
            <RefreshCw className="size-3.5" />
          )}
          {t("settings.securityEvents.refresh")}
        </Button>
      </CardHeader>
      <CardContent>
        {error ? (
          <p className="text-xs text-red-600 dark:text-red-400" role="alert">
            {error}
          </p>
        ) : loading && events.length === 0 ? (
          <p className="flex items-center gap-2 text-xs text-muted-foreground">
            <Loader2 className="size-3.5 animate-spin" /> {t("common.loading")}
          </p>
        ) : events.length === 0 ? (
          <p className="text-xs text-muted-foreground" data-testid="security-events-empty">
            {t("settings.securityEvents.empty")}
          </p>
        ) : (
          <ul className="space-y-2" data-testid="security-events-list">
            {events.map((event, index) => (
              <li
                key={`${event.action}-${event.createdAt}-${index}`}
                data-testid="security-event-row"
                data-action={event.action}
                data-status={event.status}
                className="flex flex-wrap items-center justify-between gap-2 rounded-xl border bg-muted/20 px-3 py-2 text-xs"
              >
                <span className="inline-flex items-center gap-2">
                  {event.success ? (
                    <CheckCircle2 className="size-3.5 text-emerald-600 dark:text-emerald-400" />
                  ) : (
                    <ShieldAlert className="size-3.5 text-red-600 dark:text-red-400" />
                  )}
                  <span
                    className={cn(
                      "font-medium",
                      !event.success && "text-red-700 dark:text-red-300",
                    )}
                  >
                    {actionLabel(event.action)}
                  </span>
                </span>
                <span className="flex flex-wrap items-center gap-1.5 text-[10px] text-muted-foreground">
                  {event.fromDifferentIp ? (
                    <Badge
                      variant="warning"
                      className="text-[9px]"
                      data-testid="security-event-other-device"
                    >
                      {t("settings.securityEvents.otherDevice")}
                    </Badge>
                  ) : null}
                  <Badge
                    variant={event.success ? "success" : "destructive"}
                    className="text-[9px]"
                  >
                    {event.success
                      ? t("settings.securityEvents.success")
                      : t("settings.securityEvents.failure")}
                  </Badge>
                  <time dateTime={event.createdAt}>
                    {formatDate(event.createdAt, {
                      day: "2-digit",
                      month: "short",
                      hour: "2-digit",
                      minute: "2-digit",
                    })}
                  </time>
                </span>
              </li>
            ))}
          </ul>
        )}
      </CardContent>
    </Card>
  );
}
