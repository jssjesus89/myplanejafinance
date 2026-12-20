import type {
  Account,
  ClassifiedDebt,
  Debt,
  DebtClassificationLevel,
  DebtClassificationResult,
  DebtKind,
} from "@/lib/types";
import type { Locale } from "@/lib/i18n/config";

export const DEBT_LEVELS: Record<
  DebtClassificationLevel,
  { label: string; classification: string; min: number; max: number }
> = {
  1: {
    label: "Nível 1 — Dívida Tóxica / Crítica",
    classification: "Cheque especial e rotativo de cartão",
    min: 0.05,
    max: Number.POSITIVE_INFINITY,
  },
  2: {
    label: "Nível 2 — Dívida Onerosa / Sem Garantia Real",
    classification: "Empréstimos pessoais e consignados",
    min: 0.019,
    max: 0.05,
  },
  3: {
    label: "Nível 3 — Dívida Estrutural / Garantia Real",
    classification: "Financiamento veicular",
    min: 0.01,
    max: 0.019,
  },
  4: {
    label: "Nível 4 — Dívida Patrimonial / Longo Prazo",
    classification: "Financiamento imobiliário",
    min: 0,
    max: 0.01,
  },
};

export const DEBT_LEVELS_EN: typeof DEBT_LEVELS = {
  1: {
    label: "Level 1 — Toxic / Critical Debt",
    classification: "Overdraft and credit card revolving credit",
    min: 0.05,
    max: Number.POSITIVE_INFINITY,
  },
  2: {
    label: "Level 2 — Costly / Unsecured Debt",
    classification: "Personal and payroll loans",
    min: 0.019,
    max: 0.05,
  },
  3: {
    label: "Level 3 — Structural / Secured Debt",
    classification: "Vehicle financing",
    min: 0.01,
    max: 0.019,
  },
  4: {
    label: "Level 4 — Wealth / Long-Term Debt",
    classification: "Real estate financing",
    min: 0,
    max: 0.01,
  },
};

export function debtLevelsFor(locale?: Locale) {
  return locale === "en-US" ? DEBT_LEVELS_EN : DEBT_LEVELS;
}

export function annualFromMonthly(monthlyRate: number) {
  return Math.pow(1 + Math.max(0, monthlyRate), 12) - 1;
}

/**
 * Cortes do classificador:
 *  N1: CET > 5,0% a.m.
 *  N2: 1,9% < CET ≤ 5,0% a.m.
 *  N3: 1,0% ≤ CET ≤ 1,9% a.m.
 *  N4: CET < 1,0% a.m.
 */
export function levelForRate(cetMonthly: number): DebtClassificationLevel {
  if (cetMonthly > 0.05) return 1;
  if (cetMonthly > 0.019) return 2;
  if (cetMonthly >= 0.01) return 3;
  return 4;
}

function schedule(input: {
  balance: number;
  monthlyRate: number;
  installment: number;
  extraMonthly?: number;
  maxMonths?: number;
}) {
  let balance = Math.max(0, input.balance);
  const rate = Math.max(0, input.monthlyRate);
  const payment = Math.max(0, input.installment + (input.extraMonthly ?? 0));
  const maxMonths = input.maxMonths ?? 360;
  let totalInterest = 0;
  let months = 0;

  while (balance > 0.01 && months < maxMonths) {
    const interest = balance * rate;
    totalInterest += interest;
    balance = balance + interest - payment;
    months += 1;
    if (balance <= 0.01) {
      balance = 0;
      break;
    }
    if (payment <= 0) {
      months = maxMonths;
      break;
    }
  }

  return { months, totalInterest: Number(totalInterest.toFixed(2)) };
}

function inverseAmortization(input: {
  balance: number;
  monthlyRate: number;
  installment: number;
  remainingMonths: number;
}) {
  const extraMonthly = Math.max(
    50,
    Math.round(Math.max(input.installment * 0.1, input.balance * 0.01)),
  );
  const baseline = schedule({
    balance: input.balance,
    monthlyRate: input.monthlyRate,
    installment: input.installment,
    maxMonths: input.remainingMonths,
  });
  const accelerated = schedule({
    balance: input.balance,
    monthlyRate: input.monthlyRate,
    installment: input.installment,
    extraMonthly,
    maxMonths: input.remainingMonths,
  });

  return {
    extraMonthly,
    monthsSaved: Math.max(0, baseline.months - accelerated.months),
    interestSaved: Number(Math.max(0, baseline.totalInterest - accelerated.totalInterest).toFixed(2)),
    lastInstallmentsRemoved: Math.max(0, baseline.months - accelerated.months),
  };
}

