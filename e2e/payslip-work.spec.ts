import { readFile } from "node:fs/promises";
import path from "node:path";
import { expect, test, type APIRequestContext, type Page } from "@playwright/test";
import { PAYSLIP_PAYLOADS } from "./fixtures/payslip-payloads";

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

function cleanText(value: string) {
  return value.replace(/\u00a0/g, " ").replace(/\s+/g, " ").trim();
}

async function authed(page: Page, target: string) {
  await page.context().addCookies(storageState.cookies);
  await page.goto(target);
}

test.describe("holerite, dicionário trabalhista e reembolsos", () => {
  test("importa holerite sintético pelo wizard com receitas, descontos, leis e visão de holerite", async ({
    page,
    playwright,
    baseURL,
  }) => {
    test.setTimeout(240_000);
    const origin = baseURL!;
    const api = await playwright.request.newContext({ baseURL, storageState });
    await resetFinancial(api, origin);
    await api.dispose();

    await authed(page, "/importar");
    await page.getByLabel("Tipo de documento").selectOption("PAYSLIP");
    await expect(page.getByText(/Vencimentos e descontos com base legal/)).toBeVisible();
    await page
      .locator("#file-input")
      .setInputFiles(path.join(process.cwd(), "e2e", "fixtures", "holerite-sintetico.pdf"));

    const preview = page.getByTestId("payslip-preview");
    await expect(preview).toBeVisible({ timeout: 60_000 });
    await expect(page.getByTestId("payslip-status-badge")).toContainText("Definitivo");
    await expect(preview).toContainText("Quadro detalhado do holerite");
    // Segregação na pré-visualização: descontos efetivos x adiantamento (transferência neutra).
    await expect(page.getByTestId("payslip-preview-deductions-effective")).toContainText(
      "Descontos efetivos",
    );
    await expect(page.getByTestId("payslip-preview-deductions-effective")).toContainText(
      /1\.639,60/,
    );
    await expect(page.getByTestId("payslip-preview-advance")).toContainText(/2\.100,00/);
    await expect(page.getByTestId("payslip-preview-advance")).toContainText("Transferência neutra");
    await expect(page.getByTestId("payslip-preview-closure")).toContainText("confere");
    await expect(preview).toContainText("0010");
    await expect(preview).toContainText("Salário Base");
    await expect(preview).toContainText("1806");
    await expect(preview).toContainText("Adic Insalubridade Médio");
    await expect(preview).toContainText("2821");
    await expect(preview).toContainText("Compensação");
    await expect(preview).toContainText("FGTS do mês (1330)");
    await expect(preview).toContainText(/403,20/);
    // A tabela de vencimentos exibe a base legal sem testid por rubrica.
    await expect(preview).toContainText("Art. 457 da CLT");
    await expect(preview).toContainText("NR-15");
    await expect(page.getByTestId("payslip-law-2821")).toContainText("Art. 462 da CLT");
    await expect(page.getByTestId("payslip-law-5500")).toContainText("Lei nº 7.713/1988");
    await expect(page.getByTestId("payslip-law-5560")).toContainText("Lei nº 8.212/1991");
    await expect(page.getByTestId("payslip-law-5610")).toContainText("Lei nº 6.321/1976");
    // Contrato completo nunca aparece: apenas o hash estável.
    await expect(preview).toContainText("c618d095f1b64ecdb");
    await expect(preview).toContainText("c628d0af2a150b746");
    await expect(preview).not.toContainText("900000000001");
    await expect(preview).not.toContainText("900000000002");

    await page
      .getByRole("button", { name: /Enviar 9 lançamento\(s\) sanitizado\(s\)/ })
      .click();
    await expect(page.getByText("Importação concluída")).toBeVisible({ timeout: 30_000 });
    const resultText = await page.locator("body").innerText();
    expect(resultText).toContain("9 lançamento(s) importado(s)");
    expect(resultText).toContain("2 consignado(s) criado(s)");
    expect(resultText).not.toContain("900000000001");
    expect(resultText).not.toContain("900000000002");

    await page.goto("/dashboard?view=payslip");
    await expect(page.getByTestId("payslip-panel")).toBeVisible();
    await expect(page.getByTestId("payslip-panel-status")).toContainText("Definitivo");
    await expect(page.getByTestId("payslip-gross")).toContainText(/5\.040,00/);
    // Descontos efetivos (EXPENSE) separados do adiantamento quinzenal (TRANSFER).
    await expect(page.getByTestId("payslip-deductions")).toContainText("Descontos efetivos");
    await expect(page.getByTestId("payslip-deductions")).toContainText(/1\.639,60/);
    await expect(page.getByTestId("payslip-advance")).toContainText("Adiantamento quinzenal");
    await expect(page.getByTestId("payslip-advance")).toContainText(/2\.100,00/);
    await expect(page.getByTestId("payslip-advance")).toContainText("Transferência neutra");
    await expect(page.getByTestId("payslip-closure")).toContainText("confere");
    await expect(page.getByTestId("payslip-net")).toContainText(/1\.300,40/);
    await expect(page.getByTestId("payslip-fgts")).toContainText(/403,20/);
    await expect(page.getByTestId("payslip-tax-load")).toContainText("%");
    await expect(page.getByTestId("payslip-consignado")).toContainText("%");
    await expect(page.getByTestId("payslip-consignado")).toContainText(/margem legal de 35%/);

    await expect(page.getByTestId("payslip-row-0010")).toContainText("Salário Base");
    await expect(page.getByTestId("payslip-row-1806")).toContainText("Insalubridade");
    await expect(page.getByTestId("payslip-row-1806")).toContainText("NR-15");
    await expect(page.getByTestId("payslip-row-5500")).toContainText("Lei nº 7.713/1988");
    await expect(page.getByTestId("payslip-row-5560")).toContainText("Lei nº 8.212/1991");
    await expect(page.getByTestId("payslip-row-2821")).toContainText("Compensação");
    await expect(page.getByTestId("payslip-row-0240")).toContainText("Lei nº 10.820/2003");
    await expect(page.getByTestId("payslip-row-5616")).toContainText("Lei nº 6.321/1976");

    const indicators = page.getByTestId("payslip-indicators");
    await expect(indicators).toContainText("c618d095f1b64ecdb");
    await expect(indicators).toContainText("c628d0af2a150b746");
    await expect(indicators).not.toContainText("900000000001");
    await expect(indicators).not.toContainText("900000000002");
    await expect(indicators).toContainText("nunca zera o saldo total de quitação");
  });

  test("substitui provisório por definitivo, preserva consignado e reconcilia TEDs salariais", async ({
    page,
    playwright,
    baseURL,
  }) => {
    test.setTimeout(240_000);
    const origin = baseURL!;
    const api = await playwright.request.newContext({ baseURL, storageState });
    await resetFinancial(api, origin);

    // Extrato sintético com TEDs salariais (adiantamento, líquido e 1ª parcela do 13º).
    const bank = await api.post("/api/import", {
      headers: { Origin: origin },
      data: {
        source: "PDF",
        documentType: "BANK_STATEMENT",
        metadata: {
          bank: { closingBalance: 12000, overdraftLimit: 5000, overdraftUsed: 0 },
        },
        rows: [
          {
            date: "2030-07-15",
            description: "TED RECEBIDA [PESSOA REMOVIDA]",
            amount: 2100,
            type: "INCOME",
            categorySlug: "salario",
            isReimbursable: false,
            paymentMethod: "TED_DOC",
            reconciliationKind: null,
            source: "PDF",
          },
          {
            date: "2030-07-30",
            description: "TED RECEBIDA [PESSOA REMOVIDA]",
            amount: 1300.4,
            type: "INCOME",
            categorySlug: "salario",
            isReimbursable: false,
            paymentMethod: "TED_DOC",
            reconciliationKind: null,
            source: "PDF",
          },
          {
            date: "2030-11-13",
            description: "TED RECEBIDA [PESSOA REMOVIDA]",
            amount: 3150,
            type: "INCOME",
            categorySlug: "salario",
            isReimbursable: false,
            paymentMethod: "TED_DOC",
            reconciliationKind: null,
            source: "PDF",
          },
          {
            date: "2030-07-20",
            description: "PIX RECEBIDO EMPRESA",
            amount: 480,
            type: "INCOME",
            categorySlug: "reembolsos",
            isReimbursable: false,
            paymentMethod: "PIX",
            reconciliationKind: null,
            source: "PDF",
          },
        ],
      },
    });
    expect(bank.status()).toBe(200);

    async function transactions() {
      const response = await api.get("/api/transactions?limit=1000");
      expect(response.status()).toBe(200);
      return ((await response.json()) as { transactions: Array<Record<string, any>> }).transactions;
    }
    const byAmount = (list: Array<Record<string, any>>, amount: number, description: string) =>
      list.find(
        (tx) => Math.abs(Number(tx.amount) - amount) < 0.005 && tx.description === description,
      )!;

    const jul = await api.post("/api/import", {
      headers: { Origin: origin },
      data: PAYSLIP_PAYLOADS.jul2030,
    });
    expect(jul.status()).toBe(200);
    const julBody = (await jul.json()) as {
      sync?: { payslipBankReconciled?: number; payslipId?: string };
      message?: string;
    };
    expect(julBody.sync?.payslipBankReconciled).toBe(2);
    let txs = await transactions();
    expect(byAmount(txs, 2100, "TED RECEBIDA [PESSOA REMOVIDA]").type).toBe("TRANSFER");
    expect(byAmount(txs, 1300.4, "TED RECEBIDA [PESSOA REMOVIDA]").type).toBe("TRANSFER");
    // O 13º pertence à competência seguinte e ainda não foi conciliado.
    expect(byAmount(txs, 3150, "TED RECEBIDA [PESSOA REMOVIDA]").type).toBe("INCOME");
    expect(byAmount(txs, 480, "PIX RECEBIDO EMPRESA").type).toBe("INCOME");
    const payslipTx = txs.filter((tx) => tx.payslipId === julBody.sync?.payslipId);
    expect(payslipTx).toHaveLength(9);
    expect(payslipTx.every((tx) => tx.paymentMethod === "PAYROLL")).toBe(true);
    expect(payslipTx.every((tx) => tx.occurredAt.slice(0, 10) === "2030-07-30")).toBe(true);

    // Mês seguinte: transição de contratos 999 → 777 e conciliação do 13º (3.150,00).
    const nov = await api.post("/api/import", {
      headers: { Origin: origin },
      data: PAYSLIP_PAYLOADS.nov2030,
    });
    expect(nov.status()).toBe(200);
    const novBody = (await nov.json()) as {
      sync?: { payslipBankReconciled?: number };
      payslip?: { loansCreated: number; loansUpdated: number; loansClosed: number };
    };
    expect(novBody.sync?.payslipBankReconciled).toBe(1);
    expect(novBody.payslip?.loansCreated).toBe(1);
    expect(novBody.payslip?.loansClosed).toBe(2);
    txs = await transactions();
    expect(byAmount(txs, 3150, "TED RECEBIDA [PESSOA REMOVIDA]").type).toBe("TRANSFER");

    // Dezembro provisório: atualiza o contrato ativo sem zerar o saldo (Valor devedor 1,00).
    const provisional = await api.post("/api/import", {
      headers: { Origin: origin },
      data: PAYSLIP_PAYLOADS.dez2030Provisional,
    });
    expect(provisional.status()).toBe(200);
    const provisionalBody = (await provisional.json()) as {
      payslip?: {
        id: string;
        replacedProvisional: boolean;
        loansUpdated: number;
        loansCreated: number;
        loansClosed: number;
      };
    };
    expect(provisionalBody.payslip?.loansUpdated).toBe(1);
    expect(provisionalBody.payslip?.loansCreated).toBe(0);
    expect(provisionalBody.payslip?.loansClosed).toBe(0);
    expect(provisionalBody.payslip?.replacedProvisional).toBe(false);

    await authed(page, "/dashboard?view=payslip");
    await expect(page.getByTestId("payslip-panel")).toBeVisible();
    await expect(page.getByTestId("payslip-panel-status")).toContainText("Provisório");
    await expect(page.getByTestId("payslip-net")).toContainText(/3\.734,10/);

    // Definitivo da mesma competência/tipo substitui o provisório sem duplicar lançamentos.
    const definitive = await api.post("/api/import", {
      headers: { Origin: origin },
      data: PAYSLIP_PAYLOADS.dez2030Definitive,
    });
    expect(definitive.status()).toBe(200);
    const definitiveBody = (await definitive.json()) as {
      payslip?: { id: string; replacedProvisional: boolean };
      message?: string;
    };
    expect(definitiveBody.payslip?.replacedProvisional).toBe(true);
    expect(definitiveBody.payslip?.id).toBe(provisionalBody.payslip?.id);
    expect(definitiveBody.message).toContain("provisório substituído pelo definitivo");

    await page.reload();
    await expect(page.getByTestId("payslip-panel-status")).toContainText("Definitivo");
    await expect(page.getByTestId("payslip-net")).toContainText(/1\.571,70/);
    await expect(page.getByTestId("payslip-deductions")).toContainText(/1\.368,30/);
    await expect(page.getByTestId("payslip-advance")).toContainText(/2\.100,00/);

    txs = await transactions();
    const defTx = txs.filter((tx) => tx.payslipId === definitiveBody.payslip?.id);
    expect(defTx).toHaveLength(9);
    expect(defTx.filter((tx) => tx.type === "INCOME")).toHaveLength(2);
    expect(defTx.filter((tx) => tx.type === "TRANSFER")).toHaveLength(1);
    expect(defTx.filter((tx) => tx.type === "EXPENSE")).toHaveLength(6);

    // Provisório posterior não sobrescreve o definitivo.
    const ignored = await api.post("/api/import", {
      headers: { Origin: origin },
      data: PAYSLIP_PAYLOADS.dez2030Provisional,
    });
    expect(ignored.status()).toBe(200);
    const ignoredBody = (await ignored.json()) as {
      message?: string;
      sync?: { payslipKeptDefinitive?: boolean };
    };
    expect(ignoredBody.sync?.payslipKeptDefinitive).toBe(true);
    expect(ignoredBody.message).toContain("provisório ignorado");
    txs = await transactions();
    expect(txs.filter((tx) => tx.payslipId === definitiveBody.payslip?.id)).toHaveLength(9);

    await page.reload();
    await expect(page.getByTestId("payslip-panel-status")).toContainText("Definitivo");
    await expect(page.getByTestId("payslip-net")).toContainText(/1\.571,70/);

    // Contrato ativo 777 preservado com o saldo sintético informado no rodapé,
    // e contratos antigos 999 encerrados/refinanciados.
    await page.goto("/dashboard");
    const bodyText = cleanText(await page.locator("body").innerText());
    expect(bodyText).toContain("Empréstimo consignado (Banco 777)");
    expect(bodyText).toContain("4.089,00");
    expect(bodyText).not.toContain("Empréstimo consignado (Banco 999)");
    await api.dispose();
  });

  test("drill-down de categorias e aba Despesas de trabalho com prestação de contas", async ({
    page,
    playwright,
    baseURL,
  }) => {
    test.setTimeout(120_000);
    const origin = baseURL!;
    const api = await playwright.request.newContext({ baseURL, storageState });
    await resetFinancial(api, origin);

    const now = new Date();
    const currentMonth = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}`;
    const bank = await api.post("/api/import", {
      headers: { Origin: origin },
      data: {
        source: "OFX",
        documentType: "BANK_STATEMENT",
        metadata: { bank: { closingBalance: -1500, overdraftLimit: 14220, overdraftUsed: 1500 } },
        rows: [
          {
            date: `${currentMonth}-05`,
            description: "PIX ENVIADO UBER CENTRO",
            amount: 120,
            type: "EXPENSE",
            categorySlug: "deslocamento-uber",
            isReimbursable: true,
            paymentMethod: "PIX",
            reconciliationKind: null,
            source: "OFX",
          },
          {
            date: `${currentMonth}-06`,
            description: "SUPERMERCADO CARREFOUR",
            amount: 300,
            type: "EXPENSE",
            categorySlug: "alimentacao",
            isReimbursable: false,
            paymentMethod: "DEBIT_CARD",
            reconciliationKind: null,
            source: "OFX",
          },
          {
            date: `${currentMonth}-07`,
            description: "PIX RECEBIDO EMPRESA",
            amount: 500,
            type: "INCOME",
            categorySlug: "reembolsos",
            isReimbursable: false,
            paymentMethod: "PIX",
            reconciliationKind: null,
            source: "OFX",
          },
          {
            date: `${currentMonth}-08`,
            description: "UBER TRIP AEROPORTO",
            amount: 80,
            type: "EXPENSE",
            categorySlug: "deslocamento-uber",
            isReimbursable: true,
            paymentMethod: "PIX",
            reconciliationKind: null,
            source: "OFX",
          },
          {
            date: `${currentMonth}-09`,
            description: "HOTEL CORPORATIVO",
            amount: 200,
            type: "EXPENSE",
            categorySlug: "viagens-hospedagem",
            isReimbursable: true,
            paymentMethod: "BOLETO",
            reconciliationKind: null,
            source: "OFX",
          },
        ],
      },
    });
    expect(bank.status()).toBe(200);

    await authed(page, "/dashboard");
    await expect(page.getByTestId("metric-period-expenses")).toContainText(/700,00/);
    await expect(page.getByTestId("metric-period-expenses")).toContainText(/400,00/);
    await expect(page.getByTestId("category-drilldown-button")).toBeVisible();

    // Drill-down a partir do gráfico "Gastos por categoria".
    await page.getByTestId("category-drilldown-button").click();
    const dialog = page.getByRole("dialog");
    await expect(dialog).toBeVisible();
    const text = async (locator: ReturnType<Page["locator"]>) => cleanText(await locator.innerText());
    // Total do gráfico (700) = Pessoal (300) + Profissional (400).
    expect(await text(page.getByTestId("drilldown-chart-total"))).toBe("− R$ 700,00");
    expect(await text(page.getByTestId("drilldown-top-total"))).toBe("− R$ 700,00");
    expect(await text(page.getByTestId("drilldown-top-personal"))).toBe("− R$ 300,00");
    expect(await text(page.getByTestId("drilldown-top-professional"))).toBe("− R$ 400,00");

    // Alimentação: 1 despesa Pessoal de R$ 300,00 com forma de pagamento Débito.
    await page.getByTestId("drilldown-filter-Alimentação").click();
    expect(await text(page.getByTestId("drilldown-top-total"))).toBe("− R$ 300,00");
    expect(await text(page.getByTestId("drilldown-top-personal"))).toBe("− R$ 300,00");
    expect(await text(page.getByTestId("drilldown-top-professional"))).toBe("R$ 0,00");
    await expect(dialog).toContainText("SUPERMERCADO CARREFOUR");
    await expect(dialog).toContainText("Débito");
    await expect(dialog).toContainText("Pessoal");

    // Alternância instantânea + memorização de regra para o estabelecimento.
    await page.getByTestId("drilldown-memorize-rule").check();
    await page.locator('[data-testid^="scope-toggle-"]').first().click();
    await expect(page.getByTestId("drilldown-top-professional")).toContainText("300,00");
    expect(await text(page.getByTestId("drilldown-top-personal"))).toBe("R$ 0,00");
    expect(await text(page.getByTestId("drilldown-category-total"))).toBe("− R$ 300,00");
    expect(await text(page.getByTestId("drilldown-personal-total"))).toBe("R$ 0,00");
    expect(await text(page.getByTestId("drilldown-professional-total"))).toBe("− R$ 300,00");
    await expect(dialog).toContainText("Profissional");

    const rulesResponse = await api.get("/api/merchant-rules");
    const rules = ((await rulesResponse.json()) as {
      rules: Array<{ merchantKey: string; isReimbursable: boolean }>;
    }).rules;
    const supermarketRule = rules.find((rule) => rule.merchantKey === "supermercado carrefour");
    expect(supermarketRule?.isReimbursable).toBe(true);

    // Volta para Pessoal (mantém o total da categoria).
    await page.locator('[data-testid^="scope-toggle-"]').first().click();
    await expect
      .poll(async () => text(page.getByTestId("drilldown-personal-total")))
      .toBe("− R$ 300,00");
    await expect
      .poll(async () => text(page.getByTestId("drilldown-professional-total")))
      .toBe("R$ 0,00");

    // Deslocamento Uber: Pessoal (0) + Profissional (200) = Total (200), forma Pix.
    await page.getByTestId("drilldown-filter-Deslocamento Uber").click();
    await expect
      .poll(async () => text(page.getByTestId("drilldown-top-total")))
      .toBe("− R$ 200,00");
    await expect
      .poll(async () => text(page.getByTestId("drilldown-top-personal")))
      .toBe("R$ 0,00");
    await expect
      .poll(async () => text(page.getByTestId("drilldown-top-professional")))
      .toBe("− R$ 200,00");
    expect(await text(page.getByTestId("drilldown-category-total"))).toBe("− R$ 200,00");
    await expect(dialog).toContainText("PIX ENVIADO UBER CENTRO");
    await expect(dialog).toContainText("UBER TRIP AEROPORTO");
    await expect(dialog).toContainText("Pix");
    await dialog.getByRole("button", { name: "Fechar" }).click();
    await expect(dialog).toBeHidden();

    // Aba "Despesas de trabalho" ao lado de Conta corrente e Cartão de crédito.
    await expect(page.getByTestId("tab-current")).toHaveText(/Conta corrente/);
    await expect(page.getByTestId("tab-card")).toHaveText(/Cartão de crédito/);
    await page.getByTestId("tab-work").click();
    await expect(page).toHaveURL(/view=work/);
    const work = page.getByTestId("work-expenses-panel");
    await expect(work).toBeVisible();
    await expect(
      work.getByRole("heading", { name: "Despesas de trabalho", exact: true }),
    ).toBeVisible();
    await expect(page.getByTestId("work-total")).toContainText(/400,00/);
    await expect(page.getByTestId("work-pending")).toContainText(/400,00/);
    await expect(page.getByTestId("work-received")).toContainText(/0,00/);
    await expect(page.getByTestId("work-share")).toContainText("57,1%");
    await expect(work).toContainText("Despesas de trabalho por categoria");
    await expect(work).toContainText("Despesas de trabalho por forma de pagamento");
    await expect(work).toContainText("Pix");
    await expect(work).toContainText("Boleto");
    await expect(work).toContainText("HOTEL CORPORATIVO");
    await expect(work).toContainText("UBER TRIP AEROPORTO");
    await expect(work).toContainText("PIX ENVIADO UBER CENTRO");

    // Confirmar recebimento da primeira despesa pendente (HOTEL CORPORATIVO R$ 200,00).
    await page.locator('[data-testid^="confirm-receipt-"]').first().click();
    await expect(page.getByText(/Recebimento de R\$\s*200,00 confirmado/)).toBeVisible();
    await expect(page.getByTestId("work-pending")).toContainText(/200,00/);
    await expect(page.getByTestId("work-received")).toContainText(/200,00/);
    await expect(page.getByTestId("work-received")).toContainText(/Cofre blindado:\s*R\$\s*200,00/);

    // Vincular reembolso recebido a partir do crédito do empregador no extrato.
    await page.getByTestId("work-link-button").click();
    const linkDialog = page.getByRole("dialog");
    await expect(linkDialog).toBeVisible();
    await expect(linkDialog).toContainText("PIX RECEBIDO EMPRESA");
    await expect(linkDialog).toContainText("disponível");
    await linkDialog.locator('[data-testid^="link-expense-"] input[type="checkbox"]').first().check();
    await page.getByTestId("work-link-confirm").click();
    await expect(page.getByText(/vinculado ao crédito de R\$\s*500,00/)).toBeVisible();
    await expect(linkDialog).toBeHidden();
    // 200 (confirmado) + 80 (vinculado) = 280; resta 120 pendente.
    await expect(page.getByTestId("work-received")).toContainText(/280,00/);
    await expect(page.getByTestId("work-pending")).toContainText(/120,00/);

    // Exportação de relatório de reembolso (CSV/PDF) anonimizado.
    await page.getByTestId("work-export-button").click();
    const exportDialog = page.getByRole("dialog");
    await expect(exportDialog).toBeVisible();
    await expect(exportDialog).toContainText("Documento anonimizado");
    await expect(page.getByTestId("work-download-pdf")).toBeVisible();
    const [download] = await Promise.all([
      page.waitForEvent("download"),
      page.getByTestId("work-download-csv").click(),
    ]);
    expect(download.suggestedFilename()).toMatch(/^relatorio-reembolso-.*\.csv$/);
    const filePath = await download.path();
    const csv = await readFile(filePath, "utf8");
    expect(csv).toContain("Relatorio de Reembolso - Despesas de Trabalho (anonimizado)");
    expect(csv).toContain('"HOTEL CORPORATIVO"');
    expect(csv).toContain('"UBER TRIP AEROPORTO"');
    expect(csv).toContain("Profissional");
    expect(csv).toContain("Recebido");
    expect(csv).toContain("Pendente");
    expect(csv).toContain("Total;400,00");
    expect(csv).not.toContain("demo@consultor.finance");
    expect(csv).not.toContain("SUPERMERCADO CARREFOUR");
    await exportDialog.getByRole("button", { name: "Fechar" }).click();

    await api.dispose();
  });

  // Restaura uma linha de base com transações e dívida para os testes
  // seguintes (reset financeiro) que verificam os contadores do reset.
  test.afterAll(async ({ playwright, baseURL }) => {
    const origin = baseURL!;
    const api = await playwright.request.newContext({ baseURL, storageState });
    try {
      await resetFinancial(api, origin);
      const today = new Intl.DateTimeFormat("en-CA", { timeZone: "America/Sao_Paulo" }).format(new Date());
      const response = await api.post("/api/import", {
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
          contracts: [
            {
              mode: "CREATE",
              name: "Financiamento veicular (baseline E2E)",
              kind: "VEHICLE",
              outstandingBalance: 18000,
              payoffBalance: 18000,
              onTimeBalance: 21000,
              installmentAmount: 500,
              monthlyRate: 0.015,
              totalInstallments: 48,
              paidInstallments: 12,
              amortizationSystem: "PRICE",
              cetMonthly: 0.015,
              cetAnnual: 0.195,
            },
          ],
          rows: [
            {
              date: today,
              description: "Parcela financiamento veicular",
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
      expect(response.status()).toBe(200);
    } finally {
      await api.dispose();
    }
  });
});
