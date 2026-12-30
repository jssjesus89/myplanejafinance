import { beforeEach, describe, expect, it } from "vitest";
import { getDemoState } from "@/lib/demo-store";
import { getLaborLawForRubric } from "@/lib/finance/labor-law";
import { inferPaymentMethod } from "@/lib/finance/payment-method";
import { repairMojibake } from "@/lib/import/layout";
import { countPayslipPII, parsePayslip, payslipContractRef } from "@/lib/import/payslip";
import {
  createTransaction,
  getDebts,
  getLatestPayslip,
  getPayslips,
  getTransactions,
  importPayslip,
  isDemoMode,
  reconcilePayslipBankTransactions,
  resetFinancialData,
} from "@/lib/repository";
import { importBatchSchema, importMetadataSchema, transactionSchema } from "@/lib/validators";
import type { DocumentMetadata, PayslipMetadata } from "@/lib/import/types";
import {
  PAYSLIP_SYNTH_DEFINITIVE,
  PAYSLIP_SYNTH_NEW_LOAN,
  PAYSLIP_SYNTH_PLR,
  PAYSLIP_SYNTH_PRIMARY,
  PAYSLIP_SYNTH_PROVISIONAL,
  PAYSLIP_SYNTH_SAMPLE,
  PAYSLIP_SYNTH_VACATION,
  PAYSLIP_SYNTH_VARIATION_A,
  PAYSLIP_SYNTH_VARIATION_B,
  SYNTHETIC_PAYSLIP_FIXTURES,
} from "./fixtures/payslips";

function parse(text: string) {
  return parsePayslip({ text, rows: [] });
}

function meta(text: string): PayslipMetadata {
  return parse(text).metadata.payslip!;
}

const BASE_OUTROS_CODES = [
  "5501",
  "5551",
  "5561",
  "5581",
  "7521",
  "8000",
  "8002",
  "8100",
  "8101",
  "1271",
  "1300",
  "1301",
  "1330",
  "1331",
  "8010",
];

async function demoUserId() {
  const state = await getDemoState();
  return state.users[0]!.id;
}

async function resetDemo() {
  const id = await demoUserId();
  await resetFinancialData(id);
  return id;
}

