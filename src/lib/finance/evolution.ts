/**
 * Motor de evolução mensal.
 *
 * Compara meses de receitas, despesas, fluxo livre, dívidas e investimentos,
 * gera um status objetivo (SAUDAVEL / ATENCAO / CRITICO) com motivos e dicas
 * contextuais. Função pura: não acessa banco nem rede.
 */
import type {
  Account,
  Debt,
  EvolutionDelta,
  EvolutionMonth,
  EvolutionReport,
  EvolutionStatus,
  FinancialTip,
  Investment,
  MonthlySnapshot,
  Transaction,
} from "@/lib/types";
import { isFutureTransaction } from "@/lib/finance";
import { addMonths, monthKey } from "@/lib/utils";
import type { Locale } from "@/lib/i18n/config";

export type EvolutionInput = {
  transactions: Transaction[];
  debts: Debt[];
  accounts: Account[];
  refundPocket: number;
  investments: Investment[];
  snapshots: MonthlySnapshot[];
  months?: number;
  now?: Date;
  locale?: Locale;
};

const DEFAULT_MONTHS = 12;

function tr(locale: Locale | undefined, pt: string, en: string) {
  return locale === "en-US" ? en : pt;
}

export const FINANCIAL_BEST_PRACTICES: FinancialTip[] = [
  {
    id: "reserve-3-6",
    priority: "ALTA",
    category: "RESERVA",
    title: "Mantenha 3 a 6 meses de despesas em liquidez",
    description:
      "A reserva de emergência evita vender investimentos ou recorrer ao rotativo em imprevistos. Prefira Tesouro Selic ou CDB de liquidez diária.",
  },
  {
    id: "quit-expensive-debt",
    priority: "ALTA",
    category: "DIVIDA",
    title: "Quite dívidas caras antes de investir",
    description:
      "Se o CET da dívida supera o retorno líquido do investimento, amortizar rende mais do que aportar. Priorize cheque especial, rotativo e empréstimos sem garantia.",
  },
  {
    id: "automate-contributions",
    priority: "MEDIA",
    category: "INVESTIMENTO",
    title: "Automatize os aportes",
    description:
      "Programe um aporte fixo logo após receber o salário. Consistência mensal supera tentativas de acertar o momento do mercado.",
  },
  {
    id: "diversify",
    priority: "MEDIA",
    category: "INVESTIMENTO",
    title: "Diversifique sem complicar",
    description:
      "Combine renda fixa líquida para a reserva com ativos de longo prazo. Evite concentrar o patrimônio em um único produto ou emissor.",
  },
  {
    id: "watch-fees-taxes",
    priority: "MEDIA",
    category: "INVESTIMENTO",
    title: "Compare custos e tributação",
    description:
      "Taxas de administração, corretagem e IR reduzem o retorno. Prefira produtos com custo baixo e entenda o prazo de isenção/tabela regressiva.",
  },
  {
    id: "avoid-revolving",
    priority: "ALTA",
    category: "DIVIDA",
    title: "Nunca financie o rotativo do cartão",
    description:
      "O rotativo é uma das linhas mais caras do mercado. Se não conseguir pagar a fatura inteira, negocie parcelamento ou crédito mais barato imediatamente.",
  },
  {
    id: "review-monthly",
    priority: "BAIXA",
    category: "HABITO",
    title: "Revise o mês em 15 minutos",
    description:
      "Confira receitas, despesas, dívidas e aportes uma vez por mês. Ajustes pequenos e frequentes evitam surpresas no fim do ano.",
  },
  {
    id: "rebalance",
    priority: "BAIXA",
    category: "INVESTIMENTO",
    title: "Rebalanceie uma vez ao ano",
    description:
      "Se uma classe cresceu muito acima da meta, reavalie o risco. Rebalancear mantém a carteira alinhada ao seu perfil.",
  },
  {
    id: "emergency-first",
    priority: "ALTA",
    category: "RESERVA",
    title: "Reserva antes de metas ousadas",
    description:
      "Antes de aumentar risco ou assumir novos financiamentos, garanta que a reserva cobre os gastos essenciais por pelo menos 3 meses.",
  },
  {
    id: "goals",
    priority: "BAIXA",
    category: "HABITO",
    title: "Defina metas com prazo e valor",
    description:
      "Metas claras (valor, prazo e prioridade) tornam o aporte mensal mais fácil de manter e permitem escolher produtos adequados a cada horizonte.",
  },
];


