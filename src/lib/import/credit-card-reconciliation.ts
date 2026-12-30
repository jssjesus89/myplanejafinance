/**
 * Prova de fechamento de fatura de cartão em centavos BigInt (client-safe).
 *
 * Nível 1 — subtotal de compras do ciclo:
 *   soma(compras EXPENSE) - soma(estornos REFUND) == Lançamentos no cartão/atuais
 *
 * Nível 2 — total desta fatura:
 *   saldo financiado + lançamentos líquidos + encargos reais == Total desta fatura
 *
 * Encargos vêm exclusivamente do metadata (`chargesAmount`, extraído da seção
 * real de encargos da fatura — nunca por resíduo `total - compras`). Linhas
 * marcadas como `statementCharge` não entram no subtotal de compras.
 *
 * `TRANSFER` e `INCOME` não entram em compras. A tolerância máxima permitida é
 * R$ 0,01 (1 centavo) para arredondamento de IOF; acima disso a prova é
 * considerada divergente e o wizard aplica política fail-closed.
 *
 * As provas bônus (próximas faturas x limite utilizado x limite total) são
 * exclusivamente informativas e nunca alteram despesas do mês.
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

/** Status estruturado por bloco de prova. */
export type CreditCardProofStatus = "OK" | "DIVERGENTE" | "NAO_DECLARADO";

export type CreditCardReconciliationRow = {
  amount: number;
  type?: TransactionType | string | null;
  /** Linha gerada da seção real de encargos (fora do subtotal de compras). */
  statementCharge?: boolean;
};

export type CreditCardProofBlock = {
  status: CreditCardProofStatus;
  calculatedCents: bigint | null;
  declaredCents: bigint | null;
  /** calculated - declared (negativo quando falta valor extraído). */
  differenceCents: bigint | null;
  toleranceCents: bigint;
  calculatedTotal: number | null;
  declaredTotal: number | null;
  difference: number | null;
  differenceAbs: number | null;
};

export type CreditCardBonusProofs = {
  /** Próxima fatura + Demais faturas == Total para próximas faturas. */
  nextInvoices: CreditCardProofBlock;
  /** Lançamentos no cartão + Total próximas faturas == Limite utilizado. */
  limitUsage: CreditCardProofBlock;
  /** Limite utilizado + Limite disponível == Limite total. */
  limitTotal: CreditCardProofBlock;
};

