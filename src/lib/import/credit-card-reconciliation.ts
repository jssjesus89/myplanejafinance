/**
 * Prova de fechamento de fatura de cartão em centavos BigInt (client-safe).
 *
 * Regra contábil:
 *   comprasLiquidas = soma(saídas EXPENSE) − soma(estornos REFUND)
 *   diferenca       = (comprasLiquidas + encargosDeclarados) − totalDeclarado
 *
 * `TRANSFER` e `INCOME` não entram em compras (transferência é neutra; entrada
 * não é compra de fatura). A tolerância máxima permitida é R$ 0,01 (1 centavo)
 * para arredondamento de IOF; acima disso a fatura é considerada divergente e
 * o wizard aplica política fail-closed.
 */
import { centsBigIntToNumber, moneyToCentsBigInt } from "@/lib/money";
import type { DocumentMetadata } from "@/lib/import/types";
import type { TransactionType } from "@/lib/types";

export const RECONCILIATION_MAX_TOLERANCE_CENTS = 1n;
export const RECONCILIATION_DEFAULT_TOLERANCE_CENTS = 1n;

export type CreditCardReconciliationStatus =
  | "RECONCILED"
  | "MISMATCH"
  | "UNVERIFIABLE";

export type CreditCardReconciliationRow = {
  amount: number;
  type?: TransactionType | string | null;
};

export type CreditCardReconciliationResult = {
  status: CreditCardReconciliationStatus;
  /** Soma das saídas (EXPENSE) em centavos. */
  expensesCents: bigint;
  /** Soma dos estornos (REFUND) em centavos. */
  refundsCents: bigint;
  /** comprasLiquidas = expenses − refunds. */
  purchasesCents: bigint;
  /** Encargos declarados no metadata (nunca plug residual). */
  chargesCents: bigint;
  /** comprasLiquidas + encargos. */
  extractedCents: bigint;
  /** Total da fatura declarado no documento (null quando ausente). */
  declaredCents: bigint | null;
  /** extracted − declared (negativo quando falta valor extraído). */
  differenceCents: bigint | null;
  toleranceCents: bigint;
  purchasesTotal: number;
  chargesTotal: number;
  extractedTotal: number;
  declaredTotal: number | null;
  /** Diferença assinada em reais (null quando não verificável). */
  difference: number | null;
  /** Diferença absoluta em reais (null quando não verificável). */
  differenceAbs: number | null;
  /** true quando há total declarado e a diferença excede a tolerância. */
  mismatchBeyondTolerance: boolean;
};

function nonNegativeBigInt(value: unknown): bigint {
  if (typeof value !== "number" || !Number.isFinite(value) || value <= 0) return 0n;
  return moneyToCentsBigInt(value);
}

function declaredTotalFromMetadata(metadata: DocumentMetadata | null | undefined): number | null {
  const card = metadata?.creditCard;
  if (!card) return null;
  const declared = Object.prototype.hasOwnProperty.call(card, "declaredInvoiceTotal")
    ? card.declaredInvoiceTotal
    : card.invoiceTotal;
  if (typeof declared !== "number" || !Number.isFinite(declared) || declared <= 0) {
    return null;
  }
  return declared;
}

export function computeCreditCardReconciliation(input: {
  rows: CreditCardReconciliationRow[];
  metadata?: DocumentMetadata | null;
  toleranceCents?: bigint;
}): CreditCardReconciliationResult {
  const tolerance =
    input.toleranceCents === undefined
      ? RECONCILIATION_DEFAULT_TOLERANCE_CENTS
      : input.toleranceCents < 0n
        ? 0n
        : input.toleranceCents > RECONCILIATION_MAX_TOLERANCE_CENTS
          ? RECONCILIATION_MAX_TOLERANCE_CENTS
          : input.toleranceCents;

  let expensesCents = 0n;
  let refundsCents = 0n;
  for (const row of input.rows) {
    const numericAmount = Number(row.amount);
    if (!Number.isFinite(numericAmount) || numericAmount === 0) continue;
    const cents = moneyToCentsBigInt(Math.abs(numericAmount));
    if (cents <= 0n) continue;
    const type = row.type ?? "EXPENSE";
    if (type === "EXPENSE") expensesCents += cents;
    else if (type === "REFUND") refundsCents += cents;
  }

  const purchasesCents = expensesCents - refundsCents;
  const chargesCents = nonNegativeBigInt(input.metadata?.creditCard?.chargesAmount);
  const extractedCents = purchasesCents + chargesCents;
  const declaredRaw = declaredTotalFromMetadata(input.metadata);
  const declaredCents = declaredRaw === null ? null : moneyToCentsBigInt(declaredRaw);
  const differenceCents = declaredCents === null ? null : extractedCents - declaredCents;
  const absDifference = differenceCents === null ? null : differenceCents < 0n ? -differenceCents : differenceCents;
  const status: CreditCardReconciliationStatus =
    declaredCents === null || absDifference === null
      ? "UNVERIFIABLE"
      : absDifference <= tolerance
        ? "RECONCILED"
        : "MISMATCH";

  return {
    status,
    expensesCents,
    refundsCents,
    purchasesCents,
    chargesCents,
    extractedCents,
    declaredCents,
    differenceCents,
    toleranceCents: tolerance,
    purchasesTotal: centsBigIntToNumber(purchasesCents),
    chargesTotal: centsBigIntToNumber(chargesCents),
    extractedTotal: centsBigIntToNumber(extractedCents),
    declaredTotal: declaredCents === null ? null : centsBigIntToNumber(declaredCents),
    difference: differenceCents === null ? null : centsBigIntToNumber(differenceCents),
    differenceAbs: absDifference === null ? null : centsBigIntToNumber(absDifference),
    mismatchBeyondTolerance: status === "MISMATCH",
  };
}
