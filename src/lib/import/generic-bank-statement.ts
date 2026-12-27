/**
 * Camada 3 — fallback heurístico estrutural universal para extratos bancários.
 *
 * Interpreta matrizes tabulares (CSV/TSV/Excel/ODS), linhas textuais de PDF/OCR
 * e OFX já extraídos localmente. Também concentra utilitários reutilizados pelas
 * camadas 1 (adaptadores dedicados) e 2 (perfis declarativos): aliases de
 * colunas, filtro de ruído/saldo, ordenação cronológica, validação de saldo
 * (checksum) e mapeamento manual assistido.
 */
import { buildBankStatementOutput, inferBankDirection } from "@/lib/import/bank-statement";
import {
  BASE_COLUMN_ALIASES,
  BASE_NOISE_TOKENS,
  mergedColumnAliases,
  normalizeProfileText,
  type BankProfile,
  type StatementColumnAliases,
} from "@/lib/import/bank-profiles";
import { inferReferenceDate, parseDateWithReference } from "@/lib/import/layout";
import {
  cleanDescription,
  extractLabeledMoney,
  normalizeImportText,
  parseAmount,
  parseDate,
  parsePdfText,
  parseSignedAmount,
} from "@/lib/import/parse";
import type {
  BankStatementParseInfo,
  ParsedFile,
  ParserContext,
  ParserOutput,
  RawDirection,
  RawRow,
  StatementManualMapping,
  StatementManualTableInfo,
} from "@/lib/import/types";

export type StatementChronologicalOrder = "auto" | "asc" | "desc";

export type StatementColumnMapping = {
  headerIndex: number;
  dateIndex: number;
  descriptionIndex: number;
  amountIndex: number;
  debitIndex: number;
  creditIndex: number;
  directionIndex: number;
  balanceIndex: number;
};

export const STATEMENT_BALANCE_TOLERANCE = 0.02;

function normalizeHeaderCell(value: string) {
  return normalizeImportText(String(value ?? ""))
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
}

function normalizeAliases(list: string[]) {
  return Array.from(new Set(list.map(normalizeHeaderCell).filter(Boolean)));
}

function findHeaderColumn(
  headers: string[],
  aliases: string[],
  excludeTokens: string[] = [],
): number {
  const normalizedHeaders = headers.map(normalizeHeaderCell);
  const normalizedAliases = normalizeAliases(aliases);
  const isExcluded = (cell: string) =>
    excludeTokens.some((token) => cell === token || cell.includes(token));
  for (const alias of normalizedAliases) {
    for (let index = 0; index < normalizedHeaders.length; index += 1) {
      const cell = normalizedHeaders[index];
      if (!cell || isExcluded(cell)) continue;
      if (cell === alias) return index;
    }
  }
  for (const alias of normalizedAliases) {
    if (alias.length < 4) continue;
    for (let index = 0; index < normalizedHeaders.length; index += 1) {
      const cell = normalizedHeaders[index];
      if (!cell || isExcluded(cell)) continue;
      if (cell.includes(alias)) return index;
    }
  }
  return -1;
}

/** Detecta o mapa de colunas em uma linha de cabeçalho usando aliases (perfil ou padrão). */
export function detectStatementColumns(
  headers: string[],
  aliases: StatementColumnAliases = BASE_COLUMN_ALIASES,
): Omit<StatementColumnMapping, "headerIndex"> {
  const dateIndex = findHeaderColumn(headers, aliases.date);
  const descriptionIndex = findHeaderColumn(headers, aliases.description, ["data", "dt"]);
  const creditIndex = findHeaderColumn(headers, aliases.credit, ["saldo"]);
  const debitIndex = findHeaderColumn(headers, aliases.debit, ["saldo"]);
  let amountIndex = findHeaderColumn(headers, aliases.amount, [
    "debito",
    "credito",
    "entrada",
    "saida",
    "saldo",
  ]);
  if (amountIndex >= 0 && amountIndex === dateIndex) amountIndex = -1;
  const directionIndex = findHeaderColumn(headers, aliases.direction);
  const balanceIndex = findHeaderColumn(headers, aliases.balance);
  const safeDirection =
    directionIndex === dateIndex || directionIndex === descriptionIndex ? -1 : directionIndex;
  return {
    dateIndex,
    descriptionIndex,
    amountIndex,
    debitIndex,
    creditIndex,
    directionIndex: safeDirection,
    balanceIndex,
  };
}

