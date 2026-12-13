"use client";

import * as React from "react";
import Link from "next/link";
import useSWR from "swr";
import {
  ArrowDownRight,
  ArrowRight,
  ArrowUpRight,
  BarChart3,
  CalendarRange,
  CircleDollarSign,
  Lightbulb,
  Loader2,
  RefreshCw,
  ShieldCheck,
  Target,
  TrendingDown,
  TrendingUp,
  Wallet,
} from "lucide-react";
import { Alert } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Select } from "@/components/ui/input";
import {
  EvolutionCashflowChart,
  EvolutionWealthChart,
} from "@/components/charts/evolution-charts";
import { FINANCIAL_BEST_PRACTICES } from "@/lib/finance/evolution";
import { getJson } from "@/lib/client";
import type { EvolutionDelta, EvolutionMonth, EvolutionReport, EvolutionStatus } from "@/lib/types";
import { cn, formatBRL, formatRate } from "@/lib/utils";

type EvolutionResponse = { ok: boolean; report: EvolutionReport };

const fetcher = (url: string) => getJson<EvolutionResponse>(url);

const STATUS_META: Record<
  EvolutionStatus,
  { label: string; badge: "success" | "warning" | "destructive"; text: string; bg: string }
> = {
  SAUDAVEL: {
    label: "Saudável",
    badge: "success",
    text: "text-emerald-700 dark:text-emerald-300",
    bg: "border-emerald-500/30 bg-emerald-500/5",
  },
  ATENCAO: {
    label: "Atenção",
    badge: "warning",
    text: "text-amber-700 dark:text-amber-300",
    bg: "border-amber-500/30 bg-amber-500/5",
  },
  CRITICO: {
    label: "Crítico",
    badge: "destructive",
    text: "text-red-700 dark:text-red-300",
    bg: "border-red-500/30 bg-red-500/5",
  },
};

function percent(value: number | null) {
  if (value === null || !Number.isFinite(value)) return "—";
  return `${value >= 0 ? "+" : ""}${(value * 100).toFixed(1)}%`;
}

function DeltaBadge({
  delta,
  invert = false,
}: {
  delta: EvolutionDelta;
  invert?: boolean;
}) {
  if (delta.direction === "none" || delta.absolute === null) {
    return <span className="text-[10px] text-muted-foreground">—</span>;
  }
  const positive = delta.direction === "up";
  const good = invert ? !positive : positive;
  const Icon = positive ? ArrowUpRight : ArrowDownRight;
  return (
    <span
      className={cn(
        "inline-flex items-center gap-0.5 text-[10px] font-medium",
        good ? "text-emerald-600 dark:text-emerald-400" : "text-red-600 dark:text-red-400",
      )}
    >
      <Icon className="size-3" />
      {percent(delta.percent)}
    </span>
  );
}