export const FINANCIAL_BEST_PRACTICES_EN: FinancialTip[] = [
  {
    id: "reserve-3-6",
    priority: "ALTA",
    category: "RESERVA",
    title: "Keep 3 to 6 months of expenses in liquid assets",
    description:
      "An emergency reserve prevents selling investments or resorting to revolving credit in emergencies. Prefer Tesouro Selic or daily-liquidity CDB.",
  },
  {
    id: "quit-expensive-debt",
    priority: "ALTA",
    category: "DIVIDA",
    title: "Pay off expensive debt before investing",
    description:
      "If the debt's CET exceeds the investment's net return, amortizing yields more than contributing. Prioritize overdraft, revolving credit and unsecured loans.",
  },
  {
    id: "automate-contributions",
    priority: "MEDIA",
    category: "INVESTIMENTO",
    title: "Automate contributions",
    description:
      "Schedule a fixed contribution right after receiving your salary. Monthly consistency beats trying to time the market.",
  },
  {
    id: "diversify",
    priority: "MEDIA",
    category: "INVESTIMENTO",
    title: "Diversify without complicating",
    description:
      "Combine liquid fixed income for the reserve with long-term assets. Avoid concentrating wealth in a single product or issuer.",
  },
  {
    id: "watch-fees-taxes",
    priority: "MEDIA",
    category: "INVESTIMENTO",
    title: "Compare costs and taxation",
    description:
      "Management fees, brokerage and income tax reduce returns. Prefer low-cost products and understand the exemption/regressive table period.",
  },
  {
    id: "avoid-revolving",
    priority: "ALTA",
    category: "DIVIDA",
    title: "Never finance credit card revolving debt",
    description:
      "Revolving credit is one of the most expensive lines in the market. If you cannot pay the full invoice, negotiate installments or cheaper credit immediately.",
  },
  {
    id: "review-monthly",
    priority: "BAIXA",
    category: "HABITO",
    title: "Review the month in 15 minutes",
    description:
      "Check income, expenses, debts and contributions once a month. Small, frequent adjustments avoid surprises at year-end.",
  },
  {
    id: "rebalance",
    priority: "BAIXA",
    category: "INVESTIMENTO",
    title: "Rebalance once a year",
    description:
      "If an asset class grew well above target, reassess risk. Rebalancing keeps the portfolio aligned with your profile.",
  },
  {
    id: "emergency-first",
    priority: "ALTA",
    category: "RESERVA",
    title: "Reserve before ambitious goals",
    description:
      "Before increasing risk or taking on new financing, ensure the reserve covers essential expenses for at least 3 months.",
  },
  {
    id: "goals",
    priority: "BAIXA",
    category: "HABITO",
    title: "Set goals with deadline and amount",
    description:
      "Clear goals (amount, deadline and priority) make monthly contributions easier to keep and allow choosing suitable products for each horizon.",
  },
];

export function financialBestPracticesFor(locale?: Locale): FinancialTip[] {
  return locale === "en-US" ? FINANCIAL_BEST_PRACTICES_EN : FINANCIAL_BEST_PRACTICES;
}

function delta(current: number | null, previous: number | null): EvolutionDelta {
  if (current === null || previous === null) {
    return { absolute: null, percent: null, direction: "none" };
  }
  const absolute = current - previous;
  const percent =
    previous === 0 ? (current === 0 ? 0 : null) : absolute / Math.abs(previous);
  const direction =
    Math.abs(absolute) < 0.005 ? "flat" : absolute > 0 ? "up" : "down";
  return { absolute, percent, direction };
}

function round(value: number, digits = 2) {
  return Number(value.toFixed(digits));
}

function labelFor(month: string, locale?: Locale) {
  const [year, monthNumber] = month.split("-");
  const names = locale === "en-US"
    ? ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"]
    : ["jan", "fev", "mar", "abr", "mai", "jun", "jul", "ago", "set", "out", "nov", "dez"];
  const name = names[Number(monthNumber) - 1] ?? monthNumber;
  return `${name}/${year.slice(2)}`;
}

