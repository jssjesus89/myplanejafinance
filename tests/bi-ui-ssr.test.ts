import * as React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";

vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: () => {}, replace: () => {}, refresh: () => {} }),
  usePathname: () => "/laboratorio",
  useSearchParams: () => new URLSearchParams(),
}));

import { PrivacyPreferencesProvider } from "@/components/privacy/privacy-provider";
import { BiFilterProvider } from "@/components/bi/bi-filter-provider";
import { BiKpiCard } from "@/components/bi/visuals/bi-kpi-card";
import { BiWaterfallWidget } from "@/components/bi/visuals/bi-waterfall";
import { buildBiDataset, type BiDataset } from "@/lib/bi/dataset";
import type { Account, Category, Transaction } from "@/lib/types";

const CATEGORIES: Category[] = [
  {
    id: "cat-salary",
    name: "Salário e Proventos",
    slug: "salario",
    color: "#16a34a",
    icon: "wallet",
    kind: "INCOME",
    isDefault: true,
    keywords: [],
  },
  {
    id: "cat-food",
    name: "Alimentação",
    slug: "alimentacao",
    color: "#f97316",
    icon: "basket",
    kind: "EXPENSE",
    isDefault: true,
    keywords: [],
  },
];

const ACCOUNT = {
  id: "acc-1",
  name: "Conta corrente",
  kind: "checking",
  displayAlias: "Conta 01",
  sortOrder: 1,
  isActive: true,
  balance: 0,
  overdraftLimit: null,
  monthlyRate: 0.08,
  openingBalance: 4321.09,
  lastStatementDate: null,
  lastBalanceVerified: true,
} as Account;

const TRANSACTIONS: Transaction[] = [
  {
    id: "t-income",
    type: "INCOME",
    description: "Salário sintético",
    merchant: null,
    amount: 9876.54,
    occurredAt: "2026-09-05T12:00:00.000Z",
    categoryId: "cat-salary",
    category: CATEGORIES[0]!,
    isReimbursable: false,
    reimbursementStatus: "NONE",
    scope: "PERSONAL",
    installmentCurrent: null,
    installmentTotal: null,
    source: "MANUAL",
    paymentMethod: "PIX",
    accountId: "acc-1",
    createdAt: "2026-09-05T12:00:00.000Z",
  },
  {
    id: "t-expense",
    type: "EXPENSE",
    description: "Mercado sintético",
    merchant: null,
    amount: 1234.56,
    occurredAt: "2026-09-06T12:00:00.000Z",
    categoryId: "cat-food",
    category: CATEGORIES[1]!,
    isReimbursable: false,
    reimbursementStatus: "NONE",
    scope: "PERSONAL",
    installmentCurrent: null,
    installmentTotal: null,
    source: "CSV",
    paymentMethod: "PIX",
    accountId: "acc-1",
    manualAmountOverride: true,
    createdAt: "2026-09-06T12:00:00.000Z",
  },
];

function dataset(mode: "nominal" | "index"): BiDataset {
  return buildBiDataset({
    now: new Date("2026-09-15T12:00:00.000Z"),
    mode,
    locale: "pt-BR",
    transactions: TRANSACTIONS,
    categories: CATEGORIES,
    accounts: [ACCOUNT],
    debts: [],
  });
}

function renderWithProviders(
  data: BiDataset,
  prefs: { stealth?: boolean; indexMode?: boolean },
  child: React.ReactNode,
): string {
  return renderToStaticMarkup(
    React.createElement(PrivacyPreferencesProvider, {
      initialPreferences: prefs,
      children: React.createElement(BiFilterProvider, {
        dataset: data,
        children: child,
      }),
    }),
  );
}

function attributeValues(html: string): string[] {
  return Array.from(html.matchAll(/(?:aria-label|title)="([^"]*)"/g)).map((match) => match[1] ?? "");
}

describe("Estúdio BI — SSR mascarado (Modo Discreto) e Modo Índice sem vazamento", () => {
  it("Modo Discreto não deixa valores reais no DOM, aria-label ou title", () => {
    const html = renderWithProviders(
      dataset("nominal"),
      { stealth: true },
      React.createElement(
        React.Fragment,
        null,
        React.createElement(BiKpiCard, { metric: "income" }),
        React.createElement(BiKpiCard, { metric: "expenses" }),
        React.createElement(BiWaterfallWidget),
      ),
    );
    expect(html).toContain("R$ ••••,••");
    expect(html).not.toContain("9.876,54");
    expect(html).not.toContain("9876.54");
    expect(html).not.toContain("1.234,56");
    expect(html).not.toContain("1234.56");
    expect(html).not.toMatch(/R\$\s*[\d.]/i);
    const attrs = attributeValues(html).join(" | ");
    expect(attrs).not.toMatch(/9\.?876/);
    expect(attrs).not.toMatch(/1\.?234/);
    expect(attrs).not.toMatch(/R\$\s*[\d.]/i);
  });

  it("Modo Índice (Base 100) renderiza pontos e jamais reais", () => {
    const indexed = dataset("index");
    const html = renderWithProviders(
      indexed,
      { stealth: false, indexMode: true },
      React.createElement(
        React.Fragment,
        null,
        React.createElement(BiKpiCard, { metric: "income" }),
        React.createElement(BiKpiCard, { metric: "expenses" }),
        React.createElement(BiWaterfallWidget),
      ),
    );
    expect(html).toContain("pts");
    expect(html).not.toMatch(/R\$\s*[\d.]/i);
    expect(html).not.toContain("9.876,54");
    expect(html).not.toContain("9876.54");
    expect(html).not.toContain("1.234,56");
    expect(html).not.toContain("1234.56");
    // No modo índice o dataset já é normalizado: renda base = 100,00 pts.
    expect(indexed.rows.find((row) => row.id === "t-income")!.value).toBe(10000);
    const attrs = attributeValues(html).join(" | ");
    expect(attrs).not.toMatch(/R\$\s*[\d.]/i);
    expect(attrs).not.toMatch(/9\.?876/);
  });

  it("Modo nominal (sem máscara) exibe os valores formatados e o selo de ajuste manual", () => {
    const html = renderWithProviders(
      dataset("nominal"),
      { stealth: false },
      React.createElement(BiWaterfallWidget),
    );
    expect(html).toContain("4.321,09");
    expect(html).toContain("12.963,07");
    expect(html).toContain("bi-manual-count-badge-waterfall");
    expect(html).toContain("Fechamento conferido em centavos");
  });
});
