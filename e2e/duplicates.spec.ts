import { expect, test, type APIRequestContext, type Page } from "@playwright/test";

const DEMO = { email: "demo@consultor.finance", password: "Demo@12345" };

type StorageState = Awaited<ReturnType<APIRequestContext["storageState"]>>;
let storageState: StorageState;

function monthKey(date = new Date()) {
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}`;
}

function firstDayMidday(month: string) {
  return `${month}-01T12:00:00.000Z`;
}

function delay(ms: number) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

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

test.afterAll(async ({ playwright, baseURL }) => {
  const api = await playwright.request.newContext({ baseURL, storageState });
  await resetFinancial(api, baseURL!);
  await setLocale(api, baseURL!, "pt-BR");
  await api.dispose();
});

async function resetFinancial(api: APIRequestContext, origin: string) {
  const response = await api.post("/api/account/reset-financial", {
    headers: { Origin: origin },
    data: { password: DEMO.password, confirmation: "ZERAR" },
  });
  expect(response.status()).toBe(200);
}

async function setLocale(
  api: APIRequestContext,
  origin: string,
  locale: "pt-BR" | "en-US",
) {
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

async function defaultExpenseCategory(api: APIRequestContext) {
  const listRes = await api.get("/api/categories");
  const listBody = (await listRes.json()) as {
    categories: Array<{ id: string; name: string; slug: string }>;
  };
  const category = listBody.categories.find((item) => item.slug === "outros");
  expect(category).toBeTruthy();
  return category!;
}

async function listAccounts(api: APIRequestContext) {
  const response = await api.get("/api/accounts");
  expect(response.status()).toBe(200);
  const body = (await response.json()) as {
    accounts: Array<{ id: string; displayAlias: string }>;
  };
  return body.accounts;
}

async function createAccount2(api: APIRequestContext, origin: string, month: string) {
  const response = await api.post("/api/import", {
    headers: { Origin: origin },
    data: {
      source: "CSV",
      documentType: "BANK_STATEMENT",
      targetAccount: { mode: "NEW" },
      rows: [
        {
          date: `${month}-01`,
          description: "Aporte inicial conta 02 duplicidades",
          amount: 10,
          type: "INCOME",
          categorySlug: "outras-receitas",
          isReimbursable: false,
          paymentMethod: "PIX",
          source: "CSV",
        },
      ],
    },
  });
  expect(response.status()).toBe(200);
  const accounts = await listAccounts(api);
  const second = accounts.find((account) => account.displayAlias === "Conta 02");
  expect(second).toBeTruthy();
  return second!;
}

async function createTx(api: APIRequestContext, origin: string, data: Record<string, unknown>) {
  const response = await api.post("/api/transactions", {
    headers: { Origin: origin },
    data,
  });
  if (response.status() !== 201) {
    throw new Error(`createTx ${response.status()}: ${await response.text()}`);
  }
  const body = JSON.parse(await response.text()) as { transaction: Record<string, any> };
  return body.transaction;
}

async function listTransactions(api: APIRequestContext) {
  const response = await api.get("/api/transactions?limit=200");
  expect(response.status()).toBe(200);
  const body = (await response.json()) as { transactions: Array<Record<string, any>> };
  return body.transactions;
}

async function seedDuplicateAcrossAccounts(
  api: APIRequestContext,
  origin: string,
  month: string,
) {
  const category = await defaultExpenseCategory(api);
  const accounts = await listAccounts(api);
  const acc1 = accounts[0]!;
  const acc2 = await createAccount2(api, origin, month);
  const occurredAt = firstDayMidday(month);
  const common = {
    type: "EXPENSE",
    description: "DEBITO PRESTACAO HAB",
    amount: 1183.26,
    occurredAt,
    categoryId: category.id,
    paymentMethod: "AUTO_DEBIT",
    scope: "PERSONAL",
  };
  const tx1 = await createTx(api, origin, { ...common, accountId: acc1.id });
  // Garante que a Conta 01 seja o registro mais antigo (recomendado manter).
  await delay(1100);
  const tx2 = await createTx(api, origin, { ...common, accountId: acc2.id });
  return { category, acc1, acc2, tx1, tx2 };
}

test.describe("duplicidades de lançamentos", () => {
  test("PT: alerta pré-lançamento — 'Não lançar' mantém 1 registro e 'Lançar mesmo assim' cria o 2º", async ({
    page,
    playwright,
    baseURL,
  }) => {
    test.setTimeout(180_000);
    const origin = baseURL!;
    const api = await playwright.request.newContext({ baseURL, storageState });
    await resetFinancial(api, origin);
    await setLocale(api, origin, "pt-BR");
    const month = monthKey();
    const category = await defaultExpenseCategory(api);

    // Lançamento já registrado (manual, sem conta vinculada — legado).
    await createTx(api, origin, {
      type: "EXPENSE",
      description: "DEBITO PRESTACAO HAB",
      amount: 1183.26,
      occurredAt: firstDayMidday(month),
      categoryId: category.id,
      paymentMethod: "AUTO_DEBIT",
      scope: "PERSONAL",
    });
    expect(
      (await listTransactions(api)).filter((tx) => tx.description === "DEBITO PRESTACAO HAB"),
    ).toHaveLength(1);

    await authed(page, "/transacoes");
    await expect(page.getByRole("heading", { name: "Lançamentos e categorias" })).toBeVisible();

    await page.getByRole("button", { name: "Novo lançamento" }).first().click();
    const formDialog = page.getByRole("dialog").first();
    await expect(formDialog).toBeVisible();
    await page.locator("#tx-date").fill(`${month}-01`);
    await page.locator("#tx-description").fill("DEBITO PRESTACAO HAB");
    await page.locator("#tx-amount").fill("1.183,26");
    await page.locator("#tx-category").selectOption(category.id);
    await page.locator("#tx-payment-method").selectOption("AUTO_DEBIT");

    // 1) Salvar dispara o alerta; foco inicial e ação padrão em "Não lançar".
    await page.getByTestId("tx-submit").click();
    const duplicateDialog = page.getByTestId("tx-duplicate-dialog");
    await expect(duplicateDialog).toBeVisible();
    await expect(duplicateDialog).toContainText("Possível despesa em duplicidade");
    await expect(duplicateDialog).toContainText("Bateram: data, valor e instituição/conta anonimizada.");
    await expect(page.getByTestId("tx-duplicate-existing")).toContainText("Já registrado no sistema");
    await expect(page.getByTestId("tx-duplicate-existing")).toContainText("DEBITO PRESTACAO HAB");
    await expect(page.getByTestId("tx-duplicate-existing")).toContainText("Sem conta");
    await expect(page.getByTestId("tx-duplicate-proposed")).toContainText("Novo lançamento");
    await expect(page.getByTestId("tx-duplicate-question")).toContainText(
      "Deseja lançar esta duplicidade mesmo assim?",
    );
    const cancelButton = page.getByTestId("tx-duplicate-cancel");
    await expect(cancelButton).toHaveText("Não lançar");
    await expect(cancelButton).toBeFocused();
    await expect(page.getByTestId("tx-duplicate-confirm")).toHaveText("Lançar mesmo assim");
    await expect(page.getByTestId("tx-duplicate-dismiss-pair")).not.toBeChecked();

    await cancelButton.click();
    await expect(duplicateDialog).toHaveCount(0);
    // O formulário permanece aberto para correção e nada foi inserido.
    await expect(page.getByTestId("tx-submit")).toBeVisible();
    expect(
      (await listTransactions(api)).filter((tx) => tx.description === "DEBITO PRESTACAO HAB"),
    ).toHaveLength(1);

    // 2) Repetir e confirmar "Lançar mesmo assim" cria a segunda ocorrência.
    await page.getByTestId("tx-submit").click();
    await expect(page.getByTestId("tx-duplicate-dialog")).toBeVisible();
    await page.getByTestId("tx-duplicate-confirm").click();
    await expect(page.getByTestId("tx-duplicate-dialog")).toHaveCount(0);
    await expect(page.getByTestId("tx-submit")).toHaveCount(0);

    await expect
      .poll(async () => {
        const list = await listTransactions(api);
        return list.filter((tx) => tx.description === "DEBITO PRESTACAO HAB").length;
      })
      .toBe(2);
    await api.dispose();
  });

  test("PT: modal de categorias exibe coluna Conta, destaca suspeitos e atualiza totais imediatamente após excluir no drawer", async ({
    page,
    playwright,
    baseURL,
  }) => {
    test.setTimeout(180_000);
    const origin = baseURL!;
    const api = await playwright.request.newContext({ baseURL, storageState });
    await resetFinancial(api, origin);
    await setLocale(api, origin, "pt-BR");
    const month = monthKey();
    const { tx1, tx2 } = await seedDuplicateAcrossAccounts(api, origin, month);

    await authed(page, "/dashboard");
    await page.getByTestId("category-drilldown-button").click();
    const dialog = page.getByRole("dialog");
    await expect(dialog).toBeVisible();
    await expect(dialog).toContainText("Detalhamento de gastos por categoria");

    // Destaque âmbar + coluna Conta anonimizada para os dois suspeitos.
    const banner = page.getByTestId("drilldown-duplicates-banner");
    await expect(banner).toBeVisible();
    await expect(banner).toContainText("2 lançamento(s) com possível duplicidade neste período");
    await expect(dialog.locator("thead")).toContainText("Conta");
    await page.getByTestId("drilldown-filter-Outros").click();
    await expect(page.getByTestId("drilldown-top-total")).toContainText("2.366,52");
    await expect(page.getByTestId(`drilldown-account-${tx1.id}`)).toContainText("Conta 01");
    await expect(page.getByTestId(`drilldown-account-${tx2.id}`)).toContainText("Conta 02");
    await expect(page.getByTestId(`drilldown-duplicate-badge-${tx1.id}`)).toBeVisible();
    await expect(page.getByTestId(`drilldown-duplicate-badge-${tx2.id}`)).toBeVisible();
    await expect(page.getByTestId(`drilldown-row-${tx1.id}`)).toHaveAttribute(
      "data-duplicate-suspect",
      "true",
    );

    // Abre a janela dedicada pelo atalho do modal.
    await page.getByTestId("drilldown-duplicates-open").click();
    const drawer = page.getByTestId("duplicates-drawer");
    await expect(drawer).toBeVisible();
    await expect(page.getByRole("heading", { name: "Revisar duplicidades" })).toBeVisible();
    await expect(drawer).toContainText("Contas diferentes");
    const group = page.getByTestId("duplicates-group-0");
    await expect(group).toBeVisible();
    await expect(group).toContainText("DEBITO PRESTACAO HAB");
    await expect(group).toContainText("Conta 01");
    await expect(group).toContainText("Conta 02");
    await expect(group).toContainText("Recomendado manter");
    await expect(page.getByTestId("duplicates-summary-impact")).toContainText("1.183,26");
    await expect(page.getByTestId("duplicates-summary-impact")).toContainText("1 grupo(s)");
    // Ordenação: recomendado manter (Conta 01, mais antigo) primeiro.
    await expect(page.getByTestId("duplicates-keep-0-0")).toBeChecked();
    await expect(page.getByTestId("duplicates-keep-0-1")).not.toBeChecked();

    // Excluir duplicata; restam 1 grupo vazio e o total cai imediatamente.
    await page.getByTestId("duplicates-delete-group-0").click();
    await expect(page.getByTestId("duplicates-notice")).toContainText(
      "Duplicidade resolvida. Lançamentos e totais atualizados.",
    );
    await expect(page.getByTestId("duplicates-group-0")).toHaveCount(0);
    await expect(page.getByTestId("duplicates-empty")).toContainText(
      "Nenhuma duplicidade encontrada nos lançamentos analisados.",
    );
    await page.getByTestId("duplicates-close").click();
    await expect(drawer).toHaveCount(0);

    // Sem refresh manual: linhas, pílula, subtotais e banner refletem 21/1.183,26.
    await expect(dialog.locator('[data-testid^="drilldown-row-"]')).toHaveCount(1);
    await expect(page.getByTestId(`drilldown-row-${tx1.id}`)).toBeVisible();
    await expect(page.getByTestId(`drilldown-row-${tx2.id}`)).toHaveCount(0);
    await expect(page.getByTestId("drilldown-top-total")).toContainText("1.183,26");
    await expect(page.getByTestId("drilldown-category-total")).toContainText("1.183,26");
    await expect(page.getByTestId("drilldown-category-total")).not.toContainText("2.366,52");
    await expect(page.getByTestId("drilldown-filter-Outros")).toContainText("1.183,26");
    await expect(page.getByTestId("drilldown-filter-Outros")).not.toContainText("2.366,52");
    await expect(page.getByTestId("drilldown-duplicates-banner")).toHaveCount(0);
    await expect(page.getByTestId(`drilldown-account-${tx1.id}`)).toContainText("Conta 01");

    const remaining = (await listTransactions(api)).filter(
      (tx) => tx.description === "DEBITO PRESTACAO HAB",
    );
    expect(remaining.map((tx) => tx.id)).toEqual([tx1.id]);
    await api.dispose();
  });

  test("PT: banner, 'Manter ambas' persiste após reload, aba Ignoradas e Modo Discreto", async ({
    page,
    playwright,
    baseURL,
  }) => {
    test.setTimeout(180_000);
    const origin = baseURL!;
    const api = await playwright.request.newContext({ baseURL, storageState });
    await resetFinancial(api, origin);
    await setLocale(api, origin, "pt-BR");
    const month = monthKey();
    await seedDuplicateAcrossAccounts(api, origin, month);

    await authed(page, "/dashboard");
    const banner = page.getByTestId("duplicates-banner");
    await expect(banner).toBeVisible();
    await expect(banner).toContainText("1 possível(is) duplicidade(s) encontrada(s)");
    await page.getByTestId("duplicates-banner-open").click();
    const drawer = page.getByTestId("duplicates-drawer");
    await expect(drawer).toBeVisible();
    await expect(page.getByRole("heading", { name: "Revisar duplicidades" })).toBeVisible();
    await expect(page.getByTestId("duplicates-close")).toBeFocused();
    await expect(page.getByTestId("duplicates-group-0")).toBeVisible();

    // Modo Discreto: valores e impacto mascarados no DOM e atributos.
    await page.keyboard.press("Control+Shift+H");
    await expect(page.getByTestId("privacy-stealth-active")).toBeVisible();
    const maskedText = await drawer.innerText();
    expect(maskedText).not.toMatch(/R\$\s*[\d\u00a0]/);
    expect(maskedText).not.toContain("1.183,26");
    const drawerAttributes = await drawer.evaluate((root) =>
      [root, ...Array.from(root.querySelectorAll("*"))]
        .flatMap((node) => ["title", "aria-label"].map((attr) => node.getAttribute(attr)))
        .filter((value): value is string => Boolean(value)),
    );
    for (const value of drawerAttributes) {
      expect(value).not.toMatch(/R\$\s*[\d\u00a0]/);
      expect(value).not.toContain("1.183,26");
    }
    await page.keyboard.press("Control+Shift+H");
    await expect(page.getByTestId("privacy-stealth-active")).toHaveCount(0);
    await expect(drawer).toContainText("1.183,26");

    // "Manter ambas (não é duplicidade)" → grupo sai de Todas e vai para Ignoradas.
    await page.getByTestId("duplicates-dismiss-group-0").click();
    await expect(page.getByTestId("duplicates-notice")).toContainText(
      "Par marcado como não duplicidade.",
    );
    await expect(page.getByTestId("duplicates-group-0")).toHaveCount(0);
    await page.getByTestId("duplicates-filter-ignored").click();
    await expect(page.getByTestId("duplicates-group-0")).toBeVisible();
    await expect(page.getByTestId("duplicates-group-0")).toContainText("Ignoradas");
    await page.getByTestId("duplicates-close").click();
    await expect(drawer).toHaveCount(0);
    await expect(banner).toHaveCount(0);

    // Após reload o par continua ignorado: banner some e revisão fica vazia em "Todas".
    await page.reload();
    await page.waitForLoadState("networkidle");
    await expect(page.getByTestId("duplicates-banner")).toHaveCount(0);
    await authed(page, "/transacoes");
    await page.getByTestId("duplicates-scan-open").click();
    await expect(drawer).toBeVisible();
    await expect(page.getByTestId("duplicates-empty")).toContainText(
      "Nenhuma duplicidade encontrada nos lançamentos analisados.",
    );
    await page.getByTestId("duplicates-filter-ignored").click();
    await expect(page.getByTestId("duplicates-group-0")).toBeVisible();
    await expect(page.getByTestId("duplicates-undismiss-group-0")).toContainText(
      "Voltar para revisão",
    );

    // "Voltar para revisão" remove a dispensa e o grupo reaparece.
    await page.getByTestId("duplicates-undismiss-group-0").click();
    await expect(page.getByTestId("duplicates-notice")).toContainText(
      "Par devolvido para revisão.",
    );
    await page.getByTestId("duplicates-filter-all").click();
    await expect(page.getByTestId("duplicates-group-0")).toBeVisible();
    await page.getByTestId("duplicates-close").click();
    await expect(page.getByTestId("duplicates-banner")).toBeVisible();

    const audit = await playwright.request.newContext({ baseURL, storageState });
    const dismissals = await audit.post("/api/transactions/duplicates/scan", {
      headers: { Origin: origin },
      data: {},
    });
    expect(dismissals.status()).toBe(200);
    const scanBody = (await dismissals.json()) as {
      summary: { totalGroups: number };
    };
    expect(scanBody.summary.totalGroups).toBe(1);
    await audit.dispose();
    await api.dispose();
  });

  test("en-US + mobile 390px: coluna Account, banner/drawer traduzidos, foco inicial e tela cheia", async ({
    page,
    playwright,
    baseURL,
  }) => {
    test.setTimeout(180_000);
    const origin = baseURL!;
    const api = await playwright.request.newContext({ baseURL, storageState });
    await resetFinancial(api, origin);
    await setLocale(api, origin, "en-US");
    const month = monthKey();
    const { tx1, tx2 } = await seedDuplicateAcrossAccounts(api, origin, month);

    await page.setViewportSize({ width: 390, height: 844 });
    await authed(page, "/dashboard");
    await page.getByTestId("category-drilldown-button").click();
    const dialog = page.getByRole("dialog");
    await expect(dialog).toBeVisible();
    await expect(dialog.locator("thead")).toContainText("Account");
    await expect(page.getByTestId("drilldown-duplicates-banner")).toContainText(
      "2 transaction(s) with a possible duplicate in this period",
    );
    await expect(page.getByTestId(`drilldown-account-${tx1.id}`)).toContainText("Conta 01");
    await expect(page.getByTestId(`drilldown-account-${tx2.id}`)).toContainText("Conta 02");
    await page.keyboard.press("Escape");
    await expect(dialog).toHaveCount(0);

    await authed(page, "/transacoes");
    const banner = page.getByTestId("duplicates-banner");
    await expect(banner).toBeVisible();
    await expect(banner).toContainText("1 possible duplicate(s) found");
    await page.getByTestId("duplicates-banner-open").click();
    const drawer = page.getByTestId("duplicates-drawer");
    await expect(drawer).toBeVisible();
    await expect(page.getByRole("heading", { name: "Review duplicates" })).toBeVisible();
    await expect(page.getByTestId("duplicates-close")).toBeFocused();
    await expect(page.getByTestId("duplicates-summary-impact")).toContainText("1,183.26");
    await expect(page.getByTestId("duplicates-summary-impact")).toContainText("1 group(s)");
    const group = page.getByTestId("duplicates-group-0");
    await expect(group).toContainText("DEBITO PRESTACAO HAB");
    await expect(group).toContainText("Different accounts");
    await expect(group).toContainText("Account");
    await expect(group).toContainText("Conta 01");
    await expect(group).toContainText("Conta 02");

    // Mobile: drawer em tela cheia (largura total, encostado à esquerda).
    await expect
      .poll(async () => {
        const box = await drawer.boundingBox();
        return box ? Math.round(box.x) : 999;
      })
      .toBeLessThanOrEqual(1);
    const box = await drawer.boundingBox();
    expect(box).not.toBeNull();
    expect(box!.width).toBeGreaterThanOrEqual(380);

    await page.keyboard.press("Escape");
    await expect(drawer).toHaveCount(0);
    const bodyText = await page.locator("body").innerText();
    expect(bodyText).not.toMatch(
      /Itaú|Itau|Uniclass|Nubank|Bradesco|Santander|COMPE|ISPB|cleanFingerprint|transferGroupId/i,
    );
    await api.dispose();
  });
});
