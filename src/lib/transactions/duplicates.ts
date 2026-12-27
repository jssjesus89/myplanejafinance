/**
 * Motor puro de detecção de duplicidades de lançamentos (client + server).
 *
 * - Sem I/O, sem banco, sem PII: recebe candidatos já anonimizados (accountId
 *   opaco + accountAlias neutro) e opera em centavos inteiros e data civil UTC.
 * - Critério base: mesma data civil UTC + mesmo valor em centavos + mesmo tipo
 *   (+ compatibilidade de cartão/fatura/parcela) + instituição (accountId):
 *   - mesmo accountId não nulo → EXACT_SAME_ACCOUNT;
 *   - accountId nulo em um ou ambos os lados → LEGACY_OR_UNASSIGNED_ACCOUNT
 *     (confiança no máximo MEDIUM, sem auto-exclusão);
 *   - accountIds distintos e ambos preenchidos → NÃO é duplicidade automática;
 *     apenas a varredura/revisão humana (`includeCrossAccountIdentical: true`)
 *     pode exibir como suspeita adicional (ex.: reimportação em conta nova),
 *     sempre com confiança MEDIUM e sem exclusão em lote.
 * - Níveis: HIGH (mesma conta + descrição normalizada idêntica não genérica),
 *   MEDIUM (legado/sem conta ou descrição divergente na mesma conta) e
 *   LOW_SANITIZED_COLLISION (placeholder genérico de anonimização; exige
 *   confirmação explícita).
 * - Recomendação determinística de qual registro manter:
 *   1) vínculo de conciliação ativo; 2) reembolso RECEIVED/PENDING;
 *   3) override manual/edição manual; 4) accountId preenchido;
 *   5) mais antigo e importado sobre manual.
 */
import { normalizePaymentMethod } from "@/lib/finance/payment-method";
import { effectiveTransactionScope } from "@/lib/finance/scope";
import type {
  PaymentMethod,
  ReimbursementStatus,
  TransactionScope,
  TransactionType,
} from "@/lib/types";

export const DUPLICATE_CONFIDENCE_VALUES = [
  "HIGH",
  "MEDIUM",
  "LOW_SANITIZED_COLLISION",
] as const;
export type DuplicateConfidence = (typeof DUPLICATE_CONFIDENCE_VALUES)[number];

export type DuplicateInstitutionRule =
  | "EXACT_SAME_ACCOUNT"
  | "LEGACY_OR_UNASSIGNED_ACCOUNT"
  | "DIFFERENT_ACCOUNT_IDENTICAL";

export type DuplicateReason =
  | "SAME_DATE_AMOUNT_ACCOUNT_DESCRIPTION"
  | "SAME_DATE_AMOUNT_DIFFERENT_DESCRIPTION"
  | "LEGACY_OR_UNASSIGNED_ACCOUNT"
  | "SANITIZED_PLACEHOLDER_COLLISION"
  | "DIFFERENT_ACCOUNT_IDENTICAL"
  | "CROSS_ACCOUNT_OR_LEGACY";

export type DuplicateKeepReason =
  | "RECONCILED_LINK"
  | "REIMBURSEMENT_RECEIVED"
  | "REIMBURSEMENT_PENDING"
  | "MANUAL_OVERRIDE_OR_EDIT"
  | "HAS_ACCOUNT"
  | "OLDEST_IMPORTED"
  | "OLDEST";

export type DuplicateLinkKind = "statement" | "payslip" | "transfer";

export type DuplicateCandidate = {
  id: string;
  type: TransactionType | string;
  description: string;
  amount: number | string;
  occurredAt: string | Date;
  accountId: string | null;
  accountAlias?: string | null;
  categoryId?: string | null;
  categoryName?: string | null;
  categorySlug?: string | null;
  categoryIsDefault?: boolean;
  paymentMethod?: PaymentMethod | string | null;
  scope?: TransactionScope | string | null;
  isReimbursable?: boolean | null;
  reimbursementStatus?: ReimbursementStatus | string | null;
  source?: string | null;
  statementId?: string | null;
  payslipId?: string | null;
  transferGroupId?: string | null;
  manualTypeOverride?: boolean | null;
  manualAmountOverride?: boolean | null;
  /** Heurística server-side: updatedAt posterior a createdAt (curadoria manual). */
  manuallyEdited?: boolean | null;
  installmentCurrent?: number | null;
  installmentTotal?: number | null;
  referenceMonth?: string | null;
  cleanFingerprint?: string | null;
  createdAt?: string | Date | null;
  updatedAt?: string | Date | null;
};

