import {
  extractLabeledMoney,
  normalizeImportText,
} from "@/lib/import/parse";
import type { DocumentMetadata, ParserContext, ParserOutput, RawDirection, RawRow } from "@/lib/import/types";

const RECURRING_HINTS = [
  "salario",
  "provento",
  "adiantamento",
  "beneficio",
  "aposentadoria",
  "aluguel recebido",
  "pix salario",
];

const SUBSCRIPTION_HINTS = [
  "netflix",
  "spotify",
  "disney",
  "amazon prime",
  "youtube premium",
  "icloud",
  "google one",
  "assinatura",
  "streaming",
  "mensalidade",
  "apple.com/bill",
];

const INSURANCE_HINTS = ["seguro", "prestamista", "protecao", "consorcio"];
const AUTO_DEBIT_HINTS = ["debito automatico", "deb aut", "deb. automatico", "recorrente", "cobranca recorrente"];
const INTEREST_HINTS = ["juros", "encargo", "rotativo", "cheque especial", "mora"];
const IOF_HINTS = ["iof"];
const CREDIT_HINTS = [
  "credito",
  "pix recebido",
  "ted recebida",
  "doc recebido",
  "deposito",
  "reembolso",
  "estorno",
  "rendimento",
];

function includesAny(text: string, hints: string[]) {
  return hints.some((hint) => text.includes(hint));
}

function directionFor(row: RawRow): RawDirection {
  if (row.direction) return row.direction;
  const text = normalizeImportText(row.description);
  if (includesAny(text, CREDIT_HINTS) || includesAny(text, RECURRING_HINTS)) return "credit";
  return "debit";
}

export function parseBankStatement(context: ParserContext): ParserOutput {
  const rows = context.rows.map((row) => ({ ...row, direction: directionFor(row) }));
  const text = context.text;
  const warnings: string[] = [];

  let recurringIncome = 0;
  let extraIncome = 0;
  let pixTransfers = 0;
  let autoDebits = 0;
  let insurance = 0;
  let subscriptions = 0;
  let overdraftInterest = 0;
  let iof = 0;

  for (const row of rows) {
    const description = normalizeImportText(row.description);
    const isCredit = row.direction === "credit";

    if (isCredit) {
      if (includesAny(description, RECURRING_HINTS)) recurringIncome += row.amount;
      else extraIncome += row.amount;
    }

    if (description.includes("pix")) pixTransfers += row.amount;

    const isAuto = includesAny(description, AUTO_DEBIT_HINTS);
    if (isAuto) autoDebits += row.amount;
    if (includesAny(description, INSURANCE_HINTS)) {
      insurance += row.amount;
      autoDebits += row.amount;
    }
    if (includesAny(description, SUBSCRIPTION_HINTS)) {
      subscriptions += row.amount;
      autoDebits += row.amount;
    }

    const isIof = includesAny(description, IOF_HINTS);
    if (isIof) iof += row.amount;
    else if (includesAny(description, INTEREST_HINTS)) overdraftInterest += row.amount;
  }

  const closingBalance = extractLabeledMoney(text, [
    /saldo atual/,
    /saldo disponivel/,
    /saldo em conta/,
    /saldo final/,
  ]);
  const overdraftLimit = extractLabeledMoney(text, [
    /limite de cheque especial/,
    /limite cheque especial/,
    /limite contratado/,
    /limite disponivel/,
    /limite total/,
  ]);
  const overdraftUsedLabel = extractLabeledMoney(text, [
    /cheque especial utilizado/,
    /saldo devedor/,
    /valor utilizado/,
  ]);

  const overdraftUsed =
    overdraftUsedLabel ??
    (closingBalance !== null && closingBalance < 0 ? Math.abs(closingBalance) : null);

  if (closingBalance === null) warnings.push("Saldo atual não encontrado no extrato.");
  if (overdraftLimit === null) warnings.push("Limite de cheque especial não encontrado.");

  const income = rows.filter((row) => row.direction === "credit").reduce((acc, row) => acc + row.amount, 0);
  const expenses = rows.filter((row) => row.direction !== "credit").reduce((acc, row) => acc + row.amount, 0);

  const metadata: DocumentMetadata = {
    documentType: "BANK_STATEMENT",
    bank: {
      closingBalance,
      overdraftLimit,
      overdraftUsed,
      recurringIncome: Number(recurringIncome.toFixed(2)),
      extraIncome: Number(extraIncome.toFixed(2)),
      pixTransfers: Number(pixTransfers.toFixed(2)),
      autoDebits: Number(autoDebits.toFixed(2)),
      insurance: Number(insurance.toFixed(2)),
      subscriptions: Number(subscriptions.toFixed(2)),
      overdraftInterest: Number(overdraftInterest.toFixed(2)),
      iof: Number(iof.toFixed(2)),
    },
    totals: {
      total: Number((income + expenses).toFixed(2)),
      income: Number(income.toFixed(2)),
      expenses: Number(expenses.toFixed(2)),
      reimbursable: 0,
      installments: 0,
    },
  };

  return { rows, metadata, warnings };
}
