"use client";

import * as React from "react";
import useSWR from "swr";
import {
  AlertTriangle,
  ArrowDownRight,
  BadgePercent,
  CircleDollarSign,
  Landmark,
  Loader2,
  LockKeyhole,
  PieChart,
  Printer,
  RefreshCw,
  ShieldCheck,
  Sparkles,
  Target,
  TrendingDown,
  Wallet,
} from "lucide-react";
import { Alert } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { getJson } from "@/lib/client";
import type { AdvisoryReport } from "@/lib/types";
import { cn, formatBRL, formatDateTime, formatPercent, formatRate } from "@/lib/utils";

type AdvisoryResponse = { ok: boolean; report: AdvisoryReport };

const fetcher = (url: string) => getJson<AdvisoryResponse>(url);

const severityVariant = {
  high: "destructive",
  medium: "warning",
  low: "secondary",
} as const;

const levelVariant = {
  1: "destructive",
  2: "warning",
  3: "default",
  4: "success",
} as const;

export function AdvisoryPanel() {
  const { data, error, isLoading, isValidating, mutate } = useSWR<AdvisoryResponse>(
    "/api/advisory",
    fetcher,
    { revalidateOnFocus: true },
  );

  if (isLoading) {
    return (
      <div className="flex h-72 items-center justify-center rounded-2xl border bg-card">
        <Loader2 className="size-6 animate-spin text-muted-foreground" />
      </div>
    );
  }

  if (error || !data?.report) {
    return (
      <div className="space-y-4">
        <h1 className="text-2xl font-semibold tracking-tight">Parecer do Consultor</h1>
        <Alert variant="destructive" title="Não foi possível gerar o parecer">
          Tente novamente em instantes.
        </Alert>
        <Button variant="outline" onClick={() => mutate()}>
          <RefreshCw className="size-4" /> Tentar novamente
        </Button>
      </div>
    );
  }

  const report = data.report;
  const { diagnosis, leaks, debtPlan, investments } = report;

  return (
    <div className="space-y-6">
      <div className="print-only mb-4 hidden">
        <h1 className="text-xl font-semibold">Parecer do Consultor Financeiro</h1>
        <p className="text-xs text-muted-foreground">
          Gerado em {formatDateTime(report.generatedAt)} · dados sanitizados
        </p>
      </div>

      <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <div className="flex flex-wrap items-center gap-2">
            <h1 className="text-2xl font-semibold tracking-tight sm:text-3xl">Parecer do Consultor</h1>
            <Badge variant="success" className="gap-1">
              <Sparkles className="size-3" /> Selic/CDI em tempo real
            </Badge>
            <Badge variant="outline" className="gap-1">
              <LockKeyhole className="size-3" /> dados sanitizados
            </Badge>
          </div>
          <p className="mt-1 max-w-3xl text-sm text-muted-foreground">
            Diagnóstico executivo, mapa de vazamentos, plano matemático de dívidas e alocação de
            investimentos em 3 fases.
          </p>
          <p className="mt-1 text-[11px] text-muted-foreground">
            Gerado em {formatDateTime(report.generatedAt)} · Selic {formatRate(report.indicators.selicAnnual)} a.a.
            · CDI {formatRate(report.indicators.cdiAnnual)} a.a. · fonte {report.indicators.source === "bcb" ? "BCB" : "fallback"}
          </p>
        </div>
        <div className="print-hide flex gap-2">
          <Button variant="outline" size="sm" onClick={() => mutate()} disabled={isValidating}>
            {isValidating ? <Loader2 className="size-3.5 animate-spin" /> : <RefreshCw className="size-3.5" />}
            Recalcular
          </Button>
          <Button size="sm" onClick={() => window.print()}>
            <Printer className="size-3.5" /> Exportar / imprimir
          </Button>
        </div>
      </div>

      <section className="space-y-3">
        <h2 className="text-sm font-semibold uppercase tracking-wider text-muted-foreground">
          1. Diagnóstico executivo
        </h2>
        <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
          <MetricCard
            icon={Wallet}
            label="Renda Líquida Real"
            value={formatBRL(diagnosis.netRealIncome)}
            hint={diagnosis.importedDocument === "PAYSLIP" ? "extraída do holerite" : "das transações"}
            tone="success"
          />
          <MetricCard
            icon={CircleDollarSign}
            label="Fluxo de caixa livre"
            value={formatBRL(diagnosis.freeCashFlow)}
            hint={`taxa de poupança ${formatPercent(diagnosis.savingsRate)}`}
            tone={diagnosis.freeCashFlow >= 0 ? "success" : "danger"}
          />
          <MetricCard
            icon={Landmark}
            label="Dívida total"
            value={formatBRL(diagnosis.totalDebt)}
            hint={`${formatPercent(diagnosis.debtToAnnualIncome)} da renda anual`}
            tone="danger"
          />
          <MetricCard
            icon={ShieldCheck}
            label="Patrimônio líquido"
            value={formatBRL(diagnosis.netWorth)}
            hint={`reserva cobre ${diagnosis.emergencyMonths.toFixed(1)} mês(es)`}
            tone={diagnosis.netWorth >= 0 ? "success" : "danger"}
          />
          <MetricCard
            icon={TrendingDown}
            label="Despesas pessoais"
            value={formatBRL(diagnosis.personalExpenses)}
            hint="não reembolsáveis"
          />
          <MetricCard
            icon={PieChart}
            label="Despesas corporativas"
            value={formatBRL(diagnosis.corporateExpenses)}
            hint={`${formatBRL(diagnosis.reimbursementsPending)} a reembolsar`}
          />
          <MetricCard
            icon={Target}
            label="Reserva / cofre"
            value={formatBRL(diagnosis.emergencyFund)}
            hint={`meta de 3 a 6 meses`}
          />
          <MetricCard
            icon={BadgePercent}
            label="CDI líquido (após IR)"
            value={`${formatRate(investments.cdiNetMonthly)} a.m.`}
            hint={`${formatRate(investments.cdiNetAnnual)} a.a.`}
          />
        </div>
      </section>

      <section className="space-y-3">
        <h2 className="text-sm font-semibold uppercase tracking-wider text-muted-foreground">
          2. Mapa de vazamentos e alertas
        </h2>
        {leaks.length === 0 ? (
          <Alert variant="success" title="Nenhum vazamento relevante identificado">
            Mantenha o acompanhamento mensal para preservar o resultado.
          </Alert>
        ) : (
          <div className="grid gap-3 lg:grid-cols-2">
            {leaks.map((leak) => (
              <Card key={leak.id} className="print-card">
                <CardContent className="p-4">
                  <div className="flex items-start justify-between gap-3">
                    <div className="flex items-start gap-2">
                      <span
                        className={cn(
                          "mt-0.5 flex size-8 shrink-0 items-center justify-center rounded-lg",
                          leak.severity === "high"
                            ? "bg-red-500/10 text-red-600 dark:text-red-400"
                            : leak.severity === "medium"
                              ? "bg-amber-500/10 text-amber-600 dark:text-amber-400"
                              : "bg-slate-500/10 text-slate-600 dark:text-slate-300",
                        )}
                      >
                        <AlertTriangle className="size-4" />
                      </span>
                      <div>
                        <p className="text-sm font-semibold">{leak.title}</p>
                        <p className="mt-1 text-xs leading-relaxed text-muted-foreground">
                          {leak.description}
                        </p>
                      </div>
                    </div>
                    <Badge variant={severityVariant[leak.severity]}>{leak.severity === "high" ? "alto" : leak.severity === "medium" ? "médio" : "baixo"}</Badge>
                  </div>
                  <div className="mt-3 flex items-center justify-between gap-3 rounded-lg bg-muted/40 px-3 py-2">
                    <span className="text-[11px] text-muted-foreground">Impacto estimado</span>
                    <span className="text-sm font-semibold text-red-600 dark:text-red-400">
                      {formatBRL(leak.amount)}
                    </span>
                  </div>
                  <p className="mt-2 text-[11px] leading-relaxed text-muted-foreground">
                    <strong className="text-foreground">Ação:</strong> {leak.recommendation}
                  </p>
                </CardContent>
              </Card>
            ))}
          </div>
        )}
      </section>

      <section className="space-y-3">
        <h2 className="text-sm font-semibold uppercase tracking-wider text-muted-foreground">
          3. Plano de ação para dívidas
        </h2>
        <div className="grid gap-3 lg:grid-cols-2">
          {debtPlan.steps.map((step) => (
            <Card key={step.order} className="print-card">
              <CardContent className="flex items-start gap-3 p-4">
                <span className="flex size-8 shrink-0 items-center justify-center rounded-full bg-primary text-xs font-semibold text-primary-foreground">
                  {step.order}
                </span>
                <div>
                  <p className="text-sm font-semibold">{step.title}</p>
                  <p className="mt-1 text-xs leading-relaxed text-muted-foreground">{step.description}</p>
                  <p className="mt-2 text-[11px] font-medium text-emerald-700 dark:text-emerald-300">
                    {step.impact}
                  </p>
                  <p className="mt-1 text-[10px] text-muted-foreground">
                    Valor de referência: {formatBRL(step.amount)}
                  </p>
                </div>
              </CardContent>
            </Card>
          ))}
        </div>

        <Card className="print-card">
          <CardHeader>
            <CardTitle className="flex items-center gap-2">
              <ArrowDownRight className="size-4 text-primary" /> Ordem matemática de quitação (Método Avalanche)
            </CardTitle>
            <CardDescription>
              Dívidas ordenadas pelo maior CET. Juros mensais mostram o custo de manter cada saldo.
            </CardDescription>
          </CardHeader>
          <CardContent>
            <div className="scroll-thin overflow-x-auto">
              <table className="w-full min-w-[980px] text-left text-xs">
                <thead>
                  <tr className="border-b text-[10px] uppercase tracking-wider text-muted-foreground">
                    <th className="px-2 py-2 font-medium">#</th>
                    <th className="px-2 py-2 font-medium">Dívida</th>
                    <th className="px-2 py-2 font-medium">Nível</th>
                    <th className="px-2 py-2 text-right font-medium">CET a.m.</th>
                    <th className="px-2 py-2 text-right font-medium">CET a.a.</th>
                    <th className="px-2 py-2 text-right font-medium">Spread CDI</th>
                    <th className="px-2 py-2 text-right font-medium">Presente</th>
                    <th className="px-2 py-2 text-right font-medium">A prazo</th>
                    <th className="px-2 py-2 text-right font-medium">Renda</th>
                    <th className="px-2 py-2 text-right font-medium">Juros/mês</th>
                  </tr>
                </thead>
                <tbody>
                  {debtPlan.classification.avalanche.map((item) => (
                    <tr key={item.id} className="border-b border-border/60 last:border-0">
                      <td className="px-2 py-2.5 font-semibold">{item.avalancheOrder}</td>
                      <td className="max-w-[220px] px-2 py-2.5">
                        <p className="truncate font-medium">{item.name}</p>
                        <p className="text-[10px] text-muted-foreground">{item.classification}</p>
                      </td>
                      <td className="px-2 py-2.5">
                        <Badge variant={levelVariant[item.level]}>{item.level}</Badge>
                      </td>
                      <td className="px-2 py-2.5 text-right font-semibold">{formatRate(item.cetMonthly)}</td>
                      <td className="px-2 py-2.5 text-right text-muted-foreground">{formatRate(item.cetAnnual)}</td>
                      <td
                        className={cn(
                          "px-2 py-2.5 text-right",
                          item.spreadMonthly > 0 ? "text-red-600 dark:text-red-400" : "text-emerald-600 dark:text-emerald-400",
                        )}
                      >
                        {formatRate(item.spreadMonthly)}
                      </td>
                      <td className="px-2 py-2.5 text-right">{formatBRL(item.presentBalance)}</td>
                      <td className="px-2 py-2.5 text-right text-muted-foreground">{formatBRL(item.futureBalance)}</td>
                      <td className="px-2 py-2.5 text-right">{formatPercent(item.incomeCommitment)}</td>
                      <td className="px-2 py-2.5 text-right font-semibold text-red-600 dark:text-red-400">
                        {formatBRL(item.monthlyInterestCost)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </CardContent>
        </Card>

        <div className="grid gap-3 lg:grid-cols-2">
          {debtPlan.classification.items.map((item) => (
            <Card key={`detail-${item.id}`} className="print-card">
              <CardHeader className="pb-2">
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <CardTitle className="text-sm">{item.name}</CardTitle>
                    <CardDescription>{item.levelLabel}</CardDescription>
                  </div>
                  <Badge variant={levelVariant[item.level]}>Nível {item.level}</Badge>
                </div>
              </CardHeader>
              <CardContent className="space-y-2">
                <div className="grid grid-cols-3 gap-2 text-[10px]">
                  <MiniStat label="CET a.m." value={formatRate(item.cetMonthly)} />
                  <MiniStat label="Spread CDI" value={formatRate(item.spreadMonthly)} />
                  <MiniStat label="Comprom. renda" value={formatPercent(item.incomeCommitment)} />
                </div>
                {item.recommendations.map((recommendation) => (
                  <p key={recommendation} className="text-[11px] leading-relaxed text-muted-foreground">
                    • {recommendation}
                  </p>
                ))}
                {item.alerts.map((alert) => (
                  <p
                    key={alert}
                    className="rounded-lg bg-amber-500/10 px-2 py-1.5 text-[11px] leading-relaxed text-amber-800 dark:text-amber-200"
                  >
                    {alert}
                  </p>
                ))}
              </CardContent>
            </Card>
          ))}
        </div>
      </section>

      <section className="space-y-3">
        <h2 className="text-sm font-semibold uppercase tracking-wider text-muted-foreground">
          4. Investimentos em 3 fases
        </h2>
        <Alert variant="info" title="Recomendação atual">
          {investments.recommendation}
        </Alert>
        <div className="grid gap-4 lg:grid-cols-3">
          {investments.phases.map((phase) => (
            <Card key={phase.phase} className="print-card flex flex-col">
              <CardHeader className="pb-3">
                <div className="flex items-center justify-between">
                  <Badge variant={phase.phase === 1 ? "destructive" : phase.phase === 2 ? "warning" : "success"}>
                    Fase {phase.phase}
                  </Badge>
                  <span className="text-[10px] text-muted-foreground">{phase.horizon}</span>
                </div>
                <CardTitle className="mt-2 text-sm leading-snug">{phase.title}</CardTitle>
                <CardDescription>{phase.objective}</CardDescription>
              </CardHeader>
              <CardContent className="flex flex-1 flex-col gap-3">
                <div className="grid grid-cols-2 gap-2 text-[11px]">
                  <MiniStat label="Meta" value={phase.targetAmount > 0 ? formatBRL(phase.targetAmount) : "livre"} />
                  <MiniStat
                    label="Aporte mensal"
                    value={formatBRL(phase.monthlyContribution)}
                  />
                  <MiniStat
                    label="Tempo estimado"
                    value={
                      phase.monthsToTarget === null
                        ? "sem fluxo"
                        : phase.monthsToTarget === 0
                          ? "atingido"
                          : `${phase.monthsToTarget} mês(es)`
                    }
                  />
                  <MiniStat label="CDI líquido" value={`${formatRate(investments.cdiNetMonthly)} a.m.`} />
                </div>
                <p className="text-[11px] leading-relaxed text-muted-foreground">{phase.rationale}</p>
                <div className="space-y-2">
                  {phase.products.map((product) => (
                    <div key={product.name} className="rounded-lg border bg-muted/20 p-2.5">
                      <p className="text-[11px] font-semibold">{product.name}</p>
                      <p className="text-[10px] text-muted-foreground">
                        {product.liquidity} · {product.risk}
                      </p>
                      <p className="mt-1 text-[10px] text-emerald-700 dark:text-emerald-300">
                        {formatBRL(product.expectedMonthly)}/mês · {formatBRL(product.expectedAnnual)}/ano
                      </p>
                      <p className="text-[10px] text-muted-foreground">{product.taxNote}</p>
                    </div>
                  ))}
                </div>
              </CardContent>
            </Card>
          ))}
        </div>
      </section>

      <Alert variant="info" className="text-[11px] print-card">
        <span className="inline-flex items-start gap-1.5">
          <ShieldCheck className="mt-0.5 size-3.5 shrink-0" />
          {report.privacy.notice} Conteúdo educacional e informativo gerado a partir dos seus próprios
          dados; não constitui recomendação individual de investimento (CVM).
        </span>
      </Alert>
    </div>
  );
}

function MetricCard({
  icon: Icon,
  label,
  value,
  hint,
  tone,
}: {
  icon: React.ComponentType<{ className?: string }>;
  label: string;
  value: string;
  hint?: string;
  tone?: "danger" | "success";
}) {
  return (
    <Card className="print-card p-4">
      <div className="flex items-center gap-2 text-[10px] uppercase tracking-wider text-muted-foreground">
        <Icon className="size-3.5 text-primary" /> {label}
      </div>
      <p
        className={cn(
          "mt-1.5 text-lg font-semibold",
          tone === "danger" && "text-red-600 dark:text-red-400",
          tone === "success" && "text-emerald-600 dark:text-emerald-400",
        )}
      >
        {value}
      </p>
      {hint ? <p className="text-[10px] text-muted-foreground">{hint}</p> : null}
    </Card>
  );
}

function MiniStat({ label, value }: { label: string; value: string }) {
  return (
    <div className="rounded-lg bg-muted/40 p-2">
      <p className="text-muted-foreground">{label}</p>
      <p className="mt-0.5 font-semibold">{value}</p>
    </div>
  );
}