export type DuplicatePairEvaluation = {
  aId: string;
  bId: string;
  confidence: DuplicateConfidence;
  institutionRule: DuplicateInstitutionRule;
  reasons: DuplicateReason[];
  sameDescription: boolean;
};

export type DuplicateGroupItem = {
  candidate: DuplicateCandidate;
  amountCents: number;
  amount: number;
  occurredDate: string;
  normalizedDescription: string;
  isRecommendedKeep: boolean;
  isReceivedProfessional: boolean;
  isReconciled: boolean;
  linkKinds: DuplicateLinkKind[];
};

export type DuplicateGroup = {
  key: string;
  type: TransactionType | string;
  occurredDate: string;
  amountCents: number;
  amount: number;
  confidence: DuplicateConfidence;
  institutionRule: DuplicateInstitutionRule;
  reasons: DuplicateReason[];
  dismissed: boolean;
  recommendedKeepId: string;
  recommendedKeepReason: DuplicateKeepReason;
  items: DuplicateGroupItem[];
  deleteCandidateIds: string[];
  potentialDuplicateCountCents: number;
  potentialDuplicateCents: number;
  isCrossAccount: boolean;
};

export type DuplicateSummary = {
  totalGroups: number;
  highCount: number;
  mediumCount: number;
  sanitizedCollisionCount: number;
  potentialDoubleCountCents: number;
};

export type DetectDuplicatesOptions = {
  /** Inclui grupos entre contas diferentes com descrição normalizada idêntica (revisão/CLI). */
  includeCrossAccountIdentical?: boolean;
  /** Chaves `pairKey(idA,idB)` já marcadas como "não é duplicidade". */
  dismissedPairKeys?: Iterable<string>;
  /** Quando true, inclui grupos totalmente dispensados com `dismissed: true`. */
  includeDismissed?: boolean;
};

/* -------------------------------------------------------------------------- */
/* Helpers de domínio                                                         */
/* -------------------------------------------------------------------------- */

export function moneyToCents(value: unknown): number {
  const parsed = typeof value === "string" ? Number(value) : Number(value ?? 0);
  return Number.isFinite(parsed) ? Math.round(parsed * 100) : 0;
}

export function centsToAmount(cents: number): number {
  return Number.isFinite(cents) ? Math.round(cents) / 100 : 0;
}

/** Data civil UTC (`YYYY-MM-DD`) a partir de um ISO/Date — imune ao fuso local. */
export function civilDateUTC(value: string | Date | null | undefined): string {
  if (!value) return "";
  const date = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(date.getTime())) {
    const raw = String(value);
    const match = raw.match(/^(\d{4}-\d{2}-\d{2})/);
    return match ? match[1]! : "";
  }
  return date.toISOString().slice(0, 10);
}

/** Normaliza descrição para comparação: sem acentos, minúscula, só [a-z0-9 ]. */
export function normalizeDuplicateText(value: string | null | undefined): string {
  return String(value ?? "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

const PLACEHOLDER_PATTERN =
  /\[[^\]]*(?:REMOVID|OCULT|MASKED|REDACT|ANONIMIZ|ANONIMIS)[^\]]*\]/i;

const GENERIC_PLACEHOLDER_TOKENS = new Set([
  "pix",
  "ted",
  "doc",
  "tef",
  "transferencia",
  "transferencias",
  "transacao",
  "transacoes",
  "enviado",
  "enviada",
  "recebido",
  "recebida",
  "pagamento",
  "pagamentos",
  "compra",
  "compras",
  "debito",
  "debitos",
  "credito",
  "creditos",
  "automatico",
  "automatica",
  "eletronico",
  "eletronica",
  "online",
  "app",
  "conta",
  "corrente",
  "bancaria",
  "bancario",
  "lancamento",
  "lancamentos",
  "movimentacao",
  "valor",
  "rs",
  "brl",
  "de",
  "da",
  "do",
  "das",
  "dos",
  "para",
  "em",
  "no",
  "na",
  "nos",
  "nas",
  "e",
  "ou",
  "com",
  "sem",
  "por",
  "a",
  "o",
  "ao",
]);

/**
 * `true` quando a descrição é um placeholder genérico de anonimização
 * (ex.: `PIX ENVIADO [PESSOA REMOVIDA]`, `PIX RECEBIDO`, `TRANSFERENCIA`).
 */
