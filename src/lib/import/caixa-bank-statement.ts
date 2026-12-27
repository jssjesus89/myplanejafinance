/**
 * Camada 1 — adaptador dedicado CAIXA Econômica Federal ("Extrato por período").
 *
 * Lê o extrato integralmente no navegador (texto de PDF/OCR ou tabela
 * reconstruída por coordenadas X/Y), com:
 * - cabeçalho Cliente/Conta/Data/Mês/Período (usado só em memória);
 * - seções "Lançamentos do dia"/"Lançamentos", ordem reversa e "SALDO DIA";
 * - colunas Data Mov. (DD/MM/YYYY-HH:MM:SS), Nr. Doc, Histórico/Complemento,
 *   Favorecido, CPF/CNPJ, Valor e Saldo (sufixos C/D, com/sem R$);
 * - descarte de rodapés institucionais (Alô CAIXA/SAC/Ouvidoria);
 * - checksum local Saldo Anterior + Créditos − Débitos ≈ Saldo Final;
 * - transferências para o próprio titular (inclusive nome truncado/CPF
 *   mascarado compatível) como TRANSFER marcadas "A revisar";
 * - débito de prestação habitacional como AUTO_DEBIT (reconciliável com
 *   dívida REAL_ESTATE);
 * - descrição limpa baseada no Histórico/Complemento, sem CPF/CNPJ nem nome
 *   de pessoa física (preserva nome comercial de Favorecido PJ).
 */
import { normalizeImportText, parseDate, tryParseMoney } from "@/lib/import/parse";
import { STRICT_MONEY_TOKEN_SOURCE } from "@/lib/money";
import { parseDateWithReference, repairMojibake } from "@/lib/import/layout";
import { buildBankStatementOutput } from "@/lib/import/bank-statement";
import { validateStatementBalance } from "@/lib/import/generic-bank-statement";
import { inferPaymentMethod } from "@/lib/finance/payment-method";
import { sanitizeDescription } from "@/lib/sanitizer";
import type {
  BankStatementParseInfo,
  ParserContext,
  ParserOutput,
  RawDirection,
  RawRow,
} from "@/lib/import/types";

// Valores válidos são reconhecidos pelo parser central (`@/lib/money`). Para
// tolerar ruído de OCR já observado em extratos CAIXA, aceitamos apenas duas
// formas adicionais explícitas — `5, 38 D` (espaço após vírgula) e `5 38 D`
// (vírgula decimal perdida) — esta última marcada como ambígua e confirmada
// pela conferência de saldo corrente linha a linha.
const OCR_GROUPED_SPACES_RE =
  /^(?:R\$\s*)?(\d{1,3}(?:[ \u00a0]\d{3})+|\d+)\s*,\s*(\d{2})\s*([CD])?$/i;
const OCR_MISSING_COMMA_RE = /^(?:R\$\s*)?(\d+)[ \u00a0]+(\d{2})\s*([CD])?$/i;

const OCR_MONEY_VALUE_SOURCE = String.raw`(?:R\$\s*)?(?:(?:\d{1,3}(?:[ \u00a0]\d{3})+|\d+)[ \u00a0]*,[ \u00a0]*\d{2}|\d+[ \u00a0]+\d{2})(?:[ \u00a0]*[CD])?`;
const ANY_MONEY_VALUE_SOURCE = `(?:${STRICT_MONEY_TOKEN_SOURCE}|${OCR_MONEY_VALUE_SOURCE})`;
const TAIL_TWO_MONEY_RE = new RegExp(
  `((?<![\\d.,])${ANY_MONEY_VALUE_SOURCE})\\s+((?<![\\d.,])${STRICT_MONEY_TOKEN_SOURCE})\\s*$`,
  "i",
);
const TAIL_ONE_MONEY_RE = new RegExp(`((?<![\\d.,])${ANY_MONEY_VALUE_SOURCE})\\s*$`, "i");
// Hora com separadores variáveis ou sem `:` (OCR): `09:00:00`, `09:00`,
// `09.00.00`, `090000` ou `0900`.
const ROW_DATE_RE =
  /^\s*(\d{2}\/\d{2}\/\d{4})\s*[-–—]?\s*(\d{2}[:.]?\d{2}(?:[:.]?\d{2})?)\s*/;

