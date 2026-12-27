/**
 * Leitura de planilhas 100% no navegador com SheetJS (`xlsx`).
 *
 * Suporta .xlsx, .xls, .xlsm, .xlsb, .ods, .csv e .tsv. Converte datas seriais
 * do Excel, lê resultados calculados de fórmulas (valores em cache) e permite
 * escolher quais abas importar.
 */
import { parseTabular } from "@/lib/import/parse";
import type { ParsedFile } from "@/lib/import/types";

export type BinaryFileLike = {
  name: string;
  arrayBuffer: () => Promise<ArrayBuffer>;
};

export const SPREADSHEET_EXTENSIONS = [
  "xlsx",
  "xls",
  "xlsm",
  "xlsb",
  "ods",
  "csv",
  "tsv",
] as const;

export type SheetMatrix = {
  name: string;
  matrix: string[][];
  rowCount: number;
};

export function isSpreadsheetExtension(extension: string | undefined) {
  return Boolean(extension && (SPREADSHEET_EXTENSIONS as readonly string[]).includes(extension));
}

function formatDate(date: Date) {
  // O SheetJS materializa datas como meia-noite UTC; usar componentes UTC
  // evita recuar um dia em fusos negativos (BRT).
  const year = date.getUTCFullYear();
  const month = String(date.getUTCMonth() + 1).padStart(2, "0");
  const day = String(date.getUTCDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

function serialToIso(
  value: number,
  parse: (serial: number) => { y: number; m: number; d: number } | null,
): string | null {
  const parsed = parse(value);
  if (!parsed) return null;
  return `${parsed.y}-${String(parsed.m).padStart(2, "0")}-${String(parsed.d).padStart(2, "0")}`;
}

type DateHelpers = {
  isDateFormat: (format: string) => boolean;
  parseSerial: (serial: number) => { y: number; m: number; d: number } | null;
};

function cellToString(
  value: unknown,
  format: string | undefined,
  helpers: DateHelpers,
): string {
  if (value === null || value === undefined) return "";
  if (value instanceof Date) return formatDate(value);
  if (typeof value === "number") {
    if (!Number.isFinite(value)) return "";
    // Datas seriais do Excel (células numéricas com formato de data).
    if (format && helpers.isDateFormat(format)) {
      const iso = serialToIso(value, helpers.parseSerial);
      if (iso) return iso;
    }
    // Células monetárias do Excel podem carregar ruído de ponto flutuante
    // (ex.: 10.500000000000002). Normaliza apenas quando o valor já é, de fato,
    // um valor de 2 casas decimais; valores com mais casas seguem intactos.
    const rounded = Math.round(value * 100) / 100;
    if (Number.isFinite(rounded) && Math.abs(value - rounded) < 1e-8) {
      return String(rounded);
    }
    return String(value);
  }
  if (typeof value === "boolean") return value ? "VERDADEIRO" : "FALSO";
  return String(value).replace(/\s+/g, " ").trim();
}

/** Lê o arquivo e devolve todas as abas com matrizes de células em texto. */
export async function readSpreadsheet(file: BinaryFileLike): Promise<SheetMatrix[]> {
  const XLSX = await import("xlsx");
  const helpers: DateHelpers = {
    isDateFormat: (format) => {
      try {
        return XLSX.SSF.is_date(format);
      } catch {
        return false;
      }
    },
    parseSerial: (serial) => {
      const parsed = XLSX.SSF.parse_date_code(serial);
      return parsed ? { y: parsed.y, m: parsed.m, d: parsed.d } : null;
    },
  };
  const buffer = new Uint8Array(await file.arrayBuffer());
  const workbook = XLSX.read(buffer, {
    type: "array",
    cellDates: true,
    cellText: false,
    cellFormula: false,
  });

  const sheets: SheetMatrix[] = [];
  for (const name of workbook.SheetNames) {
    const worksheet = workbook.Sheets[name];
    if (!worksheet || !worksheet["!ref"]) continue;

    const range = XLSX.utils.decode_range(worksheet["!ref"]);
    const matrix: string[][] = [];
    for (let rowIndex = range.s.r; rowIndex <= range.e.r; rowIndex++) {
      const row: string[] = [];
      for (let colIndex = range.s.c; colIndex <= range.e.c; colIndex++) {
        const cell = worksheet[XLSX.utils.encode_cell({ r: rowIndex, c: colIndex })] as
          | { v?: unknown; z?: string; t?: string }
          | undefined;
        row.push(cellToString(cell?.v, cell?.z, helpers));
      }
      matrix.push(row);
    }

    const rowCount = matrix.filter((row) => row.some((cell) => cell.trim())).length;
    if (rowCount === 0) continue;
    sheets.push({ name, matrix, rowCount });
  }

  return sheets;
}

/**
 * Converte as abas selecionadas (ou todas) em lançamentos. Cada aba é tratada
 * como uma tabela independente, com detecção própria de cabeçalho.
 */
export function parseWorkbook(
  sheets: SheetMatrix[],
  options?: { selectedSheets?: string[]; source?: ParsedFile["source"] },
): ParsedFile {
  const selected = options?.selectedSheets?.length
    ? sheets.filter((sheet) => options.selectedSheets!.includes(sheet.name))
    : sheets;

  if (!selected.length) {
    return {
      rows: [],
      source: options?.source ?? "CSV",
      warnings: ["Nenhuma aba não vazia encontrada na planilha."],
      meta: { lines: 0, sheets: sheets.map((sheet) => sheet.name) },
      rawTables: [],
    };
  }

  const rows: ParsedFile["rows"] = [];
  const warnings: string[] = [];

  for (const sheet of selected) {
    const parsed = parseTabular(sheet.matrix, options?.source ?? "CSV");
    if (parsed.rows.length === 0) {
      warnings.push(
        `Aba "${sheet.name}": ${parsed.warnings[0] ?? "nenhum lançamento reconhecido."}`,
      );
      continue;
    }
    // Prefixa a origem para o usuário distinguir de qual aba veio cada linha.
    rows.push(
      ...parsed.rows.map((row) => ({
        ...row,
        description: selected.length > 1 ? `[${sheet.name}] ${row.description}`.slice(0, 120) : row.description,
      })),
    );
    warnings.push(...parsed.warnings.map((warning) => `Aba "${sheet.name}": ${warning}`));
  }

  return {
    rows,
    source: options?.source ?? "CSV",
    warnings,
    meta: { lines: rows.length, sheets: selected.map((sheet) => sheet.name) },
    rawTables: selected.map((sheet) => ({ name: sheet.name, matrix: sheet.matrix })),
  };
}
