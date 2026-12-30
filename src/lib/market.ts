import { logFailure } from "@/lib/logger";
import type { Indicators, MarketRates } from "@/lib/types";

const FALLBACK_RATES = {
  usd: { bid: 5.47, ask: 5.48, pctChange: 0.12, name: "Dólar Americano/Real Brasileiro" },
  eur: { bid: 5.92, ask: 5.94, pctChange: -0.08, name: "Euro/Real Brasileiro" },
};

type AwesomeQuote = {
  bid?: string;
  ask?: string;
  pctChange?: string;
  create_date?: string;
  name?: string;
};

export async function getRates(): Promise<MarketRates> {
  // Bypass exclusivo de E2E: evita dependência de APIs externas nos testes.
  if (process.env.E2E_DISABLE_EXTERNAL_APIS === "true") {
    return {
      usd: { ...FALLBACK_RATES.usd, updatedAt: new Date().toISOString() },
      eur: { ...FALLBACK_RATES.eur, updatedAt: new Date().toISOString() },
      source: "fallback",
      fetchedAt: new Date().toISOString(),
    };
  }
  try {
    const response = await fetch(
      "https://economia.awesomeapi.com.br/json/last/USD-BRL,EUR-BRL",
      {
        headers: { Accept: "application/json" },
        next: { revalidate: 25 },
        signal: AbortSignal.timeout(6000),
      },
    );
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    const data = (await response.json()) as { USDBRL?: AwesomeQuote; EURBRL?: AwesomeQuote };
    const usd = data.USDBRL;
    const eur = data.EURBRL;
    if (!usd?.bid || !eur?.bid) throw new Error("Payload inválido");

    return {
      usd: {
        bid: Number(usd.bid),
        ask: Number(usd.ask ?? usd.bid),
        pctChange: Number(usd.pctChange ?? 0),
        updatedAt: usd.create_date ? new Date(usd.create_date.replace(" ", "T")).toISOString() : new Date().toISOString(),
        name: usd.name ?? FALLBACK_RATES.usd.name,
      },
      eur: {
        bid: Number(eur.bid),
        ask: Number(eur.ask ?? eur.bid),
        pctChange: Number(eur.pctChange ?? 0),
        updatedAt: eur.create_date ? new Date(eur.create_date.replace(" ", "T")).toISOString() : new Date().toISOString(),
        name: eur.name ?? FALLBACK_RATES.eur.name,
      },
      source: "awesomeapi",
      fetchedAt: new Date().toISOString(),
    };
  } catch (error) {
    logFailure("warn", "market.rates_fallback", error);
    return {
      usd: { ...FALLBACK_RATES.usd, updatedAt: new Date().toISOString() },
      eur: { ...FALLBACK_RATES.eur, updatedAt: new Date().toISOString() },
      source: "fallback",
      fetchedAt: new Date().toISOString(),
    };
  }
}

type SgsPoint = { data: string; valor: string };

async function fetchSgs(series: number): Promise<number | null> {
  try {
    const response = await fetch(
      `https://api.bcb.gov.br/dados/serie/bcdata.sgs.${series}/dados/ultimos/1?formato=json`,
      {
        headers: { Accept: "application/json" },
        next: { revalidate: 1800 },
        signal: AbortSignal.timeout(6000),
      },
    );
    if (!response.ok) return null;
    const points = (await response.json()) as SgsPoint[];
    const value = Number(points?.[0]?.valor?.replace(",", "."));
    return Number.isFinite(value) ? value : null;
  } catch {
    return null;
  }
}

export async function getIndicators(): Promise<Indicators> {
  // Bypass exclusivo de E2E: usa fallback imediato e determinístico.
  if (process.env.E2E_DISABLE_EXTERNAL_APIS === "true") {
    const selicAnnual = 0.15;
    const cdiAnnual = 0.149;
    return {
      selicAnnual,
      cdiAnnual,
      selicMonthly: Math.pow(1 + selicAnnual, 1 / 12) - 1,
      cdiMonthly: Math.pow(1 + cdiAnnual, 1 / 12) - 1,
      source: "fallback",
      updatedAt: new Date().toISOString(),
    };
  }

  const [selic, cdi] = await Promise.all([fetchSgs(11), fetchSgs(12)]);
  const selicAnnual = selic && selic > 0 ? selic / 100 : 0.15;
  const cdiAnnual = cdi && cdi > 0 ? cdi / 100 : 0.149;

  return {
    selicAnnual,
    cdiAnnual,
    selicMonthly: Math.pow(1 + selicAnnual, 1 / 12) - 1,
    cdiMonthly: Math.pow(1 + cdiAnnual, 1 / 12) - 1,
    source: selic && cdi ? "bcb" : "fallback",
    updatedAt: new Date().toISOString(),
  };
}