function mappingIsUsable(mapping: Omit<StatementColumnMapping, "headerIndex">) {
  return (
    mapping.dateIndex >= 0 &&
    mapping.descriptionIndex >= 0 &&
    (mapping.amountIndex >= 0 || mapping.debitIndex >= 0 || mapping.creditIndex >= 0)
  );
}

/**
 * Localiza a linha de cabeçalho (até 30 linhas iniciais) e retorna o mapa de
 * colunas. Prefere a linha que reconhece mais papéis (data/descrição/valor/saldo).
 */
export function detectStatementHeader(
  matrix: string[][],
  aliases: StatementColumnAliases = BASE_COLUMN_ALIASES,
): StatementColumnMapping | null {
  let best: { mapping: StatementColumnMapping; score: number } | null = null;
  const limit = Math.min(matrix.length, 30);
  for (let rowIndex = 0; rowIndex < limit; rowIndex += 1) {
    const cells = (matrix[rowIndex] ?? []).map((cell) => String(cell ?? ""));
    if (cells.filter((cell) => cell.trim()).length < 2) continue;
    const detected = detectStatementColumns(cells, aliases);
    if (!mappingIsUsable(detected)) continue;
    const score = [
      detected.dateIndex,
      detected.descriptionIndex,
      detected.amountIndex,
      detected.debitIndex,
      detected.creditIndex,
      detected.directionIndex,
      detected.balanceIndex,
    ].filter((index) => index >= 0).length;
    if (!best || score > best.score) {
      best = { mapping: { ...detected, headerIndex: rowIndex }, score };
    }
  }
  return best?.mapping ?? null;
}

function parseStatementDate(raw: string, referenceIso: string): string | null {
  const value = String(raw ?? "").trim();
  if (!value) return null;
  const withReference = parseDateWithReference(value, referenceIso);
  if (withReference) return withReference;
  return parseDate(value, Number(referenceIso.slice(0, 4)));
}

/** Detecta direção a partir do sinal/sufixo textual (D/C, parênteses, +/-). */
export function detectStatementDirection(rawAmount: string): RawDirection | undefined {
  const value = String(rawAmount ?? "").trim();
  if (!value) return undefined;
  if (/^\(.*\)$/.test(value)) return "debit";
  if (/\s*d$/i.test(value)) return "debit";
  if (/\s*c$/i.test(value)) return "credit";
  if (/-\s*$/.test(value)) return "debit";
  if (/^\s*\+/.test(value)) return "credit";
  if (/^\s*-/.test(value) || /\s-\s*\d/.test(value)) return "debit";
  return undefined;
}

function directionFromCell(raw: string): RawDirection | undefined {
  const value = normalizeImportText(raw).replace(/\s+/g, " ").trim();
  if (!value) return undefined;
  if (["d", "deb", "debito", "saida", "s"].includes(value)) return "debit";
  if (["c", "cred", "credito", "entrada", "e"].includes(value)) return "credit";
  if (value.startsWith("debit") || value.startsWith("said")) return "debit";
  if (value.startsWith("credit") || value.startsWith("entrad")) return "credit";
  return undefined;
}

const BALANCE_NOISE_PREFIXES = [
  "saldo anterior",
  "saldo atual",
  "saldo do dia",
  "saldo dia",
  "saldo final",
  "saldo parcial",
  "saldo disponivel",
  "saldo em conta",
  "saldo inicial",
  "saldo bloqueado",
  "sdo cta",
  "sdo. cta",
  "sdo",
];

