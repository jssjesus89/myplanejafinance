import { annualFromMonthly, classifyDebts } from "@/lib/finance/debt-classifier";
import type { DocumentMetadata } from "@/lib/import/types";
import type {
  Account,
  AdvisoryLeak,
  AdvisoryPhase,
  AdvisoryReport,
  AdvisoryStep,
  Category,
  DashboardMetrics,
  Debt,
  ImportDocumentType,
  Indicators,
  RecurringExpense,
  Transaction,
} from "@/lib/types";

export type AdvisoryImportSummary = {
  documentType: ImportDocumentType;
  metadata: DocumentMetadata;
};

export type AdvisoryInput = {
  metrics: DashboardMetrics;
  debts: Debt[];
  accounts: Account[];
  recurring: RecurringExpense[];
  transactions: Transaction[];
  categories: Category[];
  indicators: Indicators;
  refundPocket: number;
  importSummary?: AdvisoryImportSummary | null;
  now?: Date;
};

function round(value: number) {
  return Number((Number.isFinite(value) ? value : 0).toFixed(2));
}

function categorySlugOf(transaction: Transaction, categories: Category[]) {
  return (
    transaction.category?.slug ??
    categories.find((category) => category.id === transaction.categoryId)?.slug ??
    ""
  );
}

function financingDebtFromImport(
  importSummary: AdvisoryImportSummary | null | undefined,
  existing: Debt[],
): Debt | null {
  const financing = importSummary?.metadata.financing;
  if (!financing || !financing.installment) return null;

  const kind: Debt["kind"] =
    importSummary!.documentType === "FINANCING_REAL_ESTATE" ? "REAL_ESTATE" : "VEHICLE";
  const alreadyExists = existing.some(
    (debt) =>
      debt.kind === kind &&
      debt.isActive &&
      Math.abs((debt.installmentAmount ?? 0) - (financing.installment ?? 0)) < 1,
  );
  if (alreadyExists) return null;

  const present = financing.payoffBalance ?? null;
  const future = financing.onTimeBalance ?? null;
  const balance = present ?? future ?? (financing.installment ?? 0);

  return {
    id: `import:${kind.toLowerCase()}`,
    name:
      kind === "REAL_ESTATE"
        ? "Financiamento imobiliário importado"
        : "Financiamento veicular importado",
    kind,
    outstandingBalance: balance,
    payoffBalance: present,
    onTimeBalance: future,
    installmentAmount: financing.installment,
    monthlyRate: financing.cetMonthly ?? financing.monthlyRate ?? 0,
    totalInstallments: financing.totalInstallments,
    paidInstallments: financing.paidInstallments ?? 0,
    creditLimit: null,
    isActive: true,
    amortizationSystem: financing.system,
    cetMonthly: financing.cetMonthly ?? financing.monthlyRate,
    cetAnnual: financing.cetAnnual ?? financing.annualRate,
  };
}

