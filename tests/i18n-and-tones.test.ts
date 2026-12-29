import * as React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import {
  categoryDisplayName,
  detectLocaleFromAcceptLanguage,
  formatCompactCurrencyForLocale,
  formatCurrencyForLocale,
  localeToHtmlLang,
  normalizeCompactCurrency,
  normalizeLocale,
  paymentMethodDisplayName,
  apiErrorMessage,
} from "@/lib/i18n";
import { MESSAGES } from "@/lib/i18n/messages";
import { getLaborLawForRubric, laborLawShortBasis } from "@/lib/finance/labor-law";
import {
  FINANCE_CHART_COLORS,
  resolveAmountTone,
} from "@/lib/finance/amount-tone";
import { AmountValue } from "@/components/ui/amount-value";
import { deleteAccountSchema, localeSchema, resetFinancialSchema } from "@/lib/validators";

describe("i18n — dicionários e configuração", () => {
  it("mantém paridade estrita de chaves entre pt-BR e en-US", () => {
    const ptKeys = Object.keys(MESSAGES["pt-BR"]);
    const enKeys = Object.keys(MESSAGES["en-US"]);
    expect(new Set(ptKeys)).toEqual(new Set(enKeys));
    expect(ptKeys.length).toBe(enKeys.length);
  });

  it("não possui valores vazios nos dicionários", () => {
    for (const locale of ["pt-BR", "en-US"] as const) {
      for (const [key, value] of Object.entries(MESSAGES[locale])) {
        expect(typeof value, `${locale}:${key}`).toBe("string");
        expect(value.trim().length, `${locale}:${key}`).toBeGreaterThan(0);
      }
    }
  });

  it("normaliza locales e variantes para pt-BR/en-US", () => {
    expect(normalizeLocale("en")).toBe("en-US");
    expect(normalizeLocale("en_us")).toBe("en-US");
    expect(normalizeLocale("en-US")).toBe("en-US");
    expect(normalizeLocale("pt")).toBe("pt-BR");
    expect(normalizeLocale("pt_br")).toBe("pt-BR");
    expect(normalizeLocale("pt-BR")).toBe("pt-BR");
    expect(normalizeLocale("es-ES")).toBe("pt-BR");
    expect(normalizeLocale(null)).toBe("pt-BR");
    expect(normalizeLocale("")).toBe("pt-BR");
  });

  it("detecta idioma pelo cabeçalho Accept-Language respeitando q-values", () => {
    expect(detectLocaleFromAcceptLanguage("en-US,en;q=0.9,pt;q=0.8")).toBe("en-US");
    expect(detectLocaleFromAcceptLanguage("pt-BR,pt;q=0.9,en;q=0.8")).toBe("pt-BR");
    expect(detectLocaleFromAcceptLanguage("es-ES,pt;q=0.9,en;q=0.8")).toBe("pt-BR");
    expect(detectLocaleFromAcceptLanguage("fr-FR,en;q=0.7")).toBe("en-US");
    expect(detectLocaleFromAcceptLanguage("es-MX,de;q=0.5")).toBe("pt-BR");
    expect(detectLocaleFromAcceptLanguage(null)).toBe("pt-BR");
    expect(detectLocaleFromAcceptLanguage("")).toBe("pt-BR");
  });

  it("mapeia <html lang> para pt-BR/en", () => {
    expect(localeToHtmlLang("pt-BR")).toBe("pt-BR");
    expect(localeToHtmlLang("en-US")).toBe("en");
  });
});

