import { apiError, json, requireApiUser } from "@/lib/api";
import { buildInvestmentSuggestion } from "@/lib/finance";
import { getIndicators } from "@/lib/market";
import { getDashboardData } from "@/lib/repository";

export const dynamic = "force-dynamic";

export async function GET() {
  const auth = await requireApiUser();
  if (auth.response) return auth.response;

  try {
    const [dashboard, indicators] = await Promise.all([
      getDashboardData(auth.user.id),
      getIndicators(),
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
    });

    return json({
      ok: true,
      indicators,
      suggestion,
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
    console.error("[investments]", error);
    return apiError("Não foi possível calcular as sugestões agora.", 500, "INTERNAL_ERROR");
  }
}