function buildLeaks(input: {
  metrics: DashboardMetrics;
  transactions: Transaction[];
  categories: Category[];
  recurring: RecurringExpense[];
  classification: ReturnType<typeof classifyDebts>;
  importSummary: AdvisoryImportSummary | null;
  monthlyIncome: number;
  overdraftUsed: number;
}) {
  const { classification, importSummary, monthlyIncome, metrics } = input;
  const bank = importSummary?.metadata.bank;
  const leaks: AdvisoryLeak[] = [];

  const interestAndIof =
    classification.totals.toxicMonthlyInterest + (bank?.overdraftInterest ?? 0) + (bank?.iof ?? 0);
  if (interestAndIof > 0) {
    leaks.push({
      id: "juros-iof",
      title: "Juros, rotativo e IOF consumindo caixa",
      description: `Você perde cerca de ${round(interestAndIof).toLocaleString("pt-BR", {
        style: "currency",
        currency: "BRL",
      })} por mês apenas em encargos, sem reduzir o principal.`,
      amount: round(interestAndIof),
      severity: "high",
      recommendation:
        "Zere primeiro cheque especial e rotativo de cartão. Cada mês de atraso capitaliza os juros e aumenta o saldo devedor.",
    });
  }

  const nonEssential =
    input.recurring
      .filter((item) => item.isActive && item.alertLevel !== "keep")
      .reduce((acc, item) => acc + item.amount, 0) + (bank?.subscriptions ?? 0);
  if (nonEssential > 0) {
    leaks.push({
      id: "recorrentes",
      title: "Débitos recorrentes não essenciais",
      description: `Seguros, assinaturas e cobranças marcadas para revisão somam ${round(
        nonEssential,
      ).toLocaleString("pt-BR", { style: "currency", currency: "BRL" })} por mês.`,
      amount: round(nonEssential),
      severity: nonEssential > monthlyIncome * 0.05 ? "medium" : "low",
      recommendation:
        "Cancele assinaturas sem uso, renegocie seguros e mantenha apenas proteções com custo-benefício comprovado.",
    });
  }

  const foodAndMobility = input.transactions
    .filter((transaction) => {
      if (transaction.type !== "EXPENSE") return false;
      const slug = categorySlugOf(transaction, input.categories);
      return slug === "refeicao" || slug === "deslocamento-uber";
    })
    .reduce((acc, transaction) => acc + transaction.amount, 0);
  if (foodAndMobility > 0) {
    leaks.push({
      id: "alimentacao-mobilidade",
      title: "Peso de alimentação fora e mobilidade",
      description: `Alimentação fora e Uber somam ${round(foodAndMobility).toLocaleString("pt-BR", {
        style: "currency",
        currency: "BRL",
      })} no período analisado (${monthlyIncome > 0 ? ((foodAndMobility / monthlyIncome) * 100).toFixed(1) : "0"}% da renda).`,
      amount: round(foodAndMobility),
      severity:
        monthlyIncome > 0 && foodAndMobility / monthlyIncome > 0.15 ? "medium" : "low",
      recommendation:
        "Defina um teto mensal para delivery e corridas. Refeições planejadas e transporte alternativo liberam caixa sem cortar qualidade de vida.",
    });
  }

  if (metrics.reimbursementsPending > 0) {
    leaks.push({
      id: "reembolsos",
      title: "Reembolsos corporativos ainda não recebidos",
      description: `Há ${round(metrics.reimbursementsPending).toLocaleString("pt-BR", {
        style: "currency",
        currency: "BRL",
      })} pendentes de reembolso.${input.overdraftUsed > 0 ? " Parte desse valor pode estar financiando o cheque especial." : ""}`,
      amount: round(metrics.reimbursementsPending),
      severity: input.overdraftUsed > 0 ? "high" : "medium",
      recommendation:
        "Solicite o reembolso assim que possível e use o valor para abater dívidas tóxicas, nunca para novas despesas.",
    });
  }

  return leaks;
}