describe("parser de holerites sintéticos (2030-2031)", () => {
  it("extrai vencimentos, descontos e consignados do holerite sintético principal", () => {
    const output = parse(PAYSLIP_SYNTH_PRIMARY);
    const p = output.metadata.payslip!;

    expect(p.isProvisional).toBe(false);
    expect(p.kind).toBe("MONTHLY");
    expect(p.referenceMonth).toBe("2030-07");
    expect(p.referenceLabel).toBe("07/2030");
    expect(p.payDate).toBe("2030-07-30");
    expect(p.grossTotal).toBeCloseTo(5040, 2);
    expect(p.deductionsTotal).toBeCloseTo(3739.6, 2);
    expect(p.netTotal).toBeCloseTo(1300.4, 2);
    expect(p.netRealIncome).toBeCloseTo(3400.4, 2);

    expect(p.baseSalary).toBeCloseTo(4200, 2);
    expect(p.advance).toBeCloseTo(2100, 2);
    expect(p.inss).toBeCloseTo(462.3, 2);
    expect(p.irrf).toBeCloseTo(175.4, 2);
    expect(p.payrollLoans).toBeCloseTo(420, 2);

    // FGTS e bases são apenas informativos.
    expect(p.fgtsMonth).toBeCloseTo(403.2, 2);
    expect(p.fgtsBase).toBeCloseTo(5040, 2);
    expect(p.inssBase).toBeCloseTo(5040, 2);
    expect(p.irBase).toBeCloseTo(5040, 2);

    const items = p.items!;
    expect(items).toHaveLength(9);
    expect(items.map((item) => item.code)).toEqual([
      "0010",
      "1806",
      "0240",
      "2821",
      "3323",
      "5500",
      "5560",
      "5610",
      "5616",
    ]);
    expect(items.some((item) => BASE_OUTROS_CODES.includes(item.code))).toBe(false);

    const salary = items.find((item) => item.code === "0010")!;
    expect(salary.kind).toBe("EARNING");
    expect(salary.amount).toBeCloseTo(4200, 2);
    expect(salary.quantity).toBe(200);
    expect(items.find((item) => item.code === "1806")!.kind).toBe("EARNING");
    expect(items.find((item) => item.code === "1806")!.amount).toBeCloseTo(840, 2);

    const advance = items.find((item) => item.code === "2821")!;
    expect(advance.kind).toBe("TRANSFER");
    expect(advance.amount).toBeCloseTo(2100, 2);

    const refeitorio = items.find((item) => item.code === "5610")!;
    expect(refeitorio.kind).toBe("DEDUCTION");
    expect(refeitorio.amount).toBeCloseTo(247.8, 2);
    expect(refeitorio.quantity).toBeCloseTo(22, 4);

    const earningsSum = items
      .filter((item) => item.kind === "EARNING")
      .reduce((acc, item) => acc + item.amount, 0);
    expect(earningsSum).toBeCloseTo(5040, 2);
    const deductionsSum = items
      .filter((item) => item.kind === "DEDUCTION" || item.kind === "TRANSFER")
      .reduce((acc, item) => acc + item.amount, 0);
    expect(deductionsSum).toBeCloseTo(3739.6, 2);

    // Tabela de consignados: banco + hash estável, nunca o contrato completo.
    expect(p.loans).toEqual([
      {
        bank: "999",
        contractRef: payslipContractRef("900000000001"),
        totalAmount: 3000,
        discountedAmount: 190,
        outstandingReported: 1234.56,
      },
      {
        bank: "999",
        contractRef: payslipContractRef("900000000002"),
        totalAmount: 1800,
        discountedAmount: 230,
        outstandingReported: 2345.67,
      },
    ]);
    expect(JSON.stringify(p)).not.toContain("900000000001");
    expect(JSON.stringify(p)).not.toContain("900000000002");

    // Linhas do fluxo de caixa: todas na DATA DE PAGAMENTO.
    expect(output.rows).toHaveLength(9);
    expect(output.rows.every((row) => row.date === "2030-07-30")).toBe(true);
    expect(output.rows.every((row) => row.paymentMethod === "PAYROLL")).toBe(true);
    const incomeRows = output.rows.filter((row) => row.type === "INCOME");
    expect(incomeRows).toHaveLength(2);
    expect(incomeRows.every((row) => row.direction === "credit")).toBe(true);
    expect(incomeRows.every((row) => row.categorySlug === "salario")).toBe(true);
    expect(incomeRows.map((row) => row.description)).toContain("0010 Salário Base");
    const transferRow = output.rows.find((row) => row.type === "TRANSFER")!;
    expect(transferRow.description).toBe("2821 Adiant Quinzenal");
    expect(transferRow.amount).toBeCloseTo(2100, 2);
    expect(transferRow.kind).toBe("TRANSFER");
    const expenseRows = output.rows.filter((row) => row.type === "EXPENSE");
    expect(expenseRows).toHaveLength(6);
    expect(expenseRows.reduce((acc, row) => acc + row.amount, 0)).toBeCloseTo(1639.6, 2);
  });

  it("extrai PLR, coparticipação e bases do mês sintético com PLR", () => {
    const p = meta(PAYSLIP_SYNTH_PLR);
    expect(p.referenceMonth).toBe("2030-08");
    expect(p.payDate).toBe("2030-08-28");
    expect(p.grossTotal).toBeCloseTo(6300, 2);
    expect(p.deductionsTotal).toBeCloseTo(3613.8, 2);
    expect(p.netTotal).toBeCloseTo(2686.2, 2);
    const plr = p.items!.find((item) => item.code === "0040")!;
    expect(plr.kind).toBe("EARNING");
    expect(plr.description).toBe("Participação Lucros ou Resultados");
    expect(plr.amount).toBeCloseTo(1260, 2);
    const copartic = p.items!.find((item) => item.code === "3540")!;
    expect(copartic.kind).toBe("DEDUCTION");
    expect(copartic.amount).toBeCloseTo(63.7, 2);
    // 7599 Base IR PLR é base informativa, não desconto.
    expect(p.items!.some((item) => item.code === "7599")).toBe(false);
    expect(p.irBase).toBeCloseTo(6300, 2);
  });

  it("extrai variações sintéticas de rubricas em dois meses distintos", () => {
    const set = meta(PAYSLIP_SYNTH_VARIATION_A);
    expect(set.referenceMonth).toBe("2030-09");
    expect(set.payDate).toBe("2030-09-30");
    expect(set.grossTotal).toBeCloseTo(5040, 2);
    expect(set.deductionsTotal).toBeCloseTo(3739.9, 2);
    expect(set.netTotal).toBeCloseTo(1300.1, 2);
    expect(set.items!.find((item) => item.code === "3540")!.amount).toBeCloseTo(58.4, 2);
    expect(set.items!.find((item) => item.code === "5500")!.amount).toBeCloseTo(162.1, 2);
    expect(set.items!.find((item) => item.code === "5610")!.quantity).toBeCloseTo(25, 4);

    const out = meta(PAYSLIP_SYNTH_VARIATION_B);
    expect(out.referenceMonth).toBe("2030-10");
    expect(out.payDate).toBe("2030-10-30");
    expect(out.grossTotal).toBeCloseTo(5040, 2);
    expect(out.deductionsTotal).toBeCloseTo(3485.2, 2);
    expect(out.netTotal).toBeCloseTo(1554.8, 2);
    expect(out.items!.find((item) => item.code === "5500")!.amount).toBeCloseTo(170.2, 2);
    expect(out.items!.some((item) => item.code === "5610")).toBe(false);
    expect(out.items!.some((item) => item.code === "3540")).toBe(false);
  });

  it("extrai novo consignado e bases informativas do 13º no mês sintético seguinte", () => {
    const p = meta(PAYSLIP_SYNTH_NEW_LOAN);
    expect(p.referenceMonth).toBe("2030-11");
    expect(p.payDate).toBe("2030-11-30");
    expect(p.grossTotal).toBeCloseTo(5040, 2);
    expect(p.deductionsTotal).toBeCloseTo(3712.1, 2);
    expect(p.netTotal).toBeCloseTo(1327.9, 2);
    expect(p.payrollLoans).toBeCloseTo(330, 2);
    expect(p.fgtsMonth).toBeCloseTo(403.2, 2);
    expect(p.fgts13).toBeCloseTo(252, 2);
    expect(p.fgts13Base).toBeCloseTo(3150, 2);
    expect(p.inssBase).toBeCloseTo(5040, 2);
    expect(p.irBase).toBeCloseTo(5040, 2);
    expect(p.loans).toEqual([
      {
        bank: "777",
        contractRef: payslipContractRef("900000000003"),
        totalAmount: 3960,
        discountedAmount: 330,
        outstandingReported: 4089,
      },
    ]);
    // 1301 Base FGTS 13 e 1331 FGTS 13 não são descontos.
    expect(p.items!.some((item) => ["1301", "1331"].includes(item.code))).toBe(false);
  });

  it("identifica provisório mensal e férias sintéticas com competência distinta do pagamento", () => {
    const dez = meta(PAYSLIP_SYNTH_PROVISIONAL);
    expect(dez.isProvisional).toBe(true);
    expect(dez.kind).toBe("MONTHLY");
    expect(dez.referenceMonth).toBe("2030-12");
    expect(dez.payDate).toBe("2030-12-30");
    expect(dez.grossTotal).toBeCloseTo(5040, 2);
    expect(dez.deductionsTotal).toBeCloseTo(1305.9, 2);
    expect(dez.netTotal).toBeCloseTo(3734.1, 2);
    expect(dez.advance).toBeNull();
    expect(dez.items!.some((item) => item.code === "2821")).toBe(false);
    expect(dez.loans![0].bank).toBe("777");

    const defin = meta(PAYSLIP_SYNTH_DEFINITIVE);
    expect(defin.isProvisional).toBe(false);
    expect(defin.referenceMonth).toBe("2030-12");
    expect(defin.netTotal).toBeCloseTo(1571.7, 2);

    const ferias = meta(PAYSLIP_SYNTH_VACATION);
    expect(ferias.isProvisional).toBe(true);
    expect(ferias.kind).toBe("VACATION");
    expect(ferias.referenceMonth).toBe("2031-01");
    expect(ferias.referenceLabel).toBe("01/2031");
    expect(ferias.payDate).toBe("2030-12-20");
    expect(ferias.grossTotal).toBeCloseTo(4025, 2);
    expect(ferias.deductionsTotal).toBeCloseTo(520, 2);
    expect(ferias.netTotal).toBeCloseTo(3505, 2);
    expect(ferias.inssBase).toBeCloseTo(4025, 2);
    expect(ferias.irBase).toBeCloseTo(4025, 2);
    expect(ferias.inss).toBeCloseTo(310, 2);
    expect(ferias.irrf).toBeCloseTo(210, 2);
    expect(ferias.loans).toEqual([]);

    const items = ferias.items!;
    expect(items.map((item) => item.code)).toEqual(["2760", "0590", "2730", "4780", "5560", "5500"]);
    const feriasItem = items.find((item) => item.code === "2760")!;
    expect(feriasItem.description).toBe("Férias Rec");
    expect(feriasItem.amount).toBeCloseTo(2100, 2);
    expect(feriasItem.quantity).toBe(20);
    expect(feriasItem.kind).toBe("EARNING");
    const abonoItem = items.find((item) => item.code === "0590")!;
    expect(abonoItem.amount).toBeCloseTo(1050, 2);
    expect(abonoItem.quantity).toBe(10);
    expect(items.find((item) => item.code === "2730")!.amount).toBeCloseTo(525, 2);
    expect(items.find((item) => item.code === "4780")!.amount).toBeCloseTo(350, 2);
    expect(items.find((item) => item.code === "5560")!.kind).toBe("DEDUCTION");
    expect(items.find((item) => item.code === "5500")!.kind).toBe("DEDUCTION");

    // Data de caixa (20/12/2030) prevalece sobre a competência (01/2031).
    const output = parse(PAYSLIP_SYNTH_VACATION);
    expect(output.rows).toHaveLength(6);
    expect(output.rows.every((row) => row.date === "2030-12-20")).toBe(true);
    expect(
      output.rows
        .filter((row) => row.type === "INCOME")
        .reduce((acc, row) => acc + row.amount, 0),
    ).toBeCloseTo(4025, 2);
    expect(
      output.rows
        .filter((row) => row.type === "EXPENSE")
        .reduce((acc, row) => acc + row.amount, 0),
    ).toBeCloseTo(520, 2);
    expect(output.rows.some((row) => row.type === "TRANSFER")).toBe(false);
  });

  it("nunca soma bases/FGTS/INSS patronal como desconto em nenhum dos holerites sintéticos", () => {
    for (const text of Object.values(SYNTHETIC_PAYSLIP_FIXTURES)) {
      const p = meta(text);
      expect(p.items!.some((item) => BASE_OUTROS_CODES.includes(item.code))).toBe(false);
      const total = p.items!
        .filter((item) => item.kind === "DEDUCTION" || item.kind === "TRANSFER")
        .reduce((acc, item) => acc + item.amount, 0);
      expect(total).toBeCloseTo(p.deductionsTotal!, 2);
      const gross = p.items!
        .filter((item) => item.kind === "EARNING")
        .reduce((acc, item) => acc + item.amount, 0);
      expect(gross).toBeCloseTo(p.grossTotal!, 2);
      expect(p.grossTotal! - p.deductionsTotal!).toBeCloseTo(p.netTotal!, 2);
    }
  });

  it("repara mojibake CP850 antes de interpretar o holerite", () => {
    expect(repairMojibake("Sal├írio Base")).toBe("Salário Base");
    expect(repairMojibake("Adic Insalubridade M├®dio")).toBe("Adic Insalubridade Médio");
    expect(repairMojibake("REFER├èNCIA BCO")).toBe("REFERÊNCIA BCO");
    expect(repairMojibake("F├®rias Rec")).toBe("Férias Rec");
    expect(repairMojibake("Vale Refeit├│rio")).toBe("Vale Refeitório");
    expect(repairMojibake("VENCIMENTOS DESCONTOS L├ìQUIDO")).toBe("VENCIMENTOS DESCONTOS LÍQUIDO");
    // Idempotente em texto já corrigido.
    expect(repairMojibake("Salário Base — Férias — INSS")).toBe("Salário Base — Férias — INSS");

    const output = parse(PAYSLIP_SYNTH_SAMPLE);
    const p = output.metadata.payslip!;
    expect(p.referenceMonth).toBe("2030-07");
    expect(p.payDate).toBe("2030-07-30");
    expect(p.fgtsMonth).toBeCloseTo(403.2, 2);
    expect(p.items!.map((item) => item.description)).toContain("Salário Base");
    expect(p.items!.map((item) => item.description)).toContain("Adic Insalubridade Médio");
    expect(p.items!.map((item) => item.description)).toContain("Vale Refeitório");
    expect(output.rows.map((row) => row.description)).toContain("0010 Salário Base");
  });

  it("conta os dados pessoais descartados localmente no holerite", () => {
    expect(countPayslipPII(PAYSLIP_SYNTH_PRIMARY)).toBeGreaterThanOrEqual(5);
    expect(countPayslipPII(PAYSLIP_SYNTH_VACATION)).toBeGreaterThanOrEqual(1);
  });

  it("mantém compatibilidade com o parser legado de texto livre", () => {
    const output = parsePayslip({
      text: [
        "Salário base 5.000,00",
        "Adiantamento 1.000,00",
        "INSS 400",
        "IRRF 200",
        "Consignado 300",
        "Valor líquido 4.100,00",
      ].join("\n"),
      rows: [],
    });
    const p = output.metadata.payslip!;
    expect(p.baseSalary).toBeCloseTo(5000, 2);
    expect(p.netRealIncome).toBeCloseTo(5100, 2);
    expect(output.rows[0].direction).toBe("credit");
    expect(output.rows[0].type).toBe("INCOME");
  });
});