/** Filtra linhas de saldo, subtotais, rodapés institucionais e paginação. */
export function isStatementNoiseDescription(
  description: string,
  profile?: BankProfile | null,
): boolean {
  const normalized = normalizeImportText(description ?? "")
    .replace(/\s+/g, " ")
    .trim();
  if (!normalized) return true;
  if (
    BALANCE_NOISE_PREFIXES.some(
      (token) =>
        normalized === token ||
        normalized.startsWith(`${token} `) ||
        normalized.startsWith(`${token}:`) ||
        normalized.startsWith(`${token} r$`),
    )
  ) {
    return true;
  }
  if (/^(subtotal|resumo)\b/.test(normalized)) return true;
  if (/^total(?:\s*:|\s*$|\s+de\b|\s+do\b|\s+da\b|\s+geral\b)/.test(normalized)) return true;
  if (
    /(^|\s)(a transportar|transportado|ouvidoria|alo caixa|sac caixa|central de atendimento|atendimento a pessoas com deficiencia)(\s|$)/.test(
      normalized,
    )
  ) {
    return true;
  }
  if (/\bsac\s+(?:0800|\d{3,4})/.test(normalized) || /^sac\s*:/.test(normalized)) return true;
  if (/\bpagina\s+\d+\s+de\s+\d+/.test(normalized) || /^pagina\s+\d+$/.test(normalized)) return true;
  const extras = (profile?.noiseTokens ?? []).filter((token) => !BASE_NOISE_TOKENS.includes(token));
  for (const token of extras) {
    if (
      normalized === token ||
      normalized.startsWith(`${token} `) ||
      normalized.startsWith(`${token}:`)
    ) {
      return true;
    }
  }
  return false;
}

/** Direção efetiva de uma linha (explícita > inferência por palavras-chave). */
export function resolveStatementDirection(row: RawRow): RawDirection {
  return row.direction ?? inferBankDirection(row.description);
}

/**
 * Normaliza a ordem cronológica para ascendente. Quando `order` é `auto`,
 * compara a primeira e a última data válida: se a primeira for maior, o
 * documento está em ordem reversa e é invertido antes da ordenação estável.
 */
export function normalizeStatementRowOrder(
  rows: RawRow[],
  order: StatementChronologicalOrder = "auto",
): RawRow[] {
  if (rows.length < 2) return [...rows];
  const dates = rows
    .map((row) => row.date)
    .filter((date) => /^\d{4}-\d{2}-\d{2}$/.test(date));
  if (!dates.length) return [...rows];
  const first = dates[0];
  const last = dates[dates.length - 1];
  const shouldReverse = order === "desc" ? true : order === "asc" ? false : first > last;
  const base = shouldReverse ? [...rows].reverse() : [...rows];
  return base
    .map((row, index) => ({ row, index }))
    .sort((a, b) => a.row.date.localeCompare(b.row.date) || a.index - b.index)
    .map((item) => item.row);
}

export type BalanceValidation = {
  verified: boolean | null;
  expectedClosing: number | null;
  delta: number | null;
  credits: number;
  debits: number;
};

/** Validação local: Saldo Inicial + Créditos − Débitos ≈ Saldo Final (tolerância R$ 0,02). */
export function validateStatementBalance(
  rows: RawRow[],
  openingBalance: number | null | undefined,
  closingBalance: number | null | undefined,
  tolerance = STATEMENT_BALANCE_TOLERANCE,
): BalanceValidation {
  const creditsCents = rows
    .filter((row) => resolveStatementDirection(row) === "credit")
    .reduce((acc, row) => acc + Math.round(row.amount * 100), 0);
  const debitsCents = rows
    .filter((row) => resolveStatementDirection(row) === "debit")
    .reduce((acc, row) => acc + Math.round(row.amount * 100), 0);
  const credits = creditsCents / 100;
  const debits = debitsCents / 100;
  if (
    typeof openingBalance !== "number" ||
    !Number.isFinite(openingBalance) ||
    typeof closingBalance !== "number" ||
    !Number.isFinite(closingBalance)
  ) {
    return { verified: null, expectedClosing: null, delta: null, credits, debits };
  }
  const openingCents = Math.round(openingBalance * 100);
  const closingCents = Math.round(closingBalance * 100);
  const expectedClosingCents = openingCents + creditsCents - debitsCents;
  const expectedClosing = expectedClosingCents / 100;
  const delta = Math.abs(expectedClosingCents - closingCents) / 100;
  return {
    verified: delta <= tolerance + 1e-9,
    expectedClosing,
    delta: Number(delta.toFixed(2)),
    credits: Number(credits.toFixed(2)),
    debits: Number(debits.toFixed(2)),
  };
}