function buildDebtSteps(classification: ReturnType<typeof classifyDebts>): AdvisoryStep[] {
  if (classification.items.length === 0) {
    return [
      {
        order: 1,
        title: "Sem dívidas ativas",
        amount: 0,
        description: "Nenhuma dívida ativa foi identificada. Direcione o caixa para reserva e investimentos.",
        impact: "Patrimônio líquido preservado.",
      },
    ];
  }

  const byLevel = (level: 1 | 2 | 3 | 4) =>
    classification.items.filter((item) => item.level === level);

  const steps: AdvisoryStep[] = [];
  let order = 1;

  const toxic = byLevel(1);
  if (toxic.length) {
    const amount = toxic.reduce((acc, item) => acc + item.balance, 0);
    const interest = toxic.reduce((acc, item) => acc + item.monthlyInterestCost, 0);
    steps.push({
      order: order++,
      title: "Zerar dívidas tóxicas (Nível 1)",
      amount: round(amount),
      description: `São necessários ${round(amount).toLocaleString("pt-BR", {
        style: "currency",
        currency: "BRL",
      })} para quitar ${toxic.length} dívida(s) com CET acima de 5% a.m.`,
      impact: `Elimina aproximadamente ${round(interest).toLocaleString("pt-BR", {
        style: "currency",
        currency: "BRL",
      })}/mês de juros e libera caixa para as próximas etapas.`,
    });
  }

  const onerous = byLevel(2);
  if (onerous.length) {
    const amount = onerous.reduce((acc, item) => acc + item.balance, 0);
    const interest = onerous.reduce((acc, item) => acc + item.monthlyInterestCost, 0);
    steps.push({
      order: order++,
      title: "Consolidar ou portar dívidas onerosas (Nível 2)",
      amount: round(amount),
      description:
        "Busque portabilidade/consolidação para reduzir o CET e revise seguros prestamistas embutidos.",
      impact: `Potencial de economia de até ${round(interest * 12 * 0.2).toLocaleString("pt-BR", {
        style: "currency",
        currency: "BRL",
      })} em 12 meses com 20% de redução de taxa.`,
    });
  }

  const structural = byLevel(3);
  if (structural.length) {
    const saved = structural.reduce((acc, item) => acc + item.inverseAmortization.interestSaved, 0);
    const months = structural.reduce((acc, item) => acc + item.inverseAmortization.monthsSaved, 0);
    steps.push({
      order: order++,
      title: "Amortização inversa em dívidas estruturais (Nível 3)",
      amount: round(
        structural.reduce((acc, item) => acc + item.inverseAmortization.extraMonthly, 0),
      ),
      description:
        "Aplique o excedente nas últimas parcelas do financiamento veicular para encurtar o prazo.",
      impact: `Economia estimada de ${round(saved).toLocaleString("pt-BR", {
        style: "currency",
        currency: "BRL",
      })} e ${months} mês(es) a menos de contrato.`,
    });
  }

  const patrimonial = byLevel(4);
  if (patrimonial.length) {
    const amount = patrimonial.reduce((acc, item) => acc + item.balance, 0);
    const spread = patrimonial.reduce((acc, item) => acc + item.spreadMonthly, 0) / patrimonial.length;
    steps.push({
      order: order++,
      title: "Manter dívida patrimonial e investir o spread (Nível 4)",
      amount: round(amount),
      description:
        spread > 0
          ? "O CET do financiamento imobiliário supera o CDI líquido; amortizar ainda é o melhor retorno."
          : "O CET do financiamento imobiliário está abaixo do CDI líquido; preserve o contrato e invista a diferença.",
      impact:
        spread > 0
          ? "Priorize amortização extraordinária com foco em reduzir o prazo."
          : "Ganho esperado ao investir a diferença entre CDI líquido e custo do contrato.",
    });
  }

  return steps;
}

