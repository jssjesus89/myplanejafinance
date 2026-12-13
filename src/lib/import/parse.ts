import Papa from "papaparse";
import type { ParsedFile, RawDirection, RawRow } from "@/lib/import/types";

export type { ParsedFile, RawRow };

const MAX_ROWS = 2000;

const IGNORE = [
  "saldo anterior",
  "saldo atual",
  "saldo disponivel",
  "total da fatura",
  "total de compras",
  "limite disponivel",
  "limite total",
  "pagamento minimo",
  "vencimento",
  "fatura anterior",
  "valor total",
  "total de vencimentos",
  "total de descontos",
  "base de calculo",
];

function normalize(value: string) {
  return value
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .trim();
}

export function normalizeImportText(value: string) {
  return normalize(value);
}

/** Converte "R$ 1.234,56", "1.234,56-" e "(1.234,56)" em 1234.56. */
export function parseAmount(raw: string): number {
  return Math.abs(parseSignedAmount(raw));
}

/**
 * Interpreta valores com sinal. Débitos aparecem como "-10,00", "10,00 D"
 * ou "(10,00)" nos formatos bancários mais comuns.
 */
export function parseSignedAmount(raw: string): number {
  if (raw === null || raw === undefined) return 0;
  let value = String(raw).trim();
  if (!value) return 0;

  const parenthesized = /^\(.*\)$/.test(value);
  const trailingD = /\s*d$/i.test(value);
  const trailingC = /\s*c$/i.test(value);
  const negative = /^-/.test(value) || parenthesized || trailingD;

  value = value
    .replace(/R\$/gi, "")
    .replace(/[DC]$/i, "")
    .replace(/[()]/g, "")
    .replace(/\s/g, "")
    .replace(/[^\d.,-]/g, "")
    .replace(/-/g, "")
    .trim();

  if (!value) return 0;

  if (value.includes(",")) {
    value = value.replace(/\./g, "").replace(",", ".");
  } else {
    const dots = (value.match(/\./g) ?? []).length;
    if (dots > 1) {
      const parts = value.split(".");
      const decimals = parts.pop() ?? "00";
      value = `${parts.join("")}.${decimals}`;
    }
  }

  const parsed = Number.parseFloat(value);
  if (!Number.isFinite(parsed)) return 0;
  const signed = Number(parsed.toFixed(2));
  if (negative || trailingD) return -signed;
  if (parenthesized) return -signed;
  if (trailingC) return signed;
  return signed;
}

/** Lê percentuais como "1,71% a.m.", "17,10%" ou "0,95". */
export function parseRate(raw: string): number | null {
  if (!raw) return null;
  const hasPercent = raw.includes("%");
  const match = raw.replace(/\./g, "").match(/-?\d+(?:,\d+)?/);
  if (!match) return null;
  const value = Number.parseFloat(match[0].replace(",", "."));
  if (!Number.isFinite(value)) return null;
  if (hasPercent) return Number((value / 100).toFixed(6));
  return value > 1 ? Number((value / 100).toFixed(6)) : Number(value.toFixed(6));
}

export function parseInteger(raw: string): number | null {
  const match = String(raw).match(/\d+/);
  if (!match) return null;
  const value = Number.parseInt(match[0], 10);
  return Number.isFinite(value) ? value : null;
}

export function parseDate(raw: string, fallbackYear = new Date().getFullYear()): string | null {
  const value = String(raw).trim();
  if (!value) return null;

  const iso = value.match(/(\d{4})-(\d{2})-(\d{2})/);
  if (iso) return `${iso[1]}-${iso[2]}-${iso[3]}`;

  // OFX usa o formato compacto AAAAMMDD.
  const compact = value.match(/^(\d{4})(\d{2})(\d{2})$/);
  if (compact) {
    const month = Number(compact[2]);
    const day = Number(compact[3]);
    if (month >= 1 && month <= 12 && day >= 1 && day <= 31) {
      return `${compact[1]}-${compact[2]}-${compact[3]}`;
    }
  }

  const br = value.match(/(\d{1,2})[/.-](\d{1,2})(?:[/.-](\d{2,4}))?/);
  if (br) {
    const day = br[1].padStart(2, "0");
    const month = br[2].padStart(2, "0");
    let year = br[3] ?? String(fallbackYear);
    if (year.length === 2) year = `20${year}`;
    if (Number(month) > 12 || Number(day) > 31) return null;
    return `${year}-${month}-${day}`;
  }

  return null;
}