const CPF_CNPJ_PATTERNS = [
  /(?<![\w])(?=[\dXx*#.\-/\s]{14,20}(?![\w]))(?=[\dXx*#.\-/\s]{0,20}[*#Xx])[\dXx*#]{2}[.\s]?[\dXx*#]{3}[.\s]?[\dXx*#]{3}[/\-\s]?[\dXx*#]{4}[-\s]?[\dXx*#]{2}(?![\w])/g,
  /(?<![\w])(?=[\dXx*#.\-\s]{10,20}(?![\w]))(?=[\dXx*#.\-\s]{0,20}[*#Xx])(?:[Xx*#]{3}|\d{3})[.\s](?:[Xx*#]{3}|\d{3})[.\s](?:[Xx*#]{3}|\d{3})(?:[-\s]?(?:[Xx*#]{2,3}|\d{2}))?(?![\w])/g,
  /\b\d{2}\.?\d{3}\.?\d{3}\/?\d{4}-?\d{2}\b/g,
  /\b\d{3}\.?\d{3}\.?\d{3}-?\d{2}\b/g,
];

const CORPORATE_HINT =
  /\b(?:ltda|s\.?\s*a\.?|s\/a|me|epp|eireli|mei|banco|caixa economica|prefeitura|governo|secretaria|fazenda|energia|saneamento|telecom|seguros|financeira|comercio|mercado|supermercado|farmacia|drogaria|posto|magazine|loja|restaurante|hotel|escola|faculdade|universidade|hospital|clinica|concessionaria|servicos|industria|companhia|cia|correios|tributos|impostos|licenciamento|detran)\b/i;

const TRANSFER_HISTORY_RE =
  /^(PIX\s+(?:RECEBID[OA]|ENVIAD[OA]|AGENDAD[OA])|TED\s+(?:RECEBID[OA]|ENVIAD[OA])|DOC\s+(?:RECEBID[OA]|ENVIAD[OA])|TRANSFER[EÊ]NCIA(?:\s+(?:RECEBIDA|ENVIADA|ENTRE CONTAS|BANC[AÁ]RIA))?)(?:\s+(.*))?$/i;

const HOUSING_HISTORY_RE =
  /^(?:D[EÉ]BITO\s+)?PRESTA[CÇ][AÃ]O\s+HAB(?:ITACIONAL)?\b|^FINANCIAMENTO\s+IMOBILI[AÁ]RIO\b|^D[EÉ]BITO\s+FINANCIAMENTO\s+IMOBILI[AÁ]RIO\b/i;

const CAIXA_HEADER_NOISE_RE =
  /^(?:extrato\s+por\s+per[ií]odo|cliente\b|conta\b|data\b|m[eê]s\b|per[ií]odo\s+dos\s+lan[cç]amentos|lan[cç]amentos(?:\s+do\s+dia)?$|data\s+mov\.?|nr\.?\s*doc|hist[oó]rico)/i;

const CAIXA_FOOTER_NOISE_RE =
  /^(?:al[oô]\s+caixa|sac\s+caixa|ouvidoria|pessoas\s+com\s+defici[eê]ncia|central\s+de\s+atendimento|atendimento\s+a\s+pessoas|www\.|caixa\.gov\.br|telefone|hor[aá]rio\s+de\s+atendimento)/i;

function isCaixaNoiseLine(line: string): boolean {
  const normalized = normalizeImportText(line)
    .replace(/\s+/g, " ")
    .trim();
  if (!normalized) return true;
  if (normalized.startsWith("#")) return true;
  if (CAIXA_HEADER_NOISE_RE.test(line.replace(/\s+/g, " ").trim())) return true;
  if (CAIXA_FOOTER_NOISE_RE.test(line.replace(/\s+/g, " ").trim())) return true;
  if (/\b(?:4004\s*0104|0800\s*725\s*7474|0800\s*\d{3}\s*\d{4})\b/.test(normalized)) return true;
  if (
    /(^|\s)(?:alo caixa|sac caixa|ouvidoria|pessoas com deficiencia|central de atendimento)(\s|:|$)/.test(
      normalized,
    )
  ) {
    return true;
  }
  if (/^(?:data mov|nr\.? doc|historico\/complemento|favorecido|cpf\/cnpj|valor|saldo)\b/.test(normalized)) {
    return true;
  }
  return false;
}

/** Score de detecção (0..1) da CAIXA "Extrato por período". */
export function caixaBankStatementScore(rawText: string): number {
  const text = normalizeImportText(repairMojibake(rawText ?? ""));
  if (!text.trim()) return 0;
  let score = 0;
  if (/extrato\s+por\s+periodo/.test(text)) score += 0.35;
  if (/alo\s+caixa/.test(text) || /sac\s+caixa/.test(text)) score += 0.18;
  if (/ouvidoria/.test(text)) score += 0.06;
  if (/lancamentos\s+do\s+dia/.test(text)) score += 0.1;
  if (/periodo\s+dos\s+lancamentos/.test(text)) score += 0.12;
  if (/\bcaixa\b/.test(text)) score += 0.08;
  const columnSignals = [
    /data\s+mov/,
    /historico\s*\/?\s*complemento/,
    /favorecido/,
    /cpf\s*\/?\s*cnpj/,
    /\bnr\.?\s*doc\b/,
    /\bvalor\b/,
    /\bsaldo\b/,
  ].filter((pattern) => pattern.test(text)).length;
  if (columnSignals >= 4) score += 0.15;
  if (/cliente/.test(text) && /\bconta\b/.test(text)) score += 0.06;
  if (/saldo\s+anterior/.test(text)) score += 0.06;
  return Number(Math.min(0.99, score).toFixed(2));
}

function normalizeHolderName(raw: string): string {
  return raw
    .replace(/\s+/g, " ")
    .replace(/(?:cpf|cnpj)\s*:?\s*[\dXx*#./\-\s]+/gi, " ")
    .replace(/\b\d{3}\.?\d{3}\.?\d{3}-?\d{2}\b/g, " ")
    .trim();
}

function extractHolderName(lines: string[]): string | null {
  for (const line of lines.slice(0, 30)) {
    const match = line.match(/^(?:cliente|titular|correntista|nome)\s*:?\s+(.+)$/i);
    if (!match) continue;
    const candidate = normalizeHolderName(match[1]);
    if (candidate.length >= 3 && /[A-Za-zÀ-ÿ]{2,}/.test(candidate)) return candidate;
  }
  return null;
}

function extractMaskedCpf(lines: string[]): string | null {
  const header = lines.slice(0, 30).join("\n");
  const match = header.match(/\b(?:cpf|cnpj)\s*:?\s*([\dXx*#.\-\s]{11,20})/i);
  return match ? match[1].trim() : null;
}

function extractPeriod(lines: string[]): { start: string | null; end: string | null; reference: string } {
  const headerText = lines.slice(0, 40).join("\n");
  const period = headerText.match(
    /per[ií]odo\s+dos\s+lan[cç]amentos\s*:?\s*(\d{2}\/\d{2}\/\d{4})\s*(?:a|at[eé]|-|–)\s*(\d{2}\/\d{2}\/\d{4})/i,
  );
  const headerDate = headerText.match(/\bdata\s*:?\s*(\d{2}\/\d{2}\/\d{4})/i);
  const start = period ? parseDate(period[1]) : null;
  const end = period ? parseDate(period[2]) : null;
  const reference =
    end ??
    (headerDate ? parseDate(headerDate[1]) : null) ??
    new Date().toISOString().slice(0, 10);
  return { start, end, reference };
}

function parseCaixaDate(raw: string, referenceIso: string): string | null {
  const direct = parseDateWithReference(raw.trim(), referenceIso);
  return direct ?? parseDate(raw, Number(referenceIso.slice(0, 4)));
}

/** Normaliza a hora reconhecida pelo OCR para `HH:MM:SS` (usada na ordenação). */
function normalizeCaixaTime(raw: string): string {
  const digits = String(raw ?? "").replace(/\D/g, "");
  if (digits.length >= 6) {
    return `${digits.slice(0, 2)}:${digits.slice(2, 4)}:${digits.slice(4, 6)}`;
  }
  if (digits.length === 4) {
    return `${digits.slice(0, 2)}:${digits.slice(2, 4)}:00`;
  }
  return String(raw ?? "").trim();
}

/** Remove separadores/traços que o OCR insere entre colunas (`000000 — SALDO DIA`). */
function stripLeadingSeparators(value: string): string {
  return String(value ?? "")
    .replace(/^[\s—–\-|:;]+/, "")
    .trim();
}

function normalizeCpfDigits(value: string): Array<string | null> {
  const tokens = value.match(/[\dXx*#]+/g) ?? [];
  const result: Array<string | null> = [];
  for (const token of tokens) {
    for (const char of token) {
      result.push(/\d/.test(char) ? char : null);
    }
  }
  return result.length === 11 ? result : [];
}

function cpfMasksCompatible(a: string, b: string): boolean {
  const da = normalizeCpfDigits(a);
  const db = normalizeCpfDigits(b);
  if (da.length !== 11 || db.length !== 11) return false;
  return da.every((digit, index) => digit === null || db[index] === null || digit === db[index]);
}

function stripCpfCnpj(raw: string): { text: string; cpf: string | null } {
  let text = raw;
  let cpf: string | null = null;
  for (const pattern of CPF_CNPJ_PATTERNS) {
    text = text.replace(pattern, (match) => {
      if (!cpf && match.replace(/\D/g, "").length >= 11) cpf = match.trim();
      else if (!cpf) cpf = match.trim();
      return " ";
    });
  }
  return { text: text.replace(/\s+/g, " ").trim(), cpf };
}

const HOLDER_PREPOSITIONS = new Set(["de", "da", "do", "dos", "das", "e"]);

function significantNameTokens(name: string): string[] {
  return normalizeImportText(name)
    .replace(/[^a-z0-9\s]/g, " ")
    .split(/\s+/)
    .filter(
      (token) =>
        token.length >= 2 &&
        !HOLDER_PREPOSITIONS.has(token) &&
        // Descarta fragmentos numéricos de CPF/CNPJ que o OCR deixou grudados
        // no campo Favorecido (ex.: `123 456`), preservando tokens com letras.
        /[a-z]/.test(token) &&
        !/^\d+$/.test(token),
    );
}

/**
 * Compara titular x Favorecido localmente: aceita prefixo de 2+ tokens
 * significativos em ordem (Favorecido truncado) ou CPF mascarado compatível.
 */
export function isSameHolderTransfer(input: {
  holderName?: string | null;
  counterparty?: string | null;
  holderCpfMasked?: string | null;
  counterpartyCpf?: string | null;
}): boolean {
  if (
    input.holderCpfMasked &&
    input.counterpartyCpf &&
    cpfMasksCompatible(input.holderCpfMasked, input.counterpartyCpf)
  ) {
    return true;
  }
  const holderTokens = significantNameTokens(input.holderName ?? "");
  const counterpartyTokens = significantNameTokens(input.counterparty ?? "");
  if (holderTokens.length < 2 || counterpartyTokens.length < 2) return false;
  const required = Math.min(2, holderTokens.length);
  if (counterpartyTokens.length < required) return false;
  return counterpartyTokens.every((token, index) => token === holderTokens[index]);
}

function isCorporateCounterparty(counterparty: string | undefined | null): boolean {
  if (!counterparty) return false;
  const normalized = normalizeImportText(counterparty).replace(/\s+/g, " ").trim();
  if (!normalized) return false;
  return CORPORATE_HINT.test(normalized);
}

type ParsedCaixaMoney = {
  amount: number;
  cents: number;
  direction: RawDirection;
  explicitDirection: RawDirection | null;
  digits: string | null;
  hadDecimalSeparator: boolean;
  ambiguous: boolean;
  format: string;
};

function parseCaixaMoneyToken(raw: string): ParsedCaixaMoney | null {
  const value = raw.trim();
  if (!value) return null;
  const strict = tryParseMoney(value);
  if (strict.ok) {
    const direction: RawDirection =
      strict.explicitDirection ?? (strict.negative ? "debit" : "credit");
    return {
      amount: strict.amount,
      cents: strict.cents,
      direction,
      explicitDirection: strict.explicitDirection ?? null,
      digits: strict.digits,
      hadDecimalSeparator: strict.hadDecimalSeparator,
      ambiguous: false,
      format: strict.format ?? "unknown",
    };
  }

  // OCR: `5, 38 D` / `1 234,56 D` — espaço apenas ao redor da vírgula ou
  // como separador de milhar; normaliza para o formato BRL canônico.
  const grouped = value.match(OCR_GROUPED_SPACES_RE);
  if (grouped) {
    const intRaw = grouped[1]!.replace(/[ \u00a0]/g, "");
    const normalized = `${intRaw},${grouped[2]}${grouped[3] ? ` ${grouped[3]}` : ""}`;
    const reparsed = tryParseMoney(normalized);
    if (reparsed.ok) {
      const direction: RawDirection =
        reparsed.explicitDirection ?? (reparsed.negative ? "debit" : "credit");
      return {
        amount: reparsed.amount,
        cents: reparsed.cents,
        direction,
        explicitDirection: reparsed.explicitDirection ?? null,
        digits: reparsed.digits,
        hadDecimalSeparator: true,
        ambiguous: false,
        format: "ocr-spaced-decimal",
      };
    }
  }

  // OCR: `5 38 D` — vírgula decimal perdida. Interpreta os dígitos como
  // centavos (`538` -> R$ 5,38), marcando como ambíguo até a conferência de
  // saldo corrente linha a linha (que decide entre 5,38 e 538,00).
  const missing = value.match(OCR_MISSING_COMMA_RE);
  if (missing) {
    const digits = `${missing[1]}${missing[2]}`;
    if (digits.length <= 15) {
      const cents = Number(digits);
      if (Number.isSafeInteger(cents) && cents > 0) {
        const suffix = missing[3]?.toUpperCase();
        const explicitDirection: RawDirection | null =
          suffix === "D" ? "debit" : suffix === "C" ? "credit" : null;
        return {
          amount: cents / 100,
          cents,
          direction: explicitDirection ?? "credit",
          explicitDirection,
          digits,
          hadDecimalSeparator: false,
          ambiguous: true,
          format: "ocr-missing-comma",
        };
      }
    }
  }
  return null;
}

function parseCaixaBalance(raw: string | undefined): number | undefined {
  if (!raw || !raw.trim()) return undefined;
  const parsed = tryParseMoney(raw.trim());
  if (!parsed.ok) return undefined;
  return parsed.signedAmount;
}

function stripRedactionMarkers(text: string): string {
  return text
    .replace(
      /\[(?:PESSOA|TITULAR|NOME|CPF|CNPJ|AGENCIA\/CONTA|AGENCIA|CONTA|TELEFONE|EMAIL|ENDERECO|CARTAO|BOLETO|PIS|MATRICULA|IDENTIFICADOR|CHAVE_PIX)[^\]]*\]/gi,
      " ",
    )
    .replace(/\s+/g, " ")
    .replace(/^[\s\-–—|,;]+|[\s\-–—|,;]+$/g, "")
    .trim();
}

function cleanCaixaDescription(input: {
  history: string;
  counterparty?: string | null;
  holderName?: string | null;
}): string {
  const history = input.history.replace(/\s+/g, " ").trim();
  const counterparty = input.counterparty?.replace(/\s+/g, " ").trim() ?? "";
  const base =
    counterparty && isCorporateCounterparty(counterparty)
      ? `${history} ${counterparty}`
      : history;
  const sanitized = sanitizeDescription(base, {
    holderName: input.holderName ?? null,
    transactionContext: true,
  });
  const cleaned = stripRedactionMarkers(sanitized.text);
  return (cleaned || history || "Lançamento").slice(0, 120);
}

type CaixaEntry = {
  date: string;
  time: string;
  order: number;
  row: RawRow;
  balance?: number;
  valueDigits?: string | null;
  valueHadDecimalSeparator?: boolean;
  valueExplicitDirection?: RawDirection | null;
  valueAmbiguous?: boolean;
};

function buildCaixaRow(input: {
  date: string;
  history: string;
  counterparty?: string | null;
  cpf?: string | null;
  amount: number;
  direction: RawDirection;
  holderName?: string | null;
  holderCpfMasked?: string | null;
}): RawRow {
  const history = input.history.replace(/\s+/g, " ").trim();
  const normalizedHistory = normalizeImportText(history);
  const isTransferLike = /^(?:pix|ted|doc|transferencia)\b/.test(normalizedHistory);
  const sameHolder =
    isTransferLike &&
    isSameHolderTransfer({
      holderName: input.holderName,
      counterparty: input.counterparty,
      holderCpfMasked: input.holderCpfMasked,
      counterpartyCpf: input.cpf,
    });
  const description = cleanCaixaDescription({
    history,
    counterparty: input.counterparty,
    holderName: input.holderName,
  });
  const isHousing = HOUSING_HISTORY_RE.test(history.trim());
  const paymentMethod = isHousing
    ? "AUTO_DEBIT"
    : isTransferLike
      ? /^pix\b/i.test(history.trim())
        ? "PIX"
        : "TED_DOC"
      : inferPaymentMethod({ documentType: "BANK_STATEMENT", description, direction: input.direction });

  return {
    date: input.date,
    description,
    amount: input.amount,
    direction: input.direction,
    ...(sameHolder
      ? { type: "TRANSFER" as const, kind: "TRANSFER" as const, needsReview: true }
      : {}),
    ...(paymentMethod ? { paymentMethod } : {}),
  };
}

/**
 * Converte uma planilha/CSV CAIXA (matriz bruta com cabeçalho de 7 colunas) na
 * mesma tabela estruturada do PDF textual, preservando as colunas históricas.
 */
function rawTablesToCaixaTable(
  rawTables: ParserContext["rawTables"],
): string[][] | null {
  if (!rawTables?.length) return null;
  const norm = (value: string) =>
    normalizeImportText(String(value ?? "")).replace(/[^a-z0-9]+/g, " ").trim();
  for (const table of rawTables) {
    const matrix = table.matrix ?? [];
    for (let headerIndex = 0; headerIndex < Math.min(matrix.length, 30); headerIndex += 1) {
      const header = (matrix[headerIndex] ?? []).map(norm);
      const hasDate = header.some((cell) => /^data mov|^data$|^dt\b/.test(cell));
      const hasHistory = header.some((cell) => /historico|complemento|descricao|lancamento/.test(cell));
      const hasValue = header.some((cell) => /^valor\b|valor r/.test(cell));
      const hasBalance = header.some((cell) => /^saldo\b|saldo r/.test(cell));
      if (!hasDate || !hasHistory || !hasValue || !hasBalance) continue;
      const pick = (pattern: RegExp) => header.findIndex((cell) => pattern.test(cell));
      const dateIdx = pick(/^data mov|^data$|^dt\b/);
      const docIdx = pick(/^nr\.? ?doc|^documento\b|^doc\b/);
      const historyIdx = pick(/historico|complemento|descricao|lancamento/);
      const counterpartyIdx = pick(/favorecido|beneficiario|contraparte|pagador/);
      const cpfIdx = pick(/cpf|cnpj/);
      const valueIdx = pick(/^valor\b|valor r/);
      const balanceIdx = pick(/^saldo\b|saldo r/);
      if (dateIdx < 0 || historyIdx < 0 || valueIdx < 0) continue;
      const rows: string[][] = [];
      for (let index = headerIndex + 1; index < matrix.length; index += 1) {
        const cells = (matrix[index] ?? []).map((cell) => String(cell ?? "").trim());
        if (!cells.some(Boolean)) continue;
        if (!/\d{2}\/\d{2}\/\d{4}/.test(cells[dateIdx] ?? "")) continue;
        rows.push([
          cells[dateIdx] ?? "",
          docIdx >= 0 ? cells[docIdx] ?? "" : "",
          cells[historyIdx] ?? "",
          counterpartyIdx >= 0 ? cells[counterpartyIdx] ?? "" : "",
          cpfIdx >= 0 ? cells[cpfIdx] ?? "" : "",
          cells[valueIdx] ?? "",
          balanceIdx >= 0 ? cells[balanceIdx] ?? "" : "",
        ]);
      }
      if (rows.length) return rows;
    }
  }
  return null;
}

function parseStructuredCaixaRows(
  table: string[][],
  options: {
    referenceIso: string;
    holderName: string | null;
    holderCpfMasked: string | null;
  },
): { entries: CaixaEntry[]; invalidValueRows: number } {
  const entries: CaixaEntry[] = [];
  let invalidValueRows = 0;
  let order = 0;
  for (const rawRow of table) {
    if (!Array.isArray(rawRow)) continue;
    const cells = rawRow.map((cell) => String(cell ?? "").replace(/\s+/g, " ").trim());
    const dateCell = cells[0] ?? "";
    if (/data\s*mov/i.test(dateCell) || !/\d{2}\/\d{2}\/\d{4}/.test(dateCell)) continue;
    const dateMatch = dateCell.match(ROW_DATE_RE);
    if (!dateMatch) continue;
    const date = parseCaixaDate(dateMatch[1], options.referenceIso);
    if (!date) continue;
    const time = normalizeCaixaTime(dateMatch[2]);
    const history = stripLeadingSeparators(cells[2] ?? "");
    const counterparty = stripLeadingSeparators(cells[3] ?? "");
    const cpf = cells[4] ?? "";
    const valueRaw = cells[5] ?? "";
    const balanceRaw = cells[6] ?? "";
    const normalizedHistory = normalizeImportText(history);
    if (!history || normalizedHistory.startsWith("saldo dia") || normalizedHistory.startsWith("saldo do dia")) {
      continue;
    }
    if (!valueRaw.trim()) continue;
    const parsedValue = parseCaixaMoneyToken(valueRaw);
    if (!parsedValue || !Number.isFinite(parsedValue.amount) || parsedValue.amount <= 0) {
      invalidValueRows += 1;
      continue;
    }
    const { cpf: cpfClean } = stripCpfCnpj(cpf);
    const entry: CaixaEntry = {
      date,
      time,
      order: order++,
      balance: parseCaixaBalance(balanceRaw),
      valueDigits: parsedValue.digits,
      valueHadDecimalSeparator: parsedValue.hadDecimalSeparator,
      valueExplicitDirection: parsedValue.explicitDirection,
      valueAmbiguous: parsedValue.ambiguous,
      row: buildCaixaRow({
        date,
        history,
        counterparty: stripCpfCnpj(counterparty).text,
        cpf: cpfClean || cpf || null,
        amount: parsedValue.amount,
        direction: parsedValue.direction,
        holderName: options.holderName,
        holderCpfMasked: options.holderCpfMasked,
      }),
    };
    entries.push(entry);
  }
  return { entries, invalidValueRows };
}

function splitFlatCaixaMiddle(middle: string): {
  history: string;
  counterparty: string;
  cpf: string | null;
} {
  const { text, cpf } = stripCpfCnpj(stripLeadingSeparators(middle));
  const transferMatch = text.match(TRANSFER_HISTORY_RE);
  if (transferMatch) {
    return {
      history: transferMatch[1].toUpperCase(),
      counterparty: (transferMatch[2] ?? "").trim(),
      cpf,
    };
  }
  const housingMatch = text.match(HOUSING_HISTORY_RE);
  if (housingMatch) {
    return {
      history: housingMatch[0].toUpperCase(),
      counterparty: text.slice(housingMatch[0].length).trim(),
      cpf,
    };
  }
  return { history: text, counterparty: "", cpf };
}

type CaixaTail = { valueRaw: string; balanceRaw?: string; middle: string };

/**
 * Extrai os valores monetários finais da linha (Valor [e Saldo]).
 * Reconhece tokens estritos pelo parser central e as duas variantes OCR
 * conhecidas; nunca remove espaços internos silenciosamente.
 */
function extractCaixaTail(input: string): CaixaTail | null {
  const trimmed = input.trimEnd();
  const two = trimmed.match(TAIL_TWO_MONEY_RE);
  if (two) {
    return {
      valueRaw: two[1]!.trim(),
      balanceRaw: two[2]!.trim(),
      middle: trimmed.slice(0, two.index).trim(),
    };
  }
  const one = trimmed.match(TAIL_ONE_MONEY_RE);
  if (one) {
    return {
      valueRaw: one[1]!.trim(),
      middle: trimmed.slice(0, one.index).trim(),
    };
  }
  return null;
}

function parseCaixaOpeningMoney(line: string): number | null {
  const tail = extractCaixaTail(line);
  if (!tail || tail.balanceRaw) return null;
  const parsed = tryParseMoney(tail.valueRaw);
  if (!parsed.ok) return null;
  return parsed.signedAmount;
}

/**
 * Lê `SALDO ANTERIOR` tanto na mesma linha (`SALDO ANTERIOR R$ 1.000,00 C`)
 * quanto no layout real da CAIXA em que o valor cai em linha posterior, após
 * `#PESSOAL` (`SALDO ANTERIOR\n#PESSOAL\nR$ 87,51 C`).
 */
function findCaixaOpeningBalance(lines: string[]): number | null {
  let seeking = false;
  for (const raw of lines) {
    const line = raw.replace(/\s+/g, " ").trim();
    if (!line) continue;
    const normalized = normalizeImportText(line);
    if (/^saldo\s+anterior\b/.test(normalized)) {
      const value = parseCaixaOpeningMoney(line);
      if (value !== null) return value;
      seeking = true;
      continue;
    }
    if (!seeking) continue;
    if (ROW_DATE_RE.test(line)) break;
    if (isCaixaNoiseLine(line)) continue;
    const value = parseCaixaOpeningMoney(line);
    if (value !== null) return value;
    if (!/\d{2}\/\d{2}\/\d{4}/.test(line)) break;
  }
  return null;
}

function parseFlatCaixaEntries(
  lines: string[],
  options: {
    referenceIso: string;
    holderName: string | null;
    holderCpfMasked: string | null;
  },
): { entries: CaixaEntry[]; invalidValueRows: number } {
  const entries: CaixaEntry[] = [];
  let invalidValueRows = 0;
  let order = 0;
  type Pending = {
    date: string;
    time: string;
    middle: string;
    valueRaw: string;
    balanceRaw?: string;
    order: number;
  };
  const pending: Pending[] = [];

  for (const originalLine of lines) {
    const line = originalLine.replace(/\s+/g, " ").trim();
    if (!line) continue;
    const normalized = normalizeImportText(line);
    if (/^saldo\s+anterior\b/.test(normalized)) continue;

    const dateMatch = line.match(ROW_DATE_RE);
    if (!dateMatch) {
      // Continuação de descrição quebrada em linha adicional (até ~4 linhas) e
      // valores que caíram na linha seguinte (OCR/colunas quebradas).
      const lastPending = pending[pending.length - 1];
      if (lastPending && !isCaixaNoiseLine(line)) {
        const beforeText = lastPending.middle.split(/\s+/).filter(Boolean).length;
        const tail = extractCaixaTail(line);
        if (!lastPending.valueRaw) {
          if (tail) {
            if (tail.middle) lastPending.middle = `${lastPending.middle} ${tail.middle}`.trim();
            lastPending.valueRaw = tail.valueRaw;
            lastPending.balanceRaw = tail.balanceRaw;
          } else if (/[A-Za-zÀ-ÿ]{2,}/.test(line) && beforeText < 40) {
            lastPending.middle = `${lastPending.middle} ${line}`.trim();
          }
        } else if (
          !tail &&
          /[A-Za-zÀ-ÿ]{2,}/.test(line) &&
          beforeText < 40
        ) {
          lastPending.middle = `${lastPending.middle} ${line}`.trim();
        }
      }
      continue;
    }

    const date = parseCaixaDate(dateMatch[1], options.referenceIso);
    if (!date) continue;
    const time = normalizeCaixaTime(dateMatch[2]);
    let rest = stripLeadingSeparators(line.slice(dateMatch[0].length));
    // Nr. Doc (código interno curto): descartado — nunca vira descrição/telefone.
    const docMatch = rest.match(/^(\d{4,15})\s+/);
    if (docMatch) rest = stripLeadingSeparators(rest.slice(docMatch[0].length));

    const tail = extractCaixaTail(rest);
    const valueRaw = tail?.valueRaw ?? "";
    const balanceRaw = tail?.balanceRaw;
    let middle = tail?.middle ?? rest;
    middle = stripLeadingSeparators(middle);
    if (/^saldo\s+(?:dia|do\s+dia)\b/i.test(normalizeImportText(middle))) continue;
    pending.push({ date, time, middle, valueRaw, balanceRaw, order: order++ });
  }

  for (const item of pending) {
    if (!item.valueRaw) continue;
    const { history, counterparty, cpf } = splitFlatCaixaMiddle(item.middle);
    const parsedValue = parseCaixaMoneyToken(item.valueRaw);
    if (!parsedValue || !Number.isFinite(parsedValue.amount) || parsedValue.amount <= 0) {
      invalidValueRows += 1;
      continue;
    }
    entries.push({
      date: item.date,
      time: item.time,
      order: item.order,
      balance: parseCaixaBalance(item.balanceRaw),
      valueDigits: parsedValue.digits,
      valueHadDecimalSeparator: parsedValue.hadDecimalSeparator,
      valueExplicitDirection: parsedValue.explicitDirection,
      valueAmbiguous: parsedValue.ambiguous,
      row: buildCaixaRow({
        date: item.date,
        history,
        counterparty,
        cpf,
        amount: parsedValue.amount,
        direction: parsedValue.direction,
        holderName: options.holderName,
        holderCpfMasked: options.holderCpfMasked,
      }),
    });
  }

  return { entries, invalidValueRows };
}

type CaixaBalanceChainResult = {
  repairedCount: number;
  unresolved: Array<{ date: string; expectedCents: number; actualCents: number }>;
};

/**
 * Conferência de saldo corrente linha a linha (em centavos inteiros).
 * - Usa o saldo impresso em cada lançamento como verdade contábil.
 * - Se um valor sem separador decimal divergir da cadeia de saldos, só o
 *   corrige quando os dígitos brutos interpretados como centavos coincidem
 *   exatamente com a movimentação implícita (`538` -> `5,38` com delta `538`
 *   centavos); qualquer divergência não reparável vira `unresolved`.
 */
function reconcileCaixaRunningBalance(
  entries: CaixaEntry[],
  openingBalance: number | null,
): CaixaBalanceChainResult {
  let runningCents =
    typeof openingBalance === "number" && Number.isFinite(openingBalance)
      ? Math.round(openingBalance * 100)
      : null;
  let repairedCount = 0;
  const unresolved: CaixaBalanceChainResult["unresolved"] = [];

  for (const entry of entries) {
    const row = entry.row;
    const amountCents = Math.round(Number(row.amount) * 100);
    const signedCents = (row.direction ?? "credit") === "debit" ? -amountCents : amountCents;
    const printedCents =
      typeof entry.balance === "number" && Number.isFinite(entry.balance)
        ? Math.round(entry.balance * 100)
        : null;
    if (printedCents === null) {
      if (runningCents !== null) runningCents += signedCents;
      continue;
    }
    if (runningCents === null) {
      runningCents = printedCents;
      continue;
    }
    const expectedCents = runningCents + signedCents;
    if (expectedCents === printedCents) {
      runningCents = printedCents;
      continue;
    }
    const expectedMoveCents = printedCents - runningCents;
    const expectedAbsCents = Math.abs(expectedMoveCents);
    const expectedDirection: RawDirection = expectedMoveCents < 0 ? "debit" : "credit";
    const digits = entry.valueDigits ?? null;
    const canRepair =
      Boolean(digits) &&
      /^\d+$/.test(digits!) &&
      entry.valueHadDecimalSeparator === false &&
      expectedAbsCents > 0 &&
      Number(digits) === expectedAbsCents &&
      (entry.valueExplicitDirection == null ||
        entry.valueExplicitDirection === expectedDirection ||
        entry.valueAmbiguous === true);
    if (canRepair) {
      row.amount = expectedAbsCents / 100;
      row.direction = expectedDirection;
      repairedCount += 1;
      runningCents = printedCents;
      continue;
    }
    unresolved.push({ date: entry.date, expectedCents, actualCents: printedCents });
    runningCents = printedCents;
  }

  return { repairedCount, unresolved };
}

export function parseCaixaBankStatement(context: ParserContext): ParserOutput {
  const repaired = repairMojibake(context.text ?? "");
  const lines = repaired
    .split(/\r?\n/)
    .map((line) => line.replace(/\s+/g, " ").trim())
    .filter(Boolean);
  const headerLines = lines.slice(0, 40);
  const holderName = extractHolderName(headerLines);
  const holderCpfMasked = extractMaskedCpf(headerLines);
  const period = extractPeriod(headerLines);
  const referenceIso = context.referenceDate ?? period.reference;

  const openingBalance = findCaixaOpeningBalance(lines);
  let entries: CaixaEntry[] = [];
  let invalidValueRows = 0;
  const structuredTable =
    context.statementTable?.length
      ? context.statementTable
      : rawTablesToCaixaTable(context.rawTables);
  if (structuredTable?.length) {
    const structured = parseStructuredCaixaRows(structuredTable, {
      referenceIso,
      holderName,
      holderCpfMasked,
    });
    entries = structured.entries;
    invalidValueRows += structured.invalidValueRows;
  }
  if (!entries.length) {
    const flat = parseFlatCaixaEntries(lines, {
      referenceIso,
      holderName,
      holderCpfMasked,
    });
    entries = flat.entries;
    invalidValueRows += flat.invalidValueRows;
  }

  // Ordem reversa/multipágina: normaliza cronologicamente por data + hora
  // (mantendo estabilidade pelo índice original em timestamps iguais).
  const sorted = [...entries].sort(
    (a, b) =>
      `${a.date} ${a.time}`.localeCompare(`${b.date} ${b.time}`) || a.order - b.order,
  );
  const chain = reconcileCaixaRunningBalance(sorted, openingBalance);
  const rows = sorted.map((entry) => entry.row);
  let closingBalance: number | null = null;
  for (let index = sorted.length - 1; index >= 0; index -= 1) {
    if (typeof sorted[index].balance === "number") {
      closingBalance = sorted[index].balance!;
      break;
    }
  }
  if (closingBalance === null && openingBalance !== null && rows.length === 0) {
    closingBalance = openingBalance;
  }

  const checksum = validateStatementBalance(rows, openingBalance, closingBalance);
  const warnings: string[] = [];
  if (chain.repairedCount > 0) {
    warnings.push(
      `Valor(es) ajustado(s) pela conferência de saldo corrente (${chain.repairedCount} lançamento(s)).`,
    );
  }
  for (const issue of chain.unresolved.slice(0, 5)) {
    const dateLabel = issue.date.split("-").reverse().join("/");
    warnings.push(
      `Divergência de saldo corrente em ${dateLabel}: esperado R$ ${(issue.expectedCents / 100).toFixed(2)}, saldo informado R$ ${(issue.actualCents / 100).toFixed(2)}.`,
    );
  }
  if (chain.unresolved.length > 5) {
    warnings.push(
      `Mais ${chain.unresolved.length - 5} divergência(s) de saldo corrente no extrato.`,
    );
  }
  if (invalidValueRows > 0) {
    warnings.push(
      `${invalidValueRows} linha(s) com valor inválido/ambíguo ignorada(s) na leitura.`,
    );
  }
  if (checksum.verified === false) {
    warnings.push(
      `Divergência de saldo no extrato: Saldo Inicial + Entradas − Saídas difere do Saldo Final em R$ ${checksum.delta?.toFixed(2)}.`,
    );
  }
  if (rows.length === 0) {
    warnings.push(
      "Nenhum lançamento reconhecido no período. Verifique se o OCR preservou as colunas Data Mov./Histórico/Valor/Saldo.",
    );
  }

  const balanceVerified =
    chain.unresolved.length > 0 || invalidValueRows > 0 ? false : checksum.verified;
  const confidence = Number(
    Math.max(
      0.55,
      Math.min(
        0.98,
        caixaBankStatementScore(repaired) +
          (rows.length ? 0.02 : -0.1) +
          (balanceVerified === true ? 0.02 : 0),
      ),
    ).toFixed(2),
  );
  const statementInfo: BankStatementParseInfo = {
    adapterId: "caixa-bank-statement",
    adapterLabel: "CAIXA — Extrato por período",
    layer: 1,
    confidence,
    profileId: "caixa",
    bankName: "Caixa Econômica Federal",
    bankCode: "104",
    balanceVerified,
    openingBalance,
  };

  const output = buildBankStatementOutput(
    {
      ...context,
      rows,
      referenceDate: referenceIso,
    },
    {
      adapterId: "caixa-bank-statement",
      adapterLabel: "CAIXA — Extrato por período",
      profileId: "caixa",
      bankCode: "104",
      layer: 1,
      confidence,
      openingBalance,
      closingBalance: closingBalance ?? undefined,
      overdraftLimit: null,
      balanceVerified,
      suppressOverdraftWarning: true,
      extraWarnings: warnings,
      statementInfo,
    },
  );

  return {
    ...output,
    rows,
    statementInfo,
  };
}
