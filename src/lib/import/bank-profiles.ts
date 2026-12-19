/**
 * Camada 2 — catálogo declarativo de perfis de bancos brasileiros.
 *
 * Cada perfil descreve metadados de reconhecimento (nome, COMPE/ISPB,
 * palavras-chave), aliases de colunas, estilos de sinal/direção, tokens de
 * saldo/ruído e ordem cronológica. O motor genérico interpreta qualquer perfil
 * sem código específico; novos bancos/layouts entram apenas com configuração
 * tipada + fixture sintética nos testes.
 */
import type { StatementChronologicalOrder } from "@/lib/import/generic-bank-statement";

export type StatementColumnAliases = {
  date: string[];
  description: string[];
  amount: string[];
  debit: string[];
  credit: string[];
  direction: string[];
  balance: string[];
};

export type BankProfile = {
  id: string;
  name: string;
  /** Código COMPE (3 dígitos) quando aplicável. */
  compe: string;
  /** Código ISPB (8 dígitos) quando conhecido no catálogo. */
  ispb?: string;
  /** Palavras-chave normalizadas (sem acento, minúsculas) para detecção local. */
  keywords: string[];
  /** Aliases de cabeçalho específicos do banco (mesclados aos padrões). */
  columnAliases: Partial<StatementColumnAliases>;
  directionStyles: Array<"sign" | "suffix-cd" | "separate-columns" | "direction-column">;
  balanceTokens: string[];
  noiseTokens: string[];
  footerLabels: string[];
  chronologicalOrder: StatementChronologicalOrder;
};

export const BASE_COLUMN_ALIASES: StatementColumnAliases = {
  date: [
    "data",
    "dt",
    "data mov",
    "data movimento",
    "data lanc",
    "data lancamento",
    "movimentacao",
    "competencia",
    "date",
  ],
  description: [
    "historico",
    "descricao",
    "lancamento",
    "estabelecimento",
    "complemento",
    "detalhe",
    "memo",
    "titulo",
    "historico/complemento",
    "historico complemento",
    "descricao do lancamento",
    "description",
  ],
  amount: ["valor", "valor (r$)", "valor r$", "amount", "montante", "value"],
  debit: ["debito", "saida", "saidas", "valor debito", "debit", "debitos"],
  credit: ["credito", "entrada", "entradas", "valor credito", "credit", "creditos"],
  direction: ["tipo", "natureza", "d/c", "dc", "debito/credito", "direcao", "type"],
  balance: ["saldo", "saldo (r$)", "saldo r$", "saldo apos", "balance"],
};

export const BASE_NOISE_TOKENS = [
  "saldo anterior",
  "saldo atual",
  "saldo do dia",
  "saldo dia",
  "saldo final",
  "saldo parcial",
  "sdo cta",
  "subtotal",
  "a transportar",
  "transportado",
  "resumo",
  "total",
  "sac",
  "ouvidoria",
  "alo caixa",
  "central de atendimento",
  "pagina",
];

type ProfileInput = Omit<BankProfile, "columnAliases" | "directionStyles" | "balanceTokens" | "noiseTokens" | "footerLabels" | "chronologicalOrder"> &
  Partial<
    Pick<
      BankProfile,
      | "columnAliases"
      | "directionStyles"
      | "balanceTokens"
      | "noiseTokens"
      | "footerLabels"
      | "chronologicalOrder"
    >
  >;

function profile(input: ProfileInput): BankProfile {
  return {
    columnAliases: input.columnAliases ?? {},
    directionStyles: input.directionStyles ?? ["sign", "suffix-cd", "separate-columns", "direction-column"],
    balanceTokens: input.balanceTokens ?? BASE_COLUMN_ALIASES.balance,
    noiseTokens: input.noiseTokens ?? BASE_NOISE_TOKENS,
    footerLabels: input.footerLabels ?? [],
    chronologicalOrder: input.chronologicalOrder ?? "auto",
    ...input,
  };
}

