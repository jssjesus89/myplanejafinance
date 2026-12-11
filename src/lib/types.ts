export type CategoryKind = "INCOME" | "EXPENSE" | "BOTH";

export type Category = {
  id: string;
  name: string;
  slug: string;
  color: string;
  icon: string;
  kind: CategoryKind;
  isDefault: boolean;
};

export type TransactionType = "INCOME" | "EXPENSE" | "REFUND" | "TRANSFER";
export type ReimbursementStatus = "NONE" | "PENDING" | "RECEIVED" | "REJECTED";
export type ImportSource = "MANUAL" | "CSV" | "OFX" | "PDF";

export type Transaction = {
  id: string;
  type: TransactionType;
  description: string;
  merchant: string | null;
  amount: number;
  occurredAt: string;
  categoryId: string | null;
  category: Category | null;
  isReimbursable: boolean;
  reimbursementStatus: ReimbursementStatus;
  installmentCurrent: number | null;
  installmentTotal: number | null;
  source: ImportSource;
  notes?: string | null;
  createdAt: string;
};

export type DebtKind = "OVERDRAFT" | "VEHICLE" | "PAYROLL_LOAN" | "CREDIT_CARD" | "OTHER";

export type Account = {
  id: string;
  name: string;
  kind: string;
  balance: number;
  overdraftLimit: number | null;
  monthlyRate: number;
};

export type Debt = {
  id: string;
  name: string;
  kind: DebtKind;
  outstandingBalance: number;
  payoffBalance: number | null;
  onTimeBalance: number | null;
  installmentAmount: number | null;
  monthlyRate: number;
  totalInstallments: number | null;
  paidInstallments: number;
  creditLimit: number | null;
  isActive: boolean;
};

export type RecurringExpense = {
  id: string;
  name: string;
  amount: number;
  frequency: string;
  alertLevel: "review" | "cut" | "keep";
  categoryId: string | null;
  isActive: boolean;
};

export type RefundPocket = {
  balance: number;
};

export type AppUser = {
  id: string;
  firstName: string;
  email: string;
  emailVerified: string | null;
  passwordUpdatedAt: string;
  twoFactorEnabled: boolean;
  createdAt: string;
};

export type DashboardMetrics = {
  netWorth: number;
  totalDebt: number;
  reimbursementsPending: number;
  freeCashFlow: number;
  incomeCommitment: number;
  monthlyIncome: number;
  monthlyExpenses: number;
  personalExpenses: number;
  corporateExpenses: number;
  checkingBalance: number;
  refundPocket: number;
  cardInvoice: number;
  savingsRate: number;
};

export type DashboardData = {
  user: AppUser;
  metrics: DashboardMetrics;
  transactions: Transaction[];
  categories: Category[];
  accounts: Account[];
  debts: Debt[];
  recurring: RecurringExpense[];
  refundPocket: number;
  series: {
    byCategory: { name: string; value: number; color: string }[];
    cashflow: { month: string; receitas: number; despesas: number; trabalho: number }[];
    debtCurve: { month: string; saldo: number; cenario: number }[];
  };
  isDemo: boolean;
};

export type MarketRates = {
  usd: { bid: number; ask: number; pctChange: number; updatedAt: string; name: string };
  eur: { bid: number; ask: number; pctChange: number; updatedAt: string; name: string };
  source: "awesomeapi" | "fallback";
  fetchedAt: string;
};

export type Indicators = {
  selicAnnual: number;
  cdiAnnual: number;
  selicMonthly: number;
  cdiMonthly: number;
  source: "bcb" | "fallback";
  updatedAt: string;
};

export type InvestmentSuggestion = {
  phase: 1 | 2 | 3;
  title: string;
  summary: string;
  rationale: string;
  products: {
    name: string;
    liquidity: string;
    risk: string;
    expectedMonthly: number;
    expectedAnnual: number;
    taxNote: string;
  }[];
  comparison: {
    label: string;
    monthlyRate: number;
    annualRate: number;
    verdict: string;
  }[];
};

export type SanitizedRow = {
  date: string;
  description: string;
  amount: number;
  installmentCurrent?: number | null;
  installmentTotal?: number | null;
  categorySlug?: string;
  categoryName?: string;
  isReimbursable: boolean;
  source: ImportSource;
  rawPreview?: string;
};
