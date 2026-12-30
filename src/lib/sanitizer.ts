import { normalizeText } from "@/lib/utils";

/**
 * Teto defensivo de entrada para o pipeline client-side de sanitização. Entradas
 * maiores são truncadas antes de qualquer regex (mitiga ReDoS/consumo excessivo).
 */
export const MAX_SANITIZE_INPUT_LENGTH = 500_000;

function boundSanitizeInput(input: string | null | undefined): string {
  const value = typeof input === "string" ? input : "";
  return value.length > MAX_SANITIZE_INPUT_LENGTH
    ? value.slice(0, MAX_SANITIZE_INPUT_LENGTH)
    : value;
}

export type RedactionFinding = {
  type: string;
  count: number;
};

export type RedactionResult = {
  text: string;
  findings: RedactionFinding[];
  hadPII: boolean;
};

export type SanitizeOptions = {
  /** Nome do titular detectado no cabeçalho do documento (redação dinâmica). */
  holderName?: string | null;
  /** Aplica a anonimização de terceiros em Pix/TED. */
  transactionContext?: boolean;
};

type Rule = {
  type: string;
  pattern: RegExp;
  replacement: string;
};

// ---------------------------------------------------------------------------
// Normalização de homoglyphs (fontes bancárias)
// ---------------------------------------------------------------------------

const HOMOGLYPHS: Record<string, string> = {
  // Grego
  "Α": "A", "Β": "B", "Ε": "E", "Ζ": "Z", "Η": "H", "Ι": "I", "Κ": "K", "Μ": "M",
  "Ν": "N", "Ο": "O", "Ρ": "P", "Τ": "T", "Υ": "Y", "Χ": "X",
  "α": "a", "β": "b", "ε": "e", "ι": "i", "κ": "k", "ο": "o", "ρ": "p", "τ": "t",
  "υ": "u", "χ": "x",
  // Cirílico
  "А": "A", "В": "B", "Е": "E", "К": "K", "М": "M", "Н": "H", "О": "O", "Р": "P",
  "С": "C", "Т": "T", "У": "Y", "Х": "X", "І": "I", "Ј": "J", "Ѕ": "S",
  "а": "a", "е": "e", "о": "o", "р": "p", "с": "c", "у": "y", "х": "x", "і": "i",
  "ј": "j", "ѕ": "s",
  // Fullwidth
  "Ｒ": "R", "Ｐ": "P", "Ｉ": "I", "Ｘ": "X", "０": "0", "１": "1", "２": "2", "３": "3",
  "４": "4", "５": "5", "６": "6", "７": "7", "８": "8", "９": "9",
};

/** Converte caracteres especiais de fontes bancárias para ASCII padrão. */
export function normalizeHomoglyphs(input: string): string {
  return (input ?? "").replace(
    /[\u0370-\u03ff\u0400-\u04ff\uff10-\uff19\uff21-\uff3a\uff41-\uff5a]/g,
    (char) => HOMOGLYPHS[char] ?? char,
  );
}

// ---------------------------------------------------------------------------
// Regras de PII
// ---------------------------------------------------------------------------

/**
 * PII Redaction Engine — executado 100% no navegador, antes de qualquer
 * requisição. Nenhum arquivo ou texto bruto sai do dispositivo.
 */