/**
 * Catálogo dos principais bancos e instituições de pagamento do Brasil.
 * Códigos COMPE conforme Banco Central (3 dígitos).
 */
export const BANK_PROFILES: BankProfile[] = [
  profile({
    id: "banco-do-brasil",
    name: "Banco do Brasil",
    compe: "001",
    keywords: ["banco do brasil", "bb s.a", "bb seguridade", "extrato bb", "app bb"],
    columnAliases: {
      date: ["data", "dt. mov", "dt mov", "data do movimento"],
      description: ["lancamento", "historico", "descricao"],
      amount: ["valor", "valor r$", "valor (r$)"],
      balance: ["saldo", "saldo (r$)"],
    },
  }),
  profile({
    id: "santander",
    name: "Santander",
    compe: "033",
    keywords: ["santander", "banco santander", "santander brasil", "santander way"],
    columnAliases: {
      date: ["data", "dt", "data de lancamento"],
      description: ["descricao", "historico", "lancamento"],
      amount: ["valor", "valor (r$)"],
    },
  }),
  profile({
    id: "banrisul",
    name: "Banrisul",
    compe: "041",
    keywords: ["banrisul", "banco do estado do rio grande do sul"],
    columnAliases: {
      description: ["historico", "descricao", "lancamento"],
    },
  }),
  profile({
    id: "inter",
    name: "Banco Inter",
    compe: "077",
    keywords: ["banco inter", "inter medium", "inter s.a", "inter pagamentos", "extrato inter"],
    columnAliases: {
      date: ["data", "data da transacao", "data lancamento"],
      description: ["descricao", "estabelecimento", "historico", "lancamento"],
      amount: ["valor", "valor (r$)"],
    },
  }),
  profile({
    id: "caixa",
    name: "Caixa Econômica Federal",
    compe: "104",
    keywords: ["caixa economica federal", "caixa economica", "alo caixa", "sac caixa"],
    columnAliases: {
      date: ["data mov", "data movimento", "data"],
      description: ["historico/complemento", "historico complemento", "historico"],
      amount: ["valor", "valor (r$)"],
      balance: ["saldo", "saldo (r$)"],
    },
    balanceTokens: ["saldo", "saldo anterior", "saldo dia", "saldo (r$)"],
    footerLabels: ["alo caixa", "sac caixa", "ouvidoria", "pessoas com deficiencia"],
  }),
  profile({
    id: "btg-pactual",
    name: "BTG Pactual",
    compe: "208",
    keywords: ["btg pactual", "banco btg", "btg banking"],
    columnAliases: {
      description: ["descricao", "historico", "lancamento", "memo"],
    },
  }),
  profile({
    id: "bradesco-next",
    name: "Bradesco / Next",
    compe: "237",
    keywords: ["bradesco", "banco bradesco", "next pagamentos", "next s.a", "extrato next"],
    columnAliases: {
      date: ["data", "dt", "data lancamento"],
      description: ["lancamento", "descricao", "historico", "estabelecimento"],
      amount: ["valor", "valor (r$)", "valor r$"],
      debit: ["debito", "saida", "valor debito"],
      credit: ["credito", "entrada", "valor credito"],
    },
  }),
  profile({
    id: "nubank",
    name: "Nubank",
    compe: "260",
    keywords: ["nubank", "nu bank", "nu pagamentos", "nu financeira", "roxinho"],
    columnAliases: {
      date: ["data", "date"],
      description: ["descricao", "historico", "estabelecimento", "description"],
      amount: ["valor", "value", "amount"],
    },
  }),
  profile({
    id: "pagbank",
    name: "PagBank",
    compe: "290",
    keywords: ["pagbank", "pagseguro", "pag seguros"],
    columnAliases: {
      description: ["descricao", "historico", "lancamento", "estabelecimento"],
    },
  }),
  profile({
    id: "mercado-pago",
    name: "Mercado Pago",
    compe: "323",
    keywords: ["mercado pago", "mercadopago", "mercado livre"],
    columnAliases: {
      date: ["data", "data criacao", "date"],
      description: ["descricao", "detalhe", "description", "memo"],
      amount: ["valor", "amount", "valor liquido"],
    },
  }),
  profile({
    id: "c6-bank",
    name: "C6 Bank",
    compe: "336",
    keywords: ["c6 bank", "c6bank", "banco c6", "cartao c6"],
    columnAliases: {
      description: ["descricao", "historico", "lancamento", "estabelecimento"],
      amount: ["valor", "valor (r$)"],
    },
  }),
  profile({
    id: "itau",
    name: "Itaú / Iti",
    compe: "341",
    keywords: ["itau", "itau unibanco", "itau uniclass", "banco itau", "iti", "iti pagamentos"],
    columnAliases: {
      date: ["data", "dt", "data lancamento", "data balancete"],
      description: ["lancamento", "descricao", "historico"],
      amount: ["valor", "valor (r$)"],
      balance: ["saldo", "saldo (r$)"],
    },
  }),
  profile({
    id: "picpay",
    name: "PicPay",
    compe: "380",
    keywords: ["picpay", "pic pay", "picpay servicos"],
    columnAliases: {
      description: ["descricao", "historico", "estabelecimento", "detalhe"],
    },
  }),
  profile({
    id: "cora",
    name: "Cora",
    compe: "403",
    keywords: ["cora", "cora sociedades de credito", "banco cora", "conta cora"],
    columnAliases: {
      date: ["data", "data de competencia", "competencia"],
      description: ["descricao", "historico", "lancamento", "detalhe"],
    },
  }),
  profile({
    id: "safra",
    name: "Safra",
    compe: "422",
    keywords: ["banco safra", "safra", "safra financeira"],
    columnAliases: {
      description: ["historico", "descricao", "lancamento"],
    },
  }),
  profile({
    id: "sicredi",
    name: "Sicredi",
    compe: "748",
    keywords: ["sicredi", "banco sicredi", "sisprime", "cooperativa sicredi"],
    columnAliases: {
      date: ["data", "dt", "data mov"],
      description: ["descricao", "historico", "lancamento"],
      amount: ["valor", "valor (r$)"],
    },
  }),
  profile({
    id: "sicoob",
    name: "Sicoob",
    compe: "756",
    keywords: ["sicoob", "bancoob", "cooperativa sicoob"],
    columnAliases: {
      date: ["data", "data mov", "dt"],
      description: ["descricao", "historico", "lancamento"],
      amount: ["valor", "valor (r$)"],
    },
  }),
];

