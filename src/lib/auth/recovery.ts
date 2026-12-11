import { createHash, randomInt } from "node:crypto";

const ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
const CODE_LENGTH = 10;
const GROUPS = 2;

/** Gera códigos de recuperação de alta entropia, exibidos apenas uma vez. */
export function generateRecoveryCodes(count = 10): string[] {
  return Array.from({ length: count }, () => {
    let raw = "";
    for (let index = 0; index < CODE_LENGTH; index += 1) {
      raw += ALPHABET[randomInt(0, ALPHABET.length)];
    }
    const size = Math.ceil(CODE_LENGTH / GROUPS);
    return Array.from({ length: GROUPS }, (_, group) =>
      raw.slice(group * size, (group + 1) * size),
    ).join("-");
  });
}

export function normalizeRecoveryCode(code: string) {
  return code.replace(/[^a-z0-9]/gi, "").toUpperCase();
}

/** SHA-256 com escopo por usuário; códigos têm entropia suficiente para não exigir bcrypt. */
export function hashRecoveryCode(userId: string, code: string) {
  return createHash("sha256")
    .update(`${userId}:${normalizeRecoveryCode(code)}`)
    .digest("hex");
}
