import { z } from "zod";
import { ACCOUNT_ALIAS_MAX_LENGTH, ACCOUNT_ALIAS_MIN_LENGTH, collapseAccountAliasWhitespace, isSafeAccountAlias } from "@/lib/accounts/alias";
import { isValidCivilDateString } from "@/lib/date";

const name = z
  .string()
  .trim()
  .min(2, "Informe ao menos 2 caracteres.")
  .max(40, "Máximo de 40 caracteres.")
  .regex(/^[\p{L}\s'-]+$/u, "Use apenas letras, espaços, hífen e apóstrofo.");

const email = z.string().trim().toLowerCase().email("E-mail inválido.").max(254);

const password = z
  .string()
  .min(10, "A senha deve ter ao menos 10 caracteres.")
  .max(128, "Máximo de 128 caracteres.");

const turnstileToken = z.string().trim().min(1).max(4096).optional();

export const registerSchema = z
  .object({
    firstName: name,
    email,
    password,
    acceptedTerms: z.literal(true, { message: "Aceite os termos e a política de privacidade." }),
    turnstileToken,
    captchaToken: turnstileToken,
  })
  .strict();

export const loginSchema = z
  .object({
    email,
    password: z.string().min(1, "Informe a senha.").max(128),
    totp: z.string().regex(/^\d{6}$/).optional(),
    recoveryCode: z.string().trim().min(8).max(24).optional(),
    turnstileToken,
    captchaToken: turnstileToken,
  })
  .strict();

export const resetPasswordSchema = z
  .object({
    method: z.enum(["recovery_code", "totp"]),
    email,
    code: z.string().trim().min(6, "Informe o código.").max(24),
    password,
    turnstileToken,
    captchaToken: turnstileToken,
  })
  .strict()
  .superRefine((data, ctx) => {
    if (data.method === "totp" && !/^\d{6}$/.test(data.code)) {
      ctx.addIssue({
        code: "custom",
        path: ["code"],
        message: "O código do autenticador deve ter 6 dígitos.",
      });
    }
  });

export const recoveryCodesSchema = z
  .object({
    password: z.string().min(1, "Informe a senha atual.").max(128),
  })
  .strict();

export const changePasswordSchema = z
  .object({
    currentPassword: z.string().min(1).max(128),
    newPassword: password,
  })
  .strict();

export const localeSchema = z.object({ locale: z.enum(["pt-BR", "en-US"]) }).strict();

export const exportAccountSchema = z
  .object({
    password: z.string().min(1, "Informe sua senha atual.").max(128),
  })
  .strict();

export const deleteAccountSchema = z
  .object({
    password: z.string().min(1).max(128),
    confirmation: z.enum(["EXCLUIR", "DELETE"], {
      message: "Digite EXCLUIR (ou DELETE) para confirmar.",
    }),
  })
  .strict();

export const transactionTypeSchema = z.enum(["INCOME", "EXPENSE", "REFUND", "TRANSFER"]);
export const transactionScopeSchema = z.enum(["PERSONAL", "PROFESSIONAL"]);
export const reimbursementStatusSchema = z.enum(["NONE", "PENDING", "RECEIVED", "REJECTED"]);
export const importSourceSchema = z.enum(["MANUAL", "CSV", "OFX", "PDF", "IMAGE"]);

export const paymentMethodSchema = z.enum([
  "PIX",
  "CREDIT_CARD",
  "DEBIT_CARD",
  "AUTO_DEBIT",
  "BOLETO",
  "TED_DOC",
  "PAYROLL",
  "CASH",
  "OTHER",
]);

export const importDocumentTypeSchema = z.enum([
  "BANK_STATEMENT",
  "PAYSLIP",
  "CREDIT_CARD",
  "FINANCING_VEHICLE",
  "FINANCING_REAL_ESTATE",
  "OTHER_EXPENSE",
]);

const metric = z.coerce
  .number()
  .min(-1_000_000_000, "Valor fora do intervalo.")
  .max(1_000_000_000, "Valor fora do intervalo.")
  .nullable()
  .optional();

/**
 * Metadados agregados do documento. Apenas números, enums e slugs de
 * categoria — nenhum texto livre, nome, CPF, conta ou identificador.
 */
export const importMetadataSchema = z
  .object({
    bank: z
      .object({
        closingBalance: metric,
        overdraftLimit: metric,
        overdraftUsed: metric,
        overdraftAvailable: metric,
        totalIncome: metric,
        totalExpenses: metric,
        recurringIncome: metric,
        extraIncome: metric,
        pixTransfers: metric,
        autoDebits: metric,
        insurance: metric,
        subscriptions: metric,
        overdraftInterest: metric,
        iof: metric,
        // Metadados fechados e anônimos: nenhum adapterId/profileId/bankCode.
        accountId: z
          .string()
          .regex(/^[A-Za-z0-9_-]{1,64}$/, "Identificador de conta inválido.")
          .nullable()
          .optional(),
        parserLayer: z
          .enum(["DEDICATED", "PROFILE", "GENERIC", "SMART_PARSE", "MANUAL"])
          .optional(),
        balanceVerified: z.boolean().nullable().optional(),
        openingBalance: metric,
      })
      .strict()
      .optional(),
    payslip: z
      .object({
        baseSalary: metric,
        advance: metric,
        inss: metric,
        irrf: metric,
        payrollLoans: metric,
        netRealIncome: metric,
        referenceMonth: z
          .string()
          .regex(/^\d{4}-\d{2}$/)
          .nullable()
          .optional(),
        referenceLabel: z.string().max(20).nullable().optional(),
        payDate: z
          .string()
          .regex(/^\d{4}-\d{2}-\d{2}$/)
          .nullable()
          .optional(),
        kind: z.enum(["MONTHLY", "VACATION"]).optional(),
        isProvisional: z.boolean().optional(),
        grossTotal: metric,
        deductionsTotal: metric,
        netTotal: metric,
        fgtsMonth: metric,
        fgts13: metric,
        fgtsBase: metric,
        fgts13Base: metric,
        inssBase: metric,
        irBase: metric,
        inssTotal: metric,
        irrfTotal: metric,
        consignadoTotal: metric,
        items: z
          .array(
            z
              .object({
                code: z.string().regex(/^\d{4}$/, "Código de rubrica inválido."),
                description: z.string().trim().min(1).max(80),
                amount: z.coerce.number().min(0).max(1_000_000),
                quantity: metric,
                kind: z.enum(["EARNING", "DEDUCTION", "TRANSFER", "INFO"]),
              })
              .strict(),
          )
          .max(120)
          .optional(),
        loans: z
          .array(
            z
              .object({
                bank: z.string().regex(/^\d{2,4}$/, "Código de banco inválido."),
                contractRef: z.string().regex(/^c[0-9a-f]{16}$/, "Referência de contrato inválida."),
                totalAmount: z.coerce.number().min(0).max(1_000_000),
                discountedAmount: z.coerce.number().min(0).max(1_000_000),
                outstandingReported: z.coerce.number().min(0).max(1_000_000),
              })
              .strict(),
          )
          .max(20)
          .optional(),
      })
      .strict()
      .optional(),
    creditCard: z
      .object({
        invoiceTotal: metric,
        declaredInvoiceTotal: metric,
        declaredPurchasesTotal: metric,
        totalPurchasesAmount: metric,
        chargesAmount: metric,
        nextInvoiceAmount: metric,
        otherInvoicesAmount: metric,
        previousInvoiceTotal: metric,
        lastPaymentAmount: metric,
        lastPaymentDate: z.string().max(40).nullable().optional(),
        financedBalance: metric,
        installmentTotal: metric,
        futureCommitted: metric,
        reversed: metric,
        reimbursableTotal: metric,
        installmentCount: metric,
        openingDate: z.string().max(40).nullable().optional(),
        closingDate: z.string().max(40).nullable().optional(),
        nextClosingDate: z.string().max(40).nullable().optional(),
        dueDate: z.string().max(40).nullable().optional(),
        creditLimit: metric,
        creditLimitTotal: metric,
        creditLimitUsed: metric,
        creditLimitAvailable: metric,
        cetMonthly: metric,
        cetAnnual: metric,
        futureInstallmentsTotal: metric,
      })
      .strict()
      .optional(),
    financing: z
      .object({
        system: z.enum(["PRICE", "SAC"]).nullable().optional(),
        installment: metric,
        monthlyRate: metric,
        annualRate: metric,
        cetMonthly: metric,
        cetAnnual: metric,
        totalInstallments: metric,
        paidInstallments: metric,
        payoffBalance: metric,
        onTimeBalance: metric,
        savings: metric,
        externalRef: z
          .string()
          .regex(/^c[0-9a-f]{16}$/, "Referência de contrato inválida.")
          .nullable()
          .optional(),
      })
      .strict()
      .optional(),
    other: z
      .object({
        total: metric,
        boletos: metric,
        receipts: metric,
        byCategory: z.record(z.string().max(60), z.coerce.number()).optional(),
      })
      .strict()
      .optional(),
    // Resumo agregado de escopo (apenas contadores/valores numéricos; sem PII).
    privacy: z
      .object({
        /** Contador local de PII removida no navegador antes do envio. */
        piiRedactedCount: z.number().int().min(0).max(100_000).optional(),
      })
      .strict()
      .optional(),
    scopeSummary: z
      .object({
        personalCount: z.number().int().min(0).max(100_000).optional(),
        professionalCount: z.number().int().min(0).max(100_000).optional(),
        personalExpenseTotal: z.number().min(0).max(1_000_000_000).optional(),
        professionalExpenseTotal: z.number().min(0).max(1_000_000_000).optional(),
        professionalIncomeTotal: z.number().min(0).max(1_000_000_000).optional(),
      })
      .strict()
      .optional(),
  })
  .strict();

/**
 * Campos base de transação (sem defaults) para permitir `.partial()` seguro no
 * PATCH: campos com `.default()` aplicariam o valor mesmo quando omitidos,
 * sobrescrevendo o tipo existente em edições parciais.
 */
const transactionFields = {
  type: transactionTypeSchema,
  description: z.string().trim().min(1).max(120),
  merchant: z.string().trim().max(80).nullable().optional(),
  amount: z.coerce.number().positive().max(1_000_000),
  occurredAt: z
    .string()
    .datetime()
    .or(
      z
        .string()
        .regex(/^\d{4}-\d{2}-\d{2}$/)
        .refine(isValidCivilDateString, { message: "Data inválida." }),
    )
    .optional(),
  categoryId: z.string().max(64).nullable().optional(),
  scope: transactionScopeSchema.optional(),
  isReimbursable: z.boolean().optional(),
  reimbursementStatus: reimbursementStatusSchema.optional(),
  installmentCurrent: z.coerce.number().int().min(1).max(999).nullable().optional(),
  installmentTotal: z.coerce.number().int().min(1).max(999).nullable().optional(),
  source: importSourceSchema.optional(),
  paymentMethod: paymentMethodSchema.nullable().optional(),
  accountId: z.string().trim().min(1).max(64).nullable().optional(),
  notes: z.string().max(500).nullable().optional(),
};

export const transactionSchema = z
  .object({
    ...transactionFields,
    type: transactionTypeSchema.default("EXPENSE"),
  })
  .strict();

export const transactionCreateSchema = z
  .object({
    ...transactionFields,
    type: transactionTypeSchema.default("EXPENSE"),
    /** Quando true, memoriza a regra de escopo para o estabelecimento. */
    memorizeScopeRule: z.boolean().optional(),
    confirmReversePocket: z.boolean().optional(),
    /** Confirmação explícita após 409 DUPLICATE_DETECTED ("Lançar mesmo assim"). */
    allowDuplicate: z.boolean().optional(),
    /** Opcional: grava DuplicateDismissal entre o novo lançamento e cada match. */
    dismissDuplicatePairs: z.boolean().optional(),
  })
  .strict();

export const transactionUpdateSchema = z
  .object({
    ...transactionFields,
    /** Quando true, grava/atualiza MerchantRule para o estabelecimento. */
    memorizeRule: z.boolean().optional(),
    /** Quando true, memoriza a regra de escopo (reimbursable = scope === PROFESSIONAL). */
    memorizeScopeRule: z.boolean().optional(),
    /** Confirmação explícita para estornar o RefundPocket ao sair de Profissional recebido. */
    confirmReversePocket: z.boolean().optional(),
    /**
     * Marca/desmarca explicitamente o valor como ajustado manualmente. Alterar
     * `amount` de um lançamento importado já marca automaticamente como manual.
     */
    manualAmountOverride: z.boolean().optional(),
    /**
     * Confirmação explícita para desvincular conciliações (`transferGroupId`,
     * `statementId`, `payslipId`) ao alterar o `type` de um lançamento vinculado.
     */
    confirmUnlink: z.boolean().optional(),
    /** Confirmação explícita após 409 DUPLICATE_DETECTED ("Lançar mesmo assim"). */
    allowDuplicate: z.boolean().optional(),
    /** Opcional: grava DuplicateDismissal entre o lançamento editado e cada match. */
    dismissDuplicatePairs: z.boolean().optional(),
  })
  .partial()
  .strict();

/* -------------------------------------------------------------------------- */
/* Duplicidades de lançamentos                                                */
/* -------------------------------------------------------------------------- */

export const duplicateConfidenceSchema = z.enum([
  "HIGH",
  "MEDIUM",
  "LOW_SANITIZED_COLLISION",
]);

export const duplicateScanSchema = z
  .object({
    includeDismissed: z.boolean().optional(),
    month: z
      .string()
      .regex(/^\d{4}-\d{2}$/, "Competência inválida (use YYYY-MM).")
      .optional(),
    accountId: z.string().trim().min(1).max(64).optional(),
    minConfidence: duplicateConfidenceSchema.optional(),
  })
  .strict();

const duplicateIdSchema = z.string().trim().min(1).max(64);

export const duplicateDeleteItemSchema = z
  .object({
    id: duplicateIdSchema,
    expectedUpdatedAt: z.string().trim().min(1).max(64),
  })
  .strict();

export const duplicateResolveSchema = z.discriminatedUnion("action", [
  z
    .object({
      action: z.literal("KEEP_AND_DELETE_OTHERS"),
      keepId: duplicateIdSchema,
      deleteItems: z.array(duplicateDeleteItemSchema).min(1).max(50),
      confirmReversePocket: z.boolean().optional(),
      confirmUnlink: z.boolean().optional(),
    })
    .strict(),
  z
    .object({
      action: z.literal("DISMISS_GROUP"),
      transactionIds: z.array(duplicateIdSchema).min(2).max(50),
      reason: z.enum(["NOT_DUPLICATE", "USER_CONFIRMED"]).optional(),
    })
    .strict(),
  z
    .object({
      action: z.literal("UNDISMISS_GROUP"),
      transactionIds: z.array(duplicateIdSchema).min(2).max(50),
    })
    .strict(),
]);

const normalizeKeywordValue = (value: string) =>
  value
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .trim();

const keywordItemSchema = z
  .string()
  .trim()
  .min(2, "Cada palavra-chave deve ter ao menos 2 caracteres.")
  .max(40, "Cada palavra-chave deve ter no máximo 40 caracteres.")
  .transform((value) => normalizeKeywordValue(value));

/** Palavras-chave opcionais (até 20 termos normalizados de 2 a 40 caracteres). */
export const categoryKeywordsSchema = z
  .array(keywordItemSchema)
  .max(20, "Máximo de 20 palavras-chave por categoria.")
  .transform((items) =>
    Array.from(new Set(items.filter((item) => item.length >= 2 && item.length <= 40))),
  )
  .optional();

export const categoryCreateSchema = z
  .object({
    name: z
      .string()
      .trim()
      .min(1, "Informe ao menos 1 caractere.")
      .max(60, "Máximo de 60 caracteres."),
    kind: z.enum(["INCOME", "EXPENSE"], {
      message: "Informe o tipo da categoria: INCOME (Entrada) ou EXPENSE (Saída).",
    }),
    color: z.string().regex(/^#[0-9a-fA-F]{6}$/, "Cor inválida. Use #RRGGBB.").optional(),
    keywords: categoryKeywordsSchema,
  })
  .strict();

/** Alias de compatibilidade para o contrato de criação de categoria. */
export const categorySchema = categoryCreateSchema;

export const categoryUpdateSchema = z
  .object({
    name: z
      .string()
      .trim()
      .min(1, "Informe ao menos 1 caractere.")
      .max(60, "Máximo de 60 caracteres.")
      .optional(),
    color: z.string().regex(/^#[0-9a-fA-F]{6}$/, "Cor inválida. Use #RRGGBB.").optional(),
    keywords: categoryKeywordsSchema,
  })
  .strict()
  .refine(
    (data) =>
      data.name !== undefined || data.color !== undefined || data.keywords !== undefined,
    {
      message: "Informe o nome, a cor ou as palavras-chave da categoria.",
    },
  );

export const bulkCategorySchema = z
  .object({
    transactionIds: z
      .array(z.string().trim().min(1).max(64))
      .min(1, "Selecione ao menos um lançamento.")
      .max(500, "Máximo de 500 lançamentos por vez."),
    categoryId: z.string().trim().min(1).max(64),
    memorizeRules: z.boolean().optional(),
  })
  .strict();

export const bulkScopeSchema = z
  .object({
    transactionIds: z
      .array(z.string().trim().min(1).max(64))
      .min(1, "Selecione ao menos um lançamento.")
      .max(500, "Máximo de 500 lançamentos por vez."),
    scope: transactionScopeSchema,
    memorizeRules: z.boolean().optional(),
    confirmReversePocket: z.boolean().optional(),
  })
  .strict();

/**
 * Valor monetário de linha importada: finito, positivo, até o teto do lote e
 * exatamente representável em centavos (sem strings coercivas nem frações
 * sub-centavo). `manualAmountOverride` não relaxa nenhuma dessas regras.
 */
const importRowAmountSchema = z
  .number({ message: "Valor monetário inválido." })
  .finite("Valor monetário inválido.")
  .positive("O valor deve ser positivo.")
  .max(1_000_000, "Valor acima do limite permitido.")
  .refine(
    (value) => {
      const cents = Math.round(value * 100);
      return Number.isSafeInteger(cents) && Math.abs(value * 100 - cents) <= 1e-6;
    },
    { message: "Valor monetário inválido (use até 2 casas decimais)." },
  );

export const importRowSchema = z
  .object({
    date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Data inválida."),
    description: z.string().trim().min(1).max(120),
    amount: importRowAmountSchema,
    type: transactionTypeSchema.optional(),
    /** Valor corrigido inline na pré-visualização (não veio do documento). */
    manualAmountOverride: z.boolean().optional(),
    /** Tipo escolhido inline na pré-visualização (protegido de reconciliação). */
    manualTypeOverride: z.boolean().optional(),
    /** Linha de encargo real da fatura (fora do subtotal de compras). */
    statementCharge: z.boolean().optional(),
    installmentCurrent: z.coerce.number().int().min(1).max(999).nullable().optional(),
    installmentTotal: z.coerce.number().int().min(1).max(999).nullable().optional(),
    categorySlug: z.string().max(60).optional(),
    scope: transactionScopeSchema.optional(),
    isReimbursable: z.boolean().optional(),
    paymentMethod: paymentMethodSchema.optional(),
    reconciliationKind: z.enum(["CARD_PAYMENT", "LOAN_INSTALLMENT"]).nullable().optional(),
    source: z.enum(["CSV", "OFX", "PDF", "IMAGE"]).default("CSV"),
  })
  .strict();

export const debtKindSchema = z.enum([
  "OVERDRAFT",
  "VEHICLE",
  "PAYROLL_LOAN",
  "CREDIT_CARD",
  "REAL_ESTATE",
  "OTHER",
]);

/**
 * Contrato detectado na importação (financiamento/empréstimo) que o usuário
 * confirmou salvar ou atualizar na tabela Debt. Somente números e enums.
 */
export const importContractSchema = z
  .object({
    mode: z.enum(["CREATE", "UPDATE"]),
    debtId: z.string().max(64).optional(),
    name: z.string().trim().min(2).max(80),
    kind: debtKindSchema,
    outstandingBalance: z.coerce.number().min(0).max(1_000_000_000),
    payoffBalance: metric,
    onTimeBalance: metric,
    installmentAmount: metric,
    monthlyRate: z.coerce.number().min(0).max(1),
    totalInstallments: z.coerce.number().int().min(1).max(600).nullable().optional(),
    paidInstallments: z.coerce.number().int().min(0).max(600).optional(),
    creditLimit: metric,
    amortizationSystem: z.enum(["PRICE", "SAC"]).nullable().optional(),
    cetMonthly: z.coerce.number().min(0).max(1).nullable().optional(),
    cetAnnual: z.coerce.number().min(0).max(10).nullable().optional(),
    externalRef: z
      .string()
      .regex(/^c[0-9a-f]{16}$/, "Referência de contrato inválida.")
      .nullable()
      .optional(),
  })
  .strict()
  .superRefine((data, ctx) => {
    if (data.mode === "UPDATE" && !data.debtId) {
      ctx.addIssue({
        code: "custom",
        path: ["debtId"],
        message: "Informe o contrato que será atualizado.",
      });
    }
  });

export const MAX_IMPORT_ROWS = 5000;
export const MAX_IMPORT_BYTES = 2 * 1024 * 1024;

/**
 * Desambiguação explícita da conta de destino para extratos bancários:
 * - EXISTING: associa o extrato a uma conta anonimizada já existente do usuário;
 * - NEW: cria uma nova conta anonimizada com alias sequencial gerado no servidor.
 */
export const targetAccountSchema = z.union([
  z
    .object({
      mode: z.literal("EXISTING"),
      accountId: z.string().trim().min(1).max(64),
    })
    .strict(),
  z.object({ mode: z.literal("NEW") }).strict(),
]);

export const accountUpdateSchema = z
  .object({
    displayAlias: z
      .string()
      .transform((value) => collapseAccountAliasWhitespace(value))
      .pipe(
        z
          .string()
          .min(ACCOUNT_ALIAS_MIN_LENGTH, "Informe ao menos 2 caracteres.")
          .max(ACCOUNT_ALIAS_MAX_LENGTH, "Máximo de 40 caracteres."),
      )
      .refine(
        (value) => isSafeAccountAlias(value),
        "Use um rótulo neutro (ex.: Conta 01), sem nome de instituição, CPF/CNPJ ou números longos.",
      )
      .optional(),
    sortOrder: z.coerce.number().int().min(0).max(999).optional(),
    isActive: z.boolean().optional(),
  })
  .strict()
  .refine(
    (data) =>
      data.displayAlias !== undefined ||
      data.sortOrder !== undefined ||
      data.isActive !== undefined,
    { message: "Informe displayAlias, sortOrder ou isActive." },
  );

/** Ação por linha conflitante no diff (default seguro: KEEP_EXISTING). */
export const importResolutionActionSchema = z.enum([
  "KEEP_EXISTING",
  "REPLACE",
  "CREATE_NEW",
]);

export const importResolutionSchema = z
  .object({
    rowIndex: z.coerce.number().int().min(0).max(MAX_IMPORT_ROWS - 1),
    action: importResolutionActionSchema,
    existingTransactionId: z.string().trim().min(1).max(64).optional(),
    /** Token de versão devolvido pelo preview (optimistic locking anti-TOCTOU). */
    expectedUpdatedAt: z.string().trim().min(1).max(64).optional(),
    overwriteManualFields: z.boolean().optional(),
  })
  .strict();

const contentHashSchema = z
  .string()
  .regex(/^[0-9a-f]{64}$/, "Hash de documento inválido.")
  .optional();

const importBatchBaseFields = {
  source: z.enum(["CSV", "OFX", "PDF", "IMAGE"]),
  documentType: importDocumentTypeSchema.optional(),
  metadata: importMetadataSchema.optional(),
  contracts: z.array(importContractSchema).max(20).optional(),
  /** Desambiguação explícita da conta (wizard); nunca contém banco/COMPE. */
  targetAccount: targetAccountSchema.optional(),
  /**
   * Chave efêmera de correspondência (perfil + sufixo de 4 dígitos) usada só
   * em memória para calcular o HMAC-SHA256; nunca persistida nem logada.
   */
  accountMatchKey: z
    .string()
    .trim()
    .min(4)
    .max(160)
    .regex(/^[a-z0-9:|._-]+$/i, "Token de correspondência inválido.")
    .optional(),
  /** SHA-256 hex do conteúdo normalizado/bytes locais (calculado no navegador). */
  contentHash: contentHashSchema,
  rows: z.array(importRowSchema).min(1).max(MAX_IMPORT_ROWS),
};

/** Payload read-only de `POST /api/import/preview-diff` (sem resoluções). */
export const importPreviewDiffSchema = z
  .object({ ...importBatchBaseFields })
  .strict();

export const importBatchSchema = z
  .object({
    ...importBatchBaseFields,
    /** Resoluções explícitas dos conflitos; ausência ⇒ KEEP_EXISTING. */
    resolutions: z.array(importResolutionSchema).max(MAX_IMPORT_ROWS).optional(),
    /** Confirm/recusa a atualização de metadados do cabeçalho divergente. */
    replaceDocumentMetadata: z.boolean().optional(),
    /** Confirmação explícita do ajuste no cofre blindado (RefundPocket). */
    confirmReversePocket: z.boolean().optional(),
    /** Confirmação explícita para inserir também linhas suspeitas de duplicidade. */
    allowDuplicate: z.boolean().optional(),
  })
  .strict();

export const merchantRuleSchema = z
  .object({
    merchantKey: z.string().trim().min(2).max(80),
    categorySlug: z.string().trim().min(2).max(60),
    reimbursable: z.boolean(),
  })
  .strict();

export const merchantRuleDeleteSchema = z
  .object({
    merchantKey: z.string().trim().min(2).max(80),
  })
  .strict();

export const deleteTransactionSchema = z
  .object({
    confirmReversePocket: z.boolean().optional(),
  })
  .strict();

export const refundPocketSchema = z.object({ balance: z.coerce.number().min(0).max(1_000_000) }).strict();

export const investmentKindSchema = z.enum([
  "CDB",
  "TESOURO",
  "FUNDO",
  "ACOES",
  "FII",
  "POUPANCA",
  "CRIPTO",
  "OUTRO",
]);

export const investmentSchema = z
  .object({
    name: z.string().trim().min(2, "Informe o nome da posição.").max(60),
    kind: investmentKindSchema,
    principal: z.coerce.number().min(0).max(1_000_000_000),
    currentValue: z.coerce.number().min(0).max(1_000_000_000),
    monthlyContribution: z.coerce.number().min(0).max(1_000_000).optional(),
    startedAt: z
      .string()
      .datetime()
      .or(z.string().regex(/^\d{4}-\d{2}-\d{2}$/))
      .optional(),
    isActive: z.boolean().optional(),
  })
  .strict();

export const investmentUpdateSchema = investmentSchema.partial();

export const resetFinancialSchema = z
  .object({
    password: z.string().min(1, "Informe a senha atual.").max(128),
    confirmation: z.enum(["ZERAR", "RESET"], {
      message: "Digite ZERAR (ou RESET) para confirmar.",
    }),
    includeMerchantRules: z.boolean().optional(),
  })
  .strict();

export function firstError(error: z.ZodError) {
  return error.issues[0]?.message ?? "Dados inválidos.";
}
