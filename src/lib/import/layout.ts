/**
 * Reconstrução espacial de PDFs (100% client-side).
 *
 * O `pdfjs-dist` entrega itens de texto soltos com coordenadas (x, y). Este
 * módulo agrupa os itens em linhas visuais, detecta layouts de 1 ou 2 colunas
 * lado a lado (faturas de cartão) e oferece utilitários de limpeza: fusão de
 * transações quebradas em várias linhas, inferência de ano em datas DD/MM,
 * descarte de saldo diário e de blocos legais, e separação de lançamentos
 * futuros/agendados.
 */
import { isValidCivilDateParts, isValidCivilDateString } from "@/lib/date";

export type PdfTextItem = {
  str: string;
  /** Coordenada X (origem do item). */
  x: number;
  /** Coordenada Y (base do item). */
  y: number;
  width?: number;
  height?: number;
};

export type LayoutEntry = {
  text: string;
  y: number;
  x: number;
  column: 0 | 1;
};

export type DocumentLayout = {
  columns: 1 | 2;
  lines: string[];
  entries: LayoutEntry[];
};

export type LayoutColumnMode = "auto" | "single" | "anchor";
export type LayoutOptions = {
  pageWidth?: number;
  tolerance?: number;
  columnMode?: LayoutColumnMode;
};

type Row = { y: number; items: PdfTextItem[] };

const DEFAULT_TOLERANCE = 3;

/**
 * Texto compacto para comparação de rótulos/seções: sem acentos, minúsculo e
 * sem espaços/pontuação. Necessário porque alguns emissores (Itaú) entregam
 * palavras fragmentadas por kerning (`Li mite to tal de cr édit o`,
 * `En car go s co b rad o s nest a fa tu r a`).
 */
