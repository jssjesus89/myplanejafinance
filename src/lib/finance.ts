import {
  MONTHLY_REFERENCE,
  PASSWORD_MAX_AGE_DAYS,
} from "@/lib/constants";
import type {
  Account,
  Category,
  DashboardMetrics,
  Debt,
  Investment,
  InvestmentSuggestion,
  RecurringExpense,
  Transaction,
} from "@/lib/types";
import {
  addMonths,
  daysBetween,
  monthKey,
  monthLabel,
  normalizeText,
} from "@/lib/utils";
import { civilDateInBrazil } from "@/lib/date";
import { parseAmount as parseMoneyAmount } from "@/lib/money";

export function sum(values: number[]) {
  return values.reduce((acc, value) => acc + (Number.isFinite(value) ? value : 0), 0);
}

export function isCurrentMonth(date: Date, ref = new Date()) {
  return date.getMonth() === ref.getMonth() && date.getFullYear() === ref.getFullYear();
}

/**
 * Lançamento agendado para uma data civil posterior a hoje (não entra em
 * métricas/snapshots). Compara por dia no fuso de São Paulo: lançamentos de
 * hoje contam desde o início do dia, mesmo com occurredAt ao meio-dia UTC.
 */
export function isFutureTransaction(date: string | Date, now = new Date()) {
  const day = civilDateInBrazil(date);
  const today = civilDateInBrazil(now);
  if (!day || !today) return false;
  return day > today;
}

export function totalOutstanding(debts: Debt[]) {
  return sum(debts.filter((d) => d.isActive).map((d) => d.payoffBalance ?? d.outstandingBalance));
}

export function debtInstallments(debts: Debt[]) {
  return sum(debts.filter((d) => d.isActive && d.kind !== "OVERDRAFT").map((d) => d.installmentAmount ?? 0));
}

export function pendingReimbursements(transactions: Transaction[]) {
  return sum(
    transactions
      .filter((t) => t.isReimbursable && t.reimbursementStatus === "PENDING")
      .map((t) => t.amount),
  );
}

export function computeMetrics(input: {
  transactions: Transaction[];
  debts: Debt[];
  accounts: Account[];
  recurring: RecurringExpense[];
  refundPocket: number;
  investments?: Investment[];
  now?: Date;
}): DashboardMetrics {
  const { transactions, debts, accounts, recurring, refundPocket } = input;
  const now = input.now ?? new Date();
  const current = transactions.filter(
    (t) => isCurrentMonth(new Date(t.occurredAt), now) && !isFutureTransaction(t.occurredAt, now),
  );

  const income = sum(current.filter((t) => t.type === "INCOME").map((t) => t.amount));
  const expense = sum(current.filter((t) => t.type === "EXPENSE").map((t) => t.amount));
  const corporate = sum(
    current.filter((t) => t.type === "EXPENSE" && t.isReimbursable).map((t) => t.amount),
  );
  const personal = sum(
    current.filter((t) => t.type === "EXPENSE" && !t.isReimbursable).map((t) => t.amount),
  );

  const activeAccounts = accounts.filter((account) => account.isActive !== false);
  const checkingBalance = sum(activeAccounts.map((account) => account.balance));
  // Uso total de cheque especial nunca abate saldo positivo de outra conta.
  const overdraft = sum(activeAccounts.map((account) => Math.max(0, -account.balance)));
  const debtsOther = sum(
    debts.filter((d) => d.isActive && d.kind !== "OVERDRAFT").map((d) => d.payoffBalance ?? d.outstandingBalance),
  );
  const investmentsTotal = sum(
    (input.investments ?? []).filter((investment) => investment.isActive).map((investment) => investment.currentValue),
  );
  const totalDebt = debtsOther + overdraft;
  const netWorth = checkingBalance + refundPocket + investmentsTotal - debtsOther;

  const freeCashFlow = income - expense;
  const commitmentBase =
    debtInstallments(debts) +
    sum(recurring.filter((r) => r.isActive).map((r) => r.amount));

  return {
    netWorth,
    totalDebt,
    reimbursementsPending: pendingReimbursements(transactions),
    freeCashFlow,
    incomeCommitment: income > 0 ? commitmentBase / income : 0,
    monthlyIncome: income,
    monthlyExpenses: expense,
    personalExpenses: personal,
    corporateExpenses: corporate,
    checkingBalance,
    refundPocket,
    cardInvoice: MONTHLY_REFERENCE.cardInvoice,
    savingsRate: income > 0 ? freeCashFlow / income : 0,
  };
}

