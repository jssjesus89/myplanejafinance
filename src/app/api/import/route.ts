import { apiError, clientIpHash, guardRequest, json, readJson, requireApiUser } from "@/lib/api";
import { rateLimit } from "@/lib/auth/rate-limit";
import { categorize, normalizeMerchantKey } from "@/lib/categorizer";
import { sanitizeDescription } from "@/lib/sanitizer";
import { fingerprint } from "@/lib/crypto";
import {
  addAuditLog,
  createImportBatch,
  createTransaction,
  getCategories,
  getMerchantRules,
  getTransactions,
  upsertMerchantRule,
} from "@/lib/repository";
import { firstError, importBatchSchema } from "@/lib/validators";
import type { SanitizedRow } from "@/lib/types";

export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  const guard = guardRequest(request);
  if (guard) return guard;

  const auth = await requireApiUser();
  if (auth.response) return auth.response;

  const limit = await rateLimit(`import:${auth.user.id}`, 10, 5 * 60 * 1000);
  if (!limit.success) {
    return apiError("Limite de importações atingido. Aguarde alguns minutos.", 429, "RATE_LIMITED");
  }

  const body = await readJson(request);
  if (!body) return apiError("Corpo da requisição inválido.", 400);

  // `.strict()` garante que campos desconhecidos (arquivo, CPF, conta etc.)
  // sejam rejeitados em vez de silenciosamente persistidos.
  const parsed = importBatchSchema.safeParse(body);
  if (!parsed.success) return apiError(firstError(parsed.error), 422, "VALIDATION_ERROR");

  const [categories, existing, rules] = await Promise.all([
    getCategories(auth.user.id),
    getTransactions(auth.user.id, { limit: 1000 }),
    getMerchantRules(auth.user.id),
  ]);

  const bySlug = new Map(categories.map((c) => [c.slug, c]));
  const existingPrints = new Set(
    existing.map((t) => fingerprint([t.occurredAt.slice(0, 10), t.amount.toFixed(2), t.description])),
  );
  const existingLoose = new Set(
    existing.map((t) => `${t.occurredAt.slice(0, 10)}|${t.amount.toFixed(2)}|${t.description.toLowerCase()}`),
  );

  let imported = 0;
  let skipped = 0;
  const learned = new Map<string, { slug: string; reimbursable: boolean }>();
  const errors: string[] = [];

  for (const [index, row] of parsed.data.rows.entries()) {
    const sanitized = sanitizeDescription(row.description);
    if (!sanitized.text) {
      skipped += 1;
      errors.push(`Linha ${index + 1}: descrição vazia após sanitização.`);
      continue;
    }

    const categorization = categorize({
      description: sanitized.text,
      amount: row.amount,
      merchantRules: rules,
    });

    const chosenSlug = row.categorySlug && bySlug.has(row.categorySlug)
      ? row.categorySlug
      : categorization.categorySlug;
    const category = bySlug.get(chosenSlug) ?? bySlug.get("compras-outros") ?? categories[0];
    const reimbursable = row.isReimbursable ?? categorization.isReimbursable;

    const occurredAt = new Date(`${row.date}T12:00:00`).toISOString();
    const print = fingerprint([row.date, row.amount.toFixed(2), sanitized.text]);
    const loose = `${row.date}|${row.amount.toFixed(2)}|${sanitized.text.toLowerCase()}`;
    if (existingPrints.has(print) || existingLoose.has(loose)) {
      skipped += 1;
      continue;
    }

    try {
      await createTransaction(auth.user.id, {
        type: "EXPENSE",
        description: sanitized.text,
        merchant: normalizeMerchantKey(sanitized.text) || null,
        amount: row.amount,
        occurredAt,
        categoryId: category?.id ?? null,
        isReimbursable: reimbursable,
        reimbursementStatus: reimbursable ? "PENDING" : "NONE",
        installmentCurrent: row.installmentCurrent ?? null,
        installmentTotal: row.installmentTotal ?? null,
        source: row.source,
        notes: null,
      });
      existingPrints.add(print);
      existingLoose.add(loose);
      imported += 1;

      const key = normalizeMerchantKey(sanitized.text);
      if (key && key.length >= 3 && categorization.matchedBy !== "fallback") {
        learned.set(key, { slug: chosenSlug, reimbursable });
      }
    } catch (error) {
      skipped += 1;
      errors.push(`Linha ${index + 1}: falha ao gravar.`);
      console.error("[import] linha", index, error);
    }
  }

  for (const [key, rule] of learned) {
    await upsertMerchantRule(auth.user.id, {
      merchantKey: key,
      categorySlug: rule.slug,
      reimbursable: rule.reimbursable,
    });
  }

  if (imported > 0) {
    await createImportBatch(auth.user.id, { rows: imported, source: parsed.data.source });
  }

  await addAuditLog({
    userId: auth.user.id,
    action: "import.batch",
    ipHash: clientIpHash(request),
    metadata: { imported, skipped, source: parsed.data.source, rulesLearned: learned.size },
  });

  return json({
    ok: true,
    imported,
    skipped,
    rulesLearned: learned.size,
    errors: errors.slice(0, 10),
    message: `${imported} lançamento(s) importado(s), ${skipped} ignorado(s).`,
  });
}

export type ImportResponseRow = SanitizedRow;
