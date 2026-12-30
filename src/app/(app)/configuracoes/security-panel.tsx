"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import {
  CalendarClock,
  Languages,
  CheckCircle2,
  Copy,
  Download,
  Fingerprint,
  KeyRound,
  Loader2,
  LockKeyhole,
  LogOut,
  MailCheck,
  ShieldCheck,
  ShieldOff,
  Smartphone,
  Trash2,
} from "lucide-react";
import { Alert } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Progress } from "@/components/ui/progress";
import { PasswordField } from "@/components/auth/password-field";
import { LanguageSwitcher } from "@/components/language-switcher";
import { SecurityEventsCard } from "@/components/security-events-card";
import { InstallAppCard } from "@/components/pwa/install-app-card";
import { PrivacyAutoBlurPreference } from "@/components/privacy/privacy-preferences-card";
import { clearSwrCache } from "@/lib/swr-cache";
import { clearPwaCaches } from "@/lib/pwa-cache";
import { ApiError, deleteJson, postJson } from "@/lib/client";
import { apiErrorMessage } from "@/lib/i18n";
import { useI18n } from "@/lib/i18n/provider";
import { evaluatePassword } from "@/lib/password-strength";
import { cn, formatDate } from "@/lib/utils";

type SettingsUser = {
  firstName: string;
  email: string;
  twoFactorEnabled: boolean;
  passwordUpdatedAt: string;
  createdAt: string;
};

type TwoFactorStart = {
  ok: boolean;
  secret: string;
  uri: string;
  message: string;
};

type TwoFactorEnabled = {
  ok: boolean;
  message: string;
  twoFactorEnabled?: boolean;
  recoveryCodesRemaining: number;
};

