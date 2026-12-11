"use client";

import * as React from "react";
import {
  ArrowDownRight,
  CalendarClock,
  Calculator,
  Car,
  Landmark,
  Loader2,
  PiggyBank,
  Sparkles,
  TrendingDown,
  Wallet,
} from "lucide-react";
import { Alert } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input, Select } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { simulateDebt } from "@/lib/finance";
import type { Debt } from "@/lib/types";
import { formatBRL, formatPercent, safeNumber } from "@/lib/utils";
import { AmortizationChart } from "./amortization-chart";

function monthsLabel(months: number) {
  if (months >= 360) return "360+ meses (não amortiza)";
  const years = Math.floor(months / 12);
  const rest = months % 12;
  if (years === 0) return `${rest} mês(es)`;
  return `${years}a ${rest}m`;
}

export function SimulatorPanel({ debts }: { debts: Debt[] }) {
  const vehicle = debts.find((d) => d.kind === "VEHICLE");
  const payroll = debts.find((d) => d.kind === "PAYROLL_LOAN");

  const [selected, setSelected] = React.useState(vehicle ? vehicle.id : debts[0]?.id ?? "");
  const [outstanding, setOutstanding] = React.useState(
    String(vehicle?.payoffBalance ?? vehicle?.outstandingBalance ?? 25637.87).replace(".", ","),
  );
  const [rate, setRate] = React.useState(String(((vehicle?.monthlyRate ?? 0.0171) * 100).toFixed(2)).replace(".", ","));
  const [installment, setInstallment] = React.useState(String(vehicle?.installmentAmount ?? 1390.06).replace(".", ","));
  const [extra, setExtra] = React.useState("500");
  const [lump, setLump] = React.useState("0");

  const loadDebt = (id: string) => {
    setSelected(id);
    const debt = debts.find((d) => d.id === id);
    if (!debt) return;
    setOutstanding(String(debt.payoffBalance ?? debt.outstandingBalance).replace(".", ","));
    setRate(String((debt.monthlyRate * 100).toFixed(2)).replace(".", ","));
    setInstallment(String(debt.installmentAmount ?? 0).replace(".", ","));
  };

  const outstandingValue = Math.max(0, safeNumber(outstanding));
  const rateValue = Math.max(0, safeNumber(rate)) / 100;
  const installmentValue = Math.max(0, safeNumber(installment));
  const extraValue = Math.max(0, safeNumber(extra));
  const lumpValue = Math.max(0, safeNumber(lump));

  const simulation = React.useMemo(
    () =>
      simulateDebt({
        outstanding: outstandingValue,
        monthlyRate: rateValue,
        installment: installmentValue,
        extraMonthly: extraValue,
        lumpSum: lumpValue,
        maxMonths: 360,
      }),
    [outstandingValue, rateValue, installmentValue, extraValue, lumpValue],
  );

  const maxMonths = Math.max(
    simulation.baseline.points.length,
    simulation.accelerated.points.length,
  );

  const chartData = React.useMemo(
    () =>
      Array.from({ length: maxMonths }, (_, index) => ({
        month: index,
        baseline: simulation.baseline.points[index]?.balance ?? null,
        accelerated: simulation.accelerated.points[index]?.balance ?? null,
      })),
    [maxMonths, simulation],
  );

  const neverPays = simulation.baseline.finalBalance > 0.01;
  const projectedPayment = installmentValue + extraValue + (lumpValue > 0 ? lumpValue : 0);

  return (
    <div className="space-y-6">
      <div>
        <div className="flex items-center gap-2">
          <h1 className="text-2xl font-semibold tracking-tight sm:text-3xl">Simulador de amortização inversa</h1>
          <Badge variant="outline" className="hidden sm:inline-flex">
            <Sparkles className="size-3" /> de trás para frente
          </Badge>
        </div>
        <p className="mt-1 text-sm text-muted-foreground">
          Antecipe parcelas finais e veja juros economizados, prazo reduzido e a nova curva da dívida.
        </p>
      </div>

      <div className="grid gap-4 lg:grid-cols-[.85fr_1.15fr]">
        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2">
              <Calculator className="size-4 text-primary" /> Parâmetros
            </CardTitle>
            <CardDescription>Escolha um contrato ou simule livremente</CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            <div className="space-y-2">
              <Label htmlFor="contract">Contrato</Label>
              <Select id="contract" value={selected} onChange={(event) => loadDebt(event.target.value)}>
                {debts
                  .filter((debt) => debt.kind !== "OVERDRAFT")
                  .map((debt) => (
                    <option key={debt.id} value={debt.id}>
                      {debt.name}
                    </option>
                  ))}
              </Select>
            </div>

            <div className="grid gap-3 sm:grid-cols-2">
              <div className="space-y-2">
                <Label htmlFor="outstanding">Saldo devedor (R$)</Label>
                <Input
                  id="outstanding"
                  inputMode="decimal"
                  value={outstanding}
                  onChange={(event) => setOutstanding(event.target.value)}
                />
              </div>
              <div className="space-y-2">
                <Label htmlFor="rate">Taxa mensal (%)</Label>
                <Input
                  id="rate"
                  inputMode="decimal"
                  value={rate}
                  onChange={(event) => setRate(event.target.value)}
                />
              </div>
            </div>

            <div className="grid gap-3 sm:grid-cols-2">
              <div className="space-y-2">
                <Label htmlFor="installment">Parcela atual (R$)</Label>
                <Input
                  id="installment"
                  inputMode="decimal"
                  value={installment}
                  onChange={(event) => setInstallment(event.target.value)}
                />
              </div>
              <div className="space-y-2">
                <Label htmlFor="extra">Aporte extra mensal (R$)</Label>
                <Input
                  id="extra"
                  inputMode="decimal"
                  value={extra}
                  onChange={(event) => setExtra(event.target.value)}
                />
              </div>
            </div>

            <div className="space-y-2">
              <Label htmlFor="lump">Aporte único inicial (ex.: 13º salário)</Label>
              <Input
                id="lump"
                inputMode="decimal"
                value={lump}
                onChange={(event) => setLump(event.target.value)}
              />
            </div>

            {selected === vehicle?.id ? (
              <div className="rounded-xl border border-primary/20 bg-primary/5 p-3 text-[11px] text-muted-foreground">
                <p className="flex items-center gap-1.5 font-medium text-foreground">
                  <Car className="size-3.5 text-primary" /> Financiamento veicular
                </p>
                <p className="mt-1">
                  1,71% a.m. (22,56% a.a.) · 38/60 parcelas pagas · saldo para quitação à vista de{" "}
                  {formatBRL(vehicle?.payoffBalance ?? 0)}.
                </p>
              </div>
            ) : null}

            {selected === payroll?.id ? (
              <div className="rounded-xl border border-amber-500/25 bg-amber-500/5 p-3 text-[11px] text-muted-foreground">
                <p className="flex items-center gap-1.5 font-medium text-foreground">
                  <Landmark className="size-3.5 text-amber-500" /> Consignado CLT
                </p>
                <p className="mt-1">
                  Taxa de {formatPercent(payroll?.monthlyRate ?? 0)} a.m. Se a parcela estiver muito
                  próxima dos juros, o saldo quase não cai — priorize um aporte extra.
                </p>
              </div>
            ) : null}
          </CardContent>
        </Card>

        <div className="space-y-4">
          <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
            <Card className="p-4">
              <div className="flex items-center gap-1.5 text-[10px] uppercase tracking-wider text-muted-foreground">
                <CalendarClock className="size-3.5" /> Prazo sem aporte
              </div>
              <p className="mt-1.5 text-base font-semibold">{monthsLabel(simulation.baseline.months)}</p>
            </Card>
            <Card className="p-4">
              <div className="flex items-center gap-1.5 text-[10px] uppercase tracking-wider text-muted-foreground">
                <TrendingDown className="size-3.5 text-emerald-500" /> Prazo acelerado
              </div>
              <p className="mt-1.5 text-base font-semibold text-emerald-600 dark:text-emerald-400">
                {monthsLabel(simulation.accelerated.months)}
              </p>
            </Card>
            <Card className="p-4">
              <div className="flex items-center gap-1.5 text-[10px] uppercase tracking-wider text-muted-foreground">
                <ArrowDownRight className="size-3.5 text-emerald-500" /> Meses economizados
              </div>
              <p className="mt-1.5 text-base font-semibold text-emerald-600 dark:text-emerald-400">
                {simulation.monthsSaved}
              </p>
            </Card>
            <Card className="p-4">
              <div className="flex items-center gap-1.5 text-[10px] uppercase tracking-wider text-muted-foreground">
                <PiggyBank className="size-3.5 text-emerald-500" /> Juros economizados
              </div>
              <p className="mt-1.5 text-base font-semibold text-emerald-600 dark:text-emerald-400">
                {formatBRL(simulation.interestSaved)}
              </p>
            </Card>
          </div>

          <Card>
            <CardHeader className="flex-row items-start justify-between space-y-0">
              <div>
                <CardTitle>Curva de quitação</CardTitle>
                <CardDescription>Projeção mês a mês do saldo devedor</CardDescription>
              </div>
              <div className="flex flex-col items-end gap-1 text-[10px]">
                <span className="inline-flex items-center gap-1.5">
                  <span className="size-2 rounded-full bg-orange-500" /> sem antecipação
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <span className="size-2 rounded-full bg-emerald-500" /> com antecipação
                </span>
              </div>
            </CardHeader>
            <CardContent>
              <AmortizationChart data={chartData} />
            </CardContent>
          </Card>

          <div className="grid gap-3 sm:grid-cols-3">
            <Card className="p-4">
              <p className="text-[10px] uppercase tracking-wider text-muted-foreground">Juros totais (sem)</p>
              <p className="mt-1 text-sm font-semibold text-red-600 dark:text-red-400">
                {formatBRL(simulation.baseline.totalInterest)}
              </p>
            </Card>
            <Card className="p-4">
              <p className="text-[10px] uppercase tracking-wider text-muted-foreground">Juros totais (com)</p>
              <p className="mt-1 text-sm font-semibold text-emerald-600 dark:text-emerald-400">
                {formatBRL(simulation.accelerated.totalInterest)}
              </p>
            </Card>
            <Card className="p-4">
              <p className="text-[10px] uppercase tracking-wider text-muted-foreground">Desembolso mensal</p>
              <p className="mt-1 text-sm font-semibold">{formatBRL(projectedPayment)}</p>
            </Card>
          </div>
        </div>
      </div>

      {neverPays ? (
        <Alert variant="destructive" title="Parcela não cobre os juros">
          Com esta parcela, o saldo cresce ou fica praticamente estagnado. Aumente o aporte extra ou
          renegocie a dívida antes de qualquer investimento.
        </Alert>
      ) : simulation.monthsSaved > 0 ? (
        <Alert variant="success" title="Antecipação vale a pena">
          Ao direcionar {formatBRL(extraValue)} por mês (e {formatBRL(lumpValue)} de aporte inicial), você
          quita {simulation.monthsSaved} mês(es) antes e economiza {formatBRL(simulation.interestSaved)} em juros.
          O efeito é o de “apagar” as últimas parcelas, de trás para frente.
        </Alert>
      ) : (
        <Alert variant="info" title="Ajuste os parâmetros">
          Informe um aporte extra para visualizar a economia de juros. O simulador usa juros compostos
          e considera a amortização direta do principal.
        </Alert>
      )}

      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2">
            <Wallet className="size-4 text-primary" /> Como o cálculo funciona
          </CardTitle>
        </CardHeader>
        <CardContent className="grid gap-4 text-xs leading-relaxed text-muted-foreground sm:grid-cols-3">
          <div>
            <p className="font-medium text-foreground">1. Juros do mês</p>
            <p className="mt-1">Saldo devedor × taxa mensal. O valor é somado ao saldo antes da amortização.</p>
          </div>
          <div>
            <p className="font-medium text-foreground">2. Amortização</p>
            <p className="mt-1">Parcela + aporte extra + aporte único reduzem o principal, encurtando o prazo.</p>
          </div>
          <div>
            <p className="font-medium text-foreground">3. Parcelas finais</p>
            <p className="mt-1">Cada real antecipado elimina juros futuros das últimas parcelas — o efeito inverso.</p>
          </div>
        </CardContent>
      </Card>
    </div>
  );
}
