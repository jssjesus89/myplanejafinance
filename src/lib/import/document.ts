import { detectDocumentType, parseWithAdapter } from "@/lib/import/adapters";
import {
  runCreditCardPdfCascade,
  type CreditCardExtractionInfo,
} from "@/lib/import/credit-card-cascade";
import { inspectManualTable } from "@/lib/import/generic-bank-statement";
import { inferReferenceDate } from "@/lib/import/layout";
import { extractImageText, extractPdfOcr, type OcrProgress } from "@/lib/import/ocr";
import { parseCsv, parseOfx, parsePdf, parsePdfText, type ParsedFile } from "@/lib/import/parse";
import {
  isSpreadsheetExtension,
  parseWorkbook,
  readSpreadsheet,
  type SheetMatrix,
} from "@/lib/import/spreadsheet";
import type {
  BankStatementParseInfo,
  DocumentMetadata,
  ParserContext,
  ParserOutput,
  StatementManualMapping,
  StatementManualTableInfo,
} from "@/lib/import/types";
import type { ImportDocumentType } from "@/lib/types";

export type ParsedDocument = ParsedFile & {
  documentType: ImportDocumentType;
  metadata: DocumentMetadata;
  /** Tipo sugerido pela heurística universal (independente do seletor). */
  detection: ReturnType<typeof detectDocumentType>;
  /** Abas encontradas quando o arquivo é uma planilha. */
  sheets?: Array<{ name: string; rowCount: number }>;
  /** Adaptador/camada/confiança usados no extrato bancário (somente cliente). */
  statementInfo?: BankStatementParseInfo;
  /** Metadados da primeira tabela bruta para o mapeamento manual assistido. */
  manualTable?: StatementManualTableInfo | null;
  /**
   * Passagem vencedora da cascata local (somente faturas de cartão em PDF).
   * Exibida no preview; nunca é enviada ao servidor.
   */
  extraction?: CreditCardExtractionInfo;
};

export type ParseDocumentOptions = {
  onProgress?: OcrProgress;
  /** Limite de páginas do OCR local (padrão: 12). */
  ocrPageLimit?: number;
  /** Abas da planilha a importar (padrão: todas as não vazias). */
  selectedSheets?: string[];
  /** Páginas máximas lidas de PDFs com camada de texto (padrão: 60). */
  maxPdfPages?: number;
  /** Força um adaptador/perfil bancário específico (seleção manual no wizard). */
  adapterId?: string | null;
  /** Mapeamento manual de colunas para arquivos tabulares (CSV/Excel). */
  manualMapping?: StatementManualMapping | null;
};

function dedupeWarnings(warnings: string[]) {
  return Array.from(new Set(warnings.filter(Boolean)));
}

function emptyMetadata(documentType: ImportDocumentType): DocumentMetadata {
  return {
    documentType,
    totals: { total: 0, income: 0, expenses: 0, reimbursable: 0, installments: 0 },
  };
}

const IMAGE_EXTENSIONS = ["png", "jpg", "jpeg", "webp"];

/**
 * Orquestrador client-side: identifica o tipo de arquivo, extrai texto/linhas
 * localmente (PDF.js com reconstrução espacial, SheetJS, OCR tesseract.js) e
 * aplica o adaptador especializado do tipo de documento.
 */
