/**
 * DTO estrito do Estúdio BI (Server → Client) e projeção mode-aware.
 *
 * - Em `mode=nominal`, `value` está em centavos inteiros (BigInt no motor).
 * - Em `mode=index`, `value` está em centésimos de ponto de índice Base-100
 *   (ex.: renda base = 10000 = 100,00 pts). Nenhum valor em reais trafega.
 * - Nunca inclui userId, merchant, notas, nomes de bancos, descrições cruas,
 *   `cleanFingerprint` ou qualquer campo Prisma bruto.
 */
import { z } from "zod";
import { categoryDisplayName } from "@/lib/i18n";
import type { Locale } from "@/lib/i18n/config";
import { effectiveTransactionScope } from "@/lib/finance/scope";
import { sanitizeDescription } from "@/lib/sanitizer";
import { moneyToCentsBigInt } from "@/lib/money";
import { monthKey } from "@/lib/utils";
import type {
  Account,
  Category,
  Debt,
  Transaction,
  TransactionType,
} from "@/lib/types";

export const BI_MODES = ["nominal", "index"] as const;
export type BiMode = (typeof BI_MODES)[number];

export const BI_ROW_TYPES = ["INCOME", "EXPENSE", "REFUND", "TRANSFER"] as const;
export const BI_ROW_NATURES = [
  "income",
  "expense_fixed",
  "expense_variable",
  "expense_charges",
  "transfer",
  "refund",
] as const;
export type BiExpenseNature = (typeof BI_ROW_NATURES)[number];

export const BI_NO_ACCOUNT_ID = "__none__";
export const BI_NO_CATEGORY_ID = "__none__";

const hexColorSchema = z.string().regex(/^#[0-9a-fA-F]{6}$/);
const finiteInt = z.number().int().min(-Number.MAX_SAFE_INTEGER).max(Number.MAX_SAFE_INTEGER);
const nonNegativeInt = z.number().int().min(0).max(Number.MAX_SAFE_INTEGER);
const monthKeySchema = z.string().regex(/^\d{4}-\d{2}$/);
const isoDateSchema = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);
const labelSchema = z.string().max(80);

export const biRowSchema = z
  .object({
    id: z.string().min(1).max(64),
    month: monthKeySchema,
    date: isoDateSchema,
    type: z.enum(BI_ROW_TYPES),
    scope: z.enum(["PERSONAL", "PROFESSIONAL"]),
    /** Inteiro não negativo: centavos (nominal) ou centésimos de índice (index). */
    value: nonNegativeInt,
    categoryId: z.string().min(1).max(64),
    categorySlug: z.string().max(80),
    categoryLabel: labelSchema,
    categoryColor: hexColorSchema,
    accountId: z.string().min(1).max(64),
    accountAlias: z.string().max(40),
    paymentMethod: z.string().max(24).nullable(),
    nature: z.enum(BI_ROW_NATURES),
    label: labelSchema,
    manualAmountOverride: z.boolean(),
    manualTypeOverride: z.boolean(),
    crossAccountTransfer: z.boolean(),
    reimbursable: z.boolean(),
    status: z.enum(["NONE", "PENDING", "RECEIVED", "REJECTED"]),
  })
  .strict();
export type BiRow = z.infer<typeof biRowSchema>;

export const biCategorySchema = z
  .object({
    id: z.string().min(1).max(64),
    slug: z.string().max(80),
    label: labelSchema,
    color: hexColorSchema,
    kind: z.enum(["INCOME", "EXPENSE", "BOTH"]),
  })
  .strict();
export type BiCategory = z.infer<typeof biCategorySchema>;

export const biAccountSchema = z
  .object({
    id: z.string().min(1).max(64),
    alias: z.string().max(40),
    sortOrder: z.number().int().min(0).max(999),
    isActive: z.boolean(),
    /** Saldo de abertura (centavos ou centésimos de índice), assinado. */
    openingValue: finiteInt,
  })
  .strict();
export type BiAccount = z.infer<typeof biAccountSchema>;

export const biDebtSchema = z
  .object({
    id: z.string().min(1).max(64),
    label: z.string().min(1).max(40),
    kind: z.string().max(24),
    monthlyRate: z.number().min(0).max(1),
    totalInstallments: z.number().int().min(0).max(600).nullable(),
    paidInstallments: z.number().int().min(0).max(600),
    remainingMonths: z.number().int().min(1).max(600),
    balanceValue: nonNegativeInt,
    installmentValue: nonNegativeInt,
  })
  .strict();
