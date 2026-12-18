import { describe, expect, it } from "vitest";
import {
  categorize,
  inferScopeWithReason,
} from "@/lib/categorizer";
import {
  effectiveTransactionScope,
  needsPocketReversal,
  predictScopeUpdate,
  resolveScopeFields,
} from "@/lib/finance/scope";
import { buildWorkExpensesSummary, reimbursementCreditCandidates } from "@/lib/finance/work-expenses";
import { MESSAGES } from "@/lib/i18n/messages";
import {
  bulkScopeSchema,
  importBatchSchema,
  importMetadataSchema,
  importRowSchema,
  transactionCreateSchema,
  transactionUpdateSchema,
} from "@/lib/validators";
import type { MerchantRule } from "@/lib/categorizer";
import type { Transaction } from "@/lib/types";

const tx = (overrides: Partial<Transaction>): Transaction => ({
  id: "tx-1",
  type: "EXPENSE",
  description: "DESPESA",
  merchant: "MERCHANT",
  amount: 100,
  occurredAt: "2026-12-10T12:00:00.000Z",
  categoryId: null,
  category: null,
  isReimbursable: false,
  reimbursementStatus: "NONE",
  installmentCurrent: null,
  installmentTotal: null,
  source: "MANUAL",
  paymentMethod: "PIX",
  statementId: null,
  payslipId: null,
  city: null,
  notes: null,
  createdAt: "2026-12-10T12:00:00.000Z",
  ...overrides,
});

const rule = (merchantKey: string, isReimbursable: boolean): MerchantRule => ({
  merchantKey,
  categorySlug: isReimbursable ? "deslocamento-uber" : "alimentacao",
  isReimbursable,
  hits: 3,
});

describe("inferScopeWithReason — regra unificada Pessoal x Profissional", () => {
  it("respeita MerchantRule com override explícito false vencendo a heurística", () => {
    const result = inferScopeWithReason({
      type: "EXPENSE",
      description: "UBER TRIP SAO PAULO",
      merchant: "UBER TRIP",
      categorySlug: "deslocamento-uber",
      merchantRules: [
        { merchantKey: "uber trip", categorySlug: "alimentacao", isReimbursable: false, hits: 2 },
      ],
    });
    expect(result).toEqual({
      scope: "PERSONAL",
      isReimbursable: false,
      reason: "merchant_rule",
    });
  });

  it("aplica MerchantRule true como Profissional", () => {
    const result = inferScopeWithReason({
      type: "EXPENSE",
      description: "PADARIA CENTRAL",
      merchant: "PADARIA CENTRAL",
      categorySlug: "alimentacao",
      merchantRules: [rule("padaria central", true)],
    });
    expect(result).toEqual({
      scope: "PROFESSIONAL",
      isReimbursable: true,
      reason: "merchant_rule",
    });
  });

  it("marca Uber/99/táxi como Profissional (rideshare_policy) mesmo dentro da RMSP", () => {
    for (const description of ["UBER TRIP SAO PAULO", "99APP CORRIDA", "TAXI CENTRO"]) {
      const result = inferScopeWithReason({ type: "EXPENSE", description });
      expect(result.scope, description).toBe("PROFESSIONAL");
      expect(result.isReimbursable, description).toBe(true);
      expect(result.reason, description).toBe("rideshare_policy");
    }
  });

  it("marca viagem/serviços fora da RMSP como travel_outside_rmsp e mantém refeição na RMSP pessoal", () => {
    const hotel = inferScopeWithReason({
      type: "EXPENSE",
      description: "HOTEL CAMPINAS",
      categorySlug: "viagens-hospedagem",
    });
    expect(hotel).toEqual({
      scope: "PROFESSIONAL",
      isReimbursable: true,
      reason: "travel_outside_rmsp",
    });
    const mealOutside = inferScopeWithReason({
      type: "EXPENSE",
      description: "RESTAURANTE BELO HORIZONTE",
      categorySlug: "refeicao",
    });
    expect(mealOutside.scope).toBe("PROFESSIONAL");
    expect(mealOutside.reason).toBe("travel_outside_rmsp");

    const mealInside = inferScopeWithReason({
      type: "EXPENSE",
      description: "RESTAURANTE SAO PAULO",
      categorySlug: "refeicao",
    });
    expect(mealInside).toEqual({
      scope: "PERSONAL",
      isReimbursable: false,
      reason: "category_default",
    });
  });

  it("classifica INCOME de reembolso corporativo como Profissional sem ser despesa pendente", () => {
    const byCategory = inferScopeWithReason({
      type: "INCOME",
      description: "PIX RECEBIDO EMPRESA",
      categorySlug: "reembolsos",
      paymentMethod: "PIX",
    });
    expect(byCategory).toEqual({
      scope: "PROFESSIONAL",
      isReimbursable: false,
      reason: "category_default",
    });
    const byPattern = inferScopeWithReason({
      type: "INCOME",
      description: "REEMBOLSO CORPORATIVO VIAGEM",
      paymentMethod: "TED_DOC",
    });
    expect(byPattern.scope).toBe("PROFESSIONAL");
    expect(byPattern.isReimbursable).toBe(false);

    const payroll = inferScopeWithReason({
      type: "INCOME",
      description: "SALARIO EMPRESA",
      categorySlug: "salario",
      paymentMethod: "PAYROLL",
    });
    expect(payroll.scope).toBe("PERSONAL");
    expect(payroll.isReimbursable).toBe(false);

    // Crédito empresarial compatível (não PAYROLL) sem categoria explícita.
    const corporateCredit = inferScopeWithReason({
      type: "INCOME",
      description: "PIX RECEBIDO EMPRESA",
      paymentMethod: "PIX",
    });
    expect(corporateCredit.scope).toBe("PROFESSIONAL");
    expect(corporateCredit.isReimbursable).toBe(false);
    // Salário/renda própria não vira Profissional só por citar empresa.
    const salaryLike = inferScopeWithReason({
      type: "INCOME",
      description: "SALARIO EMPRESA PAGAMENTO",
      paymentMethod: "PIX",
    });
    expect(salaryLike.scope).toBe("PERSONAL");
  });

  it("trava TRANSFER como neutro (PERSONAL, não reembolsável)", () => {
    const result = inferScopeWithReason({
      type: "TRANSFER",
      description: "UBER TRIP CAMPINAS",
      categorySlug: "deslocamento-uber",
      merchantRules: [rule("uber trip", true)],
    });
    expect(result.scope).toBe("PERSONAL");
    expect(result.isReimbursable).toBe(false);
  });

  it("REFUND herda o escopo sem virar despesa pendente de reembolso", () => {
    const result = inferScopeWithReason({
      type: "REFUND",
      description: "ESTORNO HOTEL CAMPINAS",
      categorySlug: "viagens-hospedagem",
    });
    expect(result.scope).toBe("PROFESSIONAL");
    expect(result.isReimbursable).toBe(false);
  });
});