export async function parseDocument(
  file: File,
  documentType: ImportDocumentType,
  options?: ParseDocumentOptions,
): Promise<ParsedDocument> {
  const extension = file.name.split(".").pop()?.toLowerCase();

  if (file.size > 8 * 1024 * 1024) {
    throw new Error("Arquivo acima de 8 MB. Reduza o documento e tente novamente.");
  }

  let base: ParsedFile;
  let ocrUsed = false;
  const extraWarnings: string[] = [];
  let sheets: SheetMatrix[] | undefined;
  let creditCardOutput: ParserOutput | null = null;
  let creditCardExtraction: CreditCardExtractionInfo | undefined;

  if (extension === "csv") {
    base = parseCsv(await file.text());
  } else if (extension === "tsv") {
    // PapaParse detecta tabulação automaticamente.
    base = parseCsv(await file.text());
  } else if (extension === "ofx") {
    base = parseOfx(await file.text());
  } else if (isSpreadsheetExtension(extension)) {
    sheets = await readSpreadsheet(file);
    base = parseWorkbook(sheets, { selectedSheets: options?.selectedSheets });
    if (sheets.length > 1) {
      extraWarnings.push(
        `Planilha com ${sheets.length} aba(s) não vazia(s): ${sheets
          .map((sheet) => `${sheet.name} (${sheet.rowCount} linhas)`)
          .join(", ")}.`,
      );
    }
  } else if (extension === "pdf") {
    if (documentType === "CREDIT_CARD") {
      // Cascata local: Passagem 1 geométrica → Passagem 2 (estratégias
      // alternativas + OCR local) somente quando a prova real/suspeitas exigem.
      const cascade = await runCreditCardPdfCascade({
        extractLayout: (layout) =>
          parsePdf(file, { layout, maxPages: options?.maxPdfPages }),
        extractOcr: async () => {
          options?.onProgress?.("OCR do PDF escaneado", 0.05);
          const ocr = await extractPdfOcr(file, options?.onProgress, options?.ocrPageLimit ?? 12);
          const parsedOcr = parsePdfText(ocr.text, "PDF", {
            referenceDate: inferReferenceDate(ocr.text),
          });
          const ocrWarnings: string[] = [];
          if (!ocr.text.trim()) {
            ocrWarnings.push(
              "OCR local não reconheceu texto legível no PDF. Verifique a nitidez do arquivo e tente novamente.",
            );
          }
          return {
            ...parsedOcr,
            source: "PDF",
            text: ocr.text,
            meta: { ...parsedOcr.meta, ocr: true, pages: ocr.pages },
            warnings: [
              ...ocrWarnings,
              ...parsedOcr.warnings,
              "PDF escaneado lido por OCR local.",
            ],
          };
        },
      });
      base = cascade.winner.parsed;
      creditCardOutput = cascade.winner.output;
      creditCardExtraction = cascade.extraction;
      extraWarnings.push(...cascade.warnings);
      ocrUsed = base.meta.ocr === true;
    } else {
      base = await parsePdf(file, { maxPages: options?.maxPdfPages });
    }
    if (base.meta.pages && base.meta.pages > (options?.maxPdfPages ?? 60)) {
      extraWarnings.push(
        `PDF com ${base.meta.pages} páginas: apenas as ${options?.maxPdfPages ?? 60} primeiras foram lidas.`,
      );
    }
    if (base.meta.columns === 2) {
      extraWarnings.push("Layout de 2 colunas detectado e reconstruído espacialmente.");
    }
    // PDF escaneado (demais documentos): sem texto útil e sem linhas → OCR local.
    if (
      documentType !== "CREDIT_CARD" &&
      base.rows.length === 0 &&
      (base.text?.trim().length ?? 0) < 400
    ) {
      try {
        options?.onProgress?.("OCR do PDF escaneado", 0.05);
        const ocr = await extractPdfOcr(file, options?.onProgress, options?.ocrPageLimit ?? 12);
        const parsedOcr = parsePdfText(ocr.text, "PDF", {
          referenceDate: inferReferenceDate(ocr.text),
        });
        const ocrWarnings: string[] = [];
        if (!ocr.text.trim()) {
          ocrWarnings.push(
            "OCR local não reconheceu texto legível no PDF. Verifique a nitidez do arquivo e tente novamente.",
          );
        }
        base = {
          ...parsedOcr,
          source: "PDF",
          text: ocr.text,
          meta: { ...base.meta, ...parsedOcr.meta, ocr: true },
          // Descarta o aviso do PDF sem camada de texto: após o OCR, valem os
          // avisos do texto reconhecido e do adaptador especializado.
          warnings: [...ocrWarnings, ...parsedOcr.warnings, "PDF escaneado lido por OCR local."],
        };
        ocrUsed = true;
      } catch (error) {
        extraWarnings.push(
          `OCR do PDF indisponível: ${error instanceof Error ? error.message : "erro desconhecido"}.`,
        );
      }
    }
  } else if (IMAGE_EXTENSIONS.includes(extension ?? "")) {
    options?.onProgress?.("OCR da imagem", 0.05);
    const text = await extractImageText(file, options?.onProgress);
    const parsed = parsePdfText(text, "IMAGE", { referenceDate: inferReferenceDate(text) });
    base = {
      ...parsed,
      source: "IMAGE",
      meta: { ...parsed.meta, ocr: true },
      warnings: [...parsed.warnings, "Imagem lida por OCR local."],
    };
    ocrUsed = true;
  } else {
    throw new Error(
      "Formato não suportado. Use .csv, .tsv, .ofx, .pdf, .xlsx, .xls, .xlsm, .xlsb, .ods, .png, .jpg, .jpeg ou .webp.",
    );
  }

  const text = base.text ?? "";
  const detection = detectDocumentType({
    text,
    rows: base.rows,
    fileName: file.name,
  });

  const context: ParserContext = {
    rows: base.rows,
    futureRows: base.futureRows,
    text,
    fileName: file.name,
    statementTable: base.statementTable,
    rawTables: base.rawTables,
    source: base.source,
    referenceDate: inferReferenceDate(text),
  };
  const specialized: ParserOutput =
    creditCardOutput ??
    (documentType === "BANK_STATEMENT"
      ? parseWithAdapter(documentType, context, {
          adapterId: options?.adapterId ?? null,
          manualMapping: options?.manualMapping ?? null,
        })
      : parseWithAdapter(documentType, context));

  // Extratos bancários usam somente as linhas do motor em camadas (já
  // filtradas/ordenadas); os demais parsers preservam o fallback histórico.
  const rows =
    documentType === "BANK_STATEMENT"
      ? specialized.rows
      : specialized.rows.length > 0
        ? specialized.rows
        : base.rows;
  const manualTable =
    documentType === "BANK_STATEMENT" && base.rawTables?.length
      ? inspectManualTable(base.rawTables)
      : null;

  return {
    ...base,
    documentType,
    rows,
    metadata: specialized.metadata ?? emptyMetadata(documentType),
    detection,
    sheets: sheets?.map((sheet) => ({ name: sheet.name, rowCount: sheet.rowCount })),
    warnings: dedupeWarnings([...base.warnings, ...specialized.warnings, ...extraWarnings]),
    meta: { ...base.meta, ocr: base.meta.ocr ?? ocrUsed, sheets: base.meta.sheets },
    ...(specialized.statementInfo ? { statementInfo: specialized.statementInfo } : {}),
    manualTable,
    ...(creditCardExtraction ? { extraction: creditCardExtraction } : {}),
  };
}

export { DOCUMENT_TYPE_HINTS, DOCUMENT_TYPE_LABELS } from "@/lib/import/types";
export { detectDocumentType } from "@/lib/import/adapters";