export function compactMatchText(value: string): string {
  return String(value ?? "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]/g, "");
}

// ---------------------------------------------------------------------------
// Reparo de mojibake CP437/CP850 → UTF-8
// ---------------------------------------------------------------------------
// Holerites gerados por ERPs antigos codificam os bytes UTF-8 dos acentos como
// se fossem caracteres CP850/CP437 ("Sal├írio" → "Salário", "REFER├èNCIA" →
// "REFERÊNCIA", "M├®dio" → "Médio"). A tabela inversa reconstrói os bytes e
// tenta decodificá-los como UTF-8 estrito, mantendo o texto original quando
// não há sequência válida.

const CP437_HIGH_ROWS = [
  "ÇüéâäàåçêëèïîìÄÅ", // 80–8F
  "ÉæÆôöòûùÿÖÜ¢£¥₧ƒ", // 90–9F
  "áíóúñÑªº¿⌐¬½¼¡«»", // A0–AF
  "░▒▓│┤╡╢╖╕╣║╗╝╜╛┐", // B0–BF
  "└┴┬├─┼╞╟╚╔╩╦╠═╬╧", // C0–CF
  "╨╤╥╙╘╒╓╫╪┘┌█▄▌▐▀", // D0–DF
  "αßΓπΣσµτΦΘΩδ∞φε∩", // E0–EF
  "≡±≥≤⌠⌡÷≈°∙·√ⁿ²■\u00a0", // F0–FF
];

// Variantes exclusivas do CP850 para os mesmos bytes.
const CP850_OVERRIDES: Record<string, number> = {
  "®": 0xa9,
  "ø": 0x9b,
  "Ø": 0x9d,
  "×": 0x9e,
  "Á": 0xb5,
  "Â": 0xb6,
  "À": 0xb7,
  "©": 0xb8,
};

const CP_MOJIBAKE_BYTES: Record<string, number> = (() => {
  const map: Record<string, number> = {};
  CP437_HIGH_ROWS.forEach((row, rowIndex) => {
    const chars = Array.from(row);
    chars.forEach((char, index) => {
      if (!(char in map)) map[char] = 0x80 + rowIndex * 16 + index;
    });
  });
  for (const [char, byte] of Object.entries(CP850_OVERRIDES)) {
    if (!(char in map)) map[char] = byte;
  }
  return map;
})();

function tryDecodeUtf8(bytes: number[]): string | null {
  if (bytes.length < 2) return null;
  try {
    const decoded = new TextDecoder("utf-8", { fatal: true }).decode(new Uint8Array(bytes));
    // Só aceita quando realmente há caracteres multibyte decodificados.
    if (/[^\x00-\x7F]/.test(decoded)) return decoded;
    return null;
  } catch {
    return null;
  }
}

/** Repara acentos corrompidos por CP437/CP850 (idempotente em texto normal). */
export function repairMojibake(input: string): string {
  if (!input) return input;
  const chars = Array.from(input);
  let output = "";
  let index = 0;
  while (index < chars.length) {
    const byte = CP_MOJIBAKE_BYTES[chars[index]];
    if (byte === undefined) {
      output += chars[index];
      index += 1;
      continue;
    }
    const bytes: number[] = [];
    let end = index;
    while (end < chars.length) {
      const next = CP_MOJIBAKE_BYTES[chars[end]];
      if (next === undefined) break;
      bytes.push(next);
      end += 1;
    }
    const segment = chars.slice(index, end).join("");
    const decoded = tryDecodeUtf8(bytes);
    output += decoded !== null && decoded !== segment ? decoded : segment;
    index = end;
  }
  return output;
}
/**
 * Normaliza espaços acidentais ao redor de separadores de data, típicos de
 * kerning fragmentado no pdfjs (`04 /09`, `04/ 09`, `04 / 09 / 2026`).
 * Não toca em valores monetários BRL (`1.234,56`) nem em datas ISO.
 */
export function normalizeDateSpacing(value: string): string {
  const validDayMonth = (day: string, month: string): boolean => {
    const d = Number(day);
    const m = Number(month);
    return Number.isFinite(d) && Number.isFinite(m) && d >= 1 && d <= 31 && m >= 1 && m <= 12;
  };
  return String(value ?? "")
    .replace(
      /(?<![\d.,/])(\d{1,2})\s*\/\s*(\d{1,2})(?:\s*\/\s*(\d{2,4}))?(?!\d)/g,
      (_match, day: string, month: string, year?: string) =>
        validDayMonth(day, month)
          ? year
            ? `${day}/${month}/${year}`
            : `${day}/${month}`
          : _match,
    )
    .replace(
      /(?<![\d.,/])(\d{1,2})\s*([.-])\s*(\d{1,2})(?:\s*\2\s*(\d{2,4}))?(?!\d)/g,
      (_match, day: string, separator: string, month: string, year?: string) =>
        validDayMonth(day, month)
          ? year
            ? `${day}${separator}${month}${separator}${year}`
            : `${day}${separator}${month}`
          : _match,
    );
}

const DATE_START = /^\s*\d{1,2}\s*[/.-]\s*\d{1,2}(?:\s*[/.-]\s*\d{2,4})?\b/;

function hasLetter(value: string) {
  return /[A-Za-zÀ-ÿ]{2,}/.test(value.replace(/R\$/gi, ""));
}

const DEFAULT_FONT_HEIGHT = 10;
const ESTIMATED_GLYPH_WIDTH_RATIO = 0.52;
const ESTIMATED_SPACE_WIDTH_RATIO = 0.28;
const KERNING_GAP_RATIO = 0.18;

function positiveNumber(value: number | undefined | null): number | null {
  return typeof value === "number" && Number.isFinite(value) && value > 0 ? value : null;
}

function median(values: number[]): number | null {
  if (!values.length) return null;
  const sorted = [...values].sort((a, b) => a - b);
  const middle = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 0
    ? (sorted[middle - 1]! + sorted[middle]!) / 2
    : sorted[middle]!;
}

function rowFontHeight(items: PdfTextItem[]): number {
  const heights = items
    .map((item) => positiveNumber(item.height))
    .filter((value): value is number => value !== null);
  return median(heights) ?? DEFAULT_FONT_HEIGHT;
}

/**
 * Largura efetiva do item para cálculo de gap. Quando `width` falta ou é
 * zero, estima por altura × quantidade de glifos (nunca trata como 0, o que
 * colaria colunas distintas).
 */
function itemWidthEstimate(item: PdfTextItem, fallbackHeight: number): number {
  const width = positiveNumber(item.width);
  if (width !== null) return width;
  const height = positiveNumber(item.height) ?? fallbackHeight;
  const chars = Array.from(item.str);
  if (!chars.length) return 0;
  const spaces = chars.filter((char) => /\s/.test(char)).length;
  const glyphs = chars.length - spaces;
  return (
    glyphs * height * ESTIMATED_GLYPH_WIDTH_RATIO +
    spaces * height * ESTIMATED_SPACE_WIDTH_RATIO
  );
}

/**
 * Detecta duas colunas de transações pelas datas repetidas em faixas de X
 * distintas (faturas Itaú com pagamentos à esquerda e compras à direita).
 */
function startsWithFragmentedDate(item: PdfTextItem, items: PdfTextItem[]): boolean {
  // pdfjs pode separar "04/09" em itens "04" + "/09" (kerning). Conta o
  // primeiro fragmento como âncora de data apenas se o segundo estiver
  // geometricamente adjacente na mesma linha.
  if (!/^\s*\d{1,2}\s*$/.test(item.str)) return false;
  const height = positiveNumber(item.height) ?? DEFAULT_FONT_HEIGHT;
  const end = item.x + itemWidthEstimate(item, height);
  return items.some(
    (other) =>
      other !== item &&
      Math.abs(other.y - item.y) <= DEFAULT_TOLERANCE + 0.5 &&
      other.x >= item.x &&
      other.x <= end + 2.5 &&
      /^[/.-]\s*\d{1,2}(?:[/.-]\d{2,4})?\b/.test(other.str),
  );
}

function detectDateColumnSplit(items: PdfTextItem[], tolerance = 30): number | null {
  const dates = items.filter(
    (item) =>
      DATE_START.test(normalizeDateSpacing(item.str)) ||
      startsWithFragmentedDate(item, items),
  );
  if (dates.length < 8) return null;

  const clusters: Array<{ x: number; total: number; count: number; minX: number }> = [];
  for (const item of [...dates].sort((a, b) => a.x - b.x)) {
    const last = clusters[clusters.length - 1];
    if (last && Math.abs(item.x - last.x) <= tolerance) {
      last.total += item.x;
      last.count += 1;
      last.x = last.total / last.count;
      last.minX = Math.min(last.minX, item.x);
    } else {
      clusters.push({ x: item.x, total: item.x, count: 1, minX: item.x });
    }
  }

  const eligible = clusters.filter((cluster) => cluster.count >= 4).sort((a, b) => a.x - b.x);
  if (eligible.length < 2) return null;

  const left = eligible[0];
  const right = eligible[eligible.length - 1];
  if (right.x - left.x < 80) return null;

  // A divisa fica imediatamente antes da PRIMEIRA data da coluna da direita
  // (com 2pt de folga). Assim, descrições longas e valores da coluna da
  // esquerda que avançam no vão central nunca são empurrados para a direita
  // nem contaminam as linhas de compra da direita.
  const split = right.minX - 2;
  const leftItems = items.filter((item) => item.x < split).length;
  const rightItems = items.filter((item) => item.x >= split).length;
  if (leftItems < 6 || rightItems < 6) return null;
  return split;
}

const COMPACT_MONEY_ITEM_RE =
  /^(-?)(R\$)?(\d{1,3}(?:\.\d{3})*|\d+),(\d{2})(-?)([CD]?)$/i;
const COMPACT_RATE_ITEM_RE = /^\d{1,3}(?:\.\d{3})?(?:,\d+)?%$/;
const COMPACT_DATE_ITEM_RE = /^\d{1,2}\/\d{1,2}(?:\/\d{2,4})?$/;

function repairSpacedDatesInText(value: string): string {
  return value.replace(
    /(?<![\d/])(\d(?:[ \t]?\d)?)\s*\/\s*(\d(?:[ \t]?\d)?)(?:\s*\/\s*(\d(?:[ \t]?\d){1,3}))?(?![\d/])/g,
    (match, dayRaw: string, monthRaw: string, yearRaw?: string) => {
      const day = dayRaw.replace(/\s+/g, "");
      const month = monthRaw.replace(/\s+/g, "");
      const year = yearRaw?.replace(/\s+/g, "");
      if (!day || day.length > 2 || !month || month.length > 2) return match;
      if (year && year.length !== 2 && year.length !== 4) return match;
      const d = Number(day);
      const m = Number(month);
      if (!Number.isFinite(d) || d < 1 || d > 31 || m < 1 || m > 12) return match;
      if (year && year.length === 4 && Number(year) < 1900) return match;
      return `${day}/${month}${year ? `/${year}` : ""}`;
    },
  );
}

/**
 * Repara os espaços espúrios inseridos por alguns geradores de PDF (Itaú) em
 * itens de texto: `129, 95` → `129,95`, `17 2,30` → `172,30`,
 * `3.8 94,54` → `3.894,54`, `R$ 4.05 9,14` → `R$ 4.059,14`,
 * `15,10 %` → `15,10%` e `03/0 7/2 026` → `03/07/2026`.
 *
 * Só atua quando o item inteiro é um token numérico/data (ou contém datas),
 * preservando descrições e demais palavras como estão.
 */
export function repairPdfItemText(value: string): string {
  const raw = String(value ?? "");
  const trimmed = raw.trim();
  if (!trimmed) return raw;
  const compact = trimmed.replace(/\s+/g, "");
  const money = compact.match(COMPACT_MONEY_ITEM_RE);
  if (money) {
    const [, sign, currency, integerPart, cents, tailMinus, suffix] = money;
    if (sign && tailMinus) return trimmed;
    const body = `${integerPart},${cents}`;
    return currency
      ? `${sign}${currency} ${body}${suffix}${tailMinus}`
      : `${sign}${body}${suffix}${tailMinus}`;
  }
  if (COMPACT_RATE_ITEM_RE.test(compact)) return compact;
  if (COMPACT_DATE_ITEM_RE.test(compact)) return compact;
  return repairSpacedDatesInText(trimmed);
}

export function groupItemsIntoRows(
  items: PdfTextItem[],
  tolerance = DEFAULT_TOLERANCE,
): Row[] {
  const sorted = [...items]
    .filter((item) => item.str && item.str.trim())
    .sort((a, b) => b.y - a.y || a.x - b.x);

  const rows: Row[] = [];
  for (const item of sorted) {
    // Associa à linha candidata mais próxima dentro da tolerância (evita
    // deriva de média quando há muitos fragmentos na mesma linha).
    let bestRow: Row | null = null;
    let bestDistance = Number.POSITIVE_INFINITY;
    for (const candidate of rows) {
      const distance = Math.abs(candidate.y - item.y);
      if (distance <= tolerance && distance < bestDistance) {
        bestRow = candidate;
        bestDistance = distance;
      }
    }
    if (bestRow) {
      bestRow.items.push(item);
      bestRow.y = (bestRow.y * (bestRow.items.length - 1) + item.y) / bestRow.items.length;
    } else {
      rows.push({ y: item.y, items: [item] });
    }
  }

  for (const row of rows) row.items.sort((a, b) => a.x - b.x);
  return rows.sort((a, b) => b.y - a.y);
}

/**
 * Junta itens da mesma linha usando o espaço geométrico real do PDF:
 * - gap <= limiar de kerning (proporcional à altura da fonte) → concatena sem
 *   espaço (preserva `14` + `5,91` = `145,91`, `15` + `,33` = `15,33`,
 *   `04` + `/09` = `04/09`);
 * - gap maior (espaço de palavra ou coluna) → insere um único espaço;
 * - `width` ausente/zero → estima pela altura e pelo texto para não colar
 *   colunas diferentes.
 */
function joinRow(items: PdfTextItem[]) {
  const cleaned = items.filter((item) => item.str && item.str.trim());
  if (!cleaned.length) return "";
  const sorted = [...cleaned].sort((a, b) => a.x - b.x || a.y - b.y);
  const fontHeight = rowFontHeight(sorted);
  let output = sorted[0]!.str;
  let previous = sorted[0]!;

  for (let index = 1; index < sorted.length; index += 1) {
    const current = sorted[index]!;
    const height =
      positiveNumber(current.height) ??
      positiveNumber(previous.height) ??
      fontHeight;
    const gap = current.x - (previous.x + itemWidthEstimate(previous, height));
    const kerningLimit = Math.max(0.75, KERNING_GAP_RATIO * height);
    // Sobreposição além do ruído de arredondamento (~0,15em) indica itens
    // distintos/colunas encostadas: nunca concatenar nesse caso.
    const overlapLimit = Math.max(1, height * 0.15);
    const explicitWhitespace = /\s$/.test(previous.str) || /^\s/.test(current.str);
    const left = output.replace(/[ \t\u00a0]+$/g, "");
    const right = current.str.replace(/^[ \t\u00a0]+/g, "");
    const startsSignedToken = /^[-+]\s*/.test(right);
    const previousEndsDigit = /\d$/.test(left);
    const glue =
      !explicitWhitespace &&
      !(startsSignedToken && previousEndsDigit) &&
      gap <= kerningLimit &&
      gap >= -overlapLimit;
    output = glue ? `${left}${right}` : `${left} ${right}`;
    previous = current;
  }

  return output.replace(/[ \t\u00a0]+/g, " ").trim();
}

/**
 * Detecta a divisa entre duas colunas lado a lado. Retorna `null` quando o
 * documento é de coluna única — inclusive tabelas com descrição à esquerda e
 * valores alinhados à direita, que geram um vão horizontal mas compartilham a
 * mesma linha (alta sobreposição vertical).
 */
export function detectColumnSplit(
  items: PdfTextItem[],
  pageWidth: number,
  _tolerance = DEFAULT_TOLERANCE,
): number | null {
  const clean = items.filter((item) => item.str && item.str.trim());
  if (clean.length < 8 || pageWidth <= 0) return null;

  const dateSplit = detectDateColumnSplit(clean);
  if (dateSplit !== null) return dateSplit;

  const bins = 24;
  const occupied = new Array<boolean>(bins).fill(false);
  for (const item of clean) {
    const height = positiveNumber(item.height) ?? DEFAULT_FONT_HEIGHT;
    const start = item.x;
    const end = item.x + Math.max(1, itemWidthEstimate(item, height));
    const startIndex = Math.min(bins - 1, Math.max(0, Math.floor((start / pageWidth) * bins)));
    const endIndex = Math.min(bins - 1, Math.max(0, Math.floor((end / pageWidth) * bins)));
    for (let index = startIndex; index <= endIndex; index += 1) occupied[index] = true;
  }

  // Coleta todos os vãos vazios na região central e testa cada candidato.
  const runs: Array<{ start: number; length: number }> = [];
  let runStart = -1;
  for (let index = 0; index < bins; index++) {
    if (!occupied[index]) {
      if (runStart === -1) runStart = index;
    } else if (runStart !== -1) {
      runs.push({ start: runStart, length: index - runStart });
      runStart = -1;
    }
  }
  if (runStart !== -1) runs.push({ start: runStart, length: bins - runStart });

  const candidates = runs
    .filter((run) => run.length >= 3)
    .filter((run) => run.start >= bins * 0.15 && run.start + run.length <= bins * 0.92)
    .sort((a, b) => b.length - a.length);

  const candidateSplits = new Set<number>();
  for (const run of candidates) {
    candidateSplits.add(((run.start + run.length / 2) / bins) * pageWidth);
  }

  // Vãos reais entre posições X (funciona quando a coluna da direita começa
  // logo após descrições longas, como nas faturas Itaú).
  const xs = Array.from(new Set(clean.map((item) => item.x))).sort((a, b) => a - b);
  for (let index = 1; index < xs.length; index++) {
    const previous = xs[index - 1];
    const next = xs[index];
    const gap = next - previous;
    if (gap < 18) continue;
    if (previous < pageWidth * 0.15 || next > pageWidth * 0.9) continue;
    candidateSplits.add((previous + next) / 2);
  }

  const hasMoney = (value: string) => /-?(?:R\$\s*)?\d{1,3}(?:\.\d{3})*,\d{2}-?/i.test(value);
  const hasDate = (value: string) =>
    /\b\d{1,2}[/.-]\d{1,2}(?:[/.-]\d{2,4})?\b|\b\d{4}-\d{2}-\d{2}\b/.test(value);

  for (const split of candidateSplits) {
    const left = clean.filter((item) => item.x < split);
    const right = clean.filter((item) => item.x >= split);
    if (left.length < 4 || right.length < 4) continue;

    const leftDates = left.filter((item) => hasDate(item.str)).length / left.length;
    const rightDates = right.filter((item) => hasDate(item.str)).length / right.length;
    const leftMoney = left.filter((item) => hasMoney(item.str)).length / left.length;
    const rightMoney = right.filter((item) => hasMoney(item.str)).length / right.length;
    const rightWords = right.filter((item) => hasLetter(item.str)).length / right.length;
    const leftDateCount = left.filter((item) => hasDate(item.str)).length;
    const rightDateCount = right.filter((item) => hasDate(item.str)).length;
    const leftMoneyCount = left.filter((item) => hasMoney(item.str)).length;
    const rightWordCount = right.filter((item) => hasLetter(item.str)).length;

    // Duas listas independentes de lançamentos: ambos os lados têm datas.
    // Uma tabela única (descrição à esquerda, valor à direita) só tem datas
    // de um lado e valores do outro.
    if (leftDates >= 0.15 && rightDates >= 0.15) {
      // Evita falsos positivos quando o vão separa apenas uma coluna estreita.
      if (leftMoney >= 0.1 && rightMoney >= 0.1) return split;
      if (leftDates >= 0.5 && rightDates >= 0.5) return split;
    }

    // Coluna de transações à esquerda e texto explicativo à direita (faturas
    // Itaú): separa para não concatenar encargos/limites na descrição.
    // Usa contagens absolutas porque o texto é fragmentado em muitas palavras.
    if (
      leftDateCount >= 6 &&
      rightDateCount <= 2 &&
      rightWordCount >= 6 &&
      leftMoneyCount >= 10 &&
      rightWords >= 0.3
    ) {
      return split;
    }
  }

  return null;
}

// ---------------------------------------------------------------------------
// Reconstrução de tabela de extrato em 7 colunas (CAIXA / extratos textuais)
// ---------------------------------------------------------------------------

const STATEMENT_COLUMN_KEYS = [
  "date",
  "doc",
  "history",
  "counterparty",
  "cpf",
  "value",
  "balance",
] as const;

type StatementColumnKey = (typeof STATEMENT_COLUMN_KEYS)[number];

function normalizeLayoutLabel(value: string) {
  return value
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/\s+/g, " ")
    .trim();
}

