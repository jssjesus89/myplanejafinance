import Papa from "papaparse";
import type { ImportSource } from "@/lib/types";

export type RawRow = {
  date: string;
  description: string;
  amount: number;
};

export type ParsedFile = {
  rows: RawRow[];
  source: Exclude<ImportSource, "MANUAL">;
  warnings: string[];
  meta: { lines: number; pages?: number };
};

const MAX_ROWS = 2000;
const IGNORE = [
  "saldo anterior",
  "saldo atual",
  "total da fatura",
  "total de compras",
  "limite disponivel",
  "limite total",
  "pagamento minimo",
  "vencimento",
  "fatura anterior",
  "valor total",
];

function normalize(value: string) {
  return value
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .trim();
}

export function parseAmount(raw: string): number {
  if (!raw) return 0;
  let value = String(raw)
    .replace(/R\$/gi, "")
    .replace(/\s/g, "")
    .replace(/[^\d.,-]/g, "")
    .trim();

  const negative = value.startsWith("-");
  value = value.replace(/-/g, "");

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
  return Math.abs(Number(parsed.toFixed(2)));
}

export function parseDate(raw: string, fallbackYear = new Date().getFullYear()): string | null {
  const value = String(raw).trim();
  if (!value) return null;

  const iso = value.match(/(\d{4})-(\d{2})-(\d{2})/);
  if (iso) return `${iso[1]}-${iso[2]}-${iso[3]}`;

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

function extractInstallment(description: string) {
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
  return IGNORE.some((item) => normalized === item || normalized.startsWith(`${item} `));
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
  const hasHeader = header.some((cell) => cell.includes("data") || cell.includes("date")) &&
    header.some((cell) => cell.includes("valor") || cell.includes("amount"));

  const findIndex = (fragments: string[]) =>
    header.findIndex((cell) => fragments.some((fragment) => cell.includes(fragment)));

  let dateIndex = hasHeader ? findIndex(["data", "date"]) : -1;
  let descriptionIndex = hasHeader ? findIndex(["descricao", "historico", "lancamento", "memo", "titulo", "estabelecimento", "name"]) : -1;
  let amountIndex = hasHeader ? findIndex(["valor", "amount", "montante", "value"]) : -1;

  const body = hasHeader ? data.slice(1) : data;

  if (!hasHeader) {
    const sample = body[0] ?? [];
    sample.forEach((cell, index) => {
      const value = String(cell ?? "");
      if (dateIndex === -1 && parseDate(value)) dateIndex = index;
      else if (amountIndex === -1 && /^-?R?\$?\s?[\d.,]+$/.test(value.trim()) && /\d/.test(value)) amountIndex = index;
    });
    descriptionIndex = sample.findIndex(
      (cell, index) =>
        index !== dateIndex && index !== amountIndex && String(cell ?? "").trim().length > 2,
    );
  }

  if (dateIndex === -1 || descriptionIndex === -1 || amountIndex === -1) {
    return {
      rows: [],
      source: "CSV",
      warnings: [
        "Não foi possível identificar as colunas de data, descrição e valor. Exporte com cabeçalho (Data, Descrição, Valor).",
      ],
      meta: { lines: data.length },
    };
  }

  const rows: RawRow[] = [];
  const warnings: string[] = [];

  for (const [index, row] of body.entries()) {
    if (rows.length >= MAX_ROWS) {
      warnings.push(`Limite de ${MAX_ROWS} linhas por importação atingido.`);
      break;
    }
    const date = parseDate(String(row[dateIndex] ?? ""));
    const description = cleanDescription(String(row[descriptionIndex] ?? ""));
    const amount = parseAmount(String(row[amountIndex] ?? ""));
    if (!date || !description || amount <= 0) continue;
    if (isIgnored(description)) continue;
    rows.push({ date, description, amount });
    void index;
  }

  return { rows, source: "CSV", warnings, meta: { lines: data.length } };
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
    const amount = parseAmount(ofxTag(block, "TRNAMT"));
    const description = cleanDescription(ofxTag(block, "MEMO") || ofxTag(block, "NAME") || "Lançamento importado");

    if (!date || amount <= 0 || isIgnored(description)) continue;

    rows.push({ date, description, amount });
  }

  if (!blocks.length) warnings.push("Nenhuma transação OFX (<STMTTRN>) encontrada.");
  return { rows, source: "OFX", warnings, meta: { lines: blocks.length } };
}

// ---------------------------------------------------------------------------
// PDF (pdf.js no navegador, sem upload)
// ---------------------------------------------------------------------------

function parsePdfLines(text: string): RawRow[] {
  const rows: RawRow[] = [];
  const lines = text.split(/\r?\n/).map((line) => line.replace(/\s+/g, " ").trim()).filter(Boolean);

  for (const line of lines) {
    if (rows.length >= MAX_ROWS) break;

    const patterns = [
      /^(\d{1,2}[/.-]\d{1,2}(?:[/.-]\d{2,4})?)\s+(.+?)\s+(-?R?\$?\s?[\d.]+,\d{2})\s*$/i,
      /^(.+?)\s+(\d{1,2}[/.-]\d{1,2}(?:[/.-]\d{2,4})?)\s+(-?R?\$?\s?[\d.]+,\d{2})\s*$/i,
      /^(\d{1,2}[/.-]\d{1,2}(?:[/.-]\d{2,4})?)\s+(.+?)\s+(-?[\d.]+,\d{2})\s+.*$/i,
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

      rows.push({ date, description, amount });
      break;
    }
  }

  return rows;
}

export async function parsePdf(file: File): Promise<ParsedFile> {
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
    const text = content.items
      .map((item) => ("str" in item ? item.str : ""))
      .join("\n");
    pages.push(text);
  }

  const rows = parsePdfLines(pages.join("\n"));
  const warnings: string[] = [];
  if (rows.length === 0) {
    warnings.push(
      "Não encontramos linhas no padrão data + descrição + valor. PDFs escaneados (imagem) não podem ser lidos sem OCR.",
    );
  }

  return {
    rows,
    source: "PDF",
    warnings,
    meta: { lines: rows.length, pages: document.numPages },
  };
}

export async function parseFile(file: File): Promise<ParsedFile> {
  const extension = file.name.split(".").pop()?.toLowerCase();

  if (file.size > 8 * 1024 * 1024) {
    throw new Error("Arquivo acima de 8 MB. Reduza o extrato e tente novamente.");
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
  throw new Error("Formato não suportado. Use .csv, .ofx ou .pdf.");
}

export { extractInstallment };
