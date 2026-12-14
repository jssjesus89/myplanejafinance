import type {
  ImportDocumentType,
  PaymentMethod,
  ReconciliationKind,
  TransactionType,
} from "@/lib/types";

export type RawDirection = "credit" | "debit";

export type RawRowKind = "CHARGE" | "REFUND" | "PAYMENT" | "INSTALLMENT" | "TRANSFER";

export type RawRow = {
  date: string;
  description: string;
  amount: number;
  /** Direção explícita quando o documento separa crédito/débito. */
  direction?: RawDirection;
  /** Classificação estrutural do lançamento dentro do documento. */
  kind?: RawRowKind;
  /** Saldo após o lançamento, quando disponível no extrato. */
  balance?: number | null;
  /** Cidade do estabelecimento, quando identificada na fatura. */
  city?: string | null;
  /** Tipo sugerido pelo parser (ex.: rubricas de holerite como INCOME/EXPENSE/TRANSFER). */
  type?: TransactionType;
  /** Categoria sugerida pelo parser (slug existente). */
  categorySlug?: string;
  /** Forma de pagamento inferida pelo parser. */
  paymentMethod?: PaymentMethod;
};

export type ParsedFile = {
  rows: RawRow[];
  /** Lançamentos futuros, agendados ou de faturas futuras (não efetivados). */
  futureRows?: RawRow[];
  source: "CSV" | "OFX" | "PDF" | "IMAGE";
  warnings: string[];
  meta: {
    lines: number;
    pages?: number;
    columns?: 1 | 2;
    sheets?: string[];
    ocr?: boolean;
  };
  /** Texto extraído localmente. Nunca sai do navegador. */
  text?: string;
};

export type BankStatementMetadata = {
  closingBalance: number | null;
  overdraftLimit: number | null;
  overdraftUsed: number | null;
  overdraftAvailable: number | null;
  totalIncome: number;
  totalExpenses: number;
  recurringIncome: number;
  extraIncome: number;
  pixTransfers: number;
  autoDebits: number;
  insurance: number;
  subscriptions: number;
  overdraftInterest: number;
  iof: number;
};

export type PayslipItemKind = "EARNING" | "DEDUCTION" | "TRANSFER" | "INFO";

export type PayslipRubricItem = {
  code: string;
  description: string;
  amount: number;
  quantity: number | null;
  kind: PayslipItemKind;
};

export type PayslipLoanItem = {
  bank: string;
  /** Hash estável do contrato; o número completo nunca sai do navegador. */
  contractRef: string;
  totalAmount: number;
  discountedAmount: number;
  outstandingReported: number;
};

export type PayslipMetadata = {
  /** Resumo legado (compatível com versões anteriores e com o Parecer). */
  baseSalary: number | null;
  advance: number | null;
  inss: number | null;
  irrf: number | null;
  payrollLoans: number | null;
  netRealIncome: number | null;
  /** Competência (REFERÊNCIA) separada da data de caixa (DATA DE PAGAMENTO). */
  referenceMonth?: string | null;
  referenceLabel?: string | null;
  payDate?: string | null;
  kind?: "MONTHLY" | "VACATION";
  isProvisional?: boolean;
  grossTotal?: number | null;
  deductionsTotal?: number | null;
  netTotal?: number | null;
  fgtsMonth?: number | null;
  fgts13?: number | null;
  fgtsBase?: number | null;
  fgts13Base?: number | null;
  inssBase?: number | null;
  irBase?: number | null;
  inssTotal?: number | null;
  irrfTotal?: number | null;
  consignadoTotal?: number | null;
  /** Rubricas de vencimento/desconto/transferência (sem bases nem FGTS). */
  items?: PayslipRubricItem[];
  /** Tabela de consignados do rodapé (banco + hash do contrato). */
  loans?: PayslipLoanItem[];
};

