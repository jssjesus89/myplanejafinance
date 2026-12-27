import { getLaborLawForRubric, payslipDeductionCategorySlug } from "@/lib/finance/labor-law";
import {
  isAdvanceRubric,
  payslipClosureCheck,
  summarizePayslipItems,
} from "@/lib/finance/payslip";
import { repairMojibake } from "@/lib/import/layout";
import { sanitizePayslipDescription } from "@/lib/sanitizer";
import {
  extractFirstDate,
  extractLabeledMoney,
  normalizeImportText,
  parseAmount,
  splitMoneyTokens,
} from "@/lib/import/parse";
import type {
  DocumentMetadata,
  ParserContext,
  ParserOutput,
  PayslipItemKind,
  PayslipLoanItem,
  PayslipRubricItem,
  RawRow,
} from "@/lib/import/types";

const round2 = (value: number) => Number(value.toFixed(2));

/**
 * Hash estável (64 bits, FNV-1a duplo) do número do contrato. Executado no
 * navegador; o número completo nunca é enviado nem persistido.
 */
export function payslipContractRef(contract: string): string {
  const digits = String(contract ?? "").replace(/\D/g, "");
  let h1 = 0x811c9dc5;
  let h2 = 0x9e3779b9;
  for (let index = 0; index < digits.length; index++) {
    const code = digits.charCodeAt(index);
    h1 = Math.imul(h1 ^ code, 0x01000193) >>> 0;
    h2 = Math.imul(h2 ^ code, 0x85ebca6b) >>> 0;
  }
  return `c${h1.toString(16).padStart(8, "0")}${h2.toString(16).padStart(8, "0")}`;
}

const MONTH_NUMBERS: Record<string, number> = {
  janeiro: 1,
  fevereiro: 2,
  marco: 3,
  abril: 4,
  maio: 5,
  junho: 6,
  julho: 7,
  agosto: 8,
  setembro: 9,
  outubro: 10,
  novembro: 11,
  dezembro: 12,
};

const EARNING_CODES = new Set(["0010", "1806", "0040", "2760", "0590", "2730", "4780"]);
const DEDUCTION_CODES = new Set([
  "0240",
  "3323",
  "3540",
  "5500",
  "5560",
  "5580",
  "7520",
  "5610",
  "5616",
]);
const TRANSFER_CODES = new Set(["2821"]);

type ParsedRubric = {
  code: string;
  description: string;
  amount: number;
  quantity: number | null;
};

/** Lê linhas de rubrica no formato "0010 Salário Base 200 5.929,94". */
function parseRubricLine(line: string): ParsedRubric | null {
  const trimmed = line.replace(/\s+/g, " ").trim();
  const match = trimmed.match(/^(\d{4})\s+(.+?)\s+(\d{1,3}(?:\.\d{3})*,\d{2})$/);
  if (!match) return null;
  const code = match[1];
  const amount = parseAmount(match[3]);
  if (!Number.isFinite(amount) || amount <= 0) return null;

  let description = match[2].trim();
  let quantity: number | null = null;
  const quantityMatch = description.match(/^(.*\S)\s+(\d{1,4}(?:[.,]\d{1,2})?)$/);
  if (quantityMatch) {
    const candidate = quantityMatch[1].trim();
    const token = quantityMatch[2];
    // Exige descrição textual antes da quantidade (evita confundir códigos/anos).
    if (
      candidate.length >= 2 &&
      /[A-Za-zÀ-ÿ]{2,}/.test(candidate) &&
      !/\d$/.test(candidate)
    ) {
      description = candidate;
      const parsedQuantity = Number(token.replace(",", "."));
      quantity = Number.isFinite(parsedQuantity) ? parsedQuantity : null;
    }
  }
  if (!description) return null;
  return { code, description, amount, quantity };
}

function monthLabel(month: number, year: number) {
  return `${String(month).padStart(2, "0")}/${year}`;
}

