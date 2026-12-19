"use client";

import { mutate } from "swr";

/**
 * Limpa todo o cache SWR em memória sem revalidar. Deve ser chamado em logout,
 * logout-all, troca de conta, exclusão de conta e reset financeiro para evitar
 * vazamento visual de dados entre sessões em dispositivos compartilhados.
 */
export function clearSwrCache(): void {
  void mutate(() => true, undefined, { revalidate: false });
}
