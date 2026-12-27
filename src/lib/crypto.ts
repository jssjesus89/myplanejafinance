import { createCipheriv, createDecipheriv, createHash, createHmac, randomBytes, randomInt } from "node:crypto";

const ALGORITHM = "aes-256-gcm";

function encryptionKey(): Buffer {
  const raw = process.env.ENCRYPTION_KEY ?? "";
  if (!raw) {
    // Fallback determinístico apenas para desenvolvimento local. Em produção a
    // ausência da chave deve derrubar o boot (ver lib/env.ts / instrumentation).
    return createHash("sha256").update("dev-only-consultor-financeiro-key").digest();
  }
  const base64 = Buffer.from(raw, "base64");
  if (base64.length === 32) return base64;
  return createHash("sha256").update(raw).digest();
}

/** AES-256-GCM: iv(12) + authTag(16) + ciphertext, em base64url. */
export function encryptSensitive(plaintext: string): string {
  const iv = randomBytes(12);
  const cipher = createCipheriv(ALGORITHM, encryptionKey(), iv);
  const encrypted = Buffer.concat([cipher.update(plaintext, "utf8"), cipher.final()]);
  const tag = cipher.getAuthTag();
  return Buffer.concat([iv, tag, encrypted]).toString("base64url");
}

export function decryptSensitive(payload: string): string {
  try {
    const buffer = Buffer.from(payload, "base64url");
    const iv = buffer.subarray(0, 12);
    const tag = buffer.subarray(12, 28);
    const encrypted = buffer.subarray(28);
    const decipher = createDecipheriv(ALGORITHM, encryptionKey(), iv);
    decipher.setAuthTag(tag);
    return Buffer.concat([decipher.update(encrypted), decipher.final()]).toString("utf8");
  } catch {
    return "";
  }
}

export function sha256(value: string) {
  return createHash("sha256").update(value).digest("hex");
}

export function hashToken(token: string) {
  return createHmac("sha256", process.env.AUTH_SECRET ?? "dev-secret").update(token).digest("hex");
}

export function hashIp(ip: string) {
  const salt = process.env.IP_HASH_SALT?.trim();
  if (!salt) {
    if (process.env.NODE_ENV === "production" || process.env.VERCEL_ENV === "production") {
      throw new Error("IP_HASH_SALT obrigatória em produção (>= 32 bytes aleatórios).");
    }
    return createHmac("sha256", "dev-ip-salt").update(ip).digest("hex").slice(0, 32);
  }
  return createHmac("sha256", salt).update(ip).digest("hex").slice(0, 32);
}

export function randomToken(bytes = 32) {
  return randomBytes(bytes).toString("base64url");
}

export function randomOtp() {
  return String(randomInt(0, 1_000_000)).padStart(6, "0");
}

/** Hash rápido e não reversível para deduplicação de lançamentos. */
export function fingerprint(parts: (string | number)[]) {
  return sha256(parts.join("|")).slice(0, 32);
}
