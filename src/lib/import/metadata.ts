/**
 * Metadados de importação: contrato fechado e limpeza de legado.
 *
 * Novos lotes nunca persistem identidade de instituição em
 * `ImportBatch.metadata.bank` (sem bankCode/profileId/adapterId). Registros
 * antigos são redigidos em leitura/exportação e por rotina idempotente.
 */
import { sanitizePayslipDescription } from "@/lib/sanitizer";
import type { StatementParserLayer } from "@/lib/types";

export const LEGACY_BANK_IDENTIFIER_KEYS = ["bankCode", "profileId", "adapterId"] as const;

export type LegacyBankMetadataLike = Record<string, unknown> & {
  bank?: Record<string, unknown>;
};

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}

/** Retorna uma cópia profunda (JSON-safe) sem os identificadores legados de banco. */
export function sanitizeLegacyImportMetadata(
  metadata: unknown,
): Record<string, unknown> | null {
  if (!isPlainObject(metadata)) return null;
  let cloned: Record<string, unknown>;
  try {
    cloned = JSON.parse(JSON.stringify(metadata)) as Record<string, unknown>;
  } catch {
    cloned = { ...metadata };
  }
  if (isPlainObject(cloned.bank)) {
    const bank = { ...(cloned.bank as Record<string, unknown>) };
    for (const key of LEGACY_BANK_IDENTIFIER_KEYS) delete bank[key];
    cloned.bank = bank;
  }
  if (isPlainObject(cloned.payslip)) {
    const payslip = { ...(cloned.payslip as Record<string, unknown>) };
    if (Array.isArray(payslip.items)) {
      payslip.items = payslip.items.map((item) => {
        if (!isPlainObject(item)) return item;
        const code = typeof item.code === "string" ? item.code : "";
        const sanitized = sanitizePayslipDescription(
          typeof item.description === "string" ? item.description : "",
        );
        return {
          ...item,
          description:
            sanitized.text || `Rubrica ${code}`.slice(0, 80),
        };
      });
    }
    cloned.payslip = payslip;
  }
  return cloned;
}

export function metadataHasLegacyBankIdentifiers(metadata: unknown): boolean {
  if (!isPlainObject(metadata) || !isPlainObject(metadata.bank)) return false;
  return LEGACY_BANK_IDENTIFIER_KEYS.some((key) => key in (metadata.bank as Record<string, unknown>));
}

/**
 * Monta o metadata seguro a persistir no ImportBatch: remove qualquer campo
 * legado de banco, garante `accountId` resolvido no servidor e `scopeSummary`
 * recalculado. Nunca inclui o token efêmero `accountMatchKey`.
 */
export function buildStoredImportMetadata(input: {
  metadata?: Record<string, unknown> | null;
  scopeSummary: Record<string, number>;
  accountId?: string | null;
}): Record<string, unknown> {
  const base = sanitizeLegacyImportMetadata(input.metadata ?? {}) ?? {};
  const next: Record<string, unknown> = { ...base, scopeSummary: input.scopeSummary };
  if (isPlainObject(next.bank)) {
    const bank = { ...(next.bank as Record<string, unknown>) };
    if (input.accountId) bank.accountId = input.accountId;
    // Garante que nenhum identificador de instituição sobreviva ao storage.
    for (const key of LEGACY_BANK_IDENTIFIER_KEYS) delete bank[key];
    next.bank = bank;
  }
  return next;
}

export function parserLayerFromStatementInfo(input: {
  layer?: 1 | 2 | 3 | 4 | null;
  smartParseAssist?: boolean;
  manual?: boolean;
}): StatementParserLayer {
  if (input.manual || input.layer === 4) return "MANUAL";
  if (input.smartParseAssist) return "SMART_PARSE";
  if (input.layer === 1) return "DEDICATED";
  if (input.layer === 2) return "PROFILE";
  return "GENERIC";
}
