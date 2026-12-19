import { expect, test, type APIRequestContext, type Page } from "@playwright/test";

const DEMO = { email: "demo@consultor.finance", password: "Demo@12345" };

type StorageState = Awaited<ReturnType<APIRequestContext["storageState"]>>;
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

async function resetFinancial(api: APIRequestContext, origin: string) {
  const response = await api.post("/api/account/reset-financial", {
    headers: { Origin: origin },
    data: { password: DEMO.password, confirmation: "ZERAR" },
  });
  expect(response.status()).toBe(200);
}

async function authed(page: Page, target: string) {
  await page.context().addCookies(storageState.cookies);
  await page.goto(target);
}

function cleanText(value: string) {
  return value.replace(/\u00a0/g, " ");
}

function shiftMonthKey(base: Date, delta: number): string {
  const date = new Date(base.getFullYear(), base.getMonth() + delta, 1, 12);
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}`;
}

function dateOf(month: string, day: number) {
  return `${month}-${String(day).padStart(2, "0")}`;
}

const MONTHS_FULL = [
  "Janeiro",
  "Fevereiro",
  "Março",
  "Abril",
  "Maio",
  "Junho",
  "Julho",
  "Agosto",
  "Setembro",
  "Outubro",
  "Novembro",
  "Dezembro",
];
const MONTHS_SHORT = ["Jan", "Fev", "Mar", "Abr", "Mai", "Jun", "Jul", "Ago", "Set", "Out", "Nov", "Dez"];

function monthFull(month: string) {
  const [year, m] = month.split("-").map(Number);
  return `${MONTHS_FULL[m - 1]}/${year}`;
}

function monthShort(month: string) {
  const [year, m] = month.split("-").map(Number);
  return `${MONTHS_SHORT[m - 1]}/${year}`;
}

type BankRowInput = {
  date: string;
  description: string;
  amount: number;
  type: "INCOME" | "EXPENSE";
  categorySlug?: string;
  paymentMethod?: string;
  isReimbursable?: boolean;
};

function bankPayload(rows: BankRowInput[], closingBalance = 1000) {
  return {
    source: "OFX",
    documentType: "BANK_STATEMENT",
    metadata: {
      bank: {
        closingBalance,
        overdraftLimit: 14220,
        overdraftUsed: Math.max(0, -closingBalance),
      },
    },
    rows: rows.map((row) => ({
      date: row.date,
      description: row.description,
      amount: row.amount,
      type: row.type,
      categorySlug: row.categorySlug ?? (row.type === "INCOME" ? "salario" : "outros"),
      isReimbursable: Boolean(row.isReimbursable),
      paymentMethod: row.paymentMethod ?? "PIX",
      reconciliationKind: null,
      source: "OFX",
    })),
  };
}

async function listTransactions(api: APIRequestContext) {
  const response = await api.get("/api/transactions?limit=1000");
  expect(response.status()).toBe(200);
  return ((await response.json()) as { transactions: Array<Record<string, any>> }).transactions;
}

test.afterAll(async ({ playwright, baseURL }) => {
  const api = await playwright.request.newContext({ baseURL, storageState });
  await api.post("/api/account/reset-financial", {
    headers: { Origin: baseURL! },
    data: { password: DEMO.password, confirmation: "ZERAR" },
  });
  await api.dispose();
});

test.describe("meses retroativos, reconciliação de fatura e holerite", () => {
  test("Meses anteriores sincroniza as 4 abas do Dashboard, setas ◀/▶ e Voltar para Mês atual", async ({
    page,
    playwright,
    baseURL,
  }) => {
    test.setTimeout(180_000);
    const origin = baseURL!;
    const api = await playwright.request.newContext({ baseURL, storageState });
    await resetFinancial(api, origin);

    const now = new Date();
    const currentMonth = shiftMonthKey(now, 0);
    const prevMonth = shiftMonthKey(now, -1);
    const targetMonth = shiftMonthKey(now, -2);
    const beforeTargetMonth = shiftMonthKey(now, -3);
    const targetYear = Number(targetMonth.slice(0, 4));
    const currentYear = Number(currentMonth.slice(0, 4));

    // Extrato bancário com dados em beforeTarget, target, prevMonth e mês atual.
    const bank = await api.post("/api/import", {
      headers: { Origin: origin },
      data: bankPayload(
        [
          {
            date: dateOf(beforeTargetMonth, 5),
            description: "SALARIO SETEMBRO TESTE",
            amount: 4000,
            type: "INCOME",
            categorySlug: "salario",
          },
          {
            date: dateOf(beforeTargetMonth, 10),
            description: "ALUGUEL SETEMBRO TESTE",
            amount: 2000,
            type: "EXPENSE",
            categorySlug: "alimentacao",
          },
          {
            date: dateOf(targetMonth, 10),
            description: "ALUGUEL OUTUBRO TESTE",
            amount: 1000,
            type: "EXPENSE",
            categorySlug: "alimentacao",
          },
          {
            date: dateOf(targetMonth, 12),
            description: "UBER TRABALHO OUTUBRO TESTE",
            amount: 300,
            type: "EXPENSE",
            categorySlug: "deslocamento-uber",
            isReimbursable: true,
          },
          {
            date: dateOf(prevMonth, 5),
            description: "SALARIO NOVEMBRO TESTE",
            amount: 7000,
            type: "INCOME",
            categorySlug: "salario",
          },
          {
            date: dateOf(prevMonth, 10),
            description: "ALUGUEL NOVEMBRO TESTE",
            amount: 1500,
            type: "EXPENSE",
            categorySlug: "alimentacao",
          },
          {
            date: dateOf(currentMonth, 1),
            description: "SALARIO ATUAL TESTE",
            amount: 8000,
            type: "INCOME",
            categorySlug: "salario",
          },
          {
            date: dateOf(currentMonth, 1),
            description: "ALUGUEL ATUAL TESTE",
            amount: 500,
            type: "EXPENSE",
            categorySlug: "alimentacao",
          },
        ],
        -1700,
      ),
    });
    expect(bank.status()).toBe(200);

    // Fatura de cartão do mês retroativo (compra de R$ 200).
    const card = await api.post("/api/import", {
      headers: { Origin: origin },
      data: {
        source: "PDF",
        documentType: "CREDIT_CARD",
        metadata: {
          creditCard: {
            invoiceTotal: 200,
            totalPurchasesAmount: 200,
            chargesAmount: 0,
            installmentTotal: 0,
            futureCommitted: 0,
            reversed: 0,
            reimbursableTotal: 0,
            installmentCount: 0,
            openingDate: dateOf(shiftMonthKey(now, -3), 27),
            closingDate: dateOf(targetMonth, 26),
            dueDate: dateOf(prevMonth, 3),
            nextClosingDate: dateOf(prevMonth, 26),
            creditLimit: 5000,
            creditLimitTotal: 5000,
            creditLimitUsed: 200,
            creditLimitAvailable: 4800,
            cetMonthly: 0,
            cetAnnual: 0,
            futureInstallmentsTotal: 0,
          },
        },
        rows: [
          {
            date: dateOf(targetMonth, 10),
            description: "COMPRA CARTAO OUTUBRO TESTE",
            amount: 200,
            type: "EXPENSE",
            categorySlug: "compras-outros",
            isReimbursable: false,
            paymentMethod: "CREDIT_CARD",
            reconciliationKind: null,
            source: "PDF",
          },
        ],
      },
    });
    expect(card.status()).toBe(200);

    // Holerite do mês retroativo: vencimentos 5.000, INSS 1.000 (EXPENSE) e adiantamento 2.000 (TRANSFER).
    const payDate = dateOf(targetMonth, 28);
    const payslip = await api.post("/api/import", {
      headers: { Origin: origin },
      data: {
        source: "PDF",
        documentType: "PAYSLIP",
        metadata: {
          payslip: {
            baseSalary: 5000,
            advance: 2000,
            inss: 1000,
            irrf: 0,
            payrollLoans: 0,
            netRealIncome: 4000,
            referenceMonth: targetMonth,
            referenceLabel: `${targetMonth.slice(5, 7)}/${targetYear}`,
            payDate,
            kind: "MONTHLY",
            isProvisional: false,
            grossTotal: 5000,
            deductionsTotal: 3000,
            netTotal: 2000,
            fgtsMonth: 400,
            fgts13: null,
            fgtsBase: 5000,
            fgts13Base: null,
            inssBase: 5000,
            irBase: 5000,
            inssTotal: 1000,
            irrfTotal: 0,
            consignadoTotal: 0,
            items: [
              { code: "0010", description: "Salário Base", amount: 5000, quantity: null, kind: "EARNING" },
              { code: "2821", description: "Adiant Quinzenal", amount: 2000, quantity: null, kind: "TRANSFER" },
              { code: "5560", description: "INSS", amount: 1000, quantity: null, kind: "DEDUCTION" },
            ],
            loans: [],
          },
        },
        rows: [
          {
            date: payDate,
            description: "0010 Salário Base",
            amount: 5000,
            type: "INCOME",
            categorySlug: "salario",
            isReimbursable: false,
            paymentMethod: "PAYROLL",
            reconciliationKind: null,
            source: "PDF",
          },
        ],
      },
    });
    expect(payslip.status()).toBe(200);

    await authed(page, "/dashboard");
    // Mês atual: 8.000 de entrada e 500 de saída.
    await expect(page.getByTestId("metric-period-income")).toContainText(/8\.000,00/);
    await expect(page.getByTestId("metric-period-expenses")).toContainText(/500,00/);
    await expect(page.getByTestId("retroactive-banner")).toHaveCount(0);

    // Abre o popover "Meses anteriores" e confere grade, farol e micro-indicadores.
    await page.getByTestId("bank-period-history-button").click();
    const popover = page.getByTestId("bank-period-history-popover");
    await expect(popover).toBeVisible();
    await expect(popover).toContainText("Saudável");
    await expect(popover).toContainText("Atenção");
    await expect(popover).toContainText("Crítico");
    await expect(popover).toContainText("Extrato");
    await expect(popover).toContainText("Cartão");
    await expect(popover).toContainText("Holerite");
    await expect(popover.getByTestId("bank-period-year-prev")).toBeVisible();
    await expect(popover.getByTestId("bank-period-year-next")).toBeVisible();
    await expect(page.getByTestId(`month-bank-${targetMonth}`)).toHaveAttribute("data-available", "true");
    await expect(page.getByTestId(`month-card-${targetMonth}`)).toHaveAttribute("data-available", "true");
    await expect(page.getByTestId(`month-payslip-${targetMonth}`)).toHaveAttribute("data-available", "true");
    await expect(page.getByTestId(`month-status-${targetMonth}`)).not.toHaveAttribute("data-status", "SEM_DADOS");
    if (targetYear !== currentYear) {
      await page.getByTestId(`bank-period-year-${targetYear}`).click();
    }
    await page.getByTestId(`bank-period-month-${targetMonth}`).click();
    await expect(popover).toBeHidden();
    await expect(page).toHaveURL(new RegExp(`month=${targetMonth}`));

    // Banner de competência retroativa e rótulo destacado no botão.
    const banner = page.getByTestId("retroactive-banner");
    await expect(banner).toBeVisible();
    await expect(banner).toContainText("Visualizando competência retroativa");
    await expect(banner).toContainText(monthFull(targetMonth));
    await expect(page.getByTestId("bank-period-active-month")).toHaveText(monthShort(targetMonth));
    // Conta corrente do mês retroativo: 5.000 (holerite INCOME) e 2.500
    // (1.000 aluguel + 300 uber + 200 cartão + 1.000 INSS).
    await expect(page.getByTestId("metric-period-income")).toContainText(/5\.000,00/);
    await expect(page.getByTestId("metric-period-expenses")).toContainText(/2\.500,00/);
    await expect(page.getByTestId("historical-balance-badge")).toContainText("Saldo histórico do mês");
    await expect(page.getByTestId("metric-period-income-mom")).toContainText("vs. mês anterior");
    await expect(page.getByTestId("metric-period-expenses-mom")).toContainText("vs. mês anterior");
    await expect(page.getByText("ALUGUEL OUTUBRO TESTE").first()).toBeVisible();
    await expect(page.getByText("ALUGUEL ATUAL TESTE")).toHaveCount(0);

    // Navegação sequencial com ◀ / ▶ (beforeTarget → target → prevMonth → target).
    await page.getByTestId("bank-period-prev").click();
    await expect(page).toHaveURL(new RegExp(`month=${beforeTargetMonth}`));
    await expect(page.getByTestId("metric-period-income")).toContainText(/4\.000,00/);
    await expect(page.getByTestId("metric-period-expenses")).toContainText(/2\.000,00/);
    await page.getByTestId("bank-period-next").click();
    await expect(page).toHaveURL(new RegExp(`month=${targetMonth}`));
    await expect(page.getByTestId("metric-period-income")).toContainText(/5\.000,00/);
    await page.getByTestId("bank-period-next").click();
    await expect(page).toHaveURL(new RegExp(`month=${prevMonth}`));
    await expect(page.getByTestId("metric-period-income")).toContainText(/7\.000,00/);
    await expect(page.getByTestId("metric-period-expenses")).toContainText(/1\.500,00/);
    await page.getByTestId("bank-period-prev").click();
    await expect(page).toHaveURL(new RegExp(`month=${targetMonth}`));

    // Aba Despesas de trabalho — filtrada pelo mês retroativo.
    await page.getByTestId("tab-work").click();
    await expect(page).toHaveURL(new RegExp(`month=${targetMonth}.*view=work|view=work.*month=${targetMonth}`));
    await expect(page.getByTestId("work-expenses-panel")).toBeVisible();
    await expect(page.getByTestId("retroactive-banner")).toContainText(monthFull(targetMonth));
    await expect(page.getByTestId("work-total")).toContainText(/300,00/);
    await expect(page.getByTestId("work-expenses-panel")).toContainText("UBER TRABALHO OUTUBRO TESTE");

    // Aba Cartão de crédito — fatura do mês selecionado automaticamente.
    await page.getByTestId("tab-card").click();
    await expect(page).toHaveURL(new RegExp(`month=${targetMonth}.*view=card|view=card.*month=${targetMonth}`));
    await expect(page.getByTestId("retroactive-banner")).toContainText(monthFull(targetMonth));
    await expect(page.getByText("COMPRA CARTAO OUTUBRO TESTE").first()).toBeVisible();
    await expect(page.getByText(/Valor total da fatura/i).first()).toBeVisible();
    await expect(page.locator("main, body").first()).toContainText(/200,00/);

    // Aba Holerite — holerite do mês selecionado e fallback claro em mês sem holerite.
    await page.getByTestId("tab-payslip").click();
    await expect(page).toHaveURL(new RegExp(`month=${targetMonth}.*view=payslip|view=payslip.*month=${targetMonth}`));
    await expect(page.getByTestId("payslip-panel")).toBeVisible();
    await expect(page.getByTestId("payslip-gross")).toContainText(/5\.000,00/);
    await expect(page.getByTestId("payslip-deductions")).toContainText(/1\.000,00/);
    await expect(page.getByTestId("payslip-advance")).toContainText(/2\.000,00/);
    await expect(page.getByTestId("payslip-net")).toContainText(/2\.000,00/);
    await expect(page.getByTestId("payslip-closure")).toContainText("confere");

    await page.getByTestId("bank-period-next").click();
    await expect(page).toHaveURL(new RegExp(`month=${prevMonth}`));
    await expect(page.getByTestId("payslip-empty")).toBeVisible();
    await expect(page.getByTestId("payslip-empty-message")).toContainText(monthFull(prevMonth));
    await expect(page.getByTestId("retroactive-banner")).toContainText(monthFull(prevMonth));
    await page.getByTestId("bank-period-prev").click();
    await expect(page).toHaveURL(new RegExp(`month=${targetMonth}`));
    await expect(page.getByTestId("payslip-panel")).toBeVisible();

    // Volta para Conta corrente mantendo o mês e retorna ao Mês atual pelo banner.
    await page.getByTestId("tab-current").click();
    await expect(page.getByTestId("tab-current")).toHaveAttribute("aria-selected", "true");
    await expect(page).toHaveURL(new RegExp(`month=${targetMonth}`));
    await expect(page).not.toHaveURL(/view=payslip/);
    await expect(page.getByTestId("retroactive-back-current")).toBeVisible();
    await page.getByTestId("retroactive-back-current").click();
    await expect(page).not.toHaveURL(new RegExp(`month=${targetMonth}`));
    await expect(page.getByTestId("retroactive-banner")).toHaveCount(0);
    await expect(page.getByTestId("metric-period-income")).toContainText(/8\.000,00/);
    await expect(page.getByTestId("metric-period-expenses")).toContainText(/500,00/);
    await expect(page.getByTestId("bank-period-next")).toBeDisabled();
    await api.dispose();
  });

  test("não duplica fatura do cartão no extrato, filtra a tabela e aplica Conciliar como pagamento de fatura", async ({
    page,
    playwright,
    baseURL,
  }) => {
    test.setTimeout(180_000);
    const origin = baseURL!;
    const api = await playwright.request.newContext({ baseURL, storageState });
    await resetFinancial(api, origin);

    const now = new Date();
    const prevMonth = shiftMonthKey(now, -1);
    const prevPrevMonth = shiftMonthKey(now, -2);
    const closingDate = dateOf(prevMonth, 20);
    const dueDate = dateOf(prevMonth, 28);
    const openingDate = dateOf(prevPrevMonth, 21);

    // 1) Fatura com 2 compras totalizando R$ 1.000.
    const card = await api.post("/api/import", {
      headers: { Origin: origin },
      data: {
        source: "PDF",
        documentType: "CREDIT_CARD",
        metadata: {
          creditCard: {
            invoiceTotal: 1000,
            totalPurchasesAmount: 1000,
            chargesAmount: 0,
            installmentTotal: 0,
            futureCommitted: 0,
            reversed: 0,
            reimbursableTotal: 0,
            installmentCount: 0,
            openingDate,
            closingDate,
            dueDate,
            nextClosingDate: null,
            creditLimit: 5000,
            creditLimitTotal: 5000,
            creditLimitUsed: 1000,
            creditLimitAvailable: 4000,
            cetMonthly: 0,
            cetAnnual: 0,
            futureInstallmentsTotal: 0,
          },
        },
        rows: [
          {
            date: dateOf(prevMonth, 5),
            description: "COMPRA CARTAO A",
            amount: 600,
            type: "EXPENSE",
            categorySlug: "compras-outros",
            isReimbursable: false,
            paymentMethod: "CREDIT_CARD",
            reconciliationKind: null,
            source: "PDF",
          },
          {
            date: dateOf(prevMonth, 10),
            description: "COMPRA CARTAO B",
            amount: 400,
            type: "EXPENSE",
            categorySlug: "compras-outros",
            isReimbursable: false,
            paymentMethod: "CREDIT_CARD",
            reconciliationKind: null,
            source: "PDF",
          },
        ],
      },
    });
    expect(card.status()).toBe(200);

    // 2) Extrato: pagamento da fatura (auto-conciliado), boleto genérico (ação manual) e mercado.
    const bank = await api.post("/api/import", {
      headers: { Origin: origin },
      data: bankPayload(
        [
          {
            date: dateOf(prevMonth, 25),
            description: "PAGTO CARTAO ITAU",
            amount: 1000,
            type: "EXPENSE",
            categorySlug: "outros",
            paymentMethod: "BOLETO",
          },
          {
            date: dateOf(prevMonth, 15),
            description: "BOLETO CONCILIACAO MANUAL",
            amount: 500,
            type: "EXPENSE",
            categorySlug: "outros",
            paymentMethod: "BOLETO",
          },
          {
            date: dateOf(prevMonth, 12),
            description: "SUPERMERCADO TESTE",
            amount: 200,
            type: "EXPENSE",
            categorySlug: "alimentacao",
            paymentMethod: "PIX",
          },
        ],
        -1700,
      ),
    });
    expect(bank.status()).toBe(200);

    const transactions = await listTransactions(api);
    const byDescription = (description: string) =>
      transactions.find((tx) => tx.description === description)!;
    const pagto = byDescription("PAGTO CARTAO ITAU");
    const compraA = byDescription("COMPRA CARTAO A");
    const compraB = byDescription("COMPRA CARTAO B");
    const boleto = byDescription("BOLETO CONCILIACAO MANUAL");
    const mercado = byDescription("SUPERMERCADO TESTE");

    // Pagamento já foi convertido em TRANSFER vinculado à fatura; compras seguem EXPENSE.
    expect(pagto.type).toBe("TRANSFER");
    expect(pagto.statementId).toBeTruthy();
    expect(compraA.type).toBe("EXPENSE");
    expect(compraA.statementId).toBe(pagto.statementId);
    expect(compraB.type).toBe("EXPENSE");
    expect(compraB.statementId).toBe(pagto.statementId);
    expect(boleto.type).toBe("EXPENSE");
    expect(boleto.statementId).toBeNull();
    expect(mercado.type).toBe("EXPENSE");

    // Endpoint de saneamento retroativo idempotente.
    const reconcile = await api.post("/api/transactions/reconcile", {
      headers: { Origin: origin },
      data: {},
    });
    expect(reconcile.status()).toBe(200);
    const reconcileBody = (await reconcile.json()) as { ok: boolean; reconciled: number; snapshotsRebuilt: boolean };
    expect(reconcileBody).toMatchObject({ ok: true, reconciled: 0, snapshotsRebuilt: true });

    await authed(page, `/dashboard?month=${prevMonth}`);
    await expect(page.getByTestId("retroactive-banner")).toBeVisible();
    // Despesas do mês: compras 1.000 + boleto 500 + mercado 200 = 1.700 (pagamento da fatura excluído).
    await expect(page.getByTestId("metric-period-expenses")).toContainText(/1\.700,00/);
    const reconciledBadge = page.getByTestId(`reconciled-badge-${pagto.id}`);
    await expect(reconciledBadge).toBeVisible();
    await expect(reconciledBadge).toContainText("Fatura conciliada");
    await expect(reconciledBadge).toContainText("não somada nas despesas");

    // Filtros rápidos do cabeçalho da tabela.
    await expect(page.getByRole("button", { name: "Todas", exact: true })).toBeVisible();
    await expect(page.getByRole("button", { name: "Conta Corrente (Extrato)", exact: true })).toBeVisible();
    await expect(page.getByRole("button", { name: "Cartão de Crédito", exact: true })).toBeVisible();
    await expect(page.getByRole("button", { name: "Transferências Conciliadas", exact: true })).toBeVisible();

    await page.getByTestId("ledger-filter-card").click();
    await expect(page.getByTestId(`ledger-row-${compraA.id}`)).toBeVisible();
    await expect(page.getByTestId(`ledger-row-${compraB.id}`)).toBeVisible();
    await expect(page.getByTestId(`ledger-row-${pagto.id}`)).toHaveCount(0);
    await expect(page.getByTestId(`ledger-row-${boleto.id}`)).toHaveCount(0);

    await page.getByTestId("ledger-filter-reconciled").click();
    await expect(page.getByTestId(`ledger-row-${pagto.id}`)).toBeVisible();
    await expect(page.getByTestId(`ledger-row-${compraA.id}`)).toHaveCount(0);
    await expect(page.getByTestId(`ledger-row-${mercado.id}`)).toHaveCount(0);

    await page.getByTestId("ledger-filter-bank").click();
    await expect(page.getByTestId(`ledger-row-${boleto.id}`)).toBeVisible();
    await expect(page.getByTestId(`ledger-row-${mercado.id}`)).toBeVisible();
    await expect(page.getByTestId(`ledger-row-${pagto.id}`)).toHaveCount(0);
    await expect(page.getByTestId(`ledger-row-${compraA.id}`)).toHaveCount(0);

    await page.getByTestId("ledger-filter-all").click();
    await expect(page.getByTestId(`ledger-row-${boleto.id}`)).toBeVisible();

    // Ação rápida "Conciliar como pagamento de fatura" no boleto do extrato.
    const quickAction = page.getByTestId(`reconcile-card-payment-${boleto.id}`);
    await expect(quickAction).toBeVisible();
    await expect(quickAction).toContainText("Conciliar como pagamento de fatura");
    await expect(page.getByTestId(`reconcile-card-payment-${compraA.id}`)).toHaveCount(0);
    await expect(page.getByTestId(`reconcile-card-payment-${pagto.id}`)).toHaveCount(0);
    await quickAction.click();
    await expect(page.getByTestId("reconcile-notice")).toBeVisible();
    await expect(page.getByTestId(`reconciled-badge-${boleto.id}`)).toContainText("Fatura conciliada");
    await expect(page.getByTestId(`reconcile-card-payment-${boleto.id}`)).toHaveCount(0);
    // Totais recalculados na hora: 1.000 (compras) + 200 (mercado) = 1.200.
    await expect
      .poll(async () => cleanText(await page.getByTestId("metric-period-expenses").innerText()))
      .toContain("1.200,00");
    await expect
      .poll(async () => {
        const list = await listTransactions(api);
        return list.find((tx) => tx.id === boleto.id);
      })
      .toMatchObject({ type: "TRANSFER", statementId: pagto.statementId });

    // Badge informativo também em /transacoes.
    await authed(page, "/transacoes");
    await expect(page.getByTestId(`tx-reconciled-badge-${pagto.id}`)).toContainText("Fatura conciliada");
    await expect(page.getByTestId(`tx-reconciled-badge-${boleto.id}`)).toContainText(
      "Fatura conciliada",
    );
    await api.dispose();
  });

  test("Holerite separa Descontos Efetivos do Adiantamento Quinzenal e concilia o crédito salarial sanitizado", async ({
    page,
    playwright,
    baseURL,
  }) => {
    test.setTimeout(180_000);
    const origin = baseURL!;
    const api = await playwright.request.newContext({ baseURL, storageState });
    await resetFinancial(api, origin);

    const now = new Date();
    const payslipMonth = shiftMonthKey(now, -1);
    const payDate = dateOf(payslipMonth, 28);
    const creditDate = dateOf(payslipMonth, 15);

    // Holerite: Vencimentos 5.000 (INCOME), Descontos Efetivos 1.000 (EXPENSE),
    // Adiantamento Quinzenal 2.000 (TRANSFER) e Líquido 2.000.
    const payslip = await api.post("/api/import", {
      headers: { Origin: origin },
      data: {
        source: "PDF",
        documentType: "PAYSLIP",
        metadata: {
          payslip: {
            baseSalary: 5000,
            advance: 2000,
            inss: 1000,
            irrf: 0,
            payrollLoans: 0,
            netRealIncome: 4000,
            referenceMonth: payslipMonth,
            referenceLabel: `${payslipMonth.slice(5, 7)}/${payslipMonth.slice(0, 4)}`,
            payDate,
            kind: "MONTHLY",
            isProvisional: false,
            grossTotal: 5000,
            deductionsTotal: 3000,
            netTotal: 2000,
            fgtsMonth: 400,
            fgts13: null,
            fgtsBase: 5000,
            fgts13Base: null,
            inssBase: 5000,
            irBase: 5000,
            inssTotal: 1000,
            irrfTotal: 0,
            consignadoTotal: 0,
            items: [
              { code: "0010", description: "Salário Base", amount: 5000, quantity: null, kind: "EARNING" },
              { code: "2821", description: "Adiant Quinzenal", amount: 2000, quantity: null, kind: "TRANSFER" },
              { code: "5560", description: "INSS", amount: 1000, quantity: null, kind: "DEDUCTION" },
            ],
            loans: [],
          },
        },
        rows: [
          {
            date: payDate,
            description: "0010 Salário Base",
            amount: 5000,
            type: "INCOME",
            categorySlug: "salario",
            isReimbursable: false,
            paymentMethod: "PAYROLL",
            reconciliationKind: null,
            source: "PDF",
          },
        ],
      },
    });
    expect(payslip.status()).toBe(200);

    // Extrato depois do holerite: crédito do dia 15 sanitizado (sem CNPJ/nome).
    const bank = await api.post("/api/import", {
      headers: { Origin: origin },
      data: bankPayload(
        [
          {
            date: creditDate,
            description: "TED RECEBIDA - [CNPJ REMOVIDO]",
            amount: 2000,
            type: "INCOME",
            categorySlug: "salario",
            paymentMethod: "TED_DOC",
          },
        ],
        2000,
      ),
    });
    expect(bank.status()).toBe(200);

    const transactions = await listTransactions(api);
    const credit = transactions.find((tx) => tx.description.includes("TED RECEBIDA"))!;
    expect(credit.type).toBe("TRANSFER");
    // Sem duplicar INCOME: apenas as rubricas de vencimento do holerite ficam como INCOME.
    const incomes = transactions.filter((tx) => tx.type === "INCOME");
    expect(incomes.every((tx) => Boolean(tx.payslipId))).toBe(true);
    expect(incomes.reduce((acc, tx) => acc + Number(tx.amount), 0)).toBeCloseTo(5000, 2);

    // Conta corrente do mês: entradas 5.000, saídas 1.000 e badge de salário conciliado.
    await authed(page, `/dashboard?month=${payslipMonth}`);
    await expect(page.getByTestId("metric-period-income")).toContainText(/5\.000,00/);
    await expect(page.getByTestId("metric-period-expenses")).toContainText(/1\.000,00/);
    await expect(page.getByTestId("reconciled-badge-" + credit.id)).toContainText(
      "Adiantamento / Salário conciliado",
    );
    await expect(page.getByTestId("reconciled-badge-" + credit.id)).toContainText(
      "Transferência — neutro",
    );

    // Aba Holerite: Descontos Efetivos x Adiantamento Quinzenal (Transferência neutra).
    await authed(page, `/dashboard?view=payslip&month=${payslipMonth}`);
    await expect(page.getByTestId("payslip-panel")).toBeVisible();
    await expect(page.getByTestId("payslip-gross")).toContainText(/5\.000,00/);
    await expect(page.getByTestId("payslip-deductions")).toContainText("Descontos efetivos");
    await expect(page.getByTestId("payslip-deductions")).toContainText(/1\.000,00/);
    await expect(page.getByTestId("payslip-deductions")).not.toContainText(/3\.000,00/);
    await expect(page.getByTestId("payslip-advance")).toContainText("Adiantamento quinzenal");
    await expect(page.getByTestId("payslip-advance")).toContainText("Transferência neutra");
    await expect(page.getByTestId("payslip-advance")).toContainText(/2\.000,00/);
    await expect(page.getByTestId("payslip-net")).toContainText(/2\.000,00/);
    await expect(page.getByTestId("payslip-closure")).toContainText("confere");
    await expect(page.getByTestId("payslip-deductions-card")).toContainText(/1\.000,00/);
    await expect(page.getByTestId("payslip-deductions-card")).not.toContainText("2821");
    await expect(page.getByTestId("payslip-advance-card")).toContainText("2821");
    await expect(page.getByTestId("payslip-advance-card")).toContainText("Transferência neutra");
    await expect(page.getByTestId("payslip-advance-card")).toContainText(/2\.000,00/);
    await expect(page.getByTestId("payslip-row-2821")).toContainText("Compensação · TRANSFER");
    await expect(page.getByTestId("payslip-row-2821")).toContainText("Art. 462 da CLT");
    await expect(page.getByTestId("payslip-row-5560")).toContainText("INSS");
    await api.dispose();
  });
});