function statementHeaderKey(value: string): StatementColumnKey | null {
  const text = normalizeLayoutLabel(value);
  if (!text) return null;
  if (/^data\b|^dt\b/.test(text)) return "date";
  if (/^nr\.?\b|^n[ºo°]?\b|^doc(?:umento)?\b/.test(text)) return "doc";
  if (/^historico\b|^descricao\b|^complemento\b|^lancamento(?!s)\b/.test(text)) return "history";
  if (/favorecido|beneficiario|contraparte|pagador/.test(text)) return "counterparty";
  if (/cpf|cnpj/.test(text)) return "cpf";
  if (/^valor\b/.test(text)) return "value";
  if (/^saldo\b/.test(text)) return "balance";
  return null;
}

const STATEMENT_FOOTER_IN_TABLE_RE =
  /^(?:alo caixa|sac caixa|ouvidoria|pessoas com deficiencia|central de atendimento|atendimento a pessoas|www\.|caixa\.gov\.br)|4004\s*0104|0800\s*725\s*7474/;

/**
 * Reconstrói uma tabela de extrato textual de 7 colunas a partir das
 * coordenadas X/Y dos itens do PDF:
 *   Data Mov. | Nr. Doc | Histórico/Complemento | Favorecido | CPF/CNPJ | Valor | Saldo
 * Linhas de continuação (sem data) são anexadas à coluna correspondente da
 * última transação (até 4 linhas) e cabeçalhos/rodapés repetidos são ignorados.
 * Retorna `null` quando o cabeçalho de 7 colunas não é reconhecido.
 */
