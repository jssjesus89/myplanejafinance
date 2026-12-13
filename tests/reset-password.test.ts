import { beforeEach, describe, expect, it } from "vitest";
import { resetPasswordWithProof } from "@/lib/auth/reset-password";
import { hashPassword, verifyPassword } from "@/lib/auth/password";
import { generateTotp, generateTotpSecret } from "@/lib/auth/totp";
import { encryptSensitive } from "@/lib/crypto";
import { resetDemoState } from "@/lib/demo-store";
import {
  countUnusedRecoveryCodes,
  createUser,
  findUserByEmail,
  issueRecoveryCodes,
  setTwoFactor,
} from "@/lib/repository";

const OLD_PASSWORD = "SenhaAtual@123";
const NEW_PASSWORD = "NovaSenha@456";
const OTHER_PASSWORD = "OutraSenha@789";

async function seedUser(email = "recover@example.com") {
  const user = await createUser({
    firstName: "Recupera",
    email,
    passwordHash: await hashPassword(OLD_PASSWORD),
  });
  const codes = await issueRecoveryCodes(user.id, 10);
  return { user, codes };
}

describe("recuperação de senha sem e-mail", () => {
  beforeEach(() => {
    resetDemoState();
  });

  it("gera 10 códigos de uso único no cadastro", async () => {
    const { codes } = await seedUser();

    expect(codes).toHaveLength(10);
    expect(new Set(codes).size).toBe(10);
    for (const code of codes) expect(code).toMatch(/^[A-Z2-9]{5}-[A-Z2-9]{5}$/);
  });

  it("redefine a senha com um código de recuperação e o consome", async () => {
    const { user, codes } = await seedUser();

    const result = await resetPasswordWithProof({
      method: "recovery_code",
      email: user.email,
      code: codes[0],
      password: NEW_PASSWORD,
    });

    expect(result.ok).toBe(true);
    expect(await countUnusedRecoveryCodes(user.id)).toBe(9);

    const stored = await findUserByEmail(user.email);
    expect(stored?.sessionVersion).toBe((user.sessionVersion ?? 1) + 1);
    expect(stored?.failedLoginAttempts).toBe(0);
    expect(stored?.lockedUntil).toBeNull();
    expect(await verifyPassword(NEW_PASSWORD, stored!.passwordHash)).toBe(true);
    expect(await verifyPassword(OLD_PASSWORD, stored!.passwordHash)).toBe(false);
  });

  it("rejeita a reutilização do mesmo código de recuperação", async () => {
    const { user, codes } = await seedUser();

    const first = await resetPasswordWithProof({
      method: "recovery_code",
      email: user.email,
      code: codes[0],
      password: NEW_PASSWORD,
    });
    expect(first.ok).toBe(true);

    const replay = await resetPasswordWithProof({
      method: "recovery_code",
      email: user.email,
      code: codes[0],
      password: OTHER_PASSWORD,
    });
    expect(replay.ok).toBe(false);
    if (!replay.ok) {
      expect(replay.code).toBe("INVALID_RECOVERY_PROOF");
      expect(replay.status).toBe(400);
    }

    const stored = await findUserByEmail(user.email);
    expect(await verifyPassword(NEW_PASSWORD, stored!.passwordHash)).toBe(true);
  });

  it("não revela reutilização de senha sem uma prova válida", async () => {
    const { user } = await seedUser();

    const result = await resetPasswordWithProof({
      method: "recovery_code",
      email: user.email,
      code: "AAAAA-BBBBB",
      password: OLD_PASSWORD,
    });

    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.code).toBe("INVALID_RECOVERY_PROOF");
    expect(await countUnusedRecoveryCodes(user.id)).toBe(10);
  });

  it("bloqueia a reutilização das 3 últimas senhas", async () => {
    const { user, codes } = await seedUser();

    const reuse = await resetPasswordWithProof({
      method: "recovery_code",
      email: user.email,
      code: codes[0],
      password: OLD_PASSWORD,
    });
    expect(reuse.ok).toBe(false);
    if (!reuse.ok) expect(reuse.code).toBe("PASSWORD_REUSED");

    // O código não é consumido quando a senha é rejeitada pela política.
    expect(await countUnusedRecoveryCodes(user.id)).toBe(10);

    const changed = await resetPasswordWithProof({
      method: "recovery_code",
      email: user.email,
      code: codes[1],
      password: NEW_PASSWORD,
    });
    expect(changed.ok).toBe(true);

    const oldAgain = await resetPasswordWithProof({
      method: "recovery_code",
      email: user.email,
      code: codes[2],
      password: OLD_PASSWORD,
    });
    expect(oldAgain.ok).toBe(false);
    if (!oldAgain.ok) expect(oldAgain.code).toBe("PASSWORD_REUSED");
  });

  it("redefine a senha pelo código TOTP e impede replay do mesmo código", async () => {
    const { user } = await seedUser();
    const secret = generateTotpSecret();
    await setTwoFactor(user.id, true, encryptSensitive(secret));
    const code = generateTotp(secret);

    const result = await resetPasswordWithProof({
      method: "totp",
      email: user.email,
      code,
      password: NEW_PASSWORD,
    });
    expect(result.ok).toBe(true);

    const stored = await findUserByEmail(user.email);
    expect(await verifyPassword(NEW_PASSWORD, stored!.passwordHash)).toBe(true);
    expect(stored?.totpLastUsedCounter).not.toBeNull();

    const replay = await resetPasswordWithProof({
      method: "totp",
      email: user.email,
      code,
      password: OTHER_PASSWORD,
    });
    expect(replay.ok).toBe(false);
    if (!replay.ok) expect(replay.code).toBe("INVALID_RECOVERY_PROOF");
  });

  it("não aceita TOTP quando o 2FA está desativado", async () => {
    const { user, codes } = await seedUser();
    const secret = generateTotpSecret();
    const code = generateTotp(secret);

    const result = await resetPasswordWithProof({
      method: "totp",
      email: user.email,
      code,
      password: NEW_PASSWORD,
    });

    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.code).toBe("INVALID_RECOVERY_PROOF");
    // Nenhum código de recuperação deve ser gasto nesse caminho.
    expect(await countUnusedRecoveryCodes(user.id)).toBe(codes.length);
  });

  it("rejeita senha fraca antes de consumir qualquer código", async () => {
    const { user, codes } = await seedUser();

    const result = await resetPasswordWithProof({
      method: "recovery_code",
      email: user.email,
      code: codes[0],
      password: "fraca",
    });

    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.code).toBe("WEAK_PASSWORD");
      expect(result.status).toBe(422);
    }
    expect(await countUnusedRecoveryCodes(user.id)).toBe(10);
  });
});
