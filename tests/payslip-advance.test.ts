import { beforeEach, describe, expect, it } from "vitest";
import { getDemoState } from "@/lib/demo-store";
import {
  isAdvanceDescription,
  isAdvanceRubric,
  payslipClosureCheck,
  summarizePayslipItems,
} from "@/lib/finance/payslip";
import { parsePayslip } from "@/lib/import/payslip";
import {
  createTransaction,
  getLatestPayslip,
  getTransactions,
  importPayslip,
  isDemoMode,
  reconcilePayslipBankTransactions,
  resetFinancialData,
} from "@/lib/repository";
import { reconciliationBadge } from "@/lib/reconciliation-display";
import type { PayslipMetadata } from "@/lib/import/types";
import { PAYSLIP_SYNTH_PRIMARY } from "./fixtures/payslips";

const STRUCTURED_VARIANTS = `Demonstrativo de Pagamento
REFERÊNCIA
07/2030
DATA DE PAGAMENTO
30/07/2030 4.200,00/MÊS
CONTA QTDE VENCIMENTOS DESCONTOS
0010 Salário Base 4.200,00
2821 Adiantamento Quinzenal 1.050,00
2822 Adiant. Salarial 350,00
2823 Adiantamento 13º Salário 420,00
2824 ADIANT QUINZENAL 310,00
5560 INSS 462,00
----- BASE / OUTROS -----
5501 Base IR 4.200,00
VENCIMENTOS DESCONTOS LÍQUIDO
4.200,00 2.592,00 1.608,00`;

function primaryMeta(): PayslipMetadata {
  return parsePayslip({ text: PAYSLIP_SYNTH_PRIMARY, rows: [] }).metadata.payslip!;
}

async function demoUserId() {
  const state = await getDemoState();
  return state.users[0]!.id;
}

async function resetDemo() {
  const id = await demoUserId();
  await resetFinancialData(id);
  return id;
}

async function addBankCredit(
  id: string,
  input: {
    description: string;
    amount: number;
    date: string;
    paymentMethod: "PIX" | "TED_DOC" | "OTHER";
  },
) {
  const state = await getDemoState();
  return createTransaction(id, {
    type: "INCOME",
    description: input.description,
    amount: input.amount,
    occurredAt: `${input.date}T12:00:00.000Z`,
    paymentMethod: input.paymentMethod,
    source: "PDF",
    categoryId: state.categories.find((category) => category.slug === "salario")?.id ?? null,
  });
}

