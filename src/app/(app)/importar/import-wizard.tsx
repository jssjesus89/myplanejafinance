"use client";

import * as React from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useSWRConfig } from "swr";
import {
  AlertTriangle,
  ArrowRight,
  Banknote,
  Briefcase,
  CalendarClock,
  Check,
  CheckCircle2,
  CreditCard,
  FileImage,
  FileSpreadsheet,
  FileText,
  Car,
  Home,
  Layers,
  Link2,
  Loader2,
  LockKeyhole,
  Pencil,
  ReceiptText,
  RotateCcw,
  ScanLine,
  ShieldCheck,
  SlidersHorizontal,
  Sparkles,
  Trash2,
  UploadCloud,
  User,
  Wallet,
  Wand2,
  X,
} from "lucide-react";
import { Alert } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input, Select } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { ApiError, getJson, postJson } from "@/lib/client";
import {
  detectHolderName,
  mergeFindings,
  redactDocumentText,
  sanitizeDescription,
  sanitizePayslipDescription,
  type RedactionFinding,
} from "@/lib/sanitizer";
import { categorize, inferScopeWithReason, normalizeMerchantKey } from "@/lib/categorizer";
import { parseDocument } from "@/lib/import/document";
import type { CreditCardExtractionInfo } from "@/lib/import/credit-card-cascade";
import { detectReconciliation } from "@/lib/import/reconcile";
import {
  MONEY_PARSE_WARNING_INTEGER,
  extractInstallment,
} from "@/lib/import/parse";
import {
  computeCreditCardReconciliation,
  RECONCILIATION_DEFAULT_TOLERANCE_CENTS,
  type CreditCardProofBlock,
  type CreditCardProofStatus,
  type CreditCardReconciliationResult,
} from "@/lib/import/credit-card-reconciliation";
import {
  categoryKindForTransactionType,
  findFallbackCategory,
  isCategoryKindCompatible,
} from "@/lib/finance/type-change";
import { moneyToCentsBigInt, tryParseMoney } from "@/lib/money";
import { isSuspiciousSkippedLineReason } from "@/lib/import/types";
import { countPayslipPII } from "@/lib/import/payslip";
import { inferPaymentMethod, normalizePaymentMethod } from "@/lib/finance/payment-method";
import { summarizePayslipItems } from "@/lib/finance/payslip";
import { buildStatementAccountMatchKey } from "@/lib/import/account-token";
import { computeFileContentHash } from "@/lib/import/content-hash";
import { parserLayerFromStatementInfo } from "@/lib/import/metadata";
import { nextAccountAlias } from "@/lib/accounts/alias";
import {
  defaultResolutionForDiffItem,
  isProvisionalPayslipUpgrade,
} from "@/lib/import/diff-resolution";
import type {
  ImportDiffItem,
  ImportDocumentStatus,
  ImportResolutionAction,
} from "@/lib/import/diff";
import {
  ImportDiffReviewPanel,
  type ImportDiffPreviewResponse,
} from "./import-diff-review-panel";
import type { PublicAccountDto } from "@/lib/accounts/consolidated";
import type {
  BankStatementParseInfo,
  DocumentMetadata,
  ImportSkippedLine,
  RawRow,
  StatementManualMapping,
  StatementManualTableInfo,
} from "@/lib/import/types";
import { useI18n } from "@/lib/i18n/provider";
import { usePrivacy } from "@/components/privacy/privacy-provider";
import type { MessageKey } from "@/lib/i18n";
import { AmountValue, MoneyColorLegend } from "@/components/ui/amount-value";
import {
  ScopeReasonBadge,
  ScopeToggle,
  scopeLabelKey,
} from "@/components/transaction-scope";
import type {
  Category,
  Debt,
  DebtKind,
  ImportDocumentType,
  ImportSource,
  PaymentMethod,
  ReconciliationKind,
  SanitizedRow,
  ScopeReason,
  StatementParserLayer,
  TransactionScope,
  TransactionType,
} from "@/lib/types";
import { cn, normalizeText } from "@/lib/utils";
import { PayslipPreview } from "./payslip-preview";

type Rule = { merchantKey: string; categorySlug: string; isReimbursable: boolean; hits: number };

type ImportResult = {
  imported: number;
  incomeImported?: number;
  expenseImported?: number;
  skipped: number;
  skippedDuplicateCount?: number;
  duplicateOverrideCount?: number;
  reconciled: number;
  contractsSaved?: number;
  rulesLearned: number;
  scopeSummary?: {
    personalCount?: number;
    professionalCount?: number;
    personalExpenseTotal?: number;
    professionalExpenseTotal?: number;
    professionalIncomeTotal?: number;
  };
  message: string;
  errors?: string[];
  sync?: {
    accountUpdated: boolean;
    accountBalance: number | null;
    overdraftLimit: number | null;
    accountId?: string | null;
    accountDisplayAlias?: string | null;
    retroactiveStatement?: boolean;
    recurringUpserted: number;
    debtsCreated: number;
    debtsUpdated: number;
    cardPaymentsReconciled?: number;
    crossAccountPairs?: number;
    payslipId?: string | null;
    payslipReplaced?: boolean;
    payslipKeptDefinitive?: boolean;
    payslipBankReconciled?: number;
    payslipLoansClosed?: number;
  };
  accountId?: string | null;
  accountDisplayAlias?: string | null;
  crossAccountPairs?: number;
  documentStatus?: ImportDocumentStatus;
  documentAlreadyImported?: boolean;
  previousImportAt?: string | null;
  skippedIdenticalCount?: number;
  replacedCount?: number;
  keptCount?: number;
  createdCount?: number;
  replacedMetadata?: boolean;
  payslip?: {
    id: string | null;
    replacedProvisional: boolean;
    keptDefinitive: boolean;
    loansCreated: number;
    loansUpdated: number;
    loansClosed: number;
    bankReconciled: number;
  };
};

type ContractDraft = {
  mode: "NONE" | "CREATE" | "UPDATE";
  debtId: string;
  name: string;
  kind: DebtKind;
};

const FINANCING_DEBT_KIND: Partial<Record<ImportDocumentType, DebtKind>> = {
  FINANCING_VEHICLE: "VEHICLE",
  FINANCING_REAL_ESTATE: "REAL_ESTATE",
};

const DOCUMENT_ICONS: Record<ImportDocumentType, React.ComponentType<{ className?: string }>> = {
  BANK_STATEMENT: Banknote,
  PAYSLIP: Wallet,
  CREDIT_CARD: CreditCard,
  FINANCING_VEHICLE: Car,
  FINANCING_REAL_ESTATE: Home,
  OTHER_EXPENSE: ReceiptText,
};

function transactionTypeFor(
  documentType: ImportDocumentType,
  direction: "credit" | "debit" | undefined,
  description: string,
): TransactionType {
  if (documentType === "PAYSLIP") return "INCOME";
  if (documentType === "BANK_STATEMENT") {
    if (direction === "credit") return "INCOME";
    const normalized = description.toLowerCase();
    if (normalized.includes("estorno") || normalized.includes("devolucao")) return "REFUND";
    return "EXPENSE";
  }
  if (documentType === "CREDIT_CARD") return "EXPENSE";
  return "EXPENSE";
}

function metadataPayload(
  metadata: DocumentMetadata,
  options?: { accountId?: string | null; parserLayer?: StatementParserLayer },
) {
  const { documentType: _documentType, totals: _totals, ...rest } = metadata;
  void _documentType;
  void _totals;
  if (rest.bank) {
    const rawBank = rest.bank as Record<string, unknown>;
    const safeBank: Record<string, unknown> = { ...rawBank };
    // Defesa em profundidade: nunca envia identificadores de instituição.
    for (const legacyKey of ["adapterId", "profileId", "bankCode", "bankName"]) {
      delete safeBank[legacyKey];
    }
    if (options?.accountId) safeBank.accountId = options.accountId;
    if (options?.parserLayer) safeBank.parserLayer = options.parserLayer;
    (rest as { bank?: Record<string, unknown> }).bank = safeBank;
  }
  if (rest.payslip?.items?.length) {
    rest.payslip = {
      ...rest.payslip,
      items: rest.payslip.items.map((item) => {
        const sanitized = sanitizePayslipDescription(item.description);
        return {
          ...item,
          description: sanitized.text || `Rubrica ${item.code}`.slice(0, 80),
        };
      }),
    };
  }
  return rest;
}

function proofStatusLabelKey(status: CreditCardProofStatus): MessageKey {
  if (status === "OK") return "import.proof.status.ok";
  if (status === "DIVERGENTE") return "import.proof.status.divergent";
  return "import.proof.status.undeclared";
}

function proofStatusVariant(
  status: CreditCardProofStatus,
): "success" | "destructive" | "warning" {
  if (status === "OK") return "success";
  if (status === "DIVERGENTE") return "destructive";
  return "warning";
}

function CreditCardProofRow({
  labelKey,
  block,
  testId,
  hintKey,
}: {
  labelKey: MessageKey;
  block: CreditCardProofBlock;
  testId: string;
  hintKey?: MessageKey;
}) {
  const { t } = useI18n();
  const { formatMoney: formatCurrency } = usePrivacy();
  return (
    <div className="rounded-lg border bg-background/60 p-2" data-testid={testId}>
      <div className="flex flex-wrap items-center justify-between gap-1">
        <span className="text-[11px] font-medium">{t(labelKey)}</span>
        <Badge
          variant={proofStatusVariant(block.status)}
          className="text-[9px]"
          data-testid={`${testId}-status`}
        >
          {t(proofStatusLabelKey(block.status))}
        </Badge>
      </div>
      {hintKey ? (
        <p className="mt-0.5 text-[9px] text-muted-foreground">{t(hintKey)}</p>
      ) : null}
      {block.status !== "NAO_DECLARADO" ? (
        <p
          className="mt-1 text-[10px] tabular-nums text-muted-foreground"
          data-testid={`${testId}-values`}
        >
          {t("import.proof.calculated")}: {formatCurrency(block.calculatedTotal ?? 0)} ·{" "}
          {t("import.proof.declared")}: {formatCurrency(block.declaredTotal ?? 0)}
          {block.status === "DIVERGENTE" && block.differenceAbs !== null
            ? ` · ${t("import.reconciliation.difference", {
                value: formatCurrency(block.differenceAbs),
              })}`
            : null}
        </p>
      ) : null}
    </div>
  );
}

function CreditCardInformativeSummary({
  metadata,
  reconciliation,
  extractionInfo,
  totalToImport,
}: {
  metadata: DocumentMetadata;
  reconciliation: CreditCardReconciliationResult;
  extractionInfo: CreditCardExtractionInfo | null;
  totalToImport: number;
}) {
  const { t, formatDate } = useI18n();
  const { formatMoney: formatCurrency } = usePrivacy();
  const card = metadata.creditCard;
  if (!card) return null;
  const valueOrDash = (value: number | null | undefined) =>
    typeof value === "number" && Number.isFinite(value) ? formatCurrency(value) : "—";
  const lastPaymentDate = card.lastPaymentDate
    ? formatDate(
        /^\d{4}-\d{2}-\d{2}$/.test(card.lastPaymentDate)
          ? `${card.lastPaymentDate}T12:00:00.000Z`
          : card.lastPaymentDate,
      )
    : "—";
  return (
    <div
      className="mb-3 rounded-xl border border-sky-500/30 bg-sky-500/5 p-3"
      data-testid="import-card-summary"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-xs font-semibold">{t("import.summary.title")}</p>
        <Badge variant="outline" className="text-[9px]">
          {t("import.summary.informativeBadge")}
        </Badge>
      </div>
      <p className="mt-0.5 text-[10px] text-muted-foreground">{t("import.summary.subtitle")}</p>
      {extractionInfo ? (
        <p
          className="mt-1 text-[10px] font-medium text-sky-700 dark:text-sky-300"
          data-testid="import-extraction-pass"
        >
          {t(
            extractionInfo.pass === 1
              ? "import.extraction.pass1"
              : extractionInfo.method === "OCR"
                ? "import.extraction.pass2Ocr"
                : "import.extraction.pass2",
          )}
        </p>
      ) : null}

      <div className="mt-2 grid gap-x-4 gap-y-1 text-[11px] sm:grid-cols-2 lg:grid-cols-3">
        <div className="flex items-center justify-between gap-2">
          <span className="text-muted-foreground">{t("import.summary.nextInvoice")}</span>
          <strong className="tabular-nums" data-testid="import-summary-next-invoice">
            {valueOrDash(card.nextInvoiceAmount)}
          </strong>
        </div>
        <div className="flex items-center justify-between gap-2">
          <span className="text-muted-foreground">{t("import.summary.otherInvoices")}</span>
          <strong className="tabular-nums" data-testid="import-summary-other-invoices">
            {valueOrDash(card.otherInvoicesAmount)}
          </strong>
        </div>
        <div className="flex items-center justify-between gap-2">
          <span className="text-muted-foreground">{t("import.summary.futureTotal")}</span>
          <strong className="tabular-nums" data-testid="import-summary-future-total">
            {valueOrDash(card.futureInstallmentsTotal)}
          </strong>
        </div>
        <div className="flex items-center justify-between gap-2">
          <span className="text-muted-foreground">{t("import.summary.limitTotal")}</span>
          <strong className="tabular-nums" data-testid="import-summary-limit-total">
            {valueOrDash(card.creditLimitTotal ?? card.creditLimit)}
          </strong>
        </div>
        <div className="flex items-center justify-between gap-2">
          <span className="text-muted-foreground">{t("import.summary.limitUsed")}</span>
          <strong className="tabular-nums" data-testid="import-summary-limit-used">
            {valueOrDash(card.creditLimitUsed)}
          </strong>
        </div>
        <div className="flex items-center justify-between gap-2">
          <span className="text-muted-foreground">{t("import.summary.limitAvailable")}</span>
          <strong className="tabular-nums" data-testid="import-summary-limit-available">
            {valueOrDash(card.creditLimitAvailable)}
          </strong>
        </div>
        <div className="flex items-center justify-between gap-2">
          <span className="text-muted-foreground">{t("import.summary.previousInvoice")}</span>
          <strong className="tabular-nums" data-testid="import-summary-previous-invoice">
            {valueOrDash(card.previousInvoiceTotal)}
          </strong>
        </div>
        <div className="flex items-center justify-between gap-2">
          <span className="text-muted-foreground">{t("import.summary.lastPayment")}</span>
          <strong className="tabular-nums" data-testid="import-summary-last-payment">
            {valueOrDash(card.lastPaymentAmount)}
            {card.lastPaymentAmount !== null && card.lastPaymentAmount !== undefined
              ? ` · ${lastPaymentDate}`
              : ""}
          </strong>
        </div>
        <div className="flex items-center justify-between gap-2">
          <span className="text-muted-foreground">{t("import.summary.financedBalance")}</span>
          <strong className="tabular-nums" data-testid="import-summary-financed">
            {valueOrDash(card.financedBalance)}
          </strong>
        </div>
        <div className="flex items-center justify-between gap-2">
          <span className="text-muted-foreground">{t("import.summary.declaredPurchases")}</span>
          <strong className="tabular-nums" data-testid="import-summary-declared-purchases">
            {valueOrDash(card.declaredPurchasesTotal)}
          </strong>
        </div>
        <div className="flex items-center justify-between gap-2">
          <span className="text-muted-foreground">{t("import.summary.realCharges")}</span>
          <strong className="tabular-nums" data-testid="import-summary-charges">
            {valueOrDash(card.chargesAmount)}
          </strong>
        </div>
        <div className="flex items-center justify-between gap-2 rounded-md border border-emerald-500/30 bg-emerald-500/5 px-2 py-1">
          <span className="font-medium">{t("import.summary.totalToImport")}</span>
          <strong className="tabular-nums" data-testid="import-included-total">
            {formatCurrency(totalToImport)}
          </strong>
        </div>
      </div>

      <div className="mt-3 grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
        <CreditCardProofRow
          labelKey="import.proof.level1"
          block={reconciliation.level1}
          testId="import-proof-level1"
          hintKey="import.proof.level1Hint"
        />
        <CreditCardProofRow
          labelKey="import.proof.level2"
          block={reconciliation.level2}
          testId="import-proof-level2"
          hintKey="import.proof.level2Hint"
        />
        <CreditCardProofRow
          labelKey="import.proof.nextInvoices"
          block={reconciliation.bonus.nextInvoices}
          testId="import-proof-next-invoices"
        />
        <CreditCardProofRow
          labelKey="import.proof.limitUsage"
          block={reconciliation.bonus.limitUsage}
          testId="import-proof-limit-usage"
        />
        <CreditCardProofRow
          labelKey="import.proof.limitTotal"
          block={reconciliation.bonus.limitTotal}
          testId="import-proof-limit-total"
        />
      </div>
    </div>
  );
}

const AMBIGUOUS_SCOPE_EXPENSE_SLUGS = new Set([
  "deslocamento-uber",
  "combustivel",
  "refeicao",
  "viagens-hospedagem",
]);
const AMBIGUOUS_SCOPE_EXPENSE_PATTERN =
  /\b(uber|99|99app|taxi|cabify|indriver|posto|combustivel|gasolina|etanol|diesel|restaurante|refeicao|delivery|hotel|pousada|viagem|passagem|aereo|voo|pedagio|estacionamento)\b/;

function rowScope(row: SanitizedRow): TransactionScope {
  if (row.type === "TRANSFER") return "PERSONAL";
  if (row.scope) return row.scope;
  if (row.type === "EXPENSE" && row.isReimbursable) return "PROFESSIONAL";
  return "PERSONAL";
}

function withRowScope(
  row: SanitizedRow,
  scope: TransactionScope,
  reason: ScopeReason,
): SanitizedRow {
  return {
    ...row,
    scope: row.type === "TRANSFER" ? "PERSONAL" : scope,
    scopeReason: reason,
    isReimbursable: row.type === "EXPENSE" && scope === "PROFESSIONAL",
  };
}

/**
 * Itens potencialmente ambíguos para o filtro "A revisar": mobilidade/apps,
 * combustível, refeição, viagem/hotel (sem regra memorizada/manual) ou
 * créditos Pix/TED não PAYROLL sem regra memorizada.
 */
function hasAmountAlert(row: SanitizedRow): boolean {
  return Boolean(
    row.amountSuspect ||
      row.reviewKind === "AMOUNT" ||
      (row.parseWarnings?.length ?? 0) > 0,
  );
}

function needsScopeReview(row: SanitizedRow): boolean {
  if (hasAmountAlert(row)) return true;
  if (row.needsReview) return true;
  if (row.type === "TRANSFER") return false;
  if (row.scopeReason === "merchant_rule" || row.scopeReason === "manual") return false;
  if (row.type === "INCOME") {
    const method = normalizePaymentMethod(row.paymentMethod);
    if (method === "PAYROLL") return false;
    return method === "PIX" || method === "TED_DOC";
  }
  if (AMBIGUOUS_SCOPE_EXPENSE_SLUGS.has(row.categorySlug ?? "")) return true;
  return AMBIGUOUS_SCOPE_EXPENSE_PATTERN.test(normalizeText(row.description ?? ""));
}

