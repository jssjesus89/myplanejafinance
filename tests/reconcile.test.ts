import { describe, expect, it } from "vitest";
import { applyReconciliation, detectReconciliation, type ReconciliableDebt } from "@/lib/import/reconcile";

const debt = (overrides: Partial<ReconciliableDebt>): ReconciliableDebt => ({
  id: "d1",
  name: "Dívida",
  kind: "OTHER",
  installmentAmount: null,
  isActive: true,
  ...overrides,
});

describe("reconciliação anti-duplicidade", () => {
  const debts: ReconciliableDebt[] = [
    debt({ id: "card-1", name: "Cartão Platinum", kind: "CREDIT_CARD" }),
    debt({ id: "car-1", name: "Financiamento Corolla", kind: "VEHICLE", installmentAmount: 500 }),
    debt({ id: "loan-1", name: "Consignado Banco X", kind: "PAYROLL_LOAN", installmentAmount: 320 }),
  ];

  it("vincula pagamento de fatura a dívida de cartão existente", () => {
    const result = detectReconciliation(
      { description: "PAGAMENTO FATURA CARTAO DE CREDITO", amount: 1800 },
      debts,
    );
    expect(result?.kind).toBe("CARD_PAYMENT");
    expect(result?.debtId).toBe("card-1");
  });

  it("vincula parcela de financiamento pelo valor", () => {
    const result = detectReconciliation(
      { description: "Parcela financiamento", amount: 500 },
      debts,
    );
    expect(result?.kind).toBe("LOAN_INSTALLMENT");
    expect(result?.debtId).toBe("car-1");
  });

  it("vincula parcela pelo nome quando o valor varia", () => {
    const result = detectReconciliation(
      { description: "Parcela Financiamento Corolla", amount: 540 },
      debts,
    );
    expect(result?.kind).toBe("LOAN_INSTALLMENT");
    expect(result?.debtId).toBe("car-1");
  });

  it("não reconcilia lançamentos comuns", () => {
    expect(detectReconciliation({ description: "Padaria Central", amount: 20 }, debts)).toBeNull();
  });

  it("ignora dívidas inativas", () => {
    const inactive = [debt({ id: "card-off", kind: "CREDIT_CARD", isActive: false })];
    expect(
      detectReconciliation({ description: "Pagamento fatura cartão", amount: 100 }, inactive),
    ).toBeNull();
  });

  it("aplica a reconciliação em lote", () => {
    const rows = applyReconciliation(
      [
        { description: "Pagamento fatura cartão", amount: 1800 },
        { description: "Mercado", amount: 200 },
      ],
      debts,
    );
    expect(rows[0].reconciliation?.kind).toBe("CARD_PAYMENT");
    expect(rows[1].reconciliation).toBeNull();
  });
});
