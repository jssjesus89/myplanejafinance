import { logFailure } from "@/lib/logger";
import {
  apiError,
  guardRequest,
  json,
  rateLimitError,
  readJsonLimited,
  requireApiUser,
} from "@/lib/api";
import { rateLimit } from "@/lib/auth/rate-limit";
import { formatRetryAfterPtBr } from "@/lib/retry-after";
import { AccountPepperUnavailableError } from "@/lib/accounts/privacy";
import { buildImportDiffPreview, resolvePreviewImportAccount } from "@/lib/repository";
import { sanitizeLegacyImportMetadata } from "@/lib/import/metadata";
import {
  MAX_IMPORT_BYTES,
  MAX_IMPORT_ROWS,
  firstError,
  importPreviewDiffSchema,
} from "@/lib/validators";
import type { DocumentMetadata } from "@/lib/import/types";

export const dynamic = "force-dynamic";

/**
 * POST /api/import/preview-diff — comparação read-only (sem persistência).
 *
 * Recebe o mesmo payload sanitizado do import + `contentHash` + `targetAccount`
 * (BANK_STATEMENT), re-sanitiza descrições no servidor e devolve apenas o
 * resumo do documento (NEW_DOCUMENT | IDENTICAL_DOCUMENT | DOCUMENT_WITH_DIFFS,
 * data da importação anterior, diff de metadados) e os itens classificados
 * (UNCHANGED | DIFF_FOUND | NEW) com before × after, diffFields,
 * expectedUpdatedAt e flags. Escopo estrito por userId; zero PII/banco.
 */
export async function POST(request: Request) {
  const guard = await guardRequest(request);
  if (guard) return guard;

  const auth = await requireApiUser();
  if (auth.response) return auth.response;

  const limit = await rateLimit(`import-preview:${auth.user.id}`, 30, 5 * 60 * 1000);
  if (!limit.success) {
    return rateLimitError(
      limit,
      `Limite de comparações de importação atingido. Aguarde ${formatRetryAfterPtBr(limit.retryAfterSeconds)}.`,
      "RATE_LIMITED",
    );
  }

  const bodyResult = await readJsonLimited<Record<string, unknown>>(request, MAX_IMPORT_BYTES);
  if (!bodyResult.ok) {
    return apiError(bodyResult.message, bodyResult.status, bodyResult.code);
  }
  const body = bodyResult.data;

  if (
    body &&
    typeof body === "object" &&
    Array.isArray((body as { rows?: unknown }).rows) &&
    ((body as { rows: unknown[] }).rows.length > MAX_IMPORT_ROWS)
  ) {
    return apiError(
      `Limite de ${MAX_IMPORT_ROWS} linhas por importação excedido.`,
      400,
      "PAYLOAD_TOO_LARGE",
    );
  }

  const parsed = importPreviewDiffSchema.safeParse(body);
  if (!parsed.success) return apiError(firstError(parsed.error), 422, "VALIDATION_ERROR");
  const safeMetadata = parsed.data.metadata
    ? (sanitizeLegacyImportMetadata(
        parsed.data.metadata as Record<string, unknown>,
      ) as DocumentMetadata)
    : undefined;

  const documentType = parsed.data.documentType ?? null;
  let resolvedAccount = null;
  try {
    resolvedAccount = await resolvePreviewImportAccount(auth.user.id, {
      documentType,
      metadata: safeMetadata ?? null,
      targetAccount: parsed.data.targetAccount ?? null,
      accountMatchKey: parsed.data.accountMatchKey ?? null,
    });
  } catch (error) {
    if (error instanceof AccountPepperUnavailableError) {
      logFailure("error", "import.preview_account_pepper_unavailable", new Error("unavailable"));
      return apiError(
        "Serviço de importação temporariamente indisponível. Tente novamente em instantes.",
        503,
        "ACCOUNT_PEPPER_UNAVAILABLE",
      );
    }
    const code = (error as Error & { code?: string })?.code;
    if (code === "ACCOUNT_NOT_FOUND") {
      return apiError("Conta selecionada não encontrada.", 422, "ACCOUNT_NOT_FOUND");
    }
    if (code === "ACCOUNT_INACTIVE") {
      return apiError(
        "A conta selecionada está arquivada. Reative a conta antes de importar.",
        422,
        "ACCOUNT_INACTIVE",
      );
    }
    throw error;
  }

  const preview = await buildImportDiffPreview(auth.user.id, {
    documentType,
    metadata: safeMetadata ?? null,
    contracts: (parsed.data.contracts ?? []).map((contract) => ({
      mode: contract.mode,
      debtId: contract.debtId,
    })),
    rows: parsed.data.rows.map((row) => ({
      date: row.date,
      description: row.description,
      amount: row.amount,
      type: row.type,
      manualAmountOverride: row.manualAmountOverride === true,
      manualTypeOverride: row.manualTypeOverride === true,
      installmentCurrent: row.installmentCurrent ?? null,
      installmentTotal: row.installmentTotal ?? null,
      paymentMethod: row.paymentMethod ?? null,
    })),
    contentHash: parsed.data.contentHash ?? null,
    targetAccountId: resolvedAccount?.id ?? null,
    targetAccountIsNew: parsed.data.targetAccount?.mode === "NEW",
  });

  return json({ ok: true, ...preview });
}