export type CreditCardReconciliationResult = {
  /** Status legado/agregado (RECONCILED | MISMATCH | UNVERIFIABLE). */
  status: CreditCardReconciliationStatus;
  /** Status agregado no vocabulário OK / DIVERGENTE / NAO_DECLARADO. */
  overallStatus: CreditCardProofStatus;
  /** Resultado do Nível 1 (subtotal de compras). */
  level1: CreditCardProofBlock;
  /** Resultado do Nível 2 (total da fatura). */
  level2: CreditCardProofBlock;
  /** Provas bônus informativas (não alteram despesas). */
  bonus: CreditCardBonusProofs;
  /** Soma das saídas (EXPENSE de compras) em centavos. */
  expensesCents: bigint;
  /** Soma dos estornos (REFUND) em centavos. */
  refundsCents: bigint;
  /** comprasLiquidas = expenses - refunds. */
  purchasesCents: bigint;
  /** Encargos reais declarados no metadata (nunca plug residual). */
  chargesCents: bigint;
  /** Saldo financiado declarado (0 quando ausente). */
  financedCents: bigint;
  /** calculatedInvoice = financed + purchases + charges. */
  extractedCents: bigint;
  /** Total da fatura declarado no documento (null quando ausente). */
  declaredCents: bigint | null;
  /** extracted - declared (negativo quando falta valor extraído). */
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

function optionalMoney(value: unknown, options?: { allowZero?: boolean }): number | null {
  if (typeof value !== "number" || !Number.isFinite(value)) return null;
  if (value < 0) return null;
  if (value === 0 && !options?.allowZero) return null;
  return value;
}

function declaredInvoiceFromMetadata(
  metadata: DocumentMetadata | null | undefined,
): number | null {
  const card = metadata?.creditCard;
  if (!card) return null;
  const declared = Object.prototype.hasOwnProperty.call(card, "declaredInvoiceTotal")
    ? card.declaredInvoiceTotal
    : card.invoiceTotal;
  return optionalMoney(declared);
}

function proofFromCents(
  calculatedCents: bigint | null,
  declaredCents: bigint | null,
  tolerance: bigint,
): CreditCardProofBlock {
  if (calculatedCents === null || declaredCents === null) {
    return {
      status: "NAO_DECLARADO",
      calculatedCents,
      declaredCents,
      differenceCents: null,
      toleranceCents: tolerance,
      calculatedTotal: calculatedCents === null ? null : centsBigIntToNumber(calculatedCents),
      declaredTotal: declaredCents === null ? null : centsBigIntToNumber(declaredCents),
      difference: null,
      differenceAbs: null,
    };
  }
  const differenceCents = calculatedCents - declaredCents;
  const differenceAbsCents =
    differenceCents < 0n ? -differenceCents : differenceCents;
  return {
    status: differenceAbsCents <= tolerance ? "OK" : "DIVERGENTE",
    calculatedCents,
    declaredCents,
    differenceCents,
    toleranceCents: tolerance,
    calculatedTotal: centsBigIntToNumber(calculatedCents),
    declaredTotal: centsBigIntToNumber(declaredCents),
    difference: centsBigIntToNumber(differenceCents),
    differenceAbs: centsBigIntToNumber(differenceAbsCents),
  };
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
    if (row.statementCharge) continue;
    const numericAmount = Number(row.amount);
    if (!Number.isFinite(numericAmount) || numericAmount === 0) continue;
    const cents = moneyToCentsBigInt(Math.abs(numericAmount));
    if (cents <= 0n) continue;
    const type = row.type ?? "EXPENSE";
    if (type === "EXPENSE") expensesCents += cents;
    else if (type === "REFUND") refundsCents += cents;
  }

  const card = input.metadata?.creditCard;
  const purchasesCents = expensesCents - refundsCents;
  const chargesCents = nonNegativeBigInt(card?.chargesAmount);
  const financedCents = nonNegativeBigInt(card?.financedBalance);
  const extractedCents = financedCents + purchasesCents + chargesCents;

  // Nível 1 — subtotal de compras do ciclo.
  const declaredPurchasesRaw = optionalMoney(card?.declaredPurchasesTotal, {
    allowZero: true,
  });
  const declaredPurchasesCents =
    declaredPurchasesRaw === null ? null : moneyToCentsBigInt(declaredPurchasesRaw);
  const level1 = proofFromCents(purchasesCents, declaredPurchasesCents, tolerance);

  // Nível 2 — total desta fatura.
  const declaredInvoiceRaw = declaredInvoiceFromMetadata(input.metadata);
  const declaredCents =
    declaredInvoiceRaw === null ? null : moneyToCentsBigInt(declaredInvoiceRaw);
  const level2 = proofFromCents(extractedCents, declaredCents, tolerance);

  // Provas bônus — apenas informativas.
  const nextInvoiceRaw = optionalMoney(card?.nextInvoiceAmount, { allowZero: true });
  const otherInvoicesRaw = optionalMoney(card?.otherInvoicesAmount, { allowZero: true });
  const futureTotalRaw = optionalMoney(card?.futureInstallmentsTotal, { allowZero: true });
  const nextInvoices =
    nextInvoiceRaw !== null && otherInvoicesRaw !== null && futureTotalRaw !== null
      ? proofFromCents(
          moneyToCentsBigInt(nextInvoiceRaw) + moneyToCentsBigInt(otherInvoicesRaw),
          moneyToCentsBigInt(futureTotalRaw),
          tolerance,
        )
      : proofFromCents(null, null, tolerance);

  const declaredPurchasesForUsage = optionalMoney(card?.declaredPurchasesTotal, {
    allowZero: true,
  });
  const limitUsedRaw = optionalMoney(card?.creditLimitUsed, { allowZero: true });
  const limitUsageBase =
    declaredPurchasesForUsage !== null
      ? moneyToCentsBigInt(declaredPurchasesForUsage)
      : purchasesCents;
  const limitUsage =
    futureTotalRaw !== null && limitUsedRaw !== null
      ? proofFromCents(
          limitUsageBase + moneyToCentsBigInt(futureTotalRaw),
          moneyToCentsBigInt(limitUsedRaw),
          tolerance,
        )
      : proofFromCents(null, null, tolerance);

  const limitAvailableRaw = optionalMoney(card?.creditLimitAvailable, { allowZero: true });
  const limitTotalRaw = optionalMoney(card?.creditLimitTotal, { allowZero: true });
  const limitTotal =
    limitUsedRaw !== null && limitAvailableRaw !== null && limitTotalRaw !== null
      ? proofFromCents(
          moneyToCentsBigInt(limitUsedRaw) + moneyToCentsBigInt(limitAvailableRaw),
          moneyToCentsBigInt(limitTotalRaw),
          tolerance,
        )
      : proofFromCents(null, null, tolerance);

  const declaredBlocks = [level1, level2].filter((block) => block.status !== "NAO_DECLARADO");
  const overallStatus: CreditCardProofStatus =
    declaredBlocks.length === 0
      ? "NAO_DECLARADO"
      : declaredBlocks.some((block) => block.status === "DIVERGENTE")
        ? "DIVERGENTE"
        : "OK";
  const status: CreditCardReconciliationStatus =
    overallStatus === "OK"
      ? "RECONCILED"
      : overallStatus === "DIVERGENTE"
        ? "MISMATCH"
        : "UNVERIFIABLE";

  const differenceCents = level2.differenceCents;
  const differenceAbs =
    differenceCents === null
      ? null
      : centsBigIntToNumber(differenceCents < 0n ? -differenceCents : differenceCents);

  return {
    status,
    overallStatus,
    level1,
    level2,
    bonus: { nextInvoices, limitUsage, limitTotal },
    expensesCents,
    refundsCents,
    purchasesCents,
    chargesCents,
    financedCents,
    extractedCents,
    declaredCents,
    differenceCents,
    toleranceCents: tolerance,
    purchasesTotal: centsBigIntToNumber(purchasesCents),
    chargesTotal: centsBigIntToNumber(chargesCents),
    extractedTotal: centsBigIntToNumber(extractedCents),
    declaredTotal: declaredCents === null ? null : centsBigIntToNumber(declaredCents),
    difference: differenceCents === null ? null : centsBigIntToNumber(differenceCents),
    differenceAbs,
    mismatchBeyondTolerance: status === "MISMATCH",
  };
}
