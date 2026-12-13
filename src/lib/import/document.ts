import { parseBankStatement } from "@/lib/import/bank-statement";
import { parseCreditCard } from "@/lib/import/credit-card";
import { parseFinancing } from "@/lib/import/financing";
import { extractImageText, extractPdfOcr, type OcrProgress } from "@/lib/import/ocr";
import { parseOtherExpense } from "@/lib/import/other-expense";
import { parseCsv, parseOfx, parsePdf, parsePdfText, type ParsedFile } from "@/lib/import/parse";
import { parsePayslip } from "@/lib/import/payslip";
import type { DocumentMetadata, ParserOutput } from "@/lib/import/types";
import type { ImportDocumentType } from "@/lib/types";

export type ParsedDocument = ParsedFile & {
  documentType: ImportDocumentType;
  metadata: DocumentMetadata;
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

function runSpecializedParser(
  documentType: ImportDocumentType,
  input: { rows: ParsedFile["rows"]; text: string; fileName?: string },
): ParserOutput {
  switch (documentType) {
    case "BANK_STATEMENT":
      return parseBankStatement(input);
    case "PAYSLIP":
      return parsePayslip(input);
    case "CREDIT_CARD":
      return parseCreditCard(input);
    case "FINANCING_VEHICLE":
      return parseFinancing(input, "FINANCING_VEHICLE");
    case "FINANCING_REAL_ESTATE":
      return parseFinancing(input, "FINANCING_REAL_ESTATE");
    case "OTHER_EXPENSE":
      return parseOtherExpense(input);
    default:
      return { rows: input.rows, metadata: emptyMetadata(documentType), warnings: [] };
  }
}

/**
 * Orquestrador client-side: identifica o tipo de arquivo, extrai texto/linhas
 * localmente (PDF.js + OCR tesseract.js) e aplica o parser especializado.
 */
export async function parseDocument(
  file: File,
  documentType: ImportDocumentType,
  options?: { onProgress?: OcrProgress },
): Promise<ParsedDocument> {
  const extension = file.name.split(".").pop()?.toLowerCase();

  if (file.size > 8 * 1024 * 1024) {
    throw new Error("Arquivo acima de 8 MB. Reduza o documento e tente novamente.");
  }

  let base: ParsedFile;
  let ocrUsed = false;
  const extraWarnings: string[] = [];

  if (extension === "csv") {
    const text = await file.text();
    base = parseCsv(text);
  } else if (extension === "ofx") {
    const text = await file.text();
    base = parseOfx(text);
  } else if (extension === "pdf") {
    base = await parsePdf(file);
    // PDF escaneado: sem texto útil e sem linhas → OCR local do documento.
    if (base.rows.length === 0 && (base.text?.trim().length ?? 0) < 400) {
      try {
        options?.onProgress?.("OCR do PDF escaneado", 0.05);
        const ocr = await extractPdfOcr(file, options?.onProgress);
        const parsedOcr = parsePdfText(ocr.text, "PDF");
        base = {
          ...base,
          rows: parsedOcr.rows,
          text: ocr.text,
          meta: { ...base.meta, ocr: true },
          warnings: [...base.warnings, "PDF escaneado lido por OCR local."],
        };
        ocrUsed = true;
      } catch (error) {
        extraWarnings.push(
          `OCR do PDF indisponível: ${error instanceof Error ? error.message : "erro desconhecido"}.`,
        );
      }
    }
  } else if (["png", "jpg", "jpeg", "webp"].includes(extension ?? "")) {
    options?.onProgress?.("OCR da imagem", 0.05);
    const text = await extractImageText(file, options?.onProgress);
    const parsed = parsePdfText(text, "IMAGE");
    base = {
      ...parsed,
      source: "IMAGE",
      meta: { lines: parsed.rows.length, ocr: true },
      warnings: [...parsed.warnings, "Imagem lida por OCR local."],
    };
    ocrUsed = true;
  } else {
    throw new Error("Formato não suportado. Use .csv, .ofx, .pdf, .png, .jpg, .jpeg ou .webp.");
  }

  const text = base.text ?? "";
  const specialized = runSpecializedParser(documentType, {
    rows: base.rows,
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
    metadata: specialized.metadata,
    warnings: dedupeWarnings([...base.warnings, ...specialized.warnings, ...extraWarnings]),
    meta: { ...base.meta, ocr: base.meta.ocr ?? ocrUsed },
  };
}

export { DOCUMENT_TYPE_HINTS, DOCUMENT_TYPE_LABELS } from "@/lib/import/types";
