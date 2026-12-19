/**
 * Motor de seleção em camadas para extratos bancários (BANK_STATEMENT):
 *
 * 1. Adaptadores dedicados de alta precisão (`itau-bank-statement`,
 *    `caixa-bank-statement`) — preservam layouts consolidados.
 * 2. Catálogo declarativo de perfis de bancos (`bank-profiles.ts`), com
 *    detecção local por palavras-chave/COMPE/ISPB e parsing guiado por aliases.
 * 3. Fallback heurístico estrutural universal (`generic-bank-statement.ts`).
 * 4. Assistente smart-parse sanitizado + mapeamento manual assistido na UI.
 *
 * A seleção automática é determinística por score de confiança (0..1), com
 * desempate estável; o usuário pode forçar um adaptador/perfil no wizard.
 */
import {
  BANK_PROFILES,
  detectBankProfile,
  getBankProfileById,
  mergedColumnAliases,
  type BankProfile,
} from "@/lib/import/bank-profiles";
import { caixaBankStatementScore, parseCaixaBankStatement } from "@/lib/import/caixa-bank-statement";
import {
  inspectManualTable,
  parseGenericBankStatement,
  parseManualBankStatement,
  parseStatementMatrix,
} from "@/lib/import/generic-bank-statement";
import { itauBankStatementScore, parseItauBankStatement } from "@/lib/import/itau-bank-statement";
import type {
  BankStatementParseInfo,
  ParserContext,
  ParserOutput,
  StatementManualMapping,
} from "@/lib/import/types";

export const DEDICATED_ADAPTER_THRESHOLD = 0.55;
export const PROFILE_THRESHOLD = 0.5;

type DedicatedAdapter = {
  id: string;
  label: string;
  profileId: string;
  bankCode: string;
  bankName: string;
  score: (text: string) => number;
  parse: (context: ParserContext, score: number) => ParserOutput;
};

const DEDICATED_ADAPTERS: DedicatedAdapter[] = [
  {
    id: "itau-bank-statement",
    label: "Itaú Uniclass",
    profileId: "itau",
    bankCode: "341",
    bankName: "Itaú / Iti",
    score: itauBankStatementScore,
    parse: parseItauBankStatement,
  },
  {
    id: "caixa-bank-statement",
    label: "CAIXA — Extrato por período",
    profileId: "caixa",
    bankCode: "104",
    bankName: "Caixa Econômica Federal",
    score: caixaBankStatementScore,
    parse: (context, score) => {
      const output = parseCaixaBankStatement(context);
      if (output.statementInfo) {
        output.statementInfo.confidence = Number(
          Math.max(output.statementInfo.confidence, Math.min(0.99, score || output.statementInfo.confidence)).toFixed(2),
        );
      }
      return output;
    },
  },
];

export type StatementAdapterChoice = {
  id: string;
  label: string;
  layer: 1 | 2 | 3 | 4;
  kind: "dedicated" | "profile" | "generic" | "manual";
  profileId?: string | null;
  bankCode?: string | null;
};

/** Lista fechada para seleção manual do adaptador no wizard. */
export function listBankStatementAdapters(): StatementAdapterChoice[] {
  return [
    ...DEDICATED_ADAPTERS.map(
      (adapter): StatementAdapterChoice => ({
        id: adapter.id,
        label: adapter.label,
        layer: 1,
        kind: "dedicated",
        profileId: adapter.profileId,
        bankCode: adapter.bankCode,
      }),
    ),
    ...BANK_PROFILES.filter(
      (profile) => !DEDICATED_ADAPTERS.some((adapter) => adapter.profileId === profile.id),
    ).map(
      (profile): StatementAdapterChoice => ({
        id: `profile-${profile.id}`,
        label: `${profile.name} (${profile.compe})`,
        layer: 2,
        kind: "profile",
        profileId: profile.id,
        bankCode: profile.compe,
      }),
    ),
    {
      id: "generic-bank-statement",
      label: "Extrato bancário (genérico)",
      layer: 3,
      kind: "generic",
      profileId: null,
      bankCode: null,
    },
    {
      id: "manual-mapping",
      label: "Mapeamento manual",
      layer: 4,
      kind: "manual",
      profileId: null,
      bankCode: null,
    },
  ];
}