async function fetchAccountsList(): Promise<PublicAccountDto[]> {
  try {
    const data = await getJson<{ accounts?: PublicAccountDto[] }>("/api/accounts");
    return Array.isArray(data.accounts) ? data.accounts : [];
  } catch {
    return [];
  }
}

export function ImportWizard({
  categories,
  merchantRules,
  debts,
}: {
  categories: Category[];
  merchantRules: Rule[];
  debts: Debt[];
}) {
  const router = useRouter();
  const { mutate: mutateSWR } = useSWRConfig();
  const { t, formatPercent, categoryName } = useI18n();
  const { formatMoney: formatCurrency, maskAmounts, maskedValue } = usePrivacy();
  const amountEditHint = maskAmounts
    ? t("import.amount.editHintMasked")
    : t("import.amount.editHint");
  const displayParseWarning = (warning: string) =>
    maskAmounts ? warning.replace(/\([^)]*\)/g, "(••••)") : warning;
  const docTypeLabel = (type: ImportDocumentType) => t(`import.docType.${type}` as MessageKey);
  const docTypeHint = (type: ImportDocumentType) => t(`import.docHint.${type}` as MessageKey);
  // Rótulo 100% neutro: nunca exibe nome/sigla/COMPE/ISPB do banco na UI/DOM.
  const statementAdapterLabel = (info: BankStatementParseInfo | null | undefined) => {
    if (!info) return "";
    if (info.adapterId === "generic-bank-statement") return t("import.adapter.genericLabel");
    if (info.adapterId === "manual-mapping") return t("import.adapter.manualLabel");
    if (info.layer === 1) return t("import.adapter.dedicatedLabel");
    if (info.layer === 2) return t("import.adapter.profileLabel");
    return t("import.adapter.genericLabel");
  };
  const inputRef = React.useRef<HTMLInputElement>(null);
  const [fileInfo, setFileInfo] = React.useState<{ name: string; size: number } | null>(null);
  const [documentType, setDocumentType] = React.useState<ImportDocumentType>("BANK_STATEMENT");
  const [source, setSource] = React.useState<Exclude<ImportSource, "MANUAL">>("CSV");
  const [rows, setRows] = React.useState<SanitizedRow[]>([]);
  const [futureRows, setFutureRows] = React.useState<SanitizedRow[]>([]);
  const [metadata, setMetadata] = React.useState<DocumentMetadata | null>(null);
  const [extractionInfo, setExtractionInfo] = React.useState<CreditCardExtractionInfo | null>(null);
  const [statementInfo, setStatementInfo] = React.useState<BankStatementParseInfo | null>(null);
  const [manualTable, setManualTable] = React.useState<StatementManualTableInfo | null>(null);
  const [adapterOverride, setAdapterOverride] = React.useState<string>("");
  const [accounts, setAccounts] = React.useState<PublicAccountDto[]>([]);
  const [accountSelection, setAccountSelection] = React.useState<string>("");
  const [accountMatchKey, setAccountMatchKey] = React.useState<string | null>(null);
  const [accountResolveState, setAccountResolveState] = React.useState<
    "idle" | "matched" | "unmatched"
  >("idle");
  const [manualMappingDraft, setManualMappingDraft] =
    React.useState<StatementManualMapping | null>(null);
  const [smartParseAssist, setSmartParseAssist] = React.useState<"idle" | "used" | "fallback">(
    "idle",
  );
  const [detection, setDetection] = React.useState<{
    documentType: ImportDocumentType;
    confidence: number;
  } | null>(null);
  const [sheets, setSheets] = React.useState<Array<{ name: string; rowCount: number }>>([]);
  const [selectedSheets, setSelectedSheets] = React.useState<string[]>([]);
  const [ocrPageLimit, setOcrPageLimit] = React.useState(12);
  const [pendingFile, setPendingFile] = React.useState<File | null>(null);
  const [contract, setContract] = React.useState<ContractDraft>({
    mode: "NONE",
    debtId: "",
    name: "",
    kind: "OTHER",
  });
  const [batchCategory, setBatchCategory] = React.useState("");
  const [findings, setFindings] = React.useState<RedactionFinding[]>([]);
  const [piiRows, setPiiRows] = React.useState(0);
  const [warnings, setWarnings] = React.useState<string[]>([]);
  const [parsing, setParsing] = React.useState(false);
  const [ocrProgress, setOcrProgress] = React.useState<{ message: string; progress: number } | null>(
    null,
  );
  const [sending, setSending] = React.useState(false);
  const [dragging, setDragging] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);
  const [result, setResult] = React.useState<ImportResult | null>(null);
  const [categoryEditNotice, setCategoryEditNotice] = React.useState<{
    index: number;
    description: string;
    merchantKey: string;
  } | null>(null);
  const [ruleSaveState, setRuleSaveState] = React.useState<"idle" | "saving" | "saved" | "error">(
    "idle",
  );
  const [ruleSaveError, setRuleSaveError] = React.useState<string | null>(null);
  const [rowFilter, setRowFilter] = React.useState<"ALL" | "PERSONAL" | "PROFESSIONAL" | "REVIEW">(
    "ALL",
  );
  const [scopeEditNotice, setScopeEditNotice] = React.useState<{
    index: number;
    description: string;
    merchantKey: string;
    scope: TransactionScope;
  } | null>(null);
  const [scopeRuleSaveState, setScopeRuleSaveState] = React.useState<
    "idle" | "saving" | "saved" | "error"
  >("idle");
  const [scopeRuleSaveError, setScopeRuleSaveError] = React.useState<string | null>(null);
  const [linkableOpportunity, setLinkableOpportunity] = React.useState(false);
  const [contentHash, setContentHash] = React.useState<string | null>(null);
  const [diffPreview, setDiffPreview] = React.useState<ImportDiffPreviewResponse | null>(null);
  const [diffLoading, setDiffLoading] = React.useState(false);
  const [diffError, setDiffError] = React.useState<string | null>(null);
  const [diffReloadNonce, setDiffReloadNonce] = React.useState(0);
  const [diffActions, setDiffActions] = React.useState<
    Record<number, ImportResolutionAction>
  >({});
  const [replaceDocumentMetadata, setReplaceDocumentMetadata] = React.useState(true);
  const [confirmReversePocket, setConfirmReversePocket] = React.useState(false);
  const [skippedLines, setSkippedLines] = React.useState<ImportSkippedLine[]>([]);
  const [editingAmountIndex, setEditingAmountIndex] = React.useState<number | null>(null);
  const [amountDraft, setAmountDraft] = React.useState("");
  const [amountErrors, setAmountErrors] = React.useState<Record<number, string>>({});
  const [confirmIntegrityAccepted, setConfirmIntegrityAccepted] = React.useState(false);

  const refreshAccounts = React.useCallback(async (): Promise<PublicAccountDto[]> => {
    const list = await fetchAccountsList();
    setAccounts(list);
    return list;
  }, []);

  React.useEffect(() => {
    let active = true;
    void fetchAccountsList().then((list) => {
      if (active) setAccounts(list);
    });
    return () => {
      active = false;
    };
  }, []);

  const tRef = React.useRef(t);
  tRef.current = t;

  const parserLayerForPayload = React.useMemo<StatementParserLayer | undefined>(() => {
    if (!(documentType === "BANK_STATEMENT" && statementInfo)) return undefined;
    return smartParseAssist === "used"
      ? "SMART_PARSE"
      : parserLayerFromStatementInfo({
          layer: statementInfo.layer,
          manual: statementInfo.adapterId === "manual-mapping",
        });
  }, [documentType, statementInfo, smartParseAssist]);

  // Payload base (sanitizado) compartilhado pelo preview-diff e pelo POST final.
  const importBasePayload = React.useMemo(() => {
    const existingAccountId = accountSelection.startsWith("existing:")
      ? accountSelection.slice("existing:".length)
      : null;
    const isNewSelection = accountSelection === "new";
    const payload: Record<string, unknown> = {
      source,
      documentType,
      metadata: metadata
        ? metadataPayload(metadata, {
            accountId: existingAccountId,
            parserLayer: parserLayerForPayload,
          })
        : undefined,
      rows: rows
        .filter((row) => !row.excluded)
        .map((row) => {
          const scope = row.type === "TRANSFER" ? "PERSONAL" : rowScope(row);
          return {
            date: row.date,
            description: row.description,
            amount: row.amount,
            type: row.type ?? "EXPENSE",
            installmentCurrent: row.installmentCurrent ?? null,
            installmentTotal: row.installmentTotal ?? null,
            categorySlug: row.categorySlug,
            scope,
            isReimbursable: row.type === "EXPENSE" && scope === "PROFESSIONAL",
            paymentMethod: row.paymentMethod ?? undefined,
            reconciliationKind: row.reconciliationKind ?? null,
            source,
            ...(row.statementCharge ? { statementCharge: true } : {}),
            ...(row.manualAmountOverride ? { manualAmountOverride: true } : {}),
            ...(row.manualTypeOverride ? { manualTypeOverride: true } : {}),
          };
        }),
    };
    if (contentHash) payload.contentHash = contentHash;
    if (documentType === "BANK_STATEMENT" && statementInfo) {
      if (isNewSelection) {
        payload.targetAccount = { mode: "NEW" };
      } else if (existingAccountId) {
        payload.targetAccount = { mode: "EXISTING", accountId: existingAccountId };
      }
      if (accountMatchKey) payload.accountMatchKey = accountMatchKey;
    }
    const financing = metadata?.financing;
    if (contract.mode !== "NONE" && financing) {
      payload.contracts = [
        {
          mode: contract.mode,
          debtId: contract.mode === "UPDATE" ? contract.debtId : undefined,
          name: contract.name.trim(),
          kind: contract.kind,
          outstandingBalance: financing.payoffBalance ?? financing.installment ?? 0,
          payoffBalance: financing.payoffBalance,
          onTimeBalance: financing.onTimeBalance,
          installmentAmount: financing.installment,
          monthlyRate: financing.cetMonthly ?? financing.monthlyRate ?? 0,
          totalInstallments: financing.totalInstallments,
          paidInstallments: financing.paidInstallments ?? 0,
          amortizationSystem: financing.system,
          cetMonthly: financing.cetMonthly,
          cetAnnual: financing.cetAnnual,
          externalRef: financing.externalRef ?? null,
        },
      ];
    }
    return payload;
  }, [
    source,
    documentType,
    metadata,
    rows,
    contentHash,
    accountSelection,
    statementInfo,
    accountMatchKey,
    parserLayerForPayload,
    contract,
  ]);

  const previewPayloadRef = React.useRef(importBasePayload);
  previewPayloadRef.current = importBasePayload;

  // Só os campos de origem disparam nova comparação; edições de curadoria
  // (categoria/escopo da pré-visualização) não refazem a chamada read-only.
  const previewRequestKey = React.useMemo(
    () =>
      JSON.stringify({
        documentType,
        source,
        contentHash,
        metadata: importBasePayload.metadata ?? null,
        targetAccount: importBasePayload.targetAccount ?? null,
        accountMatchKey: importBasePayload.accountMatchKey ?? null,
        contracts: importBasePayload.contracts ?? null,
        rows: rows
          .filter((row) => !row.excluded)
          .map((row) => ({
            date: row.date,
            description: row.description,
            amount: row.amount,
            type: row.type ?? "EXPENSE",
            installmentCurrent: row.installmentCurrent ?? null,
            installmentTotal: row.installmentTotal ?? null,
            paymentMethod: row.paymentMethod ?? null,
            reconciliationKind: row.reconciliationKind ?? null,
            statementCharge: row.statementCharge === true,
            manualAmountOverride: row.manualAmountOverride === true,
            manualTypeOverride: row.manualTypeOverride === true,
          })),
      }),
    [documentType, source, contentHash, importBasePayload, rows],
  );

  React.useEffect(() => {
    const needsAccount =
      documentType === "BANK_STATEMENT" && Boolean(statementInfo) && !accountSelection;
    if (parsing || !metadata || rows.length === 0 || !contentHash || needsAccount) {
      setDiffPreview(null);
      setDiffLoading(false);
      setDiffError(null);
      return;
    }
    let cancelled = false;
    setDiffLoading(true);
    setDiffError(null);
    setDiffActions({});
    setReplaceDocumentMetadata(true);
    setConfirmReversePocket(false);
    void postJson<ImportDiffPreviewResponse>(
      "/api/import/preview-diff",
      previewPayloadRef.current,
    )
      .then((data) => {
        if (cancelled) return;
        setDiffPreview(data);
      })
      .catch((err) => {
        if (cancelled) return;
        setDiffPreview(null);
        setDiffError(
          err instanceof ApiError ? err.message : tRef.current("import.diff.error"),
        );
      })
      .finally(() => {
        if (!cancelled) setDiffLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [
    previewRequestKey,
    diffReloadNonce,
    parsing,
    metadata,
    rows.length,
    contentHash,
    documentType,
    statementInfo,
    accountSelection,
  ]);

  const reset = () => {
    setFileInfo(null);
    setRows([]);
    setFutureRows([]);
    setMetadata(null);
    setExtractionInfo(null);
    setStatementInfo(null);
    setManualTable(null);
    setAdapterOverride("");
    setAccountSelection("");
    setAccountMatchKey(null);
    setAccountResolveState("idle");
    setManualMappingDraft(null);
    setSmartParseAssist("idle");
    setDetection(null);
    setSheets([]);
    setSelectedSheets([]);
    setPendingFile(null);
    setContract({ mode: "NONE", debtId: "", name: "", kind: "OTHER" });
    setBatchCategory("");
    setFindings([]);
    setPiiRows(0);
    setWarnings([]);
    setError(null);
    setResult(null);
    setOcrProgress(null);
    setCategoryEditNotice(null);
    setRuleSaveState("idle");
    setRuleSaveError(null);
    setRowFilter("ALL");
    setScopeEditNotice(null);
    setScopeRuleSaveState("idle");
    setScopeRuleSaveError(null);
    setLinkableOpportunity(false);
    setContentHash(null);
    setDiffPreview(null);
    setDiffLoading(false);
    setDiffError(null);
    setDiffActions({});
    setReplaceDocumentMetadata(true);
    setConfirmReversePocket(false);
    setSkippedLines([]);
    setEditingAmountIndex(null);
    setAmountDraft("");
    setAmountErrors({});
    setConfirmIntegrityAccepted(false);
    if (inputRef.current) inputRef.current.value = "";
  };

  const processFile = async (
    file: File,
    sheetSelection?: string[],
    parseOverrides?: {
      adapterId?: string | null;
      manualMapping?: StatementManualMapping | null;
    },
  ) => {
    setError(null);
    setResult(null);
    setLinkableOpportunity(false);
    setRowFilter("ALL");
    setScopeEditNotice(null);
    setScopeRuleSaveState("idle");
    setScopeRuleSaveError(null);
    setCategoryEditNotice(null);
    setRuleSaveState("idle");
    setRuleSaveError(null);
    setStatementInfo(null);
    setManualTable(null);
    setManualMappingDraft(null);
    setRows([]);
    setFutureRows([]);
    setMetadata(null);
    setExtractionInfo(null);
    setAccountSelection("");
    setAccountMatchKey(null);
    setAccountResolveState("idle");
    setSmartParseAssist("idle");
    setContentHash(null);
    setDiffPreview(null);
    setDiffLoading(false);
    setDiffError(null);
    setDiffActions({});
    setReplaceDocumentMetadata(true);
    setConfirmReversePocket(false);
    setSkippedLines([]);
    setEditingAmountIndex(null);
    setAmountDraft("");
    setAmountErrors({});
    setConfirmIntegrityAccepted(false);
    setParsing(true);
    setFileInfo({ name: file.name, size: file.size });
    setPendingFile(file);
    setOcrProgress(null);

    try {
      const localContentHash = await computeFileContentHash(file);
      setContentHash(localContentHash);
      const parsed = await parseDocument(file, documentType, {
        selectedSheets: sheetSelection,
        ocrPageLimit,
        adapterId: parseOverrides?.adapterId ?? (adapterOverride || null),
        manualMapping: parseOverrides?.manualMapping ?? null,
        onProgress: (message, progress) =>
          setOcrProgress({ message, progress: Math.round(progress * 100) }),
      });
      setSource(parsed.source);
      setWarnings(parsed.warnings);
      setMetadata(parsed.metadata);
      setExtractionInfo(parsed.extraction ?? null);
      setStatementInfo(parsed.statementInfo ?? null);
      setManualTable(parsed.manualTable ?? null);
      setManualMappingDraft(
        parseOverrides?.manualMapping ?? parsed.manualTable?.suggestedMapping ?? null,
      );

      // Correspondência anônima de conta (BANK_STATEMENT): token efêmero
      // perfil+sufixo(4) → /api/accounts/resolve devolve apenas accountId|null.
      const matchKey =
        documentType === "BANK_STATEMENT"
          ? buildStatementAccountMatchKey({
              statementInfo: parsed.statementInfo ?? null,
              text: parsed.text ?? "",
            })
          : null;
      setAccountMatchKey(matchKey);
      if (documentType === "BANK_STATEMENT") {
        const currentAccounts = await refreshAccounts();
        let matchedAccountId: string | null = null;
        if (matchKey) {
          try {
            const resolved = await postJson<{ accountId?: string | null }>(
              "/api/accounts/resolve",
              { accountMatchKey: matchKey },
            );
            if (
              resolved.accountId &&
              currentAccounts.some(
                (account) => account.id === resolved.accountId && account.isActive !== false,
              )
            ) {
              matchedAccountId = resolved.accountId;
            }
          } catch {
            matchedAccountId = null;
          }
        }
        if (matchedAccountId) {
          setAccountSelection(`existing:${matchedAccountId}`);
          setAccountResolveState("matched");
        } else {
          setAccountSelection("");
          setAccountResolveState("unmatched");
        }
      } else {
        setAccountSelection("");
        setAccountResolveState("idle");
      }
      setDetection({
        documentType: parsed.detection.documentType,
        confidence: parsed.detection.confidence,
      });
      setSheets(parsed.sheets ?? []);
      setSelectedSheets(sheetSelection ?? parsed.sheets?.map((sheet) => sheet.name) ?? []);

      const holderName = detectHolderName(parsed.text ?? "");
      const redactionResults: Array<ReturnType<typeof sanitizeDescription>> = [];
      const sanitizedRows: SanitizedRow[] = [];
      const localSkipped: ImportSkippedLine[] = [];
      let rowsWithPii = 0;

      // Linhas datadas que o parser não conseguiu converter: ficam apenas em
      // memória local, com trecho sanitizado antes de qualquer exibição.
      for (const skipped of parsed.skippedLines ?? []) {
        if (localSkipped.length >= 200) break;
        const cleanExcerpt = sanitizeDescription(skipped.excerpt ?? "", {
          holderName,
          transactionContext: true,
        }).text.slice(0, 160);
        localSkipped.push({
          reason: skipped.reason,
          excerpt: cleanExcerpt || t("import.skipped.emptyExcerpt"),
          dateHint: skipped.dateHint ?? null,
        });
      }

      const sanitizeRows = (rawRows: typeof parsed.rows, allowReconciliation: boolean) => {
        const output: SanitizedRow[] = [];
        for (const raw of rawRows) {
          const redaction = sanitizeDescription(raw.description, {
            holderName,
            transactionContext: true,
          });
          redactionResults.push(redaction);
          if (redaction.hadPII) rowsWithPii += 1;
          if (!redaction.text) {
            if (localSkipped.length < 200) {
              localSkipped.push({
                reason: "LINHA_INCOMPLETA",
                excerpt: t("import.skipped.emptyExcerpt"),
                dateHint: raw.date,
              });
            }
            continue;
          }

          const rawHasIntegerFormat =
            raw.amountFormat === "integer" ||
            raw.amountFormat === "grouped-integer" ||
            raw.hadDecimalSeparator === false;
          const parseWarnings = Array.from(
            new Set([
              ...(raw.parseWarnings ?? []),
              ...(rawHasIntegerFormat &&
              !(raw.parseWarnings ?? []).some((warning) =>
                warning.includes("sem centavos"),
              )
                ? [MONEY_PARSE_WARNING_INTEGER]
                : []),
            ]),
          );
          const amountSuspect = Boolean(
            raw.amountSuspect || rawHasIntegerFormat || parseWarnings.length > 0,
          );
          const reviewKind =
            raw.reviewKind ??
            (amountSuspect ? ("AMOUNT" as const) : raw.needsReview ? ("OTHER" as const) : undefined);
          const needsReview = Boolean(raw.needsReview || amountSuspect);

          const isPayslipDoc = documentType === "PAYSLIP";
          const installment = extractInstallment(raw.description);
          const baseType: TransactionType =
            raw.type ?? transactionTypeFor(documentType, raw.direction, redaction.text);
          const categorization = categorize({
            description: redaction.text,
            amount: raw.amount,
            merchantRules,
            categories,
            type: baseType === "INCOME" ? "INCOME" : "EXPENSE",
          });
          const reconciliation =
            !allowReconciliation ||
            isPayslipDoc ||
            raw.type === "INCOME" ||
            raw.kind === "PAYMENT" ||
            raw.kind === "TRANSFER"
              ? null
              : detectReconciliation({ description: redaction.text, amount: raw.amount }, debts);
          const type: TransactionType = raw.type
            ? raw.type
            : reconciliation
              ? "TRANSFER"
              : baseType;

          const isIncome = type === "INCOME";
          const compatibleCategories = categories.filter((category) =>
            isIncome ? category.kind === "INCOME" : category.kind !== "INCOME",
          );
          const hasCategory = (slug: string) =>
            compatibleCategories.some((category) => category.slug === slug);
          const requestedSlug =
            raw.categorySlug && hasCategory(raw.categorySlug) ? raw.categorySlug : undefined;
          const salarySlug =
            isIncome &&
            /salario|provento|adiantamento|folha|vencimento/.test(redaction.text.toLowerCase()) &&
            hasCategory("salario")
              ? "salario"
              : undefined;
          const fallbackSlug = isIncome
            ? hasCategory("outras-receitas")
              ? "outras-receitas"
              : "salario"
            : hasCategory("outros")
              ? "outros"
              : "compras-outros";
          const categorySlug =
            requestedSlug ??
            salarySlug ??
            (hasCategory(categorization.categorySlug) ? categorization.categorySlug : fallbackSlug);
          const categoryName =
            categories.find((category) => category.slug === categorySlug)?.name ??
            categorization.categoryName;

          const paymentMethod: PaymentMethod =
            raw.paymentMethod ??
            (isPayslipDoc
              ? "PAYROLL"
              : inferPaymentMethod({
                  documentType,
                  description: redaction.text,
                  direction: raw.direction,
                  source: parsed.source,
                }));

          // Escopo unificado no navegador: mesma inferência determinística do
          // servidor (MerchantRule > viagem/mobilidade > categoria > pessoal).
          const merchantKey = normalizeMerchantKey(redaction.text);
          const compatibleRules = merchantRules.filter((rule) => {
            const ruleCategory = categories.find((item) => item.slug === rule.categorySlug);
            if (!ruleCategory) return false;
            return type === "INCOME"
              ? ruleCategory.kind === "INCOME"
              : ruleCategory.kind !== "INCOME";
          });
          const scopeInference = inferScopeWithReason({
            type,
            description: redaction.text,
            merchant: merchantKey,
            categorySlug,
            paymentMethod,
            merchantRules: compatibleRules,
          });
          const scope: TransactionScope =
            type === "TRANSFER" || isPayslipDoc ? "PERSONAL" : scopeInference.scope;
          const scopeReason: ScopeReason =
            type === "TRANSFER" || isPayslipDoc ? "category_default" : scopeInference.reason;

          output.push({
            date: raw.date,
            description: redaction.text,
            amount: raw.amount,
            type,
            installmentCurrent: installment.current,
            installmentTotal: installment.total,
            categorySlug,
            categoryName,
            isReimbursable: type === "EXPENSE" && scope === "PROFESSIONAL",
            scope,
            scopeReason,
            source: parsed.source,
            paymentMethod,
            reconciliationKind: (reconciliation?.kind ?? null) as ReconciliationKind | null,
            reconciliationLabel: reconciliation?.label ?? null,
            originalAmount: raw.amount,
            originalType: type,
            manualAmountOverride: false,
            manualTypeOverride: false,
            amountSuspect,
            parseWarnings: parseWarnings.length ? parseWarnings : undefined,
            originalAmountSuspect: amountSuspect,
            originalParseWarnings: parseWarnings.length ? [...parseWarnings] : undefined,
            originalCategorySlug: categorySlug,
            originalCategoryName: categoryName,
            categoryAutoAdjusted: false,
            reviewKind,
            ...(raw.statementCharge ? { statementCharge: true } : {}),
            ...(needsReview ? { needsReview: true } : {}),
          });
        }
        return output;
      };

      sanitizedRows.push(...sanitizeRows(parsed.rows, true));
      const sanitizedFuture = sanitizeRows(parsed.futureRows ?? [], false);

      // Camada 4 — quando o fallback genérico tem baixa confiança e o arquivo
      // ainda não foi resolvido por adaptador/perfil/mapeamento manual, aciona
      // o smart-parse existente com amostra compacta 100% sanitizada (≤ 32 KB).
      const lowConfidenceBank =
        documentType === "BANK_STATEMENT" &&
        parsed.statementInfo?.layer === 3 &&
        parsed.statementInfo.confidence < 0.55 &&
        !parseOverrides?.adapterId &&
        !parseOverrides?.manualMapping &&
        !adapterOverride;
      if (lowConfidenceBank && parsed.text?.trim()) {
        try {
          const compact = parsed.text
            .split(/\r?\n/)
            .filter((line) => line.trim())
            .slice(0, 80)
            .join("\n");
          const sanitizedSample = redactDocumentText(compact, {
            holderName,
            transactionContext: true,
          }).text.slice(0, 30_000);
          if (sanitizedSample.trim().length >= 20) {
            const assisted = await postJson<{
              rows?: Array<{
                date: string;
                description: string;
                amount: number;
                direction?: "credit" | "debit";
                amountSuspect?: boolean;
                parseWarnings?: string[];
              }>;
            }>("/api/import/smart-parse", { text: sanitizedSample });
            if (assisted.rows?.length) {
              setSmartParseAssist("used");
              if (sanitizedRows.length === 0) {
                const smartRaw: RawRow[] = assisted.rows.map((row) => ({
                  date: row.date,
                  description: row.description,
                  amount: row.amount,
                  direction: row.direction,
                  amountSuspect: row.amountSuspect === true,
                  parseWarnings: row.parseWarnings,
                  ...(row.amountSuspect
                    ? { needsReview: true, reviewKind: "AMOUNT" as const }
                    : {}),
                }));
                sanitizedRows.push(...sanitizeRows(smartRaw, true));
              }
            } else {
              setSmartParseAssist("fallback");
            }
          }
        } catch {
          // Fallback imediato: mantém o resultado heurístico e o mapeamento manual.
          setSmartParseAssist("fallback");
        }
      }

      const financingKind = FINANCING_DEBT_KIND[documentType];
      if (financingKind && parsed.metadata.financing) {
        setContract({
          mode: "NONE",
          debtId: "",
          name:
            documentType === "FINANCING_REAL_ESTATE"
              ? t("import.contractRealEstateDefault")
              : t("import.contractVehicleDefault"),
          kind: financingKind,
        });
      }

      setRows(sanitizedRows);
      setFutureRows(sanitizedFuture);
      setSkippedLines(localSkipped);
      const mergedFindings = mergeFindings(redactionResults);
      const payslipPii = documentType === "PAYSLIP" ? countPayslipPII(parsed.text ?? "") : 0;
      if (payslipPii > 0) {
        mergedFindings.push({ type: t("import.payslipPiiType"), count: payslipPii });
      }
      setFindings(mergedFindings);
      setPiiRows(rowsWithPii + (payslipPii > 0 ? 1 : 0));

      if (!sanitizedRows.length) {
        const actionable = parsed.warnings.find((warning) =>
          /OCR do PDF indisponível|OCR local não reconheceu|Nenhum lançamento reconhecido|Baixa confiança|Estrutura do extrato|mapeamento manual/i.test(
            warning,
          ),
        );
        setError(
          actionable ??
            parsed.warnings[0] ??
            t("import.errNoValid"),
        );
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : t("import.errRead"));
      setRows([]);
      setFutureRows([]);
      setMetadata(null);
    } finally {
      setParsing(false);
      setOcrProgress(null);
    }
  };

  const onDrop = (event: React.DragEvent<HTMLLabelElement>) => {
    event.preventDefault();
    setDragging(false);
    const file = event.dataTransfer.files?.[0];
    if (file) void processFile(file);
  };

  const updateRow = (index: number, patch: Partial<SanitizedRow>) => {
    setRows((list) => list.map((row, i) => (i === index ? { ...row, ...patch } : row)));
  };

  const toggleRowIncluded = (index: number) => {
    setRows((list) =>
      list.map((row, i) => (i === index ? { ...row, excluded: !row.excluded } : row)),
    );
  };

  const clearAmountError = (index: number) => {
    setAmountErrors((current) => {
      if (!(index in current)) return current;
      const next = { ...current };
      delete next[index];
      return next;
    });
  };

  const validateAmountDraft = (
    draft: string,
  ): { ok: true; amount: number } | { ok: false; error: string } => {
    const parsed = tryParseMoney(draft);
    if (!parsed.ok) {
      if (parsed.issue === "EMPTY") {
        return { ok: false, error: t("import.amount.error.EMPTY") };
      }
      if (parsed.issue === "INTERNAL_WHITESPACE") {
        return { ok: false, error: t("import.amount.error.INTERNAL_WHITESPACE") };
      }
      if (parsed.issue === "TOO_LONG") {
        return { ok: false, error: t("import.amount.error.TOO_LONG") };
      }
      if (parsed.issue === "OVERFLOW") {
        return { ok: false, error: t("import.amount.error.OVERFLOW") };
      }
      if (parsed.issue === "CONFLICTING_SIGN") {
        return { ok: false, error: t("import.amount.error.CONFLICTING_SIGN") };
      }
      return {
        ok: false,
        error: maskAmounts
          ? t("import.amount.error.INVALID_FORMAT_MASKED")
          : t("import.amount.error.INVALID_FORMAT"),
      };
    }
    if (parsed.negative || parsed.explicitDirection === "debit" || parsed.signedCents < 0) {
      return { ok: false, error: t("import.amount.error.NEGATIVE") };
    }
    if (parsed.amount <= 0) {
      return { ok: false, error: t("import.amount.error.ZERO") };
    }
    if (parsed.amount > 1_000_000) {
      return { ok: false, error: t("import.amount.error.MAX") };
    }
    return { ok: true, amount: Number(parsed.amount.toFixed(2)) };
  };

  const startAmountEdit = (index: number) => {
    const row = rows[index];
    if (!row) return;
    setEditingAmountIndex(index);
    setAmountDraft(row.amount.toFixed(2).replace(".", ","));
    clearAmountError(index);
  };

  const handleAmountDraftChange = (index: number, value: string) => {
    setAmountDraft(value);
    const validation = validateAmountDraft(value);
    setAmountErrors((current) => {
      const next = { ...current };
      if (validation.ok) delete next[index];
      else next[index] = validation.error;
      return next;
    });
  };

  const cancelAmountEdit = () => {
    if (editingAmountIndex !== null) clearAmountError(editingAmountIndex);
    setEditingAmountIndex(null);
    setAmountDraft("");
  };

  const confirmAmountEdit = (index: number) => {
    const row = rows[index];
    if (!row) return;
    const validation = validateAmountDraft(amountDraft);
    if (!validation.ok) {
      setAmountErrors((current) => ({ ...current, [index]: validation.error }));
      return;
    }
    const original = row.originalAmount ?? row.amount;
    const nextAmount = validation.amount;
    const manualAmountOverride =
      moneyToCentsBigInt(nextAmount) !== moneyToCentsBigInt(original);
    const keepReview = Boolean(
      (row.reviewKind && row.reviewKind !== "AMOUNT") ||
        (row.needsReview && row.reviewKind !== "AMOUNT" && !row.amountSuspect),
    );
    const nextRow: SanitizedRow = {
      ...row,
      amount: nextAmount,
      manualAmountOverride,
      amountSuspect: false,
      parseWarnings: [],
      amountReviewed: true,
      reviewKind: keepReview ? row.reviewKind : undefined,
      needsReview: keepReview,
    };
    updateRow(index, {
      amount: nextRow.amount,
      manualAmountOverride: nextRow.manualAmountOverride,
      amountSuspect: nextRow.amountSuspect,
      parseWarnings: nextRow.parseWarnings,
      amountReviewed: nextRow.amountReviewed,
      reviewKind: nextRow.reviewKind,
      needsReview: nextRow.needsReview,
    });
    clearAmountError(index);
    setEditingAmountIndex(null);
    setAmountDraft("");
    // Se a linha saiu de "A revisar" após a correção, volta para "Todas" para
    // que o usuário veja o valor corrigido e o selo de alteração manual.
    if (rowFilter === "REVIEW" && !needsScopeReview(nextRow)) {
      setRowFilter("ALL");
    }
  };

  const restoreOriginalAmount = (index: number) => {
    const row = rows[index];
    if (!row) return;
    const original = row.originalAmount ?? row.amount;
    const restoreWarnings = row.originalParseWarnings ?? [];
    const restoreSuspect = Boolean(row.originalAmountSuspect || restoreWarnings.length > 0);
    const keepOtherReview = Boolean(row.reviewKind && row.reviewKind !== "AMOUNT");
    updateRow(index, {
      amount: original,
      manualAmountOverride: false,
      amountSuspect: restoreSuspect,
      parseWarnings: restoreWarnings.length ? [...restoreWarnings] : [],
      originalAmountSuspect: row.originalAmountSuspect,
      amountReviewed: false,
      reviewKind: restoreSuspect ? "AMOUNT" : keepOtherReview ? row.reviewKind : undefined,
      needsReview: restoreSuspect || keepOtherReview,
    });
    clearAmountError(index);
    if (editingAmountIndex === index) {
      setEditingAmountIndex(null);
      setAmountDraft("");
    }
  };

  const changeRowType = (index: number, nextType: TransactionType) => {
    const row = rows[index];
    if (!row) return;
    const currentType = row.type ?? "EXPENSE";
    if (nextType === currentType) return;
    const originalType = row.originalType ?? currentType;
    const manualTypeOverride = nextType !== originalType;

    // Compatibilidade de categoria via regras puras de type-change.ts.
    let baseSlug = row.categorySlug;
    let baseName = row.categoryName;
    let baseAuto = row.categoryAutoAdjusted === true;
    if (nextType === originalType && row.originalCategorySlug && baseAuto) {
      baseSlug = row.originalCategorySlug;
      baseName = row.originalCategoryName;
      baseAuto = false;
    }
    const baseCategory = categories.find((item) => item.slug === baseSlug) ?? null;
    const expectedKind = categoryKindForTransactionType(nextType);
    const compatible =
      expectedKind === null
        ? true
        : baseCategory
          ? isCategoryKindCompatible(nextType, baseCategory.kind)
          : false;
    let nextSlug = baseSlug;
    let nextName = baseName;
    let autoAdjusted = baseAuto;
    if (!compatible) {
      const fallback = findFallbackCategory(categories, nextType);
      nextSlug = fallback?.slug;
      nextName = fallback?.name;
      // Mesmo sem categoria fallback cadastrada, a linha fica sem categoria de
      // despesa incompatível e o aviso continua visível ao usuário.
      autoAdjusted = true;
    }
    if (nextType === "TRANSFER") autoAdjusted = false;

    updateRow(index, {
      type: nextType,
      manualTypeOverride,
      categorySlug: nextSlug,
      categoryName: nextName,
      categoryAutoAdjusted: autoAdjusted,
      autoAdjustedCategorySlug: autoAdjusted ? nextSlug : undefined,
      scope: nextType === "TRANSFER" ? "PERSONAL" : row.scope,
      scopeReason: nextType === "TRANSFER" ? "category_default" : row.scopeReason,
      isReimbursable: nextType === "EXPENSE" ? row.isReimbursable : false,
      reconciliationKind: manualTypeOverride ? null : row.reconciliationKind,
      reconciliationLabel: manualTypeOverride ? null : row.reconciliationLabel,
    });
    setCategoryEditNotice(null);
  };

  const restoreOriginalType = (index: number) => {
    const row = rows[index];
    if (!row) return;
    changeRowType(index, row.originalType ?? row.type ?? "EXPENSE");
  };

  const changeRowCategory = (index: number, slug: string) => {
    const row = rows[index];
    if (!row || !slug) return;
    const category = categories.find((item) => item.slug === slug);
    updateRow(index, {
      categorySlug: slug,
      categoryName: category?.name,
      categoryAutoAdjusted: false,
      autoAdjustedCategorySlug: undefined,
    });
    setCategoryEditNotice({
      index,
      description: row.description,
      merchantKey: normalizeMerchantKey(row.description),
    });
    setRuleSaveState("idle");
    setRuleSaveError(null);
  };

  const applyCategoryToSame = () => {
    if (!categoryEditNotice) return;
    const slug = rows[categoryEditNotice.index]?.categorySlug;
    if (!slug) return;
    const categoryName = categories.find((category) => category.slug === slug)?.name;
    setRows((list) =>
      list.map((row) =>
        normalizeMerchantKey(row.description) === categoryEditNotice.merchantKey
          ? { ...row, categorySlug: slug, categoryName }
          : row,
      ),
    );
  };

  const memorizeImportRule = async () => {
    if (!categoryEditNotice) return;
    const row = rows[categoryEditNotice.index];
    if (!row?.categorySlug || categoryEditNotice.merchantKey.length < 2) {
      setRuleSaveState("error");
      setRuleSaveError(t("import.errRuleMerchant"));
      return;
    }
    setRuleSaveState("saving");
    setRuleSaveError(null);
    try {
      await postJson("/api/merchant-rules", {
        merchantKey: categoryEditNotice.merchantKey,
        categorySlug: row.categorySlug,
        reimbursable: rowScope(row) === "PROFESSIONAL",
      });
      setRuleSaveState("saved");
    } catch (err) {
      setRuleSaveState("error");
      setRuleSaveError(
        err instanceof ApiError ? err.message : t("toast.memorizeError"),
      );
    }
  };

  const changeRowScope = (index: number, nextScope: TransactionScope) => {
    const row = rows[index];
    if (!row || row.type === "TRANSFER") return;
    if (rowScope(row) === nextScope) return;
    const updated = withRowScope(row, nextScope, "manual");
    updateRow(index, {
      scope: updated.scope,
      scopeReason: updated.scopeReason,
      isReimbursable: updated.isReimbursable,
    });
    setScopeEditNotice({
      index,
      description: row.description,
      merchantKey: normalizeMerchantKey(row.description),
      scope: nextScope,
    });
    setScopeRuleSaveState("idle");
    setScopeRuleSaveError(null);
  };

  const applyScopeToSame = () => {
    if (!scopeEditNotice) return;
    const row = rows[scopeEditNotice.index];
    if (!row || row.type === "TRANSFER") return;
    const targetScope = scopeEditNotice.scope;
    const targetType = row.type;
    setRows((list) =>
      list.map((item, index) =>
        index !== scopeEditNotice.index &&
        item.type === targetType &&
        normalizeMerchantKey(item.description) === scopeEditNotice.merchantKey
          ? withRowScope(item, targetScope, "manual")
          : item,
      ),
    );
  };

  const memorizeScopeFromImport = async () => {
    if (!scopeEditNotice) return;
    const row = rows[scopeEditNotice.index];
    if (!row?.categorySlug || scopeEditNotice.merchantKey.length < 2) {
      setScopeRuleSaveState("error");
      setScopeRuleSaveError(t("import.errRuleMerchant"));
      return;
    }
    setScopeRuleSaveState("saving");
    setScopeRuleSaveError(null);
    try {
      await postJson("/api/merchant-rules", {
        merchantKey: scopeEditNotice.merchantKey,
        categorySlug: row.categorySlug,
        reimbursable: scopeEditNotice.scope === "PROFESSIONAL",
      });
      setScopeRuleSaveState("saved");
    } catch (err) {
      setScopeRuleSaveState("error");
      setScopeRuleSaveError(
        err instanceof ApiError ? err.message : t("toast.memorizeError"),
      );
    }
  };

  const applyBatchCategory = () => {
    const category = categories.find((item) => item.slug === batchCategory);
    if (!category) return;
    setRows((list) =>
      list.map((row) => {
        // Isolamento contábil: categoria de receita só se aplica a entradas;
        // categoria de saída só se aplica a despesas/estornos (TRANSFER neutro).
        const compatible =
          row.type !== "TRANSFER" && isCategoryKindCompatible(row.type, category.kind);
        return compatible
          ? {
              ...row,
              categorySlug: category.slug,
              categoryName: category.name,
              categoryAutoAdjusted: false,
              autoAdjustedCategorySlug: undefined,
            }
          : row;
      }),
    );
  };

  const applyBatchScope = (scope: TransactionScope) => {
    const visibleIndices = new Set(
      rows
        .map((row, index) => ({ row, index }))
        .filter(({ row }) => {
          if (rowFilter === "ALL") return true;
          if (rowFilter === "REVIEW") return needsScopeReview(row);
          if (row.type === "TRANSFER") return false;
          return rowScope(row) === rowFilter;
        })
        .map((item) => item.index),
    );
    setRows((list) =>
      list.map((row, index) =>
        visibleIndices.has(index) && row.type !== "TRANSFER"
          ? withRowScope(row, scope, "manual")
          : row,
      ),
    );
    setScopeRuleSaveState("idle");
    setScopeRuleSaveError(null);
  };

  const reconciliation = React.useMemo(
    () =>
      documentType === "CREDIT_CARD"
        ? computeCreditCardReconciliation({
            // A prova real usa TODAS as linhas extraídas (mesmo desmarcadas na
            // pré-visualização) e nunca é adulterada por exclusões manuais.
            rows: rows.map((row) => ({
              amount: row.amount,
              type: row.type,
              statementCharge: row.statementCharge === true,
            })),
            metadata: metadata ?? null,
            toleranceCents: RECONCILIATION_DEFAULT_TOLERANCE_CENTS,
          })
        : null,
    [documentType, metadata, rows],
  );
  const amountAlertCount = rows.filter(hasAmountAlert).length;
  const manualAmountOverrideCount = rows.filter(
    (row) => row.manualAmountOverride === true,
  ).length;
  const suspiciousSkippedLines = skippedLines.filter((line) =>
    isSuspiciousSkippedLineReason(line.reason),
  );
  const mismatchBeyondTolerance = reconciliation?.status === "MISMATCH";
  const primaryDifferenceAbs =
    reconciliation?.level2.status === "DIVERGENTE" &&
    reconciliation.level2.differenceAbs !== null
      ? reconciliation.level2.differenceAbs
      : reconciliation?.level1.status === "DIVERGENTE" &&
          reconciliation.level1.differenceAbs !== null
        ? reconciliation.level1.differenceAbs
        : (reconciliation?.differenceAbs ?? null);
  const skippedBlockingEnabled =
    documentType !== "PAYSLIP" &&
    documentType !== "FINANCING_VEHICLE" &&
    documentType !== "FINANCING_REAL_ESTATE";
  const needsIntegrityConfirmation = Boolean(
    mismatchBeyondTolerance ||
      (skippedBlockingEnabled && suspiciousSkippedLines.length > 0),
  );
  const amountErrorsCount = Object.keys(amountErrors).length;
  const reconciliationSignature = reconciliation
    ? `${reconciliation.status}:${reconciliation.level1.differenceCents ?? "null"}:${
        reconciliation.level2.differenceCents ?? "null"
      }:${suspiciousSkippedLines.length}`
    : `none:${suspiciousSkippedLines.length}`;

  React.useEffect(() => {
    setConfirmIntegrityAccepted(false);
  }, [reconciliationSignature]);

  const submit = async () => {
    if (!rows.length) return;
    if (
      editingAmountIndex !== null ||
      amountErrorsCount > 0 ||
      amountAlertCount > 0
    ) {
      setError(t("import.amountAlertsBlocked"));
      return;
    }
    if (needsIntegrityConfirmation && !confirmIntegrityAccepted) {
      setError(t("import.integrityBlocked"));
      return;
    }
    const existingAccountId = accountSelection.startsWith("existing:")
      ? accountSelection.slice("existing:".length)
      : null;
    const isNewAccountSelection = accountSelection === "new";
    if (
      documentType === "BANK_STATEMENT" &&
      statementInfo &&
      !existingAccountId &&
      !isNewAccountSelection
    ) {
      setError(t("import.account.requiredText"));
      return;
    }
    setSending(true);
    setError(null);

    const financing = metadata?.financing;
    if (contract.mode !== "NONE" && (!financing || !(financing.payoffBalance ?? 0) || !contract.name.trim())) {
      setError(
        t("import.errContract"),
      );
      setSending(false);
      return;
    }

    const submitUpgrade = isProvisionalPayslipUpgrade(diffPreview?.metadataDiff ?? []);
    const actionForItem = (item: ImportDiffItem): ImportResolutionAction =>
      diffActions[item.rowIndex] ??
      defaultResolutionForDiffItem(item, { provisionalUpgrade: submitUpgrade });
    const pendingDiffResolutions = (diffPreview?.items ?? [])
      .filter((item) => item.status === "DIFF_FOUND")
      .map((item) => {
        const action = actionForItem(item);
        return {
          rowIndex: item.rowIndex,
          action,
          ...(action === "REPLACE"
            ? {
                ...(item.existingTransactionId
                  ? { existingTransactionId: item.existingTransactionId }
                  : {}),
                ...(item.expectedUpdatedAt
                  ? { expectedUpdatedAt: item.expectedUpdatedAt }
                  : {}),
              }
            : {}),
        };
      });
    const pocketReplacePending = (diffPreview?.items ?? []).some(
      (item) =>
        item.status === "DIFF_FOUND" &&
        item.affectsRefundPocket &&
        actionForItem(item) === "REPLACE",
    );
    if (pocketReplacePending && !confirmReversePocket) {
      setError(t("import.diff.pocket.required"));
      setSending(false);
      return;
    }

    // Payload mínimo: nenhum nome de arquivo, CPF, conta, cartão, banco ou texto bruto.
    const pendingDuplicateResolutions = (diffPreview?.items ?? [])
      .filter(
        (item) =>
          item.status === "NEW" &&
          item.isDuplicateSuspect === true &&
          diffActions[item.rowIndex] === "CREATE_NEW",
      )
      .map((item) => ({ rowIndex: item.rowIndex, action: "CREATE_NEW" as const }));
    const payload: Record<string, unknown> = {
      ...importBasePayload,
      replaceDocumentMetadata,
    };
    const allResolutions = [...pendingDiffResolutions, ...pendingDuplicateResolutions];
    if (allResolutions.length > 0) payload.resolutions = allResolutions;
    if (pocketReplacePending && confirmReversePocket) payload.confirmReversePocket = true;

    // Atalho pós-importação: créditos INCOME PROFISSIONAL não PAYROLL +
    // despesas PROFISSIONAL (criadas como PENDING) => vincular em view=work.
    const hasProfessionalCredit = rows.some(
      (row) =>
        !row.excluded &&
        row.type === "INCOME" &&
        rowScope(row) === "PROFESSIONAL" &&
        normalizePaymentMethod(row.paymentMethod) !== "PAYROLL",
    );
    const hasProfessionalExpense = rows.some(
      (row) => !row.excluded && row.type === "EXPENSE" && rowScope(row) === "PROFESSIONAL",
    );

    try {
      const data = await postJson<ImportResult>("/api/import", payload);
      setResult(data);
      setLinkableOpportunity(
        data.imported > 0 && hasProfessionalCredit && hasProfessionalExpense,
      );
      setRows([]);
      setFutureRows([]);
      setMetadata(null);
      setExtractionInfo(null);
      setStatementInfo(null);
      setAccountSelection("");
      setAccountMatchKey(null);
      setAccountResolveState("idle");
      setContentHash(null);
      setDiffPreview(null);
      setDiffLoading(false);
      setDiffError(null);
      setDiffActions({});
      setReplaceDocumentMetadata(true);
      setConfirmReversePocket(false);
      setSkippedLines([]);
      setEditingAmountIndex(null);
      setAmountDraft("");
      setAmountErrors({});
      setConfirmIntegrityAccepted(false);
      setScopeEditNotice(null);
      setCategoryEditNotice(null);
      void refreshAccounts();
      // Limpa o cache SWR e o cache de RSC para o Dashboard refletir na hora.
      await mutateSWR(() => true, undefined, { revalidate: false });
      router.prefetch("/dashboard");
      router.refresh();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : t("import.errImport"));
      if (err instanceof ApiError && err.code === "IMPORT_CONFLICT") {
        setDiffReloadNonce((value) => value + 1);
      }
    } finally {
      setSending(false);
    }
  };

  const DocumentIcon = DOCUMENT_ICONS[documentType];
  const piiTotal = findings.reduce((acc, finding) => acc + finding.count, 0);
  const includedRows = rows.filter((row) => !row.excluded);
  const includedRowCount = includedRows.length;
  const reimbursableCount = includedRows.filter(
    (row) => row.type === "EXPENSE" && rowScope(row) === "PROFESSIONAL",
  ).length;
  const reconciledCount = includedRows.filter((row) => row.reconciliationKind).length;
  // Total a importar: somente linhas marcadas; entradas e saídas entram,
  // estornos abatem e transferências são neutras.
  const total = includedRows.reduce((acc, row) => {
    const amount = Number.isFinite(row.amount) ? row.amount : 0;
    if (row.type === "INCOME" || row.type === "EXPENSE") return acc + amount;
    if (row.type === "REFUND") return acc - amount;
    return acc;
  }, 0);
  const activeAccounts = accounts.filter((account) => account.isActive !== false);
  const selectedExistingAccountId = accountSelection.startsWith("existing:")
    ? accountSelection.slice("existing:".length)
    : null;
  const selectedExistingAccount =
    accounts.find((account) => account.id === selectedExistingAccountId) ?? null;
  const nextAliasForNewAccount = nextAccountAlias(accounts);
  const accountChoiceMissing =
    documentType === "BANK_STATEMENT" && Boolean(statementInfo) && !accountSelection;
  const selectedAccountAlias =
    accountSelection === "new"
      ? nextAliasForNewAccount
      : selectedExistingAccount?.displayAlias ?? "";

  const rowMatchesFilter = React.useCallback(
    (row: SanitizedRow, filter: typeof rowFilter) => {
      if (filter === "ALL") return true;
      if (filter === "REVIEW") return needsScopeReview(row);
      if (row.type === "TRANSFER") return false;
      return rowScope(row) === filter;
    },
    [],
  );

  const visibleRows = React.useMemo(
    () =>
      rows
        .map((row, index) => ({ row, index }))
        .filter(({ row }) => rowMatchesFilter(row, rowFilter)),
    [rows, rowFilter, rowMatchesFilter],
  );

  const batchScopeEligible = visibleRows.some(({ row }) => row.type !== "TRANSFER");

  const liveScopeSummary = React.useMemo(() => {
    let incomePersonal = 0;
    let incomeProfessional = 0;
    let expensePersonal = 0;
    let expenseProfessional = 0;
    for (const row of rows) {
      if (row.type === "TRANSFER") continue;
      const scope = rowScope(row);
      if (row.type === "INCOME") {
        if (scope === "PROFESSIONAL") incomeProfessional += row.amount;
        else incomePersonal += row.amount;
      } else if (row.type === "EXPENSE" || row.type === "REFUND") {
        // Estorno abate a despesa do mesmo escopo (compras líquidas).
        const signed = row.type === "REFUND" ? -row.amount : row.amount;
        if (scope === "PROFESSIONAL") expenseProfessional += signed;
        else expensePersonal += signed;
      }
    }
    return { incomePersonal, incomeProfessional, expensePersonal, expenseProfessional };
  }, [rows]);

  const reviewCount = rows.filter((row) => needsScopeReview(row)).length;

  const sameScopeCount = React.useMemo(() => {
    if (!scopeEditNotice) return 0;
    const base = rows[scopeEditNotice.index];
    if (!base || base.type === "TRANSFER") return 0;
    return rows.filter(
      (item, index) =>
        index !== scopeEditNotice.index &&
        item.type === base.type &&
        normalizeMerchantKey(item.description) === scopeEditNotice.merchantKey,
    ).length;
  }, [rows, scopeEditNotice]);

  const provisionalUpgrade = isProvisionalPayslipUpgrade(diffPreview?.metadataDiff ?? []);
  const resolveDiffAction = (item: ImportDiffItem): ImportResolutionAction =>
    diffActions[item.rowIndex] ??
    defaultResolutionForDiffItem(item, { provisionalUpgrade });
  const diffConflictItems = (diffPreview?.items ?? []).filter(
    (item) => item.status === "DIFF_FOUND",
  );
  const pocketReplaceItems = diffConflictItems.filter(
    (item) => item.affectsRefundPocket && resolveDiffAction(item) === "REPLACE",
  );
  const pocketConfirmationNeeded = pocketReplaceItems.length > 0;
  const duplicateBlocked = Boolean(diffPreview?.allUnchangedNoMetadata);
  const submitDisabled =
    sending ||
    accountChoiceMissing ||
    diffLoading ||
    !diffPreview ||
    Boolean(diffError) ||
    duplicateBlocked ||
    editingAmountIndex !== null ||
    amountErrorsCount > 0 ||
    amountAlertCount > 0 ||
    (needsIntegrityConfirmation && !confirmIntegrityAccepted) ||
    (pocketConfirmationNeeded && !confirmReversePocket);

  const handleDiffAction = (rowIndex: number, action: ImportResolutionAction) => {
    setDiffActions((current) => ({ ...current, [rowIndex]: action }));
    setConfirmReversePocket(false);
  };

  const handleKeepAllDiffs = () => {
    const next: Record<number, ImportResolutionAction> = {};
    for (const item of diffConflictItems) next[item.rowIndex] = "KEEP_EXISTING";
    setDiffActions(next);
    setConfirmReversePocket(false);
  };

  const handleReplaceAllDiffs = () => {
    const next: Record<number, ImportResolutionAction> = {};
    for (const item of diffConflictItems) {
      if (!item.provisionalBlocked) next[item.rowIndex] = "REPLACE";
    }
    setDiffActions(next);
    setConfirmReversePocket(false);
  };

  const handleDiscardExactDuplicates = () => {
    const duplicateItems = (diffPreview?.items ?? []).filter(
      (item) => item.status === "NEW" && item.isDuplicateSuspect === true,
    );
    setDiffActions((current) => {
      const next = { ...current };
      for (const item of duplicateItems) next[item.rowIndex] = "KEEP_EXISTING";
      return next;
    });
  };

  return (
    <div className="space-y-6">
      <div>
        <div className="flex flex-wrap items-center gap-2">
          <h1 className="text-2xl font-semibold tracking-tight sm:text-3xl">{t("import.privateTitle")}</h1>
          <Badge variant="success" className="gap-1">
            <LockKeyhole className="size-3" /> {t("import.zeroDocBadge")}
          </Badge>
        </div>
        <p className="mt-1 text-sm text-muted-foreground">
          {t("import.heroSubtitle")}
        </p>
      </div>

      <Alert variant="info" title={t("import.howTitle")}>
        {t("import.howText")}
      </Alert>

      <p className="text-xs text-muted-foreground" data-testid="import-ai-notice">
        {t("import.smartParse.aiNotice")}
      </p>

      <Card>
        <CardHeader className="pb-3">
          <CardTitle className="flex items-center gap-2 text-base">
            <DocumentIcon className="size-4 text-primary" /> {t("import.documentType")}
          </CardTitle>
          <CardDescription>{docTypeHint(documentType)}</CardDescription>
        </CardHeader>
        <CardContent className="grid gap-3 sm:grid-cols-[minmax(0,320px)_1fr] sm:items-center">
          <Select
            value={documentType}
            onChange={(event) => {
              setDocumentType(event.target.value as ImportDocumentType);
              reset();
            }}
            aria-label={t("import.documentType")}
          >
            {(["BANK_STATEMENT", "PAYSLIP", "CREDIT_CARD", "FINANCING_VEHICLE", "FINANCING_REAL_ESTATE", "OTHER_EXPENSE"] as ImportDocumentType[])
              .map((value) => (
                <option key={value} value={value}>
                  {docTypeLabel(value)}
                </option>
              ))}
          </Select>
          <div className="flex flex-wrap gap-2 text-[10px] text-muted-foreground">
            <Badge variant="outline">CSV</Badge>
            <Badge variant="outline">TSV</Badge>
            <Badge variant="outline">OFX</Badge>
            <Badge variant="outline">Excel (XLSX/XLS/XLSM/XLSB/ODS)</Badge>
            <Badge variant="outline">{t("import.pdfTextual")}</Badge>
            <Badge variant="outline">{t("import.pdfScanned")}</Badge>
            <Badge variant="outline">{t("import.imageOcr")}</Badge>
          </div>
          <div className="sm:col-span-2 flex flex-col gap-2 rounded-xl border bg-muted/20 p-3 sm:flex-row sm:items-center sm:justify-between">
            <label className="flex items-center gap-2 text-[11px] text-muted-foreground">
              <ScanLine className="size-3.5" />
              {t("import.ocrLimitLabel")}
              <Input
                type="number"
                min={1}
                max={60}
                value={ocrPageLimit}
                onChange={(event) =>
                  setOcrPageLimit(Math.max(1, Math.min(60, Number(event.target.value) || 12)))
                }
                className="h-8 w-20 text-xs"
                aria-label={t("import.ocrLimitLabel")}
              />
            </label>
            {detection && detection.documentType !== documentType ? (
              <Button
                variant="outline"
                size="sm"
                className="h-8 text-[11px]"
                onClick={() => {
                  setDocumentType(detection.documentType);
                  if (pendingFile) void processFile(pendingFile);
                }}
              >
                <Sparkles className="size-3.5" />
                {t("import.suggestion", {
                  type: docTypeLabel(detection.documentType),
                  confidence: Math.round(detection.confidence * 100),
                })}
              </Button>
            ) : detection ? (
              <span className="inline-flex items-center gap-1.5 text-[11px] text-emerald-600 dark:text-emerald-400">
                <Sparkles className="size-3.5" />
                {t("import.heuristicConfirmed", {
                  confidence: Math.round(detection.confidence * 100),
                })}
              </span>
            ) : null}
          </div>
          {documentType === "BANK_STATEMENT" ? (
            <div className="sm:col-span-2 flex flex-col gap-2 rounded-xl border bg-muted/20 p-3 sm:flex-row sm:items-center sm:justify-between">
              <label className="flex flex-wrap items-center gap-2 text-[11px] text-muted-foreground">
                <SlidersHorizontal className="size-3.5" />
                {t("import.adapter.label")}
                <Select
                  value={adapterOverride}
                  onChange={(event) => {
                    const next = event.target.value;
                    setAdapterOverride(next);
                    if (pendingFile) {
                      void processFile(
                        pendingFile,
                        sheets.length > 1 && selectedSheets.length ? selectedSheets : undefined,
                        { adapterId: next || null },
                      );
                    }
                  }}
                  aria-label={t("import.adapter.label")}
                  className="h-8 w-auto min-w-[240px] text-xs"
                  data-testid="import-adapter-select"
                  disabled={parsing}
                >
                  <option value="">{t("import.adapter.auto")}</option>
                  <option value="generic-bank-statement">
                    {t("import.adapter.genericLabel")}
                  </option>
                  <option value="manual-mapping">{t("import.adapter.manualLabel")}</option>
                </Select>
              </label>
              {statementInfo ? (
                <div className="flex flex-wrap items-center gap-2 text-[11px]">
                  <Badge variant="secondary" data-testid="import-adapter-badge">
                    {statementAdapterLabel(statementInfo)}
                  </Badge>
                  <span
                    data-testid="import-adapter-confidence"
                    className="text-muted-foreground"
                  >
                    {t("import.adapter.confidence", {
                      confidence: Math.round(statementInfo.confidence * 100),
                    })}
                  </span>
                  <span data-testid="import-adapter-layer" className="text-muted-foreground">
                    {t("import.adapter.layer", { layer: statementInfo.layer })}
                  </span>
                </div>
              ) : null}
            </div>
          ) : null}
        </CardContent>
      </Card>

      {sheets.length > 1 ? (
        <Card>
          <CardHeader className="pb-3">
            <CardTitle className="flex items-center gap-2 text-base">
              <Layers className="size-4 text-primary" /> {t("import.sheetsTitle")}
            </CardTitle>
            <CardDescription>
              {t("import.sheetsDesc", { count: sheets.length })}
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-3">
            <div className="flex flex-wrap gap-2">
              {sheets.map((sheet) => {
                const active = selectedSheets.includes(sheet.name);
                return (
                  <button
                    key={sheet.name}
                    type="button"
                    onClick={() =>
                      setSelectedSheets((list) =>
                        active ? list.filter((name) => name !== sheet.name) : [...list, sheet.name],
                      )
                    }
                    className={cn(
                      "rounded-full border px-3 py-1.5 text-[11px] transition",
                      active
                        ? "border-primary bg-primary/10 text-primary"
                        : "border-border bg-background text-muted-foreground hover:border-primary/40",
                    )}
                  >
                    {sheet.name} · {t("import.sheetRows", { rows: sheet.rowCount })}
                  </button>
                );
              })}
            </div>
            <Button
              variant="outline"
              size="sm"
              disabled={!pendingFile || parsing || selectedSheets.length === 0}
              onClick={() => pendingFile && void processFile(pendingFile, selectedSheets)}
            >
              {parsing ? <Loader2 className="size-3.5 animate-spin" /> : <Layers className="size-3.5" />}
              {t("import.reprocessSheets")}
            </Button>
          </CardContent>
        </Card>
      ) : null}

      {result ? (
        <Card className="border-emerald-500/30">
          <CardContent className="flex flex-col items-start gap-4 p-6 sm:flex-row sm:items-center sm:justify-between">
            <div className="flex items-start gap-3">
              <span className="flex size-11 items-center justify-center rounded-xl bg-emerald-500/10 text-emerald-600 dark:text-emerald-400">
                <CheckCircle2 className="size-5" />
              </span>
              <div>
                <p className="font-semibold">{t("import.completedTitle")}</p>
                <p className="text-sm text-muted-foreground">{result.message}</p>
                {(result.skippedDuplicateCount ?? 0) > 0 ? (
                  <Alert
                    variant="warning"
                    className="mt-2 py-2 text-[11px]"
                    data-testid="import-result-duplicate-skipped"
                  >
                    {t("import.duplicate.resultSkipped", {
                      count: result.skippedDuplicateCount ?? 0,
                    })}
                  </Alert>
                ) : null}
                <ul className="mt-1 space-y-0.5 text-[11px] text-muted-foreground">
                  <li>
                    {t("import.incomeImported", { count: result.incomeImported ?? 0 })} ·{" "}
                    {t("import.expenseImported", { count: result.expenseImported ?? 0 })} ·{" "}
                    {t("import.reconciledCountLong", { count: result.reconciled })}
                  </li>
                  {result.sync?.accountUpdated && result.sync.accountBalance !== null ? (
                    <li>{t("import.accountBalanceUpdated", { value: formatCurrency(result.sync.accountBalance) })}</li>
                  ) : null}
                  {result.sync && result.sync.debtsCreated + result.sync.debtsUpdated > 0 ? (
                    <li>
                      {t("import.contractsSynced", { count: result.sync.debtsCreated + result.sync.debtsUpdated })}
                      {result.sync.recurringUpserted > 0
                        ? ` · ${t("import.recurrencesSynced", { count: result.sync.recurringUpserted })}`
                        : ""}
                    </li>
                  ) : null}
                  {(result.sync?.cardPaymentsReconciled ?? 0) > 0 ? (
                    <li>
                      {t("import.cardPaymentsConverted", { count: result.sync?.cardPaymentsReconciled ?? 0 })}
                    </li>
                  ) : null}
                  {result.sync?.payslipKeptDefinitive ? (
                    <li>{t("import.provisionalKept")}</li>
                  ) : null}
                  {result.payslip?.replacedProvisional ? (
                    <li>{t("import.provisionalReplaced")}</li>
                  ) : null}
                  {(result.sync?.payslipBankReconciled ?? 0) > 0 ? (
                    <li>
                      {t("import.salaryTedsReconciled", { count: result.sync?.payslipBankReconciled ?? 0 })}
                    </li>
                  ) : null}
                  {result.payslip && result.payslip.loansClosed > 0 ? (
                    <li>
                      {t("import.loansClosed", { count: result.payslip.loansClosed })}
                    </li>
                  ) : null}
                  {result.payslip &&
                  result.payslip.loansCreated + result.payslip.loansUpdated > 0 ? (
                    <li>
                      {t("import.loansCreated", { count: result.payslip.loansCreated })} ·{" "}
                      {t("import.loansUpdated", { count: result.payslip.loansUpdated })}
                    </li>
                  ) : null}
                  <li>
                    {t("import.rulesLearned", { count: result.rulesLearned })} ·{" "}
                    {t("import.contractsSaved", { count: result.contractsSaved ?? 0 })}
                  </li>
                </ul>
                {linkableOpportunity ? (
                  <div
                    className="mt-3 rounded-xl border border-indigo-500/30 bg-indigo-500/5 p-3"
                    data-testid="import-link-reimbursements-card"
                  >
                    <p className="text-[11px] font-semibold text-indigo-800 dark:text-indigo-200">
                      {t("scope.import.postImportTitle")}
                    </p>
                    <p className="mt-0.5 text-[10px] text-muted-foreground">
                      {t("scope.import.linkReceivedHint")}
                    </p>
                    <Button asChild size="sm" className="mt-2">
                      <Link href="/dashboard?view=work" data-testid="import-link-reimbursements">
                        {t("scope.import.linkReceived")}
                      </Link>
                    </Button>
                  </div>
                ) : null}
              </div>
            </div>
            <div className="flex flex-wrap gap-2">
              <Button asChild>
                <Link href="/dashboard">{t("import.wallet")}</Link>
              </Button>
              <Button asChild variant="outline">
                <Link href="/parecer">{t("import.viewAdvisory")}</Link>
              </Button>
              <Button variant="ghost" onClick={reset}>
                {t("import.importAnother")}
              </Button>
            </div>
          </CardContent>
        </Card>
      ) : null}

      {!fileInfo || rows.length === 0 ? (
        <Card>
          <CardContent className="p-5">
            <label
              htmlFor="file-input"
              onDragOver={(event) => {
                event.preventDefault();
                setDragging(true);
              }}
              onDragLeave={() => setDragging(false)}
              onDrop={onDrop}
              className={cn(
                "flex cursor-pointer flex-col items-center justify-center gap-3 rounded-2xl border-2 border-dashed px-6 py-12 text-center transition",
                dragging
                  ? "border-primary bg-primary/5"
                  : "border-border bg-muted/20 hover:border-primary/50 hover:bg-muted/40",
              )}
            >
              <span className="flex size-14 items-center justify-center rounded-2xl bg-primary/10 text-primary">
                {parsing ? <Loader2 className="size-6 animate-spin" /> : <UploadCloud className="size-6" />}
              </span>
              <div>
                <p className="text-sm font-semibold">
                  {parsing
                    ? ocrProgress
                      ? t("import.ocrLocal", {
                          message: ocrProgress.message,
                          progress: ocrProgress.progress,
                        })
                      : t("import.parsing")
                    : t("import.dragHere", { type: docTypeLabel(documentType) })}
                </p>
                <p className="mt-1 text-xs text-muted-foreground">
                  {t("import.orClick")}
                </p>
              </div>
              <div className="mt-1 flex flex-wrap items-center justify-center gap-2 text-[10px] text-muted-foreground">
                <span className="inline-flex items-center gap-1 rounded-full border bg-background px-2 py-1">
                  <FileSpreadsheet className="size-3" /> CSV
                </span>
                <span className="inline-flex items-center gap-1 rounded-full border bg-background px-2 py-1">
                  <FileText className="size-3" /> OFX
                </span>
                <span className="inline-flex items-center gap-1 rounded-full border bg-background px-2 py-1">
                  <FileText className="size-3" /> PDF
                </span>
                <span className="inline-flex items-center gap-1 rounded-full border bg-background px-2 py-1">
                  <FileImage className="size-3" /> Imagem
                </span>
                <span className="inline-flex items-center gap-1 rounded-full border bg-background px-2 py-1">
                  <ScanLine className="size-3" /> OCR local
                </span>
              </div>
              <input
                ref={inputRef}
                id="file-input"
                type="file"
                accept=".csv,.tsv,.ofx,.pdf,.xlsx,.xls,.xlsm,.xlsb,.ods,.png,.jpg,.jpeg,.webp,text/csv,application/pdf,image/*"
                className="sr-only"
                onChange={(event) => {
                  const file = event.target.files?.[0];
                  if (file) void processFile(file);
                }}
              />
            </label>
            {fileInfo ? (
              <p className="mt-3 text-center text-[11px] text-muted-foreground">
                {t("import.localFileNeutral", {
                  size: (fileInfo.size / 1024).toFixed(0),
                })}
              </p>
            ) : null}
          </CardContent>
        </Card>
      ) : null}

      {error ? (
        <Alert variant="destructive" title={t("import.errorTitle")}>
          {error}
        </Alert>
      ) : null}

      {warnings.length > 0 && rows.length > 0 ? (
        <Alert variant="warning" title={t("import.warningsTitle")}>
          <ul className="list-inside list-disc space-y-0.5">
            {warnings.map((warning) => (
              <li key={warning}>{warning}</li>
            ))}
          </ul>
        </Alert>
      ) : null}

      {skippedLines.length > 0 ? (
        <Card
          data-testid="import-skipped-lines-card"
          className={cn(
            suspiciousSkippedLines.length > 0
              ? "border-amber-500/50"
              : "border-border/70",
          )}
        >
          <CardContent className="p-4">
            <details open data-testid="import-skipped-lines">
              <summary className="flex cursor-pointer flex-wrap items-center gap-2 text-sm font-semibold">
                <AlertTriangle
                  className={cn(
                    "size-4",
                    suspiciousSkippedLines.length > 0
                      ? "text-amber-600 dark:text-amber-400"
                      : "text-muted-foreground",
                  )}
                />
                <span>{t("import.skipped.title", { count: skippedLines.length })}</span>
                {suspiciousSkippedLines.length > 0 ? (
                  <Badge variant="warning" data-testid="import-skipped-suspicious-count">
                    {t("import.skipped.suspiciousBadge")}: {suspiciousSkippedLines.length}
                  </Badge>
                ) : null}
              </summary>
              <p className="mt-1 text-[11px] text-muted-foreground">
                {t("import.skipped.description")}
              </p>
              <ul
                className="scroll-thin mt-2 max-h-44 space-y-1.5 overflow-auto rounded-lg border bg-muted/20 p-2 text-[11px]"
                data-testid="import-skipped-lines-list"
              >
                {skippedLines.map((line, index) => {
                  const suspicious = isSuspiciousSkippedLineReason(line.reason);
                  return (
                    <li
                      key={`${line.reason}-${index}`}
                      className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5"
                      data-testid={`import-skipped-line-${index}`}
                    >
                      <span
                        className={cn(
                          "font-semibold",
                          suspicious
                            ? "text-red-600 dark:text-red-400"
                            : "text-muted-foreground",
                        )}
                      >
                        {t(`import.skipped.reason.${line.reason}` as MessageKey)}
                      </span>
                      {line.dateHint ? (
                        <span className="text-muted-foreground">{line.dateHint}</span>
                      ) : null}
                      <span className="min-w-0 break-words font-mono text-[10px] text-muted-foreground">
                        {maskAmounts ? maskedValue : line.excerpt}
                      </span>
                    </li>
                  );
                })}
              </ul>
            </details>
          </CardContent>
        </Card>
      ) : null}

      {documentType === "BANK_STATEMENT" && statementInfo ? (
        <Card data-testid="statement-adapter-card">
          <CardContent className="space-y-3 p-4">
            <div className="flex flex-wrap items-center gap-2">
              <Badge variant="outline">
                {t("import.adapter.detected", { adapter: statementAdapterLabel(statementInfo) })}
              </Badge>
              {(() => {
                const bankMeta = metadata?.bank;
                const verified =
                  bankMeta?.balanceVerified ?? statementInfo.balanceVerified ?? null;
                const opening =
                  bankMeta?.openingBalance ?? statementInfo.openingBalance ?? null;
                const closing = bankMeta?.closingBalance ?? null;
                const variant =
                  verified === true ? "success" : verified === false ? "destructive" : "outline";
                const label =
                  verified === true
                    ? t("import.balance.verified")
                    : verified === false
                      ? t("import.balance.divergent")
                      : t("import.balance.unverified");
                return (
                  <div className="flex flex-wrap items-center gap-2">
                    <Badge variant={variant} data-testid="import-balance-seal">
                      {label}
                    </Badge>
                    {opening !== null && closing !== null ? (
                      <span
                        className="text-[11px] text-muted-foreground"
                        data-testid="import-balance-formula"
                      >
                        {t("import.balance.formula", {
                          opening: formatCurrency(opening),
                          credits: formatCurrency(bankMeta?.totalIncome ?? 0),
                          debits: formatCurrency(bankMeta?.totalExpenses ?? 0),
                          closing: formatCurrency(closing),
                        })}
                      </span>
                    ) : null}
                  </div>
                );
              })()}
              {smartParseAssist === "used" ? (
                <Badge variant="secondary" data-testid="import-smart-parse-assist">
                  {t("import.smartParse.assisted")}
                </Badge>
              ) : null}
            </div>
            <p className="text-[11px] text-muted-foreground">
              {t("import.adapter.localNote")}
            </p>
          </CardContent>
        </Card>
      ) : null}

      {documentType === "BANK_STATEMENT" && statementInfo ? (
        <Card data-testid="statement-account-card">
          <CardContent className="space-y-3 p-4">
            <div className="space-y-1.5">
              <Label htmlFor="import-account-select">{t("import.account.label")}</Label>
              <Select
                id="import-account-select"
                data-testid="import-account-select"
                value={accountSelection}
                onChange={(event) => setAccountSelection(event.target.value)}
                className="h-9 w-full max-w-md text-xs"
              >
                <option value="">{t("import.account.placeholder")}</option>
                {activeAccounts.map((account) => (
                  <option key={account.id} value={`existing:${account.id}`}>
                    {t("import.account.existingOption", { alias: account.displayAlias })}
                  </option>
                ))}
                <option value="new">
                  {t("import.account.newOption", { alias: nextAliasForNewAccount })}
                </option>
              </Select>
            </div>
            {accountResolveState === "matched" ? (
              <p className="text-[11px] text-muted-foreground" data-testid="import-account-matched">
                {t("import.account.matchedHint")}
              </p>
            ) : null}
            {accountChoiceMissing ? (
              <Alert
                variant="warning"
                title={t("import.account.requiredTitle")}
                data-testid="import-account-required"
              >
                {t("import.account.requiredText")}
              </Alert>
            ) : null}
            {!accountChoiceMissing && accountSelection ? (
              <Alert variant="info" data-testid="import-account-warning">
                {accountSelection === "new"
                  ? t("import.account.willCreate", { alias: selectedAccountAlias })
                  : t("import.account.willUpdate", { alias: selectedAccountAlias })}
              </Alert>
            ) : null}
            <p className="text-[11px] text-muted-foreground">
              {t("import.account.privacyNote")}
            </p>
          </CardContent>
        </Card>
      ) : null}

      {documentType === "BANK_STATEMENT" &&
      manualTable &&
      manualMappingDraft &&
      manualTable.columnLabels.length > 0 ? (
        <Card data-testid="manual-mapping-card">
          <CardHeader className="pb-3">
            <CardTitle className="flex items-center gap-2 text-base">
              <SlidersHorizontal className="size-4 text-primary" /> {t("import.manual.title")}
            </CardTitle>
            <CardDescription>{t("import.manual.description")}</CardDescription>
          </CardHeader>
          <CardContent className="space-y-3">
            {(() => {
              const columnCount = Math.max(1, manualTable.columnLabels.length);
              const columnIndexes = Array.from({ length: columnCount }, (_, index) => index);
              const columnOptionLabel = (index: number) => {
                const rawLabel = manualTable.columnLabels[index] ?? "";
                const safe = sanitizeDescription(rawLabel).text.trim();
                return safe
                  ? t("import.manual.column", { n: index + 1, label: safe.slice(0, 28) })
                  : t("import.manual.columnEmpty", { n: index + 1 });
              };
              const updateDraft = (patch: Partial<StatementManualMapping>) =>
                setManualMappingDraft((draft) => (draft ? { ...draft, ...patch } : draft));
              return (
                <>
                  <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
                    <div className="space-y-1">
                      <Label htmlFor="manual-date-column">{t("import.manual.date")}</Label>
                      <Select
                        id="manual-date-column"
                        data-testid="manual-date-column"
                        value={String(manualMappingDraft.dateColumn)}
                        onChange={(event) =>
                          updateDraft({ dateColumn: Number(event.target.value) })
                        }
                      >
                        {columnIndexes.map((index) => (
                          <option key={index} value={index}>
                            {columnOptionLabel(index)}
                          </option>
                        ))}
                      </Select>
                    </div>
                    <div className="space-y-1">
                      <Label htmlFor="manual-description-column">
                        {t("import.manual.descriptionCol")}
                      </Label>
                      <Select
                        id="manual-description-column"
                        data-testid="manual-description-column"
                        value={String(manualMappingDraft.descriptionColumn)}
                        onChange={(event) =>
                          updateDraft({ descriptionColumn: Number(event.target.value) })
                        }
                      >
                        {columnIndexes.map((index) => (
                          <option key={index} value={index}>
                            {columnOptionLabel(index)}
                          </option>
                        ))}
                      </Select>
                    </div>
                    <div className="space-y-1">
                      <Label htmlFor="manual-amount-column">{t("import.manual.amount")}</Label>
                      <Select
                        id="manual-amount-column"
                        data-testid="manual-amount-column"
                        value={
                          manualMappingDraft.amountColumn === null
                            ? ""
                            : String(manualMappingDraft.amountColumn)
                        }
                        onChange={(event) => {
                          const value = event.target.value;
                          updateDraft({
                            amountColumn: value === "" ? null : Number(value),
                            ...(value !== "" ? { creditColumn: null, debitColumn: null } : {}),
                          });
                        }}
                      >
                        <option value="">{t("import.manual.none")}</option>
                        {columnIndexes.map((index) => (
                          <option key={index} value={index}>
                            {columnOptionLabel(index)}
                          </option>
                        ))}
                      </Select>
                    </div>
                    <div className="space-y-1">
                      <Label htmlFor="manual-credit-column">{t("import.manual.credit")}</Label>
                      <Select
                        id="manual-credit-column"
                        data-testid="manual-credit-column"
                        value={
                          manualMappingDraft.creditColumn === null
                            ? ""
                            : String(manualMappingDraft.creditColumn)
                        }
                        onChange={(event) => {
                          const value = event.target.value;
                          updateDraft({
                            creditColumn: value === "" ? null : Number(value),
                            ...(value !== "" ? { amountColumn: null } : {}),
                          });
                        }}
                      >
                        <option value="">{t("import.manual.none")}</option>
                        {columnIndexes.map((index) => (
                          <option key={index} value={index}>
                            {columnOptionLabel(index)}
                          </option>
                        ))}
                      </Select>
                    </div>
                    <div className="space-y-1">
                      <Label htmlFor="manual-debit-column">{t("import.manual.debit")}</Label>
                      <Select
                        id="manual-debit-column"
                        data-testid="manual-debit-column"
                        value={
                          manualMappingDraft.debitColumn === null
                            ? ""
                            : String(manualMappingDraft.debitColumn)
                        }
                        onChange={(event) => {
                          const value = event.target.value;
                          updateDraft({
                            debitColumn: value === "" ? null : Number(value),
                            ...(value !== "" ? { amountColumn: null } : {}),
                          });
                        }}
                      >
                        <option value="">{t("import.manual.none")}</option>
                        {columnIndexes.map((index) => (
                          <option key={index} value={index}>
                            {columnOptionLabel(index)}
                          </option>
                        ))}
                      </Select>
                    </div>
                    <div className="space-y-1">
                      <Label htmlFor="manual-direction-column">
                        {t("import.manual.direction")}
                      </Label>
                      <Select
                        id="manual-direction-column"
                        data-testid="manual-direction-column"
                        value={
                          manualMappingDraft.directionColumn === null
                            ? ""
                            : String(manualMappingDraft.directionColumn)
                        }
                        onChange={(event) => {
                          const value = event.target.value;
                          updateDraft({
                            directionColumn: value === "" ? null : Number(value),
                          });
                        }}
                      >
                        <option value="">{t("import.manual.none")}</option>
                        {columnIndexes.map((index) => (
                          <option key={index} value={index}>
                            {columnOptionLabel(index)}
                          </option>
                        ))}
                      </Select>
                    </div>
                    <div className="space-y-1">
                      <Label htmlFor="manual-start-row">{t("import.manual.startRow")}</Label>
                      <Input
                        id="manual-start-row"
                        data-testid="manual-start-row"
                        type="number"
                        min={1}
                        max={Math.max(1, manualTable.totalRows)}
                        value={manualMappingDraft.startRow}
                        onChange={(event) =>
                          updateDraft({
                            startRow: Math.max(
                              1,
                              Math.min(
                                Math.max(1, manualTable.totalRows),
                                Number(event.target.value) || 1,
                              ),
                            ),
                          })
                        }
                      />
                    </div>
                    <div className="flex items-end pb-1">
                      <label className="flex items-center gap-2 text-xs text-muted-foreground">
                        <input
                          type="checkbox"
                          data-testid="manual-invert-sign"
                          className="size-4 rounded border-input"
                          checked={manualMappingDraft.invertSign}
                          onChange={(event) =>
                            updateDraft({ invertSign: event.target.checked })
                          }
                        />
                        {t("import.manual.invertSign")}
                      </label>
                    </div>
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    <Button
                      type="button"
                      size="sm"
                      data-testid="manual-apply-mapping"
                      disabled={parsing || !pendingFile}
                      onClick={() => {
                        if (!pendingFile || !manualMappingDraft) return;
                        void processFile(
                          pendingFile,
                          sheets.length > 1 && selectedSheets.length ? selectedSheets : undefined,
                          { manualMapping: manualMappingDraft },
                        );
                      }}
                    >
                      {parsing ? (
                        <Loader2 className="size-3.5 animate-spin" />
                      ) : (
                        <SlidersHorizontal className="size-3.5" />
                      )}
                      {t("import.manual.apply")}
                    </Button>
                    <span className="text-[10px] text-muted-foreground">
                      {t("import.manual.hint")}
                    </span>
                  </div>
                </>
              );
            })()}
          </CardContent>
        </Card>
      ) : null}

      {metadata ? <MetadataPreview metadata={metadata} categories={categories} /> : null}

      {metadata?.payslip && (metadata.payslip.items?.length ?? 0) > 0 ? (
        <PayslipPreview payslip={metadata.payslip} />
      ) : null}

      {rows.length > 0 ? (
        <>
          <ImportDiffReviewPanel
            preview={diffPreview}
            loading={diffLoading}
            error={diffError}
            actions={diffActions}
            onAction={handleDiffAction}
            onKeepAll={handleKeepAllDiffs}
            onReplaceAll={handleReplaceAllDiffs}
            replaceMetadata={replaceDocumentMetadata}
            onReplaceMetadataChange={setReplaceDocumentMetadata}
            confirmPocket={confirmReversePocket}
            onConfirmPocketChange={setConfirmReversePocket}
            duplicateBlocked={duplicateBlocked}
            onDiscardExactDuplicates={handleDiscardExactDuplicates}
            onRetry={() => setDiffReloadNonce((value) => value + 1)}
          />
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
            <Card className="p-4">
              <p className="text-[10px] uppercase tracking-wider text-muted-foreground">{t("import.sanitizedRows")}</p>
              <p className="mt-1 text-xl font-semibold">{rows.length}</p>
              <p className="text-[10px] text-muted-foreground">{t("import.sourceLabel", { source })}</p>
            </Card>
            <Card className="p-4">
              <p className="text-[10px] uppercase tracking-wider text-muted-foreground">{t("import.piiRemoved")}</p>
              <p className="mt-1 text-xl font-semibold text-emerald-600 dark:text-emerald-400">{piiTotal}</p>
              <p className="text-[10px] text-muted-foreground">{t("import.piiRows", { count: piiRows })}</p>
            </Card>
            <Card className="p-4">
              <p className="text-[10px] uppercase tracking-wider text-muted-foreground">{t("import.reimbursables")}</p>
              <p className="mt-1 text-xl font-semibold text-sky-600 dark:text-sky-400">{reimbursableCount}</p>
              <p className="text-[10px] text-muted-foreground">{t("import.reimbursableHint")}</p>
            </Card>
            <Card className="p-4">
              <p className="text-[10px] uppercase tracking-wider text-muted-foreground">{t("import.reconciliations")}</p>
              <p className="mt-1 text-xl font-semibold text-violet-600 dark:text-violet-400">{reconciledCount}</p>
              <p className="text-[10px] text-muted-foreground">{t("import.reconciliationsHint")}</p>
            </Card>
            <Card className="p-4">
              <p className="text-[10px] uppercase tracking-wider text-muted-foreground">{t("import.batchTotal")}</p>
              <AmountValue value={total} mode="signed" className="mt-1 text-xl" />
              <p className="text-[10px] text-muted-foreground">{t("import.beforeSend")}</p>
            </Card>
          </div>

          <Card data-testid="import-scope-summary">
            <CardHeader className="pb-2">
              <CardTitle className="flex items-center gap-2 text-base">
                <Briefcase className="size-4 text-primary" /> {t("scope.summary.liveTitle")}
              </CardTitle>
              <CardDescription>{t("scope.summary.liveHint")}</CardDescription>
            </CardHeader>
            <CardContent className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
              <div
                className="rounded-xl border bg-muted/20 p-3"
                data-testid="import-summary-income-personal"
              >
                <p className="text-[10px] uppercase tracking-wider text-muted-foreground">
                  {t("scope.summary.incomePersonal")}
                </p>
                <AmountValue
                  value={liveScopeSummary.incomePersonal}
                  transactionType="INCOME"
                  className="mt-1 text-lg"
                />
              </div>
              <div
                className="rounded-xl border bg-muted/20 p-3"
                data-testid="import-summary-income-professional"
              >
                <p className="text-[10px] uppercase tracking-wider text-muted-foreground">
                  {t("scope.summary.incomeProfessional")}
                </p>
                <AmountValue
                  value={liveScopeSummary.incomeProfessional}
                  transactionType="INCOME"
                  className="mt-1 text-lg"
                />
              </div>
              <div
                className="rounded-xl border bg-muted/20 p-3"
                data-testid="import-summary-expense-personal"
              >
                <p className="text-[10px] uppercase tracking-wider text-muted-foreground">
                  {t("scope.summary.expensePersonal")}
                </p>
                <AmountValue
                  value={liveScopeSummary.expensePersonal}
                  transactionType="EXPENSE"
                  className="mt-1 text-lg"
                />
              </div>
              <div
                className="rounded-xl border bg-muted/20 p-3"
                data-testid="import-summary-expense-professional"
              >
                <p className="text-[10px] uppercase tracking-wider text-muted-foreground">
                  {t("scope.summary.expenseProfessional")}
                </p>
                <AmountValue
                  value={liveScopeSummary.expenseProfessional}
                  transactionType="EXPENSE"
                  className="mt-1 text-lg"
                />
              </div>
            </CardContent>
          </Card>

          <div className="flex items-start gap-3 rounded-2xl border border-emerald-500/30 bg-emerald-500/5 p-4">
            <ShieldCheck className="mt-0.5 size-5 shrink-0 text-emerald-600 dark:text-emerald-400" />
            <div>
              <p className="text-sm font-semibold text-emerald-800 dark:text-emerald-200">
                {t("import.sensitiveNotice")}
              </p>
              <p className="mt-1 text-[11px] text-emerald-700/80 dark:text-emerald-300/80">
                {t("import.payloadPrivacy")}
              </p>
            </div>
          </div>

          {findings.length > 0 ? (
            <Card>
              <CardHeader className="pb-3">
                <CardTitle className="flex items-center gap-2">
                  <Wand2 className="size-4 text-primary" /> {t("import.redactionsApplied")}
                </CardTitle>
                <CardDescription>{t("import.redactionsDesc")}</CardDescription>
              </CardHeader>
              <CardContent className="flex flex-wrap gap-2">
                {findings.map((finding) => (
                  <Badge key={finding.type} variant="secondary">
                    {finding.type}: {finding.count}
                  </Badge>
                ))}
              </CardContent>
            </Card>
          ) : null}

          <Card>
            <CardHeader className="pb-3">
              <CardTitle className="text-base">{t("import.batchEditTitle")}</CardTitle>
              <CardDescription>
                {t("import.batchEditDesc")}
              </CardDescription>
            </CardHeader>
            <CardContent className="flex flex-wrap items-end gap-3">
              <div className="min-w-[220px] flex-1">
                <Select
                  value={batchCategory}
                  onChange={(event) => setBatchCategory(event.target.value)}
                  aria-label={t("transactions.bulk.categoryAria")}
                >
                  <option value="">{t("import.preview.batchPlaceholder")}</option>
                  <optgroup label={t("import.preview.groupIncome")}>
                    {categories
                      .filter((category) => category.kind === "INCOME")
                      .map((category) => (
                        <option key={category.id} value={category.slug}>
                          {categoryName(category)}
                        </option>
                      ))}
                  </optgroup>
                  <optgroup label={t("import.preview.groupExpense")}>
                    {categories
                      .filter((category) => category.kind !== "INCOME")
                      .map((category) => (
                        <option key={category.id} value={category.slug}>
                          {categoryName(category)}
                        </option>
                      ))}
                  </optgroup>
                </Select>
              </div>
              <Button variant="outline" onClick={applyBatchCategory} disabled={!batchCategory}>
                {t("import.batchApplyCategory")}
              </Button>
              <div className="flex w-full flex-wrap items-center gap-2 border-t border-border/60 pt-2">
                <span className="text-[11px] font-medium">{t("scope.import.batchScopeLabel")}:</span>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  className="h-8 gap-1 text-[11px] text-slate-700 dark:text-slate-200"
                  onClick={() => applyBatchScope("PERSONAL")}
                  disabled={!batchScopeEligible}
                  data-testid="import-batch-scope-personal"
                >
                  <User className="size-3.5" /> {t("scope.personal")}
                </Button>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  className="h-8 gap-1 text-[11px] text-indigo-700 dark:text-indigo-200"
                  onClick={() => applyBatchScope("PROFESSIONAL")}
                  disabled={!batchScopeEligible}
                  data-testid="import-batch-scope-professional"
                >
                  <Briefcase className="size-3.5" /> {t("scope.professional")}
                </Button>
                <span
                  className="text-[10px] text-muted-foreground"
                  data-testid="import-batch-filtered-count"
                >
                  {t("scope.import.filteredCount", { count: visibleRows.length })}
                </span>
              </div>
            </CardContent>
          </Card>

          {FINANCING_DEBT_KIND[documentType] && metadata?.financing ? (
            <Card className="border-primary/30">
              <CardHeader className="pb-3">
                <CardTitle className="flex items-center gap-2 text-base">
                  <ReceiptText className="size-4 text-primary" /> {t("import.contractsTitle")}
                </CardTitle>
                <CardDescription>
                  {t("import.contractsDesc")}
                </CardDescription>
              </CardHeader>
              <CardContent className="space-y-3">
                <div className="grid gap-3 sm:grid-cols-2">
                  <Select
                    value={contract.mode}
                    onChange={(event) =>
                      setContract((current) => ({
                        ...current,
                        mode: event.target.value as ContractDraft["mode"],
                      }))
                    }
                    aria-label={t("import.contractActionAria")}
                  >
                    <option value="NONE">{t("import.contractNone")}</option>
                    <option value="CREATE">{t("import.contractCreate")}</option>
                    <option value="UPDATE">{t("import.contractUpdate")}</option>
                  </Select>
                  {contract.mode !== "NONE" ? (
                    <Input
                      value={contract.name}
                      onChange={(event) =>
                        setContract((current) => ({ ...current, name: event.target.value }))
                      }
                      maxLength={80}
                      aria-label={t("import.contractName")}
                      placeholder={t("import.contractName")}
                    />
                  ) : null}
                  {contract.mode === "UPDATE" ? (
                    <Select
                      value={contract.debtId}
                      onChange={(event) =>
                        setContract((current) => ({ ...current, debtId: event.target.value }))
                      }
                      aria-label={t("import.contractExisting")}
                    >
                      <option value="">{t("import.contractSelect")}</option>
                      {debts.map((debt) => (
                        <option key={debt.id} value={debt.id}>
                          {debt.name}
                        </option>
                      ))}
                    </Select>
                  ) : null}
                </div>
                <p className="text-[11px] text-muted-foreground">
                  {t("import.contractSummary", {
                    present: formatCurrency(metadata.financing.payoffBalance ?? 0),
                    installment: formatCurrency(metadata.financing.installment ?? 0),
                    rate: formatPercent(metadata.financing.cetMonthly ?? metadata.financing.monthlyRate ?? 0, 2),
                  })}
                </p>
                {contract.mode !== "NONE" && !(metadata.financing.payoffBalance ?? 0) ? (
                  <Alert variant="warning" title={t("import.presentBalanceMissingTitle")}>
                    {t("import.presentBalanceMissingText")}
                  </Alert>
                ) : null}
              </CardContent>
            </Card>
          ) : null}

          <Card>
            <CardHeader className="flex-row items-start justify-between space-y-0">
              <div>
                <CardTitle>{t("import.previewTitle")}</CardTitle>
                <CardDescription>
                  {t("import.previewDesc", { type: docTypeLabel(documentType) })}
                </CardDescription>
              </div>
              {reconciliation ? (
                <Badge
                  variant={
                    reconciliation.status === "RECONCILED"
                      ? "success"
                      : reconciliation.status === "MISMATCH"
                        ? "destructive"
                        : "warning"
                  }
                  data-testid="import-reconciliation-header-badge"
                >
                  <LockKeyhole className="size-3" />{" "}
                  {reconciliation.status === "RECONCILED"
                    ? t("import.reconciliation.reconciled")
                    : reconciliation.status === "MISMATCH"
                      ? t("import.reconciliation.mismatch")
                      : t("import.reconciliation.unverifiable")}
                </Badge>
              ) : (
                <Badge variant="success">
                  <LockKeyhole className="size-3" /> {t("import.cleanDataBadge")}
                </Badge>
              )}
            </CardHeader>
            <CardContent>
              {reconciliation ? (
                <div
                  className={cn(
                    "mb-3 rounded-xl border p-3",
                    reconciliation.status === "RECONCILED"
                      ? "border-emerald-500/40 bg-emerald-500/5"
                      : reconciliation.status === "MISMATCH"
                        ? "border-red-500/50 bg-red-500/5"
                        : "border-amber-500/50 bg-amber-500/5",
                  )}
                  data-testid="import-reconciliation-card"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex flex-wrap items-center gap-2">
                      <Badge
                        variant={
                          reconciliation.status === "RECONCILED"
                            ? "success"
                            : reconciliation.status === "MISMATCH"
                              ? "destructive"
                              : "warning"
                        }
                        data-testid="import-reconciliation-seal"
                      >
                        {reconciliation.status === "RECONCILED"
                          ? t("import.reconciliation.reconciled")
                          : reconciliation.status === "MISMATCH"
                            ? t("import.reconciliation.mismatch")
                            : t("import.reconciliation.unverifiable")}
                      </Badge>
                      {reconciliation.status === "RECONCILED" ? (
                        <span
                          className="text-[11px] text-muted-foreground"
                          data-testid="import-reconciliation-hint"
                        >
                          {t("import.reconciliation.reconciledHint")}
                        </span>
                      ) : null}
                    </div>
                    {reconciliation.status !== "UNVERIFIABLE" ? (
                      <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-[11px]">
                        <span>
                          <span className="text-muted-foreground">
                            {t("import.reconciliation.extractedTotal")}:{" "}
                          </span>
                          <strong
                            className="tabular-nums"
                            data-testid="import-reconciliation-extracted"
                          >
                            {formatCurrency(reconciliation.extractedTotal)}
                          </strong>
                        </span>
                        <span>
                          <span className="text-muted-foreground">
                            {t("import.reconciliation.declaredTotal")}:{" "}
                          </span>
                          <strong
                            className="tabular-nums"
                            data-testid="import-reconciliation-declared"
                          >
                            {formatCurrency(reconciliation.declaredTotal ?? 0)}
                          </strong>
                        </span>
                      </div>
                    ) : null}
                  </div>
                  {reconciliation.status === "UNVERIFIABLE" ? (
                    <p
                      className="mt-2 text-[11px] text-amber-800 dark:text-amber-200"
                      data-testid="import-reconciliation-unverifiable-hint"
                    >
                      {t("import.reconciliation.unverifiableHint")}
                    </p>
                  ) : null}
                  {reconciliation.status === "MISMATCH" &&
                  primaryDifferenceAbs !== null ? (
                    <p
                      className="mt-2 text-xs font-semibold tabular-nums text-red-700 dark:text-red-300"
                      data-testid="import-reconciliation-difference"
                    >
                      {t("import.reconciliation.difference", {
                        value: formatCurrency(primaryDifferenceAbs),
                      })}
                    </p>
                  ) : null}
                  {reconciliation.chargesTotal > 0 || !maskAmounts ? (
                    <p
                      className="mt-1 text-[10px] text-muted-foreground"
                      data-testid="import-reconciliation-meta"
                    >
                      {reconciliation.chargesTotal > 0 ? (
                        <>
                          {t("import.reconciliation.charges")}:{" "}
                          {formatCurrency(reconciliation.chargesTotal)} ·{" "}
                        </>
                      ) : null}
                      {!maskAmounts ? t("import.reconciliation.tolerance") : null}
                    </p>
                  ) : null}
                </div>
              ) : null}
              {reconciliation && metadata?.creditCard ? (
                <CreditCardInformativeSummary
                  metadata={metadata}
                  reconciliation={reconciliation}
                  extractionInfo={extractionInfo}
                  totalToImport={total}
                />
              ) : null}
              {manualAmountOverrideCount > 0 ? (
                <div
                  role="status"
                  className="mb-3 rounded-xl border border-amber-500/40 bg-amber-500/10 px-3 py-2 text-xs font-medium text-amber-800 dark:text-amber-200"
                  data-testid="import-manual-amount-summary"
                >
                  {t("import.manualAmountBanner", { count: manualAmountOverrideCount })}
                </div>
              ) : null}
              <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
                <div
                  role="group"
                  aria-label={t("scope.filter.groupAria")}
                  data-testid="import-scope-filter"
                  className="inline-flex flex-wrap items-center gap-0.5 rounded-full border bg-muted/30 p-0.5"
                >
                  {(["ALL", "PERSONAL", "PROFESSIONAL", "REVIEW"] as const).map((option) => {
                    const active = rowFilter === option;
                    const label =
                      option === "ALL"
                        ? t("scope.filter.all")
                        : option === "PERSONAL"
                          ? t("scope.filter.personal")
                          : option === "PROFESSIONAL"
                            ? t("scope.filter.professional")
                            : `${t("scope.filter.review")} (${reviewCount})`;
                    return (
                      <button
                        key={option}
                        type="button"
                        data-testid={`import-filter-${option.toLowerCase()}`}
                        aria-pressed={active}
                        onClick={() => setRowFilter(option)}
                        className={cn(
                          "rounded-full px-2.5 py-1 text-[11px] font-medium transition",
                          active
                            ? option === "PROFESSIONAL"
                              ? "bg-indigo-50 text-indigo-700 shadow-sm dark:bg-indigo-950/60 dark:text-indigo-200"
                              : option === "REVIEW"
                                ? "bg-amber-500/15 text-amber-700 shadow-sm dark:text-amber-300"
                                : "bg-slate-100 text-slate-700 shadow-sm dark:bg-slate-800 dark:text-slate-100"
                            : "text-muted-foreground hover:text-foreground",
                        )}
                      >
                        {label}
                      </button>
                    );
                  })}
                </div>
                <span
                  className="text-[10px] text-muted-foreground"
                  data-testid="import-filtered-count"
                >
                  {t("scope.import.filteredCount", { count: visibleRows.length })}
                </span>
              </div>
              {rowFilter === "REVIEW" ? (
                <p
                  className="mb-2 text-[10px] text-muted-foreground"
                  data-testid="import-review-hint"
                >
                  {t("scope.filter.reviewHint")}
                </p>
              ) : null}
              <MoneyColorLegend className="mb-2" testId="import-money-legend" />
              <div className="scroll-thin max-h-[460px] overflow-auto rounded-xl border">
                <table className="w-full min-w-[1020px] text-left text-xs">
                  <thead className="sticky top-0 bg-muted/90 backdrop-blur">
                    <tr className="text-[10px] uppercase tracking-wider text-muted-foreground">
                      <th className="w-8 px-2 py-2.5 font-medium">
                        <span className="sr-only">{t("import.row.includeColumn")}</span>
                      </th>
                      <th className="px-3 py-2.5 font-medium">{t("common.date")}</th>
                      <th className="px-3 py-2.5 font-medium">{t("import.cleanDescription")}</th>
                      <th className="px-3 py-2.5 font-medium">{t("common.type")}</th>
                      <th className="px-3 py-2.5 font-medium">{t("common.category")}</th>
                      <th className="px-3 py-2.5 text-right font-medium">{t("common.value")}</th>
                      <th className="px-3 py-2.5 font-medium">{t("scope.label")}</th>
                    </tr>
                  </thead>
                  <tbody>
                    {visibleRows.map(({ row, index }) => {
                      const rowType = row.type ?? "EXPENSE";
                      const originalType = row.originalType ?? rowType;
                      // Isolamento contábil: categoria compatível com o tipo via type-change.ts.
                      const rowCategories = categories.filter((category) =>
                        isCategoryKindCompatible(rowType, category.kind),
                      );
                      const scope = rowScope(row);
                      const isEditingAmount = editingAmountIndex === index;
                      const originalAmount = row.originalAmount ?? row.amount;
                      const amountDetail = t("import.row.manualAmountDetail", {
                        original: formatCurrency(originalAmount),
                        adjusted: formatCurrency(row.amount),
                      });
                      const typeDetail = t("import.row.manualTypeDetail", {
                        original: t(`transactionType.${originalType}` as MessageKey),
                        current: t(`transactionType.${rowType}` as MessageKey),
                      });
                      const amountAlert = hasAmountAlert(row);
                      const adjustedCategory = row.autoAdjustedCategorySlug
                        ? categories.find((category) => category.slug === row.autoAdjustedCategorySlug) ?? null
                        : null;
                      const adjustedCategoryLabel = adjustedCategory
                        ? categoryName(adjustedCategory)
                        : row.categoryName ?? row.autoAdjustedCategorySlug ?? t("import.notIdentified");
                      return (
                      <tr
                        key={`${row.date}-${index}`}
                        className={cn("border-t align-top", row.excluded && "opacity-50")}
                        data-testid={`import-row-${index}`}
                        data-excluded={row.excluded ? "true" : undefined}
                      >
                        <td className="px-2 py-2.5 align-top">
                          <input
                            type="checkbox"
                            className="mt-0.5 size-3.5 cursor-pointer accent-emerald-600"
                            checked={!row.excluded}
                            disabled={!row.excluded && includedRowCount <= 1}
                            onChange={() => toggleRowIncluded(index)}
                            aria-label={t("import.row.includeAria", {
                              description: row.description,
                            })}
                            title={t("import.row.includeAria", {
                              description: row.description,
                            })}
                            data-testid={`import-row-include-${index}`}
                          />
                        </td>
                        <td className="whitespace-nowrap px-3 py-2.5 text-muted-foreground">{row.date}</td>
                        <td className="max-w-[320px] px-3 py-2.5">
                          <p className="truncate font-medium">{row.description}</p>
                          {row.statementCharge ? (
                            <Badge
                              variant="warning"
                              className="mt-1 text-[9px]"
                              data-testid={`import-row-charge-badge-${index}`}
                            >
                              {t("import.row.statementChargeBadge")}
                            </Badge>
                          ) : null}
                          {row.excluded ? (
                            <p
                              className="mt-0.5 text-[10px] text-muted-foreground"
                              data-testid={`import-row-excluded-${index}`}
                            >
                              {t("import.row.excludedHint")}
                            </p>
                          ) : null}
                          {row.installmentTotal ? (
                            <p className="text-[10px] text-muted-foreground">
                              {t("import.installmentShort", {
                                current: row.installmentCurrent ?? 1,
                                total: row.installmentTotal ?? 1,
                              })}
                            </p>
                          ) : null}
                          {row.reconciliationKind ? (
                            <p className="mt-0.5 inline-flex items-center gap-1 text-[10px] text-violet-600 dark:text-violet-400">
                              <Link2 className="size-2.5" />{" "}
                              {row.reconciliationKind
                                ? t(`import.reconcile.${row.reconciliationKind}` as MessageKey)
                                : row.reconciliationLabel}
                            </p>
                          ) : null}
                          {row.needsReview && !amountAlert ? (
                            <p
                              className="mt-0.5 inline-flex items-center gap-1 text-[10px] text-amber-600 dark:text-amber-400"
                              data-testid={`import-review-flag-${index}`}
                            >
                              <AlertTriangle className="size-2.5" />{" "}
                              {t("import.reviewSelfTransfer")}
                            </p>
                          ) : null}
                          {amountAlert ? (
                            <div
                              className="mt-1 space-y-0.5 text-[10px] text-red-600 dark:text-red-400"
                              data-testid={`import-amount-suspect-${index}`}
                            >
                              <p className="inline-flex items-center gap-1 font-medium">
                                <AlertTriangle className="size-2.5 shrink-0" />{" "}
                                {t("import.row.possibleFragmentedAmount")}
                              </p>
                              {(row.parseWarnings ?? []).map((warning) => (
                                <p key={warning} className="pl-3.5 leading-snug">
                                  {displayParseWarning(warning)}
                                </p>
                              ))}
                            </div>
                          ) : null}
                          {row.categoryAutoAdjusted ? (
                            <p
                              className="mt-0.5 text-[10px] text-amber-600 dark:text-amber-400"
                              data-testid={`import-category-adjusted-${index}`}
                            >
                              {t("import.row.categoryAdjusted", {
                                category: adjustedCategoryLabel,
                                type: t(`transactionType.${rowType}` as MessageKey),
                              })}
                            </p>
                          ) : null}
                        </td>
                        <td className="px-3 py-2.5">
                          <Select
                            value={rowType}
                            onChange={(event) =>
                              changeRowType(index, event.target.value as TransactionType)
                            }
                            aria-label={t("import.row.typeSelectAria", {
                              description: row.description,
                            })}
                            className={cn(
                              "h-8 min-w-[132px] text-[11px] font-semibold",
                              rowType === "INCOME"
                                ? "money-in border-emerald-500/40 bg-emerald-500/5"
                                : rowType === "REFUND"
                                  ? "money-in border-dashed border-emerald-500/40 bg-emerald-500/5"
                                  : rowType === "TRANSFER"
                                    ? "money-transfer border-blue-500/40 bg-blue-500/5"
                                    : "money-out border-red-500/40 bg-red-500/5",
                            )}
                            data-testid={`import-row-type-${index}`}
                          >
                            <option value="INCOME">+ {t("transactionType.INCOME")}</option>
                            <option value="EXPENSE">− {t("transactionType.EXPENSE")}</option>
                            <option value="TRANSFER">⇄ {t("transactionType.TRANSFER")}</option>
                            <option value="REFUND">↩ {t("transactionType.REFUND")}</option>
                          </Select>
                          {row.manualTypeOverride ? (
                            <div className="mt-1 flex flex-col items-start gap-0.5">
                              <span
                                className="inline-flex items-center gap-1 rounded-full border border-amber-500/40 bg-amber-500/10 px-2 py-0.5 text-[10px] font-medium text-amber-700 dark:text-amber-300"
                                title={typeDetail}
                                data-testid={`import-manual-type-badge-${index}`}
                              >
                                <AlertTriangle className="size-2.5" />{" "}
                                {t("import.row.manualTypeBadge")}
                              </span>
                              <button
                                type="button"
                                onClick={() => restoreOriginalType(index)}
                                className="inline-flex items-center gap-1 text-[10px] text-muted-foreground underline-offset-2 hover:text-foreground hover:underline"
                                data-testid={`import-manual-type-restore-${index}`}
                              >
                                <RotateCcw className="size-2.5" />{" "}
                                {t("import.row.restoreOriginalType")}
                              </button>
                            </div>
                          ) : null}
                        </td>
                        <td className="px-3 py-2.5">
                          <Select
                            value={row.categorySlug ?? ""}
                            onChange={(event) => changeRowCategory(index, event.target.value)}
                            className="h-8 min-w-[150px] text-[11px]"
                            disabled={rowType === "TRANSFER"}
                            aria-label={t("common.category")}
                            data-testid={`import-row-category-${index}`}
                          >
                            {!rowCategories.some((category) => category.slug === row.categorySlug) ? (
                              <option value={row.categorySlug ?? ""}>
                                {row.categoryName ?? t("import.notIdentified")}
                              </option>
                            ) : null}
                            {rowCategories.map((category) => (
                              <option key={category.id} value={category.slug}>
                                {categoryName(category)}
                              </option>
                            ))}
                          </Select>
                        </td>
                        <td className="whitespace-nowrap px-3 py-2.5 text-right">
                          <div className="flex flex-col items-end gap-1">
                            {isEditingAmount ? (
                              <div className="flex flex-col items-end gap-1">
                                <div className="flex items-center justify-end gap-1">
                                  <Input
                                    value={amountDraft}
                                    onChange={(event) =>
                                      handleAmountDraftChange(index, event.target.value)
                                    }
                                    onKeyDown={(event) => {
                                      if (event.key === "Enter") {
                                        event.preventDefault();
                                        confirmAmountEdit(index);
                                      } else if (event.key === "Escape") {
                                        event.preventDefault();
                                        cancelAmountEdit();
                                      }
                                    }}
                                    type={maskAmounts ? "password" : "text"}
                                    inputMode="decimal"
                                    autoComplete="off"
                                    autoFocus
                                    aria-label={t("import.row.editAmountAria", {
                                      description: row.description,
                                    })}
                                    aria-invalid={amountErrors[index] ? true : undefined}
                                    placeholder={maskAmounts ? "••••" : "145,91"}
                                    title={amountEditHint}
                                    className="h-7 w-24 px-2 text-right text-[11px] tabular-nums"
                                    data-testid={`import-row-amount-input-${index}`}
                                  />
                                  <button
                                    type="button"
                                    onClick={() => confirmAmountEdit(index)}
                                    aria-label={t("import.row.confirmAmountAria")}
                                    title={t("import.row.confirmAmountAria")}
                                    className="inline-flex size-7 items-center justify-center rounded-md border border-emerald-500/40 text-emerald-700 hover:bg-emerald-500/10 dark:text-emerald-300"
                                    data-testid={`import-row-amount-confirm-${index}`}
                                  >
                                    <Check className="size-3.5" />
                                  </button>
                                  <button
                                    type="button"
                                    onClick={cancelAmountEdit}
                                    aria-label={t("import.row.cancelAmountAria")}
                                    title={t("import.row.cancelAmountAria")}
                                    className="inline-flex size-7 items-center justify-center rounded-md border text-muted-foreground hover:bg-muted"
                                    data-testid={`import-row-amount-cancel-${index}`}
                                  >
                                    <X className="size-3.5" />
                                  </button>
                                </div>
                                {amountErrors[index] ? (
                                  <p
                                    role="alert"
                                    className="max-w-[190px] whitespace-normal text-right text-[10px] font-medium text-red-600 dark:text-red-400"
                                    data-testid={`import-row-amount-error-${index}`}
                                  >
                                    {amountErrors[index]}
                                  </p>
                                ) : (
                                  <p className="max-w-[200px] whitespace-normal text-right text-[9px] text-muted-foreground">
                                    {amountEditHint}
                                  </p>
                                )}
                              </div>
                            ) : (
                              <div className="flex items-center justify-end gap-1">
                                <AmountValue
                                  value={row.amount}
                                  transactionType={rowType}
                                  className="justify-end text-xs"
                                  testId={`import-row-amount-${index}`}
                                />
                                <button
                                  type="button"
                                  onClick={() => startAmountEdit(index)}
                                  aria-label={t("import.row.editAmountAria", {
                                    description: row.description,
                                  })}
                                  title={amountEditHint}
                                  className="inline-flex size-6 items-center justify-center rounded-md text-muted-foreground transition hover:bg-muted hover:text-foreground"
                                  data-testid={`import-row-amount-edit-${index}`}
                                >
                                  <Pencil className="size-3" />
                                </button>
                              </div>
                            )}
                            {row.manualAmountOverride ? (
                              <div className="flex flex-col items-end gap-0.5">
                                <span
                                  className="inline-flex items-center gap-1 rounded-full border border-amber-500/40 bg-amber-500/10 px-2 py-0.5 text-[10px] font-medium text-amber-700 dark:text-amber-300"
                                  title={amountDetail}
                                  data-testid={`import-manual-amount-badge-${index}`}
                                >
                                  <AlertTriangle className="size-2.5" />{" "}
                                  {t("import.row.manualAmountBadge")}
                                </span>
                                <span
                                  className="max-w-[210px] whitespace-normal text-right text-[9px] leading-snug text-muted-foreground"
                                  data-testid={`import-manual-amount-detail-${index}`}
                                >
                                  {amountDetail}
                                </span>
                                <button
                                  type="button"
                                  onClick={() => restoreOriginalAmount(index)}
                                  className="inline-flex items-center gap-1 text-[10px] text-muted-foreground underline-offset-2 hover:text-foreground hover:underline"
                                  data-testid={`import-manual-amount-restore-${index}`}
                                >
                                  <RotateCcw className="size-2.5" />{" "}
                                  {t("import.row.restoreOriginalAmount")}
                                </button>
                              </div>
                            ) : null}
                          </div>
                        </td>
                        <td className="px-3 py-2.5">
                          {rowType === "TRANSFER" ? (
                            <ScopeToggle
                              value="PERSONAL"
                              type="TRANSFER"
                              onChange={() => {}}
                              disabled
                              size="sm"
                              description={row.description}
                              testId={`import-scope-${index}`}
                            />
                          ) : (
                            <div className="flex flex-col items-start gap-1">
                              <ScopeToggle
                                value={scope}
                                type={rowType}
                                onChange={(next) => changeRowScope(index, next)}
                                size="sm"
                                description={row.description}
                                testId={`import-scope-${index}`}
                              />
                              <ScopeReasonBadge
                                reason={row.scopeReason ?? "category_default"}
                                testId={`import-scope-reason-${index}`}
                              />
                            </div>
                          )}
                        </td>
                      </tr>
                      );
                    })}
                    {visibleRows.length === 0 ? (
                      <tr>
                        <td
                          colSpan={7}
                          className="px-3 py-8 text-center text-xs text-muted-foreground"
                          data-testid="import-empty-filtered"
                        >
                          {t("scope.import.emptyFiltered")}
                        </td>
                      </tr>
                    ) : null}
                  </tbody>
                </table>
              </div>

              {scopeEditNotice && rows[scopeEditNotice.index] ? (
                <div
                  className="mt-3 flex flex-col gap-2 rounded-xl border border-indigo-500/30 bg-indigo-500/5 p-3 sm:flex-row sm:items-center sm:justify-between"
                  data-testid="import-scope-notice"
                >
                  <div>
                    <p className="text-[11px] font-medium">
                      {t("scope.import.scopeChanged", {
                        description: scopeEditNotice.description,
                        scope: t(scopeLabelKey(scopeEditNotice.scope)),
                      })}
                    </p>
                    <p className="text-[10px] text-muted-foreground">
                      {t("scope.import.scopeChangedHint")}
                    </p>
                    {scopeRuleSaveError ? (
                      <p className="mt-1 text-[10px] text-red-600 dark:text-red-400">
                        {scopeRuleSaveError}
                      </p>
                    ) : null}
                  </div>
                  <div className="flex flex-wrap gap-2">
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      className="h-7 text-[10px]"
                      onClick={applyScopeToSame}
                      disabled={sameScopeCount === 0}
                      data-testid="import-scope-apply-same"
                    >
                      {t("scope.toast.applySame", { count: sameScopeCount })}
                    </Button>
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      className="h-7 gap-1 text-[10px]"
                      onClick={() => void memorizeScopeFromImport()}
                      disabled={
                        scopeRuleSaveState === "saving" || scopeRuleSaveState === "saved"
                      }
                      data-testid="import-scope-memorize-rule"
                    >
                      {scopeRuleSaveState === "saving" ? (
                        <Loader2 className="size-3 animate-spin" />
                      ) : scopeRuleSaveState === "saved" ? (
                        <CheckCircle2 className="size-3" />
                      ) : null}
                      {scopeRuleSaveState === "saved"
                        ? t("toast.memorized")
                        : t("scope.toast.memorize")}
                    </Button>
                  </div>
                </div>
              ) : null}

              {categoryEditNotice ? (
                <div
                  className="mt-3 flex flex-col gap-2 rounded-xl border border-primary/30 bg-primary/5 p-3 sm:flex-row sm:items-center sm:justify-between"
                  data-testid="import-category-notice"
                >
                  <div>
                    <p className="text-[11px] font-medium">
                      {t("import.categoryChangedNotice", { description: categoryEditNotice.description })}
                    </p>
                    <p className="text-[10px] text-muted-foreground">
                      {t("import.categoryChangedHint")}
                    </p>
                    {ruleSaveError ? (
                      <p className="mt-1 text-[10px] text-red-600 dark:text-red-400">{ruleSaveError}</p>
                    ) : null}
                  </div>
                  <div className="flex flex-wrap gap-2">
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      className="h-7 text-[10px]"
                      onClick={applyCategoryToSame}
                      data-testid="import-apply-same"
                    >
                      {t("import.applySameShort")}
                    </Button>
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      className="h-7 gap-1 text-[10px]"
                      onClick={() => void memorizeImportRule()}
                      disabled={ruleSaveState === "saving" || ruleSaveState === "saved"}
                      data-testid="import-memorize-rule"
                    >
                      {ruleSaveState === "saving" ? (
                        <Loader2 className="size-3 animate-spin" />
                      ) : ruleSaveState === "saved" ? (
                        <CheckCircle2 className="size-3" />
                      ) : null}
                      {ruleSaveState === "saved"
                        ? t("toast.memorized")
                        : t("import.memorizeShort")}
                    </Button>
                  </div>
                </div>
              ) : null}

              {manualAmountOverrideCount > 0 ? (
                <div
                  role="status"
                  className="mt-4 rounded-xl border border-amber-500/40 bg-amber-500/10 px-3 py-2 text-xs font-medium text-amber-800 dark:text-amber-200"
                  data-testid="import-manual-amount-summary-submit"
                >
                  {t("import.manualAmountBanner", { count: manualAmountOverrideCount })}
                </div>
              ) : null}
              {needsIntegrityConfirmation ? (
                <label
                  className={cn(
                    "mt-3 flex cursor-pointer items-start gap-2 rounded-xl border px-3 py-2.5 text-xs",
                    mismatchBeyondTolerance
                      ? "border-red-500/40 bg-red-500/5 text-red-800 dark:text-red-200"
                      : "border-amber-500/40 bg-amber-500/5 text-amber-800 dark:text-amber-200",
                  )}
                  data-testid="import-integrity-confirm-label"
                >
                  <input
                    type="checkbox"
                    checked={confirmIntegrityAccepted}
                    onChange={(event) => setConfirmIntegrityAccepted(event.target.checked)}
                    className="mt-0.5 size-4 shrink-0 rounded border-input"
                    data-testid="import-integrity-confirm"
                  />
                  <span>
                    {mismatchBeyondTolerance && primaryDifferenceAbs != null
                      ? t("import.reconciliation.confirmDifference", {
                          value: formatCurrency(primaryDifferenceAbs),
                        })
                      : t("import.reconciliation.confirmSkipped", {
                          count: suspiciousSkippedLines.length,
                        })}
                  </span>
                </label>
              ) : null}
              <div className="mt-4 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                <Button variant="ghost" onClick={reset} className="text-muted-foreground">
                  <Trash2 className="size-4" /> {t("import.discardFile")}
                </Button>
                <div className="flex flex-col items-end gap-1">
                  <Button
                    size="lg"
                    onClick={submit}
                    disabled={submitDisabled}
                    data-testid="import-submit"
                  >
                    {sending ? <Loader2 className="size-4 animate-spin" /> : <ShieldCheck className="size-4" />}
                    {sending
                      ? t("import.sendingClean")
                      : duplicateBlocked
                        ? t("import.diff.noChangesToSend")
                        : t("import.preview.send", { count: rows.length })}
                  </Button>
                  {amountAlertCount > 0 || amountErrorsCount > 0 || editingAmountIndex !== null ? (
                    <p
                      className="max-w-[320px] text-right text-[10px] font-medium text-red-600 dark:text-red-400"
                      data-testid="import-submit-blocked-reason"
                    >
                      {amountErrorsCount > 0 || editingAmountIndex !== null
                        ? t("import.amountAlertsBlocked")
                        : `${amountAlertCount} ${t("import.row.possibleFragmentedAmount")}`}
                    </p>
                  ) : null}
                </div>
              </div>
            </CardContent>
          </Card>

          {futureRows.length > 0 ? (
            <Card>
              <CardHeader className="pb-3">
                <CardTitle className="flex items-center gap-2 text-base">
                  <CalendarClock className="size-4 text-amber-500" /> {t("import.futureTitle")}
                </CardTitle>
                <CardDescription>
                  {t("import.futureDesc")}
                </CardDescription>
              </CardHeader>
              <CardContent>
                <div className="scroll-thin max-h-[280px] overflow-auto rounded-xl border">
                  <table className="w-full min-w-[520px] text-left text-xs">
                    <thead className="sticky top-0 bg-muted/90 backdrop-blur">
                      <tr className="text-[10px] uppercase tracking-wider text-muted-foreground">
                        <th className="px-3 py-2.5 font-medium">{t("common.date")}</th>
                        <th className="px-3 py-2.5 font-medium">{t("import.cleanDescription")}</th>
                        <th className="px-3 py-2.5 text-right font-medium">{t("common.value")}</th>
                      </tr>
                    </thead>
                    <tbody>
                      {futureRows.map((row, index) => (
                        <tr key={`future-${row.date}-${index}`} className="border-t">
                          <td className="whitespace-nowrap px-3 py-2.5 text-muted-foreground">
                            {row.date}
                          </td>
                          <td className="max-w-[300px] px-3 py-2.5">
                            <p className="truncate font-medium">{row.description}</p>
                            {row.installmentTotal ? (
                              <p className="text-[10px] text-muted-foreground">
                                {t("import.installmentShort", {
                                  current: row.installmentCurrent ?? 1,
                                  total: row.installmentTotal ?? 1,
                                })}
                              </p>
                            ) : null}
                          </td>
                          <td className="whitespace-nowrap px-3 py-2.5 text-right">
                            <AmountValue
                              value={row.amount}
                              transactionType={row.type ?? "EXPENSE"}
                              className="justify-end text-xs"
                            />
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </CardContent>
            </Card>
          ) : null}

          <div className="text-center">
            <Button asChild variant="ghost" size="sm">
              <Link href="/parecer">
                {t("import.goAdvisory")} <ArrowRight className="size-3.5" />
              </Link>
            </Button>
          </div>
        </>
      ) : null}
    </div>
  );
}

function MetadataPreview({
  metadata,
  categories,
}: {
  metadata: DocumentMetadata;
  categories: Category[];
}) {
  const { t, formatPercent, categoryName } = useI18n();
  type Entry = {
    label: string;
    amount?: number | null;
    plainValue?: string;
    transactionType?: "INCOME" | "EXPENSE" | "REFUND" | "TRANSFER";
    payslipItemKind?: "EARNING" | "DEDUCTION" | "TRANSFER" | "INFO";
    mode?: "signed" | "debt" | "informative";
  };
  const entries: Entry[] = [];
  const percent = (value: number | null | undefined) =>
    value === null || value === undefined ? t("import.notIdentified") : formatPercent(value, 2);

  if (metadata.bank) {
    entries.push(
      { label: t("import.meta.bank.closingBalance"), amount: metadata.bank.closingBalance, mode: "signed" },
      { label: t("import.meta.bank.overdraftLimit"), amount: metadata.bank.overdraftLimit, mode: "informative" },
      { label: t("import.meta.bank.overdraftUsed"), amount: metadata.bank.overdraftUsed, mode: "debt" },
      { label: t("import.meta.bank.recurringIncome"), amount: metadata.bank.recurringIncome, transactionType: "INCOME" },
      { label: t("import.meta.bank.extraIncome"), amount: metadata.bank.extraIncome, transactionType: "INCOME" },
      { label: t("import.meta.bank.pixTransfers"), amount: metadata.bank.pixTransfers, transactionType: "TRANSFER" },
      { label: t("import.meta.bank.autoDebits"), amount: metadata.bank.autoDebits, transactionType: "EXPENSE" },
      { label: t("import.meta.bank.insurance"), amount: metadata.bank.insurance, transactionType: "EXPENSE" },
      { label: t("import.meta.bank.subscriptions"), amount: metadata.bank.subscriptions, transactionType: "EXPENSE" },
      { label: t("import.meta.bank.overdraftInterest"), amount: metadata.bank.overdraftInterest, mode: "debt" },
      { label: t("import.meta.bank.iof"), amount: metadata.bank.iof, mode: "debt" },
    );
  }

  if (metadata.payslip) {
    const rubricSummary = summarizePayslipItems(metadata.payslip.items ?? []);
    const hasRubrics = (metadata.payslip.items?.length ?? 0) > 0;
    entries.push(
      {
        label: t("import.meta.payslip.gross"),
        amount: metadata.payslip.grossTotal ?? (hasRubrics ? rubricSummary.earnings : null),
        payslipItemKind: hasRubrics ? "EARNING" : "INFO",
      },
      {
        label: t("import.meta.payslip.deductions"),
        amount: hasRubrics ? rubricSummary.effectiveDeductions : metadata.payslip.deductionsTotal,
        payslipItemKind: "DEDUCTION",
      },
      {
        label: t("import.meta.payslip.advance"),
        amount: hasRubrics ? rubricSummary.advanceTotal : metadata.payslip.advance,
        payslipItemKind: "TRANSFER",
      },
      {
        label: t("import.meta.payslip.net"),
        amount: metadata.payslip.netTotal,
        payslipItemKind: "EARNING",
      },
      { label: t("import.meta.payslip.baseSalary"), amount: metadata.payslip.baseSalary, payslipItemKind: "INFO" },
      { label: "INSS", amount: metadata.payslip.inss, payslipItemKind: "DEDUCTION" },
      { label: "IRRF", amount: metadata.payslip.irrf, payslipItemKind: "DEDUCTION" },
      { label: t("import.meta.payslip.payrollLoans"), amount: metadata.payslip.payrollLoans, payslipItemKind: "DEDUCTION" },
      { label: t("import.meta.payslip.netRealIncome"), amount: metadata.payslip.netRealIncome, transactionType: "INCOME" },
    );
    if (metadata.payslip.referenceLabel || metadata.payslip.payDate) {
      entries.push(
        { label: t("import.meta.payslip.competence"), plainValue: metadata.payslip.referenceLabel ?? "—" },
        {
          label: t("import.meta.payslip.payDate"),
          plainValue: metadata.payslip.payDate
            ? metadata.payslip.payDate.split("-").reverse().join("/")
            : "—",
        },
        {
          label: t("import.meta.payslip.kind"),
          plainValue: metadata.payslip.kind === "VACATION" ? t("payslip.vacation") : t("payslip.monthly"),
        },
        {
          label: t("import.meta.payslip.situation"),
          plainValue: metadata.payslip.isProvisional
            ? t("payslipStatus.provisional")
            : t("payslipStatus.definitive"),
        },
        { label: t("import.meta.payslip.fgtsMonth"), amount: metadata.payslip.fgtsMonth, payslipItemKind: "INFO" },
        { label: t("import.meta.payslip.fgts13"), amount: metadata.payslip.fgts13, payslipItemKind: "INFO" },
        { label: t("import.meta.payslip.inssBase"), amount: metadata.payslip.inssBase, payslipItemKind: "INFO" },
        { label: t("import.meta.payslip.irBase"), amount: metadata.payslip.irBase, payslipItemKind: "INFO" },
      );
    }
  }

  if (metadata.creditCard) {
    entries.push(
      { label: t("import.meta.card.invoice"), amount: metadata.creditCard.invoiceTotal, transactionType: "EXPENSE" },
      { label: t("import.meta.card.installments"), amount: metadata.creditCard.installmentTotal, transactionType: "EXPENSE" },
      { label: t("import.meta.card.futureCommitted"), amount: metadata.creditCard.futureCommitted, mode: "debt" },
      { label: t("import.meta.card.reversed"), amount: metadata.creditCard.reversed, mode: "informative" },
      { label: t("import.meta.card.reimbursable"), amount: metadata.creditCard.reimbursableTotal, transactionType: "EXPENSE" },
    );
  }

  if (metadata.financing) {
    entries.push(
      { label: t("import.meta.financing.system"), plainValue: metadata.financing.system ?? t("import.notIdentified") },
      { label: t("import.meta.financing.installment"), amount: metadata.financing.installment, transactionType: "EXPENSE" },
      {
        label: t("import.meta.financing.cetMonthly"),
        plainValue: percent(metadata.financing.cetMonthly ?? metadata.financing.monthlyRate),
      },
      {
        label: t("import.meta.financing.cetAnnual"),
        plainValue: percent(metadata.financing.cetAnnual ?? metadata.financing.annualRate),
      },
      {
        label: t("import.meta.financing.paidInstallments"),
        plainValue:
          metadata.financing.paidInstallments !== null && metadata.financing.totalInstallments !== null
            ? `${metadata.financing.paidInstallments}/${metadata.financing.totalInstallments}`
            : t("import.notIdentified"),
      },
      { label: t("import.meta.financing.present"), amount: metadata.financing.payoffBalance, mode: "debt" },
      { label: t("import.meta.financing.future"), amount: metadata.financing.onTimeBalance, mode: "debt" },
      { label: t("import.meta.financing.savings"), amount: metadata.financing.savings, mode: "signed" },
    );
  }

  if (metadata.other) {
    entries.push(
      { label: t("import.meta.other.total"), amount: metadata.other.total, transactionType: "EXPENSE" },
      { label: t("import.meta.other.boletos"), amount: metadata.other.boletos, transactionType: "EXPENSE" },
      { label: t("import.meta.other.receipts"), amount: metadata.other.receipts, transactionType: "EXPENSE" },
      ...Object.entries(metadata.other.byCategory)
        .sort((a, b) => b[1] - a[1])
        .slice(0, 4)
        .map(([slug, value]) => {
          const category = categories.find((item) => item.slug === slug);
          return {
            label: category ? categoryName(category) : slug,
            amount: value,
            transactionType: "EXPENSE" as const,
          };
        }),
    );
  }

  if (!entries.length) return null;

  return (
    <Card>
      <CardHeader className="pb-3">
        <CardTitle className="flex items-center gap-2 text-base">
          <Wand2 className="size-4 text-primary" /> {t("import.metadataTitle")}
        </CardTitle>
        <CardDescription>{t("import.metadataDesc")}</CardDescription>
      </CardHeader>
      <CardContent className="grid gap-2 sm:grid-cols-2 lg:grid-cols-4">
        {entries.map((entry) => (
          <div key={entry.label} className="rounded-xl border bg-muted/20 p-3">
            <p className="text-[10px] uppercase tracking-wider text-muted-foreground">{entry.label}</p>
            <div className="mt-1 text-sm font-semibold">
              {entry.amount !== undefined && entry.amount !== null ? (
                <AmountValue
                  value={entry.amount}
                  transactionType={entry.transactionType}
                  payslipItemKind={entry.payslipItemKind}
                  mode={entry.mode}
                  className="text-sm"
                />
              ) : (
                <span>{entry.plainValue ?? t("import.notIdentified")}</span>
              )}
            </div>
          </div>
        ))}
      </CardContent>
    </Card>
  );
}
