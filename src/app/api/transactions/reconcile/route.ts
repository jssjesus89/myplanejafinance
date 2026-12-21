import { clientIpHash, guardRequest, json, rateLimitError, requireApiUser } from "@/lib/api";
import { rateLimit } from "@/lib/auth/rate-limit";
import { formatRetryAfterPtBr } from "@/lib/retry-after";
import {
  addAuditLog,
  reconcileCrossAccountTransfers,
  reconcileExistingUserDuplicates,
} from "@/lib/repository";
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

  // Ação explícita do usuário ("reconciliar novamente"): pode reconverter
  // lançamentos com override manual de tipo, reiniciando o override.
  const cardReconciled = await reconcileExistingUserDuplicates(auth.user.id, {
    respectManualOverride: false,
  });
  const crossAccountPairs = await reconcileCrossAccountTransfers(auth.user.id, {
    respectManualOverride: false,
  });
  const converted = cardReconciled + crossAccountPairs * 2;

  await addAuditLog({
    userId: auth.user.id,
    action: "transaction.reconcile",
    ipHash: clientIpHash(request),
    metadata: { reconciled: converted, snapshotsRebuilt: true, crossAccountPairs },
  });
  revalidateFinancialPaths();

  return json({
    ok: true,
    reconciled: converted,
    converted,
    crossAccountPairs,
    snapshotsRebuilt: true,
    message:
      crossAccountPairs > 0 && cardReconciled === 0
        ? `${crossAccountPairs} transferência(s) entre contas próprias conciliada(s).`
        : converted > 0
          ? `${converted} lançamento(s) conciliado(s) como transferência.`
          : "Nenhuma duplicidade de pagamento de fatura encontrada.",
  });
}