export function buildCategoryBreakdown(transactions: Transaction[], categories: Category[], now = new Date()) {
  const current = transactions.filter(
    (t) =>
      t.type === "EXPENSE" &&
      isCurrentMonth(new Date(t.occurredAt), now) &&
      !isFutureTransaction(t.occurredAt, now),
  );
  return buildCategoryBreakdownFor(current, categories);
}

/** Agrega despesas já filtradas por período (sem novo filtro de data). */
export function buildCategoryBreakdownFor(transactions: Transaction[], categories: Category[]) {
  const bySlug = new Map<string, number>();
  for (const t of transactions) {
    if (t.type !== "EXPENSE") continue;
    const key = t.categoryId ?? "sem-categoria";
    bySlug.set(key, (bySlug.get(key) ?? 0) + t.amount);
  }
  return Array.from(bySlug.entries())
    .map(([categoryId, value]) => {
      const category = categories.find((c) => c.id === categoryId);
      return {
        name: category?.name ?? "Sem categoria",
        value: Number(value.toFixed(2)),
        color: category?.color ?? "#94a3b8",
      };
    })
    .sort((a, b) => b.value - a.value);
}

export function buildCashflowSeries(transactions: Transaction[], months = 6) {
  const now = new Date();
  const buckets = new Map<string, { receitas: number; despesas: number; trabalho: number }>();
  for (let i = months - 1; i >= 0; i--) {
    buckets.set(monthKey(addMonths(now, -i)), { receitas: 0, despesas: 0, trabalho: 0 });
  }
  for (const t of transactions) {
    if (isFutureTransaction(t.occurredAt, now)) continue;
    const key = monthKey(new Date(t.occurredAt));
    const bucket = buckets.get(key);
    if (!bucket) continue;
    if (t.type === "INCOME") bucket.receitas += t.amount;
    if (t.type === "EXPENSE") {
      bucket.despesas += t.amount;
      if (t.isReimbursable) bucket.trabalho += t.amount;
    }
  }
  return Array.from(buckets.entries()).map(([key, value]) => ({
    month: monthLabel(key),
    receitas: Number(value.receitas.toFixed(2)),
    despesas: Number(value.despesas.toFixed(2)),
    trabalho: Number(value.trabalho.toFixed(2)),
  }));
}

export function simulateDebt(input: {
  outstanding: number;
  monthlyRate: number;
  installment: number;
  extraMonthly?: number;
  lumpSum?: number;
  maxMonths?: number;
}) {
  const maxMonths = input.maxMonths ?? 360;
  const baseline = runSchedule(input.outstanding, input.monthlyRate, input.installment, 0, 0, maxMonths);
  const accelerated = runSchedule(
    input.outstanding,
    input.monthlyRate,
    input.installment,
    input.extraMonthly ?? 0,
    input.lumpSum ?? 0,
    maxMonths,
  );
  return {
    baseline,
    accelerated,
    interestSaved: Math.max(0, baseline.totalInterest - accelerated.totalInterest),
    monthsSaved: Math.max(0, baseline.months - accelerated.months),
  };
}

function runSchedule(
  outstanding: number,
  monthlyRate: number,
  installment: number,
  extraMonthly: number,
  lumpSum: number,
  maxMonths: number,
) {
  let balance = Math.max(0, outstanding - lumpSum);
  let totalInterest = 0;
  let months = 0;
  const points: { month: number; balance: number }[] = [{ month: 0, balance }];

  while (balance > 0.01 && months < maxMonths) {
    const interest = balance * monthlyRate;
    const payment = installment + extraMonthly;
    if (payment <= 0) {
      months = maxMonths;
      totalInterest += interest * (maxMonths - months);
      break;
    }
    totalInterest += interest;
    balance = balance + interest - payment;
    months += 1;
    points.push({ month: months, balance: Math.max(0, balance) });
    if (balance <= 0.01) {
      balance = 0;
      break;
    }
  }

  return {
    months,
    totalInterest: Number(totalInterest.toFixed(2)),
    points,
    finalBalance: Number(Math.max(0, balance).toFixed(2)),
  };
}

