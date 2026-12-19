"use client";

import * as React from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { ArrowRight, Loader2, LockKeyhole, Mail, ShieldCheck, Sparkles } from "lucide-react";
import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { ApiError, postJson } from "@/lib/client";
import { apiErrorMessage } from "@/lib/i18n";
import { useI18n } from "@/lib/i18n/provider";
import { formatCountdownClock, formatRetryAfterLocalized } from "@/lib/retry-after";
import { TurnstileWidget } from "@/components/auth/turnstile-widget";

type LoginResponse = {
  redirect?: string;
  message?: string;
};

type LoginAlertState = {
  message: string;
  code: string | null;
  kind: "unavailable" | "cooldown" | "default";
};

export function LoginForm({
  isDemo,
  reset,
  next,
  turnstileSiteKey = "",
}: {
  isDemo: boolean;
  reset: boolean;
  next: string;
  turnstileSiteKey?: string;
}) {
  const router = useRouter();
  const { t, locale } = useI18n();
  const [email, setEmail] = React.useState("");
  const [password, setPassword] = React.useState("");
  const [totp, setTotp] = React.useState("");
  const [recoveryCode, setRecoveryCode] = React.useState("");
  const [showTotp, setShowTotp] = React.useState(false);
  const [useRecovery, setUseRecovery] = React.useState(false);
  const [turnstileToken, setTurnstileToken] = React.useState("");
  const [loading, setLoading] = React.useState(false);
  const [alert, setAlert] = React.useState<LoginAlertState | null>(null);
  const [notice, setNotice] = React.useState<string | null>(null);
  // Contador regressivo apenas em memória (nunca persistido em localStorage/sessionStorage).
  const [cooldownUntil, setCooldownUntil] = React.useState<number | null>(null);
  const [cooldownSeconds, setCooldownSeconds] = React.useState(0);

  const handleTurnstileToken = React.useCallback((token: string) => {
    setTurnstileToken(token);
  }, []);

  React.useEffect(() => {
    if (cooldownUntil === null) return;
    const tick = () => {
      const remainingMs = cooldownUntil - Date.now();
      const remaining = Math.max(0, Math.ceil(remainingMs / 1000));
      setCooldownSeconds(remaining);
      if (remaining <= 0) setCooldownUntil(null);
    };
    tick();
    const timer = window.setInterval(tick, 250);
    return () => window.clearInterval(timer);
  }, [cooldownUntil]);

  const readRetryAfterSeconds = (data: {
    retryAfterSeconds?: unknown;
    retryAfter?: unknown;
    minutesRemaining?: unknown;
  }) => {
    const direct = Number(data.retryAfterSeconds ?? data.retryAfter);
    if (Number.isFinite(direct) && direct > 0) return Math.max(1, Math.ceil(direct));
    const minutes = Number(data.minutesRemaining);
    if (Number.isFinite(minutes) && minutes > 0) return Math.max(1, Math.ceil(minutes * 60));
    return 60;
  };

  const handleApiError = (err: ApiError) => {
    const data = err.data as {
      attemptsRemaining?: number;
      retryAfterSeconds?: number;
      retryAfter?: number;
      minutesRemaining?: number;
    };

    // 503: indisponibilidade temporária do serviço — nunca confundir com bloqueio.
    if (err.status === 503 || err.code === "SERVICE_UNAVAILABLE") {
      setAlert({
        kind: "unavailable",
        code: err.code ?? "SERVICE_UNAVAILABLE",
        message: t("auth.serviceUnavailable"),
      });
      return;
    }

    // 429: usa o tempo real (retryAfterSeconds) e inicia o contador regressivo.
    if (err.status === 429 || err.code === "ACCOUNT_LOCKED" || err.code === "RATE_LIMITED") {
      const retryAfterSeconds = readRetryAfterSeconds(data);
      const duration = formatRetryAfterLocalized(retryAfterSeconds, locale);
      let message: string;
      if (locale === "pt-BR" && err.message?.trim()) {
        // pt-BR: exibe exatamente a mensagem dinâmica retornada pela API.
        message = err.message.trim();
      } else if (err.code === "ACCOUNT_LOCKED") {
        message = t("auth.loginLockedDuration", { duration });
      } else if (err.code === "RATE_LIMITED") {
        message = t("auth.loginRateLimitedDuration", { duration });
      } else {
        message = err.message?.trim() || t("auth.loginRateLimitedDuration", { duration });
      }
      setAlert({ kind: "cooldown", code: err.code ?? null, message });
      setCooldownUntil(Date.now() + retryAfterSeconds * 1000);
      setCooldownSeconds(retryAfterSeconds);
      return;
    }

    if (err.code === "INVALID_CREDENTIALS" && typeof data.attemptsRemaining === "number") {
      setAlert({
        kind: "default",
        code: err.code,
        message: t("auth.loginAttemptsRemaining", { count: data.attemptsRemaining }),
      });
      return;
    }

    setAlert({
      kind: "default",
      code: err.code ?? null,
      message: apiErrorMessage(err.code, locale, err.message),
    });
  };

  const submit = async (event?: React.FormEvent) => {
    event?.preventDefault();
    if (loading || cooldownUntil !== null) return;
    // Limpa alertas antigos ao reenviar o formulário.
    setAlert(null);
    setNotice(null);
    setLoading(true);
    try {
      const data = await postJson<LoginResponse>("/api/auth/login", {
        email,
        password,
        ...(useRecovery && recoveryCode ? { recoveryCode } : totp ? { totp } : {}),
        ...(turnstileToken ? { turnstileToken } : {}),
      });
      const target = data.redirect ?? (next.startsWith("/") ? next : "/dashboard");
      setNotice(t("auth.loginSuccess"));
      router.replace(target);
      router.refresh();
    } catch (err) {
      if (err instanceof ApiError) {
        if (err.code === "TOTP_REQUIRED") {
          setShowTotp(true);
          setAlert({ kind: "default", code: err.code, message: t("auth.totpRequired") });
        } else {
          handleApiError(err);
        }
      } else {
        setAlert({ kind: "default", code: null, message: t("auth.connectionError") });
      }
    } finally {
      setLoading(false);
    }
  };

  const loginDemo = async () => {
    if (loading || cooldownUntil !== null) return;
    setEmail("demo@consultor.finance");
    setPassword("Demo@12345");
    setAlert(null);
    setNotice(null);
    setLoading(true);
    try {
      const data = await postJson<LoginResponse>("/api/auth/login", {
        email: "demo@consultor.finance",
        password: "Demo@12345",
        ...(turnstileToken ? { turnstileToken } : {}),
      });
      router.replace(data.redirect ?? "/dashboard");
      router.refresh();
    } catch (err) {
      if (err instanceof ApiError) {
        handleApiError(err);
      } else {
        setAlert({ kind: "default", code: null, message: t("auth.demoError") });
      }
    } finally {
      setLoading(false);
    }
  };

  const cooldownActive = cooldownSeconds > 0;

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight">{t("auth.login.title")}</h1>
        <p className="mt-1.5 text-sm text-muted-foreground">{t("auth.login.subtitle")}</p>
      </div>

      {reset ? (
        <Alert variant="success" title={t("auth.resetSuccessTitle")}>
          {t("auth.resetSuccessText")}
        </Alert>
      ) : null}
      {notice ? <Alert variant="success">{notice}</Alert> : null}
      {alert ? (
        alert.kind === "unavailable" ? (
          <Alert
            variant="info"
            title={t("auth.serviceUnavailableTitle")}
            data-testid="login-service-unavailable"
            data-error-kind="unavailable"
            data-error-code={alert.code ?? "SERVICE_UNAVAILABLE"}
          >
            {alert.message}
          </Alert>
        ) : (
          <Alert
            variant="destructive"
            title={t("auth.loginErrorTitle")}
            data-testid="login-error-alert"
            data-error-kind={alert.kind}
            data-error-code={alert.code ?? undefined}
          >
            <span data-testid="login-error-message">{alert.message}</span>
            {cooldownActive ? (
              <p className="mt-1 font-medium" data-testid="login-countdown">
                {t("auth.loginCountdown", { time: formatCountdownClock(cooldownSeconds) })}
              </p>
            ) : null}
          </Alert>
        )
      ) : null}

      <form onSubmit={submit} className="space-y-4">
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
        </div>

        <div className="space-y-2">
          <div className="flex items-center justify-between">
            <Label htmlFor="password">{t("auth.password")}</Label>
            <Link href="/recuperar-senha" className="text-xs font-medium text-primary hover:underline">
              {t("auth.forgotLink")}
            </Link>
          </div>
          <div className="relative">
            <LockKeyhole className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
            <Input
              id="password"
              type="password"
              autoComplete="current-password"
              placeholder="••••••••••"
              className="pl-9"
              value={password}
              onChange={(event) => setPassword(event.target.value)}
              required
            />
          </div>
        </div>

        {showTotp ? (
          useRecovery ? (
            <div className="space-y-2">
              <Label htmlFor="recoveryCode">{t("auth.recoveryLabel")}</Label>
              <Input
                id="recoveryCode"
                autoComplete="one-time-code"
                placeholder="XXXXX-XXXXX"
                value={recoveryCode}
                onChange={(event) => setRecoveryCode(event.target.value.toUpperCase())}
                autoFocus
              />
              <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-muted-foreground">
                <span>{t("auth.recoveryHint")}</span>
                <button
                  type="button"
                  onClick={() => setUseRecovery(false)}
                  className="underline-offset-4 hover:text-foreground hover:underline"
                >
                  {t("auth.useAuthenticator")}
                </button>
              </div>
            </div>
          ) : (
            <div className="space-y-2">
              <Label htmlFor="totp">{t("auth.totpLabel")}</Label>
              <Input
                id="totp"
                inputMode="numeric"
                pattern="\d{6}"
                maxLength={6}
                placeholder="000000"
                value={totp}
                onChange={(event) => setTotp(event.target.value.replace(/\D/g, "").slice(0, 6))}
                autoFocus
              />
              <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-muted-foreground">
                <span>{t("auth.totpHint")}</span>
                <button
                  type="button"
                  onClick={() => setUseRecovery(true)}
                  className="underline-offset-4 hover:text-foreground hover:underline"
                >
                  {t("auth.useRecovery")}
                </button>
              </div>
            </div>
          )
        ) : (
          <button
            type="button"
            onClick={() => setShowTotp(true)}
            className="text-xs text-muted-foreground underline-offset-4 hover:text-foreground hover:underline"
          >
            {t("auth.useTotp")}
          </button>
        )}

        <TurnstileWidget siteKey={turnstileSiteKey} onToken={handleTurnstileToken} />

        <Button
          type="submit"
          className="w-full"
          size="lg"
          disabled={loading || cooldownActive || cooldownUntil !== null}
        >
          {loading ? <Loader2 className="size-4 animate-spin" /> : <ArrowRight className="size-4" />}
          {loading ? t("auth.entering") : t("auth.enter")}
        </Button>
      </form>

      {isDemo ? (
        <>
          <div className="relative">
            <div className="absolute inset-0 flex items-center">
              <span className="w-full border-t" />
            </div>
            <div className="relative flex justify-center text-[10px] uppercase tracking-wider">
              <span className="bg-background px-2 text-muted-foreground">{t("auth.or")}</span>
            </div>
          </div>

          <Button
            type="button"
            variant="outline"
            className="w-full"
            onClick={loginDemo}
            disabled={loading || cooldownActive || cooldownUntil !== null}
          >
            <Sparkles className="size-4" /> {t("auth.demoButton")}
          </Button>

          <div className="rounded-xl border border-emerald-500/20 bg-emerald-500/5 p-3 text-[11px] leading-relaxed text-emerald-800 dark:text-emerald-200">
            <p className="font-medium">{t("auth.demoAccess")}</p>
            <p className="mt-0.5">
              <code>demo@consultor.finance</code> · <code>Demo@12345</code>
            </p>
          </div>
        </>
      ) : null}

      <p className="text-center text-sm text-muted-foreground">
        {t("auth.noAccount")}{" "}
        <Link href="/cadastro" className="font-medium text-primary hover:underline">
          {t("auth.createAccount")}
        </Link>
      </p>

      <Alert variant="info" className="text-[11px]">
        <span className="inline-flex items-center gap-1.5">
          <ShieldCheck className="size-3.5" /> {t("auth.sessionInfo")}
        </span>
      </Alert>
    </div>
  );
}
