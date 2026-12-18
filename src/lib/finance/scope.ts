/**
 * Fonte única de verdade do escopo Pessoal x Profissional.
 *
 * Módulo puro (client + server). Mantém `isReimbursable` sincronizado com o
 * escopo persistido (`Transaction.scope`) e concentra as regras determinísticas
 * por tipo de lançamento:
 *
 * - EXPENSE PROFISSIONAL  -> isReimbursable=true, status PENDING (ou preserva
 *   RECEIVED/REJECTED existente) e entra em Despesas de trabalho.
 * - EXPENSE PERSONAL      -> isReimbursable=false, status NONE (sem pendência).
 * - INCOME                -> nunca é despesa pendente (isReimbursable=false,
 *   status NONE); PROFISSIONAL destaca reembolso corporativo/receita de trabalho.
 * - REFUND                -> herda o escopo, sem pendência de reembolso.
 * - TRANSFER              -> neutro/N/A: sempre PERSONAL, isReimbursable=false,
 *   status NONE (nunca distorce totais pessoais ou corporativos).
 *
 * Observação: o banco usa o enum `ReimbursementStatus.NONE` para representar
 * "sem status" (o equivalente persistido de `null` nas regras de negócio).
 */
import type {
  ReimbursementStatus,
  ScopeReason,
  TransactionScope,
  TransactionType,
} from "@/lib/types";

export type { ScopeReason, TransactionScope };

export function isTransactionScope(value: unknown): value is TransactionScope {
  return value === "PERSONAL" || value === "PROFESSIONAL";
}

export type ScopeEffectiveInput = {
  type?: TransactionType | string | null;
  scope?: TransactionScope | string | null;
  isReimbursable?: boolean | null;
  categorySlug?: string | null;
  category?: { slug?: string | null } | null;
  paymentMethod?: string | null;
};

/** Deriva o escopo efetivo de um lançamento, com fallback para dados legados. */
export function effectiveTransactionScope(input: ScopeEffectiveInput): TransactionScope {
  if (input.type === "TRANSFER") return "PERSONAL";
  if (isTransactionScope(input.scope)) return input.scope;
  if (input.type === "EXPENSE" && input.isReimbursable) return "PROFESSIONAL";
  const slug = input.categorySlug ?? input.category?.slug ?? null;
  if (
    input.type === "INCOME" &&
    slug === "reembolsos" &&
    input.paymentMethod !== "PAYROLL"
  ) {
    return "PROFESSIONAL";
  }
  return "PERSONAL";
}

export type ResolveScopeFieldsInput = {
  type?: TransactionType | null;
  scope?: TransactionScope | null;
  isReimbursable?: boolean | null;
  existingScope?: TransactionScope | string | null;
  existingIsReimbursable?: boolean | null;
  existingStatus?: ReimbursementStatus | null;
  existingType?: TransactionType | null;
  reimbursementStatus?: ReimbursementStatus | null;
};

export type ResolvedScopeFields = {
  scope: TransactionScope;
  isReimbursable: boolean;
  reimbursementStatus: ReimbursementStatus;
};

/**
 * Resolve os três campos persistidos (`scope`, `isReimbursable`,
 * `reimbursementStatus`) de forma determinística para criação/edição.
 *
 * Precedência do escopo: `scope` explícito > `isReimbursable` legado >
 * escopo existente (edições parciais). TRANSFER, INCOME e REFUND nunca ficam
 * com status de reembolso pendente.
 */
export function resolveScopeFields(input: ResolveScopeFieldsInput): ResolvedScopeFields {
  const type: TransactionType = input.type ?? input.existingType ?? "EXPENSE";

  let target: TransactionScope;
  if (type === "TRANSFER") {
    target = "PERSONAL";
  } else if (isTransactionScope(input.scope)) {
    target = input.scope;
  } else if (typeof input.isReimbursable === "boolean") {
    target = input.isReimbursable ? "PROFESSIONAL" : "PERSONAL";
  } else {
    // Sem sinal explícito no patch: preserva o escopo existente (aceitando
    // também registros legados que só tinham `isReimbursable`).
    if (isTransactionScope(input.existingScope)) {
      target = input.existingScope;
    } else if (input.existingType === "EXPENSE" && input.existingIsReimbursable) {
      target = "PROFESSIONAL";
    } else {
      target = "PERSONAL";
    }
  }

  if (type === "TRANSFER") {
    return { scope: "PERSONAL", isReimbursable: false, reimbursementStatus: "NONE" };
  }

  if (type === "INCOME" || type === "REFUND") {
    return { scope: target, isReimbursable: false, reimbursementStatus: "NONE" };
  }

  // EXPENSE
  if (target === "PERSONAL") {
    return { scope: "PERSONAL", isReimbursable: false, reimbursementStatus: "NONE" };
  }

  let status: ReimbursementStatus;
  if (input.reimbursementStatus && input.reimbursementStatus !== "NONE") {
    status = input.reimbursementStatus;
  } else if (
    input.existingStatus === "RECEIVED" ||
    input.existingStatus === "REJECTED"
  ) {
    status = input.existingStatus;
  } else {
    status = "PENDING";
  }
  return { scope: "PROFESSIONAL", isReimbursable: true, reimbursementStatus: status };
}

/** Aplica localmente (UI otimista) a mudança de escopo preservando o status válido. */
export function predictScopeUpdate(
  tx: {
    type: TransactionType | string;
    scope?: TransactionScope | string | null;
    isReimbursable?: boolean | null;
    reimbursementStatus?: ReimbursementStatus | null;
    category?: { slug?: string | null } | null;
  },
  nextScope: TransactionScope,
): ResolvedScopeFields {
  const existingScope = effectiveTransactionScope(tx);
  return resolveScopeFields({
    type: tx.type as TransactionType,
    scope: nextScope,
    existingScope,
    existingIsReimbursable: tx.isReimbursable ?? false,
    existingStatus: (tx.reimbursementStatus ?? "NONE") as ReimbursementStatus,
    existingType: tx.type as TransactionType,
  });
}

/**
 * `true` quando a edição tira uma despesa PROFISSIONAL já recebida do escopo
 * profissional (ex.: RECEIVED -> PERSONAL ou muda o tipo), exigindo confirmação
 * explícita e estorno atômico do crédito no RefundPocket.
 */
export function needsPocketReversal(
  existing: {
    type: TransactionType | string;
    scope?: TransactionScope | string | null;
    isReimbursable?: boolean | null;
    reimbursementStatus?: ReimbursementStatus | null;
    category?: { slug?: string | null } | null;
  },
  target: {
    type?: TransactionType | null;
    scope?: TransactionScope | null;
    isReimbursable?: boolean | null;
  },
): boolean {
  if (existing.type !== "EXPENSE") return false;
  const existingScope = effectiveTransactionScope(existing);
  if (existingScope !== "PROFESSIONAL" || existing.reimbursementStatus !== "RECEIVED") {
    return false;
  }
  const nextType: TransactionType = target.type ?? "EXPENSE";
  const resolved = resolveScopeFields({
    type: nextType,
    scope: target.scope,
    isReimbursable: target.isReimbursable,
    existingScope,
    existingIsReimbursable: existing.isReimbursable ?? true,
    existingStatus: existing.reimbursementStatus,
    existingType: "EXPENSE",
  });
  return nextType !== "EXPENSE" || resolved.scope !== "PROFESSIONAL";
}
