import { detectDocumentType, parseWithAdapter } from "@/lib/import/adapters";
import { inferReferenceDate } from "@/lib/import/layout";
import { extractImageText, extractPdfOcr, type OcrProgress } from "@/lib/import/ocr";
import { parseCsv, parseOfx, parsePdf, parsePdfText, type ParsedFile } from "@/lib/import/parse";
import {
  isSpreadsheetExtension,
  parseWorkbook,
  readSpreadsheet,
  type SheetMatrix,
} from "@/lib/import/spreadsheet";
import type { DocumentMetadata, ParserOutput } from "@/lib/import/types";
import type { ImportDocumentType } from "@/lib/types";

export type ParsedDocument = ParsedFile & {
  documentType: ImportDocumentType;
  metadata: DocumentMetadata;
  /** Tipo sugerido pela heurística universal (independente do seletor). */
  detection: ReturnType<typeof detectDocumentType>;
  /** Abas encontradas quando o arquivo é uma planilha. */
  sheets?: Array<{ name: string; rowCount: number }>;
};

export type ParseDocumentOptions = {
  onProgress?: OcrProgress;
  /** Limite de páginas do OCR local (padrão: 12). */
  ocrPageLimit?: number;
  /** Abas da planilha a importar (padrão: todas as não vazias). */
  selectedSheets?: string[];
  /** Páginas máximas lidas de PDFs com camada de texto (padrão: 60). */
  maxPdfPages?: number;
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
    base = await parsePdf(file);
    if (base.meta.pages && base.meta.pages > (options?.maxPdfPages ?? 60)) {
      extraWarnings.push(
        `PDF com ${base.meta.pages} páginas: apenas as ${options?.maxPdfPages ?? 60} primeiras foram lidas.`,
      );
    }
    if (base.meta.columns === 2) {
      extraWarnings.push("Layout de 2 colunas detectado e reconstruído espacialmente.");
    }
    // PDF escaneado: sem texto útil e sem linhas → OCR local do documento.
    if (base.rows.length === 0 && (base.text?.trim().length ?? 0) < 400) {
      try {
        options?.onProgress?.("OCR do PDF escaneado", 0.05);
        const ocr = await extractPdfOcr(file, options?.onProgress, options?.ocrPageLimit ?? 12);
        const parsedOcr = parsePdfText(ocr.text, "PDF", {
          referenceDate: inferReferenceDate(ocr.text),
        });
        base = {
          ...parsedOcr,
          source: "PDF",
          text: ocr.text,
          meta: { ...base.meta, ...parsedOcr.meta, ocr: true },
          warnings: [...base.warnings, "PDF escaneado lido por OCR local."],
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

  const specialized: ParserOutput = parseWithAdapter(documentType, {
    rows: base.rows,
    futureRows: base.futureRows,
    text,
    fileName: file.name,
  });

  // Parsers de holerite/financiamento sintetizam linhas; os demais usam as
  // linhas extraídas do documento e apenas enriquecem a direção/estrutura.
  const rows = specialized.rows.length > 0 ? specialized.rows : base.rows;

  return {
    ...base,
    documentType,
    rows,
    metadata: specialized.metadata ?? emptyMetadata(documentType),
    detection,
    sheets: sheets?.map((sheet) => ({ name: sheet.name, rowCount: sheet.rowCount })),
    warnings: dedupeWarnings([...base.warnings, ...specialized.warnings, ...extraWarnings]),
    meta: { ...base.meta, ocr: base.meta.ocr ?? ocrUsed, sheets: base.meta.sheets },
  };
}

export { DOCUMENT_TYPE_HINTS, DOCUMENT_TYPE_LABELS } from "@/lib/import/types";
export { detectDocumentType } from "@/lib/import/adapters";
