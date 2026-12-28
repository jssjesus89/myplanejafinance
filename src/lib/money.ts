/**
 * Fonte única de verdade para parsing monetário (BRL, centavos inteiros).
 *
 * Client-safe e sem I/O. Regras estritas:
 * - aceita `R$`, sinais (`-`, `+`, parênteses, `-` final) e sufixos bancários
 *   `C`/`D` (com ou sem espaço);
 * - aceita formato brasileiro com vírgula decimal e milhar com ponto
 *   (`1.234,56`), inteiro sem decimais (`2400`), e ponto decimal de 2 casas
 *   apenas quando não há vírgula (`5.38`, comum em OFX/CSV internacional);
 * - **nunca** remove espaços internos nem letras silenciosamente: `5 38 D`,
 *   `5,3,8`, `1.2.3,45` e afins são rejeitados como `INVALID_FORMAT`;
 * - converte para centavos via BigInt antes de voltar a `number`, evitando
 *   erros de ponto flutuante (ex.: `1183.26 -> 118326`).
 *
 * Wrappers de compatibilidade (`parseAmount`/`parseSignedAmount`) retornam 0
 * para entradas vazias/inválidas, como os parsers históricos.
 */

export const MAX_MONEY_INPUT_LENGTH = 80;

export type MoneyDirection = "debit" | "credit";

export type MoneyParseIssue =
  | "EMPTY"
  | "TOO_LONG"
  | "INVALID_FORMAT"
  | "INTERNAL_WHITESPACE"
  | "CONFLICTING_SIGN"
  | "OVERFLOW";

export type MoneyParseResult = {
  ok: boolean;
  /** Valor absoluto em centavos inteiros (0 quando inválido). */
  cents: number;
  /** Valor assinado em centavos inteiros. */
  signedCents: number;
  /** Valor absoluto em reais (2 casas). */
  amount: number;
  /** Valor assinado em reais (2 casas). */
  signedAmount: number;
  negative: boolean;
  explicitDirection: MoneyDirection | null;
  direction: MoneyDirection | null;
  hadDecimalSeparator: boolean;
  hadGroupingSeparator: boolean;
  /** Dígitos do corpo numérico, sem separadores (útil para reparo OCR). */
  digits: string | null;
  /** `integer` quando não havia separador decimal (ex.: `538` ou `2400`). */
  format: "decimal-comma" | "dot-decimal" | "grouped-integer" | "integer" | null;
  raw: string;
  issue?: MoneyParseIssue;
};

/** Número monetário BRL/OFX (sem sinal/sufixo), em ordem de precedência. */
export const BRL_NUMBER_SOURCE = String.raw`(?:\d{1,3}(?:\.\d{3})*,\d{2}|\d+,\d{2}|\d{1,3}(?:\.\d{3})+|\d+\.\d{1,2}|\d+)`;

/** Token monetário completo estrito (prefixo R$ opcional, sinal e sufixo C/D). */
export const STRICT_MONEY_TOKEN_SOURCE = String.raw`(?:R\$\s*)?-?${BRL_NUMBER_SOURCE}(?:\s*[CD])?`;

function fail(raw: string, issue: MoneyParseIssue): MoneyParseResult {
  return {
    ok: false,
    cents: 0,
    signedCents: 0,
    amount: 0,
    signedAmount: 0,
    negative: false,
    explicitDirection: null,
    direction: null,
    hadDecimalSeparator: false,
    hadGroupingSeparator: false,
    digits: null,
    format: null,
    raw,
    issue,
  };
}

function safeBigIntToCents(integerDigits: string, fractionDigits: string): number | null {
  try {
    const cents = BigInt(integerDigits) * 100n + BigInt(fractionDigits.padEnd(2, "0").slice(0, 2));
    if (cents > BigInt(Number.MAX_SAFE_INTEGER)) return null;
    return Number(cents);
  } catch {
    return null;
  }
}

