export type CategoryKind = "INCOME" | "EXPENSE" | "BOTH";

export type Category = {
  id: string;
  name: string;
  slug: string;
  color: string;
  icon: string;
  kind: CategoryKind;
  isDefault: boolean;
  /** Palavras-chave personalizadas/automáticas para classificação nas importações. */
  keywords: string[];
};

export type TransactionType = "INCOME" | "EXPENSE" | "REFUND" | "TRANSFER";
export type TransactionScope = "PERSONAL" | "PROFESSIONAL";
export type ScopeReason =
  | "merchant_rule"
  | "travel_outside_rmsp"
  | "rideshare_policy"
  | "category_default"
  | "manual";
export type ReimbursementStatus = "NONE" | "PENDING" | "RECEIVED" | "REJECTED";
export type ImportSource = "MANUAL" | "CSV" | "OFX" | "PDF" | "IMAGE";

export const PAYMENT_METHOD_VALUES = [
  "PIX",
  "CREDIT_CARD",
  "DEBIT_CARD",
  "AUTO_DEBIT",
  "BOLETO",
  "TED_DOC",
  "PAYROLL",
  "CASH",
  "OTHER",
] as const;

export type PaymentMethod = (typeof PAYMENT_METHOD_VALUES)[number];

export const IMPORT_DOCUMENT_TYPES = [
  "BANK_STATEMENT",
  "PAYSLIP",
  "CREDIT_CARD",
  "FINANCING_VEHICLE",
  "FINANCING_REAL_ESTATE",
  "OTHER_EXPENSE",
] as const;

export type ImportDocumentType = (typeof IMPORT_DOCUMENT_TYPES)[number];
export type ReconciliationKind = "CARD_PAYMENT" | "LOAN_INSTALLMENT";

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
  /** Escopo Pessoal x Profissional (persistido em `Transaction.scope`; TRANSFER é neutro/N/A). */
  scope?: TransactionScope;
  installmentCurrent: number | null;
  installmentTotal: number | null;
  source: ImportSource;
  paymentMethod?: PaymentMethod | null;
  statementId?: string | null;
  payslipId?: string | null;
  /** Conta bancária anonimizada vinculada (opaca; nunca identifica instituição). */
  accountId?: string | null;
  /** Agrupa as duas pontas de transferência entre contas próprias. */
  transferGroupId?: string | null;
  city?: string | null;
  notes?: string | null;
  /** Fingerprint canônico (data + valor + descrição limpa) usado no diff. */
  cleanFingerprint?: string | null;
  /** Override manual do tipo: reconciliações automáticas não revertem o tipo. */
  manualTypeOverride?: boolean;
  /** Valor corrigido manualmente em lançamento importado (não veio do documento). */
  manualAmountOverride?: boolean;
  /** Versão do registro para optimistic locking no diff de importação. */
  updatedAt?: string;
  createdAt: string;
};

export type PayslipKind = "MONTHLY" | "VACATION";
export type PayslipItemKind = "EARNING" | "DEDUCTION" | "TRANSFER" | "INFO";

export type PayslipItem = {
  code: string;
  description: string;
  amount: number;
  quantity: number | null;
  kind: PayslipItemKind;
};

export type PayslipLoan = {
  bank: string;
  /** Hash estável do contrato — o número completo nunca é persistido. */
  contractRef: string;
  totalAmount: number;
  discountedAmount: number;
  /** "Valor devedor" informado no rodapé (saldo não descontado da parcela). */
  outstandingReported: number;
};

export type Payslip = {
  id: string;
  referenceMonth: string; // YYYY-MM (competência)
  referenceLabel: string | null; // MM/YYYY
  kind: PayslipKind;
  isProvisional: boolean;
  payDate: string; // YYYY-MM-DD (data de caixa)
  grossTotal: number;
  deductionsTotal: number;
  netTotal: number;
  fgtsMonth: number | null;
  fgts13: number | null;
  fgtsBase: number | null;
  fgts13Base: number | null;
  inssBase: number | null;
  irBase: number | null;
  inssTotal: number | null;
  irrfTotal: number | null;
  consignadoTotal: number | null;
  items: PayslipItem[];
  loans: PayslipLoan[];
  createdAt: string;
};

