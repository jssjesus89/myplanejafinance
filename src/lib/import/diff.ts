/**
 * Motor puro de detecção de diferenças de importação (client-safe types,
 * server-side logic). Sem I/O, sem banco, sem PII.
 *
 * Nível 1 (identidade do documento): o `contentHash` é calculado no navegador
 * e consultado no `ImportBatch`. Nível 2: os lançamentos novos são pareados
 * 1-para-1 (por índice de ocorrência) contra os já persistidos, produzindo:
 * - `UNCHANGED`: mesmos campos de origem (fingerprint limpo + parcelas +
 *   forma de pagamento) — ignorado automaticamente;
 * - `DIFF_FOUND`: mesmo lançamento correlacionado, com divergência em ao menos
 *   um campo de origem;
 * - `NEW`: sem correspondência — inserido normalmente.
 *
 * A correlação é determinística e nunca colapsa duas ocorrências legítimas
 * idênticas no mesmo dia: cada transação existente é usada no máximo uma vez.
 */
import { fingerprint } from "@/lib/crypto";
import { normalizePaymentMethod } from "@/lib/finance/payment-method";
import { effectiveTransactionScope } from "@/lib/finance/scope";
import type {
  DuplicateConfidence,
  DuplicateInstitutionRule,
  DuplicateReason,
} from "@/lib/transactions/duplicates";
import type {
  ImportDocumentType,
  PaymentMethod,
  ReimbursementStatus,
  TransactionScope,
  TransactionType,
} from "@/lib/types";

export type ImportDiffStatus = "UNCHANGED" | "DIFF_FOUND" | "NEW";
export type ImportDocumentStatus =
  | "NEW_DOCUMENT"
  | "IDENTICAL_DOCUMENT"
  | "DOCUMENT_WITH_DIFFS";
export type ImportResolutionAction = "KEEP_EXISTING" | "REPLACE" | "CREATE_NEW";

export const DESCRIPTION_SIMILAR_THRESHOLD = 0.72;
export const DATE_WINDOW_DAYS = 2;

export type FinancingContractSnapshot = {
  payoffBalance: number | null;
  onTimeBalance: number | null;
  installment: number | null;
  totalInstallments: number | null;
  paidInstallments: number | null;
  system: "PRICE" | "SAC" | null;
  cetMonthly: number | null;
  cetAnnual: number | null;
};

export const FINANCING_CONTRACT_FIELDS = [
  "payoffBalance",
  "onTimeBalance",
  "installment",
  "totalInstallments",
  "paidInstallments",
  "system",
  "cetMonthly",
  "cetAnnual",
] as const;

/** Snapshot público (before/after) de um lançamento no diff. */
export type DiffTransactionSnapshot = {
  date: string;
  occurredAt: string;
  description: string;
  amount: number;
  cleanFingerprint: string;
  installmentCurrent: number | null;
  installmentTotal: number | null;
  paymentMethod: PaymentMethod | null;
  // Campos de contrato de financiamento (presentes quando aplicável).
  payoffBalance?: number | null;
  onTimeBalance?: number | null;
  installment?: number | null;
  totalInstallments?: number | null;
  paidInstallments?: number | null;
  system?: "PRICE" | "SAC" | null;
  cetMonthly?: number | null;
  cetAnnual?: number | null;
};

export type DiffNewItem = {
  /** Índice original em `rows` (para `resolutions[].rowIndex`). */
  rowIndex: number;
  date: string;
  occurredAt?: string;
  description: string;
  amount: number;
  type: TransactionType;
  installmentCurrent?: number | null;
  installmentTotal?: number | null;
  paymentMethod?: PaymentMethod | null;
  /** Contexto para CREDIT_CARD (competência da fatura) e PAYSLIP. */
  referenceMonth?: string | null;
  payslipCode?: string | null;
  payslipReferenceMonth?: string | null;
  payslipKind?: string | null;
};

export type DiffExistingTransaction = {
  id: string;
  date: string;
  occurredAt: string;
  description: string;
  amount: number;
  type: TransactionType | string;
  installmentCurrent?: number | null;
  installmentTotal?: number | null;
  paymentMethod?: PaymentMethod | null;
  updatedAt: string;
  accountId?: string | null;
  statementId?: string | null;
  payslipId?: string | null;
  transferGroupId?: string | null;
  referenceMonth?: string | null;
  payslipKind?: string | null;
  rubricCode?: string | null;
  categoryId?: string | null;
  scope?: TransactionScope | string | null;
  isReimbursable?: boolean | null;
  reimbursementStatus?: ReimbursementStatus | string | null;
  merchant?: string | null;
  notes?: string | null;
  /** Override manual do tipo: a substituição assistida nunca troca o tipo. */
  manualTypeOverride?: boolean | null;
  /** Valor ajustado manualmente: exibido como indicador no diff. */
  manualAmountOverride?: boolean | null;
};

