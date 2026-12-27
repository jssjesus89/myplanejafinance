"use client";

import * as React from "react";
import {
  ArrowDownRight,
  CalendarClock,
  Calculator,
  Car,
  Landmark,
  PiggyBank,
  Sparkles,
  TrendingDown,
  Wallet,
} from "lucide-react";
import { Alert } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input, Select } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { AmountValue } from "@/components/ui/amount-value";
import { simulateDebt } from "@/lib/finance";
import { useI18n } from "@/lib/i18n/provider";
import { usePrivacy } from "@/components/privacy/privacy-provider";
import type { Debt } from "@/lib/types";
import { AmortizationChart } from "./amortization-chart";

function formatInputNumber(value: number, locale: "pt-BR" | "en-US") {
  const fixed = Number.isFinite(value) ? String(Number(value.toFixed(2))) : "0";
  return locale === "pt-BR" ? fixed.replace(".", ",") : fixed;
}

function parseInputNumber(raw: string) {
  const trimmed = raw.trim();
  if (!trimmed) return 0;
  if (trimmed.includes(",")) {
    const parsed = Number(trimmed.replace(/\./g, "").replace(",", ".").replace(/[^\d.-]/g, ""));
    return Number.isFinite(parsed) ? parsed : 0;
  }
  const parsed = Number(trimmed.replace(/[^\d.-]/g, ""));
  return Number.isFinite(parsed) ? parsed : 0;
}

