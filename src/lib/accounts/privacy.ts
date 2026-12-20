/**
 * Privacidade e pseudonimização de contas bancárias (server-side).
 *
 * - Nunca usa SHA-256 simples sobre código de banco (3 dígitos são reversíveis
 *   por dicionário). O fingerprint é HMAC-SHA256 com pepper secreto do servidor
 *   sobre `userId + ":" + normalizedKey`.
 * - Em produção o pepper é obrigatório e deve ter >= 32 bytes (fail-closed).
 * - Em desenvolvimento/demo local é usada uma chave efêmera documentada apenas
 *   para permitir testes e execução local sem banco configurado.
 * - Aliases só aceitam rótulos neutros (`Conta 01`, `Reserva`, ...): nomes de
 *   instituições bancárias, CPF/CNPJ e sequências longas de dígitos são bloqueados.
 */
import { createHmac } from "node:crypto";
import { isLocalDemoAllowed, isVercelProduction, type EnvLike } from "@/lib/env";
import {
  ACCOUNT_ALIAS_MAX_LENGTH,
  ACCOUNT_ALIAS_MIN_LENGTH,
  collapseAccountAliasWhitespace,
  isSafeAccountAlias,
  nextAccountAlias,
  nextAccountSortOrder,
} from "@/lib/accounts/alias";

export {
  ACCOUNT_ALIAS_MAX_LENGTH,
  ACCOUNT_ALIAS_MIN_LENGTH,
  collapseAccountAliasWhitespace,
  isSafeAccountAlias,
  nextAccountAlias,
  nextAccountSortOrder,
};

export const ACCOUNT_HASH_KEY_VERSION = 1;
export const ACCOUNT_HASH_PEPPER_MIN_BYTES = 32;
export const ACCOUNT_MATCH_KEY_MAX_LENGTH = 160;

/** Chave determinística usada apenas em dev/demo local (nunca em produção). */
export const DEV_ACCOUNT_HASH_PEPPER = "dev-only-account-hash-pepper-consultor-financeiro-32b";

export class AccountPepperUnavailableError extends Error {
  readonly code = "ACCOUNT_PEPPER_UNAVAILABLE";
  constructor(message = "ACCOUNT_HASH_PEPPER ausente ou inválida em produção.") {
    super(message);
    this.name = "AccountPepperUnavailableError";
  }
}

function requiresStrongPepper(source: EnvLike) {
  if (isVercelProduction(source)) return true;
  if (source.NODE_ENV === "production") {
    // Build/start local de E2E/demo tem allowlist explícita; nunca ocorre em Vercel production.
    const localDemo = isLocalDemoAllowed(source) || source.DEMO_MODE === "true";
    return !localDemo;
  }
  return false;
}

/**
 * Retorna o pepper configurado. Lança `AccountPepperUnavailableError` em
 * produção quando ausente ou com menos de 32 bytes; em dev/demo local usa a
 * chave efêmera `DEV_ACCOUNT_HASH_PEPPER`.
 */
export function getAccountHashPepper(source: EnvLike = process.env): string {
  const raw = source.ACCOUNT_HASH_PEPPER?.trim() ?? "";
  if (raw) {
    if (
      requiresStrongPepper(source) &&
      Buffer.byteLength(raw, "utf8") < ACCOUNT_HASH_PEPPER_MIN_BYTES
    ) {
      throw new AccountPepperUnavailableError(
        `ACCOUNT_HASH_PEPPER deve ter ao menos ${ACCOUNT_HASH_PEPPER_MIN_BYTES} bytes em produção.`,
      );
    }
    return raw;
  }
  if (requiresStrongPepper(source)) {
    throw new AccountPepperUnavailableError();
  }
  return DEV_ACCOUNT_HASH_PEPPER;
}

export function assertAccountHashPepper(source: EnvLike = process.env) {
  // Lança se inválida/ausente em produção; não retorna a chave.
  getAccountHashPepper(source);
}

export function isAccountHashPepperConfigured(
  source: EnvLike = process.env,
): boolean {
  const raw = source.ACCOUNT_HASH_PEPPER?.trim() ?? "";
  return raw.length > 0 && Buffer.byteLength(raw, "utf8") >= ACCOUNT_HASH_PEPPER_MIN_BYTES;
}

/** Normaliza a chave efêmera de correspondência (sem acentos, minúscula, espaços colapsados). */
export function normalizeAccountMatchKey(raw: string): string {
  return String(raw ?? "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, ACCOUNT_MATCH_KEY_MAX_LENGTH);
}

/**
 * HMAC-SHA256(ACCOUNT_HASH_PEPPER, `${userId}:${normalizedKey}`) em hex.
 * Determinístico por usuário e chave normalizada; isolamento entre usuários
 * distinto garantido pelo `userId` no message.
 */
export function computeAccountFingerprintHash(
  userId: string,
  normalizedKey: string,
  options?: { keyVersion?: number; source?: EnvLike },
): string {
  const owner = String(userId ?? "").trim();
  const key = normalizeAccountMatchKey(normalizedKey);
  if (!owner || !key) {
    throw new Error("userId e chave normalizada da conta são obrigatórios.");
  }
  // keyVersion fica registrado em Account.fingerprintKeyVersion para rotação
  // futura; a versão 1 usa exatamente `userId:normalizedKey`.
  void (options?.keyVersion ?? ACCOUNT_HASH_KEY_VERSION);
  const pepper = getAccountHashPepper(options?.source);
  return createHmac("sha256", pepper).update(`${owner}:${key}`).digest("hex");
}

/** Verifica correspondência em tempo constante (comparação de hex). */
export function accountFingerprintMatches(expected: string | null | undefined, computed: string) {
  if (!expected || expected.length !== computed.length) return false;
  let diff = 0;
  for (let index = 0; index < expected.length; index += 1) {
    diff |= expected.charCodeAt(index) ^ computed.charCodeAt(index);
  }
  return diff === 0;
}
