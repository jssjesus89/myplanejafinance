import { DEFAULT_CATEGORIES, RMSP_CITIES } from "@/lib/constants";
import { normalizeText } from "@/lib/utils";

export { DEFAULT_CATEGORIES };

export type MerchantRule = {
  merchantKey: string;
  categorySlug: string;
  isReimbursable: boolean;
  hits: number;
};

export type CategorizationInput = {
  description: string;
  merchant?: string | null;
  amount: number;
  merchantRules?: MerchantRule[];
};

export type CategorizationResult = {
  categorySlug: string;
  categoryName: string;
  isReimbursable: boolean;
  confidence: number;
  matchedBy: "rule" | "keyword" | "reimbursement" | "fallback";
  reasons: string[];
};

/** Cidades fora da RMSP que disparam reembolso corporativo. */
const OUTSIDE_RMSP_HINTS = [
  "campinas", "santos", "sao jose dos campos", "ribeirao preto", "sorocaba",
  "rio de janeiro", "belo horizonte", "curitiba", "porto alegre", "florianopolis",
  "brasilia", "salvador", "recife", "fortaleza", "goiania", "manaus", "vitoria",
  "natal", "joao pessoa", "maceio", "aracaju", "cuiaba", "campo grande",
  "londrina", "maringa", "joinville", "blumenau", "caxias do sul", "uberlandia",
  "juiz de fora", "niteroi", "guarapari", "vitoria es", "foz do iguacu",
];

