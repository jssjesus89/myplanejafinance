"use client";

import * as React from "react";
import useSWR from "swr";
import {
  ArrowDownUp,
  ArrowRight,
  Banknote,
  Clock,
  Euro,
  Loader2,
  RefreshCw,
  TrendingDown,
  TrendingUp,
  Wifi,
} from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input, Select } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import type { Indicators, MarketRates } from "@/lib/types";
import { getJson } from "@/lib/client";
import { useI18n } from "@/lib/i18n/provider";
import { usePrivacy } from "@/components/privacy/privacy-provider";
import { cn } from "@/lib/utils";

type RatesResponse = MarketRates & { ok: boolean };
type IndicatorsResponse = Indicators & { ok: boolean };

const fetcher = <T,>(url: string) => getJson<T>(url);

type Currency = "BRL" | "USD" | "EUR";

const currencyLabelKeys: Record<Currency, "exchange.currencyBRL" | "exchange.currencyUSD" | "exchange.currencyEUR"> = {
  BRL: "exchange.currencyBRL",
  USD: "exchange.currencyUSD",
  EUR: "exchange.currencyEUR",
};

function convert(value: number, from: Currency, to: Currency, rates: RatesResponse) {
  if (from === to) return value;
  const toBrl = (amount: number, currency: Currency) => {
    if (currency === "BRL") return amount;
    return currency === "USD" ? amount * rates.usd.bid : amount * rates.eur.bid;
  };
  const fromBrl = (amount: number, currency: Currency) => {
    if (currency === "BRL") return amount;
    return currency === "USD" ? amount / rates.usd.ask : amount / rates.eur.ask;
  };
  return fromBrl(toBrl(value, from), to);
}

function RateCard({
  title,
  icon: Icon,
  quote,
  currency,
}: {
  title: string;
  icon: React.ElementType;
  quote: MarketRates["usd"];
  currency: "USD" | "EUR";
}) {
  const { t, formatDate } = useI18n();
  const { formatMoney } = usePrivacy();
  const money = (value: number) => formatMoney(value);
  const positive = quote.pctChange >= 0;
  return (
    <Card className="relative overflow-hidden">
      <div className="absolute right-0 top-0 size-40 rounded-full bg-primary/5 blur-2xl" />
      <CardHeader className="flex-row items-start justify-between space-y-0 pb-3">
        <div className="flex items-center gap-2.5">
          <span className="flex size-10 items-center justify-center rounded-xl bg-primary/10 text-primary">
            <Icon className="size-5" />
          </span>
          <div>
            <CardTitle className="text-sm">{title}</CardTitle>
            <CardDescription>{currency}/BRL</CardDescription>
          </div>
        </div>
        <Badge variant={positive ? "success" : "destructive"} className="gap-1">
          {positive ? <TrendingUp className="size-3" /> : <TrendingDown className="size-3" />}
          {positive ? "+" : ""}
          {quote.pctChange.toFixed(2)}%
        </Badge>
      </CardHeader>
      <CardContent>
        <div className="grid grid-cols-2 gap-3">
          <div className="rounded-xl border bg-muted/30 p-3">
            <p className="text-[10px] uppercase tracking-wider text-muted-foreground">
              {t("exchange.bid")}
            </p>
            <p className="mt-1 text-xl font-semibold tracking-tight">{money(quote.bid)}</p>
          </div>
          <div className="rounded-xl border bg-muted/30 p-3">
            <p className="text-[10px] uppercase tracking-wider text-muted-foreground">
              {t("exchange.ask")}
            </p>
            <p className="mt-1 text-xl font-semibold tracking-tight">{money(quote.ask)}</p>
          </div>
        </div>
        <p className="mt-3 flex items-center gap-1.5 text-[10px] text-muted-foreground">
          <Clock className="size-3" />{" "}
          {t("exchange.updatedAt", {
            date: formatDate(quote.updatedAt, { dateStyle: "short", timeStyle: "short" }),
          })}
        </p>
      </CardContent>
    </Card>
  );
}