export function isGenericSanitizedDescription(description: string | null | undefined): boolean {
  const raw = String(description ?? "");
  if (!raw.trim()) return true;
  if (PLACEHOLDER_PATTERN.test(raw)) return true;
  const tokens = normalizeDuplicateText(raw).split(" ").filter(Boolean);
  const meaningful = tokens.filter(
    (token) =>
      token.length >= 2 &&
      !GENERIC_PLACEHOLDER_TOKENS.has(token) &&
      !/^\d+$/.test(token),
  );
  return meaningful.length === 0;
}

export function pairKey(idA: string, idB: string): string {
  return idA <= idB ? `${idA}::${idB}` : `${idB}::${idA}`;
}

export function duplicateDismissalReasonValues() {
  return ["NOT_DUPLICATE", "USER_CONFIRMED"] as const;
}

function methodOf(candidate: DuplicateCandidate): PaymentMethod | null {
  return normalizePaymentMethod(candidate.paymentMethod);
}

function linkKindsOf(candidate: DuplicateCandidate): DuplicateLinkKind[] {
  const kinds: DuplicateLinkKind[] = [];
  if (candidate.statementId) kinds.push("statement");
  if (candidate.payslipId) kinds.push("payslip");
  if (candidate.transferGroupId) kinds.push("transfer");
  return kinds;
}

function isCardLike(candidate: DuplicateCandidate): boolean {
  return methodOf(candidate) === "CREDIT_CARD" || Boolean(candidate.statementId);
}

function hasInstallmentInfo(candidate: DuplicateCandidate): boolean {
  return candidate.installmentCurrent != null || candidate.installmentTotal != null;
}

/**
 * Nunca confunde parcelas diferentes (01/10 × 02/10), compras à vista com
 * parceladas ou cartões/faturas distintos.
 */
export function isCardAndInstallmentCompatible(
  a: DuplicateCandidate,
  b: DuplicateCandidate,
): boolean {
  if (isCardLike(a) || isCardLike(b) || hasInstallmentInfo(a) || hasInstallmentInfo(b)) {
    const sameCurrent = (a.installmentCurrent ?? null) === (b.installmentCurrent ?? null);
    const sameTotal = (a.installmentTotal ?? null) === (b.installmentTotal ?? null);
    if (!sameCurrent || !sameTotal) return false;
  }
  if (a.statementId && b.statementId && a.statementId !== b.statementId) return false;
  const monthA = a.referenceMonth ?? null;
  const monthB = b.referenceMonth ?? null;
  if (monthA && monthB && monthA !== monthB) return false;
  return true;
}

/** Lançamentos de holerite só se comparam dentro do mesmo holerite. */
function isPayslipContextCompatible(a: DuplicateCandidate, b: DuplicateCandidate): boolean {
  const payslipA = a.payslipId ?? null;
  const payslipB = b.payslipId ?? null;
  if (!payslipA && !payslipB) return true;
  return payslipA === payslipB;
}

function institutionRuleFor(
  a: DuplicateCandidate,
  b: DuplicateCandidate,
): DuplicateInstitutionRule | null {
  if (a.accountId && b.accountId) {
    if (a.accountId === b.accountId) return "EXACT_SAME_ACCOUNT";
    return null;
  }
  return "LEGACY_OR_UNASSIGNED_ACCOUNT";
}

/**
 * Avalia um par de candidatos. Retorna `null` quando não é duplicidade
 * (datas/valores/tipos diferentes, cartões/parcelas incompatíveis, contas
 * diferentes preenchidas ou descrição divergente entre contas diferentes).
 */