describe("dicionário de fundamentação legal trabalhista", () => {
  const expectations: Array<[string, string]> = [
    [
      "5560",
      "Contribuição Previdenciária Oficial obrigatória do empregado (Art. 195, II da CF/88 e Lei nº 8.212/1991), alíquota progressiva sobre o salário de contribuição.",
    ],
    [
      "5580",
      "Contribuição Previdenciária Oficial obrigatória do empregado (Art. 195, II da CF/88 e Lei nº 8.212/1991), alíquota progressiva sobre o salário de contribuição.",
    ],
    [
      "5500",
      "Imposto de Renda Retido na Fonte (Lei nº 7.713/1988 e Decreto nº 9.580/2018), retenção tributária obrigatória conforme tabela progressiva da Receita Federal.",
    ],
    [
      "7520",
      "Imposto de Renda Retido na Fonte (Lei nº 7.713/1988 e Decreto nº 9.580/2018), retenção tributária obrigatória conforme tabela progressiva da Receita Federal.",
    ],
    [
      "2821",
      "Compensação de adiantamento salarial já pago na quinzena (Art. 462 da CLT e Acordo/Convenção Coletiva); ajuste contábil de fluxo, não perda salarial.",
    ],
    [
      "0240",
      "Empréstimo Consignado em Folha / Crédito do Trabalhador (Lei nº 10.820/2003), desconto autorizado limitado à margem consignável legal de até 35%.",
    ],
    [
      "3323",
      "Plano de saúde de dependentes e coparticipação (Art. 462 da CLT, Súmula 342 do TST e normas da ANS), mediante autorização prévia.",
    ],
    [
      "3540",
      "Plano de saúde de dependentes e coparticipação (Art. 462 da CLT, Súmula 342 do TST e normas da ANS), mediante autorização prévia.",
    ],
    [
      "5616",
      "Participação subsidiada no Programa de Alimentação do Trabalhador — PAT (Lei nº 6.321/1976, Decreto nº 10.854/2021 e Art. 458, § 2º, III da CLT), sem natureza salarial.",
    ],
    [
      "5610",
      "Participação subsidiada no Programa de Alimentação do Trabalhador — PAT (Lei nº 6.321/1976, Decreto nº 10.854/2021 e Art. 458, § 2º, III da CLT), sem natureza salarial.",
    ],
    [
      "1806",
      "Adicional legal de grau médio — 20% por exposição a agentes insalubres (Arts. 189 e 192 da CLT e NR-15).",
    ],
    [
      "2760",
      "Remuneração de férias (Arts. 129 e 142 da CLT), terço constitucional (Art. 7º, XVII da CF/88) e abono pecuniário de 1/3 (Art. 143 da CLT).",
    ],
    [
      "0590",
      "Remuneração de férias (Arts. 129 e 142 da CLT), terço constitucional (Art. 7º, XVII da CF/88) e abono pecuniário de 1/3 (Art. 143 da CLT).",
    ],
    [
      "2730",
      "Remuneração de férias (Arts. 129 e 142 da CLT), terço constitucional (Art. 7º, XVII da CF/88) e abono pecuniário de 1/3 (Art. 143 da CLT).",
    ],
    [
      "4780",
      "Remuneração de férias (Arts. 129 e 142 da CLT), terço constitucional (Art. 7º, XVII da CF/88) e abono pecuniário de 1/3 (Art. 143 da CLT).",
    ],
    [
      "0040",
      "PLR conforme acordo coletivo/comissão paritária (Art. 7º, XI da CF/88 e Lei nº 10.101/2000), isenta de encargos trabalhistas e tributada exclusivamente na fonte.",
    ],
  ];

  it("associa cada código à explicação legal exata", () => {
    for (const [code, expected] of expectations) {
      const law = getLaborLawForRubric({ code, description: "" });
      expect(law, `código ${code}`).toBeTruthy();
      expect(law!.explanation).toBe(expected);
    }
    const unknown = getLaborLawForRubric({ code: "9999", description: "Rubrica genérica" });
    expect(unknown).toBeNull();
  });

  it("identifica rubricas pela descrição quando o código não é conhecido", () => {
    expect(getLaborLawForRubric({ description: "INSS de Férias" })?.key).toBe("INSS");
    expect(getLaborLawForRubric({ description: "IR Retido" })?.key).toBe("IRRF");
    expect(getLaborLawForRubric({ description: "Adiantamento salarial" })?.key).toBe("ADVANCE");
    expect(getLaborLawForRubric({ description: "Vale Alimentação" })?.key).toBe("FOOD");
    expect(getLaborLawForRubric({ description: "Participação Lucros ou Resultados" })?.key).toBe(
      "PLR",
    );
  });
});

