import { DEFAULT_CATEGORIES, RMSP_CITIES } from "@/lib/constants";
import { normalizeText } from "@/lib/utils";
import type { ScopeReason, TransactionScope, TransactionType } from "@/lib/types";

export { DEFAULT_CATEGORIES };
export type { ScopeReason, TransactionScope };

export type MerchantRule = {
  merchantKey: string;
  categorySlug: string;
  isReimbursable: boolean;
  hits: number;
};

export type CategorizerCategory = {
  name: string;
  slug: string;
  color?: string;
  kind?: string | null;
  keywords?: string[];
  isDefault?: boolean;
};

export type CategorizationInput = {
  description: string;
  merchant?: string | null;
  amount: number;
  merchantRules?: MerchantRule[];
  /** Categorias do usuário (com palavras-chave personalizadas). */
  categories?: CategorizerCategory[];
  /**
   * Fluxo do lançamento: `INCOME` considera apenas categorias de receita;
   * `EXPENSE`, `REFUND` ou ausente consideram apenas categorias de saída.
   */
  type?: "INCOME" | "EXPENSE" | "REFUND" | "TRANSFER";
};

export type CategorizationResult = {
  categorySlug: string;
  categoryName: string;
  isReimbursable: boolean;
  scope: TransactionScope;
  scopeReason: ScopeReason;
  confidence: number;
  matchedBy: "rule" | "keyword" | "reimbursement" | "fallback";
  reasons: string[];
};

export type ScopeInferenceInput = {
  type?: TransactionType | string | null;
  description?: string | null;
  merchant?: string | null;
  city?: string | null;
  categorySlug?: string | null;
  paymentMethod?: string | null;
  merchantRules?: MerchantRule[];
};

export type ScopeInference = {
  scope: TransactionScope;
  isReimbursable: boolean;
  reason: ScopeReason;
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
    if (keyword && text.includes(keyword)) {
      score += keyword.length >= 6 ? 3 : 1;
      if (keyword.length > longest) longest = keyword.length;
    }
  }
  return { score, longest };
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

type PoolCategory = {
  name: string;
  slug: string;
  kind: "INCOME" | "EXPENSE" | "BOTH";
  keywords: string[];
  isDefault: boolean;
};

const DEFAULT_POOL: PoolCategory[] = DEFAULT_CATEGORIES.map((seed) => ({
  name: seed.name,
  slug: seed.slug,
  kind: (seed.kind ?? "EXPENSE") as PoolCategory["kind"],
  keywords: [...seed.keywords],
  isDefault: true,
}));

function resolvePool(categories?: CategorizerCategory[]): PoolCategory[] {
  const pool: PoolCategory[] =
    !categories || categories.length === 0
      ? DEFAULT_POOL.map((category) => ({ ...category, keywords: [...category.keywords] }))
      : categories.map((category) => {
          const seed = DEFAULT_CATEGORIES.find((item) => item.slug === category.slug);
          const kind = (category.kind ?? seed?.kind ?? "EXPENSE") as PoolCategory["kind"];
          let keywords = Array.isArray(category.keywords) ? [...category.keywords] : [];
          // Compatibilidade com categorias padrão antigas (keywords vazias):
          // usa o dicionário embutido quando a categoria é padrão.
          if (keywords.length === 0 && seed && category.isDefault !== false) {
            keywords = [...seed.keywords];
          }
          return {
            name: category.name,
            slug: category.slug,
            kind,
            keywords,
            isDefault: category.isDefault ?? false,
          };
        });

  // Garante os fallbacks e categorias padrão essenciais mesmo quando um
  // subconjunto de categorias é informado (ex.: testes ou cache parcial).
  for (const fallback of DEFAULT_POOL) {
    if (!pool.some((category) => category.slug === fallback.slug)) {
      pool.push({ ...fallback, keywords: [...fallback.keywords] });
    }
  }
  return pool;
}

