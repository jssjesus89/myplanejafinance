import { z } from "zod";
import { insightsModeSchema, scopeViewSchema } from "@/lib/finance/chart-dtos";

/** Query params estritos do endpoint e da página do Laboratório Visual. */
export const insightsQuerySchema = z
  .object({
    month: z
      .string()
      .regex(/^\d{4}-\d{2}$/, "Mês inválido.")
      .optional(),
    range: z.enum(["current", "last"]).optional(),
    days: z.coerce.number().int().min(1).max(365).optional(),
    scopeView: scopeViewSchema.default("all"),
    mode: insightsModeSchema.default("nominal"),
  })
  .strict();

export type InsightsQuery = z.infer<typeof insightsQuerySchema>;

export function queryRecordFromUrl(url: URL): Record<string, string> {
  const record: Record<string, string> = {};
  for (const key of new Set(url.searchParams.keys())) {
    const values = url.searchParams.getAll(key);
    record[key] = values[values.length - 1] ?? "";
  }
  return record;
}

/** Extrai somente parâmetros conhecidos (para a página RSC não quebrar com extras). */
export function knownQueryRecord(
  params: Record<string, string | string[] | undefined> | undefined,
): Record<string, string> {
  const record: Record<string, string> = {};
  if (!params) return record;
  const allowed = ["month", "range", "days", "scopeView", "mode"] as const;
  for (const key of allowed) {
    const raw = params[key];
    const value = Array.isArray(raw) ? raw[raw.length - 1] : raw;
    if (typeof value === "string" && value.length > 0) record[key] = value;
  }
  return record;
}
