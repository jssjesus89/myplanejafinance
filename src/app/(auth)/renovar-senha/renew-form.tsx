"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import { CalendarClock, History, Loader2, ShieldCheck } from "lucide-react";
import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { PasswordField } from "@/components/auth/password-field";
import { ApiError, postJson } from "@/lib/client";
import { evaluatePassword } from "@/lib/password-strength";
import { apiErrorMessage } from "@/lib/i18n";
import { useI18n } from "@/lib/i18n/provider";

export function RenewPasswordForm({
  firstName,
  email,
  passwordAgeDays,
  expired,
}: {
  firstName: string;
  email: string;
  passwordAgeDays: number;
  expired: boolean;
}) {
  const router = useRouter();
  const { t, locale } = useI18n();
  const [currentPassword, setCurrentPassword] = React.useState("");
  const [newPassword, setNewPassword] = React.useState("");
  const [loading, setLoading] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);

  const submit = async (event: React.FormEvent) => {
    event.preventDefault();
    setError(null);

    const strength = evaluatePassword(newPassword);
    if (!strength.ok) {
      setError(`${t("auth.renew.weakPrefix")} ${t("errors.PASSWORD_WEAK")}`);
      return;
    }

    setLoading(true);
    try {
      await postJson("/api/auth/change-password", { currentPassword, newPassword });
      router.replace("/dashboard");
      router.refresh();
    } catch (err) {
      setError(
        err instanceof ApiError
          ? apiErrorMessage(err.code, locale, err.message)
          : t("errors.GENERIC"),
      );
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="space-y-6">
      <div>
        <span className="mb-3 inline-flex items-center gap-1.5 rounded-full bg-amber-500/10 px-3 py-1 text-[11px] font-medium text-amber-700 dark:text-amber-300">
          <CalendarClock className="size-3.5" /> {t("auth.renew.badge")}
        </span>
        <h1 className="text-2xl font-semibold tracking-tight">
          {t("auth.renew.titleName", { name: firstName })}
        </h1>
        <p className="mt-1.5 text-sm text-muted-foreground">
          {expired ? t("auth.renew.expiredTextForm") : t("auth.renew.optionalText")}
        </p>
      </div>

      {expired ? (
        <Alert variant="warning" title={t("auth.renew.blockedTitle")}>
          {t("auth.renew.blockedText")}
        </Alert>
      ) : (
        <Alert variant="info" title={t("auth.renew.ageTitle", { days: passwordAgeDays })}>
          {t("auth.renew.renewalRequired")}
        </Alert>
      )}

      {error ? <Alert variant="destructive">{error}</Alert> : null}

      <form onSubmit={submit} className="space-y-4">
        <div className="space-y-2">
          <Label htmlFor="current-password">{t("auth.renew.currentPassword")}</Label>
          <Input
            id="current-password"
            type="password"
            autoComplete="current-password"
            value={currentPassword}
            onChange={(event) => setCurrentPassword(event.target.value)}
            required
          />
          <p className="text-[11px] text-muted-foreground">{t("auth.renew.account", { email })}</p>
        </div>

        <PasswordField
          id="new-password"
          label={t("auth.renew.newPassword")}
          value={newPassword}
          onChange={setNewPassword}
          autoComplete="new-password"
        />

        <div className="rounded-xl border bg-muted/40 p-3 text-[11px] text-muted-foreground">
          <p className="flex items-center gap-1.5 font-medium text-foreground">
            <History className="size-3.5" /> {t("auth.renew.historyTitle")}
          </p>
          <p className="mt-1">{t("auth.renew.historyText")}</p>
        </div>

        <Button type="submit" size="lg" className="w-full" disabled={loading}>
          {loading ? <Loader2 className="size-4 animate-spin" /> : <ShieldCheck className="size-4" />}
          {loading ? t("auth.renew.submitting") : t("auth.renew.submitFull")}
        </Button>
      </form>
    </div>
  );
}