describe("categorize — integração do escopo unificado", () => {
  it("expõe scope/scopeReason e respeita override false de MerchantRule", () => {
    const uber = categorize({ description: "UBER TRIP SAO PAULO", amount: 30 });
    expect(uber.scope).toBe("PROFESSIONAL");
    expect(uber.scopeReason).toBe("rideshare_policy");
    expect(uber.isReimbursable).toBe(true);

    const overridden = categorize({
      description: "UBER TRIP SAO PAULO",
      amount: 30,
      merchant: "Uber",
      merchantRules: [
        { merchantKey: "uber", categorySlug: "deslocamento-uber", isReimbursable: false, hits: 1 },
      ],
    });
    expect(overridden.scope).toBe("PERSONAL");
    expect(overridden.scopeReason).toBe("merchant_rule");
    expect(overridden.isReimbursable).toBe(false);
  });

  it("INCOME categoria reembolsos vira PROFESSIONAL com isReimbursable false", () => {
    const result = categorize({
      description: "PIX RECEBIDO EMPRESA",
      amount: 500,
      type: "INCOME",
    });
    expect(result.categorySlug).toBe("reembolsos");
    expect(result.scope).toBe("PROFESSIONAL");
    expect(result.isReimbursable).toBe(false);
    expect(result.scopeReason).toBe("category_default");
  });
});

