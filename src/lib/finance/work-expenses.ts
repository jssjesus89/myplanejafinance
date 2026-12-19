/**
 * Cálculos puros do drill-down de categorias e da aba "Despesas de trabalho".
 * Os totais do drill-down batem centavo a centavo com o gráfico de categorias
 * porque ambos partem das mesmas transações já filtradas pelo período.
 */
import {
  PAYMENT_METHOD_LABELS,
  inferPaymentMethod,
  normalizePaymentMethod,
} from "@/lib/finance/payment-method";
import { effectiveTransactionScope } from "@/lib/finance/scope";
import type { PaymentMethod, Transaction } from "@/lib/types";
import type { Locale } from "@/lib/i18n/config";
import { categoryDisplayName, paymentMethodDisplayName } from "@/lib/i18n";

const round2 = (value: number) => Number(value.toFixed(2));
const round4 = (value: number) => Number(value.toFixed(4));

export type CategoryDrilldown = {
  /** Nome da categoria filtrada ou null para "Todas as categorias". */
  categoryName: string | null;
  rows: Transaction[];
  personalTotal: number;
  professionalTotal: number;
  total: number;
};

function categoryNameOf(transaction: Transaction, locale?: Locale) {
  if (transaction.category) {
    return locale === "en-US"
      ? categoryDisplayName(transaction.category, locale)
      : transaction.category.name;
  }
  return locale === "en-US" ? "No category" : "Sem categoria";
}

/**
 * Drill-down das despesas por categoria (já filtradas pelo período ativo).
 * `personalTotal` = Pessoal (isReimbursable falso) e `professionalTotal` =
 * Profissional (isReimbursable verdadeiro).
 */
export function buildCategoryDrilldown(
  periodTransactions: Transaction[],
  categoryName?: string | null,
): CategoryDrilldown {
  const rows = periodTransactions
    .filter((transaction) => {
      if (transaction.type !== "EXPENSE") return false;
      if (categoryName && categoryName !== "__ALL__") {
        return categoryNameOf(transaction) === categoryName;
      }
      return true;
    })
    .sort((a, b) => b.occurredAt.localeCompare(a.occurredAt));

  let personal = 0;
  let professional = 0;
  for (const row of rows) {
    if (row.isReimbursable) professional += row.amount;
    else personal += row.amount;
  }

  return {
    categoryName: categoryName && categoryName !== "__ALL__" ? categoryName : null,
    rows,
    personalTotal: round2(personal),
    professionalTotal: round2(professional),
    total: round2(personal + professional),
  };
}

export type WorkExpenseBreakdown = {
  name: string;
  value: number;
  color?: string;
  share: number;
};

export type WorkPaymentMethodBreakdown = {
  method: PaymentMethod;
  label: string;
  value: number;
  share: number;
};

export type WorkExpensesSummary = {
  transactions: Transaction[];
  total: number;
  pending: number;
  pendingCount: number;
  received: number;
  receivedCount: number;
  rejected: number;
  totalExpensesInPeriod: number;
  shareOfExpenses: number;
  byCategory: WorkExpenseBreakdown[];
  byPaymentMethod: WorkPaymentMethodBreakdown[];
};

export function paymentMethodForTransaction(transaction: Transaction): PaymentMethod {
  return (
    normalizePaymentMethod(transaction.paymentMethod) ??
    inferPaymentMethod({ description: transaction.description })
  );
}

/**
 * Consolida as despesas de trabalho (isReimbursable) de um período:
 * total, pendentes, já reembolsadas, % sobre os gastos totais e quebras por
 * categoria e forma de pagamento.
 */
export function buildWorkExpensesSummary(
  periodTransactions: Transaction[],
  now = new Date(),
  locale?: Locale,
): WorkExpensesSummary {
  const expenses = periodTransactions.filter(
    (transaction) =>
      transaction.type === "EXPENSE" && new Date(transaction.occurredAt).getTime() <= now.getTime(),
  );
  const work = expenses
    .filter((transaction) => transaction.isReimbursable)
    .sort((a, b) => b.occurredAt.localeCompare(a.occurredAt));

  let total = 0;
  let pending = 0;
  let pendingCount = 0;
  let received = 0;
  let receivedCount = 0;
  let rejected = 0;
  const categoryMap = new Map<string, WorkExpenseBreakdown>();
  const methodMap = new Map<PaymentMethod, number>();

  for (const transaction of work) {
    total += transaction.amount;
    if (transaction.reimbursementStatus === "PENDING") {
      pending += transaction.amount;
      pendingCount += 1;
    } else if (transaction.reimbursementStatus === "RECEIVED") {
      received += transaction.amount;
      receivedCount += 1;
    } else if (transaction.reimbursementStatus === "REJECTED") {
      rejected += transaction.amount;
    }

    const categoryName = categoryNameOf(transaction, locale);
    const currentCategory = categoryMap.get(categoryName) ?? {
      name: categoryName,
      value: 0,
      color: transaction.category?.color ?? "#94a3b8",
      share: 0,
    };
    currentCategory.value += transaction.amount;
    categoryMap.set(categoryName, currentCategory);

    const method = paymentMethodForTransaction(transaction);
    methodMap.set(method, (methodMap.get(method) ?? 0) + transaction.amount);
  }

  const totalExpensesInPeriod = expenses.reduce((acc, transaction) => acc + transaction.amount, 0);
  const totalRounded = round2(total);

  const byCategory = Array.from(categoryMap.values())
    .map((item) => ({
      ...item,
      value: round2(item.value),
      share: total > 0 ? round4(item.value / total) : 0,
    }))
    .sort((a, b) => b.value - a.value);

  const byPaymentMethod = Array.from(methodMap.entries())
    .map(([method, value]) => ({
      method,
      label:
        locale === "en-US"
          ? paymentMethodDisplayName(method, locale)
          : PAYMENT_METHOD_LABELS[method],
      value: round2(value),
      share: total > 0 ? round4(value / total) : 0,
    }))
    .sort((a, b) => b.value - a.value);

  return {
    transactions: work,
    total: totalRounded,
    pending: round2(pending),
    pendingCount,
    received: round2(received),
    receivedCount,
    rejected: round2(rejected),
    totalExpensesInPeriod: round2(totalExpensesInPeriod),
    shareOfExpenses:
      totalExpensesInPeriod > 0 ? round4(total / totalExpensesInPeriod) : 0,
    byCategory,
    byPaymentMethod,
  };
}