function parseMatrixRow(
  row: string[],
  mapping: Omit<StatementColumnMapping, "headerIndex">,
  referenceIso: string,
): RawRow | null {
  const date = parseStatementDate(String(row[mapping.dateIndex] ?? ""), referenceIso);
  if (!date) return null;
  const description = cleanDescription(String(row[mapping.descriptionIndex] ?? ""));
  if (!description) return null;

  let amount = 0;
  let direction: RawDirection | undefined;
  if (mapping.debitIndex >= 0 || mapping.creditIndex >= 0) {
    const debitRaw = mapping.debitIndex >= 0 ? String(row[mapping.debitIndex] ?? "") : "";
    const creditRaw = mapping.creditIndex >= 0 ? String(row[mapping.creditIndex] ?? "") : "";
    const debit = parseAmount(debitRaw);
    const credit = parseAmount(creditRaw);
    if (debit > 0 && credit <= 0) {
      amount = debit;
      direction = "debit";
    } else if (credit > 0 && debit <= 0) {
      amount = credit;
      direction = "credit";
    } else if (debit > 0 && credit > 0) {
      if (debit >= credit) {
        amount = debit;
        direction = "debit";
      } else {
        amount = credit;
        direction = "credit";
      }
    } else {
      return null;
    }
  } else if (mapping.amountIndex >= 0) {
    const amountRaw = String(row[mapping.amountIndex] ?? "");
    amount = parseAmount(amountRaw);
    if (amount <= 0) return null;
    const directionRaw =
      mapping.directionIndex >= 0 ? String(row[mapping.directionIndex] ?? "") : "";
    direction =
      directionFromCell(directionRaw) ??
      detectStatementDirection(amountRaw) ??
      // Valor sem sinal nem coluna de direção: positivo = crédito, negativo = débito.
      (parseSignedAmount(amountRaw) < 0 ? "debit" : "credit");
  } else {
    return null;
  }

  const balanceRaw = mapping.balanceIndex >= 0 ? String(row[mapping.balanceIndex] ?? "") : "";
  const balance = balanceRaw.trim() ? parseSignedAmount(balanceRaw) : undefined;

  return {
    date,
    description,
    amount: Number(amount.toFixed(2)),
    direction,
    ...(balance !== undefined ? { balance } : {}),
    ...(typeof direction === "undefined" ? {} : {}),
  };
}

/**
 * Parser automático de matriz tabular com aliases (perfis/fallback).
 * Retorna linhas + cabeçalho detectado para enriquecer a confiança.
 */
export function parseStatementMatrix(
  matrix: string[][],
  options?: {
    profile?: BankProfile | null;
    aliases?: StatementColumnAliases;
    referenceDate?: string;
  },
): { rows: RawRow[]; headerFound: boolean; warnings: string[] } {
  const referenceIso = options?.referenceDate ?? inferReferenceDate("");
  const aliases = options?.aliases ?? mergedColumnAliases(options?.profile ?? null);
  const mapping = detectStatementHeader(matrix, aliases);
  if (!mapping) {
    return {
      rows: [],
      headerFound: false,
      warnings: ["Cabeçalho de extrato não reconhecido automaticamente (data/descrição/valor)."],
    };
  }
  const rows: RawRow[] = [];
  const warnings: string[] = [];
  for (let index = mapping.headerIndex + 1; index < matrix.length; index += 1) {
    const cells = (matrix[index] ?? []).map((cell) => String(cell ?? ""));
    if (!cells.some((cell) => cell.trim())) continue;
    const parsed = parseMatrixRow(cells, mapping, referenceIso);
    if (!parsed) continue;
    if (isStatementNoiseDescription(parsed.description, options?.profile)) continue;
    rows.push(parsed);
  }
  return { rows, headerFound: true, warnings };
}