describe("forma de pagamento (paymentMethod)", () => {
  it("infere por tipo de documento e descrição do extrato", () => {
    expect(inferPaymentMethod({ documentType: "PAYSLIP", description: "0010 Salário Base" })).toBe(
      "PAYROLL",
    );
    expect(
      inferPaymentMethod({ documentType: "CREDIT_CARD", description: "UBER TRIP" }),
    ).toBe("CREDIT_CARD");
    expect(
      inferPaymentMethod({ documentType: "BANK_STATEMENT", description: "PIX ENVIADO MERCADO" }),
    ).toBe("PIX");
    expect(
      inferPaymentMethod({ documentType: "BANK_STATEMENT", description: "TED RECEBIDA [PESSOA REMOVIDA]" }),
    ).toBe("TED_DOC");
    expect(
      inferPaymentMethod({ documentType: "BANK_STATEMENT", description: "DOC RECEBIDO EMPRESA" }),
    ).toBe("TED_DOC");
    expect(
      inferPaymentMethod({
        documentType: "BANK_STATEMENT",
        description: "SEGURO BANCARIO DEBITO AUTOMATICO",
      }),
    ).toBe("AUTO_DEBIT");
    expect(
      inferPaymentMethod({ documentType: "BANK_STATEMENT", description: "PAGAMENTO BOLETO ENEL" }),
    ).toBe("BOLETO");
    expect(
      inferPaymentMethod({ documentType: "BANK_STATEMENT", description: "PAGAMENTO DE FATURA CARTAO ITAU" }),
    ).toBe("BOLETO");
    expect(
      inferPaymentMethod({ documentType: "BANK_STATEMENT", description: "COMPRA DÉBITO ANTONIATHAIS" }),
    ).toBe("DEBIT_CARD");
    expect(
      inferPaymentMethod({ documentType: "BANK_STATEMENT", description: "SAQUE CAIXA ELETRONICO" }),
    ).toBe("CASH");
    expect(
      inferPaymentMethod({ documentType: "BANK_STATEMENT", description: "SAIDA APLICACAO COFRINHOS" }),
    ).toBe("OTHER");
  });

  it("valida paymentMethod nos schemas estritos", () => {
    expect(
      transactionSchema.safeParse({
        description: "Padaria",
        amount: 12,
        paymentMethod: "PIX",
      }).success,
    ).toBe(true);
    expect(
      transactionSchema.safeParse({
        description: "Padaria",
        amount: 12,
        paymentMethod: "BITCOIN",
      }).success,
    ).toBe(false);
    expect(
      importMetadataSchema.safeParse({ payslip: { netRealIncome: 100, extra: "x" } }).success,
    ).toBe(false);
  });

});

