"use client";

import * as React from "react";
import Link from "next/link";
import { CheckCircle2, KeyRound, Loader2 } from "lucide-react";
import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { PasswordField } from "@/components/auth/password-field";
import { ApiError, postJson } from "@/lib/client";
import { evaluatePassword } from "@/lib/password-strength";

export function ResetPasswordForm({
  token,
  email: initialEmail,
  initialCode,
  isDev,
}: {
  token?: string;
  email: string;
  initialCode: string;
  isDev: boolean;
}) {
  const [email, setEmail] = React.useState(initialEmail);
  const [code, setCode] = React.useState(initialCode);
  const [password, setPassword] = React.useState("");
  const [loading, setLoading] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);
  const [success, setSuccess] = React.useState(false);

  const submit = async (event: React.FormEvent) => {
    event.preventDefault();
    setError(null);

    const strength = evaluatePassword(password);
    if (!strength.ok) {
      setError("Senha fraca. " + strength.issues.join(" "));
      return;
    }

    setLoading(true);
    try {
      await postJson("/api/auth/reset-password", {
        password,
        ...(token ? { token } : { otp: code, email }),
      });
      setSuccess(true);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Não foi possível redefinir a senha.");
    } finally {
      setLoading(false);
    }
  };

  if (success) {
    return (
      <div className="space-y-6 text-center">
        <span className="mx-auto flex size-14 items-center justify-center rounded-2xl bg-emerald-500/10 text-emerald-600 dark:text-emerald-400">
          <CheckCircle2 className="size-7" />
        </span>
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">Senha redefinida</h1>
          <p className="mt-2 text-sm text-muted-foreground">
            Todas as sessões anteriores foram invalidadas. Entre com sua nova senha.
          </p>
        </div>
        <Button asChild className="w-full" size="lg">
          <Link href="/login?reset=1">Ir para o login</Link>
        </Button>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight">Criar nova senha</h1>
        <p className="mt-1.5 text-sm text-muted-foreground">
          A nova senha não pode ser igual às 3 últimas utilizadas.
        </p>
      </div>

      {isDev && !token ? (
        <Alert variant="warning" title="Ambiente de desenvolvimento">
          Código OTP de recuperação: <strong className="tracking-[0.2em]">{code || "(reenvie)"}</strong>
        </Alert>
      ) : null}

      {error ? <Alert variant="destructive">{error}</Alert> : null}

      <form onSubmit={submit} className="space-y-4">
        {!token ? (
          <>
            <div className="space-y-2">
              <Label htmlFor="reset-email">E-mail</Label>
              <Input
                id="reset-email"
                type="email"
                autoComplete="email"
                value={email}
                onChange={(event) => setEmail(event.target.value)}
                required
              />
            </div>
            <div className="space-y-2">
              <Label htmlFor="reset-code">Código de 6 dígitos</Label>
              <Input
                id="reset-code"
                inputMode="numeric"
                maxLength={6}
                pattern="\d{6}"
                placeholder="000000"
                className="text-center text-lg tracking-[0.4em]"
                value={code}
                onChange={(event) => setCode(event.target.value.replace(/\D/g, "").slice(0, 6))}
                required
              />
            </div>
          </>
        ) : (
          <Alert variant="info">Token de recuperação validado. Defina sua nova senha abaixo.</Alert>
        )}

        <PasswordField id="reset-password" value={password} onChange={setPassword} label="Nova senha" />

        <Button type="submit" className="w-full" size="lg" disabled={loading}>
          {loading ? <Loader2 className="size-4 animate-spin" /> : <KeyRound className="size-4" />}
          Redefinir senha
        </Button>
      </form>

      <p className="text-center text-sm text-muted-foreground">
        <Link href="/login" className="font-medium text-primary hover:underline">
          Voltar ao login
        </Link>
      </p>
    </div>
  );
}
