import { annualFromMonthly, classifyDebts } from "@/lib/finance/debt-classifier";
import type { Locale } from "@/lib/i18n/config";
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
  locale?: Locale;
};

function round(value: number) {
  return Number((Number.isFinite(value) ? value : 0).toFixed(2));
}

function tr(locale: Locale | undefined, pt: string, en: string) {
  return locale === "en-US" ? en : pt;
}

function money(locale: Locale | undefined, value: number) {
  return round(value).toLocaleString(locale === "en-US" ? "en-US" : "pt-BR", {
    style: "currency",
    currency: "BRL",
  });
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
  locale?: Locale,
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
        ? tr(locale, "Financiamento imobiliário importado", "Imported real estate financing")
        : tr(locale, "Financiamento veicular importado", "Imported vehicle financing"),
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
  locale?: Locale;
}) {
  const { classification, importSummary, monthlyIncome, metrics, locale } = input;
  const bank = importSummary?.metadata.bank;
  const leaks: AdvisoryLeak[] = [];

  const interestAndIof =
    classification.totals.toxicMonthlyInterest + (bank?.overdraftInterest ?? 0) + (bank?.iof ?? 0);
  if (interestAndIof > 0) {
    leaks.push({
      id: "juros-iof",
      title: tr(locale, "Juros, rotativo e IOF consumindo caixa", "Interest, revolving credit and IOF draining cash"),
      description: tr(
        locale,
        `Você perde cerca de ${money(locale, interestAndIof)} por mês apenas em encargos, sem reduzir o principal.`,
        `You lose about ${money(locale, interestAndIof)} per month just in charges, without reducing the principal.`,
      ),
      amount: round(interestAndIof),
      severity: "high",
      recommendation: tr(
        locale,
        "Zere primeiro cheque especial e rotativo de cartão. Cada mês de atraso capitaliza os juros e aumenta o saldo devedor.",
        "Pay off overdraft and credit card revolving credit first. Each month of delay capitalizes interest and increases the debt balance.",
      ),
    });
  }

  const normalizeName = (value: string) =>
    value
      .normalize("NFD")
      .replace(/[\u0300-\u036f]/g, "")
      .toLowerCase()
      .trim();
  const syncedSubscriptions = input.recurring
    .filter(
      (item) =>
        item.isActive &&
        normalizeName(item.name) === "assinaturas e servicos",
    )
    .reduce((acc, item) => acc + item.amount, 0);
  // `syncEntitiesFromImport` já cria/atualiza "Assinaturas e serviços" com
  // `bank.subscriptions`. Só complementa com o que o extrato informa além
  // desse valor para não contar a mesma assinatura duas vezes.
  const bankSubscriptionsExtra = Math.max(
    0,
    (bank?.subscriptions ?? 0) - syncedSubscriptions,
  );
  const nonEssential =
    input.recurring
      .filter((item) => item.isActive && item.alertLevel !== "keep")
      .reduce((acc, item) => acc + item.amount, 0) + bankSubscriptionsExtra;
  if (nonEssential > 0) {
    leaks.push({
      id: "recorrentes",
      title: tr(locale, "Débitos recorrentes não essenciais", "Non-essential recurring charges"),
      description: tr(
        locale,
        `Seguros, assinaturas e cobranças marcadas para revisão somam ${money(locale, nonEssential)} por mês.`,
        `Insurance, subscriptions and charges flagged for review add up to ${money(locale, nonEssential)} per month.`,
      ),
      amount: round(nonEssential),
      severity: nonEssential > monthlyIncome * 0.05 ? "medium" : "low",
      recommendation: tr(
        locale,
        "Cancele assinaturas sem uso, renegocie seguros e mantenha apenas proteções com custo-benefício comprovado.",
        "Cancel unused subscriptions, renegotiate insurance and keep only protections with proven cost-benefit.",
      ),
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
    const share = monthlyIncome > 0 ? ((foodAndMobility / monthlyIncome) * 100).toFixed(1) : "0";
    leaks.push({
      id: "alimentacao-mobilidade",
      title: tr(locale, "Peso de alimentação fora e mobilidade", "Weight of dining out and mobility"),
      description: tr(
        locale,
        `Alimentação fora e Uber somam ${money(locale, foodAndMobility)} no período analisado (${share}% da renda).`,
        `Dining out and Uber add up to ${money(locale, foodAndMobility)} in the analyzed period (${share}% of income).`,
      ),
      amount: round(foodAndMobility),
      severity:
        monthlyIncome > 0 && foodAndMobility / monthlyIncome > 0.15 ? "medium" : "low",
      recommendation: tr(
        locale,
        "Defina um teto mensal para delivery e corridas. Refeições planejadas e transporte alternativo liberam caixa sem cortar qualidade de vida.",
        "Set a monthly cap for delivery and rides. Planned meals and alternative transport free up cash without cutting quality of life.",
      ),
    });
  }

  if (metrics.reimbursementsPending > 0) {
    leaks.push({
      id: "reembolsos",
      title: tr(locale, "Reembolsos corporativos ainda não recebidos", "Corporate reimbursements not yet received"),
      description: tr(
        locale,
        `Há ${money(locale, metrics.reimbursementsPending)} pendentes de reembolso.${input.overdraftUsed > 0 ? " Parte desse valor pode estar financiando o cheque especial." : ""}`,
        `There is ${money(locale, metrics.reimbursementsPending)} pending reimbursement.${input.overdraftUsed > 0 ? " Part of this amount may be financing the overdraft." : ""}`,
      ),
      amount: round(metrics.reimbursementsPending),
      severity: input.overdraftUsed > 0 ? "high" : "medium",
      recommendation: tr(
        locale,
        "Solicite o reembolso assim que possível e use o valor para abater dívidas tóxicas, nunca para novas despesas.",
        "Request reimbursement as soon as possible and use the amount to pay down toxic debt, never for new expenses.",
      ),
    });
  }

  return leaks;
}

function buildDebtSteps(
  classification: ReturnType<typeof classifyDebts>,
  locale?: Locale,
): AdvisoryStep[] {
  if (classification.items.length === 0) {
    return [
      {
        order: 1,
        title: tr(locale, "Sem dívidas ativas", "No active debts"),
        amount: 0,
        description: tr(
          locale,
          "Nenhuma dívida ativa foi identificada. Direcione o caixa para reserva e investimentos.",
          "No active debt was identified. Direct cash to the reserve and investments.",
        ),
        impact: tr(locale, "Patrimônio líquido preservado.", "Net worth preserved."),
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
      title: tr(locale, "Zerar dívidas tóxicas (Nível 1)", "Pay off toxic debts (Level 1)"),
      amount: round(amount),
      description: tr(
        locale,
        `São necessários ${money(locale, amount)} para quitar ${toxic.length} dívida(s) com CET acima de 5% a.m.`,
        `${money(locale, amount)} is needed to pay off ${toxic.length} debt(s) with CET above 5% per month.`,
      ),
      impact: tr(
        locale,
        `Elimina aproximadamente ${money(locale, interest)}/mês de juros e libera caixa para as próximas etapas.`,
        `Eliminates approximately ${money(locale, interest)}/month in interest and frees cash for the next steps.`,
      ),
    });
  }

  const onerous = byLevel(2);
  if (onerous.length) {
    const amount = onerous.reduce((acc, item) => acc + item.balance, 0);
    const interest = onerous.reduce((acc, item) => acc + item.monthlyInterestCost, 0);
    steps.push({
      order: order++,
      title: tr(locale, "Consolidar ou portar dívidas onerosas (Nível 2)", "Consolidate or port costly debts (Level 2)"),
      amount: round(amount),
      description: tr(
        locale,
        "Busque portabilidade/consolidação para reduzir o CET e revise seguros prestamistas embutidos.",
        "Seek portability/consolidation to reduce the CET and review bundled credit insurance.",
      ),
      impact: tr(
        locale,
        `Potencial de economia de até ${money(locale, interest * 12 * 0.2)} em 12 meses com 20% de redução de taxa.`,
        `Potential savings of up to ${money(locale, interest * 12 * 0.2)} in 12 months with a 20% rate reduction.`,
      ),
    });
  }

  const structural = byLevel(3);
  if (structural.length) {
    const saved = structural.reduce((acc, item) => acc + item.inverseAmortization.interestSaved, 0);
    const months = structural.reduce((acc, item) => acc + item.inverseAmortization.monthsSaved, 0);
    steps.push({
      order: order++,
      title: tr(locale, "Amortização inversa em dívidas estruturais (Nível 3)", "Inverse amortization on structural debts (Level 3)"),
      amount: round(
        structural.reduce((acc, item) => acc + item.inverseAmortization.extraMonthly, 0),
      ),
      description: tr(
        locale,
        "Aplique o excedente nas últimas parcelas do financiamento veicular para encurtar o prazo.",
        "Apply the surplus to the last installments of the vehicle financing to shorten the term.",
      ),
      impact: tr(
        locale,
        `Economia estimada de ${money(locale, saved)} e ${months} mês(es) a menos de contrato.`,
        `Estimated savings of ${money(locale, saved)} and ${months} month(s) less on the contract.`,
      ),
    });
  }

  const patrimonial = byLevel(4);
  if (patrimonial.length) {
    const amount = patrimonial.reduce((acc, item) => acc + item.balance, 0);
    const spread = patrimonial.reduce((acc, item) => acc + item.spreadMonthly, 0) / patrimonial.length;
    steps.push({
      order: order++,
      title: tr(locale, "Manter dívida patrimonial e investir o spread (Nível 4)", "Keep wealth debt and invest the spread (Level 4)"),
      amount: round(amount),
      description:
        spread > 0
          ? tr(
              locale,
              "O CET do financiamento imobiliário supera o CDI líquido; amortizar ainda é o melhor retorno.",
              "The real estate financing CET exceeds net CDI; amortizing is still the best return.",
            )
          : tr(
              locale,
              "O CET do financiamento imobiliário está abaixo do CDI líquido; preserve o contrato e invista a diferença.",
              "The real estate financing CET is below net CDI; keep the contract and invest the difference.",
            ),
      impact:
        spread > 0
          ? tr(
              locale,
              "Priorize amortização extraordinária com foco em reduzir o prazo.",
              "Prioritize extraordinary amortization focused on shortening the term.",
            )
          : tr(
              locale,
              "Ganho esperado ao investir a diferença entre CDI líquido e custo do contrato.",
              "Expected gain from investing the difference between net CDI and the contract cost.",
            ),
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
  locale?: Locale;
}): { phases: AdvisoryPhase[]; recommendation: string } {
  const { indicators, monthlyExpenses, emergencyFund, cdiNetMonthly, locale } = input;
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
    title: tr(locale, "Fase 1 — Estancamento e reserva inicial", "Phase 1 — Stop bleeding and build initial reserve"),
    objective: tr(
      locale,
      "Quitar qualquer dívida com custo acima do CDI líquido e formar um colchão mínimo de liquidez diária.",
      "Pay off any debt costing more than net CDI and build a minimum cushion of daily liquidity.",
    ),
    horizon: tr(locale, "Imediato a 3 meses", "Immediate to 3 months"),
    targetAmount: round(reserveMin),
    monthlyContribution: round(phase1Contribution),
    monthsToTarget: monthsTo(reserveMin, phase1Contribution),
    rationale: tr(
      locale,
      `O CDI líquido de IR rende cerca de ${(cdiNetMonthly * 100).toFixed(2)}% a.m. Toda dívida com CET acima disso destrói patrimônio. ${
        input.toxicBalance > 0
          ? `Há ${money(locale, input.toxicBalance)} em dívidas tóxicas: prioridade absoluta.`
          : "Não há dívidas tóxicas ativas; mantenha o colchão de 1 mês."
      }`,
      `Net CDI after income tax yields about ${(cdiNetMonthly * 100).toFixed(2)}% per month. Any debt with a CET above that destroys wealth. ${
        input.toxicBalance > 0
          ? `There is ${money(locale, input.toxicBalance)} in toxic debt: absolute priority.`
          : "There is no active toxic debt; keep the 1-month cushion."
      }`,
    ),
    products: [
      {
        name: "Tesouro Selic",
        liquidity: "D+1",
        risk: tr(locale, "Baixo (soberano)", "Low (sovereign)"),
        expectedMonthly: round(phase1Contribution * selicMonthly),
        expectedAnnual: round(phase1Contribution * annualFromMonthly(selicMonthly)),
        taxNote: tr(locale, "IR regressivo de 22,5% a 15%.", "Regressive income tax from 22.5% to 15%."),
      },
      {
        name: tr(locale, "CDB liquidez diária 100% CDI", "Daily-liquidity CDB 100% CDI"),
        liquidity: "D+0/D+1",
        risk: tr(locale, "Baixo (FGC até R$ 250 mil)", "Low (FGC up to R$ 250k)"),
        expectedMonthly: round(phase1Contribution * cdiMonthly),
        expectedAnnual: round(phase1Contribution * annualFromMonthly(cdiMonthly)),
        taxNote: tr(
          locale,
          "IR regressivo; confira cobertura do FGC.",
          "Regressive income tax; check FGC coverage.",
        ),
      },
      {
        name: tr(locale, "Fundo DI taxa zero", "Zero-fee DI Fund"),
        liquidity: "D+0",
        risk: tr(locale, "Muito baixo", "Very low"),
        expectedMonthly: round(phase1Contribution * cdiMonthly * 0.98),
        expectedAnnual: round(phase1Contribution * annualFromMonthly(cdiMonthly * 0.98)),
        taxNote: tr(
          locale,
          "Taxa de administração reduz o rendimento.",
          "Management fee reduces the yield.",
        ),
      },
    ],
  };

  const phase2Contribution = Math.max(0, freeAfterDebt);
  const phase2: AdvisoryPhase = {
    phase: 2,
    title: tr(locale, "Fase 2 — Consolidação da reserva de emergência (3 a 6 meses)", "Phase 2 — Build up the emergency reserve (3 to 6 months)"),
    objective: tr(
      locale,
      "Formar de 3 a 6 meses de despesas em liquidez diária antes de assumir risco de mercado.",
      "Build 3 to 6 months of expenses in daily liquidity before taking market risk.",
    ),
    horizon: tr(locale, "3 a 12 meses", "3 to 12 months"),
    targetAmount: round(reserveIdeal),
    monthlyContribution: round(phase2Contribution),
    monthsToTarget: monthsTo(reserveIdeal, phase2Contribution),
    rationale: tr(
      locale,
      `Meta ideal de ${money(locale, reserveIdeal)} (6 meses de despesas). Após sanear as dívidas tóxicas, o fluxo livre sobe para ${money(locale, phase2Contribution)}/mês.`,
      `Ideal target of ${money(locale, reserveIdeal)} (6 months of expenses). After clearing toxic debts, free cash flow rises to ${money(locale, phase2Contribution)}/month.`,
    ),
    products: [
      {
        name: "Tesouro Selic 2029",
        liquidity: "D+1",
        risk: tr(locale, "Baixo (soberano)", "Low (sovereign)"),
        expectedMonthly: round(phase2Contribution * selicMonthly),
        expectedAnnual: round(phase2Contribution * annualFromMonthly(selicMonthly)),
        taxNote: tr(locale, "IR regressivo de 22,5% a 15%.", "Regressive income tax from 22.5% to 15%."),
      },
      {
        name: "CDB 100%–110% CDI",
        liquidity: "D+0/D+1",
        risk: tr(locale, "Baixo (FGC)", "Low (FGC)"),
        expectedMonthly: round(phase2Contribution * cdiMonthly * 1.05),
        expectedAnnual: round(phase2Contribution * annualFromMonthly(cdiMonthly * 1.05)),
        taxNote: tr(locale, "IR regressivo; prefira bancos sólidos.", "Regressive income tax; prefer solid banks."),
      },
      {
        name: tr(locale, "LCI/LCA curta", "Short LCI/LCA"),
        liquidity: "D+90",
        risk: tr(locale, "Baixo", "Low"),
        expectedMonthly: round(phase2Contribution * cdiMonthly * 0.92),
        expectedAnnual: round(phase2Contribution * annualFromMonthly(cdiMonthly * 0.92)),
        taxNote: tr(locale, "Isenta de IR, mas com carência.", "Income-tax exempt, but with a lock-up period."),
      },
    ],
  };

  const phase3Contribution = Math.max(0, free * 0.5);
  const phase3: AdvisoryPhase = {
    phase: 3,
    title: tr(locale, "Fase 3 — Multiplicação e diversificação", "Phase 3 — Growth and diversification"),
    objective: tr(
      locale,
      "Diversificar com proteção inflacionária, isenção de IR e crescimento no longo prazo.",
      "Diversify with inflation protection, income-tax exemption and long-term growth.",
    ),
    horizon: tr(locale, "12 meses ou mais", "12 months or more"),
    targetAmount: 0,
    monthlyContribution: round(phase3Contribution),
    monthsToTarget: 0,
    rationale: tr(
      locale,
      "Com reserva completa e dívidas controladas, amplie o horizonte: Tesouro IPCA+ para objetivos longos, LCI/LCA isentas e ETFs/FIIs para crescimento com diversificação.",
      "With a complete reserve and debts under control, extend your horizon: Tesouro IPCA+ for long goals, tax-exempt LCI/LCA and ETFs/REITs (FIIs) for diversified growth.",
    ),
    products: [
      {
        name: "Tesouro IPCA+ 2035",
        liquidity: tr(locale, "D+1 (mercado)", "D+1 (market)"),
        risk: tr(locale, "Médio (marcação a mercado)", "Medium (mark-to-market)"),
        expectedMonthly: round(phase3Contribution * (Math.pow(1.045, 1 / 12) - 1)),
        expectedAnnual: round(phase3Contribution * 0.105),
        taxNote: tr(locale, "Proteção contra inflação + prêmio real.", "Inflation protection + real premium."),
      },
      {
        name: tr(locale, "LCI/LCA 90%–95% do CDI", "LCI/LCA 90%–95% of CDI"),
        liquidity: tr(locale, "D+90 (carência)", "D+90 (lock-up)"),
        risk: tr(locale, "Baixo", "Low"),
        expectedMonthly: round(phase3Contribution * cdiMonthly * 0.92),
        expectedAnnual: round(phase3Contribution * annualFromMonthly(cdiMonthly * 0.92)),
        taxNote: tr(locale, "Isenta de IR para pessoa física.", "Income-tax exempt for individuals."),
      },
      {
        name: tr(locale, "ETF amplo (BOVA11/IWDA) + FIIs", "Broad ETF (BOVA11/IWDA) + FIIs"),
        liquidity: "D+2",
        risk: tr(locale, "Alto (volatilidade)", "High (volatility)"),
        expectedMonthly: round(phase3Contribution * 0.009),
        expectedAnnual: round(phase3Contribution * 0.11),
        taxNote: tr(locale, "Renda variável apenas com reserva intacta.", "Equities only with the reserve intact."),
      },
    ],
  };

  const recommendation =
    input.toxicBalance > 0
      ? tr(locale, "Fase 1 ativa: estanque as dívidas tóxicas antes de ampliar investimentos.", "Phase 1 active: stop toxic debt before expanding investments.")
      : emergencyFund < reserveIdeal
        ? tr(locale, "Fase 2 ativa: priorize completar a reserva de 3 a 6 meses.", "Phase 2 active: prioritize completing the 3 to 6 month reserve.")
        : tr(locale, "Fase 3 ativa: reserva formada; hora de diversificar com disciplina.", "Phase 3 active: reserve complete; time to diversify with discipline.");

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

  const locale = input.locale;
  const extraDebt = financingDebtFromImport(importSummary, input.debts, locale);
  const classification = classifyDebts({
    accounts: input.accounts,
    debts: input.debts,
    extraDebts: extraDebt ? [extraDebt] : [],
    monthlyIncome,
    cdiMonthly,
    cdiAnnual,
    locale,
  });

  const activeAccounts = input.accounts.filter((account) => account.isActive !== false);
  const positiveAccountBalance = activeAccounts.reduce(
    (acc, account) => acc + Math.max(0, Number.isFinite(account.balance) ? account.balance : 0),
    0,
  );
  const accountOverdraft = activeAccounts.reduce(
    (acc, account) => acc + Math.max(0, -(Number.isFinite(account.balance) ? account.balance : 0)),
    0,
  );
  // Sem contas no payload (chamadas legadas), usa o líquido de metrics; com
  // contas, nunca abate saldo positivo de uma conta contra o cheque especial
  // de outra nem reduz a reserva de emergência pelo saldo negativo alheio.
  const hasAccountBalances = activeAccounts.length > 0;
  const overdraftUsed =
    importSummary?.metadata.bank?.overdraftUsed ??
    (hasAccountBalances ? accountOverdraft : Math.abs(Math.min(0, input.metrics.checkingBalance)));
  const emergencyFund = round(
    input.refundPocket +
      (hasAccountBalances
        ? positiveAccountBalance
        : Math.max(0, input.metrics.checkingBalance)),
  );
  const leaks = buildLeaks({
    metrics: input.metrics,
    transactions: input.transactions,
    categories: input.categories,
    recurring: input.recurring,
    classification,
    importSummary,
    monthlyIncome,
    overdraftUsed,
    locale,
  });

  const { phases, recommendation } = buildPhases({
    indicators: input.indicators,
    monthlyExpenses,
    freeCashFlow,
    emergencyFund,
    toxicMonthlyInterest: classification.totals.toxicMonthlyInterest,
    toxicBalance: classification.totals.toxicsBalance,
    cdiNetMonthly: classification.cdiNetMonthly,
    locale,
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
      steps: buildDebtSteps(classification, locale),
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
      notice: tr(
        locale,
        "Parecer gerado a partir de dados sanitizados no navegador. Nenhum documento, CPF, conta ou cartão é enviado.",
        "Report generated from data sanitized in the browser. No document, CPF, account or card is sent.",
      ),
    },
  };
}
