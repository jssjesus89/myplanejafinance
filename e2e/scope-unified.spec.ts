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
  return value.replace(/\u00a0/g, " ").replace(/\s+/g, " ").trim();
}

async function listCategories(api: APIRequestContext) {
  const response = await api.get("/api/categories");
  expect(response.status()).toBe(200);
  return ((await response.json()) as { categories: Array<Record<string, any>> }).categories;
}

async function listTransactions(api: APIRequestContext) {
  const response = await api.get("/api/transactions?limit=1000");
  expect(response.status()).toBe(200);
  return ((await response.json()) as { transactions: Array<Record<string, any>> }).transactions;
}

async function listRules(api: APIRequestContext) {
  const response = await api.get("/api/merchant-rules");
  expect(response.status()).toBe(200);
  return ((await response.json()) as { rules: Array<Record<string, any>> }).rules;
}

async function refundPocket(api: APIRequestContext) {
  const response = await api.get("/api/refunds");
  expect(response.status()).toBe(200);
  return ((await response.json()) as { balance: number }).balance;
}

test.afterAll(async ({ playwright, baseURL }) => {
  const origin = baseURL!;
  const api = await playwright.request.newContext({ baseURL, storageState });
  await api.patch("/api/account/locale", {
    headers: { Origin: origin },
    data: { locale: "pt-BR" },
  });
  await api.post("/api/account/reset-financial", {
    headers: { Origin: origin },
    data: { password: DEMO.password, confirmation: "ZERAR" },
  });
  await api.dispose();
});