export function buildDebtCurve(debts: Debt[], extraMonthly = 500, months = 36) {
  const active = debts.filter((d) => d.isActive && d.kind !== "OVERDRAFT");
  const total = totalOutstanding(active);

  const simulate = (extra: number) => {
    let balance = total;
    const points: number[] = [balance];
    const weightedRate =
      total > 0
        ? sum(active.map((d) => (d.payoffBalance ?? d.outstandingBalance) * d.monthlyRate)) / total
        : 0.02;
    const payment = Math.max(1, debtInstallments(active) + extra);
    for (let i = 0; i < months; i++) {
      balance = Math.max(0, balance * (1 + weightedRate) - payment);
      points.push(balance);
    }
    return points;
  };

  const base = simulate(0);
  const scenario = simulate(extraMonthly);
  const now = new Date();
  return Array.from({ length: months + 1 }, (_, i) => {
    const key = monthKey(addMonths(now, i));
    return {
      month: monthLabel(key),
      monthKey: key,
      saldo: Number(base[i].toFixed(2)),
      cenario: Number(scenario[i].toFixed(2)),
    };
  });
}

export function buildInvestmentSuggestion(input: {
  totalDebt: number;
  freeCashFlow: number;
  emergencyFund: number;
  monthlyExpenses: number;
  monthlyIncome: number;
  cdiMonthly: number;
  selicMonthly: number;
  ipcaAnnual?: number;
  maxDebtRate?: number;
  locale?: "pt-BR" | "en-US";
}): InvestmentSuggestion {
  const en = input.locale === "en-US";
  const tr = (pt: string, enText: string) => (en ? enText : pt);
  const money = (value: number) =>
    value.toLocaleString(en ? "en-US" : "pt-BR", { style: "currency", currency: "BRL" });
  const cdi = Math.max(0.001, input.cdiMonthly);
  const selic = Math.max(0.001, input.selicMonthly);
  const maxDebtRate = input.maxDebtRate ?? MONTHLY_REFERENCE.payrollRateMax;
  const emergencyTarget = Math.max(1, input.monthlyExpenses * 6);
  const emergencyMonths = input.monthlyExpenses > 0 ? input.emergencyFund / input.monthlyExpenses : 0;
  const contribution = Math.max(0, input.freeCashFlow * 0.5);

  const comparison = [
    {
      label: tr("Cheque especial (rotativo)", "Overdraft (revolving)"),
      monthlyRate: MONTHLY_REFERENCE.overdraftMonthlyRate,
      annualRate: Math.pow(1 + MONTHLY_REFERENCE.overdraftMonthlyRate, 12) - 1,
      verdict: tr("Custo destrutivo: prioridade zero.", "Destructive cost: top priority."),
    },
    {
      label: tr("Consignado CLT", "CLT payroll loan"),
      monthlyRate: maxDebtRate,
      annualRate: Math.pow(1 + maxDebtRate, 12) - 1,
      verdict: tr(
        "Comparar com CDI líquido antes de investir.",
        "Compare with net CDI before investing.",
      ),
    },
    {
      label: tr("CDI líquido (após IR)", "Net CDI (after income tax)"),
      monthlyRate: cdi * 0.85,
      annualRate: Math.pow(1 + cdi * 0.85, 12) - 1,
      verdict: tr(
        "Rende menos que o consignado no cenário atual.",
        "Yields less than the payroll loan in the current scenario.",
      ),
    },
  ];

  const debtIsExpensive = input.totalDebt > 0 && (input.freeCashFlow < 0 || maxDebtRate > cdi * 0.85);

  if (debtIsExpensive) {
    return {
      phase: 1,
      title: tr("Fase 1 - Saneamento prioritário", "Phase 1 — Priority cleanup"),
      summary: tr(
        "Seu custo de dívida supera o retorno líquido da renda fixa. A recomendação matemática é amortizar dívidas antes de investir.",
        "Your debt cost exceeds the net return of fixed income. The mathematical recommendation is to amortize debts before investing.",
      ),
      rationale: tr(
        `O consignado custa até ${(maxDebtRate * 100).toFixed(2)}% a.m., enquanto o CDI líquido de IR rende cerca de ${(cdi * 0.85 * 100).toFixed(2)}% a.m. Cada real que quita dívida "rende" o equivalente à taxa da dívida, com risco zero.`,
        `The payroll loan costs up to ${(maxDebtRate * 100).toFixed(2)}% per month, while net CDI after income tax yields about ${(cdi * 0.85 * 100).toFixed(2)}% per month. Every real that pays off debt "earns" the equivalent of the debt rate, with zero risk.`,
      ),
      comparison,
      products: [
        {
          name: tr("Amortização extraordinária do consignado", "Extraordinary payroll loan amortization"),
          liquidity: tr("Imediata (reduz saldo)", "Immediate (reduces balance)"),
          risk: tr("Nenhum", "None"),
          expectedMonthly: contribution * (1 + maxDebtRate),
          expectedAnnual: contribution * (Math.pow(1 + maxDebtRate, 12) - 1),
          taxNote: tr("Retorno implícito livre de IR.", "Implicit return free of income tax."),
        },
        {
          name: tr("Quitação parcial do cheque especial", "Partial overdraft payoff"),
          liquidity: tr("Imediata", "Immediate"),
          risk: tr("Nenhum", "None"),
          expectedMonthly: contribution * (1 + MONTHLY_REFERENCE.overdraftMonthlyRate),
          expectedAnnual: contribution * (Math.pow(1 + MONTHLY_REFERENCE.overdraftMonthlyRate, 12) - 1),
          taxNote: tr(
            "Prioridade máxima: ~8% a.m. de juros rotativos.",
            "Top priority: ~8% per month revolving interest.",
          ),
        },
        {
          name: tr(
            "Reserva mínima operacional (Tesouro Selic)",
            "Minimum operating reserve (Tesouro Selic)",
          ),
          liquidity: "D+1",
          risk: tr("Baixo", "Low"),
          expectedMonthly: contribution * selic,
          expectedAnnual: contribution * (Math.pow(1 + selic, 12) - 1),
          taxNote: tr(
            "IR regressivo; mantenha apenas o colchão de 1 mês.",
            "Regressive income tax; keep only the 1-month cushion.",
          ),
        },
      ],
    };
  }

  if (emergencyMonths < 6) {
    return {
      phase: 2,
      title: tr("Fase 2 - Reserva de emergência", "Phase 2 — Emergency reserve"),
      summary: tr(
        `Sua reserva cobre ${emergencyMonths.toFixed(1)} de 6 meses desejados. Priorize liquidez diária e baixo risco.`,
        `Your reserve covers ${emergencyMonths.toFixed(1)} of the desired 6 months. Prioritize daily liquidity and low risk.`,
      ),
      rationale: tr(
        `Meta de reserva: ${money(emergencyTarget)}. Com fluxo positivo, direcione o excedente para produtos D+0/D+1 até completar o colchão.`,
        `Reserve target: ${money(emergencyTarget)}. With positive cash flow, direct the surplus to D+0/D+1 products until completing the cushion.`,
      ),
      comparison,
      products: [
        {
          name: "Tesouro Selic 2029",
          liquidity: "D+1",
          risk: tr("Baixo (soberano)", "Low (sovereign)"),
          expectedMonthly: contribution * selic,
          expectedAnnual: contribution * (Math.pow(1 + selic, 12) - 1),
          taxNote: tr("IR regressivo de 22,5% a 15%.", "Regressive income tax from 22.5% to 15%."),
        },
        {
          name: tr(
            "CDB liquidez diária 100%-110% do CDI",
            "Daily-liquidity CDB 100%-110% of CDI",
          ),
          liquidity: "D+0/D+1",
          risk: tr("Baixo (FGC até R$ 250 mil)", "Low (FGC up to R$ 250k)"),
          expectedMonthly: contribution * cdi * 1.05,
          expectedAnnual: contribution * (Math.pow(1 + cdi * 1.05, 12) - 1),
          taxNote: tr(
            "IR regressivo; confira cobertura do FGC.",
            "Regressive income tax; check FGC coverage.",
          ),
        },
        {
          name: tr("Fundo DI taxa zero", "Zero-fee DI Fund"),
          liquidity: "D+0",
          risk: tr("Muito baixo", "Very low"),
          expectedMonthly: contribution * cdi * 0.98,
          expectedAnnual: contribution * (Math.pow(1 + cdi * 0.98, 12) - 1),
          taxNote: tr(
            "Taxa de administração reduz o rendimento.",
            "Management fee reduces the yield.",
          ),
        },
      ],
    };
  }

  return {
    phase: 3,
    title: tr("Fase 3 - Diversificação e crescimento", "Phase 3 — Diversification and growth"),
    summary: tr(
      "Reserva completa e dívidas sob controle. Hora de diversificar com isenção de IR e proteção inflacionária.",
      "Complete reserve and debts under control. Time to diversify with income-tax exemption and inflation protection.",
    ),
    rationale: tr(
      "Com o colchão de 6 meses formado, amplie o horizonte: LCI/LCA isentas, Tesouro IPCA+ para objetivos longos e ETFs/FIIs para crescimento com diversificação.",
      "With the 6-month cushion built, extend your horizon: tax-exempt LCI/LCA, Tesouro IPCA+ for long goals and ETFs/FIIs for diversified growth.",
    ),
    comparison,
    products: [
      {
        name: tr("LCI/LCA 90%-95% do CDI", "LCI/LCA 90%-95% of CDI"),
        liquidity: tr("D+90 (carência)", "D+90 (lock-up)"),
        risk: tr("Baixo", "Low"),
        expectedMonthly: contribution * cdi * 0.92,
        expectedAnnual: contribution * (Math.pow(1 + cdi * 0.92, 12) - 1),
        taxNote: tr("Isenta de IR para pessoa física.", "Income-tax exempt for individuals."),
      },
      {
        name: "Tesouro IPCA+ 2035",
        liquidity: tr("D+1 (mercado)", "D+1 (market)"),
        risk: tr("Médio (marcação a mercado)", "Medium (mark-to-market)"),
        expectedMonthly: contribution * (Math.pow(1 + (input.ipcaAnnual ?? 0.045), 1 / 12) - 1),
        expectedAnnual: (input.ipcaAnnual ?? 0.045) + 0.06,
        taxNote: tr("Proteção contra inflação + prêmio real.", "Inflation protection + real premium."),
      },
      {
        name: tr("ETF amplo (BOVA11/IWDA) + FIIs", "Broad ETF (BOVA11/IWDA) + FIIs"),
        liquidity: "D+2",
        risk: tr("Alto (volatilidade)", "High (volatility)"),
        expectedMonthly: contribution * 0.009,
        expectedAnnual: contribution * 0.11,
        taxNote: tr(
          "Renda variável: apenas com reserva intacta.",
          "Equities: only with the reserve intact.",
        ),
      },
    ],
  };
}

export function passwordAgeDays(passwordUpdatedAt: string | Date, now = new Date()) {
  const date = typeof passwordUpdatedAt === "string" ? new Date(passwordUpdatedAt) : passwordUpdatedAt;
  return daysBetween(now, date);
}

export function passwordExpiresInDays(passwordUpdatedAt: string | Date, now = new Date()) {
  return PASSWORD_MAX_AGE_DAYS - passwordAgeDays(passwordUpdatedAt, now);
}

export function parseAmount(value: string) {
  return parseMoneyAmount(value);
}

export function normalizeMerchant(value: string) {
  return normalizeText(value)
    .replace(/\d{2,}/g, " ")
    .replace(/[^a-z\s]/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .split(" ")
    .slice(0, 4)
    .join(" ");
}
