#!/usr/bin/env node
/**
 * Varredura defensiva de PII/segredos em arquivos versionáveis.
 * - Não imprime valores encontrados (apenas arquivo:linha e regra).
 * - Cobre tests/, e2e/, docs/ e fixtures com regras específicas, sem exclusão cega.
 */
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";

const TEXT_EXT =
  /\.(?:ts|tsx|js|mjs|cjs|json|md|txt|ya?ml|sql|prisma|csv|example|html|css)$/i;
const ALWAYS_SKIP = [
  /^node_modules\//,
  /^\.next\//,
  /^\.git\//,
  /^test-results\//,
  /^playwright-report\//,
  /^package-lock\.json$/,
  /^docs\/Documentacao-Tecnica\.pdf$/,
  /^docs\/Manual-do-Usuario\.pdf$/,
];

function listFiles() {
  const out = execFileSync("git", ["ls-files", "-z", "--cached", "--others", "--exclude-standard"], {
    encoding: "utf8",
    maxBuffer: 20 * 1024 * 1024,
  });
  return out
    .split("\0")
    .filter(Boolean)
    .map((file) => file.replace(/\\/g, "/"))
    .filter((file) => !ALWAYS_SKIP.some((pattern) => pattern.test(file)));
}

function validCpf(digits) {
  if (!/^\d{11}$/.test(digits) || /^(\d)\1{10}$/.test(digits)) return false;
  const calc = (length) => {
    let sum = 0;
    for (let i = 0; i < length; i += 1) sum += Number(digits[i]) * (length + 1 - i);
    const rest = (sum * 10) % 11;
    return rest === 10 ? 0 : rest;
  };
  return calc(9) === Number(digits[9]) && calc(10) === Number(digits[10]);
}

function validCnpj(digits) {
  if (!/^\d{14}$/.test(digits) || /^(\d)\1{13}$/.test(digits)) return false;
  const calc = (length) => {
    const weights = length === 12 ? [5, 4, 3, 2, 9, 8, 7, 6, 5, 4, 3, 2] : [6, 5, 4, 3, 2, 9, 8, 7, 6, 5, 4, 3, 2];
    let sum = 0;
    for (let i = 0; i < length; i += 1) sum += Number(digits[i]) * weights[i];
    const rest = sum % 11;
    return rest < 2 ? 0 : 11 - rest;
  };
  return calc(12) === Number(digits[12]) && calc(13) === Number(digits[13]);
}

function luhn(digits) {
  if (!/^\d{13,19}$/.test(digits) || /^0+$/.test(digits)) return false;
  let sum = 0;
  let double = false;
  for (let i = digits.length - 1; i >= 0; i -= 1) {
    let value = Number(digits[i]);
    if (double) {
      value *= 2;
      if (value > 9) value -= 9;
    }
    sum += value;
    double = !double;
  }
  return sum % 10 === 0;
}

const ALLOW_MARKERS =
  /(?:exemplo|example|sint[eé]tic|synthetic|placeholder|fict[ií]ci|fixture|teste|dummy|redacted|removido|anonimiz)/i;
const FIXTURE_ROOTS = /^(?:tests\/fixtures\/|e2e\/fixtures\/|docs\/|prisma\/|src\/lib\/demo-data\.ts$)/;

const RULES = [
  {
    id: "comentario-dados-reais",
    pattern: /(?:holerites?\s+reais?\b|fixtures?\s+(?:de\s+|dos\s+)?holerites?\s+reais|derivad[oa]s?\s+de\s+(?:documentos?|holerites?)\s+reais|real\s+payslip|real\s+document\s+data)/gi,
  },
  {
    id: "email-pessoal",
    pattern: /[A-Z0-9._%+-]+@(?:gmail|hotmail|outlook|yahoo|icloud|live|uol|bol)\.com(?:\.br)?/gi,
  },
  {
    id: "segredo-hardcoded",
    pattern: /(?:sk_live_[A-Za-z0-9]{8,}|rk_live_[A-Za-z0-9]{8,}|AIza[0-9A-Za-z_-]{20,}|ghp_[A-Za-z0-9]{20,}|xox[baprs]-[A-Za-z0-9-]{10,}|npg_[A-Za-z0-9]{12,}|-----BEGIN (?:RSA |EC )?PRIVATE KEY-----)/g,
  },
  {
    id: "connection-string-real",
    pattern: /postgres(?:ql)?:\/\/[^"'\s]+:[^"'\s]+@[^"'\s]+/gi,
    accept: (match) =>
      /(?:example|exemplo|usuario:senha@host|user:pass@localhost|localhost|127\.0\.0\.1|placeholder|dummy)/i.test(match),
  },
];

const findings = [];
for (const file of listFiles()) {
  if (file.endsWith(".pdf")) {
    if (
      /(?:holerite|fatura|extrato|contracheque)/i.test(file) &&
      !/(?:sint[eé]tic|synthetic|exemplo|fixture|teste)/i.test(file)
    ) {
      findings.push({ file, line: 0, rule: "pdf-sem-marcador-sintetico" });
    }
    continue;
  }
  if (!TEXT_EXT.test(file)) continue;
  let text;
  try {
    text = readFileSync(file, "utf8");
  } catch {
    continue;
  }
  const lines = text.split(/\r?\n/);
  lines.forEach((line, index) => {
    const lineNo = index + 1;
    for (const rule of RULES) {
      rule.pattern.lastIndex = 0;
      for (const match of line.matchAll(rule.pattern)) {
        if (rule.accept?.(match[0])) continue;
        findings.push({ file, line: lineNo, rule: rule.id });
      }
    }
    if (!FIXTURE_ROOTS.test(file)) return;
    if (ALLOW_MARKERS.test(line)) return;
    for (const match of line.matchAll(/\b\d{3}\.\d{3}\.\d{3}-\d{2}\b/g)) {
      if (validCpf(match[0].replace(/\D/g, ""))) {
        findings.push({ file, line: lineNo, rule: "cpf-valido-em-fixture-doc" });
      }
    }
    for (const match of line.matchAll(/\b\d{2}\.?\d{3}\.?\d{3}\/?\d{4}-?\d{2}\b/g)) {
      if (validCnpj(match[0].replace(/\D/g, ""))) {
        findings.push({ file, line: lineNo, rule: "cnpj-valido-em-fixture-doc" });
      }
    }
    for (const match of line.matchAll(
      /\b(?:\d{13,19}|\d{4}([ -])\d{4}\1\d{4}\1\d{4})\b/g,
    )) {
      if (luhn(match[0].replace(/\D/g, ""))) {
        findings.push({ file, line: lineNo, rule: "cartao-luhn-em-fixture-doc" });
      }
    }
  });
}

if (findings.length > 0) {
  const unique = new Map(findings.map((item) => [`${item.file}:${item.line}:${item.rule}`, item]));
  console.error("Possível PII/segredo encontrado (valores omitidos):");
  for (const item of [...unique.values()].slice(0, 50)) {
    console.error(`  ${item.file}:${item.line} [${item.rule}]`);
  }
  console.error(`Total: ${unique.size} ocorrência(s).`);
  process.exit(1);
}
console.log("Scan de PII/segredos: nenhum achado.");
