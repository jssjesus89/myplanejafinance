"use client";

import * as React from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { ArrowRight, CheckCircle2, Copy, Download, Loader2, Mail, ShieldAlert, User } from "lucide-react";
import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { PasswordField } from "@/components/auth/password-field";
import { ApiError, postJson } from "@/lib/client";
import { evaluatePassword } from "@/lib/password-strength";
import { apiErrorMessage } from "@/lib/i18n";
import { useI18n } from "@/lib/i18n/provider";
import { TurnstileWidget } from "@/components/auth/turnstile-widget";

type RegisterResponse = {
  email: string;
  redirect?: string;
  message?: string;
  recoveryCodes?: string[];
};

export function RegisterForm({ turnstileSiteKey = "" }: { turnstileSiteKey?: string }) {
  const router = useRouter();
  const { t, locale } = useI18n();
  const [firstName, setFirstName] = React.useState("");
  const [email, setEmail] = React.useState("");
  const [password, setPassword] = React.useState("");
  const [accepted, setAccepted] = React.useState(false);
  const [turnstileToken, setTurnstileToken] = React.useState("");
  const [loading, setLoading] = React.useState(false);
  const handleTurnstileToken = React.useCallback((token: string) => {
    setTurnstileToken(token);
  }, []);
  const [error, setError] = React.useState<string | null>(null);
  const [recoveryCodes, setRecoveryCodes] = React.useState<string[]>([]);
  const [confirmed, setConfirmed] = React.useState(false);
  const [copyNotice, setCopyNotice] = React.useState<string | null>(null);

  const strength = evaluatePassword(password);

  const submit = async (event: React.FormEvent) => {
    event.preventDefault();
    setError(null);

    if (!strength.ok) {
      setError(`${t("auth.register.passwordWeakPrefix")} ${t("errors.PASSWORD_WEAK")}`);
      return;
    }

    setLoading(true);
    try {
      const data = await postJson<RegisterResponse>("/api/auth/register", {
        firstName,
        email,
        password,
        acceptedTerms: accepted,
        ...(turnstileToken ? { turnstileToken } : {}),
      });

      if (data.recoveryCodes?.length) {
        setRecoveryCodes(data.recoveryCodes);
        return;
      }
      router.replace(data.redirect ?? "/dashboard");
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

  const copyAll = async () => {
    try {
      await navigator.clipboard.writeText(recoveryCodes.join("\n"));
      setCopyNotice(t("auth.register.copied"));
    } catch {
      setCopyNotice(t("auth.register.copyError"));
    }
  };

  const downloadAll = () => {
    const blob = new Blob(
      [
        `${t("auth.register.downloadFileHeader")}\n`,
        `${t("auth.register.downloadFileNote")}\n\n`,
        recoveryCodes.join("\n"),
        "\n",
      ],
      { type: "text/plain;charset=utf-8" },
    );
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement("a");
    anchor.href = url;
    anchor.download = "codigos-recuperacao-consultor-financeiro.txt";
    anchor.click();
    URL.revokeObjectURL(url);
  };

  const continueToDashboard = () => {
    if (!confirmed) return;
    router.replace("/dashboard");
    router.refresh();
  };

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight">{t("auth.register.title")}</h1>
        <p className="mt-1.5 text-sm text-muted-foreground">{t("auth.register.subtitleForm")}</p>
      </div>

      {error ? (
        <Alert variant="destructive" title={t("auth.register.review")}>
          {error}
        </Alert>
      ) : null}

      <form onSubmit={submit} className="space-y-4">
        <div className="space-y-2">
          <Label htmlFor="firstName">{t("auth.register.firstName")}</Label>
          <div className="relative">
            <User className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
            <Input
              id="firstName"
              name="firstName"
              autoComplete="given-name"
              placeholder={t("auth.register.firstNamePlaceholder")}
              className="pl-9"
              value={firstName}
              onChange={(event) => setFirstName(event.target.value)}
              minLength={2}
              maxLength={40}
              required
            />
          </div>
        </div>

        <div className="space-y-2">
          <Label htmlFor="email">{t("auth.email")}</Label>
          <div className="relative">
            <Mail className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
            <Input
              id="email"
              type="email"
              autoComplete="email"
              placeholder={t("auth.emailPlaceholder")}
              className="pl-9"
              value={email}
              onChange={(event) => setEmail(event.target.value)}
              required
            />
          </div>
          <p className="text-[11px] text-muted-foreground">{t("auth.register.emailHintForm")}</p>
        </div>

        <PasswordField id="password" value={password} onChange={setPassword} label={t("auth.register.passwordLabel")} />

        <label className="flex items-start gap-2.5 text-xs text-muted-foreground">
          <input
            type="checkbox"
            checked={accepted}
            onChange={(event) => setAccepted(event.target.checked)}
            className="mt-0.5 size-4 rounded border-input accent-emerald-600"
            required
          />
          <span>
            {t("auth.register.acceptTerms")}{" "}
            <Link
              href="/termos"
              target="_blank"
              className="font-medium text-primary hover:underline"
              onClick={(event) => event.stopPropagation()}
            >
              {t("auth.register.termsLink")}
            </Link>{" "}
            {t("auth.register.and")}{" "}
            <Link
              href="/privacidade"
              target="_blank"
              className="font-medium text-primary hover:underline"
              onClick={(event) => event.stopPropagation()}
            >
              {t("auth.register.privacyLink")}
            </Link>{" "}
            {t("auth.register.lgpdNote")}
          </span>
        </label>

        <TurnstileWidget siteKey={turnstileSiteKey} onToken={handleTurnstileToken} />

        <Button type="submit" size="lg" className="w-full" disabled={loading || !accepted}>
          {loading ? <Loader2 className="size-4 animate-spin" /> : <ArrowRight className="size-4" />}
          {loading ? t("auth.register.submitting") : t("auth.register.submit")}
        </Button>
      </form>

      <p className="text-center text-sm text-muted-foreground">
        {t("auth.register.hasAccount")}{" "}
        <Link href="/login" className="font-medium text-primary hover:underline">
          {t("auth.register.login")}
        </Link>
      </p>

      <p className="text-center text-[11px] leading-relaxed text-muted-foreground">
        {t("auth.register.securityNote")}
      </p>

      {recoveryCodes.length > 0 ? (
        <div
          className="fixed inset-0 z-50 flex items-start justify-center overflow-y-auto bg-slate-950/70 p-4 backdrop-blur-sm sm:items-center"
          role="dialog"
          aria-modal="true"
          aria-labelledby="recovery-title"
          data-testid="recovery-codes-step"
        >
          <div className="w-full max-w-lg rounded-2xl border bg-background p-6 shadow-2xl">
            <div className="flex items-start gap-3">
              <span className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-amber-500/10 text-amber-600 dark:text-amber-300">
                <ShieldAlert className="size-5" />
              </span>
              <div>
                <h2 id="recovery-title" className="text-lg font-semibold tracking-tight">
                  {t("auth.register.recoveryTitle")}
                </h2>
                <p className="mt-1 text-xs leading-relaxed text-muted-foreground">
                  {t("auth.register.recoveryModalDesc")}
                </p>
              </div>
            </div>

            <div className="mt-4 grid grid-cols-2 gap-2 font-mono text-xs">
              {recoveryCodes.map((code) => (
                <code
                  key={code}
                  data-testid="recovery-code"
                  className="rounded-md border bg-muted/40 px-2 py-1.5 text-center tracking-wider"
                >
                  {code}
                </code>
              ))}
            </div>

            <div className="mt-4 flex flex-wrap gap-2">
              <Button type="button" variant="outline" size="sm" onClick={copyAll}>
                <Copy className="size-3.5" /> {t("auth.register.copyAll")}
              </Button>
              <Button type="button" variant="outline" size="sm" onClick={downloadAll}>
                <Download className="size-3.5" /> {t("auth.register.download")}
              </Button>
            </div>
            {copyNotice ? (
              <p className="mt-2 text-[11px] text-muted-foreground" role="status">
                {copyNotice}
              </p>
            ) : null}

            <label className="mt-5 flex items-start gap-2.5 rounded-xl border border-amber-500/30 bg-amber-500/5 p-3 text-xs leading-relaxed">
              <input
                type="checkbox"
                checked={confirmed}
                onChange={(event) => setConfirmed(event.target.checked)}
                className="mt-0.5 size-4 rounded border-input accent-emerald-600"
              />
              <span>{t("auth.register.recoveryConfirm")}</span>
            </label>

            <Button
              type="button"
              className="mt-4 w-full"
              size="lg"
              onClick={continueToDashboard}
              disabled={!confirmed}
            >
              <CheckCircle2 className="size-4" /> {t("auth.register.continue")}
            </Button>
          </div>
        </div>
      ) : null}
    </div>
  );
}