function lastDayIso(year: number, month: number) {
  const day = new Date(year, month, 0).getDate();
  return `${year}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
}

type ReferenceInfo = {
  referenceMonth: string;
  referenceLabel: string;
  lastDay: string;
};

function parseReference(text: string): ReferenceInfo | null {
  const named = text.match(/\b(\d{1,2})\/([A-Za-zÀ-ÿ]+)\/(\d{4})\b/);
  if (named) {
    const month = MONTH_NUMBERS[normalizeImportText(named[2])];
    if (month) {
      const year = Number(named[3]);
      return {
        referenceMonth: `${year}-${String(month).padStart(2, "0")}`,
        referenceLabel: monthLabel(month, year),
        lastDay: lastDayIso(year, month),
      };
    }
  }
  const numeric = text.match(/\b(\d{1,2})\/(\d{4})\b/);
  if (numeric) {
    const month = Number(numeric[1]);
    const year = Number(numeric[2]);
    if (month >= 1 && month <= 12) {
      return {
        referenceMonth: `${year}-${String(month).padStart(2, "0")}`,
        referenceLabel: monthLabel(month, year),
        lastDay: lastDayIso(year, month),
      };
    }
  }
  const iso = text.match(/\b(\d{4})-(\d{2})(?:-\d{2})?\b/);
  if (iso) {
    const month = Number(iso[2]);
    const year = Number(iso[1]);
    if (month >= 1 && month <= 12) {
      return {
        referenceMonth: `${year}-${String(month).padStart(2, "0")}`,
        referenceLabel: monthLabel(month, year),
        lastDay: lastDayIso(year, month),
      };
    }
  }
  return null;
}

function parseBrDate(text: string): string | null {
  const match = text.match(/\b(\d{2})\/(\d{2})\/(\d{4})\b/);
  if (!match) return null;
  const day = Number(match[1]);
  const month = Number(match[2]);
  const year = Number(match[3]);
  if (month < 1 || month > 12 || day < 1 || day > 31) return null;
  return `${year}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
}

function explicitKind(item: ParsedRubric): PayslipItemKind | null {
  // Adiantamento quinzenal/salarial/13º é SEMPRE transferência neutra, nunca
  // desconto efetivo — mesmo que apareça com código correlato ou descrição
  // variável na coluna de descontos.
  if (TRANSFER_CODES.has(item.code) || isAdvanceRubric(item)) return "TRANSFER";
  if (EARNING_CODES.has(item.code)) return "EARNING";
  if (DEDUCTION_CODES.has(item.code)) return "DEDUCTION";
  const law = getLaborLawForRubric(item);
  if (law) {
    switch (law.key) {
      case "ADVANCE":
        return "TRANSFER";
      case "BASE_SALARY":
      case "INSALUBRITY":
      case "VACATION":
      case "PLR":
        return "EARNING";
      case "INSS":
      case "IRRF":
      case "CONSIGNADO":
      case "HEALTH":
      case "FOOD":
        return "DEDUCTION";
      default:
        break;
    }
  }
  const text = normalizeImportText(item.description);
  if (
    /(desconto|inss|irrf|ir retido|co-?part|assist|vale|consignado|previdencia|imposto)/.test(text)
  ) {
    return "DEDUCTION";
  }
  if (/(salario|vencimento|provento|ferias|abono|adicion|gratific|hora extra|comissao|lucros|plr)/.test(text)) {
    return "EARNING";
  }
  return null;
}

function parseLoans(lines: string[]): PayslipLoanItem[] {
  const headerIndex = lines.findIndex((line) => {
    const normalized = normalizeImportText(line);
    return (
      normalized.includes("banco") &&
      normalized.includes("contrato") &&
      (normalized.includes("valor devedor") || normalized.includes("valor descontado"))
    );
  });
  if (headerIndex < 0) return [];
  const loans: PayslipLoanItem[] = [];
  for (let index = headerIndex + 1; index < lines.length; index++) {
    const line = lines[index];
    const match = line.match(
      /^(\d{2,4})\s+(\d{4,20})\s+(\d{1,3}(?:\.\d{3})*,\d{2})\s+(\d{1,3}(?:\.\d{3})*,\d{2})\s+(\d{1,3}(?:\.\d{3})*,\d{2})$/,
    );
    if (!match) break;
    loans.push({
      bank: match[1],
      contractRef: payslipContractRef(match[2]),
      totalAmount: parseAmount(match[3]),
      discountedAmount: parseAmount(match[4]),
      outstandingReported: parseAmount(match[5]),
    });
  }
  return loans;
}