export function SecurityPanel({
  user,
  passwordAgeDays,
  passwordExpiresInDays,
  sessionMaxAgeHours,
  isDemo,
  recoveryCodesRemaining,
}: {
  user: SettingsUser;
  passwordAgeDays: number;
  passwordExpiresInDays: number;
  sessionMaxAgeHours: number;
  isDemo: boolean;
  recoveryCodesRemaining: number;
}) {
  const router = useRouter();
  const { t, locale } = useI18n();
  const deleteWord = t("confirmWord.delete");
  const resetWord = t("confirmWord.reset");

  const [currentPassword, setCurrentPassword] = React.useState("");
  const [newPassword, setNewPassword] = React.useState("");
  const [confirmPassword, setConfirmPassword] = React.useState("");
  const [changing, setChanging] = React.useState(false);
  const [passwordError, setPasswordError] = React.useState<string | null>(null);
  const [passwordNotice, setPasswordNotice] = React.useState<string | null>(null);

  const [twoFactorEnabled, setTwoFactorEnabled] = React.useState(user.twoFactorEnabled);
  const [setup, setSetup] = React.useState<TwoFactorStart | null>(null);
  const [totpCode, setTotpCode] = React.useState("");
  const [twoFactorPassword, setTwoFactorPassword] = React.useState("");
  const [disablePassword, setDisablePassword] = React.useState("");
  const [twoFactorBusy, setTwoFactorBusy] = React.useState<"start" | "enable" | "disable" | null>(null);
  const [twoFactorError, setTwoFactorError] = React.useState<string | null>(null);
  const [twoFactorNotice, setTwoFactorNotice] = React.useState<string | null>(null);
  const [copied, setCopied] = React.useState(false);
  const [recoveryRemaining, setRecoveryRemaining] = React.useState(recoveryCodesRemaining);
  const [generatedCodes, setGeneratedCodes] = React.useState<string[]>([]);
  const [recoveryPassword, setRecoveryPassword] = React.useState("");
  const [recoveryBusy, setRecoveryBusy] = React.useState(false);
  const [recoveryError, setRecoveryError] = React.useState<string | null>(null);
  const [recoveryNotice, setRecoveryNotice] = React.useState<string | null>(null);

  const [exporting, setExporting] = React.useState(false);
  const [exportPassword, setExportPassword] = React.useState("");
  const [privacyError, setPrivacyError] = React.useState<string | null>(null);
  const [privacyNotice, setPrivacyNotice] = React.useState<string | null>(null);
  const [deletePassword, setDeletePassword] = React.useState("");
  const [deleteConfirmation, setDeleteConfirmation] = React.useState("");
  const [deleting, setDeleting] = React.useState(false);
  const [resetPassword, setResetPassword] = React.useState("");
  const [resetConfirmation, setResetConfirmation] = React.useState("");
  const [resetting, setResetting] = React.useState(false);
  const [resetError, setResetError] = React.useState<string | null>(null);
  const [resetNotice, setResetNotice] = React.useState<string | null>(null);
  const [loggingOutAll, setLoggingOutAll] = React.useState(false);

  const strength = evaluatePassword(newPassword);
  const passwordUsage = Math.min(100, (passwordAgeDays / 15) * 100);
  const expiringSoon = passwordExpiresInDays <= 3;

  const changePassword = async (event: React.FormEvent) => {
    event.preventDefault();
    setPasswordError(null);
    setPasswordNotice(null);

    if (newPassword !== confirmPassword) {
      setPasswordError(t("settings.passwordMismatch"));
      return;
    }
    if (!strength.ok) {
      const details = [
        !strength.checks.length ? t("auth.password.tooShort") : "",
        !strength.checks.upper || !strength.checks.lower ? t("auth.password.needUpper") : "",
        !strength.checks.number ? t("auth.password.needNumber") : "",
        !strength.checks.symbol ? t("auth.password.needSymbol") : "",
      ].filter(Boolean);
      setPasswordError(
        [t("errors.WEAK_PASSWORD"), ...details].join(" "),
      );
      return;
    }

    setChanging(true);
    try {
      await postJson<{ message: string }>("/api/auth/change-password", {
        currentPassword,
        newPassword,
      });
      setPasswordNotice(t("settings.passwordChanged"));
      setCurrentPassword("");
      setNewPassword("");
      setConfirmPassword("");
      router.refresh();
    } catch (err) {
      setPasswordError(err instanceof ApiError ? apiErrorMessage(err.code, locale, err.message) : t("settings.passwordChangeError"));
    } finally {
      setChanging(false);
    }
  };

  const startTwoFactor = async (event: React.FormEvent) => {
    event.preventDefault();
    setTwoFactorBusy("start");
    setTwoFactorError(null);
    setTwoFactorNotice(null);
    try {
      const data = await postJson<TwoFactorStart>("/api/auth/2fa", {
        action: "start",
        password: twoFactorPassword,
      });
      setSetup(data);
      setTotpCode("");
    } catch (err) {
      setTwoFactorError(err instanceof ApiError ? apiErrorMessage(err.code, locale, err.message) : t("settings.twoFactorStartError"));
    } finally {
      setTwoFactorBusy(null);
    }
  };

  const enableTwoFactor = async (event: React.FormEvent) => {
    event.preventDefault();
    setTwoFactorBusy("enable");
    setTwoFactorError(null);
    try {
      const data = await postJson<TwoFactorEnabled>("/api/auth/2fa", {
        action: "enable",
        code: totpCode.replace(/\s/g, ""),
        password: twoFactorPassword,
      });
      setTwoFactorEnabled(true);
      setSetup(null);
      setTotpCode("");
      setTwoFactorPassword("");
      setRecoveryRemaining(data.recoveryCodesRemaining ?? recoveryRemaining);
      setTwoFactorNotice(t("settings.twoFactorEnabledNotice"));
      router.refresh();
    } catch (err) {
      setTwoFactorError(err instanceof ApiError ? apiErrorMessage(err.code, locale, err.message) : t("settings.invalidCode"));
    } finally {
      setTwoFactorBusy(null);
    }
  };

  const disableTwoFactor = async (event: React.FormEvent) => {
    event.preventDefault();
    setTwoFactorBusy("disable");
    setTwoFactorError(null);
    try {
      const data = await postJson<{ message: string; recoveryCodesRemaining?: number }>("/api/auth/2fa", {
        action: "disable",
        password: disablePassword,
      });
      setTwoFactorEnabled(false);
      setDisablePassword("");
      setRecoveryRemaining(data.recoveryCodesRemaining ?? recoveryRemaining);
      setTwoFactorNotice(t("settings.twoFactorDisabledNotice"));
      router.refresh();
    } catch (err) {
      setTwoFactorError(err instanceof ApiError ? apiErrorMessage(err.code, locale, err.message) : t("settings.twoFactorDisableError"));
    } finally {
      setTwoFactorBusy(null);
    }
  };

  const copySecret = async () => {
    if (!setup) return;
    try {
      await navigator.clipboard.writeText(setup.secret);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2000);
    } catch {
      setTwoFactorError(t("settings.copyAutoError"));
    }
  };

  const copyRecoveryCodes = async () => {
    if (generatedCodes.length === 0) return;
    try {
      await navigator.clipboard.writeText(generatedCodes.join("\n"));
      setRecoveryNotice(t("settings.recoveryCopied"));
    } catch {
      setRecoveryError(t("settings.copyManualError"));
    }
  };

  const downloadRecoveryCodes = () => {
    if (generatedCodes.length === 0) return;
    const blob = new Blob(
      [
        `${t("settings.recoveryDownloadHeader")}\n`,
        `${t("settings.recoveryDownloadNote")}\n\n`,
        generatedCodes.join("\n"),
        "\n",
      ],
      { type: "text/plain;charset=utf-8" },
    );
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement("a");
    anchor.href = url;
    anchor.download =
      locale === "en-US"
        ? "recovery-codes-consultor-financeiro.txt"
        : "codigos-recuperacao-consultor-financeiro.txt";
    anchor.click();
    URL.revokeObjectURL(url);
  };

  const regenerateRecoveryCodes = async (event: React.FormEvent) => {
    event.preventDefault();
    setRecoveryBusy(true);
    setRecoveryError(null);
    setRecoveryNotice(null);
    try {
      const data = await postJson<{
        message: string;
        recoveryCodes: string[];
        recoveryCodesRemaining: number;
      }>("/api/auth/recovery-codes", { password: recoveryPassword });
      setGeneratedCodes(data.recoveryCodes);
      setRecoveryRemaining(data.recoveryCodesRemaining);
      setRecoveryPassword("");
      setRecoveryNotice(t("settings.recoveryGeneratedNotice"));
      router.refresh();
    } catch (err) {
      setRecoveryError(err instanceof ApiError ? apiErrorMessage(err.code, locale, err.message) : t("settings.generateCodesError"));
    } finally {
      setRecoveryBusy(false);
    }
  };

  const exportData = async (event: React.FormEvent) => {
    event.preventDefault();
    setExporting(true);
    setPrivacyError(null);
    setPrivacyNotice(null);
    try {
      const response = await fetch("/api/account/export", {
        method: "POST",
        credentials: "same-origin",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ password: exportPassword }),
      });
      if (!response.ok) {
        const payload = (await response.json().catch(() => ({}))) as { error?: string; code?: string };
        throw new ApiError(
          payload.error ?? t("settings.exportFallback"),
          response.status,
          payload.code,
        );
      }
      const blob = await response.blob();
      const url = URL.createObjectURL(blob);
      const anchor = document.createElement("a");
      anchor.href = url;
      anchor.download = `consultor-financeiro-dados-${new Date().toISOString().slice(0, 10)}.json`;
      anchor.click();
      URL.revokeObjectURL(url);
      setExportPassword("");
      setPrivacyNotice(t("settings.exportSuccess"));
    } catch (err) {
      setPrivacyError(err instanceof ApiError ? apiErrorMessage(err.code, locale, err.message) : t("settings.exportError"));
    } finally {
      setExporting(false);
    }
  };

  const logoutAll = async () => {
    setLoggingOutAll(true);
    setPrivacyError(null);
    setPrivacyNotice(null);
    try {
      await postJson("/api/auth/logout-all", {});
      clearSwrCache();
      await clearPwaCaches();
      router.replace("/login");
      router.refresh();
    } catch (err) {
      setPrivacyError(err instanceof ApiError ? apiErrorMessage(err.code, locale, err.message) : t("settings.sessionsError"));
    } finally {
      setLoggingOutAll(false);
    }
  };

  const resetFinancialData = async (event: React.FormEvent) => {
    event.preventDefault();
    setResetting(true);
    setResetError(null);
    setResetNotice(null);
    try {
      const data = await postJson<{
        message: string;
        counts: Record<string, number>;
      }>("/api/account/reset-financial", {
        password: resetPassword,
        confirmation: resetConfirmation,
      });
      const total = Object.entries(data.counts)
        .filter(([key]) => key !== "refundPocket")
        .reduce((acc, [, value]) => acc + value, 0);
      setResetNotice(`${t("settings.privacy.resetSuccess")} (${total} ${t("settings.resetSuccessSuffix")})`);
      setResetPassword("");
      setResetConfirmation("");
      // Reset financeiro invalida qualquer cache de gráficos/dashboards em memória.
      clearSwrCache();
      router.refresh();
    } catch (err) {
      setResetError(
        err instanceof ApiError ? apiErrorMessage(err.code, locale, err.message) : t("settings.privacy.resetError"),
      );
    } finally {
      setResetting(false);
    }
  };

  const deleteAccount = async (event: React.FormEvent) => {
    event.preventDefault();
    setDeleting(true);
    setPrivacyError(null);
    setPrivacyNotice(null);
    try {
      const data = await deleteJson<{ message: string; redirect?: string }>("/api/account", {
        password: deletePassword,
        confirmation: deleteConfirmation,
      });
      setPrivacyNotice(data.message);
      clearSwrCache();
      await clearPwaCaches();
      router.replace(data.redirect ?? "/");
      router.refresh();
    } catch (err) {
      setPrivacyError(err instanceof ApiError ? apiErrorMessage(err.code, locale, err.message) : t("settings.privacy.deleteError"));
    } finally {
      setDeleting(false);
    }
  };

  return (
    <div className="space-y-6">
      <div>
        <div className="flex flex-wrap items-center gap-2">
          <h1 className="text-2xl font-semibold tracking-tight sm:text-3xl">{t("settings.securityTitle")}</h1>
          <Badge variant="success" className="gap-1">
            <ShieldCheck className="size-3" /> LGPD
          </Badge>
          {isDemo ? <Badge variant="warning">{t("settings.demoMode")}</Badge> : null}
        </div>
        <p className="mt-1.5 max-w-2xl text-sm text-muted-foreground">
          {t("settings.securitySubtitle")}
        </p>
        <PrivacyAutoBlurPreference />
      </div>

      <Card data-testid="settings-language-card">
        <CardHeader className="pb-2">
          <CardTitle className="flex items-center gap-2 text-base">
            <Languages className="size-4 text-primary" /> {t("settings.language.title")}
          </CardTitle>
          <CardDescription>{t("settings.language.description")}</CardDescription>
        </CardHeader>
        <CardContent className="flex flex-wrap items-center justify-between gap-3">
          <p className="text-xs text-muted-foreground">
            {t("settings.language.current", { locale })}
          </p>
          <LanguageSwitcher testId="settings-language-switcher" />
        </CardContent>
      </Card>

      <InstallAppCard />

      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <Card>
          <CardHeader className="pb-2">
            <CardDescription className="flex items-center gap-1.5">
              <MailCheck className="size-3.5" /> {t("settings.email")}
            </CardDescription>
            <CardTitle className="truncate text-base">{user.email}</CardTitle>
          </CardHeader>
          <CardContent>
            <Badge variant="secondary" className="gap-1">
              <CheckCircle2 className="size-3" /> {t("settings.emailBadge")}
            </Badge>
            <p className="mt-2 text-[11px] text-muted-foreground">
              {t("settings.emailHint")}
            </p>
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="pb-2">
            <CardDescription className="flex items-center gap-1.5">
              <CalendarClock className="size-3.5" /> {t("settings.passwordAge")}
            </CardDescription>
            <CardTitle className="text-base">{t("settings.passwordAgeDays", { days: passwordAgeDays })}</CardTitle>
          </CardHeader>
          <CardContent className="space-y-2">
            <Progress
              value={passwordUsage}
              indicatorClassName={cn(
                expiringSoon ? "bg-amber-500" : "bg-emerald-500",
                passwordAgeDays >= 15 && "bg-red-500",
              )}
            />
            <p className="text-[11px] text-muted-foreground">
              {t("settings.passwordExpires", { days: passwordExpiresInDays })}
            </p>
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="pb-2">
            <CardDescription className="flex items-center gap-1.5">
              <Fingerprint className="size-3.5" /> {t("settings.twoFactor")}
            </CardDescription>
            <CardTitle className="text-base">{twoFactorEnabled ? t("settings.enabled") : t("settings.disabled")}</CardTitle>
          </CardHeader>
          <CardContent>
            {twoFactorEnabled ? (
              <Badge variant="success" className="gap-1">
                <Smartphone className="size-3" /> {t("settings.totpActive")}
              </Badge>
            ) : (
              <Badge variant="warning">{t("settings.recommend2fa")}</Badge>
            )}
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="pb-2">
            <CardDescription className="flex items-center gap-1.5">
              <LockKeyhole className="size-3.5" /> {t("settings.session")}
            </CardDescription>
            <CardTitle className="text-base">
              {t("settings.sessionHours", { hours: sessionMaxAgeHours })}
            </CardTitle>
          </CardHeader>
          <CardContent>
            <p className="text-[11px] text-muted-foreground">
              {t("settings.sessionHint", { date: formatDate(user.createdAt) })}
            </p>
          </CardContent>
        </Card>
      </div>

      {!twoFactorEnabled ? (
        <Alert variant="warning" title={t("settings.reinforceTitle")}>
          {t("settings.reinforceText")}
        </Alert>
      ) : null}

      <div className="grid gap-6 xl:grid-cols-2">
        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2 text-base">
              <KeyRound className="size-4 text-primary" /> {t("settings.changePasswordTitle")}
            </CardTitle>
            <CardDescription>
              {t("settings.changePasswordDesc")}
            </CardDescription>
          </CardHeader>
          <CardContent>
            <form onSubmit={changePassword} className="space-y-4">
              {passwordError ? <Alert variant="destructive">{passwordError}</Alert> : null}
              {passwordNotice ? <Alert variant="success">{passwordNotice}</Alert> : null}

              <div className="space-y-2">
                <Label htmlFor="current-password">{t("settings.currentPassword")}</Label>
                <Input
                  id="current-password"
                  type="password"
                  autoComplete="current-password"
                  value={currentPassword}
                  onChange={(event) => setCurrentPassword(event.target.value)}
                  required
                />
              </div>

              <PasswordField
                id="new-password"
                label={t("settings.newPassword")}
                value={newPassword}
                onChange={setNewPassword}
              />

              <div className="space-y-2">
                <Label htmlFor="confirm-password">{t("settings.confirmNewPassword")}</Label>
                <Input
                  id="confirm-password"
                  type="password"
                  autoComplete="new-password"
                  value={confirmPassword}
                  onChange={(event) => setConfirmPassword(event.target.value)}
                  required
                />
              </div>

              <Button type="submit" disabled={changing} className="w-full sm:w-auto">
                {changing ? <Loader2 className="size-4 animate-spin" /> : <ShieldCheck className="size-4" />}
                {changing ? t("settings.renewing") : t("settings.renew")}
              </Button>
            </form>
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2 text-base">
              <Fingerprint className="size-4 text-primary" /> {t("settings.twoFactorTitle")}
            </CardTitle>
            <CardDescription>
              {t("settings.twoFactorDesc")}
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            {twoFactorError ? <Alert variant="destructive">{twoFactorError}</Alert> : null}
            {twoFactorNotice ? <Alert variant="success">{twoFactorNotice}</Alert> : null}

            {twoFactorEnabled ? (
              <div className="space-y-4">
                <Alert variant="success" title={t("settings.twoFactorActivatedTitle")}>
                  {t("settings.twoFactorActivatedText", { count: recoveryRemaining })}
                </Alert>

                <form onSubmit={disableTwoFactor} className="space-y-3 rounded-xl border bg-muted/30 p-4">
                  <p className="text-xs font-medium">{t("settings.disableProtection")}</p>
                  <div className="space-y-2">
                    <Label htmlFor="disable-password">{t("settings.confirmYourPassword")}</Label>
                    <Input
                      id="disable-password"
                      type="password"
                      autoComplete="current-password"
                      value={disablePassword}
                      onChange={(event) => setDisablePassword(event.target.value)}
                      required
                    />
                  </div>
                  <Button type="submit" variant="destructive" size="sm" disabled={twoFactorBusy === "disable"}>
                    {twoFactorBusy === "disable" ? (
                      <Loader2 className="size-4 animate-spin" />
                    ) : (
                      <ShieldOff className="size-4" />
                    )}
                    {t("settings.disable2fa")}
                  </Button>
                </form>
              </div>
            ) : setup ? (
              <form onSubmit={enableTwoFactor} className="space-y-4">
                <Alert variant="info" title={t("settings.step1Title")}>
                  {t("settings.step1Text")}
                </Alert>
                <div className="space-y-2">
                  <Label>{t("settings.secretKey")}</Label>
                  <div className="flex items-center gap-2">
                    <code className="flex-1 break-all rounded-lg border bg-muted/40 px-3 py-2 font-mono text-xs">
                      {setup.secret}
                    </code>
                    <Button type="button" variant="outline" size="sm" onClick={copySecret}>
                      {copied ? <CheckCircle2 className="size-3.5" /> : <Copy className="size-3.5" />}
                      {copied ? t("settings.copied") : t("settings.copy")}
                    </Button>
                  </div>
                  <p className="break-all text-[10px] text-muted-foreground">{setup.uri}</p>
                </div>
                <div className="space-y-2">
                  <Label htmlFor="totp-code">{t("settings.step2Title")}</Label>
                  <Input
                    id="totp-code"
                    inputMode="numeric"
                    pattern="[0-9 ]{6,7}"
                    maxLength={7}
                    placeholder="000000"
                    value={totpCode}
                    onChange={(event) => setTotpCode(event.target.value)}
                    required
                  />
                </div>
                <div className="flex flex-wrap gap-2">
                  <Button type="submit" disabled={twoFactorBusy === "enable"}>
                    {twoFactorBusy === "enable" ? (
                      <Loader2 className="size-4 animate-spin" />
                    ) : (
                      <ShieldCheck className="size-4" />
                    )}
                    {t("settings.confirmEnable")}
                  </Button>
                  <Button
                    type="button"
                    variant="ghost"
                    onClick={() => {
                      setSetup(null);
                      setTwoFactorPassword("");
                    }}
                  >
                    {t("common.cancel")}
                  </Button>
                </div>
              </form>
            ) : (
              <form onSubmit={startTwoFactor} className="space-y-4">
                <Alert variant="warning" title={t("settings.recommendedTitle")}>
                  {t("settings.recommendedText")}
                </Alert>
                <div className="space-y-2">
                  <Label htmlFor="twofactor-password">{t("settings.currentPassword")}</Label>
                  <Input
                    id="twofactor-password"
                    type="password"
                    autoComplete="current-password"
                    value={twoFactorPassword}
                    onChange={(event) => setTwoFactorPassword(event.target.value)}
                    required
                  />
                  <p className="text-[11px] text-muted-foreground">
                    {t("settings.twoFactorPasswordHint")}
                  </p>
                </div>
                <Button type="submit" disabled={twoFactorBusy === "start"}>
                  {twoFactorBusy === "start" ? (
                    <Loader2 className="size-4 animate-spin" />
                  ) : (
                    <Smartphone className="size-4" />
                  )}
                  {t("settings.configure2fa")}
                </Button>
              </form>
            )}
          </CardContent>
        </Card>
      </div>

      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2 text-base">
            <KeyRound className="size-4 text-primary" /> {t("settings.recoveryTitle")}
          </CardTitle>
          <CardDescription>
            {t("settings.recoveryDesc")}
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          {recoveryError ? <Alert variant="destructive">{recoveryError}</Alert> : null}
          {recoveryNotice ? <Alert variant="success">{recoveryNotice}</Alert> : null}

          <div className="flex flex-wrap items-center gap-3">
            <Badge variant={recoveryRemaining > 0 ? "success" : "warning"} className="gap-1">
              <KeyRound className="size-3" />
              {t("settings.recoveryAvailable", { count: recoveryRemaining })}
            </Badge>
            <p className="text-[11px] text-muted-foreground">
              {t("settings.recoveryNote")}
            </p>
          </div>

          {recoveryRemaining === 0 ? (
            <Alert variant="warning" title={t("settings.recoveryNoneTitle")}>
              {t("settings.recoveryNoneText")}
            </Alert>
          ) : null}

          {generatedCodes.length > 0 ? (
            <div className="space-y-3 rounded-xl border border-amber-500/30 bg-amber-500/5 p-4">
              <div>
                <p className="text-xs font-semibold text-amber-800 dark:text-amber-200">
                  {t("settings.recoverySaveNowTitle")}
                </p>
                <p className="mt-1 text-[11px] leading-relaxed text-muted-foreground">
                  {t("settings.recoverySaveNowText")}
                </p>
              </div>
              <div className="grid grid-cols-2 gap-2 font-mono text-xs">
                {generatedCodes.map((code) => (
                  <code
                    key={code}
                    data-testid="settings-recovery-code"
                    className="rounded-md border bg-background px-2 py-1.5 text-center"
                  >
                    {code}
                  </code>
                ))}
              </div>
              <div className="flex flex-wrap gap-2">
                <Button type="button" variant="outline" size="sm" onClick={copyRecoveryCodes}>
                  <Copy className="size-3.5" /> {t("settings.copyAll")}
                </Button>
                <Button type="button" variant="outline" size="sm" onClick={downloadRecoveryCodes}>
                  <Download className="size-3.5" /> {t("settings.downloadTxt")}
                </Button>
              </div>
            </div>
          ) : null}

          <form onSubmit={regenerateRecoveryCodes} className="space-y-3 rounded-xl border bg-muted/20 p-4">
            <p className="text-xs font-medium">{t("settings.generateNewCodes")}</p>
            <p className="text-[11px] leading-relaxed text-muted-foreground">
              {t("settings.generateNewCodesText")}
            </p>
            <div className="space-y-2">
              <Label htmlFor="recovery-password">{t("settings.currentPassword")}</Label>
              <Input
                id="recovery-password"
                type="password"
                autoComplete="current-password"
                value={recoveryPassword}
                onChange={(event) => setRecoveryPassword(event.target.value)}
                required
              />
            </div>
            <Button type="submit" size="sm" disabled={recoveryBusy}>
              {recoveryBusy ? <Loader2 className="size-4 animate-spin" /> : <KeyRound className="size-4" />}
              {t("settings.generateNewCodesButton")}
            </Button>
          </form>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2 text-base">
            <LockKeyhole className="size-4 text-primary" /> {t("settings.privacyTitle")}
          </CardTitle>
          <CardDescription>
            {t("settings.privacyDesc")}
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          {privacyError ? <Alert variant="destructive">{privacyError}</Alert> : null}
          {privacyNotice ? <Alert variant="success">{privacyNotice}</Alert> : null}

          <div className="grid gap-3 sm:grid-cols-2">
            <form onSubmit={exportData} className="rounded-xl border bg-muted/20 p-4">
              <p className="text-xs font-semibold">{t("settings.exportTitle")}</p>
              <p className="mt-1 text-[11px] leading-relaxed text-muted-foreground">
                {t("settings.exportDesc")}
              </p>
              <div className="mt-3 space-y-2">
                <Label htmlFor="export-password">{t("settings.currentPassword")}</Label>
                <Input
                  id="export-password"
                  type="password"
                  autoComplete="current-password"
                  value={exportPassword}
                  onChange={(event) => setExportPassword(event.target.value)}
                  required
                />
                <p className="text-[10px] text-muted-foreground">
                  {t("settings.exportPasswordHint")}
                </p>
              </div>
              <Button
                type="submit"
                variant="outline"
                size="sm"
                className="mt-3"
                disabled={exporting || !exportPassword}
              >
                {exporting ? <Loader2 className="size-3.5 animate-spin" /> : <Download className="size-3.5" />}
                {t("settings.exportButton")}
              </Button>
            </form>

            <div className="rounded-xl border bg-muted/20 p-4">
              <p className="text-xs font-semibold">{t("settings.sessionsTitle")}</p>
              <p className="mt-1 text-[11px] leading-relaxed text-muted-foreground">
                {t("settings.sessionsDesc")}
              </p>
              <Button
                type="button"
                variant="outline"
                size="sm"
                className="mt-3"
                onClick={logoutAll}
                disabled={loggingOutAll}
              >
                {loggingOutAll ? <Loader2 className="size-3.5 animate-spin" /> : <LogOut className="size-3.5" />}
                {t("settings.sessionsButton")}
              </Button>
            </div>
          </div>

          <details className="rounded-xl border border-amber-500/30 bg-amber-500/5 p-4">
            <summary className="cursor-pointer text-xs font-semibold text-amber-800 dark:text-amber-200">
              {t("settings.resetSummary")}
            </summary>
            <form onSubmit={resetFinancialData} className="mt-4 space-y-3">
              <p className="text-[11px] leading-relaxed text-muted-foreground">
                {t("settings.privacy.resetDesc", { word: resetWord })}
              </p>
              {resetError ? <Alert variant="destructive">{resetError}</Alert> : null}
              {resetNotice ? <Alert variant="success">{resetNotice}</Alert> : null}
              <div className="grid gap-3 sm:grid-cols-2">
                <div className="space-y-2">
                  <Label htmlFor="reset-password">{t("settings.currentPassword")}</Label>
                  <Input
                    id="reset-password"
                    type="password"
                    autoComplete="current-password"
                    value={resetPassword}
                    onChange={(event) => setResetPassword(event.target.value)}
                    required
                  />
                </div>
                <div className="space-y-2">
                  <Label htmlFor="reset-confirmation">{t("settings.confirmLabel")}</Label>
                  <Input
                    id="reset-confirmation"
                    placeholder={resetWord}
                    value={resetConfirmation}
                    onChange={(event) => setResetConfirmation(event.target.value.toUpperCase())}
                    required
                  />
                </div>
              </div>
              <Button
                type="submit"
                variant="destructive"
                size="sm"
                disabled={resetting || resetConfirmation !== resetWord}
              >
                {resetting ? <Loader2 className="size-3.5 animate-spin" /> : <Trash2 className="size-3.5" />}
                {t("settings.privacy.resetButton")}
              </Button>
            </form>
          </details>

          <details className="rounded-xl border border-red-500/25 bg-red-500/5 p-4">
            <summary className="cursor-pointer text-xs font-semibold text-red-700 dark:text-red-300">
              {t("settings.deleteSummary")}
            </summary>
            <form onSubmit={deleteAccount} className="mt-4 space-y-3">
              <p className="text-[11px] leading-relaxed text-muted-foreground">
                {t("settings.privacy.deleteDesc", { word: deleteWord })}
              </p>
              <div className="grid gap-3 sm:grid-cols-2">
                <div className="space-y-2">
                  <Label htmlFor="delete-password">{t("settings.currentPassword")}</Label>
                  <Input
                    id="delete-password"
                    type="password"
                    autoComplete="current-password"
                    value={deletePassword}
                    onChange={(event) => setDeletePassword(event.target.value)}
                    required
                  />
                </div>
                <div className="space-y-2">
                  <Label htmlFor="delete-confirmation">{t("settings.confirmLabel")}</Label>
                  <Input
                    id="delete-confirmation"
                    placeholder={deleteWord}
                    value={deleteConfirmation}
                    onChange={(event) => setDeleteConfirmation(event.target.value.toUpperCase())}
                    required
                  />
                </div>
              </div>
              <Button
                type="submit"
                variant="destructive"
                size="sm"
                disabled={deleting || deleteConfirmation !== deleteWord}
              >
                {deleting ? <Loader2 className="size-3.5 animate-spin" /> : <Trash2 className="size-3.5" />}
                {t("settings.privacy.deleteButton")}
              </Button>
            </form>
          </details>
        </CardContent>
      </Card>

      <SecurityEventsCard />

      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2 text-base">
            <ShieldCheck className="size-4 text-primary" /> {t("settings.policiesTitle")}
          </CardTitle>
          <CardDescription>{t("settings.policiesDesc")}</CardDescription>
        </CardHeader>
        <CardContent>
          <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
            {[
              ["session", "settings.policy.session.title", "settings.policy.session.text"],
              ["passwords", "settings.policy.passwords.title", "settings.policy.passwords.text"],
              ["rateLimit", "settings.policy.rateLimit.title", "settings.policy.rateLimit.text"],
              ["email", "settings.policy.email.title", "settings.policy.email.text"],
              ["crypto", "settings.policy.crypto.title", "settings.policy.crypto.text"],
              ["csrf", "settings.policy.csrf.title", "settings.policy.csrf.text"],
            ].map(([key, titleKey, descriptionKey]) => (
              <div key={key} className="rounded-xl border bg-muted/20 p-3">
                <p className="flex items-center gap-1.5 text-xs font-semibold">
                  <CheckCircle2 className="size-3.5 text-emerald-500" />{" "}
                  {t(titleKey as Parameters<typeof t>[0])}
                </p>
                <p className="mt-1 text-[11px] leading-relaxed text-muted-foreground">
                  {t(descriptionKey as Parameters<typeof t>[0])}
                </p>
              </div>
            ))}
          </div>
        </CardContent>
      </Card>
    </div>
  );
}
