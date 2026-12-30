import Papa from "papaparse";
import { isValidCivilDateParts, isValidCivilDateString } from "@/lib/date";
import {
  BRL_NUMBER_SOURCE,
  parseAmount,
  parseSignedAmount,
  tryParseMoney,
} from "@/lib/money";
import {
  inferReferenceDate,
  isBalanceOnlyLine,
  isNoiseLine,
  mergeTransactionBlocks,
  normalizeDateSpacing,
  parseDateWithReference,
  reconstructLayout,
  reconstructStatementTable,
  repairMojibake,
  splitFutureLines,
  type LayoutOptions,
  type PdfTextItem,
} from "@/lib/import/layout";
import type {
  ImportSkippedLine,
  ParsedFile,
  RawAmountFormat,
  RawDirection,
  RawRow,
  SkippedLineReason,
} from "@/lib/import/types";

export type { ParsedFile, RawRow };
export { parseAmount, parseSignedAmount, tryParseMoney };

const MAX_ROWS = 2000;
const MAX_SKIPPED_LINES = 200;

export const MONEY_PARSE_WARNING_INTEGER =
  "Valor sem centavos (,XX): possível valor inteiro ou fragmentado.";
export const MONEY_PARSE_WARNING_RESIDUAL_CURRENCY =
  "Símbolo R$ residual na descrição — possível valor fragmentado.";
export function moneyParseWarningTrailingDigits(digits: string) {
  return `Dígitos isolados adjacentes ao valor ("${digits}") — possível valor fragmentado.`;
}
export function moneyParseWarningResidualCents(fragment: string) {
  return `Fragmento de centavos residual na descrição ("${fragment}") — possível valor fragmentado.`;
}

function normalizeExtractedLine(value: string): string {
  return normalizeDateSpacing(String(value ?? "").replace(/\s+/g, " ").trim());
}

