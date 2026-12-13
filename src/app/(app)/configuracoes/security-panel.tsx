"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import {
  CalendarClock,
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
import { ApiError, deleteJson, postJson } from "@/lib/client";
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
  isDemo,
  recoveryCodesRemaining,
}: {
  user: SettingsUser;
  passwordAgeDays: number;
  passwordExpiresInDays: number;
  isDemo: boolean;
  recoveryCodesRemaining: number;
}) {
  const router = useRouter();

  const [currentPassword, setCurrentPassword] = React.useState("");
  const [newPassword, setNewPassword] = React.useState("");
  const [confirmPassword, setConfirmPassword] = React.useState("");
  const [changing, setChanging] = React.useState(false);
  const [passwordError, setPasswordError] = React.useState<string | null>(null);
  const [passwordNotice, setPasswordNotice] = React.useState<string | null>(null);

  const [twoFactorEnabled, setTwoFactorEnabled] = React.useState(user.twoFactorEnabled);
  const [setup, setSetup] = React.useState<TwoFactorStart | null>(null);
  const [totpCode, setTotpCode] = React.useState("");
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
      setPasswordError("A confirmação não corresponde à nova senha.");
      return;
    }
    if (!strength.ok) {
      setPasswordError("Senha fraca. " + strength.issues.join(" "));
      return;
    }

    setChanging(true);
    try {
      const data = await postJson<{ message: string }>("/api/auth/change-password", {
        currentPassword,
        newPassword,
      });
      setPasswordNotice(data.message);
      setCurrentPassword("");
      setNewPassword("");
      setConfirmPassword("");
      router.refresh();
    } catch (err) {
      setPasswordError(err instanceof ApiError ? err.message : "Não foi possível alterar a senha.");
    } finally {
      setChanging(false);
    }
  };

  const startTwoFactor = async () => {
    setTwoFactorBusy("start");
    setTwoFactorError(null);
    setTwoFactorNotice(null);
    try {
      const data = await postJson<TwoFactorStart>("/api/auth/2fa", { action: "start" });
      setSetup(data);
      setTotpCode("");
    } catch (err) {
      setTwoFactorError(err instanceof ApiError ? err.message : "Não foi possível iniciar o 2FA.");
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
      });
      setTwoFactorEnabled(true);
      setSetup(null);
      setTotpCode("");
      setRecoveryRemaining(data.recoveryCodesRemaining ?? recoveryRemaining);
      setTwoFactorNotice(data.message);
      router.refresh();
    } catch (err) {
      setTwoFactorError(err instanceof ApiError ? err.message : "Código inválido.");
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
      setTwoFactorNotice(data.message);
      router.refresh();
    } catch (err) {
      setTwoFactorError(err instanceof ApiError ? err.message : "Não foi possível desativar o 2FA.");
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
      setTwoFactorError("Não foi possível copiar automaticamente. Selecione o código manualmente.");
    }
  };

  const copyRecoveryCodes = async () => {
    if (generatedCodes.length === 0) return;
    try {
      await navigator.clipboard.writeText(generatedCodes.join("\n"));
      setRecoveryNotice("Códigos copiados. Guarde-os em local seguro.");
    } catch {
      setRecoveryError("Não foi possível copiar. Selecione os códigos manualmente.");
    }
  };

  const downloadRecoveryCodes = () => {
    if (generatedCodes.length === 0) return;
    const blob = new Blob(
      [
        "Consultor Financeiro — códigos de recuperação\n",
        "Cada código funciona uma única vez.\n\n",
        generatedCodes.join("\n"),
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
      setRecoveryNotice(data.message);
      router.refresh();
    } catch (err) {
      setRecoveryError(err instanceof ApiError ? err.message : "Não foi possível gerar novos códigos.");
    } finally {
      setRecoveryBusy(false);
    }
  };

  const exportData = async () => {
    setExporting(true);
    setPrivacyError(null);
    setPrivacyNotice(null);
    try {
      const response = await fetch("/api/account", { method: "GET", credentials: "same-origin" });
      if (!response.ok) {
        const payload = (await response.json().catch(() => ({}))) as { error?: string };
        throw new ApiError(payload.error ?? "Não foi possível exportar.", response.status);
      }
      const blob = await response.blob();
      const url = URL.createObjectURL(blob);
      const anchor = document.createElement("a");
      anchor.href = url;
      anchor.download = `consultor-financeiro-dados-${new Date().toISOString().slice(0, 10)}.json`;
      anchor.click();
      URL.revokeObjectURL(url);
      setPrivacyNotice("Exportação gerada. O arquivo contém todos os seus dados financeiros.");
    } catch (err) {
      setPrivacyError(err instanceof ApiError ? err.message : "Falha ao exportar os dados.");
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
      router.replace("/login");
      router.refresh();
    } catch (err) {
      setPrivacyError(err instanceof ApiError ? err.message : "Não foi possível encerrar as sessões.");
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
      setResetNotice(`${data.message} ${total} registro(s) removido(s) ou zerado(s).`);
      setResetPassword("");
      setResetConfirmation("");
      router.refresh();
    } catch (err) {
      setResetError(
        err instanceof ApiError ? err.message : "Não foi possível zerar os dados financeiros.",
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
      router.replace(data.redirect ?? "/");
      router.refresh();
    } catch (err) {
      setPrivacyError(err instanceof ApiError ? err.message : "Não foi possível excluir a conta.");
    } finally {
      setDeleting(false);
    }
  };

  return (
    <div className="space-y-6">
      <div>
        <div className="flex flex-wrap items-center gap-2">
          <h1 className="text-2xl font-semibold tracking-tight sm:text-3xl">Segurança da conta</h1>
          <Badge variant="success" className="gap-1">
            <ShieldCheck className="size-3" /> LGPD
          </Badge>
          {isDemo ? <Badge variant="warning">modo demonstração</Badge> : null}
        </div>
        <p className="mt-1.5 max-w-2xl text-sm text-muted-foreground">
          Gerencie senha, autenticação em dois fatores e acompanhe as políticas aplicadas à sua conta.
        </p>
      </div>

      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <Card>
          <CardHeader className="pb-2">
            <CardDescription className="flex items-center gap-1.5">
              <MailCheck className="size-3.5" /> E-mail
            </CardDescription>
            <CardTitle className="truncate text-base">{user.email}</CardTitle>
          </CardHeader>
          <CardContent>
            <Badge variant="secondary" className="gap-1">
              <CheckCircle2 className="size-3" /> identificador de login
            </Badge>
            <p className="mt-2 text-[11px] text-muted-foreground">
              Sem confirmação por e-mail. A proteção principal é a senha forte + 2FA.
            </p>
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="pb-2">
            <CardDescription className="flex items-center gap-1.5">
              <CalendarClock className="size-3.5" /> Idade da senha
            </CardDescription>
            <CardTitle className="text-base">{passwordAgeDays} dia(s) de uso</CardTitle>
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
              Expira em {passwordExpiresInDays} dia(s) · limite de 15 dias
            </p>
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="pb-2">
            <CardDescription className="flex items-center gap-1.5">
              <Fingerprint className="size-3.5" /> Dois fatores
            </CardDescription>
            <CardTitle className="text-base">{twoFactorEnabled ? "Ativado" : "Desativado"}</CardTitle>
          </CardHeader>
          <CardContent>
            {twoFactorEnabled ? (
              <Badge variant="success" className="gap-1">
                <Smartphone className="size-3" /> TOTP ativo
              </Badge>
            ) : (
              <Badge variant="warning">recomendado ativar</Badge>
            )}
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="pb-2">
            <CardDescription className="flex items-center gap-1.5">
              <LockKeyhole className="size-3.5" /> Sessão
            </CardDescription>
            <CardTitle className="text-base">15 dias</CardTitle>
          </CardHeader>
          <CardContent>
            <p className="text-[11px] text-muted-foreground">
              Cookie HttpOnly, Secure, SameSite=Strict. Conta criada em {formatDate(user.createdAt)}.
            </p>
          </CardContent>
        </Card>
      </div>

      {!twoFactorEnabled ? (
        <Alert variant="warning" title="Reforce a segurança com 2FA">
          A verificação por e-mail está desativada. Ative a autenticação em dois fatores abaixo. Seus 10
          códigos de recuperação do cadastro continuam válidos e podem ser renovados no cartão abaixo.
        </Alert>
      ) : null}

      <div className="grid gap-6 xl:grid-cols-2">
        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2 text-base">
              <KeyRound className="size-4 text-primary" /> Alterar senha
            </CardTitle>
            <CardDescription>
              A troca invalida sessões antigas. A nova senha não pode repetir as 3 últimas utilizadas e
              passa a valer por 15 dias.
            </CardDescription>
          </CardHeader>
          <CardContent>
            <form onSubmit={changePassword} className="space-y-4">
              {passwordError ? <Alert variant="destructive">{passwordError}</Alert> : null}
              {passwordNotice ? <Alert variant="success">{passwordNotice}</Alert> : null}

              <div className="space-y-2">
                <Label htmlFor="current-password">Senha atual</Label>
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
                label="Nova senha"
                value={newPassword}
                onChange={setNewPassword}
              />

              <div className="space-y-2">
                <Label htmlFor="confirm-password">Confirmar nova senha</Label>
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
                {changing ? "Renovando..." : "Renovar senha"}
              </Button>
            </form>
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2 text-base">
              <Fingerprint className="size-4 text-primary" /> Autenticação em dois fatores
            </CardTitle>
            <CardDescription>
              Proteja o login com um código temporário de 6 dígitos gerado no seu aplicativo autenticador
              (Google Authenticator, Authy, 1Password).
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            {twoFactorError ? <Alert variant="destructive">{twoFactorError}</Alert> : null}
            {twoFactorNotice ? <Alert variant="success">{twoFactorNotice}</Alert> : null}

            {twoFactorEnabled ? (
              <div className="space-y-4">
                <Alert variant="success" title="2FA ativado">
                  Sua conta exige o código TOTP a cada novo login. Códigos de recuperação restantes:{" "}
                  <strong>{recoveryRemaining}</strong>.
                </Alert>

                <form onSubmit={disableTwoFactor} className="space-y-3 rounded-xl border bg-muted/30 p-4">
                  <p className="text-xs font-medium">Desativar proteção</p>
                  <div className="space-y-2">
                    <Label htmlFor="disable-password">Confirme sua senha</Label>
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
                    Desativar 2FA
                  </Button>
                </form>
              </div>
            ) : setup ? (
              <form onSubmit={enableTwoFactor} className="space-y-4">
                <Alert variant="info" title="1. Registre a chave no autenticador">
                  Abra seu aplicativo, escolha &quot;adicionar conta&quot; e digite a chave abaixo ou importe a
                  URI otpauth.
                </Alert>
                <div className="space-y-2">
                  <Label>Chave secreta</Label>
                  <div className="flex items-center gap-2">
                    <code className="flex-1 break-all rounded-lg border bg-muted/40 px-3 py-2 font-mono text-xs">
                      {setup.secret}
                    </code>
                    <Button type="button" variant="outline" size="sm" onClick={copySecret}>
                      {copied ? <CheckCircle2 className="size-3.5" /> : <Copy className="size-3.5" />}
                      {copied ? "Copiado" : "Copiar"}
                    </Button>
                  </div>
                  <p className="break-all text-[10px] text-muted-foreground">{setup.uri}</p>
                </div>
                <div className="space-y-2">
                  <Label htmlFor="totp-code">2. Código de 6 dígitos</Label>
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
                    Confirmar e ativar
                  </Button>
                  <Button type="button" variant="ghost" onClick={() => setSetup(null)}>
                    Cancelar
                  </Button>
                </div>
              </form>
            ) : (
              <div className="space-y-4">
                <Alert variant="warning" title="Proteção adicional recomendada">
                  Sem 2FA, o login depende apenas da senha. Ative o TOTP para reduzir o risco de acesso
                  indevido mesmo em caso de vazamento de credenciais.
                </Alert>
                <Button onClick={startTwoFactor} disabled={twoFactorBusy === "start"}>
                  {twoFactorBusy === "start" ? (
                    <Loader2 className="size-4 animate-spin" />
                  ) : (
                    <Smartphone className="size-4" />
                  )}
                  Configurar 2FA
                </Button>
              </div>
            )}
          </CardContent>
        </Card>
      </div>

      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2 text-base">
            <KeyRound className="size-4 text-primary" /> Códigos de recuperação
          </CardTitle>
          <CardDescription>
            Redefina a senha sem e-mail. São 10 códigos de uso único, independentes do 2FA.
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          {recoveryError ? <Alert variant="destructive">{recoveryError}</Alert> : null}
          {recoveryNotice ? <Alert variant="success">{recoveryNotice}</Alert> : null}

          <div className="flex flex-wrap items-center gap-3">
            <Badge variant={recoveryRemaining > 0 ? "success" : "warning"} className="gap-1">
              <KeyRound className="size-3" /> {recoveryRemaining} de 10 disponíveis
            </Badge>
            <p className="text-[11px] text-muted-foreground">
              Cada código funciona uma única vez e não expira.
            </p>
          </div>

          {recoveryRemaining === 0 ? (
            <Alert variant="warning" title="Sem códigos disponíveis">
              Gere novos códigos agora para não ficar sem alternativa caso perca a senha.
            </Alert>
          ) : null}

          {generatedCodes.length > 0 ? (
            <div className="space-y-3 rounded-xl border border-amber-500/30 bg-amber-500/5 p-4">
              <div>
                <p className="text-xs font-semibold text-amber-800 dark:text-amber-200">
                  Guarde seus códigos agora
                </p>
                <p className="mt-1 text-[11px] leading-relaxed text-muted-foreground">
                  Eles não serão exibidos novamente. Códigos anteriores não utilizados foram invalidados.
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
                  <Copy className="size-3.5" /> Copiar todos
                </Button>
                <Button type="button" variant="outline" size="sm" onClick={downloadRecoveryCodes}>
                  <Download className="size-3.5" /> Baixar .txt
                </Button>
              </div>
            </div>
          ) : null}

          <form onSubmit={regenerateRecoveryCodes} className="space-y-3 rounded-xl border bg-muted/20 p-4">
            <p className="text-xs font-medium">Gerar novos códigos</p>
            <p className="text-[11px] leading-relaxed text-muted-foreground">
              Informe a senha atual. Todos os códigos não utilizados serão invalidados e os 10 novos
              serão exibidos uma única vez.
            </p>
            <div className="space-y-2">
              <Label htmlFor="recovery-password">Senha atual</Label>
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
              Gerar novos códigos de recuperação
            </Button>
          </form>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2 text-base">
            <LockKeyhole className="size-4 text-primary" /> Privacidade e dados (LGPD)
          </CardTitle>
          <CardDescription>
            Exporte uma cópia completa, encerre todas as sessões ou exclua definitivamente a conta.
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          {privacyError ? <Alert variant="destructive">{privacyError}</Alert> : null}
          {privacyNotice ? <Alert variant="success">{privacyNotice}</Alert> : null}

          <div className="grid gap-3 sm:grid-cols-2">
            <div className="rounded-xl border bg-muted/20 p-4">
              <p className="text-xs font-semibold">Portabilidade de dados</p>
              <p className="mt-1 text-[11px] leading-relaxed text-muted-foreground">
                Baixe um JSON com conta, categorias, lançamentos, dívidas, recorrências e regras.
              </p>
              <Button
                type="button"
                variant="outline"
                size="sm"
                className="mt-3"
                onClick={exportData}
                disabled={exporting}
              >
                {exporting ? <Loader2 className="size-3.5 animate-spin" /> : <Download className="size-3.5" />}
                Exportar meus dados
              </Button>
            </div>

            <div className="rounded-xl border bg-muted/20 p-4">
              <p className="text-xs font-semibold">Sessões ativas</p>
              <p className="mt-1 text-[11px] leading-relaxed text-muted-foreground">
                Invalida todos os dispositivos, inclusive este. Será necessário entrar novamente.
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
                Encerrar todas as sessões
              </Button>
            </div>
          </div>

          <details className="rounded-xl border border-amber-500/30 bg-amber-500/5 p-4">
            <summary className="cursor-pointer text-xs font-semibold text-amber-800 dark:text-amber-200">
              Zerar dados financeiros (começar do zero)
            </summary>
            <form onSubmit={resetFinancialData} className="mt-4 space-y-3">
              <p className="text-[11px] leading-relaxed text-muted-foreground">
                Apaga lançamentos, dívidas, cofre, recorrências, lotes de importação, regras de
                comerciante, investimentos e snapshots mensais. <strong>Conta, categorias, senha,
                2FA e auditoria são preservados.</strong> Exporte seus dados antes: a ação é
                irreversível. Digite <strong>ZERAR</strong> para confirmar.
              </p>
              {resetError ? <Alert variant="destructive">{resetError}</Alert> : null}
              {resetNotice ? <Alert variant="success">{resetNotice}</Alert> : null}
              <div className="grid gap-3 sm:grid-cols-2">
                <div className="space-y-2">
                  <Label htmlFor="reset-password">Senha atual</Label>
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
                  <Label htmlFor="reset-confirmation">Confirmação</Label>
                  <Input
                    id="reset-confirmation"
                    placeholder="ZERAR"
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
                disabled={resetting || resetConfirmation !== "ZERAR"}
              >
                {resetting ? <Loader2 className="size-3.5 animate-spin" /> : <Trash2 className="size-3.5" />}
                Zerar dados financeiros
              </Button>
            </form>
          </details>

          <details className="rounded-xl border border-red-500/25 bg-red-500/5 p-4">
            <summary className="cursor-pointer text-xs font-semibold text-red-700 dark:text-red-300">
              Excluir conta e todos os dados
            </summary>
            <form onSubmit={deleteAccount} className="mt-4 space-y-3">
              <p className="text-[11px] leading-relaxed text-muted-foreground">
                A exclusão é imediata e irreversível. Lançamentos, dívidas, cofre e histórico de senhas
                são removidos. Digite <strong>EXCLUIR</strong> para confirmar.
              </p>
              <div className="grid gap-3 sm:grid-cols-2">
                <div className="space-y-2">
                  <Label htmlFor="delete-password">Senha atual</Label>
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
                  <Label htmlFor="delete-confirmation">Confirmação</Label>
                  <Input
                    id="delete-confirmation"
                    placeholder="EXCLUIR"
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
                disabled={deleting || deleteConfirmation !== "EXCLUIR"}
              >
                {deleting ? <Loader2 className="size-3.5 animate-spin" /> : <Trash2 className="size-3.5" />}
                Excluir minha conta
              </Button>
            </form>
          </details>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2 text-base">
            <ShieldCheck className="size-4 text-primary" /> Políticas aplicadas
          </CardTitle>
          <CardDescription>Controles técnicos ativos nesta instância.</CardDescription>
        </CardHeader>
        <CardContent>
          <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
            {[
              ["Sessão JWT", "Cookie HttpOnly, Secure, SameSite=Strict, expiração de 15 dias."],
              ["Senhas", "bcrypt custo 12, histórico das 3 últimas, validade de 15 dias."],
              ["Rate limit", "5 tentativas de login por janela, com bloqueio temporário."],
              ["Sem verificação por e-mail", "O e-mail é apenas identificador de login; reforce com senha forte e 2FA."],
              ["Criptografia", "Campos sensíveis com AES-256-GCM e chave dedicada."],
              ["Anti-CSRF/IDOR", "Validação de Origin e escopo por usuário em todas as APIs."],
            ].map(([title, description]) => (
              <div key={title} className="rounded-xl border bg-muted/20 p-3">
                <p className="flex items-center gap-1.5 text-xs font-semibold">
                  <CheckCircle2 className="size-3.5 text-emerald-500" /> {title}
                </p>
                <p className="mt-1 text-[11px] leading-relaxed text-muted-foreground">{description}</p>
              </div>
            ))}
          </div>
        </CardContent>
      </Card>
    </div>
  );
}
