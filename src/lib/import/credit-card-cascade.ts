/**
 * Cascata local de extração para faturas de cartão (100% no navegador).
 *
 * Passagem 1: pdf.js + reconstrução geométrica (`reconstructLayout` auto).
 * Passagem 2 (automática): disparada por divergência matemática em qualquer
 * nível (> R$ 0,01), linha suspeita (`amountSuspect`/`needsReview`) ou zero
 * compras em documento com seção/valores de compra. Executa estratégias locais
 * alternativas (tolerância Y, split de coluna alternativo/âncoras X, coluna
 * única) e, se ainda necessário, OCR local (`tesseract.js` self-hosted).
 *
 * Seleção determinística da melhor leitura (nunca piora silenciosamente uma
 * leitura válida): 1º fecha Nível 1 e Nível 2 em ± R$ 0,01; 2º menos linhas
 * suspeitas; 3º maior cobertura de seções/metadados. Em empate permanece o
 * candidato anterior (Passagem 1).
 */
import { parseCreditCard } from "@/lib/import/credit-card";
import {
  computeCreditCardReconciliation,
  type CreditCardReconciliationResult,
} from "@/lib/import/credit-card-reconciliation";
import {
  compactMatchText,
  inferReferenceDate,
  type LayoutOptions,
} from "@/lib/import/layout";
import type {
  DocumentMetadata,
  ParsedFile,
  ParserOutput,
  RawRow,
} from "@/lib/import/types";

export type CreditCardExtractionMethod =
  | "GEOMETRIC"
  | "LAYOUT_TOLERANCE"
  | "LAYOUT_ANCHOR"
  | "LAYOUT_SINGLE"
  | "OCR";

export type CreditCardExtractionPass = 1 | 2;

export type CreditCardSecondPassReason =
  | "DIVERGENCE"
  | "SUSPECT_ROWS"
  | "ZERO_PURCHASES";

export type CreditCardExtractionInfo = {
  pass: CreditCardExtractionPass;
  method: CreditCardExtractionMethod;
  triggered: boolean;
  attempts: number;
  reasons: CreditCardSecondPassReason[];
};

export type CreditCardCandidateEvaluation = {
  reconciliation: CreditCardReconciliationResult;
  /** true somente quando Nível 1 e Nível 2 estão ambos OK (≤ R$ 0,01). */
  proofClosed: boolean;
  /** Linhas com amountSuspect/needsReview/parseWarnings (compras e futuras). */
  suspectCount: number;
  /** Quantidade de campos de seção/metadados preenchidos (+ linhas úteis). */
  coverage: number;
};

export type CreditCardCandidate = {
  method: CreditCardExtractionMethod;
  parsed: ParsedFile;
  output: ParserOutput;
  evaluation: CreditCardCandidateEvaluation;
};

function countSuspectRows(rows: RawRow[]): number {
  return rows.filter(
    (row) =>
      Boolean(row.amountSuspect) ||
      Boolean(row.needsReview) ||
      (row.parseWarnings?.length ?? 0) > 0,
  ).length;
}

function nonEmpty(value: unknown): boolean {
  if (value === null || value === undefined) return false;
  if (typeof value === "number") return Number.isFinite(value);
  if (typeof value === "string") return value.trim().length > 0;
  return false;
}

function metadataCoverage(metadata: DocumentMetadata, rows: RawRow[], futureRows: RawRow[]): number {
  const card = metadata.creditCard;
  if (!card) return 0;
  const fields = [
    card.declaredInvoiceTotal,
    card.declaredPurchasesTotal,
    card.totalPurchasesAmount,
    card.chargesAmount,
    card.installmentTotal,
    card.futureCommitted,
    card.reversed,
    card.openingDate,
    card.closingDate,
    card.nextClosingDate,
    card.dueDate,
    card.creditLimitTotal ?? card.creditLimit,
    card.creditLimitUsed,
    card.creditLimitAvailable,
    card.futureInstallmentsTotal,
    card.nextInvoiceAmount,
    card.otherInvoicesAmount,
    card.previousInvoiceTotal,
    card.lastPaymentAmount,
    card.lastPaymentDate,
    card.financedBalance,
    card.cetMonthly,
    card.cetAnnual,
  ];
  let coverage = fields.filter((value) => nonEmpty(value)).length;
  if (rows.length > 0) coverage += 1;
  if (futureRows.length > 0) coverage += 1;
  return coverage;
}