export function extractInstallment(description: string) {
  const match = description.match(/\b(\d{1,2})\s*\/\s*(\d{1,2})\b/);
  if (!match) return { current: null as number | null, total: null as number | null };
  const current = Number(match[1]);
  const total = Number(match[2]);
  if (current > 0 && total > 1 && current <= total && total <= 48) {
    return { current, total };
  }
  return { current: null, total: null };
}

export function cleanDescription(raw: string) {
  return String(raw)
    .replace(/\s+/g, " ")
    .replace(/^(compra|pagamento|pix|debito|credito|transacao)\s*[-:]\s*/i, "")
    .trim()
    .slice(0, 120);
}

function isIgnored(description: string) {
  const normalized = normalize(description);
  return IGNORE.some(
    (item) =>
      normalized === item ||
      normalized.startsWith(`${item} `) ||
      normalized.startsWith(`${item}:`),
  );
}

function detectDirection(raw: string): RawDirection | undefined {
  const value = String(raw).trim();
  if (!value) return undefined;
  if (/^-|^\(.*\)$|\s*d$/i.test(value)) return "debit";
  if (/\s*c$/i.test(value) || /^\+/.test(value)) return "credit";
  return undefined;
}

function splitMoneyTokens(line: string): string[] {
  return line.match(/-?(?:R\$\s*)?\d{1,3}(?:\.\d{3})*,\d{2}-?(?:\s*[DC])?/gi) ?? [];
}

function lineValue(line: string): number | null {
  const tokens = splitMoneyTokens(line);
  if (!tokens.length) return null;
  return parseSignedAmount(tokens[tokens.length - 1]);
}

// ---------------------------------------------------------------------------
// Extração de metadados (local, nunca enviada como texto)
// ---------------------------------------------------------------------------

export function extractLabeledMoney(text: string, labels: RegExp[]): number | null {
  for (const line of text.split(/\r?\n/)) {
    const normalized = normalize(line);
    for (const label of labels) {
      if (label.test(normalized)) {
        const value = lineValue(line);
        if (value !== null) return value;
      }
    }
  }
  return null;
}

export function extractLabeledRate(text: string, labels: RegExp[]): number | null {
  for (const line of text.split(/\r?\n/)) {
    const normalized = normalize(line);
    for (const label of labels) {
      if (label.test(normalized)) {
        const match = line.match(/-?\d+(?:[.,]\d+)?\s*%/);
        if (match) return parseRate(match[0]);
      }
    }
  }
  return null;
}

export function extractLabeledInteger(text: string, labels: RegExp[]): number | null {
  for (const line of text.split(/\r?\n/)) {
    const normalized = normalize(line);
    for (const label of labels) {
      if (label.test(normalized)) {
        const match = line.match(/:\s*(\d{1,4})/);
        if (match) return Number.parseInt(match[1], 10);
      }
    }
  }
  return null;
}

export function extractFirstDate(text: string, fallback = new Date()): string {
  const match = text.match(/\b\d{2}[/.-]\d{2}[/.-]\d{2,4}\b/) ?? text.match(/\b\d{4}-\d{2}-\d{2}\b/);
  if (match) {
    const parsed = parseDate(match[0], fallback.getFullYear());
    if (parsed) return parsed;
  }
  return `${fallback.getFullYear()}-${String(fallback.getMonth() + 1).padStart(2, "0")}-${String(
    fallback.getDate(),
  ).padStart(2, "0")}`;
}

// ---------------------------------------------------------------------------
// CSV
// ---------------------------------------------------------------------------

