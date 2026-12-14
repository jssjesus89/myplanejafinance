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

  test("atualiza conta, dívidas e dashboard após importar extrato, cartão e financiamento", async ({
    page,
    playwright,
    baseURL,
  }) => {
    const request = await playwright.request.newContext({ baseURL, storageState });
    const origin = baseURL!;
    const now = new Date();
    const currentMonth = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}`;
    const previous = new Date(now.getFullYear(), now.getMonth() - 1, 15);
    const previousMonth = `${previous.getFullYear()}-${String(previous.getMonth() + 1).padStart(2, "0")}`;
    const next = new Date(now.getFullYear(), now.getMonth() + 1, 1);
    const nextMonth = `${next.getFullYear()}-${String(next.getMonth() + 1).padStart(2, "0")}`;
    const closingDay = new Date(now.getFullYear(), now.getMonth() + 1, 0).getDate();
    const closingDate = `${currentMonth}-${String(Math.min(closingDay, 28)).padStart(2, "0")}`;

    const bank = await request.post("/api/import", {
      headers: { Origin: origin },
      data: {
        source: "OFX",
        documentType: "BANK_STATEMENT",
        metadata: {
          bank: {
            closingBalance: -2204.76,
            overdraftLimit: 14220,
            overdraftUsed: 2204.76,
            recurringIncome: 5000,
            extraIncome: 0,
            pixTransfers: 0,
            autoDebits: 145.8,
            insurance: 89.9,
            subscriptions: 55.9,
            overdraftInterest: 0,
            iof: 0,
          },
        },
        rows: [
          {
            date: `${currentMonth}-01`,
            description: "SALARIO EMPRESA",
            amount: 5000,
            type: "INCOME",
            categorySlug: "salario",
            isReimbursable: false,
            reconciliationKind: null,
            source: "OFX",
          },
          {
            date: `${currentMonth}-02`,
            description: "HOTEL CORPORATIVO",
            amount: 1000,
            type: "EXPENSE",
            categorySlug: "viagens-hospedagem",
            isReimbursable: true,
            reconciliationKind: null,
            source: "OFX",
          },
          {
            date: `${previousMonth}-15`,
            description: "MERCADO MES ANTERIOR",
            amount: 200,
            type: "EXPENSE",
            categorySlug: "alimentacao",
            isReimbursable: false,
            reconciliationKind: null,
            source: "OFX",
          },
        ],
      },
    });
    expect(bank.status()).toBe(200);
    const bankBody = (await bank.json()) as {
      ok?: boolean;
      sync?: { accountBalance?: number | null };
    };
    expect(bankBody.ok).toBe(true);
    expect(bankBody.sync?.accountBalance).toBeCloseTo(-2204.76, 2);

    const card = await request.post("/api/import", {
      headers: { Origin: origin },
      data: {
        source: "PDF",
        documentType: "CREDIT_CARD",
        metadata: {
          creditCard: {
            invoiceTotal: 1500,
            totalPurchasesAmount: 1500,
            chargesAmount: 0,
            installmentTotal: 500,
            futureCommitted: 1000,
            futureInstallmentsTotal: 1000,
            reversed: 0,
            reimbursableTotal: 200,
            installmentCount: 1,
            openingDate: `${currentMonth}-01`,
            closingDate,
            nextClosingDate: `${nextMonth}-27`,
            dueDate: `${nextMonth}-05`,
            creditLimit: 8000,
            creditLimitTotal: 8000,
            creditLimitUsed: 1500,
            creditLimitAvailable: 6500,
            cetMonthly: 0.08,
            cetAnnual: 1.518,
          },
        },
        rows: [
          {
            date: `${currentMonth}-03`,
            description: "PASSAGEM AEREA",
            amount: 1500,
            type: "EXPENSE",
            categorySlug: "viagens-hospedagem",
            isReimbursable: true,
            reconciliationKind: null,
            source: "PDF",
          },
        ],
      },
    });
    expect(card.status()).toBe(200);

    const financing = await request.post("/api/import", {
      headers: { Origin: origin },
      data: {
        source: "PDF",
        documentType: "FINANCING_VEHICLE",
        metadata: {
          financing: {
            system: "PRICE",
            installment: 500,
            monthlyRate: 0.015,
            annualRate: 0.195,
            cetMonthly: 0.015,
            cetAnnual: 0.195,
            totalInstallments: 48,
            paidInstallments: 12,
            payoffBalance: 18000,
            onTimeBalance: 21000,
            savings: 3000,
          },
        },
        rows: [
          {
            date: `${currentMonth}-04`,
            description: "PARCELA FINANCIAMENTO",
            amount: 500,
            type: "EXPENSE",
            categorySlug: "manutencao-carro",
            isReimbursable: false,
            reconciliationKind: null,
            source: "PDF",
          },
        ],
      },
    });
    expect(financing.status()).toBe(200);
    await request.dispose();

    await page.context().addCookies(storageState.cookies);
    await page.goto("/dashboard");

    await expect(page.getByTestId("metric-account-balance")).not.toContainText("R$ 0,00");
    await expect(page.getByTestId("metric-overdraft-used")).not.toContainText("R$ 0,00");
    await expect(page.getByTestId("metric-overdraft-available")).not.toContainText("R$ 0,00");
    await expect(page.getByTestId("metric-period-income")).not.toContainText("R$ 0,00");
    await expect(page.getByTestId("metric-period-expenses")).not.toContainText("R$ 0,00");
    await expect(page.getByText("Nenhuma despesa neste mês.")).toHaveCount(0);

    const selector = page.getByLabel("Mês de referência");
    await expect(selector).toBeVisible();
    const expensesCard = page.getByTestId("metric-period-expenses");
    const currentExpenses = await expensesCard.innerText();
    await selector.selectOption(previousMonth);
    await expect(page).toHaveURL(new RegExp(`month=${previousMonth}`));
    await expect(expensesCard).not.toHaveText(currentExpenses);

    await page.goto("/cartao");
    await expect(page.getByRole("heading", { name: "Cartão de crédito" }).first()).toBeVisible();
    await expect(page.getByText(/valor total da fatura/i)).toBeVisible();
    await expect(page.getByText(/datas do ciclo/i)).toBeVisible();
    await expect(page.getByRole("heading", { name: "Compras detalhadas" })).toBeVisible();
    await expect(page.getByText("PASSAGEM AEREA").first()).toBeVisible();
    await expect(page.getByText("Total das compras da fatura")).toBeVisible();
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
    const advisoryResponse = page.waitForResponse(
      (response) => response.url().includes("/api/advisory") && response.status() === 200,
      { timeout: 30_000 },
    );
    await openAuthed(page, "/parecer");
    await advisoryResponse;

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