export function evaluateCreditCardCandidate(input: {
  rows: RawRow[];
  futureRows?: RawRow[];
  metadata: DocumentMetadata;
}): CreditCardCandidateEvaluation {
  const reconciliation = computeCreditCardReconciliation({
    rows: input.rows.map((row) => ({
      amount: row.amount,
      type: row.type,
      statementCharge: row.statementCharge === true,
    })),
    metadata: input.metadata,
  });
  const suspectCount =
    countSuspectRows(input.rows) + countSuspectRows(input.futureRows ?? []);
  return {
    reconciliation,
    proofClosed:
      reconciliation.level1.status === "OK" && reconciliation.level2.status === "OK",
    suspectCount,
    coverage: metadataCoverage(input.metadata, input.rows, input.futureRows ?? []),
  };
}

function hasPurchaseSignals(text: string, metadata: DocumentMetadata): boolean {
  const compact = compactMatchText(text);
  if (
    compact.includes("lancamentoscomprasesaques") ||
    compact.includes("lancamentosnocartao") ||
    compact.includes("comprasparceladas")
  ) {
    return true;
  }
  const card = metadata.creditCard;
  if (!card) return false;
  if (typeof card.declaredPurchasesTotal === "number" && card.declaredPurchasesTotal > 0) {
    return true;
  }
  if (typeof card.totalPurchasesAmount === "number" && card.totalPurchasesAmount > 0) {
    return true;
  }
  return false;
}

export function evaluateSecondPassTrigger(candidate: {
  output: ParserOutput;
  parsed: ParsedFile;
}): { triggered: boolean; reasons: CreditCardSecondPassReason[] } {
  const { output, parsed } = candidate;
  const text = parsed.text ?? "";
  const evaluation = evaluateCreditCardCandidate({
    rows: output.rows,
    futureRows: parsed.futureRows ?? [],
    metadata: output.metadata,
  });
  const reasons: CreditCardSecondPassReason[] = [];
  if (
    evaluation.reconciliation.level1.status === "DIVERGENTE" ||
    evaluation.reconciliation.level2.status === "DIVERGENTE"
  ) {
    reasons.push("DIVERGENCE");
  }
  if (evaluation.suspectCount > 0) reasons.push("SUSPECT_ROWS");
  const purchaseExpenses = output.rows.filter(
    (row) =>
      (row.type ?? "EXPENSE") === "EXPENSE" && row.statementCharge !== true,
  ).length;
  if (purchaseExpenses === 0 && hasPurchaseSignals(text, output.metadata)) {
    reasons.push("ZERO_PURCHASES");
  }
  return { triggered: reasons.length > 0, reasons };
}

/** > 0 quando `a` é estritamente melhor que `b`; 0 em empate. */
export function compareCreditCardCandidateQuality(
  a: CreditCardCandidateEvaluation,
  b: CreditCardCandidateEvaluation,
): number {
  if (a.proofClosed !== b.proofClosed) return a.proofClosed ? 1 : -1;
  if (a.suspectCount !== b.suspectCount) return a.suspectCount < b.suspectCount ? 1 : -1;
  if (a.coverage !== b.coverage) return a.coverage > b.coverage ? 1 : -1;
  return 0;
}

/** Escolhe o melhor candidato; em empate mantém o primeiro (Passagem 1). */
export function chooseBestCreditCardCandidate(
  candidates: CreditCardCandidate[],
): CreditCardCandidate {
  if (!candidates.length) throw new Error("Nenhum candidato de leitura de fatura.");
  let best = candidates[0]!;
  for (let index = 1; index < candidates.length; index += 1) {
    const candidate = candidates[index]!;
    if (
      compareCreditCardCandidateQuality(candidate.evaluation, best.evaluation) > 0
    ) {
      best = candidate;
    }
  }
  return best;
}

function buildCandidate(
  method: CreditCardExtractionMethod,
  parsed: ParsedFile,
): CreditCardCandidate {
  const referenceDate = inferReferenceDate(parsed.text ?? "");
  const output = parseCreditCard({
    rows: parsed.rows,
    futureRows: parsed.futureRows,
    text: parsed.text ?? "",
    source: parsed.source,
    referenceDate,
  });
  const evaluation = evaluateCreditCardCandidate({
    rows: output.rows,
    futureRows: parsed.futureRows ?? [],
    metadata: output.metadata,
  });
  return { method, parsed, output, evaluation };
}

