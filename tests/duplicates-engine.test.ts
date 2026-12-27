import { describe, expect, it } from "vitest";
import {
  civilDateUTC,
  detectDuplicateGroups,
  detectIntraBatchDuplicates,
  evaluateDuplicatePair,
  findDuplicateMatches,
  isGenericSanitizedDescription,
  isIntraBatchDuplicateForRow,
  moneyToCents,
  pairKey,
  recommendKeepCandidate,
  summarizeDuplicateGroups,
  type DuplicateCandidate,
} from "@/lib/transactions/duplicates";

function cand(
  overrides: Partial<DuplicateCandidate> & { id: string },
): DuplicateCandidate {
  return {
    type: "EXPENSE",
    description: "DEBITO PRESTACAO HAB",
    amount: 1183.26,
    occurredAt: "2026-12-18T12:00:00.000Z",
    accountId: "acc-conta-01",
    accountAlias: "Conta 01",
    categoryId: "cat-pagamento-casa",
    categoryName: "Pagamento Casa",
    categorySlug: "pagamento-casa",
    categoryIsDefault: true,
    paymentMethod: "AUTO_DEBIT",
    scope: "PERSONAL",
    isReimbursable: false,
    reimbursementStatus: "NONE",
    source: "PDF",
    statementId: null,
    payslipId: null,
    transferGroupId: null,
    manualTypeOverride: false,
    manuallyEdited: false,
    installmentCurrent: null,
    installmentTotal: null,
    referenceMonth: null,
    cleanFingerprint: "cae85f35f6a32c5fb2908de618f0caf1",
    createdAt: "2026-12-20T09:17:38.397Z",
    updatedAt: "2026-12-20T09:17:38.397Z",
    ...overrides,
  };
}

