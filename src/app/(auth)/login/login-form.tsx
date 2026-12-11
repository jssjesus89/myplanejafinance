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

type LoginResponse = {
  redirect?: string;
  message?: string;
};

export function LoginForm({ verified, reset, next }: { verified: boolean; reset: boolean; next: string }) {
  const router = useRouter();
  const [email, setEmail] = React.useState("");
  const [password, setPassword] = React.useState("");
  const [totp, setTotp] = React.useState("");
  const [recoveryCode, setRecoveryCode] = React.useState("");
  const [showTotp, setShowTotp] = React.useState(false);
  const [useRecovery, setUseRecovery] = React.useState(false);
  const [loading, setLoading] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);
  const [notice, setNotice] = React.useState<string | null>(null);

  const submit = async (event?: React.FormEvent) => {
    event?.preventDefault();
    setError(null);
    setNotice(null);
    setLoading(true);
    try {
      const data = await postJson<LoginResponse>("/api/auth/login", {
        email,
        password,
        ...(useRecovery && recoveryCode ? { recoveryCode } : totp ? { totp } : {}),
      });
      const target = data.redirect ?? (next.startsWith("/") ? next : "/dashboard");
      setNotice(data.message ?? "Login realizado.");
      router.replace(target);
      router.refresh();
    } catch (err) {
      if (err instanceof ApiError) {
        if (err.code === "TOTP_REQUIRED") {
          setShowTotp(true);
          setError("Este dispositivo exige autenticação em dois fatores.");
        } else if (err.code === "EMAIL_UNVERIFIED") {
          const target = typeof err.data.redirect === "string" ? err.data.redirect : "/verificar-email";
          router.push(target);
        } else {
          setError(err.message);
        }
      } else {
        setError("Falha de conexão. Tente novamente.");
      }
    } finally {
      setLoading(false);
    }
  };

  const loginDemo = async () => {
    setEmail("demo@consultor.finance");
    setPassword("Demo@12345");
    setError(null);
    setLoading(true);
    try {
      const data = await postJson<LoginResponse>("/api/auth/login", {
        email: "demo@consultor.finance",
        password: "Demo@12345",
      });
      router.replace(data.redirect ?? "/dashboard");
      router.refresh();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Falha ao abrir a conta demo.");
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight">Acessar sua conta</h1>
        <p className="mt-1.5 text-sm text-muted-foreground">
          Entre para acompanhar seu dashboard, câmbio e investimentos.
        </p>
      </div>

      {verified ? (
        <Alert variant="success" title="E-mail confirmado">
          Sua conta foi liberada. Faça login para continuar.
        </Alert>
      ) : null}
      {reset ? (
        <Alert variant="success" title="Senha redefinida">
          Todas as sessões anteriores foram invalidadas. Entre com a nova senha.
        </Alert>
      ) : null}
      {notice ? <Alert variant="success">{notice}</Alert> : null}
      {error ? (
        <Alert variant="destructive" title="Não foi possível entrar">
          {error}
        </Alert>
      ) : null}

      <form onSubmit={submit} className="space-y-4">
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
        </div>

        <div className="space-y-2">
          <div className="flex items-center justify-between">
            <Label htmlFor="password">Senha</Label>
            <Link href="/recuperar-senha" className="text-xs font-medium text-primary hover:underline">
              Esqueci minha senha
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
              <Label htmlFor="recoveryCode">Código de recuperação</Label>
              <Input
                id="recoveryCode"
                autoComplete="one-time-code"
                placeholder="XXXXX-XXXXX"
                value={recoveryCode}
                onChange={(event) => setRecoveryCode(event.target.value.toUpperCase())}
                autoFocus
              />
              <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-muted-foreground">
                <span>Cada código funciona uma única vez.</span>
                <button
                  type="button"
                  onClick={() => setUseRecovery(false)}
                  className="underline-offset-4 hover:text-foreground hover:underline"
                >
                  Usar autenticador
                </button>
              </div>
            </div>
          ) : (
            <div className="space-y-2">
              <Label htmlFor="totp">Código 2FA</Label>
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
                <span>Código de 6 dígitos do seu autenticador.</span>
                <button
                  type="button"
                  onClick={() => setUseRecovery(true)}
                  className="underline-offset-4 hover:text-foreground hover:underline"
                >
                  Usar código de recuperação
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
            Usar código 2FA
          </button>
        )}

        <Button type="submit" className="w-full" size="lg" disabled={loading}>
          {loading ? <Loader2 className="size-4 animate-spin" /> : <ArrowRight className="size-4" />}
          {loading ? "Entrando..." : "Entrar"}
        </Button>
      </form>

      <div className="relative">
        <div className="absolute inset-0 flex items-center">
          <span className="w-full border-t" />
        </div>
        <div className="relative flex justify-center text-[10px] uppercase tracking-wider">
          <span className="bg-background px-2 text-muted-foreground">ou</span>
        </div>
      </div>

      <Button type="button" variant="outline" className="w-full" onClick={loginDemo} disabled={loading}>
        <Sparkles className="size-4" /> Entrar na conta de demonstração
      </Button>

      <div className="rounded-xl border border-emerald-500/20 bg-emerald-500/5 p-3 text-[11px] leading-relaxed text-emerald-800 dark:text-emerald-200">
        <p className="font-medium">Acesso demo</p>
        <p className="mt-0.5">
          <code>demo@consultor.finance</code> · <code>Demo@12345</code>
        </p>
      </div>

      <p className="text-center text-sm text-muted-foreground">
        Ainda não tem conta?{" "}
        <Link href="/cadastro" className="font-medium text-primary hover:underline">
          Criar conta
        </Link>
      </p>

      <Alert variant="info" className="text-[11px]">
        <span className="inline-flex items-center gap-1.5">
          <ShieldCheck className="size-3.5" /> Sessão de 15 dias · senha com renovação a cada 15 dias.
        </span>
      </Alert>
    </div>
  );
}
