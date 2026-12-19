import { clientIpHash, guardRequest, json, rateLimitError, requireApiUser } from "@/lib/api";
import { rateLimit } from "@/lib/auth/rate-limit";
import { formatRetryAfterPtBr } from "@/lib/retry-after";
import { addAuditLog, reconcileExistingUserDuplicates } from "@/lib/repository";
import { revalidateFinancialPaths } from "@/lib/revalidate";

export const dynamic = "force-dynamic";

/**
 * Saneamento retroativo idempotente: converte pagamentos de fatura duplicados
 * (EXPENSE que casam com CreditCardStatement) em TRANSFER e reconstrói os
 * MonthlySnapshots afetados. Protegido por CSRF (guardRequest) e sessão.
 */
export async function POST(request: Request) {
  const guard = await guardRequest(request);
  if (guard) return guard;

  const auth = await requireApiUser();
  if (auth.response) return auth.response;

  const limit = await rateLimit(`reconcile:${auth.user.id}`, 10, 15 * 60 * 1000);
  if (!limit.success) {
    return rateLimitError(
      limit,
      `Limite de reconciliações atingido. Aguarde ${formatRetryAfterPtBr(limit.retryAfterSeconds)}.`,
      "RATE_LIMITED",
    );
  }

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