describe("i18n - moeda compacta determinística entre versões de ICU", () => {
  it("remove zeros decimais redundantes e normaliza espaços da saída compacta", () => {
    // Saídas típicas do ICU do Node 20 (SSR) antes da normalização.
    expect(normalizeCompactCurrency("R$\u00a01,0")).toBe("R$ 1");
    expect(normalizeCompactCurrency("R$\u00a01,0\u00a0mil")).toBe("R$ 1 mil");
    expect(normalizeCompactCurrency("R$\u00a012,3\u00a0mil")).toBe("R$ 12,3 mil");
    expect(normalizeCompactCurrency("R$1.0K")).toBe("R$ 1K");
    expect(normalizeCompactCurrency("R$1.5M")).toBe("R$ 1.5M");
    expect(normalizeCompactCurrency("-R$ 1,0 mi")).toBe("-R$ 1 mi");
  });

  it("formata moeda compacta com saída estável em pt-BR e en-US", () => {
    expect(formatCompactCurrencyForLocale(1, "pt-BR")).toBe("R$ 1");
    expect(formatCompactCurrencyForLocale(1000, "pt-BR")).toBe("R$ 1 mil");
    expect(formatCompactCurrencyForLocale(1500, "pt-BR")).toBe("R$ 1,5 mil");
    expect(formatCompactCurrencyForLocale(12345.67, "pt-BR")).toBe("R$ 12,3 mil");
    expect(formatCompactCurrencyForLocale(1000000, "pt-BR")).toBe("R$ 1 mi");
    expect(formatCompactCurrencyForLocale(1, "en-US")).toBe("R$ 1");
    expect(formatCompactCurrencyForLocale(1000, "en-US")).toBe("R$ 1K");
    expect(formatCompactCurrencyForLocale(1500, "en-US")).toBe("R$ 1.5K");
    expect(formatCompactCurrencyForLocale(12345.67, "en-US")).toBe("R$ 12.3K");
    expect(formatCompactCurrencyForLocale(1000000, "en-US")).toBe("R$ 1M");
  });
});

