import { expect, test, type APIRequestContext, type Page } from "@playwright/test";

const DEMO = { email: "demo@consultor.finance", password: "Demo@12345" };

type StorageState = Awaited<ReturnType<APIRequestContext["storageState"]>>;

let storageState: StorageState;

function cleanText(value: string) {
  return value.replace(/\u00a0/g, " ").replace(/\s+/g, " ").trim();
}

function currentMonth() {
  const now = new Date();
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}`;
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
  await api.patch("/api/account/locale", {
    headers: { Origin: baseURL! },
    data: { locale: "pt-BR" },
  });
  await api.dispose();
});

async function authed(page: Page, path: string) {
  await page.context().addCookies(storageState.cookies);
  await page.goto(path);
}

async function switchLocale(page: Page, testId: "app-language-switcher" | "auth-language-switcher" | "settings-language-switcher", locale: "pt-BR" | "en-US") {
  await page.getByTestId(testId).getByTestId(`locale-${locale}`).click();
  await expect(page.locator("html")).toHaveAttribute("lang", locale === "en-US" ? "en" : "pt-BR");
}

test.describe("idioma e cores semânticas", () => {
  test("alterna para English na tela de login sem sessão e persiste o cookie cf_locale", async ({ page }) => {
    await page.goto("/login");
    await expect(page.locator("html")).toHaveAttribute("lang", "pt-BR");
    await expect(page.getByRole("heading", { name: "Acessar sua conta" })).toBeVisible();
    await expect(page.getByTestId("auth-language-switcher")).toBeVisible();

    await switchLocale(page, "auth-language-switcher", "en-US");
    await expect(page.getByRole("heading", { name: "Sign in to your account" })).toBeVisible();
    await expect(page.getByLabel("Email")).toBeVisible();
    await expect(page.getByLabel("Password")).toBeVisible();
    await expect(page.getByRole("button", { name: "Sign in", exact: true })).toBeVisible();
    await expect(page.getByText("15-day session · password renewed every 15 days.")).toBeVisible();

    const cookies = await page.context().cookies();
    expect(cookies.find((cookie) => cookie.name === "cf_locale")?.value).toBe("en-US");

    await page.reload();
    await expect(page.locator("html")).toHaveAttribute("lang", "en");
    await expect(page.getByRole("heading", { name: "Sign in to your account" })).toBeVisible();

    await switchLocale(page, "auth-language-switcher", "pt-BR");
    await expect(page.getByRole("heading", { name: "Acessar sua conta" })).toBeVisible();
    await expect(page.getByLabel("E-mail")).toBeVisible();
  });

  test("fluxo autenticado: dashboard (4 abas), transações, evolução, configurações, manual, persistência e retorno ao pt-BR", async ({
    page,
    playwright,
    baseURL,
  }) => {
    test.setTimeout(180_000);
    const origin = baseURL!;
    const month = currentMonth();
    const api = await playwright.request.newContext({ baseURL, storageState });
    const createdIds: string[] = [];

    // Garante idioma pt-BR na conta antes do fluxo.
    const setPt = await api.patch("/api/account/locale", {
      headers: { Origin: origin },
      data: { locale: "pt-BR" },
    });
    expect(setPt.status()).toBe(200);

    const categoriesResponse = await api.get("/api/categories");
    expect(categoriesResponse.status()).toBe(200);
    const categoriesBody = (await categoriesResponse.json()) as {
      categories: Array<{ id: string; slug: string; name: string; color: string }>;
    };
    const bySlug = (slug: string) => categoriesBody.categories.find((category) => category.slug === slug);
    const salary = bySlug("salario")!;
    const food = bySlug("alimentacao")!;
    const other = bySlug("compras-outros")!;
    expect(salary && food && other).toBeTruthy();

    const today = new Date().toISOString().slice(0, 10);
    const runId = Date.now();
    const payloads = [
      {
        key: "income",
        type: "INCOME",
        description: `E2E Income ${runId}`,
        amount: 2501.66,
        categoryId: salary.id,
      },
      {
        key: "expense",
        type: "EXPENSE",
        description: `E2E Expense ${runId}`,
        amount: 1390.06,
        categoryId: food.id,
      },
      {
        key: "transfer",
        type: "TRANSFER",
        description: `E2E Transfer ${runId}`,
        amount: 4667.32,
        categoryId: other.id,
      },
      {
        key: "refund",
        type: "REFUND",
        description: `E2E Refund ${runId}`,
        amount: 120,
        categoryId: other.id,
      },
    ] as const;
    const ids: Record<string, string> = {};
    for (const payload of payloads) {
      const response = await api.post("/api/transactions", {
        headers: { Origin: origin },
        data: {
          type: payload.type,
          description: payload.description,
          amount: payload.amount,
          occurredAt: today,
          categoryId: payload.categoryId,
          paymentMethod: "PIX",
        },
      });
      expect(response.status(), `create ${payload.key}`).toBe(201);
      const body = (await response.json()) as { transaction: { id: string } };
      ids[payload.key] = body.transaction.id;
      createdIds.push(body.transaction.id);
    }

    try {
      // 1) Dashboard em pt-BR: 4 abas, legenda e cores semânticas + Category.color.
      await page.context().addCookies(storageState.cookies);
      await page.goto(`/dashboard?view=card&month=${month}`);
      await expect(page.locator("html")).toHaveAttribute("lang", "pt-BR");
      await expect(page.getByTestId("app-language-switcher")).toBeVisible();
      await expect(page.getByTestId("tab-current")).toContainText("Conta corrente");
      await expect(page.getByTestId("tab-card")).toContainText("Cartão de crédito");
      await expect(page.getByTestId("tab-work")).toContainText("Despesas de trabalho");
      await expect(page.getByTestId("tab-payslip")).toContainText("Holerite");

      // 2) Troca para English no cabeçalho preservando filtros ativos (?view=card&month=).
      await switchLocale(page, "app-language-switcher", "en-US");
      await expect(page).toHaveURL(new RegExp(`view=card`));
      await expect(page).toHaveURL(new RegExp(`month=${month}`));
      await expect(page.getByTestId("tab-current")).toContainText("Checking account");
      await expect(page.getByTestId("tab-card")).toContainText("Credit card");
      await expect(page.getByTestId("tab-work")).toContainText("Work expenses");
      await expect(page.getByTestId("tab-payslip")).toContainText("Payslip");
      await expect(page.getByRole("heading", { name: "Hello, Alex" })).toBeVisible();

      // Persistência após reload (cookie cf_locale + User.locale).
      const cookies = await page.context().cookies();
      expect(cookies.find((cookie) => cookie.name === "cf_locale")?.value).toBe("en-US");
      await page.reload();
      await expect(page.locator("html")).toHaveAttribute("lang", "en");
      await expect(page).toHaveURL(new RegExp(`view=card`));
      await expect(page).toHaveURL(new RegExp(`month=${month}`));
      await expect(page.getByTestId("tab-current")).toContainText("Checking account");

      const localeCheck = await api.patch("/api/account/locale", {
        headers: { Origin: origin },
        data: { locale: "en-US" },
      });
      expect(localeCheck.status()).toBe(200);

      // 3) Aba Conta corrente em inglês: tons +, −, ⇄ e formatos BRL en-US.
      await page.goto(`/dashboard?view=current&month=${month}`);
      await expect(page.locator("html")).toHaveAttribute("lang", "en");
      const legend = page.getByTestId("dashboard-money-legend");
      await expect(legend).toContainText("Income / Positive");
      await expect(legend).toContainText("Expense / Debit / Negative");
      await expect(legend).toContainText("Neutral transfer");

      const incomeRow = page.getByTestId(`ledger-row-${ids.income}`);
      await expect(incomeRow).toBeVisible();
      const incomeAmount = incomeRow.locator('[data-amount-tone="in"].tabular-nums');
      await expect(incomeAmount).toHaveClass(/money-in/);
      await expect(incomeAmount).toHaveClass(/tabular-nums/);
      expect(cleanText(await incomeAmount.innerText())).toBe("+ R$ 2,501.66");

      const expenseRow = page.getByTestId(`ledger-row-${ids.expense}`);
      await expect(expenseRow).toBeVisible();
      const expenseAmount = expenseRow.locator('[data-amount-tone="out"].tabular-nums');
      await expect(expenseAmount).toHaveClass(/money-out/);
      expect(cleanText(await expenseAmount.innerText())).toBe("− R$ 1,390.06");

      const transferRow = page.getByTestId(`ledger-row-${ids.transfer}`);
      await expect(transferRow).toBeVisible();
      const transferAmount = transferRow.locator('[data-amount-tone="transfer"].tabular-nums');
      await expect(transferAmount).toHaveClass(/money-transfer/);
      expect(cleanText(await transferAmount.innerText())).toBe("⇄ R$ 4,667.32");

      const refundRow = page.getByTestId(`ledger-row-${ids.refund}`);
      await expect(refundRow).toBeVisible();
      const refundAmount = refundRow.locator('[data-amount-tone="in"].tabular-nums');
      await expect(refundAmount).toHaveClass(/money-in/);
      expect(cleanText(await refundAmount.innerText())).toBe("+ R$ 120.00");

      // Categoria padrão traduzida por slug e Category.color preservada no badge.
      const categoryBadge = page.getByTestId(`bank-category-${ids.expense}`);
      await expect(categoryBadge).toContainText("Groceries & Food");
      const badgeColor = await categoryBadge
        .locator("span")
        .first()
        .evaluate((element) => (element as HTMLElement).style.backgroundColor);
      expect(badgeColor).toBe("rgb(34, 197, 94)");

      // 4) Aba Despesas de trabalho: título traduzido e zero/neutro em mês sem dados.
      await page.getByTestId("tab-work").click();
      await expect(page).toHaveURL(new RegExp(`view=work`));
      await expect(page.getByTestId("work-expenses-panel")).toContainText("Work expenses");
      await expect(page.getByTestId("work-money-legend")).toContainText("Income / Positive");

      await page.goto(`/dashboard?view=work&month=2025-01`);
      await expect(page.locator("html")).toHaveAttribute("lang", "en");
      await expect(page.getByTestId("work-total").locator('[data-amount-tone="neutral"]')).toBeVisible();
      await expect(page.getByTestId("work-total")).toContainText("R$ 0.00");

      // 5) Aba Holerite em inglês.
      await page.goto(`/dashboard?view=payslip&month=${month}`);
      await expect(page.locator("html")).toHaveAttribute("lang", "en");
      await expect(page.getByTestId("tab-payslip")).toContainText("Payslip");
      await expect(page.getByTestId("payslip-panel").or(page.getByTestId("payslip-empty"))).toBeVisible();

      // 6) Aba Cartão de crédito em inglês.
      await page.goto(`/dashboard?view=card&month=${month}`);
      await expect(page.locator("html")).toHaveAttribute("lang", "en");
      await expect(page.getByTestId("tab-card")).toContainText("Credit card");
      await expect(page.getByText("Credit card", { exact: true }).first()).toBeVisible();

      // 7) Lançamentos em inglês: tons, sinais, categoria traduzida e cor preservada.
      await page.goto("/transacoes");
      await expect(page.locator("html")).toHaveAttribute("lang", "en");
      await expect(page.getByRole("heading", { name: "Transactions and categories" })).toBeVisible();
      await expect(page.getByTestId("tab-lancamentos")).toContainText("Transactions");
      await expect(page.getByTestId("tab-categorias")).toContainText("Categories");
      await expect(page.getByTestId("transactions-money-legend")).toContainText("Income / Positive");
      await expect(page.getByTestId("transactions-money-legend")).toContainText("Neutral transfer");

      const txTransferRow = page.locator("tr", { has: page.getByTestId(`select-tx-${ids.transfer}`) });
      const txTransferAmount = txTransferRow.locator('[data-amount-tone="transfer"]');
      await expect(txTransferAmount).toHaveClass(/money-transfer/);
      expect(cleanText(await txTransferAmount.innerText())).toBe("⇄ R$ 4,667.32");
      const txIncomeRow = page.locator("tr", { has: page.getByTestId(`select-tx-${ids.income}`) });
      expect(cleanText(await txIncomeRow.locator('[data-amount-tone="in"]').innerText())).toBe("+ R$ 2,501.66");
      const txCategory = page.getByTestId(`tx-category-${ids.expense}`);
      await expect(txCategory).toContainText("Groceries & Food");
      const txBadgeColor = await txCategory
        .locator("span")
        .first()
        .evaluate((element) => (element as HTMLElement).style.backgroundColor);
      expect(txBadgeColor).toBe("rgb(34, 197, 94)");
      const txOtherCategory = page.getByTestId(`tx-category-${ids.refund}`);
      await expect(txOtherCategory).toContainText("Shopping & Misc");
      const txOtherColor = await txOtherCategory
        .locator("span")
        .first()
        .evaluate((element) => (element as HTMLElement).style.backgroundColor);
      expect(txOtherColor).toBe("rgb(168, 85, 247)");

      // 8) Evolução mensal em inglês (SWR reconsulta no locale ativo).
      await page.goto("/evolucao");
      await expect(page.locator("html")).toHaveAttribute("lang", "en");
      await expect(page.getByRole("heading", { name: "Monthly evolution" }).first()).toBeVisible();
      await expect(page.getByTestId("evolution-money-legend")).toContainText("Income / Positive");
      await expect(page.getByText("Income × expenses")).toBeVisible();
      await expect(page.getByText(/^(Healthy|Attention|Critical)$/).first()).toBeVisible();

      // 9) Configurações em inglês: seletor e palavras de confirmação DELETE/RESET.
      await page.goto("/configuracoes");
      await expect(page.locator("html")).toHaveAttribute("lang", "en");
      await expect(page.getByRole("heading", { name: "Account security" })).toBeVisible();
      await expect(page.getByTestId("settings-language-card")).toBeVisible();
      await expect(page.getByTestId("settings-language-switcher").getByTestId("locale-en-US")).toHaveAttribute(
        "aria-pressed",
        "true",
      );
      await expect(page.locator("#delete-confirmation")).toHaveAttribute("placeholder", "DELETE");
      await expect(page.locator("#reset-confirmation")).toHaveAttribute("placeholder", "RESET");

      // 10) Manual em inglês renderiza docs/USER_MANUAL.en.md.
      await page.goto("/manual");
      await expect(page.locator("html")).toHaveAttribute("lang", "en");
      await expect(page.getByRole("heading", { name: "User manual" }).first()).toBeVisible();
      await expect(page.getByRole("heading", { name: /20\. Language and semantic colors/ })).toBeVisible();
      await expect(
        page.getByRole("heading", { name: /20\.2 Meaning of value colors/ }),
      ).toBeVisible();

      // 11) Retorno para pt-BR em Configurações: textos, placeholders e formatos restaurados.
      await page.goto("/configuracoes");
      await switchLocale(page, "settings-language-switcher", "pt-BR");
      await expect(page.getByRole("heading", { name: "Segurança da conta" })).toBeVisible();
      await expect(page.locator("#delete-confirmation")).toHaveAttribute("placeholder", "EXCLUIR");
      await expect(page.locator("#reset-confirmation")).toHaveAttribute("placeholder", "ZERAR");
      await page.reload();
      await expect(page.locator("html")).toHaveAttribute("lang", "pt-BR");
      await expect(page.getByRole("heading", { name: "Segurança da conta" })).toBeVisible();

      await page.goto(`/dashboard?view=current&month=${month}`);
      await expect(page.locator("html")).toHaveAttribute("lang", "pt-BR");
      await expect(page.getByTestId("tab-current")).toContainText("Conta corrente");
      await expect(page.getByTestId("dashboard-money-legend")).toContainText("Entrada / Positivo");
      const ptIncome = page
        .getByTestId(`ledger-row-${ids.income}`)
        .locator('[data-amount-tone="in"].tabular-nums');
      expect(cleanText(await ptIncome.innerText())).toBe("+ R$ 2.501,66");
      await expect(page.getByTestId(`bank-category-${ids.expense}`)).toContainText("Alimentação");
    } finally {
      await api.patch("/api/account/locale", {
        headers: { Origin: origin },
        data: { locale: "pt-BR" },
      });
      for (const id of createdIds) {
        await api.delete(`/api/transactions/${id}`, { headers: { Origin: origin } });
      }
      await api.dispose();
    }
  });
});
