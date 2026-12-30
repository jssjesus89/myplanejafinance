import { logFailure } from "@/lib/logger";
import { apiError, json, requireApiUser } from "@/lib/api";
import { buildEvolutionReport } from "@/lib/finance/evolution";
import { getServerLocale } from "@/lib/i18n/server";
import {
  getAccounts,
  getDebts,
  getInvestments,
  getMonthlySnapshots,
  getRefundPocket,
  getTransactions,
} from "@/lib/repository";

export const dynamic = "force-dynamic";

/** Evolução mês a mês com comparações, status e dicas contextuais. */
export async function GET(request: Request) {
  const auth = await requireApiUser();
  if (auth.response) return auth.response;

  const url = new URL(request.url);
  const requested = Number(url.searchParams.get("months") ?? 12);
  const months = Number.isFinite(requested) ? Math.max(3, Math.min(24, Math.round(requested))) : 12;

  try {
    const locale = await getServerLocale();
    const [transactions, debts, accounts, refundPocket, investments, snapshots] = await Promise.all([
      getTransactions(auth.user.id, { limit: 5000 }),
      getDebts(auth.user.id),
      getAccounts(auth.user.id),
      getRefundPocket(auth.user.id),
      getInvestments(auth.user.id),
      getMonthlySnapshots(auth.user.id, 120),
    ]);

    const report = buildEvolutionReport({
      transactions,
      debts,
      accounts,
      refundPocket,
      investments,
      snapshots,
      months,
      locale,
    });

    return json({ ok: true, report });
  } catch (error) {
    logFailure("error", "evolution.load_failed", error);
    return apiError("Não foi possível calcular a evolução mensal agora.", 500, "INTERNAL_ERROR");
  }
}