export function normalizeMerchantKey(value: string) {
  return normalizeText(value)
    .replace(/\d{2,}/g, " ")
    .replace(/[^a-z\s]/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .split(" ")
    .slice(0, 4)
    .join(" ");
}

function scoreCategoryDetail(text: string, keywords: string[]) {
  let score = 0;
  let longest = 0;
  for (const keyword of keywords) {
    if (text.includes(keyword)) {
      score += keyword.length >= 6 ? 3 : 1;
      if (keyword.length > longest) longest = keyword.length;
    }
  }
  return { score, longest };
}

function scoreCategory(text: string, keywords: string[]) {
  return scoreCategoryDetail(text, keywords).score;
}

/** Palavras que indicam varejo/e-commerce/loja (fallback de Compras e Outros). */
const RETAIL_FALLBACK_HINTS = [
  "compra",
  "compras",
  "pedido",
  "pedidos",
  "ecommerce",
  "e-commerce",
  "loja virtual",
  "marketplace",
  "varejo",
  "online",
  "carrinho",
];

/** Palavras de seguros/assinaturas que não são tarifa avulsa genérica. */
const SEGUROS_SPECIFIC_HINTS = [
  "seguro",
  "seguros",
  "prestamista",
  "anuidade",
  "iof",
  "netflix",
  "spotify",
  "disney",
  "amazon prime",
  "youtube premium",
  "icloud",
  "google one",
  "assinatura",
  "mensalidade",
  "streaming",
  "doacao",
  "doacoes",
  "ong",
];

const GENERIC_FEE_PATTERN = /\btarifas?\b/;

function hasRetailHint(text: string) {
  return RETAIL_FALLBACK_HINTS.some((hint) => text.includes(hint));
}

/**
 * Tarifa avulsa/bancária genérica não deve ser capturada pela palavra-chave
 * "tarifa" da categoria Seguros, Taxas e Assinaturas: ela cai no fallback Outros.
 */
function isGenericFeeWithoutCategory(text: string) {
  if (!GENERIC_FEE_PATTERN.test(text)) return false;
  return !SEGUROS_SPECIFIC_HINTS.some((hint) => text.includes(hint));
}

function scoreCategoryFor(text: string, category: (typeof DEFAULT_CATEGORIES)[number]) {
  if (category.slug === "seguros-taxas-assinaturas" && isGenericFeeWithoutCategory(text)) {
    return scoreCategoryDetail(
      text,
      category.keywords.filter((keyword) => keyword !== "tarifa" && keyword !== "taxa"),
    );
  }
  // "Saque em caixa eletrônico" é movimentação genérica/avulsa (Outros), não
  // compra de eletrônico.
  if (category.slug === "compras-outros" && /\bsaque\b/.test(text)) {
    return scoreCategoryDetail(
      text,
      category.keywords.filter((keyword) => keyword !== "eletronico"),
    );
  }
  return scoreCategoryDetail(text, category.keywords);
}

export function detectOutsideRmsp(text: string) {
  const normalized = normalizeText(text);
  for (const city of OUTSIDE_RMSP_HINTS) {
    if (normalized.includes(city)) return city;
  }
  return null;
}

/** Cidade do estabelecimento, quando o layout/descrição permitir inferir. */
export function detectCity(text: string): string | null {
  const normalized = normalizeText(text);
  const candidates = [
    ...Array.from(RMSP_CITIES),
    ...OUTSIDE_RMSP_HINTS,
    "olinda",
    "recife",
    "jau",
    "vargem grande",
    "santa barbara",
    "itapevi",
    "embu",
    "sao josé do rio preto",
  ];
  let best: string | null = null;
  for (const city of candidates) {
    if (!normalized.includes(city)) continue;
    if (!best || city.length > best.length) best = city;
  }
  return best;
}

export function isInsideRmsp(text: string) {
  const normalized = normalizeText(text);
  for (const city of Array.from(RMSP_CITIES)) {
    if (normalized.includes(city)) return true;
  }
  return false;
}

/** Categorias elegíveis a reembolso corporativo quando fora da RMSP. */
const REIMBURSABLE_SLUGS = new Set([
  "deslocamento-uber",
  "refeicao",
  "alimentacao",
  "viagens-hospedagem",
  "combustivel",
]);

/** Serviços típicos de viagem a trabalho. */
const SERVICE_HINTS = [
  "restaurante",
  "hotel",
  "pousada",
  "posto",
  "pedagio",
  "pedágio",
  "estacionamento",
  "passagem",
  "aereo",
  "aéreo",
  "voo",
  "coworking",
  "lavanderia",
];

export function categorize(input: CategorizationInput): CategorizationResult {
  const text = normalizeText(`${input.description} ${input.merchant ?? ""}`);
  const merchantKey = normalizeMerchantKey(input.merchant || input.description);

  // 1) Aprendizado por estabelecimento (MerchantRule) tem prioridade.
  const learned = input.merchantRules?.find((rule) => rule.merchantKey === merchantKey);
  if (learned) {
    const category = DEFAULT_CATEGORIES.find((c) => c.slug === learned.categorySlug);
    if (category) {
      return {
        categorySlug: category.slug,
        categoryName: category.name,
        isReimbursable: learned.isReimbursable,
        confidence: 0.98,
        matchedBy: "rule",
        reasons: [`Regra aprendida para "${merchantKey}" (${learned.hits} uso(s)).`],
      };
    }
  }

  // 2) Classificação por dicionário de palavras-chave.
  let best = { slug: "compras-outros", name: "Compras e Outros", score: 0, longest: 0 };
  for (const category of DEFAULT_CATEGORIES) {
    if (category.kind === "INCOME" || category.slug === "outros") continue;
    const detail = scoreCategoryFor(text, category);
    // Empate de pontuação é resolvido pela palavra-chave mais específica
    // (mais longa): "mercado livre" vence "mercado"; "amazon prime" vence "amazon".
    if (
      detail.score > best.score ||
      (detail.score === best.score && detail.score > 0 && detail.longest > best.longest)
    ) {
      best = { slug: category.slug, name: category.name, score: detail.score, longest: detail.longest };
    }
  }

  const reasons: string[] = [];
  if (best.score > 0) {
    reasons.push(`Palavras-chave compatíveis com "${best.name}".`);
  } else {
    // Fallback: varejo/e-commerce/compra → Compras e Outros; genéricos/avulsos
    // (saques, tarifas avulsas, transferências sem palavra-chave) → Outros.
    const retail = hasRetailHint(text);
    const fallback =
      DEFAULT_CATEGORIES.find((category) => category.slug === (retail ? "compras-outros" : "outros")) ??
      DEFAULT_CATEGORIES.find((category) => category.slug === "outros");
    best = { slug: fallback?.slug ?? "outros", name: fallback?.name ?? "Outros", score: 0, longest: 0 };
    reasons.push(
      retail
        ? "Sem palavra-chave específica; descrição de varejo/e-commerce classificada como Compras e Outros."
        : "Nenhuma palavra-chave conhecida; lançamento genérico/avulso classificado como Outros.",
    );
  }

  // 3) Regra de reembolso corporativo: Uber sempre; refeições, hospedagem,
  // combustível/pedágio e serviços realizados fora da RMSP.
  const isUber = best.slug === "deslocamento-uber";
  const outsideCity = detectOutsideRmsp(text);
  const isEligibleCategory = REIMBURSABLE_SLUGS.has(best.slug);
  const isService = SERVICE_HINTS.some((hint) => text.includes(hint));
  const isReimbursable = isUber || Boolean(outsideCity && (isEligibleCategory || isService));

  if (isUber) reasons.push("Deslocamento Uber é elegível a reembolso corporativo.");
  if (outsideCity && isEligibleCategory) {
    reasons.push(`Gasto de viagem/refeição em "${outsideCity}" (fora da RMSP) é reembolsável.`);
  } else if (outsideCity && isService) {
    reasons.push(`Serviço de viagem em "${outsideCity}" (fora da RMSP) é reembolsável.`);
  } else if (outsideCity) {
    reasons.push(`Gasto em "${outsideCity}" (fora da RMSP) sugere viagem a trabalho.`);
  }

  return {
    categorySlug: best.slug,
    categoryName: best.name,
    isReimbursable,
    confidence: best.score > 0 ? Math.min(0.95, 0.55 + best.score * 0.1) : 0.35,
    matchedBy: isReimbursable ? "reimbursement" : best.score > 0 ? "keyword" : "fallback",
    reasons,
  };
}

export const categorizeDescription = categorize;

export function categorySlugToName(slug: string) {
  return DEFAULT_CATEGORIES.find((c) => c.slug === slug)?.name ?? "Outros";
}