export function evaluateDuplicatePair(
  a: DuplicateCandidate,
  b: DuplicateCandidate,
  options?: { includeCrossAccountIdentical?: boolean },
): DuplicatePairEvaluation | null {
  if (!a || !b || a.id === b.id) return null;
  if (a.type !== b.type) return null;
  const dateA = civilDateUTC(a.occurredAt);
  const dateB = civilDateUTC(b.occurredAt);
  if (!dateA || dateA !== dateB) return null;
  const amountA = moneyToCents(a.amount);
  const amountB = moneyToCents(b.amount);
  if (amountA !== amountB) return null;
  if (!isCardAndInstallmentCompatible(a, b)) return null;
  if (!isPayslipContextCompatible(a, b)) return null;

  const institutionRule = institutionRuleFor(a, b);
  const bothAccountsFilledAndDifferent = Boolean(
    a.accountId && b.accountId && a.accountId !== b.accountId,
  );
  if (
    bothAccountsFilledAndDifferent &&
    options?.includeCrossAccountIdentical !== true
  ) {
    return null;
  }

  const normA = normalizeDuplicateText(a.description);
  const normB = normalizeDuplicateText(b.description);
  const sameDescription = normA === normB;
  if (bothAccountsFilledAndDifferent && !sameDescription) return null;

  const genericA = isGenericSanitizedDescription(a.description);
  const genericB = isGenericSanitizedDescription(b.description);

  if (bothAccountsFilledAndDifferent) {
    // Contas diferentes preenchidas nunca geram duplicidade automática; na
    // revisão humana (`includeCrossAccountIdentical`) só exibimos como MEDIUM
    // quando a descrição normalizada é idêntica e NÃO é placeholder genérico
    // (ex.: extratos reimportados em conta nova). Placeholders genéricos entre
    // contas distintas são ruído e ficam de fora.
    if (!sameDescription || genericA || genericB) return null;
    return {
      aId: a.id,
      bId: b.id,
      confidence: "MEDIUM",
      institutionRule: "DIFFERENT_ACCOUNT_IDENTICAL",
      reasons: ["DIFFERENT_ACCOUNT_IDENTICAL"],
      sameDescription,
    };
  }

  let confidence: DuplicateConfidence;
  const reasons: DuplicateReason[] = [];

  if (sameDescription && (genericA || genericB)) {
    confidence = "LOW_SANITIZED_COLLISION";
    reasons.push("SANITIZED_PLACEHOLDER_COLLISION");
    if (institutionRule) {
      reasons.push(
        institutionRule === "LEGACY_OR_UNASSIGNED_ACCOUNT"
          ? "LEGACY_OR_UNASSIGNED_ACCOUNT"
          : "SAME_DATE_AMOUNT_ACCOUNT_DESCRIPTION",
      );
    }
  } else if (!institutionRule) {
    return null;
  } else if (institutionRule === "LEGACY_OR_UNASSIGNED_ACCOUNT") {
    confidence = "MEDIUM";
    reasons.push("LEGACY_OR_UNASSIGNED_ACCOUNT");
    reasons.push(
      sameDescription
        ? "SAME_DATE_AMOUNT_ACCOUNT_DESCRIPTION"
        : "SAME_DATE_AMOUNT_DIFFERENT_DESCRIPTION",
    );
  } else if (sameDescription) {
    confidence = "HIGH";
    reasons.push("SAME_DATE_AMOUNT_ACCOUNT_DESCRIPTION");
  } else {
    confidence = "MEDIUM";
    reasons.push("SAME_DATE_AMOUNT_DIFFERENT_DESCRIPTION");
  }

  const resolvedInstitution: DuplicateInstitutionRule =
    institutionRule ?? "DIFFERENT_ACCOUNT_IDENTICAL";

  return {
    aId: a.id,
    bId: b.id,
    confidence,
    institutionRule: resolvedInstitution,
    reasons: Array.from(new Set(reasons)),
    sameDescription,
  };
}

const CONFIDENCE_SEVERITY: Record<DuplicateConfidence, number> = {
  HIGH: 1,
  MEDIUM: 2,
  LOW_SANITIZED_COLLISION: 3,
};

export function confidenceSeverity(confidence: DuplicateConfidence): number {
  return CONFIDENCE_SEVERITY[confidence] ?? 0;
}

function hashIdList(ids: string[]): string {
  // FNV-1a 32 bits (client-safe, determinístico, não criptográfico).
  let hash = 0x811c9dc5;
  for (const char of ids.slice().sort().join("|")) {
    hash ^= char.charCodeAt(0);
    hash = Math.imul(hash, 0x01000193) >>> 0;
  }
  return hash.toString(16).padStart(8, "0");
}

function accountBucketLabel(groupItems: DuplicateCandidate[]): string {
  const ids = new Set(groupItems.map((item) => item.accountId).filter(Boolean));
  const hasNull = groupItems.some((item) => !item.accountId);
  if (hasNull) return "sem-conta";
  if (ids.size > 1) return "multi-conta";
  const alias = groupItems.find((item) => item.accountAlias)?.accountAlias;
  if (alias) {
    const slug = normalizeDuplicateText(alias).replace(/\s+/g, "-").slice(0, 24);
    if (slug) return slug;
  }
  return "conta";
}