export function reconstructStatementTable(
  items: PdfTextItem[],
  tolerance = DEFAULT_TOLERANCE,
): string[][] | null {
  const rows = groupItemsIntoRows(items, tolerance);
  if (rows.length < 2) return null;

  let headerRowIndex = -1;
  const anchors = new Map<StatementColumnKey, number>();

  for (let index = 0; index < Math.min(rows.length, 80); index += 1) {
    const rowItems = rows[index].items;
    const joined = normalizeLayoutLabel(joinRow(rowItems));
    if (!joined.includes("data") || !joined.includes("saldo") || !joined.includes("valor")) {
      continue;
    }
    const candidate = new Map<StatementColumnKey, number>();
    for (const item of rowItems) {
      const key = statementHeaderKey(item.str);
      if (key && !candidate.has(key)) {
        candidate.set(key, item.x + (item.width ?? 0) / 2);
      }
    }
    if (
      candidate.has("date") &&
      candidate.has("history") &&
      candidate.has("value") &&
      candidate.has("balance")
    ) {
      // Colunas opcionais (doc/counterparty/cpf) recebem âncoras por ordem
      // relativa quando o layout as omite no cabeçalho.
      const dateX = candidate.get("date")!;
      const historyX = candidate.get("history")!;
      const valueX = candidate.get("value")!;
      if (!candidate.has("doc")) candidate.set("doc", (dateX + historyX) / 2);
      if (!candidate.has("counterparty")) {
        candidate.set("counterparty", (historyX + (candidate.get("cpf") ?? valueX)) / 2);
      }
      if (!candidate.has("cpf")) candidate.set("cpf", (historyX + valueX) / 2);
      for (const key of STATEMENT_COLUMN_KEYS) anchors.set(key, candidate.get(key)!);
      headerRowIndex = index;
      break;
    }
  }

  if (headerRowIndex < 0) return null;

  const assignKey = (item: PdfTextItem): StatementColumnKey => {
    const center = item.x + (item.width ?? 0) / 2;
    let bestKey: StatementColumnKey = "history";
    let bestDistance = Number.POSITIVE_INFINITY;
    for (const key of STATEMENT_COLUMN_KEYS) {
      const anchor = anchors.get(key)!;
      const distance = Math.abs(center - anchor);
      if (distance < bestDistance) {
        bestDistance = distance;
        bestKey = key;
      }
    }
    return bestKey;
  };

  const table: string[][] = [];
  const continuationCount: number[] = [];
  const DATE_CELL_RE = /\b\d{1,2}[/.-]\d{1,2}(?:[/.-]\d{2,4})?\b/;

  for (let index = headerRowIndex + 1; index < rows.length; index += 1) {
    const rowItems = rows[index].items;
    const joinedNormalized = normalizeLayoutLabel(joinRow(rowItems));
    if (!joinedNormalized) continue;
    if (STATEMENT_FOOTER_IN_TABLE_RE.test(joinedNormalized)) continue;
    if (
      joinedNormalized.startsWith("lancamentos") ||
      joinedNormalized.startsWith("extrato por periodo") ||
      joinedNormalized.startsWith("cliente ") ||
      joinedNormalized.startsWith("conta ") ||
      joinedNormalized.startsWith("periodo dos lancamentos") ||
      joinedNormalized.startsWith("data mov") ||
      joinedNormalized.startsWith("saldo anterior")
    ) {
      // Cabeçalhos/seções repetidos de multipágina e "SALDO ANTERIOR" (tratado
      // fora da tabela no adaptador) não viram linhas de transação.
      if (joinedNormalized.startsWith("saldo anterior")) continue;
      continue;
    }

    const cells = new Array<string>(STATEMENT_COLUMN_KEYS.length).fill("");
    const byKey = new Map<StatementColumnKey, string[]>();
    for (const item of [...rowItems].sort((a, b) => a.x - b.x)) {
      const key = assignKey(item);
      const list = byKey.get(key) ?? [];
      list.push(item.str.trim());
      byKey.set(key, list);
    }
    for (const [key, parts] of byKey.entries()) {
      cells[STATEMENT_COLUMN_KEYS.indexOf(key)] = parts.join(" ").replace(/\s+/g, " ").trim();
    }
    const dateCell = cells[0];
    if (DATE_CELL_RE.test(dateCell)) {
      table.push(cells);
      continuationCount.push(0);
      continue;
    }
    const lastIndex = table.length - 1;
    if (lastIndex < 0) continue;
    if (continuationCount[lastIndex] >= 4) continue;
    const historyText = cells[2];
    const counterpartyText = cells[3];
    if (!historyText && !counterpartyText) continue;
    if (historyText) {
      table[lastIndex][2] = `${table[lastIndex][2]} ${historyText}`.replace(/\s+/g, " ").trim();
    }
    if (counterpartyText) {
      table[lastIndex][3] = `${table[lastIndex][3]} ${counterpartyText}`.replace(/\s+/g, " ").trim();
    }
    continuationCount[lastIndex] += 1;
  }

  return table.length ? table : null;
}

