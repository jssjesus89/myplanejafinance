/**
 * Motor client-side de simulações financeiras (100% em memória).
 *
 * Não realiza requisições, não persiste dados e não recebe PII: apenas números
 * agregados já projetados em DTOs estritos.
 */
import { effectiveTransactionScope } from "@/lib/finance/scope";
import {
  normalizeZero,
  round2,
  toFiniteNumber,
} from "@/lib/finance/normalize-index";
import type { Transaction } from "@/lib/types";

const EPSILON = 0.005;
const MAX_SIMULATION_MONTHS = 600;

function clampRate(rate: number): number {
  return Math.min(1, Math.max(0, toFiniteNumber(rate, 0)));
}

function addMonths(date: Date, months: number): string {
  const next = new Date(date.getTime());
  const day = next.getUTCDate();
  next.setUTCDate(1);
  next.setUTCMonth(next.getUTCMonth() + Math.max(0, Math.round(months)));
  const lastDay = new Date(Date.UTC(next.getUTCFullYear(), next.getUTCMonth() + 1, 0)).getUTCDate();
  next.setUTCDate(Math.min(day, lastDay));
  return next.toISOString();
}

export function monthKeyFromDate(date: Date): string {
  return `${date.getUTCFullYear()}-${String(date.getUTCMonth() + 1).padStart(2, "0")}`;
}

export function payoffDateFromMonths(now: Date, months: number | null): string | null {
  if (months === null || !Number.isFinite(months) || months < 0) return null;
  if (months === 0) return now.toISOString();
  return addMonths(now, months);
}

/**
 * Simula a quitação de uma dívida única (juros compostos mensais, pagamento
 * fixo). Retorna `months: null` quando o pagamento não cobre nem os juros.
 */
export function simulateDebtPayoff(input: {
  balance: number;
  monthlyRate: number;
  installment: number;
  extraMonthly?: number;
  maxMonths?: number;
}): { months: number | null; totalInterest: number; totalPaid: number } {
  let balance = Math.max(0, toFiniteNumber(input.balance, 0));
  const rate = clampRate(input.monthlyRate);
  const payment = Math.max(0, toFiniteNumber(input.installment, 0)) +
    Math.max(0, toFiniteNumber(input.extraMonthly, 0));
  const maxMonths = Math.max(1, Math.min(MAX_SIMULATION_MONTHS, input.maxMonths ?? MAX_SIMULATION_MONTHS));
  if (balance < EPSILON) return { months: 0, totalInterest: 0, totalPaid: 0 };
  if (payment < EPSILON) return { months: null, totalInterest: 0, totalPaid: 0 };
  if (payment <= balance * rate + EPSILON) {
    return { months: null, totalInterest: 0, totalPaid: 0 };
  }

  let totalInterest = 0;
  let totalPaid = 0;
  for (let month = 1; month <= maxMonths; month += 1) {
    const interest = balance * rate;
    totalInterest += interest;
    const owed = balance + interest;
    const paid = Math.min(payment, owed);
    totalPaid += paid;
    balance = owed - paid;
    if (balance < EPSILON) {
      return {
        months: month,
        totalInterest: normalizeZero(round2(totalInterest)),
        totalPaid: normalizeZero(round2(totalPaid)),
      };
    }
  }
  return {
    months: null,
    totalInterest: normalizeZero(round2(totalInterest)),
    totalPaid: normalizeZero(round2(totalPaid)),
  };
}

export type ScenarioDebtInput = {
  id: string;
  label?: string;
  balance: number;
  monthlyRate: number;
  installment: number;
};

export type AvalancheResult = {
  months: number | null;
  totalInterest: number;
  totalPaid: number;
  schedule: number[];
};

/**
 * Método Avalanche: todos os pagamentos mínimos são mantidos e o excedente
 * (`extraMonthly`) é direcionado à dívida de maior taxa; ao quitar uma dívida,
 * sua parcela é redirecionada para a próxima (bola de neve de pagamentos).
 */
