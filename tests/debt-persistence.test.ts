import { describe, expect, it } from "vitest";
import { getDemoState } from "@/lib/demo-store";
import {
  createDebt,
  getDebts,
  isDemoMode,
  updateDebt,
} from "@/lib/repository";
import { importBatchSchema, importContractSchema } from "@/lib/validators";

const contract = {
  mode: "CREATE" as const,
  name: "Financiamento imobiliário importado",
  kind: "REAL_ESTATE" as const,
  outstandingBalance: 180_250,
  payoffBalance: 180_250,
  onTimeBalance: 214_800,
  installmentAmount: 1_710,
  monthlyRate: 0.0091,
  totalInstallments: 240,
  paidInstallments: 72,
  amortizationSystem: "SAC" as const,
  cetMonthly: 0.0091,
  cetAnnual: 0.1147,
};

describe("persistência de contratos importados", () => {
  it("valida o contrato com Zod estrito", () => {
    expect(importContractSchema.safeParse(contract).success).toBe(true);
    expect(
      importContractSchema.safeParse({ ...contract, observacao: "texto livre" }).success,
    ).toBe(false);
    expect(
      importContractSchema.safeParse({ ...contract, mode: "UPDATE" }).success,
    ).toBe(false);
  });

  it("aceita contratos no lote de importação", () => {
    const parsed = importBatchSchema.safeParse({
      source: "PDF",
      documentType: "FINANCING_REAL_ESTATE",
      contracts: [contract],
      rows: [
        {
          date: "2026-01-12",
          description: "Parcela financiamento",
          amount: 1710,
          type: "EXPENSE",
          source: "PDF",
        },
      ],
    });
    expect(parsed.success).toBe(true);
  });

  it("cria e atualiza dívida no modo demo", async () => {
    if (!isDemoMode()) return;
    const state = await getDemoState();
    const userId = state.users[0]?.id;
    expect(userId).toBeTruthy();

    const created = await createDebt(userId, contract);
    expect(created.id).toBeTruthy();
    expect(created.cetMonthly).toBeCloseTo(0.0091, 6);
    expect(created.amortizationSystem).toBe("SAC");

    const listed = await getDebts(userId);
    expect(listed.some((debt) => debt.id === created.id)).toBe(true);

    const updated = await updateDebt(userId, created.id, {
      outstandingBalance: 175_000,
      paidInstallments: 73,
    });
    expect(updated?.outstandingBalance).toBe(175_000);
    expect(updated?.paidInstallments).toBe(73);

    const foreign = await updateDebt("user-inexistente", created.id, { name: "Outro" });
    expect(foreign).toBeNull();
  });
});