/** Contagem local de dados pessoais descartados do holerite (para o wizard). */
export function countPayslipPII(text: string): number {
  const source = repairMojibake(text ?? "");
  let count = 0;
  if (/\b\d{2}\.?\d{3}\.?\d{3}\/?\d{4}-?\d{2}\b/.test(source)) count += 1; // CNPJ
  if (/\bmatr[ií]cula\b/i.test(source)) count += 1;
  if (/\bconta\b/i.test(source)) count += 1;
  if (/\b(?:bco|banco)\b/i.test(source)) count += 1;
  if (/REFER[ÊE]NCIA/i.test(source) && /NOME/i.test(source)) count += 1;
  const contractRows =
    source.match(/^\s*\d{2,4}\s+\d{4,20}\s+\d{1,3}(?:\.\d{3})*,\d{2}\s+\d{1,3}(?:\.\d{3})*,\d{2}/gm) ??
    [];
  count += contractRows.length;
  return count;
}

export function parsePayslip(context: ParserContext): ParserOutput {
  const text = repairMojibake(context.text ?? "");
  const lines = text
    .split(/\r?\n/)
    .map((line) => line.replace(/\s+/g, " ").trim())
    .filter(Boolean);

  const isProvisional = /provis[oó]rio/i.test(text);
  const baseMarkerIndex = lines.findIndex((line) =>
    /base\s*\/\s*outros/i.test(normalizeImportText(line)),
  );
  const totalsHeaderIndex = lines.findIndex((line) =>
    /^vencimentos\s+descontos\s+l[ií]quido\b/i.test(normalizeImportText(line)),
  );

  const rubricLines = lines
    .slice(0, baseMarkerIndex >= 0 ? baseMarkerIndex : totalsHeaderIndex >= 0 ? totalsHeaderIndex : lines.length)
    .map(parseRubricLine)
    .filter((item): item is ParsedRubric => item !== null);

  // Layout tabular real (VENCIMENTOS / DESCONTOS / BASE / OUTROS).
  if (rubricLines.length > 0 && (baseMarkerIndex >= 0 || totalsHeaderIndex >= 0)) {
    return parseStructuredPayslip({
      text,
      lines,
      rubricLines,
      isProvisional,
      baseMarkerIndex,
      totalsHeaderIndex,
    });
  }

  return parseLegacyPayslip(text, isProvisional);
}