export function normalizeProfileText(value: string) {
  return value
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase();
}

function keywordOccurs(text: string, keyword: string) {
  if (!keyword) return false;
  let index = text.indexOf(keyword);
  while (index !== -1) {
    const before = index > 0 ? text[index - 1] : "";
    const after = text[index + keyword.length] ?? "";
    if (!/[a-z0-9]/.test(before) && !/[a-z0-9]/.test(after)) return true;
    index = text.indexOf(keyword, index + 1);
  }
  return false;
}

export function mergedColumnAliases(profile?: BankProfile | null): StatementColumnAliases {
  if (!profile) return BASE_COLUMN_ALIASES;
  const merged: StatementColumnAliases = { ...BASE_COLUMN_ALIASES };
  for (const key of Object.keys(BASE_COLUMN_ALIASES) as Array<keyof StatementColumnAliases>) {
    const extra = profile.columnAliases?.[key] ?? [];
    merged[key] = Array.from(new Set([...extra, ...BASE_COLUMN_ALIASES[key]]));
  }
  return merged;
}

export function getBankProfileById(id: string | null | undefined): BankProfile | null {
  if (!id) return null;
  return BANK_PROFILES.find((item) => item.id === id) ?? null;
}

export function getBankProfileByCompe(compe: string | null | undefined): BankProfile | null {
  if (!compe) return null;
  const digits = compe.replace(/\D/g, "").padStart(3, "0");
  return BANK_PROFILES.find((item) => item.compe === digits) ?? null;
}