describe("adiantamento quinzenal no holerite (classificação e fechamento contábil)", () => {
  it("identifica códigos correlatos e variações de descrição normalizada", () => {
    expect(isAdvanceRubric({ code: "2821", description: "Adiant Quinzenal" })).toBe(true);
    expect(isAdvanceRubric({ code: "2824", description: "Rubrica qualquer" })).toBe(true);
    for (const description of [
      "Adiantamento Quinzenal",
      "Adiant. Quinzenal",
      "Adiant Quinzenal",
      "Adiantamento Salarial",
      "Adiantamento Salário",
      "Adiantamento 13º Salário",
      "Adiantamento Décimo Terceiro",
      "ADIANTAMENTO QUINZENAL",
    ]) {
      expect(isAdvanceDescription(description), description).toBe(true);
    }
    expect(isAdvanceDescription("INSS")).toBe(false);
    expect(isAdvanceDescription("Vale Refeitório")).toBe(false);
    expect(isAdvanceDescription("Adicional de Insalubridade")).toBe(false);
  });

  it("classifica 2821-2824 e variações textuais como TRANSFER (nunca EXPENSE) e valida o fechamento", () => {
    const output = parsePayslip({ text: STRUCTURED_VARIANTS, rows: [] });
    const p = output.metadata.payslip!;
    const items = p.items!;

    expect(items.find((item) => item.code === "0010")?.kind).toBe("EARNING");
    expect(items.find((item) => item.code === "5560")?.kind).toBe("DEDUCTION");
    for (const code of ["2821", "2822", "2823", "2824"]) {
      expect(items.find((item) => item.code === code)?.kind, code).toBe("TRANSFER");
    }
    const summary = summarizePayslipItems(items);
    expect(summary.effectiveDeductions).toBeCloseTo(462, 2);
    expect(summary.advanceTotal).toBeCloseTo(2130, 2);
    expect(p.grossTotal).toBeCloseTo(4200, 2);
    expect(p.netTotal).toBeCloseTo(1608, 2);
    expect(p.deductionsTotal).toBeCloseTo(2592, 2);
    expect(p.advance).toBeCloseTo(2130, 2);
    expect(
      payslipClosureCheck({
        grossTotal: p.grossTotal!,
        effectiveDeductions: summary.effectiveDeductions,
        advanceTotal: summary.advanceTotal,
        netTotal: p.netTotal!,
      }),
    ).toMatchObject({ balanced: true, expectedNet: 1608, difference: 0 });
    expect(output.warnings.join(" ")).not.toContain("Fechamento contábil divergente");

    // Linhas de fluxo: adiantamentos são TRANSFER; o único EXPENSE é o INSS.
    const transferRows = output.rows.filter((row) => row.type === "TRANSFER");
    expect(transferRows.map((row) => row.description.split(" ")[0]).sort()).toEqual([
      "2821",
      "2822",
      "2823",
      "2824",
    ]);
    const expenseRows = output.rows.filter((row) => row.type === "EXPENSE");
    expect(expenseRows).toHaveLength(1);
    expect(expenseRows[0].amount).toBeCloseTo(462, 2);
    expect(expenseRows.some((row) => /adiant/i.test(row.description))).toBe(false);
    expect(output.rows.filter((row) => row.type === "INCOME")).toHaveLength(1);
  });

  it("blinda o repositório: payload com adiantamento marcado como DEDUCTION é persistido como TRANSFER", async () => {
    if (!isDemoMode()) return;
    const id = await resetDemo();
    const meta = primaryMeta();
    const corrupted: PayslipMetadata = {
      ...meta,
      items: (meta.items ?? []).map((item) =>
        item.code === "2821" ? { ...item, kind: "DEDUCTION" as const } : item,
      ),
    };
    const result = await importPayslip(id, { metadata: corrupted, source: "PDF" });
    expect(result.transferImported).toBe(1);
    expect(result.expenseImported).toBe(6);

    const payslip = await getLatestPayslip(id);
    expect(payslip?.items.find((item) => item.code === "2821")?.kind).toBe("TRANSFER");
    const txs = (await getTransactions(id)).filter((tx) => tx.payslipId === result.payslipId);
    const advance = txs.find((tx) => tx.description.includes("2821"))!;
    expect(advance.type).toBe("TRANSFER");
    expect(advance.amount).toBeCloseTo(2100, 2);
    const expenseTotal = txs
      .filter((tx) => tx.type === "EXPENSE")
      .reduce((acc, tx) => acc + tx.amount, 0);
    expect(expenseTotal).toBeCloseTo(1639.6, 2);
    expect(txs.some((tx) => tx.type === "EXPENSE" && /adiant/i.test(tx.description))).toBe(false);
  });
});

