import { json, requireApiUser } from "@/lib/api";
import { getPublicAccountsOverview } from "@/lib/repository";

export const dynamic = "force-dynamic";

/**
 * Lista as contas anonimizadas do usuário e o resumo consolidado.
 * DTO estrito: somente `{ id, displayAlias, sortOrder, isActive, balance,
 * overdraftLimit, usedOverdraft, availableOverdraft, openingBalance,
 * lastStatementDate, lastBalanceVerified }` + `consolidated`.
 * Nunca expõe nome/COMPE/ISPB de banco, perfil, adaptador ou hash.
 */
export async function GET() {
  const auth = await requireApiUser();
  if (auth.response) return auth.response;

  const overview = await getPublicAccountsOverview(auth.user.id);
  return json({ ok: true, ...overview });
}
