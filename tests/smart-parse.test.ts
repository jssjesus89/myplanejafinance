import { describe, expect, it } from "vitest";
import {
  heuristicSmartParse,
  smartParse,
  smartParseSchema,
} from "@/lib/import/smart-parse";
import { detectDocumentType } from "@/lib/import/adapters";

describe("classificação heurística de documentos", () => {
  it("reconhece extrato bancário", () => {
    const result = heuristicSmartParse({
      text: "EXTRATO DE CONTA CORRENTE\nAgência: 0001\nPIX ENVIADO\nSaldo anterior 1.000,00",
    });
    expect(result.documentType).toBe("BANK_STATEMENT");
    expect(result.source).toBe("heuristic");
    expect(result.confidence).toBeGreaterThan(0.3);
  });

  it("reconhece fatura de cartão", () => {
    const result = heuristicSmartParse({
      text: "FATURA DE CARTÃO DE CRÉDITO\nLimite disponível\nPagamento mínimo\nVencimento 05/01/2026",
    });
    expect(result.documentType).toBe("CREDIT_CARD");
  });

  it("reconhece holerite", () => {
    const result = heuristicSmartParse({
      text: "HOLERITE\nSalário base 5.000,00\nINSS 500,00\nIRRF 300,00\nValor líquido 3.800,00",
    });
    expect(result.documentType).toBe("PAYSLIP");
  });

  it("reconhece financiamento imobiliário", () => {
    const result = heuristicSmartParse({
      text: "FINANCIAMENTO IMOBILIÁRIO\nImóvel residencial\nSistema SAC\nSaldo devedor\nCET 0,91%",
    });
    expect(result.documentType).toBe("FINANCING_REAL_ESTATE");
  });

  it("expõe o ranking de pontuação", () => {
    const detection = detectDocumentType({ text: "BOLETO\nLinha digitável\nRecibo" });
    expect(detection.documentType).toBe("OTHER_EXPENSE");
    expect(detection.scores.length).toBe(6);
  });

  it("sanitiza linhas recebidas antes de devolvê-las", () => {
    const result = heuristicSmartParse({
      rows: [
        {
          date: "2026-01-12",
          description: "PIX ENVIADO DE MARIA SOUZA CPF 123.456.789-00",
          amount: 100,
        },
      ],
    });
    expect(result.rows[0].description).not.toContain("MARIA SOUZA");
    expect(result.rows[0].description).not.toContain("123.456.789-00");
  });

  it("faz fallback para a heurística quando não há GEMINI_API_KEY", async () => {
    const result = await smartParse({ text: "EXTRATO SALDO PIX CONTA CORRENTE" });
    expect(result.source).toBe("heuristic");
  });
});

describe("schema do smart-parse", () => {
  it("rejeita campos extras (arquivo, CPF, conta)", () => {
    const parsed = smartParseSchema.safeParse({
      text: "EXTRATO DE CONTA CORRENTE COM PIX",
      arquivo: "extrato.pdf",
    });
    expect(parsed.success).toBe(false);
  });

  it("rejeita texto curto sem linhas", () => {
    expect(smartParseSchema.safeParse({ text: "curto" }).success).toBe(false);
  });

  it("aceita texto sanitizado", () => {
    expect(smartParseSchema.safeParse({ text: "EXTRATO DE CONTA CORRENTE COM PIX E SALDO" }).success).toBe(
      true,
    );
  });
});