function detectAnchorColumnSplit(items: PdfTextItem[]): number | null {
  const dateItems = items.filter(
    (item) =>
      DATE_START.test(normalizeDateSpacing(item.str)) ||
      startsWithFragmentedDate(item, items),
  );
  if (dateItems.length < 2) return null;
  const clusters: Array<{ x: number; total: number; count: number; minX: number }> = [];
  for (const item of [...dateItems].sort((a, b) => a.x - b.x)) {
    const last = clusters[clusters.length - 1];
    if (last && Math.abs(item.x - last.x) <= 30) {
      last.total += item.x;
      last.count += 1;
      last.x = last.total / last.count;
      last.minX = Math.min(last.minX, item.x);
    } else {
      clusters.push({ x: item.x, total: item.x, count: 1, minX: item.x });
    }
  }
  if (clusters.length < 2) return null;
  const left = clusters[0]!;
  const right = clusters[clusters.length - 1]!;
  if (right.x - left.x < 80) return null;
  const split = right.minX - 2;
  const leftCount = items.filter((item) => item.x < split).length;
  const rightCount = items.filter((item) => item.x >= split).length;
  if (leftCount < 2 || rightCount < 2) return null;
  return split;
}

function detectAlternativeColumnSplit(
  items: PdfTextItem[],
  pageWidth: number,
): number | null {
  if (items.length < 8 || pageWidth <= 0) return null;
  const xs = Array.from(new Set(items.map((item) => item.x))).sort((a, b) => a - b);
  let best: { gap: number; split: number } | null = null;
  for (let index = 1; index < xs.length; index += 1) {
    const previous = xs[index - 1]!;
    const next = xs[index]!;
    const gap = next - previous;
    if (gap < 18) continue;
    const split = (previous + next) / 2;
    if (split < pageWidth * 0.28 || split > pageWidth * 0.78) continue;
    const leftCount = items.filter((item) => item.x < split).length;
    const rightCount = items.filter((item) => item.x >= split).length;
    if (leftCount < 4 || rightCount < 4) continue;
    if (!best || gap > best.gap) best = { gap, split };
  }
  return best?.split ?? null;
}