function keepPriority(candidate: DuplicateCandidate): {
  link: number;
  reimbursement: number;
  manual: number;
  account: number;
  createdMs: number;
  imported: number;
} {
  const links = linkKindsOf(candidate);
  const status = String(candidate.reimbursementStatus ?? "NONE");
  const created = candidate.createdAt ? new Date(candidate.createdAt).getTime() : Number.NaN;
  return {
    link: links.length > 0 ? 1 : 0,
    reimbursement: status === "RECEIVED" ? 2 : status === "PENDING" ? 1 : 0,
    manual:
      candidate.manualTypeOverride === true ||
      candidate.manualAmountOverride === true ||
      candidate.manuallyEdited === true
        ? 1
        : 0,
    account: candidate.accountId ? 1 : 0,
    createdMs: Number.isFinite(created) ? created : Number.MAX_SAFE_INTEGER,
    imported: String(candidate.source ?? "").toUpperCase() !== "MANUAL" ? 1 : 0,
  };
}

function compareKeepPriority(a: DuplicateCandidate, b: DuplicateCandidate): number {
  const left = keepPriority(a);
  const right = keepPriority(b);
  if (left.link !== right.link) return right.link - left.link;
  if (left.reimbursement !== right.reimbursement) return right.reimbursement - left.reimbursement;
  if (left.manual !== right.manual) return right.manual - left.manual;
  if (left.account !== right.account) return right.account - left.account;
  if (left.createdMs !== right.createdMs) return left.createdMs - right.createdMs;
  if (left.imported !== right.imported) return right.imported - left.imported;
  return a.id.localeCompare(b.id);
}

function keepReasonFor(
  winner: DuplicateCandidate,
  others: DuplicateCandidate[],
): DuplicateKeepReason {
  const w = keepPriority(winner);
  if (w.link) return "RECONCILED_LINK";
  if (String(winner.reimbursementStatus ?? "NONE") === "RECEIVED") {
    return "REIMBURSEMENT_RECEIVED";
  }
  if (String(winner.reimbursementStatus ?? "NONE") === "PENDING") {
    return "REIMBURSEMENT_PENDING";
  }
  if (w.manual) return "MANUAL_OVERRIDE_OR_EDIT";
  if (w.account && others.some((other) => !other.accountId)) return "HAS_ACCOUNT";
  if (w.createdMs < Number.MAX_SAFE_INTEGER) {
    return w.imported ? "OLDEST_IMPORTED" : "OLDEST";
  }
  return "OLDEST";
}

export function recommendKeepCandidate(
  candidates: DuplicateCandidate[],
): { keepId: string; reason: DuplicateKeepReason } | null {
  if (candidates.length === 0) return null;
  const sorted = candidates.slice().sort(compareKeepPriority);
  const winner = sorted[0]!;
  return { keepId: winner.id, reason: keepReasonFor(winner, sorted.slice(1)) };
}

function enrichItem(candidate: DuplicateCandidate, recommendedKeepId: string): DuplicateGroupItem {
  const scope = effectiveTransactionScope({
    type: candidate.type,
    scope: candidate.scope ?? null,
    isReimbursable: candidate.isReimbursable ?? false,
  });
  const linkKinds = linkKindsOf(candidate);
  return {
    candidate,
    amountCents: moneyToCents(candidate.amount),
    amount: centsToAmount(moneyToCents(candidate.amount)),
    occurredDate: civilDateUTC(candidate.occurredAt),
    normalizedDescription: normalizeDuplicateText(candidate.description),
    isRecommendedKeep: candidate.id === recommendedKeepId,
    isReceivedProfessional:
      candidate.type === "EXPENSE" &&
      scope === "PROFESSIONAL" &&
      String(candidate.reimbursementStatus ?? "NONE") === "RECEIVED",
    isReconciled: linkKinds.length > 0,
    linkKinds,
  };
}

type Edge = {
  a: number;
  b: number;
  evaluation: DuplicatePairEvaluation;
  dismissed: boolean;
};

class UnionFind {
  private parent: number[];
  constructor(size: number) {
    this.parent = Array.from({ length: size }, (_, index) => index);
  }
  find(x: number): number {
    let root = x;
    while (this.parent[root] !== root) root = this.parent[root]!;
    let current = x;
    while (this.parent[current] !== current) {
      const next = this.parent[current]!;
      this.parent[current] = root;
      current = next;
    }
    return root;
  }
  union(a: number, b: number) {
    const ra = this.find(a);
    const rb = this.find(b);
    if (ra !== rb) this.parent[rb] = ra;
  }
}

