"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import {
  BriefcaseBusiness,
  Check,
  Download,
  FileText,
  HandCoins,
  Link2,
  Loader2,
  PiggyBank,
  Percent,
  RefreshCw,
  Wallet,
} from "lucide-react";
import { Alert } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Dialog } from "@/components/ui/dialog";
import { CategoryChart } from "@/components/charts/category-chart";
import {
  CategoryEditToast,
  CategoryMenu,
  useCategoryQuickEdit,
} from "@/components/category-picker";
import { ApiError, patchJson } from "@/lib/client";
import { sanitizeDescription } from "@/lib/sanitizer";
import { PAYMENT_METHOD_DESCRIPTIONS, paymentMethodLabel } from "@/lib/finance/payment-method";
import {
  buildReimbursementCsv,
  buildWorkExpensesSummary,
  paymentMethodForTransaction,
  reimbursementCreditCandidates,
} from "@/lib/finance/work-expenses";
import type { Category, ReimbursementStatus, Transaction } from "@/lib/types";
import { cn, formatBRL, formatDate, formatPercent } from "@/lib/utils";

type Override = {
  isReimbursable?: boolean;
  reimbursementStatus?: ReimbursementStatus;
  notes?: string | null;
};

const round2 = (value: number) => Number(value.toFixed(2));