/**
 * Créditos candidatos a reembolso recebido: receitas do extrato que não são
 * folha de pagamento (nem rubricas do holerite).
 */
export function reimbursementCreditCandidates(transactions: Transaction[]): Transaction[] {
  const isProfessional = (transaction: Transaction) =>
    effectiveTransactionScope(transaction) === "PROFESSIONAL";
  return transactions
    .filter(
      (transaction) =>
        transaction.type === "INCOME" &&
        !transaction.payslipId &&
        normalizePaymentMethod(transaction.paymentMethod) !== "PAYROLL",
    )
    .sort((a, b) => {
      const scopeOrder = Number(isProfessional(b)) - Number(isProfessional(a));
      if (scopeOrder !== 0) return scopeOrder;
      return b.occurredAt.localeCompare(a.occurredAt);
    });
}

/**
 * Monta o relatório anonimizado (linhas CSV) de prestação de contas.
 * Nenhum dado pessoal do usuário é incluído.
 */
export function buildReimbursementCsv(
  transactions: Transaction[],
  options?: { periodLabel?: string; generatedAt?: Date; locale?: Locale },
): string {
  const en = options?.locale === "en-US";
  // Mitigação de CSV Formula Injection (CWE-1236): prefixa apóstrofo quando a
  // célula (ou o conteúdo após whitespace/CR/LF inicial) começa com caractere
  // interpretado como fórmula por planilhas.
  const sanitizeCsvText = (value: unknown) => {
    const raw = String(value ?? "");
    const stripped = raw.replace(/^[\s\u00a0]+/, "");
    if (/^[=+\-@\t\r]/.test(raw) || /^[=+\-@]/.test(stripped)) {
      return `'${raw}`;
    }
    return raw;
  };
  const escape = (value: unknown) =>
    `"${sanitizeCsvText(value).replace(/"/g, '""')}"`;
  const money = (value: number) =>
    en ? value.toFixed(2) : value.toFixed(2).replace(".", ",");
  const lines: string[] = [];
  lines.push(
    en
      ? "Reimbursement Report - Work Expenses (anonymized)"
      : "Relatorio de Reembolso - Despesas de Trabalho (anonimizado)",
  );
  if (options?.periodLabel) {
    lines.push(`${en ? "Period" : "Periodo"};${escape(options.periodLabel)}`);
  }
  lines.push(
    `${en ? "Generated at" : "Gerado em"};${(options?.generatedAt ?? new Date()).toISOString()}`,
  );
  lines.push("");
  lines.push(
    en
      ? "Date;Merchant;Category;Payment Method;Scope;Reimbursement Status;Amount"
      : "Data;Estabelecimento;Categoria;Forma de Pagamento;Escopo;Status do Reembolso;Valor",
  );

  let total = 0;
  let pending = 0;
  let received = 0;
  for (const transaction of transactions) {
    const method = paymentMethodForTransaction(transaction);
    const statusLabel = en
      ? transaction.reimbursementStatus === "RECEIVED"
        ? "Received"
        : transaction.reimbursementStatus === "REJECTED"
          ? "Rejected"
          : "Pending"
      : transaction.reimbursementStatus === "RECEIVED"
        ? "Recebido"
        : transaction.reimbursementStatus === "REJECTED"
          ? "Rejeitado"
          : "Pendente";
    lines.push(
      [
        transaction.occurredAt.slice(0, 10),
        escape(transaction.description),
        escape(categoryNameOf(transaction, options?.locale)),
        escape(en ? paymentMethodDisplayName(method, "en-US") : PAYMENT_METHOD_LABELS[method]),
        en ? "Professional" : "Profissional",
        statusLabel,
        money(transaction.amount),
      ].join(";"),
    );
    total += transaction.amount;
    if (transaction.reimbursementStatus === "RECEIVED") received += transaction.amount;
    else if (transaction.reimbursementStatus === "PENDING") pending += transaction.amount;
  }

  lines.push("");
  lines.push(`${en ? "Total" : "Total"};${money(total)}`);
  lines.push(`${en ? "Pending" : "Pendente"};${money(pending)}`);
  lines.push(`${en ? "Received" : "Recebido"};${money(received)}`);
  lines.push("");
  lines.push(
    en
      ? "Anonymized document: no name, email, CPF, account or personal identifiers."
      : "Documento anonimizado: sem nome, e-mail, CPF, conta ou identificadores pessoais.",
  );
  return lines.join("\r\n");
}
