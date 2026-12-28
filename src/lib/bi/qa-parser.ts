/**
 * Q&A estruturado 100% local e determinístico (zero IA/LLM/rede).
 *
 * Tokens suportados:
 *   tipo:saida | tipo:entrada | tipo:estorno | tipo:transferencia
 *   categoria:<slug|id|nome>  (com aspas se tiver espaços)
 *   conta:Conta 01 | conta:"Conta 01"
 *   valor:>500 | valor:>=500 | valor:<1000 | valor:<=1000
 *   periodo:ultimos-3-meses | periodo:mes-atual | periodo:2026-08
 *   escopo:pessoal | escopo:profissional
 *   manual:sim | manual:nao
 *   texto:<termo livre> (ou palavras soltas)
 *
 * A saída é validada por `biFiltersSchema` (Zod `.strict()`), os valores são
 * normalizados/sanitizados (nunca HTML) e chaves desconhecidas viram erro.
 */
import { parseMoneyToCentsBigInt } from "@/lib/money";
import {
  biFiltersSchema,
  cloneBiFilters,
  createDefaultBiFilters,
  type BiAmountRange,
  type BiFilters,
  type BiPersistedFilters,
} from "./filter-schema";

export type BiQaCatalog = {
  accounts: Array<{ id: string; alias: string }>;
  categories: Array<{ id: string; slug: string; label: string }>;
  months: string[];
  currentMonth: string;
};

export type BiQaAppliedToken = { raw: string; key: string };

export type BiQaParseResult = {
  ok: boolean;
  filters: BiFilters;
  patch: Partial<BiPersistedFilters> & {
    search?: string;
    amountRangeCents?: BiAmountRange | null;
  };
  applied: BiQaAppliedToken[];
  errors: string[];
};

type Token = { key?: string; value?: string; quoted?: boolean };

function normalizeText(value: string): string {
  return value
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .trim();
}

