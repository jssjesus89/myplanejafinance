import { logFailure } from "@/lib/logger";
import { z } from "zod";
import { detectDocumentType } from "@/lib/import/adapters";
import { auditRowAnomalies, parseDate, parsePdfText } from "@/lib/import/parse";
import { redactDocumentText, sanitizeDescription } from "@/lib/sanitizer";
import { env } from "@/lib/env";
import { IMPORT_DOCUMENT_TYPES } from "@/lib/types";
import type { ImportDocumentType } from "@/lib/types";
import type { RawAmountFormat } from "@/lib/import/types";

export const SMART_PARSE_MAX_TEXT_LENGTH = 32_768;
export const SMART_PARSE_MAX_ROWS = 500;

export const smartParseRowSchema = z
  .object({
    date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Data inválida."),
    description: z.string().trim().min(1).max(120),
    amount: z.coerce.number().positive().max(1_000_000),
    direction: z.enum(["credit", "debit"]).optional(),
  })
  .strict();

/**
 * O endpoint recebe exclusivamente texto/linhas já sanitizados no navegador.
 * `.strict()` rejeita qualquer campo extra (arquivo, CPF, conta, nome).
 */
export const smartParseSchema = z
  .object({
    text: z.string().max(SMART_PARSE_MAX_TEXT_LENGTH).optional(),
    rows: z.array(smartParseRowSchema).max(SMART_PARSE_MAX_ROWS).optional(),
    fileName: z.string().max(120).optional(),
  })
  .strict()
  .refine(
    (input) =>
      (input.text?.trim().length ?? 0) >= 20 || (input.rows?.length ?? 0) > 0,
    { message: "Envie texto sanitizado ou ao menos uma linha." },
  );

export type SmartParseInput = z.infer<typeof smartParseSchema>;

export type SmartParseRow = {
  date: string;
  description: string;
  amount: number;
  direction?: "credit" | "debit";
  /** Anomalia de valor detectada no texto/linha (nunca silenciosa). */
  amountSuspect?: boolean;
  parseWarnings?: string[];
};

export type SmartParseResult = {
  source: "ai" | "heuristic";
  documentType: ImportDocumentType;
  confidence: number;
  scores: Array<{ documentType: ImportDocumentType; score: number }>;
  rows: SmartParseRow[];
  warnings: string[];
};

const MAX_AI_TEXT = 14_000;

function heuristicRows(
  input: SmartParseInput,
  documentType?: ImportDocumentType,
): SmartParseRow[] {
  const parsedRows = input.text ? parsePdfText(input.text, "PDF").rows : [];
  const sourceRows: Array<
    SmartParseRow & {
      amountFormat?: string;
      hadDecimalSeparator?: boolean;
      amountSuspect?: boolean;
      parseWarnings?: string[];
    }
  > = input.rows
    ? input.rows
    : parsedRows.map((row) => ({
        date: row.date,
        description: row.description,
        amount: row.amount,
        direction: row.direction,
        amountFormat: row.amountFormat,
        hadDecimalSeparator: row.hadDecimalSeparator,
        amountSuspect: row.amountSuspect,
        parseWarnings: row.parseWarnings,
      }));

  const rows: SmartParseRow[] = [];
  for (const row of sourceRows.slice(0, 500)) {
    const sanitized = sanitizeDescription(row.description, { transactionContext: true });
    if (!sanitized.text) continue;
    const date = parseDate(row.date);
    if (!date) continue;
    const anomaly = auditRowAnomalies({
      description: row.description,
      amountFormat: row.amountFormat as RawAmountFormat | undefined,
      hadDecimalSeparator: row.hadDecimalSeparator,
      integerAmount: Number.isInteger(Number(row.amount)),
      requireDecimalSeparator: documentType === "CREDIT_CARD",
    });
    const warnings = Array.from(
      new Set([...(row.parseWarnings ?? []), ...anomaly.warnings]),
    );
    const amountSuspect = Boolean(row.amountSuspect || anomaly.amountSuspect || warnings.length);
    rows.push({
      date,
      description: sanitized.text,
      amount: Number(Number(row.amount).toFixed(2)),
      direction: row.direction,
      ...(amountSuspect ? { amountSuspect: true, parseWarnings: warnings } : {}),
    });
  }
  return rows;
}

/** Fallback universal determinístico, sem chamadas externas. */
export function heuristicSmartParse(input: SmartParseInput): SmartParseResult {
  const detection = detectDocumentType({
    text: input.text,
    rows: input.rows,
    fileName: input.fileName,
  });

  return {
    source: "heuristic",
    documentType: detection.documentType,
    confidence: detection.confidence,
    scores: detection.scores,
    rows: heuristicRows(input, detection.documentType),
    warnings: [],
  };
}

