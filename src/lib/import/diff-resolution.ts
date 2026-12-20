/**
 * Helpers client-safe de resolução do diff de importação (sem dependências de
 * Node). Mantido separado de `diff.ts` — que usa `node:crypto` para os
 * fingerprints no servidor — para poder ser importado por componentes de
 * cliente sem arrastar módulos nativos para o bundle do navegador.
 */
import type {
  ImportDiffItem,
  ImportMetadataDiffEntry,
  ImportResolutionAction,
} from "@/lib/import/diff";

/**
 * Detecta troca de holerite provisório por definitivo da mesma competência
 * (o `metadataDiff` reporta `isProvisional: true → false`).
 */
export function isProvisionalPayslipUpgrade(
  metadataDiff: Array<Pick<ImportMetadataDiffEntry, "field" | "before" | "after">>,
): boolean {
  return metadataDiff.some(
    (entry) =>
      entry.field === "isProvisional" && entry.before === true && entry.after === false,
  );
}

/**
 * Ação padrão sugerida para um item do diff. O padrão seguro é
 * `KEEP_EXISTING`; a exceção é o upgrade de holerite provisório → definitivo,
 * em que o definitivo substitui o provisório por padrão (regra legada
 * "definitivo > provisório"), salvo bloqueio explícito.
 */
export function defaultResolutionForDiffItem(
  item: Pick<ImportDiffItem, "status" | "provisionalBlocked">,
  options?: { provisionalUpgrade?: boolean },
): ImportResolutionAction {
  if (item.status !== "DIFF_FOUND" || item.provisionalBlocked) return "KEEP_EXISTING";
  return options?.provisionalUpgrade ? "REPLACE" : "KEEP_EXISTING";
}
