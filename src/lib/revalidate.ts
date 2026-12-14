import { revalidatePath } from "next/cache";

/**
 * Invalida o cache de renderização das telas que dependem de dados
 * financeiros. Deve ser chamado após qualquer mutação (importação,
 * lançamentos, reset, investimentos).
 */
export function revalidateFinancialPaths() {
  for (const path of ["/dashboard", "/cartao", "/parecer", "/evolucao", "/transacoes"]) {
    revalidatePath(path);
  }
}
