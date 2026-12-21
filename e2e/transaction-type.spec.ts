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

async function setLocale(api: APIRequestContext, origin: string, locale: "pt-BR" | "en-US") {
  const response = await api.patch("/api/account/locale", {
    headers: { Origin: origin },
    data: { locale },
  });
  expect(response.status()).toBe(200);
}

async function authed(page: Page, target: string) {
  await page.context().addCookies(storageState.cookies);
  await page.goto(target);
}

async function listTransactions(api: APIRequestContext) {
  const response = await api.get("/api/transactions?limit=1000");
  expect(response.status()).toBe(200);
  return ((await response.json()) as { transactions: Array<Record<string, any>> }).transactions;
}

async function listAccounts(api: APIRequestContext) {
  const response = await api.get("/api/accounts");
  expect(response.status()).toBe(200);
  return ((await response.json()) as { accounts: Array<Record<string, any>> }).accounts;
}

async function listCategories(api: APIRequestContext) {
  const response = await api.get("/api/categories");
  expect(response.status()).toBe(200);
  return ((await response.json()) as { categories: Array<Record<string, any>> }).categories;
}

/**
 * Reproduz o caso 07/12/2026 (R$ 2.000,00 PIX): entrada na Conta 02 (nova) e
 * saída na Conta 01 — contas próprias distintas, então a importação converte
 * automaticamente ambas as pontas em TRANSFER com o mesmo transferGroupId.
 */
async function seedReconciledCrossAccountCase(api: APIRequestContext, origin: string) {
  const accounts = await listAccounts(api);
  const primary = accounts[0]!;
  const first = await api.post("/api/import", {
    headers: { Origin: origin },
    data: {
      source: "CSV",
      documentType: "BANK_STATEMENT",
      targetAccount: { mode: "NEW" },
      rows: [
        {
          date: "2026-12-07",
          description: "PIX RECEBIDO SALARIO SINTETICO",
          amount: 2000,
          type: "INCOME",
          paymentMethod: "PIX",
          source: "CSV",
        },
      ],
    },
  });
  expect(first.status()).toBe(200);
  const firstBody = (await first.json()) as { accountId?: string };
  const secondAccountId = firstBody.accountId!;
  expect(secondAccountId).toBeTruthy();
  expect(secondAccountId).not.toBe(primary.id);

  const second = await api.post("/api/import", {
    headers: { Origin: origin },
    data: {
      source: "CSV",
      documentType: "BANK_STATEMENT",
      targetAccount: { mode: "EXISTING", accountId: primary.id },
      rows: [
        {
          date: "2026-12-07",
          description: "PIX ENVIADO FORNECEDOR SINTETICO",
          amount: 2000,
          type: "EXPENSE",
          paymentMethod: "PIX",
          source: "CSV",
        },
      ],
    },
  });
  expect(second.status()).toBe(200);
  const secondBody = (await second.json()) as { crossAccountPairs?: number };
  expect(secondBody.crossAccountPairs).toBe(1);

  const txs = await listTransactions(api);
  const pair = txs.filter((tx) => tx.type === "TRANSFER" && tx.transferGroupId);
  expect(pair).toHaveLength(2);
  expect(pair[0]!.transferGroupId).toBe(pair[1]!.transferGroupId);
  const editedLeg = pair.find((tx) => tx.accountId === secondAccountId)!;
  const oppositeLeg = pair.find((tx) => tx.accountId === primary.id)!;
  expect(editedLeg).toBeTruthy();
  expect(oppositeLeg).toBeTruthy();
  return { primary, secondAccountId, editedLeg, oppositeLeg };
}

async function evolutionMonth(api: APIRequestContext, month: string) {
  const response = await api.get("/api/evolution?months=12");
  expect(response.status()).toBe(200);
  const body = (await response.json()) as {
    report: { months: Array<{ month: string; income: number; expenses: number }> };
  };
  return body.report.months.find((item) => item.month === month);
}

