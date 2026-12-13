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

type Method = "recovery_code" | "totp";

export function RecoveryForm() {
  const router = useRouter();
  const [method, setMethod] = React.useState<Method>("recovery_code");
  const [email, setEmail] = React.useState("");
  const [code, setCode] = React.useState("");
  const [password, setPassword] = React.useState("");
  const [loading, setLoading] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);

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
      });
      router.replace(data.redirect ?? "/login?reset=1");
      router.refresh();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Não foi possível redefinir a senha.");
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight">Recuperar senha</h1>
        <p className="mt-1.5 text-sm text-muted-foreground">
          Sem envio de e-mail: use um código de recuperação ou o aplicativo autenticador.
        </p>
      </div>

      <div role="tablist" aria-label="Método de recuperação" className="grid grid-cols-2 gap-2">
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
          <KeyRound className="size-4" /> Código de recuperação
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
          <Smartphone className="size-4" /> App autenticador (2FA)
        </button>
      </div>

      {method === "totp" ? (
        <Alert variant="info" title="Requer 2FA ativado">
          Informe o código dinâmico de 6 dígitos do Google Authenticator, Authy, 1Password ou Microsoft
          Authenticator. Esta opção não consome um código de recuperação.
        </Alert>
      ) : (
        <Alert variant="info" title="Códigos de emergência">
          Use um dos 10 códigos exibidos no cadastro. Cada código funciona uma única vez.
        </Alert>
      )}

      {error ? <Alert variant="destructive">{error}</Alert> : null}

      <form onSubmit={submit} className="space-y-4">
        <div className="space-y-2">
          <Label htmlFor="recover-email">E-mail cadastrado</Label>
          <div className="relative">
            <Mail className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
            <Input
              id="recover-email"
              type="email"
              autoComplete="email"
              className="pl-9"
              placeholder="voce@exemplo.com"
              value={email}
              onChange={(event) => setEmail(event.target.value)}
              required
            />
          </div>
        </div>

        {method === "recovery_code" ? (
          <div className="space-y-2">
            <Label htmlFor="recover-code">Código de recuperação</Label>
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
            <Label htmlFor="recover-totp">Código 2FA de 6 dígitos</Label>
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

        <PasswordField id="recover-password" value={password} onChange={setPassword} label="Nova senha" />

        <p className="text-[11px] leading-relaxed text-muted-foreground">
          A nova senha precisa ter 10+ caracteres, maiúscula, minúscula, número e símbolo. Não pode
          repetir as 3 últimas senhas utilizadas.
        </p>

        <Button type="submit" className="w-full" size="lg" disabled={loading}>
          {loading ? <Loader2 className="size-4 animate-spin" /> : <ShieldCheck className="size-4" />}
          {loading ? "Redefinindo..." : "Redefinir senha"}
        </Button>
      </form>

      <Button asChild variant="ghost" className="w-full">
        <Link href="/login">
          <ArrowLeft className="size-4" /> Voltar ao login
        </Link>
      </Button>
    </div>
  );
}