const STORE_NUMBER_PREFIX =
  /\b(?:loja|lojas|filial|unidade|pdv|caixa|terminal|posto|auto\s+posto|mercado|supermercado|farm[aá]cia|magazine|magalu|n[ºo°]|numero|número|cod|c[oó]digo|conta|cart[aã]o)\s*(?:n[ºo°.]*\s*)?[-#]?\s*$/i;

function trailingSuspectDigits(value: string): string | null {
  const match = value.match(/(?:^|\s)(\d{1,4})$/);
  if (!match) return null;
  const digits = match[1]!;
  // Ano válido no fim não é resíduo monetário.
  if (/^(?:19|20)\d{2}$/.test(digits)) return null;
  const prefix = value.slice(0, value.length - digits.length);
  // Evita falso positivo em parcela XX/YY e em loja/unidade numerada óbvia.
  if (/\/\s*$/.test(prefix)) return null;
  if (STORE_NUMBER_PREFIX.test(prefix)) return null;
  return digits;
}

/**
 * Detector de anomalias de valor reutilizado pelo parser de PDF/OCR, pelo
 * cartão de crédito, pelo smart-parse e pelo wizard. Nunca recebe PII: opera
 * apenas sobre a descrição sanitizável e metadados numéricos do token.
 */
export function auditRowAnomalies(input: {
  description: string;
  amountFormat?: RawAmountFormat;
  hadDecimalSeparator?: boolean;
  /** Smart-parse/IA pode fornecer apenas o número final (sem token bruto). */
  integerAmount?: boolean;
  requireDecimalSeparator?: boolean;
}): { amountSuspect: boolean; warnings: string[] } {
  const warnings: string[] = [];
  const description = String(input.description ?? "").replace(/\s+/g, " ").trim();
  const centsMatch =
    description.match(/,\s*\d{1,2}\b/)?.[0] ??
    description.match(/\d+,\s*(?!\d{2}\b)/)?.[0] ??
    null;
  if (centsMatch) {
    warnings.push(moneyParseWarningResidualCents(centsMatch.replace(/\s+/g, "")));
  }
  if (/R\$\s*/i.test(description)) {
    warnings.push(MONEY_PARSE_WARNING_RESIDUAL_CURRENCY);
  }
  const trailing = trailingSuspectDigits(description);
  if (trailing) {
    warnings.push(moneyParseWarningTrailingDigits(trailing));
  }
  const noDecimal =
    input.amountFormat === "integer" ||
    input.amountFormat === "grouped-integer" ||
    input.hadDecimalSeparator === false ||
    (input.requireDecimalSeparator === true &&
      input.amountFormat === undefined &&
      input.integerAmount === true);
  if (noDecimal) warnings.push(MONEY_PARSE_WARNING_INTEGER);
  const unique = Array.from(new Set(warnings));
  return { amountSuspect: unique.length > 0, warnings: unique };
}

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

/** Lê percentuais como "1,71% a.m.", "17,10%" (vírgula decimal) ou "1.71%". */
export function parseRate(raw: string): number | null {
  if (!raw) return null;
  const hasPercent = raw.includes("%");
  const match = raw.match(/-?\d+(?:[.,]\d+)*/);
  if (!match) return null;
  let token = match[0];
  if (token.includes(",")) {
    // Formato BRL: ponto é milhar e vírgula é decimal.
    token = token.replace(/\./g, "").replace(",", ".");
  }
  const value = Number.parseFloat(token);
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
  const value = normalizeDateSpacing(String(raw).trim());
  if (!value) return null;

  // Data serial do Excel (dias desde 30/12/1899), inclusive quando o formato
  // de data se perdeu na planilha.
  const serial = parseExcelSerial(value);
  if (serial) return serial;

  const iso = value.match(/(\d{4})-(\d{2})-(\d{2})/);
  if (iso) {
    const candidate = `${iso[1]}-${iso[2]}-${iso[3]}`;
    return isValidCivilDateString(candidate) ? candidate : null;
  }

  // OFX usa o formato compacto AAAAMMDD.
  const compact = value.match(/^(\d{4})(\d{2})(\d{2})$/);
  if (compact) {
    const candidate = `${compact[1]}-${compact[2]}-${compact[3]}`;
    return isValidCivilDateString(candidate) ? candidate : null;
  }

  const br = value.match(/(\d{1,2})[/.-](\d{1,2})(?:[/.-](\d{2,4}))?/);
  if (br) {
    const day = Number(br[1]);
    const month = Number(br[2]);
    let year = br[3] ?? String(fallbackYear);
    if (year.length === 2) year = `20${year}`;
    const numericYear = Number(year);
    if (!isValidCivilDateParts(numericYear, month, day)) return null;
    return `${String(numericYear).padStart(4, "0")}-${br[2].padStart(2, "0")}-${br[1].padStart(2, "0")}`;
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
  const parsed = tryParseMoney(value);
  if (parsed.ok) {
    if (parsed.explicitDirection) return parsed.explicitDirection;
    if (parsed.negative) return "debit";
  }
  if (/^\+/.test(value)) return "credit";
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

const MONEY_SCAN_RE = new RegExp(
  String.raw`(?<![\d.,/:])-?(?:R\$\s*)?${BRL_NUMBER_SOURCE}-?(?:\s*[DC](?![A-Za-zÀ-ÿ]))?(?![\d,]|\.\d|[/:]|[A-Za-zÀ-ÿ])`,
  "gi",
);

type ScannedMoneyToken = {
  raw: string;
  index: number;
  end: number;
  parsed: ReturnType<typeof tryParseMoney>;
  strong: boolean;
  yearLike: boolean;
};

const NON_MONEY_FRAGMENT_PATTERNS = [
  /\b\d{4}-\d{2}-\d{2}\b/g,
  /\b\d{1,2}[/.-]\d{1,2}[/.-]\d{2,4}\b/g,
  /\b\d{1,2}-\d{1,2}\b/g,
  /\b\d{1,2}:\d{2}(?::\d{2})?\b/g,
];

/**
 * Substitui datas/horas por espaços de mesmo comprimento antes de procurar
 * tokens monetários, evitando que dia/mês/ano/hora virem "valores".
 */
function maskNonMoneyFragments(line: string): string {
  let masked = line;
  for (const pattern of NON_MONEY_FRAGMENT_PATTERNS) {
    masked = masked.replace(pattern, (match) => " ".repeat(match.length));
  }
  return masked;
}

function scanMoneyTokens(line: string): ScannedMoneyToken[] {
  const masked = maskNonMoneyFragments(line);
  const tokens: ScannedMoneyToken[] = [];
  for (const match of masked.matchAll(MONEY_SCAN_RE)) {
    const raw = match[0];
    const parsed = tryParseMoney(raw);
    if (!parsed.ok) continue;
    const index = match.index ?? 0;
    const strong =
      parsed.format !== "integer" ||
      parsed.explicitDirection !== null ||
      parsed.negative ||
      /R\$|^[+(]|-\s*$/.test(raw) ||
      /^\+/.test(raw);
    const yearLike =
      parsed.format === "integer" &&
      parsed.explicitDirection === null &&
      !/R\$/i.test(raw) &&
      /^(?:19|20)\d{2}$/.test(raw.replace(/^[+-]/, ""));
    tokens.push({ raw, index, end: index + raw.length, parsed, strong, yearLike });
  }
  return tokens;
}

function splitMoneyTokens(line: string): string[] {
  return scanMoneyTokens(line).map((token) => token.raw);
}

function lineValue(line: string): number | null {
  const tokens = scanMoneyTokens(line).filter((token) => !token.yearLike);
  if (!tokens.length) return null;
  const strong = tokens.filter((token) => token.strong);
  const chosen = strong.length ? strong[strong.length - 1] : tokens[tokens.length - 1];
  return chosen.parsed.signedAmount;
}

// ---------------------------------------------------------------------------
// Extração de metadados (local, nunca enviada como texto)
// ---------------------------------------------------------------------------

/** Valor monetário assinado da linha (já com tokens de data mascarados). */
export function extractLineMoney(line: string): number | null {
  return lineValue(line);
}

export function extractLabeledMoney(text: string, labels: RegExp[]): number | null {
  for (const line of text.split(/\r?\n/)) {
    const normalized = normalize(line);
    for (const label of labels) {
      if (label.test(normalized)) {
        const value = lineValue(normalizeDateSpacing(line));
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
    const spaced = normalizeDateSpacing(line);
    const match = spaced.match(/\b\d{1,2}[/.-]\d{1,2}(?:[/.-]\d{2,4})?\b/);
    if (!match) continue;
    const parsed = parseDate(match[0]);
    if (parsed) return parsed;
  }
  return null;
}

export function extractFirstDate(text: string, fallback = new Date()): string {
  const spaced = normalizeDateSpacing(text);
  const match =
    spaced.match(/\b\d{2}[/.-]\d{2}[/.-]\d{2,4}\b/) ??
    spaced.match(/\b\d{4}-\d{2}-\d{2}\b/);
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
  const skippedLines: ImportSkippedLine[] = [];
  const pushSkipped = (
    reason: SkippedLineReason,
    excerpt: string,
    dateHint?: string | null,
  ) => {
    if (skippedLines.length >= MAX_SKIPPED_LINES) return;
    skippedLines.push({
      reason,
      excerpt: excerpt.replace(/\s+/g, " ").trim().slice(0, 240),
      dateHint: dateHint ?? null,
    });
  };

  for (const row of body) {
    if (rows.length >= MAX_ROWS) {
      warnings.push(`Limite de ${MAX_ROWS} linhas por importação atingido.`);
      pushSkipped("LIMITE_EXCEDIDO", row.join(" "));
      break;
    }
    const rawDate = String(row[dateIndex] ?? "").trim();
    const date = parseDate(rawDate);
    if (!date) {
      // Linha com aparência de data inválida (ex.: 99/99) não some em silêncio.
      if (/^\s*\d{1,2}\s*[/.-]\s*\d{1,2}/.test(rawDate)) {
        pushSkipped("DATA_INVALIDA", row.join(" "), rawDate);
      }
      continue;
    }
    const description = cleanDescription(String(row[descriptionIndex] ?? ""));
    if (!description) {
      pushSkipped("LINHA_INCOMPLETA", row.join(" "), rawDate);
      continue;
    }
    if (isIgnored(description)) {
      pushSkipped("POSSIVEL_NOISE", row.join(" "), rawDate);
      continue;
    }

    if (hasSeparateColumns) {
      const debitRaw = debitIndex >= 0 ? String(row[debitIndex] ?? "") : "";
      const creditRaw = creditIndex >= 0 ? String(row[creditIndex] ?? "") : "";
      const debitParsed = tryParseMoney(debitRaw);
      const creditParsed = tryParseMoney(creditRaw);
      const debit = debitParsed.ok ? debitParsed.amount : 0;
      const credit = creditParsed.ok ? creditParsed.amount : 0;
      if (debit <= 0 && credit <= 0) {
        pushSkipped("VALOR_INVALIDO", row.join(" "), rawDate);
        continue;
      }
      const chosenRaw = debit > 0 ? debitRaw : creditRaw;
      const chosen = debit > 0 ? debitParsed : creditParsed;
      rows.push({
        date,
        description,
        amount: debit > 0 ? debit : credit,
        direction: debit > 0 ? "debit" : "credit",
        amountFormat: chosen.ok ? (chosen.format ?? undefined) : undefined,
        hadDecimalSeparator: chosen.ok ? chosen.hadDecimalSeparator : undefined,
        amountRaw: chosenRaw.trim(),
      });
      continue;
    }

    const amountRaw = String(row[amountIndex] ?? "");
    const parsedMoney = tryParseMoney(amountRaw);
    const amount = parsedMoney.ok ? parsedMoney.amount : 0;
    if (!parsedMoney.ok || amount <= 0) {
      pushSkipped("VALOR_INVALIDO", row.join(" "), rawDate);
      continue;
    }

    // Coluna "Tipo/Natureza" com D/C (ou E/S = Entrada/Saída) separa débito e crédito.
    const directionRaw = directionIndex >= 0 ? String(row[directionIndex] ?? "").trim() : "";
    const directionFromColumn = directionFromLabel(directionRaw);

    const balance = balanceIndex >= 0 ? parseSignedAmount(String(row[balanceIndex] ?? "")) : undefined;

    rows.push({
      date,
      description,
      amount,
      direction: directionFromColumn ?? detectDirection(amountRaw),
      amountFormat: parsedMoney.format ?? undefined,
      hadDecimalSeparator: parsedMoney.hadDecimalSeparator,
      amountRaw: amountRaw.trim(),
      ...(balance !== undefined ? { balance } : {}),
    });
  }

  return {
    rows,
    source,
    warnings,
    meta: { lines: data.length },
    ...(text ? { text } : {}),
    ...(skippedLines.length ? { skippedLines } : {}),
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
    const parsedAmount = tryParseMoney(amountRaw);
    const amount = parsedAmount.ok ? parsedAmount.amount : 0;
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

    rows.push({
      date,
      description,
      amount,
      direction,
      amountFormat: parsedAmount.format ?? undefined,
      hadDecimalSeparator: parsedAmount.hadDecimalSeparator,
      amountRaw: amountRaw.trim(),
    });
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
    .map(normalizeExtractedLine)
    .filter(Boolean);

  const { effective, future } = splitFutureLines(rawLines);
  const skippedLines: ImportSkippedLine[] = [];
  const rows = extractRowsFromLines(effective, referenceDate, skippedLines);
  const futureRows =
    options?.extractFuture === false
      ? []
      : extractRowsFromLines(future, referenceDate, skippedLines);

  return {
    rows,
    futureRows,
    source,
    warnings: [],
    meta: { lines: rows.length },
    text: repaired,
    ...(skippedLines.length ? { skippedLines } : {}),
  };
}

function findDateToken(line: string): { token: string; index: number } | null {
  // Prioriza data no início (DD/MM, DD/MM/AAAA, DD.MM etc.) para não confundir
  // uma data completa dentro da descrição com a data do lançamento.
  const leading = line.match(
    /^(\d{1,2}\s*[/.-]\s*\d{1,2}(?:\s*[/.-]\s*\d{2,4})?)(?=\s|$)/,
  );
  if (leading) {
    return { token: leading[1]!.replace(/\s+/g, ""), index: leading.index ?? 0 };
  }
  const full = line.match(/\b(\d{1,2}\s*[/.-]\s*\d{1,2}\s*[/.-]\s*\d{2,4})\b/);
  if (full) {
    return { token: full[1]!.replace(/\s+/g, ""), index: full.index ?? 0 };
  }
  const iso = line.match(/\b(\d{4}-\d{2}-\d{2})\b/);
  if (iso) return { token: iso[1]!, index: iso.index ?? 0 };
  return null;
}

function extractRowsFromLines(
  lines: string[],
  referenceDate: string,
  skippedLines: ImportSkippedLine[] = [],
): RawRow[] {
  const rows: RawRow[] = [];
  const pushSkipped = (
    reason: SkippedLineReason,
    excerpt: string,
    dateHint?: string | null,
  ) => {
    if (skippedLines.length >= MAX_SKIPPED_LINES) return;
    skippedLines.push({
      reason,
      excerpt: excerpt.replace(/\s+/g, " ").trim().slice(0, 240),
      dateHint: dateHint ?? null,
    });
  };

  const normalizedLines = lines.map(normalizeExtractedLine).filter(Boolean);
  for (const line of mergeTransactionBlocks(normalizedLines)) {
    const dateInfo = findDateToken(line);
    const startsDateLike = /^\s*\d{1,2}\s*[/.-]\s*\d{1,2}\b/.test(line);
    const looksLikeDateWithoutSeparator = /^\s*\d{1,2}\s+\d{1,2}\b/.test(line);
    const scannedProbe = scanMoneyTokens(line).filter((token) => !token.yearLike);
    const looksTransactional =
      startsDateLike ||
      looksLikeDateWithoutSeparator ||
      (dateInfo !== null && scannedProbe.length > 0);

    if (isNoiseLine(line) || isBalanceOnlyLine(line)) {
      if (startsDateLike || looksTransactional) {
        pushSkipped("POSSIVEL_NOISE", line, dateInfo?.token ?? null);
      }
      continue;
    }

    if (!dateInfo) {
      if (looksTransactional) pushSkipped("DATA_INVALIDA", line, null);
      continue;
    }

    const date = parseDateWithReference(dateInfo.token, referenceDate);
    if (!date) {
      pushSkipped("DATA_INVALIDA", line, dateInfo.token);
      continue;
    }

    if (rows.length >= MAX_ROWS) {
      pushSkipped("LIMITE_EXCEDIDO", line, dateInfo.token);
      continue;
    }

    const scanned = scannedProbe;
    if (!scanned.length) {
      const remainder = line.slice(dateInfo.index + dateInfo.token.length).trim();
      // Linhas de cabeçalho com taxa/unidade (ex.: "30/07/2026 5.929,94/MÊS"
      // em holerites) não são lançamentos nem valores fragmentados.
      const looksLikeRateOrUnit = /^\d[\d.,]*\s*\/\s*(?:m[eê]s|hora|h|ano|dia)\b/i.test(remainder);
      pushSkipped(
        looksLikeRateOrUnit
          ? "POSSIVEL_NOISE"
          : startsDateLike || dateInfo.index === 0
            ? "DATA_SEM_VALOR"
            : "VALOR_INVALIDO",
        line,
        dateInfo.token,
      );
      continue;
    }

    const strong = scanned.filter((token) => token.strong);
    const decimalTokens = scanned.filter((token) => token.parsed.hadDecimalSeparator);
    // Em linhas de extrato com Valor e Saldo, o primeiro token forte é o
    // valor do lançamento; o último costuma ser o saldo. Sem token forte
    // (ex.: valor inteiro sem centavos), prefere o último decimal e, na
    // ausência dele, mantém o último número marcado como suspeito.
    const amountToken = strong.length
      ? strong[0]!
      : decimalTokens.length
        ? decimalTokens[decimalTokens.length - 1]!
        : scanned[scanned.length - 1]!;

    const masked = maskNonMoneyFragments(line).split("");
    const blank = (start: number, end: number) => {
      for (let index = start; index < end && index < masked.length; index += 1) {
        masked[index] = " ";
      }
    };
    blank(dateInfo.index, dateInfo.index + dateInfo.token.length);
    for (const token of strong.length ? strong : [amountToken]) {
      blank(token.index, token.end);
    }
    const residualText = masked.join("").replace(/\s+/g, " ").trim();
    const description = cleanDescription(masked.join(""));
    const amount = amountToken.parsed.amount;

    if (!Number.isFinite(amount) || amount <= 0) {
      pushSkipped("VALOR_INVALIDO", line, dateInfo.token);
      continue;
    }
    if (!description || description.length < 3) {
      pushSkipped("LINHA_INCOMPLETA", line, dateInfo.token);
      continue;
    }
    // Linhas de resumo (apenas valores/datas) e boletos longos não são
    // lançamentos.
    if (!/[A-Za-zÀ-ÿ]{2,}/.test(description.replace(/R\$/gi, ""))) {
      pushSkipped("LINHA_INCOMPLETA", line, dateInfo.token);
      continue;
    }
    if (/\d{20,}/.test(description)) {
      pushSkipped("LINHA_INCOMPLETA", line, dateInfo.token);
      continue;
    }
    if (isIgnored(description) || isNoiseLine(description)) {
      pushSkipped("POSSIVEL_NOISE", line, dateInfo.token);
      continue;
    }

    const anomaly = auditRowAnomalies({
      description: residualText,
      amountFormat: (amountToken.parsed.format ?? undefined) as RawAmountFormat | undefined,
      hadDecimalSeparator: amountToken.parsed.hadDecimalSeparator,
    });

    rows.push({
      date,
      description,
      amount,
      direction: detectDirection(amountToken.raw),
      amountFormat: (amountToken.parsed.format ?? undefined) as RawAmountFormat | undefined,
      hadDecimalSeparator: amountToken.parsed.hadDecimalSeparator,
      amountRaw: amountToken.raw,
      ...(anomaly.amountSuspect
        ? {
            amountSuspect: true,
            needsReview: true,
            reviewKind: "AMOUNT" as const,
            parseWarnings: anomaly.warnings,
          }
        : {}),
    });
  }

  return rows;
}

export async function extractPdfText(
  file: File,
  options?: { maxPages?: number; layout?: LayoutOptions },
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
    const layout = reconstructLayout(items, {
      pageWidth: viewport.width,
      ...(options?.layout ?? {}),
    });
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

export async function parsePdf(
  file: File,
  options?: { maxPages?: number; layout?: LayoutOptions },
): Promise<ParsedFile> {
  const { text, pages, columns, statementTable } = await extractPdfText(file, options);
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