describe("motor puro de duplicidades — centavos e data civil UTC", () => {
  it("opera em centavos inteiros e normaliza data civil em UTC (fuso -03:00 × UTC)", () => {
    expect(moneyToCents(1183.26)).toBe(118326);
    expect(moneyToCents("1183.26")).toBe(118326);
    expect(moneyToCents("0.1") + moneyToCents("0.2")).toBe(30);
    expect(moneyToCents(1183.2600000001)).toBe(118326);

    // 18/12 22:30 em -03:00 já é 19/12 01:30 em UTC.
    expect(civilDateUTC("2026-12-18T22:30:00-03:00")).toBe("2026-12-19");
    expect(civilDateUTC("2026-12-19T01:30:00.000Z")).toBe("2026-12-19");
    expect(civilDateUTC("2026-12-18T12:00:00.000Z")).toBe("2026-12-18");
    expect(civilDateUTC(new Date("2026-12-18T12:00:00.000Z"))).toBe("2026-12-18");
    expect(civilDateUTC("2026-12-18")).toBe("2026-12-18");

    // Mesma data civil UTC (mesmo instante em fusos diferentes) => HIGH na mesma conta.
    const sameInstantA = cand({ id: "a", occurredAt: "2026-12-18T22:30:00-03:00" });
    const sameInstantB = cand({ id: "b", occurredAt: "2026-12-19T01:30:00.000Z" });
    expect(evaluateDuplicatePair(sameInstantA, sameInstantB)).toMatchObject({
      confidence: "HIGH",
      institutionRule: "EXACT_SAME_ACCOUNT",
    });

    // Mesma data "de parede" no Brasil, mas dias civis UTC diferentes => não é duplicidade.
    const localDayA = cand({ id: "local-a", occurredAt: "2026-12-18T22:30:00-03:00" });
    const localDayB = cand({ id: "local-b", occurredAt: "2026-12-18T12:00:00.000Z" });
    expect(evaluateDuplicatePair(localDayA, localDayB)).toBeNull();

    // Diferença de 1 centavo nunca é duplicidade (sem tolerância flutuante).
    expect(
      evaluateDuplicatePair(cand({ id: "c1", amount: 1183.26 }), cand({ id: "c2", amount: 1183.27 })),
    ).toBeNull();
    expect(
      evaluateDuplicatePair(cand({ id: "c3", amount: 0.3 }), cand({ id: "c4", amount: 0.30000000000000004 })),
    ).toMatchObject({ confidence: "HIGH" });
  });

  it("classifica HIGH na mesma conta com descrição normalizada e MEDIUM com descrição divergente", () => {
    const a = cand({ id: "a", description: "DEBITO PRESTACAO HAB" });
    const b = cand({ id: "b", description: "  Débito   Prestação Hab  " });
    expect(evaluateDuplicatePair(a, b)).toEqual({
      aId: "a",
      bId: "b",
      confidence: "HIGH",
      institutionRule: "EXACT_SAME_ACCOUNT",
      reasons: ["SAME_DATE_AMOUNT_ACCOUNT_DESCRIPTION"],
      sameDescription: true,
    });

    // Mesma conta/data/valor com descrição divergente (ex.: truncada/OCR) => MEDIUM.
    const c = cand({ id: "c", description: "DEBITO PRESTACAO" });
    expect(evaluateDuplicatePair(a, c)).toMatchObject({
      confidence: "MEDIUM",
      institutionRule: "EXACT_SAME_ACCOUNT",
      reasons: ["SAME_DATE_AMOUNT_DIFFERENT_DESCRIPTION"],
      sameDescription: false,
    });

    // Tipo diferente nunca é duplicidade.
    expect(evaluateDuplicatePair(a, cand({ id: "d", type: "REFUND" }))).toBeNull();
    // Data diferente nunca é duplicidade.
    expect(
      evaluateDuplicatePair(a, cand({ id: "e", occurredAt: "2026-12-19T12:00:00.000Z" })),
    ).toBeNull();
  });

  it("contas diferentes preenchidas nunca bloqueiam por padrão; revisão humana vê como MEDIUM", () => {
    const a = cand({ id: "a", accountId: "acc-1", accountAlias: "Conta 01" });
    const b = cand({ id: "b", accountId: "acc-2", accountAlias: "Conta 02" });

    expect(evaluateDuplicatePair(a, b)).toBeNull();
    expect(findDuplicateMatches(a, [b])).toBeNull();
    expect(detectDuplicateGroups([a, b])).toEqual([]);

    expect(evaluateDuplicatePair(a, b, { includeCrossAccountIdentical: true })).toMatchObject({
      confidence: "MEDIUM",
      institutionRule: "DIFFERENT_ACCOUNT_IDENTICAL",
      reasons: ["DIFFERENT_ACCOUNT_IDENTICAL"],
    });

    const found = findDuplicateMatches(a, [b], { includeCrossAccountIdentical: true });
    expect(found?.confidence).toBe("MEDIUM");
    expect(found?.matches).toHaveLength(1);
    expect(found?.matches[0]!.institutionRule).toBe("DIFFERENT_ACCOUNT_IDENTICAL");

    const groups = detectDuplicateGroups([a, b], { includeCrossAccountIdentical: true });
    expect(groups).toHaveLength(1);
    expect(groups[0]).toMatchObject({
      confidence: "MEDIUM",
      institutionRule: "DIFFERENT_ACCOUNT_IDENTICAL",
      isCrossAccount: true,
      potentialDuplicateCountCents: 118326,
    });
    expect(summarizeDuplicateGroups(groups)).toEqual({
      totalGroups: 1,
      highCount: 0,
      mediumCount: 1,
      sanitizedCollisionCount: 0,
      potentialDoubleCountCents: 118326,
    });

    // Descrição divergente ou placeholder genérico entre contas diferentes fica de fora.
    expect(
      evaluateDuplicatePair(
        a,
        cand({ id: "b2", accountId: "acc-2", description: "ALUGUEL" }),
        { includeCrossAccountIdentical: true },
      ),
    ).toBeNull();
    expect(
      evaluateDuplicatePair(
        cand({ id: "pix-a", description: "PIX ENVIADO [PESSOA REMOVIDA]" }),
        cand({
          id: "pix-b",
          accountId: "acc-2",
          description: "PIX ENVIADO [PESSOA REMOVIDA]",
        }),
        { includeCrossAccountIdentical: true },
      ),
    ).toBeNull();
  });

  it("legado/sem conta (accountId null) é sempre MEDIUM, nunca HIGH", () => {
    const filled = cand({ id: "filled", accountId: "acc-1" });
    const legacy = cand({ id: "legacy", accountId: null, accountAlias: null });

    expect(evaluateDuplicatePair(filled, legacy)).toMatchObject({
      confidence: "MEDIUM",
      institutionRule: "LEGACY_OR_UNASSIGNED_ACCOUNT",
      reasons: ["LEGACY_OR_UNASSIGNED_ACCOUNT", "SAME_DATE_AMOUNT_ACCOUNT_DESCRIPTION"],
    });
    expect(
      evaluateDuplicatePair(
        cand({ id: "n1", accountId: null }),
        cand({ id: "n2", accountId: null }),
      ),
    ).toMatchObject({
      confidence: "MEDIUM",
      institutionRule: "LEGACY_OR_UNASSIGNED_ACCOUNT",
    });

    const groups = detectDuplicateGroups([filled, legacy]);
    expect(groups).toHaveLength(1);
    expect(groups[0]).toMatchObject({
      confidence: "MEDIUM",
      institutionRule: "LEGACY_OR_UNASSIGNED_ACCOUNT",
    });
  });

  it("reconhece placeholders sanitizados genéricos e os classifica como LOW_SANITIZED_COLLISION", () => {
    expect(isGenericSanitizedDescription("PIX ENVIADO [PESSOA REMOVIDA]")).toBe(true);
    expect(isGenericSanitizedDescription("PIX RECEBIDO [PESSOA REMOVIDA]")).toBe(true);
    expect(isGenericSanitizedDescription("[CNPJ REMOVIDO]")).toBe(true);
    expect(isGenericSanitizedDescription("TRANSFERENCIA")).toBe(true);
    expect(isGenericSanitizedDescription("PIX ENVIADO")).toBe(true);
    expect(isGenericSanitizedDescription("")).toBe(true);
    expect(isGenericSanitizedDescription("DEBITO PRESTACAO HAB")).toBe(false);
    expect(isGenericSanitizedDescription("COMPRA MERCADO LIVRE")).toBe(false);

    const a = cand({ id: "pix-1", description: "PIX ENVIADO [PESSOA REMOVIDA]", amount: 500 });
    const b = cand({ id: "pix-2", description: "PIX ENVIADO [PESSOA REMOVIDA]", amount: 500 });
    expect(evaluateDuplicatePair(a, b)).toMatchObject({
      confidence: "LOW_SANITIZED_COLLISION",
      institutionRule: "EXACT_SAME_ACCOUNT",
    });
    expect(evaluateDuplicatePair(a, b)?.reasons).toContain("SANITIZED_PLACEHOLDER_COLLISION");

    const groups = detectDuplicateGroups([a, b]);
    expect(groups).toHaveLength(1);
    expect(groups[0]).toMatchObject({
      confidence: "LOW_SANITIZED_COLLISION",
      reasons: expect.arrayContaining(["SANITIZED_PLACEHOLDER_COLLISION"]),
    });
    expect(summarizeDuplicateGroups(groups)).toMatchObject({
      sanitizedCollisionCount: 1,
      highCount: 0,
      mediumCount: 0,
    });
  });

  it("cartão: parcelas, faturas (statementId) e meses de referência diferentes nunca colidem", () => {
    const base = cand({
      id: "card-1",
      description: "LOJA PARCELADA",
      amount: 100,
      paymentMethod: "CREDIT_CARD",
      accountId: null,
      installmentCurrent: 1,
      installmentTotal: 10,
    });
    const sameInstallment = cand({
      id: "card-2",
      description: "LOJA PARCELADA",
      amount: 100,
      paymentMethod: "CREDIT_CARD",
      accountId: null,
      installmentCurrent: 1,
      installmentTotal: 10,
    });

    // 01/10 × 02/10 nunca é duplicidade.
    expect(
      evaluateDuplicatePair(base, { ...sameInstallment, installmentCurrent: 2 }),
    ).toBeNull();
    expect(
      detectDuplicateGroups([base, { ...sameInstallment, installmentCurrent: 2 }]),
    ).toEqual([]);
    // Parcelada × à vista também não.
    expect(
      evaluateDuplicatePair(base, {
        ...sameInstallment,
        installmentCurrent: null,
        installmentTotal: null,
      }),
    ).toBeNull();
    // Faturas diferentes (statementId divergente) não colidem.
    expect(
      evaluateDuplicatePair(
        { ...base, statementId: "stmt-1" },
        { ...sameInstallment, statementId: "stmt-2" },
      ),
    ).toBeNull();
    // Meses de referência diferentes não colidem.
    expect(
      evaluateDuplicatePair(
        { ...base, referenceMonth: "2026-12" },
        { ...sameInstallment, referenceMonth: "2027-01" },
      ),
    ).toBeNull();
    // Mesma parcela, mesma fatura/mês => duplicidade detectada (legado/sem conta => MEDIUM).
    expect(
      evaluateDuplicatePair(
        { ...base, statementId: "stmt-1", referenceMonth: "2026-12" },
        { ...sameInstallment, statementId: "stmt-1", referenceMonth: "2026-12" },
      ),
    ).toMatchObject({ confidence: "MEDIUM", institutionRule: "LEGACY_OR_UNASSIGNED_ACCOUNT" });
    // Mesma conta preenchida + mesma parcela => HIGH.
    expect(
      evaluateDuplicatePair(
        { ...base, accountId: "acc-1" },
        { ...sameInstallment, accountId: "acc-1" },
      ),
    ).toMatchObject({ confidence: "HIGH", institutionRule: "EXACT_SAME_ACCOUNT" });

    // Linhas de holerites diferentes não se comparam entre si.
    expect(
      evaluateDuplicatePair(
        cand({ id: "pay-1", payslipId: "payslip-1", type: "INCOME", description: "SALARIO" }),
        cand({ id: "pay-2", payslipId: "payslip-2", type: "INCOME", description: "SALARIO" }),
      ),
    ).toBeNull();
    expect(
      evaluateDuplicatePair(
        cand({ id: "pay-3", payslipId: "payslip-1", type: "INCOME", description: "SALARIO" }),
        cand({ id: "pay-4", payslipId: null, type: "INCOME", description: "SALARIO" }),
      ),
    ).toBeNull();
  });
});