export function simulateAvalanche(input: {
  debts: ScenarioDebtInput[];
  extraMonthly?: number;
  maxMonths?: number;
  newMonthlyDebt?: number;
  newDebtRate?: number;
}): AvalancheResult {
  const debts = input.debts
    .map((debt) => ({
      balance: Math.max(0, toFiniteNumber(debt.balance, 0)),
      monthlyRate: clampRate(debt.monthlyRate),
      installment: Math.max(0, toFiniteNumber(debt.installment, 0)),
    }))
    .filter((debt) => debt.balance >= EPSILON);
  const maxMonths = Math.max(1, Math.min(MAX_SIMULATION_MONTHS, input.maxMonths ?? MAX_SIMULATION_MONTHS));
  const extra = Math.max(0, toFiniteNumber(input.extraMonthly, 0));
  const newMonthlyDebt = Math.max(0, toFiniteNumber(input.newMonthlyDebt, 0));
  const newDebtRate = clampRate(input.newDebtRate ?? 0);
  let newDebtBalance = 0;

  if (debts.length === 0) {
    return { months: 0, totalInterest: 0, totalPaid: 0, schedule: [0] };
  }

  let totalInterest = 0;
  let totalPaid = 0;
  const schedule: number[] = [
    normalizeZero(round2(debts.reduce((acc, debt) => acc + debt.balance, 0))),
  ];

  for (let month = 1; month <= maxMonths; month += 1) {
    let pool = extra;
    // Juros do mês + parcelas mínimas.
    for (const debt of debts) {
      if (debt.balance < EPSILON) continue;
      const interest = debt.balance * debt.monthlyRate;
      debt.balance += interest;
      totalInterest += interest;
      const paid = Math.min(debt.installment, debt.balance);
      debt.balance -= paid;
      totalPaid += paid;
      pool += debt.installment - paid; // sobra da parcela quando a dívida zera
    }

    // Novo débito mensal (ex.: novas parcelas do cartão) no saldo consolidado.
    if (newMonthlyDebt > 0) {
      newDebtBalance += newMonthlyDebt;
    }

    // Ordena por maior taxa para direcionar o excedente (Avalanche).
    const ordered = [...debts].sort((a, b) => b.monthlyRate - a.monthlyRate);
    for (const debt of ordered) {
      if (pool < EPSILON) break;
      if (debt.balance < EPSILON) continue;
      const paid = Math.min(pool, debt.balance);
      debt.balance -= paid;
      pool -= paid;
      totalPaid += paid;
    }

    const remainingDebt = debts.reduce((acc, debt) => acc + Math.max(0, debt.balance), 0);
    if (newDebtBalance > EPSILON) {
      const interest = newDebtBalance * newDebtRate;
      newDebtBalance += interest;
      totalInterest += interest;
      // Excedente restante também abate o novo débito.
      if (pool >= EPSILON) {
        const paid = Math.min(pool, newDebtBalance);
        newDebtBalance -= paid;
        pool -= paid;
        totalPaid += paid;
      }
    }

    const totalRemaining = remainingDebt + newDebtBalance;
    schedule.push(normalizeZero(round2(totalRemaining)));
    if (totalRemaining < EPSILON) {
      return {
        months: month,
        totalInterest: normalizeZero(round2(totalInterest)),
        totalPaid: normalizeZero(round2(totalPaid)),
        schedule,
      };
    }
  }

  return {
    months: null,
    totalInterest: normalizeZero(round2(totalInterest)),
    totalPaid: normalizeZero(round2(totalPaid)),
    schedule,
  };
}

export type ScenarioSandboxInput = {
  debts: ScenarioDebtInput[];
  monthlyIncome: number;
  monthlyExpenses: number;
  recurringNonEssential: number;
  variableExpenses: number;
  newInstallmentMonthly: number;
  newInstallmentRate?: number;
  extraDebtPayment: number;
  recurringCutPercent: number;
  variableCutPercent: number;
  freezeNewInstallments: boolean;
  horizonMonths?: number;
  maxMonths?: number;
  now?: Date;
};