const KIND_LABELS: Record<DebtKind, string> = {
  OVERDRAFT: "Cheque especial",
  VEHICLE: "Financiamento veicular",
  PAYROLL_LOAN: "Consignado",
  CREDIT_CARD: "Cartão de crédito",
  REAL_ESTATE: "Financiamento imobiliário",
  OTHER: "Empréstimo / outra dívida",
};

export const KIND_LABELS_EN: Record<DebtKind, string> = {
  OVERDRAFT: "Overdraft",
  VEHICLE: "Vehicle financing",
  PAYROLL_LOAN: "Payroll loan",
  CREDIT_CARD: "Credit card",
  REAL_ESTATE: "Real estate financing",
  OTHER: "Loan / other debt",
};

export function debtKindLabelsFor(locale?: Locale): Record<DebtKind, string> {
  return locale === "en-US" ? KIND_LABELS_EN : KIND_LABELS;
}

function recommendationsFor(
  level: DebtClassificationLevel,
  item: {
    monthlyRate: number;
    cdiNetMonthly: number;
    spreadMonthly: number;
    installmentAmount: number;
    secured: boolean;
    hasPrestamista: boolean;
    inverse: { extraMonthly: number; monthsSaved: number; interestSaved: number };
  },
  locale?: Locale,
) {
  const en = locale === "en-US";
  const recommendations: string[] = [];
  const alerts: string[] = [];

  if (level === 1) {
    recommendations.push(
      en
        ? "Top priority: direct all free cash flow to pay off this debt before any investment."
        : "Prioridade zero: direcione todo o caixa livre para zerar esta dívida antes de qualquer investimento.",
    );
    recommendations.push(
      en
        ? "Negotiate installments or portability to a rate below 2% per month; revolving interest consumes the principal."
        : "Negocie parcelamento ou portabilidade para uma taxa abaixo de 2% a.m.; juros rotativos consomem o principal.",
    );
    alerts.push(
      en
        ? "Destructive financial cost: the balance grows faster than amortization."
        : "Custo financeiro destrutivo: o saldo cresce mais rápido do que a amortização.",
    );
  }

  if (level === 2) {
    recommendations.push(
      en
        ? "Evaluate consolidation/portability to reduce the CET and compare with net CDI."
        : "Avalie consolidação/portabilidade para reduzir o CET e comparar com o CDI líquido.",
    );
    recommendations.push(
      en
        ? "Request the contract breakdown and try to remove bundled insurance that increases the effective cost."
        : "Peça a discriminação do contrato e tente remover seguros embutidos que encarecem o custo efetivo.",
    );
    if (item.hasPrestamista) {
      alerts.push(
        en
          ? "Possible bundled credit insurance increasing the contract cost."
          : "Possível seguro prestamista embutido encarecendo o contrato.",
      );
    }
  }

  if (level === 3) {
    recommendations.push(
      en
        ? "Do not refinance this contract with more expensive credit (card/payroll loan): the collateral already protects the rate."
        : "Não refinancie este contrato com crédito mais caro (cartão/consignado): a garantia real já protege a taxa.",
    );
    recommendations.push(
      en
        ? `Inverse amortization: contribute ${item.inverse.extraMonthly.toFixed(2)}/month to the last installments to reduce ${item.inverse.monthsSaved} month(s) and save ${item.inverse.interestSaved.toFixed(2)} in interest.`
        : `Amortização inversa: aporte ${item.inverse.extraMonthly.toFixed(2)}/mês nas últimas parcelas para reduzir ${item.inverse.monthsSaved} mês(es) e economizar ${item.inverse.interestSaved.toFixed(2)} em juros.`,
    );
    if (item.secured) {
      recommendations.push(
        en
          ? "Use early payoff only if the discount exceeds the net CDI yield."
          : "Use a quitação antecipada apenas se o desconto superar o rendimento líquido do CDI.",
      );
    }
  }

  if (level === 4) {
    if (item.spreadMonthly > 0) {
      recommendations.push(
        en
          ? `The CET exceeds net CDI by ${(item.spreadMonthly * 100).toFixed(2)} p.p. per month; amortizing is still the best “investment”.`
          : `O CET supera o CDI líquido em ${(item.spreadMonthly * 100).toFixed(2)} p.p. a.m.; amortizar ainda é o melhor “investimento”.`,
      );
    } else {
      recommendations.push(
        en
          ? "CET below net CDI: keep the contract and prioritize the emergency reserve and diversification."
          : "CET abaixo do CDI líquido: mantenha o contrato e priorize a reserva de emergência e a diversificação.",
      );
    }
    recommendations.push(
      en
        ? "Compare SAC and PRICE: with SAC the principal falls faster and reduces long-term interest."
        : "Compare SAC e PRICE: no SAC o principal cai mais rápido e reduz juros no longo prazo.",
    );
  }

  if (item.installmentAmount <= 0) {
    alerts.push(
      en
        ? "Installment not provided: income commitment calculated from interest only."
        : "Parcela não informada: comprometimento da renda calculado apenas pelos juros.",
    );
  }

  return { recommendations, alerts };
}

