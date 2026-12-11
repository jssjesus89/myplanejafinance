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
import { cn, formatDateTime } from "@/lib/utils";

type RatesResponse = MarketRates & { ok: boolean };
type IndicatorsResponse = Indicators & { ok: boolean };

const fetcher = <T,>(url: string) => getJson<T>(url);

type Currency = "BRL" | "USD" | "EUR";

const currencyLabels: Record<Currency, string> = { BRL: "Real (BRL)", USD: "Dólar (USD)", EUR: "Euro (EUR)" };

function formatMoney(value: number, currency: Currency) {
  return new Intl.NumberFormat("pt-BR", { style: "currency", currency }).format(value);
}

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
            <p className="text-[10px] uppercase tracking-wider text-muted-foreground">Compra</p>
            <p className="mt-1 text-xl font-semibold tracking-tight">{formatMoney(quote.bid, "BRL")}</p>
          </div>
          <div className="rounded-xl border bg-muted/30 p-3">
            <p className="text-[10px] uppercase tracking-wider text-muted-foreground">Venda</p>
            <p className="mt-1 text-xl font-semibold tracking-tight">{formatMoney(quote.ask, "BRL")}</p>
          </div>
        </div>
        <p className="mt-3 flex items-center gap-1.5 text-[10px] text-muted-foreground">
          <Clock className="size-3" /> Atualizado em {formatDateTime(quote.updatedAt)}
        </p>
      </CardContent>
    </Card>
  );
}