export type ScenarioSandboxResult = {
  baselineMonths: number | null;
  optimizedMonths: number | null;
  monthsSaved: number;
  interestSaved: number;
  baselineInterest: number;
  optimizedInterest: number;
  monthlyFreedCash: number;
  freedomDate: string | null;
  series: Array<{
    monthIndex: number;
    month: string;
    baselineDebt: number;
    optimizedDebt: number;
  }>;
};

/**
 * Simula "Trajetória Atual" vs "Trajetória Otimizada" aplicando:
 * - aporte extra mensal em dívidas (Avalanche),
 * - corte percentual em despesas recorrentes não essenciais,
 * - corte percentual em gastos variáveis,
 * - congelamento de novas parcelas do cartão (zera o novo débito mensal).
 */
export function simulateScenario(input: ScenarioSandboxInput): ScenarioSandboxResult {
  const recurring = Math.max(0, toFiniteNumber(input.recurringNonEssential, 0));
  const variable = Math.max(0, toFiniteNumber(input.variableExpenses, 0));
  const recurringCut = Math.min(100, Math.max(0, toFiniteNumber(input.recurringCutPercent, 0)));
  const variableCut = Math.min(100, Math.max(0, toFiniteNumber(input.variableCutPercent, 0)));
  const extra = Math.max(0, toFiniteNumber(input.extraDebtPayment, 0));
  const newInstallmentMonthly = Math.max(0, toFiniteNumber(input.newInstallmentMonthly, 0));
  const newInstallmentRate = clampRate(input.newInstallmentRate ?? 0.0399);
  const horizon = Math.max(1, Math.min(60, Math.round(input.horizonMonths ?? 24)));
  const maxMonths = Math.max(1, Math.min(MAX_SIMULATION_MONTHS, input.maxMonths ?? 360));
  const now = input.now ?? new Date();

  const freedRecurring = recurring * (recurringCut / 100);
  const freedVariable = variable * (variableCut / 100);
  const monthlyFreedCash = normalizeZero(round2(freedRecurring + freedVariable));
  const optimizedExtra = extra + monthlyFreedCash;

  const baseline = simulateAvalanche({
    debts: input.debts,
    extraMonthly: 0,
    maxMonths,
    newMonthlyDebt: newInstallmentMonthly,
    newDebtRate: newInstallmentRate,
  });
  const optimized = simulateAvalanche({
    debts: input.debts,
    extraMonthly: optimizedExtra,
    maxMonths,
    newMonthlyDebt: input.freezeNewInstallments ? 0 : newInstallmentMonthly,
    newDebtRate: newInstallmentRate,
  });

  const baselineMonths = baseline.months;
  const optimizedMonths = optimized.months;
  const baselineComparable = baselineMonths ?? maxMonths;
  const optimizedComparable = optimizedMonths ?? maxMonths;
  const monthsSaved = Math.max(0, baselineComparable - optimizedComparable);
  const interestSaved = normalizeZero(round2(baseline.totalInterest - optimized.totalInterest));

  const series = Array.from({ length: horizon }, (_, index) => {
    const monthOffset = index + 1;
    const date = new Date(now.getTime());
    const month = monthKeyFromDate(
      new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth() + monthOffset, 1)),
    );
    return {
      monthIndex: monthOffset,
      month,
      baselineDebt: normalizeZero(round2(baseline.schedule[monthOffset] ?? baseline.schedule.at(-1) ?? 0)),
      optimizedDebt: normalizeZero(round2(optimized.schedule[monthOffset] ?? optimized.schedule.at(-1) ?? 0)),
    };
  });

  // Mantém a série visualmente honesta: se uma trajetória já zerou, permanece 0.
  for (let i = 0; i < series.length; i += 1) {
    if (baselineMonths !== null && i + 1 > baselineMonths) series[i].baselineDebt = 0;
    if (optimizedMonths !== null && i + 1 > optimizedMonths) series[i].optimizedDebt = 0;
  }

  return {
    baselineMonths,
    optimizedMonths,
    monthsSaved,
    interestSaved,
    baselineInterest: baseline.totalInterest,
    optimizedInterest: optimized.totalInterest,
    monthlyFreedCash,
    freedomDate: payoffDateFromMonths(now, optimizedMonths),
    series,
  };
}

