"use client";

import { mutate } from "swr";
import { clearBiClientState } from "@/lib/bi/client-state";

/**
 * Limpa todo o cache SWR em memória sem revalidar e o estado local do BI.
 * Deve ser chamado em logout, logout-all, troca de conta, exclusão de conta e
 * reset financeiro para evitar vazamento visual de dados entre sessões em
 * dispositivos compartilhados.
 */
export function clearSwrCache(): void {
  void mutate(() => true, undefined, { revalidate: false });
  clearBiClientState();
}