export function ExchangePanel() {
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

  const numeric = Number(amount.replace(/\./g, "").replace(",", ".")) || 0;
  const converted = data && Number.isFinite(numeric) ? convert(numeric, from, to, data) : 0;

  const swap = () => {
    setFrom(to);
    setTo(from);
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight sm:text-3xl">Câmbio em tempo real</h1>
          <p className="mt-1 text-sm text-muted-foreground">
            Dólar e euro com atualização automática a cada 30 segundos, sem recarregar a página.
          </p>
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
            Atualizar
          </Button>
        </div>
      </div>

      {error ? (
        <div className="rounded-xl border border-amber-500/30 bg-amber-500/8 p-4 text-sm text-amber-800 dark:text-amber-200">
          Não foi possível atualizar as cotações agora. Exibindo os últimos valores disponíveis.
        </div>
      ) : null}

      {isLoading || !data ? (
        <div className="flex h-64 items-center justify-center rounded-2xl border bg-card">
          <Loader2 className="size-6 animate-spin text-muted-foreground" />
        </div>
      ) : (
        <div className="grid gap-4 md:grid-cols-2">
          <RateCard title="Dólar americano" icon={Banknote} quote={data.usd} currency="USD" />
          <RateCard title="Euro" icon={Euro} quote={data.eur} currency="EUR" />
        </div>
      )}

      <div className="grid gap-4 lg:grid-cols-[1.1fr_.9fr]">
        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2">
              <ArrowDownUp className="size-4 text-primary" /> Calculadora rápida
            </CardTitle>
            <CardDescription>Conversão BRL ↔ USD ↔ EUR com taxas de compra e venda</CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            <div className="grid gap-3 sm:grid-cols-[1fr_auto_1fr] sm:items-end">
              <div className="space-y-2">
                <Label htmlFor="fx-amount">Valor</Label>
                <Input
                  id="fx-amount"
                  inputMode="decimal"
                  value={amount}
                  onChange={(event) => setAmount(event.target.value)}
                />
              </div>
              <Button type="button" variant="outline" size="icon" onClick={swap} aria-label="Inverter moedas">
                <ArrowDownUp className="size-4" />
              </Button>
              <div className="space-y-2">
                <Label>Moeda de destino</Label>
                <Select value={to} onChange={(event) => setTo(event.target.value as Currency)}>
                  {(Object.keys(currencyLabels) as Currency[])
                    .filter((currency) => currency !== from)
                    .map((currency) => (
                      <option key={currency} value={currency}>
                        {currencyLabels[currency]}
                      </option>
                    ))}
                </Select>
              </div>
            </div>

            <div className="grid gap-3 sm:grid-cols-2">
              <div className="space-y-2">
                <Label htmlFor="fx-from">De</Label>
                <Select id="fx-from" value={from} onChange={(event) => setFrom(event.target.value as Currency)}>
                  {(Object.keys(currencyLabels) as Currency[]).map((currency) => (
                    <option key={currency} value={currency}>
                      {currencyLabels[currency]}
                    </option>
                  ))}
                </Select>
              </div>
              <div className="space-y-2">
                <Label htmlFor="fx-to">Para</Label>
                <Select id="fx-to" value={to} onChange={(event) => setTo(event.target.value as Currency)}>
                  {(Object.keys(currencyLabels) as Currency[]).map((currency) => (
                    <option key={currency} value={currency}>
                      {currencyLabels[currency]}
                    </option>
                  ))}
                </Select>
              </div>
            </div>

            <div className="rounded-2xl border bg-gradient-to-br from-primary/8 via-card to-card p-5">
              <p className="text-[10px] uppercase tracking-wider text-muted-foreground">Resultado estimado</p>
              <p className="mt-1 text-3xl font-semibold tracking-tight">
                {data ? formatMoney(converted, to) : "—"}
              </p>
              <p className="mt-1 text-[11px] text-muted-foreground">
                {formatMoney(numeric, from)} · taxa de {from === "BRL" ? "venda" : "compra"} aplicada
              </p>
              <div className="mt-4 flex flex-wrap gap-2">
                {[100, 500, 1000, 5000].map((value) => (
                  <button
                    key={value}
                    type="button"
                    onClick={() => setAmount(String(value))}
                    className="rounded-full border bg-background px-3 py-1 text-[11px] text-muted-foreground transition hover:border-primary/40 hover:text-foreground"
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
              <Wifi className="size-4 text-primary" /> Indicadores do Banco Central
            </CardTitle>
            <CardDescription>Selic e CDI via API oficial SGS/BCB</CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            <div className="grid grid-cols-2 gap-3">
              <div className="rounded-xl border bg-muted/30 p-4">
                <p className="text-[10px] uppercase tracking-wider text-muted-foreground">Selic (a.a.)</p>
                <p className="mt-1 text-xl font-semibold">
                  {indicators ? `${(indicators.selicAnnual * 100).toFixed(2)}%` : "—"}
                </p>
                <p className="text-[10px] text-muted-foreground">
                  {indicators ? `${(indicators.selicMonthly * 100).toFixed(3)}% a.m.` : "carregando..."}
                </p>
              </div>
              <div className="rounded-xl border bg-muted/30 p-4">
                <p className="text-[10px] uppercase tracking-wider text-muted-foreground">CDI (a.a.)</p>
                <p className="mt-1 text-xl font-semibold">
                  {indicators ? `${(indicators.cdiAnnual * 100).toFixed(2)}%` : "—"}
                </p>
                <p className="text-[10px] text-muted-foreground">
                  {indicators ? `${(indicators.cdiMonthly * 100).toFixed(3)}% a.m.` : "carregando..."}
                </p>
              </div>
            </div>

            <div className="rounded-xl border border-sky-500/20 bg-sky-500/5 p-3 text-[11px] leading-relaxed text-sky-900 dark:text-sky-200">
              O motor de investimentos usa estes indicadores para comparar o rendimento líquido da renda
              fixa com o custo efetivo das suas dívidas.
            </div>

            {indicators ? (
              <div className="flex items-center justify-between text-[10px] text-muted-foreground">
                <span className="inline-flex items-center gap-1">
                  <span className={cn("size-2 rounded-full", indicators.source === "bcb" ? "bg-emerald-500" : "bg-amber-500")} />
                  fonte: {indicators.source === "bcb" ? "Banco Central (SGS 11/12)" : "fallback local"}
                </span>
                <span>{formatDateTime(indicators.updatedAt)}</span>
              </div>
            ) : null}

            <Button asChild variant="outline" className="w-full">
              <a href="https://www.bcb.gov.br/estabilidadefinanceira/serieshistoricas" target="_blank" rel="noreferrer">
                Consultar séries no BCB <ArrowRight className="size-4" />
              </a>
            </Button>
          </CardContent>
        </Card>
      </div>

      <p className="text-center text-[10px] text-muted-foreground">
        Cotações: AwesomeAPI · Indicadores: Banco Central do Brasil (SGS 11 e 12). Valores apenas
        informativos; não constituem recomendação de investimento.
      </p>
    </div>
  );
}
