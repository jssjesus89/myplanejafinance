import { expect, test, type APIRequestContext, type Page } from "@playwright/test";

const DEMO = { email: "demo@consultor.finance", password: "Demo@12345" };

type StorageState = Awaited<ReturnType<APIRequestContext["storageState"]>>;

// Login único por arquivo: o endpoint tem rate limit de 10 tentativas por e-mail a
// cada 15 minutos, então reutilizamos o cookie em vez de autenticar em cada teste.
let storageState: StorageState;

test.beforeAll(async ({ playwright, baseURL }) => {
  const context = await playwright.request.newContext({ baseURL });
  const response = await context.post("/api/auth/login", {
    data: DEMO,
    headers: { Origin: baseURL! },
  });
  expect(response.status()).toBe(200);
  storageState = await context.storageState();
  await context.dispose();
});

async function openAuthed(page: Page, path: string) {
  await page.context().addCookies(storageState.cookies);
  await page.goto(path);
}

test.describe("importação multi-documento", () => {
  test("aceita lote com tipo de documento e metadados agregados", async ({ playwright, baseURL }) => {
    const origin = baseURL!;
    const request = await playwright.request.newContext({ baseURL, storageState });

    const response = await request.post("/api/import", {
      headers: { Origin: origin },
      data: {
        source: "OFX",
        documentType: "BANK_STATEMENT",
        metadata: {
          bank: {
            closingBalance: -1234.56,
            overdraftLimit: 5000,
            overdraftUsed: 1234.56,
            recurringIncome: 6000,
            extraIncome: 0,
            pixTransfers: 6200,
            autoDebits: 145.8,
            insurance: 89.9,
            subscriptions: 55.9,
            overdraftInterest: 130,
            iof: 2.5,
          },
        },
        rows: [
          {
            date: "2026-12-01",
            description: `Padaria multi ${Date.now()}`,
            amount: 12.5,
            type: "EXPENSE",
            isReimbursable: false,
            reconciliationKind: null,
            source: "OFX",
          },
        ],
      },
    });

    expect(response.status()).toBe(200);
    const body = (await response.json()) as { ok?: boolean; imported?: number; documentType?: string };
    expect(body.ok).toBe(true);
    expect(body.imported).toBeGreaterThanOrEqual(1);
    expect(body.documentType).toBe("BANK_STATEMENT");
    await request.dispose();
  });

  test("rejeita metadados com texto livre (privacidade)", async ({ playwright, baseURL }) => {
    const origin = baseURL!;
    const request = await playwright.request.newContext({ baseURL, storageState });

    const response = await request.post("/api/import", {
      headers: { Origin: origin },
      data: {
        source: "CSV",
        documentType: "PAYSLIP",
        metadata: {
          payslip: { netRealIncome: 5000, observacao: "texto livre não permitido" },
        },
        rows: [
          {
            date: "2026-12-01",
            description: "Holerite teste",
            amount: 5000,
            type: "INCOME",
            isReimbursable: false,
            source: "CSV",
          },
        ],
      },
    });

    expect(response.status()).toBe(422);
    await request.dispose();
  });

  test("wizard mostra seletor de tipo e troca de contexto", async ({ page }) => {
    await openAuthed(page, "/importar");

    await expect(page.getByRole("heading", { name: "Importação privada" })).toBeVisible();
    await expect(page.getByText("zero-document upload")).toBeVisible();
    await expect(page.getByLabel("Limite de páginas do OCR")).toBeVisible();
    await expect(page.getByText(/Excel \(XLSX/)).toBeVisible();

    const selector = page.getByLabel("Tipo de documento");
    await expect(selector).toBeVisible();
    await selector.selectOption("PAYSLIP");
    await expect(page.getByText(/Renda Líquida Real/)).toBeVisible();

    await selector.selectOption("CREDIT_CARD");
    await expect(page.getByText(/saldo futuro comprometido/i)).toBeVisible();
  });

  test("smart-parse classifica texto sanitizado com fallback heurístico", async ({
    playwright,
    baseURL,
  }) => {
    const request = await playwright.request.newContext({ baseURL, storageState });

    const response = await request.post("/api/import/smart-parse", {
      headers: { Origin: baseURL! },
      data: {
        text: "FATURA DE CARTÃO DE CRÉDITO\nLimite disponível 5.000,00\nPagamento mínimo 150,00\nVencimento 05/01/2026",
      },
    });

    expect(response.status()).toBe(200);
    const body = (await response.json()) as {
      ok?: boolean;
      source?: string;
      documentType?: string;
    };
    expect(body.ok).toBe(true);
    expect(body.source).toBe("heuristic");
    expect(body.documentType).toBe("CREDIT_CARD");
    await request.dispose();
  });

  test("smart-parse rejeita campos extras (privacidade)", async ({ playwright, baseURL }) => {
    const request = await playwright.request.newContext({ baseURL, storageState });

    const response = await request.post("/api/import/smart-parse", {
      headers: { Origin: baseURL! },
      data: {
        text: "EXTRATO DE CONTA CORRENTE COM PIX E SALDO",
        arquivo: "extrato.pdf",
      },
    });

    expect(response.status()).toBe(422);
    await request.dispose();
  });

  test("salva contrato importado na tabela de dívidas", async ({ playwright, baseURL }) => {
    const request = await playwright.request.newContext({ baseURL, storageState });

    const response = await request.post("/api/import", {
      headers: { Origin: baseURL! },
      data: {
        source: "PDF",
        documentType: "FINANCING_REAL_ESTATE",
        metadata: {
          financing: {
            system: "SAC",
            installment: 1710,
            monthlyRate: 0.0091,
            annualRate: 0.1147,
            cetMonthly: 0.0091,
            cetAnnual: 0.1147,
            totalInstallments: 240,
            paidInstallments: 72,
            payoffBalance: 180250,
            onTimeBalance: 214800,
            savings: 34550,
          },
        },
        contracts: [
          {
            mode: "CREATE",
            name: `Contrato e2e ${Date.now()}`,
            kind: "REAL_ESTATE",
            outstandingBalance: 180250,
            payoffBalance: 180250,
            onTimeBalance: 214800,
            installmentAmount: 1710,
            monthlyRate: 0.0091,
            totalInstallments: 240,
            paidInstallments: 72,
            amortizationSystem: "SAC",
            cetMonthly: 0.0091,
            cetAnnual: 0.1147,
          },
        ],
        rows: [
          {
            date: "2026-12-01",
            description: "Parcela financiamento imobiliário",
            amount: 1710,
            type: "EXPENSE",
            isReimbursable: false,
            reconciliationKind: null,
            source: "PDF",
          },
        ],
      },
    });

    expect(response.status()).toBe(200);
    const body = (await response.json()) as { ok?: boolean; contractsSaved?: number };
    expect(body.ok).toBe(true);
    expect(body.contractsSaved).toBe(1);
    await request.dispose();
  });
});

test.describe("parecer do consultor", () => {
  test("renderiza as quatro seções e o botão de exportação", async ({ page }) => {
    await openAuthed(page, "/parecer");

    await expect(page.getByRole("heading", { name: "Parecer do Consultor" }).first()).toBeVisible();
    await expect(page.getByRole("heading", { name: /Diagnóstico executivo/ })).toBeVisible();
    await expect(page.getByRole("heading", { name: /Mapa de vazamentos e alertas/ })).toBeVisible();
    await expect(page.getByRole("heading", { name: /Plano de ação para dívidas/ })).toBeVisible();
    await expect(page.getByRole("heading", { name: /Investimentos em 3 fases/ })).toBeVisible();
    await expect(page.getByRole("button", { name: /Exportar \/ imprimir/ })).toBeVisible();
  });

  test("API do parecer retorna classificação e fases", async ({ playwright, baseURL }) => {
    const request = await playwright.request.newContext({ baseURL, storageState });

    const response = await request.get("/api/advisory");
    expect(response.status()).toBe(200);

    const body = (await response.json()) as {
      ok?: boolean;
      report?: {
        debtPlan?: { classification?: { items?: unknown[] } };
        investments?: { phases?: unknown[] };
        privacy?: { documentUploaded?: boolean };
      };
    };

    expect(body.ok).toBe(true);
    expect(Array.isArray(body.report?.debtPlan?.classification?.items)).toBe(true);
    expect(body.report?.investments?.phases).toHaveLength(3);
    expect(body.report?.privacy?.documentUploaded).toBe(false);
    await request.dispose();
  });
});