function monthList(months: number, now: Date) {
  const list: string[] = [];
  for (let index = months - 1; index >= 0; index--) {
    list.push(monthKey(addMonths(now, -index)));
  }
  return list;
}

function debtSnapshot(debts: Debt[], accounts: Account[]) {
  const active = debts.filter((debt) => debt.isActive);
  const activeAccounts = accounts.filter((account) => account.isActive !== false);
  const overdraft = activeAccounts.reduce(
    (acc, account) => acc + Math.max(0, -account.balance),
    0,
  );
  const other = active
    .filter((debt) => debt.kind !== "OVERDRAFT")
    .reduce((acc, debt) => acc + (debt.payoffBalance ?? debt.outstandingBalance), 0);
  const balance = other + overdraft;
  const installments = active
    .filter((debt) => debt.kind !== "OVERDRAFT")
    .reduce((acc, debt) => acc + (debt.installmentAmount ?? 0), 0);
  const checkingBalance = activeAccounts.reduce((acc, account) => acc + account.balance, 0);
  return { balance, installments, other, checkingBalance };
}

function evaluateMonth(input: {
  income: number;
  expenses: number;
  freeCashFlow: number;
  savingsRate: number;
  debtBalance: number | null;
  debtPayments: number | null;
  investmentBalance: number | null;
  previous: EvolutionMonth | null;
  hasData: boolean;
  locale?: Locale;
}) {
  const locale = input.locale;
  if (!input.hasData) {
    return {
      score: 0,
      status: "ATENCAO" as EvolutionStatus,
      reasons: [tr(locale, "Sem dados suficientes neste mês.", "Not enough data for this month.")],
    };
  }

  let score = 0;
  const reasons: string[] = [];
  const { previous } = input;

  if (input.income > 0) {
    if (input.savingsRate >= 0.2) {
      score += 2;
      reasons.push(tr(locale, `Taxa de poupança saudável (${(input.savingsRate * 100).toFixed(1)}%).`, `Healthy savings rate (${(input.savingsRate * 100).toFixed(1)}%).`));
    } else if (input.savingsRate >= 0.1) {
      reasons.push(tr(locale, `Taxa de poupança moderada (${(input.savingsRate * 100).toFixed(1)}%).`, `Moderate savings rate (${(input.savingsRate * 100).toFixed(1)}%).`));
    } else {
      score -= 2;
      reasons.push(tr(locale, `Taxa de poupança baixa (${(input.savingsRate * 100).toFixed(1)}%).`, `Low savings rate (${(input.savingsRate * 100).toFixed(1)}%).`));
    }
  }

  if (input.freeCashFlow >= 0) {
    score += 1;
    reasons.push(tr(locale, "Fluxo de caixa livre positivo.", "Positive free cash flow."));
  } else {
    score -= 2;
    reasons.push(tr(locale, "Fluxo de caixa livre negativo.", "Negative free cash flow."));
  }

  if (previous && previous.hasData) {
    if (previous.income > 0) {
      const incomeChange = (input.income - previous.income) / previous.income;
      if (incomeChange >= 0.02) {
        score += 1;
        reasons.push(tr(locale, `Renda cresceu ${(incomeChange * 100).toFixed(1)}% vs. mês anterior.`, `Income grew ${(incomeChange * 100).toFixed(1)}% vs. previous month.`));
      } else if (incomeChange <= -0.05) {
        score -= 1;
        reasons.push(tr(locale, `Renda caiu ${(Math.abs(incomeChange) * 100).toFixed(1)}% vs. mês anterior.`, `Income fell ${(Math.abs(incomeChange) * 100).toFixed(1)}% vs. previous month.`));
      }
    }
    if (previous.expenses > 0) {
      const expenseChange = (input.expenses - previous.expenses) / previous.expenses;
      if (expenseChange >= 0.1) {
        score -= 1;
        reasons.push(tr(locale, `Despesas subiram ${(expenseChange * 100).toFixed(1)}% vs. mês anterior.`, `Expenses rose ${(expenseChange * 100).toFixed(1)}% vs. previous month.`));
      } else if (expenseChange <= 0) {
        score += 1;
        reasons.push(tr(locale, "Despesas estáveis ou menores que o mês anterior.", "Expenses stable or lower than the previous month."));
      }
    }
  }

  if (input.debtBalance !== null) {
    if (typeof previous?.debtBalance === "number") {
      if (input.debtBalance < previous.debtBalance) {
        score += 1;
        reasons.push(tr(locale, "Saldo devedor em queda.", "Debt balance decreasing."));
      } else if (input.debtBalance > previous.debtBalance) {
        score -= 2;
        reasons.push(tr(locale, "Saldo devedor aumentou.", "Debt balance increased."));
      }
    }
    if (input.income > 0 && input.debtPayments !== null) {
      const commitment = input.debtPayments / input.income;
      if (commitment > 0.5) {
        score -= 2;
        reasons.push(tr(locale, `Comprometimento da renda crítico (${(commitment * 100).toFixed(1)}%).`, `Critical income commitment (${(commitment * 100).toFixed(1)}%).`));
      } else if (commitment > 0.3) {
        reasons.push(tr(locale, `Comprometimento da renda em atenção (${(commitment * 100).toFixed(1)}%).`, `Income commitment on alert (${(commitment * 100).toFixed(1)}%).`));
      } else {
        score += 1;
        reasons.push(tr(locale, `Comprometimento da renda controlado (${(commitment * 100).toFixed(1)}%).`, `Controlled income commitment (${(commitment * 100).toFixed(1)}%).`));
      }
    }
  }

  if (input.investmentBalance !== null) {
    if (typeof previous?.investmentBalance === "number") {
      if (input.investmentBalance > previous.investmentBalance) {
        score += 1;
        reasons.push(tr(locale, "Saldo de investimentos crescendo.", "Investment balance growing."));
      } else if (input.investmentBalance < previous.investmentBalance) {
        score -= 1;
        reasons.push(tr(locale, "Saldo de investimentos caiu.", "Investment balance decreased."));
      }
    }
  }

  const status: EvolutionStatus = score >= 3 ? "SAUDAVEL" : score <= -2 ? "CRITICO" : "ATENCAO";
  return { score, status, reasons };
}