test.describe("escopo unificado Pessoal x Profissional", () => {
  test("/transacoes: modal, inline com memorização, filtros, lote, view=work e reversão do cofre", async ({
    page,
    playwright,
    baseURL,
  }) => {
    test.setTimeout(180_000);
    const origin = baseURL!;
    const api = await playwright.request.newContext({ baseURL, storageState });
    await resetFinancial(api, origin);
    const categories = await listCategories(api);
    const bySlug = (slug: string) => categories.find((category) => category.slug === slug)!;

    await authed(page, "/transacoes");
    await expect(page.getByRole("heading", { name: "Lançamentos e categorias" })).toBeVisible();

    // 1) Modal: cria INCOME PROFISSIONAL usando <ScopeToggle /> e sugestão de categoria corporativa.
    await page.getByRole("button", { name: "Novo lançamento" }).click();
    let dialog = page.getByRole("dialog");
    await expect(dialog).toBeVisible();
    await page.locator("#tx-type").selectOption("INCOME");
    await page.locator("#tx-description").fill("PIX RECEBIDO EMPRESA TESTE");
    await page.locator("#tx-amount").fill("900,00");
    await page.locator("#tx-merchant").fill("Empresa Teste");
    await page.getByTestId("tx-scope-toggle-professional").click();
    await expect(page.getByTestId("tx-scope-toggle")).toHaveAttribute("data-scope", "PROFESSIONAL");
    await expect(page.getByTestId("tx-scope-income-hint")).toContainText("Reembolsos Corporativos");
    await page.getByTestId("tx-use-corporate-category").click();
    await expect(page.getByTestId("tx-category-select")).toHaveValue(bySlug("reembolsos").id);
    await page.getByRole("button", { name: "Criar lançamento" }).click();
    await expect(dialog).toBeHidden();

    await expect
      .poll(async () => {
        const list = await listTransactions(api);
        return list.find((tx) => tx.description === "PIX RECEBIDO EMPRESA TESTE");
      })
      .toBeTruthy();
    let transactions = await listTransactions(api);
    const income = transactions.find((tx) => tx.description === "PIX RECEBIDO EMPRESA TESTE")!;
    expect(income.scope).toBe("PROFESSIONAL");
    expect(income.isReimbursable).toBe(false);
    expect(income.reimbursementStatus).toBe("NONE");
    await expect(page.getByTestId(`tx-scope-${income.id}`)).toHaveAttribute(
      "data-scope",
      "PROFESSIONAL",
    );
    await expect(page.getByTestId(`tx-reimbursement-${income.id}`)).toContainText(
      "Receita profissional",
    );
    await expect(page.getByTestId(`tx-reimbursement-${income.id}`)).toContainText(
      "Reembolso corporativo",
    );

    // 2) Modal: cria EXPENSE PROFISSIONAL com dica de Pendente em Despesas de trabalho.
    await page.getByRole("button", { name: "Novo lançamento" }).click();
    dialog = page.getByRole("dialog");
    await expect(dialog).toBeVisible();
    await page.locator("#tx-description").fill("UBER TRIP TESTE");
    await page.locator("#tx-amount").fill("80,00");
    await page.locator("#tx-merchant").fill("Uber Teste");
    await page.getByTestId("tx-category-select").selectOption(bySlug("deslocamento-uber").id);
    await page.getByTestId("tx-scope-toggle-professional").click();
    await expect(page.getByTestId("tx-scope-expense-hint")).toContainText("Pendente");
    await expect(page.locator("#tx-status")).toHaveValue("PENDING");
    await page.getByRole("button", { name: "Criar lançamento" }).click();
    await expect(dialog).toBeHidden();

    await expect
      .poll(async () => {
        const list = await listTransactions(api);
        return list.find((tx) => tx.description === "UBER TRIP TESTE");
      })
      .toBeTruthy();
    transactions = await listTransactions(api);
    const uber = transactions.find((tx) => tx.description === "UBER TRIP TESTE")!;
    expect(uber.scope).toBe("PROFESSIONAL");
    expect(uber.isReimbursable).toBe(true);
    expect(uber.reimbursementStatus).toBe("PENDING");

    // Dados adicionais para filtros/lote: despesa pessoal, transferência e café pessoal.
    const createTx = async (body: Record<string, unknown>) => {
      const response = await api.post("/api/transactions", {
        headers: { Origin: origin },
        data: {
          occurredAt: new Intl.DateTimeFormat("en-CA", { timeZone: "America/Sao_Paulo" }).format(new Date()),
          paymentMethod: "PIX",
          ...body,
        },
      });
      expect(response.status()).toBe(201);
      return ((await response.json()) as { transaction: Record<string, any> }).transaction;
    };
    const personalExpense = await createTx({
      type: "EXPENSE",
      description: "MERCADO PESSOAL TESTE",
      merchant: "Mercado Pessoal Teste",
      amount: 100,
      categoryId: bySlug("alimentacao").id,
      scope: "PERSONAL",
    });
    const transfer = await createTx({
      type: "TRANSFER",
      description: "TRANSFERENCIA TESTE",
      merchant: "Banco Teste",
      amount: 50,
      categoryId: bySlug("outros").id,
    });
    const cafe = await createTx({
      type: "EXPENSE",
      description: "CAFE CENTRAL TESTE",
      merchant: "Cafe Central Teste",
      amount: 25,
      categoryId: bySlug("alimentacao").id,
      scope: "PERSONAL",
    });
    expect(personalExpense.scope).toBe("PERSONAL");
    expect(transfer.scope).toBe("PERSONAL");
    expect(cafe.scope).toBe("PERSONAL");

    await page.reload();
    await expect(page.getByTestId(`select-tx-${cafe.id}`)).toBeVisible();

    // 3) Toggle inline com toast "Memorizar para este estabelecimento".
    await page.getByTestId(`tx-scope-${cafe.id}-professional`).click();
    await expect(page.getByTestId("scope-edit-toast")).toBeVisible();
    await expect(page.getByTestId("scope-edit-toast-value")).toContainText("Profissional");
    await expect(page.getByTestId(`tx-scope-${cafe.id}`)).toHaveAttribute(
      "data-scope",
      "PROFESSIONAL",
    );
    await expect
      .poll(async () => {
        const list = await listTransactions(api);
        return list.find((tx) => tx.id === cafe.id)?.scope;
      })
      .toBe("PROFESSIONAL");
    await page.getByTestId("scope-toast-memorize").click();
    await expect(page.getByTestId("scope-toast-memorize")).toContainText("Regra memorizada");
    const rulesAfterMemorize = await listRules(api);
    expect(
      rulesAfterMemorize.find((rule) => rule.merchantKey === "cafe central teste"),
    ).toMatchObject({ isReimbursable: true });
    await page.getByTestId("scope-toast-dismiss").click();
    await expect(page.getByTestId("scope-edit-toast")).toBeHidden();

    // 4) Filtros Todas | Pessoal | Profissional combináveis e resumo com AmountValue.
    await page.getByTestId("scope-filter-personal").click();
    await expect(page.getByTestId(`select-tx-${personalExpense.id}`)).toBeVisible();
    await expect(page.getByTestId(`select-tx-${income.id}`)).toHaveCount(0);
    await expect(page.getByTestId(`select-tx-${transfer.id}`)).toHaveCount(0);
    await expect(page.getByTestId("scope-summary-expense-personal")).toContainText(
      /−\s*R\$\s*100,00/,
    );
    await expect(page.getByTestId("scope-summary-income-personal")).toContainText("0,00");

    await page.getByTestId("scope-filter-professional").click();
    await expect(page.getByTestId(`select-tx-${income.id}`)).toBeVisible();
    await expect(page.getByTestId(`select-tx-${uber.id}`)).toBeVisible();
    await expect(page.getByTestId(`select-tx-${personalExpense.id}`)).toHaveCount(0);
    await expect(page.getByTestId(`select-tx-${transfer.id}`)).toHaveCount(0);
    await expect(page.getByTestId("scope-summary-income-professional")).toContainText(
      /\+\s*R\$\s*900,00/,
    );

    await page.getByTestId("scope-filter-all").click();
    await expect(page.getByTestId(`select-tx-${transfer.id}`)).toBeVisible();
    await expect(page.getByTestId(`tx-scope-${transfer.id}`)).toHaveAttribute("data-scope", "NA");
    await expect(page.getByTestId(`tx-scope-${transfer.id}`)).toContainText("N/A");

    // 5) Barra flutuante em lote: marca selecionados como Profissional, ignora TRANSFER e memoriza regra.
    await page.getByTestId(`select-tx-${personalExpense.id}`).check();
    await page.getByTestId(`select-tx-${transfer.id}`).check();
    await expect(page.getByTestId("bulk-category-bar")).toBeVisible();
    await expect(page.getByTestId("bulk-scope-personal")).toBeVisible();
    await page.getByTestId("bulk-scope-memorize").check();
    await page.getByTestId("bulk-scope-professional").click();
    await expect(
      page.getByText(/Escopo de 1 lançamento\(s\) alterado para Profissional/),
    ).toBeVisible();
    await expect(page.getByTestId("bulk-category-bar")).toBeHidden();
    await expect
      .poll(async () => {
        const list = await listTransactions(api);
        return list.find((tx) => tx.id === personalExpense.id)?.scope;
      })
      .toBe("PROFESSIONAL");
    const afterBulk = await listTransactions(api);
    expect(afterBulk.find((tx) => tx.id === transfer.id)?.scope).toBe("PERSONAL");
    expect(afterBulk.find((tx) => tx.id === personalExpense.id)?.reimbursementStatus).toBe(
      "PENDING",
    );
    const rulesAfterBulk = await listRules(api);
    expect(
      rulesAfterBulk.find((rule) => rule.merchantKey === "mercado pessoal teste"),
    ).toMatchObject({ isReimbursable: true });

    // 6) view=work: apenas EXPENSE profissional aparece; INCOME profissional é candidata a vínculo.
    await page.goto("/dashboard?view=work");
    const work = page.getByTestId("work-expenses-panel");
    await expect(work).toBeVisible();
    await expect(work).toContainText("UBER TRIP TESTE");
    await expect(work).not.toContainText("PIX RECEBIDO EMPRESA TESTE");
    await page.getByTestId("work-link-button").click();
    const linkDialog = page.getByRole("dialog");
    await expect(linkDialog).toBeVisible();
    await expect(page.getByTestId(`credit-option-${income.id}`)).toBeVisible();
    await expect(page.getByTestId(`credit-corporate-badge-${income.id}`)).toContainText(
      "Candidata a reembolso corporativo",
    );
    await expect(linkDialog.getByTestId(`credit-option-${income.id}`)).toContainText(
      "PIX RECEBIDO EMPRESA TESTE",
    );
    await linkDialog.getByRole("button", { name: "Fechar" }).click();
    await expect(linkDialog).toBeHidden();

    // 7) Reversão atômica do cofre: RECEIVED PROFISSIONAL -> PERSONAL abre confirmação antes de salvar.
    await page.getByTestId(`confirm-receipt-${uber.id}`).click();
    await expect(page.getByText(/Recebimento de R\$\s*80,00 confirmado/)).toBeVisible();
    await expect.poll(async () => refundPocket(api)).toBe(80);

    await page.goto("/transacoes");
    const uberRow = page.locator("tr", { has: page.getByTestId(`select-tx-${uber.id}`) });
    await expect(uberRow).toBeVisible();
    await uberRow.getByRole("button", { name: "Editar" }).click();
    dialog = page.getByRole("dialog");
    await expect(dialog).toBeVisible();
    await page.getByTestId("tx-scope-toggle-personal").click();
    await page.getByRole("button", { name: "Salvar alterações" }).click();
    await expect(page.getByTestId("reverse-pocket-dialog")).toBeVisible();
    await expect(page.getByTestId("reverse-pocket-dialog")).toContainText(
      "Estornar do cofre de reembolsos?",
    );
    await page.getByTestId("reverse-pocket-confirm").click();
    await expect(dialog).toBeHidden();
    await expect
      .poll(async () => {
        const list = await listTransactions(api);
        const item = list.find((tx) => tx.id === uber.id);
        return `${item?.scope}:${item?.isReimbursable}:${item?.reimbursementStatus}`;
      })
      .toBe("PERSONAL:false:NONE");
    await expect.poll(async () => refundPocket(api)).toBe(0);
    await expect(page.getByTestId(`tx-scope-${uber.id}`)).toHaveAttribute(
      "data-scope",
      "PERSONAL",
    );

    await api.dispose();
  });

  test("/importar: ScopeToggle + ScopeReasonBadge, filtro A revisar, lote, resumo ao vivo e regra persistida", async ({
    page,
    playwright,
    baseURL,
  }) => {
    test.setTimeout(180_000);
    const origin = baseURL!;
    const api = await playwright.request.newContext({ baseURL, storageState });
    await resetFinancial(api, origin);

    await authed(page, "/importar");
    await page.getByLabel("Tipo de documento").selectOption("BANK_STATEMENT");
    const csv = [
      "Data;Descrição;Valor",
      "05/12/2026;PIX RECEBIDO EMPRESA TESTE;900,00",
      "06/12/2026;UBER TRIP AEROPORTO;-80,00",
      "07/12/2026;SUPERMERCADO CARREFOUR;-300,00",
      "08/12/2026;RESTAURANTE CENTRAL SAO PAULO;-20,00",
      "09/12/2026;PIX ENVIADO JOAO;-45,00",
      "10/12/2026;UBER TRIP AEROPORTO;-40,00",
    ].join("\n");
    await page.locator("#file-input").setInputFiles({
      name: "extrato-escopo.csv",
      mimeType: "text/csv",
      buffer: Buffer.from(csv, "utf8"),
    });

    await expect(page.getByText("Pré-visualização sanitizada")).toBeVisible({ timeout: 30_000 });
    await expect(page.getByTestId("import-row-0")).toBeVisible();
    // Extrato exige desambiguação explícita da conta anonimizada antes de confirmar.
    await expect(page.getByTestId("import-account-select")).toBeVisible();
    await page
      .getByTestId("import-account-select")
      .selectOption({ label: "Associar à conta existente (Conta 01)" });
    await expect(page.getByTestId("import-account-warning")).toContainText("Conta 01");

    // Coluna Escopo com <ScopeToggle /> + <ScopeReasonBadge /> em INCOME e EXPENSE.
    await expect(page.getByTestId("import-scope-0")).toHaveAttribute("data-scope", "PROFESSIONAL");
    await expect(page.getByTestId("import-scope-0-personal")).toContainText("Pessoal");
    await expect(page.getByTestId("import-scope-0-professional")).toContainText("Profissional");
    await expect(page.getByTestId("import-scope-reason-0")).toContainText("Categoria");
    await expect(page.getByTestId("import-scope-1")).toHaveAttribute("data-scope", "PROFESSIONAL");
    await expect(page.getByTestId("import-scope-reason-1")).toContainText("Mobilidade / apps");
    await expect(page.getByTestId("import-scope-2")).toHaveAttribute("data-scope", "PERSONAL");
    await expect(page.getByTestId("import-scope-3")).toHaveAttribute("data-scope", "PERSONAL");
    await expect(page.getByTestId("import-scope-reason-3")).toContainText("Categoria");
    await expect(page.getByTestId("import-scope-5")).toHaveAttribute("data-scope", "PROFESSIONAL");

    // Barra de resumo ao vivo inicial (AmountValue com tons semânticos).
    const summaryCard = page.getByTestId("import-scope-summary");
    await expect(summaryCard).toBeVisible();
    await expect(page.getByTestId("import-summary-income-personal")).toContainText("R$ 0,00");
    await expect(page.getByTestId("import-summary-income-professional")).toContainText(
      /\+\s*R\$\s*900,00/,
    );
    await expect(page.getByTestId("import-summary-expense-personal")).toContainText(
      /−\s*R\$\s*365,00/,
    );
    await expect(page.getByTestId("import-summary-expense-professional")).toContainText(
      /−\s*R\$\s*120,00/,
    );

    // Filtro "A revisar": itens ambíguos (mobilidade/refeição/viagem/crédito) sem regra memorizada.
    // Supermercado (row 2, alimentação) e Pix genérico (row 4) não são ambíguos.
    await page.getByTestId("import-filter-review").click();
    await expect(page.getByTestId("import-review-hint")).toBeVisible();
    await expect(page.getByTestId("import-row-0")).toBeVisible();
    await expect(page.getByTestId("import-row-1")).toBeVisible();
    await expect(page.getByTestId("import-row-3")).toBeVisible();
    await expect(page.getByTestId("import-row-5")).toBeVisible();
    await expect(page.getByTestId("import-row-2")).toHaveCount(0);
    await expect(page.getByTestId("import-row-4")).toHaveCount(0);
    await expect(page.getByTestId("import-filtered-count")).toContainText("4 linha(s) filtrada(s)");

    // Lote por linhas filtradas: ainda em "A revisar", marca o restaurante pessoal como Profissional.
    await page.getByTestId("import-batch-scope-professional").click();
    await expect(page.getByTestId("import-summary-expense-professional")).toContainText(
      /−\s*R\$\s*140,00/,
    );
    await expect(page.getByTestId("import-summary-expense-personal")).toContainText(
      /−\s*R\$\s*345,00/,
    );
    await page.getByTestId("import-filter-all").click();
    await expect(page.getByTestId("import-scope-3")).toHaveAttribute("data-scope", "PROFESSIONAL");
    await expect(page.getByTestId("import-scope-2")).toHaveAttribute("data-scope", "PERSONAL");
    await expect(page.getByTestId("import-row-4")).toBeVisible();

    // Alternar escopo inline + aviso local com aplicar aos iguais e memorizar regra.
    await page.getByTestId("import-scope-1-personal").click();
    await expect(page.getByTestId("import-scope-1")).toHaveAttribute("data-scope", "PERSONAL");
    await expect(page.getByTestId("import-scope-reason-1")).toContainText("Manual");
    await expect(page.getByTestId("import-scope-notice")).toBeVisible();
    await expect(page.getByTestId("import-scope-notice")).toContainText("UBER TRIP AEROPORTO");
    await expect(page.getByTestId("import-scope-apply-same")).toContainText(
      "Aplicar aos demais iguais (1)",
    );
    await expect(page.getByTestId("import-summary-expense-professional")).toContainText(
      /−\s*R\$\s*60,00/,
    );
    await expect(page.getByTestId("import-summary-expense-personal")).toContainText(
      /−\s*R\$\s*425,00/,
    );
    await page.getByTestId("import-scope-apply-same").click();
    await expect(page.getByTestId("import-scope-5")).toHaveAttribute("data-scope", "PERSONAL");
    await expect(page.getByTestId("import-scope-5-personal")).toHaveAttribute(
      "aria-checked",
      "true",
    );
    await expect(page.getByTestId("import-summary-expense-professional")).toContainText(
      /−\s*R\$\s*20,00/,
    );
    await expect(page.getByTestId("import-summary-expense-personal")).toContainText(
      /−\s*R\$\s*465,00/,
    );
    await page.getByTestId("import-scope-memorize-rule").click();
    await expect(page.getByTestId("import-scope-memorize-rule")).toContainText("Regra memorizada");

    // Confirmar importação: botão pós-importação "Vincular Reembolsos Recebidos" para view=work.
    await page.getByRole("button", { name: /Enviar 6 lançamento\(s\) sanitizado\(s\)/ }).click();
    await expect(page.getByTestId("import-link-reimbursements-card")).toBeVisible({
      timeout: 30_000,
    });
    const linkButton = page.getByTestId("import-link-reimbursements");
    await expect(linkButton).toContainText("Vincular Reembolsos Recebidos");
    await expect(linkButton).toHaveAttribute("href", "/dashboard?view=work");
    await expect(page.getByText("Importação concluída")).toBeVisible();

    // Persistência no servidor: regra memorizada continua salva e escopos foram aplicados.
    const rules = await listRules(api);
    expect(rules.find((rule) => rule.merchantKey === "uber trip aeroporto")).toMatchObject({
      categorySlug: "deslocamento-uber",
      isReimbursable: false,
    });
    const transactions = await listTransactions(api);
    expect(transactions).toHaveLength(6);
    const importedIncome = transactions.find((tx) =>
      tx.description.includes("PIX RECEBIDO EMPRESA"),
    )!;
    expect(importedIncome.type).toBe("INCOME");
    expect(importedIncome.scope).toBe("PROFESSIONAL");
    expect(importedIncome.isReimbursable).toBe(false);
    expect(importedIncome.reimbursementStatus).toBe("NONE");
    const importedRestaurant = transactions.find((tx) =>
      tx.description.includes("RESTAURANTE CENTRAL"),
    )!;
    expect(importedRestaurant.type).toBe("EXPENSE");
    expect(importedRestaurant.scope).toBe("PROFESSIONAL");
    expect(importedRestaurant.isReimbursable).toBe(true);
    expect(importedRestaurant.reimbursementStatus).toBe("PENDING");
    const importedMarket = transactions.find((tx) =>
      tx.description.includes("SUPERMERCADO CARREFOUR"),
    )!;
    expect(importedMarket.scope).toBe("PERSONAL");
    expect(importedMarket.isReimbursable).toBe(false);
    expect(importedMarket.reimbursementStatus).toBe("NONE");
    for (const tx of transactions.filter((item) => item.description.includes("UBER TRIP"))) {
      expect(tx.scope).toBe("PERSONAL");
      expect(tx.isReimbursable).toBe(false);
      expect(tx.reimbursementStatus).toBe("NONE");
    }
    expect(
      transactions.find((tx) => tx.description.includes("PIX ENVIADO"))?.scope,
    ).toBe("PERSONAL");

    await api.dispose();
  });

  test("en-US: rótulos Personal / Work, tooltip contextual e preservação de data-amount-tone e Category.color", async ({
    page,
    playwright,
    baseURL,
  }) => {
    test.setTimeout(120_000);
    const origin = baseURL!;
    const api = await playwright.request.newContext({ baseURL, storageState });
    await resetFinancial(api, origin);
    const categories = await listCategories(api);
    const alimentacao = categories.find((category) => category.slug === "alimentacao")!;
    const createResponse = await api.post("/api/transactions", {
      headers: { Origin: origin },
      data: {
        type: "EXPENSE",
        description: "EN SCOPE EXPENSE",
        merchant: "EN Merchant",
        amount: 120,
        occurredAt: new Intl.DateTimeFormat("en-CA", { timeZone: "America/Sao_Paulo" }).format(new Date()),
        categoryId: alimentacao.id,
        paymentMethod: "PIX",
        scope: "PERSONAL",
      },
    });
    expect(createResponse.status()).toBe(201);
    const created = ((await createResponse.json()) as { transaction: Record<string, any> })
      .transaction;

    const localeResponse = await api.patch("/api/account/locale", {
      headers: { Origin: origin },
      data: { locale: "en-US" },
    });
    expect(localeResponse.status()).toBe(200);

    await authed(page, "/transacoes");
    await expect(page.locator("html")).toHaveAttribute("lang", "en");
    await expect(
      page.getByRole("heading", { name: "Transactions and categories" }),
    ).toBeVisible();

    const toggle = page.getByTestId(`tx-scope-${created.id}`);
    await expect(toggle).toBeVisible();
    await expect(toggle).toHaveAttribute(
      "title",
      "Personal: goes into your budget. Work: marked as reimbursable under Work expenses.",
    );
    await expect(page.getByTestId(`tx-scope-${created.id}-personal`)).toContainText("Personal");
    await expect(page.getByTestId(`tx-scope-${created.id}-professional`)).toContainText("Work");
    await expect(page.getByTestId("scope-filter-personal")).toContainText("Personal");
    await expect(page.getByTestId("scope-filter-professional")).toContainText("Work");
    await expect(page.getByTestId("scope-summary-expense-personal")).toContainText(
      "Personal Expenses",
    );

    const row = page.locator("tr", { has: page.getByTestId(`select-tx-${created.id}`) });
    const amount = row.locator('[data-amount-tone="out"]');
    await expect(amount).toHaveClass(/money-out/);
    expect(cleanText(await amount.innerText())).toBe("− R$ 120.00");
    const categoryButton = page.getByTestId(`tx-category-${created.id}`);
    await expect(categoryButton).toContainText("Groceries & Food");
    const badgeColor = await categoryButton
      .locator("span")
      .first()
      .evaluate((element) => (element as HTMLElement).style.backgroundColor);
    expect(badgeColor).toBe("rgb(34, 197, 94)");

    // Alterna o escopo inline em inglês e confirma o rótulo Work persistido.
    await page.getByTestId(`tx-scope-${created.id}-professional`).click();
    await expect(page.getByTestId("scope-edit-toast")).toContainText("Work");
    await expect(page.getByTestId(`tx-scope-${created.id}`)).toHaveAttribute(
      "data-scope",
      "PROFESSIONAL",
    );
    await expect
      .poll(async () => {
        const list = await listTransactions(api);
        return list.find((tx) => tx.id === created.id)?.scope;
      })
      .toBe("PROFESSIONAL");

    const restore = await api.patch("/api/account/locale", {
      headers: { Origin: origin },
      data: { locale: "pt-BR" },
    });
    expect(restore.status()).toBe(200);
    await api.dispose();
  });
});
