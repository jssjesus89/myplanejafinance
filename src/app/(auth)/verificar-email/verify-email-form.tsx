"use client";

import * as React from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { CheckCircle2, Loader2, MailCheck, RefreshCw, ShieldAlert } from "lucide-react";
import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { ApiError, postJson } from "@/lib/client";

type VerifyResponse = { redirect?: string };

export function VerifyEmailForm({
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
  const router = useRouter();
  const [email, setEmail] = React.useState(initialEmail);
  const [code, setCode] = React.useState(initialCode);
  const [status, setStatus] = React.useState<"idle" | "verifying" | "success" | "error">("idle");
  const [message, setMessage] = React.useState<string | null>(null);
  const [resending, setResending] = React.useState(false);
  const [devCode, setDevCode] = React.useState(isDev ? initialCode : "");
  const attempted = React.useRef(false);

  const verify = React.useCallback(
    async (payload: { token?: string; otp?: string; email?: string }) => {
      setStatus("verifying");
      setMessage(null);
      try {
        const data = await postJson<VerifyResponse>("/api/auth/verify-email", payload);
        setStatus("success");
        setMessage("E-mail confirmado com sucesso. Sua conta está liberada.");
        if (data.redirect) {
          setTimeout(() => router.push(data.redirect as string), 1200);
        }
      } catch (err) {
        setStatus("error");
        setMessage(err instanceof ApiError ? err.message : "Não foi possível validar o código.");
      }
    },
    [router],
  );

  React.useEffect(() => {
    if (token && !attempted.current) {
      attempted.current = true;
      void verify({ token });
    }
  }, [token, verify]);

  const submit = (event: React.FormEvent) => {
    event.preventDefault();
    if (!/^\d{6}$/.test(code)) {
      setStatus("error");
      setMessage("Informe o código de 6 dígitos.");
      return;
    }
    void verify({ otp: code, email });
  };

  const resend = async () => {
    if (!email) return;
    setResending(true);
    setMessage(null);
    try {
      const data = await postJson<{ message?: string; devOtp?: string }>(
        "/api/auth/resend-verification",
        { email },
      );
      setMessage(data.message ?? "Se houver uma conta pendente, enviamos um novo código.");
      if (data.devOtp) setDevCode(data.devOtp);
    } catch (err) {
      setMessage(err instanceof ApiError ? err.message : "Não foi possível reenviar agora.");
    } finally {
      setResending(false);
    }
  };

  if (status === "success") {
    return (
      <div className="space-y-6 text-center">
        <span className="mx-auto flex size-14 items-center justify-center rounded-2xl bg-emerald-500/10 text-emerald-600 dark:text-emerald-400">
          <CheckCircle2 className="size-7" />
        </span>
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">E-mail confirmado</h1>
          <p className="mt-2 text-sm text-muted-foreground">
            Conta liberada. Redirecionando para o login...
          </p>
        </div>
        <Button asChild className="w-full" size="lg">
          <Link href="/login?verified=1">Entrar agora</Link>
        </Button>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight">Valide seu e-mail</h1>
        <p className="mt-1.5 text-sm text-muted-foreground">
          Enviamos um link de uso único (24h) e um código OTP de 6 dígitos. O dashboard permanece
          bloqueado até a confirmação.
        </p>
      </div>

      {isDev ? (
        <Alert variant="warning" title="Ambiente de desenvolvimento">
          Sem serviço de e-mail configurado.{" "}
          {devCode ? (
            <>Use o código <strong className="tracking-[0.2em]">{devCode}</strong> para validar.</>
          ) : (
            <>O código será exibido aqui após o reenvio.</>
          )}
        </Alert>
      ) : null}

      {status === "verifying" ? (
        <Alert variant="info">
          <span className="inline-flex items-center gap-2">
            <Loader2 className="size-4 animate-spin" /> Validando token...
          </span>
        </Alert>
      ) : null}

      {status === "error" && message ? (
        <Alert variant="destructive" title="Validação não concluída">
          {message}
        </Alert>
      ) : null}

      {status !== "error" && message ? <Alert variant="info">{message}</Alert> : null}

      <form onSubmit={submit} className="space-y-4">
        <div className="space-y-2">
          <Label htmlFor="verify-email">E-mail</Label>
          <Input
            id="verify-email"
            type="email"
            autoComplete="email"
            value={email}
            onChange={(event) => setEmail(event.target.value)}
            placeholder="voce@exemplo.com"
            required
          />
        </div>

        <div className="space-y-2">
          <Label htmlFor="otp">Código de 6 dígitos</Label>
          <Input
            id="otp"
            inputMode="numeric"
            autoComplete="one-time-code"
            pattern="\d{6}"
            maxLength={6}
            placeholder="000000"
            className="text-center text-lg tracking-[0.4em]"
            value={code}
            onChange={(event) => setCode(event.target.value.replace(/\D/g, "").slice(0, 6))}
            required
          />
        </div>

        <Button type="submit" size="lg" className="w-full" disabled={status === "verifying"}>
          {status === "verifying" ? <Loader2 className="size-4 animate-spin" /> : <MailCheck className="size-4" />}
          Confirmar e-mail
        </Button>
      </form>

      <div className="flex flex-col gap-3 sm:flex-row">
        <Button type="button" variant="outline" className="flex-1" onClick={resend} disabled={resending || !email}>
          {resending ? <Loader2 className="size-4 animate-spin" /> : <RefreshCw className="size-4" />}
          Reenviar código
        </Button>
        <Button asChild variant="ghost" className="flex-1">
          <Link href="/login">Já validei, entrar</Link>
        </Button>
      </div>

      <div className="rounded-xl border bg-muted/40 p-3 text-[11px] text-muted-foreground">
        <p className="flex items-center gap-1.5 font-medium text-foreground">
          <ShieldAlert className="size-3.5" /> Reenvio limitado por segurança
        </p>
        <p className="mt-1">Máximo de 3 reenvios a cada 15 minutos por e-mail.</p>
      </div>
    </div>
  );
}