/**
 * Detecta grupos de duplicidade entre candidatos.
 *
 * Agrupa por `(type, data civil UTC, valor em centavos)` e conecta apenas
 * pares compatíveis segundo as regras de instituição/cartão/parcela.
 */
export function detectDuplicateGroups(
  candidates: DuplicateCandidate[],
  options?: DetectDuplicatesOptions,
): DuplicateGroup[] {
  const includeCross = options?.includeCrossAccountIdentical === true;
  const includeDismissed = options?.includeDismissed === true;
  const dismissedKeys = new Set(options?.dismissedPairKeys ?? []);

  const uniqueById = new Map<string, DuplicateCandidate>();
  for (const candidate of candidates) {
    if (!candidate || typeof candidate.id !== "string" || !candidate.id) continue;
    if (!civilDateUTC(candidate.occurredAt)) continue;
    if (!Number.isFinite(moneyToCents(candidate.amount))) continue;
    if (!uniqueById.has(candidate.id)) uniqueById.set(candidate.id, candidate);
  }

  const buckets = new Map<string, DuplicateCandidate[]>();
  for (const candidate of uniqueById.values()) {
    const key = `${candidate.type}|${civilDateUTC(candidate.occurredAt)}|${moneyToCents(candidate.amount)}`;
    const list = buckets.get(key) ?? [];
    list.push(candidate);
    buckets.set(key, list);
  }

  const groups: DuplicateGroup[] = [];

  for (const bucket of buckets.values()) {
    if (bucket.length < 2) continue;
    const uf = new UnionFind(bucket.length);
    const edges: Edge[] = [];
    const activeEdgeIndices: number[] = [];

    for (let i = 0; i < bucket.length; i += 1) {
      for (let j = i + 1; j < bucket.length; j += 1) {
        const evaluation = evaluateDuplicatePair(bucket[i]!, bucket[j]!, {
          includeCrossAccountIdentical: includeCross,
        });
        if (!evaluation) continue;
        const isDismissed = dismissedKeys.has(pairKey(bucket[i]!.id, bucket[j]!.id));
        edges.push({ a: i, b: j, evaluation, dismissed: isDismissed });
        if (isDismissed && !includeDismissed) continue;
        activeEdgeIndices.push(edges.length - 1);
        uf.union(i, j);
      }
    }

    if (activeEdgeIndices.length === 0) continue;

    const components = new Map<number, Set<number>>();
    for (const edgeIndex of activeEdgeIndices) {
      const edge = edges[edgeIndex]!;
      const root = uf.find(edge.a);
      const members = components.get(root) ?? new Set<number>();
      members.add(edge.a);
      members.add(edge.b);
      components.set(root, members);
    }

    for (const memberSet of components.values()) {
      const memberIndices = Array.from(memberSet);
      const memberEdges = activeEdgeIndices
        .map((index) => edges[index]!)
        .filter((edge) => memberSet.has(edge.a) && memberSet.has(edge.b));
      if (memberEdges.length === 0) continue;

      const itemsRaw = memberIndices.map((index) => bucket[index]!);
      const recommendation = recommendKeepCandidate(itemsRaw);
      if (!recommendation) continue;

      const allEdgesDismissed = memberEdges.every((edge) => edge.dismissed);
      if (allEdgesDismissed && !includeDismissed) continue;

      let worstConfidence: DuplicateConfidence = "HIGH";
      const reasons = new Set<DuplicateReason>();
      for (const edge of memberEdges) {
        if (
          confidenceSeverity(edge.evaluation.confidence) >
          confidenceSeverity(worstConfidence)
        ) {
          worstConfidence = edge.evaluation.confidence;
        }
        for (const reason of edge.evaluation.reasons) reasons.add(reason);
      }

      const hasNullAccount = itemsRaw.some((item) => !item.accountId);
      const distinctAccounts = new Set(
        itemsRaw.map((item) => item.accountId).filter((value): value is string => Boolean(value)),
      );
      let institutionRule: DuplicateInstitutionRule;
      if (hasNullAccount) institutionRule = "LEGACY_OR_UNASSIGNED_ACCOUNT";
      else if (distinctAccounts.size > 1) institutionRule = "DIFFERENT_ACCOUNT_IDENTICAL";
      else institutionRule = "EXACT_SAME_ACCOUNT";

      // Contas distintas preenchidas nunca são HIGH (confirmação humana).
      if (institutionRule === "DIFFERENT_ACCOUNT_IDENTICAL" && worstConfidence === "HIGH") {
        worstConfidence = "MEDIUM";
        reasons.add("DIFFERENT_ACCOUNT_IDENTICAL");
      }
      if (institutionRule === "LEGACY_OR_UNASSIGNED_ACCOUNT" && worstConfidence === "HIGH") {
        worstConfidence = "MEDIUM";
        reasons.add("LEGACY_OR_UNASSIGNED_ACCOUNT");
      }

      const occurredDate = civilDateUTC(itemsRaw[0]!.occurredAt);
      const amountCents = moneyToCents(itemsRaw[0]!.amount);
      const orderedRaw = itemsRaw
        .slice()
        .sort((a, b) => {
          if (a.id === recommendation.keepId) return -1;
          if (b.id === recommendation.keepId) return 1;
          return a.id.localeCompare(b.id);
        });
      const items = orderedRaw.map((item) => enrichItem(item, recommendation.keepId));
      const deleteCandidates = items.filter((item) => !item.isRecommendedKeep);
      const potentialDuplicateCountCents = deleteCandidates.reduce(
        (acc, item) => acc + item.amountCents,
        0,
      );
      const bucketLabel = accountBucketLabel(itemsRaw);
      const key = `${occurredDate}:${String(itemsRaw[0]!.type)}:${amountCents}:${bucketLabel}:${hashIdList(itemsRaw.map((item) => item.id))}`;

      groups.push({
        key,
        type: itemsRaw[0]!.type,
        occurredDate,
        amountCents,
        amount: centsToAmount(amountCents),
        confidence: worstConfidence,
        institutionRule,
        reasons: Array.from(reasons),
        dismissed: allEdgesDismissed,
        recommendedKeepId: recommendation.keepId,
        recommendedKeepReason: recommendation.reason,
        items,
        deleteCandidateIds: deleteCandidates.map((item) => item.candidate.id),
        potentialDuplicateCountCents,
        potentialDuplicateCents: centsToAmount(potentialDuplicateCountCents),
        isCrossAccount: institutionRule === "DIFFERENT_ACCOUNT_IDENTICAL",
      });
    }
  }

  return groups.sort((a, b) => {
    const severity = confidenceSeverity(b.confidence) - confidenceSeverity(a.confidence);
    if (severity !== 0) return severity;
    if (a.occurredDate !== b.occurredDate) return b.occurredDate.localeCompare(a.occurredDate);
    if (a.amountCents !== b.amountCents) return b.amountCents - a.amountCents;
    return a.key.localeCompare(b.key);
  });
}

