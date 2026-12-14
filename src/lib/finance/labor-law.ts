/**
 * Dicionário de fundamentação legal trabalhista e tributária brasileira.
 *
 * Módulo puro e seguro para o navegador (sem dependências de Node). É usado
 * na pré-visualização do holerite (client-side) e no painel do Dashboard.
 */

export type LaborLawKey =
  | "INSS"
  | "IRRF"
  | "ADVANCE"
  | "CONSIGNADO"
  | "HEALTH"
  | "FOOD"
  | "INSALUBRITY"
  | "VACATION"
  | "PLR"
  | "BASE_SALARY"
  | "FGTS"
  | "OTHER";

export type LaborLawInfo = {
  key: LaborLawKey;
  title: string;
  legalBasis: string;
  /** Texto de fundamentação exibido em tooltip/coluna (conforme a legislação). */
  explanation: string;
};

export const LABOR_LAW: Record<Exclude<LaborLawKey, "OTHER">, LaborLawInfo> = {
  INSS: {
    key: "INSS",
    title: "INSS — Contribuição Previdenciária",
    legalBasis: "Art. 195, II da CF/88 e Lei nº 8.212/1991",
    explanation:
      "Contribuição Previdenciária Oficial obrigatória do empregado (Art. 195, II da CF/88 e Lei nº 8.212/1991), alíquota progressiva sobre o salário de contribuição.",
  },
  IRRF: {
    key: "IRRF",
    title: "IRRF — Imposto de Renda Retido na Fonte",
    legalBasis: "Lei nº 7.713/1988 e Decreto nº 9.580/2018",
    explanation:
      "Imposto de Renda Retido na Fonte (Lei nº 7.713/1988 e Decreto nº 9.580/2018), retenção tributária obrigatória conforme tabela progressiva da Receita Federal.",
  },
  ADVANCE: {
    key: "ADVANCE",
    title: "Adiantamento Quinzenal",
    legalBasis: "Art. 462 da CLT e Acordo/Convenção Coletiva",
    explanation:
      "Compensação de adiantamento salarial já pago na quinzena (Art. 462 da CLT e Acordo/Convenção Coletiva); ajuste contábil de fluxo, não perda salarial.",
  },
  CONSIGNADO: {
    key: "CONSIGNADO",
    title: "Desconto eConsignado",
    legalBasis: "Lei nº 10.820/2003",
    explanation:
      "Empréstimo Consignado em Folha / Crédito do Trabalhador (Lei nº 10.820/2003), desconto autorizado limitado à margem consignável legal de até 35%.",
  },
  HEALTH: {
    key: "HEALTH",
    title: "Assistência Médica e Coparticipação",
    legalBasis: "Art. 462 da CLT, Súmula 342 do TST e normas da ANS",
    explanation:
      "Plano de saúde de dependentes e coparticipação (Art. 462 da CLT, Súmula 342 do TST e normas da ANS), mediante autorização prévia.",
  },
  FOOD: {
    key: "FOOD",
    title: "Vale Alimentação / Vale Refeitório",
    legalBasis: "Lei nº 6.321/1976, Decreto nº 10.854/2021 e Art. 458, § 2º, III da CLT",
    explanation:
      "Participação subsidiada no Programa de Alimentação do Trabalhador — PAT (Lei nº 6.321/1976, Decreto nº 10.854/2021 e Art. 458, § 2º, III da CLT), sem natureza salarial.",
  },
  INSALUBRITY: {
    key: "INSALUBRITY",
    title: "Adicional de Insalubridade",
    legalBasis: "Arts. 189 e 192 da CLT e NR-15",
    explanation:
      "Adicional legal de grau médio — 20% por exposição a agentes insalubres (Arts. 189 e 192 da CLT e NR-15).",
  },
  VACATION: {
    key: "VACATION",
    title: "Férias, 1/3 Constitucional e Abono Pecuniário",
    legalBasis: "Arts. 129, 142 e 143 da CLT e Art. 7º, XVII da CF/88",
    explanation:
      "Remuneração de férias (Arts. 129 e 142 da CLT), terço constitucional (Art. 7º, XVII da CF/88) e abono pecuniário de 1/3 (Art. 143 da CLT).",
  },
  PLR: {
    key: "PLR",
    title: "Participação nos Lucros ou Resultados (PLR)",
    legalBasis: "Art. 7º, XI da CF/88 e Lei nº 10.101/2000",
    explanation:
      "PLR conforme acordo coletivo/comissão paritária (Art. 7º, XI da CF/88 e Lei nº 10.101/2000), isenta de encargos trabalhistas e tributada exclusivamente na fonte.",
  },
  BASE_SALARY: {
    key: "BASE_SALARY",
    title: "Salário Base",
    legalBasis: "Art. 457 da CLT",
    explanation:
      "Salário base contratual — contraprestação mensal pelo trabalho (Art. 457 da CLT); base de cálculo de INSS, FGTS e IRRF.",
  },
  FGTS: {
    key: "FGTS",
    title: "FGTS — Fundo de Garantia do Tempo de Serviço",
    legalBasis: "Lei nº 8.036/1990 e Lei Complementar nº 110/2001",
    explanation:
      "Depósito informativo de 8% sobre a remuneração, pago pelo empregador e não descontado do empregado (Lei nº 8.036/1990); não é receita nem desconto do holerite.",
  },
};