export function parseCsv(text: string): ParsedFile {
  const result = Papa.parse<string[]>(text, {
    skipEmptyLines: "greedy",
    delimiter: "",
  });

  const data = (result.data as unknown as string[][]).filter(
    (row) => Array.isArray(row) && row.some((cell) => String(cell ?? "").trim()),
  );

  if (!data.length) {
    return { rows: [], source: "CSV", warnings: ["Nenhuma linha encontrada no CSV."], meta: { lines: 0 } };
  }

  const header = data[0].map((cell) => normalize(String(cell ?? "")));
  const hasHeader =
    header.some((cell) => cell.includes("data") || cell.includes("date")) &&
    header.some(
      (cell) =>
        cell.includes("valor") ||
        cell.includes("amount") ||
        cell.includes("debito") ||
        cell.includes("credito"),
    );

  const findIndex = (fragments: string[]) =>
    header.findIndex((cell) => fragments.some((fragment) => cell.includes(fragment)));

  let dateIndex = hasHeader ? findIndex(["data", "date"]) : -1;
  let descriptionIndex = hasHeader
    ? findIndex(["descricao", "historico", "lancamento", "memo", "titulo", "estabelecimento", "name"])
    : -1;
  let amountIndex = hasHeader ? findIndex(["valor", "amount", "montante", "value"]) : -1;
  let debitIndex = hasHeader ? findIndex(["debito", "saida", "debit"]) : -1;
  let creditIndex = hasHeader ? findIndex(["credito", "entrada", "credit"]) : -1;

  const body = hasHeader ? data.slice(1) : data;

  if (!hasHeader) {
    const sample = body[0] ?? [];
    sample.forEach((cell, index) => {
      const value = String(cell ?? "");
      if (dateIndex === -1 && parseDate(value)) dateIndex = index;
      else if (
        amountIndex === -1 &&
        /^-?R?\$?\s?[\d.,]+-?$/.test(value.trim()) &&
        /\d/.test(value)
      ) {
        amountIndex = index;
      }
    });
    descriptionIndex = sample.findIndex(
      (cell, index) =>
        index !== dateIndex && index !== amountIndex && String(cell ?? "").trim().length > 2,
    );
  }

  const hasSeparateColumns =
    hasHeader && (debitIndex !== -1 || creditIndex !== -1) && amountIndex === -1;

  if (dateIndex === -1 || descriptionIndex === -1 || (amountIndex === -1 && !hasSeparateColumns)) {
    return {
      rows: [],
      source: "CSV",
      warnings: [
        "Não foi possível identificar as colunas de data, descrição e valor. Exporte com cabeçalho (Data, Descrição, Valor ou Débito/Crédito).",
      ],
      meta: { lines: data.length },
    };
  }

  const rows: RawRow[] = [];
  const warnings: string[] = [];

  for (const row of body) {
    if (rows.length >= MAX_ROWS) {
      warnings.push(`Limite de ${MAX_ROWS} linhas por importação atingido.`);
      break;
    }
    const date = parseDate(String(row[dateIndex] ?? ""));
    const description = cleanDescription(String(row[descriptionIndex] ?? ""));
    if (!date || !description || isIgnored(description)) continue;

    if (hasSeparateColumns) {
      const debitRaw = debitIndex >= 0 ? String(row[debitIndex] ?? "") : "";
      const creditRaw = creditIndex >= 0 ? String(row[creditIndex] ?? "") : "";
      const debit = parseAmount(debitRaw);
      const credit = parseAmount(creditRaw);
      if (debit <= 0 && credit <= 0) continue;
      rows.push({
        date,
        description,
        amount: debit > 0 ? debit : credit,
        direction: debit > 0 ? "debit" : "credit",
      });
      continue;
    }

    const amountRaw = String(row[amountIndex] ?? "");
    const amount = parseAmount(amountRaw);
    if (amount <= 0) continue;
    rows.push({ date, description, amount, direction: detectDirection(amountRaw) });
  }

  return { rows, source: "CSV", warnings, meta: { lines: data.length }, text };
}

// ---------------------------------------------------------------------------
// OFX
// ---------------------------------------------------------------------------

function ofxTag(block: string, tag: string) {
  const match = block.match(new RegExp(`<${tag}>([^<\\r\\n]+)`, "i"));
  return match ? match[1].trim() : "";
}

export function parseOfx(text: string): ParsedFile {
  const blocks = text.match(/<STMTTRN>[\s\S]*?<\/STMTTRN>/gi) ?? [];
  const rows: RawRow[] = [];
  const warnings: string[] = [];

  for (const block of blocks) {
    if (rows.length >= MAX_ROWS) break;
    const rawDate = ofxTag(block, "DTPOSTED");
    const date = rawDate ? parseDate(rawDate.slice(0, 8)) : null;
    const amountRaw = ofxTag(block, "TRNAMT");
    const amount = parseAmount(amountRaw);
    const type = normalize(ofxTag(block, "TRNTYPE"));
    const description = cleanDescription(
      ofxTag(block, "MEMO") || ofxTag(block, "NAME") || "Lançamento importado",
    );

    if (!date || amount <= 0 || isIgnored(description)) continue;

    const direction: RawDirection = /credit|dep|int|directdep/.test(type)
      ? "credit"
      : /debit|payment|fee|atm/.test(type)
        ? "debit"
        : detectDirection(amountRaw) ?? (parseSignedAmount(amountRaw) >= 0 ? "credit" : "debit");

    rows.push({ date, description, amount, direction });
  }

  if (!blocks.length) warnings.push("Nenhuma transação OFX (<STMTTRN>) encontrada.");
  return { rows, source: "OFX", warnings, meta: { lines: blocks.length }, text };
}

