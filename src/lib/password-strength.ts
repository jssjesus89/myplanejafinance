export type PasswordStrength = {
  ok: boolean;
  score: 0 | 1 | 2 | 3 | 4;
  entropyBits: number;
  label: string;
  color: string;
  issues: string[];
  checks: {
    length: boolean;
    upper: boolean;
    lower: boolean;
    number: boolean;
    symbol: boolean;
    noCommon: boolean;
  };
};

const COMMON_PASSWORDS = new Set([
  "senha123", "password", "12345678", "qwerty123", "admin123", "abcd1234",
  "senha@123", "brasil123", "123456789", "financeiro",
]);

/** Avaliação isomórfica (client + server) sem dependências nativas. */
export function evaluatePassword(password: string): PasswordStrength {
  const checks = {
    length: password.length >= 10,
    upper: /[A-Z]/.test(password),
    lower: /[a-z]/.test(password),
    number: /\d/.test(password),
    symbol: /[^A-Za-z0-9]/.test(password),
    noCommon: !COMMON_PASSWORDS.has(password.toLowerCase()),
  };

  let pool = 0;
  if (checks.lower) pool += 26;
  if (checks.upper) pool += 26;
  if (checks.number) pool += 10;
  if (checks.symbol) pool += 33;
  const entropyBits = pool > 0 ? Math.round(password.length * Math.log2(pool)) : 0;

  const passed = Object.values(checks).filter(Boolean).length;
  const score = (entropyBits >= 90 && passed >= 5
    ? 4
    : entropyBits >= 70 && passed >= 4
      ? 3
      : entropyBits >= 50 && passed >= 3
        ? 2
        : entropyBits >= 30
          ? 1
          : 0) as PasswordStrength["score"];

  const issues: string[] = [];
  if (!checks.length) issues.push("Use pelo menos 10 caracteres.");
  if (!checks.upper) issues.push("Inclua ao menos uma letra maiúscula.");
  if (!checks.lower) issues.push("Inclua ao menos uma letra minúscula.");
  if (!checks.number) issues.push("Inclua ao menos um número.");
  if (!checks.symbol) issues.push("Inclua ao menos um símbolo.");
  if (!checks.noCommon) issues.push("Esta senha é muito comum.");

  const labels = ["Muito fraca", "Fraca", "Razoável", "Forte", "Excelente"];
  const colors = ["#dc2626", "#f97316", "#eab308", "#16a34a", "#059669"];

  return {
    ok: checks.length && checks.upper && checks.lower && checks.number && checks.symbol && checks.noCommon,
    score,
    entropyBits,
    label: labels[score],
    color: colors[score],
    issues,
    checks,
  };
}