function escapeHtml(value: string) {
  return String(value ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function anonymizedDescription(description: string) {
  const sanitized = sanitizeDescription(description, { transactionContext: false }).text;
  return sanitized || description;
}

export function WorkExpensesPanel({
  periodTransactions,
  allTransactions,
  refundPocket,
  periodLabel,
  categories,
}: {
  periodTransactions: Transaction[];
  allTransactions: Transaction[];
  refundPocket: number;
  periodLabel: string;
  categories: Category[];
}) {
  const router = useRouter();
  const categoryEdit = useCategoryQuickEdit({ transactions: periodTransactions });
  const [overrides, setOverrides] = React.useState<Record<string, Override>>({});
  const [pocket, setPocket] = React.useState(refundPocket);
  const [busyId, setBusyId] = React.useState<string | null>(null);
  const [error, setError] = React.useState<string | null>(null);
  const [notice, setNotice] = React.useState<string | null>(null);
  const [exportOpen, setExportOpen] = React.useState(false);
  const [linkOpen, setLinkOpen] = React.useState(false);
  const [selectedCreditId, setSelectedCreditId] = React.useState<string>("");
  const [selectedExpenseIds, setSelectedExpenseIds] = React.useState<string[]>([]);
  const [linking, setLinking] = React.useState(false);

  React.useEffect(() => {
    setOverrides((current) => {
      let changed = false;
      const next = { ...current };
      for (const transaction of periodTransactions) {
        const override = next[transaction.id];
        if (!override) continue;
        const scopeMatches =
          override.isReimbursable === undefined ||
          transaction.isReimbursable === override.isReimbursable;
        const statusMatches =
          override.reimbursementStatus === undefined ||
          transaction.reimbursementStatus === override.reimbursementStatus;
        const notesMatches =
          override.notes === undefined || (transaction.notes ?? null) === (override.notes ?? null);
        if (scopeMatches && statusMatches && notesMatches) {
          delete next[transaction.id];
          changed = true;
        }
      }
      return changed ? next : current;
    });
  }, [periodTransactions]);

  React.useEffect(() => {
    setPocket(refundPocket);
  }, [refundPocket]);

  const applyOverrides = React.useCallback(
    (list: Transaction[]) =>
      list.map((transaction) => {
        const override = overrides[transaction.id];
        return override ? { ...transaction, ...override } : transaction;
      }),
    [overrides],
  );

  const mergedPeriod = React.useMemo(
    () => applyOverrides(categoryEdit.merged),
    [applyOverrides, categoryEdit.merged],
  );
  const mergedAll = React.useMemo(
    () => applyOverrides(allTransactions),
    [applyOverrides, allTransactions],
  );

  const summary = React.useMemo(() => buildWorkExpensesSummary(mergedPeriod), [mergedPeriod]);
  const workTransactions = summary.transactions;
  const chartData = summary.byCategory.map((item) => ({
    name: item.name,
    value: item.value,
    color: item.color ?? "#94a3b8",
  }));

  const creditCandidates = React.useMemo(
    () => reimbursementCreditCandidates(mergedAll),
    [mergedAll],
  );
  const creditsWithAvailability = React.useMemo(
    () =>
      creditCandidates
        .map((credit) => {
          const marker = `Reembolso vinculado ao crédito ${credit.id}`;
          const used = mergedAll
            .filter(
              (transaction) =>
                transaction.isReimbursable &&
                transaction.reimbursementStatus === "RECEIVED" &&
                (transaction.notes ?? "").includes(marker),
            )
            .reduce((acc, transaction) => acc + transaction.amount, 0);
          return { credit, available: round2(Math.max(0, credit.amount - used)) };
        })
        .filter((item) => item.available > 0.005),
    [creditCandidates, mergedAll],
  );
  const pendingWork = workTransactions.filter(
    (transaction) => transaction.reimbursementStatus === "PENDING",
  );
  const selectedCredit =
    creditsWithAvailability.find((item) => item.credit.id === selectedCreditId) ??
    creditsWithAvailability[0] ??
    null;
  const selectedTotal = round2(
    pendingWork
      .filter((transaction) => selectedExpenseIds.includes(transaction.id))
      .reduce((acc, transaction) => acc + transaction.amount, 0),
  );

  React.useEffect(() => {
    if (!linkOpen) return;
    if (!creditsWithAvailability.some((item) => item.credit.id === selectedCreditId)) {
      setSelectedCreditId(creditsWithAvailability[0]?.credit.id ?? "");
    }
  }, [linkOpen, creditsWithAvailability, selectedCreditId]);

  const adjustPocket = async (delta: number) => {
    if (!delta) return;
    const next = round2(Math.max(0, pocket + delta));
    const data = await patchJson<{ balance: number }>("/api/refunds", { balance: next });
    setPocket(data.balance);
  };

  const confirmReceipt = async (transaction: Transaction) => {
    setBusyId(transaction.id);
    setError(null);
    setNotice(null);
    try {
      await patchJson(`/api/transactions/${transaction.id}`, {
        reimbursementStatus: "RECEIVED",
      });
      if (transaction.reimbursementStatus !== "RECEIVED") {
        await adjustPocket(transaction.amount);
      }
      setOverrides((current) => ({
        ...current,
        [transaction.id]: {
          ...current[transaction.id],
          isReimbursable: true,
          reimbursementStatus: "RECEIVED",
        },
      }));
      setNotice(`Recebimento de ${formatBRL(transaction.amount)} confirmado e creditado no cofre.`);
      router.refresh();
    } catch (err) {
      setError(
        err instanceof ApiError ? err.message : "Não foi possível confirmar o recebimento.",
      );
    } finally {
      setBusyId(null);
    }
  };

  const toggleToPersonal = async (transaction: Transaction) => {
    setBusyId(transaction.id);
    setError(null);
    setNotice(null);
    try {
      await patchJson(`/api/transactions/${transaction.id}`, {
        isReimbursable: false,
        reimbursementStatus: "NONE",
      });
      if (transaction.reimbursementStatus === "RECEIVED") {
        await adjustPocket(-transaction.amount);
      }
      setOverrides((current) => ({
        ...current,
        [transaction.id]: {
          ...current[transaction.id],
          isReimbursable: false,
          reimbursementStatus: "NONE",
        },
      }));
      setNotice("Despesa reclassificada como Pessoal.");
      router.refresh();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Não foi possível reclassificar a despesa.");
    } finally {
      setBusyId(null);
    }
  };

  const selectedRowsForExport = React.useMemo(
    () =>
      workTransactions.map((transaction) => ({
        ...transaction,
        description: anonymizedDescription(transaction.description),
      })),
    [workTransactions],
  );

  const downloadCsv = () => {
    const csv = buildReimbursementCsv(selectedRowsForExport, { periodLabel });
    const blob = new Blob([`\uFEFF${csv}`], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement("a");
    anchor.href = url;
    anchor.download = `relatorio-reembolso-${periodLabel
      .normalize("NFD")
      .replace(/[\u0300-\u036f]/g, "")
      .replace(/[^a-zA-Z0-9]+/g, "-")
      .toLowerCase()}.csv`;
    document.body.appendChild(anchor);
    anchor.click();
    anchor.remove();
    URL.revokeObjectURL(url);
  };

  const openPdfReport = () => {
    const win = window.open("", "_blank", "width=920,height=720");
    if (!win) {
      setError("Permita janelas pop-up para gerar o relatório em PDF.");
      return;
    }
    const rowsHtml = selectedRowsForExport
      .map((transaction) => {
        const method = paymentMethodForTransaction(transaction);
        const status =
          transaction.reimbursementStatus === "RECEIVED"
            ? "Recebido"
            : transaction.reimbursementStatus === "REJECTED"
              ? "Rejeitado"
              : "Pendente";
        return `<tr>
          <td>${escapeHtml(formatDate(transaction.occurredAt))}</td>
          <td>${escapeHtml(transaction.description)}</td>
          <td>${escapeHtml(transaction.category?.name ?? "Sem categoria")}</td>
          <td>${escapeHtml(paymentMethodLabel(method))}</td>
          <td>${escapeHtml(status)}</td>
          <td class="num">${escapeHtml(formatBRL(transaction.amount))}</td>
        </tr>`;
      })
      .join("");
    const html = `<!doctype html><html lang="pt-BR"><head><meta charset="utf-8" />
      <title>Relatório de Reembolso (anonimizado)</title>
      <style>
        body { font-family: Arial, Helvetica, sans-serif; margin: 32px; color: #0f172a; }
        h1 { font-size: 18px; margin: 0 0 4px; }
        p { font-size: 11px; color: #475569; margin: 4px 0; }
        table { width: 100%; border-collapse: collapse; margin-top: 16px; font-size: 11px; }
        th, td { border-bottom: 1px solid #e2e8f0; padding: 6px 8px; text-align: left; }
        th { background: #f1f5f9; text-transform: uppercase; font-size: 9px; letter-spacing: .04em; }
        .num { text-align: right; white-space: nowrap; }
        tfoot td { font-weight: bold; }
        .note { margin-top: 18px; font-size: 10px; color: #64748b; }
      </style></head><body>
      <h1>Relatório de Reembolso — Despesas de Trabalho</h1>
      <p>Período: ${escapeHtml(periodLabel)} · Gerado em ${escapeHtml(new Date().toLocaleString("pt-BR"))}</p>
      <p>Documento anonimizado para prestação de contas: sem nome, e-mail, CPF, conta ou identificadores pessoais.</p>
      <table>
        <thead><tr><th>Data</th><th>Estabelecimento</th><th>Categoria</th><th>Forma de pagamento</th><th>Status</th><th class="num">Valor</th></tr></thead>
        <tbody>${rowsHtml || '<tr><td colspan="6">Nenhuma despesa de trabalho no período.</td></tr>'}</tbody>
        <tfoot>
          <tr><td colspan="5">Total</td><td class="num">${escapeHtml(formatBRL(summary.total))}</td></tr>
          <tr><td colspan="5">Pendente</td><td class="num">${escapeHtml(formatBRL(summary.pending))}</td></tr>
          <tr><td colspan="5">Recebido</td><td class="num">${escapeHtml(formatBRL(summary.received))}</td></tr>
        </tfoot>
      </table>
      <p class="note">Relatório gerado localmente pelo Consultor Financeiro. Nenhum dado pessoal foi incluído.</p>
      </body></html>`;
    win.document.open();
    win.document.write(html);
    win.document.close();
    win.focus();
    setTimeout(() => {
      try {
        win.print();
      } catch {
        // Alguns navegadores bloqueiam print automático; o usuário pode usar Ctrl+P.
      }
    }, 250);
  };

  const toggleExpenseSelection = (id: string) => {
    setSelectedExpenseIds((current) =>
      current.includes(id) ? current.filter((item) => item !== id) : [...current, id],
    );
  };

  const linkReimbursement = async () => {
    if (!selectedCredit) return;
    if (selectedExpenseIds.length === 0) return;
    if (selectedTotal > selectedCredit.available + 0.005) {
      setError("O valor selecionado excede o crédito disponível.");
      return;
    }
    setLinking(true);
    setError(null);
    setNotice(null);
    try {
      const marker = `Reembolso vinculado ao crédito ${selectedCredit.credit.id}`;
      for (const id of selectedExpenseIds) {
        await patchJson(`/api/transactions/${id}`, {
          reimbursementStatus: "RECEIVED",
          notes: marker,
        });
      }
      await adjustPocket(selectedTotal);
      setOverrides((current) => {
        const next = { ...current };
        for (const id of selectedExpenseIds) {
          next[id] = {
            ...next[id],
            isReimbursable: true,
            reimbursementStatus: "RECEIVED",
            notes: marker,
          };
        }
        return next;
      });
      setNotice(
        `Reembolso de ${formatBRL(selectedTotal)} vinculado ao crédito de ${formatBRL(
          selectedCredit.credit.amount,
        )} e creditado no cofre.`,
      );
      setLinkOpen(false);
      setSelectedExpenseIds([]);
      router.refresh();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Não foi possível vincular o reembolso.");
    } finally {
      setLinking(false);
    }
  };

  return (
    <div className="space-y-4" data-testid="work-expenses-panel">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h2 className="text-xl font-semibold tracking-tight">Despesas de trabalho</h2>
          <p className="mt-1 text-sm text-muted-foreground">
            Gastos corporativos do período {periodLabel.toLowerCase()}, reembolsos e prestação de contas.
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Button
            type="button"
            variant="outline"
            size="sm"
            className="gap-1.5"
            onClick={() => setExportOpen(true)}
            data-testid="work-export-button"
          >
            <Download className="size-3.5" /> Exportar Relatório de Reembolso (CSV/PDF)
          </Button>
          <Button
            type="button"
            size="sm"
            className="gap-1.5"
            onClick={() => {
              setError(null);
              setNotice(null);
              setSelectedExpenseIds([]);
              setLinkOpen(true);
            }}
            data-testid="work-link-button"
          >
            <Link2 className="size-3.5" /> Vincular Reembolso Recebido
          </Button>
        </div>
      </div>

      {error ? <Alert variant="destructive">{error}</Alert> : null}
      {notice ? <Alert variant="success">{notice}</Alert> : null}

      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <Card className="p-4" data-testid="work-total">
          <div className="flex items-center gap-2 text-[10px] uppercase tracking-wider text-muted-foreground">
            <BriefcaseBusiness className="size-3.5 text-primary" /> Total de despesas de trabalho
          </div>
          <p className="mt-1.5 text-xl font-semibold">{formatBRL(summary.total)}</p>
          <p className="text-[10px] text-muted-foreground">
            {summary.transactions.length} lançamento(s) no período
          </p>
        </Card>
        <Card className="p-4" data-testid="work-pending">
          <div className="flex items-center gap-2 text-[10px] uppercase tracking-wider text-muted-foreground">
            <HandCoins className="size-3.5 text-amber-500" /> A receber (pendentes)
          </div>
          <p className="mt-1.5 text-xl font-semibold text-amber-600 dark:text-amber-400">
            {formatBRL(summary.pending)}
          </p>
          <p className="text-[10px] text-muted-foreground">{summary.pendingCount} pendente(s)</p>
        </Card>
        <Card className="p-4" data-testid="work-received">
          <div className="flex items-center gap-2 text-[10px] uppercase tracking-wider text-muted-foreground">
            <PiggyBank className="size-3.5 text-emerald-500" /> Já reembolsado (cofre)
          </div>
          <p className="mt-1.5 text-xl font-semibold text-emerald-600 dark:text-emerald-400">
            {formatBRL(summary.received)}
          </p>
          <p className="text-[10px] text-muted-foreground">
            Cofre blindado: {formatBRL(pocket)}
          </p>
        </Card>
        <Card className="p-4" data-testid="work-share">
          <div className="flex items-center gap-2 text-[10px] uppercase tracking-wider text-muted-foreground">
            <Percent className="size-3.5 text-sky-500" /> % sobre os gastos totais
          </div>
          <p className="mt-1.5 text-xl font-semibold">{formatPercent(summary.shareOfExpenses)}</p>
          <p className="text-[10px] text-muted-foreground">
            de {formatBRL(summary.totalExpensesInPeriod)} em gastos no período
          </p>
        </Card>
      </div>

      <div className="grid gap-4 lg:grid-cols-[1.1fr_.9fr]">
        <Card>
          <CardHeader className="flex-row items-start justify-between space-y-0">
            <div>
              <CardTitle className="text-base">Despesas de trabalho por categoria</CardTitle>
              <CardDescription>Distribuição das despesas reembolsáveis no período</CardDescription>
            </div>
            <Badge variant="outline">{periodLabel}</Badge>
          </CardHeader>
          <CardContent>
            <CategoryChart data={chartData} />
          </CardContent>
        </Card>
        <Card>
          <CardHeader className="pb-2">
            <CardTitle className="text-base">Despesas de trabalho por forma de pagamento</CardTitle>
            <CardDescription>Como os gastos corporativos foram pagos</CardDescription>
          </CardHeader>
          <CardContent>
            {summary.byPaymentMethod.length === 0 ? (
              <p className="flex h-56 items-center justify-center text-sm text-muted-foreground">
                Nenhuma despesa de trabalho no período.
              </p>
            ) : (
              <div className="space-y-3" data-testid="work-payment-methods">
                {summary.byPaymentMethod.map((item) => (
                  <div key={item.method} data-testid={`work-method-${item.method}`}>
                    <div className="flex items-center justify-between gap-2 text-[11px]">
                      <span className="inline-flex items-center gap-1.5 font-medium">
                        <Wallet className="size-3 text-muted-foreground" />
                        {item.label}
                      </span>
                      <span className="text-muted-foreground">
                        {formatBRL(item.value)} · {formatPercent(item.share, 0)}
                      </span>
                    </div>
                    <div className="mt-1 h-2 overflow-hidden rounded-full bg-muted">
                      <div
                        className="h-full rounded-full bg-primary"
                        style={{ width: `${Math.max(2, item.share * 100)}%` }}
                      />
                    </div>
                  </div>
                ))}
              </div>
            )}
          </CardContent>
        </Card>
      </div>

      <Card>
        <CardHeader className="flex-row items-start justify-between space-y-0">
          <div>
            <CardTitle>Despesas de trabalho detalhadas</CardTitle>
            <CardDescription>
              Data, estabelecimento, categoria, forma de pagamento, escopo e status do reembolso.
            </CardDescription>
          </div>
          <Badge variant="outline">{workTransactions.length} lançamento(s)</Badge>
        </CardHeader>
        <CardContent>
          <div className="scroll-thin max-h-[520px] overflow-auto rounded-xl border">
            <table className="w-full min-w-[980px] text-left text-xs">
              <thead className="sticky top-0 bg-muted/90 backdrop-blur">
                <tr className="text-[10px] uppercase tracking-wider text-muted-foreground">
                  <th className="px-3 py-2.5 font-medium">Data</th>
                  <th className="px-3 py-2.5 font-medium">Estabelecimento</th>
                  <th className="px-3 py-2.5 font-medium">Categoria</th>
                  <th className="px-3 py-2.5 font-medium">Forma de pagamento</th>
                  <th className="px-3 py-2.5 font-medium">Profissional / Pessoal</th>
                  <th className="px-3 py-2.5 font-medium">Status do reembolso</th>
                  <th className="px-3 py-2.5 text-right font-medium">Valor</th>
                </tr>
              </thead>
              <tbody>
                {workTransactions.map((transaction) => {
                  const method = paymentMethodForTransaction(transaction);
                  const busy = busyId === transaction.id;
                  return (
                    <tr key={transaction.id} className="border-t" data-testid={`work-row-${transaction.id}`}>
                      <td className="whitespace-nowrap px-3 py-2.5 text-muted-foreground">
                        {formatDate(transaction.occurredAt)}
                      </td>
                      <td className="max-w-[240px] px-3 py-2.5">
                        <p className="truncate font-medium">{transaction.description}</p>
                        {transaction.merchant ? (
                          <p className="truncate text-[10px] text-muted-foreground">
                            {transaction.merchant}
                          </p>
                        ) : null}
                      </td>
                      <td className="whitespace-nowrap px-3 py-2.5">
                        <CategoryMenu
                          categories={categories}
                          value={transaction.category}
                          onSelect={(category) => categoryEdit.reassign(transaction, category)}
                          testId={`work-category-${transaction.id}`}
                          transactionType={transaction.type}
                        />
                      </td>
                      <td className="whitespace-nowrap px-3 py-2.5">
                        <Badge variant="outline" title={PAYMENT_METHOD_DESCRIPTIONS[method]}>
                          {paymentMethodLabel(method)}
                        </Badge>
                      </td>
                      <td className="px-3 py-2.5">
                        <button
                          type="button"
                          onClick={() => void toggleToPersonal(transaction)}
                          disabled={busy}
                          data-testid={`work-personal-toggle-${transaction.id}`}
                          aria-label={`Marcar ${transaction.description} como Pessoal`}
                          title="Clique para reclassificar como Pessoal"
                          className="disabled:opacity-60"
                        >
                          <Badge variant="warning" className="cursor-pointer">
                            {busy ? (
                              <Loader2 className="size-3 animate-spin" />
                            ) : (
                              <BriefcaseBusiness className="size-3" />
                            )}
                            Profissional
                          </Badge>
                        </button>
                      </td>
                      <td className="px-3 py-2.5">
                        {transaction.reimbursementStatus === "RECEIVED" ? (
                          <Badge variant="success">
                            <Check className="size-3" /> Recebido
                          </Badge>
                        ) : transaction.reimbursementStatus === "REJECTED" ? (
                          <Badge variant="destructive">Rejeitado</Badge>
                        ) : (
                          <div className="flex items-center gap-2">
                            <Badge variant="warning">Pendente</Badge>
                            <Button
                              type="button"
                              size="sm"
                              variant="outline"
                              className="h-7 gap-1 text-[10px] text-emerald-700 dark:text-emerald-300"
                              onClick={() => void confirmReceipt(transaction)}
                              disabled={busy}
                              data-testid={`confirm-receipt-${transaction.id}`}
                            >
                              {busy ? (
                                <Loader2 className="size-3 animate-spin" />
                              ) : (
                                <Check className="size-3" />
                              )}
                              Confirmar recebimento
                            </Button>
                          </div>
                        )}
                      </td>
                      <td className="whitespace-nowrap px-3 py-2.5 text-right font-semibold">
                        {formatBRL(transaction.amount)}
                      </td>
                    </tr>
                  );
                })}
                {workTransactions.length === 0 ? (
                  <tr>
                    <td colSpan={7} className="px-3 py-10 text-center text-sm text-muted-foreground">
                      Nenhuma despesa de trabalho no período selecionado. Marque lançamentos como
                      Profissional no detalhamento de categorias ou importe um extrato/fatura.
                    </td>
                  </tr>
                ) : null}
              </tbody>
              <tfoot className="sticky bottom-0 bg-muted/95 backdrop-blur">
                <tr className="border-t text-[11px]">
                  <td colSpan={6} className="px-3 py-2.5 font-medium">
                    Total de despesas de trabalho no período
                  </td>
                  <td className="px-3 py-2.5 text-right font-semibold">
                    {formatBRL(summary.total)}
                  </td>
                </tr>
              </tfoot>
            </table>
          </div>
        </CardContent>
      </Card>

      <Dialog
        open={exportOpen}
        onOpenChange={setExportOpen}
        title="Exportar Relatório de Reembolso (CSV/PDF)"
        description="Documento anonimizado para prestação de contas na empresa — sem nome, e-mail, CPF, conta ou identificadores pessoais."
      >
        <div className="space-y-4">
          <div className="grid gap-2 sm:grid-cols-3">
            <div className="rounded-xl border bg-muted/20 p-3">
              <p className="text-[10px] uppercase tracking-wider text-muted-foreground">
                Lançamentos
              </p>
              <p className="mt-1 text-sm font-semibold">{workTransactions.length}</p>
            </div>
            <div className="rounded-xl border bg-muted/20 p-3">
              <p className="text-[10px] uppercase tracking-wider text-muted-foreground">Total</p>
              <p className="mt-1 text-sm font-semibold">{formatBRL(summary.total)}</p>
            </div>
            <div className="rounded-xl border bg-muted/20 p-3">
              <p className="text-[10px] uppercase tracking-wider text-muted-foreground">
                Pendente / Recebido
              </p>
              <p className="mt-1 text-sm font-semibold">
                {formatBRL(summary.pending)} / {formatBRL(summary.received)}
              </p>
            </div>
          </div>
          <p className="text-[11px] leading-relaxed text-muted-foreground">
            Período: <strong>{periodLabel}</strong>. O CSV inclui as mesmas colunas da tabela; o PDF
            abre uma versão para impressão/salvar como PDF. Nenhum dado pessoal do titular ou da
            conta é incluído.
          </p>
          <div className="flex flex-wrap justify-end gap-2">
            <Button type="button" variant="outline" onClick={downloadCsv} data-testid="work-download-csv">
              <Download className="size-4" /> Baixar CSV
            </Button>
            <Button type="button" onClick={openPdfReport} data-testid="work-download-pdf">
              <FileText className="size-4" /> Gerar PDF
            </Button>
          </div>
        </div>
      </Dialog>

      <Dialog
        open={linkOpen}
        onOpenChange={setLinkOpen}
        title="Vincular Reembolso Recebido"
        description="Dê baixa em despesas pendentes usando créditos do empregador identificados no extrato."
        className="sm:max-w-2xl"
      >
        <div className="space-y-4">
          {error ? <Alert variant="destructive">{error}</Alert> : null}
          <div>
            <p className="mb-1.5 text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
              1. Crédito recebido no extrato
            </p>
            {creditsWithAvailability.length === 0 ? (
              <p className="rounded-xl border bg-muted/20 p-3 text-[11px] text-muted-foreground">
                Nenhum crédito de reembolso disponível. Importe o extrato bancário para identificar
                créditos do empregador (Pix/TED) que não sejam folha de pagamento.
              </p>
            ) : (
              <div className="scroll-thin max-h-[180px] space-y-1.5 overflow-auto rounded-xl border p-2">
                {creditsWithAvailability.map(({ credit, available }) => (
                  <label
                    key={credit.id}
                    className={cn(
                      "flex cursor-pointer items-center justify-between gap-2 rounded-lg border px-2.5 py-2 text-[11px] transition",
                      selectedCredit?.credit.id === credit.id
                        ? "border-primary bg-primary/5"
                        : "border-transparent hover:bg-muted/40",
                    )}
                    data-testid={`credit-option-${credit.id}`}
                  >
                    <span className="inline-flex items-center gap-2">
                      <input
                        type="radio"
                        name="reimbursement-credit"
                        checked={selectedCredit?.credit.id === credit.id}
                        onChange={() => setSelectedCreditId(credit.id)}
                        className="accent-primary"
                      />
                      <span>
                        <span className="block font-medium">{credit.description}</span>
                        <span className="text-[10px] text-muted-foreground">
                          {formatDate(credit.occurredAt)} · disponível {formatBRL(available)} de{" "}
                          {formatBRL(credit.amount)}
                        </span>
                      </span>
                    </span>
                    <span className="font-semibold">{formatBRL(credit.amount)}</span>
                  </label>
                ))}
              </div>
            )}
          </div>

          <div>
            <p className="mb-1.5 text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
              2. Despesas pendentes para dar baixa
            </p>
            {pendingWork.length === 0 ? (
              <p className="rounded-xl border bg-muted/20 p-3 text-[11px] text-muted-foreground">
                Nenhuma despesa de trabalho pendente no período.
              </p>
            ) : (
              <div className="scroll-thin max-h-[200px] space-y-1.5 overflow-auto rounded-xl border p-2">
                {pendingWork.map((transaction) => {
                  const checked = selectedExpenseIds.includes(transaction.id);
                  return (
                    <label
                      key={transaction.id}
                      className={cn(
                        "flex cursor-pointer items-center justify-between gap-2 rounded-lg border px-2.5 py-2 text-[11px] transition",
                        checked ? "border-primary bg-primary/5" : "border-transparent hover:bg-muted/40",
                      )}
                      data-testid={`link-expense-${transaction.id}`}
                    >
                      <span className="inline-flex items-center gap-2">
                        <input
                          type="checkbox"
                          checked={checked}
                          onChange={() => toggleExpenseSelection(transaction.id)}
                          className="accent-primary"
                        />
                        <span>
                          <span className="block font-medium">{transaction.description}</span>
                          <span className="text-[10px] text-muted-foreground">
                            {formatDate(transaction.occurredAt)} ·{" "}
                            {transaction.category?.name ?? "Sem categoria"}
                          </span>
                        </span>
                      </span>
                      <span className="font-semibold">{formatBRL(transaction.amount)}</span>
                    </label>
                  );
                })}
              </div>
            )}
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border bg-muted/20 px-3 py-2 text-[11px]">
            <span className="text-muted-foreground">
              Selecionado: <strong className="text-foreground">{formatBRL(selectedTotal)}</strong>
              {selectedCredit ? (
                <>
                  {" "}
                  · Crédito disponível:{" "}
                  <strong className="text-foreground">{formatBRL(selectedCredit.available)}</strong>
                </>
              ) : null}
            </span>
            {selectedCredit && selectedTotal > selectedCredit.available + 0.005 ? (
              <span className="text-red-600 dark:text-red-400">
                O valor selecionado excede o crédito disponível.
              </span>
            ) : null}
          </div>

          <div className="flex justify-end gap-2">
            <Button type="button" variant="ghost" onClick={() => setLinkOpen(false)}>
              Cancelar
            </Button>
            <Button
              type="button"
              onClick={() => void linkReimbursement()}
              disabled={
                linking ||
                !selectedCredit ||
                selectedExpenseIds.length === 0 ||
                selectedTotal > (selectedCredit?.available ?? 0) + 0.005
              }
              data-testid="work-link-confirm"
            >
              {linking ? (
                <Loader2 className="size-4 animate-spin" />
              ) : (
                <RefreshCw className="size-4" />
              )}
              Vincular e confirmar recebimento
            </Button>
          </div>
        </div>
      </Dialog>

      <CategoryEditToast
        notice={categoryEdit.notice}
        memoized={categoryEdit.memoized}
        busyAction={categoryEdit.busyAction}
        error={categoryEdit.error}
        onMemorize={() => void categoryEdit.memorize()}
        onApplySame={() => void categoryEdit.applyToSame()}
        onDismiss={categoryEdit.dismissNotice}
      />
    </div>
  );
}