describe("schema estrito de metadata de holerite", () => {
  it("aceita o metadata sintético e rejeita campos/contratos crus", () => {
    const p = meta(PAYSLIP_SYNTH_PRIMARY);
    const payload = {
      payslip: {
        ...p,
        items: p.items,
        loans: p.loans,
      },
    };
    const parsed = importMetadataSchema.safeParse(payload);
    expect(parsed.success).toBe(true);
    const batch = importBatchSchema.safeParse({
      source: "PDF",
      documentType: "PAYSLIP",
      metadata: payload,
      rows: parse(PAYSLIP_SYNTH_PRIMARY).rows.map((row) => ({
        date: row.date,
        description: row.description,
        amount: row.amount,
        type: row.type,
        categorySlug: row.categorySlug,
        isReimbursable: false,
        paymentMethod: row.paymentMethod,
        reconciliationKind: null,
        source: "PDF",
      })),
    });
    expect(batch.success).toBe(true);
    if (batch.success) {
      expect(batch.data.rows).toHaveLength(9);
    }

    // Contrato completo ou campos desconhecidos são rejeitados.
    expect(
      importMetadataSchema.safeParse({
        payslip: { ...p, contract: "SYNTH-0001" },
      }).success,
    ).toBe(false);
    expect(
      importMetadataSchema.safeParse({
        payslip: {
          ...p,
          loans: [{ ...(p.loans![0] as object), contract: "SYNTH-0001" }],
        },
      }).success,
    ).toBe(false);
  });
});