export function reconstructLayout(
  items: PdfTextItem[],
  options?: LayoutOptions,
): DocumentLayout {
  const clean = items
    .map((item) => ({ ...item, str: repairPdfItemText(item.str) }))
    .filter((item) => item.str && item.str.trim());
  if (!clean.length) return { columns: 1, lines: [], entries: [] };

  const tolerance = options?.tolerance ?? DEFAULT_TOLERANCE;
  const pageWidth =
    options?.pageWidth ??
    Math.max(...clean.map((item) => item.x + (item.width ?? 0)), 1);
  const columnMode = options?.columnMode ?? "auto";

  const split =
    columnMode === "single"
      ? null
      : columnMode === "anchor"
        ? (detectAnchorColumnSplit(clean) ??
          detectAlternativeColumnSplit(clean, pageWidth))
        : detectColumnSplit(clean, pageWidth, tolerance);

  if (split === null) {
    const rows = groupItemsIntoRows(clean, tolerance);
    const entries: LayoutEntry[] = rows.map((row) => ({
      text: joinRow(row.items),
      y: row.y,
      x: Math.min(...row.items.map((item) => item.x)),
      column: 0,
    }));
    return { columns: 1, lines: entries.map((entry) => entry.text), entries };
  }

  const buildColumn = (list: PdfTextItem[], column: 0 | 1): LayoutEntry[] =>
    groupItemsIntoRows(list, tolerance).map((row) => ({
      text: joinRow(row.items),
      y: row.y,
      x: Math.min(...row.items.map((item) => item.x)),
      column,
    }));

  const entries = [
    ...buildColumn(clean.filter((item) => item.x < split), 0),
    ...buildColumn(clean.filter((item) => item.x >= split), 1),
  ];

  return { columns: 2, lines: entries.map((entry) => entry.text), entries };
}

// ---------------------------------------------------------------------------
// Fusão de transações quebradas em várias linhas
// ---------------------------------------------------------------------------

