/**
 * Token efêmero de correspondência de conta (client-side, em memória).
 *
 * Nunca contém nome de titular, número completo de conta/agência ou CPF/CNPJ:
 * combina o identificador interno do perfil/adaptador (em memória) com apenas
 * os 4 últimos dígitos da conta/identificador quando presentes no texto do
 * extrato. Sem combinação confiável (ex.: parser genérico/manual), retorna
 * `null` e o wizard exige escolha explícita da conta.
 *
 * O token é descartado pelo servidor após calcular o HMAC-SHA256 com pepper e
 * nunca é persistido nem logado.
 */
import type { BankStatementParseInfo } from "@/lib/import/types";

const ACCOUNT_LABEL_RE =
  /(?:conta(?:\s+(?:corrente|poupan[cç]a|sal[aá]rio))?|c\/c|ag\/conta|account(?:\s+number)?|acctid|acct)\s*[:-]?\s*([0-9][0-9./\s-]{3,30})/gi;

function onlyDigits(value: string) {
  return value.replace(/\D/g, "");
}

/**
 * Extrai os 4 últimos dígitos de uma conta/identificador no texto bruto do
 * extrato (memória do navegador). Retorna `null` se não houver dígitos suficientes.
 */
export function extractAccountSuffixFromText(rawText: string): string | null {
  const text = String(rawText ?? "");
  if (!text) return null;
  let best: string | null = null;
  for (const match of text.matchAll(ACCOUNT_LABEL_RE)) {
    const digits = onlyDigits(match[1] ?? "");
    if (digits.length >= 4) {
      best = digits.slice(-4);
    }
  }
  if (best) return best;
  // OFX: <ACCTID>... — usa apenas o sufixo de 4 dígitos.
  const acctId = text.match(/<ACCTID>\s*([^<\r\n]+)/i);
  if (acctId) {
    const digits = onlyDigits(acctId[1]);
    if (digits.length >= 4) return digits.slice(-4);
  }
  return null;
}

/**
 * Constrói a chave efêmera de correspondência apenas quando há perfil/adaptador
 * confiável (Camadas 1/2) e sufixo de conta reconhecível (4 dígitos).
 * Camadas 3 (genérico), 4 (smart/manual) ou ausência de sufixo retornam `null`.
 */
export function buildStatementAccountMatchKey(input: {
  statementInfo?: Pick<
    BankStatementParseInfo,
    "layer" | "profileId" | "adapterId"
  > | null;
  text?: string | null;
}): string | null {
  const info = input.statementInfo;
  if (!info || !input.text) return null;
  if (info.layer !== 1 && info.layer !== 2) return null;
  const profileId = (info.profileId ?? "").trim().toLowerCase();
  if (!profileId) return null;
  const suffix = extractAccountSuffixFromText(input.text);
  if (!suffix) return null;
  const key = `v1|${profileId}|${suffix}`;
  return key.length <= 160 ? key : null;
}