export type DebtKind =
  | "OVERDRAFT"
  | "VEHICLE"
  | "PAYROLL_LOAN"
  | "CREDIT_CARD"
  | "REAL_ESTATE"
  | "OTHER";

export type StatementParserLayer =
  | "DEDICATED"
  | "PROFILE"
  | "GENERIC"
  | "SMART_PARSE"
  | "MANUAL";

export type Account = {
  id: string;
  name: string;
  kind: string;
  displayAlias?: string;
  sortOrder?: number;
  isActive?: boolean;
  balance: number;
  overdraftLimit: number | null;
  monthlyRate: number;
  openingBalance?: number | null;
  lastStatementDate?: string | null;
  lastBalanceVerified?: boolean | null;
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
  /** Campos opcionais usados pelo classificador técnico (não persistidos). */
  amortizationSystem?: "PRICE" | "SAC" | null;
  cetMonthly?: number | null;
  cetAnnual?: number | null;
  /** Hash estável do contrato (ex.: consignado) — nunca o número completo. */
  externalRef?: string | null;
  updatedAt?: string;
  hasPrestamista?: boolean;
  institution?: string | null;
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
  locale?: string;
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

export type SnapshotHealthStatus = "SAUDAVEL" | "ATENCAO" | "CRITICO";

export type DashboardMonthHistory = {
  month: string;
  hasBank: boolean;
  hasCard: boolean;
  hasPayslip: boolean;
  hasSnapshot: boolean;
  status: SnapshotHealthStatus | null;
};

export type PeriodDelta = {
  previous: number;
  absolute: number;
  percent: number | null;
};

export type DashboardPeriodComparison = {
  previousMonth: string;
  previousLabel: string;
  hasPreviousData: boolean;
  income: PeriodDelta;
  expenses: PeriodDelta;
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
  referenceMonth: string;
  availableMonths: string[];
  period: { key: string; start: string; end: string; label: string; month?: string; days?: number; range?: string };
  periodSummary: { income: number; expenses: number; net: number };
  periodTransactions: Transaction[];
  /** Último holerite importado (cards, indicadores e tabela detalhada). */
  latestPayslip: Payslip | null;
  /** Histórico de meses com documentos disponíveis e farol do MonthlySnapshot. */
  monthHistory: DashboardMonthHistory[];
  /** Mês retroativo selecionado (competência anterior ao mês corrente). */
  isRetroactive: boolean;
  /** Saldo acumulado de fechamento até o fim do mês retroativo selecionado. */
  historicalBalance: number | null;
  /** Demonstrativo consolidado por conta anonimizada (respeita filtro/competência). */
  accountsConsolidated?: import("@/lib/accounts/consolidated").AccountsConsolidatedReport;
  /** Conta selecionada no filtro do dashboard (`null` = todas/consolidado). */
  selectedAccountId?: string | null;
  /** Variação mês a mês (MoM) de entradas e saídas em relação ao mês anterior. */
  periodComparison: DashboardPeriodComparison | null;
  series: {
    byCategory: { name: string; value: number; color: string }[];
    cashflow: { month: string; monthKey?: string; receitas: number; despesas: number; trabalho: number }[];
    debtCurve: { month: string; monthKey?: string; saldo: number; cenario: number }[];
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

export const INVESTMENT_KINDS = [
  "CDB",
  "TESOURO",
  "FUNDO",
  "ACOES",
  "FII",
  "POUPANCA",
  "CRIPTO",
  "OUTRO",
] as const;

export type InvestmentKind = (typeof INVESTMENT_KINDS)[number];

export type Investment = {
  id: string;
  name: string;
  kind: InvestmentKind;
  principal: number;
  currentValue: number;
  monthlyContribution: number;
  startedAt: string;
  isActive: boolean;
};

export type MonthlySnapshot = {
  month: string;
  income: number;
  expenses: number;
  freeCashFlow: number;
  savingsRate: number;
  debtBalance: number | null;
  debtPayments: number | null;
  investmentBalance: number | null;
  netWorth: number | null;
  reserveMonths: number | null;
};

export type CreditCardStatement = {
  id: string;
  referenceMonth: string;
  openingDate: string;
  closingDate: string;
  nextClosingDate: string | null;
  dueDate: string;
  totalInvoiceAmount: number;
  totalPurchasesAmount: number;
  chargesAmount: number;
  creditLimitTotal: number | null;
  creditLimitUsed: number | null;
  creditLimitAvailable: number | null;
  futureInstallmentsTotal: number | null;
  /** Subtotal declarado de lançamentos do cartão (auditoria do Nível 1). */
  declaredPurchasesTotal: number | null;
  /** Resumo informativo da fatura (nunca entra nas despesas do mês). */
  nextInvoiceAmount: number | null;
  otherInvoicesAmount: number | null;
  previousInvoiceTotal: number | null;
  lastPaymentAmount: number | null;
  lastPaymentDate: string | null;
  financedBalance: number | null;
};

export type EvolutionStatus = "SAUDAVEL" | "ATENCAO" | "CRITICO";

export type EvolutionDelta = {
  absolute: number | null;
  percent: number | null;
  direction: "up" | "down" | "flat" | "none";
};

export type EvolutionMonth = {
  month: string;
  label: string;
  income: number;
  expenses: number;
  freeCashFlow: number;
  savingsRate: number;
  debtBalance: number | null;
  debtPayments: number | null;
  investmentBalance: number | null;
  netWorth: number | null;
  reserveMonths: number | null;
  hasData: boolean;
  hasSnapshot: boolean;
  score: number;
  status: EvolutionStatus;
  reasons: string[];
  deltas: {
    income: EvolutionDelta;
    expenses: EvolutionDelta;
    freeCashFlow: EvolutionDelta;
    debtBalance: EvolutionDelta;
    investmentBalance: EvolutionDelta;
  };
  averages3m: { income: number; expenses: number; freeCashFlow: number } | null;
};

export type FinancialTip = {
  id: string;
  priority: "ALTA" | "MEDIA" | "BAIXA";
  category: "RESERVA" | "DIVIDA" | "FLUXO" | "INVESTIMENTO" | "HABITO";
  title: string;
  description: string;
};

export type EvolutionReport = {
  months: EvolutionMonth[];
  current: EvolutionMonth | null;
  overall: {
    status: EvolutionStatus;
    score: number;
    reasons: string[];
  };
  comparisons: {
    last3: { income: EvolutionDelta; expenses: EvolutionDelta; freeCashFlow: EvolutionDelta };
    last12: { income: EvolutionDelta; expenses: EvolutionDelta; freeCashFlow: EvolutionDelta };
  };
  tips: FinancialTip[];
  generatedAt: string;
};

export type SanitizedRow = {
  date: string;
  description: string;
  amount: number;
  type?: TransactionType;
  installmentCurrent?: number | null;
  installmentTotal?: number | null;
  categorySlug?: string;
  categoryName?: string;
  isReimbursable: boolean;
  /** Escopo sugerido/revisado no wizard (não é enviado como texto livre ao servidor). */
  scope?: TransactionScope;
  scopeReason?: ScopeReason;
  source: ImportSource;
  paymentMethod?: PaymentMethod | null;
  reconciliationKind?: ReconciliationKind | null;
  reconciliationLabel?: string | null;
  rawPreview?: string;
  /** Sinalizado para revisão manual no wizard (ex.: transferência própria). */
  needsReview?: boolean;
  /** Origem do alerta de revisão (valor suspeito x transferência própria). */
  reviewKind?: "AMOUNT" | "SELF_TRANSFER" | "OTHER";
  /** Valor originalmente lido pelo parser (em reais), mantido só no cliente. */
  originalAmount?: number;
  /** Tipo originalmente sugerido pelo parser. */
  originalType?: TransactionType;
  /** Verdadeiro sempre que o valor atual difere do `originalAmount`. */
  manualAmountOverride?: boolean;
  /** Verdadeiro quando o tipo foi alterado manualmente na pré-visualização. */
  manualTypeOverride?: boolean;
  /** Valor potencialmente fragmentado/ambíguo: bloqueia envio até revisão. */
  amountSuspect?: boolean;
  /** Mensagens objetivas do detector de anomalia (sem PII). */
  parseWarnings?: string[];
  /** Snapshot do alerta original para a ação "Restaurar original". */
  originalAmountSuspect?: boolean;
  originalParseWarnings?: string[];
  /** Categoria original para restauração ao voltar ao tipo original. */
  originalCategorySlug?: string;
  originalCategoryName?: string;
  /** Categoria foi ajustada automaticamente por incompatibilidade de tipo. */
  categoryAutoAdjusted?: boolean;
  autoAdjustedCategorySlug?: string;
  /** Usuário já confirmou/revisou o valor na edição inline. */
  amountReviewed?: boolean;
  /** Linha de encargo real da fatura (badge e exclusão individual no wizard). */
  statementCharge?: boolean;
  /** Linha desmarcada pelo usuário na pré-visualização (não é importada). */
  excluded?: boolean;
};

export type DebtClassificationLevel = 1 | 2 | 3 | 4;

export type ClassifiedDebt = {
  id: string;
  name: string;
  kind: DebtKind;
  origin: "ACCOUNT" | "DEBT" | "IMPORT";
  balance: number;
  presentBalance: number;
  futureBalance: number;
  installmentAmount: number;
  monthlyRate: number;
  annualRate: number;
  cetMonthly: number;
  cetAnnual: number;
  cdiNetMonthly: number;
  spreadMonthly: number;
  spreadAnnual: number;
  level: DebtClassificationLevel;
  levelLabel: string;
  classification: string;
  incomeCommitment: number;
  monthlyInterestCost: number;
  avalancheOrder: number;
  payoffSavings: number;
  inverseAmortization: {
    extraMonthly: number;
    monthsSaved: number;
    interestSaved: number;
    lastInstallmentsRemoved: number;
  };
  secured: boolean;
  hasPrestamista: boolean;
  recommendations: string[];
  alerts: string[];
};

export type DebtClassificationResult = {
  items: ClassifiedDebt[];
  avalanche: ClassifiedDebt[];
  totals: {
    totalBalance: number;
    totalPresent: number;
    totalFuture: number;
    totalMonthlyInterest: number;
    toxicsBalance: number;
    toxicMonthlyInterest: number;
    weightedMonthlyRate: number;
    totalIncomeCommitment: number;
  };
  cdiNetMonthly: number;
  cdiNetAnnual: number;
};

export type AdvisoryLeak = {
  id: string;
  title: string;
  description: string;
  amount: number;
  severity: "high" | "medium" | "low";
  recommendation: string;
};

export type AdvisoryStep = {
  order: number;
  title: string;
  amount: number;
  description: string;
  impact: string;
};

export type AdvisoryPhase = {
  phase: 1 | 2 | 3;
  title: string;
  objective: string;
  horizon: string;
  targetAmount: number;
  monthlyContribution: number;
  monthsToTarget: number | null;
  rationale: string;
  products: {
    name: string;
    liquidity: string;
    risk: string;
    expectedMonthly: number;
    expectedAnnual: number;
    taxNote: string;
  }[];
};

export type AdvisoryReport = {
  generatedAt: string;
  indicators: Indicators;
  diagnosis: {
    monthlyIncome: number;
    netRealIncome: number;
    personalExpenses: number;
    corporateExpenses: number;
    freeCashFlow: number;
    netWorth: number;
    totalDebt: number;
    debtToAnnualIncome: number;
    reimbursementsPending: number;
    savingsRate: number;
    checkingBalance: number;
    emergencyFund: number;
    emergencyMonths: number;
    importedDocument: ImportDocumentType | null;
  };
  leaks: AdvisoryLeak[];
  debtPlan: {
    steps: AdvisoryStep[];
    classification: DebtClassificationResult;
  };
  investments: {
    cdiNetMonthly: number;
    cdiNetAnnual: number;
    phases: AdvisoryPhase[];
    recommendation: string;
  };
  privacy: {
    documentUploaded: false;
    sanitizedPayload: true;
    notice: string;
  };
};
