"use client";

import * as React from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  ArrowRight,
  Check,
  HandCoins,
  Landmark,
  Loader2,
  LockKeyhole,
  PiggyBank,
  Plus,
  RotateCcw,
  ShieldCheck,
  Wallet,
  X,
} from "lucide-react";
import { Alert } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { ApiError, patchJson } from "@/lib/client";
import type { ReimbursementStatus, Transaction } from "@/lib/types";
import { cn, formatBRL, formatDate } from "@/lib/utils";

export function RefundsPanel({
  initialPocket,
  initialTransactions,
  corporateExpenses,
  monthlyIncome,
}: {
  initialPocket: number;
  initialTransactions: Transaction[];
  corporateExpenses: number;
  monthlyIncome: number;
}) {
  const router = useRouter();
  const [pocket, setPocket] = React.useState(initialPocket);
  const [transactions, setTransactions] = React.useState(initialTransactions);
  const [balanceInput, setBalanceInput] = React.useState(String(initialPocket).replace(".", ","));
  const [savingBalance, setSavingBalance] = React.useState(false);
  const [busyId, setBusyId] = React.useState<string | null>(null);
  const [error, setError] = React.useState<string | null>(null);
  const [notice, setNotice] = React.useState<string | null>(null);

  const pending = transactions.filter((tx) => tx.reimbursementStatus === "PENDING");
  const received = transactions.filter((tx) => tx.reimbursementStatus === "RECEIVED");
  const pendingTotal = pending.reduce((acc, tx) => acc + tx.amount, 0);
  const receivedTotal = received.reduce((acc, tx) => acc + tx.amount, 0);

  const saveBalance = async (event: React.FormEvent) => {
    event.preventDefault();
    setSavingBalance(true);
    setError(null);
    try {
      const value = Number(balanceInput.replace(/\./g, "").replace(",", "."));
      const data = await patchJson<{ balance: number }>("/api/refunds", { balance: value });
      setPocket(data.balance);
      setNotice("Saldo do cofre atualizado.");
      router.refresh();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Não foi possível atualizar o saldo.");
    } finally {
      setSavingBalance(false);
    }
  };

  const updateStatus = async (tx: Transaction, status: ReimbursementStatus, creditPocket: boolean) => {
    setBusyId(tx.id);
    setError(null);
    setNotice(null);
    try {
      const data = await patchJson<{ transaction: Transaction }>(`/api/transactions/${tx.id}`, {
        reimbursementStatus: status,
      });
      setTransactions((list) => list.map((item) => (item.id === tx.id ? data.transaction : item)));

      if (creditPocket) {
        const delta = status === "RECEIVED" && tx.reimbursementStatus !== "RECEIVED"
          ? tx.amount
          : status !== "RECEIVED" && tx.reimbursementStatus === "RECEIVED"
            ? -tx.amount
            : 0;
        if (delta !== 0) {
          const next = Math.max(0, Number((pocket + delta).toFixed(2)));
          const pocketData = await patchJson<{ balance: number }>("/api/refunds", { balance: next });
          setPocket(pocketData.balance);
          setBalanceInput(String(pocketData.balance).replace(".", ","));
        }
      }

      setNotice(
        status === "RECEIVED"
          ? "Reembolso confirmado e creditado no cofre blindado."
          : status === "REJECTED"
            ? "Reembolso marcado como rejeitado."
            : "Lançamento reaberto para análise.",
      );
      router.refresh();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Não foi possível atualizar o reembolso.");
    } finally {
      setBusyId(null);
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <div className="flex items-center gap-2">
            <h1 className="text-2xl font-semibold tracking-tight sm:text-3xl">Reembolsos corporativos</h1>
            <Badge variant="success" className="gap-1">
              <LockKeyhole className="size-3" /> cofre blindado
            </Badge>
          </div>
          <p className="mt-1 text-sm text-muted-foreground">
            Separe gastos de trabalho do orçamento pessoal e proteja o saldo do cheque especial.
          </p>
        </div>
        <Button asChild>
          <Link href="/transacoes?new=1">
            <Plus className="size-4" /> Novo gasto corporativo
          </Link>
        </Button>
      </div>

      <Alert variant="info" title="Por que um cofre separado?">
        Despesas de Uber e viagens fora da RMSP são marcadas automaticamente como reembolsáveis. Ao
        confirmar o recebimento, o valor entra no cofre blindado — e não é absorvido pelo cheque especial
        nem distorce seu fluxo pessoal.
      </Alert>

      {notice ? <Alert variant="success">{notice}</Alert> : null}
      {error ? <Alert variant="destructive">{error}</Alert> : null}

      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <Card className="p-4">
          <div className="flex items-center gap-2 text-[10px] uppercase tracking-wider text-muted-foreground">
            <PiggyBank className="size-3.5 text-emerald-500" /> Saldo blindado
          </div>
          <p className="mt-1.5 text-xl font-semibold text-emerald-600 dark:text-emerald-400">{formatBRL(pocket)}</p>
          <p className="text-[10px] text-muted-foreground">separado da conta corrente</p>
        </Card>
        <Card className="p-4">
          <div className="flex items-center gap-2 text-[10px] uppercase tracking-wider text-muted-foreground">
            <HandCoins className="size-3.5 text-amber-500" /> Pendente de recebimento
          </div>
          <p className="mt-1.5 text-xl font-semibold text-amber-600 dark:text-amber-400">{formatBRL(pendingTotal)}</p>
          <p className="text-[10px] text-muted-foreground">{pending.length} lançamento(s)</p>
        </Card>
        <Card className="p-4">
          <div className="flex items-center gap-2 text-[10px] uppercase tracking-wider text-muted-foreground">
            <Check className="size-3.5 text-emerald-500" /> Reembolsado no histórico
          </div>
          <p className="mt-1.5 text-xl font-semibold">{formatBRL(receivedTotal)}</p>
          <p className="text-[10px] text-muted-foreground">status recebido</p>
        </Card>
        <Card className="p-4">
          <div className="flex items-center gap-2 text-[10px] uppercase tracking-wider text-muted-foreground">
            <Landmark className="size-3.5 text-sky-500" /> Despesas de trabalho (mês)
          </div>
          <p className="mt-1.5 text-xl font-semibold">{formatBRL(corporateExpenses)}</p>
          <p className="text-[10px] text-muted-foreground">
            {monthlyIncome > 0 ? `${((corporateExpenses / monthlyIncome) * 100).toFixed(1)}% da renda` : ""}
          </p>
        </Card>
      </div>

      <div className="grid gap-4 lg:grid-cols-[1.35fr_.65fr]">
        <Card>
          <CardHeader className="flex-row items-center justify-between space-y-0">
            <div>
              <CardTitle>Lançamentos reembolsáveis</CardTitle>
              <CardDescription>Confirme o crédito no cofre ou rejeite o reembolso</CardDescription>
            </div>
            <Badge variant="outline">{transactions.length} registros</Badge>
          </CardHeader>
          <CardContent>
            <div className="scroll-thin overflow-x-auto">
              <table className="w-full min-w-[720px] text-left text-xs">
                <thead>
                  <tr className="border-b text-[10px] uppercase tracking-wider text-muted-foreground">
                    <th className="px-2 py-2 font-medium">Data</th>
                    <th className="px-2 py-2 font-medium">Descrição</th>
                    <th className="px-2 py-2 text-right font-medium">Valor</th>
                    <th className="px-2 py-2 font-medium">Status</th>
                    <th className="px-2 py-2 text-right font-medium">Ações</th>
                  </tr>
                </thead>
                <tbody>
                  {transactions.map((tx) => (
                    <tr key={tx.id} className="border-b border-border/60 last:border-0">
                      <td className="whitespace-nowrap px-2 py-2.5 text-muted-foreground">{formatDate(tx.occurredAt)}</td>
                      <td className="max-w-[260px] px-2 py-2.5">
                        <p className="truncate font-medium">{tx.description}</p>
                        <p className="text-[10px] text-muted-foreground">{tx.category?.name ?? "Sem categoria"}</p>
                      </td>
                      <td className="whitespace-nowrap px-2 py-2.5 text-right font-semibold">{formatBRL(tx.amount)}</td>
                      <td className="px-2 py-2.5">
                        <Badge
                          variant={
                            tx.reimbursementStatus === "PENDING"
                              ? "warning"
                              : tx.reimbursementStatus === "RECEIVED"
                                ? "success"
                                : "destructive"
                          }
                          className="text-[9px]"
                        >
                          {tx.reimbursementStatus === "PENDING"
                            ? "pendente"
                            : tx.reimbursementStatus === "RECEIVED"
                              ? "recebido"
                              : "rejeitado"}
                        </Badge>
                      </td>
                      <td className="whitespace-nowrap px-2 py-2.5 text-right">
                        <div className="inline-flex items-center gap-1">
                          {tx.reimbursementStatus !== "RECEIVED" ? (
                            <Button
                              size="sm"
                              variant="outline"
                              className="h-7 gap-1 text-[10px] text-emerald-700 dark:text-emerald-300"
                              onClick={() => updateStatus(tx, "RECEIVED", true)}
                              disabled={busyId === tx.id}
                            >
                              {busyId === tx.id ? <Loader2 className="size-3 animate-spin" /> : <Check className="size-3" />}
                              Receber
                            </Button>
                          ) : null}
                          {tx.reimbursementStatus !== "REJECTED" ? (
                            <Button
                              size="sm"
                              variant="ghost"
                              className="h-7 gap-1 text-[10px] text-muted-foreground"
                              onClick={() => updateStatus(tx, "REJECTED", true)}
                              disabled={busyId === tx.id}
                            >
                              <X className="size-3" /> Rejeitar
                            </Button>
                          ) : (
                            <Button
                              size="sm"
                              variant="ghost"
                              className="h-7 gap-1 text-[10px] text-muted-foreground"
                              onClick={() => updateStatus(tx, "PENDING", true)}
                              disabled={busyId === tx.id}
                            >
                              <RotateCcw className="size-3" /> Reabrir
                            </Button>
                          )}
                        </div>
                      </td>
                    </tr>
                  ))}
                  {transactions.length === 0 ? (
                    <tr>
                      <td colSpan={5} className="px-2 py-10 text-center text-sm text-muted-foreground">
                        Nenhum lançamento reembolsável. Importe um extrato ou crie um lançamento marcando
                        “despesa reembolsável”.
                      </td>
                    </tr>
                  ) : null}
                </tbody>
              </table>
            </div>
          </CardContent>
        </Card>

        <div className="space-y-4">
          <Card>
            <CardHeader>
              <CardTitle className="flex items-center gap-2">
                <Wallet className="size-4 text-primary" /> Ajustar saldo do cofre
              </CardTitle>
              <CardDescription>Use para conciliar valores recebidos fora do app</CardDescription>
            </CardHeader>
            <CardContent>
              <form onSubmit={saveBalance} className="space-y-3">
                <div className="space-y-2">
                  <Label htmlFor="pocket-balance">Saldo blindado (R$)</Label>
                  <Input
                    id="pocket-balance"
                    inputMode="decimal"
                    value={balanceInput}
                    onChange={(event) => setBalanceInput(event.target.value)}
                  />
                </div>
                <Button type="submit" className="w-full" disabled={savingBalance}>
                  {savingBalance ? <Loader2 className="size-4 animate-spin" /> : <PiggyBank className="size-4" />}
                  Salvar saldo
                </Button>
              </form>
            </CardContent>
          </Card>

          <Card className="border-emerald-500/20 bg-emerald-500/5">
            <CardContent className="p-5">
              <ShieldCheck className="mb-2 size-5 text-emerald-600 dark:text-emerald-400" />
              <p className="text-xs font-semibold">Regra de aprendizado</p>
              <p className="mt-1 text-[11px] leading-relaxed text-muted-foreground">
                Uber e estabelecimentos fora da Região Metropolitana de São Paulo são marcados como
                reembolsáveis automaticamente. O sistema aprende por estabelecimento, sem armazenar PII.
              </p>
              <Button asChild variant="link" size="sm" className="mt-1 px-0">
                <Link href="/manual#reembolsos">
                  Entender a regra <ArrowRight className="size-3.5" />
                </Link>
              </Button>
            </CardContent>
          </Card>
        </div>
      </div>
    </div>
  );
}
