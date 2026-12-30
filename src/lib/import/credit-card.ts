import { categorize } from "@/lib/categorizer";
import { deriveCycleOpeningDate } from "@/lib/date";
import {
  compactMatchText,
  inferReferenceDate,
  normalizeDateSpacing,
  parseDateWithReference,
} from "@/lib/import/layout";
import {
  auditRowAnomalies,
  extractConsolidated,
  extractInstallment,
  extractLineMoney,
  normalizeImportText,
  parseRate,
} from "@/lib/import/parse";
import type { DocumentMetadata, ParserContext, ParserOutput, RawRow } from "@/lib/import/types";
import { tryParseMoney } from "@/lib/money";

const PAYMENT_HINTS = ["pagamento", "pgto", "pagto", "pagamento de fatura", "liquidacao"];
const PAYMENT_COMPACT_HINTS = ["pagamento", "pgto", "pagto", "liquidacao"];
const REVERSAL_HINTS = ["estorno", "devolucao", "cancelamento", "credito de compra"];
const REVERSAL_COMPACT_HINTS = ["estorno", "devolucao", "cancelamento", "creditodecompra"];

function deriveOpeningDate(closingDate: string): string | null {
  return deriveCycleOpeningDate(closingDate);
}

/** Extrai CET mensal/anual de linhas como "CET: 16,12% am - 515,92% aa". */
function extractCet(text: string) {
  const line = text
    .split(/\r?\n/)
    .find((candidate) => /\bcet\b/i.test(candidate));
  if (!line) return { monthly: null as number | null, annual: null as number | null };
  const cetIndex = line.search(/\bcet\b/i);
  const cetPart = cetIndex >= 0 ? line.slice(cetIndex) : line;
  const percents = cetPart.match(/-?\d+(?:[.,]\d+)?\s*%/g) ?? [];
  const values = percents
    .map((value) => parseRate(value))
    .filter((value): value is number => value !== null);
  if (values.length === 0) return { monthly: null, annual: null };
  const annualLabel = /\ba\.?\s*a\b|ao ano/i.test(cetPart);
  const monthly = annualLabel && values.length === 1 ? null : values[0];
  const annual =
    values.length >= 2
      ? values[1]
      : monthly !== null
        ? Number((Math.pow(1 + monthly, 12) - 1).toFixed(6))
        : values[0];
  return {
    monthly:
      monthly ??
      (annual !== null ? Number((Math.pow(1 + annual, 1 / 12) - 1).toFixed(6)) : null),
    annual,
  };
}

const REVERSAL_STOP_WORDS =
  /\b(estornos?|devolucoes?|devolucao|cancelamentos?|canc|credito de compra|credito|compra|cancelad[ao]s?|reembolsos?|parcelas?|s|referente|de|do|da|dos|das|a|o)\b/g;