export function getBankProfileByIspb(ispb: string | null | undefined): BankProfile | null {
  if (!ispb) return null;
  const digits = ispb.replace(/\D/g, "");
  return BANK_PROFILES.find((item) => item.ispb === digits) ?? null;
}

export type DetectedBankCode = {
  compe?: string;
  ispb?: string;
  profile: BankProfile | null;
};

/**
 * Reconhecimento genérico por código COMPE (3 dígitos) ou ISPB (8 dígitos)
 * presentes em cabeçalho textual ou em tags OFX (`<BANKID>`).
 */
export function detectBankCodeFromText(rawText: string): DetectedBankCode {
  const text = normalizeProfileText(rawText ?? "");
  const ofxBankId = text.match(/<bankid>\s*(\d{3,8})\b/);
  if (ofxBankId) {
    const digits = ofxBankId[1];
    if (digits.length === 8) {
      const profile = getBankProfileByIspb(digits);
      return { ispb: digits, profile };
    }
    const compe = digits.padStart(3, "0").slice(-3);
    return { compe, profile: getBankProfileByCompe(compe) };
  }

  const ispbMatch = text.match(/\bispb\s*[:-]?\s*(\d{8})\b/);
  if (ispbMatch) {
    const ispb = ispbMatch[1];
    return { ispb, profile: getBankProfileByIspb(ispb) };
  }

  const compeMatch =
    text.match(
      /\b(?:c[oó]d(?:igo)?\.?\s*(?:do\s*)?banco|comp[eê]|compe)\s*[:-]?\s*0?(\d{3})\b/,
    ) ??
    text.match(/\bbanco\s+(?:n[ºo°]?\.?\s*)?0?(\d{3})\b/);
  if (compeMatch) {
    const compe = compeMatch[1].padStart(3, "0");
    return { compe, profile: getBankProfileByCompe(compe) };
  }
  return { profile: null };
}

export type BankProfileDetection = {
  profile: BankProfile;
  confidence: number;
  matchedKeywords: string[];
  bankCode: string | null;
  detectedBy: "keyword" | "compe" | "ispb" | "keyword+code";
};

export function detectBankProfile(rawText: string): BankProfileDetection | null {
  const text = normalizeProfileText(rawText ?? "");
  if (!text.trim()) return null;
  const code = detectBankCodeFromText(text);
  let best: BankProfileDetection | null = null;

  for (const profile of BANK_PROFILES) {
    const matched = profile.keywords.filter((keyword) => keywordOccurs(text, keyword));
    const compeMatch = Boolean(code.compe && code.compe === profile.compe);
    const ispbMatch = Boolean(code.ispb && profile.ispb && code.ispb === profile.ispb);
    if (!matched.length && !compeMatch && !ispbMatch) continue;
    const base = matched.length ? 0.5 + Math.min(0.25, (matched.length - 1) * 0.12) : 0.35;
    const codeBonus = compeMatch ? 0.25 : ispbMatch ? 0.25 : 0;
    const confidence = Number(Math.min(0.99, base + codeBonus).toFixed(2));
    const detectedBy: BankProfileDetection["detectedBy"] =
      matched.length && (compeMatch || ispbMatch)
        ? "keyword+code"
        : matched.length
          ? "keyword"
          : ispbMatch
            ? "ispb"
            : "compe";
    const candidate: BankProfileDetection = {
      profile,
      confidence,
      matchedKeywords: matched,
      bankCode: profile.compe,
      detectedBy,
    };
    if (
      !best ||
      candidate.confidence > best.confidence ||
      (candidate.confidence === best.confidence && candidate.matchedKeywords.length > best.matchedKeywords.length)
    ) {
      best = candidate;
    }
  }

  if (!best && code.profile) {
    return {
      profile: code.profile,
      confidence: 0.6,
      matchedKeywords: [],
      bankCode: code.profile.compe,
      detectedBy: code.ispb ? "ispb" : "compe",
    };
  }

  return best;
}