export function buildMonthlySeries(input: EvolutionInput): EvolutionMonth[] {
  const now = input.now ?? new Date();
  const count = Math.max(3, Math.min(24, input.months ?? DEFAULT_MONTHS));
  const keys = monthList(count, now);
  const snapshotMap = new Map(input.snapshots.map((snapshot) => [snapshot.month, snapshot]));
  const currentMonth = monthKey(now);
  const investmentsTotal = input.investments
    .filter((investment) => investment.isActive)
    .reduce((acc, investment) => acc + investment.currentValue, 0);
  const currentDebt = debtSnapshot(input.debts, input.accounts);

  const incomeByMonth = new Map<string, number>();
  const expensesByMonth = new Map<string, number>();
  const dataByMonth = new Map<string, boolean>();

  for (const transaction of input.transactions) {
    // Apenas INCOME/EXPENSE entram no fluxo; TRANSFER e REFUND são excluídos
    // para não duplicar pagamentos de fatura, parcelas reconciliadas ou estornos.
    if (transaction.type !== "INCOME" && transaction.type !== "EXPENSE") continue;
    // Lançamentos futuros/agendados não entram em snapshots históricos.
    if (isFutureTransaction(transaction.occurredAt, now)) continue;

    const key = monthKey(transaction.occurredAt);
    dataByMonth.set(key, true);
    if (transaction.type === "INCOME") {
      incomeByMonth.set(key, (incomeByMonth.get(key) ?? 0) + transaction.amount);
    } else {
      expensesByMonth.set(key, (expensesByMonth.get(key) ?? 0) + transaction.amount);
    }
  }

  const series: EvolutionMonth[] = [];

  for (const key of keys) {
    const snapshot = snapshotMap.get(key);
    const income = round(incomeByMonth.get(key) ?? 0);
    const expenses = round(expensesByMonth.get(key) ?? 0);
    const freeCashFlow = round(income - expenses);
    const savingsRate = income > 0 ? round(freeCashFlow / income, 6) : 0;
    const isCurrent = key === currentMonth;

    // Saldos históricos vêm exclusivamente de snapshots; nunca são inventados.
    const debtBalance = isCurrent
      ? round(currentDebt.balance)
      : snapshot?.debtBalance ?? null;
    const debtPayments = isCurrent
      ? round(currentDebt.installments)
      : snapshot?.debtPayments ?? null;
    const investmentBalance = isCurrent
      ? round(investmentsTotal)
      : snapshot?.investmentBalance ?? null;
    const netWorth = isCurrent
      ? round(
          currentDebt.checkingBalance +
            input.refundPocket +
            investmentsTotal -
            currentDebt.other,
        )
      : snapshot?.netWorth ?? null;
    const reserveMonths = isCurrent
      ? expenses > 0
        ? round(input.refundPocket / expenses, 2)
        : null
      : snapshot?.reserveMonths ?? null;

    const snapshotHasValues =
      Boolean(snapshot) &&
      ((snapshot?.income ?? 0) > 0 ||
        (snapshot?.expenses ?? 0) > 0 ||
        (snapshot?.debtBalance ?? 0) > 0 ||
        (snapshot?.investmentBalance ?? 0) > 0 ||
        (snapshot?.netWorth ?? 0) !== 0);

    const hasData =
      Boolean(dataByMonth.get(key)) ||
      snapshotHasValues ||
      (isCurrent && ((debtBalance ?? 0) > 0 || (investmentBalance ?? 0) > 0));
    const previous = series.length > 0 ? series[series.length - 1] : null;

    const evaluation = evaluateMonth({
      income,
      expenses,
      freeCashFlow,
      savingsRate,
      debtBalance,
      debtPayments,
      investmentBalance,
      previous,
      hasData,
      locale: input.locale,
    });

    const window = [previous, series[series.length - 2]].filter(
      (item): item is EvolutionMonth => Boolean(item?.hasData),
    );
    const averages3m =
      window.length > 0
        ? {
            income: round((income + window.reduce((acc, item) => acc + item.income, 0)) / (window.length + 1)),
            expenses: round(
              (expenses + window.reduce((acc, item) => acc + item.expenses, 0)) / (window.length + 1),
            ),
            freeCashFlow: round(
              (freeCashFlow + window.reduce((acc, item) => acc + item.freeCashFlow, 0)) /
                (window.length + 1),
            ),
          }
        : null;

    series.push({
      month: key,
      label: labelFor(key, input.locale),
      income,
      expenses,
      freeCashFlow,
      savingsRate,
      debtBalance,
      debtPayments,
      investmentBalance,
      netWorth,
      reserveMonths,
      hasData,
      hasSnapshot: Boolean(snapshot),
      score: evaluation.score,
      status: evaluation.status,
      reasons: evaluation.reasons,
      deltas: {
        income: delta(income, previous?.income ?? null),
        expenses: delta(expenses, previous?.expenses ?? null),
        freeCashFlow: delta(freeCashFlow, previous?.freeCashFlow ?? null),
        debtBalance: delta(debtBalance, previous?.debtBalance ?? null),
        investmentBalance: delta(investmentBalance, previous?.investmentBalance ?? null),
      },
      averages3m,
    });
  }

  return series;
}