// ---------------------------------------------------------------------------
// PDF (pdf.js no navegador, sem upload) e texto de OCR
// ---------------------------------------------------------------------------

export function parsePdfText(text: string, source: "PDF" | "IMAGE" = "PDF"): ParsedFile {
  const rows: RawRow[] = [];
  const lines = text
    .split(/\r?\n/)
    .map((line) => line.replace(/\s+/g, " ").trim())
    .filter(Boolean);

  for (const line of lines) {
    if (rows.length >= MAX_ROWS) break;

    const patterns = [
      /^(\d{1,2}[/.-]\d{1,2}(?:[/.-]\d{2,4})?)\s+(.+?)\s+(-?R?\$?\s?[\d.]+,\d{2})(?:\s*[DC])?\s*$/i,
      /^(.+?)\s+(\d{1,2}[/.-]\d{1,2}(?:[/.-]\d{2,4})?)\s+(-?R?\$?\s?[\d.]+,\d{2})(?:\s*[DC])?\s*$/i,
      /^(\d{1,2}[/.-]\d{1,2}(?:[/.-]\d{2,4})?)\s+(.+?)\s+(-?[\d.]+,\d{2})(?:\s*[DC])?\s+.*$/i,
    ];

    for (const pattern of patterns) {
      const match = line.match(pattern);
      if (!match) continue;

      const dateFirst = parseDate(match[1]) !== null;
      const dateRaw = dateFirst ? match[1] : match[2];
      const descriptionRaw = dateFirst ? match[2] : match[1];
      const amountRaw = match[3];

      const date = parseDate(dateRaw);
      const description = cleanDescription(descriptionRaw);
      const amount = parseAmount(amountRaw);

      if (!date || !description || amount <= 0) continue;
      if (isIgnored(description)) continue;
      if (description.length < 3) continue;

      rows.push({ date, description, amount, direction: detectDirection(amountRaw) });
      break;
    }
  }

  return { rows, source, warnings: [], meta: { lines: rows.length }, text };
}

export async function extractPdfText(file: File): Promise<{ text: string; pages: number }> {
  const pdfjs = await import("pdfjs-dist");
  pdfjs.GlobalWorkerOptions.workerSrc = new URL(
    "pdfjs-dist/build/pdf.worker.min.mjs",
    import.meta.url,
  ).toString();

  const data = new Uint8Array(await file.arrayBuffer());
  const document = await pdfjs.getDocument({ data }).promise;
  const pages: string[] = [];

  for (let pageNumber = 1; pageNumber <= Math.min(document.numPages, 40); pageNumber++) {
    const page = await document.getPage(pageNumber);
    const content = await page.getTextContent();
    const text = content.items.map((item) => ("str" in item ? item.str : "")).join("\n");
    pages.push(text);
  }

  return { text: pages.join("\n"), pages: document.numPages };
}

export async function parsePdf(file: File): Promise<ParsedFile> {
  const { text, pages } = await extractPdfText(file);
  const parsed = parsePdfText(text);
  const warnings = [...parsed.warnings];
  if (parsed.rows.length === 0) {
    warnings.push(
      "Não encontramos linhas no padrão data + descrição + valor. Se o PDF for escaneado, use o OCR local.",
    );
  }
  return { ...parsed, warnings, meta: { lines: parsed.rows.length, pages } };
}

export async function parseFile(file: File): Promise<ParsedFile> {
  const extension = file.name.split(".").pop()?.toLowerCase();

  if (file.size > 8 * 1024 * 1024) {
    throw new Error("Arquivo acima de 8 MB. Reduza o documento e tente novamente.");
  }

  if (extension === "csv") {
    return parseCsv(await file.text());
  }
  if (extension === "ofx") {
    return parseOfx(await file.text());
  }
  if (extension === "pdf") {
    return parsePdf(file);
  }
  throw new Error("Formato não suportado. Use .csv, .ofx, .pdf, .png, .jpg ou .jpeg.");
}

export { splitMoneyTokens, lineValue };
