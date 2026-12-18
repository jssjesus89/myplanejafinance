/**
 * Fonte única de verdade para a semântica de cores de valores monetários.
 *
 * Verde (in)      → entrada / receita / positivo
 * Vermelho (out)  → saída / despesa / débito / negativo
 * Azul (transfer) → transferência / compensação neutra
 * Cinza (neutral) → zero / informativo
 */
import type { PayslipItemKind, TransactionType } from "@/lib/types";

export type AmountTone = "in" | "out" | "transfer" | "neutral";
export type AmountMode = "signed" | "cashflow" | "debt" | "informative";

export const FINANCE_CHART_COLORS = {
  income: "#059669",
  expense: "#dc2626",
  transfer: "#2563eb",
  neutral: "#64748b",
} as const;

export type ResolveAmountToneInput = {
  value: number;
  transactionType?: TransactionType | string | null;
  payslipItemKind?: PayslipItemKind | string | null;
  mode?: AmountMode;
};

export function resolveAmountTone(input: ResolveAmountToneInput): AmountTone {
  const mode: AmountMode = input.mode ?? "signed";
  const value = Number.isFinite(input.value) ? input.value : 0;

  if (mode === "informative" || input.payslipItemKind === "INFO") return "neutral";
  if (input.transactionType === "TRANSFER" || input.payslipItemKind === "TRANSFER") {
    return "transfer";
  }
  if (Math.abs(value) < 0.005) return "neutral";
  if (mode === "debt") return value > 0 ? "out" : "neutral";
  if (
    input.transactionType === "INCOME" ||
    input.transactionType === "REFUND" ||
    input.payslipItemKind === "EARNING"
  ) {
    return "in";
  }
  if (input.transactionType === "EXPENSE" || input.payslipItemKind === "DEDUCTION") {
    return "out";
  }
  return value > 0 ? "in" : value < 0 ? "out" : "neutral";
}

/** Prefixo visual determinístico por tom (acessível para daltônicos). */
export function amountTonePrefix(tone: AmountTone): string {
  if (tone === "in") return "+";
  if (tone === "out") return "−";
  if (tone === "transfer") return "⇄";
  return "";
}

export function isZeroAmount(value: number): boolean {
  return Math.abs(Number.isFinite(value) ? value : 0) < 0.005;
}