function normalizeReversalCore(text: string): string {
  return normalizeImportText(text)
    .replace(/[^a-z0-9\s]/g, " ")
    .replace(REVERSAL_STOP_WORDS, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function reversalMatchesCharge(reversalDescription: string, chargeDescription: string): boolean {
  const reversalCore = normalizeReversalCore(reversalDescription);
  if (!reversalCore) return false;
  const chargeNormalized = normalizeImportText(chargeDescription)
    .replace(/[^a-z0-9\s]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  const chargeCore = normalizeReversalCore(chargeDescription);
  if (
    chargeCore &&
    (chargeCore === reversalCore ||
      chargeCore.includes(reversalCore) ||
      reversalCore.includes(chargeCore))
  ) {
    return true;
  }
  const reversalTokens = reversalCore.split(" ").filter((token) => token.length >= 3);
  if (!reversalTokens.length) return false;
  const chargeTokens = new Set(chargeNormalized.split(" "));
  return reversalTokens.every((token) => chargeTokens.has(token));
}

type CardChargeEntry = {
  row: RawRow;
  remaining: number;
  isReimbursable: boolean;
  installmentCurrent: number | null;
  installmentTotal: number | null;
  reversed: boolean;
};

type CardReversalEntry = {
  row: RawRow;
  description: string;
  amount: number;
  installmentCurrent: number | null;
  installmentTotal: number | null;
};

type CardChargeRubric = {
  key: "rotativeInterest" | "lateInterest" | "lateFee" | "iof";
  label: string;
  compactKey: string;
};

const CARD_CHARGE_RUBRICS: CardChargeRubric[] = [
  {
    key: "rotativeInterest",
    label: "Juros do rotativo",
    compactKey: "jurosdorotativo",
  },
  {
    key: "lateInterest",
    label: "Juros de mora",
    compactKey: "jurosdemora",
  },
  {
    key: "lateFee",
    label: "Multa por atraso",
    compactKey: "multaporatraso",
  },
  {
    key: "iof",
    label: "IOF de financiamento",
    compactKey: "iofdefinanciamento",
  },
];

function round2(value: number) {
  return Number(value.toFixed(2));
}

function rowIsCredit(row: RawRow): boolean {
  if (row.amountRaw) {
    const parsed = tryParseMoney(row.amountRaw);
    if (parsed.ok && parsed.negative) return true;
  }
  return row.direction === "credit";
}

function rowIsPayment(row: RawRow, description: string, compactDescription: string): boolean {
  if (row.kind === "PAYMENT") return true;
  if (PAYMENT_HINTS.some((hint) => description.includes(hint))) return true;
  return PAYMENT_COMPACT_HINTS.some((hint) => compactDescription.includes(hint));
}

function rowIsReversal(
  row: RawRow,
  description: string,
  compactDescription: string,
): boolean {
  if (rowIsCredit(row)) return true;
  if (REVERSAL_HINTS.some((hint) => description.includes(hint))) return true;
  if (REVERSAL_COMPACT_HINTS.some((hint) => compactDescription.includes(hint))) return true;
  return /(^|\s)canc(\s|$)/.test(description);
}

function lineDate(line: string, referenceIso: string): string | null {
  const spaced = normalizeDateSpacing(line);
  const match =
    spaced.match(/\b\d{1,2}\/\d{1,2}(?:\/\d{2,4})?\b/) ??
    spaced.match(/\b\d{4}-\d{2}-\d{2}\b/);
  if (!match) return null;
  return parseDateWithReference(match[0], referenceIso);
}

function findMoneyLine(
  lines: string[],
  compactLines: string[],
  predicate: (compact: string, line: string) => boolean,
): { value: number; line: string } | null {
  for (let index = 0; index < lines.length; index += 1) {
    const compact = compactLines[index]!;
    if (!compact) continue;
    if (!predicate(compact, lines[index]!)) continue;
    const value = extractLineMoney(lines[index]!);
    if (value !== null && Number.isFinite(value)) {
      return { value, line: lines[index]! };
    }
  }
  return null;
}

function findDateLine(
  lines: string[],
  compactLines: string[],
  predicate: (compact: string, line: string) => boolean,
  referenceIso: string,
): string | null {
  for (let index = 0; index < lines.length; index += 1) {
    const compact = compactLines[index]!;
    if (!compact) continue;
    if (!predicate(compact, lines[index]!)) continue;
    const date = lineDate(lines[index]!, referenceIso);
    if (date) return date;
  }
  return null;
}

type RealChargeRubric = { key: string; label: string; amount: number };

function extractRealCharges(lines: string[], compactLines: string[]): {
  found: boolean;
  rubrics: RealChargeRubric[];
  declaredTotal: number | null;
} {
  const headingIndex = compactLines.findIndex(
    (compact) =>
      compact.includes("encargoscobradosnestafatura") ||
      compact === "encargoscobrados" ||
      compact.includes("encargoscobrados"),
  );
  if (headingIndex < 0) return { found: false, rubrics: [], declaredTotal: null };

  const rubricsByKey = new Map<string, RealChargeRubric>();
  let declaredTotal: number | null = null;
  const maxIndex = Math.min(lines.length, headingIndex + 70);
  for (let index = headingIndex + 1; index < maxIndex; index += 1) {
    const compact = compactLines[index]!;
    if (!compact) continue;
    if (
      compact.includes("novoteto") ||
      compact.includes("creditorotativo") ||
      compact.includes("jurosm") ||
      compact.includes("simulacao") ||
      compact.includes("fiqueatento") ||
      compact.includes("ossejuros")
    ) {
      break;
    }
    if (compact.includes("totaldeencargos")) {
      const value = extractLineMoney(lines[index]!);
      if (value !== null && Number.isFinite(value)) {
        declaredTotal = round2(Math.abs(value));
      }
      continue;
    }
    const rubric = CARD_CHARGE_RUBRICS.find((candidate) =>
      compact.includes(candidate.compactKey),
    );
    if (!rubric) continue;
    const value = extractLineMoney(lines[index]!);
    if (value === null || !Number.isFinite(value)) continue;
    if (!rubricsByKey.has(rubric.key)) {
      rubricsByKey.set(rubric.key, {
        key: rubric.key,
        label: rubric.label,
        amount: round2(Math.abs(value)),
      });
    }
  }

  return {
    found: true,
    rubrics: Array.from(rubricsByKey.values()),
    declaredTotal,
  };
}

function extractCreditCardSummary(lines: string[]) {
  const compactLines = lines.map((line) => compactMatchText(line));
  const referenceBase = inferReferenceDate(lines.join("\n"));
  const closingDate =
    findDateLine(
      lines,
      compactLines,
      (compact) => compact.includes("postagem") || compact.includes("datadefechamento"),
      referenceBase,
    ) ?? null;
  const dueDate =
    findDateLine(
      lines,
      compactLines,
      (compact) => compact.includes("vencimento") && !compact.includes("datadevencimento"),
      closingDate ?? referenceBase,
    ) ??
    findDateLine(
      lines,
      compactLines,
      (compact) => compact.includes("vencimento"),
      closingDate ?? referenceBase,
    );
  const referenceForDates = closingDate ?? dueDate ?? referenceBase;
  const nextClosingDate = findDateLine(
    lines,
    compactLines,
    (compact) =>
      compact.includes("previsaoproxfechamento") ||
      compact.includes("previsaoparaoproximofechamento") ||
      compact.includes("proximofechamento"),
    referenceForDates,
  );

  const declaredInvoice = findMoneyLine(
    lines,
    compactLines,
    (compact) =>
      compact.includes("totaldestafatura") ||
      compact.includes("totaldafaturaatual") ||
      compact.includes("valortotalfatura") ||
      (compact.includes("totaldafatura") && !compact.includes("anterior")),
  );
  const declaredPurchases =
    findMoneyLine(lines, compactLines, (compact) =>
      compact.includes("lancamentosnocartao"),
    ) ??
    findMoneyLine(lines, compactLines, (compact) =>
      compact.includes("lancamentosatuais"),
    );
  const previousInvoice = findMoneyLine(lines, compactLines, (compact) =>
    compact.includes("totaldafaturaanterior"),
  );
  const paymentLineIndex = compactLines.findIndex((compact) =>
    compact.includes("pagamentoefetuado"),
  );
  const paymentLine =
    paymentLineIndex >= 0 && extractLineMoney(lines[paymentLineIndex]!) !== null
      ? {
          value: Math.abs(extractLineMoney(lines[paymentLineIndex]!) ?? 0),
          line: lines[paymentLineIndex]!,
        }
      : null;
  const lastPaymentDate = paymentLine
    ? lineDate(paymentLine.line, referenceForDates)
    : null;
  const financedLine = findMoneyLine(lines, compactLines, (compact) =>
    compact.includes("saldofinanciado"),
  );
  const nextInvoice = findMoneyLine(
    lines,
    compactLines,
    (compact) =>
      compact.includes("proximafatura") &&
      !compact.includes("previsao") &&
      !compact.includes("parceladas") &&
      !compact.includes("totalpara"),
  );
  const otherInvoices = findMoneyLine(lines, compactLines, (compact) =>
    compact.includes("demaisfaturas"),
  );
  const futureTotal =
    findMoneyLine(lines, compactLines, (compact) =>
      compact.includes("totalparaproximasfaturas"),
    ) ??
    findMoneyLine(lines, compactLines, (compact) =>
      compact.includes("totalparaproximafatura"),
    );
  const limitTotal = findMoneyLine(lines, compactLines, (compact) =>
    compact.includes("limitetotaldecredito"),
  );
  const limitUsed =
    findMoneyLine(lines, compactLines, (compact) =>
      compact.includes("limitetotalutilizado"),
    ) ??
    findMoneyLine(lines, compactLines, (compact) =>
      compact.includes("limiteutilizado"),
    );
  const limitAvailable =
    findMoneyLine(lines, compactLines, (compact) =>
      compact.includes("limitedisponivel"),
    ) ??
    findMoneyLine(lines, compactLines, (compact) =>
      compact.includes("limitelivre"),
    );

  const absolute = (entry: { value: number } | null): number | null =>
    entry === null ? null : round2(Math.abs(entry.value));

  return {
    compactLines,
    closingDate,
    dueDate,
    nextClosingDate,
    declaredInvoiceTotal: absolute(declaredInvoice),
    declaredPurchasesTotal: absolute(declaredPurchases),
    previousInvoiceTotal: absolute(previousInvoice),
    lastPaymentAmount: paymentLine ? round2(paymentLine.value) : null,
    lastPaymentDate,
    financedBalanceExplicit: absolute(financedLine),
    nextInvoiceAmount: absolute(nextInvoice),
    otherInvoicesAmount: absolute(otherInvoices),
    futureInstallmentsTotal: absolute(futureTotal),
    creditLimitTotal: absolute(limitTotal),
    creditLimitUsed: absolute(limitUsed),
    creditLimitAvailable: absolute(limitAvailable),
    referenceBase,
  };
}

export function parseCreditCard(context: ParserContext): ParserOutput {
  const warnings: string[] = [];
  const chargeEntries: CardChargeEntry[] = [];
  const reversals: CardReversalEntry[] = [];
  const paymentRows: Array<{ date: string; amount: number }> = [];
  let reversedTotal = 0;

  for (const row of context.rows) {
    const description = normalizeImportText(row.description);
    const compactDescription = compactMatchText(row.description);

    if (rowIsPayment(row, description, compactDescription)) {
      // Pagamento da fatura é transferência/amortização, não despesa nova.
      if (Number.isFinite(row.amount) && row.amount > 0) {
        paymentRows.push({ date: row.date, amount: round2(row.amount) });
      }
      continue;
    }

    // Toda compra em fatura BRL exige vírgula decimal (`,XX`). Valor inteiro
    // (ou resíduo de centavos/dígitos) nunca é aceito silenciosamente: fica
    // marcado como suspeito e entra em "A revisar" no wizard.
    const anomaly = auditRowAnomalies({
      description: row.description,
      amountFormat: row.amountFormat,
      hadDecimalSeparator: row.hadDecimalSeparator,
    });
    const parseWarnings = Array.from(
      new Set([...(row.parseWarnings ?? []), ...anomaly.warnings]),
    );
    const amountSuspect = Boolean(
      row.amountSuspect || anomaly.amountSuspect || parseWarnings.length > 0,
    );
    const reviewedFlags = amountSuspect
      ? {
          amountSuspect: true,
          needsReview: true,
          reviewKind: "AMOUNT" as const,
          parseWarnings,
        }
      : {};

    if (rowIsReversal(row, description, compactDescription)) {
      const amount = Math.max(0, round2(Math.abs(row.amount)));
      reversedTotal = round2(reversedTotal + amount);
      const installment = extractInstallment(row.description);
      reversals.push({
        row: { ...row, ...reviewedFlags },
        description: row.description,
        amount,
        installmentCurrent: installment.current,
        installmentTotal: installment.total,
      });
      if (amountSuspect) {
        warnings.push(
          `Estorno com possível valor fragmentado (${parseWarnings[0] ?? "confira o valor"}).`,
        );
      }
      continue;
    }

    const installment = extractInstallment(row.description);
    const categorization = categorize({ description: row.description, amount: row.amount });
    chargeEntries.push({
      row: {
        ...row,
        ...reviewedFlags,
        direction: "debit",
        kind: installment.total ? "INSTALLMENT" : "CHARGE",
      },
      remaining: round2(Math.abs(row.amount)),
      isReimbursable: categorization.isReimbursable,
      installmentCurrent: installment.current,
      installmentTotal: installment.total,
      reversed: false,
    });
  }

  // Abate cada estorno da compra correspondente (descrição, parcela+valor ou
  // valor único). O que sobrar vira uma linha REFUND explícita (nunca resíduo
  // fantasma): assim a soma das linhas equivale ao subtotal líquido real.
  const unmatchedRefunds: Array<{ row: RawRow; amount: number }> = [];
  for (const reversal of reversals) {
    let remaining = reversal.amount;
    if (remaining <= 0.005) continue;
    const candidates = chargeEntries.filter((entry) => entry.remaining > 0.005);
    const byDescription = candidates.filter((entry) =>
      reversalMatchesCharge(reversal.description, entry.row.description),
    );
    let match: CardChargeEntry | undefined;
    if (byDescription.length) {
      match =
        byDescription.find((entry) => Math.abs(entry.remaining - remaining) <= 0.01) ??
        byDescription[byDescription.length - 1];
    }
    if (!match && reversal.installmentTotal) {
      const byInstallment = candidates.filter((entry) => {
        const entryInstallment = extractInstallment(entry.row.description);
        return (
          entryInstallment.total === reversal.installmentTotal &&
          entryInstallment.current === reversal.installmentCurrent &&
          Math.abs(entry.remaining - remaining) <= 0.02
        );
      });
      if (byInstallment.length === 1) match = byInstallment[0];
      else if (byInstallment.length > 1) {
        match = byInstallment.find(
          (entry) => Math.abs(entry.remaining - remaining) <= 0.01,
        );
      }
    }
    if (!match) {
      const sameAmount = candidates.filter(
        (entry) => Math.abs(entry.remaining - remaining) <= 0.01,
      );
      if (sameAmount.length === 1) match = sameAmount[0];
    }
    if (match) {
      const applied = Math.min(match.remaining, remaining);
      match.remaining = round2(match.remaining - applied);
      match.reversed = true;
      remaining = round2(remaining - applied);
    }
    if (remaining > 0.005) {
      unmatchedRefunds.push({
        row: reversal.row,
        amount: round2(remaining),
      });
    }
  }

  const rows: RawRow[] = [];
  let purchasesSum = 0;
  let installmentTotal = 0;
  let futureCommitted = 0;
  let reimbursableTotal = 0;
  let installmentCount = 0;
  for (const entry of chargeEntries) {
    if (entry.remaining <= 0.005) continue;
    const amount = round2(entry.remaining);
    rows.push({ ...entry.row, amount });
    purchasesSum = round2(purchasesSum + amount);
    if (entry.isReimbursable) reimbursableTotal += amount;
    if (entry.installmentTotal) {
      installmentTotal += amount;
      installmentCount += 1;
      const remainingInstallments = Math.max(
        0,
        entry.installmentTotal - (entry.installmentCurrent ?? 1),
      );
      futureCommitted += amount * remainingInstallments;
    }
  }

  let unmatchedRefundTotal = 0;
  for (const refund of unmatchedRefunds) {
    unmatchedRefundTotal = round2(unmatchedRefundTotal + refund.amount);
    rows.push({
      ...refund.row,
      amount: refund.amount,
      direction: "credit",
      kind: "REFUND",
      type: "REFUND",
      description: refund.row.description,
      statementCharge: undefined,
    });
  }
  const purchasesTotal = round2(Math.max(0, purchasesSum - unmatchedRefundTotal));

  const lines = context.text
    .split(/\r?\n/)
    .map((line) => line.replace(/\s+/g, " ").trim())
    .filter(Boolean);
  const summary = extractCreditCardSummary(lines);
  const closingDate = summary.closingDate;
  const nextClosingDate = summary.nextClosingDate;
  const dueDate = summary.dueDate;
  const openingDate = closingDate ? deriveOpeningDate(closingDate) : null;

  // Pagamento: usa o resumo ("Pagamento efetuado em ... -R$ ...") e, quando
  // ausente, cai para a linha "Pagamento ..." da lista de lançamentos.
  let lastPaymentAmount = summary.lastPaymentAmount;
  let lastPaymentDate = summary.lastPaymentDate;
  if (lastPaymentAmount === null && paymentRows.length) {
    lastPaymentAmount = round2(
      paymentRows.reduce((acc, payment) => acc + payment.amount, 0),
    );
    lastPaymentDate =
      paymentRows
        .map((payment) => payment.date)
        .filter(Boolean)
        .sort()
        .at(-1) ?? null;
  }
  const previousInvoiceTotal = summary.previousInvoiceTotal;
  const financedBalance =
    summary.financedBalanceExplicit !== null
      ? summary.financedBalanceExplicit
      : previousInvoiceTotal !== null && lastPaymentAmount !== null
        ? round2(Math.max(0, previousInvoiceTotal - lastPaymentAmount))
        : null;

  // Encargos reais: SOMENTE a seção "Encargos cobrados nesta fatura".
  // Simulações de pagamento mínimo/parcelamento da página 1 e tabelas de
  // "novo teto"/"juros máximos" são ignoradas.
  const realCharges = extractRealCharges(lines, summary.compactLines);
  const rubricsPositive = realCharges.rubrics.filter((rubric) => rubric.amount > 0.005);
  const rubricsSum = round2(
    realCharges.rubrics.reduce((acc, rubric) => acc + rubric.amount, 0),
  );
  let chargesAmount = 0;
  if (realCharges.found) {
    if (realCharges.declaredTotal !== null) {
      chargesAmount = realCharges.declaredTotal;
      if (
        rubricsPositive.length > 0 &&
        Math.abs(round2(rubricsSum - realCharges.declaredTotal)) > 0.01
      ) {
        warnings.push(
          "Total de encargos declarado difere da soma das rubricas da seção de encargos.",
        );
      }
    } else if (rubricsPositive.length > 0) {
      chargesAmount = rubricsSum;
    }
  }
  if (chargesAmount > 0.005) {
    const chargeDate =
      closingDate ??
      dueDate ??
      context.referenceDate ??
      new Date().toISOString().slice(0, 10);
    if (rubricsPositive.length > 0) {
      for (const rubric of rubricsPositive) {
        rows.push({
          date: chargeDate,
          description: `${rubric.label} (encargo real)`,
          amount: round2(rubric.amount),
          direction: "debit",
          kind: "CHARGE",
          type: "EXPENSE",
          categorySlug: "seguros-taxas-assinaturas",
          paymentMethod: "CREDIT_CARD",
          statementCharge: true,
        });
      }
    } else {
      rows.push({
        date: chargeDate,
        description: "Encargos cobrados nesta fatura (encargo real)",
        amount: round2(chargesAmount),
        direction: "debit",
        kind: "CHARGE",
        type: "EXPENSE",
        categorySlug: "seguros-taxas-assinaturas",
        paymentMethod: "CREDIT_CARD",
        statementCharge: true,
      });
    }
  }

  const declaredInvoiceTotal = summary.declaredInvoiceTotal;
  const declaredPurchasesTotal = summary.declaredPurchasesTotal;
  let invoiceTotal = purchasesTotal + round2(chargesAmount) + round2(financedBalance ?? 0);
  if (declaredInvoiceTotal !== null) {
    invoiceTotal = declaredInvoiceTotal;
  }

  const consolidated = extractConsolidated(context.text);
  const cet = extractCet(context.text);
  const creditLimitTotal = summary.creditLimitTotal ?? consolidated.creditLimit;
  const creditLimitUsed = summary.creditLimitUsed;
  const creditLimitAvailable = summary.creditLimitAvailable;
  const futureInstallmentsTotal = summary.futureInstallmentsTotal;

  if (chargeEntries.length === 0 && reversals.length === 0 && chargesAmount <= 0.005) {
    warnings.push("Nenhum lançamento de compra encontrado na fatura.");
  }
  if (
    chargeEntries.some((entry) => entry.row.amountSuspect) ||
    reversals.some((entry) => entry.row.amountSuspect)
  ) {
    warnings.push(
      "Há lançamento(s) com possível valor fragmentado; revise os alertas em vermelho antes de importar.",
    );
  }
  if (reversedTotal > 0) {
    warnings.push("Estornos abatidos das compras correspondentes e do total da fatura.");
  }
  if (unmatchedRefunds.length > 0) {
    warnings.push(
      `${unmatchedRefunds.length} estorno(s) sem compra correspondente mantido(s) como crédito (REFUND).`,
    );
  }
  if (chargesAmount > 0.005) {
    warnings.push(
      `Encargos reais da fatura lançados separadamente (${chargesAmount.toFixed(2)}).`,
    );
  }
  if (context.futureRows?.length) {
    warnings.push(
      `${context.futureRows.length} lançamento(s) futuro(s)/agendado(s) separado(s) das compras efetivadas.`,
    );
  }

  const metadata: DocumentMetadata = {
    documentType: "CREDIT_CARD",
    creditCard: {
      invoiceTotal: round2(invoiceTotal),
      declaredInvoiceTotal,
      declaredPurchasesTotal,
      totalPurchasesAmount: purchasesTotal,
      chargesAmount: round2(chargesAmount),
      installmentTotal: round2(installmentTotal),
      futureCommitted: round2(futureCommitted),
      reversed: round2(reversedTotal),
      reimbursableTotal: round2(reimbursableTotal),
      installmentCount,
      openingDate,
      closingDate,
      nextClosingDate,
      dueDate,
      creditLimit: creditLimitTotal,
      creditLimitTotal,
      creditLimitUsed,
      creditLimitAvailable,
      cetMonthly: cet.monthly ?? consolidated.cetMonthly,
      cetAnnual: cet.annual ?? consolidated.cetAnnual,
      futureInstallmentsTotal,
      nextInvoiceAmount: summary.nextInvoiceAmount,
      otherInvoicesAmount: summary.otherInvoicesAmount,
      previousInvoiceTotal,
      lastPaymentAmount,
      lastPaymentDate,
      financedBalance,
    },
    totals: {
      total: round2(invoiceTotal),
      income: 0,
      expenses: round2(invoiceTotal),
      reimbursable: round2(reimbursableTotal),
      installments: round2(futureCommitted),
    },
  };

  return { rows, metadata, warnings };
}