function sumField(months: EvolutionMonth[], field: "income" | "expenses" | "freeCashFlow") {
  return round(months.reduce((acc, month) => acc + month[field], 0));
}

function comparisonFor(series: EvolutionMonth[], windowSize: number) {
  const usable = series.filter((month) => month.hasData);
  if (usable.length < 2) {
    return {
      income: { absolute: null, percent: null, direction: "none" as const },
      expenses: { absolute: null, percent: null, direction: "none" as const },
      freeCashFlow: { absolute: null, percent: null, direction: "none" as const },
    };
  }
  const currentWindow = usable.slice(-windowSize);
  const previousWindow = usable.slice(
    Math.max(0, usable.length - windowSize * 2),
    Math.max(0, usable.length - windowSize),
  );
  if (previousWindow.length === 0) {
    return {
      income: { absolute: null, percent: null, direction: "none" as const },
      expenses: { absolute: null, percent: null, direction: "none" as const },
      freeCashFlow: { absolute: null, percent: null, direction: "none" as const },
    };
  }
  return {
    income: delta(sumField(currentWindow, "income"), sumField(previousWindow, "income")),
    expenses: delta(sumField(currentWindow, "expenses"), sumField(previousWindow, "expenses")),
    freeCashFlow: delta(
      sumField(currentWindow, "freeCashFlow"),
      sumField(previousWindow, "freeCashFlow"),
    ),
  };
}

