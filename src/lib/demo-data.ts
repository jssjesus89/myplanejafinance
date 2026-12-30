import bcrypt from "bcryptjs";
import { DEFAULT_CATEGORIES, MONTHLY_REFERENCE } from "@/lib/constants";
import type {
  Account,
  Category,
  CreditCardStatement,
  Debt,
  Investment,
  MonthlySnapshot,
  Payslip,
  RecurringExpense,
  Transaction,
} from "@/lib/types";

export type DemoUserRecord = {
  id: string;
  firstName: string;
  email: string;
  passwordHash: string;
  emailVerified: string | null;
  failedLoginAttempts: number;
  lockedUntil: string | null;
  passwordUpdatedAt: string;
  sessionVersion: number;
  twoFactorEnabled: boolean;
  twoFactorSecret: string | null;
  totpLastUsedCounter?: number | null;
  locale?: string;
  createdAt: string;
};

export type DemoToken = {
  id: string;
  userId: string;
  tokenHash: string;
  otpHash: string;
  purpose: "VERIFY_EMAIL" | "RESET_PASSWORD" | "TWO_FACTOR";
  expiresAt: string;
  usedAt: string | null;
};

export type DemoPasswordHistory = {
  id: string;
  userId: string;
  passwordHash: string;
  createdAt: string;
};

export type DemoRecoveryCode = {
  id: string;
  userId: string;
  codeHash: string;
  usedAt: string | null;
  createdAt: string;
};

export type DemoMerchantRule = {
  id: string;
  merchantKey: string;
  categoryId: string | null;
  reimbursable: boolean;
  hits: number;
};

export type DemoImportBatch = {
  id: string;
  userId: string;
  accountId?: string | null;
  contentHash?: string | null;
  rows: number;
  source: string;
  documentType: string | null;
  metadata: Record<string, unknown> | null;
  createdAt: string;
};

export type DemoAuditLog = {
  id: string;
  userId: string | null;
  action: string;
  ipHash: string | null;
  metadata: Record<string, unknown> | null;
  createdAt: string;
};

export type DemoDuplicateDismissal = {
  id: string;
  userId: string;
  txIdA: string;
  txIdB: string;
  reason: string | null;
  createdAt: string;
};

export type DemoLoginFailureLock = {
  id: string;
  emailHash: string;
  ipHash: string;
  failedAttempts: number;
  lockedUntil: string | null;
  lastFailedAt: string;
  createdAt: string;
  updatedAt: string;
};

export type DemoBiWorkspace = {
  id: string;
  userId: string;
  name: string;
  isDefault: boolean;
  layoutJson: unknown;
  visibleWidgets: string[];
  createdAt: string;
  updatedAt: string;
};

export type DemoBiBookmark = {
  id: string;
  userId: string;
  workspaceId: string | null;
  name: string;
  filtersJson: unknown;
  cameraPreset: string | null;
  createdAt: string;
  updatedAt: string;
};

export type DemoState = {
  initialized: boolean;
  users: DemoUserRecord[];
  categories: Category[];
  transactions: Transaction[];
  accounts: Account[];
  /** HMAC opaco por accountId (nunca exposto em DTOs/UI). */
  accountFingerprints: Record<string, { hash: string; keyVersion: number }>;
  debts: Debt[];
  recurring: RecurringExpense[];
  refundPockets: Map<string, number>;
  merchantRules: DemoMerchantRule[];
  importBatches: DemoImportBatch[];
  investments: Investment[];
  monthlySnapshots: MonthlySnapshot[];
  creditCardStatements: CreditCardStatement[];
  payslips: Payslip[];
  auditLogs: DemoAuditLog[];
  duplicateDismissals: DemoDuplicateDismissal[];
  tokens: DemoToken[];
  passwordHistory: DemoPasswordHistory[];
  recoveryCodes: DemoRecoveryCode[];
  loginFailureLocks: DemoLoginFailureLock[];
  biWorkspaces: DemoBiWorkspace[];
  biBookmarks: DemoBiBookmark[];
};

function iso(date: Date) {
  return date.toISOString();
}

function dateInMonth(offset: number, day: number) {
  const now = new Date();
  const target = new Date(now.getFullYear(), now.getMonth() + offset, 1, 12, 0, 0);
  const maxDay = offset === 0 ? Math.max(1, now.getDate()) : new Date(target.getFullYear(), target.getMonth() + 1, 0).getDate();
  target.setDate(Math.min(day, maxDay));
  return target;
}

function jitter(base: number, offset: number, index: number) {
  const factor = 1 + (((offset * 7 + index * 13) % 11) - 5) / 100;
  return Number((base * factor).toFixed(2));
}

