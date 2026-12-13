import { apiError, clientIpHash, guardRequest, json, readJson, requireApiUser } from "@/lib/api";
import { rateLimit } from "@/lib/auth/rate-limit";
import { smartParse, smartParseSchema } from "@/lib/import/smart-parse";
import { addAuditLog } from "@/lib/repository";
import { firstError } from "@/lib/validators";

export const dynamic = "force-dynamic";

/**
 * Reconhecimento multi-instituição: recebe somente texto/linhas já
 * sanitizados no navegador e devolve o tipo de documento + lançamentos
 * estruturados. Usa Gemini quando configurado; heurística como fallback.
 */
export async function POST(request: Request) {
  const guard = guardRequest(request);
  if (guard) return guard;

  const auth = await requireApiUser();
  if (auth.response) return auth.response;

  const limit = await rateLimit(`smart-parse:${auth.user.id}`, 20, 5 * 60 * 1000);
  if (!limit.success) {
    return apiError(
      "Limite de classificações atingido. Aguarde alguns minutos.",
      429,
      "RATE_LIMITED",
    );
  }

  const body = await readJson(request);
  if (!body) return apiError("Corpo da requisição inválido.", 400);

  const parsed = smartParseSchema.safeParse(body);
  if (!parsed.success) return apiError(firstError(parsed.error), 422, "VALIDATION_ERROR");

  const result = await smartParse(parsed.data);

  await addAuditLog({
    userId: auth.user.id,
    action: "import.smart_parse",
    ipHash: clientIpHash(request),
    metadata: {
      source: result.source,
      documentType: result.documentType,
      confidence: result.confidence,
      rows: result.rows.length,
    },
  });

  return json({ ok: true, ...result });
}
