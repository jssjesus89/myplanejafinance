"use client";

import * as React from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { ArrowLeft, KeyRound, Loader2, Mail, ShieldCheck, Smartphone } from "lucide-react";
import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { PasswordField } from "@/components/auth/password-field";
import { ApiError, postJson } from "@/lib/client";
import { apiErrorMessage } from "@/lib/i18n";
import { useI18n } from "@/lib/i18n/provider";
import { TurnstileWidget } from "@/components/auth/turnstile-widget";

type Method = "recovery_code" | "totp";

export function RecoveryForm({ turnstileSiteKey = "" }: { turnstileSiteKey?: string }) {
  const router = useRouter();
  const { t, locale } = useI18n();
  const [method, setMethod] = React.useState<Method>("recovery_code");
  const [email, setEmail] = React.useState("");
  const [code, setCode] = React.useState("");
  const [password, setPassword] = React.useState("");
  const [turnstileToken, setTurnstileToken] = React.useState("");
  const [loading, setLoading] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);
  const handleTurnstileToken = React.useCallback((token: string) => {
    setTurnstileToken(token);
  }, []);

  const switchMethod = (next: Method) => {
    setMethod(next);
    setCode("");
    setError(null);
  };

  const submit = async (event: React.FormEvent) => {
    event.preventDefault();
    setError(null);
    setLoading(true);
    try {
      const data = await postJson<{ redirect?: string }>("/api/auth/reset-password", {
        method,
        email,
        code: method === "recovery_code" ? code.toUpperCase() : code,
        password,
        ...(turnstileToken ? { turnstileToken } : {}),
      });
      router.replace(data.redirect ?? "/login?reset=1");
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
        <h1 className="text-2xl font-semibold tracking-tight">{t("auth.forgot.title")}</h1>
        <p className="mt-1.5 text-sm text-muted-foreground">{t("auth.forgot.subtitleForm")}</p>
      </div>

      <div role="tablist" aria-label={t("auth.forgot.methodLabel")} className="grid grid-cols-2 gap-2">
        <button
          type="button"
          role="tab"
          aria-selected={method === "recovery_code"}
          onClick={() => switchMethod("recovery_code")}
          className={
            "flex items-center justify-center gap-2 rounded-lg border px-3 py-2.5 text-xs font-medium transition " +
            (method === "recovery_code"
              ? "border-primary bg-primary/10 text-primary"
              : "bg-background text-muted-foreground hover:bg-accent")
          }
        >
          <KeyRound className="size-4" /> {t("auth.forgot.recoveryTab")}
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={method === "totp"}
          onClick={() => switchMethod("totp")}
          className={
            "flex items-center justify-center gap-2 rounded-lg border px-3 py-2.5 text-xs font-medium transition " +
            (method === "totp"
              ? "border-primary bg-primary/10 text-primary"
              : "bg-background text-muted-foreground hover:bg-accent")
          }
        >
          <Smartphone className="size-4" /> {t("auth.forgot.totpTab")}
        </button>
      </div>

      {method === "totp" ? (
        <Alert variant="info" title={t("auth.forgot.requires2fa")}>
          {t("auth.forgot.totpAlert")}
        </Alert>
      ) : (
        <Alert variant="info" title={t("auth.forgot.emergencyCodes")}>
          {t("auth.forgot.recoveryHelp")}
        </Alert>
      )}

      {error ? <Alert variant="destructive">{error}</Alert> : null}

      <form onSubmit={submit} className="space-y-4">
        <div className="space-y-2">
          <Label htmlFor="recover-email">{t("auth.forgot.emailLabel")}</Label>
          <div className="relative">
            <Mail className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
            <Input
              id="recover-email"
              type="email"
              autoComplete="email"
              className="pl-9"
              placeholder={t("auth.emailPlaceholder")}
              value={email}
              onChange={(event) => setEmail(event.target.value)}
              required
            />
          </div>
        </div>

        {method === "recovery_code" ? (
          <div className="space-y-2">
            <Label htmlFor="recover-code">{t("auth.recoveryLabel")}</Label>
            <Input
              id="recover-code"
              autoComplete="one-time-code"
              placeholder="XXXXX-XXXXX"
              className="text-center font-mono tracking-[0.2em]"
              value={code}
              onChange={(event) => setCode(event.target.value.toUpperCase())}
              minLength={8}
              maxLength={24}
              required
            />
          </div>
        ) : (
          <div className="space-y-2">
            <Label htmlFor="recover-totp">{t("auth.forgot.totpLabel")}</Label>
            <Input
              id="recover-totp"
              inputMode="numeric"
              pattern="\d{6}"
              maxLength={6}
              placeholder="000000"
              className="text-center text-lg tracking-[0.4em]"
              value={code}
              onChange={(event) => setCode(event.target.value.replace(/\D/g, "").slice(0, 6))}
              required
            />
          </div>
        )}

        <PasswordField
          id="recover-password"
          value={password}
          onChange={setPassword}
          label={t("auth.forgot.newPassword")}
        />

        <p className="text-[11px] leading-relaxed text-muted-foreground">
          {t("auth.forgot.passwordHint")}
        </p>

        <TurnstileWidget siteKey={turnstileSiteKey} onToken={handleTurnstileToken} />

        <Button type="submit" className="w-full" size="lg" disabled={loading}>
          {loading ? <Loader2 className="size-4 animate-spin" /> : <ShieldCheck className="size-4" />}
          {loading ? t("auth.forgot.submitting") : t("auth.forgot.submit")}
        </Button>
      </form>

      <Button asChild variant="ghost" className="w-full">
        <Link href="/login">
          <ArrowLeft className="size-4" /> {t("auth.forgot.back")}
        </Link>
      </Button>
    </div>
  );
}