function parseStructuredPayslip(input: {
  text: string;
  lines: string[];
  rubricLines: ParsedRubric[];
  isProvisional: boolean;
  baseMarkerIndex: number;
  totalsHeaderIndex: number;
}): ParserOutput {
  const { text, lines, rubricLines, isProvisional, baseMarkerIndex, totalsHeaderIndex } = input;
  const warnings: string[] = [];

  // --- Cabeçalho: REFERÊNCIA (competência) x DATA DE PAGAMENTO (caixa) ---
  let reference: ReferenceInfo | null = null;
  const referenceIndex = lines.findIndex((line) =>
    /^refer[eê]ncia\b/i.test(normalizeImportText(line)) ||
    normalizeImportText(line).startsWith("referencia"),
  );
  if (referenceIndex >= 0) {
    for (let offset = 0; offset <= 2 && referenceIndex + offset < lines.length; offset++) {
      reference = parseReference(lines[referenceIndex + offset]);
      if (reference) break;
    }
  }
  if (!reference) {
    reference = parseReference(text);
  }

  let payDate: string | null = null;
  let salaryHeader: number | null = null;
  const payIndex = lines.findIndex((line) =>
    normalizeImportText(line).includes("data de pagamento"),
  );
  if (payIndex >= 0) {
    for (let offset = 0; offset <= 2 && payIndex + offset < lines.length; offset++) {
      const line = lines[payIndex + offset];
      if (!payDate) payDate = parseBrDate(line);
      const salaryMatch = line.match(/(\d{1,3}(?:\.\d{3})*,\d{2})\s*\/\s*m[eê]s/i);
      if (salaryMatch && salaryHeader === null) salaryHeader = parseAmount(salaryMatch[1]);
    }
  }

  const payDateIso = payDate ?? reference?.lastDay ?? extractFirstDate(text);
  const referenceMonth = reference?.referenceMonth ?? payDateIso.slice(0, 7);
  const referenceLabel =
    reference?.referenceLabel ?? `${referenceMonth.slice(5, 7)}/${referenceMonth.slice(0, 4)}`;

  // --- Classificação das rubricas (antes de BASE / OUTROS) ---
  const classified = rubricLines.map((item) => ({
    ...item,
    kind: explicitKind(item),
  }));

  // --- Totais impressos (VENCIMENTOS DESCONTOS LÍQUIDO) ---
  let totals: { gross: number; deductions: number; net: number } | null = null;
  if (totalsHeaderIndex >= 0) {
    for (
      let offset = 1;
      offset <= 3 && totalsHeaderIndex + offset < lines.length;
      offset++
    ) {
      const tokens = splitMoneyTokens(lines[totalsHeaderIndex + offset]);
      if (tokens.length === 3) {
        totals = {
          gross: parseAmount(tokens[0]),
          deductions: parseAmount(tokens[1]),
          net: parseAmount(tokens[2]),
        };
        break;
      }
    }
  }

  // Resolve rubricas ambíguas usando os totais impressos.
  let knownEarnings = classified
    .filter((item) => item.kind === "EARNING")
    .reduce((acc, item) => acc + item.amount, 0);
  const targetGross = totals?.gross ?? knownEarnings;
  for (const item of classified) {
    if (item.kind) continue;
    const asEarningError = Math.abs(knownEarnings + item.amount - targetGross);
    const asDeductionError = Math.abs(knownEarnings - targetGross);
    if (asEarningError < asDeductionError) {
      item.kind = "EARNING";
      knownEarnings += item.amount;
    } else {
      item.kind = "DEDUCTION";
    }
  }
  for (const item of classified) {
    if (item.kind) continue;
    item.kind = "DEDUCTION";
  }

  const items: PayslipRubricItem[] = classified.map((item) => {
    const sanitized = sanitizePayslipDescription(item.description);
    return {
      code: item.code,
      description: sanitized.text || `Rubrica ${item.code}`,
      amount: round2(item.amount),
      quantity: item.quantity,
      kind: item.kind as PayslipItemKind,
    };
  });

  const earnings = items.filter((item) => item.kind === "EARNING");
  const deductions = items.filter((item) => item.kind === "DEDUCTION");
  const transfers = items.filter((item) => item.kind === "TRANSFER");

  const grossTotal = round2(
    totals?.gross ?? earnings.reduce((acc, item) => acc + item.amount, 0),
  );
  const deductionsTotal = round2(
    totals?.deductions ??
      deductions.reduce((acc, item) => acc + item.amount, 0) +
        transfers.reduce((acc, item) => acc + item.amount, 0),
  );
  const netTotal = round2(totals?.net ?? grossTotal - deductionsTotal);

  if (!totals) {
    warnings.push("Totais do holerite não encontrados; valores calculados pela soma das rubricas.");
  }
  if (earnings.length === 0) {
    warnings.push("Nenhuma rubrica de vencimento encontrada no holerite.");
  }

  // Fechamento contábil: Vencimentos (INCOME) - Descontos Efetivos (EXPENSE)
  // - Adiantamento Quinzenal (TRANSFER) === Líquido Recebido no Fechamento.
  const rubricSummary = summarizePayslipItems(items);
  const closure = payslipClosureCheck({
    grossTotal,
    effectiveDeductions: rubricSummary.effectiveDeductions,
    advanceTotal: rubricSummary.advanceTotal,
    netTotal,
  });
  if (!closure.balanced) {
    warnings.push(
      `Fechamento contábil divergente: vencimentos (${grossTotal.toFixed(2)}) - descontos efetivos (${rubricSummary.effectiveDeductions.toFixed(2)}) - adiantamento (${rubricSummary.advanceTotal.toFixed(2)}) difere do líquido (${netTotal.toFixed(2)}) em R$ ${closure.difference.toFixed(2)}.`,
    );
  }

  // --- Bloco BASE / OUTROS (nunca somado como desconto) ---
  const infoByCode = new Map<string, number>();
  if (baseMarkerIndex >= 0) {
    for (let index = baseMarkerIndex + 1; index < lines.length; index++) {
      const line = lines[index];
      const normalized = normalizeImportText(line);
      if (
        totalsHeaderIndex >= 0 &&
        index >= totalsHeaderIndex
      ) {
        break;
      }
      if (/^(totais|vencimentos|banco)\b/.test(normalized)) break;
      const rubric = parseRubricLine(line);
      if (rubric) infoByCode.set(rubric.code, round2(rubric.amount));
    }
  }
  const info = (code: string) => infoByCode.get(code) ?? null;

  // --- Tabela de consignados do rodapé (lida após "TOTAIS") ---
  const loans = parseLoans(lines);

  // --- Resumo / campos legados ---
  const baseSalaryItem =
    earnings.find((item) => item.code === "0010") ??
    earnings.find((item) => /salario base/i.test(normalizeImportText(item.description)));
  const baseSalary = baseSalaryItem?.amount ?? salaryHeader ?? null;

  const advanceSum = round2(transfers.reduce((acc, item) => acc + item.amount, 0));
  const advance = transfers.length > 0 ? advanceSum : null;

  const sumByLaw = (items: PayslipRubricItem[], lawKey: string) =>
    round2(
      items
        .filter((item) => getLaborLawForRubric(item)?.key === lawKey)
        .reduce((acc, item) => acc + item.amount, 0),
    );

  const inss = sumByLaw(deductions, "INSS");
  const irrf = sumByLaw(deductions, "IRRF");
  const consignadoTotal = sumByLaw(deductions, "CONSIGNADO");
  const payrollLoans = consignadoTotal;

  const inssTotal = inss > 0 ? inss : null;
  const irrfTotal = irrf > 0 ? irrf : null;
  const netRealIncome = round2(netTotal + (advance ?? 0));

  const fgtsMonth = info("1330");
  const fgts13 = info("1331");
  const fgtsBase = info("1300");
  const fgts13Base = info("1301");
  const inssBase = info("5561") ?? info("5581") ?? info("8000") ?? info("8010");
  const irBase = info("5501") ?? info("7521");

  const isVacation =
    items.some((item) => ["2760", "0590", "2730", "4780"].includes(item.code)) ||
    /ferias/i.test(
      earnings
        .map((item) => normalizeImportText(item.description))
        .join(" "),
    );
  const kind: "MONTHLY" | "VACATION" = isVacation ? "VACATION" : "MONTHLY";

  if (isProvisional) {
    warnings.push(
      "Demonstrativo provisório: será substituído automaticamente pelo definitivo da mesma competência e tipo.",
    );
  }
  if (fgts13Base !== null) {
    warnings.push(
      `Base FGTS 13º salário identificada (${fgts13Base.toFixed(2)}): usada para reconciliar a 1ª parcela do 13º no extrato.`,
    );
  }

  // --- Linhas para o fluxo de caixa (todas na DATA DE PAGAMENTO) ---
  const rows: RawRow[] = items.map((item) => {
    const description = `${item.code} ${item.description}`.slice(0, 100);
    if (item.kind === "EARNING") {
      return {
        date: payDateIso,
        description,
        amount: item.amount,
        direction: "credit" as const,
        type: "INCOME" as const,
        categorySlug: "salario",
        paymentMethod: "PAYROLL" as const,
      };
    }
    if (item.kind === "TRANSFER") {
      return {
        date: payDateIso,
        description,
        amount: item.amount,
        direction: "debit" as const,
        kind: "TRANSFER" as const,
        type: "TRANSFER" as const,
        paymentMethod: "PAYROLL" as const,
      };
    }
    return {
      date: payDateIso,
      description,
      amount: item.amount,
      direction: "debit" as const,
      type: "EXPENSE" as const,
      categorySlug: payslipDeductionCategorySlug(item),
      paymentMethod: "PAYROLL" as const,
    };
  });

  const expensesTotal = round2(deductions.reduce((acc, item) => acc + item.amount, 0));

  const metadata: DocumentMetadata = {
    documentType: "PAYSLIP",
    payslip: {
      baseSalary,
      advance,
      inss: inssTotal,
      irrf: irrfTotal,
      payrollLoans,
      netRealIncome,
      referenceMonth,
      referenceLabel,
      payDate: payDateIso,
      kind,
      isProvisional,
      grossTotal,
      deductionsTotal,
      netTotal,
      fgtsMonth,
      fgts13,
      fgtsBase,
      fgts13Base,
      inssBase,
      irBase,
      inssTotal,
      irrfTotal,
      consignadoTotal,
      items,
      loans,
    },
    totals: {
      total: round2(grossTotal + expensesTotal),
      income: grossTotal,
      expenses: expensesTotal,
      reimbursable: 0,
      installments: 0,
    },
  };

  return { rows, metadata, warnings };
}