/**
 * Parse de matriz com mapeamento manual explícito (Camada 4 / UI assistida).
 * `startRow` é 1-based; colunas são 0-based. `invertSign` inverte a direção
 * (D↔C / crédito↔débito) quando o arquivo traz sinais trocados.
 */
export function parseManualStatementMatrix(
  rawTables: ParsedFile["rawTables"],
  mapping: StatementManualMapping,
  options?: { referenceDate?: string },
): RawRow[] {
  if (!rawTables?.length) return [];
  const referenceIso = options?.referenceDate ?? inferReferenceDate("");
  const startIndex = Math.max(0, mapping.startRow - 1);
  const rows: RawRow[] = [];
  for (const table of rawTables) {
    const matrix = table.matrix ?? [];
    for (let index = startIndex; index < matrix.length; index += 1) {
      const cells = (matrix[index] ?? []).map((cell) => String(cell ?? ""));
      if (!cells.some((cell) => cell.trim())) continue;
      const dateCell = cells[mapping.dateColumn] ?? "";
      if (!dateCell.trim()) continue;
      const date = parseStatementDate(dateCell, referenceIso);
      if (!date) continue;
      const description = cleanDescription(
        cells[mapping.descriptionColumn] ?? "",
      );
      if (!description) continue;

      let amount = 0;
      let direction: RawDirection | undefined;
      if (
        mapping.debitColumn !== null ||
        mapping.creditColumn !== null
      ) {
        const debitRaw = mapping.debitColumn !== null ? cells[mapping.debitColumn] ?? "" : "";
        const creditRaw = mapping.creditColumn !== null ? cells[mapping.creditColumn] ?? "" : "";
        const debit = parseAmount(debitRaw);
        const credit = parseAmount(creditRaw);
        if (debit > 0 && credit <= 0) {
          amount = debit;
          direction = mapping.invertSign ? "credit" : "debit";
        } else if (credit > 0 && debit <= 0) {
          amount = credit;
          direction = mapping.invertSign ? "debit" : "credit";
        } else {
          continue;
        }
      } else if (mapping.amountColumn !== null) {
        const amountRaw = cells[mapping.amountColumn] ?? "";
        amount = parseAmount(amountRaw);
        if (amount <= 0) continue;
        const directionRaw =
          mapping.directionColumn !== null ? cells[mapping.directionColumn] ?? "" : "";
        const explicitDirection = directionFromCell(directionRaw);
        const signDirection = detectStatementDirection(amountRaw);
        let resolved = explicitDirection ?? signDirection;
        if (resolved) {
          if (mapping.invertSign) resolved = resolved === "credit" ? "debit" : "credit";
        } else if (mapping.invertSign) {
          // Valores sem sinal: positiva vira débito e negativa vira crédito.
          resolved = parseSignedAmount(amountRaw) >= 0 ? "debit" : "credit";
        }
        direction = resolved;
      } else {
        continue;
      }

      if (amount <= 700_000_000) {
        rows.push({
          date,
          description,
          amount: Number(amount.toFixed(2)),
          direction,
        });
      }
    }
  }
  return rows;
}