export function summarizeDuplicateGroups(groups: DuplicateGroup[]): DuplicateSummary {
  let highCount = 0;
  let mediumCount = 0;
  let sanitizedCollisionCount = 0;
  let potentialDoubleCountCents = 0;
  for (const group of groups) {
    if (group.dismissed) continue;
    if (group.confidence === "HIGH") highCount += 1;
    else if (group.confidence === "MEDIUM") mediumCount += 1;
    else sanitizedCollisionCount += 1;
    potentialDoubleCountCents += group.potentialDuplicateCountCents;
  }
  return {
    totalGroups: highCount + mediumCount + sanitizedCollisionCount,
    highCount,
    mediumCount,
    sanitizedCollisionCount,
    potentialDoubleCountCents,
  };
}

export type DuplicateMatch = {
  candidate: DuplicateCandidate;
  confidence: DuplicateConfidence;
  institutionRule: DuplicateInstitutionRule;
  reasons: DuplicateReason[];
};

/**
 * Checagem pré-lançamento de um candidato contra os existentes (ignora o
 * próprio id na edição e pares dispensados). Contas diferentes preenchidas
 * nunca geram bloqueio por padrão.
 */
export function findDuplicateMatches(
  candidate: DuplicateCandidate,
  existing: DuplicateCandidate[],
  options?: {
    includeCrossAccountIdentical?: boolean;
    dismissedPairKeys?: Iterable<string>;
  },
): { confidence: DuplicateConfidence; matches: DuplicateMatch[] } | null {
  const dismissed = new Set(options?.dismissedPairKeys ?? []);
  const includeCross = options?.includeCrossAccountIdentical === true;
  const matches: DuplicateMatch[] = [];
  for (const other of existing) {
    if (!other || other.id === candidate.id) continue;
    const evaluation = evaluateDuplicatePair(candidate, other, {
      includeCrossAccountIdentical: includeCross,
    });
    if (!evaluation) continue;
    if (dismissed.has(pairKey(candidate.id, other.id))) continue;
    matches.push({
      candidate: other,
      confidence: evaluation.confidence,
      institutionRule: evaluation.institutionRule,
      reasons: evaluation.reasons,
    });
  }
  if (matches.length === 0) return null;
  matches.sort((a, b) => {
    const severity = confidenceSeverity(b.confidence) - confidenceSeverity(a.confidence);
    if (severity !== 0) return severity;
    const dateA = civilDateUTC(a.candidate.occurredAt);
    const dateB = civilDateUTC(b.candidate.occurredAt);
    return dateB.localeCompare(dateA) || a.candidate.id.localeCompare(b.candidate.id);
  });
  let confidence: DuplicateConfidence = "HIGH";
  for (const match of matches) {
    if (confidenceSeverity(match.confidence) > confidenceSeverity(confidence)) {
      confidence = match.confidence;
    }
  }
  return { confidence, matches };
}

