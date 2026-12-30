import { logFailure } from "@/lib/logger";
import {
  apiError,
  clientIpHash,
  guardRequest,
  json,
  readJson,
  requireApiUser,
} from "@/lib/api";
import { buildInvestmentSuggestion } from "@/lib/finance";
import { getIndicators } from "@/lib/market";
import {
  addAuditLog,
  createInvestment,
  getDashboardData,
  getInvestments,
} from "@/lib/repository";
import { firstError, investmentSchema } from "@/lib/validators";
import { revalidateFinancialPaths } from "@/lib/revalidate";
import { getServerLocale } from "@/lib/i18n/server";

export const dynamic = "force-dynamic";

export async function GET() {
  const auth = await requireApiUser();
  if (auth.response) return auth.response;

  try {
    const locale = await getServerLocale();
    const [dashboard, indicators, investments] = await Promise.all([
      getDashboardData(auth.user.id),
      getIndicators(),
      getInvestments(auth.user.id),
    ]);

    const maxDebtRate = Math.max(
      ...dashboard.debts
        .filter((d) => d.kind === "PAYROLL_LOAN" || d.kind === "VEHICLE")
        .map((d) => d.monthlyRate),
      0.018,
    );

    const suggestion = buildInvestmentSuggestion({
      totalDebt: dashboard.metrics.totalDebt,
      freeCashFlow: dashboard.metrics.freeCashFlow,
      emergencyFund: dashboard.refundPocket,
      monthlyExpenses: dashboard.metrics.monthlyExpenses,
      monthlyIncome: dashboard.metrics.monthlyIncome,
      cdiMonthly: indicators.cdiMonthly,
      selicMonthly: indicators.selicMonthly,
      maxDebtRate,
      locale,
    });

    return json({
      ok: true,
      indicators,
      suggestion,
      investments,
      portfolio: {
        total: Number(
          investments
            .filter((investment) => investment.isActive)
            .reduce((acc, investment) => acc + investment.currentValue, 0)
            .toFixed(2),
        ),
        contributed: Number(
          investments
            .filter((investment) => investment.isActive)
            .reduce((acc, investment) => acc + investment.principal, 0)
            .toFixed(2),
        ),
        monthlyContribution: Number(
          investments
            .filter((investment) => investment.isActive)
            .reduce((acc, investment) => acc + investment.monthlyContribution, 0)
            .toFixed(2),
        ),
      },
      context: {
        totalDebt: dashboard.metrics.totalDebt,
        freeCashFlow: dashboard.metrics.freeCashFlow,
        emergencyFund: dashboard.refundPocket,
        monthlyExpenses: dashboard.metrics.monthlyExpenses,
        monthlyIncome: dashboard.metrics.monthlyIncome,
        maxDebtRate,
        checkingBalance: dashboard.metrics.checkingBalance,
        monthlyContribution: Math.max(0, dashboard.metrics.freeCashFlow * 0.5),
        isDemo: dashboard.isDemo,
      },
    });
  } catch (error) {
    logFailure("error", "investments.list_failed", error);
    return apiError("Não foi possível calcular as sugestões agora.", 500, "INTERNAL_ERROR");
  }
}

/** Cadastra uma posição de investimento (valores numéricos, sem PII). */
export async function POST(request: Request) {
  const guard = await guardRequest(request);
  if (guard) return guard;

  const auth = await requireApiUser();
  if (auth.response) return auth.response;

  const body = await readJson(request);
  if (!body) return apiError("Corpo da requisição inválido.", 400);

  const parsed = investmentSchema.safeParse(body);
  if (!parsed.success) return apiError(firstError(parsed.error), 422, "VALIDATION_ERROR");

  try {
    const investment = await createInvestment(auth.user.id, parsed.data);
    await addAuditLog({
      userId: auth.user.id,
      action: "investment.created",
      ipHash: clientIpHash(request),
      metadata: { kind: investment.kind },
    });
    revalidateFinancialPaths();
    return json({ ok: true, investment });
  } catch (error) {
    logFailure("error", "investments.create_failed", error);
    return apiError("Não foi possível salvar a posição agora.", 500, "INTERNAL_ERROR");
  }
}