/**
 * Fallback para holerites em texto livre (layouts antigos e testes legados):
 * extrai os totais por rótulo e lança a renda líquida real como entrada.
 */
function parseLegacyPayslip(text: string, isProvisional: boolean): ParserOutput {
  const warnings: string[] = [];

  const baseSalary = extractLabeledMoney(text, [
    /salario base/,
    /salario contratual/,
    /vencimento/,
    /salario bruto/,
  ]);
  const advance = extractLabeledMoney(text, [
    /adiantamento/,
    /vale salario/,
    /vale quinzenal/,
    /adiantamento quinzenal/,
  ]);
  const inss = extractLabeledMoney(text, [/inss/, /previdencia/]);
  const irrf = extractLabeledMoney(text, [/irrf/, /imposto de renda/]);
  const payrollLoans = extractLabeledMoney(text, [
    /consignado/,
    /emprestimo consignado/,
    /desconto emprestimo/,
    /desconto consignado/,
  ]);
  const net = extractLabeledMoney(text, [
    /valor liquido/,
    /liquido a receber/,
    /total liquido/,
    /liquido/,
  ]);

  const netRealIncome =
    net !== null
      ? Number((net + (advance ?? 0)).toFixed(2))
      : baseSalary !== null
        ? Number(
            (baseSalary + (advance ?? 0) - (inss ?? 0) - (irrf ?? 0) - (payrollLoans ?? 0)).toFixed(2),
          )
        : null;

  if (baseSalary === null) warnings.push("Salário base não encontrado no holerite.");
  if (netRealIncome === null) warnings.push("Renda líquida real não pôde ser calculada.");

  const payDate = extractFirstDate(text);
  const referenceMonth = payDate.slice(0, 7);
  const rows: RawRow[] = [];
  if (netRealIncome !== null && netRealIncome > 0) {
    rows.push({
      date: payDate,
      description: "Renda líquida real — holerite",
      amount: netRealIncome,
      direction: "credit",
      type: "INCOME",
      categorySlug: "salario",
      paymentMethod: "PAYROLL",
    });
  }

  const metadata: DocumentMetadata = {
    documentType: "PAYSLIP",
    payslip: {
      baseSalary,
      advance,
      inss,
      irrf,
      payrollLoans,
      netRealIncome,
      referenceMonth,
      referenceLabel: `${referenceMonth.slice(5, 7)}/${referenceMonth.slice(0, 4)}`,
      payDate,
      kind: "MONTHLY",
      isProvisional,
      grossTotal: baseSalary ?? netRealIncome,
      deductionsTotal:
        inss !== null || irrf !== null || payrollLoans !== null || advance !== null
          ? Number(((inss ?? 0) + (irrf ?? 0) + (payrollLoans ?? 0) + (advance ?? 0)).toFixed(2))
          : null,
      netTotal: net ?? (netRealIncome !== null ? Number((netRealIncome - (advance ?? 0)).toFixed(2)) : null),
      fgtsMonth: null,
      fgts13: null,
      fgtsBase: null,
      fgts13Base: null,
      inssBase: null,
      irBase: null,
      inssTotal: inss,
      irrfTotal: irrf,
      consignadoTotal: payrollLoans,
      items: [],
      loans: [],
    },
    totals: {
      total: netRealIncome ?? 0,
      income: netRealIncome ?? 0,
      expenses: 0,
      reimbursable: 0,
      installments: 0,
    },
  };

  return { rows, metadata, warnings };
}