export type RefundPocketImpact = {
  previousAmount: number;
  newAmount: number;
  delta: number;
  currentPocketBalance?: number | null;
  projectedPocketBalance?: number | null;
};

export type ImportDuplicateMatch = {
  id: string;
  occurredAt: string;
  amount: number;
  description: string;
  categoryId?: string | null;
  accountAlias: string | null;
  paymentMethod: PaymentMethod | null;
  isReconciled: boolean;
  reimbursementStatus: ReimbursementStatus | string | null;
  createdAt: string;
  confidence: DuplicateConfidence;
  institutionRule: DuplicateInstitutionRule;
  reasons: DuplicateReason[];
};

export type ImportDiffItem = {
  rowIndex: number;
  status: ImportDiffStatus;
  existingTransactionId: string | null;
  expectedUpdatedAt: string | null;
  before: DiffTransactionSnapshot | null;
  after: DiffTransactionSnapshot;
  diffFields: string[];
  preservesManualEdits: boolean;
  /** `type` foi ajustado manualmente pelo usuário e não será revertido automaticamente. */
  preservesManualType: boolean;
  /** Valor existente foi ajustado manualmente pelo usuário (indicador de origem). */
  preservesManualAmount: boolean;
  affectsRefundPocket: boolean;
  affectsReconciliation: boolean;
  provisionalBlocked: boolean;
  refundPocketImpact?: RefundPocketImpact | null;
  /** Duplicidade suspeita por data + valor + instituição (mesmo quando status = NEW). */
  isDuplicateSuspect?: boolean;
  duplicateConfidence?: DuplicateConfidence | null;
  duplicateInstitutionRule?: DuplicateInstitutionRule | null;
  duplicateReasons?: DuplicateReason[];
  duplicateMatches?: ImportDuplicateMatch[];
  /** Linha repetida dentro do próprio lote enviado (ocorrência posterior). */
  isIntraBatchDuplicate?: boolean;
  intraBatchDuplicateOfRowIndex?: number | null;
};

export type ImportDuplicateSummary = {
  total: number;
  highCount: number;
  mediumCount: number;
  sanitizedCollisionCount: number;
  intraBatchCount: number;
};

export type ImportDiffCounts = {
  total: number;
  newCount: number;
  unchangedCount: number;
  diffCount: number;
};

export type ImportMetadataDiffEntry = {
  field: string;
  before: number | string | boolean | null;
  after: number | string | boolean | null;
  kind: "money" | "rate" | "number" | "boolean" | "text";
};

export const roundDiffMoney = (value: number) =>
  Number((Number.isFinite(value) ? value : 0).toFixed(2));

function toDateOnly(value: string): string {
  const match = String(value ?? "").match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (match) return `${match[1]}-${match[2]}-${match[3]}`;
  const parsed = Date.parse(String(value ?? ""));
  if (!Number.isFinite(parsed)) return "";
  return new Date(parsed).toISOString().slice(0, 10);
}

function toIsoOccurredAt(dateOrOccurredAt: string): string {
  const raw = String(dateOrOccurredAt ?? "");
  if (/^\d{4}-\d{2}-\d{2}$/.test(raw)) return `${raw}T12:00:00.000Z`;
  const parsed = Date.parse(raw);
  return Number.isFinite(parsed) ? new Date(parsed).toISOString() : `${toDateOnly(raw)}T12:00:00.000Z`;
}

export function dayEpoch(dateOrOccurredAt: string): number | null {
  const date = toDateOnly(dateOrOccurredAt);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return null;
  return Date.UTC(Number(date.slice(0, 4)), Number(date.slice(5, 7)) - 1, Number(date.slice(8, 10))) / 86_400_000;
}

export function diffDays(a: string, b: string): number {
  const left = dayEpoch(a);
  const right = dayEpoch(b);
  if (left === null || right === null) return Number.POSITIVE_INFINITY;
  return Math.abs(left - right);
}