describe("reconciliação do crédito salarial/adiantamento no extrato (PIX/TED)", () => {
  beforeEach(async () => {
    if (!isDemoMode()) return;
    await resetDemo();
  });

  it("holerite antes do extrato: converte créditos sanitizados do dia 15 e líquido com tolerância de R$ 0,05", async () => {
    if (!isDemoMode()) return;
    const id = await demoUserId();
    await importPayslip(id, { metadata: primaryMeta(), source: "PDF" });

    const advance = await addBankCredit(id, {
      description: "TED RECEBIDA - [CNPJ REMOVIDO]",
      amount: 2100.05, // 2.100,00 + R$ 0,05
      date: "2030-07-15",
      paymentMethod: "TED_DOC",
    });
    const net = await addBankCredit(id, {
      description: "PIX RECEBIDO - [CNPJ REMOVIDO]",
      amount: 1300.4,
      date: "2030-08-04", // +5 dias após o pagamento
      paymentMethod: "PIX",
    });
    const tooEarly = await addBankCredit(id, {
      description: "TED RECEBIDA - [CNPJ REMOVIDO]",
      amount: 2100,
      date: "2030-07-09", // -21 dias
      paymentMethod: "TED_DOC",
    });
    const tooLate = await addBankCredit(id, {
      description: "TED RECEBIDA - [CNPJ REMOVIDO]",
      amount: 1300.4,
      date: "2030-08-05", // +6 dias
      paymentMethod: "TED_DOC",
    });
    const outsideTolerance = await addBankCredit(id, {
      description: "TED RECEBIDA - [CNPJ REMOVIDO]",
      amount: 1301.4, // R$ 1,00 acima do líquido
      date: "2030-07-30",
      paymentMethod: "TED_DOC",
    });
    const wrongMethod = await addBankCredit(id, {
      description: "TED RECEBIDA - [CNPJ REMOVIDO]",
      amount: 1300.4,
      date: "2030-07-30",
      paymentMethod: "OTHER",
    });

    const converted = await reconcilePayslipBankTransactions(id);
    expect(converted).toBe(2);

    const txs = await getTransactions(id);
    const byId = (txId: string) => txs.find((tx) => tx.id === txId)!;
    expect(byId(advance.id).type).toBe("TRANSFER");
    expect(byId(net.id).type).toBe("TRANSFER");
    expect(reconciliationBadge(byId(advance.id))).toMatchObject({
      kind: "salary",
      label: "Adiantamento / Salário conciliado (Transferência — neutro)",
    });
    expect(reconciliationBadge(byId(net.id))?.kind).toBe("salary");
    expect(byId(advance.id).notes).toContain("Adiantamento / Salário conciliado");
    // Fora da janela, fora da tolerância ou forma de pagamento diferente: continuam INCOME.
    for (const txId of [tooEarly.id, tooLate.id, outsideTolerance.id, wrongMethod.id]) {
      expect(byId(txId).type, txId).toBe("INCOME");
    }

    // Sem duplicar INCOME: apenas as rubricas do holerite + créditos não conciliados.
    const payslipIncomes = txs.filter((tx) => tx.payslipId && tx.type === "INCOME");
    expect(payslipIncomes).toHaveLength(2);
    const externalIncomes = txs.filter((tx) => !tx.payslipId && tx.type === "INCOME");
    expect(externalIncomes.map((tx) => tx.id).sort()).toEqual(
      [tooEarly.id, tooLate.id, outsideTolerance.id, wrongMethod.id].sort(),
    );
    const externalIncomeTotal = externalIncomes.reduce((acc, tx) => acc + tx.amount, 0);
    expect(externalIncomeTotal).toBeCloseTo(2100 + 1300.4 + 1301.4 + 1300.4, 2);
    // Idempotente.
    expect(await reconcilePayslipBankTransactions(id)).toBe(0);
  });

  it("extrato antes do holerite: créditos de adiantamento e líquido são conciliados ao importar o holerite", async () => {
    if (!isDemoMode()) return;
    const id = await demoUserId();
    const advance = await addBankCredit(id, {
      description: "TED RECEBIDA - [CNPJ REMOVIDO]",
      amount: 2100,
      date: "2030-07-15",
      paymentMethod: "TED_DOC",
    });
    const net = await addBankCredit(id, {
      description: "PIX RECEBIDO - [CNPJ REMOVIDO]",
      amount: 1300.4,
      date: "2030-07-30",
      paymentMethod: "PIX",
    });

    await importPayslip(id, { metadata: primaryMeta(), source: "PDF" });
    const converted = await reconcilePayslipBankTransactions(id);
    expect(converted).toBe(2);
    const txs = await getTransactions(id);
    expect(txs.find((tx) => tx.id === advance.id)?.type).toBe("TRANSFER");
    expect(txs.find((tx) => tx.id === net.id)?.type).toBe("TRANSFER");
    // Apenas as 2 rubricas de vencimento do holerite permanecem como INCOME.
    const incomes = txs.filter((tx) => tx.type === "INCOME");
    expect(incomes).toHaveLength(2);
    expect(incomes.every((tx) => Boolean(tx.payslipId))).toBe(true);
    expect(incomes.reduce((acc, tx) => acc + tx.amount, 0)).toBeCloseTo(5040, 2);
  });

  it("concilia a rubrica de adiantamento do 13º mesmo sem base 1301", async () => {
    if (!isDemoMode()) return;
    const id = await demoUserId();
    const baseMeta = primaryMeta();
    const decimoAdvanceMeta: PayslipMetadata = {
      ...baseMeta,
      referenceMonth: "2030-11",
      referenceLabel: "11/2030",
      payDate: "2030-11-28",
      fgts13Base: null,
      items: [
        { code: "0010", description: "Salário Base", amount: 4200, quantity: null, kind: "EARNING" },
        {
          code: "2823",
          description: "Adiantamento 13º Salário",
          amount: 1050,
          quantity: null,
          kind: "TRANSFER",
        },
        { code: "5560", description: "INSS", amount: 462, quantity: null, kind: "DEDUCTION" },
      ],
      advance: 1050,
      grossTotal: 4200,
      deductionsTotal: 1512,
      netTotal: 2688,
    };
    await importPayslip(id, { metadata: decimoAdvanceMeta, source: "PDF" });
    const credit = await addBankCredit(id, {
      description: "PIX RECEBIDO - [CNPJ REMOVIDO]",
      amount: 1050,
      date: "2030-11-13",
      paymentMethod: "PIX",
    });
    expect(await reconcilePayslipBankTransactions(id)).toBe(1);
    const txs = await getTransactions(id);
    expect(txs.find((tx) => tx.id === credit.id)?.type).toBe("TRANSFER");
    const payslip = await getLatestPayslip(id);
    expect(payslip?.items.find((item) => item.code === "2823")?.kind).toBe("TRANSFER");
  });
});