const LAW_BY_CODE: Record<string, Exclude<LaborLawKey, "OTHER">> = {
  // Vencimentos
  "0010": "BASE_SALARY",
  "1806": "INSALUBRITY",
  "0040": "PLR",
  "2760": "VACATION",
  "0590": "VACATION",
  "2730": "VACATION",
  "4780": "VACATION",
  // Descontos
  "5560": "INSS",
  "5580": "INSS",
  "5500": "IRRF",
  "7520": "IRRF",
  "2821": "ADVANCE",
  "0240": "CONSIGNADO",
  "3323": "HEALTH",
  "3540": "HEALTH",
  "5610": "FOOD",
  "5616": "FOOD",
  // Bases / informativos
  "1330": "FGTS",
  "1331": "FGTS",
  "1300": "FGTS",
  "1301": "FGTS",
};

function normalize(value: string) {
  return value
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase();
}

function lawKeyByDescription(description: string): Exclude<LaborLawKey, "OTHER"> | null {
  const text = normalize(description);
  if (!text) return null;
  if (/\binss\b|previdencia/.test(text)) return "INSS";
  if (/\birrf\b|ir retido|imposto de renda|ir ferias|ir fonte/.test(text)) return "IRRF";
  if (/adiant/.test(text)) return "ADVANCE";
  if (/consignado|emprestimo/.test(text)) return "CONSIGNADO";
  if (/assist medica|assistencia medica|co-?particip|plano de saude|bradesco/.test(text)) return "HEALTH";
  if (/vale refeicao|vale alimentacao|refeitorio|\bpat\b/.test(text)) return "FOOD";
  if (/insalubridade/.test(text)) return "INSALUBRITY";
  if (/ferias|abono|terco|1\/3/.test(text)) return "VACATION";
  if (/lucros|resultados|\bplr\b|participacao/.test(text)) return "PLR";
  if (/fgts/.test(text)) return "FGTS";
  if (/salario base|salario contratual/.test(text)) return "BASE_SALARY";
  return null;
}

/**
 * Retorna a fundamentação legal de uma rubrica pelo código (preferencial) ou
 * pela descrição. Rubricas desconhecidas retornam `null` (sem inventar lei).
 */
export function laborLawByCode(code?: string | null): LaborLawInfo | null {
  const clean = String(code ?? "").trim();
  if (!/^\d{4}$/.test(clean)) return null;
  const key = LAW_BY_CODE[clean];
  return key ? LABOR_LAW[key] : null;
}

export function getLaborLawForRubric(input: {
  code?: string | null;
  description?: string | null;
}): LaborLawInfo | null {
  const byCode = laborLawByCode(input.code);
  if (byCode) return byCode;
  const key = lawKeyByDescription(input.description ?? "");
  return key ? LABOR_LAW[key] : null;
}

/** Categoria padrão sugerida para descontos de folha (slug existente). */
export function payslipDeductionCategorySlug(input: {
  code?: string | null;
  description?: string | null;
}): string {
  const law = getLaborLawForRubric(input);
  switch (law?.key) {
    case "INSS":
    case "IRRF":
    case "CONSIGNADO":
      return "seguros-taxas-assinaturas";
    case "HEALTH":
      return "saude-farmacia";
    case "FOOD":
      return "alimentacao";
    default:
      return "compras-outros";
  }
}

/** Rótulo curto para a base legal (coluna/tooltip). */
export function laborLawShortBasis(code?: string | null, description?: string | null): string {
  return getLaborLawForRubric({ code, description })?.legalBasis ?? "Sem enquadramento legal específico";
}