describe("helpers de escopo, cofre e resumo de trabalho", () => {
  it("resolveScopeFields aplica regras determinísticas por tipo", () => {
    expect(resolveScopeFields({ type: "EXPENSE", scope: "PERSONAL" })).toEqual({
      scope: "PERSONAL",
      isReimbursable: false,
      reimbursementStatus: "NONE",
    });
    expect(resolveScopeFields({ type: "EXPENSE", scope: "PROFESSIONAL" })).toEqual({
      scope: "PROFESSIONAL",
      isReimbursable: true,
      reimbursementStatus: "PENDING",
    });
    expect(
      resolveScopeFields({
        type: "EXPENSE",
        scope: "PROFESSIONAL",
        existingStatus: "RECEIVED",
        existingType: "EXPENSE",
      }),
    ).toEqual({ scope: "PROFESSIONAL", isReimbursable: true, reimbursementStatus: "RECEIVED" });
    expect(resolveScopeFields({ type: "INCOME", scope: "PROFESSIONAL" })).toEqual({
      scope: "PROFESSIONAL",
      isReimbursable: false,
      reimbursementStatus: "NONE",
    });
    expect(resolveScopeFields({ type: "TRANSFER", scope: "PROFESSIONAL" })).toEqual({
      scope: "PERSONAL",
      isReimbursable: false,
      reimbursementStatus: "NONE",
    });
  });

  it("detecta necessidade de estorno do cofre somente para EXPENSE PROFISSIONAL RECEIVED", () => {
    const received = tx({
      type: "EXPENSE",
      scope: "PROFESSIONAL",
      isReimbursable: true,
      reimbursementStatus: "RECEIVED",
    });
    expect(needsPocketReversal(received, { scope: "PERSONAL" })).toBe(true);
    expect(needsPocketReversal(received, { scope: "PROFESSIONAL" })).toBe(false);
    expect(
      needsPocketReversal(
        tx({
          type: "EXPENSE",
          scope: "PROFESSIONAL",
          isReimbursable: true,
          reimbursementStatus: "PENDING",
        }),
        { scope: "PERSONAL" },
      ),
    ).toBe(false);
    expect(
      needsPocketReversal(tx({ type: "INCOME", scope: "PROFESSIONAL" }), { scope: "PERSONAL" }),
    ).toBe(false);
  });

  it("efetiva escopo legado e faz previsão otimista coerente", () => {
    expect(
      effectiveTransactionScope({ type: "EXPENSE", isReimbursable: true }),
    ).toBe("PROFESSIONAL");
    expect(
      effectiveTransactionScope({
        type: "INCOME",
        isReimbursable: false,
        categorySlug: "reembolsos",
        paymentMethod: "PIX",
      }),
    ).toBe("PROFESSIONAL");
    expect(
      effectiveTransactionScope({ type: "INCOME", categorySlug: "reembolsos", paymentMethod: "PAYROLL" }),
    ).toBe("PERSONAL");
    expect(effectiveTransactionScope({ type: "TRANSFER", scope: "PROFESSIONAL" })).toBe(
      "PERSONAL",
    );

    const personal = tx({ type: "EXPENSE", scope: "PERSONAL", isReimbursable: false });
    expect(predictScopeUpdate(personal, "PROFESSIONAL")).toEqual({
      scope: "PROFESSIONAL",
      isReimbursable: true,
      reimbursementStatus: "PENDING",
    });
    const income = tx({ type: "INCOME", scope: "PERSONAL" });
    expect(predictScopeUpdate(income, "PROFESSIONAL")).toEqual({
      scope: "PROFESSIONAL",
      isReimbursable: false,
      reimbursementStatus: "NONE",
    });
  });

  it("work expenses ignora INCOME profissional e prioriza crédito profissional como candidato", () => {
    const professionalExpense = tx({
      id: "prof-expense",
      type: "EXPENSE",
      scope: "PROFESSIONAL",
      isReimbursable: true,
      reimbursementStatus: "PENDING",
      amount: 80,
    });
    const professionalIncome = tx({
      id: "prof-income",
      type: "INCOME",
      description: "PIX RECEBIDO EMPRESA",
      scope: "PROFESSIONAL",
      isReimbursable: false,
      reimbursementStatus: "NONE",
      amount: 900,
      occurredAt: "2026-12-01T12:00:00.000Z",
    });
    const personalIncome = tx({
      id: "personal-income",
      type: "INCOME",
      description: "PIX RECEBIDO CLIENTE",
      scope: "PERSONAL",
      isReimbursable: false,
      amount: 700,
      occurredAt: "2026-12-18T12:00:00.000Z",
    });
    const summary = buildWorkExpensesSummary([professionalExpense, professionalIncome]);
    expect(summary.transactions.map((item) => item.id)).toEqual(["prof-expense"]);
    expect(summary.pending).toBe(80);

    const candidates = reimbursementCreditCandidates([personalIncome, professionalIncome]);
    expect(candidates.map((item) => item.id)).toEqual(["prof-income", "personal-income"]);
  });
});

