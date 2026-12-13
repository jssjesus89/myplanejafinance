import { describe, expect, it } from "vitest";
import { getDemoState } from "@/lib/demo-store";
import {
  createInvestment,
  deleteInvestment,
  getInvestments,
  isDemoMode,
  resetFinancialData,
  updateInvestment,
} from "@/lib/repository";
import { investmentSchema, resetFinancialSchema, investmentUpdateSchema } from "@/lib/validators";

describe("reset seguro dos dados financeiros", () => {
  it("valida senha e confirmação ZERAR", () => {
    expect(resetFinancialSchema.safeParse({ password: "x", confirmation: "ZERAR" }).success).toBe(true);
    expect(resetFinancialSchema.safeParse({ password: "x", confirmation: "APAGAR" }).success).toBe(false);
    expect(
      resetFinancialSchema.safeParse({ password: "x", confirmation: "ZERAR", extra: 1 }).success,
    ).toBe(false);
  });

  it("zera somente dados financeiros e preserva conta/categorias", async () => {
    if (!isDemoMode()) return;
    const state = await getDemoState();
    const userId = state.users[0]?.id;
    expect(userId).toBeTruthy();

    const categoriesBefore = state.categories.length;
    const usersBefore = state.users.length;
    expect(state.transactions.length).toBeGreaterThan(0);
    expect(state.debts.length).toBeGreaterThan(0);

    const counts = await resetFinancialData(userId!);
    expect(counts.transactions).toBeGreaterThan(0);
    expect(counts.debts).toBeGreaterThan(0);
    expect(counts.accounts).toBeGreaterThanOrEqual(0);

    expect(state.transactions).toHaveLength(0);
    expect(state.debts).toHaveLength(0);
    expect(state.recurring).toHaveLength(0);
    expect(state.importBatches).toHaveLength(0);
    expect(state.investments).toHaveLength(0);
    expect(state.monthlySnapshots).toHaveLength(0);
    expect(state.refundPockets.get(userId!)).toBe(0);
    expect(state.accounts.every((account) => account.balance === 0)).toBe(true);
    expect(state.categories).toHaveLength(categoriesBefore);
    expect(state.users).toHaveLength(usersBefore);
  });

  it("é idempotente na segunda execução", async () => {
    if (!isDemoMode()) return;
    const state = await getDemoState();
    const userId = state.users[0]!.id;
    const counts = await resetFinancialData(userId);
    expect(counts.transactions).toBe(0);
    expect(counts.debts).toBe(0);
    expect(counts.investments).toBe(0);
    expect(counts.snapshots).toBe(0);
    expect(counts.accounts).toBe(0);
  });
});

describe("CRUD de investimentos", () => {
  it("valida o schema estrito", () => {
    expect(
      investmentSchema.safeParse({
        name: "Tesouro Selic",
        kind: "TESOURO",
        principal: 1000,
        currentValue: 1100,
      }).success,
    ).toBe(true);
    expect(
      investmentSchema.safeParse({
        name: "Tesouro Selic",
        kind: "TESOURO",
        principal: 1000,
        currentValue: 1100,
        extra: "x",
      }).success,
    ).toBe(false);
    expect(investmentUpdateSchema.safeParse({ currentValue: 1200 }).success).toBe(true);
  });

  it("cria, atualiza e remove posições no modo demo", async () => {
    if (!isDemoMode()) return;
    const state = await getDemoState();
    const userId = state.users[0]!.id;

    const created = await createInvestment(userId, {
      name: "CDB teste",
      kind: "CDB",
      principal: 5_000,
      currentValue: 5_200,
      monthlyContribution: 200,
    });
    expect(created.id).toBeTruthy();
    expect(created.currentValue).toBe(5_200);

    const listed = await getInvestments(userId);
    expect(listed.some((investment) => investment.id === created.id)).toBe(true);

    const updated = await updateInvestment(userId, created.id, { currentValue: 5_500 });
    expect(updated?.currentValue).toBe(5_500);

    const removed = await deleteInvestment(userId, created.id);
    expect(removed).toBe(true);
    const after = await getInvestments(userId);
    expect(after.some((investment) => investment.id === created.id)).toBe(false);
  });
});