describe("persistência de holerites, substituição e consignados", () => {
  beforeEach(async () => {
    if (!isDemoMode()) return;
    await resetDemo();
  });

  it("substitui provisório por definitivo sem duplicar lançamentos e ignora provisório posterior", async () => {
    if (!isDemoMode()) return;
    const id = await demoUserId();

    const provisional = await importPayslip(id, {
      metadata: meta(PAYSLIP_SYNTH_PROVISIONAL),
      source: "PDF",
    });
    expect(provisional.imported).toBe(7);
    expect(provisional.payslipId).toBeTruthy();
    expect(provisional.replacedProvisional).toBe(false);
    expect(await getPayslips(id)).toHaveLength(1);
    let payslip = await getLatestPayslip(id);
    expect(payslip!.isProvisional).toBe(true);
    expect(payslip!.netTotal).toBeCloseTo(3734.1, 2);
    let txs = (await getTransactions(id)).filter((tx) => tx.payslipId === provisional.payslipId);
    expect(txs).toHaveLength(7);

    // Reimportar o mesmo provisório é idempotente.
    const again = await importPayslip(id, {
      metadata: meta(PAYSLIP_SYNTH_PROVISIONAL),
      source: "PDF",
    });
    expect(again.payslipId).toBe(provisional.payslipId);
    expect(again.replacedProvisional).toBe(false);
    txs = (await getTransactions(id)).filter((tx) => tx.payslipId === provisional.payslipId);
    expect(txs).toHaveLength(7);

    // Definitivo da mesma competência/tipo substitui o provisório.
    const definitive = await importPayslip(id, {
      metadata: meta(PAYSLIP_SYNTH_DEFINITIVE),
      source: "PDF",
    });
    expect(definitive.replacedProvisional).toBe(true);
    expect(definitive.payslipId).toBe(provisional.payslipId);
    expect(definitive.imported).toBe(9);
    expect(await getPayslips(id)).toHaveLength(1);
    payslip = await getLatestPayslip(id);
    expect(payslip!.isProvisional).toBe(false);
    expect(payslip!.netTotal).toBeCloseTo(1571.7, 2);
    expect(payslip!.items).toHaveLength(9);
    txs = (await getTransactions(id)).filter((tx) => tx.payslipId === provisional.payslipId);
    expect(txs).toHaveLength(9);
    expect(txs.reduce((acc, tx) => acc + (tx.type === "INCOME" ? tx.amount : 0), 0)).toBeCloseTo(
      5040,
      2,
    );

    // Provisório importado depois não sobrescreve o definitivo.
    const ignored = await importPayslip(id, {
      metadata: meta(PAYSLIP_SYNTH_PROVISIONAL),
      source: "PDF",
    });
    expect(ignored.keptDefinitive).toBe(true);
    expect(ignored.imported).toBe(0);
    payslip = await getLatestPayslip(id);
    expect(payslip!.isProvisional).toBe(false);
    expect(payslip!.netTotal).toBeCloseTo(1571.7, 2);
    txs = (await getTransactions(id)).filter((tx) => tx.payslipId === provisional.payslipId);
    expect(txs).toHaveLength(9);
  });

  it("lança todas as rubricas na data de pagamento e separa competência (férias 01/2031 paga em 20/12/2030)", async () => {
    if (!isDemoMode()) return;
    const id = await demoUserId();
    const result = await importPayslip(id, {
      metadata: meta(PAYSLIP_SYNTH_VACATION),
      source: "PDF",
    });
    expect(result.imported).toBe(6);
    const payslip = await getLatestPayslip(id);
    expect(payslip!.referenceMonth).toBe("2031-01");
    expect(payslip!.payDate.slice(0, 10)).toBe("2030-12-20");
    expect(payslip!.kind).toBe("VACATION");
    expect(payslip!.isProvisional).toBe(true);

    const txs = (await getTransactions(id)).filter((tx) => tx.payslipId === result.payslipId);
    expect(txs).toHaveLength(6);
    expect(txs.every((tx) => tx.occurredAt.slice(0, 10) === "2030-12-20")).toBe(true);
    expect(txs.every((tx) => tx.paymentMethod === "PAYROLL")).toBe(true);
    expect(txs.filter((tx) => tx.type === "INCOME")).toHaveLength(4);
    expect(txs.filter((tx) => tx.type === "EXPENSE")).toHaveLength(2);
    expect(txs.filter((tx) => tx.type === "INCOME").every((tx) => tx.category?.slug === "salario")).toBe(true);
    expect(
      txs.filter((tx) => tx.type === "INCOME").reduce((acc, tx) => acc + tx.amount, 0),
    ).toBeCloseTo(4025, 2);
    expect(
      txs.filter((tx) => tx.type === "EXPENSE").reduce((acc, tx) => acc + tx.amount, 0),
    ).toBeCloseTo(520, 2);
    expect(txs.some((tx) => tx.description === "2760 Férias Rec")).toBe(true);
  });

  it("preserva o saldo do consignado com Valor devedor sintético e encerra contratos antigos (999 → 777)", async () => {
    if (!isDemoMode()) return;
    const id = await demoUserId();
    const state = await getDemoState();
    const refOld1 = payslipContractRef("900000000001");
    const refOld2 = payslipContractRef("900000000002");
    const refNew = payslipContractRef("900000000003");

    await importPayslip(id, { metadata: meta(PAYSLIP_SYNTH_PRIMARY), source: "PDF" });
    let active = (await getDebts(id)).filter((debt) => debt.kind === "PAYROLL_LOAN");
    expect(active).toHaveLength(2);
    const old1 = active.find((debt) => debt.externalRef === refOld1)!;
    const old2 = active.find((debt) => debt.externalRef === refOld2)!;
    expect(old1.installmentAmount).toBeCloseTo(190, 2);
    expect(old2.installmentAmount).toBeCloseTo(230, 2);
    // O saldo informado no rodapé sintético prevalece sobre a estimativa.
    expect(old1.outstandingBalance).toBeCloseTo(1234.56, 2);
    expect(old2.outstandingBalance).toBeCloseTo(2345.67, 2);

    for (const text of [PAYSLIP_SYNTH_PLR, PAYSLIP_SYNTH_VARIATION_A, PAYSLIP_SYNTH_VARIATION_B]) {
      const res = await importPayslip(id, { metadata: meta(text), source: "PDF" });
      expect(res.loansClosed).toBe(0);
      expect(res.loansCreated).toBe(0);
      active = (await getDebts(id)).filter((debt) => debt.kind === "PAYROLL_LOAN");
      expect(active).toHaveLength(2);
    }

    // O mês sintético seguinte deixa de listar 999/900000000001 e 999/900000000002 e passa a listar 777/900000000003.
    const nov = await importPayslip(id, { metadata: meta(PAYSLIP_SYNTH_NEW_LOAN), source: "PDF" });
    expect(nov.loansCreated).toBe(1);
    expect(nov.loansClosed).toBe(2);
    active = (await getDebts(id)).filter((debt) => debt.kind === "PAYROLL_LOAN");
    expect(active).toHaveLength(1);
    expect(active[0].externalRef).toBe(refNew);
    expect(active[0].name).toContain("777");
    expect(active[0].installmentAmount).toBeCloseTo(330, 2);
    const newBalance = active[0].outstandingBalance;
    expect(newBalance).toBeCloseTo(4089, 2);
    expect(state.debts.find((debt) => debt.externalRef === refOld1)?.isActive).toBe(false);
    expect(state.debts.find((debt) => debt.externalRef === refOld2)?.isActive).toBe(false);

    // O provisório seguinte repete apenas o 777 com o mesmo Valor devedor sintético: saldo permanece.
    const dez = await importPayslip(id, {
      metadata: meta(PAYSLIP_SYNTH_PROVISIONAL),
      source: "PDF",
    });
    expect(dez.loansUpdated).toBe(1);
    expect(dez.loansCreated).toBe(0);
    expect(dez.loansClosed).toBe(0);
    active = (await getDebts(id)).filter((debt) => debt.kind === "PAYROLL_LOAN");
    expect(active).toHaveLength(1);
    expect(active[0].externalRef).toBe(refNew);
    expect(active[0].outstandingBalance).toBeCloseTo(newBalance, 2);
    expect(active[0].payoffBalance).toBeCloseTo(newBalance, 2);

    // Folha de férias não tem tabela de consignados e não pode encerrar o contrato ativo.
    const ferias = await importPayslip(id, {
      metadata: meta(PAYSLIP_SYNTH_VACATION),
      source: "PDF",
    });
    expect(ferias.loansClosed).toBe(0);
    active = (await getDebts(id)).filter((debt) => debt.kind === "PAYROLL_LOAN");
    expect(active).toHaveLength(1);
    expect(active[0].externalRef).toBe(refNew);
    expect(active[0].outstandingBalance).toBeCloseTo(newBalance, 2);
  });

  it("estima 12 parcelas quando o Valor devedor vem ausente/zero, sem zerar o saldo", async () => {
    if (!isDemoMode()) return;
    const id = await demoUserId();
    const base = meta(PAYSLIP_SYNTH_PRIMARY);
    const zeroReported: PayslipMetadata = {
      ...base,
      loans: (base.loans ?? []).map((loan) => ({ ...loan, outstandingReported: 0 })),
    };
    await importPayslip(id, { metadata: zeroReported, source: "PDF" });
    const active = (await getDebts(id)).filter((debt) => debt.kind === "PAYROLL_LOAN");
    expect(active).toHaveLength(2);
    const old1 = active.find((debt) => debt.externalRef === payslipContractRef("900000000001"))!;
    const old2 = active.find((debt) => debt.externalRef === payslipContractRef("900000000002"))!;
    expect(old1.outstandingBalance).toBeCloseTo(190 * 12, 2);
    expect(old2.outstandingBalance).toBeCloseTo(230 * 12, 2);
    expect(old1.payoffBalance).toBeCloseTo(190 * 12, 2);
    expect(old2.payoffBalance).toBeCloseTo(230 * 12, 2);
  });

  it("substitui o provisório de férias da mesma competência/tipo pelo definitivo", async () => {
    if (!isDemoMode()) return;
    const id = await demoUserId();
    await importPayslip(id, { metadata: meta(PAYSLIP_SYNTH_VACATION), source: "PDF" });
    const before = (await getPayslips(id)).length;

    const definitiveMeta: PayslipMetadata = {
      ...meta(PAYSLIP_SYNTH_VACATION),
      isProvisional: false,
      netTotal: 3600,
    };
    const res = await importPayslip(id, { metadata: definitiveMeta, source: "PDF" });
    expect(res.replacedProvisional).toBe(true);
    expect(await getPayslips(id)).toHaveLength(before);
    const latest = await getLatestPayslip(id);
    expect(latest!.isProvisional).toBe(false);
    const txs = (await getTransactions(id)).filter((tx) => tx.payslipId === res.payslipId);
    expect(txs).toHaveLength(6);
  });
});