export function computeGenericStatementConfidence(input: {
  rows: RawRow[];
  text?: string;
  profile?: BankProfile | null;
  profileConfidence?: number;
  headerFound?: boolean;
  balanceVerified?: boolean | null;
}): number {
  let score = 0.2;
  if (input.profile) {
    score = Math.max(score, input.profileConfidence ?? 0.55);
  }
  if (input.headerFound) score += 0.08;
  if (input.rows.length >= 1) score += 0.15;
  if (input.rows.length >= 4) score += 0.1;
  if (input.rows.length >= 10) score += 0.05;
  const validDates = input.rows.filter((row) => /^\d{4}-\d{2}-\d{2}$/.test(row.date)).length;
  if (input.rows.length && validDates / input.rows.length >= 0.9) score += 0.08;
  if (input.rows.some((row) => row.direction)) score += 0.05;
  const normalizedText = normalizeProfileText(input.text ?? "");
  if (/extrato|saldo|movimenta|lancamento/.test(normalizedText)) score += 0.08;
  if (input.balanceVerified === true) score += 0.1;
  else if (input.balanceVerified === false) score -= 0.15;
  if (!input.rows.length) score = Math.min(score, 0.35);
  return Number(Math.max(0.2, Math.min(0.95, score)).toFixed(2));
}

function findOpeningBalance(text: string | undefined): number | null {
  if (!text?.trim()) return null;
  return extractLabeledMoney(text, [/saldo anterior/, /saldo inicial/]);
}

function findClosingBalanceFromText(text: string | undefined): number | null {
  if (!text?.trim()) return null;
  return extractLabeledMoney(text, [
    /saldo atual/,
    /saldo final/,
    /saldo disponivel/,
    /saldo em conta/,
    /saldo apos/,
  ]);
}

function lastBalanceFromRows(rows: RawRow[]): number | null {
  for (let index = rows.length - 1; index >= 0; index -= 1) {
    const balance = rows[index].balance;
    if (typeof balance === "number" && Number.isFinite(balance)) return balance;
  }
  return null;
}

export type GenericStatementOptions = {
  profile?: BankProfile | null;
  profileConfidence?: number;
  adapterId?: string;
  adapterLabel?: string;
  layer?: 1 | 2 | 3 | 4;
  confidence?: number;
  bankCode?: string | null;
  bankName?: string | null;
  rawRows?: RawRow[];
  headerFound?: boolean;
  referenceDate?: string;
  /** Ignora a extração de saldos do texto (ex.: layout já calculou). */
  openingBalance?: number | null;
  closingBalance?: number | null;
  rowsAlreadyOrdered?: boolean;
};

/**
 * Camada 3 (ou motor reutilizado pelas camadas 1/2): filtra ruído, ordena
 * cronologicamente, valida o saldo contábil local e delega o enriquecimento
 * comum a `buildBankStatementOutput`.
 */