describe("i18n — categorias, métodos de pagamento e erros", () => {
  it("traduz as 13 categorias padrão por slug e preserva customizadas", () => {
    expect(
      categoryDisplayName(
        { slug: "salario", name: "Salário e Proventos", isDefault: true },
        "en-US",
      ),
    ).toBe("Salary & Earnings");
    expect(
      categoryDisplayName(
        { slug: "reembolsos", name: "Reembolsos Corporativos", isDefault: true },
        "en-US",
      ),
    ).toBe("Corporate Reimbursements");
    expect(
      categoryDisplayName({ slug: "outras-receitas", name: "Outras Receitas", isDefault: true }, "en-US"),
    ).toBe("Other Income");
    expect(
      categoryDisplayName(
        { slug: "manutencao-carro", name: "Manutenção carro", isDefault: true },
        "en-US",
      ),
    ).toBe("Car Maintenance");
    expect(
      categoryDisplayName({ slug: "combustivel", name: "Combustível", isDefault: true }, "en-US"),
    ).toBe("Fuel");
    expect(
      categoryDisplayName(
        { slug: "deslocamento-uber", name: "Deslocamento Uber", isDefault: true },
        "en-US",
      ),
    ).toBe("Uber / Rideshare");
    expect(categoryDisplayName({ slug: "refeicao", name: "Refeição", isDefault: true }, "en-US")).toBe(
      "Meals",
    );
    expect(
      categoryDisplayName({ slug: "alimentacao", name: "Alimentação", isDefault: true }, "en-US"),
    ).toBe("Groceries & Food");
    expect(
      categoryDisplayName(
        { slug: "viagens-hospedagem", name: "Viagens e Hospedagem", isDefault: true },
        "en-US",
      ),
    ).toBe("Travel & Lodging");
    expect(
      categoryDisplayName(
        { slug: "saude-farmacia", name: "Saúde e Farmácia", isDefault: true },
        "en-US",
      ),
    ).toBe("Health & Pharmacy");
    expect(
      categoryDisplayName(
        { slug: "seguros-taxas-assinaturas", name: "Seguros, Taxas e Assinaturas", isDefault: true },
        "en-US",
      ),
    ).toBe("Insurance, Fees & Subscriptions");
    expect(
      categoryDisplayName(
        { slug: "compras-outros", name: "Compras e Outros", isDefault: true },
        "en-US",
      ),
    ).toBe("Shopping & Misc");
    expect(categoryDisplayName({ slug: "outros", name: "Outros", isDefault: true }, "en-US")).toBe(
      "Other",
    );
    // pt-BR retorna o nome persistido
    expect(
      categoryDisplayName({ slug: "salario", name: "Salário e Proventos", isDefault: true }, "pt-BR"),
    ).toBe("Salário e Proventos");
    // customizada nunca é sobrescrita
    expect(
      categoryDisplayName(
        { slug: "salario", name: "Meu Salário Especial", isDefault: false },
        "en-US",
      ),
    ).toBe("Meu Salário Especial");
    expect(
      categoryDisplayName({ slug: "minha-categoria", name: "Minha Categoria", isDefault: false }, "en-US"),
    ).toBe("Minha Categoria");
  });

  it("traduz métodos de pagamento e descrições", () => {
    expect(paymentMethodDisplayName("PIX", "en-US")).toBe("Pix");
    expect(paymentMethodDisplayName("CREDIT_CARD", "pt-BR")).toBe("Crédito");
    expect(paymentMethodDisplayName("DEBIT_CARD", "pt-BR")).toBe("Débito");
    expect(paymentMethodDisplayName("CREDIT_CARD", "en-US")).toBe("Credit Card");
    expect(paymentMethodDisplayName("DEBIT_CARD", "en-US")).toBe("Debit Card");
    expect(paymentMethodDisplayName("BOLETO", "en-US")).toBe("Bank Slip (Boleto)");
    expect(paymentMethodDisplayName("TED_DOC", "en-US")).toBe("Wire Transfer (TED/DOC)");
    expect(paymentMethodDisplayName("CREDIT_CARD", "en-US", { description: true })).toBe(
      "Credit Card (Credit)",
    );
    expect(paymentMethodDisplayName("credit", "pt-BR", { description: true })).toBe(
      "Cartão de crédito (Crédito)",
    );
  });

  it("mapeia códigos de erro de API para o idioma ativo", () => {
    expect(apiErrorMessage("ACCOUNT_LOCKED", "en-US")).toContain("Account temporarily locked");
    expect(apiErrorMessage("ACCOUNT_LOCKED", "pt-BR")).toContain("Conta temporariamente bloqueada");
    expect(apiErrorMessage("PASSWORD_EXPIRED", "en-US")).toContain("expired");
    expect(apiErrorMessage("DUPLICATE_CATEGORY", "pt-BR")).toContain("Já existe uma categoria");
    expect(apiErrorMessage("DEFAULT_CATEGORY", "en-US")).toContain("Default system categories");
    expect(apiErrorMessage("CSRF_BLOCKED", "en-US")).toContain("origin");
    expect(apiErrorMessage("CSRF_BLOCKED", "pt-BR")).toContain("Origem");
    expect(apiErrorMessage("UNKNOWN_CODE", "en-US", "fallback message")).toBe("fallback message");
    expect(apiErrorMessage("UNKNOWN_CODE", "en-US")).toBe("The operation could not be completed.");
  });

  it("formata BRL preservando a moeda e adaptando separadores ao locale", () => {
    const pt = formatCurrencyForLocale(2501.66, "pt-BR").replace(/\u00a0/g, " ");
    const en = formatCurrencyForLocale(2501.66, "en-US").replace(/\u00a0/g, " ");
    expect(pt).toBe("R$ 2.501,66");
    expect(en).toBe("R$ 2,501.66");
    expect(en).toContain("R$");
  });
});

describe("labor-law bilíngue", () => {
  it("explica rubricas em inglês mantendo referências legais brasileiras", () => {
    const inssEn = getLaborLawForRubric({ code: "5580", description: "" }, "en-US");
    expect(inssEn?.key).toBe("INSS");
    expect(inssEn?.title).toContain("INSS");
    expect(inssEn?.title).toContain("Social Security");
    expect(inssEn?.legalBasis).toContain("Art. 195, II");
    expect(inssEn?.legalBasis).toContain("8.212/1991");
    expect(inssEn?.explanation).toContain("Mandatory");

    const advanceEn = getLaborLawForRubric({ code: "2821", description: "" }, "en-US");
    expect(advanceEn?.title).toBe("Biweekly Salary Advance");
    expect(advanceEn?.legalBasis).toContain("Art. 462 of CLT");

    const advancePt = getLaborLawForRubric({ code: "2821", description: "" });
    expect(advancePt?.title).toBe("Adiantamento Quinzenal");
    expect(advancePt?.legalBasis).toContain("Art. 462 da CLT");

    const inssPt = getLaborLawForRubric({ code: "5580", description: "" }, "pt-BR");
    expect(inssPt?.legalBasis).toContain("Lei nº 8.212/1991");
    expect(laborLawShortBasis("9999", "genérica", "en-US")).toBe("No specific legal classification");
    expect(laborLawShortBasis("9999", "genérica", "pt-BR")).toBe(
      "Sem enquadramento legal específico",
    );
  });
});