describe("motor puro de duplicidades — recomendação, agrupamento e intra-lote", () => {
  it("recommendedKeepId segue prioridade determinística (conciliação > reembolso > manual > conta > mais antigo/importado)", () => {
    // 1) Vínculo de conciliação vence até RECEIVED mais antigo.
    expect(
      recommendKeepCandidate([
        cand({
          id: "received-older",
          reimbursementStatus: "RECEIVED",
          createdAt: "2026-12-01T00:00:00.000Z",
        }),
        cand({
          id: "reconciled-newer",
          statementId: "stmt-1",
          createdAt: "2026-12-25T00:00:00.000Z",
        }),
      ]),
    ).toEqual({ keepId: "reconciled-newer", reason: "RECONCILED_LINK" });

    // 2) RECEIVED vence PENDING; PENDING vence override manual/edição.
    expect(
      recommendKeepCandidate([
        cand({ id: "pending", reimbursementStatus: "PENDING" }),
        cand({
          id: "received",
          reimbursementStatus: "RECEIVED",
          createdAt: "2026-12-25T00:00:00.000Z",
        }),
      ]),
    ).toEqual({ keepId: "received", reason: "REIMBURSEMENT_RECEIVED" });

    expect(
      recommendKeepCandidate([
        cand({
          id: "manual-override",
          manualTypeOverride: true,
          accountId: "acc-1",
          createdAt: "2026-12-01T00:00:00.000Z",
        }),
        cand({ id: "pending", reimbursementStatus: "PENDING", accountId: "acc-1" }),
      ]),
    ).toEqual({ keepId: "pending", reason: "REIMBURSEMENT_PENDING" });

    // 3) Override manual/edição vence conta preenchida.
    expect(
      recommendKeepCandidate([
        cand({
          id: "edited",
          accountId: null,
          manuallyEdited: true,
          updatedAt: "2026-12-20T09:05:00.000Z",
        }),
        cand({ id: "with-account", accountId: "acc-1" }),
      ]),
    ).toEqual({ keepId: "edited", reason: "MANUAL_OVERRIDE_OR_EDIT" });

    // Valor corrigido manualmente também conta como prioridade manual.
    expect(
      recommendKeepCandidate([
        cand({
          id: "manual-amount",
          accountId: null,
          manualAmountOverride: true,
          createdAt: "2026-12-01T00:00:00.000Z",
        }),
        cand({ id: "with-account", accountId: "acc-1" }),
      ]),
    ).toEqual({ keepId: "manual-amount", reason: "MANUAL_OVERRIDE_OR_EDIT" });

    // 4) Conta preenchida vence conta nula (mesmo sendo mais novo).
    expect(
      recommendKeepCandidate([
        cand({ id: "without-account", accountId: null, createdAt: "2026-12-01T00:00:00.000Z" }),
        cand({ id: "with-account", accountId: "acc-1" }),
      ]),
    ).toEqual({ keepId: "with-account", reason: "HAS_ACCOUNT" });

    // 5) Mais antigo vence; importado vence manual no empate; id desempata.
    expect(
      recommendKeepCandidate([
        cand({ id: "newer", createdAt: "2026-12-21T00:00:00.000Z" }),
        cand({ id: "older", createdAt: "2026-12-20T00:00:00.000Z" }),
      ]),
    ).toEqual({ keepId: "older", reason: "OLDEST_IMPORTED" });

    expect(
      recommendKeepCandidate([
        cand({ id: "manual", source: "MANUAL", createdAt: "2026-12-20T00:00:00.000Z" }),
        cand({ id: "imported", source: "PDF", createdAt: "2026-12-20T00:00:00.000Z" }),
      ]),
    ).toEqual({ keepId: "imported", reason: "OLDEST_IMPORTED" });

    expect(
      recommendKeepCandidate([
        cand({ id: "tie-b", source: "MANUAL" }),
        cand({ id: "tie-a", source: "MANUAL" }),
      ]),
    ).toEqual({ keepId: "tie-a", reason: "OLDEST" });
  });

  it("agrupa 3+ cópias, calcula impacto das duplicatas e torna o grupo dispensado invisível por padrão", () => {
    const a = cand({ id: "a", createdAt: "2026-12-20T09:00:00.000Z" });
    const b = cand({ id: "b", createdAt: "2026-12-20T09:05:00.000Z" });
    const c = cand({ id: "c", createdAt: "2026-12-20T09:10:00.000Z" });
    const groups = detectDuplicateGroups([c, b, a]);
    expect(groups).toHaveLength(1);
    const group = groups[0]!;
    expect(group.confidence).toBe("HIGH");
    expect(group.dismissed).toBe(false);
    expect(group.recommendedKeepId).toBe("a");
    expect(group.items.map((item) => item.candidate.id)).toEqual(["a", "b", "c"]);
    expect(group.items[0]!.isRecommendedKeep).toBe(true);
    expect(group.deleteCandidateIds).toEqual(["b", "c"]);
    expect(group.potentialDuplicateCountCents).toBe(118326 * 2);
    expect(group.key).toContain("2026-12-18:EXPENSE:118326");
    expect(summarizeDuplicateGroups(groups)).toEqual({
      totalGroups: 1,
      highCount: 1,
      mediumCount: 0,
      sanitizedCollisionCount: 0,
      potentialDoubleCountCents: 118326 * 2,
    });

    // Grupo misto (conta preenchida + legado) cai para MEDIUM e instituição legada.
    const mixed = detectDuplicateGroups([a, b, cand({ id: "c", accountId: null })]);
    expect(mixed).toHaveLength(1);
    expect(mixed[0]).toMatchObject({
      confidence: "MEDIUM",
      institutionRule: "LEGACY_OR_UNASSIGNED_ACCOUNT",
    });

    // Par dispensado some da varredura padrão e pode ser reexibido explicitamente.
    const dismissedPair = pairKey("a", "b");
    expect(pairKey("b", "a")).toBe(dismissedPair);
    expect(
      detectDuplicateGroups([a, b], { dismissedPairKeys: [dismissedPair] }),
    ).toEqual([]);
    const withDismissed = detectDuplicateGroups([a, b], {
      dismissedPairKeys: [dismissedPair],
      includeDismissed: true,
    });
    expect(withDismissed).toHaveLength(1);
    expect(withDismissed[0]!.dismissed).toBe(true);
    expect(summarizeDuplicateGroups(withDismissed)).toEqual({
      totalGroups: 0,
      highCount: 0,
      mediumCount: 0,
      sanitizedCollisionCount: 0,
      potentialDoubleCountCents: 0,
    });
  });

  it("detecta duplicidades intra-arquivo marcando as ocorrências posteriores", () => {
    const row = {
      date: "2026-12-10",
      description: "PADARIA CENTRAL",
      amount: 25,
      type: "EXPENSE",
      accountId: "acc-1",
      paymentMethod: "PIX" as const,
    };
    const duplicates = detectIntraBatchDuplicates([
      { ...row, rowIndex: 0 },
      { ...row, rowIndex: 1 },
      { ...row, rowIndex: 2 },
    ]);
    expect(duplicates).toEqual([
      {
        rowIndex: 1,
        duplicateOfRowIndex: 0,
        confidence: "HIGH",
        institutionRule: "EXACT_SAME_ACCOUNT",
        reasons: ["SAME_DATE_AMOUNT_ACCOUNT_DESCRIPTION"],
      },
      {
        rowIndex: 2,
        duplicateOfRowIndex: 0,
        confidence: "HIGH",
        institutionRule: "EXACT_SAME_ACCOUNT",
        reasons: ["SAME_DATE_AMOUNT_ACCOUNT_DESCRIPTION"],
      },
    ]);
    expect(isIntraBatchDuplicateForRow(duplicates, 1)?.duplicateOfRowIndex).toBe(0);
    expect(isIntraBatchDuplicateForRow(duplicates, 0)).toBeNull();

    // Parcelas diferentes no mesmo arquivo não são duplicidade.
    expect(
      detectIntraBatchDuplicates([
        {
          ...row,
          rowIndex: 0,
          description: "LOJA PARCELADA",
          amount: 100,
          paymentMethod: "CREDIT_CARD",
          installmentCurrent: 1,
          installmentTotal: 10,
        },
        {
          ...row,
          rowIndex: 1,
          description: "LOJA PARCELADA",
          amount: 100,
          paymentMethod: "CREDIT_CARD",
          installmentCurrent: 2,
          installmentTotal: 10,
        },
      ]),
    ).toEqual([]);

    // Placeholder genérico dentro do lote: LOW_SANITIZED_COLLISION (confirmação humana).
    expect(
      detectIntraBatchDuplicates([
        { ...row, rowIndex: 0, description: "PIX ENVIADO [PESSOA REMOVIDA]", amount: 500 },
        { ...row, rowIndex: 1, description: "PIX ENVIADO [PESSOA REMOVIDA]", amount: 500 },
      ]),
    ).toEqual([
      {
        rowIndex: 1,
        duplicateOfRowIndex: 0,
        confidence: "LOW_SANITIZED_COLLISION",
        institutionRule: "EXACT_SAME_ACCOUNT",
        reasons: ["SANITIZED_PLACEHOLDER_COLLISION", "SAME_DATE_AMOUNT_ACCOUNT_DESCRIPTION"],
      },
    ]);
  });

  it("findDuplicateMatches ignora o próprio id e pares dispensados", () => {
    const self = cand({ id: "self" });
    expect(findDuplicateMatches(self, [self])).toBeNull();
    const other = cand({ id: "other" });
    expect(findDuplicateMatches(self, [other])?.confidence).toBe("HIGH");
    expect(findDuplicateMatches(self, [other], { dismissedPairKeys: ["other::self"] })).toBeNull();
  });
});