/** Remove caracteres de controle e delimitadores HTML; nunca interpreta markup. */
export function sanitizeBiSearch(raw: string): string {
  return String(raw ?? "")
    .replace(/[\u0000-\u001f\u007f]/g, " ")
    .replace(/[<>"'`]/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 80);
}

function tokenize(question: string): Token[] {
  const tokens: Token[] = [];
  const regex = /([A-Za-z_][A-Za-z0-9_]*):(?:"([^"]*)"|'([^']*)'|(\S+))|"([^"]*)"|'([^']*)'|(\S+)/g;
  let match: RegExpExecArray | null;
  while ((match = regex.exec(question))) {
    const rawKey = match[1];
    if (rawKey) {
      const value = match[2] ?? match[3] ?? match[4] ?? "";
      tokens.push({ key: rawKey, value, quoted: match[2] !== undefined || match[3] !== undefined });
    } else {
      const quotedValue = match[5] ?? match[6];
      if (quotedValue !== undefined) tokens.push({ value: quotedValue, quoted: true });
      else if (match[7]) tokens.push({ value: match[7] });
    }
  }
  return tokens;
}

function parseType(value: string): "INCOME" | "EXPENSE" | "REFUND" | "TRANSFER" | null {
  const key = normalizeText(value);
  if (["entrada", "receita", "income", "in"].includes(key)) return "INCOME";
  if (["saida", "despesa", "expense", "out"].includes(key)) return "EXPENSE";
  if (["estorno", "refund"].includes(key)) return "REFUND";
  if (["transferencia", "transfer", "transferencias"].includes(key)) return "TRANSFER";
  return null;
}

function parseScope(value: string): "PERSONAL" | "PROFESSIONAL" | null {
  const key = normalizeText(value);
  if (["pessoal", "personal", "pf"].includes(key)) return "PERSONAL";
  if (["profissional", "professional", "trabalho", "work", "pj"].includes(key)) return "PROFESSIONAL";
  return null;
}

function parseBoolean(value: string): boolean | null {
  const key = normalizeText(value);
  if (["sim", "true", "1", "yes", "s"].includes(key)) return true;
  if (["nao", "false", "0", "no", "n"].includes(key)) return false;
  return null;
}

function parsePeriod(value: string, catalog: BiQaCatalog): string[] | null {
  const key = normalizeText(value);
  const months = [...catalog.months].sort();
  if (["mes-atual", "current-month", "current"].includes(key)) return [catalog.currentMonth];
  const lastN = /^(?:ultimos|last)[-_](\d{1,2})[-_](?:meses|months)$/.exec(key);
  if (lastN) {
    const count = Math.max(1, Math.min(36, Number(lastN[1])));
    if (months.length > 0) return months.slice(-count);
    const out: string[] = [];
    const [year, month] = catalog.currentMonth.split("-").map(Number);
    if (!Number.isFinite(year) || !Number.isFinite(month)) return [catalog.currentMonth];
    for (let offset = 0; offset < count; offset += 1) {
      const date = new Date(Date.UTC(year, month - 1 - offset, 1));
      out.push(`${date.getUTCFullYear()}-${String(date.getUTCMonth() + 1).padStart(2, "0")}`);
    }
    return out.sort();
  }
  if (/^\d{4}-(?:0[1-9]|1[0-2])$/.test(value.trim())) return [value.trim()];
  return null;
}

function parseAmountRange(
  value: string,
  current: BiAmountRange | null,
): BiAmountRange | null | "invalid" {
  const match = /^(>=|<=|>|<)(.+)$/.exec(value.trim());
  if (!match) return "invalid";
  const operator = match[1]!;
  const operand = match[2]!.trim();
  const parsed = parseMoneyToCentsBigInt(operand);
  if (parsed === null || parsed < 0n || parsed > BigInt(Number.MAX_SAFE_INTEGER)) return "invalid";
  const cents = Number(parsed);
  const base: BiAmountRange = current ? { ...current } : { min: null, max: null };
  if (operator === ">" || operator === ">=") base.min = operator === ">" ? cents + 1 : cents;
  else base.max = operator === "<" ? cents - 1 : cents;
  if (base.max !== null && base.max < 0) return "invalid";
  if (base.min !== null && base.max !== null && base.min > base.max) return "invalid";
  return base;
}

function findCategory(
  value: string,
  catalog: BiQaCatalog,
): { id: string; slug: string; label: string } | null {
  const key = normalizeText(value);
  return (
    catalog.categories.find(
      (category) =>
        category.id === value.trim() ||
        normalizeText(category.slug) === key ||
        normalizeText(category.label) === key,
    ) ?? null
  );
}

function findAccount(value: string, catalog: BiQaCatalog): { id: string; alias: string } | null {
  const key = normalizeText(value);
  return (
    catalog.accounts.find(
      (account) => account.id === value.trim() || normalizeText(account.alias) === key,
    ) ?? null
  );
}

function uniq<T>(items: T[]): T[] {
  return Array.from(new Set(items));
}

export function parseBiQuestion(
  question: string,
  catalog: BiQaCatalog,
  baseFilters?: BiFilters,
): BiQaParseResult {
  const base = baseFilters ? cloneBiFilters(baseFilters) : createDefaultBiFilters();
  const candidate: BiFilters = cloneBiFilters(base);
  const patch: BiQaParseResult["patch"] = {};
  const applied: BiQaAppliedToken[] = [];
  const errors: string[] = [];
  const tokens = tokenize(String(question ?? "").slice(0, 240));
  if (tokens.length === 0) {
    return { ok: false, filters: base, patch, applied, errors: ["bi.qa.error.empty"] };
  }
  const freeWords: string[] = [];
  const mentioned = {
    accounts: false,
    categories: false,
    scopes: false,
    types: false,
    months: false,
    manual: false,
    search: false,
    amount: false,
  };
  let amountRange: BiAmountRange | null = base.amountRangeCents ? { ...base.amountRangeCents } : null;

  for (let tokenIndex = 0; tokenIndex < tokens.length; tokenIndex += 1) {
    const token = tokens[tokenIndex]!;
    if (!token.key) {
      if (token.value) freeWords.push(token.value);
      continue;
    }
    const key = token.key.toLowerCase();
    let rawValue = (token.value ?? "").trim();
    // Suporta `conta:Conta 01` sem aspas (alias neutro com espaço).
    if (
      (key === "conta" || key === "account") &&
      /^conta$/i.test(rawValue) &&
      tokens[tokenIndex + 1] &&
      !tokens[tokenIndex + 1]!.key &&
      /^\d{1,3}$/.test(tokens[tokenIndex + 1]!.value ?? "")
    ) {
      rawValue = `${rawValue} ${tokens[tokenIndex + 1]!.value}`;
      tokenIndex += 1;
    }
    const rawToken = `${key}:${rawValue}`;
    if (rawValue.length === 0) {
      errors.push(`bi.qa.error.emptyValue:${key}`);
      continue;
    }
    if (key === "tipo" || key === "type") {
      const type = parseType(rawValue);
      if (!type) {
        errors.push("bi.qa.error.type");
        continue;
      }
      candidate.types = uniq([...(mentioned.types ? candidate.types : []), type]);
      mentioned.types = true;
      patch.types = candidate.types;
      applied.push({ raw: rawToken, key: "type" });
    } else if (key === "escopo" || key === "scope") {
      const scope = parseScope(rawValue);
      if (!scope) {
        errors.push("bi.qa.error.scope");
        continue;
      }
      candidate.scopes = uniq([...(mentioned.scopes ? candidate.scopes : []), scope]);
      mentioned.scopes = true;
      patch.scopes = candidate.scopes;
      applied.push({ raw: rawToken, key: "scope" });
    } else if (key === "categoria" || key === "category") {
      const category = findCategory(rawValue, catalog);
      if (!category) {
        errors.push("bi.qa.error.category");
        continue;
      }
      candidate.categories = uniq([
        ...(mentioned.categories ? candidate.categories : []),
        category.id,
      ]);
      mentioned.categories = true;
      patch.categories = candidate.categories;
      applied.push({ raw: `categoria:${category.slug}`, key: "category" });
    } else if (key === "conta" || key === "account") {
      if (normalizeText(rawValue) === "todas" || normalizeText(rawValue) === "all") {
        candidate.accounts = [];
        mentioned.accounts = true;
        patch.accounts = [];
        applied.push({ raw: "conta:todas", key: "account" });
        continue;
      }
      const account = findAccount(rawValue, catalog);
      if (!account) {
        errors.push("bi.qa.error.account");
        continue;
      }
      candidate.accounts = uniq([...(mentioned.accounts ? candidate.accounts : []), account.id]);
      mentioned.accounts = true;
      patch.accounts = candidate.accounts;
      applied.push({ raw: `conta:${account.alias}`, key: "account" });
    } else if (key === "valor" || key === "amount" || key === "value") {
      const range = parseAmountRange(rawValue, amountRange);
      if (range === "invalid") {
        errors.push("bi.qa.error.amount");
        continue;
      }
      amountRange = range;
      mentioned.amount = true;
      candidate.amountRangeCents = range;
      patch.amountRangeCents = range;
      applied.push({ raw: rawToken, key: "amount" });
    } else if (key === "periodo" || key === "period") {
      const months = parsePeriod(rawValue, catalog);
      if (!months || months.length === 0) {
        errors.push("bi.qa.error.period");
        continue;
      }
      candidate.months = months;
      mentioned.months = true;
      patch.months = months;
      applied.push({ raw: rawToken, key: "month" });
    } else if (key === "manual") {
      const flag = parseBoolean(rawValue);
      if (flag === null) {
        errors.push("bi.qa.error.manual");
        continue;
      }
      candidate.manualOnly = flag;
      mentioned.manual = true;
      patch.manualOnly = flag;
      applied.push({ raw: rawToken, key: "manual" });
    } else if (key === "texto" || key === "text" || key === "busca" || key === "search") {
      const safe = sanitizeBiSearch(rawValue);
      if (!safe) {
        errors.push("bi.qa.error.search");
        continue;
      }
      candidate.search = safe;
      mentioned.search = true;
      patch.search = safe;
      applied.push({ raw: `texto:${safe}`, key: "search" });
    } else {
      // Palavra desconhecida com `chave:valor` é rejeitada explicitamente.
      errors.push(`bi.qa.error.unknownToken:${key.slice(0, 24)}`);
    }
  }

  if (freeWords.length > 0) {
    const safe = sanitizeBiSearch(freeWords.join(" "));
    if (safe) {
      candidate.search = safe;
      mentioned.search = true;
      patch.search = safe;
      applied.push({ raw: `texto:${safe}`, key: "search" });
    }
  }

  const parsed = biFiltersSchema.safeParse(candidate);
  if (!parsed.success) {
    return {
      ok: false,
      filters: base,
      patch,
      applied,
      errors: errors.length > 0 ? errors : ["bi.qa.error.invalid"],
    };
  }
  // Preserva crossFilter/What-If existentes, mas nunca aceita campos extras.
  const safeFilters: BiFilters = {
    ...parsed.data,
    crossFilterSource: base.crossFilterSource,
    whatIf: { ...base.whatIf },
  };
  return {
    ok: errors.length === 0 && applied.length > 0,
    filters: errors.length === 0 ? safeFilters : base,
    patch,
    applied,
    errors,
  };
}

/** Sugestões de autocomplete (chips/tokens) determinísticas. */
export function getBiQaSuggestions(catalog: BiQaCatalog, query = ""): string[] {
  const base = [
    "tipo:saida",
    "tipo:entrada",
    "tipo:transferencia",
    "periodo:ultimos-3-meses",
    "periodo:mes-atual",
    "escopo:pessoal",
    "escopo:profissional",
    "manual:sim",
    "valor:>500",
    ...catalog.categories.slice(0, 6).map((category) => `categoria:${category.slug}`),
    ...catalog.accounts.slice(0, 3).map((account) => `conta:"${account.alias}"`),
  ];
  const needle = normalizeText(query);
  const unique = Array.from(new Set(base));
  if (!needle) return unique.slice(0, 12);
  return unique.filter((item) => normalizeText(item).includes(needle)).slice(0, 12);
}