function parseNumericBody(
  body: string,
): {
  centsAbs: number;
  hadDecimalSeparator: boolean;
  hadGroupingSeparator: boolean;
  digits: string;
  format: NonNullable<MoneyParseResult["format"]>;
} | null {
  if (!body || /[\s\u00a0]/.test(body)) return null;

  let integerDigits: string | null = null;
  let fractionDigits = "00";
  let hadDecimalSeparator = false;
  let hadGroupingSeparator = false;
  let format: NonNullable<MoneyParseResult["format"]>;

  const commaCount = (body.match(/,/g) ?? []).length;
  const dotCount = (body.match(/\./g) ?? []).length;

  if (commaCount > 1) return null;

  if (commaCount === 1) {
    const match = body.match(/^([0-9.]+),([0-9]{2})$/);
    if (!match) return null;
    const integerPartRaw = match[1]!;
    // Parte inteira: dígitos livres ou milhar brasileiro bem formado.
    if (!/^(?:\d+|\d{1,3}(?:\.\d{3})+)$/.test(integerPartRaw)) return null;
    if (dotCount > 0 && !/^\d{1,3}(?:\.\d{3})+$/.test(integerPartRaw)) return null;
    hadDecimalSeparator = true;
    hadGroupingSeparator = dotCount > 0;
    integerDigits = integerPartRaw.replace(/\./g, "");
    fractionDigits = match[2]!;
    format = "decimal-comma";
  } else if (dotCount > 0) {
    if (/^\d{1,3}(?:\.\d{3})+$/.test(body)) {
      // `1.234` / `1.234.567`: milhar brasileiro sem decimais.
      hadGroupingSeparator = true;
      integerDigits = body.replace(/\./g, "");
      fractionDigits = "00";
      format = "grouped-integer";
    } else if (/^\d+\.\d{1,2}$/.test(body)) {
      // `5.38` / `25.5` (OFX/CSV internacional e células numéricas do Excel):
      // ponto decimal de 1 ou 2 casas (25.5 => 25,50).
      const [whole, frac] = body.split(".");
      integerDigits = whole!;
      fractionDigits = frac!.padEnd(2, "0");
      hadDecimalSeparator = true;
      format = "dot-decimal";
    } else {
      return null;
    }
  } else {
    if (!/^\d+$/.test(body)) return null;
    integerDigits = body;
    fractionDigits = "00";
    format = "integer";
  }

  if (!integerDigits) return null;
  const centsAbs = safeBigIntToCents(integerDigits, fractionDigits);
  if (centsAbs === null) return null;
  return {
    centsAbs,
    hadDecimalSeparator,
    hadGroupingSeparator,
    digits: `${integerDigits}${hadDecimalSeparator ? fractionDigits : ""}`,
    format,
  };
}

/**
 * Interpreta um valor monetário e devolve o resultado detalhado. Nunca lança.
 */
