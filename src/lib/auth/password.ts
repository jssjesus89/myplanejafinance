import bcrypt from "bcryptjs";
import { evaluatePassword } from "@/lib/password-strength";

export { evaluatePassword };
export type { PasswordStrength } from "@/lib/password-strength";

export const BCRYPT_COST = 12;

export async function hashPassword(password: string) {
  return bcrypt.hash(password, BCRYPT_COST);
}

export async function verifyPassword(password: string, hash: string) {
  try {
    return await bcrypt.compare(password, hash);
  } catch {
    return false;
  }
}

export async function isPasswordReused(password: string, hashes: string[]) {
  for (const hash of hashes) {
    if (await verifyPassword(password, hash)) return true;
  }
  return false;
}