export function SimulatorPanel({ debts }: { debts: Debt[] }) {
  const { t, locale, formatPercent } = useI18n();
  const { formatMoney: formatCurrency } = usePrivacy();
  const vehicle = debts.find((d) => d.kind === "VEHICLE");
  const payroll = debts.find((d) => d.kind === "PAYROLL_LOAN");

  const [selected, setSelected] = React.useState(vehicle ? vehicle.id : debts[0]?.id ?? "");
  const [outstanding, setOutstanding] = React.useState(
    formatInputNumber(vehicle?.payoffBalance ?? vehicle?.outstandingBalance ?? 25637.87, locale),
  );
  const [rate, setRate] = React.useState(
    formatInputNumber((vehicle?.monthlyRate ?? 0.0171) * 100, locale),
  );
  const [installment, setInstallment] = React.useState(
    formatInputNumber(vehicle?.installmentAmount ?? 1390.06, locale),
  );
  const [extra, setExtra] = React.useState("500");
  const [lump, setLump] = React.useState("0");

  const monthsLabel = (months: number) => {
    if (months >= 360) return t("simulator.months360");
    const years = Math.floor(months / 12);
    const rest = months % 12;
    if (years === 0) return t("simulator.monthsOnly", { months: rest });
    return t("simulator.monthsYears", { years, rest });
  };

  const loadDebt = (id: string) => {
    setSelected(id);
    const debt = debts.find((d) => d.id === id);
    if (!debt) return;
    setOutstanding(formatInputNumber(debt.payoffBalance ?? debt.outstandingBalance, locale));
    setRate(formatInputNumber(debt.monthlyRate * 100, locale));
    setInstallment(formatInputNumber(debt.installmentAmount ?? 0, locale));
  };

  const outstandingValue = Math.max(0, parseInputNumber(outstanding));
  const rateValue = Math.max(0, parseInputNumber(rate)) / 100;
  const installmentValue = Math.max(0, parseInputNumber(installment));
  const extraValue = Math.max(0, parseInputNumber(extra));
  const lumpValue = Math.max(0, parseInputNumber(lump));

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
          <h1 className="text-2xl font-semibold tracking-tight sm:text-3xl">
            {t("simulator.titleFull")}
          </h1>
          <Badge variant="outline" className="hidden sm:inline-flex">
            <Sparkles className="size-3" /> {t("simulator.badge")}
          </Badge>
        </div>
        <p className="mt-1 text-sm text-muted-foreground">{t("simulator.description")}</p>
      </div>

      <div className="grid gap-4 lg:grid-cols-[.85fr_1.15fr]">
        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2">
              <Calculator className="size-4 text-primary" /> {t("simulator.params")}
            </CardTitle>
            <CardDescription>{t("simulator.paramsDesc")}</CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            <div className="space-y-2">
              <Label htmlFor="contract">{t("simulator.contract")}</Label>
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
                <Label htmlFor="outstanding">{t("simulator.outstanding")}</Label>
                <Input
                  id="outstanding"
                  inputMode="decimal"
                  value={outstanding}
                  onChange={(event) => setOutstanding(event.target.value)}
                />
              </div>
              <div className="space-y-2">
                <Label htmlFor="rate">{t("simulator.monthlyRate")}</Label>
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
                <Label htmlFor="installment">{t("simulator.installmentLabel")}</Label>
                <Input
                  id="installment"
                  inputMode="decimal"
                  value={installment}
                  onChange={(event) => setInstallment(event.target.value)}
                />
              </div>
              <div className="space-y-2">
                <Label htmlFor="extra">{t("simulator.extraMonthlyLabel")}</Label>
                <Input
                  id="extra"
                  inputMode="decimal"
                  value={extra}
                  onChange={(event) => setExtra(event.target.value)}
                />
              </div>
            </div>

            <div className="space-y-2">
              <Label htmlFor="lump">{t("simulator.lumpSum")}</Label>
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
                  <Car className="size-3.5 text-primary" /> {t("simulator.vehicleBadge")}
                </p>
                <p className="mt-1">
                  {t("simulator.vehicleNote", {
                    value: formatCurrency(vehicle?.payoffBalance ?? 0),
                  })}
                </p>
              </div>
            ) : null}

            {selected === payroll?.id ? (
              <div className="rounded-xl border border-amber-500/25 bg-amber-500/5 p-3 text-[11px] text-muted-foreground">
                <p className="flex items-center gap-1.5 font-medium text-foreground">
                  <Landmark className="size-3.5 text-amber-500" /> {t("simulator.payrollBadge")}
                </p>
                <p className="mt-1">
                  {t("simulator.payrollNote", {
                    rate: formatPercent(payroll?.monthlyRate ?? 0),
                  })}
                </p>
              </div>
            ) : null}
          </CardContent>
        </Card>

        <div className="space-y-4">
          <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
            <Card className="p-4">
              <div className="flex items-center gap-1.5 text-[10px] uppercase tracking-wider text-muted-foreground">
                <CalendarClock className="size-3.5" /> {t("simulator.termBase")}
              </div>
              <p className="mt-1.5 text-base font-semibold">{monthsLabel(simulation.baseline.months)}</p>
            </Card>
            <Card className="p-4">
              <div className="flex items-center gap-1.5 text-[10px] uppercase tracking-wider text-muted-foreground">
                <TrendingDown className="size-3.5 text-emerald-600" /> {t("simulator.termAccelerated")}
              </div>
              <p className="mt-1.5 text-base font-semibold text-emerald-700 dark:text-emerald-400">
                {monthsLabel(simulation.accelerated.months)}
              </p>
            </Card>
            <Card className="p-4">
              <div className="flex items-center gap-1.5 text-[10px] uppercase tracking-wider text-muted-foreground">
                <ArrowDownRight className="size-3.5 text-emerald-600" /> {t("simulator.monthsSaved")}
              </div>
              <p className="mt-1.5 text-base font-semibold text-emerald-700 dark:text-emerald-400">
                {simulation.monthsSaved}
              </p>
            </Card>
            <Card className="p-4">
              <div className="flex items-center gap-1.5 text-[10px] uppercase tracking-wider text-muted-foreground">
                <PiggyBank className="size-3.5 text-emerald-600" /> {t("simulator.interestSaved")}
              </div>
              <AmountValue
                value={simulation.interestSaved}
                mode="signed"
                className="mt-1.5 text-base"
              />
            </Card>
          </div>

          <Card>
            <CardHeader className="flex-row items-start justify-between space-y-0">
              <div>
                <CardTitle>{t("simulator.payoffCurve")}</CardTitle>
                <CardDescription>{t("simulator.payoffCurveDesc")}</CardDescription>
              </div>
              <div className="flex flex-col items-end gap-1 text-[10px]">
                <span className="inline-flex items-center gap-1.5">
                  <span className="size-2 rounded-full bg-red-600" /> {t("simulator.legendBase")}
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <span className="size-2 rounded-full bg-emerald-600" /> {t("simulator.legendAccelerated")}
                </span>
              </div>
            </CardHeader>
            <CardContent>
              <AmortizationChart data={chartData} />
            </CardContent>
          </Card>

          <div className="grid gap-3 sm:grid-cols-3">
            <Card className="p-4">
              <p className="text-[10px] uppercase tracking-wider text-muted-foreground">
                {t("simulator.totalInterestBase")}
              </p>
              <AmountValue
                value={simulation.baseline.totalInterest}
                transactionType="EXPENSE"
                className="mt-1 text-sm"
              />
            </Card>
            <Card className="p-4">
              <p className="text-[10px] uppercase tracking-wider text-muted-foreground">
                {t("simulator.totalInterestAccelerated")}
              </p>
              <AmountValue
                value={simulation.accelerated.totalInterest}
                transactionType="EXPENSE"
                className="mt-1 text-sm"
              />
            </Card>
            <Card className="p-4">
              <p className="text-[10px] uppercase tracking-wider text-muted-foreground">
                {t("simulator.monthlyDisbursement")}
              </p>
              <AmountValue
                value={projectedPayment}
                transactionType="EXPENSE"
                className="mt-1 text-sm"
              />
            </Card>
          </div>
        </div>
      </div>

      {neverPays ? (
        <Alert variant="destructive" title={t("simulator.neverPaysTitle")}>
          {t("simulator.neverPaysText")}
        </Alert>
      ) : simulation.monthsSaved > 0 ? (
        <Alert variant="success" title={t("simulator.worthTitle")}>
          {t("simulator.worthText", {
            extra: formatCurrency(extraValue),
            lump: formatCurrency(lumpValue),
            months: simulation.monthsSaved,
            saved: formatCurrency(simulation.interestSaved),
          })}
        </Alert>
      ) : (
        <Alert variant="info" title={t("simulator.adjustTitle")}>
          {t("simulator.adjustText")}
        </Alert>
      )}

      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2">
            <Wallet className="size-4 text-primary" /> {t("simulator.howTitle")}
          </CardTitle>
        </CardHeader>
        <CardContent className="grid gap-4 text-xs leading-relaxed text-muted-foreground sm:grid-cols-3">
          <div>
            <p className="font-medium text-foreground">{t("simulator.how1Title")}</p>
            <p className="mt-1">{t("simulator.how1Text")}</p>
          </div>
          <div>
            <p className="font-medium text-foreground">{t("simulator.how2Title")}</p>
            <p className="mt-1">{t("simulator.how2Text")}</p>
          </div>
          <div>
            <p className="font-medium text-foreground">{t("simulator.how3Title")}</p>
            <p className="mt-1">{t("simulator.how3Text")}</p>
          </div>
        </CardContent>
      </Card>
    </div>
  );
}
