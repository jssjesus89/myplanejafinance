import { decryptSensitive } from "@/lib/crypto";
import { hashPassword, evaluatePassword, isPasswordReused } from "@/lib/auth/password";
import { hashRecoveryCode } from "@/lib/auth/recovery";
import { verifyTotpCounter } from "@/lib/auth/totp";
import {
  addAuditLog,
  consumeRecoveryCode,
  consumeTotpCounter,
  findUserByEmail,
  getRecentPasswordHashes,
  updateUserPassword,
  verifyRecoveryCode,
} from "@/lib/repository";

export type ResetPasswordMethod = "recovery_code" | "totp";

export type ResetPasswordInput = {
  method: ResetPasswordMethod;
  email: string;
  code: string;
  password: string;
  ipHash?: string;
};

export type ResetPasswordResult =
  | { ok: true }
  | { ok: false; status: number; code: string; message: string; issues?: string[] };

const INVALID_PROOF: ResetPasswordResult = {
  ok: false,
  status: 400,
  code: "INVALID_RECOVERY_PROOF",
  message:
    "Código inválido, expirado ou já utilizado. Verifique o método escolhido e tente novamente.",
};

/**
 * Redefinição de senha sem e-mail.
 *
 * - `recovery_code`: consome atomicamente um dos 10 códigos gerados no cadastro.
 * - `totp`: valida o código do autenticador e grava o contador usado (anti-replay).
 *
 * Em ambos os casos a senha passa por política forte, histórico das 3 últimas,
 * bcrypt custo 12, incremento de sessionVersion e limpeza do bloqueio de login.
 */
export async function resetPasswordWithProof(
  input: ResetPasswordInput,
): Promise<ResetPasswordResult> {
  const strength = evaluatePassword(input.password);
  if (!strength.ok) {
    return {
      ok: false,
      status: 422,
      code: "WEAK_PASSWORD",
      message: "Senha fraca. " + strength.issues.join(" "),
      issues: strength.issues,
    };
  }

  const user = await findUserByEmail(input.email);
  if (!user) return INVALID_PROOF;

  // 1) Valida a prova antes de consultar o histórico de senhas. Assim, um
  // código inválido não permite testar se uma senha candidata já foi usada.
  let proofValid = false;
  let totpCounter: number | null = null;

  if (input.method === "recovery_code") {
    proofValid = await verifyRecoveryCode(user.id, hashRecoveryCode(user.id, input.code));
  } else {
    if (!user.twoFactorEnabled || !user.twoFactorSecret) {
      await addAuditLog({
        userId: user.id,
        action: "auth.password_reset_failed",
        ipHash: input.ipHash,
        metadata: { method: input.method, reason: "totp_disabled" },
      });
      return INVALID_PROOF;
    }
    const secret = decryptSensitive(user.twoFactorSecret);
    totpCounter = secret ? verifyTotpCounter(secret, input.code) : null;
    proofValid =
      totpCounter !== null &&
      (user.totpLastUsedCounter == null || totpCounter > user.totpLastUsedCounter);
  }

  if (!proofValid) {
    await addAuditLog({
      userId: user.id,
      action: "auth.password_reset_failed",
      ipHash: input.ipHash,
      metadata: { method: input.method, reason: "invalid_proof" },
    });
    return INVALID_PROOF;
  }

  // 2) Política de senha: bloqueia as 3 últimas sem consumir a prova.
  const previous = await getRecentPasswordHashes(user.id, 3);
  if (await isPasswordReused(input.password, previous)) {
    return {
      ok: false,
      status: 422,
      code: "PASSWORD_REUSED",
      message: "A nova senha não pode ser igual às 3 últimas senhas utilizadas.",
    };
  }

  // 3) Consumo atômico da prova, protegendo contra requisições concorrentes.
  const consumed =
    input.method === "recovery_code"
      ? await consumeRecoveryCode(user.id, hashRecoveryCode(user.id, input.code))
      : await consumeTotpCounter(user.id, totpCounter!);

  if (!consumed) {
    await addAuditLog({
      userId: user.id,
      action: "auth.password_reset_failed",
      ipHash: input.ipHash,
      metadata: { method: input.method, reason: "proof_already_used" },
    });
    return INVALID_PROOF;
  }

  await updateUserPassword(user.id, await hashPassword(input.password));
  await addAuditLog({
    userId: user.id,
    action: "auth.password_reset",
    ipHash: input.ipHash,
    metadata: { method: input.method },
  });

  return { ok: true };
}
