"use client";

import * as React from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useSWRConfig } from "swr";
import {
  ArrowRight,
  Banknote,
  CalendarClock,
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
  ReceiptText,
  ScanLine,
  ShieldCheck,
  Sparkles,
  Trash2,
  UploadCloud,
  Wallet,
  Wand2,
} from "lucide-react";
import { Alert } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input, Select } from "@/components/ui/input";
import { Switch } from "@/components/ui/switch";
import { ApiError, postJson } from "@/lib/client";
import { detectHolderName, mergeFindings, sanitizeDescription, type RedactionFinding } from "@/lib/sanitizer";
import { categorize, normalizeMerchantKey } from "@/lib/categorizer";
import { parseDocument } from "@/lib/import/document";
import { DOCUMENT_TYPE_HINTS, DOCUMENT_TYPE_LABELS } from "@/lib/import/types";
import { detectReconciliation } from "@/lib/import/reconcile";
import { extractInstallment } from "@/lib/import/parse";
import { countPayslipPII } from "@/lib/import/payslip";
import { inferPaymentMethod } from "@/lib/finance/payment-method";
import { summarizePayslipItems } from "@/lib/finance/payslip";
import type { DocumentMetadata } from "@/lib/import/types";
import type {
  Category,
  Debt,
  DebtKind,
  ImportDocumentType,
  ImportSource,
  PaymentMethod,
  ReconciliationKind,
  SanitizedRow,
  TransactionType,
} from "@/lib/types";
import { formatBRL, formatRate, cn } from "@/lib/utils";
import { SENSITIVE_REDACTION_NOTICE } from "@/lib/constants";
import { PayslipPreview } from "./payslip-preview";

type Rule = { merchantKey: string; categorySlug: string; isReimbursable: boolean; hits: number };

