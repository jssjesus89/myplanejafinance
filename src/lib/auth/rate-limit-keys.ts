import { createHash } from "node:crypto";

/**
 * Chaves lógicas de rate limit. E-mails são normalizados e hasheados (SHA-256)
 * antes de virar chave no Redis/Upstash — o provedor externo nunca recebe o
 * endereço em texto claro. IPs entram como identidade já hasheada (ou efêmera
 * quando não há IP confiável).
 */

export function normalizeRateLimitEmail(email: string) {
  return email.trim().toLowerCase();
}

export function hashRateLimitEmail(email: string) {
  return createHash("sha256").update(normalizeRateLimitEmail(email)).digest("hex").slice(0, 32);
}

export function loginEmailRateLimitKey(email: string) {
  return `login-email:${hashRateLimitEmail(email)}`;
}

export function loginIpRateLimitKey(ipIdentity: string) {
  return `login-ip:${ipIdentity}`;
}

export function resetEmailRateLimitKey(email: string) {
  return `reset-email:${hashRateLimitEmail(email)}`;
}

export function resetIpRateLimitKey(ipIdentity: string) {
  return `reset:${ipIdentity}`;
}

export function registerIpRateLimitKey(ipIdentity: string) {
  return `register:${ipIdentity}`;
}