export type BiDebt = z.infer<typeof biDebtSchema>;

export const biDatasetSchema = z
  .object({
    meta: z
      .object({
        generatedAt: z.string().regex(/^\d{4}-\d{2}-\d{2}T/),
        mode: z.enum(BI_MODES),
        currentMonth: monthKeySchema,
        months: z.array(monthKeySchema).max(60),
        unit: z.enum(["cents", "indexHundredths"]),
        transactionCount: z.number().int().min(0).max(1_000_000),
      })
      .strict(),
    categories: z.array(biCategorySchema).max(120),
    accounts: z.array(biAccountSchema).max(40),
    rows: z.array(biRowSchema).max(50_000),
    debts: z.array(biDebtSchema).max(60),
  })
  .strict();
export type BiDataset = z.infer<typeof biDatasetSchema>;

export function parseBiDataset(payload: unknown): BiDataset | null {
  const parsed = biDatasetSchema.safeParse(payload);
  return parsed.success ? parsed.data : null;
}

/** Rótulo sanitizado (sem CPF/CNPJ/e-mail/IDs longos) para exibição/tooltip. */
export function sanitizeBiLabel(raw: unknown, fallback = "—"): string {
  const source = typeof raw === "string" ? raw : "";
  if (!source.trim()) return fallback;
  let safe = sanitizeDescription(source).text;
  safe = safe
    .replace(/\[[^\]]+\]/g, " ")
    .replace(/\b[\w.+-]+@[\w.-]+\.[A-Za-z]{2,}\b/g, " ")
    .replace(/\b\d{3}\.?\d{3}\.?\d{3}-?\d{2}\b/g, " ")
    .replace(/\b\d{2}\.?\d{3}\.?\d{3}\/?\d{4}-?\d{2}\b/g, " ")
    .replace(/\bc[0-9a-f]{16}\b/gi, " ")
    .replace(/\b[0-9a-f]{16,}\b/gi, " ")
    .replace(/\b\d{5,}\b/g, " ")
    .replace(/[\u0000-\u001f\u007f]/g, " ")
    .replace(/[<>]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  if (!safe) return fallback;
  if (safe.length > 56) safe = `${safe.slice(0, 55).trim()}…`;
  return safe || fallback;
}

const FIXED_EXPENSE_SLUGS = new Set(["saude-farmacia"]);
const CHARGE_EXPENSE_SLUGS = new Set(["seguros-taxas-assinaturas"]);

/**
 * Classificação determinística da natureza do lançamento para o Waterfall:
 * - `expense_charges`: seguros/taxas/assinaturas (encargos e juros do orçamento);
 * - `expense_fixed`: saúde/plano ou débito automático;
 * - `expense_variable`: demais saídas;
 * - `INCOME`/`REFUND`/`TRANSFER` preservam semântica neutra da contabilidade.
 */
export function classifyBiNature(
  type: TransactionType | string,
  categorySlug: string | null | undefined,
  paymentMethod: string | null | undefined,
): BiExpenseNature {
  if (type === "INCOME") return "income";
  if (type === "REFUND") return "refund";
  if (type === "TRANSFER") return "transfer";
  const slug = String(categorySlug ?? "").toLowerCase();
  if (CHARGE_EXPENSE_SLUGS.has(slug)) return "expense_charges";
  if (FIXED_EXPENSE_SLUGS.has(slug) || paymentMethod === "AUTO_DEBIT") return "expense_fixed";
  return "expense_variable";
}

function estimateRemainingMonths(
  balance: number,
  monthlyRate: number,
  installment: number,
  explicit: number | null,
): number {
  if (explicit !== null && Number.isFinite(explicit) && explicit >= 1) {
    return Math.max(1, Math.min(600, Math.round(explicit)));
  }
  if (!(balance > 0) || !(installment > 0)) return 12;
  if (monthlyRate <= 0) return Math.max(1, Math.min(600, Math.ceil(balance / installment)));
  if (installment <= balance * monthlyRate) return 120;
  const months = Math.log(installment / (installment - balance * monthlyRate)) / Math.log(1 + monthlyRate);
  if (!Number.isFinite(months) || months <= 0) return 120;
  return Math.max(1, Math.min(600, Math.ceil(months)));
}

