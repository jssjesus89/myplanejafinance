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
import { PAYSLIP_JUL_2026 } from "./fixtures/payslips";

const STRUCTURED_VARIANTS = `Demonstrativo de Pagamento
REFERÊNCIA
31/julho/2026
DATA DE PAGAMENTO
30/07/2026 5.929,94/MÊS
CONTA QTDE VENCIMENTOS DESCONTOS
0010 Salário Base 5.929,94
9001 Adiantamento Quinzenal 2.501,66
9002 Adiant. Salarial 100,00
9003 Adiantamento 13º Salário 50,00
9004 ADIANT QUINZENAL 10,00
5560 INSS 677,08
----- BASE / OUTROS -----
5501 Base IR 5.577,06
VENCIMENTOS DESCONTOS LÍQUIDO
5.929,94 3.338,74 2.591,20`;

function julMeta(): PayslipMetadata {
  return parsePayslip({ text: PAYSLIP_JUL_2026, rows: [] }).metadata.payslip!;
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
    expect(isAdvanceRubric({ code: "2822", description: "Rubrica qualquer" })).toBe(true);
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

  it("classifica 2821 e variações textuais como TRANSFER (nunca EXPENSE) e valida o fechamento", () => {
    const output = parsePayslip({ text: STRUCTURED_VARIANTS, rows: [] });
    const p = output.metadata.payslip!;
    const items = p.items!;

    expect(items.find((item) => item.code === "0010")?.kind).toBe("EARNING");
    expect(items.find((item) => item.code === "5560")?.kind).toBe("DEDUCTION");
    for (const code of ["9001", "9002", "9003", "9004"]) {
      expect(items.find((item) => item.code === code)?.kind, code).toBe("TRANSFER");
    }
    const summary = summarizePayslipItems(items);
    expect(summary.effectiveDeductions).toBeCloseTo(677.08, 2);
    expect(summary.advanceTotal).toBeCloseTo(2661.66, 2);
    expect(p.grossTotal).toBeCloseTo(5929.94, 2);
    expect(p.netTotal).toBeCloseTo(2591.2, 2);
    expect(p.deductionsTotal).toBeCloseTo(3338.74, 2);
    expect(p.advance).toBeCloseTo(2661.66, 2);
    expect(payslipClosureCheck({
      grossTotal: p.grossTotal!,
      effectiveDeductions: summary.effectiveDeductions,
      advanceTotal: summary.advanceTotal,
      netTotal: p.netTotal!,
    })).toMatchObject({ balanced: true, expectedNet: 2591.2, difference: 0 });
    expect(output.warnings.join(" ")).not.toContain("Fechamento contábil divergente");

    // Linhas de fluxo: adiantamentos são TRANSFER; o único EXPENSE é o INSS.
    const transferRows = output.rows.filter((row) => row.type === "TRANSFER");
    expect(transferRows.map((row) => row.description.split(" ")[0]).sort()).toEqual([
      "9001",
      "9002",
      "9003",
      "9004",
    ]);
    const expenseRows = output.rows.filter((row) => row.type === "EXPENSE");
    expect(expenseRows).toHaveLength(1);
    expect(expenseRows[0].amount).toBeCloseTo(677.08, 2);
    expect(expenseRows.some((row) => /adiant/i.test(row.description))).toBe(false);
    expect(output.rows.filter((row) => row.type === "INCOME")).toHaveLength(1);
  });

  it("blinda o repositório: payload com adiantamento marcado como DEDUCTION é persistido como TRANSFER", async () => {
    if (!isDemoMode()) return;
    const id = await resetDemo();
    const meta = julMeta();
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
    expect(advance.amount).toBeCloseTo(2501.66, 2);
    const expenseTotal = txs
      .filter((tx) => tx.type === "EXPENSE")
      .reduce((acc, tx) => acc + tx.amount, 0);
    expect(expenseTotal).toBeCloseTo(2848.08, 2);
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
    await importPayslip(id, { metadata: julMeta(), source: "PDF" });

    const advance = await addBankCredit(id, {
      description: "TED RECEBIDA - [CNPJ REMOVIDO]",
      amount: 2501.71, // 2.501,66 + R$ 0,05
      date: "2026-07-15",
      paymentMethod: "TED_DOC",
    });
    const net = await addBankCredit(id, {
      description: "PIX RECEBIDO - [CNPJ REMOVIDO]",
      amount: 904.35, // 904,40 - R$ 0,05 (fora da janela normal, mas +5 dias é permitido)
      date: "2026-08-04",
      paymentMethod: "PIX",
    });
    const tooEarly = await addBankCredit(id, {
      description: "TED RECEBIDA - [CNPJ REMOVIDO]",
      amount: 904.4,
      date: "2026-07-09", // -21 dias
      paymentMethod: "TED_DOC",
    });
    const tooLate = await addBankCredit(id, {
      description: "TED RECEBIDA - [CNPJ REMOVIDO]",
      amount: 2501.66,
      date: "2026-08-05", // +6 dias
      paymentMethod: "TED_DOC",
    });
    const outsideTolerance = await addBankCredit(id, {
      description: "TED RECEBIDA - [CNPJ REMOVIDO]",
      amount: 904.46, // 0,06 acima do líquido
      date: "2026-07-30",
      paymentMethod: "TED_DOC",
    });
    const wrongMethod = await addBankCredit(id, {
      description: "TED RECEBIDA - [CNPJ REMOVIDO]",
      amount: 904.4,
      date: "2026-07-30",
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
    expect(externalIncomeTotal).toBeCloseTo(904.4 + 2501.66 + 904.46 + 904.4, 2);
    // Idempotente.
    expect(await reconcilePayslipBankTransactions(id)).toBe(0);
  });

  it("extrato antes do holerite: créditos de adiantamento e líquido são conciliados ao importar o holerite", async () => {
    if (!isDemoMode()) return;
    const id = await demoUserId();
    const advance = await addBankCredit(id, {
      description: "TED RECEBIDA - [CNPJ REMOVIDO]",
      amount: 2501.66,
      date: "2026-07-15",
      paymentMethod: "TED_DOC",
    });
    const net = await addBankCredit(id, {
      description: "PIX RECEBIDO - [CNPJ REMOVIDO]",
      amount: 904.4,
      date: "2026-07-30",
      paymentMethod: "PIX",
    });

    await importPayslip(id, { metadata: julMeta(), source: "PDF" });
    const converted = await reconcilePayslipBankTransactions(id);
    expect(converted).toBe(2);
    const txs = await getTransactions(id);
    expect(txs.find((tx) => tx.id === advance.id)?.type).toBe("TRANSFER");
    expect(txs.find((tx) => tx.id === net.id)?.type).toBe("TRANSFER");
    // Apenas as 2 rubricas de vencimento do holerite permanecem como INCOME.
    const incomes = txs.filter((tx) => tx.type === "INCOME");
    expect(incomes).toHaveLength(2);
    expect(incomes.every((tx) => Boolean(tx.payslipId))).toBe(true);
    expect(incomes.reduce((acc, tx) => acc + tx.amount, 0)).toBeCloseTo(6254.14, 2);
  });

  it("concilia a rubrica de adiantamento do 13º mesmo sem base 1301", async () => {
    if (!isDemoMode()) return;
    const id = await demoUserId();
    const baseMeta = julMeta();
    const decimoAdvanceMeta: PayslipMetadata = {
      ...baseMeta,
      referenceMonth: "2026-11",
      referenceLabel: "11/2026",
      payDate: "2026-11-28",
      fgts13Base: null,
      items: [
        { code: "0010", description: "Salário Base", amount: 5929.94, quantity: null, kind: "EARNING" },
        {
          code: "2822",
          description: "Adiantamento 13º Salário",
          amount: 1500,
          quantity: null,
          kind: "TRANSFER",
        },
        { code: "5560", description: "INSS", amount: 677.08, quantity: null, kind: "DEDUCTION" },
      ],
      advance: 1500,
      grossTotal: 5929.94,
      deductionsTotal: 2177.08,
      netTotal: 3752.86,
    };
    await importPayslip(id, { metadata: decimoAdvanceMeta, source: "PDF" });
    const credit = await addBankCredit(id, {
      description: "PIX RECEBIDO - [CNPJ REMOVIDO]",
      amount: 1500,
      date: "2026-11-13",
      paymentMethod: "PIX",
    });
    expect(await reconcilePayslipBankTransactions(id)).toBe(1);
    const txs = await getTransactions(id);
    expect(txs.find((tx) => tx.id === credit.id)?.type).toBe("TRANSFER");
    const payslip = await getLatestPayslip(id);
    expect(payslip?.items.find((item) => item.code === "2822")?.kind).toBe("TRANSFER");
  });
});
