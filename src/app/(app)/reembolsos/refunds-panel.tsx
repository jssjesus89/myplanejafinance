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
import { AmountValue, MoneyColorLegend } from "@/components/ui/amount-value";
import { ApiError, patchJson } from "@/lib/client";
import { useI18n } from "@/lib/i18n/provider";
import type { ReimbursementStatus, Transaction } from "@/lib/types";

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
  const { t, formatDate, formatCurrency, categoryName } = useI18n();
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
      const raw = balanceInput.trim();
      const value = raw.includes(",")
        ? Number(raw.replace(/\./g, "").replace(",", "."))
        : Number(raw);
      const data = await patchJson<{ balance: number }>("/api/refunds", { balance: value });
      setPocket(data.balance);
      setNotice(t("refunds.balanceUpdated"));
      router.refresh();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : t("refunds.balanceError"));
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
          ? t("refunds.statusReceivedNotice")
          : status === "REJECTED"
            ? t("refunds.statusRejectedNotice")
            : t("refunds.statusReopenedNotice"),
      );
      router.refresh();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : t("refunds.statusError"));
    } finally {
      setBusyId(null);
    }
  };

  const statusLabel = (status: ReimbursementStatus | string) =>
    status === "PENDING"
      ? t("refunds.pendingLower")
      : status === "RECEIVED"
        ? t("refunds.receivedLower")
        : t("refunds.rejectedLower");

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <div className="flex items-center gap-2">
            <h1 className="text-2xl font-semibold tracking-tight sm:text-3xl">
              {t("refunds.corporateTitle")}
            </h1>
            <Badge variant="success" className="gap-1">
              <LockKeyhole className="size-3" /> {t("refunds.pocketBadge")}
            </Badge>
          </div>
          <p className="mt-1 text-sm text-muted-foreground">{t("refunds.description")}</p>
        </div>
        <Button asChild>
          <Link href="/transacoes?new=1">
            <Plus className="size-4" /> {t("refunds.newExpense")}
          </Link>
        </Button>
      </div>

      <Alert variant="info" title={t("refunds.whyTitle")}>
        {t("refunds.whyText")}
      </Alert>

      {notice ? <Alert variant="success">{notice}</Alert> : null}
      {error ? <Alert variant="destructive">{error}</Alert> : null}

      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <Card className="p-4">
          <div className="flex items-center gap-2 text-[10px] uppercase tracking-wider text-muted-foreground">
            <PiggyBank className="size-3.5 text-emerald-600" /> {t("refunds.pocketBalance")}
          </div>
          <AmountValue value={pocket} mode="signed" className="mt-1.5 text-xl" />
          <p className="text-[10px] text-muted-foreground">{t("refunds.pocketSeparate")}</p>
        </Card>
        <Card className="p-4">
          <div className="flex items-center gap-2 text-[10px] uppercase tracking-wider text-muted-foreground">
            <HandCoins className="size-3.5 text-amber-500" /> {t("refunds.pendingReceipt")}
          </div>
          <p className="mt-1.5 whitespace-nowrap text-xl font-semibold tabular-nums text-amber-700 dark:text-amber-300">
            {formatCurrency(pendingTotal)}
          </p>
          <p className="text-[10px] text-muted-foreground">
            {t("refunds.entriesCount", { count: pending.length })}
          </p>
        </Card>
        <Card className="p-4">
          <div className="flex items-center gap-2 text-[10px] uppercase tracking-wider text-muted-foreground">
            <Check className="size-3.5 text-emerald-600" /> {t("refunds.reimbursedHistory")}
          </div>
          <AmountValue
            value={receivedTotal}
            transactionType="INCOME"
            className="mt-1.5 text-xl"
          />
          <p className="text-[10px] text-muted-foreground">{t("refunds.statusReceivedHint")}</p>
        </Card>
        <Card className="p-4">
          <div className="flex items-center gap-2 text-[10px] uppercase tracking-wider text-muted-foreground">
            <Landmark className="size-3.5 text-sky-500" /> {t("refunds.workExpensesMonth")}
          </div>
          <AmountValue
            value={corporateExpenses}
            transactionType="EXPENSE"
            className="mt-1.5 text-xl"
          />
          <p className="text-[10px] text-muted-foreground">
            {monthlyIncome > 0
              ? t("refunds.incomeShare", {
                  percent: ((corporateExpenses / monthlyIncome) * 100).toFixed(1),
                })
              : ""}
          </p>
        </Card>
      </div>

      <div className="grid gap-4 lg:grid-cols-[1.35fr_.65fr]">
        <Card>
          <CardHeader className="flex-row items-center justify-between space-y-0">
            <div>
              <CardTitle>{t("refunds.transactionsTitle")}</CardTitle>
              <CardDescription>{t("refunds.reimbursablesDesc")}</CardDescription>
            </div>
            <Badge variant="outline">{t("refunds.records", { count: transactions.length })}</Badge>
          </CardHeader>
          <CardContent>
            <MoneyColorLegend className="mb-2" testId="refunds-money-legend" />
            <div className="scroll-thin overflow-x-auto">
              <table className="w-full min-w-[720px] text-left text-xs">
                <thead>
                  <tr className="border-b text-[10px] uppercase tracking-wider text-muted-foreground">
                    <th className="px-2 py-2 font-medium">{t("common.date")}</th>
                    <th className="px-2 py-2 font-medium">{t("common.description")}</th>
                    <th className="px-2 py-2 text-right font-medium">{t("common.value")}</th>
                    <th className="px-2 py-2 font-medium">{t("common.status")}</th>
                    <th className="px-2 py-2 text-right font-medium">{t("common.actions")}</th>
                  </tr>
                </thead>
                <tbody>
                  {transactions.map((tx) => (
                    <tr key={tx.id} className="border-b border-border/60 last:border-0">
                      <td className="whitespace-nowrap px-2 py-2.5 text-muted-foreground">
                        {formatDate(tx.occurredAt)}
                      </td>
                      <td className="max-w-[260px] px-2 py-2.5">
                        <p className="truncate font-medium">{tx.description}</p>
                        <p className="text-[10px] text-muted-foreground">
                          {tx.category ? categoryName(tx.category) : t("category.menu.none")}
                        </p>
                      </td>
                      <td className="whitespace-nowrap px-2 py-2.5 text-right">
                        <AmountValue
                          value={tx.amount}
                          transactionType={tx.type}
                          className="justify-end text-xs"
                        />
                      </td>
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
                          {statusLabel(tx.reimbursementStatus)}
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
                              {t("refunds.receive")}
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
                              <X className="size-3" /> {t("refunds.reject")}
                            </Button>
                          ) : (
                            <Button
                              size="sm"
                              variant="ghost"
                              className="h-7 gap-1 text-[10px] text-muted-foreground"
                              onClick={() => updateStatus(tx, "PENDING", true)}
                              disabled={busyId === tx.id}
                            >
                              <RotateCcw className="size-3" /> {t("refunds.reopen")}
                            </Button>
                          )}
                        </div>
                      </td>
                    </tr>
                  ))}
                  {transactions.length === 0 ? (
                    <tr>
                      <td colSpan={5} className="px-2 py-10 text-center text-sm text-muted-foreground">
                        {t("refunds.emptyLong")}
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
                <Wallet className="size-4 text-primary" /> {t("refunds.pocketCardTitle")}
              </CardTitle>
              <CardDescription>{t("refunds.pocketCardDesc")}</CardDescription>
            </CardHeader>
            <CardContent>
              <form onSubmit={saveBalance} className="space-y-3">
                <div className="space-y-2">
                  <Label htmlFor="pocket-balance">{t("refunds.pocketBalanceLabel")}</Label>
                  <Input
                    id="pocket-balance"
                    inputMode="decimal"
                    value={balanceInput}
                    onChange={(event) => setBalanceInput(event.target.value)}
                  />
                </div>
                <Button type="submit" className="w-full" disabled={savingBalance}>
                  {savingBalance ? <Loader2 className="size-4 animate-spin" /> : <PiggyBank className="size-4" />}
                  {t("refunds.saveBalance")}
                </Button>
              </form>
            </CardContent>
          </Card>

          <Card className="border-emerald-500/20 bg-emerald-500/5">
            <CardContent className="p-5">
              <ShieldCheck className="mb-2 size-5 text-emerald-600 dark:text-emerald-400" />
              <p className="text-xs font-semibold">{t("refunds.learningTitle")}</p>
              <p className="mt-1 text-[11px] leading-relaxed text-muted-foreground">
                {t("refunds.learningText")}
              </p>
              <Button asChild variant="link" size="sm" className="mt-1 px-0">
                <Link href="/manual#reembolsos">
                  {t("refunds.learnMore")} <ArrowRight className="size-3.5" />
                </Link>
              </Button>
            </CardContent>
          </Card>
        </div>
      </div>
    </div>
  );
}