/* -------------------------------------------------------------------------- */
/* Túnel de Alívio dos Parcelamentos                                          */
/* -------------------------------------------------------------------------- */

export type InstallmentSource = {
  id: string;
  label: string;
  categoryLabel: string;
  categoryColor?: string;
  kind: "CARD" | "DEBT";
  /** Parcela atual (ex.: 3) e total (ex.: 10). */
  current: number;
  total: number;
  /** Valor de cada parcela mensal. */
  amount: number;
};

export type InstallmentProjectionMonth = {
  monthIndex: number;
  month: string;
  total: number;
  cliff: boolean;
  freedAmount: number;
  items: Array<{
    id: string;
    label: string;
    categoryLabel: string;
    categoryColor: string;
    kind: "CARD" | "DEBT";
    installmentCurrent: number;
    installmentTotal: number;
    amount: number;
  }>;
};

export type InstallmentProjection = {
  months: InstallmentProjectionMonth[];
  cliffs: Array<{ monthIndex: number; month: string; freedAmount: number }>;
  totalCommitted: number;
  peakMonth: string | null;
  peakAmount: number;
};

/**
 * Projeta os próximos 1–24 meses de parcelas e identifica os "penhascos de
 * alívio" (meses em que parcelas terminam e liberam fluxo de caixa).
 */
export function buildInstallmentCliff(input: {
  sources: InstallmentSource[];
  now?: Date;
  months?: number;
}): InstallmentProjection {
  const now = input.now ?? new Date();
  const horizon = Math.max(1, Math.min(24, Math.round(input.months ?? 24)));
  const months: InstallmentProjectionMonth[] = [];

  for (let offset = 1; offset <= horizon; offset += 1) {
    const date = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() + offset, 1));
    const month = monthKeyFromDate(date);
    const items: InstallmentProjectionMonth["items"] = [];
    let total = 0;
    for (const source of input.sources) {
      const current = Math.max(0, Math.round(toFiniteNumber(source.current, 0)));
      const totalInstallments = Math.max(0, Math.round(toFiniteNumber(source.total, 0)));
      const remaining = Math.max(0, totalInstallments - current);
      const amount = Math.max(0, toFiniteNumber(source.amount, 0));
      if (remaining < offset || amount < EPSILON || totalInstallments < 1) continue;
      const installmentCurrent = Math.min(totalInstallments, current + offset);
      items.push({
        id: source.id,
        label: source.label,
        categoryLabel: source.categoryLabel,
        categoryColor: source.categoryColor ?? "#64748b",
        kind: source.kind,
        installmentCurrent,
        installmentTotal: totalInstallments,
        amount: normalizeZero(round2(amount)),
      });
      total += amount;
    }
    months.push({
      monthIndex: offset,
      month,
      total: normalizeZero(round2(total)),
      cliff: false,
      freedAmount: 0,
      items,
    });
  }

  const cliffs: InstallmentProjection["cliffs"] = [];
  for (let index = 0; index < months.length; index += 1) {
    const current = months[index];
    const next = months[index + 1];
    const nextTotal = next ? next.total : 0;
    const freedAmount = normalizeZero(round2(Math.max(0, current.total - nextTotal)));
    if (freedAmount >= EPSILON && current.total > EPSILON) {
      current.cliff = true;
      current.freedAmount = freedAmount;
      cliffs.push({ monthIndex: current.monthIndex, month: current.month, freedAmount });
    }
  }

  const totalCommitted = normalizeZero(round2(months.reduce((acc, month) => acc + month.total, 0)));
  let peakMonth: string | null = null;
  let peakAmount = 0;
  for (const month of months) {
    if (month.total > peakAmount) {
      peakAmount = month.total;
      peakMonth = month.month;
    }
  }

  return {
    months,
    cliffs,
    totalCommitted,
    peakMonth,
    peakAmount: normalizeZero(round2(peakAmount)),
  };
}

/* -------------------------------------------------------------------------- */
/* Vazamentos ("E se eu cortar hoje?")                                        */
/* -------------------------------------------------------------------------- */

export type LeakDecision = "cut" | "half" | "keep";