describe("schemas Zod estritos de escopo, importação e metadados", () => {
  it("aceita scope nos schemas de transação e rejeita campos extras", () => {
    expect(
      transactionCreateSchema.safeParse({
        type: "EXPENSE",
        description: "Teste",
        amount: 10,
        scope: "PROFESSIONAL",
        memorizeScopeRule: true,
        confirmReversePocket: true,
      }).success,
    ).toBe(true);
    expect(
      transactionUpdateSchema.safeParse({ scope: "PERSONAL", confirmReversePocket: true }).success,
    ).toBe(true);
    expect(
      transactionUpdateSchema.safeParse({ scope: "PERSONAL", extra: "x" }).success,
    ).toBe(false);
    expect(
      transactionCreateSchema.safeParse({
        type: "EXPENSE",
        description: "Teste",
        amount: 10,
        scope: "OUTRO",
      }).success,
    ).toBe(false);
  });

  it("valida bulk-scope com schema estrito", () => {
    expect(
      bulkScopeSchema.safeParse({
        transactionIds: ["tx-1"],
        scope: "PROFESSIONAL",
        memorizeRules: true,
        confirmReversePocket: true,
      }).success,
    ).toBe(true);
    expect(bulkScopeSchema.safeParse({ transactionIds: [], scope: "PERSONAL" }).success).toBe(false);
    expect(
      bulkScopeSchema.safeParse({ transactionIds: ["tx-1"], scope: "PERSONAL", extra: 1 }).success,
    ).toBe(false);
    expect(
      bulkScopeSchema.safeParse({ transactionIds: ["tx-1"], scope: "WORK" }).success,
    ).toBe(false);
  });

  it("importRowSchema aceita scope por linha e rejeita campos extras/PII", () => {
    const base = {
      date: "2026-12-10",
      description: "PIX RECEBIDO EMPRESA",
      amount: 900,
      type: "INCOME",
      categorySlug: "reembolsos",
      scope: "PROFESSIONAL",
      isReimbursable: false,
      source: "OFX",
    };
    expect(importRowSchema.safeParse(base).success).toBe(true);
    expect(importRowSchema.safeParse({ ...base, scope: "CORPORATE" }).success).toBe(false);
    expect(importRowSchema.safeParse({ ...base, cpf: "123.456.789-00" }).success).toBe(false);
  });

  it("importMetadataSchema aceita scopeSummary numérico estrito e rejeita texto livre/PII", () => {
    expect(
      importMetadataSchema.safeParse({
        scopeSummary: {
          personalCount: 2,
          professionalCount: 3,
          personalExpenseTotal: 300.5,
          professionalExpenseTotal: 80,
          professionalIncomeTotal: 900,
        },
      }).success,
    ).toBe(true);
    expect(
      importMetadataSchema.safeParse({
        scopeSummary: { personalCount: 1, holderName: "Maria" },
      }).success,
    ).toBe(false);
    expect(
      importMetadataSchema.safeParse({ scopeSummary: { personalCount: "1" } }).success,
    ).toBe(false);
    expect(
      importMetadataSchema.safeParse({ customerName: "João da Silva" }).success,
    ).toBe(false);
    expect(
      importMetadataSchema.safeParse({
        other: { total: 10, cardHolder: "Maria" },
      }).success,
    ).toBe(false);

    const batch = importBatchSchema.safeParse({
      source: "OFX",
      documentType: "BANK_STATEMENT",
      metadata: { scopeSummary: { personalCount: 1, professionalCount: 1 } },
      rows: [
        {
          date: "2026-12-10",
          description: "PIX RECEBIDO EMPRESA",
          amount: 900,
          type: "INCOME",
          scope: "PROFESSIONAL",
          source: "OFX",
        },
      ],
    });
    expect(batch.success).toBe(true);
    const withPii = importBatchSchema.safeParse({
      source: "OFX",
      metadata: { scopeSummary: { personalCount: 1 }, rawText: "Nome: Maria" },
      rows: [
        {
          date: "2026-12-10",
          description: "PIX RECEBIDO EMPRESA",
          amount: 900,
          source: "OFX",
        },
      ],
    });
    expect(withPii.success).toBe(false);
  });
});

describe("i18n — chaves do escopo unificado", () => {
  it("mantém paridade e os rótulos obrigatórios em pt-BR/en-US", () => {
    const pt = MESSAGES["pt-BR"] as Record<string, string>;
    const en = MESSAGES["en-US"] as Record<string, string>;
    expect(Object.keys(pt).sort()).toEqual(Object.keys(en).sort());
    expect(pt["scope.personal"]).toBe("Pessoal");
    expect(pt["scope.professional"]).toBe("Profissional");
    expect(en["scope.personal"]).toBe("Personal");
    expect(en["scope.professional"]).toBe("Work");
    expect(en["scope.toast.memorize"]).toBe("Memorize rule for this merchant");
    expect(en["scope.filter.review"]).toBe("Review needed");
    expect(en["scope.corporateCandidate"]).toBe("Corporate refund candidate");
    expect(en["scope.reverse.title"]).toBe("Reverse from Refund Pocket?");
    expect(en["errors.CONFIRM_REVERSE_POCKET_REQUIRED"]).toMatch(/Refund Pocket/i);
    expect(pt["errors.CONFIRM_REVERSE_POCKET_REQUIRED"]).toMatch(/cofre/i);
    expect(pt["scope.reason.merchant_rule"]).toBe("Regra memorizada");
    expect(pt["scope.reason.travel_outside_rmsp"]).toBe("Fora da RMSP");
    expect(pt["scope.reason.category_default"]).toBe("Categoria");
    expect(pt["scope.reason.manual"]).toBe("Manual");
  });
});