type ImportResult = {
  imported: number;
  incomeImported?: number;
  expenseImported?: number;
  skipped: number;
  reconciled: number;
  contractsSaved?: number;
  rulesLearned: number;
  message: string;
  errors?: string[];
  sync?: {
    accountUpdated: boolean;
    accountBalance: number | null;
    overdraftLimit: number | null;
    recurringUpserted: number;
    debtsCreated: number;
    debtsUpdated: number;
    cardPaymentsReconciled?: number;
    payslipId?: string | null;
    payslipReplaced?: boolean;
    payslipKeptDefinitive?: boolean;
    payslipBankReconciled?: number;
    payslipLoansClosed?: number;
  };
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

function metadataPayload(metadata: DocumentMetadata) {
  const { documentType: _documentType, totals: _totals, ...rest } = metadata;
  void _documentType;
  void _totals;
  return rest;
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
  const inputRef = React.useRef<HTMLInputElement>(null);
  const [fileInfo, setFileInfo] = React.useState<{ name: string; size: number } | null>(null);
  const [documentType, setDocumentType] = React.useState<ImportDocumentType>("BANK_STATEMENT");
  const [source, setSource] = React.useState<Exclude<ImportSource, "MANUAL">>("CSV");
  const [rows, setRows] = React.useState<SanitizedRow[]>([]);
  const [futureRows, setFutureRows] = React.useState<SanitizedRow[]>([]);
  const [metadata, setMetadata] = React.useState<DocumentMetadata | null>(null);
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

  const reset = () => {
    setFileInfo(null);
    setRows([]);
    setFutureRows([]);
    setMetadata(null);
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
    if (inputRef.current) inputRef.current.value = "";
  };

  const processFile = async (file: File, sheetSelection?: string[]) => {
    setError(null);
    setResult(null);
    setParsing(true);
    setFileInfo({ name: file.name, size: file.size });
    setPendingFile(file);
    setOcrProgress(null);

    try {
      const parsed = await parseDocument(file, documentType, {
        selectedSheets: sheetSelection,
        ocrPageLimit,
        onProgress: (message, progress) =>
          setOcrProgress({ message, progress: Math.round(progress * 100) }),
      });
      setSource(parsed.source);
      setWarnings(parsed.warnings);
      setMetadata(parsed.metadata);
      setDetection({
        documentType: parsed.detection.documentType,
        confidence: parsed.detection.confidence,
      });
      setSheets(parsed.sheets ?? []);
      setSelectedSheets(sheetSelection ?? parsed.sheets?.map((sheet) => sheet.name) ?? []);

      const holderName = detectHolderName(parsed.text ?? "");
      const redactionResults: Array<ReturnType<typeof sanitizeDescription>> = [];
      const seen = new Set<string>();
      const sanitizedRows: SanitizedRow[] = [];
      let rowsWithPii = 0;

      const sanitizeRows = (rawRows: typeof parsed.rows, allowReconciliation: boolean) => {
        const output: SanitizedRow[] = [];
        for (const raw of rawRows) {
          const redaction = sanitizeDescription(raw.description, {
            holderName,
            transactionContext: true,
          });
          redactionResults.push(redaction);
          if (redaction.hadPII) rowsWithPii += 1;
          if (!redaction.text) continue;

          const key = `${raw.date}|${raw.amount.toFixed(2)}|${redaction.text.toLowerCase()}`;
          if (seen.has(key)) continue;
          seen.add(key);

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

          output.push({
            date: raw.date,
            description: redaction.text,
            amount: raw.amount,
            type,
            installmentCurrent: installment.current,
            installmentTotal: installment.total,
            categorySlug,
            categoryName,
            isReimbursable:
              type === "EXPENSE" && !isPayslipDoc ? categorization.isReimbursable : false,
            source: parsed.source,
            paymentMethod,
            reconciliationKind: (reconciliation?.kind ?? null) as ReconciliationKind | null,
            reconciliationLabel: reconciliation?.label ?? null,
          });
        }
        return output;
      };

      sanitizedRows.push(...sanitizeRows(parsed.rows, true));
      const sanitizedFuture = sanitizeRows(parsed.futureRows ?? [], false);

      const financingKind = FINANCING_DEBT_KIND[documentType];
      if (financingKind && parsed.metadata.financing) {
        setContract({
          mode: "NONE",
          debtId: "",
          name:
            documentType === "FINANCING_REAL_ESTATE"
              ? "Financiamento imobiliário importado"
              : "Financiamento de veículo importado",
          kind: financingKind,
        });
      }

      setRows(sanitizedRows);
      setFutureRows(sanitizedFuture);
      const mergedFindings = mergeFindings(redactionResults);
      const payslipPii = documentType === "PAYSLIP" ? countPayslipPII(parsed.text ?? "") : 0;
      if (payslipPii > 0) {
        mergedFindings.push({ type: "Dados pessoais do holerite (nome, matrícula, CNPJ, conta, contratos)", count: payslipPii });
      }
      setFindings(mergedFindings);
      setPiiRows(rowsWithPii + (payslipPii > 0 ? 1 : 0));

      if (!sanitizedRows.length) {
        setError(
          parsed.warnings[0] ??
            "Nenhum lançamento válido encontrado. Verifique se o documento contém data, descrição e valor.",
        );
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : "Não foi possível ler o arquivo.");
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

  const changeRowCategory = (index: number, slug: string) => {
    const row = rows[index];
    if (!row || !slug) return;
    const category = categories.find((item) => item.slug === slug);
    updateRow(index, { categorySlug: slug, categoryName: category?.name });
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
      setRuleSaveError("Estabelecimento sem identificador suficiente para memorizar a regra.");
      return;
    }
    setRuleSaveState("saving");
    setRuleSaveError(null);
    try {
      await postJson("/api/merchant-rules", {
        merchantKey: categoryEditNotice.merchantKey,
        categorySlug: row.categorySlug,
        reimbursable: Boolean(row.isReimbursable),
      });
      setRuleSaveState("saved");
    } catch (err) {
      setRuleSaveState("error");
      setRuleSaveError(
        err instanceof ApiError ? err.message : "Não foi possível memorizar a regra.",
      );
    }
  };

  const applyBatchCategory = () => {
    const category = categories.find((item) => item.slug === batchCategory);
    if (!category) return;
    setRows((list) =>
      list.map((row) => {
        // Isolamento contábil: categoria de receita só se aplica a entradas;
        // categoria de saída só se aplica a despesas/estornos.
        const compatible =
          category.kind === "INCOME"
            ? row.type === "INCOME"
            : row.type !== "INCOME" && row.type !== "TRANSFER";
        return compatible
          ? { ...row, categorySlug: category.slug, categoryName: category.name }
          : row;
      }),
    );
  };

  const applyBatchReimbursable = (value: boolean) => {
    setRows((list) =>
      list.map((row) => (row.type === "EXPENSE" ? { ...row, isReimbursable: value } : row)),
    );
  };

  const submit = async () => {
    if (!rows.length) return;
    setSending(true);
    setError(null);

    const financing = metadata?.financing;
    if (contract.mode !== "NONE" && (!financing || !(financing.payoffBalance ?? 0) || !contract.name.trim())) {
      setError(
        "Para salvar o contrato, informe o nome e garanta que o saldo presente foi identificado no documento.",
      );
      setSending(false);
      return;
    }

    // Payload mínimo: nenhum nome de arquivo, CPF, conta, cartão ou texto bruto.
    const payload: Record<string, unknown> = {
      source,
      documentType,
      metadata: metadata ? metadataPayload(metadata) : undefined,
      rows: rows.map((row) => ({
        date: row.date,
        description: row.description,
        amount: row.amount,
        type: row.type ?? "EXPENSE",
        installmentCurrent: row.installmentCurrent ?? null,
        installmentTotal: row.installmentTotal ?? null,
        categorySlug: row.categorySlug,
        isReimbursable: row.isReimbursable,
        paymentMethod: row.paymentMethod ?? undefined,
        reconciliationKind: row.reconciliationKind ?? null,
        source,
      })),
    };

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
        },
      ];
    }

    try {
      const data = await postJson<ImportResult>("/api/import", payload);
      setResult(data);
      setRows([]);
      setFutureRows([]);
      setMetadata(null);
      // Limpa o cache SWR e o cache de RSC para o Dashboard refletir na hora.
      await mutateSWR(() => true, undefined, { revalidate: false });
      router.prefetch("/dashboard");
      router.refresh();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Não foi possível importar os lançamentos.");
    } finally {
      setSending(false);
    }
  };

  const DocumentIcon = DOCUMENT_ICONS[documentType];
  const piiTotal = findings.reduce((acc, finding) => acc + finding.count, 0);
  const reimbursableCount = rows.filter((row) => row.isReimbursable).length;
  const reconciledCount = rows.filter((row) => row.reconciliationKind).length;
  const total = rows.reduce((acc, row) => acc + row.amount, 0);

  return (
    <div className="space-y-6">
      <div>
        <div className="flex flex-wrap items-center gap-2">
          <h1 className="text-2xl font-semibold tracking-tight sm:text-3xl">Importação privada</h1>
          <Badge variant="success" className="gap-1">
            <LockKeyhole className="size-3" /> zero-document upload
          </Badge>
        </div>
        <p className="mt-1 text-sm text-muted-foreground">
          Extratos, holerites, faturas, financiamentos e boletos processados no seu navegador. O
          arquivo original nunca é enviado ou salvo.
        </p>
      </div>

      <Alert variant="info" title="Como funciona a proteção">
        O parsing e o OCR (quando necessário) acontecem localmente (pdf.js + tesseract.js). Antes de
        qualquer requisição, o motor de redação remove CPF, CNPJ, agência, conta, cartão, IBAN, chaves
        Pix, telefone, e-mail, endereço, PIS, matrícula e identificadores de contrato. O servidor
        recebe apenas data, descrição limpa, valor, tipo, parcela, categoria, flags e metadados
        numéricos agregados.
      </Alert>

      <Card>
        <CardHeader className="pb-3">
          <CardTitle className="flex items-center gap-2 text-base">
            <DocumentIcon className="size-4 text-primary" /> Tipo de documento
          </CardTitle>
          <CardDescription>{DOCUMENT_TYPE_HINTS[documentType]}</CardDescription>
        </CardHeader>
        <CardContent className="grid gap-3 sm:grid-cols-[minmax(0,320px)_1fr] sm:items-center">
          <Select
            value={documentType}
            onChange={(event) => {
              setDocumentType(event.target.value as ImportDocumentType);
              reset();
            }}
            aria-label="Tipo de documento"
          >
            {Object.entries(DOCUMENT_TYPE_LABELS).map(([value, label]) => (
              <option key={value} value={value}>
                {label}
              </option>
            ))}
          </Select>
          <div className="flex flex-wrap gap-2 text-[10px] text-muted-foreground">
            <Badge variant="outline">CSV</Badge>
            <Badge variant="outline">TSV</Badge>
            <Badge variant="outline">OFX</Badge>
            <Badge variant="outline">Excel (XLSX/XLS/XLSM/XLSB/ODS)</Badge>
            <Badge variant="outline">PDF textual</Badge>
            <Badge variant="outline">PDF escaneado (OCR)</Badge>
            <Badge variant="outline">Imagem (OCR)</Badge>
          </div>
          <div className="sm:col-span-2 flex flex-col gap-2 rounded-xl border bg-muted/20 p-3 sm:flex-row sm:items-center sm:justify-between">
            <label className="flex items-center gap-2 text-[11px] text-muted-foreground">
              <ScanLine className="size-3.5" />
              Limite de páginas do OCR local
              <Input
                type="number"
                min={1}
                max={60}
                value={ocrPageLimit}
                onChange={(event) =>
                  setOcrPageLimit(Math.max(1, Math.min(60, Number(event.target.value) || 12)))
                }
                className="h-8 w-20 text-xs"
                aria-label="Limite de páginas do OCR"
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
                Sugestão automática: {DOCUMENT_TYPE_LABELS[detection.documentType]} (
                {Math.round(detection.confidence * 100)}%)
              </Button>
            ) : detection ? (
              <span className="inline-flex items-center gap-1.5 text-[11px] text-emerald-600 dark:text-emerald-400">
                <Sparkles className="size-3.5" /> Tipo confirmado pela heurística (
                {Math.round(detection.confidence * 100)}%)
              </span>
            ) : null}
          </div>
        </CardContent>
      </Card>

      {sheets.length > 1 ? (
        <Card>
          <CardHeader className="pb-3">
            <CardTitle className="flex items-center gap-2 text-base">
              <Layers className="size-4 text-primary" /> Abas da planilha
            </CardTitle>
            <CardDescription>
              {sheets.length} aba(s) não vazia(s). Selecione as que deseja importar.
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
                    {sheet.name} · {sheet.rowCount} linhas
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
              Reprocessar abas selecionadas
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
                <p className="font-semibold">Importação concluída</p>
                <p className="text-sm text-muted-foreground">{result.message}</p>
                <ul className="mt-1 space-y-0.5 text-[11px] text-muted-foreground">
                  <li>
                    {result.incomeImported ?? 0} receita(s) · {result.expenseImported ?? 0} despesa(s) ·{" "}
                    {result.reconciled} conciliação(ões) anti-duplicidade
                  </li>
                  {result.sync?.accountUpdated && result.sync.accountBalance !== null ? (
                    <li>Saldo da conta atualizado para {formatBRL(result.sync.accountBalance)}</li>
                  ) : null}
                  {result.sync && result.sync.debtsCreated + result.sync.debtsUpdated > 0 ? (
                    <li>
                      {result.sync.debtsCreated + result.sync.debtsUpdated} contrato(s) sincronizado(s)
                      {result.sync.recurringUpserted > 0
                        ? ` · ${result.sync.recurringUpserted} recorrência(s)`
                        : ""}
                    </li>
                  ) : null}
                  {(result.sync?.cardPaymentsReconciled ?? 0) > 0 ? (
                    <li>
                      {result.sync?.cardPaymentsReconciled} pagamento(s) de fatura convertido(s) em
                      transferência (sem duplicar despesa)
                    </li>
                  ) : null}
                  {result.sync?.payslipKeptDefinitive ? (
                    <li>Holerite provisório ignorado: o definitivo desta competência já está salvo.</li>
                  ) : null}
                  {result.payslip?.replacedProvisional ? (
                    <li>Holerite provisório substituído pelo definitivo sem duplicar lançamentos.</li>
                  ) : null}
                  {(result.sync?.payslipBankReconciled ?? 0) > 0 ? (
                    <li>
                      {result.sync?.payslipBankReconciled} TED(s) salarial(is) do extrato conciliada(s)
                      como transferência (sem duplicar receita)
                    </li>
                  ) : null}
                  {result.payslip && result.payslip.loansClosed > 0 ? (
                    <li>
                      {result.payslip.loansClosed} contrato(s) de consignado antigo encerrado(s)/refinanciado(s)
                    </li>
                  ) : null}
                  {result.payslip &&
                  result.payslip.loansCreated + result.payslip.loansUpdated > 0 ? (
                    <li>
                      {result.payslip.loansCreated} consignado(s) criado(s) ·{" "}
                      {result.payslip.loansUpdated} atualizado(s)
                    </li>
                  ) : null}
                  <li>
                    {result.rulesLearned} regra(s) de aprendizado salva(s) ·{" "}
                    {result.contractsSaved ?? 0} contrato(s) confirmado(s)
                  </li>
                </ul>
              </div>
            </div>
            <div className="flex flex-wrap gap-2">
              <Button asChild>
                <Link href="/dashboard">Ver no Dashboard</Link>
              </Button>
              <Button asChild variant="outline">
                <Link href="/parecer">Ver parecer</Link>
              </Button>
              <Button variant="ghost" onClick={reset}>
                Importar outro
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
                      ? `OCR local: ${ocrProgress.message} (${ocrProgress.progress}%)`
                      : "Processando no navegador..."
                    : `Arraste o documento (${DOCUMENT_TYPE_LABELS[documentType]}) aqui`}
                </p>
                <p className="mt-1 text-xs text-muted-foreground">
                  ou clique para escolher · .csv, .tsv, .ofx, .pdf, .xlsx, .xls, .ods, .png, .jpg ·
                  até 8 MB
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
                Arquivo local: <strong>{fileInfo.name}</strong> · {(fileInfo.size / 1024).toFixed(0)} KB
                · o nome não é enviado.
              </p>
            ) : null}
          </CardContent>
        </Card>
      ) : null}

      {error ? (
        <Alert variant="destructive" title="Não foi possível continuar">
          {error}
        </Alert>
      ) : null}

      {warnings.length > 0 && rows.length > 0 ? (
        <Alert variant="warning" title="Avisos do parser">
          <ul className="list-inside list-disc space-y-0.5">
            {warnings.map((warning) => (
              <li key={warning}>{warning}</li>
            ))}
          </ul>
        </Alert>
      ) : null}

      {metadata ? <MetadataPreview metadata={metadata} categories={categories} /> : null}

      {metadata?.payslip && (metadata.payslip.items?.length ?? 0) > 0 ? (
        <PayslipPreview payslip={metadata.payslip} />
      ) : null}

      {rows.length > 0 ? (
        <>
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
            <Card className="p-4">
              <p className="text-[10px] uppercase tracking-wider text-muted-foreground">Linhas sanitizadas</p>
              <p className="mt-1 text-xl font-semibold">{rows.length}</p>
              <p className="text-[10px] text-muted-foreground">fonte {source}</p>
            </Card>
            <Card className="p-4">
              <p className="text-[10px] uppercase tracking-wider text-muted-foreground">PII removida</p>
              <p className="mt-1 text-xl font-semibold text-emerald-600 dark:text-emerald-400">{piiTotal}</p>
              <p className="text-[10px] text-muted-foreground">{piiRows} linha(s) com dados sensíveis</p>
            </Card>
            <Card className="p-4">
              <p className="text-[10px] uppercase tracking-wider text-muted-foreground">Reembolsáveis</p>
              <p className="mt-1 text-xl font-semibold text-sky-600 dark:text-sky-400">{reimbursableCount}</p>
              <p className="text-[10px] text-muted-foreground">Uber / fora da RMSP</p>
            </Card>
            <Card className="p-4">
              <p className="text-[10px] uppercase tracking-wider text-muted-foreground">Conciliações</p>
              <p className="mt-1 text-xl font-semibold text-violet-600 dark:text-violet-400">{reconciledCount}</p>
              <p className="text-[10px] text-muted-foreground">não duplicam despesa</p>
            </Card>
            <Card className="p-4">
              <p className="text-[10px] uppercase tracking-wider text-muted-foreground">Total do lote</p>
              <p className="mt-1 text-xl font-semibold">{formatBRL(total)}</p>
              <p className="text-[10px] text-muted-foreground">antes do envio</p>
            </Card>
          </div>

          <div className="flex items-start gap-3 rounded-2xl border border-emerald-500/30 bg-emerald-500/5 p-4">
            <ShieldCheck className="mt-0.5 size-5 shrink-0 text-emerald-600 dark:text-emerald-400" />
            <div>
              <p className="text-sm font-semibold text-emerald-800 dark:text-emerald-200">
                {SENSITIVE_REDACTION_NOTICE}
              </p>
              <p className="mt-1 text-[11px] text-emerald-700/80 dark:text-emerald-300/80">
                O payload abaixo não contém nome de arquivo, números de conta, CPF/CNPJ, cartão,
                endereço, PIS, matrícula, contrato ou texto bruto do documento. Os metadados enviados
                são apenas valores numéricos agregados.
              </p>
            </div>
          </div>

          {findings.length > 0 ? (
            <Card>
              <CardHeader className="pb-3">
                <CardTitle className="flex items-center gap-2">
                  <Wand2 className="size-4 text-primary" /> Redações aplicadas
                </CardTitle>
                <CardDescription>Detectadas e mascaradas localmente</CardDescription>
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
              <CardTitle className="text-base">Edição em lote</CardTitle>
              <CardDescription>
                Aplique categoria ou reembolso a todas as despesas de uma vez.
              </CardDescription>
            </CardHeader>
            <CardContent className="flex flex-wrap items-end gap-3">
              <div className="min-w-[220px] flex-1">
                <Select
                  value={batchCategory}
                  onChange={(event) => setBatchCategory(event.target.value)}
                  aria-label="Categoria em lote"
                >
                  <option value="">Selecione uma categoria</option>
                  <optgroup label="Entradas (Receitas)">
                    {categories
                      .filter((category) => category.kind === "INCOME")
                      .map((category) => (
                        <option key={category.id} value={category.slug}>
                          {category.name}
                        </option>
                      ))}
                  </optgroup>
                  <optgroup label="Saídas (Despesas)">
                    {categories
                      .filter((category) => category.kind !== "INCOME")
                      .map((category) => (
                        <option key={category.id} value={category.slug}>
                          {category.name}
                        </option>
                      ))}
                  </optgroup>
                </Select>
              </div>
              <Button variant="outline" onClick={applyBatchCategory} disabled={!batchCategory}>
                Aplicar categoria
              </Button>
              <Button variant="outline" onClick={() => applyBatchReimbursable(true)}>
                Marcar reembolsáveis
              </Button>
              <Button variant="ghost" onClick={() => applyBatchReimbursable(false)}>
                Desmarcar
              </Button>
            </CardContent>
          </Card>

          {FINANCING_DEBT_KIND[documentType] && metadata?.financing ? (
            <Card className="border-primary/30">
              <CardHeader className="pb-3">
                <CardTitle className="flex items-center gap-2 text-base">
                  <ReceiptText className="size-4 text-primary" /> Contratos e saldos
                </CardTitle>
                <CardDescription>
                  Salve o contrato identificado no documento para refletir no Dashboard, no
                  classificador N1–N4 e no Parecer.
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
                    aria-label="Ação do contrato"
                  >
                    <option value="NONE">Não salvar contrato agora</option>
                    <option value="CREATE">Criar nova dívida</option>
                    <option value="UPDATE">Atualizar contrato existente</option>
                  </Select>
                  {contract.mode !== "NONE" ? (
                    <Input
                      value={contract.name}
                      onChange={(event) =>
                        setContract((current) => ({ ...current, name: event.target.value }))
                      }
                      maxLength={80}
                      aria-label="Nome do contrato"
                      placeholder="Nome do contrato"
                    />
                  ) : null}
                  {contract.mode === "UPDATE" ? (
                    <Select
                      value={contract.debtId}
                      onChange={(event) =>
                        setContract((current) => ({ ...current, debtId: event.target.value }))
                      }
                      aria-label="Contrato existente"
                    >
                      <option value="">Selecione o contrato</option>
                      {debts.map((debt) => (
                        <option key={debt.id} value={debt.id}>
                          {debt.name}
                        </option>
                      ))}
                    </Select>
                  ) : null}
                </div>
                <p className="text-[11px] text-muted-foreground">
                  Saldo presente: {formatBRL(metadata.financing.payoffBalance ?? 0)} · Parcela:{" "}
                  {formatBRL(metadata.financing.installment ?? 0)} · CET:{" "}
                  {formatRate(metadata.financing.cetMonthly ?? metadata.financing.monthlyRate ?? 0)} a.m.
                </p>
                {contract.mode !== "NONE" && !(metadata.financing.payoffBalance ?? 0) ? (
                  <Alert variant="warning" title="Saldo presente não identificado">
                    O contrato só pode ser salvo quando o documento informa o saldo de quitação.
                  </Alert>
                ) : null}
              </CardContent>
            </Card>
          ) : null}

          <Card>
            <CardHeader className="flex-row items-start justify-between space-y-0">
              <div>
                <CardTitle>Pré-visualização sanitizada</CardTitle>
                <CardDescription>
                  {DOCUMENT_TYPE_LABELS[documentType]} · revise tipos, categorias e flags antes de enviar
                </CardDescription>
              </div>
              <Badge variant="success">
                <LockKeyhole className="size-3" /> dados limpos
              </Badge>
            </CardHeader>
            <CardContent>
              <div className="scroll-thin max-h-[460px] overflow-auto rounded-xl border">
                <table className="w-full min-w-[900px] text-left text-xs">
                  <thead className="sticky top-0 bg-muted/90 backdrop-blur">
                    <tr className="text-[10px] uppercase tracking-wider text-muted-foreground">
                      <th className="px-3 py-2.5 font-medium">Data</th>
                      <th className="px-3 py-2.5 font-medium">Descrição limpa</th>
                      <th className="px-3 py-2.5 font-medium">Tipo</th>
                      <th className="px-3 py-2.5 font-medium">Categoria</th>
                      <th className="px-3 py-2.5 text-right font-medium">Valor</th>
                      <th className="px-3 py-2.5 font-medium">Reemb.</th>
                    </tr>
                  </thead>
                  <tbody>
                    {rows.map((row, index) => {
                      const rowCategories = categories.filter((category) =>
                        row.type === "INCOME"
                          ? category.kind === "INCOME"
                          : category.kind !== "INCOME",
                      );
                      return (
                      <tr key={`${row.date}-${index}`} className="border-t">
                        <td className="whitespace-nowrap px-3 py-2.5 text-muted-foreground">{row.date}</td>
                        <td className="max-w-[300px] px-3 py-2.5">
                          <p className="truncate font-medium">{row.description}</p>
                          {row.installmentTotal ? (
                            <p className="text-[10px] text-muted-foreground">
                              parcela {row.installmentCurrent}/{row.installmentTotal}
                            </p>
                          ) : null}
                          {row.reconciliationKind ? (
                            <p className="mt-0.5 inline-flex items-center gap-1 text-[10px] text-violet-600 dark:text-violet-400">
                              <Link2 className="size-2.5" /> {row.reconciliationLabel}
                            </p>
                          ) : null}
                        </td>
                        <td className="px-3 py-2.5">
                          <Badge
                            variant={
                              row.type === "INCOME"
                                ? "success"
                                : row.type === "TRANSFER"
                                  ? "secondary"
                                  : "outline"
                            }
                          >
                            {row.type === "INCOME"
                              ? "Entrada"
                              : row.type === "TRANSFER"
                                ? "Transferência"
                                : row.type === "REFUND"
                                  ? "Estorno"
                                  : "Despesa"}
                          </Badge>
                        </td>
                        <td className="px-3 py-2.5">
                          <Select
                            value={row.categorySlug}
                            onChange={(event) => changeRowCategory(index, event.target.value)}
                            className="h-8 min-w-[150px] text-[11px]"
                            disabled={row.type === "TRANSFER"}
                            data-testid={`import-row-category-${index}`}
                          >
                            {rowCategories.map((category) => (
                              <option key={category.id} value={category.slug}>
                                {category.name}
                              </option>
                            ))}
                          </Select>
                        </td>
                        <td className="whitespace-nowrap px-3 py-2.5 text-right font-semibold">
                          {formatBRL(row.amount)}
                        </td>
                        <td className="px-3 py-2.5">
                          <Switch
                            checked={row.isReimbursable}
                            onCheckedChange={(checked) => updateRow(index, { isReimbursable: checked })}
                            label="Reembolsável"
                            disabled={row.type !== "EXPENSE"}
                          />
                        </td>
                      </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>

              {categoryEditNotice ? (
                <div
                  className="mt-3 flex flex-col gap-2 rounded-xl border border-primary/30 bg-primary/5 p-3 sm:flex-row sm:items-center sm:justify-between"
                  data-testid="import-category-notice"
                >
                  <div>
                    <p className="text-[11px] font-medium">
                      Categoria de “{categoryEditNotice.description}” alterada.
                    </p>
                    <p className="text-[10px] text-muted-foreground">
                      Memorize para este estabelecimento em MerchantRule ou aplique aos demais
                      lançamentos iguais nesta pré-visualização.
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
                      Aplicar aos demais iguais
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
                        ? "Regra memorizada"
                        : "Memorizar para este estabelecimento"}
                    </Button>
                  </div>
                </div>
              ) : null}

              <div className="mt-4 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                <Button variant="ghost" onClick={reset} className="text-muted-foreground">
                  <Trash2 className="size-4" /> Descartar arquivo
                </Button>
                <Button size="lg" onClick={submit} disabled={sending}>
                  {sending ? <Loader2 className="size-4 animate-spin" /> : <ShieldCheck className="size-4" />}
                  {sending ? "Enviando dados limpos..." : `Enviar ${rows.length} lançamento(s) sanitizado(s)`}
                </Button>
              </div>
            </CardContent>
          </Card>

          {futureRows.length > 0 ? (
            <Card>
              <CardHeader className="pb-3">
                <CardTitle className="flex items-center gap-2 text-base">
                  <CalendarClock className="size-4 text-amber-500" /> Lançamentos futuros / parcelas
                </CardTitle>
                <CardDescription>
                  Saídas agendadas e compras das próximas faturas. Elas não entram como despesa
                  efetivada; o saldo futuro comprometido já é considerado nos metadados.
                </CardDescription>
              </CardHeader>
              <CardContent>
                <div className="scroll-thin max-h-[280px] overflow-auto rounded-xl border">
                  <table className="w-full min-w-[520px] text-left text-xs">
                    <thead className="sticky top-0 bg-muted/90 backdrop-blur">
                      <tr className="text-[10px] uppercase tracking-wider text-muted-foreground">
                        <th className="px-3 py-2.5 font-medium">Data</th>
                        <th className="px-3 py-2.5 font-medium">Descrição limpa</th>
                        <th className="px-3 py-2.5 text-right font-medium">Valor</th>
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
                                parcela {row.installmentCurrent}/{row.installmentTotal}
                              </p>
                            ) : null}
                          </td>
                          <td className="whitespace-nowrap px-3 py-2.5 text-right font-semibold">
                            {formatBRL(row.amount)}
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
                Ir para o Parecer do Consultor <ArrowRight className="size-3.5" />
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
  const entries: { label: string; value: string; tone?: "danger" | "success" }[] = [];

  if (metadata.bank) {
    entries.push(
      { label: "Saldo atual", value: money(metadata.bank.closingBalance) },
      { label: "Limite de cheque especial", value: money(metadata.bank.overdraftLimit) },
      { label: "Cheque especial usado", value: money(metadata.bank.overdraftUsed), tone: "danger" },
      { label: "Entradas recorrentes", value: money(metadata.bank.recurringIncome), tone: "success" },
      { label: "Entradas extras", value: money(metadata.bank.extraIncome) },
      { label: "Transferências Pix", value: money(metadata.bank.pixTransfers) },
      { label: "Débitos automáticos", value: money(metadata.bank.autoDebits) },
      { label: "Seguros bancários", value: money(metadata.bank.insurance) },
      { label: "Assinaturas", value: money(metadata.bank.subscriptions) },
      { label: "Juros de limite", value: money(metadata.bank.overdraftInterest), tone: "danger" },
      { label: "IOF", value: money(metadata.bank.iof), tone: "danger" },
    );
  }

  if (metadata.payslip) {
    const rubricSummary = summarizePayslipItems(metadata.payslip.items ?? []);
    const hasRubrics = (metadata.payslip.items?.length ?? 0) > 0;
    entries.push(
      {
        label: "Salário bruto (Vencimentos)",
        value: money(metadata.payslip.grossTotal ?? (hasRubrics ? rubricSummary.earnings : null)),
      },
      {
        label: "Descontos Efetivos (EXPENSE)",
        value: money(hasRubrics ? rubricSummary.effectiveDeductions : metadata.payslip.deductionsTotal),
        tone: "danger",
      },
      {
        label: "Adiantamento Quinzenal (Transferência neutra)",
        value: money(hasRubrics ? rubricSummary.advanceTotal : metadata.payslip.advance),
      },
      {
        label: "Líquido Recebido no Fechamento",
        value: money(metadata.payslip.netTotal),
        tone: "success",
      },
      { label: "Salário base", value: money(metadata.payslip.baseSalary) },
      { label: "INSS", value: money(metadata.payslip.inss), tone: "danger" },
      { label: "IRRF", value: money(metadata.payslip.irrf), tone: "danger" },
      { label: "Consignados", value: money(metadata.payslip.payrollLoans), tone: "danger" },
      { label: "Renda Líquida Real", value: money(metadata.payslip.netRealIncome), tone: "success" },
    );
    if (metadata.payslip.referenceLabel || metadata.payslip.payDate) {
      entries.push(
        { label: "Competência", value: metadata.payslip.referenceLabel ?? "—" },
        {
          label: "Data de pagamento",
          value: metadata.payslip.payDate
            ? metadata.payslip.payDate.split("-").reverse().join("/")
            : "—",
        },
        {
          label: "Tipo de folha",
          value: metadata.payslip.kind === "VACATION" ? "Férias" : "Folha mensal",
        },
        {
          label: "Situação",
          value: metadata.payslip.isProvisional ? "Provisório" : "Definitivo",
        },
        { label: "FGTS do mês", value: money(metadata.payslip.fgtsMonth) },
        { label: "FGTS 13º", value: money(metadata.payslip.fgts13) },
        { label: "Base INSS", value: money(metadata.payslip.inssBase) },
        { label: "Base IR", value: money(metadata.payslip.irBase) },
      );
    }
  }

  if (metadata.creditCard) {
    entries.push(
      { label: "Fatura", value: money(metadata.creditCard.invoiceTotal) },
      { label: "Parcelas na fatura", value: money(metadata.creditCard.installmentTotal) },
      { label: "Saldo futuro comprometido", value: money(metadata.creditCard.futureCommitted), tone: "danger" },
      { label: "Estornos ignorados", value: money(metadata.creditCard.reversed) },
      { label: "Reembolsável", value: money(metadata.creditCard.reimbursableTotal), tone: "success" },
    );
  }

  if (metadata.financing) {
    entries.push(
      { label: "Sistema", value: metadata.financing.system ?? "não identificado" },
      { label: "Parcela", value: money(metadata.financing.installment) },
      { label: "CET mensal", value: percent(metadata.financing.cetMonthly ?? metadata.financing.monthlyRate) },
      { label: "CET anual", value: percent(metadata.financing.cetAnnual ?? metadata.financing.annualRate) },
      {
        label: "Parcelas pagas",
        value:
          metadata.financing.paidInstallments !== null && metadata.financing.totalInstallments !== null
            ? `${metadata.financing.paidInstallments}/${metadata.financing.totalInstallments}`
            : "não identificado",
      },
      { label: "Saldo à vista (presente)", value: money(metadata.financing.payoffBalance) },
      { label: "Saldo a prazo", value: money(metadata.financing.onTimeBalance), tone: "danger" },
      { label: "Economia na quitação", value: money(metadata.financing.savings), tone: "success" },
    );
  }

  if (metadata.other) {
    entries.push(
      { label: "Total do documento", value: money(metadata.other.total) },
      { label: "Boletos/contas", value: money(metadata.other.boletos) },
      { label: "Recibos", value: money(metadata.other.receipts) },
      ...Object.entries(metadata.other.byCategory)
        .sort((a, b) => b[1] - a[1])
        .slice(0, 4)
        .map(([slug, value]) => ({
          label: categories.find((category) => category.slug === slug)?.name ?? slug,
          value: money(value),
        })),
    );
  }

  if (!entries.length) return null;

  return (
    <Card>
      <CardHeader className="pb-3">
        <CardTitle className="flex items-center gap-2 text-base">
          <Wand2 className="size-4 text-primary" /> Metadados extraídos localmente
        </CardTitle>
        <CardDescription>
          Apenas valores numéricos agregados serão enviados; nenhum texto do documento sai do
          navegador.
        </CardDescription>
      </CardHeader>
      <CardContent className="grid gap-2 sm:grid-cols-2 lg:grid-cols-4">
        {entries.map((entry) => (
          <div key={entry.label} className="rounded-xl border bg-muted/20 p-3">
            <p className="text-[10px] uppercase tracking-wider text-muted-foreground">{entry.label}</p>
            <p
              className={cn(
                "mt-1 text-sm font-semibold",
                entry.tone === "danger" && "text-red-600 dark:text-red-400",
                entry.tone === "success" && "text-emerald-600 dark:text-emerald-400",
              )}
            >
              {entry.value}
            </p>
          </div>
        ))}
      </CardContent>
    </Card>
  );
}

function money(value: number | null | undefined) {
  if (value === null || value === undefined) return "não identificado";
  return formatBRL(value);
}

function percent(value: number | null | undefined) {
  if (value === null || value === undefined) return "não identificado";
  return formatRate(value);
}