export function tryParseMoney(input: unknown): MoneyParseResult {
  if (typeof input === "number") {
    if (!Number.isFinite(input)) return fail(String(input), "INVALID_FORMAT");
    const cents = Math.round(Math.abs(input) * 100);
    if (!Number.isSafeInteger(cents)) return fail(String(input), "OVERFLOW");
    const negative = input < 0;
    return {
      ok: true,
      cents,
      signedCents: negative ? -cents : cents,
      amount: cents / 100,
      signedAmount: (negative ? -cents : cents) / 100,
      negative,
      explicitDirection: null,
      direction: negative ? "debit" : "credit",
      hadDecimalSeparator: true,
      hadGroupingSeparator: false,
      digits: String(cents),
      format: "decimal-comma",
      raw: String(input),
    };
  }

  const raw = String(input ?? "");
  const trimmed = raw.trim();
  if (!trimmed) return fail(raw, "EMPTY");
  if (trimmed.length > MAX_MONEY_INPUT_LENGTH) return fail(raw, "TOO_LONG");

  let rest = trimmed;
  let negative = false;
  let positive = false;
  let explicitDirection: MoneyDirection | null = null;

  const markNegative = () => {
    negative = true;
  };
  const markPositive = () => {
    positive = true;
  };

  // Parênteses externos: (1.234,56) ou (R$ 1.234,56) => débito.
  if (rest.startsWith("(") && rest.endsWith(")")) {
    markNegative();
    rest = rest.slice(1, -1).trim();
  }

  // Sinal antes da moeda: -R$ 1.234,56 / + R$ 1.234,56
  const leadingSign = rest.match(/^([+-])\s*/);
  if (leadingSign) {
    if (leadingSign[1] === "-") markNegative();
    else markPositive();
    rest = rest.slice(leadingSign[0].length).trimStart();
  }

  // Prefixo R$ (também aceita parênteses após a moeda: R$ (1.234,56)).
  if (/^R\$\s*/i.test(rest)) {
    rest = rest.replace(/^R\$\s*/i, "");
    if (rest.startsWith("(") && rest.endsWith(")")) {
      markNegative();
      rest = rest.slice(1, -1).trim();
    }
    const postCurrencySign = rest.match(/^([+-])\s*/);
    if (postCurrencySign) {
      if (postCurrencySign[1] === "-") markNegative();
      else markPositive();
      rest = rest.slice(postCurrencySign[0].length).trimStart();
    }
  }

  rest = rest.trimEnd();

  // Sufixo bancário C/D (opcionalmente precedido de espaço) e/ou "-" final.
  const suffixLetter = rest.match(/\s*([CD])\s*$/i);
  if (suffixLetter) {
    if (suffixLetter[1]!.toUpperCase() === "D") explicitDirection = "debit";
    else explicitDirection = "credit";
    rest = rest.slice(0, suffixLetter.index).trimEnd();
  }
  if (rest.endsWith("-")) {
    markNegative();
    rest = rest.slice(0, -1).trimEnd();
  }
  // Sufixo C/D depois de "-" (raro): 100,00 - D
  const suffixLetterAfterMinus = rest.match(/\s*([CD])\s*$/i);
  if (suffixLetterAfterMinus) {
    if (explicitDirection) return fail(raw, "CONFLICTING_SIGN");
    explicitDirection = suffixLetterAfterMinus[1]!.toUpperCase() === "D" ? "debit" : "credit";
    rest = rest.slice(0, suffixLetterAfterMinus.index).trimEnd();
  }
  if (rest.startsWith("(") && rest.endsWith(")")) {
    markNegative();
    rest = rest.slice(1, -1).trim();
  }

  if (!rest) return fail(raw, "INVALID_FORMAT");
  if (/\s/.test(rest)) return fail(raw, "INTERNAL_WHITESPACE");

  if (negative && positive) return fail(raw, "CONFLICTING_SIGN");
  if (explicitDirection === "credit" && negative) return fail(raw, "CONFLICTING_SIGN");

  const parsed = parseNumericBody(rest);
  if (!parsed) {
    // Distingue número com espaços internos de lixo genérico.
    const hasSpaces = /[\s\u00a0]/.test(trimmed.replace(/^R\$\s*/i, ""));
    return fail(raw, hasSpaces ? "INTERNAL_WHITESPACE" : "INVALID_FORMAT");
  }
  if (parsed.centsAbs > Number.MAX_SAFE_INTEGER) return fail(raw, "OVERFLOW");

  const isDebit = negative || explicitDirection === "debit";
  const signedCents = isDebit ? -parsed.centsAbs : parsed.centsAbs;
  const direction: MoneyDirection =
    explicitDirection ?? (parsed.centsAbs === 0 ? "credit" : isDebit ? "debit" : "credit");

  return {
    ok: true,
    cents: parsed.centsAbs,
    signedCents,
    amount: parsed.centsAbs / 100,
    signedAmount: signedCents / 100,
    negative: isDebit,
    explicitDirection,
    direction,
    hadDecimalSeparator: parsed.hadDecimalSeparator,
    hadGroupingSeparator: parsed.hadGroupingSeparator,
    digits: parsed.digits,
    format: parsed.format,
    raw,
  };
}

/** Converte um valor monetário (reais) para centavos inteiros em BigInt. */
export function moneyToCentsBigInt(value: unknown): bigint {
  if (typeof value === "bigint") return value;
  const numeric = typeof value === "number" ? value : Number(value);
  if (!Number.isFinite(numeric)) return 0n;
  return BigInt(Math.round(numeric * 100));
}

/** Converte centavos inteiros em BigInt para número em reais (2 casas exatas). */
export function centsBigIntToNumber(cents: bigint): number {
  return Number(cents) / 100;
}

/** Interpreta um texto monetário e devolve centavos assinados em BigInt (ou null se inválido). */
export function parseMoneyToCentsBigInt(value: unknown): bigint | null {
  const parsed = tryParseMoney(value);
  return parsed.ok ? BigInt(parsed.signedCents) : null;
}

/** Valor assinado em reais; 0 para vazio/inválido. */
export function parseSignedAmount(raw: unknown): number {
  const parsed = tryParseMoney(raw);
  return parsed.ok ? parsed.signedAmount : 0;
}

/** Valor absoluto em reais; 0 para vazio/inválido. */
export function parseAmount(raw: unknown): number {
  const parsed = tryParseMoney(raw);
  return parsed.ok ? parsed.amount : 0;
}

/** Direção explícita/sinal inferida para um token monetário (ou null). */
export function parseMoneyDirection(raw: unknown): MoneyDirection | null {
  const parsed = tryParseMoney(raw);
  return parsed.ok ? parsed.direction : null;
}
