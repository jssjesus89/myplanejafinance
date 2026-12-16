import { clientIpHash, guardRequest, json, requireApiUser } from "@/lib/api";
import { addAuditLog, reconcileExistingUserDuplicates } from "@/lib/repository";
import { revalidateFinancialPaths } from "@/lib/revalidate";

export const dynamic = "force-dynamic";

/**
 * Saneamento retroativo idempotente: converte pagamentos de fatura duplicados
 * (EXPENSE que casam com CreditCardStatement) em TRANSFER e reconstrói os
 * MonthlySnapshots afetados. Protegido por CSRF (guardRequest) e sessão.
 */
export async function POST(request: Request) {
  const guard = guardRequest(request);
  if (guard) return guard;

  const auth = await requireApiUser();
  if (auth.response) return auth.response;

  const reconciled = await reconcileExistingUserDuplicates(auth.user.id);

  await addAuditLog({
    userId: auth.user.id,
    action: "transaction.reconcile",
    ipHash: clientIpHash(request),
    metadata: { reconciled, snapshotsRebuilt: true },
  });
  revalidateFinancialPaths();

  return json({
    ok: true,
    reconciled,
    converted: reconciled,
    snapshotsRebuilt: true,
    message:
      reconciled > 0
        ? `${reconciled} pagamento(s) de fatura conciliado(s) como transferência.`
        : "Nenhuma duplicidade de pagamento de fatura encontrada.",
  });
}
