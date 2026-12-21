/**
 * Regras puras (client + server) para alteração bidirecional do tipo de
 * lançamento (`INCOME`, `EXPENSE`, `REFUND`, `TRANSFER`), isolamento contábil
 * com `Category.kind` e desvinculação de conciliações.
 */
import type { TransactionType } from "@/lib/types";

export type CategoryFlowKind = "INCOME" | "EXPENSE";
export type TransactionTypeFlow = "INCOME" | "EXPENSE" | "TRANSFER";

/** Fluxo contábil do tipo: `EXPENSE` e `REFUND` compartilham o fluxo de saída. */
export function transactionTypeFlow(
  type: TransactionType | string | null | undefined,
): TransactionTypeFlow {
  if (type === "INCOME") return "INCOME";
  if (type === "TRANSFER") return "TRANSFER";
  return "EXPENSE";
}

/**
 * `Category.kind` esperado para o tipo: `INCOME` para entradas; `EXPENSE` para
 * saídas/estornos; `null` para `TRANSFER` (neutro — qualquer categoria é aceita).
 */
export function categoryKindForTransactionType(
  type: TransactionType | string | null | undefined,
): CategoryFlowKind | null {
  if (type === "INCOME") return "INCOME";
  if (type === "TRANSFER") return null;
  return "EXPENSE";
}

/** `true` quando a categoria é compatível com o tipo (TRANSFER aceita qualquer uma). */
export function isCategoryKindCompatible(
  type: TransactionType | string | null | undefined,
  kind: string | null | undefined,
): boolean {
  const expected = categoryKindForTransactionType(type);
  if (!expected) return true;
  if (expected === "INCOME") return kind === "INCOME";
  return kind !== "INCOME";
}

/** `true` quando o tipo muda entre fluxos contábeis (Entrada ↔ Saída/Estorno/Transferência). */
export function isTypeFlowChange(
  from: TransactionType | string | null | undefined,
  to: TransactionType | string | null | undefined,
): boolean {
  return transactionTypeFlow(from) !== transactionTypeFlow(to);
}

/** Slug da categoria fallback para o tipo (null para TRANSFER). */
export function fallbackCategorySlugForType(
  type: TransactionType | string | null | undefined,
): "outras-receitas" | "outros" | null {
  if (type === "INCOME") return "outras-receitas";
  if (type === "EXPENSE" || type === "REFUND") return "outros";
  return null;
}

/**
 * Encontra a categoria fallback (`outras-receitas` para INCOME; `outros` para
 * EXPENSE/REFUND) na lista do usuário, respeitando o `kind` quando presente.
 */
export function findFallbackCategory<T extends { slug: string; kind: string }>(
  categories: T[],
  type: TransactionType | string | null | undefined,
): T | null {
  const slug = fallbackCategorySlugForType(type);
  if (!slug) return null;
  const expected = categoryKindForTransactionType(type);
  return (
    categories.find(
      (category) =>
        category.slug === slug &&
        (expected === "INCOME" ? category.kind === "INCOME" : category.kind !== "INCOME"),
    ) ??
    categories.find((category) => category.slug === slug) ??
    null
  );
}

/**
 * Tipo coerente para a ponta oposta de um par `transferGroupId` ao desvincular:
 * se a ponta editada virar entrada/estorno, a oposta é saída; caso contrário,
 * entrada.
 */
export function oppositeTypeAfterUnlink(
  editedType: TransactionType | string | null | undefined,
): TransactionType {
  return editedType === "INCOME" || editedType === "REFUND" ? "EXPENSE" : "INCOME";
}