export function parseGenericBankStatement(
  context: ParserContext,
  options: GenericStatementOptions = {},
): ParserOutput {
  const referenceIso = options.referenceDate ?? context.referenceDate ?? inferReferenceDate(context.text);
  const profile = options.profile ?? null;
  let baseRows: RawRow[] = options.rawRows ?? context.rows ?? [];
  if (!baseRows.length && context.text?.trim()) {
    const parsedText = parsePdfText(
      context.text,
      context.source === "IMAGE" ? "IMAGE" : "PDF",
      { referenceDate: referenceIso },
    );
    baseRows = parsedText.rows;
  }

  const filtered = baseRows
    .filter((row) => row && row.description && Number.isFinite(row.amount) && row.amount > 0)
    .filter((row) => !isStatementNoiseDescription(row.description, profile))
    .map((row) => ({
      ...row,
      description: cleanDescription(row.description),
      direction: resolveStatementDirection(row),
    }));
  const rows = options.rowsAlreadyOrdered
    ? filtered
    : normalizeStatementRowOrder(filtered, profile?.chronologicalOrder ?? "auto");

  const openingBalance =
    options.openingBalance !== undefined
      ? options.openingBalance
      : findOpeningBalance(context.text);
  const closingFromRows = lastBalanceFromRows(rows);
  const closingBalance =
    options.closingBalance !== undefined
      ? options.closingBalance
      : (closingFromRows ?? findClosingBalanceFromText(context.text));
  const checksum = validateStatementBalance(rows, openingBalance, closingBalance);

  const warnings: string[] = [];
  if (checksum.verified === false) {
    warnings.push(
      `Divergência de saldo no extrato: Saldo Inicial + Entradas − Saídas difere do Saldo Final em R$ ${checksum.delta?.toFixed(2)}.`,
    );
  }

  const isManual = options.layer === 4;
  const layer: 1 | 2 | 3 | 4 = options.layer ?? (profile ? 2 : 3);
  const adapterId =
    options.adapterId ??
    (profile ? `profile-${profile.id}` : isManual ? "manual-mapping" : "generic-bank-statement");
  const adapterLabel =
    options.adapterLabel ??
    (profile ? `${profile.name} (${profile.compe})` : isManual ? "Mapeamento manual" : "Extrato bancário (genérico)");
  const headerFound =
    options.headerFound ??
    (context.rawTables?.length
      ? context.rawTables.some((table) => Boolean(detectStatementHeader(table.matrix)))
      : false);
  const confidence =
    options.confidence ??
    computeGenericStatementConfidence({
      rows,
      text: context.text,
      profile,
      profileConfidence: options.profileConfidence,
      headerFound,
      balanceVerified: checksum.verified,
    });

  if (confidence < 0.55 && !rows.length) {
    warnings.push(
      "Estrutura do extrato não reconhecida automaticamente. Use o mapeamento manual ou revise as colunas antes de importar.",
    );
  } else if (confidence < 0.55) {
    warnings.push(
      "Baixa confiança no layout do extrato: revise a pré-visualização e o mapeamento antes de importar.",
    );
  }

  const statementInfo: BankStatementParseInfo = {
    adapterId,
    adapterLabel,
    layer,
    confidence,
    profileId: profile?.id ?? null,
    bankName: options.bankName ?? profile?.name ?? null,
    bankCode: options.bankCode ?? profile?.compe ?? null,
    balanceVerified: checksum.verified,
    openingBalance,
  };

  const bankCode = options.bankCode ?? profile?.compe ?? null;
  const result = buildBankStatementOutput(
    {
      ...context,
      rows,
      referenceDate: referenceIso,
    },
    {
      adapterId,
      adapterLabel,
      profileId: profile?.id ?? null,
      bankCode,
      layer,
      confidence,
      openingBalance,
      closingBalance: closingBalance ?? undefined,
      balanceVerified: checksum.verified,
      suppressOverdraftWarning: !profile || profile.id !== "itau",
      extraWarnings: warnings,
      statementInfo,
    },
  );

  return {
    ...result,
    statementInfo,
  };
}

function inferSuggestedMapping(
  matrix: string[][],
  headerIndex: number,
  detected: Omit<StatementColumnMapping, "headerIndex"> | null,
): StatementManualMapping {
  const startRow = Math.min(matrix.length + 1, headerIndex + 2);
  if (detected && mappingIsUsable(detected)) {
    return {
      startRow,
      dateColumn: detected.dateIndex,
      descriptionColumn: detected.descriptionIndex,
      amountColumn: detected.amountIndex >= 0 ? detected.amountIndex : null,
      creditColumn: detected.creditIndex >= 0 ? detected.creditIndex : null,
      debitColumn: detected.debitIndex >= 0 ? detected.debitIndex : null,
      directionColumn: detected.directionIndex >= 0 ? detected.directionIndex : null,
      invertSign: false,
    };
  }
  const width = Math.max(1, ...matrix.slice(headerIndex, headerIndex + 5).map((row) => row.length));
  const samples = matrix.slice(startRow - 1, startRow + 4);
  const firstData = samples.find((row) => row.some((cell) => cell?.trim())) ?? [];
  let dateColumn = 0;
  for (let col = 0; col < width; col += 1) {
    if (firstData[col] && parseDate(String(firstData[col]))) {
      dateColumn = col;
      break;
    }
  }
  let descriptionColumn = firstData.findIndex(
    (cell, index) => index !== dateColumn && /[A-Za-zÀ-ÿ]{2,}/.test(String(cell ?? "")),
  );
  if (descriptionColumn < 0) descriptionColumn = Math.min(1, width - 1);
  let amountColumn: number | null = null;
  for (let col = 0; col < width; col += 1) {
    if (col === dateColumn || col === descriptionColumn) continue;
    if (firstData[col] && /-?\(?R?\$?\s*\d[\d.,]*\s*-?\)?\s*[DC]?$/i.test(String(firstData[col]).trim())) {
      amountColumn = col;
      break;
    }
  }
  return {
    startRow,
    dateColumn,
    descriptionColumn,
    amountColumn,
    creditColumn: null,
    debitColumn: null,
    directionColumn: null,
    invertSign: false,
  };
}

