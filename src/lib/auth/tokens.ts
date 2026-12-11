import { hashToken, randomOtp, randomToken, sha256 } from "@/lib/crypto";
import { createEmailToken } from "@/lib/repository";
import { EMAIL_TOKEN_TTL_HOURS } from "@/lib/constants";

export async function issueEmailToken(
  userId: string,
  purpose: "VERIFY_EMAIL" | "RESET_PASSWORD" | "TWO_FACTOR",
) {
  const token = randomToken(32);
  const otp = randomOtp();
  const expiresAt = new Date(Date.now() + EMAIL_TOKEN_TTL_HOURS * 60 * 60 * 1000);

  await createEmailToken({
    userId,
    tokenHash: hashToken(token),
    otpHash: sha256(otp),
    purpose,
    expiresAt,
  });

  return { token, otp, expiresAt };
}

export function otpHash(otp: string) {
  return sha256(otp);
}