export function classifyDebt(input: {
  debt: Debt;
  monthlyIncome: number;
  cdiMonthly: number;
  cdiAnnual?: number;
  origin?: "ACCOUNT" | "DEBT" | "IMPORT";
  locale?: Locale;
}): ClassifiedDebt {
  const { debt } = input;
  const cetMonthly = Math.max(0, debt.cetMonthly ?? debt.monthlyRate);
  const cetAnnual = Math.max(0, debt.cetAnnual ?? annualFromMonthly(cetMonthly));
  const cdiNetMonthly = Math.max(0, input.cdiMonthly * 0.85);
  const cdiNetAnnual =
    input.cdiAnnual !== undefined
      ? input.cdiAnnual * 0.85
      : annualFromMonthly(cdiNetMonthly);

  const presentBalance = Math.max(0, debt.payoffBalance ?? debt.outstandingBalance);
  const futureBalance = Math.max(0, debt.onTimeBalance ?? debt.outstandingBalance);
  const installmentAmount = Math.max(0, debt.installmentAmount ?? 0);
  const remainingMonths =
    debt.totalInstallments !== null
      ? Math.max(1, debt.totalInstallments - debt.paidInstallments)
      : 360;

  const inverse = inverseAmortization({
    balance: presentBalance,
    monthlyRate: cetMonthly,
    installment: installmentAmount,
    remainingMonths,
  });

  const level = levelForRate(cetMonthly);
  const levelMeta = debtLevelsFor(input.locale)[level];
  const secured = debt.kind === "VEHICLE" || debt.kind === "REAL_ESTATE";
  const hasPrestamista =
    debt.hasPrestamista ?? /prestamista|prote[cç][aã]o/i.test(debt.name ?? "");

  const spreadMonthly = cetMonthly - cdiNetMonthly;
  const spreadAnnual = cetAnnual - cdiNetAnnual;

  const { recommendations, alerts } = recommendationsFor(
    level,
    {
      monthlyRate: cetMonthly,
      cdiNetMonthly,
      spreadMonthly,
      installmentAmount,
      secured,
      hasPrestamista,
      inverse: {
        extraMonthly: inverse.extraMonthly,
        monthsSaved: inverse.monthsSaved,
        interestSaved: inverse.interestSaved,
      },
    },
    input.locale,
  );

  if (input.monthlyIncome > 0 && installmentAmount / input.monthlyIncome > 0.3) {
    alerts.push(
      input.locale === "en-US"
        ? "Income commitment above 30%: high risk of insolvency."
        : "Comprometimento da renda acima de 30%: risco elevado de insolvência.",
    );
  }

  return {
    id: debt.id,
    name: debt.name,
    kind: debt.kind,
    origin: input.origin ?? "DEBT",
    balance: presentBalance,
    presentBalance,
    futureBalance,
    installmentAmount,
    monthlyRate: cetMonthly,
    annualRate: cetAnnual,
    cetMonthly,
    cetAnnual,
    cdiNetMonthly,
    spreadMonthly,
    spreadAnnual,
    level,
    levelLabel: levelMeta.label,
    classification: levelMeta.classification,
    incomeCommitment: input.monthlyIncome > 0 ? installmentAmount / input.monthlyIncome : 0,
    monthlyInterestCost: Number((presentBalance * cetMonthly).toFixed(2)),
    avalancheOrder: 0,
    payoffSavings: Number(Math.max(0, futureBalance - presentBalance).toFixed(2)),
    inverseAmortization: inverse,
    secured,
    hasPrestamista,
    recommendations,
    alerts,
  };
}