function categoryId(slug: string) {
  return `cat-${slug}`;
}

export async function buildDemoSeed(): Promise<DemoState> {
  const now = new Date();
  const passwordHash = await bcrypt.hash("Demo@12345", 12);

  const categories: Category[] = DEFAULT_CATEGORIES.map((c) => ({
    id: categoryId(c.slug),
    name: c.name,
    slug: c.slug,
    color: c.color,
    icon: c.icon,
    kind: c.kind ?? "EXPENSE",
    isDefault: true,
    keywords: [...c.keywords],
  }));

  const accounts: Account[] = [
    {
      id: "acc-checking",
      name: "Conta corrente",
      kind: "checking",
      displayAlias: "Conta 01",
      sortOrder: 1,
      isActive: true,
      balance: MONTHLY_REFERENCE.overdraftBalance,
      overdraftLimit: MONTHLY_REFERENCE.overdraftLimit,
      monthlyRate: MONTHLY_REFERENCE.overdraftMonthlyRate,
      openingBalance: null,
      lastStatementDate: null,
      lastBalanceVerified: null,
    },
  ];

  const debts: Debt[] = [
    {
      id: "debt-vehicle",
      name: "Financiamento veicular (hatch compacto)",
      kind: "VEHICLE",
      outstandingBalance: MONTHLY_REFERENCE.vehiclePayoff,
      payoffBalance: MONTHLY_REFERENCE.vehiclePayoff,
      onTimeBalance: MONTHLY_REFERENCE.vehicleOnTime,
      installmentAmount: MONTHLY_REFERENCE.vehicleInstallment,
      monthlyRate: MONTHLY_REFERENCE.vehicleRate,
      totalInstallments: MONTHLY_REFERENCE.vehicleTotal,
      paidInstallments: MONTHLY_REFERENCE.vehiclePaid,
      creditLimit: null,
      isActive: true,
    },
    {
      id: "debt-payroll",
      name: "Empréstimo consignado CLT",
      kind: "PAYROLL_LOAN",
      outstandingBalance: 24300,
      payoffBalance: 24300,
      onTimeBalance: MONTHLY_REFERENCE.payrollMax,
      installmentAmount: 620,
      monthlyRate: MONTHLY_REFERENCE.payrollRateMax,
      totalInstallments: 48,
      paidInstallments: 12,
      creditLimit: null,
      isActive: true,
    },
    {
      id: "debt-card",
      name: "Cartão de crédito — fatura atual",
      kind: "CREDIT_CARD",
      outstandingBalance: MONTHLY_REFERENCE.cardInvoice,
      payoffBalance: MONTHLY_REFERENCE.cardInvoice,
      onTimeBalance: MONTHLY_REFERENCE.cardInvoice,
      installmentAmount: MONTHLY_REFERENCE.cardInvoice,
      monthlyRate: 0.149,
      totalInstallments: null,
      paidInstallments: 0,
      creditLimit: null,
      isActive: true,
    },
    {
      id: "debt-real-estate",
      name: "Financiamento imobiliário (SAC)",
      kind: "REAL_ESTATE",
      outstandingBalance: 182400,
      payoffBalance: 180250,
      onTimeBalance: 214800,
      installmentAmount: 1710,
      monthlyRate: 0.0089,
      totalInstallments: 240,
      paidInstallments: 72,
      creditLimit: null,
      isActive: true,
      amortizationSystem: "SAC",
      cetMonthly: 0.0091,
      cetAnnual: 0.1147,
    },
    {
      id: "debt-card-future",
      name: "Parcelas futuras cartão (4 meses)",
      kind: "CREDIT_CARD",
      outstandingBalance: MONTHLY_REFERENCE.futureInstallments,
      payoffBalance: MONTHLY_REFERENCE.futureInstallments,
      onTimeBalance: MONTHLY_REFERENCE.futureInstallments,
      installmentAmount: 349.36,
      monthlyRate: 0.03,
      totalInstallments: 4,
      paidInstallments: 0,
      creditLimit: null,
      isActive: true,
    },
  ];

  const recurring: RecurringExpense[] = [
    {
      id: "rec-insurance",
      name: "Seguros bancários",
      amount: MONTHLY_REFERENCE.insurance,
      frequency: "monthly",
      alertLevel: "cut",
      categoryId: categoryId("seguros-taxas-assinaturas"),
      isActive: true,
    },
    {
      id: "rec-donations",
      name: "Doações recorrentes",
      amount: MONTHLY_REFERENCE.donations,
      frequency: "monthly",
      alertLevel: "review",
      categoryId: categoryId("seguros-taxas-assinaturas"),
      isActive: true,
    },
  ];

  const transactions: Transaction[] = [];
  let seq = 0;

  const push = (tx: Omit<Transaction, "id" | "createdAt">) => {
    seq += 1;
    const createdAt = iso(dateInMonth(0, 1));
    transactions.push({
      ...tx,
      accountId: tx.accountId ?? "acc-checking",
      id: `txn-demo-${seq}`,
      cleanFingerprint: null,
      updatedAt: createdAt,
      createdAt,
    });
  };

  for (let offset = -5; offset <= 0; offset++) {
    const isCurrent = offset === 0;
    const status = isCurrent ? "PENDING" : "RECEIVED";

    push({
      type: "INCOME",
      description: "Salário base — empregador principal",
      merchant: "Empregador Principal",
      amount: jitter(MONTHLY_REFERENCE.salary, offset, 1),
      occurredAt: iso(dateInMonth(offset, 5)),
      categoryId: categoryId("salario"),
      category: categories.find((c) => c.slug === "salario") ?? null,
      isReimbursable: false,
      reimbursementStatus: "NONE",
      installmentCurrent: null,
      installmentTotal: null,
      source: "MANUAL",
      paymentMethod: "PAYROLL",
    });

    push({
      type: "INCOME",
      description: "Adiantamento quinzenal",
      merchant: "Empregador Principal",
      amount: jitter(MONTHLY_REFERENCE.biweeklyAdvance, offset, 2),
      occurredAt: iso(dateInMonth(offset, 20)),
      categoryId: categoryId("salario"),
      category: categories.find((c) => c.slug === "salario") ?? null,
      isReimbursable: false,
      reimbursementStatus: "NONE",
      installmentCurrent: null,
      installmentTotal: null,
      source: "MANUAL",
      paymentMethod: "PAYROLL",
    });

    if (!isCurrent) {
      push({
        type: "INCOME",
        description: "Reembolso corporativo recebido (Pix empresa)",
        merchant: "Empresa",
        amount: jitter(980, offset, 3),
        occurredAt: iso(dateInMonth(offset, 25)),
        categoryId: categoryId("reembolsos"),
        category: categories.find((c) => c.slug === "reembolsos") ?? null,
        isReimbursable: false,
        reimbursementStatus: "NONE",
        installmentCurrent: null,
        installmentTotal: null,
        source: "MANUAL",
        paymentMethod: "PIX",
      });
    }

    const expenses: Array<{
      description: string;
      merchant: string;
      amount: number;
      day: number;
      slug: string;
      reimbursable?: boolean;
      installmentCurrent?: number;
      installmentTotal?: number;
      paymentMethod: Transaction["paymentMethod"];
    }> = [
      { description: "Parcela financiamento veicular", merchant: "Banco Financiador", amount: MONTHLY_REFERENCE.vehicleInstallment, day: 10, slug: "manutencao-carro", installmentCurrent: 38 + offset + 5, installmentTotal: 60, paymentMethod: "BOLETO" },
      { description: "Pagamento fatura cartão de crédito", merchant: "Cartão de Crédito", amount: MONTHLY_REFERENCE.cardInvoice, day: 12, slug: "compras-outros", paymentMethod: "BOLETO" },
      { description: "Parcelas futuras cartão de crédito", merchant: "Cartão de Crédito", amount: 349.36, day: 12, slug: "compras-outros", paymentMethod: "BOLETO" },
      { description: "Posto Shell — combustível", merchant: "Posto Shell", amount: jitter(486, offset, 4), day: 3, slug: "combustivel", paymentMethod: "CREDIT_CARD" },
      { description: "Supermercado Carrefour", merchant: "Carrefour", amount: jitter(968, offset, 5), day: 7, slug: "alimentacao", paymentMethod: "CREDIT_CARD" },
      { description: "Restaurante e delivery", merchant: "Restaurante", amount: jitter(562, offset, 6), day: 9, slug: "refeicao", paymentMethod: "CREDIT_CARD" },
      { description: "Drogaria — medicamentos", merchant: "Drogaria", amount: jitter(184, offset, 7), day: 14, slug: "saude-farmacia", paymentMethod: "DEBIT_CARD" },
      { description: "Seguro bancário — débito recorrente", merchant: "Seguros Banco", amount: MONTHLY_REFERENCE.insurance, day: 15, slug: "seguros-taxas-assinaturas", paymentMethod: "AUTO_DEBIT" },
      { description: "Doação recorrente", merchant: "ONG", amount: MONTHLY_REFERENCE.donations, day: 16, slug: "seguros-taxas-assinaturas", paymentMethod: "AUTO_DEBIT" },
      { description: "Oficina — manutenção preventiva", merchant: "Oficina", amount: jitter(348, offset, 8), day: 18, slug: "manutencao-carro", paymentMethod: "PIX" },
      { description: "Compras online e vestuário", merchant: "Loja Online", amount: jitter(436, offset, 9), day: 22, slug: "compras-outros", paymentMethod: "CREDIT_CARD" },
      { description: "Uber — deslocamento a trabalho", merchant: "Uber", amount: jitter(192, offset, 10), day: 6, slug: "deslocamento-uber", reimbursable: true, paymentMethod: "CREDIT_CARD" },
    ];

    if (isCurrent || offset % 2 === 0) {
      expenses.push({
        description: "Hotel e passagem — viagem corporativa",
        merchant: "Hotel Corporativo",
        amount: jitter(860, offset, 11),
        day: 19,
        slug: "viagens-hospedagem",
        reimbursable: true,
        paymentMethod: "CREDIT_CARD",
      });
    }

    for (const [index, expense] of expenses.entries()) {
      push({
        type: "EXPENSE",
        description: expense.description,
        merchant: expense.merchant,
        amount: expense.amount,
        occurredAt: iso(dateInMonth(offset, expense.day)),
        categoryId: categoryId(expense.slug),
        category: categories.find((c) => c.slug === expense.slug) ?? null,
        isReimbursable: Boolean(expense.reimbursable),
        reimbursementStatus: expense.reimbursable ? status : "NONE",
        installmentCurrent: expense.installmentCurrent ?? null,
        installmentTotal: expense.installmentTotal ?? null,
        source: "MANUAL",
        paymentMethod: expense.paymentMethod,
      });
      void index;
    }
  }

  const merchantRules: DemoMerchantRule[] = [
    {
      id: "rule-uber",
      merchantKey: "uber",
      categoryId: categoryId("deslocamento-uber"),
      reimbursable: true,
      hits: 12,
    },
    {
      id: "rule-shell",
      merchantKey: "posto shell",
      categoryId: categoryId("combustivel"),
      reimbursable: false,
      hits: 9,
    },
    {
      id: "rule-carrefour",
      merchantKey: "supermercado carrefour",
      categoryId: categoryId("alimentacao"),
      reimbursable: false,
      hits: 6,
    },
  ];

  return {
    initialized: true,
    users: [
      {
        id: "user-demo",
        firstName: "Alex",
        email: "demo@consultor.finance",
        passwordHash,
        emailVerified: iso(now),
        failedLoginAttempts: 0,
        lockedUntil: null,
        passwordUpdatedAt: iso(new Date(now.getTime() - 2 * 86_400_000)),
        sessionVersion: 1,
        twoFactorEnabled: false,
        twoFactorSecret: null,
        totpLastUsedCounter: null,
        locale: "pt-BR",
        createdAt: iso(new Date(now.getTime() - 90 * 86_400_000)),
      },
    ],
    categories,
    transactions,
    accounts,
    accountFingerprints: {},
    debts,
    recurring,
    refundPockets: new Map([["user-demo", 0]]),
    merchantRules,
    importBatches: [],
    investments: [
      {
        id: "inv-tesouro",
        name: "Tesouro Selic 2029",
        kind: "TESOURO",
        principal: 10_000,
        currentValue: 11_250,
        monthlyContribution: 500,
        startedAt: iso(new Date(now.getTime() - 180 * 86_400_000)),
        isActive: true,
      },
      {
        id: "inv-cdb",
        name: "CDB liquidez diária",
        kind: "CDB",
        principal: 7_000,
        currentValue: 7_420,
        monthlyContribution: 300,
        startedAt: iso(new Date(now.getTime() - 120 * 86_400_000)),
        isActive: true,
      },
    ],
    monthlySnapshots: [],
    creditCardStatements: [],
    payslips: [],
    auditLogs: [],
    duplicateDismissals: [],
    tokens: [],
    passwordHistory: [
      {
        id: "pwd-1",
        userId: "user-demo",
        passwordHash,
        createdAt: iso(new Date(now.getTime() - 2 * 86_400_000)),
      },
    ],
    recoveryCodes: [],
    loginFailureLocks: [],
    biWorkspaces: [],
    biBookmarks: [],
  };
}

export const DEMO_CREDENTIALS = {
  email: "demo@consultor.finance",
  password: "Demo@12345",
};
