"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import { CalendarClock, History, Loader2, ShieldCheck } from "lucide-react";
import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { PasswordField } from "@/components/auth/password-field";
import { ApiError, postJson } from "@/lib/client";
import { evaluatePassword } from "@/lib/password-strength";

export function RenewPasswordForm({
  firstName,
  email,
  passwordAgeDays,
  expired,
}: {
  firstName: string;
  email: string;
  passwordAgeDays: number;
  expired: boolean;
}) {
  const router = useRouter();
  const [currentPassword, setCurrentPassword] = React.useState("");
  const [newPassword, setNewPassword] = React.useState("");
  const [loading, setLoading] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);

  const submit = async (event: React.FormEvent) => {
    event.preventDefault();
    setError(null);

    const strength = evaluatePassword(newPassword);
    if (!strength.ok) {
      setError("Senha fraca. " + strength.issues.join(" "));
      return;
    }

    setLoading(true);
    try {
      await postJson("/api/auth/change-password", { currentPassword, newPassword });
      router.replace("/dashboard");
      router.refresh();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Não foi possível renovar a senha.");
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="space-y-6">
      <div>
        <span className="mb-3 inline-flex items-center gap-1.5 rounded-full bg-amber-500/10 px-3 py-1 text-[11px] font-medium text-amber-700 dark:text-amber-300">
          <CalendarClock className="size-3.5" /> Renovação periódica obrigatória
        </span>
        <h1 className="text-2xl font-semibold tracking-tight">Renove sua senha, {firstName}</h1>
        <p className="mt-1.5 text-sm text-muted-foreground">
          {expired
            ? "Sua senha completou 15 dias. Por segurança, o acesso ao dashboard está bloqueado até a renovação."
            : "Você pode antecipar a renovação da senha a qualquer momento."}
        </p>
      </div>

      {expired ? (
        <Alert variant="warning" title="Acesso bloqueado">
          A política de segurança exige uma nova senha a cada 15 dias. O bloqueio vale para páginas e APIs.
        </Alert>
      ) : (
        <Alert variant="info" title={`Senha com ${passwordAgeDays} dia(s) de uso`}>
          A renovação é exigida ao completar 15 dias.
        </Alert>
      )}

      {error ? <Alert variant="destructive">{error}</Alert> : null}

      <form onSubmit={submit} className="space-y-4">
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
          <p className="text-[11px] text-muted-foreground">Conta: {email}</p>
        </div>

        <PasswordField
          id="new-password"
          label="Nova senha"
          value={newPassword}
          onChange={setNewPassword}
          autoComplete="new-password"
        />

        <div className="rounded-xl border bg-muted/40 p-3 text-[11px] text-muted-foreground">
          <p className="flex items-center gap-1.5 font-medium text-foreground">
            <History className="size-3.5" /> Histórico de senhas
          </p>
          <p className="mt-1">Não é permitido reutilizar as 3 últimas senhas. Sessões antigas serão invalidadas.</p>
        </div>

        <Button type="submit" size="lg" className="w-full" disabled={loading}>
          {loading ? <Loader2 className="size-4 animate-spin" /> : <ShieldCheck className="size-4" />}
          Renovar senha e continuar
        </Button>
      </form>
    </div>
  );
}