function divideRound(numerator: bigint, denominator: bigint, multiplier: bigint): bigint {
  if (denominator <= 0n) return 0n;
  const negative = numerator < 0n;
  const abs = negative ? -numerator : numerator;
  const value = (abs * multiplier + denominator / 2n) / denominator;
  return negative ? -value : value;
}

export type BiDatasetSource = {
  now?: Date;
  mode: BiMode;
  locale?: Locale;
  transactions: Transaction[];
  categories: Category[];
  accounts: Account[];
  debts: Debt[];
};

/**
 * Constrói o dataset BI estrito a partir de dados já escopados por userId.
 * Em `mode=index` todos os valores monetários são normalizados no servidor
 * para Base-100 (renda do mês corrente = 100,00 pts).
 */
export function buildBiDataset(source: BiDatasetSource): BiDataset {
  const now = source.now ?? new Date();
  const locale = source.locale ?? "pt-BR";
  const currentMonth = monthKey(now);
  const transactions = source.transactions.filter((tx) => Boolean(tx.occurredAt));
  const categoryById = new Map(source.categories.map((category) => [category.id, category]));
  const accountById = new Map(source.accounts.map((account) => [account.id, account]));
  const aliasById = new Map(
    source.accounts.map((account) => [
      account.id,
      sanitizeBiLabel(account.displayAlias || "", "Conta").slice(0, 40),
    ]),
  );

  const baseCents = (() => {
    if (source.mode !== "index") return 0n;
    const incomeByMonth = new Map<string, bigint>();
    const expenseByMonth = new Map<string, bigint>();
    for (const tx of transactions) {
      const month = monthKey(tx.occurredAt);
      const cents = moneyToCentsBigInt(Math.abs(Number(tx.amount) || 0));
      if (tx.type === "INCOME") {
        incomeByMonth.set(month, (incomeByMonth.get(month) ?? 0n) + cents);
      } else if (tx.type === "EXPENSE") {
        expenseByMonth.set(month, (expenseByMonth.get(month) ?? 0n) + cents);
      }
    }
    const currentIncome = incomeByMonth.get(currentMonth) ?? 0n;
    if (currentIncome > 0n) return currentIncome;
    const latestIncomeMonth = Array.from(incomeByMonth.keys()).sort().reverse().find((m) => (incomeByMonth.get(m) ?? 0n) > 0n);
    if (latestIncomeMonth) return incomeByMonth.get(latestIncomeMonth) ?? 0n;
    const currentExpense = expenseByMonth.get(currentMonth) ?? 0n;
    if (currentExpense > 0n) return currentExpense;
    const latestExpenseMonth = Array.from(expenseByMonth.keys()).sort().reverse().find((m) => (expenseByMonth.get(m) ?? 0n) > 0n);
    if (latestExpenseMonth) return expenseByMonth.get(latestExpenseMonth) ?? 0n;
    return 100n; // R$ 1,00 de referência: sem dados, todos os valores permanecem 0.
  })();

  const scaleCents = (cents: bigint): number => {
    if (source.mode === "nominal") return Number(cents);
    return Number(divideRound(cents, baseCents, 10000n));
  };

  const rows: BiRow[] = [];
  const monthsSet = new Set<string>();
  for (const tx of transactions) {
    const occurred = new Date(tx.occurredAt);
    if (Number.isNaN(occurred.getTime())) continue;
    const date = occurred.toISOString().slice(0, 10);
    const month = date.slice(0, 7);
    monthsSet.add(month);
    const category = tx.category ?? (tx.categoryId ? categoryById.get(tx.categoryId) ?? null : null);
    const categoryId = category?.id ?? BI_NO_CATEGORY_ID;
    const categorySlug = category?.slug ?? "outros";
    const categoryLabel = category
      ? sanitizeBiLabel(categoryDisplayName(category, locale), "Outros")
      : "";
    const categoryColor =
      category && /^#[0-9a-fA-F]{6}$/.test(category.color ?? "") ? category.color : "#64748b";
    const accountId = tx.accountId && accountById.has(tx.accountId) ? tx.accountId : tx.accountId ? tx.accountId : BI_NO_ACCOUNT_ID;
    const accountAlias = tx.accountId ? aliasById.get(tx.accountId) ?? "" : "";
    const scope = effectiveTransactionScope({
      type: tx.type,
      scope: tx.scope ?? null,
      isReimbursable: tx.isReimbursable ?? false,
      categorySlug,
      paymentMethod: tx.paymentMethod ?? null,
    });
    const value = Math.max(0, scaleCents(moneyToCentsBigInt(Math.abs(Number(tx.amount) || 0))));
    const nature = classifyBiNature(tx.type, categorySlug, tx.paymentMethod ?? null);
    rows.push({
      id: tx.id,
      month,
      date,
      type: tx.type,
      scope,
      value: Number.isSafeInteger(value) ? value : 0,
      categoryId,
      categorySlug,
      categoryLabel,
      categoryColor,
      accountId,
      accountAlias: accountAlias.slice(0, 40),
      paymentMethod: tx.paymentMethod ? String(tx.paymentMethod).slice(0, 24) : null,
      nature,
      label: sanitizeBiLabel(tx.description, "Lançamento"),
      manualAmountOverride: Boolean(tx.manualAmountOverride),
      manualTypeOverride: Boolean(tx.manualTypeOverride),
      crossAccountTransfer: tx.type === "TRANSFER" && Boolean(tx.transferGroupId),
      reimbursable:
        scope === "PROFESSIONAL" && (tx.type === "EXPENSE" || tx.isReimbursable === true),
      status: tx.reimbursementStatus ?? "NONE",
    });
  }
  rows.sort((a, b) => b.date.localeCompare(a.date) || a.id.localeCompare(b.id));

  const categories: BiCategory[] = source.categories.map((category) => ({
    id: category.id,
    slug: category.slug,
    label: sanitizeBiLabel(categoryDisplayName(category, locale), "Outros"),
    color: /^#[0-9a-fA-F]{6}$/.test(category.color ?? "") ? category.color : "#64748b",
    kind: category.kind,
  }));

  const accounts: BiAccount[] = source.accounts.map((account, index) => ({
    id: account.id,
    alias: sanitizeBiLabel(account.displayAlias || "", "Conta").slice(0, 40),
    sortOrder: (() => {
      const order = account.sortOrder ?? index + 1;
      return Number.isFinite(order) ? Math.max(0, Math.round(order)) : index + 1;
    })(),
    isActive: account.isActive !== false,
    openingValue: (() => {
      const cents = moneyToCentsBigInt(Number(account.openingBalance ?? 0) || 0);
      const scaled = scaleCents(cents);
      return Number.isSafeInteger(scaled) ? scaled : 0;
    })(),
  }));

  const debts: BiDebt[] = source.debts
    .filter((debt) => debt.isActive !== false)
    .map((debt, index) => {
      const total = debt.totalInstallments ?? null;
      const paid = debt.paidInstallments ?? 0;
      const explicitRemaining =
        total !== null && total > 0 ? Math.max(1, total - Math.max(0, paid)) : null;
      const balance = Math.max(0, Number(debt.outstandingBalance) || 0);
      const installment = Math.max(0, Number(debt.installmentAmount) || 0);
      const monthlyRate = Math.max(0, Math.min(1, Number(debt.monthlyRate) || 0));
      const remainingMonths = estimateRemainingMonths(
        balance,
        monthlyRate,
        installment,
        explicitRemaining,
      );
      return {
        id: debt.id,
        label: `Dívida ${index + 1}`,
        kind: String(debt.kind ?? "OTHER").slice(0, 24),
        monthlyRate: Number(monthlyRate.toFixed(6)),
        totalInstallments: total,
        paidInstallments: Math.max(0, paid),
        remainingMonths,
        balanceValue: Math.max(0, scaleCents(moneyToCentsBigInt(balance))),
        installmentValue: Math.max(0, scaleCents(moneyToCentsBigInt(installment))),
      };
    });

  const months = Array.from(monthsSet).sort().slice(-36);
  if (months.length === 0) months.push(currentMonth);

  const dataset: BiDataset = {
    meta: {
      generatedAt: now.toISOString(),
      mode: source.mode,
      currentMonth,
      months,
      unit: source.mode === "index" ? "indexHundredths" : "cents",
      transactionCount: rows.length,
    },
    categories,
    accounts,
    rows,
    debts,
  };
  return biDatasetSchema.parse(dataset);
}
