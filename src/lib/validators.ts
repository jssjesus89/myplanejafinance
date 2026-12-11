import { z } from "zod";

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

export const registerSchema = z
  .object({
    firstName: name,
    email,
    password,
    acceptedTerms: z.literal(true, { errorMap: () => ({ message: "Aceite os termos e a política de privacidade." }) }),
  })
  .strict();

export const verifyEmailSchema = z
  .object({
    token: z.string().min(20).max(200).optional(),
    otp: z.string().regex(/^\d{6}$/).optional(),
    email: email.optional(),
  })
  .strict()
  .refine((data) => data.token || (data.otp && data.email), {
    message: "Informe o token ou o código OTP com o e-mail.",
  });

export const resendVerificationSchema = z.object({ email }).strict();

export const loginSchema = z
  .object({
    email,
    password: z.string().min(1, "Informe a senha.").max(128),
    totp: z.string().regex(/^\d{6}$/).optional(),
    recoveryCode: z.string().trim().min(8).max(24).optional(),
  })
  .strict();

export const forgotPasswordSchema = z.object({ email }).strict();

export const resetPasswordSchema = z
  .object({
    token: z.string().min(20).max(200).optional(),
    otp: z.string().regex(/^\d{6}$/).optional(),
    email: email.optional(),
    password,
  })
  .strict()
  .refine((data) => data.token || (data.otp && data.email), {
    message: "Informe o token ou o código OTP com o e-mail.",
  });

export const changePasswordSchema = z
  .object({
    currentPassword: z.string().min(1).max(128),
    newPassword: password,
  })
  .strict();

export const deleteAccountSchema = z
  .object({
    password: z.string().min(1).max(128),
    confirmation: z.literal("EXCLUIR"),
  })
  .strict();

export const transactionTypeSchema = z.enum(["INCOME", "EXPENSE", "REFUND", "TRANSFER"]);
export const reimbursementStatusSchema = z.enum(["NONE", "PENDING", "RECEIVED", "REJECTED"]);
export const importSourceSchema = z.enum(["MANUAL", "CSV", "OFX", "PDF"]);

export const transactionSchema = z
  .object({
    type: transactionTypeSchema.default("EXPENSE"),
    description: z.string().trim().min(1).max(120),
    merchant: z.string().trim().max(80).nullable().optional(),
    amount: z.coerce.number().positive().max(1_000_000),
    occurredAt: z.string().datetime().or(z.string().regex(/^\d{4}-\d{2}-\d{2}$/)).optional(),
    categoryId: z.string().max(64).nullable().optional(),
    isReimbursable: z.boolean().optional(),
    reimbursementStatus: reimbursementStatusSchema.optional(),
    installmentCurrent: z.coerce.number().int().min(1).max(999).nullable().optional(),
    installmentTotal: z.coerce.number().int().min(1).max(999).nullable().optional(),
    source: importSourceSchema.optional(),
    notes: z.string().max(500).nullable().optional(),
  })
  .strict();

export const transactionUpdateSchema = transactionSchema.partial();

export const categorySchema = z
  .object({
    name: z.string().trim().min(2).max(40),
    color: z.string().regex(/^#[0-9a-fA-F]{6}$/).optional(),
    kind: z.enum(["INCOME", "EXPENSE", "BOTH"]).optional(),
  })
  .strict();

export const importRowSchema = z
  .object({
    date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Data inválida."),
    description: z.string().trim().min(1).max(120),
    amount: z.coerce.number().positive().max(1_000_000),
    installmentCurrent: z.coerce.number().int().min(1).max(999).nullable().optional(),
    installmentTotal: z.coerce.number().int().min(1).max(999).nullable().optional(),
    categorySlug: z.string().max(60).optional(),
    isReimbursable: z.boolean().optional(),
    source: z.enum(["CSV", "OFX", "PDF"]).default("CSV"),
  })
  .strict();

export const importBatchSchema = z
  .object({
    source: z.enum(["CSV", "OFX", "PDF"]),
    rows: z.array(importRowSchema).min(1).max(500),
  })
  .strict();

export const merchantRuleSchema = z
  .object({
    merchantKey: z.string().trim().min(2).max(80),
    categorySlug: z.string().trim().min(2).max(60),
    reimbursable: z.boolean(),
  })
  .strict();

export const refundPocketSchema = z.object({ balance: z.coerce.number().min(0).max(1_000_000) }).strict();

export function firstError(error: z.ZodError) {
  return error.issues[0]?.message ?? "Dados inválidos.";
}
