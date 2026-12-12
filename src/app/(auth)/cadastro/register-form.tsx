"use client";

import * as React from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { ArrowRight, Loader2, Mail, User } from "lucide-react";
import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { PasswordField } from "@/components/auth/password-field";
import { ApiError, postJson } from "@/lib/client";
import { evaluatePassword } from "@/lib/password-strength";

type RegisterResponse = {
  email: string;
  devToken?: string;
  devOtp?: string;
  delivered: boolean;
};

export function RegisterForm() {
  const router = useRouter();
  const [firstName, setFirstName] = React.useState("");
  const [email, setEmail] = React.useState("");
  const [password, setPassword] = React.useState("");
  const [accepted, setAccepted] = React.useState(false);
  const [loading, setLoading] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);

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

      const params = new URLSearchParams({ email: data.email });
      if (data.devToken) params.set("token", data.devToken);
      if (data.devOtp) params.set("code", data.devOtp);
      if (!data.delivered) params.set("dev", "1");

      router.push(`/verificar-email?${params.toString()}`);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Não foi possível criar a conta.");
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight">Criar conta segura</h1>
        <p className="mt-1.5 text-sm text-muted-foreground">
          O acesso só é liberado após a confirmação do e-mail.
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
            Enviaremos um link de uso único (24h) e um código OTP de 6 dígitos.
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
          {loading ? "Criando conta..." : "Criar conta e validar e-mail"}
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
    </div>
  );
}
