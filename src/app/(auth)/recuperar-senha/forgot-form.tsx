"use client";

import * as React from "react";
import Link from "next/link";
import { ArrowLeft, KeyRound, Loader2, Mail } from "lucide-react";
import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { ApiError, postJson } from "@/lib/client";

export function ForgotPasswordForm({ emailEnabled }: { emailEnabled: boolean }) {
  const [email, setEmail] = React.useState("");
  const [loading, setLoading] = React.useState(false);
  const [sent, setSent] = React.useState(false);
  const [message, setMessage] = React.useState<string | null>(null);
  const [devToken, setDevToken] = React.useState<string | null>(null);
  const [devOtp, setDevOtp] = React.useState<string | null>(null);
  const [error, setError] = React.useState<string | null>(null);

  const submit = async (event: React.FormEvent) => {
    event.preventDefault();
    setLoading(true);
    setError(null);
    try {
      const data = await postJson<{ message?: string; devToken?: string; devOtp?: string }>(
        "/api/auth/forgot-password",
        { email },
      );
      setSent(true);
      setMessage(data.message ?? "Se este e-mail estiver cadastrado, enviaremos as instruções.");
      setDevToken(data.devToken ?? null);
      setDevOtp(data.devOtp ?? null);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Não foi possível solicitar a recuperação.");
    } finally {
      setLoading(false);
    }
  };

  if (!emailEnabled) {
    return (
      <div className="space-y-6">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">Recuperar senha</h1>
          <p className="mt-1.5 text-sm text-muted-foreground">
            A recuperação por e-mail está desativada para eliminar custos de domínio e envio.
          </p>
        </div>

        <Alert variant="warning" title="Sem envio de e-mail">
          Se você perdeu a senha, use os <strong>códigos de recuperação do 2FA</strong> ou entre em
          contato com o administrador do projeto. Para reativar a recuperação por e-mail no futuro,
          configure <code>RESEND_API_KEY</code> e <code>EMAIL_FROM</code> com um domínio verificado.
        </Alert>

        <Button asChild className="w-full" size="lg">
          <Link href="/login">
            <ArrowLeft className="size-4" /> Voltar ao login
          </Link>
        </Button>
      </div>
    );
  }

  if (sent) {
    const params = new URLSearchParams({ email });
    if (devToken) params.set("token", devToken);
    if (devOtp) params.set("code", devOtp);
    if (!devToken) params.set("dev", "1");

    return (
      <div className="space-y-6">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">Verifique seu e-mail</h1>
          <p className="mt-1.5 text-sm text-muted-foreground">{message}</p>
        </div>

        {devOtp ? (
          <Alert variant="warning" title="Ambiente de desenvolvimento">
            Código OTP: <strong className="tracking-[0.2em]">{devOtp}</strong>
            <br />
            <Link href={`/redefinir-senha?${params.toString()}`} className="mt-2 inline-block font-medium underline">
              Abrir tela de redefinição com o código
            </Link>
          </Alert>
        ) : (
          <Alert variant="info" title="Link de uso único">
            O link expira em 24 horas. Verifique também a caixa de spam.
          </Alert>
        )}

        <Button asChild className="w-full" size="lg">
          <Link href={`/redefinir-senha?${params.toString()}`}>
            <KeyRound className="size-4" /> Inserir código de recuperação
          </Link>
        </Button>

        <Button asChild variant="ghost" className="w-full">
          <Link href="/login">
            <ArrowLeft className="size-4" /> Voltar ao login
          </Link>
        </Button>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight">Recuperar senha</h1>
        <p className="mt-1.5 text-sm text-muted-foreground">
          Informe seu e-mail. Enviaremos um link de uso único e um código OTP, ambos com validade de 24h.
        </p>
      </div>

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
        <Button type="submit" className="w-full" size="lg" disabled={loading}>
          {loading ? <Loader2 className="size-4 animate-spin" /> : <Mail className="size-4" />}
          Enviar instruções
        </Button>
      </form>

      <p className="text-center text-sm text-muted-foreground">
        Lembrou a senha?{" "}
        <Link href="/login" className="font-medium text-primary hover:underline">
          Entrar
        </Link>
      </p>
    </div>
  );
}
