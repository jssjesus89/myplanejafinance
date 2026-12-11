import { DEFAULT_CATEGORIES, RMSP_CITIES } from "@/lib/constants";
import { normalizeText } from "@/lib/utils";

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

function scoreCategory(text: string, keywords: string[]) {
  let score = 0;
  for (const keyword of keywords) {
    if (text.includes(keyword)) {
      score += keyword.length >= 6 ? 3 : 1;
    }
  }
  return score;
}

export function detectOutsideRmsp(text: string) {
  const normalized = normalizeText(text);
  for (const city of OUTSIDE_RMSP_HINTS) {
    if (normalized.includes(city)) return city;
  }
  return null;
}

export function isInsideRmsp(text: string) {
  const normalized = normalizeText(text);
  for (const city of Array.from(RMSP_CITIES)) {
    if (normalized.includes(city)) return true;
  }
  return false;
}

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
  let best = { slug: "compras-outros", name: "Compras e Outros", score: 0 };
  for (const category of DEFAULT_CATEGORIES) {
    if (category.kind === "INCOME") continue;
    const score = scoreCategory(text, category.keywords);
    if (score > best.score) {
      best = { slug: category.slug, name: category.name, score };
    }
  }

  const reasons: string[] = [];
  if (best.score > 0) {
    reasons.push(`Palavras-chave compatíveis com "${best.name}".`);
  } else {
    reasons.push("Nenhuma palavra-chave conhecida; classificado como Compras e Outros.");
  }

  // 3) Regra de reembolso corporativo: Uber sempre; cidade fora da RMSP.
  const isUber = best.slug === "deslocamento-uber";
  const outsideCity = detectOutsideRmsp(text);
  const isReimbursable = isUber || Boolean(outsideCity);

  if (isUber) reasons.push("Deslocamento Uber é elegível a reembolso corporativo.");
  if (outsideCity) reasons.push(`Gasto em "${outsideCity}" (fora da RMSP) sugere viagem a trabalho.`);

  return {
    categorySlug: best.slug,
    categoryName: best.name,
    isReimbursable,
    confidence: best.score > 0 ? Math.min(0.95, 0.55 + best.score * 0.1) : 0.35,
    matchedBy: isReimbursable ? "reimbursement" : best.score > 0 ? "keyword" : "fallback",
    reasons,
  };
}

export function categorySlugToName(slug: string) {
  return DEFAULT_CATEGORIES.find((c) => c.slug === slug)?.name ?? "Compras e Outros";
}