export function ExchangePanel() {
  const { t, formatDate } = useI18n();
  const { formatMoney: formatPrivacyMoney } = usePrivacy();
  const {
    data,
    error,
    isLoading,
    isValidating,
    mutate,
  } = useSWR<RatesResponse>("/api/rates", fetcher, {
    refreshInterval: 30_000,
    revalidateOnFocus: true,
    keepPreviousData: true,
  });
  const { data: indicators } = useSWR<IndicatorsResponse>("/api/indicators", fetcher, {
    refreshInterval: 5 * 60_000,
  });

  const [amount, setAmount] = React.useState("1000");
  const [from, setFrom] = React.useState<Currency>("BRL");
  const [to, setTo] = React.useState<Currency>("USD");

  const rawAmount = amount.trim();
  const numeric =
    (rawAmount.includes(",")
      ? Number(rawAmount.replace(/\./g, "").replace(",", "."))
      : Number(rawAmount)) || 0;
  const converted = data && Number.isFinite(numeric) ? convert(numeric, from, to, data) : 0;
  const formatMoney = (value: number, currency: Currency) =>
    formatPrivacyMoney(value, { currency });

  const swap = () => {
    setFrom(to);
    setTo(from);
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight sm:text-3xl">
            {t("exchange.realtimeTitle")}
          </h1>
          <p className="mt-1 text-sm text-muted-foreground">{t("exchange.realtimeSubtitle")}</p>
        </div>
        <div className="flex items-center gap-2">
          <Badge variant="success" className="gap-1.5">
            <span className="relative flex size-2">
              <span className="absolute inline-flex size-full animate-ping rounded-full bg-emerald-400 opacity-70" />
              <span className="relative inline-flex size-2 rounded-full bg-emerald-500" />
            </span>
            polling 30s
          </Badge>
          <Button variant="outline" size="sm" onClick={() => mutate()} disabled={isValidating}>
            {isValidating ? <Loader2 className="size-3.5 animate-spin" /> : <RefreshCw className="size-3.5" />}
            {t("exchange.refresh")}
          </Button>
        </div>
      </div>

      {error ? (
        <div className="rounded-xl border border-amber-500/30 bg-amber-500/8 p-4 text-sm text-amber-800 dark:text-amber-200">
          {t("exchange.loadError")}
        </div>
      ) : null}

      {isLoading || !data ? (
        <div className="flex h-64 items-center justify-center rounded-2xl border bg-card">
          <Loader2 className="size-6 animate-spin text-muted-foreground" />
        </div>
      ) : (
        <div className="grid gap-4 md:grid-cols-2">
          <RateCard title={t("exchange.usd")} icon={Banknote} quote={data.usd} currency="USD" />
          <RateCard title={t("exchange.eur")} icon={Euro} quote={data.eur} currency="EUR" />
        </div>
      )}

      <div className="grid gap-4 lg:grid-cols-[1.1fr_.9fr]">
        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2">
              <ArrowDownUp className="size-4 text-primary" /> {t("exchange.quickCalculator")}
            </CardTitle>
            <CardDescription>{t("exchange.quickCalculatorDesc")}</CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            <div className="grid gap-3 sm:grid-cols-[1fr_auto_1fr] sm:items-end">
              <div className="space-y-2">
                <Label htmlFor="fx-amount">{t("exchange.amount")}</Label>
                <Input
                  id="fx-amount"
                  inputMode="decimal"
                  value={amount}
                  onChange={(event) => setAmount(event.target.value)}
                />
              </div>
              <Button type="button" variant="outline" size="icon" onClick={swap} aria-label={t("exchange.swapAria")}>
                <ArrowDownUp className="size-4" />
              </Button>
              <div className="space-y-2">
                <Label>{t("exchange.targetCurrency")}</Label>
                <Select value={to} onChange={(event) => setTo(event.target.value as Currency)}>
                  {(Object.keys(currencyLabelKeys) as Currency[])
                    .filter((currency) => currency !== from)
                    .map((currency) => (
                      <option key={currency} value={currency}>
                        {t(currencyLabelKeys[currency])}
                      </option>
                    ))}
                </Select>
              </div>
            </div>

            <div className="grid gap-3 sm:grid-cols-2">
              <div className="space-y-2">
                <Label htmlFor="fx-from">{t("exchange.from")}</Label>
                <Select id="fx-from" value={from} onChange={(event) => setFrom(event.target.value as Currency)}>
                  {(Object.keys(currencyLabelKeys) as Currency[]).map((currency) => (
                    <option key={currency} value={currency}>
                      {t(currencyLabelKeys[currency])}
                    </option>
                  ))}
                </Select>
              </div>
              <div className="space-y-2">
                <Label htmlFor="fx-to">{t("exchange.to")}</Label>
                <Select id="fx-to" value={to} onChange={(event) => setTo(event.target.value as Currency)}>
                  {(Object.keys(currencyLabelKeys) as Currency[]).map((currency) => (
                    <option key={currency} value={currency}>
                      {t(currencyLabelKeys[currency])}
                    </option>
                  ))}
                </Select>
              </div>
            </div>

            <div className="rounded-2xl border bg-gradient-to-br from-primary/8 via-card to-card p-5">
              <p className="text-[10px] uppercase tracking-wider text-muted-foreground">
                {t("exchange.estimatedResult")}
              </p>
              <p className="mt-1 text-3xl font-semibold tracking-tight tabular-nums">
                {data ? formatMoney(converted, to) : "—"}
              </p>
              <p className="mt-1 text-[11px] text-muted-foreground">
                {t(from === "BRL" ? "exchange.rateAppliedAsk" : "exchange.rateAppliedBid", {
                  amount: formatMoney(numeric, from),
                })}
              </p>
              <div className="mt-4 flex flex-wrap gap-2">
                {[100, 500, 1000, 5000].map((value) => (
                  <button
                    key={value}
                    type="button"
                    onClick={() => setAmount(String(value))}
                    className="rounded-full border bg-background px-3 py-1 text-[11px] tabular-nums text-muted-foreground transition hover:border-primary/40 hover:text-foreground"
                  >
                    {formatMoney(value, "BRL")}
                  </button>
                ))}
              </div>
            </div>
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2">
              <Wifi className="size-4 text-primary" /> {t("exchange.bcbTitle")}
            </CardTitle>
            <CardDescription>{t("exchange.bcbDesc")}</CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            <div className="grid grid-cols-2 gap-3">
              <div className="rounded-xl border bg-muted/30 p-4">
                <p className="text-[10px] uppercase tracking-wider text-muted-foreground">
                  {t("exchange.selicYear")}
                </p>
                <p className="mt-1 text-xl font-semibold tabular-nums">
                  {indicators ? `${(indicators.selicAnnual * 100).toFixed(2)}%` : "—"}
                </p>
                <p className="text-[10px] text-muted-foreground">
                  {indicators
                    ? t("exchange.perMonth", { value: (indicators.selicMonthly * 100).toFixed(3) })
                    : t("exchange.loading")}
                </p>
              </div>
              <div className="rounded-xl border bg-muted/30 p-4">
                <p className="text-[10px] uppercase tracking-wider text-muted-foreground">
                  {t("exchange.cdiYear")}
                </p>
                <p className="mt-1 text-xl font-semibold tabular-nums">
                  {indicators ? `${(indicators.cdiAnnual * 100).toFixed(2)}%` : "—"}
                </p>
                <p className="text-[10px] text-muted-foreground">
                  {indicators
                    ? t("exchange.perMonth", { value: (indicators.cdiMonthly * 100).toFixed(3) })
                    : t("exchange.loading")}
                </p>
              </div>
            </div>

            <div className="rounded-xl border border-sky-500/20 bg-sky-500/5 p-3 text-[11px] leading-relaxed text-sky-900 dark:text-sky-200">
              {t("exchange.motorNote")}
            </div>

            {indicators ? (
              <div className="flex items-center justify-between text-[10px] text-muted-foreground">
                <span className="inline-flex items-center gap-1">
                  <span className={cn("size-2 rounded-full", indicators.source === "bcb" ? "bg-emerald-500" : "bg-amber-500")} />
                  {t("exchange.sourceLabel", {
                    source:
                      indicators.source === "bcb"
                        ? t("exchange.sourceBcb")
                        : t("exchange.sourceFallback"),
                  })}
                </span>
                <span>{formatDate(indicators.updatedAt, { dateStyle: "short", timeStyle: "short" })}</span>
              </div>
            ) : null}

            <Button asChild variant="outline" className="w-full">
              <a href="https://www.bcb.gov.br/estabilidadefinanceira/serieshistoricas" target="_blank" rel="noreferrer">
                {t("exchange.consultBcb")} <ArrowRight className="size-4" />
              </a>
            </Button>
          </CardContent>
        </Card>
      </div>

      <p className="text-center text-[10px] text-muted-foreground">{t("exchange.footer")}</p>
    </div>
  );
}
