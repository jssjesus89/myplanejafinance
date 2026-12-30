import type {
  ImportDocumentType,
  PaymentMethod,
  ReconciliationKind,
  StatementParserLayer,
  TransactionType,
} from "@/lib/types";

export type RawDirection = "credit" | "debit";

export type RawRowKind = "CHARGE" | "REFUND" | "PAYMENT" | "INSTALLMENT" | "TRANSFER";

export type RawAmountFormat =
  | "decimal-comma"
  | "dot-decimal"
  | "grouped-integer"
  | "integer";

export type RawReviewKind = "AMOUNT" | "SELF_TRANSFER" | "OTHER";

export const SKIPPED_LINE_REASONS = [
  "DATA_SEM_VALOR",
  "VALOR_INVALIDO",
  "POSSIVEL_NOISE",
  "LINHA_INCOMPLETA",
  "DATA_INVALIDA",
  "LIMITE_EXCEDIDO",
  "OUTRO",
] as const;

export type SkippedLineReason = (typeof SKIPPED_LINE_REASONS)[number];

/**
 * Linha com data que não virou lançamento. Existe apenas em memória local do
 * navegador (nunca é enviada no payload) e tem o trecho sanitizado na UI.
 */
export type ImportSkippedLine = {
  reason: SkippedLineReason;
  /** Trecho local da linha; a UI aplica sanitização antes de exibir. */
  excerpt: string;
  dateHint?: string | null;
};

export function isSuspiciousSkippedLineReason(reason: SkippedLineReason): boolean {
  return reason !== "POSSIVEL_NOISE";
}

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
  /** Linha marcada para revisão manual ("A revisar") no wizard (ex.: transferência própria). */
  needsReview?: boolean;
  /** Origem do alerta de revisão (valor fragmentado vs. transferência própria). */
  reviewKind?: RawReviewKind;
  /** Formato monetário detectado na origem (apenas em memória local). */
  amountFormat?: RawAmountFormat;
  hadDecimalSeparator?: boolean;
  /** Token monetário bruto detectado na linha (não sai do navegador). */
  amountRaw?: string;
  /** Valor potencialmente fragmentado/ambíguo: exige revisão antes do envio. */
  amountSuspect?: boolean;
  /** Motivos objetivos de suspeita de fragmentação (sem PII). */
  parseWarnings?: string[];
  /** Overrides manuais já aplicados na pré-visualização (vindos do wizard). */
  manualAmountOverride?: boolean;
  manualTypeOverride?: boolean;
  /**
   * Linha gerada a partir da seção real de encargos da fatura (juros, multa,
   * IOF etc.). Entra como despesa separada e fica fora do subtotal de compras.
   */
  statementCharge?: boolean;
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
  /**
   * Tabela de extrato reconstruída por coordenadas X/Y (PDF textual com as 7
   * colunas Data Mov./Nr. Doc/Histórico/Favorecido/CPF-CNPJ/Valor/Saldo).
   * Existe apenas em memória no navegador e nunca é enviada ao servidor.
   */
  statementTable?: string[][];
  /** Matrizes brutas (CSV/TSV/Excel/ODS) mantidas em memória para mapeamento manual. */
  rawTables?: Array<{ name?: string; matrix: string[][] }>;
  /** Linhas datadas ignoradas/não reconhecidas (somente memória local). */
  skippedLines?: ImportSkippedLine[];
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
  /** Conta alvo (opaca) selecionada no wizard; nunca identifica instituição. */
  accountId?: string | null;
  /** Camada fechada do parser (sem nome/COMPE/ISPB de banco). */
  parserLayer?: StatementParserLayer;
  /** Resultado da validação local Saldo Inicial + Entradas − Saídas ≈ Saldo Final. */
  balanceVerified?: boolean | null;
  openingBalance?: number | null;
};

/** Metadados de seleção do adaptador exibidos na pré-visualização (nunca PII). */
export type BankStatementParseInfo = {
  adapterId: string;
  adapterLabel: string;
  layer: 1 | 2 | 3 | 4;
  confidence: number;
  profileId?: string | null;
  bankName?: string | null;
  bankCode?: string | null;
  balanceVerified?: boolean | null;
  openingBalance?: number | null;
};

export type StatementManualMapping = {
  /** Linha inicial dos dados (1-based no arquivo original). */
  startRow: number;
  /** Índices de coluna 0-based. */
  dateColumn: number;
  descriptionColumn: number;
  amountColumn: number | null;
  creditColumn: number | null;
  debitColumn: number | null;
  directionColumn: number | null;
  invertSign: boolean;
};

export type StatementManualTableInfo = {
  sheetName?: string;
  headerRow: number;
  columnLabels: string[];
  sampleRows: string[][];
  totalRows: number;
  suggestedMapping: StatementManualMapping;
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
  /**
   * Total da fatura efetivamente declarado no documento (null/ausente quando
   * o parser não encontrou o total; distinto de `invoiceTotal`, que pode ser
   * apenas a soma das compras extraídas).
   */
  declaredInvoiceTotal?: number | null;
  /** Soma das compras efetivadas no ciclo. */
  totalPurchasesAmount?: number;
  /** Encargos reais cobrados na seção própria da fatura (0 quando não há). */
  chargesAmount?: number;
  /** Subtotal declarado de "Lançamentos no cartão"/"Lançamentos atuais" (Nível 1). */
  declaredPurchasesTotal?: number | null;
  /** Total da fatura anterior declarado no resumo. */
  previousInvoiceTotal?: number | null;
  /** Valor do último pagamento efetuado declarado no resumo. */
  lastPaymentAmount?: number | null;
  /** Data (ISO) do último pagamento efetuado declarado no resumo. */
  lastPaymentDate?: string | null;
  /** Saldo financiado/rolado da fatura anterior (anterior - pago ou explícito). */
  financedBalance?: number | null;
  /** Valor de "Próxima fatura" (informativo; nunca entra nas despesas do mês). */
  nextInvoiceAmount?: number | null;
  /** Valor de "Demais faturas" (informativo; nunca entra nas despesas do mês). */
  otherInvoicesAmount?: number | null;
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
  /**
   * Valor declarado de "Total para próximas faturas" (informativo). Distinto de
   * `futureCommitted`, que é calculado a partir das parcelas compradas.
   */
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
  /**
   * Hash opaco do contrato (FNV-1a duplo, formato `c<16 hex>`) calculado no
   * navegador a partir do número do contrato. Usado para correlacionar
   * reimportações de financiamento sem persistir o número completo.
   */
  externalRef?: string | null;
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
  /** Tabela estruturada reconstruída por coordenadas (PDF textual), se disponível. */
  statementTable?: string[][];
  /** Matrizes brutas (CSV/TSV/Excel/ODS) mantidas em memória para mapeamento manual. */
  rawTables?: ParsedFile["rawTables"];
  source?: ParsedFile["source"];
  referenceDate?: string;
};

export type ParserOutput = {
  rows: RawRow[];
  metadata: DocumentMetadata;
  warnings: string[];
  /** Adaptador/camada selecionado e confiança (exibido somente no cliente). */
  statementInfo?: BankStatementParseInfo;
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