function scoreCategoryFor(text: string, category: PoolCategory) {
  const keywords = category.keywords;
  if (category.slug === "seguros-taxas-assinaturas" && isGenericFeeWithoutCategory(text)) {
    return scoreCategoryDetail(
      text,
      keywords.filter((keyword) => keyword !== "tarifa" && keyword !== "taxa"),
    );
  }
  // "Saque em caixa eletrônico" é movimentação genérica/avulsa (Outros), não
  // compra de eletrônico.
  if (category.slug === "compras-outros" && /\bsaque\b/.test(text)) {
    return scoreCategoryDetail(
      text,
      keywords.filter((keyword) => keyword !== "eletronico"),
    );
  }
  return scoreCategoryDetail(text, keywords);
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

const RIDESHARE_PATTERN = /(^|\s)(uber|99|99app|taxi|cabify|indriver)(\s|$)/;
const CORPORATE_CREDIT_PATTERN =
  /\b(reembolso|reembols|ressarcimento|corporativ|corporate|empresa|empresarial)\b/;
const SALARY_INCOME_PATTERN = /\b(salario|proventos?|folha|adiantamento|decimo|ferias)\b/;

/**
 * Regra única de inferência de escopo Pessoal x Profissional.
 *
 * Precedência determinística:
 * 1. `MerchantRule` do usuário (respeita tanto `reimbursable: true` quanto o
 *    override explícito `reimbursable: false`, impedindo que um estabelecimento
 *    marcado como Pessoal volte a virar Profissional pela heurística);
 * 2. Regras de mobilidade/viagem: Uber/99/táxi -> PROFESSIONAL
 *    (`rideshare_policy`); hospedagem, combustível, pedágio, refeição e
 *    serviços de viagem fora da RMSP -> PROFESSIONAL (`travel_outside_rmsp`);
 * 3. Para INCOME: categoria `reembolsos` ou crédito empresarial compatível
 *    (não PAYROLL) -> sugestão PROFESSIONAL (`category_default`), sempre com
 *    `isReimbursable: false` (receita não é despesa pendente de reembolso);
 * 4. Fallback: PERSONAL.
 *
 * TRANSFER é neutro/N/A: sempre PERSONAL, `isReimbursable: false`.
 * Para REFUND o escopo pode ser PROFESSIONAL (estorno de compra corporativa),
 * mas `isReimbursable` permanece false (não entra em pendências).
 */
export function inferScopeWithReason(input: ScopeInferenceInput): ScopeInference {
  const type = (input.type ?? "EXPENSE") as TransactionType;
  if (type === "TRANSFER") {
    return { scope: "PERSONAL", isReimbursable: false, reason: "category_default" };
  }

  const merchantKey = normalizeMerchantKey(input.merchant || input.description || "");
  if (merchantKey && input.merchantRules?.length) {
    const learned = input.merchantRules.find((rule) => rule.merchantKey === merchantKey);
    if (learned) {
      const scope: TransactionScope = learned.isReimbursable ? "PROFESSIONAL" : "PERSONAL";
      return {
        scope,
        isReimbursable: type === "EXPENSE" && scope === "PROFESSIONAL",
        reason: "merchant_rule",
      };
    }
  }

  const text = normalizeText(
    `${input.description ?? ""} ${input.merchant ?? ""} ${input.city ?? ""}`,
  );
  const slug = input.categorySlug ?? null;
  const paymentMethod = normalizeText(input.paymentMethod ?? "");

  if (type === "INCOME") {
    const isPayroll = paymentMethod === "payroll" || paymentMethod === "folha";
    const isSalaryLike =
      slug === "salario" || (slug !== "reembolsos" && SALARY_INCOME_PATTERN.test(text));
    const isCorporateCredit =
      slug === "reembolsos" || (!isSalaryLike && CORPORATE_CREDIT_PATTERN.test(text));
    if (!isPayroll && isCorporateCredit) {
      return { scope: "PROFESSIONAL", isReimbursable: false, reason: "category_default" };
    }
    return { scope: "PERSONAL", isReimbursable: false, reason: "category_default" };
  }

  const isRideshare = slug === "deslocamento-uber" || RIDESHARE_PATTERN.test(text);
  if (isRideshare) {
    return {
      scope: "PROFESSIONAL",
      isReimbursable: type === "EXPENSE",
      reason: "rideshare_policy",
    };
  }

  const outsideCity = detectOutsideRmsp(text);
  const isEligibleCategory = Boolean(slug && REIMBURSABLE_SLUGS.has(slug));
  const isService = SERVICE_HINTS.some((hint) => text.includes(normalizeText(hint)));
  if (outsideCity && (isEligibleCategory || isService)) {
    return {
      scope: "PROFESSIONAL",
      isReimbursable: type === "EXPENSE",
      reason: "travel_outside_rmsp",
    };
  }

  return { scope: "PERSONAL", isReimbursable: false, reason: "category_default" };
}

type Candidate = {
  category: PoolCategory;
  score: number;
  longest: number;
  custom: boolean;
};

export function categorize(input: CategorizationInput): CategorizationResult {
  const text = normalizeText(`${input.description} ${input.merchant ?? ""}`);
  const merchantKey = normalizeMerchantKey(input.merchant || input.description);
  const incomeFlow = input.type === "INCOME";
  const pool = resolvePool(input.categories);
  const allowed = pool.filter((category) =>
    incomeFlow ? category.kind === "INCOME" : category.kind !== "INCOME",
  );

  // 1) Aprendizado por estabelecimento (MerchantRule) tem prioridade,
  // respeitando o isolamento contábil entre Receitas e Despesas.
  const learned = input.merchantRules?.find((rule) => rule.merchantKey === merchantKey);
  if (learned) {
    const category = allowed.find((item) => item.slug === learned.categorySlug);
    if (category) {
      const scopeInference = inferScopeWithReason({
        type: input.type ?? "EXPENSE",
        description: input.description,
        merchant: input.merchant,
        categorySlug: category.slug,
        merchantRules: [learned],
      });
      const isReimbursable = incomeFlow ? false : learned.isReimbursable;
      return {
        categorySlug: category.slug,
        categoryName: category.name,
        isReimbursable,
        scope: scopeInference.scope,
        scopeReason: scopeInference.reason,
        confidence: 0.98,
        matchedBy: "rule",
        reasons: [`Regra aprendida para "${merchantKey}" (${learned.hits} uso(s)).`],
      };
    }
  }

  // 2) Palavras-chave personalizadas das categorias do usuário têm prioridade
  // logo após o MerchantRule.
  let best: Candidate | null = null;
  for (const category of allowed) {
    if (category.isDefault || category.keywords.length === 0) continue;
    const detail = scoreCategoryDetail(text, category.keywords);
    if (detail.score <= 0) continue;
    if (
      !best ||
      detail.score > best.score ||
      (detail.score === best.score && detail.longest > best.longest)
    ) {
      best = { category, score: detail.score, longest: detail.longest, custom: true };
    }
  }

  // 3) Dicionário de palavras-chave das categorias (padrão ou customizadas).
  if (!best) {
    for (const category of allowed) {
      if (category.keywords.length === 0) continue;
      const detail = scoreCategoryFor(text, category);
      if (detail.score <= 0) continue;
      if (
        !best ||
        detail.score > best.score ||
        (detail.score === best.score && detail.longest > best.longest)
      ) {
        best = { category, score: detail.score, longest: detail.longest, custom: false };
      }
    }
  }

  const reasons: string[] = [];
  let matchSource: "keyword" | "fallback" = "keyword";
  let confidence: number;
  let category: PoolCategory;

  if (best) {
    category = best.category;
    confidence = best.custom
      ? Math.min(0.96, 0.7 + best.score * 0.05)
      : Math.min(0.95, 0.55 + best.score * 0.1);
    reasons.push(
      best.custom
        ? `Palavras-chave personalizadas compatíveis com "${category.name}".`
        : `Palavras-chave compatíveis com "${category.name}".`,
    );
  } else {
    matchSource = "fallback";
    // Fallback seguro por tipo: Receitas → Outras Receitas; Despesas →
    // Compras e Outros (varejo/compra) ou Outros (genéricos/avulsos).
    const fallbackSlug = incomeFlow
      ? "outras-receitas"
      : hasRetailHint(text)
        ? "compras-outros"
        : "outros";
    category =
      allowed.find((item) => item.slug === fallbackSlug) ??
      DEFAULT_POOL.find((item) => item.slug === fallbackSlug) ??
      DEFAULT_POOL.find((item) => item.slug === "outras-receitas")!;
    confidence = 0.35;
    reasons.push(
      incomeFlow
        ? "Nenhuma palavra-chave de receita reconhecida; classificada como Outras Receitas."
        : hasRetailHint(text)
          ? "Sem palavra-chave específica; descrição de varejo/e-commerce classificada como Compras e Outros."
          : "Nenhuma palavra-chave conhecida; lançamento genérico/avulso classificado como Outros.",
    );
  }

  // 4) Escopo unificado (Pessoal x Profissional) via `inferScopeWithReason`:
  // MerchantRule compatível com o fluxo > Uber/mobilidade > viagem fora da
  // RMSP > padrão de categoria > fallback Pessoal.
  const compatibleRules = input.merchantRules?.filter((rule) => {
    const ruleCategory = pool.find((item) => item.slug === rule.categorySlug);
    if (!ruleCategory) return false;
    return incomeFlow ? ruleCategory.kind === "INCOME" : ruleCategory.kind !== "INCOME";
  });
  const scopeInference = inferScopeWithReason({
    type: input.type ?? "EXPENSE",
    description: input.description,
    merchant: input.merchant,
    categorySlug: category.slug,
    merchantRules: compatibleRules,
  });
  const isReimbursable = incomeFlow ? false : scopeInference.isReimbursable;

  const isUber = !incomeFlow && category.slug === "deslocamento-uber";
  const outsideCity = incomeFlow ? null : detectOutsideRmsp(text);
  const isEligibleCategory = !incomeFlow && REIMBURSABLE_SLUGS.has(category.slug);
  const isService = !incomeFlow && SERVICE_HINTS.some((hint) => text.includes(hint));

  if (isUber || scopeInference.reason === "rideshare_policy") {
    reasons.push("Deslocamento Uber é elegível a reembolso corporativo.");
  }
  if (outsideCity && isEligibleCategory) {
    reasons.push(`Gasto de viagem/refeição em "${outsideCity}" (fora da RMSP) é reembolsável.`);
  } else if (outsideCity && isService) {
    reasons.push(`Serviço de viagem em "${outsideCity}" (fora da RMSP) é reembolsável.`);
  } else if (outsideCity) {
    reasons.push(`Gasto em "${outsideCity}" (fora da RMSP) sugere viagem a trabalho.`);
  }

  return {
    categorySlug: category.slug,
    categoryName: category.name,
    isReimbursable,
    scope: scopeInference.scope,
    scopeReason: scopeInference.reason,
    confidence,
    matchedBy: matchSource === "keyword" && isReimbursable ? "reimbursement" : matchSource,
    reasons,
  };
}

export const categorizeDescription = categorize;

export function categorySlugToName(slug: string) {
  return DEFAULT_CATEGORIES.find((c) => c.slug === slug)?.name ?? "Outros";
}
