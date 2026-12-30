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
import { AmountValue } from "@/components/ui/amount-value";
import type { Indicators, Investment, InvestmentKind, InvestmentSuggestion } from "@/lib/types";
import { financialBestPracticesFor } from "@/lib/finance/evolution";
import { deleteJson, getJson, patchJson, postJson } from "@/lib/client";
import { useI18n } from "@/lib/i18n/provider";
import { usePrivacy } from "@/components/privacy/privacy-provider";
import type { MessageKey } from "@/lib/i18n";
import { cn } from "@/lib/utils";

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

function formatInputNumber(value: number, locale: "pt-BR" | "en-US") {
  const fixed = Number.isFinite(value) ? String(Number(value.toFixed(2))) : "0";
  return locale === "pt-BR" ? fixed.replace(".", ",") : fixed;
}

function inputToNumber(value: string) {
  const trimmed = value.trim();
  if (!trimmed) return 0;
  const parsed = trimmed.includes(",")
    ? Number(trimmed.replace(/\./g, "").replace(",", "."))
    : Number(trimmed);
  return Number.isFinite(parsed) && parsed >= 0 ? parsed : 0;
}

const fetcher = (url: string) => getJson<InvestmentsResponse>(url);

export function InvestmentsPanel() {
  const { t, locale, formatDate, formatPercent } = useI18n();
  const { formatMoney } = usePrivacy();
  const { data, error, isLoading, isValidating, mutate } = useSWR<InvestmentsResponse>(
    `/api/investments?locale=${locale}`,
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

  const kindLabel = (kind: InvestmentKind) =>
    kind === "CDB" ? "CDB" : t(`investments.kind.${kind}` as MessageKey);

  const phases = [
    { phase: 1, title: t("investments.phase1Title"), text: t("investments.phase1Text") },
    { phase: 2, title: t("investments.phase2Title"), text: t("investments.phase2Text") },
    { phase: 3, title: t("investments.phase3Title"), text: t("investments.phase3Text") },
  ];

  const suggestion = data?.suggestion;
  const context = data?.context;
  const baseContribution = context?.monthlyContribution && context.monthlyContribution > 0 ? context.monthlyContribution : 1;
  const simulated = Math.max(0, inputToNumber(contribution));
  const factor = baseContribution > 0 ? simulated / baseContribution : 0;

  const savePosition = async (event: React.FormEvent) => {
    event.preventDefault();
    setPositionError(null);
    if (positionName.trim().length < 2) {
      setPositionError(t("investments.positionNameError"));
      return;
    }
    const principal = inputToNumber(positionPrincipal);
    const currentValue = inputToNumber(positionCurrent);
    if (currentValue <= 0) {
      setPositionError(t("investments.positionValueError"));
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
      setPositionError(t("investments.positionSaveError"));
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
      setPositionError(t("investments.positionUpdateError"));
    } finally {
      setUpdatingId(null);
    }
  };

  const removePosition = async (id: string, name: string) => {
    if (!window.confirm(t("investments.positionRemoveConfirm", { name }))) return;
    setUpdatingId(id);
    try {
      await deleteJson(`/api/investments/${id}`);
      await mutate();
    } catch {
      setPositionError(t("investments.positionRemoveError"));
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
        <h1 className="text-2xl font-semibold tracking-tight">{t("investments.engineTitle")}</h1>
        <Alert variant="destructive" title={t("investments.loadErrorTitle")}>
          {t("investments.loadErrorText")}
        </Alert>
        <Button variant="outline" onClick={() => mutate()}>
          <RefreshCw className="size-4" /> {t("investments.retry")}
        </Button>
      </div>
    );
  }

  const { indicators } = data;
  const tips = financialBestPracticesFor(locale);

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <div className="flex items-center gap-2">
            <h1 className="text-2xl font-semibold tracking-tight sm:text-3xl">
              {t("investments.engineTitle")}
            </h1>
            <Badge variant="success" className="gap-1">
              <Sparkles className="size-3" /> {t("investments.engineBadge")}
            </Badge>
          </div>
          <p className="mt-1 text-sm text-muted-foreground">{t("investments.engineSubtitle")}</p>
        </div>
        <Button variant="outline" size="sm" onClick={() => mutate()} disabled={isValidating}>
          {isValidating ? <Loader2 className="size-3.5 animate-spin" /> : <RefreshCw className="size-3.5" />}
          {t("investments.recalculate")}
        </Button>
      </div>

      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <Card className="p-4">
          <div className="flex items-center gap-2 text-[10px] uppercase tracking-wider text-muted-foreground">
            <Target className="size-3.5 text-primary" /> {t("investments.currentPhase")}
          </div>
          <p className="mt-1.5 text-lg font-semibold">
            {t("investments.phaseN", { n: suggestion.phase })}
          </p>
          <p className="text-[10px] text-muted-foreground">
            {suggestion.title.split("—")[1]?.trim() ?? suggestion.title}
          </p>
        </Card>
        <Card className="p-4">
          <div className="flex items-center gap-2 text-[10px] uppercase tracking-wider text-muted-foreground">
            <Landmark className="size-3.5 text-rose-600" /> {t("investments.totalDebt")}
          </div>
          <AmountValue value={context.totalDebt} mode="debt" className="mt-1.5 text-lg" />
          <p className="text-[10px] text-muted-foreground">
            {t("investments.maxCost", { rate: formatPercent(context.maxDebtRate, 2) })}
          </p>
        </Card>
        <Card className="p-4">
          <div className="flex items-center gap-2 text-[10px] uppercase tracking-wider text-muted-foreground">
            <CircleDollarSign className="size-3.5 text-emerald-600" /> {t("investments.freeCashFlow")}
          </div>
          <AmountValue value={context.freeCashFlow} mode="signed" className="mt-1.5 text-lg" />
          <p className="text-[10px] text-muted-foreground">
            {t("investments.incomeOf", { value: formatMoney(context.monthlyIncome) })}
          </p>
        </Card>
        <Card className="p-4">
          <div className="flex items-center gap-2 text-[10px] uppercase tracking-wider text-muted-foreground">
            <ShieldCheck className="size-3.5 text-sky-500" /> {t("investments.reservePocket")}
          </div>
          <AmountValue value={context.emergencyFund} mode="signed" className="mt-1.5 text-lg" />
          <p className="text-[10px] text-muted-foreground">
            {context.monthlyExpenses > 0
              ? `${t("investments.coverageMonths", {
                  months: (context.emergencyFund / context.monthlyExpenses).toFixed(1),
                })} ${t("investments.coverageSuffix")}`
              : t("investments.coverageNoExpenses")}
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
                  {t("investments.phaseN", { n: phase.phase })}
                </span>
                {active ? <Badge variant="success">{t("investments.phaseActive")}</Badge> : null}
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
            <Wallet className="size-4 text-primary" /> {t("investments.portfolio")}
          </CardTitle>
          <CardDescription>{t("investments.positionsDesc")}</CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          <div className="grid gap-3 sm:grid-cols-3">
            <div className="rounded-xl border bg-muted/20 p-3">
              <p className="text-[10px] uppercase tracking-wider text-muted-foreground">
                {t("investments.currentValue")}
              </p>
              <AmountValue value={data.portfolio.total} mode="signed" className="mt-1 text-lg" />
            </div>
            <div className="rounded-xl border bg-muted/20 p-3">
              <p className="text-[10px] uppercase tracking-wider text-muted-foreground">
                {t("investments.contributedShort")}
              </p>
              <AmountValue value={data.portfolio.contributed} mode="informative" className="mt-1 text-lg" />
            </div>
            <div className="rounded-xl border bg-muted/20 p-3">
              <p className="text-[10px] uppercase tracking-wider text-muted-foreground">
                {t("investments.monthlyContribution")}
              </p>
              <AmountValue
                value={data.portfolio.monthlyContribution}
                mode="informative"
                className="mt-1 text-lg"
              />
            </div>
          </div>

          {positionError ? <Alert variant="destructive">{positionError}</Alert> : null}

          <form onSubmit={savePosition} className="grid gap-3 md:grid-cols-6">
            <div className="space-y-1.5 md:col-span-2">
              <Label htmlFor="position-name">{t("investments.nameLabel")}</Label>
              <Input
                id="position-name"
                value={positionName}
                onChange={(event) => setPositionName(event.target.value)}
                placeholder="Tesouro Selic 2029"
                maxLength={60}
              />
              <p className="text-[10px] leading-snug text-muted-foreground" data-testid="free-text-pii-notice">
                {t("privacy.freeTextPiiNotice")}
              </p>
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="position-kind">{t("common.type")}</Label>
              <Select
                id="position-kind"
                value={positionKind}
                onChange={(event) => setPositionKind(event.target.value as InvestmentKind)}
              >
                {(["CDB", "TESOURO", "FUNDO", "ACOES", "FII", "POUPANCA", "CRIPTO", "OUTRO"] as InvestmentKind[]).map(
                  (kind) => (
                    <option key={kind} value={kind}>
                      {kindLabel(kind)}
                    </option>
                  ),
                )}
              </Select>
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="position-principal">{t("investments.contributedShort")}</Label>
              <Input
                id="position-principal"
                inputMode="decimal"
                value={positionPrincipal}
                onChange={(event) => setPositionPrincipal(event.target.value)}
                placeholder={t("investments.placeholderPrincipal")}
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="position-current">{t("investments.currentValue")}</Label>
              <Input
                id="position-current"
                inputMode="decimal"
                value={positionCurrent}
                onChange={(event) => setPositionCurrent(event.target.value)}
                placeholder={t("investments.placeholderCurrent")}
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="position-contribution">{t("investments.monthlyShort")}</Label>
              <Input
                id="position-contribution"
                inputMode="decimal"
                value={positionContribution}
                onChange={(event) => setPositionContribution(event.target.value)}
                placeholder={t("investments.placeholderContribution")}
              />
            </div>
            <div className="md:col-span-6">
              <Button type="submit" size="sm" disabled={savingPosition}>
                {savingPosition ? <Loader2 className="size-3.5 animate-spin" /> : <CircleDollarSign className="size-3.5" />}
                {t("investments.add")}
              </Button>
            </div>
          </form>

          {data.investments.length > 0 ? (
            <div className="scroll-thin overflow-x-auto rounded-xl border">
              <table className="w-full min-w-[720px] text-left text-xs">
                <thead className="bg-muted/60">
                  <tr className="text-[10px] uppercase tracking-wider text-muted-foreground">
                    <th className="px-3 py-2.5 font-medium">{t("investments.positionCol")}</th>
                    <th className="px-3 py-2.5 font-medium">{t("common.type")}</th>
                    <th className="px-3 py-2.5 text-right font-medium">{t("investments.contributedShort")}</th>
                    <th className="px-3 py-2.5 text-right font-medium">{t("investments.currentValue")}</th>
                    <th className="px-3 py-2.5 text-right font-medium">{t("investments.monthlyShort")}</th>
                    <th className="px-3 py-2.5 text-right font-medium">{t("common.actions")}</th>
                  </tr>
                </thead>
                <tbody>
                  {data.investments.map((investment) => (
                    <tr key={investment.id} className="border-t">
                      <td className="px-3 py-2.5 font-medium">{investment.name}</td>
                      <td className="px-3 py-2.5">
                        <Badge variant="outline">{kindLabel(investment.kind)}</Badge>
                      </td>
                      <td className="px-3 py-2.5 text-right">
                        <AmountValue
                          value={investment.principal}
                          mode="informative"
                          className="justify-end text-xs"
                        />
                      </td>
                      <td className="px-3 py-2.5 text-right">
                        <div className="flex items-center justify-end gap-1.5">
                          <Input
                            aria-label={t("investments.currentValueAria", { name: investment.name })}
                            className="h-8 w-28 text-right text-[11px]"
                            inputMode="decimal"
                            value={
                              editValues[investment.id] ??
                              formatInputNumber(investment.currentValue, locale)
                            }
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
                              t("common.save")
                            )}
                          </Button>
                        </div>
                      </td>
                      <td className="px-3 py-2.5 text-right">
                        <AmountValue
                          value={investment.monthlyContribution}
                          mode="informative"
                          className="justify-end text-xs"
                        />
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
                          {t("investments.remove")}
                        </Button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : (
            <p className="text-[11px] text-muted-foreground">{t("investments.positionsEmpty")}</p>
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
        <h2 className="mb-3 text-sm font-semibold">{t("investments.suggestedTitle")}</h2>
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
                    <p className="text-muted-foreground">{t("investments.liquidity")}</p>
                    <p className="mt-0.5 font-medium">{product.liquidity}</p>
                  </div>
                  <div className="rounded-lg bg-muted/40 p-2.5">
                    <p className="text-muted-foreground">{t("investments.risk")}</p>
                    <p className="mt-0.5 font-medium">{product.risk}</p>
                  </div>
                </div>
                <div>
                  <p className="text-[10px] uppercase tracking-wider text-muted-foreground">
                    {t("investments.estimatedYield")}
                  </p>
                  <p className="mt-1 text-lg font-semibold">
                    <AmountValue
                      value={product.expectedAnnual}
                      transactionType="INCOME"
                      className="text-lg"
                    />
                    <span className="text-[11px] font-normal text-muted-foreground">
                      {t("investments.perYear")}
                    </span>
                  </p>
                  <p className="text-[10px] text-muted-foreground">
                    {t("investments.basedOn", { value: formatMoney(baseContribution) })}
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
              <BadgePercent className="size-4 text-primary" /> {t("investments.debtVsFixed")}
            </CardTitle>
            <CardDescription>{t("investments.debtVsFixedDesc")}</CardDescription>
          </CardHeader>
          <CardContent>
            <div className="scroll-thin overflow-x-auto">
              <table className="w-full min-w-[520px] text-left text-xs">
                <thead>
                  <tr className="border-b text-[10px] uppercase tracking-wider text-muted-foreground">
                    <th className="px-2 py-2 font-medium">{t("investments.alternative")}</th>
                    <th className="px-2 py-2 text-right font-medium">% a.m.</th>
                    <th className="px-2 py-2 text-right font-medium">% a.a.</th>
                    <th className="px-2 py-2 font-medium">{t("investments.verdict")}</th>
                  </tr>
                </thead>
                <tbody>
                  {suggestion.comparison.map((row) => {
                    const expensive = row.monthlyRate > 0.02;
                    return (
                      <tr key={row.label} className="border-b border-border/60 last:border-0">
                        <td className="px-2 py-2.5 font-medium">{row.label}</td>
                        <td className={cn("px-2 py-2.5 text-right tabular-nums", expensive ? "text-red-600 dark:text-red-400" : "text-emerald-700 dark:text-emerald-400")}>
                          {formatPercent(row.monthlyRate, 2)}
                        </td>
                        <td className="px-2 py-2.5 text-right tabular-nums text-muted-foreground">
                          {formatPercent(row.annualRate, 2)}
                        </td>
                        <td className="px-2 py-2.5 text-[11px] text-muted-foreground">{row.verdict}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
            <div className="mt-4 flex flex-wrap gap-2 text-[10px] text-muted-foreground">
              <Badge variant="outline">Selic {formatPercent(indicators.selicAnnual, 2)} a.a.</Badge>
              <Badge variant="outline">CDI {formatPercent(indicators.cdiAnnual, 2)} a.a.</Badge>
              <Badge variant={indicators.source === "bcb" ? "success" : "warning"}>
                {indicators.source === "bcb" ? t("investments.sourceBcb") : t("investments.sourceFallback")}
              </Badge>
              <span className="inline-flex items-center">
                {t("investments.updatedAt", {
                  date: formatDate(indicators.updatedAt, { dateStyle: "short", timeStyle: "short" }),
                })}
              </span>
            </div>
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2">
              <Calculator className="size-4 text-primary" /> {t("investments.contributionSim")}
            </CardTitle>
            <CardDescription>{t("investments.contributionSimDesc")}</CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            <div className="space-y-2">
              <Label htmlFor="contribution">{t("investments.monthlyContributionLabel")}</Label>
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
                  <span className="inline-flex shrink-0 items-center gap-1">
                    <AmountValue
                      value={product.expectedMonthly * factor}
                      transactionType="INCOME"
                      className="text-[11px]"
                    />
                    <span className="text-muted-foreground">
                      {locale === "en-US" ? "/month" : "/mês"}
                    </span>
                  </span>
                </div>
              ))}
            </div>
            <p className="text-[10px] leading-relaxed text-muted-foreground">
              {t("investments.projectionNote")}
            </p>
            <Button asChild variant="outline" className="w-full">
              <Link href="/simulador">
                <Wallet className="size-4" /> {t("investments.openSimulator")}
              </Link>
            </Button>
          </CardContent>
        </Card>
      </div>

      <Card>
        <CardHeader className="pb-3">
          <CardTitle className="flex items-center gap-2">
            <ShieldCheck className="size-4 text-emerald-600" /> {t("investments.bestPracticesTitle")}
          </CardTitle>
          <CardDescription>{t("investments.bestPracticesDesc")}</CardDescription>
        </CardHeader>
        <CardContent className="grid gap-3 md:grid-cols-2">
          {tips.map((tip) => (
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
                  {t(`investments.priority.${tip.priority}` as MessageKey)}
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
          {t("investments.educationalNote")}
        </span>
      </Alert>

      <div className="text-center">
        <Button asChild variant="ghost" size="sm">
          <Link href="/manual#investimentos">
            {t("investments.howEngine")} <ArrowRight className="size-3.5" />
          </Link>
        </Button>
      </div>
    </div>
  );
}
