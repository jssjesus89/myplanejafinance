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
  PAYSLIP_AGO_2026,
  PAYSLIP_DEZ_2026_DEFINITIVE,
  PAYSLIP_DEZ_2026_PROVISIONAL,
  PAYSLIP_FERIAS_2027_PROVISIONAL,
  PAYSLIP_JUL_2026,
  PAYSLIP_MOJIBAKE_SAMPLE,
  PAYSLIP_NOV_2026,
  PAYSLIP_OUT_2026,
  PAYSLIP_SET_2026,
  REAL_PAYSLIP_FIXTURES,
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

describe("parser de holerites reais (Jul–Dez/2026 + Férias Jan/2027)", () => {
  it("extrai vencimentos, descontos e consignados de Julho/2026", () => {
    const output = parse(PAYSLIP_JUL_2026);
    const p = output.metadata.payslip!;

    expect(p.isProvisional).toBe(false);
    expect(p.kind).toBe("MONTHLY");
    expect(p.referenceMonth).toBe("2026-07");
    expect(p.referenceLabel).toBe("07/2026");
    expect(p.payDate).toBe("2026-07-30");
    expect(p.grossTotal).toBeCloseTo(6254.14, 2);
    expect(p.deductionsTotal).toBeCloseTo(5349.74, 2);
    expect(p.netTotal).toBeCloseTo(904.4, 2);
    expect(p.netRealIncome).toBeCloseTo(3406.06, 2);

    expect(p.baseSalary).toBeCloseTo(5929.94, 2);
    expect(p.advance).toBeCloseTo(2501.66, 2);
    expect(p.inss).toBeCloseTo(677.08, 2);
    expect(p.irrf).toBeCloseTo(479.05, 2);
    expect(p.payrollLoans).toBeCloseTo(1147.15, 2);

    // FGTS e bases são apenas informativos.
    expect(p.fgtsMonth).toBeCloseTo(500.33, 2);
    expect(p.fgtsBase).toBeCloseTo(6254.14, 2);
    expect(p.inssBase).toBeCloseTo(6254.14, 2);
    expect(p.irBase).toBeCloseTo(5577.06, 2);

    const items = p.items!;
    expect(items).toHaveLength(9);
    const codes = items.map((item) => item.code);
    expect(codes).toEqual([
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
    // BASE / OUTROS nunca entram como rubricas/descontos.
    expect(codes.some((code) => BASE_OUTROS_CODES.includes(code))).toBe(false);

    const salary = items.find((item) => item.code === "0010")!;
    expect(salary.kind).toBe("EARNING");
    expect(salary.amount).toBeCloseTo(5929.94, 2);
    expect(salary.quantity).toBe(200);
    expect(items.find((item) => item.code === "1806")!.kind).toBe("EARNING");
    expect(items.find((item) => item.code === "1806")!.amount).toBeCloseTo(324.2, 2);

    const advance = items.find((item) => item.code === "2821")!;
    expect(advance.kind).toBe("TRANSFER");
    expect(advance.amount).toBeCloseTo(2501.66, 2);

    const refeitorio = items.find((item) => item.code === "5610")!;
    expect(refeitorio.kind).toBe("DEDUCTION");
    expect(refeitorio.amount).toBeCloseTo(2.76, 2);
    expect(refeitorio.quantity).toBeCloseTo(0.02, 4);

    const earningsSum = items
      .filter((item) => item.kind === "EARNING")
      .reduce((acc, item) => acc + item.amount, 0);
    expect(earningsSum).toBeCloseTo(6254.14, 2);
    const deductionsSum = items
      .filter((item) => item.kind === "DEDUCTION" || item.kind === "TRANSFER")
      .reduce((acc, item) => acc + item.amount, 0);
    expect(deductionsSum).toBeCloseTo(5349.74, 2);

    // Tabela de consignados: banco + hash estável, nunca o contrato completo.
    expect(p.loans).toEqual([
      {
        bank: "908",
        contractRef: payslipContractRef("679591306"),
        totalAmount: 619.91,
        discountedAmount: 619.91,
        outstandingReported: 0,
      },
      {
        bank: "908",
        contractRef: payslipContractRef("682371919"),
        totalAmount: 527.24,
        discountedAmount: 527.24,
        outstandingReported: 0,
      },
    ]);
    expect(JSON.stringify(p)).not.toContain("679591306");
    expect(JSON.stringify(p)).not.toContain("682371919");

    // Linhas do fluxo de caixa: todas na DATA DE PAGAMENTO.
    expect(output.rows).toHaveLength(9);
    expect(output.rows.every((row) => row.date === "2026-07-30")).toBe(true);
    expect(output.rows.every((row) => row.paymentMethod === "PAYROLL")).toBe(true);
    const incomeRows = output.rows.filter((row) => row.type === "INCOME");
    expect(incomeRows).toHaveLength(2);
    expect(incomeRows.every((row) => row.direction === "credit")).toBe(true);
    expect(incomeRows.every((row) => row.categorySlug === "salario")).toBe(true);
    expect(incomeRows.map((row) => row.description)).toContain("0010 Salário Base");
    const transferRow = output.rows.find((row) => row.type === "TRANSFER")!;
    expect(transferRow.description).toBe("2821 Adiant Quinzenal");
    expect(transferRow.amount).toBeCloseTo(2501.66, 2);
    expect(transferRow.kind).toBe("TRANSFER");
    const expenseRows = output.rows.filter((row) => row.type === "EXPENSE");
    expect(expenseRows).toHaveLength(6);
    expect(expenseRows.reduce((acc, row) => acc + row.amount, 0)).toBeCloseTo(2848.08, 2);
  });

  it("extrai PLR, coparticipação e bases de Agosto/2026", () => {
    const p = meta(PAYSLIP_AGO_2026);
    expect(p.referenceMonth).toBe("2026-08");
    expect(p.payDate).toBe("2026-08-28");
    expect(p.grossTotal).toBeCloseTo(9929.14, 2);
    expect(p.deductionsTotal).toBeCloseTo(5381.74, 2);
    expect(p.netTotal).toBeCloseTo(4547.4, 2);
    const plr = p.items!.find((item) => item.code === "0040")!;
    expect(plr.kind).toBe("EARNING");
    expect(plr.description).toBe("Participação Lucros ou Resultados");
    expect(plr.amount).toBeCloseTo(3675, 2);
    const copartic = p.items!.find((item) => item.code === "3540")!;
    expect(copartic.kind).toBe("DEDUCTION");
    expect(copartic.amount).toBeCloseTo(34.76, 2);
    // 5551 Base IR Part Lucros é base informativa, não desconto.
    expect(p.items!.some((item) => item.code === "5551")).toBe(false);
    expect(p.irBase).toBeCloseTo(5577.06, 2);
  });

  it("extrai Setembro e Outubro/2026 com pequenas variações de rubricas", () => {
    const set = meta(PAYSLIP_SET_2026);
    expect(set.referenceMonth).toBe("2026-09");
    expect(set.payDate).toBe("2026-09-30");
    expect(set.grossTotal).toBeCloseTo(6254.14, 2);
    expect(set.deductionsTotal).toBeCloseTo(5376.36, 2);
    expect(set.netTotal).toBeCloseTo(877.78, 2);
    expect(set.items!.find((item) => item.code === "3540")!.amount).toBeCloseTo(28, 2);
    expect(set.items!.find((item) => item.code === "5610")!.amount).toBeCloseTo(1.38, 2);
    expect(set.items!.find((item) => item.code === "5610")!.quantity).toBeCloseTo(0.01, 4);

    const out = meta(PAYSLIP_OUT_2026);
    expect(out.referenceMonth).toBe("2026-10");
    expect(out.payDate).toBe("2026-10-30");
    expect(out.grossTotal).toBeCloseTo(6254.14, 2);
    expect(out.deductionsTotal).toBeCloseTo(5376.63, 2);
    expect(out.netTotal).toBeCloseTo(877.51, 2);
    expect(out.items!.find((item) => item.code === "3323")!.amount).toBeCloseTo(533.69, 2);
    expect(out.items!.some((item) => item.code === "3540")).toBe(false);
    expect(out.items!.some((item) => item.code === "5610")).toBe(false);
  });

  it("extrai Novembro/2026 com novo consignado (341) e base do 13º (1301/1331)", () => {
    const p = meta(PAYSLIP_NOV_2026);
    expect(p.referenceMonth).toBe("2026-11");
    expect(p.payDate).toBe("2026-11-30");
    expect(p.grossTotal).toBeCloseTo(6254.14, 2);
    expect(p.deductionsTotal).toBeCloseTo(4936.98, 2);
    expect(p.netTotal).toBeCloseTo(1317.16, 2);
    expect(p.payrollLoans).toBeCloseTo(637.15, 2);
    expect(p.fgtsMonth).toBeCloseTo(500.33, 2);
    expect(p.fgts13).toBeCloseTo(250.16, 2);
    expect(p.fgts13Base).toBeCloseTo(3127.07, 2);
    expect(p.inssBase).toBeCloseTo(6254.14, 2);
    expect(p.irBase).toBeCloseTo(5577.06, 2);
    expect(p.loans).toEqual([
      {
        bank: "341",
        contractRef: payslipContractRef("3331183768"),
        totalAmount: 637.15,
        discountedAmount: 637.15,
        outstandingReported: 0,
      },
    ]);
    // 1331 FGTS 13º e 1301 Base FGTS 13º não são descontos.
    expect(p.items!.some((item) => ["1301", "1331"].includes(item.code))).toBe(false);
  });

  it("identifica Dezembro/2026 provisório e Férias Jan/2027 provisório", () => {
    const dez = meta(PAYSLIP_DEZ_2026_PROVISIONAL);
    expect(dez.isProvisional).toBe(true);
    expect(dez.kind).toBe("MONTHLY");
    expect(dez.referenceMonth).toBe("2026-12");
    expect(dez.payDate).toBe("2026-12-30");
    expect(dez.grossTotal).toBeCloseTo(6254.14, 2);
    expect(dez.deductionsTotal).toBeCloseTo(2364.97, 2);
    expect(dez.netTotal).toBeCloseTo(3889.17, 2);
    expect(dez.advance).toBeNull();
    expect(dez.items!.some((item) => item.code === "2821")).toBe(false);
    expect(dez.loans![0].bank).toBe("341");

    const ferias = meta(PAYSLIP_FERIAS_2027_PROVISIONAL);
    expect(ferias.isProvisional).toBe(true);
    expect(ferias.kind).toBe("VACATION");
    expect(ferias.referenceMonth).toBe("2027-01");
    expect(ferias.referenceLabel).toBe("01/2027");
    expect(ferias.payDate).toBe("2026-12-30");
    expect(ferias.grossTotal).toBeCloseTo(8338.85, 2);
    expect(ferias.deductionsTotal).toBeCloseTo(1078.06, 2);
    expect(ferias.netTotal).toBeCloseTo(7260.79, 2);
    expect(ferias.inssBase).toBeCloseTo(5559.24, 2);
    expect(ferias.irBase).toBeCloseTo(5646.94, 2);
    expect(ferias.inss).toBeCloseTo(579.79, 2);
    expect(ferias.irrf).toBeCloseTo(498.27, 2);
    expect(ferias.loans).toEqual([]);

    const items = ferias.items!;
    expect(items.map((item) => item.code)).toEqual([
      "0590",
      "2730",
      "2760",
      "4780",
      "5580",
      "7520",
    ]);
    const feriasItem = items.find((item) => item.code === "2760")!;
    expect(feriasItem.description).toBe("Férias Rec");
    expect(feriasItem.amount).toBeCloseTo(4169.43, 2);
    expect(feriasItem.quantity).toBe(20);
    expect(feriasItem.kind).toBe("EARNING");
    const abonoItem = items.find((item) => item.code === "2730")!;
    expect(abonoItem.amount).toBeCloseTo(2084.71, 2);
    expect(abonoItem.quantity).toBe(10);
    expect(items.find((item) => item.code === "0590")!.amount).toBeCloseTo(1389.81, 2);
    expect(items.find((item) => item.code === "4780")!.amount).toBeCloseTo(694.9, 2);
    expect(items.find((item) => item.code === "5580")!.kind).toBe("DEDUCTION");
    expect(items.find((item) => item.code === "7520")!.kind).toBe("DEDUCTION");

    // Data de caixa (30/12/2026) prevalece sobre a competência (01/2027).
    const output = parse(PAYSLIP_FERIAS_2027_PROVISIONAL);
    expect(output.rows).toHaveLength(6);
    expect(output.rows.every((row) => row.date === "2026-12-30")).toBe(true);
    expect(
      output.rows
        .filter((row) => row.type === "INCOME")
        .reduce((acc, row) => acc + row.amount, 0),
    ).toBeCloseTo(8338.85, 2);
    expect(
      output.rows
        .filter((row) => row.type === "EXPENSE")
        .reduce((acc, row) => acc + row.amount, 0),
    ).toBeCloseTo(1078.06, 2);
    expect(output.rows.some((row) => row.type === "TRANSFER")).toBe(false);
  });

  it("nunca soma bases/FGTS/INSS patronal como desconto em nenhum dos 7 holerites", () => {
    for (const text of Object.values(REAL_PAYSLIP_FIXTURES)) {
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

    const output = parse(PAYSLIP_MOJIBAKE_SAMPLE);
    const p = output.metadata.payslip!;
    expect(p.referenceMonth).toBe("2026-07");
    expect(p.payDate).toBe("2026-07-30");
    expect(p.fgtsMonth).toBeCloseTo(500.33, 2);
    expect(p.items!.map((item) => item.description)).toContain("Salário Base");
    expect(p.items!.map((item) => item.description)).toContain("Adic Insalubridade Médio");
    expect(p.items!.map((item) => item.description)).toContain("Vale Refeitório");
    expect(output.rows.map((row) => row.description)).toContain("0010 Salário Base");
  });

  it("conta os dados pessoais descartados localmente no holerite", () => {
    expect(countPayslipPII(PAYSLIP_JUL_2026)).toBeGreaterThanOrEqual(5);
    expect(countPayslipPII(PAYSLIP_FERIAS_2027_PROVISIONAL)).toBeGreaterThanOrEqual(1);
  });

  it("mantém compatibilidade com o parser legado de texto livre", () => {
    const output = parsePayslip({
      text: [
        "Salário base 5.000,00",
        "Adiantamento 2.000,00",
        "INSS 500,00",
        "IRRF 300,00",
        "Consignado 400,00",
        "Valor líquido 3.800,00",
      ].join("\n"),
      rows: [],
    });
    const p = output.metadata.payslip!;
    expect(p.baseSalary).toBeCloseTo(5000, 2);
    expect(p.netRealIncome).toBeCloseTo(5800, 2);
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

  it("aceita o metadata estruturado do holerite real e rejeita campos/contratos crus", () => {
    const p = meta(PAYSLIP_JUL_2026);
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
      rows: parse(PAYSLIP_JUL_2026).rows.map((row) => ({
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
        payslip: { ...p, contract: "679591306" },
      }).success,
    ).toBe(false);
    expect(
      importMetadataSchema.safeParse({
        payslip: {
          ...p,
          loans: [{ ...(p.loans![0] as object), contract: "679591306" }],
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
      metadata: meta(PAYSLIP_DEZ_2026_PROVISIONAL),
      source: "PDF",
    });
    expect(provisional.imported).toBe(7);
    expect(provisional.payslipId).toBeTruthy();
    expect(provisional.replacedProvisional).toBe(false);
    expect(await getPayslips(id)).toHaveLength(1);
    let payslip = await getLatestPayslip(id);
    expect(payslip!.isProvisional).toBe(true);
    expect(payslip!.netTotal).toBeCloseTo(3889.17, 2);
    let txs = (await getTransactions(id)).filter((tx) => tx.payslipId === provisional.payslipId);
    expect(txs).toHaveLength(7);

    // Reimportar o mesmo provisório é idempotente.
    const again = await importPayslip(id, {
      metadata: meta(PAYSLIP_DEZ_2026_PROVISIONAL),
      source: "PDF",
    });
    expect(again.payslipId).toBe(provisional.payslipId);
    expect(again.replacedProvisional).toBe(false);
    txs = (await getTransactions(id)).filter((tx) => tx.payslipId === provisional.payslipId);
    expect(txs).toHaveLength(7);

    // Definitivo da mesma competência/tipo substitui o provisório.
    const definitive = await importPayslip(id, {
      metadata: meta(PAYSLIP_DEZ_2026_DEFINITIVE),
      source: "PDF",
    });
    expect(definitive.replacedProvisional).toBe(true);
    expect(definitive.payslipId).toBe(provisional.payslipId);
    expect(definitive.imported).toBe(9);
    expect(await getPayslips(id)).toHaveLength(1);
    payslip = await getLatestPayslip(id);
    expect(payslip!.isProvisional).toBe(false);
    expect(payslip!.netTotal).toBeCloseTo(1359.51, 2);
    expect(payslip!.items).toHaveLength(9);
    txs = (await getTransactions(id)).filter((tx) => tx.payslipId === provisional.payslipId);
    expect(txs).toHaveLength(9);
    expect(txs.reduce((acc, tx) => acc + (tx.type === "INCOME" ? tx.amount : 0), 0)).toBeCloseTo(
      6254.14,
      2,
    );

    // Provisório importado depois não sobrescreve o definitivo.
    const ignored = await importPayslip(id, {
      metadata: meta(PAYSLIP_DEZ_2026_PROVISIONAL),
      source: "PDF",
    });
    expect(ignored.keptDefinitive).toBe(true);
    expect(ignored.imported).toBe(0);
    payslip = await getLatestPayslip(id);
    expect(payslip!.isProvisional).toBe(false);
    expect(payslip!.netTotal).toBeCloseTo(1359.51, 2);
    txs = (await getTransactions(id)).filter((tx) => tx.payslipId === provisional.payslipId);
    expect(txs).toHaveLength(9);
  });

  it("lança todas as rubricas na data de pagamento e separa competência (Férias 01/2027 paga em 30/12/2026)", async () => {
    if (!isDemoMode()) return;
    const id = await demoUserId();
    const result = await importPayslip(id, {
      metadata: meta(PAYSLIP_FERIAS_2027_PROVISIONAL),
      source: "PDF",
    });
    expect(result.imported).toBe(6);
    const payslip = await getLatestPayslip(id);
    expect(payslip!.referenceMonth).toBe("2027-01");
    expect(payslip!.payDate.slice(0, 10)).toBe("2026-12-30");
    expect(payslip!.kind).toBe("VACATION");
    expect(payslip!.isProvisional).toBe(true);

    const txs = (await getTransactions(id)).filter((tx) => tx.payslipId === result.payslipId);
    expect(txs).toHaveLength(6);
    expect(txs.every((tx) => tx.occurredAt.slice(0, 10) === "2026-12-30")).toBe(true);
    expect(txs.every((tx) => tx.paymentMethod === "PAYROLL")).toBe(true);
    expect(txs.filter((tx) => tx.type === "INCOME")).toHaveLength(4);
    expect(txs.filter((tx) => tx.type === "EXPENSE")).toHaveLength(2);
    expect(txs.filter((tx) => tx.type === "INCOME").every((tx) => tx.category?.slug === "salario")).toBe(true);
    expect(
      txs.filter((tx) => tx.type === "INCOME").reduce((acc, tx) => acc + tx.amount, 0),
    ).toBeCloseTo(8338.85, 2);
    expect(
      txs.filter((tx) => tx.type === "EXPENSE").reduce((acc, tx) => acc + tx.amount, 0),
    ).toBeCloseTo(1078.06, 2);
    expect(txs.some((tx) => tx.description === "2760 Férias Rec")).toBe(true);
  });

  it("preserva o saldo do consignado com Valor devedor 0,00 e encerra contratos antigos (908 → 341)", async () => {
    if (!isDemoMode()) return;
    const id = await demoUserId();
    const state = await getDemoState();
    const refOld1 = payslipContractRef("679591306");
    const refOld2 = payslipContractRef("682371919");
    const refNew = payslipContractRef("3331183768");

    await importPayslip(id, { metadata: meta(PAYSLIP_JUL_2026), source: "PDF" });
    let active = (await getDebts(id)).filter((debt) => debt.kind === "PAYROLL_LOAN");
    expect(active).toHaveLength(2);
    const old1 = active.find((debt) => debt.externalRef === refOld1)!;
    const old2 = active.find((debt) => debt.externalRef === refOld2)!;
    expect(old1.installmentAmount).toBeCloseTo(619.91, 2);
    expect(old2.installmentAmount).toBeCloseTo(527.24, 2);
    // "Valor devedor 0,00" nunca zera o saldo total de quitação.
    expect(old1.outstandingBalance).toBeCloseTo(619.91 * 12, 2);
    expect(old2.outstandingBalance).toBeCloseTo(527.24 * 12, 2);

    for (const text of [PAYSLIP_AGO_2026, PAYSLIP_SET_2026, PAYSLIP_OUT_2026]) {
      const res = await importPayslip(id, { metadata: meta(text), source: "PDF" });
      expect(res.loansClosed).toBe(0);
      expect(res.loansCreated).toBe(0);
      active = (await getDebts(id)).filter((debt) => debt.kind === "PAYROLL_LOAN");
      expect(active).toHaveLength(2);
    }

    // Novembro deixa de listar 908/679591306 e 908/682371919 e passa a listar 341/3331183768.
    const nov = await importPayslip(id, { metadata: meta(PAYSLIP_NOV_2026), source: "PDF" });
    expect(nov.loansCreated).toBe(1);
    expect(nov.loansClosed).toBe(2);
    active = (await getDebts(id)).filter((debt) => debt.kind === "PAYROLL_LOAN");
    expect(active).toHaveLength(1);
    expect(active[0].externalRef).toBe(refNew);
    expect(active[0].name).toContain("341");
    expect(active[0].installmentAmount).toBeCloseTo(637.15, 2);
    const newBalance = active[0].outstandingBalance;
    expect(newBalance).toBeCloseTo(637.15 * 12, 2);
    expect(state.debts.find((debt) => debt.externalRef === refOld1)?.isActive).toBe(false);
    expect(state.debts.find((debt) => debt.externalRef === refOld2)?.isActive).toBe(false);

    // Dezembro (provisório) repete apenas o 341 com Valor devedor 0,00: saldo permanece.
    const dez = await importPayslip(id, {
      metadata: meta(PAYSLIP_DEZ_2026_PROVISIONAL),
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
      metadata: meta(PAYSLIP_FERIAS_2027_PROVISIONAL),
      source: "PDF",
    });
    expect(ferias.loansClosed).toBe(0);
    active = (await getDebts(id)).filter((debt) => debt.kind === "PAYROLL_LOAN");
    expect(active).toHaveLength(1);
    expect(active[0].externalRef).toBe(refNew);
    expect(active[0].outstandingBalance).toBeCloseTo(newBalance, 2);
  });

  it("substitui o provisório de férias da mesma competência/tipo pelo definitivo", async () => {
    if (!isDemoMode()) return;
    const id = await demoUserId();
    await importPayslip(id, { metadata: meta(PAYSLIP_FERIAS_2027_PROVISIONAL), source: "PDF" });
    const before = (await getPayslips(id)).length;

    const definitiveMeta: PayslipMetadata = {
      ...meta(PAYSLIP_FERIAS_2027_PROVISIONAL),
      isProvisional: false,
      netTotal: 7260.79,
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

    const advanceTED = await addBankIncome(id, "TED RECEBIDA [PESSOA REMOVIDA]", 2501.66, "2026-07-15");
    const netTED = await addBankIncome(id, "TED RECEBIDA [PESSOA REMOVIDA]", 904.4, "2026-07-30");
    const bonus13TED = await addBankIncome(id, "TED RECEBIDA [PESSOA REMOVIDA]", 3127.07, "2026-11-13");
    const unrelated = await addBankIncome(id, "PIX RECEBIDO [PESSOA REMOVIDA]", 100, "2026-07-10", "PIX");
    const sameAmountOtherMonth = await addBankIncome(
      id,
      "TED RECEBIDA [PESSOA REMOVIDA]",
      904.4,
      "2026-02-10",
    );

    await importPayslip(id, { metadata: meta(PAYSLIP_JUL_2026), source: "PDF" });
    const reconciledJul = await reconcilePayslipBankTransactions(id);
    expect(reconciledJul).toBe(2);

    let txs = await getTransactions(id);
    const byId = (txId: string) => txs.find((tx) => tx.id === txId)!;
    expect(byId(advanceTED.id).type).toBe("TRANSFER");
    expect(byId(netTED.id).type).toBe("TRANSFER");
    // O 13º pertence à competência de Novembro e ainda não foi conciliado.
    expect(byId(bonus13TED.id).type).toBe("INCOME");
    expect(byId(unrelated.id).type).toBe("INCOME");
    // Fora da janela de 45 dias da data de pagamento, não concilia.
    expect(byId(sameAmountOtherMonth.id).type).toBe("INCOME");

    // Importar Novembro concilia a 1ª parcela do 13º pela base 1301 (3.127,07).
    await importPayslip(id, { metadata: meta(PAYSLIP_NOV_2026), source: "PDF" });
    const reconciledNov = await reconcilePayslipBankTransactions(id);
    expect(reconciledNov).toBe(1);
    txs = await getTransactions(id);
    expect(txs.find((tx) => tx.id === bonus13TED.id)!.type).toBe("TRANSFER");
    expect(txs.find((tx) => tx.id === unrelated.id)!.type).toBe("INCOME");

    // Idempotente: uma nova execução não altera nada.
    expect(await reconcilePayslipBankTransactions(id)).toBe(0);
  });

  it("reconcilia quando o extrato é importado depois do holerite (líquido de Outubro/2026)", async () => {
    if (!isDemoMode()) return;
    const id = await demoUserId();
    await importPayslip(id, { metadata: meta(PAYSLIP_OUT_2026), source: "PDF" });

    const netTED = await addBankIncome(id, "TED RECEBIDA [PESSOA REMOVIDA]", 877.51, "2026-10-30");
    const advanceTED = await addBankIncome(id, "TED RECEBIDA [PESSOA REMOVIDA]", 2501.66, "2026-10-15");
    // Crédito de valor diferente não é conciliado.
    const mismatch = await addBankIncome(id, "TED RECEBIDA [PESSOA REMOVIDA]", 877.4, "2026-10-30");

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
