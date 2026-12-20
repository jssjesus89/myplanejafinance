import { z } from "zod";
import {
  apiError,
  clientIpHash,
  guardRequest,
  json,
  readJson,
  requireApiUser,
} from "@/lib/api";
import { exportReportIdSchema } from "@/lib/finance/chart-dtos";
import { addAuditLog } from "@/lib/repository";
import { firstError } from "@/lib/validators";

export const dynamic = "force-dynamic";

const exportAuditSchema = z
  .object({
    chartId: exportReportIdSchema,
    format: z.enum(["CSV", "PNG", "SVG", "PRINT"]),
    anonymizedIndex: z.boolean(),
  })
  .strict();

/**
 * POST /api/insights/export-audit
 *
 * Registra a exportação de um relatório/gráfico sem armazenar valores
 * financeiros, descrições ou qualquer PII (`privacy.report_exported`).
 */
export async function POST(request: Request) {
  const guard = await guardRequest(request);
  if (guard) return guard;

  const auth = await requireApiUser();
  if (auth.response) return auth.response;

  const body = await readJson(request);
  if (!body) return apiError("Corpo da requisição inválido.", 400);

  const parsed = exportAuditSchema.safeParse(body);
  if (!parsed.success) {
    return apiError(firstError(parsed.error), 422, "VALIDATION_ERROR");
  }

  await addAuditLog({
    userId: auth.user.id,
    action: "privacy.report_exported",
    ipHash: clientIpHash(request),
    metadata: {
      chartId: parsed.data.chartId,
      format: parsed.data.format,
      anonymizedIndex: parsed.data.anonymizedIndex,
    },
  });

  return json({ ok: true });
}