function overdraftDebt(account: Account, locale?: Locale): Debt | null {
  if (account.balance >= 0) return null;
  const balance = Math.abs(account.balance);
  const rate = account.monthlyRate > 0 ? account.monthlyRate : 0.08;
  return {
    id: `account:${account.id}`,
    name: locale === "en-US" ? `Checking overdraft — ${account.name}` : `Cheque especial — ${account.name}`,
    kind: "OVERDRAFT",
    outstandingBalance: balance,
    payoffBalance: balance,
    onTimeBalance: balance,
    installmentAmount: Number((balance * rate).toFixed(2)),
    monthlyRate: rate,
    totalInstallments: null,
    paidInstallments: 0,
    creditLimit: account.overdraftLimit,
    isActive: true,
  };
}

export function classifyDebts(input: {
  accounts: Account[];
  debts: Debt[];
  extraDebts?: Debt[];
  monthlyIncome: number;
  cdiMonthly: number;
  cdiAnnual?: number;
  locale?: Locale;
}): DebtClassificationResult {
  const accountDebts = input.accounts
    .filter((account) => account.isActive !== false)
    .map((account) => overdraftDebt(account, input.locale))
    .filter((debt): debt is Debt => debt !== null);

  const allDebts: Array<{ debt: Debt; origin: "ACCOUNT" | "DEBT" | "IMPORT" }> = [
    ...accountDebts.map((debt) => ({ debt, origin: "ACCOUNT" as const })),
    ...input.debts
      .filter((debt) => debt.isActive)
      .map((debt) => ({ debt, origin: "DEBT" as const })),
    ...(input.extraDebts ?? [])
      .filter((debt) => debt.isActive)
      .map((debt) => ({ debt, origin: "IMPORT" as const })),
  ];

  const items = allDebts
    .map(({ debt, origin }) =>
      classifyDebt({
        debt,
        monthlyIncome: input.monthlyIncome,
        cdiMonthly: input.cdiMonthly,
        cdiAnnual: input.cdiAnnual,
        origin,
        locale: input.locale,
      }),
    )
    .sort((a, b) => b.cetMonthly - a.cetMonthly || b.balance - a.balance)
    .map((item, index) => ({ ...item, avalancheOrder: index + 1 }));

  const totalBalance = items.reduce((acc, item) => acc + item.balance, 0);
  const totalPresent = items.reduce((acc, item) => acc + item.presentBalance, 0);
  const totalFuture = items.reduce((acc, item) => acc + item.futureBalance, 0);
  const totalMonthlyInterest = items.reduce((acc, item) => acc + item.monthlyInterestCost, 0);
  const toxics = items.filter((item) => item.level === 1);

  const weightedMonthlyRate =
    totalBalance > 0
      ? items.reduce((acc, item) => acc + item.cetMonthly * item.balance, 0) / totalBalance
      : 0;

  return {
    items,
    avalanche: [...items].sort((a, b) => a.avalancheOrder - b.avalancheOrder),
    totals: {
      totalBalance: Number(totalBalance.toFixed(2)),
      totalPresent: Number(totalPresent.toFixed(2)),
      totalFuture: Number(totalFuture.toFixed(2)),
      totalMonthlyInterest: Number(totalMonthlyInterest.toFixed(2)),
      toxicsBalance: Number(toxics.reduce((acc, item) => acc + item.balance, 0).toFixed(2)),
      toxicMonthlyInterest: Number(toxics.reduce((acc, item) => acc + item.monthlyInterestCost, 0).toFixed(2)),
      weightedMonthlyRate: Number(weightedMonthlyRate.toFixed(6)),
      totalIncomeCommitment: Number(
        items.reduce((acc, item) => acc + item.incomeCommitment, 0).toFixed(4),
      ),
    },
    cdiNetMonthly: Number((Math.max(0, input.cdiMonthly) * 0.85).toFixed(6)),
    cdiNetAnnual: Number(
      (input.cdiAnnual !== undefined
        ? input.cdiAnnual * 0.85
        : annualFromMonthly(Math.max(0, input.cdiMonthly) * 0.85)
      ).toFixed(6),
    ),
  };
}

export { KIND_LABELS };