/** Fingerprint canônico do lançamento limpo (data + valor + descrição limpa). */
export function cleanFingerprintFor(date: string, amount: number, description: string): string {
  return fingerprint([toDateOnly(date), Number(amount).toFixed(2), description]);
}

export function normalizeDiffText(value: string): string {
  return String(value ?? "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function bigramDice(a: string, b: string): number {
  if (a.length < 2 || b.length < 2) return a === b ? 1 : 0;
  const grams = new Map<string, number>();
  for (let index = 0; index < a.length - 1; index += 1) {
    const gram = a.slice(index, index + 2);
    grams.set(gram, (grams.get(gram) ?? 0) + 1);
  }
  let overlap = 0;
  for (let index = 0; index < b.length - 1; index += 1) {
    const gram = b.slice(index, index + 2);
    const count = grams.get(gram) ?? 0;
    if (count > 0) {
      overlap += 1;
      grams.set(gram, count - 1);
    }
  }
  return (2 * overlap) / (a.length - 1 + (b.length - 1));
}

/**
 * Similaridade determinística entre descrições limpas normalizadas (0..1).
 * Combina contenção, Jaccard de tokens e Dice de bigramas.
 */
export function descriptionSimilarity(aRaw: string, bRaw: string): number {
  const a = normalizeDiffText(aRaw);
  const b = normalizeDiffText(bRaw);
  if (!a || !b) return 0;
  if (a === b) return 1;
  const minLength = Math.min(a.length, b.length);
  const maxLength = Math.max(a.length, b.length);
  if (minLength >= 4 && (a.includes(b) || b.includes(a))) {
    return Math.max(0.8, (minLength / maxLength) * 0.95);
  }
  const tokensA = a.split(" ").filter((token) => token.length >= 2);
  const tokensB = b.split(" ").filter((token) => token.length >= 2);
  let jaccard = 0;
  if (tokensA.length > 0 && tokensB.length > 0) {
    const setA = new Set(tokensA);
    const setB = new Set(tokensB);
    let intersection = 0;
    for (const token of setA) if (setB.has(token)) intersection += 1;
    const union = new Set([...tokensA, ...tokensB]).size;
    jaccard = union > 0 ? intersection / union : 0;
  }
  return Math.max(bigramDice(a, b), jaccard);
}

export function amountsEqual(a: number, b: number): boolean {
  return Math.round(Number(a) * 100) === Math.round(Number(b) * 100);
}

export function transactionCleanFingerprint(input: {
  date?: string;
  occurredAt?: string;
  amount: number;
  description: string;
}): string {
  return cleanFingerprintFor(input.date ?? input.occurredAt ?? "", input.amount, input.description);
}

export function extractRubricCode(description: string): string | null {
  const match = String(description ?? "").trim().match(/^(\d{4})\b/);
  return match ? match[1] : null;
}

export function snapshotFromNewItem(item: DiffNewItem): DiffTransactionSnapshot {
  const date = toDateOnly(item.date);
  return {
    date,
    occurredAt: toIsoOccurredAt(item.occurredAt ?? item.date),
    description: item.description,
    amount: roundDiffMoney(item.amount),
    cleanFingerprint: cleanFingerprintFor(date, item.amount, item.description),
    installmentCurrent: item.installmentCurrent ?? null,
    installmentTotal: item.installmentTotal ?? null,
    paymentMethod: normalizePaymentMethod(item.paymentMethod) ?? null,
  };
}

export function snapshotFromExisting(existing: DiffExistingTransaction): DiffTransactionSnapshot {
  const date = toDateOnly(existing.date || existing.occurredAt);
  return {
    date,
    occurredAt: toIsoOccurredAt(existing.occurredAt || existing.date),
    description: existing.description,
    amount: roundDiffMoney(existing.amount),
    cleanFingerprint: cleanFingerprintFor(date, existing.amount, existing.description),
    installmentCurrent: existing.installmentCurrent ?? null,
    installmentTotal: existing.installmentTotal ?? null,
    paymentMethod: normalizePaymentMethod(existing.paymentMethod) ?? null,
  };
}

/** Campos de origem divergentes entre dois snapshots (ordem estável). */
export function diffSourceFields(
  before: DiffTransactionSnapshot,
  after: DiffTransactionSnapshot,
): string[] {
  const fields: string[] = [];
  if (before.date !== after.date) fields.push("date");
  if (!amountsEqual(before.amount, after.amount)) fields.push("amount");
  if (before.description !== after.description) fields.push("description");
  if ((before.installmentCurrent ?? null) !== (after.installmentCurrent ?? null)) {
    fields.push("installmentCurrent");
  }
  if ((before.installmentTotal ?? null) !== (after.installmentTotal ?? null)) {
    fields.push("installmentTotal");
  }
  if ((before.paymentMethod ?? null) !== (after.paymentMethod ?? null)) {
    fields.push("paymentMethod");
  }
  return fields;
}

type PairRule<TNew, TEx> = (newItem: TNew, existing: TEx) => number | null;

/**
 * Pareamento global determinístico 1-para-1. Cada item novo e cada existente
 * são usados no máximo uma vez; empates respeitam a ordem de ocorrência
 * (índice do novo, depois índice do existente).
 */
function pairOneToOne<TNew extends { rowIndex: number }, TEx>(
  newItems: TNew[],
  existing: TEx[],
  rule: PairRule<TNew, TEx>,
): Map<number, { existing: TEx; score: number; existingIndex: number }> {
  type Candidate = { ni: number; ei: number; score: number };
  const candidates: Candidate[] = [];
  for (let ni = 0; ni < newItems.length; ni += 1) {
    for (let ei = 0; ei < existing.length; ei += 1) {
      const score = rule(newItems[ni], existing[ei]);
      if (score !== null && Number.isFinite(score)) {
        candidates.push({ ni, ei, score });
      }
    }
  }
  candidates.sort((a, b) => b.score - a.score || a.ni - b.ni || a.ei - b.ei);
  const usedNew = new Set<number>();
  const usedExisting = new Set<number>();
  const matches = new Map<number, { existing: TEx; score: number; existingIndex: number }>();
  for (const candidate of candidates) {
    if (usedNew.has(candidate.ni) || usedExisting.has(candidate.ei)) continue;
    usedNew.add(candidate.ni);
    usedExisting.add(candidate.ei);
    matches.set(newItems[candidate.ni].rowIndex, {
      existing: existing[candidate.ei],
      score: candidate.score,
      existingIndex: candidate.ei,
    });
  }
  return matches;
}

export function correlateBankStatementItems(
  newItems: DiffNewItem[],
  existing: DiffExistingTransaction[],
  options?: { accountId?: string | null },
): Map<number, DiffExistingTransaction> {
  const accountId = options?.accountId ?? null;
  const candidates = accountId
    ? existing.filter((tx) => tx.accountId === accountId)
    : existing.slice();
  const pairs = pairOneToOne(
    newItems,
    candidates,
    (newItem, tx) => {
      const method = normalizePaymentMethod(tx.paymentMethod);
      if (method === "CREDIT_CARD" || method === "PAYROLL") return null;
      const before = snapshotFromExisting(tx);
      const after = snapshotFromNewItem(newItem);
      const normalizedOld = normalizeDiffText(before.description);
      const normalizedNew = normalizeDiffText(after.description);
      const similarity = descriptionSimilarity(before.description, after.description);
      const similarDescription =
        normalizedOld === normalizedNew || similarity >= DESCRIPTION_SIMILAR_THRESHOLD;
      const sameDate = diffDays(before.date, after.date) === 0;
      const withinWindow = diffDays(before.date, after.date) <= DATE_WINDOW_DAYS;
      const sameAmount = amountsEqual(before.amount, after.amount);
      if (before.cleanFingerprint === after.cleanFingerprint) return 100;
      // (a) mesma data + descrição normalizada similar (com ou sem ajuste de valor).
      if (sameDate && similarDescription) {
        return 82 + similarity * 10 + (sameAmount ? 2 : 0);
      }
      // (b) janela de ±2 dias + valor exato (cobre também ajuste de data).
      if (withinWindow && sameAmount) {
        const distance = diffDays(before.date, after.date);
        return 72 + (DATE_WINDOW_DAYS - distance) * 3 + similarity * 5;
      }
      return null;
    },
  );
  const result = new Map<number, DiffExistingTransaction>();
  for (const item of newItems) {
    const match = pairs.get(item.rowIndex);
    if (match) result.set(item.rowIndex, match.existing);
  }
  return result;
}

export function correlateCreditCardItems(
  newItems: DiffNewItem[],
  existing: DiffExistingTransaction[],
  options?: { referenceMonth?: string | null },
): Map<number, DiffExistingTransaction> {
  const referenceMonth = options?.referenceMonth ?? null;
  const candidates = existing.filter((tx) => {
    if (!referenceMonth) return true;
    if (tx.referenceMonth) return tx.referenceMonth === referenceMonth;
    return true;
  });
  const pairs = pairOneToOne(
    newItems,
    candidates,
    (newItem, tx) => {
      const expectedMonth = referenceMonth ?? newItem.referenceMonth ?? null;
      if (expectedMonth && tx.referenceMonth && tx.referenceMonth !== expectedMonth) return null;
      const before = snapshotFromExisting(tx);
      const after = snapshotFromNewItem(newItem);
      if (before.cleanFingerprint === after.cleanFingerprint) return 100;
      const sameInstallment =
        (before.installmentCurrent ?? null) === (after.installmentCurrent ?? null) &&
        (before.installmentTotal ?? null) === (after.installmentTotal ?? null);
      if (!sameInstallment) return null;
      const normalizedOld = normalizeDiffText(before.description);
      const normalizedNew = normalizeDiffText(after.description);
      const similarity = descriptionSimilarity(before.description, after.description);
      const sameAmount = amountsEqual(before.amount, after.amount);
      if (normalizedOld === normalizedNew) {
        return 92 + (sameAmount ? 4 : 0);
      }
      if (similarity >= 0.55) {
        return 82 + similarity * 10 + (sameAmount ? 2 : 0);
      }
      // Estabelecimento reescrito no mesmo ciclo/parcela + mesmo valor exato.
      if (sameAmount && similarity >= 0.2) {
        return 70 + similarity * 10;
      }
      return null;
    },
  );
  const result = new Map<number, DiffExistingTransaction>();
  for (const item of newItems) {
    const match = pairs.get(item.rowIndex);
    if (match) result.set(item.rowIndex, match.existing);
  }
  return result;
}

export function correlatePayslipItems(
  newItems: DiffNewItem[],
  existing: DiffExistingTransaction[],
  options?: {
    referenceMonth?: string | null;
    kind?: string | null;
    existingDefinitive?: boolean;
    newProvisional?: boolean;
  },
): Map<number, DiffExistingTransaction> {
  const referenceMonth = options?.referenceMonth ?? null;
  const kind = options?.kind ?? null;
  const candidates = existing.filter((tx) => {
    if (referenceMonth && tx.referenceMonth && tx.referenceMonth !== referenceMonth) return false;
    if (kind && tx.payslipKind && tx.payslipKind !== kind) return false;
    return true;
  });
  const pairs = pairOneToOne(
    newItems,
    candidates,
    (newItem, tx) => {
      const before = snapshotFromExisting(tx);
      const after = snapshotFromNewItem(newItem);
      if (before.cleanFingerprint === after.cleanFingerprint) return 100;
      const codeNew = (newItem.payslipCode ?? extractRubricCode(newItem.description) ?? "")
        .trim()
        .toLowerCase();
      const codeOld = (tx.rubricCode ?? extractRubricCode(tx.description) ?? "")
        .trim()
        .toLowerCase();
      if (codeNew && codeOld) {
        return codeNew === codeOld ? 100 : null;
      }
      const normalizedOld = normalizeDiffText(before.description);
      const normalizedNew = normalizeDiffText(after.description);
      if (normalizedOld && normalizedOld === normalizedNew) return 85;
      return null;
    },
  );
  const result = new Map<number, DiffExistingTransaction>();
  for (const item of newItems) {
    const match = pairs.get(item.rowIndex);
    if (match) result.set(item.rowIndex, match.existing);
  }
  return result;
}

/** Regra genérica (OTHER_EXPENSE e fallback de financiamento). */
export function correlateLooseItems(
  newItems: DiffNewItem[],
  existing: DiffExistingTransaction[],
): Map<number, DiffExistingTransaction> {
  const pairs = pairOneToOne(newItems, existing, (newItem, tx) => {
    const before = snapshotFromExisting(tx);
    const after = snapshotFromNewItem(newItem);
    if (before.cleanFingerprint === after.cleanFingerprint) return 100;
    const distance = diffDays(before.date, after.date);
    if (distance > DATE_WINDOW_DAYS) return null;
    const normalizedOld = normalizeDiffText(before.description);
    const normalizedNew = normalizeDiffText(after.description);
    const similarity = descriptionSimilarity(before.description, after.description);
    const sameDate = distance === 0;
    const sameAmount = amountsEqual(before.amount, after.amount);
    const sameDescription = normalizedOld === normalizedNew;
    if (sameDate && sameDescription) return sameAmount ? 96 : 92;
    if (sameDate && similarity >= DESCRIPTION_SIMILAR_THRESHOLD) {
      return 84 + similarity * 10 + (sameAmount ? 2 : 0);
    }
    if (sameDate && sameAmount) return 82;
    if (sameAmount) return 76 + (DATE_WINDOW_DAYS - distance) * 3 + similarity * 4;
    if (similarity >= DESCRIPTION_SIMILAR_THRESHOLD) return 72 + similarity * 10;
    return null;
  });
  const result = new Map<number, DiffExistingTransaction>();
  for (const item of newItems) {
    const match = pairs.get(item.rowIndex);
    if (match) result.set(item.rowIndex, match.existing);
  }
  return result;
}

export type CorrelateImportItemsOptions = {
  documentType: ImportDocumentType;
  existingTransactions: DiffExistingTransaction[];
  accountId?: string | null;
  referenceMonth?: string | null;
  payslip?: {
    referenceMonth?: string | null;
    kind?: string | null;
    existingDefinitive?: boolean;
    newProvisional?: boolean;
  } | null;
  financingContract?: {
    before: FinancingContractSnapshot | null;
    after: FinancingContractSnapshot | null;
    updatedAt?: string | null;
  } | null;
  /** IDs de lançamentos com curadoria manual detectada pelo serviço. */
  manualEditedIds?: Iterable<string>;
};

function emptyContractSnapshot(): FinancingContractSnapshot {
  return {
    payoffBalance: null,
    onTimeBalance: null,
    installment: null,
    totalInstallments: null,
    paidInstallments: null,
    system: null,
    cetMonthly: null,
    cetAnnual: null,
  };
}

function pickContract(snapshot: FinancingContractSnapshot | null): Partial<DiffTransactionSnapshot> {
  const source = snapshot ?? emptyContractSnapshot();
  return {
    payoffBalance: source.payoffBalance,
    onTimeBalance: source.onTimeBalance,
    installment: source.installment,
    totalInstallments: source.totalInstallments,
    paidInstallments: source.paidInstallments,
    system: source.system,
    cetMonthly: source.cetMonthly,
    cetAnnual: source.cetAnnual,
  };
}

function contractValuesEqual(field: (typeof FINANCING_CONTRACT_FIELDS)[number], a: unknown, b: unknown) {
  if (field === "system") {
    return (a ?? null) === (b ?? null);
  }
  const left = a === null || a === undefined ? null : Number(a);
  const right = b === null || b === undefined ? null : Number(b);
  if (left === null || right === null) return left === right;
  const digits = field === "cetMonthly" || field === "cetAnnual" ? 6 : field === "totalInstallments" || field === "paidInstallments" ? 0 : 2;
  return Number(left.toFixed(digits)) === Number(right.toFixed(digits));
}

export function financingContractDiffFields(
  before: FinancingContractSnapshot | null,
  after: FinancingContractSnapshot | null,
): string[] {
  if (!after) return [];
  const previous = before ?? emptyContractSnapshot();
  const fields: string[] = [];
  for (const field of FINANCING_CONTRACT_FIELDS) {
    const next = after[field];
    // Campo ausente no documento não sobrescreve o valor salvo (regra de preservação).
    if (next === null || next === undefined) continue;
    if (!contractValuesEqual(field, previous[field], next)) {
      fields.push(field);
    }
  }
  return fields;
}

function computeItemFlags(input: {
  newItem: DiffNewItem;
  after: DiffTransactionSnapshot;
  before: DiffTransactionSnapshot | null;
  existing: DiffExistingTransaction | null;
  diffFields: string[];
  manualEditedIds: Set<string>;
  provisionalBlocked: boolean;
}): Pick<
  ImportDiffItem,
  | "preservesManualEdits"
  | "preservesManualType"
  | "preservesManualAmount"
  | "affectsRefundPocket"
  | "affectsReconciliation"
  | "provisionalBlocked"
  | "refundPocketImpact"
> {
  const { existing, before, after, diffFields, manualEditedIds, provisionalBlocked } = input;
  if (!existing || !before) {
    return {
      preservesManualEdits: false,
      preservesManualType: false,
      preservesManualAmount: false,
      affectsRefundPocket: false,
      affectsReconciliation: false,
      provisionalBlocked,
      refundPocketImpact: null,
    };
  }
  const effectiveScope = effectiveTransactionScope({
    type: existing.type,
    scope: existing.scope ?? null,
    isReimbursable: existing.isReimbursable ?? null,
  });
  const receivedProfessional =
    existing.type === "EXPENSE" &&
    effectiveScope === "PROFESSIONAL" &&
    existing.reimbursementStatus === "RECEIVED";
  const amountChanged = !amountsEqual(before.amount, after.amount);
  const affectsRefundPocket = Boolean(
    receivedProfessional && diffFields.includes("amount") && amountChanged,
  );
  const affectsReconciliation =
    existing.type === "TRANSFER" ||
    Boolean(existing.statementId || existing.payslipId || existing.transferGroupId);
  return {
    preservesManualEdits: manualEditedIds.has(existing.id),
    preservesManualType: Boolean(existing.manualTypeOverride),
    preservesManualAmount: Boolean(existing.manualAmountOverride),
    affectsRefundPocket,
    affectsReconciliation,
    provisionalBlocked,
    refundPocketImpact: affectsRefundPocket
      ? {
          previousAmount: before.amount,
          newAmount: after.amount,
          delta: roundDiffMoney(after.amount - before.amount),
        }
      : null,
  };
}

/**
 * Classifica todos os itens novos contra os existentes usando a regra
 * determinística do tipo de documento. Retorna um item por linha nova.
 */
export function correlateImportItems(
  newItems: DiffNewItem[],
  options: CorrelateImportItemsOptions,
): ImportDiffItem[] {
  const manualEditedIds = new Set(options.manualEditedIds ?? []);
  let matches: Map<number, DiffExistingTransaction> = new Map();
  if (options.documentType === "BANK_STATEMENT") {
    matches = correlateBankStatementItems(newItems, options.existingTransactions, {
      accountId: options.accountId ?? null,
    });
  } else if (options.documentType === "CREDIT_CARD") {
    matches = correlateCreditCardItems(newItems, options.existingTransactions, {
      referenceMonth: options.referenceMonth ?? null,
    });
  } else if (options.documentType === "PAYSLIP") {
    matches = correlatePayslipItems(newItems, options.existingTransactions, {
      referenceMonth: options.payslip?.referenceMonth ?? options.referenceMonth ?? null,
      kind: options.payslip?.kind ?? null,
    });
  } else if (
    options.documentType === "FINANCING_VEHICLE" ||
    options.documentType === "FINANCING_REAL_ESTATE"
  ) {
    matches = correlateLooseItems(newItems, options.existingTransactions);
  } else {
    matches = correlateLooseItems(newItems, options.existingTransactions);
  }

  const provisionalBlocked = Boolean(
    options.documentType === "PAYSLIP" &&
      options.payslip?.newProvisional &&
      options.payslip?.existingDefinitive,
  );

  const items: ImportDiffItem[] = newItems.map((newItem) => {
    const after = snapshotFromNewItem(newItem);
    const existing = matches.get(newItem.rowIndex) ?? null;
    if (!existing) {
      const flags = computeItemFlags({
        newItem,
        after,
        before: null,
        existing: null,
        diffFields: [],
        manualEditedIds,
        provisionalBlocked,
      });
      return {
        rowIndex: newItem.rowIndex,
        status: "NEW" as const,
        existingTransactionId: null,
        expectedUpdatedAt: null,
        before: null,
        after,
        diffFields: [],
        ...flags,
      };
    }
    const before = snapshotFromExisting(existing);
    const diffFields = diffSourceFields(before, after);
    const flags = computeItemFlags({
      newItem,
      after,
      before,
      existing,
      diffFields,
      manualEditedIds,
      provisionalBlocked,
    });
    return {
      rowIndex: newItem.rowIndex,
      status: diffFields.length > 0 ? ("DIFF_FOUND" as const) : ("UNCHANGED" as const),
      existingTransactionId: existing.id,
      expectedUpdatedAt: existing.updatedAt,
      before,
      after,
      diffFields,
      ...flags,
    };
  });

  if (
    (options.documentType === "FINANCING_VEHICLE" ||
      options.documentType === "FINANCING_REAL_ESTATE") &&
    options.financingContract &&
    items.length > 0
  ) {
    const contract = options.financingContract;
    const contractFields = financingContractDiffFields(contract.before, contract.after);
    const primary = items[0];
    primary.after = {
      ...primary.after,
      ...pickContract(contract.after),
    };
    if (primary.before) {
      primary.before = {
        ...primary.before,
        ...pickContract(contract.before),
      };
      primary.diffFields = Array.from(new Set([...primary.diffFields, ...contractFields]));
      primary.status = primary.diffFields.length > 0 ? "DIFF_FOUND" : "UNCHANGED";
    } else if (contract.before && contractFields.length > 0) {
      // Sem transação existente pareada, mas com contrato divergente: o item
      // representa a diferença do contrato (before sintético espelha os campos
      // transacionais idênticos ao after, alterando apenas o contrato).
      primary.before = {
        ...primary.after,
        ...pickContract(contract.before),
      };
      primary.diffFields = [...contractFields];
      primary.status = "DIFF_FOUND";
      primary.expectedUpdatedAt = contract.updatedAt ?? primary.expectedUpdatedAt;
    }
  }

  return items;
}

export function summarizeImportDiffItems(items: ImportDiffItem[]): ImportDiffCounts {
  let newCount = 0;
  let unchangedCount = 0;
  let diffCount = 0;
  for (const item of items) {
    if (item.status === "NEW") newCount += 1;
    else if (item.status === "UNCHANGED") unchangedCount += 1;
    else diffCount += 1;
  }
  return { total: items.length, newCount, unchangedCount, diffCount };
}

export function resolveImportDocumentStatus(input: {
  contentHashMatched: boolean;
  items: ImportDiffItem[];
  metadataDiffCount?: number;
}): {
  documentStatus: ImportDocumentStatus;
  counts: ImportDiffCounts;
  allUnchangedNoMetadata: boolean;
  documentAlreadyImported: boolean;
} {
  const counts = summarizeImportDiffItems(input.items);
  const metadataDiffCount = input.metadataDiffCount ?? 0;
  const hasDiffs = counts.diffCount > 0 || metadataDiffCount > 0;
  let documentStatus: ImportDocumentStatus;
  if (hasDiffs) {
    documentStatus = "DOCUMENT_WITH_DIFFS";
  } else if (input.contentHashMatched || (counts.total > 0 && counts.newCount === 0)) {
    documentStatus = "IDENTICAL_DOCUMENT";
  } else {
    documentStatus = "NEW_DOCUMENT";
  }
  return {
    documentStatus,
    counts,
    allUnchangedNoMetadata:
      counts.total > 0 &&
      counts.newCount === 0 &&
      counts.diffCount === 0 &&
      metadataDiffCount === 0,
    documentAlreadyImported: input.contentHashMatched,
  };
}

function metadataValuesEqual(
  kind: ImportMetadataDiffEntry["kind"],
  before: unknown,
  after: unknown,
): boolean {
  if (kind === "money") {
    return roundDiffMoney(Number(before)) === roundDiffMoney(Number(after));
  }
  if (kind === "rate") {
    return Number(Number(before).toFixed(6)) === Number(Number(after).toFixed(6));
  }
  if (kind === "number") {
    return Number(before) === Number(after);
  }
  if (kind === "boolean") return Boolean(before) === Boolean(after);
  return String(before ?? "").trim() === String(after ?? "").trim();
}

/**
 * Cria uma entrada de diff de metadados somente quando o valor novo é
 * reportado e difere do salvo. Campo ausente/nulo no documento nunca gera
 * sobrescrita (ex.: `overdraftLimit` nulo preserva o limite atual).
 */
export function makeMetadataDiffEntry(
  field: string,
  before: number | string | boolean | null | undefined,
  after: number | string | boolean | null | undefined,
  kind: ImportMetadataDiffEntry["kind"],
): ImportMetadataDiffEntry | null {
  if (after === null || after === undefined) return null;
  if (typeof after === "string" && after.trim() === "") return null;
  const normalizedBefore = before === undefined ? null : before;
  if (typeof after === "number" && !Number.isFinite(after)) return null;
  if (normalizedBefore === null) {
    return { field, before: null, after, kind };
  }
  if (metadataValuesEqual(kind, normalizedBefore, after)) return null;
  return { field, before: normalizedBefore, after, kind };
}

/** Validação auxiliar: ações de resolução permitidas para um item. */
export function isResolutionAllowedForItem(
  item: ImportDiffItem,
  action: ImportResolutionAction,
): boolean {
  if (item.status !== "DIFF_FOUND") return action === "KEEP_EXISTING";
  if (item.provisionalBlocked) return action === "KEEP_EXISTING";
  return action === "KEEP_EXISTING" || action === "REPLACE" || action === "CREATE_NEW";
}