export type BankStatementEngineOptions = {
  /** Força um adaptador/perfil/fallback específico (seleção manual no wizard). */
  adapterId?: string | null;
  /** Mapeamento manual tabular (Data/Descrição/Valor/Crédito/Débito/linha inicial). */
  manualMapping?: StatementManualMapping | null;
};

export type BankStatementSelection = {
  adapterId: string;
  adapterLabel: string;
  layer: 1 | 2 | 3 | 4;
  confidence: number;
  profileId: string | null;
  bankName: string | null;
  bankCode: string | null;
  source: "auto" | "manual-override" | "manual-mapping";
};

function resolveProfileFromAdapterId(adapterId: string | null | undefined): BankProfile | null {
  if (!adapterId) return null;
  const normalized = adapterId.startsWith("profile-") ? adapterId.slice("profile-".length) : adapterId;
  return getBankProfileById(normalized);
}

function scoreDedicated(context: ParserContext) {
  const text = context.text ?? "";
  return DEDICATED_ADAPTERS.map((adapter) => ({
    adapter,
    score: adapter.score(text),
  })).sort((a, b) => b.score - a.score || a.adapter.id.localeCompare(b.adapter.id))[0];
}

/** Detecta determinísticamente qual adaptador/perfil será usado (sem parsear). */
export function selectBankStatementAdapter(
  context: ParserContext,
  options?: BankStatementEngineOptions,
): BankStatementSelection {
  const overrideId = options?.adapterId?.trim() || null;

  if (overrideId) {
    if (overrideId === "generic-bank-statement") {
      return {
        adapterId: "generic-bank-statement",
        adapterLabel: "Extrato bancário (genérico)",
        layer: 3,
        confidence: 0.65,
        profileId: null,
        bankName: null,
        bankCode: null,
        source: "manual-override",
      };
    }
    if (overrideId === "manual-mapping") {
      return {
        adapterId: "manual-mapping",
        adapterLabel: "Mapeamento manual",
        layer: 4,
        confidence: 1,
        profileId: null,
        bankName: null,
        bankCode: null,
        source: "manual-override",
      };
    }
    const dedicated = DEDICATED_ADAPTERS.find((adapter) => adapter.id === overrideId);
    if (dedicated) {
      const score = dedicated.score(context.text ?? "");
      return {
        adapterId: dedicated.id,
        adapterLabel: dedicated.label,
        layer: 1,
        confidence: Number(Math.max(0.65, score).toFixed(2)),
        profileId: dedicated.profileId,
        bankName: dedicated.bankName,
        bankCode: dedicated.bankCode,
        source: "manual-override",
      };
    }
    const profile = resolveProfileFromAdapterId(overrideId);
    if (profile) {
      return {
        adapterId: `profile-${profile.id}`,
        adapterLabel: `${profile.name} (${profile.compe})`,
        layer: 2,
        confidence: 0.85,
        profileId: profile.id,
        bankName: profile.name,
        bankCode: profile.compe,
        source: "manual-override",
      };
    }
    // Identificador desconhecido: cai no determinismo automático.
  }

  const dedicated = scoreDedicated(context);
  if (dedicated && dedicated.score >= DEDICATED_ADAPTER_THRESHOLD) {
    return {
      adapterId: dedicated.adapter.id,
      adapterLabel: dedicated.adapter.label,
      layer: 1,
      confidence: dedicated.score,
      profileId: dedicated.adapter.profileId,
      bankName: dedicated.adapter.bankName,
      bankCode: dedicated.adapter.bankCode,
      source: "auto",
    };
  }

  const profileDetection = detectBankProfile(context.text ?? "");
  if (profileDetection && profileDetection.confidence >= PROFILE_THRESHOLD) {
    return {
      adapterId: `profile-${profileDetection.profile.id}`,
      adapterLabel: `${profileDetection.profile.name} (${profileDetection.profile.compe})`,
      layer: 2,
      confidence: profileDetection.confidence,
      profileId: profileDetection.profile.id,
      bankName: profileDetection.profile.name,
      bankCode: profileDetection.profile.compe,
      source: "auto",
    };
  }

  return {
    adapterId: "generic-bank-statement",
    adapterLabel: "Extrato bancário (genérico)",
    layer: 3,
    confidence: 0.35,
    profileId: null,
    bankName: null,
    bankCode: null,
    source: "auto",
  };
}