const DATE_AT_START = /^\s*\d{1,2}\s*[/.-]\s*\d{1,2}(?:\s*[/.-]\s*\d{2,4})?\b/;
const ANY_DATE = /\b\d{1,2}\s*[/.-]\s*\d{1,2}(?:\s*[/.-]\s*\d{2,4})?\b|\b\d{4}-\d{2}-\d{2}\b/;
const MONEY = /-?(?:R\$\s*)?\d{1,3}(?:\.\d{3})*,\d{2}-?(?:\s*[DC])?/i;

export function hasMoney(line: string) {
  return MONEY.test(line);
}

export function hasDate(line: string) {
  return ANY_DATE.test(line);
}

/**
 * Une transações divididas em 2 a 4 linhas consecutivas. Cobre dois cenários:
 * (a) data + descrição em uma linha e valor nas linhas seguintes;
 * (b) valor em uma linha e data/descrição na linha seguinte.
 */
export function mergeTransactionBlocks(lines: string[], maxLookahead = 3): string[] {
  const output: string[] = [];
  const consumed = new Set<number>();

  for (let index = 0; index < lines.length; index++) {
    if (consumed.has(index)) continue;
    const line = lines[index];

    // (a) Data sem valor: procura o valor nas próximas linhas (sem nova data).
    if (DATE_AT_START.test(line) && !hasMoney(line)) {
      const parts = [line];
      const used: number[] = [];
      let foundValue = false;
      for (let offset = 1; offset <= maxLookahead && index + offset < lines.length; offset++) {
        const next = lines[index + offset];
        if (DATE_AT_START.test(next) || ANY_DATE.test(next)) break;
        parts.push(next);
        used.push(index + offset);
        if (hasMoney(next)) {
          foundValue = true;
          break;
        }
      }
      if (foundValue) {
        for (const usedIndex of used) consumed.add(usedIndex);
        output.push(parts.join(" ").replace(/\s{2,}/g, " "));
        continue;
      }
    }

    // (b) Valor sem data: junta com a próxima linha que inicia com data.
    if (hasMoney(line) && !hasDate(line) && index + 1 < lines.length) {
      const next = lines[index + 1];
      if (DATE_AT_START.test(next) && !hasMoney(next)) {
        output.push(`${next} ${line}`.replace(/\s{2,}/g, " "));
        consumed.add(index + 1);
        continue;
      }
    }

    output.push(line);
  }

  return output;
}

// ---------------------------------------------------------------------------
// Datas DD/MM com inferência de ano
// ---------------------------------------------------------------------------

const HEADER_DATE_LABELS =
  /(?:emiss[aã]o|fechamento|vencimento|data\s+de\s+corte|melhor\s+dia\s+de\s+compra|per[ií]odo)/i;