function buildPhases(input: {
  indicators: Indicators;
  monthlyExpenses: number;
  freeCashFlow: number;
  emergencyFund: number;
  toxicMonthlyInterest: number;
  toxicBalance: number;
  cdiNetMonthly: number;
}): { phases: AdvisoryPhase[]; recommendation: string } {
  const { indicators, monthlyExpenses, emergencyFund, cdiNetMonthly } = input;
  const selicMonthly = indicators.selicMonthly;
  const cdiMonthly = indicators.cdiMonthly;
  const free = Math.max(0, input.freeCashFlow);
  const freeAfterDebt = Math.max(0, input.freeCashFlow + input.toxicMonthlyInterest);
  const reserveMin = monthlyExpenses;
  const reserveIdeal = monthlyExpenses * 6;

  const monthsTo = (target: number, contribution: number) => {
    if (target <= emergencyFund) return 0;
    if (contribution <= 0) return null;
    return Math.ceil((target - emergencyFund) / contribution);
  };

  const phase1Contribution = Math.max(0, free);
  const phase1: AdvisoryPhase = {
    phase: 1,
    title: "Fase 1 — Estancamento e reserva inicial",
    objective:
      "Quitar qualquer dívida com custo acima do CDI líquido e formar um colchão mínimo de liquidez diária.",
    horizon: "Imediato a 3 meses",
    targetAmount: round(reserveMin),
    monthlyContribution: round(phase1Contribution),
    monthsToTarget: monthsTo(reserveMin, phase1Contribution),
    rationale: `O CDI líquido de IR rende cerca de ${(cdiNetMonthly * 100).toFixed(2)}% a.m. Toda dívida com CET acima disso destrói patrimônio. ${
      input.toxicBalance > 0
        ? `Há ${round(input.toxicBalance).toLocaleString("pt-BR", {
            style: "currency",
            currency: "BRL",
          })} em dívidas tóxicas: prioridade absoluta.`
        : "Não há dívidas tóxicas ativas; mantenha o colchão de 1 mês."
    }`,
    products: [
      {
        name: "Tesouro Selic",
        liquidity: "D+1",
        risk: "Baixo (soberano)",
        expectedMonthly: round(phase1Contribution * selicMonthly),
        expectedAnnual: round(phase1Contribution * annualFromMonthly(selicMonthly)),
        taxNote: "IR regressivo de 22,5% a 15%.",
      },
      {
        name: "CDB liquidez diária 100% CDI",
        liquidity: "D+0/D+1",
        risk: "Baixo (FGC até R$ 250 mil)",
        expectedMonthly: round(phase1Contribution * cdiMonthly),
        expectedAnnual: round(phase1Contribution * annualFromMonthly(cdiMonthly)),
        taxNote: "IR regressivo; confira cobertura do FGC.",
      },
      {
        name: "Fundo DI taxa zero",
        liquidity: "D+0",
        risk: "Muito baixo",
        expectedMonthly: round(phase1Contribution * cdiMonthly * 0.98),
        expectedAnnual: round(phase1Contribution * annualFromMonthly(cdiMonthly * 0.98)),
        taxNote: "Taxa de administração reduz o rendimento.",
      },
    ],
  };

  const phase2Contribution = Math.max(0, freeAfterDebt);
  const phase2: AdvisoryPhase = {
    phase: 2,
    title: "Fase 2 — Consolidação da reserva de emergência (3 a 6 meses)",
    objective: "Formar de 3 a 6 meses de despesas em liquidez diária antes de assumir risco de mercado.",
    horizon: "3 a 12 meses",
    targetAmount: round(reserveIdeal),
    monthlyContribution: round(phase2Contribution),
    monthsToTarget: monthsTo(reserveIdeal, phase2Contribution),
    rationale: `Meta ideal de ${round(reserveIdeal).toLocaleString("pt-BR", {
      style: "currency",
      currency: "BRL",
    })} (6 meses de despesas). Após sanear as dívidas tóxicas, o fluxo livre sobe para ${round(
      phase2Contribution,
    ).toLocaleString("pt-BR", { style: "currency", currency: "BRL" })}/mês.`,
    products: [
      {
        name: "Tesouro Selic 2029",
        liquidity: "D+1",
        risk: "Baixo (soberano)",
        expectedMonthly: round(phase2Contribution * selicMonthly),
        expectedAnnual: round(phase2Contribution * annualFromMonthly(selicMonthly)),
        taxNote: "IR regressivo de 22,5% a 15%.",
      },
      {
        name: "CDB 100%–110% CDI",
        liquidity: "D+0/D+1",
        risk: "Baixo (FGC)",
        expectedMonthly: round(phase2Contribution * cdiMonthly * 1.05),
        expectedAnnual: round(phase2Contribution * annualFromMonthly(cdiMonthly * 1.05)),
        taxNote: "IR regressivo; prefira bancos sólidos.",
      },
      {
        name: "LCI/LCA curta",
        liquidity: "D+90",
        risk: "Baixo",
        expectedMonthly: round(phase2Contribution * cdiMonthly * 0.92),
        expectedAnnual: round(phase2Contribution * annualFromMonthly(cdiMonthly * 0.92)),
        taxNote: "Isenta de IR, mas com carência.",
      },
    ],
  };

  const phase3Contribution = Math.max(0, free * 0.5);
  const phase3: AdvisoryPhase = {
    phase: 3,
    title: "Fase 3 — Multiplicação e diversificação",
    objective: "Diversificar com proteção inflacionária, isenção de IR e crescimento no longo prazo.",
    horizon: "12 meses ou mais",
    targetAmount: 0,
    monthlyContribution: round(phase3Contribution),
    monthsToTarget: 0,
    rationale:
      "Com reserva completa e dívidas controladas, amplie o horizonte: Tesouro IPCA+ para objetivos longos, LCI/LCA isentas e ETFs/FIIs para crescimento com diversificação.",
    products: [
      {
        name: "Tesouro IPCA+ 2035",
        liquidity: "D+1 (mercado)",
        risk: "Médio (marcação a mercado)",
        expectedMonthly: round(phase3Contribution * (Math.pow(1.045, 1 / 12) - 1)),
        expectedAnnual: round(phase3Contribution * 0.105),
        taxNote: "Proteção contra inflação + prêmio real.",
      },
      {
        name: "LCI/LCA 90%–95% do CDI",
        liquidity: "D+90 (carência)",
        risk: "Baixo",
        expectedMonthly: round(phase3Contribution * cdiMonthly * 0.92),
        expectedAnnual: round(phase3Contribution * annualFromMonthly(cdiMonthly * 0.92)),
        taxNote: "Isenta de IR para pessoa física.",
      },
      {
        name: "ETF amplo (BOVA11/IWDA) + FIIs",
        liquidity: "D+2",
        risk: "Alto (volatilidade)",
        expectedMonthly: round(phase3Contribution * 0.009),
        expectedAnnual: round(phase3Contribution * 0.11),
        taxNote: "Renda variável apenas com reserva intacta.",
      },
    ],
  };

  const recommendation =
    input.toxicBalance > 0
      ? "Fase 1 ativa: estanque as dívidas tóxicas antes de ampliar investimentos."
      : emergencyFund < reserveIdeal
        ? "Fase 2 ativa: priorize completar a reserva de 3 a 6 meses."
        : "Fase 3 ativa: reserva formada; hora de diversificar com disciplina.";

  return { phases: [phase1, phase2, phase3], recommendation };
}