export const SECOND_PASS_LAYOUT_STRATEGIES: Array<{
  method: Exclude<CreditCardExtractionMethod, "GEOMETRIC" | "OCR">;
  layout: LayoutOptions;
}> = [
  { method: "LAYOUT_TOLERANCE", layout: { tolerance: 4.5 } },
  { method: "LAYOUT_ANCHOR", layout: { tolerance: 4.5, columnMode: "anchor" } },
  { method: "LAYOUT_SINGLE", layout: { columnMode: "single" } },
];

function secondPassWarnings(
  winner: CreditCardCandidate,
  triggered: boolean,
): string[] {
  const warnings: string[] = [];
  const rec = winner.evaluation.reconciliation;
  if (triggered && winner.method !== "GEOMETRIC") {
    warnings.push(
      winner.method === "OCR"
        ? "Leitura refinada pela Passagem 2 (releitura automática local / OCR)."
        : "Leitura refinada pela Passagem 2 (releitura automática local).",
    );
  }
  if (!winner.evaluation.proofClosed) {
    const l1 = rec.level1;
    const l2 = rec.level2;
    const brl = (value: number) => value.toFixed(2).replace(".", ",");
    const diffParts: string[] = [];
    if (l1.status === "DIVERGENTE" && l1.differenceAbs !== null) {
      diffParts.push(`Nível 1: R$ ${brl(l1.differenceAbs)}`);
    }
    if (l2.status === "DIVERGENTE" && l2.differenceAbs !== null) {
      diffParts.push(`Nível 2: R$ ${brl(l2.differenceAbs)}`);
    }
    warnings.push(
      `Nenhuma passagem fechou a prova real da fatura (${diffParts.join("; ") || "valores declarados ausentes"}). Revise os itens suspeitos antes de importar.`,
    );
  }
  return warnings;
}

/**
 * Executa a cascata automática. As funções de extração são injetadas para
 * permitir testes determinísticos sem DOM/pdf.js.
 */
export async function runCreditCardPdfCascade(input: {
  extractLayout: (layout?: LayoutOptions) => Promise<ParsedFile>;
  extractOcr?: () => Promise<ParsedFile>;
}): Promise<{
  winner: CreditCardCandidate;
  candidates: CreditCardCandidate[];
  extraction: CreditCardExtractionInfo;
  warnings: string[];
}> {
  const pass1Parsed = await input.extractLayout(undefined);
  const pass1 = buildCandidate("GEOMETRIC", pass1Parsed);
  const candidates: CreditCardCandidate[] = [pass1];
  const trigger = evaluateSecondPassTrigger(pass1);
  if (!trigger.triggered) {
    return {
      winner: pass1,
      candidates,
      extraction: {
        pass: 1,
        method: "GEOMETRIC",
        triggered: false,
        attempts: 1,
        reasons: [],
      },
      warnings: [],
    };
  }

  for (const strategy of SECOND_PASS_LAYOUT_STRATEGIES) {
    try {
      const parsed = await input.extractLayout(strategy.layout);
      candidates.push(buildCandidate(strategy.method, parsed));
    } catch {
      // Estratégia alternativa indisponível: segue para as demais.
    }
  }

  const currentBest = () => chooseBestCreditCardCandidate(candidates);
  const bestAfterLayout = currentBest();
  const needsOcr =
    Boolean(input.extractOcr) &&
    (!bestAfterLayout.evaluation.proofClosed ||
      bestAfterLayout.evaluation.suspectCount > 0);
  if (needsOcr && input.extractOcr) {
    try {
      const parsedOcr = await input.extractOcr();
      candidates.push(buildCandidate("OCR", parsedOcr));
    } catch {
      // OCR local indisponível: mantém a melhor leitura geométrica.
    }
  }

  const winner = currentBest();
  const pass: CreditCardExtractionPass = winner.method === "GEOMETRIC" ? 1 : 2;
  return {
    winner,
    candidates,
    extraction: {
      pass,
      method: winner.method,
      triggered: true,
      attempts: candidates.length,
      reasons: trigger.reasons,
    },
    warnings: secondPassWarnings(winner, true),
  };
}