export type IntraBatchRow = {
  rowIndex: number;
  date: string;
  occurredAt?: string;
  description: string;
  amount: number;
  type: TransactionType | string;
  accountId?: string | null;
  paymentMethod?: PaymentMethod | string | null;
  installmentCurrent?: number | null;
  installmentTotal?: number | null;
  referenceMonth?: string | null;
  statementId?: string | null;
};

export type IntraBatchDuplicate = {
  rowIndex: number;
  duplicateOfRowIndex: number;
  confidence: DuplicateConfidence;
  institutionRule: DuplicateInstitutionRule;
  reasons: DuplicateReason[];
};

/**
 * Detecta linhas repetidas dentro do próprio lote (`preview-diff`).
 * Considera todas as linhas enviadas; a primeira ocorrência é mantida e as
 * demais são sinalizadas com `isIntraBatchDuplicate`.
 */
export function detectIntraBatchDuplicates(rows: IntraBatchRow[]): IntraBatchDuplicate[] {
  const accountKey = rows.find((row) => row.accountId)?.accountId ?? "__batch_account__";
  const candidates: DuplicateCandidate[] = rows.map((row, position) => ({
    id: `row:${row.rowIndex}`,
    type: row.type,
    description: row.description,
    amount: row.amount,
    occurredAt: row.occurredAt ?? `${row.date}T12:00:00.000Z`,
    accountId: row.accountId ?? accountKey,
    paymentMethod: row.paymentMethod ?? null,
    installmentCurrent: row.installmentCurrent ?? null,
    installmentTotal: row.installmentTotal ?? null,
    referenceMonth: row.referenceMonth ?? null,
    statementId: row.statementId ?? null,
    source: "IMPORT",
    createdAt: new Date(Date.UTC(2020, 0, 1, 0, 0, 0) + position).toISOString(),
  }));
  const groups = detectDuplicateGroups(candidates, { includeCrossAccountIdentical: false });
  const result: IntraBatchDuplicate[] = [];
  for (const group of groups) {
    const keepItem = group.items.find((item) => item.isRecommendedKeep);
    const keepRowIndex = keepItem
      ? Number(keepItem.candidate.id.replace(/^row:/, ""))
      : null;
    if (keepRowIndex === null || !Number.isFinite(keepRowIndex)) continue;
    for (const item of group.items) {
      if (item.isRecommendedKeep) continue;
      const rowIndex = Number(item.candidate.id.replace(/^row:/, ""));
      if (!Number.isFinite(rowIndex) || rowIndex === keepRowIndex) continue;
      result.push({
        rowIndex,
        duplicateOfRowIndex: keepRowIndex,
        confidence: group.confidence,
        institutionRule: group.institutionRule,
        reasons: group.reasons,
      });
    }
  }
  return result.sort((a, b) => a.rowIndex - b.rowIndex);
}

export function duplicateConfidenceRank(confidence: DuplicateConfidence): number {
  return CONFIDENCE_SEVERITY[confidence];
}

export function duplicateCandidateFromRowId(rowIndex: number): string {
  return `row:${rowIndex}`;
}

export function isIntraBatchDuplicateForRow(
  intra: IntraBatchDuplicate[],
  rowIndex: number,
): IntraBatchDuplicate | null {
  return intra.find((item) => item.rowIndex === rowIndex) ?? null;
}
