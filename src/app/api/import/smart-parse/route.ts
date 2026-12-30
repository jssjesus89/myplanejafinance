import {
  apiError,
  clientIpHash,
  guardRequest,
  json,
  rateLimitError,
  readJson,
  requireApiUser,
} from "@/lib/api";
import { rateLimit } from "@/lib/auth/rate-limit";
import { formatRetryAfterPtBr } from "@/lib/retry-after";
import {
  SMART_PARSE_MAX_ROWS,
  SMART_PARSE_MAX_TEXT_LENGTH,
  smartParse,
  smartParseSchema,
} from "@/lib/import/smart-parse";
import { addAuditLog } from "@/lib/repository";
import { firstError } from "@/lib/validators";

export const dynamic = "force-dynamic";

/**
 * Reconhecimento multi-instituição: recebe somente texto/linhas já
 * sanitizados no navegador e devolve o tipo de documento + lançamentos
 * estruturados. Usa Gemini somente com SMART_PARSE_AI_ENABLED=true e chave;
 * caso contrário, heurística 100% local.
 */
export async function POST(request: Request) {
  const guard = await guardRequest(request);
  if (guard) return guard;

  const auth = await requireApiUser();
  if (auth.response) return auth.response;

  const limit = await rateLimit(`smart-parse:${auth.user.id}`, 20, 15 * 60 * 1000);
  if (!limit.success) {
    return rateLimitError(
      limit,
      `Limite de classificações atingido. Aguarde ${formatRetryAfterPtBr(limit.retryAfterSeconds)}.`,
      "RATE_LIMITED",
    );
  }

  const body = await readJson(request);
  if (!body) return apiError("Corpo da requisição inválido.", 400);

  if (typeof body === "object" && body !== null) {
    const candidate = body as { text?: unknown; rows?: unknown };
    if (
      (typeof candidate.text === "string" &&
        candidate.text.length > SMART_PARSE_MAX_TEXT_LENGTH) ||
      (Array.isArray(candidate.rows) && candidate.rows.length > SMART_PARSE_MAX_ROWS)
    ) {
      return apiError(
        "Payload excede o limite permitido para classificação.",
        413,
        "PAYLOAD_TOO_LARGE",
      );
    }
  }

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
