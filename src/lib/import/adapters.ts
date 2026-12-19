/**
 * Arquitetura extensível de adaptadores de documento.
 *
 * Cada adaptador encapsula o parser especializado de um tipo de documento e
 * expõe pistas textuais usadas na classificação automática (smart-parse).
 * Novos bancos, layouts ou tipos podem ser adicionados registrando um novo
 * adaptador, sem alterar o orquestrador client-side nem o endpoint do servidor.
 */
import { parseBankStatement } from "@/lib/import/bank-statement";
import {
  parseBankStatementDocument,
  type BankStatementEngineOptions,
} from "@/lib/import/statement-engine";
import { parseCreditCard } from "@/lib/import/credit-card";
import { parseFinancing } from "@/lib/import/financing";
import { parseOtherExpense } from "@/lib/import/other-expense";
import { parsePayslip } from "@/lib/import/payslip";
import type { ParserContext, ParserOutput } from "@/lib/import/types";
import type { ImportDocumentType } from "@/lib/types";

export type DocumentAdapter = {
  id: string;
  documentType: ImportDocumentType;
  label: string;
  /** Pistas textuais normalizadas e seu peso na classificação. */
  hints: Array<{ keyword: string; weight: number }>;
  parse: (context: ParserContext) => ParserOutput;
};

const bank: DocumentAdapter = {
  id: "bank-statement",
  documentType: "BANK_STATEMENT",
  label: "Extrato bancário",
  hints: [
    { keyword: "extrato", weight: 4 },
    { keyword: "conta corrente", weight: 3 },
    { keyword: "saldo", weight: 2 },
    { keyword: "saldo anterior", weight: 2 },
    { keyword: "agencia", weight: 2 },
    { keyword: "pix", weight: 2 },
    { keyword: "ted", weight: 1.5 },
    { keyword: "debito", weight: 1 },
    { keyword: "credito", weight: 1 },
    { keyword: "cheque especial", weight: 2 },
    { keyword: "movimentacao", weight: 1.5 },
  ],
  parse: (context) => parseBankStatement(context),
};

const creditCard: DocumentAdapter = {
  id: "credit-card",
  documentType: "CREDIT_CARD",
  label: "Fatura de cartão de crédito",
  hints: [
    { keyword: "fatura", weight: 4 },
    { keyword: "cartao de credito", weight: 4 },
    { keyword: "limite disponivel", weight: 3 },
    { keyword: "pagamento minimo", weight: 3 },
    { keyword: "vencimento", weight: 2 },
    { keyword: "rotativo", weight: 3 },
    { keyword: "parcelamento", weight: 2 },
    { keyword: "compras parceladas", weight: 3 },
    { keyword: "estorno", weight: 1.5 },
    { keyword: "bandeira", weight: 1 },
  ],
  parse: (context) => parseCreditCard(context),
};

const payslip: DocumentAdapter = {
  id: "payslip",
  documentType: "PAYSLIP",
  label: "Folha de pagamento / holerite",
  hints: [
    { keyword: "holerite", weight: 5 },
    { keyword: "folha de pagamento", weight: 5 },
    { keyword: "salario base", weight: 4 },
    { keyword: "inss", weight: 3 },
    { keyword: "irrf", weight: 3 },
    { keyword: "proventos", weight: 3 },
    { keyword: "descontos", weight: 2 },
    { keyword: "valor liquido", weight: 2 },
    { keyword: "adiantamento", weight: 2 },
    { keyword: "consignado", weight: 2 },
    { keyword: "matricula", weight: 1 },
  ],
  parse: (context) => parsePayslip(context),
};

const financingVehicle: DocumentAdapter = {
  id: "financing-vehicle",
  documentType: "FINANCING_VEHICLE",
  label: "Financiamento de veículo",
  hints: [
    { keyword: "financiamento", weight: 2 },
    { keyword: "veiculo", weight: 3 },
    { keyword: "automovel", weight: 3 },
    { keyword: "carro", weight: 2 },
    { keyword: "alienacao fiduciaria", weight: 3 },
    { keyword: "saldo devedor", weight: 2 },
    { keyword: "cet", weight: 2 },
    { keyword: "price", weight: 2 },
    { keyword: "sac", weight: 2 },
    { keyword: "parcela", weight: 1 },
  ],
  parse: (context) => parseFinancing(context, "FINANCING_VEHICLE"),
};

