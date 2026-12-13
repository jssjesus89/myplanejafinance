import { describe, expect, it } from "vitest";
import { isProbablySafe, redactPII, sanitizeDescription } from "@/lib/sanitizer";

describe("sanitizador de PII", () => {
  it("remove CPF formatado", () => {
    const result = redactPII("Pagamento CPF 123.456.789-00");
    expect(result.hadPII).toBe(true);
    expect(result.text).not.toContain("123.456.789-00");
    expect(result.text).toContain("[CPF REMOVIDO]");
  });

  it("remove CNPJ, cartão e e-mail", () => {
    const result = redactPII("CNPJ 12.345.678/0001-90 cartao 4111 1111 1111 1111 contato a@b.com");
    expect(result.text).not.toMatch(/\d{2}\.\d{3}\.\d{3}\/0001-90/);
    expect(result.text).not.toContain("4111 1111 1111 1111");
    expect(result.text).not.toContain("a@b.com");
  });

  it("remove agência, conta e endereço", () => {
    const result = redactPII("agência 1234-5 conta corrente 987654-1 Rua das Flores 123");
    expect(result.text).not.toContain("1234-5");
    expect(result.text).not.toContain("987654-1");
    expect(result.text).not.toContain("Rua das Flores");
  });

  it("mantém descrições comerciais comuns", () => {
    const result = sanitizeDescription("UBER TRIP SAO PAULO");
    expect(result.hadPII).toBe(false);
    expect(result.text).toBe("UBER TRIP SAO PAULO");
  });

  it("remove nome de titular com partícula", () => {
    const result = sanitizeDescription("JOAO DA SILVA");
    expect(result.text).toContain("[NOME REMOVIDO]");
  });

  it("limita o texto a 120 caracteres", () => {
    const result = redactPII("A".repeat(300));
    expect(result.text.length).toBeLessThanOrEqual(120);
  });

  it("identifica texto potencialmente seguro", () => {
    expect(isProbablySafe("PADARIA CENTRAL")).toBe(true);
    expect(isProbablySafe("CPF 12345678900")).toBe(false);
  });

  it("remove PIS/NIS e matrícula de holerite", () => {
    const pis = sanitizeDescription("PIS 123.45678.90-1");
    expect(pis.text).not.toContain("123.45678.90-1");
    expect(pis.text).toContain("[PIS REMOVIDO]");

    const matricula = sanitizeDescription("Matrícula 1234567-8");
    expect(matricula.text).not.toContain("1234567-8");
    expect(matricula.text).toContain("[MATRICULA REMOVIDA]");
  });

  it("remove chave Pix aleatória (UUID)", () => {
    const result = sanitizeDescription("chave pix 550e8400-e29b-41d4-a716-446655440000");
    expect(result.text).not.toContain("550e8400-e29b-41d4-a716-446655440000");
    expect(result.text).toContain("[CHAVE_PIX_REMOVIDA]");
  });

  it("remove nome de funcionário e identificador de contrato", () => {
    const funcionario = sanitizeDescription("funcionário: Maria Souza");
    expect(funcionario.text).not.toContain("Maria Souza");
    expect(funcionario.text).toContain("[NOME REMOVIDO]");

    const contrato = sanitizeDescription("contrato 123456789");
    expect(contrato.text).not.toContain("123456789");
    expect(contrato.text).toContain("[IDENTIFICADOR REMOVIDO]");
  });

  it("marca PIS/matrícula como texto não seguro", () => {
    expect(isProbablySafe("pis 12345678901")).toBe(false);
    expect(isProbablySafe("matricula 123")).toBe(false);
  });
});
