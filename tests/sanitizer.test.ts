import { describe, expect, it } from "vitest";
import {
  detectHolderName,
  isProbablySafe,
  normalizeHomoglyphs,
  redactPII,
  redactTransferCounterparty,
  sanitizeDescription,
} from "@/lib/sanitizer";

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

  it("normaliza homoglyphs de fontes bancárias", () => {
    expect(normalizeHomoglyphs("ΡIX")).toBe("PIX");
    expect(normalizeHomoglyphs("ТЕD")).toBe("TED");
    expect(sanitizeDescription("ΡIX ENVIADO PARA MERCADO LTDA").text).toContain("PIX ENVIADO");
  });

  it("detecta o titular sem rótulo no cabeçalho e redige todas as ocorrências", () => {
    const text = ["EXTRATO DE CONTA CORRENTE", "JOAO DA SILVA", "PIX RECEBIDO DE JOAO DA SILVA"].join(
      "\n",
    );
    const holder = detectHolderName(text);
    expect(holder).toBe("JOAO DA SILVA");

    const result = sanitizeDescription("PIX RECEBIDO DE JOAO DA SILVA", { holderName: holder });
    expect(result.text).not.toContain("JOAO DA SILVA");
    expect(result.text).toContain("[TITULAR REMOVIDO]");
  });

  it("detecta titular rotulado e ignora nome do banco", () => {
    expect(detectHolderName("Banco Digital S.A.\nTitular: Maria Souza")).toBe("Maria Souza");
    expect(detectHolderName("EXTRATO CONTA CORRENTE\nBANCO DO BRASIL S.A.")).toBeNull();
  });

  it("anonimiza terceiros em Pix/TED preservando empresas", () => {
    const pessoa = sanitizeDescription("PIX ENVIADO DE MARIA SOUZA", {
      transactionContext: true,
    });
    expect(pessoa.text).not.toContain("MARIA SOUZA");
    expect(pessoa.text).toContain("[PESSOA REMOVIDA]");

    const empresa = sanitizeDescription("PIX ENVIADO PARA MERCADO CENTRAL LTDA", {
      transactionContext: true,
    });
    expect(empresa.text).toContain("MERCADO CENTRAL LTDA");
    expect(empresa.text).not.toContain("[PESSOA REMOVIDA]");
  });

  it("anonimiza nome em Title Case sem partícula em Pix/TED sem quebrar estabelecimentos legítimos", () => {
    const titlePerson = sanitizeDescription("PIX ENVIADO DE Maria Souza", {
      transactionContext: true,
    });
    expect(titlePerson.text).not.toContain("Maria Souza");
    expect(titlePerson.text).toContain("[PESSOA REMOVIDA]");
    expect(titlePerson.hadPII).toBe(true);

    const accentedPerson = sanitizeDescription("PIX RECEBIDO DE João Pedro", {
      transactionContext: true,
    });
    expect(accentedPerson.text).not.toContain("João Pedro");
    expect(accentedPerson.text).toContain("[PESSOA REMOVIDA]");

    const bakery = sanitizeDescription("PIX ENVIADO PARA Padaria Central", {
      transactionContext: true,
    });
    expect(bakery.text).toContain("Padaria Central");
    expect(bakery.text).not.toContain("[PESSOA REMOVIDA]");

    const market = sanitizeDescription("PIX ENVIADO PARA Mercado Livre", {
      transactionContext: true,
    });
    expect(market.text).toContain("Mercado Livre");
    expect(market.text).not.toContain("[PESSOA REMOVIDA]");

    const category = sanitizeDescription("Compra Farmácia Popular", {
      transactionContext: true,
    });
    expect(category.text).toContain("Farmácia Popular");
  });

  it("remove cartão mascarado", () => {
    expect(sanitizeDescription("4831.XXXX.XXXX.2688").text).toContain("[CARTAO REMOVIDO]");
    expect(sanitizeDescription("final **** 2688").text).toContain("[CARTAO REMOVIDO]");
  });

  it("remove linha digitável de boleto com 47 dígitos", () => {
    const result = sanitizeDescription(
      "34191.79001 01043.510047 91020.150008 8 91380000010000",
    );
    expect(result.text).toContain("[BOLETO REMOVIDO]");
    expect(result.text).not.toContain("91380000010000");
  });

  it("remove a raiz de CNPJ de MEI mantendo o nome comercial", () => {
    const result = sanitizeDescription("MP*35463560 PADARIA CENTRAL");
    expect(result.text).toContain("MP PADARIA CENTRAL");
    expect(result.text).not.toContain("35463560");
  });

  it("redige terceiros apenas em contexto de transferência", () => {
    const withoutContext = sanitizeDescription("PIX ENVIADO DE MARIA SOUZA");
    expect(withoutContext.text).not.toContain("MARIA SOUZA");
    expect(withoutContext.text).not.toContain("[PESSOA REMOVIDA]");

    const withContext = redactTransferCounterparty("PIX ENVIADO DE MARIA SOUZA");
    expect(withContext.text).toContain("[PESSOA REMOVIDA]");
    expect(withContext.count).toBe(1);
  });
});
