/**
 * Formas de pagamento tipadas e inferência automática a partir do documento
 * e da descrição sanitizada. Módulo puro (client e server).
 */
import type { ImportDocumentType, PaymentMethod } from "@/lib/types";
import { normalizeText } from "@/lib/utils";

export const PAYMENT_METHODS: PaymentMethod[] = [
  "PIX",
  "CREDIT_CARD",
  "DEBIT_CARD",
  "AUTO_DEBIT",
  "BOLETO",
  "TED_DOC",
  "PAYROLL",
  "CASH",
  "OTHER",
];

/** Rótulos curtos exibidos em tabelas e filtros. */
export const PAYMENT_METHOD_LABELS: Record<PaymentMethod, string> = {
  PIX: "Pix",
  CREDIT_CARD: "Crédito",
  DEBIT_CARD: "Débito",
  AUTO_DEBIT: "Débito Automático",
  BOLETO: "Boleto",
  TED_DOC: "TED/DOC",
  PAYROLL: "Folha",
  CASH: "Saque",
  OTHER: "Outro",
};

/** Rótulos completos usados em formulários. */
export const PAYMENT_METHOD_DESCRIPTIONS: Record<PaymentMethod, string> = {
  PIX: "Pix",
  CREDIT_CARD: "Cartão de crédito (Crédito)",
  DEBIT_CARD: "Cartão de débito (Débito)",
  AUTO_DEBIT: "Débito automático",
  BOLETO: "Boleto",
  TED_DOC: "TED/DOC",
  PAYROLL: "Folha de Pagamento",
  CASH: "Saque / Dinheiro",
  OTHER: "Outro",
};

export function isPaymentMethod(value: unknown): value is PaymentMethod {
  return typeof value === "string" && (PAYMENT_METHODS as string[]).includes(value);
}

export function normalizePaymentMethod(value: unknown): PaymentMethod | null {
  if (!value) return null;
  if (isPaymentMethod(value)) return value;
  const text = normalizeText(String(value));
  for (const method of PAYMENT_METHODS) {
    if (method.toLowerCase() === text) return method;
  }
  // Compatibilidade com valores legados gravados como texto livre.
  if (text === "debit" || text === "debito") return "DEBIT_CARD";
  if (text === "credit" || text === "credito") return "CREDIT_CARD";
  if (text === "transfer" || text === "transferencia") return "TED_DOC";
  if (text === "cash" || text === "dinheiro") return "CASH";
  if (text === "payroll" || text === "folha") return "PAYROLL";
  return null;
}

export function paymentMethodLabel(value: unknown): string {
  const method = normalizePaymentMethod(value);
  return method ? PAYMENT_METHOD_LABELS[method] : PAYMENT_METHOD_LABELS.OTHER;
}

/**
 * Infere a forma de pagamento por tipo de documento e descrição.
 * - Holerite → PAYROLL
 * - Fatura de cartão → CREDIT_CARD
 * - Extrato/CSV/Excel/OFX → PIX, DEBIT_CARD, AUTO_DEBIT, BOLETO, TED_DOC, CASH ou OTHER
 */
export function inferPaymentMethod(input: {
  documentType?: ImportDocumentType | string | null;
  description?: string | null;
  direction?: "credit" | "debit" | null;
  source?: string | null;
}): PaymentMethod {
  const documentType = input.documentType ?? null;
  if (documentType === "PAYSLIP") return "PAYROLL";
  if (documentType === "CREDIT_CARD") return "CREDIT_CARD";

  const text = normalizeText(input.description ?? "");
  if (!text) return "OTHER";

  if (/\bpix\b/.test(text)) return "PIX";
  if (/(^|\s)(ted|doc|transferencia|transf)(\s|$)/.test(text)) return "TED_DOC";
  if (
    /debito automatico|deb\.?\s*aut|cobranca recorrente|debito recorrente|recorrente/.test(text)
  ) {
    return "AUTO_DEBIT";
  }
  if (
    /boleto|pagamento de fatura|pagamento fatura|pgto fatura|pagto fatura|fatura cartao|titulo de cobranca/.test(
      text,
    )
  ) {
    return "BOLETO";
  }
  if (/saque|caixa eletronico|\batm\b/.test(text)) return "CASH";
  if (/cartao de debito|compra debito|debito em conta|compra com cartao de debito/.test(text)) {
    return "DEBIT_CARD";
  }
  if (/cartao de credito|compra com cartao|compra credito/.test(text)) return "CREDIT_CARD";
  if (/^debito\b/.test(text)) return "DEBIT_CARD";
  return "OTHER";
}