function toIso(year: number, month: number, day: number) {
  if (!isValidCivilDateParts(year, month, day)) return null;
  return `${String(year).padStart(4, "0")}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
}

/** Extrai a data de referência (emissão/fechamento/vencimento) do cabeçalho. */
export function inferReferenceDate(text: string, fallback = new Date()): string {
  const lines = text.split(/\r?\n/).map((line) => line.trim()).filter(Boolean);
  const header = lines.slice(0, 20);

  const fullDate = /\b(\d{1,2})\s*[/.-]\s*(\d{1,2})\s*[/.-]\s*(\d{2,4})\b/;
  for (const line of header) {
    if (!HEADER_DATE_LABELS.test(line)) continue;
    const match = line.match(fullDate);
    if (!match) continue;
    const year = match[3].length === 2 ? Number(`20${match[3]}`) : Number(match[3]);
    const iso = toIso(year, Number(match[2]), Number(match[1]));
    if (iso) return iso;
  }

  for (const line of header) {
    const match = line.match(fullDate);
    if (!match) continue;
    const year = match[3].length === 2 ? Number(`20${match[3]}`) : Number(match[3]);
    const iso = toIso(year, Number(match[2]), Number(match[1]));
    if (iso) return iso;
  }

  return toIso(fallback.getFullYear(), fallback.getMonth() + 1, fallback.getDate())!;
}

/**
 * Datas DD/MM sem ano: usa o ano da referência e recua um ano quando o mês do
 * lançamento é posterior ao mês de referência (compras de dezembro em fatura de
 * janeiro, parcelas de meses anteriores).
 */
export function parseDateWithReference(raw: string, referenceIso: string): string | null {
  const value = normalizeDateSpacing(String(raw ?? "").trim());
  if (!value) return null;

  const iso = value.match(/\b(\d{4})-(\d{2})-(\d{2})\b/);
  if (iso) {
    const candidate = `${iso[1]}-${iso[2]}-${iso[3]}`;
    return isValidCivilDateString(candidate) ? candidate : null;
  }

  const compact = value.match(/^(\d{4})(\d{2})(\d{2})$/);
  if (compact) return toIso(Number(compact[1]), Number(compact[2]), Number(compact[3]));

  const match = value.match(/\b(\d{1,2})[/.-](\d{1,2})(?:[/.-](\d{2,4}))?\b/);
  if (!match) return null;

  const day = Number(match[1]);
  const month = Number(match[2]);
  const reference = referenceIso.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!reference) return null;
  const referenceYear = Number(reference[1]);
  const referenceMonth = Number(reference[2]);

  let year: number;
  if (match[3]) {
    year = match[3].length === 2 ? Number(`20${match[3]}`) : Number(match[3]);
  } else {
    year = month > referenceMonth ? referenceYear - 1 : referenceYear;
  }

  return toIso(year, month, day);
}

// ---------------------------------------------------------------------------
// Filtros de ruído e separação de lançamentos futuros
// ---------------------------------------------------------------------------

const BALANCE_LABELS = /\bsaldo\b/i;

/** Linha com apenas data + saldo (saldo diário acumulado) não é movimentação. */
export function isBalanceOnlyLine(line: string): boolean {
  const normalized = line.replace(/\s+/g, " ").trim();
  if (!normalized) return false;
  const withoutDate = normalized.replace(ANY_DATE, " ").trim();
  if (!withoutDate) return false;
  const money = withoutDate.match(/-?(?:R\$\s*)?\d{1,3}(?:\.\d{3})*,\d{2}-?(?:\s*[DC])?/gi);
  if (!money || money.length !== 1) return false;
  const rest = withoutDate.replace(money[0], " ").replace(/\s+/g, " ").trim();
  return rest === "" || BALANCE_LABELS.test(rest);
}

const NOISE_PHRASES = [
  "ficha de compensacao",
  "instrucoes de responsabilidade",
  "central de atendimento",
  "ouvidoria",
  "sac 0800",
  "simulacao de parcelamento",
  "simulacao da fatura",
  "simulacao de compras",
  "parcelamento da fatura",
  "parcelamento de fatura",
  "pagamento minimo",
  "juros do rotativo",
  "rotativo e parcelado",
  "juros de mora",
  "multa por atraso",
  "juros maximos",
  "juros e encargos",
  "encargos cobrados",
  "total de encargos",
  "valor original da divida",
  "novo teto",
  "credito rotativo",
  "esta fatura nao",
  "este documento nao",
  "documento de uso",
  "em caso de duvidas",
  "aviso importante",
  "informacoes legais",
  "tabela de tarifas",
  "tarifas vigentes",
  "encargos por atraso",
  "pagamento efetuado",
  "pagamento obrigatorio",
  "previsao",
  "fechamento",
  "vencimento:",
  "emissao:",
  "postagem:",
  "total da fatura",
  "total desta fatura",
  "total dos pagamentos",
  "total dos lancamentos",
  "saldo financiado",
  "lancamentos atuais",
  "limite total de credito",
  "limite disponivel",
  "limites de credito",
  "valor total financiado",
  "total a pagar",
  "recibo do pagador",
  "nosso numero",
  "nome do pagador",
  "nome do beneficiario",
  "autenticacao mecanica",
  "uso do banco",
  "local de pagamento",
  "data de vencimento",
  "agencia/codigo",
  "endereco do beneficiario",
  "sacador avalista",
  "banco itau",
  "resumo da fatura",
  "preparamos outra opcao",
  "saldo restante",
  "rotativo e respectivos",
  "valor do documento",
  "esses sao os seus limites",
  "encargos (financiamento",
];

const NOISE_COMPACT_PHRASES = NOISE_PHRASES.filter((phrase) => phrase.includes(" ")).map(
  (phrase) => phrase.replace(/\s+/g, ""),
);

/** Blocos legais, institucionais e simulações não viram lançamentos. */
export function isNoiseLine(line: string): boolean {
  const normalized = line
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase();
  if (!normalized.trim()) return true;
  if (NOISE_PHRASES.some((phrase) => normalized.includes(phrase))) return true;
  const compact = normalized.replace(/[^a-z0-9]/g, "");
  return NOISE_COMPACT_PHRASES.some((phrase) => compact.includes(phrase));
}

const FUTURE_HEADING =
  /^(?:lan[cç]amentos?\s+futuros?|sa[ií]das?\s+agendadas?|agendamentos?|pr[oó]ximas?\s+faturas?|parcelas?\s+futuras?|compras?\s+parceladas?|demais\s+lan[cç]amentos?)/i;

const FUTURE_HEADING_COMPACT = [
  "lancamentosfuturos",
  "saidasagendadas",
  "agendamentos",
  "proximasfaturas",
  "parcelasfuturas",
  "comprasparceladas",
  "demaislancamentos",
] as const;

const SECTION_END =
  /^(?:total|totais|lan[cç]amentos?|compras?|pagamentos?|saldos?|limites?|resumo|encargos|movimenta[cç][oõ]es|legenda|aten[cç][aã]o|outras\s+informa[cç][oõ]es)\b/i;

const SECTION_END_COMPACT = [
  "total",
  "totais",
  "lancamentos",
  "compras",
  "pagamentos",
  "saldos",
  "limites",
  "resumo",
  "encargos",
  "movimentacoes",
  "legenda",
  "atencao",
  "outrasinformacoes",
  "proximafatura",
  "demaisfaturas",
  "totalparaproximasfaturas",
  "totalparaproximafatura",
  "limitetotaldecredito",
  "limitetotalutilizado",
  "limitedisponivel",
  "totaldeencargos",
] as const;

function isFutureHeading(line: string): boolean {
  const trimmed = line.trim();
  if (FUTURE_HEADING.test(trimmed)) return true;
  const compact = compactMatchText(trimmed);
  return FUTURE_HEADING_COMPACT.some((prefix) => compact.startsWith(prefix));
}

function isSectionEnd(line: string): boolean {
  const trimmed = line.trim();
  if (SECTION_END.test(trimmed)) return true;
  const compact = compactMatchText(trimmed);
  return SECTION_END_COMPACT.some((prefix) => compact.startsWith(prefix));
}

/**
 * Separa os lançamentos efetivados das seções de lançamentos futuros,
 * saídas agendadas e compras parceladas das próximas faturas.
 */
export function splitFutureLines(lines: string[]): { effective: string[]; future: string[] } {
  const effective: string[] = [];
  const future: string[] = [];
  let futureMode = false;

  for (const line of lines) {
    if (isFutureHeading(line)) {
      futureMode = true;
      continue;
    }
    if (futureMode && isSectionEnd(line)) {
      futureMode = false;
      continue;
    }
    if (futureMode) future.push(line);
    else effective.push(line);
  }

  return { effective, future };
}