export function buildFinancialTips(input: {
  series: EvolutionMonth[];
  debts: Debt[];
  investments: Investment[];
  locale?: Locale;
}): FinancialTip[] {
  const locale = input.locale;
  const tips: FinancialTip[] = [];
  const withData = input.series.filter((month) => month.hasData);
  const current = withData.at(-1) ?? null;

  if (!current) {
    return [
      {
        id: "start-import",
        priority: "ALTA",
        category: "HABITO",
        title: tr(locale, "Importe seus documentos para começar", "Import your documents to get started"),
        description: tr(
          locale,
          "Com extratos, holerites e faturas importados, o app compara meses e gera dicas personalizadas.",
          "With statements, payslips and invoices imported, the app compares months and generates personalized tips.",
        ),
      },
      ...financialBestPracticesFor(locale).slice(0, 3),
    ];
  }

  if (current.savingsRate < 0.1 && current.income > 0) {
    tips.push({
      id: "low-savings",
      priority: "ALTA",
      category: "FLUXO",
      title: tr(locale, "Taxa de poupança abaixo de 10%", "Savings rate below 10%"),
      description: tr(
        locale,
        "Reduza despesas não essenciais ou aumente a renda para liberar fluxo. Meta inicial: guardar 10% a 20% do que entra.",
        "Reduce non-essential expenses or increase income to free up cash flow. Initial goal: save 10% to 20% of what comes in.",
      ),
    });
  }

  if (current.debtPayments !== null && current.income > 0) {
    const commitment = current.debtPayments / current.income;
    if (commitment > 0.3) {
      tips.push({
        id: "debt-commitment",
        priority: commitment > 0.5 ? "ALTA" : "MEDIA",
        category: "DIVIDA",
        title: tr(locale, `Comprometimento da renda em ${(commitment * 100).toFixed(0)}%`, `Income commitment at ${(commitment * 100).toFixed(0)}%`),
        description: tr(
          locale,
          "Acima de 30% é sinal de alerta. Evite novas dívidas e priorize as linhas com maior CET.",
          "Above 30% is a warning sign. Avoid new debt and prioritize the lines with the highest CET.",
        ),
      });
    }
  }

  const toxic = input.debts.filter(
    (debt) => debt.isActive && (debt.cetMonthly ?? debt.monthlyRate) >= 0.05,
  );
  if (toxic.length > 0) {
    tips.push({
      id: "toxic-debt",
      priority: "ALTA",
      category: "DIVIDA",
      title: tr(locale, "Dívida com CET acima de 5% a.m.", "Debt with CET above 5% per month"),
      description: tr(
        locale,
        "Cheque especial e rotativo de cartão custam caro. Priorize quitação ou troca por crédito mais barato antes de investir.",
        "Overdraft and credit card revolving credit are expensive. Prioritize paying off or swapping for cheaper credit before investing.",
      ),
    });
  }

  if (current.reserveMonths !== null && current.reserveMonths < 3) {
    tips.push({
      id: "low-reserve",
      priority: "ALTA",
      category: "RESERVA",
      title: tr(locale, "Reserva de emergência abaixo de 3 meses", "Emergency reserve below 3 months"),
      description: tr(
        locale,
        "Direcione o excedente para liquidez diária até cobrir 3 a 6 meses de despesas essenciais.",
        "Direct the surplus to daily liquidity until covering 3 to 6 months of essential expenses.",
      ),
    });
  } else if (current.reserveMonths !== null && current.reserveMonths < 6) {
    tips.push({
      id: "reserve-progress",
      priority: "MEDIA",
      category: "RESERVA",
      title: tr(locale, "Reserva em construção", "Reserve in progress"),
      description: tr(
        locale,
        "Você já tem algum colchão. Continue aportando até completar 6 meses de despesas.",
        "You already have some cushion. Keep contributing until you complete 6 months of expenses.",
      ),
    });
  }

  if (input.investments.length === 0) {
    tips.push({
      id: "no-investments",
      priority: "MEDIA",
      category: "INVESTIMENTO",
      title: tr(locale, "Nenhum investimento registrado", "No investments registered"),
      description: tr(
        locale,
        "Cadastre suas posições em Investimentos para acompanhar a evolução do patrimônio mês a mês.",
        "Add your positions in Investments to track net worth evolution month by month.",
      ),
    });
  } else {
    const lastThree = withData.slice(-3);
    if (
      lastThree.length === 3 &&
      lastThree.every(
        (month, index) =>
          index === 0 ||
          (month.investmentBalance !== null &&
            lastThree[index - 1].investmentBalance !== null &&
            month.investmentBalance <= lastThree[index - 1].investmentBalance!),
      )
    ) {
      tips.push({
        id: "stagnant-investments",
        priority: "MEDIA",
        category: "INVESTIMENTO",
        title: tr(locale, "Investimentos estagnados há 3 meses", "Investments stagnant for 3 months"),
        description: tr(
          locale,
          "Revise os aportes mensais e considere automatizar uma contribuição fixa assim que receber a renda.",
          "Review monthly contributions and consider automating a fixed contribution as soon as you receive income.",
        ),
      });
    }
  }

  const lastThreeExpenses = withData.slice(-3).map((month) => month.expenses);
  if (
    lastThreeExpenses.length === 3 &&
    lastThreeExpenses[0] < lastThreeExpenses[1] &&
    lastThreeExpenses[1] < lastThreeExpenses[2]
  ) {
    tips.push({
      id: "rising-expenses",
      priority: "MEDIA",
      category: "FLUXO",
      title: tr(locale, "Despesas subindo há 3 meses", "Expenses rising for 3 months"),
      description: tr(
        locale,
        "Revise assinaturas, alimentação fora e compras parceladas. Pequenos cortes recorrentes têm efeito composto.",
        "Review subscriptions, dining out and installment purchases. Small recurring cuts have a compounding effect.",
      ),
    });
  }

  const seen = new Set(tips.map((tip) => tip.id));
  for (const practice of financialBestPracticesFor(locale)) {
    if (tips.length >= 6) break;
    if (seen.has(practice.id)) continue;
    tips.push(practice);
    seen.add(practice.id);
  }

  return tips.slice(0, 8);
}