/**
 * Inspeciona a primeira matriz bruta (CSV/TSV/Excel/ODS) para exibir os
 * controles de mapeamento manual no wizard. Nunca retorna linhas completas.
 */
export function inspectManualTable(
  rawTables: ParsedFile["rawTables"],
): StatementManualTableInfo | null {
  const table = rawTables?.find((item) => item.matrix?.some((row) => row.some((cell) => cell?.trim())));
  if (!table) return null;
  const matrix = table.matrix;
  const detected = detectStatementHeader(matrix, BASE_COLUMN_ALIASES);
  let headerRowIndex = detected?.headerIndex ?? 0;
  if (!detected) {
    const firstWithCells = matrix.findIndex(
      (row) => row.filter((cell) => cell?.trim()).length >= 2,
    );
    if (firstWithCells >= 0) headerRowIndex = firstWithCells;
  }
  const width = Math.max(
    1,
    ...matrix.slice(headerRowIndex, headerRowIndex + 10).map((row) => row.length),
  );
  const headerCells = matrix[headerRowIndex] ?? [];
  const columnLabels = Array.from({ length: width }, (_, index) =>
    String(headerCells[index] ?? "").trim(),
  );
  const suggestedMapping = inferSuggestedMapping(
    matrix,
    detected ? detected.headerIndex : headerRowIndex,
    detected,
  );
  return {
    sheetName: table.name,
    headerRow: headerRowIndex + 1,
    columnLabels,
    sampleRows: [],
    totalRows: matrix.filter((row) => row.some((cell) => cell?.trim())).length,
    suggestedMapping,
  };
}

/** Converte resultado de mapeamento manual em ParserOutput enriquecido (Camada 4). */
export function parseManualBankStatement(
  context: ParserContext,
  rawTables: ParsedFile["rawTables"],
  mapping: StatementManualMapping,
): ParserOutput {
  const referenceIso = context.referenceDate ?? inferReferenceDate(context.text);
  const rows = parseManualStatementMatrix(rawTables, mapping, { referenceDate: referenceIso });
  const warnings =
    rows.length === 0
      ? [
          "Mapeamento manual não encontrou lançamentos válidos. Verifique a linha inicial e as colunas de data/descrição/valor.",
        ]
      : [];
  const output = parseGenericBankStatement(
    {
      ...context,
      rawTables,
      referenceDate: referenceIso,
    },
    {
      rawRows: rows,
      adapterId: "manual-mapping",
      adapterLabel: "Mapeamento manual",
      layer: 4,
      confidence: rows.length ? 1 : 0.2,
      profile: null,
      headerFound: rows.length > 0,
      openingBalance: null,
      closingBalance: null,
    },
  );
  return {
    ...output,
    warnings: Array.from(new Set([...warnings, ...output.warnings])),
    statementInfo: rows.length
      ? output.statementInfo
      : {
          adapterId: "manual-mapping",
          adapterLabel: "Mapeamento manual",
          layer: 4,
          confidence: 0.2,
          profileId: null,
          bankName: null,
          bankCode: null,
          balanceVerified: null,
          openingBalance: null,
        },
  };
}