const RULES: Rule[] = [
  {
    type: "Agência/Conta CAIXA ou multibanco",
    // Formatos CAIXA/multibanco após rótulos (executado antes das regras
    // genéricas de cartão/conta para preservar o token completo):
    //   0123/3701.000123456789-0  →  DDDD/DDDD.DDDDDDDDDDDD-D
    //   0123.370.000123456-7      →  DDDD.DDD.DDDDDDDD-D
    pattern:
      /\b(?:(?:ag[eê]ncia\s*\/\s*)?conta(?:\s+(?:corrente|poupan[cç]a|sal[aá]rio))?|c\/c|cc|ag\/conta)\s*:?\s*(?:n[ºo°]?\s*)?(?:\d{4}\s*\/\s*\d{4}\.\d{8,14}-\d|\d{4}\.\d{3}\.\d{6,12}-\d)\b/gi,
    replacement: "[AGENCIA/CONTA REMOVIDA]",
  },
  {
    type: "CNPJ mascarado",
    // Formatos parciais com máscara: **.***.***/0001-**, XX.XXX.XXX/0001-XX etc.
    // Lookaheads limitados (sem quantificadores aninhados) e exigência de ao menos
    // um caractere de máscara evitam confundir números comuns/telefones e ReDoS.
    pattern:
      /(?<![\w])(?=[\dXx*#.\-/\s]{14,20}(?![\w]))(?=[\dXx*#.\-/\s]{0,20}[*#Xx])[\dXx*#]{2}[.\s]?[\dXx*#]{3}[.\s]?[\dXx*#]{3}[/\-\s]?[\dXx*#]{4}[-\s]?[\dXx*#]{2}(?![\w])/g,
    replacement: "[CNPJ REMOVIDO]",
  },
  {
    type: "CPF mascarado",
    // Formatos parciais: ***.123.456***, ***.123.456-**, ###.123.456-##, XXX.123.456-XX.
    pattern:
      /(?<![\w])(?=[\dXx*#.\-\s]{10,20}(?![\w]))(?=[\dXx*#.\-\s]{0,20}[*#Xx])(?:[Xx*#]{3}|\d{3})[.\s](?:[Xx*#]{3}|\d{3})[.\s](?:[Xx*#]{3}|\d{3})(?:[-\s]?(?:[Xx*#]{2,3}|\d{2}))?(?![\w])/g,
    replacement: "[CPF REMOVIDO]",
  },
  {
    type: "Linha digitável / boleto",
    // Linha digitável formatada (47 dígitos em grupos) ou código de barras puro.
    pattern:
      /\b(?:\d{5}[.\s]?\d{5}\s+\d{5}[.\s]?\d{6}\s+\d{5}[.\s]?\d{6}\s+\d\s+\d{14}|\d{44,48})\b/g,
    replacement: "[BOLETO REMOVIDO]",
  },
  {
    type: "Cartão de crédito",
    pattern: /\b(?:\d[ -]?){13,19}\b/g,
    replacement: "[CARTAO REMOVIDO]",
  },
  {
    type: "Cartão mascarado",
    pattern: /\b\d{4}(?:[.\s-]?[Xx*]{4}){2}[.\s-]?\d{4}\b/g,
    replacement: "[CARTAO REMOVIDO]",
  },
  {
    type: "Cartão mascarado",
    pattern: /\*{4,}\s*\d{2,4}\b/g,
    replacement: "[CARTAO REMOVIDO]",
  },
  {
    type: "Raiz de CNPJ de MEI",
    // "MP*35463560 PADARIA" → mantém o nome comercial e remove o identificador.
    pattern: /\b([A-Z0-9]{2,6})\*[0-9]{8,14}\b/g,
    replacement: "$1",
  },
  {
    type: "CNPJ alfanumérico",
    // Novo CNPJ alfanumérico (12 posições [0-9A-Z] + 2 dígitos verificadores).
    pattern: /\b[0-9A-Z]{2}\.[0-9A-Z]{3}\.[0-9A-Z]{3}\/[0-9A-Z]{4}-\d{2}\b/g,
    replacement: "[CNPJ REMOVIDO]",
  },
  {
    type: "CNPJ alfanumérico",
    // Formato sem máscara (12 posições alfanuméricas + 2 dígitos), sem
    // lookaheads/backtracking para manter custo linear em entradas adversariais.
    pattern: /\b[0-9A-Z]{12}\d{2}\b/g,
    replacement: "[CNPJ REMOVIDO]",
  },
  {
    type: "CNPJ",
    pattern: /\b\d{2}\.?\d{3}\.?\d{3}\/?\d{4}-?\d{2}\b/g,
    replacement: "[CNPJ REMOVIDO]",
  },
  {
    type: "CPF",
    pattern: /\b\d{3}\.?\d{3}\.?\d{3}-?\d{2}\b/g,
    replacement: "[CPF REMOVIDO]",
  },
  {
    type: "IBAN",
    pattern: /\b[A-Z]{2}\d{2}[A-Z0-9]{11,30}\b/g,
    replacement: "[IBAN REMOVIDO]",
  },
  {
    type: "Agência",
    pattern: /\b(?:ag[eê]ncia|ag\.?)\s*:?\s*\d{3,6}(?:-?\d)?\b/gi,
    replacement: "[AGENCIA REMOVIDA]",
  },
  {
    type: "Conta corrente",
    pattern: /\b(?:conta(?:\s+corrente)?|c\/c|cc)\s*:?\s*\d{4,12}(?:-?\d)?\b/gi,
    replacement: "[CONTA REMOVIDA]",
  },
  {
    type: "Chave Pix",
    pattern:
      /\b(?:pix|chave)\s*(?:e-?mail|telefone|celular|cpf|cnpj|aleat[oó]ria)?\s*:?\s*[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}\b/gi,
    replacement: "[CHAVE_PIX_REMOVIDA]",
  },
  {
    type: "Chave Pix aleatória",
    pattern: /\b[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\b/gi,
    replacement: "[CHAVE_PIX_REMOVIDA]",
  },
  {
    type: "PIS/NIS/PASEP",
    pattern: /\b(?:pis|nis|pasep)\s*:?\s*\d{3}\.?\d{5}\.?\d{2}-?\d\b/gi,
    replacement: "[PIS REMOVIDO]",
  },
  {
    type: "Matrícula",
    pattern: /\b(?:matr[ií]cula|mat\.?)\s*:?\s*[A-Z0-9][A-Z0-9./-]{3,}\b/gi,
    replacement: "[MATRICULA REMOVIDA]",
  },
  {
    type: "Contrato / protocolo",
    pattern:
      /\b(?:contrato|protocolo|documento|autoriza[cç][aã]o|aut\.|id\.?|identificador|n[ºo°]?\s*do\s*contrato)\s*:?\s*(?:n[ºo°]?\s*)?[A-Z0-9][A-Z0-9./-]{4,}\b/gi,
    replacement: "[IDENTIFICADOR REMOVIDO]",
  },
  {
    type: "E-mail",
    pattern: /\b[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}\b/g,
    replacement: "[EMAIL REMOVIDO]",
  },
  {
    type: "CEP",
    pattern: /\b\d{5}-?\d{3}\b/g,
    replacement: "[CEP REMOVIDO]",
  },
  {
    type: "Telefone",
    // `(?<!\d)` evita varredura quadrática em sequências numéricas longas
    // (sem ele, cada posição interna tenta novamente os prefixos opcionais).
    pattern: /(?<!\d)(?:\+?55\s*)?(?:\(?\d{2}\)?\s*)?9?\d{4}[-\s]?\d{4}\b/g,
    replacement: "[TELEFONE REMOVIDO]",
  },
  {
    type: "Endereço",
    pattern:
      /\b(?:rua|r\.|avenida|av\.?|alameda|travessa|rodovia|estrada|praça|praca)\s+[^,;\n]{3,90}/gi,
    replacement: "[ENDERECO REMOVIDO]",
  },
  {
    type: "Nome do titular",
    pattern:
      /\b(?:titular|portador|nome|cliente|correntista|benefici[aá]rio|funcion[aá]rio|colaborador)\s*:?\s*[A-ZÀ-Ú][A-Za-zÀ-ú]+(?:\s+[A-ZÀ-Ú][A-Za-zÀ-ú]+){1,5}/g,
    replacement: "[NOME REMOVIDO]",
  },
];

// ---------------------------------------------------------------------------
// Redação dinâmica do titular e de terceiros
// ---------------------------------------------------------------------------

const COMPANY_HINTS =
  /\b(?:ltda|s\.?\s?a\.?|me|epp|eireli|mei|com[eé]rcio|mercado|supermercado|atacado|distribuidora|loja|magazine|shopping|restaurante|lanchonete|cafeteria|padaria|a[cç]ougue|livraria|papelaria|drogaria|farm[aá]cia|posto|combust[ií]vel|auto\s?posto|oficina|barbearia|sal[aã]o|academia|cl[ií]nica|consult[oó]rio|escola|col[eé]gio|faculdade|curso|transportadora|locadora|construtora|imobili[aá]ria|corretora|ind[uú]stria|hotel|pousada|viagens|turismo|americanas|shopee|ifood|uber|99|empresa|servi[cç]os|banco|financeira|seguros|telecom|energia|saneamento)\b/i;

const HEADER_BLOCKLIST =
  /extrato|fatura|holerite|demonstrativo|recibo|comprovante|contrato|boleto|nota fiscal|conta corrente|cart[aã]o|ag[eê]ncia|banco|per[ií]odo|vencimento|fechamento|emiss[aã]o|saldo|limite|total|pagamento|resumo|movimenta[cç][aã]o|cliente|titular|cnpj|cpf/i;

const PERSON_WORDS = /^[\p{L}][\p{L}'’. -]{3,70}$/u;

function looksLikePersonName(value: string) {
  const trimmed = value.trim().replace(/\s{2,}/g, " ");
  if (!PERSON_WORDS.test(trimmed)) return false;
  if (/\d/.test(trimmed)) return false;
  const words = trimmed.split(/\s+/);
  if (words.length < 2 || words.length > 6) return false;
  return words.every(
    (word) =>
      /^(?:de|da|do|dos|das|e)$/i.test(word) ||
      /^[\p{Lu}][\p{L}'’.-]*$/u.test(word),
  );
}

/**
 * Detecta o nome completo do titular no topo do documento, com ou sem rótulo.
 * Executado apenas localmente; o nome nunca é enviado.
 */
export function detectHolderName(text: string): string | null {
  const lines = boundSanitizeInput(text)
    .split(/\r?\n/)
    .map((line) => line.replace(/\s+/g, " ").trim())
    .filter(Boolean)
    .slice(0, 20);

  for (const line of lines) {
    const labeled = line.match(
      /(?:titular|cliente|correntista|portador|nome(?:\s+do\s+titular)?)\s*:?\s*([\p{L}'’. -]{5,70})/iu,
    );
    if (!labeled) continue;
    const candidate = labeled[1].trim();
    if (looksLikePersonName(candidate) && !COMPANY_HINTS.test(candidate)) return candidate;
  }

  for (const line of lines) {
    if (HEADER_BLOCKLIST.test(line)) continue;
    if (COMPANY_HINTS.test(line)) continue;
    if (!looksLikePersonName(line)) continue;
    return line;
  }

  return null;
}

const HOLDER_PREPOSITIONS = new Set(["de", "da", "do", "dos", "das", "e"]);

function normalizeHolderToken(token: string) {
  return token
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]/g, "");
}

/**
 * Redação dinâmica do titular (nome completo e variantes truncadas).
 * Casa prefixos de 2+ tokens significativos consecutivos em ordem, ignorando
 * acentos, caixa e preposições (de/da/do/dos/das/e). Ex.: titular
 * "FULANO DE TAL SILVA" também redige "Fulano De Tal" e "FULANO TAL".
 * Execução linear por tokens (sem regex de backtracking) e fora de marcadores.
 */
export function redactHolderName(
  input: string,
  holderName: string | null | undefined,
): { text: string; count: number } {
  if (!holderName || holderName.trim().length < 3) return { text: input, count: 0 };
  const holderTokens = holderName
    .trim()
    .split(/\s+/)
    .map(normalizeHolderToken)
    .filter((token) => token.length > 0 && !HOLDER_PREPOSITIONS.has(token));
  if (!holderTokens.length) return { text: input, count: 0 };
  const required = Math.min(2, holderTokens.length);

  let count = 0;
  const tokenPattern = /[\p{L}\p{N}][\p{L}\p{N}'’.-]*/gu;

  const redactSegment = (segment: string) => {
    const tokens: Array<{ start: number; end: number; norm: string }> = [];
    for (const match of segment.matchAll(tokenPattern)) {
      const raw = match[0];
      const start = match.index ?? 0;
      tokens.push({ start, end: start + raw.length, norm: normalizeHolderToken(raw) });
    }
    if (tokens.length === 0) return segment;

    const spans: Array<{ start: number; end: number }> = [];
    let index = 0;
    while (index < tokens.length) {
      if (tokens[index].norm !== holderTokens[0]) {
        index += 1;
        continue;
      }
      let holderIndex = 0;
      let matched = 0;
      let lastEnd = tokens[index].end;
      let cursor = index;
      while (cursor < tokens.length && holderIndex < holderTokens.length) {
        const norm = tokens[cursor].norm;
        if (HOLDER_PREPOSITIONS.has(norm)) {
          cursor += 1;
          continue;
        }
        if (norm === holderTokens[holderIndex]) {
          matched += 1;
          holderIndex += 1;
          lastEnd = tokens[cursor].end;
          cursor += 1;
          continue;
        }
        break;
      }
      if (matched >= required) {
        spans.push({ start: tokens[index].start, end: lastEnd });
        count += 1;
        while (index < tokens.length && tokens[index].start < lastEnd) index += 1;
        continue;
      }
      index += 1;
    }

    if (spans.length === 0) return segment;
    let output = "";
    let cursor = 0;
    for (const span of spans) {
      output += segment.slice(cursor, span.start) + "[TITULAR REMOVIDO]";
      cursor = span.end;
    }
    return output + segment.slice(cursor);
  };

  const text = mapOutsideMarkers(input, redactSegment);
  return { text, count };
}

/** Executa uma transformação somente fora dos marcadores `[...]`. */
function mapOutsideMarkers(text: string, transform: (segment: string) => string) {
  return text
    .split(/(\[[^\]]+\])/g)
    .map((segment) =>
      segment.startsWith("[") && segment.endsWith("]") ? segment : transform(segment),
    )
    .join("");
}

const PERSON_TITLE_CASE =
  /\b[\p{Lu}][\p{Ll}]+(?:\s+(?:[\p{Lu}][\p{Ll}]+|de|da|do|dos|das|e)){1,4}\b/gu;
const PERSON_UPPER_CASE =
  /\b[\p{Lu}]{2,}(?:\s+(?:DE|DA|DO|DOS|DAS|E)\s+[\p{Lu}]{2,}|\s+[\p{Lu}]{2,}){1,4}\b/gu;

/**
 * Em Pix/TED, mascara nomes de pessoas físicas e preserva empresas/comércios
 * (LTDA, S.A., ME, EPP e redes conhecidas), que são úteis para categorização
 * e reembolso corporativo.
 */
export function redactTransferCounterparty(input: string): { text: string; count: number } {
  const match = input.match(
    /^((?:PIX|TED|DOC|TRANSFER[EÊ]NCIA)(?:\s+(?:ENVIADO|ENVIADA|RECEBIDO|RECEBIDA|AGENDADO|AGENDADA))?)(?:\s+(?:DE|DO|DA|PARA|A|AO))?\s+(.+)$/i,
  );
  if (!match) return { text: input, count: 0 };

  const prefix = match[1];
  const rest = match[2];
  if (COMPANY_HINTS.test(rest)) return { text: input, count: 0 };

  let count = 0;
  const masked = mapOutsideMarkers(rest, (segment) =>
    segment
      .replace(PERSON_TITLE_CASE, () => {
        count += 1;
        return "[PESSOA REMOVIDA]";
      })
      .replace(PERSON_UPPER_CASE, () => {
        count += 1;
        return "[PESSOA REMOVIDA]";
      }),
  );

  if (count === 0) return { text: input, count: 0 };
  return { text: `${prefix} ${masked}`.replace(/\s{2,}/g, " ").trim(), count };
}

// ---------------------------------------------------------------------------
// API principal
// ---------------------------------------------------------------------------

function replaceWithCount(
  text: string,
  pattern: RegExp,
  replacement: string,
): { text: string; count: number } {
  let count = 0;
  // Substituição em passada única (evita varrer o texto duas vezes por regra).
  // Regras com referência de grupo (`$1`) recebem o grupo capturado.
  const replaced = text.replace(pattern, (...args: unknown[]) => {
    count += 1;
    if (replacement === "$1") {
      const group = args[1];
      return typeof group === "string" ? group : "";
    }
    return replacement;
  });
  return count > 0 ? { text: replaced, count } : { text, count: 0 };
}

export function redactPII(input: string, options?: SanitizeOptions): RedactionResult {
  return applyRedaction(input, options, 120);
}

/**
 * Sanitização de texto longo (documento inteiro) antes de qualquer chamada
 * externa — por exemplo, o smart-parse com LLM. Não trunca em 120 caracteres.
 */
export function redactDocumentText(input: string, options?: SanitizeOptions): RedactionResult {
  return applyRedaction(input, options, null);
}

function applyRedaction(
  input: string,
  options: SanitizeOptions | undefined,
  maxLength: number | null,
): RedactionResult {
  let text = normalizeHomoglyphs(boundSanitizeInput(input));
  const findings: RedactionFinding[] = [];

  if (options?.holderName) {
    const holder = redactHolderName(text, options.holderName);
    if (holder.count > 0) {
      findings.push({ type: "Titular do documento", count: holder.count });
      text = holder.text;
    }
  }

  for (const rule of RULES) {
    const result = replaceWithCount(text, rule.pattern, rule.replacement);
    if (result.count > 0) {
      findings.push({ type: rule.type, count: result.count });
      text = result.text;
    }
  }

  if (options?.transactionContext) {
    const counterparty = redactTransferCounterparty(text);
    if (counterparty.count > 0) {
      findings.push({ type: "Terceiro em transferência", count: counterparty.count });
      text = counterparty.text;
    }
  }

  // Remove sequências numéricas longas remanescentes (protocolos internos).
  const longNumbers = replaceWithCount(
    text,
    /\b\d{8,}\b/g,
    "[IDENTIFICADOR REMOVIDO]",
  );
  if (longNumbers.count > 0) {
    findings.push({ type: "Identificador numérico", count: longNumbers.count });
    text = longNumbers.text;
  }

  text = text
    .replace(/\s{2,}/g, " ")
    .replace(/^[\s\-–—|,;]+|[\s\-–—|,;]+$/g, "")
    .trim();

  if (maxLength !== null) text = text.slice(0, maxLength);

  return { text, findings, hadPII: findings.length > 0 };
}

const NON_NAME_WORDS =
  /\b(?:PAGAMENTO|PAGO|FATURA|BOLETO|PIX|TED|DOC|TRANSFER[EÊ]NCIA|COMPRA|D[EÉ]BITO|CR[EÉ]DITO|SAQUE|DEP[OÓ]SITO|ENVIADO|ENVIADA|RECEBIDO|RECEBIDA|TRANSA[CÇ][AÃ]O|SEGURO|IMPOSTO|TARIFA|JUROS|IOF|CONTA|AG[EÊ]NCIA|BANCO|CART[AÃ]O|LIMITE|SALDO|VALOR|TOTAL|PARCELA|EMPR[EÉ]STIMO|FINANCIAMENTO|RENDIMENTO|APLICA[CÇ][AÃ]O|RESGATE|ESTORNO|DEVOLU[CÇ][AÃ]O|PAGADOR|BENEFICI[AÁ]RIO)\b/i;

export function redactParticipantFields(text: string) {
  // Nomes completos em caixa alta com partícula (ex.: "FULANO DE TAL").
  // Descrições comerciais/bancárias longas são preservadas para categorização
  // e reconciliação (ex.: "PAGAMENTO DE FATURA ...").
  return mapOutsideMarkers(text, (segment) => {
    const transfer = redactTransferCounterparty(segment);
    if (transfer.count > 0) {
      return transfer.text.replaceAll("[PESSOA REMOVIDA]", "[NOME REMOVIDO]");
    }
    return segment.replace(
      /\b[A-ZÀ-Ú]{2,}(?:\s+(?:DE|DA|DO|DOS|DAS)\s+[A-ZÀ-Ú]{2,})+(?:\s+[A-ZÀ-Ú]{2,}){0,2}\b/g,
      (match) => (NON_NAME_WORDS.test(match) ? match : "[NOME REMOVIDO]"),
    );
  });
}

export function isProbablySafe(text: string) {
  const normalized = normalizeText(normalizeHomoglyphs(text));
  return !/(\d{11}|\d{14}|@|cpf|cnpj|agencia|conta corrente|cartao|boleto|pis|matricula|contrato|iban)/.test(
    normalized,
  );
}

export function sanitizeDescription(input: string, options?: SanitizeOptions): RedactionResult {
  const pass1 = redactPII(input, options);
  const pass2 = redactParticipantFields(pass1.text);
  return { ...pass1, text: pass2.replace(/\s{2,}/g, " ").trim().slice(0, 120) };
}

const PAYSLIP_NAME_AFTER_LABEL =
  /\b(pens[aã]o\s+aliment[ií]cia|benefici[aá]ri[oa]|dependente|funcion[aá]ri[oa]|colaborador(?:a)?|titular|pensionista)\s+(?:(?:de|do|da)\s+)?[\p{L}][\p{L}'’.-]*(?:\s+(?:(?:de|da|do|dos|das)\s+)?[\p{L}][\p{L}'’.-]*){0,4}/giu;

/**
 * Sanitiza descrições de rubricas de holerite antes de exibir, enviar ou
 * persistir: aplica as regras gerais de PII e remove nomes próprios que
 * aparecem após rótulos típicos de folha (pensão alimentícia, beneficiário etc.).
 */
export function sanitizePayslipDescription(input: string): RedactionResult {
  const base = sanitizeDescription(input, { transactionContext: false });
  let text = base.text;
  const findings = [...base.findings];
  let hadPII = base.hadPII;
  let redacted = 0;
  text = text.replace(PAYSLIP_NAME_AFTER_LABEL, (_match, label: string) => {
    redacted += 1;
    return `${label} [NOME REMOVIDO]`;
  });
  if (redacted > 0) {
    findings.push({ type: "Nome em rubrica", count: redacted });
    hadPII = true;
  }
  text = text.replace(/\s{2,}/g, " ").trim().slice(0, 80);
  return { ...base, text, findings, hadPII };
}

export function mergeFindings(results: RedactionResult[]): RedactionFinding[] {
  const map = new Map<string, number>();
  for (const result of results) {
    for (const finding of result.findings) {
      map.set(finding.type, (map.get(finding.type) ?? 0) + finding.count);
    }
  }
  return Array.from(map.entries()).map(([type, count]) => ({ type, count }));
}
