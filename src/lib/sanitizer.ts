import { normalizeText } from "@/lib/utils";

export type RedactionFinding = {
  type: string;
  count: number;
};

export type RedactionResult = {
  text: string;
  findings: RedactionFinding[];
  hadPII: boolean;
};

type Rule = {
  type: string;
  pattern: RegExp;
  replacement: string;
};

/**
 * PII Redaction Engine — executado 100% no navegador, antes de qualquer
 * requisição. Nenhum arquivo ou texto bruto sai do dispositivo.
 */
const RULES: Rule[] = [
  {
    type: "Cartão de crédito",
    pattern: /\b(?:\d[ -]?){13,19}\b/g,
    replacement: "[CARTAO REMOVIDO]",
  },
  {
    type: "Linha digitável / código de barras",
    pattern: /\b\d{44,48}\b/g,
    replacement: "[CODIGO_BARRAS_REMOVIDO]",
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
    pattern: /(?:\+?55\s*)?(?:\(?\d{2}\)?\s*)?9?\d{4}[-\s]?\d{4}\b/g,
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

function countMatches(text: string, pattern: RegExp) {
  const matches = text.match(pattern);
  return matches ? matches.length : 0;
}

export function redactPII(input: string): RedactionResult {
  let text = input ?? "";
  const findings: RedactionFinding[] = [];

  for (const rule of RULES) {
    const count = countMatches(text, rule.pattern);
    if (count > 0) {
      findings.push({ type: rule.type, count });
      text = text.replace(rule.pattern, rule.replacement);
    }
  }

  // Remove sequências numéricas longas remanescentes (protocolos internos).
  const longNumbers = text.match(/\b\d{8,}\b/g)?.length ?? 0;
  if (longNumbers > 0) {
    findings.push({ type: "Identificador numérico", count: longNumbers });
    text = text.replace(/\b\d{8,}\b/g, "[IDENTIFICADOR REMOVIDO]");
  }

  text = text
    .replace(/\s{2,}/g, " ")
    .replace(/^[\s\-–—|,;]+|[\s\-–—|,;]+$/g, "")
    .slice(0, 120)
    .trim();

  return { text, findings, hadPII: findings.length > 0 };
}

export function redactParticipantFields(text: string) {
  // Nomes completos em caixa alta com partícula (ex.: "FULANO DE TAL") ou
  // sequências muito longas (5+ palavras), preservando descrições comerciais.
  return text
    .replace(
      /\b[A-ZÀ-Ú]{2,}(?:\s+(?:DE|DA|DO|DOS|DAS)\s+[A-ZÀ-Ú]{2,})+(?:\s+[A-ZÀ-Ú]{2,}){0,2}\b/g,
      "[NOME REMOVIDO]",
    )
    .replace(/\b(?:[A-ZÀ-Ú]{2,}\s+){4,}[A-ZÀ-Ú]{2,}\b/g, "[NOME REMOVIDO]");
}

export function isProbablySafe(text: string) {
  const normalized = normalizeText(text);
  return !/(\d{11}|\d{14}|@|cpf|cnpj|agencia|conta corrente|cartao|pis|matricula|contrato|iban)/.test(
    normalized,
  );
}

export function sanitizeDescription(input: string): RedactionResult {
  const pass1 = redactPII(input);
  const pass2 = redactParticipantFields(pass1.text);
  return { ...pass1, text: pass2.replace(/\s{2,}/g, " ").trim().slice(0, 120) };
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
