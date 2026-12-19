import Papa from "papaparse";
import {
  inferReferenceDate,
  isBalanceOnlyLine,
  isNoiseLine,
  mergeTransactionBlocks,
  parseDateWithReference,
  reconstructLayout,
  reconstructStatementTable,
  repairMojibake,
  splitFutureLines,
  type PdfTextItem,
} from "@/lib/import/layout";
import type { ParsedFile, RawDirection, RawRow } from "@/lib/import/types";

export type { ParsedFile, RawRow };

const MAX_ROWS = 2000;

const IGNORE = [
  "saldo anterior",
  "saldo atual",
  "saldo disponivel",
  "saldo do dia",
  "saldo dia",
  "sdo cta",
  "subtotal",
  "a transportar",
  "transportado",
  "resumo",
  "sac",
  "ouvidoria",
  "alo caixa",
  "central de atendimento",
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
  // Bancos brasileiros usam "100,00-" e também "(100,00)" para débitos.
  const trailingMinus = /-(?:\s*[DC])?$/i.test(value);
  const signBeforeDigits = /^[^\d]*-/.test(value) || /\s-\s*\d/.test(value);
  const negative =
    /^-/.test(value) || parenthesized || trailingD || trailingMinus || signBeforeDigits;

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

/**
 * Converte datas seriais do Excel (ex.: 45000) em ISO. A faixa aceita cobre
 * 1954–2119 e evita confundir valores monetários com datas.
 */
export function parseExcelSerial(raw: string): string | null {
  const value = Number(String(raw).trim());
  if (!Number.isFinite(value) || value < 20_000 || value > 80_000) return null;
  const ms = Math.round(value * 86_400_000);
  const date = new Date(Date.UTC(1899, 11, 30) + ms);
  if (Number.isNaN(date.getTime())) return null;
  const year = date.getUTCFullYear();
  const month = String(date.getUTCMonth() + 1).padStart(2, "0");
  const day = String(date.getUTCDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

export function parseDate(raw: string, fallbackYear = new Date().getFullYear()): string | null {
  const value = String(raw).trim();
  if (!value) return null;

  // Data serial do Excel (dias desde 30/12/1899), inclusive quando o formato
  // de data se perdeu na planilha.
  const serial = parseExcelSerial(value);
  if (serial) return serial;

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
  if (/^-|^\(.*\)$|\s*d$/i.test(value) || /-\s*$/.test(value)) return "debit";
  if (/\s*c$/i.test(value) || /^\+/.test(value)) return "credit";
  return undefined;
}

function directionFromLabel(raw: string): RawDirection | undefined {
  const normalized = normalize(raw).replace(/\s+/g, " ").trim();
  if (!normalized) return undefined;
  if (["d", "deb", "debito", "saida", "s"].includes(normalized)) return "debit";
  if (["c", "cred", "credito", "entrada", "e"].includes(normalized)) return "credit";
  if (normalized.startsWith("debit") || normalized.startsWith("said")) return "debit";
  if (normalized.startsWith("credit") || normalized.startsWith("entrad")) return "credit";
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

export function extractLabeledDate(text: string, labels: RegExp[]): string | null {
  for (const line of text.split(/\r?\n/)) {
    const normalized = normalize(line);
    if (!labels.some((label) => label.test(normalized))) continue;
    const match = line.match(/\b\d{1,2}[/.-]\d{1,2}(?:[/.-]\d{2,4})?\b/);
    if (!match) continue;
    const parsed = parseDate(match[0]);
    if (parsed) return parsed;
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

/**
 * Detecção robusta de delimitador para CSV/TSV: considera as primeiras linhas
 * não vazias e escolhe `;`, TAB, `,` ou `|` pela maior contagem total. Evita a
 * heurística do PapaParse escolher vírgula por causa de decimais (`250,00`)
 * em arquivos `;` com linhas de preâmbulo sem separador.
 */
function detectCsvDelimiter(text: string): string {
  const lines = text
    .split(/\r?\n/)
    .filter((line) => line.trim())
    .slice(0, 30);
  const candidates = [";", "\t", ",", "|"];
  let best = ",";
  let bestCount = 0;
  for (const delimiter of candidates) {
    const total = lines.reduce((acc, line) => acc + (line.split(delimiter).length - 1), 0);
    if (total > bestCount) {
      bestCount = total;
      best = delimiter;
    }
  }
  return best;
}

export function parseCsv(text: string): ParsedFile {
  const result = Papa.parse<string[]>(text, {
    skipEmptyLines: "greedy",
    delimiter: detectCsvDelimiter(text),
  });

  const matrix = (result.data as unknown as unknown[][]).map((row) =>
    Array.isArray(row) ? row.map((cell) => String(cell ?? "")) : [],
  );
  const parsed = parseTabular(matrix, "CSV", text);
  return { ...parsed, rawTables: [{ matrix }] };
}

/**
 * Parser universal de matrizes tabulares (CSV, TSV, Excel, ODS). Encontra o
 * cabeçalho mesmo abaixo de linhas de resumo, aceita colunas separadas de
 * débito/crédito e valores com sinal à direita (`100,00-`, `D`, `C`).
 */
export function parseTabular(
  matrix: unknown[][],
  source: "CSV" | "OFX" | "PDF" | "IMAGE" = "CSV",
  text?: string,
): ParsedFile {
  const data = matrix
    .map((row) => (Array.isArray(row) ? row.map((cell) => String(cell ?? "")) : []))
    .filter((row) => row.some((cell) => cell.trim()));

  if (!data.length) {
    return { rows: [], source, warnings: ["Nenhuma linha encontrada na planilha."], meta: { lines: 0 } };
  }

  const hasDateFragment = (cell: string) =>
    /data|date|\bdt\b|\bdia\b|vencimento|competencia|movimentacao/i.test(cell);
  const hasValueFragment = (cell: string) =>
    /valor|amount|montante|value|debito|credito|saida|entrada|debit|credit/i.test(cell);
  // Procura o cabeçalho nas primeiras 20 linhas (algumas planilhas começam
  // com blocos de resumo/título antes da tabela real).
  let headerIndex = -1;
  let header: string[] = [];
  for (let index = 0; index < Math.min(data.length, 20); index++) {
    const normalized = data[index].map((cell) => normalize(cell));
    if (
      normalized.some(hasDateFragment) &&
      normalized.some(hasValueFragment)
    ) {
      headerIndex = index;
      header = normalized;
      break;
    }
  }

  const hasHeader = headerIndex >= 0;
  const findIndex = (fragments: string[], exclude: string[] = []) => {
    const matches = (cell: string, fragment: string) =>
      cell === fragment ||
      cell.startsWith(`${fragment} `) ||
      cell.startsWith(`${fragment}:`) ||
      cell.includes(fragment);
    const allowed = (cell: string) => !exclude.some((token) => cell.includes(token));
    for (const fragment of fragments) {
      const exact = header.findIndex(
        (cell) =>
          allowed(cell) &&
          (cell === fragment || cell.startsWith(`${fragment} `) || cell.startsWith(`${fragment}:`)),
      );
      if (exact >= 0) return exact;
    }
    return header.findIndex(
      (cell) => allowed(cell) && fragments.some((fragment) => matches(cell, fragment)),
    );
  };

  let dateIndex = hasHeader
    ? findIndex(["data", "date", "dt", "dia", "vencimento", "competencia", "movimentacao"])
    : -1;
  let descriptionIndex = hasHeader
    ? findIndex(
        [
          "descricao",
          "historico",
          "lancamento",
          "memo",
          "titulo",
          "estabelecimento",
          "complemento",
          "name",
          "detalhe",
        ],
        ["data", "date"],
      )
    : -1;
  const debitIndex = hasHeader
    ? findIndex(["debito", "saida", "debit"], ["saldo", "tipo", "natureza", "d/c"])
    : -1;
  const creditIndex = hasHeader
    ? findIndex(["credito", "entrada", "credit"], ["saldo", "tipo", "natureza", "d/c"])
    : -1;
  let amountIndex = hasHeader
    ? findIndex(
        ["valor", "amount", "montante", "value"],
        ["debito", "credito", "entrada", "saida", "saldo", "tipo", "natureza", "d/c"],
      )
    : -1;
  if (amountIndex >= 0 && amountIndex === dateIndex) amountIndex = -1;
  const balanceIndex = hasHeader ? findIndex(["saldo", "balance"]) : -1;
  let directionIndex = hasHeader
    ? findIndex(["tipo", "natureza", "d/c", "dc", "debito/credito", "direcao"], ["data", "date"])
    : -1;
  if (directionIndex === dateIndex || directionIndex === descriptionIndex) directionIndex = -1;
  if (directionIndex === amountIndex || directionIndex === balanceIndex) directionIndex = -1;
  if (dateIndex === descriptionIndex) descriptionIndex = -1;

  const body = hasHeader ? data.slice(headerIndex + 1) : data;

  if (!hasHeader) {
    const sample = body.find((row) => row.some((cell) => parseDate(cell))) ?? body[0] ?? [];
    sample.forEach((cell, index) => {
      const value = String(cell ?? "");
      if (dateIndex === -1 && parseDate(value)) dateIndex = index;
      else if (
        amountIndex === -1 &&
        /^-?R?\$?\s?[\d.,]+-?(?:\s*[DC])?$/.test(value.trim()) &&
        /\d/.test(value)
      ) {
        amountIndex = index;
      }
    });
    descriptionIndex = sample.findIndex(
      (cell, index) =>
        index !== dateIndex &&
        index !== amountIndex &&
        index !== debitIndex &&
        index !== creditIndex &&
        String(cell ?? "").trim().length > 2,
    );
  }

  const hasSeparateColumns =
    hasHeader && (debitIndex !== -1 || creditIndex !== -1) && amountIndex === -1;

  if (dateIndex === -1 || descriptionIndex === -1 || (amountIndex === -1 && !hasSeparateColumns)) {
    return {
      rows: [],
      source,
      warnings: [
        "Não foi possível identificar as colunas de data, descrição e valor. Exporte com cabeçalho (Data, Descrição, Valor ou Débito/Crédito).",
      ],
      meta: { lines: data.length },
      ...(text ? { text } : {}),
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

    // Coluna "Tipo/Natureza" com D/C (ou E/S = Entrada/Saída) separa débito e crédito.
    const directionRaw = directionIndex >= 0 ? String(row[directionIndex] ?? "").trim() : "";
    const directionFromColumn = directionFromLabel(directionRaw);

    const balance = balanceIndex >= 0 ? parseSignedAmount(String(row[balanceIndex] ?? "")) : undefined;

    rows.push({
      date,
      description,
      amount,
      direction: directionFromColumn ?? detectDirection(amountRaw),
      ...(balance !== undefined ? { balance } : {}),
    });
  }

  return {
    rows,
    source,
    warnings,
    meta: { lines: data.length },
    ...(text ? { text } : {}),
  };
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

export function parsePdfText(
  text: string,
  source: "PDF" | "IMAGE" = "PDF",
  options?: { referenceDate?: string; extractFuture?: boolean },
): ParsedFile {
  // PDFs de holerite podem vir com acentos em mojibake CP437/CP850.
  const repaired = repairMojibake(text ?? "");
  const referenceDate = options?.referenceDate ?? inferReferenceDate(repaired);
  const rawLines = repaired
    .split(/\r?\n/)
    .map((line) => line.replace(/\s+/g, " ").trim())
    .filter(Boolean);

  const { effective, future } = splitFutureLines(rawLines);
  const rows = extractRowsFromLines(effective, referenceDate);
  const futureRows =
    options?.extractFuture === false ? [] : extractRowsFromLines(future, referenceDate);

  return {
    rows,
    futureRows,
    source,
    warnings: [],
    meta: { lines: rows.length },
    text: repaired,
  };
}

function extractRowsFromLines(lines: string[], referenceDate: string): RawRow[] {
  const rows: RawRow[] = [];

  for (const line of mergeTransactionBlocks(lines)) {
    if (rows.length >= MAX_ROWS) break;
    if (isNoiseLine(line) || isBalanceOnlyLine(line)) continue;

    // Data com ano em qualquer posição; DD/MM apenas no início da linha para
    // não confundir parcelas ("3/10") com datas.
    const fullDate =
      line.match(/\b(\d{1,2})[/.-](\d{1,2})[/.-](\d{2,4})\b/) ??
      line.match(/\b(\d{4})-(\d{2})-(\d{2})\b/);
    const shortDate = line.match(/^(\d{1,2})[/.-](\d{1,2})(?=\s)/);
    const dateToken = fullDate?.[0] ?? shortDate?.[0];

    const moneyTokens = splitMoneyTokens(line);
    const amountRaw = moneyTokens[moneyTokens.length - 1];
    if (!dateToken || !amountRaw) continue;

    const date = parseDateWithReference(dateToken, referenceDate);
    const description = cleanDescription(
      line
        .replace(dateToken, " ")
        .replace(amountRaw, " ")
        .replace(/\s*[DC]\s*$/i, " ")
        .replace(/\s{2,}/g, " "),
    );
    const amount = parseAmount(amountRaw);

    if (!date || !description || amount <= 0) continue;
    if (description.length < 3) continue;
    // Linhas de resumo (apenas valores/datas) e boletos longos não são
    // lançamentos.
    if (!/[A-Za-zÀ-ÿ]{2,}/.test(description.replace(/R\$/gi, ""))) continue;
    if (/\d{20,}/.test(description)) continue;
    if (isIgnored(description) || isNoiseLine(description)) continue;

    rows.push({ date, description, amount, direction: detectDirection(amountRaw) });
  }

  return rows;
}

export async function extractPdfText(
  file: File,
  options?: { maxPages?: number },
): Promise<{ text: string; pages: number; columns: 1 | 2; statementTable: string[][] | null }> {
  const pdfjs = await import("pdfjs-dist");
  pdfjs.GlobalWorkerOptions.workerSrc = new URL(
    "pdfjs-dist/build/pdf.worker.min.mjs",
    import.meta.url,
  ).toString();

  const data = new Uint8Array(await file.arrayBuffer());
  // Hardening pdf.js: sem eval de fontes/JS embutido no PDF; worker local do bundle.
  const document = await pdfjs.getDocument({ data, isEvalSupported: false }).promise;
  const pages: string[] = [];
  let columns: 1 | 2 = 1;
  let statementTable: string[][] | null = null;
  const limit = Math.min(document.numPages, options?.maxPages ?? 60);

  for (let pageNumber = 1; pageNumber <= limit; pageNumber++) {
    const page = await document.getPage(pageNumber);
    const viewport = page.getViewport({ scale: 1 });
    const content = await page.getTextContent();
    const items: PdfTextItem[] = [];
    for (const item of content.items) {
      if (!("str" in item) || !item.str) continue;
      const transform = (item as { transform?: number[] }).transform;
      items.push({
        str: item.str,
        x: transform?.[4] ?? 0,
        y: transform?.[5] ?? 0,
        width: "width" in item ? Number(item.width) : undefined,
        height: "height" in item ? Number(item.height) : undefined,
      });
    }

    const pageTable = reconstructStatementTable(items);
    if (pageTable?.length) {
      statementTable = [...(statementTable ?? []), ...pageTable];
    }

    // Reconstrução espacial: agrupa por coordenadas e detecta 2 colunas.
    const layout = reconstructLayout(items, { pageWidth: viewport.width });
    if (layout.columns === 2) columns = 2;
    pages.push(layout.lines.join("\n"));
  }

  return {
    text: repairMojibake(pages.join("\n")),
    pages: document.numPages,
    columns,
    statementTable,
  };
}

export type ConsolidatedValues = {
  closingBalance: number | null;
  creditLimit: number | null;
  overdraftLimit: number | null;
  invoiceTotal: number | null;
  cetMonthly: number | null;
  cetAnnual: number | null;
};

/**
 * Quadros consolidados de saldos, limites e taxas/CET. Varre o texto completo
 * (inclusive cabeçalhos) para enriquecer os metadados numéricos do documento.
 */
export function extractConsolidated(text: string): ConsolidatedValues {
  return {
    closingBalance: extractLabeledMoney(text, [
      /saldo atual/,
      /saldo final/,
      /saldo disponivel/,
      /saldo do dia/,
      /saldo em conta/,
    ]),
    creditLimit: extractLabeledMoney(text, [
      /limite total/,
      /limite do cartao/,
      /limite de credito/,
      /limite disponivel/,
    ]),
    overdraftLimit: extractLabeledMoney(text, [/limite de cheque especial/, /cheque especial/]),
    invoiceTotal: extractLabeledMoney(text, [
      /total da fatura/,
      /valor total da fatura/,
      /total a pagar/,
    ]),
    cetMonthly: extractLabeledRate(text, [/cet mensal/, /custo efetivo total mensal/]),
    cetAnnual: extractLabeledRate(text, [/cet anual/, /custo efetivo total anual/]),
  };
}

export async function parsePdf(file: File): Promise<ParsedFile> {
  const { text, pages, columns, statementTable } = await extractPdfText(file);
  const parsed = parsePdfText(text, "PDF", { referenceDate: inferReferenceDate(text) });
  const warnings = [...parsed.warnings];
  if (parsed.rows.length === 0) {
    warnings.push(
      "Não encontramos linhas no padrão data + descrição + valor. Para PDF escaneado, o OCR local é acionado automaticamente; verifique a nitidez do arquivo ou use o mapeamento manual.",
    );
  }
  return {
    ...parsed,
    warnings,
    meta: { ...parsed.meta, pages, columns },
    ...(statementTable?.length ? { statementTable } : {}),
  };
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