export function EvolutionPanel() {
  const { data, error, isLoading, isValidating, mutate } = useSWR<EvolutionResponse>(
    "/api/evolution?months=12",
    fetcher,
    { refreshInterval: 5 * 60_000, revalidateOnFocus: true },
  );

  const report = data?.report;
  const months = report?.months ?? [];
  const latest = React.useMemo(() => {
    const withData = months.filter((month) => month.hasData);
    return withData.at(-1)?.month ?? months.at(-1)?.month ?? "";
  }, [months]);
  const [selectedMonth, setSelectedMonth] = React.useState("");

  React.useEffect(() => {
    if (!selectedMonth && latest) setSelectedMonth(latest);
  }, [latest, selectedMonth]);

  const selected: EvolutionMonth | undefined =
    months.find((month) => month.month === selectedMonth) ?? months.at(-1);
  const hasAnyData = months.some((month) => month.hasData);

  if (isLoading) {
    return (
      <div className="flex h-72 items-center justify-center rounded-2xl border bg-card">
        <Loader2 className="size-6 animate-spin text-muted-foreground" />
      </div>
    );
  }

  if (error || !report) {
    return (
      <div className="space-y-4">
        <h1 className="text-2xl font-semibold tracking-tight">Evolução mensal</h1>
        <Alert variant="destructive" title="Não foi possível carregar a evolução">
          Tente novamente em instantes.
        </Alert>
        <Button variant="outline" onClick={() => mutate()}>
          <RefreshCw className="size-4" /> Tentar novamente
        </Button>
      </div>
    );
  }

  const overall = STATUS_META[report.overall.status];

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <div className="flex flex-wrap items-center gap-2">
            <h1 className="text-2xl font-semibold tracking-tight sm:text-3xl">Evolução mensal</h1>
            <Badge variant={overall.badge} className="gap-1">
              <Target className="size-3" /> {overall.label}
            </Badge>
          </div>
          <p className="mt-1 max-w-2xl text-sm text-muted-foreground">
            Comparação mês a mês de salários, despesas, dívidas e investimentos, com diagnóstico
            objetivo do seu resultado financeiro.
          </p>
        </div>
        <Button variant="outline" size="sm" onClick={() => mutate()} disabled={isValidating}>
          {isValidating ? <Loader2 className="size-3.5 animate-spin" /> : <RefreshCw className="size-3.5" />}
          Atualizar
        </Button>
      </div>

      {!hasAnyData ? (
        <Card>
          <CardContent className="flex flex-col items-center gap-3 p-10 text-center">
            <span className="flex size-12 items-center justify-center rounded-2xl bg-primary/10 text-primary">
              <CalendarRange className="size-6" />
            </span>
            <div>
              <p className="font-semibold">Ainda não há dados para comparar</p>
              <p className="mt-1 text-sm text-muted-foreground">
                Importe um extrato, holerite ou fatura para começar a acompanhar a evolução mês a mês.
              </p>
            </div>
            <Button asChild>
              <Link href="/importar">
                Importar documento <ArrowRight className="size-4" />
              </Link>
            </Button>
          </CardContent>
        </Card>
      ) : (
        <>
          <Card className={cn("border", overall.bg)}>
            <CardContent className="flex flex-col gap-4 p-5 sm:flex-row sm:items-center sm:justify-between">
              <div className="flex items-start gap-3">
                <span
                  className={cn(
                    "flex size-11 shrink-0 items-center justify-center rounded-xl",
                    report.overall.status === "SAUDAVEL"
                      ? "bg-emerald-500/10 text-emerald-600 dark:text-emerald-400"
                      : report.overall.status === "CRITICO"
                        ? "bg-red-500/10 text-red-600 dark:text-red-400"
                        : "bg-amber-500/10 text-amber-600 dark:text-amber-400",
                  )}
                >
                  {report.overall.status === "SAUDAVEL" ? (
                    <TrendingUp className="size-5" />
                  ) : report.overall.status === "CRITICO" ? (
                    <TrendingDown className="size-5" />
                  ) : (
                    <Target className="size-5" />
                  )}
                </span>
                <div>
                  <p className="text-sm font-semibold">
                    Diagnóstico geral: <span className={overall.text}>{overall.label}</span>
                  </p>
                  <ul className="mt-1 space-y-0.5 text-[11px] text-muted-foreground">
                    {report.overall.reasons.slice(0, 3).map((reason) => (
                      <li key={reason}>• {reason}</li>
                    ))}
                  </ul>
                </div>
              </div>
              <div className="grid grid-cols-3 gap-4 text-center sm:text-right">
                <div>
                  <p className="text-[10px] uppercase tracking-wider text-muted-foreground">Renda 3m</p>
                  <p className="text-sm font-semibold">
                    <DeltaBadge delta={report.comparisons.last3.income} />
                  </p>
                </div>
                <div>
                  <p className="text-[10px] uppercase tracking-wider text-muted-foreground">Despesas 3m</p>
                  <p className="text-sm font-semibold">
                    <DeltaBadge delta={report.comparisons.last3.expenses} invert />
                  </p>
                </div>
                <div>
                  <p className="text-[10px] uppercase tracking-wider text-muted-foreground">Fluxo 3m</p>
                  <p className="text-sm font-semibold">
                    <DeltaBadge delta={report.comparisons.last3.freeCashFlow} />
                  </p>
                </div>
              </div>
            </CardContent>
          </Card>

          <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
            <div className="flex items-center gap-2">
              <CalendarRange className="size-4 text-primary" />
              <span className="text-sm font-medium">Mês analisado</span>
            </div>
            <Select
              value={selected?.month ?? ""}
              onChange={(event) => setSelectedMonth(event.target.value)}
              aria-label="Mês analisado"
              className="sm:w-56"
            >
              {months.map((month) => (
                <option key={month.month} value={month.month}>
                  {month.label} {month.hasData ? "" : "(sem dados)"} · {STATUS_META[month.status].label}
                </option>
              ))}
            </Select>
          </div>

          {selected ? (
            <>
              <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
                <Card className="p-4">
                  <div className="flex items-center gap-2 text-[10px] uppercase tracking-wider text-muted-foreground">
                    <Wallet className="size-3.5 text-emerald-500" /> Receitas
                  </div>
                  <p className="mt-1.5 text-lg font-semibold text-emerald-600 dark:text-emerald-400">
                    {formatBRL(selected.income)}
                  </p>
                  <DeltaBadge delta={selected.deltas.income} />
                </Card>
                <Card className="p-4">
                  <div className="flex items-center gap-2 text-[10px] uppercase tracking-wider text-muted-foreground">
                    <CircleDollarSign className="size-3.5 text-red-500" /> Despesas
                  </div>
                  <p className="mt-1.5 text-lg font-semibold text-red-600 dark:text-red-400">
                    {formatBRL(selected.expenses)}
                  </p>
                  <DeltaBadge delta={selected.deltas.expenses} invert />
                </Card>
                <Card className="p-4">
                  <div className="flex items-center gap-2 text-[10px] uppercase tracking-wider text-muted-foreground">
                    <BarChart3 className="size-3.5 text-sky-500" /> Fluxo livre
                  </div>
                  <p
                    className={cn(
                      "mt-1.5 text-lg font-semibold",
                      selected.freeCashFlow >= 0
                        ? "text-emerald-600 dark:text-emerald-400"
                        : "text-red-600 dark:text-red-400",
                    )}
                  >
                    {formatBRL(selected.freeCashFlow)}
                  </p>
                  <span className="text-[10px] text-muted-foreground">
                    poupança {formatRate(selected.savingsRate)}
                  </span>
                </Card>
                <Card className="p-4">
                  <div className="flex items-center gap-2 text-[10px] uppercase tracking-wider text-muted-foreground">
                    <ShieldCheck className="size-3.5 text-violet-500" /> Reserva
                  </div>
                  <p className="mt-1.5 text-lg font-semibold">
                    {selected.reserveMonths !== null
                      ? `${selected.reserveMonths.toFixed(1)} meses`
                      : "sem dados"}
                  </p>
                  <span className="text-[10px] text-muted-foreground">cobertura de despesas</span>
                </Card>
              </div>

              <div className="grid gap-3 sm:grid-cols-3">
                <Card className="p-4">
                  <p className="text-[10px] uppercase tracking-wider text-muted-foreground">Saldo devedor</p>
                  <p className="mt-1.5 text-lg font-semibold">
                    {selected.debtBalance !== null ? formatBRL(selected.debtBalance) : "sem snapshot"}
                  </p>
                  <DeltaBadge delta={selected.deltas.debtBalance} invert />
                </Card>
                <Card className="p-4">
                  <p className="text-[10px] uppercase tracking-wider text-muted-foreground">Investimentos</p>
                  <p className="mt-1.5 text-lg font-semibold">
                    {selected.investmentBalance !== null
                      ? formatBRL(selected.investmentBalance)
                      : "sem snapshot"}
                  </p>
                  <DeltaBadge delta={selected.deltas.investmentBalance} />
                </Card>
                <Card className="p-4">
                  <p className="text-[10px] uppercase tracking-wider text-muted-foreground">Patrimônio</p>
                  <p className="mt-1.5 text-lg font-semibold">
                    {selected.netWorth !== null ? formatBRL(selected.netWorth) : "sem snapshot"}
                  </p>
                  <span className="text-[10px] text-muted-foreground">
                    {selected.hasSnapshot ? "snapshot gravado" : "mês corrente"}
                  </span>
                </Card>
              </div>

              <Card className={cn("border", STATUS_META[selected.status].bg)}>
                <CardHeader className="pb-2">
                  <CardTitle className="flex items-center gap-2 text-base">
                    Diagnóstico de {selected.label}
                    <Badge variant={STATUS_META[selected.status].badge}>
                      {STATUS_META[selected.status].label}
                    </Badge>
                  </CardTitle>
                  <CardDescription>Motivos objetivos calculados a partir dos seus dados.</CardDescription>
                </CardHeader>
                <CardContent>
                  <ul className="space-y-1 text-xs text-muted-foreground">
                    {selected.reasons.map((reason) => (
                      <li key={reason}>• {reason}</li>
                    ))}
                  </ul>
                  {selected.averages3m ? (
                    <p className="mt-3 text-[10px] text-muted-foreground">
                      Média 3 meses: receitas {formatBRL(selected.averages3m.income)} · despesas{" "}
                      {formatBRL(selected.averages3m.expenses)} · fluxo{" "}
                      {formatBRL(selected.averages3m.freeCashFlow)}
                    </p>
                  ) : null}
                </CardContent>
              </Card>

              <div className="grid gap-4 lg:grid-cols-2">
                <Card>
                  <CardHeader className="pb-2">
                    <CardTitle className="text-base">Receitas × despesas</CardTitle>
                    <CardDescription>Fluxo livre mês a mês</CardDescription>
                  </CardHeader>
                  <CardContent>
                    <EvolutionCashflowChart
                      data={months.map((month) => ({
                        label: month.label,
                        income: month.income,
                        expenses: month.expenses,
                        freeCashFlow: month.freeCashFlow,
                      }))}
                    />
                  </CardContent>
                </Card>
                <Card>
                  <CardHeader className="pb-2">
                    <CardTitle className="text-base">Dívidas, investimentos e patrimônio</CardTitle>
                    <CardDescription>Meses sem snapshot aparecem como lacunas</CardDescription>
                  </CardHeader>
                  <CardContent>
                    <EvolutionWealthChart
                      data={months.map((month) => ({
                        label: month.label,
                        debtBalance: month.debtBalance,
                        investmentBalance: month.investmentBalance,
                        netWorth: month.netWorth,
                      }))}
                    />
                  </CardContent>
                </Card>
              </div>

              <Card>
                <CardHeader className="pb-2">
                  <CardTitle className="text-base">Comparativo mês a mês</CardTitle>
                  <CardDescription>Últimos 12 meses com variação e status</CardDescription>
                </CardHeader>
                <CardContent>
                  <div className="scroll-thin overflow-x-auto rounded-xl border">
                    <table className="w-full min-w-[860px] text-left text-xs">
                      <thead className="bg-muted/60">
                        <tr className="text-[10px] uppercase tracking-wider text-muted-foreground">
                          <th className="px-3 py-2.5 font-medium">Mês</th>
                          <th className="px-3 py-2.5 text-right font-medium">Receitas</th>
                          <th className="px-3 py-2.5 text-right font-medium">Despesas</th>
                          <th className="px-3 py-2.5 text-right font-medium">Fluxo</th>
                          <th className="px-3 py-2.5 text-right font-medium">Poupança</th>
                          <th className="px-3 py-2.5 text-right font-medium">Dívida</th>
                          <th className="px-3 py-2.5 text-right font-medium">Investimentos</th>
                          <th className="px-3 py-2.5 font-medium">Status</th>
                        </tr>
                      </thead>
                      <tbody>
                        {months.map((month) => (
                          <tr key={month.month} className="border-t">
                            <td className="px-3 py-2.5 font-medium">{month.label}</td>
                            <td className="px-3 py-2.5 text-right">{formatBRL(month.income)}</td>
                            <td className="px-3 py-2.5 text-right">{formatBRL(month.expenses)}</td>
                            <td
                              className={cn(
                                "px-3 py-2.5 text-right font-medium",
                                month.freeCashFlow >= 0
                                  ? "text-emerald-600 dark:text-emerald-400"
                                  : "text-red-600 dark:text-red-400",
                              )}
                            >
                              {formatBRL(month.freeCashFlow)}
                            </td>
                            <td className="px-3 py-2.5 text-right">
                              {month.income > 0 ? formatRate(month.savingsRate) : "—"}
                            </td>
                            <td className="px-3 py-2.5 text-right">
                              {month.debtBalance !== null ? formatBRL(month.debtBalance) : "—"}
                            </td>
                            <td className="px-3 py-2.5 text-right">
                              {month.investmentBalance !== null
                                ? formatBRL(month.investmentBalance)
                                : "—"}
                            </td>
                            <td className="px-3 py-2.5">
                              <Badge variant={STATUS_META[month.status].badge}>
                                {STATUS_META[month.status].label}
                              </Badge>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </CardContent>
              </Card>
            </>
          ) : null}

          <Card>
            <CardHeader className="pb-3">
              <CardTitle className="flex items-center gap-2 text-base">
                <Lightbulb className="size-4 text-amber-500" /> Dicas para o seu momento
              </CardTitle>
              <CardDescription>
                Recomendações educativas geradas a partir da evolução e das suas dívidas.
              </CardDescription>
            </CardHeader>
            <CardContent className="grid gap-3 md:grid-cols-2">
              {report.tips.map((tip) => (
                <div key={tip.id} className="rounded-xl border bg-muted/20 p-3.5">
                  <div className="flex items-center justify-between gap-2">
                    <p className="text-sm font-semibold">{tip.title}</p>
                    <Badge
                      variant={
                        tip.priority === "ALTA"
                          ? "destructive"
                          : tip.priority === "MEDIA"
                            ? "warning"
                            : "outline"
                      }
                    >
                      {tip.priority}
                    </Badge>
                  </div>
                  <p className="mt-1 text-[11px] leading-relaxed text-muted-foreground">
                    {tip.description}
                  </p>
                </div>
              ))}
            </CardContent>
          </Card>

          <details className="rounded-xl border bg-card p-4">
            <summary className="cursor-pointer text-sm font-semibold">
              Biblioteca de boas práticas financeiras
            </summary>
            <div className="mt-3 grid gap-3 md:grid-cols-2">
              {FINANCIAL_BEST_PRACTICES.map((tip) => (
                <div key={tip.id} className="rounded-xl border bg-muted/20 p-3.5">
                  <p className="text-sm font-semibold">{tip.title}</p>
                  <p className="mt-1 text-[11px] leading-relaxed text-muted-foreground">
                    {tip.description}
                  </p>
                </div>
              ))}
            </div>
          </details>

          <Alert variant="info" className="text-[11px]">
            <span className="inline-flex items-start gap-1.5">
              <ShieldCheck className="mt-0.5 size-3.5 shrink-0" />
              Conteúdo educacional e informativo, gerado a partir dos seus próprios dados. Não
              constitui recomendação individual de investimento (CVM).
            </span>
          </Alert>
        </>
      )}
    </div>
  );
}