describe("reconciliação Holerite ↔ Extrato (TEDs salariais)", () => {
  beforeEach(async () => {
    if (!isDemoMode()) return;
    await resetDemo();
  });

  async function addBankIncome(
    id: string,
    description: string,
    amount: number,
    date: string,
    paymentMethod: "TED_DOC" | "PIX" | "OTHER" = "TED_DOC",
  ) {
    return createTransaction(id, {
      type: "INCOME",
      description,
      amount,
      occurredAt: `${date}T12:00:00.000Z`,
      source: "PDF",
      paymentMethod,
      categoryId: (await getDemoState()).categories.find((c) => c.slug === "salario")?.id ?? null,
    });
  }

  it("marca adiantamento, líquido e 13º (base 1301) do extrato como TRANSFER ao importar o holerite", async () => {
    if (!isDemoMode()) return;
    const id = await demoUserId();

    const advanceTED = await addBankIncome(id, "TED RECEBIDA [PESSOA REMOVIDA]", 2100, "2030-07-15");
    const netTED = await addBankIncome(id, "TED RECEBIDA [PESSOA REMOVIDA]", 1300.4, "2030-07-30");
    const bonus13TED = await addBankIncome(id, "TED RECEBIDA [PESSOA REMOVIDA]", 3150, "2030-11-13");
    const unrelated = await addBankIncome(id, "PIX RECEBIDO [PESSOA REMOVIDA]", 100, "2030-07-10", "PIX");
    const sameAmountOtherMonth = await addBankIncome(
      id,
      "TED RECEBIDA [PESSOA REMOVIDA]",
      1300.4,
      "2030-02-10",
    );

    await importPayslip(id, { metadata: meta(PAYSLIP_SYNTH_PRIMARY), source: "PDF" });
    const reconciledJul = await reconcilePayslipBankTransactions(id);
    expect(reconciledJul).toBe(2);

    let txs = await getTransactions(id);
    const byId = (txId: string) => txs.find((tx) => tx.id === txId)!;
    expect(byId(advanceTED.id).type).toBe("TRANSFER");
    expect(byId(netTED.id).type).toBe("TRANSFER");
    // O 13º pertence à competência seguinte e ainda não foi conciliado.
    expect(byId(bonus13TED.id).type).toBe("INCOME");
    expect(byId(unrelated.id).type).toBe("INCOME");
    // Fora da janela de 45 dias da data de pagamento, não concilia.
    expect(byId(sameAmountOtherMonth.id).type).toBe("INCOME");

    // Importar o mês do novo consignado concilia a 1ª parcela do 13º pela base 1301 (3.150,00).
    await importPayslip(id, { metadata: meta(PAYSLIP_SYNTH_NEW_LOAN), source: "PDF" });
    const reconciledNov = await reconcilePayslipBankTransactions(id);
    expect(reconciledNov).toBe(1);
    txs = await getTransactions(id);
    expect(txs.find((tx) => tx.id === bonus13TED.id)!.type).toBe("TRANSFER");
    expect(txs.find((tx) => tx.id === unrelated.id)!.type).toBe("INCOME");

    // Idempotente: uma nova execução não altera nada.
    expect(await reconcilePayslipBankTransactions(id)).toBe(0);
  });

  it("reconcilia quando o extrato é importado depois do holerite (líquido sintético de outubro/2030)", async () => {
    if (!isDemoMode()) return;
    const id = await demoUserId();
    await importPayslip(id, { metadata: meta(PAYSLIP_SYNTH_VARIATION_B), source: "PDF" });

    const netTED = await addBankIncome(id, "TED RECEBIDA [PESSOA REMOVIDA]", 1554.8, "2030-10-30");
    const advanceTED = await addBankIncome(id, "TED RECEBIDA [PESSOA REMOVIDA]", 2100, "2030-10-15");
    // Crédito de valor diferente não é conciliado.
    const mismatch = await addBankIncome(id, "TED RECEBIDA [PESSOA REMOVIDA]", 1555.8, "2030-10-30");

    const reconciled = await reconcilePayslipBankTransactions(id);
    expect(reconciled).toBe(2);
    const txs = await getTransactions(id);
    expect(txs.find((tx) => tx.id === netTED.id)!.type).toBe("TRANSFER");
    expect(txs.find((tx) => tx.id === advanceTED.id)!.type).toBe("TRANSFER");
    expect(txs.find((tx) => tx.id === mismatch.id)!.type).toBe("INCOME");
    // As rubricas do holerite continuam como INCOME (receita bruta), sem duplicar com a TED.
    const payslipIncomes = txs.filter(
      (tx) => tx.payslipId && tx.type === "INCOME",
    );
    expect(payslipIncomes).toHaveLength(2);
    expect(txs.filter((tx) => tx.type === "INCOME" && !tx.payslipId && tx.id !== mismatch.id)).toHaveLength(0);
  });
});

// Mantém o tipo DocumentMetadata referenciado para evitar import não utilizado.
const _typeCheck: DocumentMetadata["documentType"] = "PAYSLIP";
void _typeCheck;
