import { logFailure } from "@/lib/logger";
import { apiError, json, rateLimitError, requireApiUser } from "@/lib/api";
import { rateLimit } from "@/lib/auth/rate-limit";
import { formatRetryAfterPtBr } from "@/lib/retry-after";
import {
  insightsQuerySchema,
  queryRecordFromUrl,
} from "@/lib/finance/insights-query";
import { getInsightsDatasetForUser } from "@/lib/insights-service";
import { getBiDatasetForUser } from "@/lib/bi/service";
import { firstError } from "@/lib/validators";

export const dynamic = "force-dynamic";

/**
 * GET /api/insights/charts
 *
 * Retorna somente DTOs agregados e sanitizados do usuário autenticado
 * (anti-IDOR: nunca aceita userId na query). Em `mode=index` a normalização
 * Base-100 é feita no servidor — nenhum valor absoluto em reais trafega.
 */
export async function GET(request: Request) {
  const auth = await requireApiUser();
  if (auth.response) return auth.response;

  const limit = await rateLimit(`insights:${auth.user.id}`, 60, 60 * 1000);
  if (!limit.success) {
    return rateLimitError(
      limit,
      `Limite de consultas do laboratório visual atingido. Aguarde ${formatRetryAfterPtBr(limit.retryAfterSeconds)}.`,
      "RATE_LIMITED",
    );
  }

  const url = new URL(request.url);
  const queryObject = queryRecordFromUrl(url);

  const parsed = insightsQuerySchema.safeParse(queryObject);
  if (!parsed.success) {
    return apiError(firstError(parsed.error), 422, "VALIDATION_ERROR");
  }

  try {
    const dataset = await getInsightsDatasetForUser(auth.user.id, {
      month: parsed.data.month,
      range: parsed.data.range,
      days: parsed.data.days,
      scopeView: parsed.data.scopeView,
      mode: parsed.data.mode,
    });
    // Dataset do Estúdio BI no mesmo payload/rota: em `mode=index` os valores
    // já saem normalizados em Base-100 no servidor (nunca BRL na rede).
    let bi: Awaited<ReturnType<typeof getBiDatasetForUser>> | null = null;
    try {
      bi = await getBiDatasetForUser(auth.user.id, { mode: parsed.data.mode });
    } catch (error) {
      logFailure("warn", "insights.charts_bi_unavailable", error);
    }
    return json({
      ok: true,
      dataset,
      bi,
    });
  } catch (error) {
    logFailure("error", "insights.charts_failed", error);
    return apiError(
      "Não foi possível carregar as visualizações agora.",
      500,
      "INTERNAL_ERROR",
    );
  }
}