const aiResponseSchema = z.object({
  documentType: z.enum(IMPORT_DOCUMENT_TYPES),
  confidence: z.coerce.number().min(0).max(1).optional(),
  rows: z
    .array(
      z.object({
        date: z.string().max(40),
        description: z.string().max(200),
        amount: z.coerce.number().min(0).max(10_000_000),
        direction: z.enum(["credit", "debit"]).optional(),
      }),
    )
    .max(500)
    .optional(),
});

function buildPrompt(text: string, rows: SmartParseInput["rows"]) {
  const sample = rows?.length
    ? rows
        .slice(0, 200)
        .map((row) => `${row.date} | ${row.description} | ${row.amount} | ${row.direction ?? "-"}`)
        .join("\n")
    : "";

  return `Você é um classificador de documentos financeiros brasileiros.
Classifique o documento em um dos tipos:
BANK_STATEMENT (extrato bancário), PAYSLIP (holerite/folha), CREDIT_CARD (fatura de cartão),
FINANCING_VEHICLE (financiamento de veículo), FINANCING_REAL_ESTATE (financiamento imobiliário),
OTHER_EXPENSE (boleto, recibo, conta de consumo).

O conteúdo já foi sanitizado (sem CPF, CNPJ, conta, cartão ou nomes). Responda SOMENTE JSON:
{"documentType":"...","confidence":0.0,"rows":[{"date":"YYYY-MM-DD","description":"texto limpo","amount":0,"direction":"debit"}]}

Regras:
- Não invente lançamentos; extraia apenas os visíveis.
- Valores sempre positivos; "direction" indica crédito/débito.
- Ignore linhas de saldo diário, blocos legais, SAC/ouvidoria e simulações.
- Datas sem ano usam o ano do vencimento/fechamento do documento.

LINHAS ESTRUTURADAS:
${sample.slice(0, MAX_AI_TEXT)}

TEXTO DO DOCUMENTO:
${text.slice(0, MAX_AI_TEXT)}`;
}

async function runGemini(input: SmartParseInput, sanitizedText: string): Promise<SmartParseResult> {
  const { GoogleGenAI } = await import("@google/genai");
  const ai = new GoogleGenAI({ apiKey: env.geminiApiKey });

  const response = await ai.models.generateContent({
    model: "gemini-2.5-flash",
    contents: buildPrompt(sanitizedText, input.rows),
    config: { responseMimeType: "application/json", temperature: 0.1 },
  });

  const raw = response.text ?? "";
  const parsed = aiResponseSchema.parse(JSON.parse(raw));
  const heuristic = heuristicSmartParse(input);

  const rows: SmartParseRow[] = [];
  for (const row of parsed.rows ?? []) {
    const sanitized = sanitizeDescription(row.description, { transactionContext: true });
    const date = parseDate(row.date);
    if (!sanitized.text || !date || row.amount <= 0) continue;
    const anomaly = auditRowAnomalies({
      description: row.description,
      integerAmount: Number.isInteger(Number(row.amount)),
      requireDecimalSeparator: parsed.documentType === "CREDIT_CARD",
    });
    rows.push({
      date,
      description: sanitized.text,
      amount: Number(row.amount.toFixed(2)),
      direction: row.direction,
      ...(anomaly.amountSuspect
        ? { amountSuspect: true, parseWarnings: anomaly.warnings }
        : {}),
    });
  }

  return {
    source: "ai",
    documentType: parsed.documentType,
    confidence: parsed.confidence ?? 0.75,
    scores: heuristic.scores,
    rows: rows.length > 0 ? rows : heuristic.rows,
    warnings: [],
  };
}

/**
 * Classificação multi-instituição: usa Gemini 2.5 Flash somente com opt-in
 * explícito (`SMART_PARSE_AI_ENABLED=true` E `GEMINI_API_KEY`); caso contrário
 * (ou em qualquer falha), cai automaticamente no classificador heurístico local.
 */
export async function smartParse(input: SmartParseInput): Promise<SmartParseResult> {
  const sanitizedText = input.text
    ? redactDocumentText(input.text).text
    : "";
  const safeRows = input.rows?.map((row) => {
    const sanitized = sanitizeDescription(row.description, { transactionContext: true });
    return {
      ...row,
      description: sanitized.text || "[DESCRICAO REMOVIDA]",
    };
  });
  const safeInput: SmartParseInput = safeRows ? { ...input, rows: safeRows } : input;

  if (!env.smartParseAiEnabled || !env.geminiApiKey) {
    return heuristicSmartParse(safeInput);
  }

  try {
    return await runGemini(safeInput, sanitizedText);
  } catch (error) {
    logFailure("warn", "smart_parse.ai_unavailable", error);
    return {
      ...heuristicSmartParse(safeInput),
      warnings: ["Classificação por IA indisponível; resultado heurístico aplicado."],
    };
  }
}