export function buildAdvisoryReport(input: AdvisoryInput): AdvisoryReport {
  const importSummary = input.importSummary ?? null;
  const netRealIncome =
    importSummary?.metadata.payslip?.netRealIncome ?? input.metrics.monthlyIncome;
  const monthlyIncome = Math.max(0, netRealIncome);
  const monthlyExpenses = input.metrics.monthlyExpenses;
  const freeCashFlow = round(monthlyIncome - monthlyExpenses);
  const cdiMonthly = input.indicators.cdiMonthly;
  const cdiAnnual = input.indicators.cdiAnnual;

  const extraDebt = financingDebtFromImport(importSummary, input.debts);
  const classification = classifyDebts({
    accounts: input.accounts,
    debts: input.debts,
    extraDebts: extraDebt ? [extraDebt] : [],
    monthlyIncome,
    cdiMonthly,
    cdiAnnual,
  });

  const overdraftUsed =
    importSummary?.metadata.bank?.overdraftUsed ??
    Math.abs(Math.min(0, input.metrics.checkingBalance));
  const emergencyFund = round(input.refundPocket + Math.max(0, input.metrics.checkingBalance));
  const leaks = buildLeaks({
    metrics: input.metrics,
    transactions: input.transactions,
    categories: input.categories,
    recurring: input.recurring,
    classification,
    importSummary,
    monthlyIncome,
    overdraftUsed,
  });

  const { phases, recommendation } = buildPhases({
    indicators: input.indicators,
    monthlyExpenses,
    freeCashFlow,
    emergencyFund,
    toxicMonthlyInterest: classification.totals.toxicMonthlyInterest,
    toxicBalance: classification.totals.toxicsBalance,
    cdiNetMonthly: classification.cdiNetMonthly,
  });

  return {
    generatedAt: (input.now ?? new Date()).toISOString(),
    indicators: input.indicators,
    diagnosis: {
      monthlyIncome: round(input.metrics.monthlyIncome),
      netRealIncome: round(monthlyIncome),
      personalExpenses: round(input.metrics.personalExpenses),
      corporateExpenses: round(input.metrics.corporateExpenses),
      freeCashFlow,
      netWorth: round(input.metrics.netWorth),
      totalDebt: classification.totals.totalBalance,
      debtToAnnualIncome:
        monthlyIncome > 0 ? round(classification.totals.totalBalance / (monthlyIncome * 12)) : 0,
      reimbursementsPending: round(input.metrics.reimbursementsPending),
      savingsRate: monthlyIncome > 0 ? round(freeCashFlow / monthlyIncome) : 0,
      checkingBalance: round(input.metrics.checkingBalance),
      emergencyFund,
      emergencyMonths: monthlyExpenses > 0 ? round(emergencyFund / monthlyExpenses) : 0,
      importedDocument: importSummary?.documentType ?? null,
    },
    leaks,
    debtPlan: {
      steps: buildDebtSteps(classification),
      classification,
    },
    investments: {
      cdiNetMonthly: classification.cdiNetMonthly,
      cdiNetAnnual: classification.cdiNetAnnual,
      phases,
      recommendation,
    },
    privacy: {
      documentUploaded: false,
      sanitizedPayload: true,
      notice:
        "Parecer gerado a partir de dados sanitizados no navegador. Nenhum documento, CPF, conta ou cartão é enviado.",
    },
  };
}