describe("resolveAmountTone — matriz semântica", () => {
  it("define as cores dos gráficos em fonte única", () => {
    expect(FINANCE_CHART_COLORS).toEqual({
      income: "#059669",
      expense: "#dc2626",
      transfer: "#2563eb",
      neutral: "#64748b",
    });
  });

  it("aplica a ordem exata de precedência", () => {
    expect(resolveAmountTone({ value: 100, mode: "informative" })).toBe("neutral");
    expect(resolveAmountTone({ value: 100, payslipItemKind: "INFO" })).toBe("neutral");
    expect(resolveAmountTone({ value: 0, payslipItemKind: "INFO", transactionType: "TRANSFER" })).toBe(
      "neutral",
    );
    expect(resolveAmountTone({ value: 500, transactionType: "TRANSFER" })).toBe("transfer");
    expect(resolveAmountTone({ value: 0, transactionType: "TRANSFER" })).toBe("transfer");
    expect(resolveAmountTone({ value: 500, payslipItemKind: "TRANSFER" })).toBe("transfer");
    expect(resolveAmountTone({ value: 100, transactionType: "INCOME", mode: "debt" })).toBe("out");
    expect(resolveAmountTone({ value: 0, transactionType: "INCOME" })).toBe("neutral");
    expect(resolveAmountTone({ value: 0.004, transactionType: "EXPENSE" })).toBe("neutral");
    expect(resolveAmountTone({ value: 100, mode: "debt" })).toBe("out");
    expect(resolveAmountTone({ value: 0, mode: "debt" })).toBe("neutral");
    expect(resolveAmountTone({ value: -50, mode: "debt" })).toBe("neutral");
    expect(resolveAmountTone({ value: 100, transactionType: "INCOME" })).toBe("in");
    expect(resolveAmountTone({ value: 100, transactionType: "REFUND" })).toBe("in");
    expect(resolveAmountTone({ value: 100, payslipItemKind: "EARNING" })).toBe("in");
    expect(resolveAmountTone({ value: 100, transactionType: "EXPENSE" })).toBe("out");
    expect(resolveAmountTone({ value: 100, payslipItemKind: "DEDUCTION" })).toBe("out");
    expect(resolveAmountTone({ value: 100 })).toBe("in");
    expect(resolveAmountTone({ value: -100 })).toBe("out");
    expect(resolveAmountTone({ value: 0 })).toBe("neutral");
    expect(resolveAmountTone({ value: -0.001 })).toBe("neutral");
  });
});