const financingRealEstate: DocumentAdapter = {
  id: "financing-real-estate",
  documentType: "FINANCING_REAL_ESTATE",
  label: "Financiamento imobiliário",
  hints: [
    { keyword: "financiamento", weight: 2 },
    { keyword: "imovel", weight: 4 },
    { keyword: "imobiliario", weight: 4 },
    { keyword: "habitacao", weight: 4 },
    { keyword: "casa", weight: 2 },
    { keyword: "apartamento", weight: 3 },
    { keyword: "alienacao fiduciaria", weight: 2 },
    { keyword: "saldo devedor", weight: 2 },
    { keyword: "cet", weight: 2 },
    { keyword: "price", weight: 1.5 },
    { keyword: "sac", weight: 1.5 },
  ],
  parse: (context) => parseFinancing(context, "FINANCING_REAL_ESTATE"),
};

const otherExpense: DocumentAdapter = {
  id: "other-expense",
  documentType: "OTHER_EXPENSE",
  label: "Outras despesas e boletos",
  hints: [
    { keyword: "boleto", weight: 4 },
    { keyword: "recibo", weight: 3 },
    { keyword: "fatura de energia", weight: 3 },
    { keyword: "conta de luz", weight: 3 },
    { keyword: "conta de agua", weight: 3 },
    { keyword: "consumo", weight: 2 },
    { keyword: "comprovante", weight: 2 },
    { keyword: "nota fiscal", weight: 2 },
    { keyword: "linha digitavel", weight: 3 },
  ],
  parse: (context) => parseOtherExpense(context),
};

export const DOCUMENT_ADAPTERS: DocumentAdapter[] = [
  bank,
  creditCard,
  payslip,
  financingVehicle,
  financingRealEstate,
  otherExpense,
];

export function getAdapter(documentType: ImportDocumentType): DocumentAdapter {
  return (
    DOCUMENT_ADAPTERS.find((adapter) => adapter.documentType === documentType) ??
    DOCUMENT_ADAPTERS[0]
  );
}

export function parseWithAdapter(
  documentType: ImportDocumentType,
  context: ParserContext,
  options?: BankStatementEngineOptions,
): ParserOutput {
  if (documentType === "BANK_STATEMENT") {
    return parseBankStatementDocument(context, options);
  }
  return getAdapter(documentType).parse(context);
}

export type DocumentTypeDetection = {
  documentType: ImportDocumentType;
  confidence: number;
  scores: Array<{ documentType: ImportDocumentType; score: number }>;
};

function normalizeHintText(value: string) {
  return value
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase();
}

function scoreAdapter(adapter: DocumentAdapter, text: string) {
  let score = 0;
  for (const hint of adapter.hints) {
    const occurrences = text.split(hint.keyword).length - 1;
    if (occurrences > 0) score += hint.weight * Math.min(occurrences, 3);
  }
  return score;
}

/**
 * Classificação heurística universal: usa o texto sanitizado (ou descrições
 * das linhas) para pontuar cada adaptador. Funciona como fallback do LLM e
 * como pré-seleção no wizard.
 */
export function detectDocumentType(input: {
  text?: string;
  rows?: Array<{ description: string }>;
  fileName?: string;
}): DocumentTypeDetection {
  const text = normalizeHintText(
    [input.text ?? "", (input.rows ?? []).map((row) => row.description).join(" "), input.fileName ?? ""].join(
      "\n",
    ),
  );

  const scores = DOCUMENT_ADAPTERS.map((adapter) => ({
    documentType: adapter.documentType,
    score: Number(scoreAdapter(adapter, text).toFixed(2)),
  })).sort((a, b) => b.score - a.score);

  const total = scores.reduce((acc, item) => acc + item.score, 0);
  const top = scores[0];
  const second = scores[1];
  const margin = top && second ? top.score - second.score : top?.score ?? 0;
  const confidence =
    total > 0 && top
      ? Number(Math.min(0.98, Math.max(0.3, top.score / total + margin / (total * 2))).toFixed(2))
      : 0.3;

  return {
    documentType: top && top.score > 0 ? top.documentType : "OTHER_EXPENSE",
    confidence,
    scores,
  };
}
