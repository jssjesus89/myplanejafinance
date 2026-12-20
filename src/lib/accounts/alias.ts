/**
 * Validação de rótulos neutros de conta (client + server).
 * Bloqueia nomes/termos de instituições bancárias, CPF/CNPJ e sequências
 * longas de dígitos para manter o anonimato na interface e nas APIs.
 */
export const ACCOUNT_ALIAS_MIN_LENGTH = 2;
export const ACCOUNT_ALIAS_MAX_LENGTH = 40;

const BANK_TERMS_PATTERN =
  /\b(itau|itaú|unibanco|uniclass|iti|caixa(?:\s+econ[oô]mica)?|nubank|nu\s+pagamentos|bradesco|next(?:\s+pagamentos)?|santander|banco\s+do\s+brasil|bb|banrisul|inter(?:\s+medium)?|btg(?:\s+pactual)?|pagbank|pagseguro|mercado\s+pago|mercadopago|c6(?:\s+bank)?|picpay|cora|safra|sicredi|sicoob|bancoob|banco)\b/i;

const ALIAS_ALLOWED_PATTERN = /^[\p{L}\p{N}\s'-]+$/u;

export function collapseAccountAliasWhitespace(raw: string): string {
  return String(raw ?? "").replace(/\s+/g, " ").trim();
}

export function isSafeAccountAlias(raw: string): boolean {
  const value = collapseAccountAliasWhitespace(raw);
  if (value.length < ACCOUNT_ALIAS_MIN_LENGTH || value.length > ACCOUNT_ALIAS_MAX_LENGTH) {
    return false;
  }
  if (!ALIAS_ALLOWED_PATTERN.test(value)) return false;
  if (!/\p{L}/u.test(value)) return false;
  if (BANK_TERMS_PATTERN.test(value)) return false;
  const digits = value.replace(/\D/g, "");
  if (digits.length >= 5) return false;
  if (/\d(?:[\s./-]*\d){4,}/.test(value)) return false;
  return true;
}

export function nextAccountAlias(
  accounts: Array<{ displayAlias?: string | null; sortOrder?: number | null }>,
): string {
  let max = 0;
  for (const account of accounts) {
    const match = /^Conta\s+(\d+)$/i.exec(String(account.displayAlias ?? "").trim());
    const aliasNumber = match ? Number(match[1]) : 0;
    const sortNumber = Number.isFinite(account.sortOrder) ? Number(account.sortOrder) : 0;
    max = Math.max(max, aliasNumber, sortNumber);
  }
  max = Math.max(max, accounts.length);
  return `Conta ${String(max + 1).padStart(2, "0")}`;
}

export function nextAccountSortOrder(
  accounts: Array<{ sortOrder?: number | null }>,
): number {
  let max = 0;
  for (const account of accounts) {
    const sortNumber = Number.isFinite(account.sortOrder) ? Number(account.sortOrder) : 0;
    max = Math.max(max, sortNumber);
  }
  return Math.max(max, accounts.length) + 1;
}
