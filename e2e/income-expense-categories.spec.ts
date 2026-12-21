import { expect, test, type APIRequestContext, type Page } from "@playwright/test";

const DEMO = { email: "demo@consultor.finance", password: "Demo@12345" };
const CUSTOM_SLUGS = [
  "consultoria-extra",
  "educacao-e-cursos",
  "projeto-extra",
  "lazer-e-hobbies",
];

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

async function deleteCustomCategory(api: APIRequestContext, origin: string, slug: string) {
  const categories = await listCategories(api);
  for (const category of categories) {
    if (category.slug === slug && !category.isDefault) {
      const response = await api.delete(`/api/categories/${category.id}`, {
        headers: { Origin: origin },
      });
      expect(response.status()).toBe(200);
    }
  }
}

function currentMonthDays() {
  const now = new Date();
  const month = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}`;
  const today = now.getDate();
  const days = [5, 4, 3, 2, 1].map((offset) =>
    `${month}-${String(Math.max(1, today - offset)).padStart(2, "0")}`,
  );
  return { month, days };
}

function cleanText(value: string) {
  return value.replace(/\u00a0/g, " ");
}

test.afterAll(async ({ playwright, baseURL }) => {
  const api = await playwright.request.newContext({ baseURL, storageState });
  const origin = baseURL!;
  for (const slug of CUSTOM_SLUGS) {
    await deleteCustomCategory(api, origin, slug);
  }
  await api.post("/api/account/reset-financial", {
    headers: { Origin: origin },
    data: { password: DEMO.password, confirmation: "ZERAR" },
  });
  await api.dispose();
});

test.describe("categorias de Entrada (INCOME) e Saída (EXPENSE)", () => {
  test("cadastra categorias INCOME e EXPENSE no gerenciador com palavras-chave, seções e cores", async ({
    page,
    playwright,
    baseURL,
  }) => {
    test.setTimeout(120_000);
    const origin = baseURL!;
    const api = await playwright.request.newContext({ baseURL, storageState });
    await resetFinancial(api, origin);
    for (const slug of CUSTOM_SLUGS) await deleteCustomCategory(api, origin, slug);

    await authed(page, "/transacoes?tab=categorias");
    await expect(page.getByTestId("categories-manager")).toBeVisible();
    await expect(page.getByTestId("new-category-card")).toContainText("Cadastrar nova categoria");
    await expect(page.getByTestId("new-category-card")).toContainText("Entrada (Receita)");
    await expect(page.getByTestId("new-category-card")).toContainText("Saída (Despesa)");

    // Seções separadas por tipo e destaques de fallback.
    const incomeSection = page.getByTestId("category-section-income");
    const expenseSection = page.getByTestId("category-section-expense");
    await expect(incomeSection).toBeVisible();
    await expect(expenseSection).toBeVisible();
    await expect(incomeSection).toContainText("Categorias de Entrada / Receitas (INCOME)");
    await expect(expenseSection).toContainText("Categorias de Saída / Despesas (EXPENSE)");
    await expect(page.getByTestId("category-highlight-outras-receitas")).toContainText(
      "Outras Receitas",
    );
    await expect(incomeSection.getByTestId("category-item-outras-receitas")).toBeVisible();
    await expect(expenseSection.getByTestId("category-item-outros")).toBeVisible();
    await expect(incomeSection.getByTestId("category-item-outros")).toHaveCount(0);
    await expect(expenseSection.getByTestId("category-item-outras-receitas")).toHaveCount(0);
    await expect(incomeSection.getByTestId("category-item-salario")).toContainText("Entrada");
    await expect(expenseSection.getByTestId("category-item-alimentacao")).toContainText("Saída");
    await expect(expenseSection.getByTestId("category-item-alimentacao")).toContainText(
      "lançamento(s) vinculado(s)",
    );

    // Cadastro de Entrada (Receita): Consultoria Extra.
    await page.getByTestId("new-category-kind-income").click();
    await expect(page.getByTestId("new-category-kind-income")).toHaveAttribute(
      "aria-pressed",
      "true",
    );
    await expect(page.getByTestId("new-category-name")).toHaveAttribute(
      "placeholder",
      /Freelas, Dividendos, Aluguel Recebido/,
    );
    await page.getByTestId("new-category-name").fill("Consultoria Extra");
    await page.getByTestId("new-category-color-0ea5e9").click();
    await expect(page.getByTestId("new-category-preview")).toContainText("Consultoria Extra");
    await expect(page.getByTestId("new-category-preview")).toContainText("Entrada");
    const keywordsInput = page.getByTestId("new-category-keywords");
    await keywordsInput.fill("Consultoria");
    await keywordsInput.press("Enter");
    await keywordsInput.fill("Assessoria Técnica");
    await keywordsInput.press("Enter");
    await expect(page.getByTestId("new-category-keyword-0")).toContainText("consultoria");
    await expect(page.getByTestId("new-category-keyword-1")).toContainText("assessoria tecnica");
    await page.getByTestId("new-category-submit").click();
    await expect(
      page.getByText("Categoria “Consultoria Extra” cadastrada como Entrada."),
    ).toBeVisible();
    const consultoria = incomeSection.getByTestId("category-item-consultoria-extra");
    await expect(consultoria).toBeVisible();
    await expect(consultoria).toContainText("Consultoria Extra");
    await expect(consultoria.getByTestId("category-kind-consultoria-extra")).toContainText(
      "Entrada",
    );
    await expect(
      consultoria.getByTestId("category-keywords-consultoria-extra"),
    ).toContainText("consultoria");
    await expect(
      consultoria.getByTestId("category-keywords-consultoria-extra"),
    ).toContainText("assessoria tecnica");
    await expect(consultoria.getByTestId("category-count-consultoria-extra")).toContainText(
      "0 lançamento(s)",
    );
    await expect(consultoria.getByTestId("category-color-consultoria-extra")).toHaveCSS(
      "background-color",
      "rgb(14, 165, 233)",
    );
    await expect(consultoria.getByTestId("delete-category-consultoria-extra")).toBeVisible();
    await expect(expenseSection.getByTestId("category-item-consultoria-extra")).toHaveCount(0);
    // Formulário limpo após o cadastro.
    await expect(page.getByTestId("new-category-name")).toHaveValue("");
    await expect(page.getByTestId("new-category-keywords")).toHaveValue("");

    // Cadastro de Saída (Despesa): Educação e Cursos com cor livre #RRGGBB.
    await page.getByTestId("new-category-kind-expense").click();
    await expect(page.getByTestId("new-category-kind-expense")).toHaveAttribute(
      "aria-pressed",
      "true",
    );
    await expect(page.getByTestId("new-category-name")).toHaveAttribute(
      "placeholder",
      /Educação, Lazer, Pets, Impostos/,
    );
    await page.getByTestId("new-category-name").fill("Educação e Cursos");
    await page.getByTestId("new-category-color-hex").fill("#7c3aed");
    await expect(page.getByTestId("new-category-preview")).toContainText("Educação e Cursos");
    await expect(page.getByTestId("new-category-preview")).toContainText("Saída");
    await keywordsInput.fill("udemy");
    await keywordsInput.press("Enter");
    await keywordsInput.fill("alura");
    await keywordsInput.press("Enter");
    await page.getByTestId("new-category-submit").click();
    await expect(
      page.getByText("Categoria “Educação e Cursos” cadastrada como Saída."),
    ).toBeVisible();
    const educacao = expenseSection.getByTestId("category-item-educacao-e-cursos");
    await expect(educacao).toBeVisible();
    await expect(educacao.getByTestId("category-kind-educacao-e-cursos")).toContainText("Saída");
    await expect(educacao.getByTestId("category-keywords-educacao-e-cursos")).toContainText(
      "udemy",
    );
    await expect(educacao.getByTestId("category-keywords-educacao-e-cursos")).toContainText(
      "alura",
    );
    await expect(educacao.getByTestId("category-color-educacao-e-cursos")).toHaveCSS(
      "background-color",
      "rgb(124, 58, 237)",
    );
    await expect(educacao.getByTestId("delete-category-educacao-e-cursos")).toBeVisible();
    await expect(incomeSection.getByTestId("category-item-educacao-e-cursos")).toHaveCount(0);

    // Editar palavras-chave da categoria de Saída.
    await page.getByTestId("edit-category-educacao-e-cursos").click();
    const editDialog = page.getByRole("dialog");
    await expect(editDialog).toBeVisible();
    await expect(editDialog.getByTestId("edit-category-keyword-0")).toContainText("udemy");
    const editKeywords = page.getByTestId("edit-category-keywords");
    await editKeywords.fill("coursera");
    await editKeywords.press("Enter");
    await page.getByTestId("save-category").click();
    await expect(editDialog).toBeHidden();
    await expect(page.getByText("Categoria “Educação e Cursos” atualizada.")).toBeVisible();
    await expect(educacao.getByTestId("category-keywords-educacao-e-cursos")).toContainText(
      "coursera",
    );

    // Persistência e contrato da API.
    const categories = await listCategories(api);
    const consultoriaApi = categories.find((category) => category.slug === "consultoria-extra")!;
    expect(consultoriaApi).toMatchObject({
      name: "Consultoria Extra",
      kind: "INCOME",
      color: "#0ea5e9",
      isDefault: false,
    });
    expect(consultoriaApi.keywords).toEqual(["consultoria", "assessoria tecnica"]);
    const educacaoApi = categories.find((category) => category.slug === "educacao-e-cursos")!;
    expect(educacaoApi).toMatchObject({
      name: "Educação e Cursos",
      kind: "EXPENSE",
      color: "#7c3aed",
      isDefault: false,
    });
    expect(educacaoApi.keywords).toEqual(["udemy", "alura", "coursera"]);
    const outrasReceitas = categories.find((category) => category.slug === "outras-receitas")!;
    expect(outrasReceitas).toMatchObject({
      name: "Outras Receitas",
      kind: "INCOME",
      color: "#10b981",
      isDefault: true,
    });
    expect(categories).toHaveLength(15);
    await api.dispose();
  });

  test("atalho + Nova categoria no seletor aplica a categoria imediatamente e filtra por tipo", async ({
    page,
    playwright,
    baseURL,
  }) => {
    test.setTimeout(120_000);
    const origin = baseURL!;
    const api = await playwright.request.newContext({ baseURL, storageState });
    await resetFinancial(api, origin);
    for (const slug of CUSTOM_SLUGS) await deleteCustomCategory(api, origin, slug);

    const { days } = currentMonthDays();
    const bank = await api.post("/api/import", {
      headers: { Origin: origin },
      data: {
        source: "OFX",
        documentType: "BANK_STATEMENT",
        metadata: { bank: { closingBalance: -120, overdraftLimit: 14220, overdraftUsed: 120 } },
        rows: [
          {
            date: days[0],
            description: "POSTO SHELL",
            amount: 120,
            type: "EXPENSE",
            isReimbursable: false,
            paymentMethod: "PIX",
            reconciliationKind: null,
            source: "OFX",
          },
          {
            date: days[1],
            description: "CREDITO CLIENTE XYZ",
            amount: 800,
            type: "INCOME",
            isReimbursable: false,
            paymentMethod: "PIX",
            reconciliationKind: null,
            source: "OFX",
          },
          {
            date: days[2],
            description: "CREDITO CLIENTE ABC",
            amount: 100,
            type: "INCOME",
            categorySlug: "combustivel",
            isReimbursable: false,
            paymentMethod: "PIX",
            reconciliationKind: null,
            source: "OFX",
          },
        ],
      },
    });
    expect(bank.status()).toBe(200);

    // Fallback de receita e isolamento contábil na importação.
    let transactions = await listTransactions(api);
    const expenseTx = transactions.find((tx) => tx.description === "POSTO SHELL")!;
    const incomeTx = transactions.find((tx) => tx.description === "CREDITO CLIENTE XYZ")!;
    expect(expenseTx.category?.slug).toBe("combustivel");
    expect(incomeTx.category?.slug).toBe("outras-receitas");
    expect(incomeTx.category?.kind).toBe("INCOME");
    // Categoria de saída enviada para uma receita foi ignorada.
    expect(
      transactions.find((tx) => tx.description === "CREDITO CLIENTE ABC")?.category?.slug,
    ).toBe("outras-receitas");

    await authed(page, "/transacoes");
    await expect(page.getByTestId(`tx-category-${incomeTx.id}`)).toContainText("Outras Receitas");

    // Menu de uma RECEITA: entradas no topo; saídas ocultas atrás do toggle discreto.
    await page.getByTestId(`tx-category-${incomeTx.id}`).click();
    const popover = page.getByTestId("category-menu-popover");
    await expect(popover).toBeVisible();
    await expect(popover).toContainText("Categorias de entrada (Receitas)");
    await expect(page.getByTestId("category-option-outras-receitas")).toBeVisible();
    await expect(page.getByTestId("category-option-salario")).toBeVisible();
    await expect(page.getByTestId("category-option-combustivel")).toHaveCount(0);
    const showOther = page.getByTestId("category-menu-show-other");
    await expect(showOther).toContainText("Mostrar categorias de saída");
    await showOther.click();
    await expect(page.getByTestId("category-option-combustivel")).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(popover).toBeHidden();

    // Menu de uma DESPESA: saídas no topo; entradas ocultas.
    await page.getByTestId(`tx-category-${expenseTx.id}`).click();
    await expect(popover).toBeVisible();
    await expect(popover).toContainText("Categorias de saída (Despesas)");
    await expect(page.getByTestId("category-option-combustivel")).toBeVisible();
    await expect(page.getByTestId("category-option-outras-receitas")).toHaveCount(0);
    await expect(page.getByTestId("category-menu-show-other")).toContainText(
      "Mostrar categorias de entrada",
    );
    await page.keyboard.press("Escape");
    await expect(popover).toBeHidden();

    // Atalho "+ Nova categoria" no seletor da RECEITA → mini-modal já como Entrada.
    await page.getByTestId(`tx-category-${incomeTx.id}`).click();
    await expect(popover).toBeVisible();
    await expect(page.getByTestId("category-menu-show-other")).toContainText(
      "Mostrar categorias de saída",
    );
    await page.getByTestId("category-menu-new").click();
    const newDialog = page.getByRole("dialog");
    await expect(newDialog).toBeVisible();
    await expect(page.getByTestId("new-category-kind-income")).toHaveAttribute(
      "aria-pressed",
      "true",
    );
    await expect(page.getByTestId("new-category-kind-expense")).toHaveAttribute(
      "aria-pressed",
      "false",
    );
    await page.getByTestId("new-category-name").fill("Projeto Extra");
    const dialogKeywords = page.getByTestId("new-category-keywords");
    await dialogKeywords.fill("projeto");
    await dialogKeywords.press("Enter");
    await page.getByTestId("new-category-submit").click();
    await expect(newDialog).toBeHidden();

    // Aplicação imediata ao lançamento em edição (sem perder o contexto).
    const incomeButton = page.getByTestId(`tx-category-${incomeTx.id}`);
    await expect(incomeButton).toContainText("Projeto Extra");
    await expect(page.getByTestId("category-edit-toast")).toContainText("Projeto Extra");
    await expect
      .poll(async () => {
        const list = await listTransactions(api);
        return list.find((tx) => tx.id === incomeTx.id)?.category?.slug;
      })
      .toBe("projeto-extra");
    transactions = await listTransactions(api);
    const updatedIncome = transactions.find((tx) => tx.id === incomeTx.id)!;
    expect(updatedIncome.category?.name).toBe("Projeto Extra");
    expect(updatedIncome.category?.kind).toBe("INCOME");
    expect(updatedIncome.category?.keywords).toEqual(["projeto"]);
    await page.getByRole("button", { name: "Fechar aviso" }).click();
    await expect(page.getByTestId("category-edit-toast")).toBeHidden();

    // Modal "Novo lançamento": dropdown filtrado por tipo e "+ Nova categoria" ao lado do campo.
    await page.getByRole("button", { name: "Novo lançamento" }).click();
    const txDialog = page.getByRole("dialog");
    await expect(txDialog).toBeVisible();
    const typeSelect = page.locator("#tx-type");
    const categorySelect = page.getByTestId("tx-category-select");
    await expect(typeSelect).toHaveValue("EXPENSE");
    await expect(categorySelect.locator("option", { hasText: "Combustível" })).toHaveCount(1);
    await expect(categorySelect.locator("option", { hasText: "Outras Receitas" })).toHaveCount(0);
    await expect(categorySelect.locator("option", { hasText: "Projeto Extra" })).toHaveCount(0);

    await typeSelect.selectOption("INCOME");
    await expect(categorySelect.locator("option", { hasText: "Outras Receitas" })).toHaveCount(1);
    await expect(categorySelect.locator("option", { hasText: "Projeto Extra" })).toHaveCount(1);
    await expect(categorySelect.locator("option", { hasText: "Combustível" })).toHaveCount(0);
    // Troca de fluxo pré-seleciona a categoria fallback com aviso imediato.
    const fallbackIncome = (await listCategories(api)).find(
      (category) => category.slug === "outras-receitas",
    )!;
    await expect(categorySelect).toHaveValue(fallbackIncome.id);
    await expect(page.getByTestId("tx-type-category-notice")).toContainText("Outras Receitas");
    const projetoOption = categorySelect.locator("option", { hasText: "Projeto Extra" });
    const projetoValue = (await projetoOption.getAttribute("value"))!;
    await categorySelect.selectOption(projetoValue);
    await expect(categorySelect).toHaveValue(projetoValue);
    await typeSelect.selectOption("EXPENSE");
    const fallbackExpense = (await listCategories(api)).find(
      (category) => category.slug === "outros",
    )!;
    await expect(categorySelect).toHaveValue(fallbackExpense.id);
    await expect(page.getByTestId("tx-type-category-notice")).toContainText("Outros");
    await expect(categorySelect.locator("option", { hasText: "Projeto Extra" })).toHaveCount(0);
    await expect(categorySelect.locator("option", { hasText: "Combustível" })).toHaveCount(1);

    // "+ Nova categoria" no modal de lançamento: pré-configurado como Saída e aplicado ao formulário.
    await page.getByTestId("open-new-category").click();
    await expect(page.getByTestId("new-category-form")).toBeVisible();
    await expect(page.getByTestId("new-category-kind-expense")).toHaveAttribute(
      "aria-pressed",
      "true",
    );
    await page.getByTestId("new-category-name").fill("Lazer e Hobbies");
    await page.getByTestId("new-category-keywords").fill("cinema");
    await page.getByTestId("new-category-keywords").press("Enter");
    await page.getByTestId("new-category-submit").click();
    await expect(page.getByTestId("new-category-form")).toBeHidden();
    await expect(txDialog).toBeVisible();
    await expect(categorySelect.locator("option", { hasText: "Lazer e Hobbies" })).toHaveCount(1);
    const lazer = (await listCategories(api)).find(
      (category) => category.slug === "lazer-e-hobbies",
    )!;
    expect(lazer).toMatchObject({ kind: "EXPENSE", name: "Lazer e Hobbies", isDefault: false });
    expect(lazer.keywords).toEqual(["cinema"]);
    await expect(categorySelect).toHaveValue(lazer.id);

    // Cria o lançamento usando a categoria recém-criada.
    await page.locator("#tx-description").fill("CINEMA SESSÃO");
    await page.locator("#tx-amount").fill("42,50");
    await page.getByRole("button", { name: "Criar lançamento" }).click();
    await expect(txDialog).toBeHidden();
    await expect
      .poll(async () => {
        const list = await listTransactions(api);
        return list.some(
          (tx) => tx.description === "CINEMA SESSÃO" && tx.category?.slug === "lazer-e-hobbies",
        );
      })
      .toBe(true);

    // Categorização automática por palavras-chave personalizadas nas importações seguintes.
    const categorizedImport = await api.post("/api/import", {
      headers: { Origin: origin },
      data: {
        source: "OFX",
        documentType: "BANK_STATEMENT",
        metadata: { bank: { closingBalance: -162.5, overdraftLimit: 14220, overdraftUsed: 162.5 } },
        rows: [
          {
            date: days[3],
            description: "PAGAMENTO PROJETO EXTRA",
            amount: 1500,
            type: "INCOME",
            isReimbursable: false,
            paymentMethod: "PIX",
            reconciliationKind: null,
            source: "OFX",
          },
          {
            date: days[3],
            description: "CINEMA INGRESSO",
            amount: 60,
            type: "EXPENSE",
            isReimbursable: false,
            paymentMethod: "PIX",
            reconciliationKind: null,
            source: "OFX",
          },
        ],
      },
    });
    expect(categorizedImport.status()).toBe(200);
    transactions = await listTransactions(api);
    expect(
      transactions.find((tx) => tx.description === "PAGAMENTO PROJETO EXTRA")?.category?.slug,
    ).toBe("projeto-extra");
    expect(
      transactions.find((tx) => tx.description === "CINEMA INGRESSO")?.category?.slug,
    ).toBe("lazer-e-hobbies");

    // Confirma o contador de lançamentos vinculados no gerenciador.
    await authed(page, "/transacoes?tab=categorias");
    await expect(page.getByTestId("category-count-projeto-extra")).toContainText(
      `${cleanText("2")} lançamento(s)`,
    );
    await expect(page.getByTestId("category-keywords-projeto-extra")).toContainText("projeto");
    await api.dispose();
  });
});
