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

function currentMonthDays() {
  const now = new Date();
  const month = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}`;
  const today = now.getDate();
  const days = [5, 4, 3, 2, 1].map((offset) =>
    `${month}-${String(Math.max(1, today - offset)).padStart(2, "0")}`,
  );
  return { month, days };
}

test.afterAll(async ({ playwright, baseURL }) => {
  const api = await playwright.request.newContext({ baseURL, storageState });
  await api.post("/api/account/reset-financial", {
    headers: { Origin: baseURL! },
    data: { password: DEMO.password, confirmation: "ZERAR" },
  });
  await api.dispose();
});

test.describe("categoria Outros e edição de categorias", () => {
  test("reclassifica categoria no Dashboard e no drill-down, recalcula o gráfico e memoriza a regra", async ({
    page,
    playwright,
    baseURL,
  }) => {
    test.setTimeout(120_000);
    const origin = baseURL!;
    const api = await playwright.request.newContext({ baseURL, storageState });
    await resetFinancial(api, origin);

    const { days } = currentMonthDays();
    const bank = await api.post("/api/import", {
      headers: { Origin: origin },
      data: {
        source: "OFX",
        documentType: "BANK_STATEMENT",
        metadata: { bank: { closingBalance: -390, overdraftLimit: 14220, overdraftUsed: 390 } },
        rows: [
          {
            date: days[0],
            description: "PIX ENVIADO JOAO",
            amount: 90,
            type: "EXPENSE",
            isReimbursable: false,
            paymentMethod: "PIX",
            reconciliationKind: null,
            source: "OFX",
          },
          {
            date: days[1],
            description: "SAQUE AVULSO",
            amount: 40,
            type: "EXPENSE",
            isReimbursable: false,
            paymentMethod: "CASH",
            reconciliationKind: null,
            source: "OFX",
          },
          {
            date: days[2],
            description: "COMPRA LOJA VIRTUAL",
            amount: 60,
            type: "EXPENSE",
            isReimbursable: false,
            paymentMethod: "PIX",
            reconciliationKind: null,
            source: "OFX",
          },
          {
            date: days[3],
            description: "PIX ENVIADO MERCADO CENTRAL",
            amount: 150,
            type: "EXPENSE",
            isReimbursable: false,
            paymentMethod: "PIX",
            reconciliationKind: null,
            source: "OFX",
          },
          {
            date: days[4],
            description: "PIX ENVIADO MERCADO CENTRAL",
            amount: 50,
            type: "EXPENSE",
            isReimbursable: false,
            paymentMethod: "PIX",
            reconciliationKind: null,
            source: "OFX",
          },
        ],
      },
    });
    expect(bank.status()).toBe(200);

    // Fallback server-side: genéricos → Outros; compra → Compras e Outros; mercado → Alimentação.
    const listTransactions = async () => {
      const response = await api.get("/api/transactions?limit=1000");
      expect(response.status()).toBe(200);
      return ((await response.json()) as { transactions: Array<Record<string, any>> }).transactions;
    };
    const listCategories = async () => {
      const response = await api.get("/api/categories");
      expect(response.status()).toBe(200);
      return ((await response.json()) as { categories: Array<Record<string, any>> }).categories;
    };
    const categories = await listCategories();
    const outros = categories.find((category) => category.slug === "outros")!;
    expect(outros).toBeTruthy();
    expect(outros.name).toBe("Outros");
    expect(outros.color).toBe("#94a3b8");
    let transactions = await listTransactions();
    const byDescription = (description: string, amount: number) =>
      transactions.find(
        (tx) => tx.description === description && Math.abs(Number(tx.amount) - amount) < 0.001,
      )!;
    expect(byDescription("PIX ENVIADO JOAO", 90).category?.slug).toBe("outros");
    expect(byDescription("SAQUE AVULSO", 40).category?.slug).toBe("outros");
    expect(byDescription("COMPRA LOJA VIRTUAL", 60).category?.slug).toBe("compras-outros");
    expect(byDescription("PIX ENVIADO MERCADO CENTRAL", 150).category?.slug).toBe("alimentacao");

    await authed(page, "/dashboard");
    await expect(page.getByTestId("category-legend-Outros")).toBeVisible();
    await expect(page.getByTestId("category-legend-Outros")).toContainText(/130,00/);

    // Reclassificação inline na tabela "Entradas e saídas" do Dashboard.
    const lojaTx = byDescription("COMPRA LOJA VIRTUAL", 60);
    const lojaButton = page.getByTestId(`bank-category-${lojaTx.id}`);
    await expect(lojaButton).toContainText("Compras e Outros");
    await lojaButton.click();
    await page.getByTestId("category-option-outros").click();
    await expect(page.getByTestId("category-edit-toast")).toBeVisible();
    await expect(page.getByTestId("category-edit-toast")).toContainText("Outros");
    await expect(lojaButton).toContainText("Outros");
    await page.getByTestId("category-toast-memorize").click();
    await expect(page.getByTestId("category-toast-memorize")).toContainText("Regra memorizada");
    const rulesAfterBank = await (await api.get("/api/merchant-rules")).json();
    const bankRule = (rulesAfterBank as { rules: Array<Record<string, any>> }).rules.find(
      (rule) => rule.merchantKey === "compra loja virtual",
    );
    expect(bankRule?.categorySlug).toBe("outros");
    await page.getByRole("button", { name: "Fechar aviso" }).click();
    await expect(page.getByTestId("category-edit-toast")).toBeHidden();

    // Drill-down: move um lançamento de Alimentação para Outros e aplica aos iguais.
    await page.getByTestId("category-drilldown-button").click();
    const dialog = page.getByRole("dialog");
    await expect(dialog).toBeVisible();
    expect(cleanText(await page.getByTestId("drilldown-chart-total").innerText())).toBe("− R$ 390,00");
    await page.getByTestId("drilldown-filter-Alimentação").click();
    await expect
      .poll(async () => cleanText(await page.getByTestId("drilldown-top-total").innerText()))
      .toBe("− R$ 200,00");

    const firstRow = dialog.locator('[data-testid^="drilldown-row-"]').first();
    const firstRowText = await firstRow.innerText();
    const movedAmount = firstRowText.includes("150,00") ? 150 : 50;
    await dialog.locator('[data-testid^="drilldown-category-"]').first().click();
    await page.getByTestId("category-option-outros").click();
    await expect(page.getByTestId("category-edit-toast")).toBeVisible();
    const remaining = 200 - movedAmount;
    const remainingLabel = remaining.toLocaleString("pt-BR", { minimumFractionDigits: 2 });
    await expect
      .poll(async () => cleanText(await page.getByTestId("drilldown-top-total").innerText()))
      .toBe(`− R$ ${remainingLabel}`);
    await expect(page.getByTestId("drilldown-filter-Outros")).toBeVisible();

    // Aplica a mesma categoria ao outro lançamento de mesmo estabelecimento.
    await page.getByTestId("category-toast-apply-same").click();
    await expect
      .poll(async () => cleanText(await page.getByTestId("drilldown-top-total").innerText()))
      .toBe("R$ 0,00");
    await page.getByTestId("drilldown-filter-Outros").click();
    await expect
      .poll(async () => cleanText(await page.getByTestId("drilldown-top-total").innerText()))
      .toBe("− R$ 390,00");
    await expect(page.getByTestId("drilldown-category-total")).toContainText("390,00");
    await expect(dialog).toContainText("PIX ENVIADO MERCADO CENTRAL");

    await page.getByTestId("category-toast-memorize").click();
    await expect(page.getByTestId("category-toast-memorize")).toContainText("Regra memorizada");
    const rulesAfterDrilldown = await (await api.get("/api/merchant-rules")).json();
    const marketRule = (
      rulesAfterDrilldown as { rules: Array<Record<string, any>> }
    ).rules.find((rule) => rule.merchantKey === "pix enviado mercado central");
    expect(marketRule?.categorySlug).toBe("outros");

    // Fecha o diálogo e confirma que o gráfico de rosca já reflete Outros = 390.
    await dialog.getByRole("button", { name: "Fechar" }).click();
    await expect(dialog).toBeHidden();
    await expect(page.getByTestId("category-legend-Outros")).toContainText(/390,00/);

    // A regra memorizada é aplicada automaticamente em importações futuras.
    const futureImport = await api.post("/api/import", {
      headers: { Origin: origin },
      data: {
        source: "OFX",
        documentType: "BANK_STATEMENT",
        metadata: { bank: { closingBalance: -415, overdraftLimit: 14220, overdraftUsed: 415 } },
        rows: [
          {
            date: days[0],
            description: "PIX ENVIADO MERCADO CENTRAL",
            amount: 25,
            type: "EXPENSE",
            isReimbursable: false,
            paymentMethod: "PIX",
            reconciliationKind: null,
            source: "OFX",
          },
        ],
      },
    });
    expect(futureImport.status()).toBe(200);
    transactions = await listTransactions();
    expect(byDescription("PIX ENVIADO MERCADO CENTRAL", 25).category?.slug).toBe("outros");
    await api.dispose();
  });

  test("edição em lote em Lançamentos e gerenciador de categorias (nome, cor e exclusão para Outros)", async ({
    page,
    playwright,
    baseURL,
  }) => {
    test.setTimeout(120_000);
    const origin = baseURL!;
    const api = await playwright.request.newContext({ baseURL, storageState });
    await resetFinancial(api, origin);

    const created = await api.post("/api/categories", {
      headers: { Origin: origin },
      data: { name: "Academia Custom", color: "#123456", kind: "EXPENSE" },
    });
    expect(created.status()).toBe(201);
    const custom = ((await created.json()) as { category: Record<string, any> }).category;
    expect(custom.slug).toBe("academia-custom");
    const ruleCreated = await api.post("/api/merchant-rules", {
      headers: { Origin: origin },
      data: { merchantKey: "smart fit academia", categorySlug: "academia-custom", reimbursable: false },
    });
    expect(ruleCreated.status()).toBe(200);

    const { days } = currentMonthDays();
    const bank = await api.post("/api/import", {
      headers: { Origin: origin },
      data: {
        source: "OFX",
        documentType: "BANK_STATEMENT",
        metadata: { bank: { closingBalance: -210, overdraftLimit: 14220, overdraftUsed: 210 } },
        rows: [
          {
            date: days[0],
            description: "SMART FIT ACADEMIA",
            amount: 100,
            type: "EXPENSE",
            categorySlug: "academia-custom",
            isReimbursable: false,
            paymentMethod: "PIX",
            reconciliationKind: null,
            source: "OFX",
          },
          {
            date: days[1],
            description: "PIX ENVIADO JOAO",
            amount: 50,
            type: "EXPENSE",
            isReimbursable: false,
            paymentMethod: "PIX",
            reconciliationKind: null,
            source: "OFX",
          },
          {
            date: days[2],
            description: "COMPRA LOJA VIRTUAL",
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
    expect(bank.status()).toBe(200);

    // Painel de edição de categorias (Lançamentos → Categorias).
    await authed(page, "/transacoes?tab=categorias");
    await expect(page.getByTestId("categories-manager")).toBeVisible();
    await expect(page.getByTestId("category-highlight-outros")).toContainText("Outros");
    await expect(page.getByTestId("category-item-outros")).toBeVisible();
    await expect(page.getByTestId("category-item-academia-custom")).toContainText("Academia Custom");
    await expect(page.getByTestId("edit-category-outros")).toBeVisible();
    await expect(page.getByTestId("delete-category-outros")).toHaveCount(0);
    await expect(page.getByTestId("edit-category-alimentacao")).toBeVisible();
    await expect(page.getByTestId("delete-category-alimentacao")).toHaveCount(0);

    // Editar nome e cor da categoria customizada.
    await page.getByTestId("edit-category-academia-custom").click();
    const editDialog = page.getByRole("dialog");
    await expect(editDialog).toBeVisible();
    await page.getByTestId("edit-category-name").fill("Academia Premium");
    await page.getByTestId("color-swatch-ef4444").click();
    await page.getByTestId("save-category").click();
    await expect(editDialog).toBeHidden();
    await expect(page.getByText("Categoria “Academia Premium” atualizada.")).toBeVisible();
    await expect(page.getByTestId("category-item-academia-custom")).toContainText("Academia Premium");
    await expect(page.getByTestId("category-color-academia-custom")).toHaveCSS(
      "background-color",
      "rgb(239, 68, 68)",
    );
    const categoriesAfterEdit = (
      (await (await api.get("/api/categories")).json()) as {
        categories: Array<Record<string, any>>;
      }
    ).categories;
    const edited = categoriesAfterEdit.find((category) => category.slug === "academia-custom")!;
    expect(edited.name).toBe("Academia Premium");
    expect(edited.color).toBe("#ef4444");

    // Excluir categoria customizada: transações e regras migram para Outros.
    await page.getByTestId("delete-category-academia-custom").click();
    const deleteDialog = page.getByRole("dialog");
    await expect(deleteDialog).toBeVisible();
    await expect(deleteDialog).toContainText("Outros");
    await page.getByTestId("confirm-delete-category").click();
    await expect(deleteDialog).toBeHidden();
    await expect(page.getByText(/foram movidos para Outros/)).toBeVisible();
    await expect(page.getByTestId("category-item-academia-custom")).toHaveCount(0);
    await expect(page.getByTestId("category-item-outros")).toBeVisible();

    const categoriesAfterDelete = (
      (await (await api.get("/api/categories")).json()) as {
        categories: Array<Record<string, any>>;
      }
    ).categories;
    expect(categoriesAfterDelete.some((category) => category.slug === "academia-custom")).toBe(false);
    const outros = categoriesAfterDelete.find((category) => category.slug === "outros")!;
    const listTransactions = async () => {
      const response = await api.get("/api/transactions?limit=1000");
      expect(response.status()).toBe(200);
      return ((await response.json()) as { transactions: Array<Record<string, any>> }).transactions;
    };
    let transactions = await listTransactions();
    const smartFit = transactions.find((tx) => tx.description === "SMART FIT ACADEMIA")!;
    expect(smartFit.category?.slug).toBe("outros");
    const rules = ((await (await api.get("/api/merchant-rules")).json()) as {
      rules: Array<Record<string, any>>;
    }).rules;
    expect(rules.find((rule) => rule.merchantKey === "smart fit academia")?.categorySlug).toBe(
      "outros",
    );

    // Lançamentos: seleção em lote e barra flutuante.
    await page.getByTestId("tab-lancamentos").click();
    await expect(page).toHaveURL(/\/transacoes$/);
    const pixJoao = transactions.find((tx) => tx.description === "PIX ENVIADO JOAO")!;
    const loja = transactions.find((tx) => tx.description === "COMPRA LOJA VIRTUAL")!;
    await page.getByTestId(`select-tx-${pixJoao.id}`).check();
    await page.getByTestId(`select-tx-${loja.id}`).check();
    const bulkBar = page.getByTestId("bulk-category-bar");
    await expect(bulkBar).toBeVisible();
    await expect(bulkBar).toContainText("Alterar categoria de 2 lançamentos para");
    await page.getByTestId("bulk-category-select").selectOption(outros.id);
    await page.getByTestId("bulk-memorize-rules").check();
    await page.getByTestId("bulk-apply-category").click();
    await expect(
      page.getByText(/Categoria de 2 lançamento\(s\) alterada para Outros/),
    ).toBeVisible();
    await expect(page.getByTestId("bulk-category-bar")).toBeHidden();

    transactions = await listTransactions();
    expect(transactions.find((tx) => tx.id === pixJoao.id)?.category?.slug).toBe("outros");
    expect(transactions.find((tx) => tx.id === loja.id)?.category?.slug).toBe("outros");
    expect(transactions.every((tx) => tx.category?.slug === "outros")).toBe(true);
    const rulesAfterBulk = ((await (await api.get("/api/merchant-rules")).json()) as {
      rules: Array<Record<string, any>>;
    }).rules;
    expect(
      rulesAfterBulk.find((rule) => rule.merchantKey === "pix enviado joao")?.categorySlug,
    ).toBe("outros");
    expect(
      rulesAfterBulk.find((rule) => rule.merchantKey === "compra loja virtual")?.categorySlug,
    ).toBe("outros");

    // Reclassificação inline também em /transacoes (com toast de memorização).
    await page.getByTestId(`tx-category-${pixJoao.id}`).click();
    await page.getByTestId("category-option-compras-outros").click();
    await expect(page.getByTestId("category-edit-toast")).toBeVisible();
    await expect(page.getByTestId(`tx-category-${pixJoao.id}`)).toContainText("Compras e Outros");
    const afterInline = await listTransactions();
    expect(afterInline.find((tx) => tx.id === pixJoao.id)?.category?.slug).toBe("compras-outros");
    await api.dispose();
  });

  test("pré-visualização de /importar permite reclassificar categoria e memorizar a regra", async ({
    page,
    playwright,
    baseURL,
  }) => {
    test.setTimeout(120_000);
    const origin = baseURL!;
    const api = await playwright.request.newContext({ baseURL, storageState });
    await resetFinancial(api, origin);

    await authed(page, "/importar");
    await page.getByLabel("Tipo de documento").selectOption("BANK_STATEMENT");
    const csv = [
      "Data;Descrição;Valor",
      "05/12/2026;PIX ENVIADO JOAO;-45,00",
      "06/12/2026;COMPRA LOJA VIRTUAL;-60,00",
    ].join("\n");
    await page.locator("#file-input").setInputFiles({
      name: "extrato-categorias.csv",
      mimeType: "text/csv",
      buffer: Buffer.from(csv, "utf8"),
    });

    await expect(page.getByText("Pré-visualização sanitizada")).toBeVisible({ timeout: 30_000 });
    const firstSelect = page.getByTestId("import-row-category-0");
    await expect(firstSelect).toBeVisible();
    await expect(firstSelect.locator('option[value="outros"]')).toHaveCount(1);
    // Fallback automático: PIX genérico cai em Outros.
    await expect(firstSelect).toHaveValue("outros");

    await firstSelect.selectOption("compras-outros");
    await expect(page.getByTestId("import-category-notice")).toBeVisible();
    await expect(page.getByTestId("import-category-notice")).toContainText("PIX ENVIADO JOAO");
    await page.getByTestId("import-apply-same").click();
    await page.getByTestId("import-memorize-rule").click();
    await expect(page.getByTestId("import-memorize-rule")).toContainText("Regra memorizada");

    const rules = ((await (await api.get("/api/merchant-rules")).json()) as {
      rules: Array<Record<string, any>>;
    }).rules;
    expect(rules.find((rule) => rule.merchantKey === "pix enviado joao")?.categorySlug).toBe(
      "compras-outros",
    );
    await api.dispose();
  });
});