export type CreditCardMetadata = {
  invoiceTotal: number;
  /** Soma das compras efetivadas no ciclo. */
  totalPurchasesAmount?: number;
  chargesAmount?: number;
  installmentTotal: number;
  futureCommitted: number;
  reversed: number;
  reimbursableTotal: number;
  installmentCount: number;
  /** Datas do ciclo (ISO). */
  openingDate?: string | null;
  closingDate?: string | null;
  nextClosingDate?: string | null;
  dueDate?: string | null;
  /** Limite total do cartão, quando declarado no quadro consolidado. */
  creditLimit?: number | null;
  creditLimitTotal?: number | null;
  creditLimitUsed?: number | null;
  creditLimitAvailable?: number | null;
  /** CET mensal/anual do rotativo ou parcelamento, quando declarado. */
  cetMonthly?: number | null;
  cetAnnual?: number | null;
  /** Valor total das compras parceladas nas próximas faturas. */
  futureInstallmentsTotal?: number | null;
};

export type FinancingMetadata = {
  system: "PRICE" | "SAC" | null;
  installment: number | null;
  monthlyRate: number | null;
  annualRate: number | null;
  cetMonthly: number | null;
  cetAnnual: number | null;
  totalInstallments: number | null;
  paidInstallments: number | null;
  payoffBalance: number | null;
  onTimeBalance: number | null;
  savings: number | null;
};

export type OtherExpenseMetadata = {
  total: number;
  boletos: number;
  receipts: number;
  byCategory: Record<string, number>;
};

export type DocumentMetadata = {
  documentType: ImportDocumentType;
  bank?: BankStatementMetadata;
  payslip?: PayslipMetadata;
  creditCard?: CreditCardMetadata;
  financing?: FinancingMetadata;
  other?: OtherExpenseMetadata;
  totals: {
    total: number;
    income: number;
    expenses: number;
    reimbursable: number;
    installments: number;
  };
};

export type ParserContext = {
  rows: RawRow[];
  /** Lançamentos futuros/agendados separados das movimentações efetivadas. */
  futureRows?: RawRow[];
  text: string;
  fileName?: string;
};

export type ParserOutput = {
  rows: RawRow[];
  metadata: DocumentMetadata;
  warnings: string[];
};

export type SanitizedImportRow = {
  date: string;
  description: string;
  amount: number;
  type: TransactionType;
  installmentCurrent: number | null;
  installmentTotal: number | null;
  categorySlug?: string;
  categoryName?: string;
  isReimbursable: boolean;
  source: "CSV" | "OFX" | "PDF" | "IMAGE";
  reconciliationKind: ReconciliationKind | null;
  reconciliationLabel: string | null;
  rawPreview?: string;
};

export const DOCUMENT_TYPE_LABELS: Record<ImportDocumentType, string> = {
  BANK_STATEMENT: "Extrato bancário",
  PAYSLIP: "Folha de pagamento / holerite",
  CREDIT_CARD: "Fatura de cartão de crédito",
  FINANCING_VEHICLE: "Financiamento de veículo",
  FINANCING_REAL_ESTATE: "Financiamento imobiliário",
  OTHER_EXPENSE: "Outras despesas e boletos",
};

export const DOCUMENT_TYPE_HINTS: Record<ImportDocumentType, string> = {
  BANK_STATEMENT: "Saldos, cheque especial, Pix, débitos automáticos, seguros, assinaturas, juros e IOF.",
  PAYSLIP:
    "Vencimentos e descontos com base legal, INSS/IRRF, adiantamento, consignados, FGTS informativo, competência x data de pagamento e Renda Líquida Real.",
  CREDIT_CARD: "Compras à vista, parcelas XX/YY, saldo futuro comprometido e estornos.",
  FINANCING_VEHICLE: "PRICE/SAC, parcela, CET, parcelas pagas, saldo à vista vs. a prazo.",
  FINANCING_REAL_ESTATE: "PRICE/SAC, CET imobiliário, saldo presente e economia na quitação.",
  OTHER_EXPENSE: "Contas de consumo, boletos e recibos categorizados automaticamente.",
};