describe("<AmountValue /> — pt-BR e en-US", () => {
  it("renderiza entrada em pt-BR com BRL, sinal +, classes e aria-label traduzido", () => {
    const html = renderToStaticMarkup(
      React.createElement(AmountValue, {
        value: 2501.66,
        transactionType: "INCOME",
      }),
    );
    expect(html).toContain('data-amount-tone="in"');
    expect(html).toContain("money-in");
    expect(html).toContain("tabular-nums");
    expect(html).toContain("font-semibold");
    expect(html).toContain("whitespace-nowrap");
    expect(html).toContain(">+</span>");
    expect(html).toContain("R$");
    expect(html).toContain("2.501,66");
    expect(html).toContain('aria-label="Entrada de R$ 2.501,66"');
  });

  it("renderiza saída em en-US preservando BRL e separadores americanos", () => {
    const html = renderToStaticMarkup(
      React.createElement(AmountValue, {
        value: 1390.06,
        transactionType: "EXPENSE",
        locale: "en-US",
      }),
    );
    expect(html).toContain('data-amount-tone="out"');
    expect(html).toContain("money-out");
    expect(html).toContain(">−</span>");
    expect(html).toContain("R$");
    expect(html).toContain("1,390.06");
    expect(html).toContain('aria-label="Expense of R$ 1,390.06"');
  });

  it("renderiza transferência em azul com prefixo ⇄ e ícone acessível", () => {
    const html = renderToStaticMarkup(
      React.createElement(AmountValue, {
        value: 4667.32,
        transactionType: "TRANSFER",
        locale: "en-US",
      }),
    );
    expect(html).toContain('data-amount-tone="transfer"');
    expect(html).toContain("money-transfer");
    expect(html).toContain("⇄");
    expect(html).toContain('aria-label="Neutral transfer of R$ 4,667.32"');
  });

  it("renderiza INFO e zero em neutro sem sinal", () => {
    const infoHtml = renderToStaticMarkup(
      React.createElement(AmountValue, {
        value: 500.33,
        payslipItemKind: "INFO",
      }),
    );
    expect(infoHtml).toContain('data-amount-tone="neutral"');
    expect(infoHtml).toContain("money-neutral");
    expect(infoHtml).not.toContain(">+</span>");
    expect(infoHtml).not.toContain(">−</span>");
    expect(infoHtml).not.toContain("⇄");

    const zeroHtml = renderToStaticMarkup(
      React.createElement(AmountValue, {
        value: 0,
        transactionType: "EXPENSE",
        locale: "en-US",
      }),
    );
    expect(zeroHtml).toContain('data-amount-tone="neutral"');
    expect(zeroHtml).toContain('aria-label="Neutral amount of R$ 0.00"');
  });

  it("renderiza dívida positiva em vermelho com sinal −", () => {
    const html = renderToStaticMarkup(
      React.createElement(AmountValue, {
        value: 1200,
        mode: "debt",
        locale: "en-US",
      }),
    );
    expect(html).toContain('data-amount-tone="out"');
    expect(html).toContain("−");
    expect(html).toContain('aria-label="Expense of R$ 1,200.00"');
  });
});

describe("schemas de locale e confirmações bilíngues", () => {
  it("valida PATCH /api/account/locale com Zod.strict", () => {
    expect(localeSchema.safeParse({ locale: "pt-BR" }).success).toBe(true);
    expect(localeSchema.safeParse({ locale: "en-US" }).success).toBe(true);
    expect(localeSchema.safeParse({ locale: "es-ES" }).success).toBe(false);
    expect(localeSchema.safeParse({ locale: "en-US", extra: true }).success).toBe(false);
    expect(localeSchema.safeParse({}).success).toBe(false);
  });

  it("aceita EXCLUIR/DELETE e ZERAR/RESET nas APIs destrutivas", () => {
    expect(deleteAccountSchema.safeParse({ password: "x", confirmation: "EXCLUIR" }).success).toBe(true);
    expect(deleteAccountSchema.safeParse({ password: "x", confirmation: "DELETE" }).success).toBe(true);
    expect(deleteAccountSchema.safeParse({ password: "x", confirmation: "REMOVER" }).success).toBe(false);
    expect(
      deleteAccountSchema.safeParse({ password: "x", confirmation: "DELETE", extra: 1 }).success,
    ).toBe(false);

    expect(resetFinancialSchema.safeParse({ password: "x", confirmation: "ZERAR" }).success).toBe(true);
    expect(resetFinancialSchema.safeParse({ password: "x", confirmation: "RESET" }).success).toBe(true);
    expect(resetFinancialSchema.safeParse({ password: "x", confirmation: "APAGAR" }).success).toBe(false);
    expect(
      resetFinancialSchema.safeParse({
        password: "x",
        confirmation: "RESET",
        includeMerchantRules: true,
      }).success,
    ).toBe(true);
  });
});