test.afterAll(async ({ playwright, baseURL }) => {
  const origin = baseURL!;
  const api = await playwright.request.newContext({ baseURL, storageState });
  await setLocale(api, origin, "pt-BR");
  await resetFinancial(api, origin);
  await api.dispose();
});

test.describe("alteração de tipo de lançamento importado — /transacoes, /dashboard e /evolucao", () => {
  test("caso 07/12/2026 R$ 2.000,00 PIX conciliado: desvincular, Saída → Entrada, categorias, cores, reload e recálculo (pt-BR)", async ({
    page,
    playwright,
    baseURL,
  }) => {
    test.setTimeout(240_000);
    const origin = baseURL!;
    const api = await playwright.request.newContext({ baseURL, storageState });
    await resetFinancial(api, origin);
    await setLocale(api, origin, "pt-BR");

    const categories = await listCategories(api);
    const outros = categories.find((category) => category.slug === "outros")!;
    const outrasReceitas = categories.find((category) => category.slug === "outras-receitas")!;
    const { editedLeg, oppositeLeg, secondAccountId } = await seedReconciledCrossAccountCase(
      api,
      origin,
    );

    await authed(page, "/transacoes");
    await expect(page.getByRole("heading", { name: "Lançamentos e categorias" })).toBeVisible();

    const row = page.getByTestId(`tx-row-${editedLeg.id}`);
    await expect(row).toBeVisible();
    await expect(row).toHaveAttribute("data-type", "TRANSFER");
    await expect(page.getByTestId(`tx-amount-${editedLeg.id}`)).toHaveAttribute(
      "data-amount-tone",
      "transfer",
    );
    await expect(page.getByTestId(`tx-reconciled-badge-${editedLeg.id}`)).toContainText(
      "Transferência entre contas próprias",
    );

    // 1) Abrir edição do lançamento conciliado como TRANSFER.
    await page.getByTestId(`tx-edit-${editedLeg.id}`).click();
    await expect(page.getByTestId("tx-type")).toHaveValue("TRANSFER");
    await expect(page.getByTestId("tx-linked-notice")).toContainText(
      "Conciliado automaticamente como transferência entre contas próprias",
    );
    await expect(page.getByTestId("tx-linked-notice")).toHaveAttribute(
      "data-link-kinds",
      "cross-account",
    );

    // 2) Alterar para Saída: aviso de desvínculo + fallback automático de categoria.
    await page.getByTestId("tx-type").selectOption("EXPENSE");
    await expect(page.getByTestId("tx-unlink-warning")).toContainText(
      "confirme a desvinculação da conciliação",
    );
    await expect(page.getByTestId("tx-category-select")).toHaveValue(outros.id);
    await expect(page.getByTestId("tx-type-category-notice")).toContainText(
      "Categoria ajustada automaticamente para Outros.",
    );
    await expect(page.getByTestId("tx-submit")).toContainText("Desvincular e alterar tipo");

    await page.getByTestId("tx-submit").click();
    await expect(page.getByTestId("unlink-dialog")).toBeVisible();
    await expect(page.getByTestId("unlink-opposite-note")).toContainText(
      "A outra ponta vinculada será desvinculada e restaurada com o tipo oposto coerente.",
    );
    await expect(page.getByTestId("unlink-confirm")).toContainText(
      "Desvincular e alterar tipo",
    );

    const firstPatchPromise = page.waitForResponse(
      (response) =>
        new URL(response.url()).pathname === `/api/transactions/${editedLeg.id}` &&
        response.request().method() === "PATCH",
    );
    await page.getByTestId("unlink-confirm").click();
    const firstPatch = await firstPatchPromise;
    expect(firstPatch.status()).toBe(200);
    const firstPatchBody = (await firstPatch.json()) as Record<string, any>;
    expect(firstPatchBody).toMatchObject({
      ok: true,
      typeChanged: true,
      categoryAutoMapped: false,
      appliedCategoryId: outros.id,
      manualTypeOverride: true,
      unlinkedKinds: ["cross-account"],
      unlinkedOppositeTransactionId: oppositeLeg.id,
      transaction: {
        id: editedLeg.id,
        type: "EXPENSE",
        transferGroupId: null,
        statementId: null,
        payslipId: null,
        manualTypeOverride: true,
        categoryId: outros.id,
      },
    });

    await expect(page.getByTestId("tx-type")).toBeHidden();
    const notice = page.getByTestId("type-change-notice");
    await expect(notice).toContainText("Tipo alterado para Saída.");
    await expect(notice).toContainText("Categoria ajustada automaticamente para Outros.");
    await expect(notice).toContainText("Vínculo de conciliação removido.");
    await expect(row).toHaveAttribute("data-type", "EXPENSE");
    await expect(page.getByTestId(`tx-amount-${editedLeg.id}`)).toHaveAttribute(
      "data-amount-tone",
      "out",
    );
    await expect(page.getByTestId(`tx-manual-type-${editedLeg.id}`)).toContainText(
      "Tipo ajustado manualmente",
    );
    await expect(page.getByTestId(`tx-reconciled-badge-${editedLeg.id}`)).toHaveCount(0);
    await expect(row).toContainText("Outros");

    // Persistência e coerência no servidor: ponta editada EXPENSE; ponta oposta
    // restaurada como INCOME (mesmo grupo removido, sem órfãos).
    let txs = await listTransactions(api);
    let edited = txs.find((tx) => tx.id === editedLeg.id)!;
    let opposite = txs.find((tx) => tx.id === oppositeLeg.id)!;
    expect(edited).toMatchObject({
      type: "EXPENSE",
      accountId: secondAccountId,
      transferGroupId: null,
      statementId: null,
      payslipId: null,
      manualTypeOverride: true,
      category: { slug: "outros", kind: "EXPENSE" },
    });
    expect(opposite).toMatchObject({
      type: "INCOME",
      transferGroupId: null,
      scope: "PERSONAL",
      isReimbursable: false,
      reimbursementStatus: "NONE",
      manualTypeOverride: false,
      category: { slug: "outras-receitas", kind: "INCOME" },
    });
    expect(opposite.notes).toBeNull();

    // Recálculo contábil: dashboard (consolidado 2026-12) e Evolução Mensal.
    await authed(page, "/dashboard?month=2026-12&account=all");
    await expect(page.getByTestId("metric-period-income")).toContainText(/2\.000,00/);
    await expect(page.getByTestId("metric-period-expenses")).toContainText(/2\.000,00/);
    let evolution = await evolutionMonth(api, "2026-12");
    expect(evolution).toMatchObject({ income: 2000, expenses: 2000 });
    await authed(page, "/evolucao");
    await expect(page.locator("table")).toContainText("2.000,00");

    // 3) Abrir novamente e alterar Saída → Entrada (sem vínculo, com override já ativo).
    await authed(page, "/transacoes");
    await page.getByTestId(`tx-edit-${editedLeg.id}`).click();
    await expect(page.getByTestId("tx-type")).toHaveValue("EXPENSE");
    await expect(page.getByTestId("tx-manual-type-badge")).toContainText(
      "Tipo ajustado manualmente",
    );
    await expect(page.getByTestId("tx-linked-notice")).toHaveCount(0);

    await page.getByTestId("tx-type").selectOption("INCOME");
    await expect(page.getByTestId("tx-category-select")).toHaveValue(outrasReceitas.id);
    await expect(page.getByTestId("tx-type-category-notice")).toContainText(
      "Categoria ajustada automaticamente para Outras Receitas.",
    );
    await expect(page.getByTestId("tx-submit")).toContainText("Salvar alterações");
    await expect(page.getByTestId("unlink-dialog")).toHaveCount(0);

    const secondPatchPromise = page.waitForResponse(
      (response) =>
        new URL(response.url()).pathname === `/api/transactions/${editedLeg.id}` &&
        response.request().method() === "PATCH",
    );
    await page.getByTestId("tx-submit").click();
    const secondPatch = await secondPatchPromise;
    expect(secondPatch.status()).toBe(200);
    expect(await secondPatch.json()).toMatchObject({
      ok: true,
      typeChanged: true,
      categoryAutoMapped: false,
      appliedCategoryId: outrasReceitas.id,
      manualTypeOverride: true,
      unlinkedKinds: [],
      transaction: { id: editedLeg.id, type: "INCOME", categoryId: outrasReceitas.id },
    });

    await expect(page.getByTestId("type-change-notice")).toContainText(
      "Tipo alterado para Entrada.",
    );
    await expect(page.getByTestId("type-change-notice")).toContainText(
      "Categoria ajustada automaticamente para Outras Receitas.",
    );
    await expect(row).toHaveAttribute("data-type", "INCOME");
    await expect(page.getByTestId(`tx-amount-${editedLeg.id}`)).toHaveAttribute(
      "data-amount-tone",
      "in",
    );
    await expect(row).toContainText("Outras Receitas");
    await expect(page.getByTestId(`tx-manual-type-${editedLeg.id}`)).toBeVisible();

    // Persistência após reload.
    await page.reload();
    await expect(page.getByTestId(`tx-row-${editedLeg.id}`)).toHaveAttribute(
      "data-type",
      "INCOME",
    );
    await expect(page.getByTestId(`tx-amount-${editedLeg.id}`)).toHaveAttribute(
      "data-amount-tone",
      "in",
    );
    await expect(page.getByTestId(`tx-manual-type-${editedLeg.id}`)).toContainText(
      "Tipo ajustado manualmente",
    );
    await expect(page.getByTestId(`tx-row-${editedLeg.id}`)).toContainText("Outras Receitas");

    txs = await listTransactions(api);
    edited = txs.find((tx) => tx.id === editedLeg.id)!;
    opposite = txs.find((tx) => tx.id === oppositeLeg.id)!;
    expect(edited).toMatchObject({
      type: "INCOME",
      manualTypeOverride: true,
      category: { slug: "outras-receitas", kind: "INCOME" },
    });
    expect(opposite.type).toBe("INCOME");

    // Recálculo após a segunda alteração: duas entradas (2 × R$ 2.000,00) e nenhuma despesa.
    await authed(page, "/dashboard?month=2026-12&account=all");
    await expect(page.getByTestId("metric-period-income")).toContainText(/4\.000,00/);
    await expect(page.getByTestId("metric-period-expenses")).toContainText(/0,00/);
    evolution = await evolutionMonth(api, "2026-12");
    expect(evolution).toMatchObject({ income: 4000, expenses: 0 });

    await resetFinancial(api, origin);
    await api.dispose();
  });

  test("paridade en-US: rótulos, aviso de vínculo, modal de desvínculo, categoria fallback e selo de override", async ({
    page,
    playwright,
    baseURL,
  }) => {
    test.setTimeout(180_000);
    const origin = baseURL!;
    const api = await playwright.request.newContext({ baseURL, storageState });
    await resetFinancial(api, origin);
    await setLocale(api, origin, "en-US");

    const categories = await listCategories(api);
    const outrasReceitas = categories.find((category) => category.slug === "outras-receitas")!;
    const { editedLeg, oppositeLeg } = await seedReconciledCrossAccountCase(api, origin);

    await authed(page, "/transacoes");
    const row = page.getByTestId(`tx-row-${editedLeg.id}`);
    await expect(row).toBeVisible();
    await expect(page.getByTestId(`tx-reconciled-badge-${editedLeg.id}`)).toContainText(
      "Transfer between your own accounts",
    );

    await page.getByTestId(`tx-edit-${editedLeg.id}`).click();
    await expect(page.getByTestId("tx-type")).toHaveValue("TRANSFER");
    await expect(page.locator('label[for="tx-type"]')).toContainText("Transaction type");
    await expect(page.locator('#tx-type option[value="EXPENSE"]')).toHaveText("Expense");
    await expect(page.locator('#tx-type option[value="INCOME"]')).toHaveText("Income");
    await expect(page.locator('#tx-type option[value="REFUND"]')).toHaveText("Refund");
    await expect(page.locator('#tx-type option[value="TRANSFER"]')).toHaveText("Transfer");
    await expect(page.getByTestId("tx-linked-notice")).toContainText(
      "Automatically reconciled as a transfer between your own accounts.",
    );

    await page.getByTestId("tx-type").selectOption("INCOME");
    await expect(page.getByTestId("tx-unlink-warning")).toContainText(
      "To change the type, confirm unlinking the reconciliation.",
    );
    await expect(page.getByTestId("tx-category-select")).toHaveValue(outrasReceitas.id);
    await expect(page.getByTestId("tx-type-category-notice")).toContainText(
      "Category automatically set to Other Income.",
    );
    await expect(page.getByTestId("tx-submit")).toContainText("Unlink and change type");

    await page.getByTestId("tx-submit").click();
    await expect(page.getByTestId("unlink-dialog")).toContainText(
      "Automatically reconciled as a transfer between your own accounts.",
    );
    await expect(page.getByTestId("unlink-opposite-note")).toBeVisible();
    await expect(page.getByTestId("unlink-confirm")).toContainText("Unlink and change type");

    const patchPromise = page.waitForResponse(
      (response) =>
        new URL(response.url()).pathname === `/api/transactions/${editedLeg.id}` &&
        response.request().method() === "PATCH",
    );
    await page.getByTestId("unlink-confirm").click();
    const patch = await patchPromise;
    expect(patch.status()).toBe(200);
    expect(await patch.json()).toMatchObject({
      ok: true,
      typeChanged: true,
      categoryAutoMapped: false,
      appliedCategoryId: outrasReceitas.id,
      manualTypeOverride: true,
      unlinkedKinds: ["cross-account"],
      transaction: {
        id: editedLeg.id,
        type: "INCOME",
        manualTypeOverride: true,
        categoryId: outrasReceitas.id,
      },
    });

    const notice = page.getByTestId("type-change-notice");
    await expect(notice).toContainText("Type changed to Income.");
    await expect(notice).toContainText("Category automatically set to Other Income.");
    await expect(notice).toContainText("Reconciliation link removed.");
    await expect(row).toHaveAttribute("data-type", "INCOME");
    await expect(page.getByTestId(`tx-amount-${editedLeg.id}`)).toHaveAttribute(
      "data-amount-tone",
      "in",
    );
    await expect(page.getByTestId(`tx-manual-type-${editedLeg.id}`)).toContainText(
      "Manually adjusted type",
    );
    await expect(row).toContainText("Other Income");

    // Persistência após reload + ponta oposta restaurada como Expense.
    await page.reload();
    await expect(page.getByTestId(`tx-row-${editedLeg.id}`)).toHaveAttribute(
      "data-type",
      "INCOME",
    );
    await expect(page.getByTestId(`tx-amount-${editedLeg.id}`)).toHaveAttribute(
      "data-amount-tone",
      "in",
    );
    await expect(page.getByTestId(`tx-manual-type-${editedLeg.id}`)).toContainText(
      "Manually adjusted type",
    );
    const txs = await listTransactions(api);
    expect(txs.find((tx) => tx.id === editedLeg.id)).toMatchObject({
      type: "INCOME",
      manualTypeOverride: true,
      category: { slug: "outras-receitas", kind: "INCOME" },
    });
    expect(txs.find((tx) => tx.id === oppositeLeg.id)).toMatchObject({
      type: "EXPENSE",
      transferGroupId: null,
    });

    await resetFinancial(api, origin);
    await setLocale(api, origin, "pt-BR");
    await api.dispose();
  });
});