export function buildEvolutionReport(input: EvolutionInput): EvolutionReport {
  const series = buildMonthlySeries(input);
  const usable = series.filter((month) => month.hasData);
  const current = usable.at(-1) ?? null;
  const recent = usable.slice(-3);
  const averageScore =
    recent.length > 0 ? recent.reduce((acc, month) => acc + month.score, 0) / recent.length : 0;
  const overallStatus: EvolutionStatus =
    averageScore >= 3 ? "SAUDAVEL" : averageScore <= -2 ? "CRITICO" : "ATENCAO";

  const locale = input.locale;
  const overallReasons = current
    ? [...current.reasons]
    : [tr(locale, "Sem dados suficientes para avaliar.", "Not enough data to evaluate.")];
  if (recent.length >= 2) {
    const first = recent[0];
    const last = recent[recent.length - 1];
    if (last.freeCashFlow > first.freeCashFlow) {
      overallReasons.push(tr(locale, "Fluxo livre em melhora no trimestre.", "Free cash flow improving over the quarter."));
    } else if (last.freeCashFlow < first.freeCashFlow) {
      overallReasons.push(tr(locale, "Fluxo livre em piora no trimestre.", "Free cash flow worsening over the quarter."));
    }
  }

  return {
    months: series,
    current,
    overall: {
      status: overallStatus,
      score: round(averageScore, 2),
      reasons: overallReasons,
    },
    comparisons: {
      last3: comparisonFor(series, 3),
      last12: comparisonFor(series, 12),
    },
    tips: buildFinancialTips({
      series,
      debts: input.debts,
      investments: input.investments,
      locale,
    }),
    generatedAt: new Date().toISOString(),
  };
}