function parseWithProfile(
  context: ParserContext,
  profile: BankProfile,
  selection: BankStatementSelection,
): ParserOutput {
  let rawRows = context.rows;
  let headerFound = false;
  const referenceIso = context.referenceDate;
  if (context.rawTables?.length) {
    const matrixRows = context.rawTables.flatMap((table) => {
      const parsed = parseStatementMatrix(table.matrix, {
        profile,
        aliases: mergedColumnAliases(profile),
        referenceDate: referenceIso,
      });
      if (parsed.headerFound) headerFound = true;
      return parsed.rows;
    });
    if (matrixRows.length) rawRows = matrixRows;
  }
  return parseGenericBankStatement(context, {
    profile,
    profileConfidence: selection.confidence,
    adapterId: selection.adapterId,
    adapterLabel: selection.adapterLabel,
    layer: 2,
    confidence: selection.confidence,
    bankCode: selection.bankCode,
    bankName: selection.bankName,
    rawRows,
    headerFound: headerFound || rawRows.length > 0,
  });
}

/** Ponto de entrada único do pipeline BANK_STATEMENT (4 camadas). */
export function parseBankStatementDocument(
  context: ParserContext,
  options?: BankStatementEngineOptions,
): ParserOutput {
  if (options?.manualMapping && context.rawTables?.length) {
    return parseManualBankStatement(context, context.rawTables, options.manualMapping);
  }

  const selection = selectBankStatementAdapter(context, options);
  if (selection.adapterId === "manual-mapping") {
    if (context.rawTables?.length) {
      const manual = inspectManualTable(context.rawTables);
      if (manual) {
        return parseManualBankStatement(context, context.rawTables, manual.suggestedMapping);
      }
    }
    return parseGenericBankStatement(context, {
      adapterId: "generic-bank-statement",
      adapterLabel: "Extrato bancário (genérico)",
      layer: 3,
      profile: null,
    });
  }

  const dedicated = DEDICATED_ADAPTERS.find((adapter) => adapter.id === selection.adapterId);
  if (dedicated) {
    return dedicated.parse(context, selection.confidence);
  }

  if (selection.adapterId === "generic-bank-statement") {
    const generic = parseGenericBankStatement(context, {
      adapterId: "generic-bank-statement",
      adapterLabel: "Extrato bancário (genérico)",
      layer: 3,
      profile: null,
    });
    // Mantém a confiança calculada pelo fallback (0..1) para a UI/manual mapping.
    if (generic.statementInfo) {
      generic.statementInfo.profileId = null;
      generic.statementInfo.bankCode = null;
      generic.statementInfo.bankName = null;
    }
    return generic;
  }

  const profile = resolveProfileFromAdapterId(selection.adapterId);
  if (profile) {
    return parseWithProfile(context, profile, selection);
  }

  return parseGenericBankStatement(context, {
    adapterId: "generic-bank-statement",
    adapterLabel: "Extrato bancário (genérico)",
    layer: 3,
    profile: null,
  });
}

export type StatementLayerInfo = {
  layers: Array<{ layer: 1 | 2 | 3 | 4; label: string; description: string }>;
  dedicatedCount: number;
  profileCount: number;
};

/** Metadados da arquitetura em camadas (documentação/testes). */
export function describeStatementArchitecture(): StatementLayerInfo {
  return {
    layers: [
      { layer: 1, label: "Adaptadores dedicados", description: "Itaú Uniclass e CAIXA Extrato por período" },
      { layer: 2, label: "Perfis declarativos", description: "Catálogo de bancos por palavras-chave/COMPE/ISPB" },
      { layer: 3, label: "Fallback heurístico", description: "Parser estrutural universal (PDF/OCR/CSV/Excel/OFX)" },
      { layer: 4, label: "Assistente e mapeamento manual", description: "Smart-parse sanitizado + colunas manuais" },
    ],
    dedicatedCount: DEDICATED_ADAPTERS.length,
    profileCount: BANK_PROFILES.length,
  };
}

export function ensureStatementInfo(output: ParserOutput): BankStatementParseInfo | undefined {
  return output.statementInfo;
}
