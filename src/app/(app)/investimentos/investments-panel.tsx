"use client";

import * as React from "react";
import Link from "next/link";
import useSWR from "swr";
import {
  ArrowRight,
  BadgePercent,
  Calculator,
  CircleDollarSign,
  Landmark,
  Loader2,
  RefreshCw,
  ShieldCheck,
  Sparkles,
  Target,
  TrendingUp,
  Wallet,
} from "lucide-react";
import { Alert } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input, Select } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import type { Indicators, Investment, InvestmentKind, InvestmentSuggestion } from "@/lib/types";
import { FINANCIAL_BEST_PRACTICES } from "@/lib/finance/evolution";
import { deleteJson, getJson, patchJson, postJson } from "@/lib/client";
import { cn, formatBRL, formatDateTime, formatRate } from "@/lib/utils";

type InvestmentsResponse = {
  ok: boolean;
  indicators: Indicators;
  suggestion: InvestmentSuggestion;
  investments: Investment[];
  portfolio: {
    total: number;
    contributed: number;
    monthlyContribution: number;
  };
  context: {
    totalDebt: number;
    freeCashFlow: number;
    emergencyFund: number;
    monthlyExpenses: number;
    monthlyIncome: number;
    maxDebtRate: number;
    checkingBalance: number;
    monthlyContribution: number;
    isDemo: boolean;
  };
};

const INVESTMENT_KIND_LABELS: Record<InvestmentKind, string> = {
  CDB: "CDB",
  TESOURO: "Tesouro Direto",
  FUNDO: "Fundo",
  ACOES: "Ações",
  FII: "FII",
  POUPANCA: "Poupança",
  CRIPTO: "Cripto",
  OUTRO: "Outro",
};

function inputToNumber(value: string) {
  const parsed = Number(value.replace(/\./g, "").replace(",", "."));
  return Number.isFinite(parsed) && parsed >= 0 ? parsed : 0;
}

const fetcher = (url: string) => getJson<InvestmentsResponse>(url);

const phases = [
  { phase: 1, title: "Saneamento", text: "Dívidas caras antes de investir" },
  { phase: 2, title: "Reserva", text: "Liquidez e segurança" },
  { phase: 3, title: "Diversificação", text: "Isenção e crescimento" },
];