export function annualCompoundedSavings(
  monthlyAmount: number,
  monthlyReturnRate = 0,
  months = 12,
): number {
  const amount = Math.max(0, toFiniteNumber(monthlyAmount, 0));
  if (amount < EPSILON) return 0;
  const rate = Math.max(0, toFiniteNumber(monthlyReturnRate, 0));
  if (rate < 1e-9) return normalizeZero(round2(amount * months));
  const factor = ((1 + rate) ** months - 1) / rate;
  return normalizeZero(round2(amount * factor));
}

export function simulateLeakCuts(input: {
  items: Array<{ id: string; amount: number }>;
  decisions: Record<string, LeakDecision>;
  monthlyReturnRate?: number;
  dailyBurn?: number;
}): {
  monthlySaved: number;
  annualSavings: number;
  annualCompounded: number;
  daysLessInDebt: number;
  activeCuts: number;
} {
  let monthlySaved = 0;
  let activeCuts = 0;
  for (const item of input.items) {
    const decision = input.decisions[item.id] ?? "keep";
    if (decision === "keep") continue;
    const weight = decision === "cut" ? 1 : 0.5;
    monthlySaved += Math.max(0, toFiniteNumber(item.amount, 0)) * weight;
    activeCuts += 1;
  }
  monthlySaved = normalizeZero(round2(monthlySaved));
  const annualCompounded = annualCompoundedSavings(monthlySaved, input.monthlyReturnRate ?? 0, 12);
  const dailyBurn = Math.max(0, toFiniteNumber(input.dailyBurn, 0));
  // `dailyBurn` já é o consumo diário (a UI passa totalMonthly / 30).
  const daysLessInDebt =
    dailyBurn > EPSILON ? normalizeZero(round2(annualCompounded / dailyBurn)) : 0;
  return {
    monthlySaved,
    annualSavings: normalizeZero(round2(monthlySaved * 12)),
    annualCompounded,
    daysLessInDebt,
    activeCuts,
  };
}

/* -------------------------------------------------------------------------- */
/* Consistência de escopo (Pessoal + Profissional = Total)                    */
/* -------------------------------------------------------------------------- */

export type ScopeTotals = {
  income: { personal: number; professional: number; total: number };
  expenses: { personal: number; professional: number; total: number };
  net: { personal: number; professional: number; total: number };
};

/** Consolida entradas/saídas por escopo garantindo identidade matemática. */
export function splitScopeTotals(transactions: Transaction[]): ScopeTotals {
  const income = { personal: 0, professional: 0 };
  const expenses = { personal: 0, professional: 0 };
  for (const transaction of transactions) {
    if (transaction.type === "TRANSFER") continue;
    const scope = effectiveTransactionScope(transaction);
    const amount = Math.max(0, toFiniteNumber(transaction.amount, 0));
    if (transaction.type === "INCOME" || transaction.type === "REFUND") {
      if (scope === "PROFESSIONAL") income.professional += amount;
      else income.personal += amount;
    } else if (transaction.type === "EXPENSE") {
      if (scope === "PROFESSIONAL") expenses.professional += amount;
      else expenses.personal += amount;
    }
  }
  const incomePersonal = normalizeZero(round2(income.personal));
  const incomeProfessional = normalizeZero(round2(income.professional));
  const expensePersonal = normalizeZero(round2(expenses.personal));
  const expenseProfessional = normalizeZero(round2(expenses.professional));
  const incomeTotal = normalizeZero(round2(incomePersonal + incomeProfessional));
  const expenseTotal = normalizeZero(round2(expensePersonal + expenseProfessional));
  return {
    income: {
      personal: incomePersonal,
      professional: incomeProfessional,
      total: incomeTotal,
    },
    expenses: {
      personal: expensePersonal,
      professional: expenseProfessional,
      total: expenseTotal,
    },
    net: {
      personal: normalizeZero(round2(incomePersonal - expensePersonal)),
      professional: normalizeZero(round2(incomeProfessional - expenseProfessional)),
      total: normalizeZero(round2(incomeTotal - expenseTotal)),
    },
  };
}
