import { createHash } from "node:crypto";

/** Normalização canônica do e-mail para bloqueio de login e CLI administrativo. */
export function normalizeLoginEmail(email: string) {
  return String(email ?? "").trim().toLowerCase();
}

/**
 * Hash determinístico SHA-256 do e-mail normalizado. Usado em LoginFailureLock
 * para nunca persistir e-mails em claro de contas existentes ou inexistentes.
 */
export function hashLoginEmail(email: string) {
  return createHash("sha256").update(normalizeLoginEmail(email)).digest("hex");
}
