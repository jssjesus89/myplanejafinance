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

type RegisterResponse = {
  email: string;
  redirect?: string;
  message?: string;
  recoveryCodes?: string[];
};

export function RegisterForm() {
  const router = useRouter();
  const [firstName, setFirstName] = React.useState("");
  const [email, setEmail] = React.useState("");
  const [password, setPassword] = React.useState("");
  const [accepted, setAccepted] = React.useState(false);
  const [loading, setLoading] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);
  const [recoveryCodes, setRecoveryCodes] = React.useState<string[]>([]);
  const [confirmed, setConfirmed] = React.useState(false);
  const [copyNotice, setCopyNotice] = React.useState<string | null>(null);

  const strength = evaluatePassword(password);

  const submit = async (event: React.FormEvent) => {
    event.preventDefault();
    setError(null);

    if (!strength.ok) {
      setError("Crie uma senha forte: " + strength.issues.join(" "));
      return;
    }

    setLoading(true);
    try {
      const data = await postJson<RegisterResponse>("/api/auth/register", {
        firstName,
        email,
        password,
        acceptedTerms: accepted,
      });

      if (data.recoveryCodes?.length) {
        // A entrada no dashboard só é liberada após confirmar que salvou os códigos.
        setRecoveryCodes(data.recoveryCodes);
        return;
      }
      router.replace(data.redirect ?? "/dashboard");
      router.refresh();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Não foi possível criar a conta.");
    } finally {
      setLoading(false);
    }
  };

  const copyAll = async () => {
    try {
      await navigator.clipboard.writeText(recoveryCodes.join("\n"));
      setCopyNotice("Códigos copiados.");
    } catch {
      setCopyNotice("Não foi possível copiar. Selecione os códigos manualmente.");
    }
  };

  const downloadAll = () => {
    const blob = new Blob(
      [
        "Consultor Financeiro — códigos de recuperação\n",
        "Guarde este arquivo em local seguro. Cada código funciona uma única vez.\n\n",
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
        <h1 className="text-2xl font-semibold tracking-tight">Criar conta segura</h1>
        <p className="mt-1.5 text-sm text-muted-foreground">
          Cadastro imediato, sem confirmação por e-mail. Proteja o acesso com uma senha forte e ative o
          2FA depois de entrar.
        </p>
      </div>

      {error ? (
        <Alert variant="destructive" title="Revise os dados">
          {error}
        </Alert>
      ) : null}

      <form onSubmit={submit} className="space-y-4">
        <div className="space-y-2">
          <Label htmlFor="firstName">Como quer ser chamado?</Label>
          <div className="relative">
            <User className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
            <Input
              id="firstName"
              autoComplete="given-name"
              placeholder="Seu primeiro nome ou apelido"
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
          <Label htmlFor="email">E-mail</Label>
          <div className="relative">
            <Mail className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
            <Input
              id="email"
              type="email"
              autoComplete="email"
              placeholder="voce@exemplo.com"
              className="pl-9"
              value={email}
              onChange={(event) => setEmail(event.target.value)}
              required
            />
          </div>
          <p className="text-[11px] text-muted-foreground">
            O e-mail é apenas o identificador de login. Nenhuma mensagem será enviada.
          </p>
        </div>

        <PasswordField id="password" value={password} onChange={setPassword} label="Senha forte" />

        <label className="flex items-start gap-2.5 text-xs text-muted-foreground">
          <input
            type="checkbox"
            checked={accepted}
            onChange={(event) => setAccepted(event.target.checked)}
            className="mt-0.5 size-4 rounded border-input accent-emerald-600"
            required
          />
          <span>
            Li e aceito os{" "}
            <Link
              href="/termos"
              target="_blank"
              className="font-medium text-primary hover:underline"
              onClick={(event) => event.stopPropagation()}
            >
              termos de uso
            </Link>{" "}
            e a{" "}
            <Link
              href="/privacidade"
              target="_blank"
              className="font-medium text-primary hover:underline"
              onClick={(event) => event.stopPropagation()}
            >
              política de privacidade
            </Link>{" "}
            (LGPD). Seus dados financeiros ficam vinculados apenas à sua conta; nenhum dado bancário é
            solicitado.
          </span>
        </label>

        <Button type="submit" size="lg" className="w-full" disabled={loading || !accepted}>
          {loading ? <Loader2 className="size-4 animate-spin" /> : <ArrowRight className="size-4" />}
          {loading ? "Criando conta..." : "Criar conta e entrar"}
        </Button>
      </form>

      <p className="text-center text-sm text-muted-foreground">
        Já tem conta?{" "}
        <Link href="/login" className="font-medium text-primary hover:underline">
          Entrar
        </Link>
      </p>

      <p className="text-center text-[11px] leading-relaxed text-muted-foreground">
        Protegido por hash bcrypt (custo 12), criptografia AES-256-GCM e bloqueio após 5 tentativas.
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
                  Códigos de emergência
                </h2>
                <p className="mt-1 text-xs leading-relaxed text-muted-foreground">
                  Estes 10 códigos permitem redefinir sua senha sem e-mail. Eles serão exibidos{" "}
                  <strong>apenas esta vez</strong>. Guarde-os em local seguro e offline.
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
                <Copy className="size-3.5" /> Copiar todos
              </Button>
              <Button type="button" variant="outline" size="sm" onClick={downloadAll}>
                <Download className="size-3.5" /> Baixar arquivo (.txt)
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
              <span>Salvei meus códigos de recuperação em um local seguro.</span>
            </label>

            <Button
              type="button"
              className="mt-4 w-full"
              size="lg"
              onClick={continueToDashboard}
              disabled={!confirmed}
            >
              <CheckCircle2 className="size-4" /> Continuar para o dashboard
            </Button>
          </div>
        </div>
      ) : null}
    </div>
  );
}
