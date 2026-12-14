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

type Row = { y: number; items: PdfTextItem[] };

const DEFAULT_TOLERANCE = 3;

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
const DATE_START = /^\s*\d{1,2}[/.-]\d{1,2}(?:[/.-]\d{2,4})?\b/;

function hasLetter(value: string) {
  return /[A-Za-zÀ-ÿ]{2,}/.test(value.replace(/R\$/gi, ""));
}

/**
 * Detecta duas colunas de transações pelas datas repetidas em faixas de X
 * distintas (faturas Itaú com pagamentos à esquerda e compras à direita).
 */
function detectDateColumnSplit(items: PdfTextItem[], tolerance = 30): number | null {
  const dates = items.filter((item) => DATE_START.test(item.str));
  if (dates.length < 8) return null;

  const clusters: Array<{ x: number; total: number; count: number }> = [];
  for (const item of [...dates].sort((a, b) => a.x - b.x)) {
    const last = clusters[clusters.length - 1];
    if (last && Math.abs(item.x - last.x) <= tolerance) {
      last.total += item.x;
      last.count += 1;
      last.x = last.total / last.count;
    } else {
      clusters.push({ x: item.x, total: item.x, count: 1 });
    }
  }

  const eligible = clusters.filter((cluster) => cluster.count >= 4).sort((a, b) => a.x - b.x);
  if (eligible.length < 2) return null;

  const left = eligible[0];
  const right = eligible[eligible.length - 1];
  if (right.x - left.x < 80) return null;

  // A divisa fica imediatamente antes da coluna da direita, preservando
  // descrições longas da coluna da esquerda.
  const split = right.x - 8;
  const leftItems = items.filter((item) => item.x < split).length;
  const rightItems = items.filter((item) => item.x >= split).length;
  if (leftItems < 6 || rightItems < 6) return null;
  return split;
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
    const row = rows.find((candidate) => Math.abs(candidate.y - item.y) <= tolerance);
    if (row) {
      row.items.push(item);
      row.y = (row.y * (row.items.length - 1) + item.y) / row.items.length;
    } else {
      rows.push({ y: item.y, items: [item] });
    }
  }

  for (const row of rows) row.items.sort((a, b) => a.x - b.x);
  return rows.sort((a, b) => b.y - a.y);
}

function joinRow(items: PdfTextItem[]) {
  return items
    .map((item) => item.str.trim())
    .filter(Boolean)
    .join(" ")
    .replace(/\s{2,}/g, " ")
    .trim();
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
    const index = Math.min(bins - 1, Math.max(0, Math.floor((item.x / pageWidth) * bins)));
    occupied[index] = true;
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
      rightWordCount >= 20 &&
      leftMoneyCount >= 10 &&
      rightWords >= 0.3
    ) {
      return split;
    }
  }

  return null;
}

export function reconstructLayout(
  items: PdfTextItem[],
  options?: { pageWidth?: number; tolerance?: number },
): DocumentLayout {
  const clean = items.filter((item) => item.str && item.str.trim());
  if (!clean.length) return { columns: 1, lines: [], entries: [] };

  const tolerance = options?.tolerance ?? DEFAULT_TOLERANCE;
  const pageWidth =
    options?.pageWidth ??
    Math.max(...clean.map((item) => item.x + (item.width ?? 0)), 1);

  const split = detectColumnSplit(clean, pageWidth, tolerance);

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

const DATE_AT_START = /^\s*\d{1,2}[/.-]\d{1,2}(?:[/.-]\d{2,4})?\b/;
const ANY_DATE = /\b\d{1,2}[/.-]\d{1,2}(?:[/.-]\d{2,4})?\b|\b\d{4}-\d{2}-\d{2}\b/;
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
  if (month < 1 || month > 12 || day < 1 || day > 31) return null;
  return `${year}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
}

/** Extrai a data de referência (emissão/fechamento/vencimento) do cabeçalho. */
export function inferReferenceDate(text: string, fallback = new Date()): string {
  const lines = text.split(/\r?\n/).map((line) => line.trim()).filter(Boolean);
  const header = lines.slice(0, 20);

  const fullDate = /\b(\d{1,2})[/.-](\d{1,2})[/.-](\d{2,4})\b/;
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
  const value = String(raw ?? "").trim();
  if (!value) return null;

  const iso = value.match(/\b(\d{4})-(\d{2})-(\d{2})\b/);
  if (iso) return `${iso[1]}-${iso[2]}-${iso[3]}`;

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

/** Blocos legais, institucionais e simulações não viram lançamentos. */
export function isNoiseLine(line: string): boolean {
  const normalized = line
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase();
  if (!normalized.trim()) return true;
  return NOISE_PHRASES.some((phrase) => normalized.includes(phrase));
}

const FUTURE_HEADING =
  /^(?:lan[cç]amentos?\s+futuros?|sa[ií]das?\s+agendadas?|agendamentos?|pr[oó]ximas?\s+faturas?|parcelas?\s+futuras?|compras?\s+parceladas?|demais\s+lan[cç]amentos?)/i;

const SECTION_END =
  /^(?:total|totais|lan[cç]amentos?|compras?|pagamentos?|saldos?|limites?|resumo|encargos|movimenta[cç][oõ]es|legenda|aten[cç][aã]o|outras\s+informa[cç][oõ]es)\b/i;

/**
 * Separa os lançamentos efetivados das seções de lançamentos futuros,
 * saídas agendadas e compras parceladas das próximas faturas.
 */
export function splitFutureLines(lines: string[]): { effective: string[]; future: string[] } {
  const effective: string[] = [];
  const future: string[] = [];
  let futureMode = false;

  for (const line of lines) {
    if (FUTURE_HEADING.test(line.trim())) {
      futureMode = true;
      continue;
    }
    if (futureMode && SECTION_END.test(line.trim())) {
      futureMode = false;
      continue;
    }
    if (futureMode) future.push(line);
    else effective.push(line);
  }

  return { effective, future };
}