export function InvestmentsPanel() {
  const { data, error, isLoading, isValidating, mutate } = useSWR<InvestmentsResponse>(
    "/api/investments",
    fetcher,
    { refreshInterval: 5 * 60_000, revalidateOnFocus: true },
  );

  const [contribution, setContribution] = React.useState("500");
  const [positionName, setPositionName] = React.useState("");
  const [positionKind, setPositionKind] = React.useState<InvestmentKind>("CDB");
  const [positionPrincipal, setPositionPrincipal] = React.useState("");
  const [positionCurrent, setPositionCurrent] = React.useState("");
  const [positionContribution, setPositionContribution] = React.useState("");
  const [savingPosition, setSavingPosition] = React.useState(false);
  const [positionError, setPositionError] = React.useState<string | null>(null);
  const [updatingId, setUpdatingId] = React.useState<string | null>(null);
  const [editValues, setEditValues] = React.useState<Record<string, string>>({});

  const suggestion = data?.suggestion;
  const context = data?.context;
  const baseContribution = context?.monthlyContribution && context.monthlyContribution > 0 ? context.monthlyContribution : 1;
  const simulated = Math.max(0, Number(contribution.replace(/\./g, "").replace(",", ".")) || 0);
  const factor = baseContribution > 0 ? simulated / baseContribution : 0;

  const savePosition = async (event: React.FormEvent) => {
    event.preventDefault();
    setPositionError(null);
    if (positionName.trim().length < 2) {
      setPositionError("Informe o nome da posição.");
      return;
    }
    const principal = inputToNumber(positionPrincipal);
    const currentValue = inputToNumber(positionCurrent);
    if (currentValue <= 0) {
      setPositionError("Informe o valor atual da posição.");
      return;
    }
    setSavingPosition(true);
    try {
      await postJson("/api/investments", {
        name: positionName.trim(),
        kind: positionKind,
        principal: principal || currentValue,
        currentValue,
        monthlyContribution: inputToNumber(positionContribution),
      });
      setPositionName("");
      setPositionPrincipal("");
      setPositionCurrent("");
      setPositionContribution("");
      await mutate();
    } catch {
      setPositionError("Não foi possível salvar a posição.");
    } finally {
      setSavingPosition(false);
    }
  };

  const updatePositionValue = async (id: string) => {
    const raw = editValues[id];
    if (raw === undefined) return;
    setUpdatingId(id);
    try {
      await patchJson(`/api/investments/${id}`, { currentValue: inputToNumber(raw) });
      setEditValues((current) => {
        const next = { ...current };
        delete next[id];
        return next;
      });
      await mutate();
    } catch {
      setPositionError("Não foi possível atualizar o valor.");
    } finally {
      setUpdatingId(null);
    }
  };

  const removePosition = async (id: string, name: string) => {
    if (!window.confirm(`Remover a posição "${name}"?`)) return;
    setUpdatingId(id);
    try {
      await deleteJson(`/api/investments/${id}`);
      await mutate();
    } catch {
      setPositionError("Não foi possível remover a posição.");
    } finally {
      setUpdatingId(null);
    }
  };

  if (isLoading) {
    return (
      <div className="flex h-72 items-center justify-center rounded-2xl border bg-card">
        <Loader2 className="size-6 animate-spin text-muted-foreground" />
      </div>
    );
  }

  if (error || !data || !suggestion || !context) {
    return (
      <div className="space-y-4">
        <h1 className="text-2xl font-semibold tracking-tight">Motor de investimentos</h1>
        <Alert variant="destructive" title="Não foi possível carregar as recomendações">
          Tente novamente em instantes.
        </Alert>
        <Button variant="outline" onClick={() => mutate()}>
          <RefreshCw className="size-4" /> Tentar novamente
        </Button>
      </div>
    );
  }

  const { indicators } = data;

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <div className="flex items-center gap-2">
            <h1 className="text-2xl font-semibold tracking-tight sm:text-3xl">Motor de investimentos</h1>
            <Badge variant="success" className="gap-1">
              <Sparkles className="size-3" /> atualização contínua
            </Badge>
          </div>
          <p className="mt-1 text-sm text-muted-foreground">
            Recomendação dinâmica baseada em Selic/CDI (BCB) e no custo efetivo das suas dívidas.
          </p>
        </div>
        <Button variant="outline" size="sm" onClick={() => mutate()} disabled={isValidating}>
          {isValidating ? <Loader2 className="size-3.5 animate-spin" /> : <RefreshCw className="size-3.5" />}
          Recalcular
        </Button>
      </div>

      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <Card className="p-4">
          <div className="flex items-center gap-2 text-[10px] uppercase tracking-wider text-muted-foreground">
            <Target className="size-3.5 text-primary" /> Fase atual
          </div>
          <p className="mt-1.5 text-lg font-semibold">Fase {suggestion.phase}</p>
          <p className="text-[10px] text-muted-foreground">{suggestion.title.split("—")[1]?.trim() ?? suggestion.title}</p>
        </Card>
        <Card className="p-4">
          <div className="flex items-center gap-2 text-[10px] uppercase tracking-wider text-muted-foreground">
            <Landmark className="size-3.5 text-red-500" /> Dívida total
          </div>
          <p className="mt-1.5 text-lg font-semibold text-red-600 dark:text-red-400">{formatBRL(context.totalDebt)}</p>
          <p className="text-[10px] text-muted-foreground">maior custo: {formatRate(context.maxDebtRate)} a.m.</p>
        </Card>
        <Card className="p-4">
          <div className="flex items-center gap-2 text-[10px] uppercase tracking-wider text-muted-foreground">
            <CircleDollarSign className="size-3.5 text-emerald-500" /> Fluxo livre
          </div>
          <p className={cn("mt-1.5 text-lg font-semibold", context.freeCashFlow >= 0 ? "text-emerald-600 dark:text-emerald-400" : "text-red-600 dark:text-red-400")}>
            {formatBRL(context.freeCashFlow)}
          </p>
          <p className="text-[10px] text-muted-foreground">renda de {formatBRL(context.monthlyIncome)}</p>
        </Card>
        <Card className="p-4">
          <div className="flex items-center gap-2 text-[10px] uppercase tracking-wider text-muted-foreground">
            <ShieldCheck className="size-3.5 text-sky-500" /> Reserva / cofre
          </div>
          <p className="mt-1.5 text-lg font-semibold">{formatBRL(context.emergencyFund)}</p>
          <p className="text-[10px] text-muted-foreground">
            {context.monthlyExpenses > 0 ? `${(context.emergencyFund / context.monthlyExpenses).toFixed(1)} meses` : "sem despesas"} de cobertura
          </p>
        </Card>
      </div>

      <div className="grid gap-3 sm:grid-cols-3">
        {phases.map((phase) => {
          const active = suggestion.phase === phase.phase;
          return (
            <div
              key={phase.phase}
              className={cn(
                "rounded-xl border p-4 transition",
                active ? "border-primary/40 bg-primary/5 shadow-glow" : "bg-card opacity-70",
              )}
            >
              <div className="flex items-center justify-between">
                <span className="text-[10px] font-semibold uppercase tracking-wider text-muted-foreground">
                  Fase {phase.phase}
                </span>
                {active ? <Badge variant="success">ativa</Badge> : null}
              </div>
              <p className="mt-1 text-sm font-semibold">{phase.title}</p>
              <p className="text-[11px] text-muted-foreground">{phase.text}</p>
            </div>
          );
        })}
      </div>

      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2">
            <Wallet className="size-4 text-primary" /> Minhas posições
          </CardTitle>
          <CardDescription>
            Registre onde o dinheiro está investido para acompanhar a evolução do patrimônio.
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          <div className="grid gap-3 sm:grid-cols-3">
            <div className="rounded-xl border bg-muted/20 p-3">
              <p className="text-[10px] uppercase tracking-wider text-muted-foreground">Valor atual</p>
              <p className="mt-1 text-lg font-semibold">{formatBRL(data.portfolio.total)}</p>
            </div>
            <div className="rounded-xl border bg-muted/20 p-3">
              <p className="text-[10px] uppercase tracking-wider text-muted-foreground">Aportado</p>
              <p className="mt-1 text-lg font-semibold">{formatBRL(data.portfolio.contributed)}</p>
            </div>
            <div className="rounded-xl border bg-muted/20 p-3">
              <p className="text-[10px] uppercase tracking-wider text-muted-foreground">Aporte mensal</p>
              <p className="mt-1 text-lg font-semibold">{formatBRL(data.portfolio.monthlyContribution)}</p>
            </div>
          </div>

          {positionError ? <Alert variant="destructive">{positionError}</Alert> : null}

          <form onSubmit={savePosition} className="grid gap-3 md:grid-cols-6">
            <div className="space-y-1.5 md:col-span-2">
              <Label htmlFor="position-name">Nome</Label>
              <Input
                id="position-name"
                value={positionName}
                onChange={(event) => setPositionName(event.target.value)}
                placeholder="Tesouro Selic 2029"
                maxLength={60}
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="position-kind">Tipo</Label>
              <Select
                id="position-kind"
                value={positionKind}
                onChange={(event) => setPositionKind(event.target.value as InvestmentKind)}
              >
                {Object.entries(INVESTMENT_KIND_LABELS).map(([value, label]) => (
                  <option key={value} value={value}>
                    {label}
                  </option>
                ))}
              </Select>
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="position-principal">Aportado</Label>
              <Input
                id="position-principal"
                inputMode="decimal"
                value={positionPrincipal}
                onChange={(event) => setPositionPrincipal(event.target.value)}
                placeholder="10.000,00"
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="position-current">Valor atual</Label>
              <Input
                id="position-current"
                inputMode="decimal"
                value={positionCurrent}
                onChange={(event) => setPositionCurrent(event.target.value)}
                placeholder="11.250,00"
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="position-contribution">Aporte/mês</Label>
              <Input
                id="position-contribution"
                inputMode="decimal"
                value={positionContribution}
                onChange={(event) => setPositionContribution(event.target.value)}
                placeholder="500,00"
              />
            </div>
            <div className="md:col-span-6">
              <Button type="submit" size="sm" disabled={savingPosition}>
                {savingPosition ? <Loader2 className="size-3.5 animate-spin" /> : <CircleDollarSign className="size-3.5" />}
                Adicionar posição
              </Button>
            </div>
          </form>

          {data.investments.length > 0 ? (
            <div className="scroll-thin overflow-x-auto rounded-xl border">
              <table className="w-full min-w-[720px] text-left text-xs">
                <thead className="bg-muted/60">
                  <tr className="text-[10px] uppercase tracking-wider text-muted-foreground">
                    <th className="px-3 py-2.5 font-medium">Posição</th>
                    <th className="px-3 py-2.5 font-medium">Tipo</th>
                    <th className="px-3 py-2.5 text-right font-medium">Aportado</th>
                    <th className="px-3 py-2.5 text-right font-medium">Valor atual</th>
                    <th className="px-3 py-2.5 text-right font-medium">Aporte/mês</th>
                    <th className="px-3 py-2.5 text-right font-medium">Ações</th>
                  </tr>
                </thead>
                <tbody>
                  {data.investments.map((investment) => (
                    <tr key={investment.id} className="border-t">
                      <td className="px-3 py-2.5 font-medium">{investment.name}</td>
                      <td className="px-3 py-2.5">
                        <Badge variant="outline">{INVESTMENT_KIND_LABELS[investment.kind]}</Badge>
                      </td>
                      <td className="px-3 py-2.5 text-right">{formatBRL(investment.principal)}</td>
                      <td className="px-3 py-2.5 text-right">
                        <div className="flex items-center justify-end gap-1.5">
                          <Input
                            aria-label={`Valor atual de ${investment.name}`}
                            className="h-8 w-28 text-right text-[11px]"
                            inputMode="decimal"
                            value={editValues[investment.id] ?? investment.currentValue.toFixed(2).replace(".", ",")}
                            onChange={(event) =>
                              setEditValues((current) => ({
                                ...current,
                                [investment.id]: event.target.value,
                              }))
                            }
                          />
                          <Button
                            type="button"
                            variant="outline"
                            size="sm"
                            className="h-8 px-2 text-[10px]"
                            disabled={updatingId === investment.id || editValues[investment.id] === undefined}
                            onClick={() => updatePositionValue(investment.id)}
                          >
                            {updatingId === investment.id ? (
                              <Loader2 className="size-3 animate-spin" />
                            ) : (
                              "Salvar"
                            )}
                          </Button>
                        </div>
                      </td>
                      <td className="px-3 py-2.5 text-right">
                        {formatBRL(investment.monthlyContribution)}
                      </td>
                      <td className="px-3 py-2.5 text-right">
                        <Button
                          type="button"
                          variant="ghost"
                          size="sm"
                          className="h-8 px-2 text-[10px] text-red-600 dark:text-red-400"
                          disabled={updatingId === investment.id}
                          onClick={() => removePosition(investment.id, investment.name)}
                        >
                          Remover
                        </Button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : (
            <p className="text-[11px] text-muted-foreground">
              Nenhuma posição registrada. Adicione a primeira acima para aparecer na Evolução mensal.
            </p>
          )}
        </CardContent>
      </Card>

      <Card className="border-primary/25 bg-gradient-to-br from-primary/8 via-card to-card">
        <CardContent className="p-6">
          <div className="flex items-start gap-3">
            <span className="flex size-11 shrink-0 items-center justify-center rounded-xl bg-primary/10 text-primary">
              <TrendingUp className="size-5" />
            </span>
            <div>
              <h2 className="text-lg font-semibold tracking-tight">{suggestion.title}</h2>
              <p className="mt-1 text-sm text-muted-foreground">{suggestion.summary}</p>
              <p className="mt-2 text-xs leading-relaxed text-muted-foreground">{suggestion.rationale}</p>
            </div>
          </div>
        </CardContent>
      </Card>

      <div>
        <h2 className="mb-3 text-sm font-semibold">Produtos sugeridos para esta fase</h2>
        <div className="grid gap-4 md:grid-cols-3">
          {suggestion.products.map((product) => (
            <Card key={product.name} className="flex flex-col">
              <CardHeader className="pb-3">
                <CardTitle className="text-sm leading-snug">{product.name}</CardTitle>
                <CardDescription>{product.taxNote}</CardDescription>
              </CardHeader>
              <CardContent className="flex flex-1 flex-col justify-between gap-4">
                <div className="grid grid-cols-2 gap-2 text-[11px]">
                  <div className="rounded-lg bg-muted/40 p-2.5">
                    <p className="text-muted-foreground">Liquidez</p>
                    <p className="mt-0.5 font-medium">{product.liquidity}</p>
                  </div>
                  <div className="rounded-lg bg-muted/40 p-2.5">
                    <p className="text-muted-foreground">Risco</p>
                    <p className="mt-0.5 font-medium">{product.risk}</p>
                  </div>
                </div>
                <div>
                  <p className="text-[10px] uppercase tracking-wider text-muted-foreground">Rendimento estimado</p>
                  <p className="mt-1 text-lg font-semibold text-emerald-600 dark:text-emerald-400">
                    {formatBRL(product.expectedAnnual)}
                    <span className="text-[11px] font-normal text-muted-foreground">/ano</span>
                  </p>
                  <p className="text-[10px] text-muted-foreground">
                    base de {formatBRL(baseContribution)}/mês aportados
                  </p>
                </div>
              </CardContent>
            </Card>
          ))}
        </div>
      </div>

      <div className="grid gap-4 lg:grid-cols-[1.15fr_.85fr]">
        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2">
              <BadgePercent className="size-4 text-primary" /> Dívida vs. renda fixa
            </CardTitle>
            <CardDescription>Comparação matemática de custo efetivo e retorno líquido</CardDescription>
          </CardHeader>
          <CardContent>
            <div className="scroll-thin overflow-x-auto">
              <table className="w-full min-w-[520px] text-left text-xs">
                <thead>
                  <tr className="border-b text-[10px] uppercase tracking-wider text-muted-foreground">
                    <th className="px-2 py-2 font-medium">Alternativa</th>
                    <th className="px-2 py-2 text-right font-medium">% a.m.</th>
                    <th className="px-2 py-2 text-right font-medium">% a.a.</th>
                    <th className="px-2 py-2 font-medium">Veredito</th>
                  </tr>
                </thead>
                <tbody>
                  {suggestion.comparison.map((row) => {
                    const expensive = row.monthlyRate > 0.02;
                    return (
                      <tr key={row.label} className="border-b border-border/60 last:border-0">
                        <td className="px-2 py-2.5 font-medium">{row.label}</td>
                        <td className={cn("px-2 py-2.5 text-right", expensive ? "text-red-600 dark:text-red-400" : "text-emerald-600 dark:text-emerald-400")}>
                          {formatRate(row.monthlyRate)}
                        </td>
                        <td className="px-2 py-2.5 text-right text-muted-foreground">{formatRate(row.annualRate)}</td>
                        <td className="px-2 py-2.5 text-[11px] text-muted-foreground">{row.verdict}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
            <div className="mt-4 flex flex-wrap gap-2 text-[10px] text-muted-foreground">
              <Badge variant="outline">Selic {formatRate(indicators.selicAnnual)} a.a.</Badge>
              <Badge variant="outline">CDI {formatRate(indicators.cdiAnnual)} a.a.</Badge>
              <Badge variant={indicators.source === "bcb" ? "success" : "warning"}>
                {indicators.source === "bcb" ? "fonte BCB" : "fallback"}
              </Badge>
              <span className="inline-flex items-center">atualizado {formatDateTime(indicators.updatedAt)}</span>
            </div>
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2">
              <Calculator className="size-4 text-primary" /> Simulador de aporte
            </CardTitle>
            <CardDescription>Veja o efeito de diferentes aportes mensais</CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            <div className="space-y-2">
              <Label htmlFor="contribution">Aporte mensal (R$)</Label>
              <Input
                id="contribution"
                inputMode="decimal"
                value={contribution}
                onChange={(event) => setContribution(event.target.value)}
              />
            </div>
            <div className="space-y-2 rounded-xl border bg-muted/30 p-3">
              {suggestion.products.map((product) => (
                <div key={product.name} className="flex items-center justify-between gap-3 text-[11px]">
                  <span className="min-w-0 truncate text-muted-foreground">{product.name}</span>
                  <span className="shrink-0 font-semibold">{formatBRL(product.expectedMonthly * factor)}/mês</span>
                </div>
              ))}
            </div>
            <p className="text-[10px] leading-relaxed text-muted-foreground">
              Projeção simples de juros compostos com base nos indicadores atuais. Não considera
              impostos, taxas ou volatilidade de mercado.
            </p>
            <Button asChild variant="outline" className="w-full">
              <Link href="/simulador">
                <Wallet className="size-4" /> Abrir simulador de amortização
              </Link>
            </Button>
          </CardContent>
        </Card>
      </div>

      <Card>
        <CardHeader className="pb-3">
          <CardTitle className="flex items-center gap-2">
            <ShieldCheck className="size-4 text-emerald-500" /> Boas práticas e dicas
          </CardTitle>
          <CardDescription>
            Hábitos que fortalecem a reserva, reduzem dívidas caras e melhoram o retorno no longo prazo.
          </CardDescription>
        </CardHeader>
        <CardContent className="grid gap-3 md:grid-cols-2">
          {FINANCIAL_BEST_PRACTICES.map((tip) => (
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
              <p className="mt-1 text-[11px] leading-relaxed text-muted-foreground">{tip.description}</p>
            </div>
          ))}
        </CardContent>
      </Card>

      <Alert variant="info" className="text-[11px]">
        <span className="inline-flex items-start gap-1.5">
          <ShieldCheck className="mt-0.5 size-3.5 shrink-0" />
          Conteúdo educacional e informativo, gerado a partir dos seus próprios dados. Não constitui
          recomendação individual de investimento (CVM).
        </span>
      </Alert>

      <div className="text-center">
        <Button asChild variant="ghost" size="sm">
          <Link href="/manual#investimentos">
            Como o motor calcula as fases <ArrowRight className="size-3.5" />
          </Link>
        </Button>
      </div>
    </div>
  );
}
