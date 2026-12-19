/**
 * Camada 1 — adaptador dedicado Itaú Uniclass (modelo já configurado).
 *
 * Preserva integralmente as regras históricas de `bank-statement.ts`: saldo em
 * conta, limite da conta (utilizado/disponível/total em linha separada),
 * cheque especial, lançamentos futuros/agendados, encargos/IOF, seguros,
 * assinaturas e débitos automáticos. Apenas adiciona metadados de seleção do
 * adaptador (sem alterar números, linhas ou warnings).
 */
import { buildBankStatementOutput } from "@/lib/import/bank-statement";
import { normalizeProfileText } from "@/lib/import/bank-profiles";
import type { BankStatementParseInfo, ParserContext, ParserOutput } from "@/lib/import/types";

/** Score determinístico (0..1) para o modelo Itaú/Iti/Uniclass. */
export function itauBankStatementScore(rawText: string): number {
  const text = normalizeProfileText(rawText ?? "");
  if (!text.trim()) return 0;
  let score = 0;
  if (/\bitau\b|itau unibanco|uniclass/.test(text)) score += 0.45;
  if (/\biti\b/.test(text)) score += 0.3;
  if (/limite da conta/.test(text)) score += 0.2;
  if (/saldo em conta/.test(text)) score += 0.12;
  if (/int pag tit|cartoes itau|cartao itau/.test(text)) score += 0.12;
  if (/extrato/.test(text)) score += 0.05;
  if (/\blancamentos?\b/.test(text)) score += 0.05;
  if (/saldo anterior/.test(text)) score += 0.04;
  return Number(Math.min(0.99, score).toFixed(2));
}

export function parseItauBankStatement(
  context: ParserContext,
  score = itauBankStatementScore(context.text ?? ""),
): ParserOutput {
  const confidence = Number(Math.max(0.55, Math.min(0.99, score || 0.9)).toFixed(2));
  const statementInfo: BankStatementParseInfo = {
    adapterId: "itau-bank-statement",
    adapterLabel: "Itaú Uniclass",
    layer: 1,
    confidence,
    profileId: "itau",
    bankName: "Itaú / Iti",
    bankCode: "341",
    balanceVerified: null,
    openingBalance: null,
  };
  const output = buildBankStatementOutput(context, {
    adapterId: "itau-bank-statement",
    adapterLabel: "Itaú Uniclass",
    profileId: "itau",
    bankCode: "341",
    layer: 1,
    confidence,
    statementInfo,
  });
  return { ...output, statementInfo };
}
