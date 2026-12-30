import { logFailure } from "@/lib/logger";
import {
  apiError,
  clientIpHash,
  guardRequest,
  json,
  rateLimitError,
  readJsonLimited,
  requireApiUser,
} from "@/lib/api";
import { rateLimit } from "@/lib/auth/rate-limit";
import { biBookmarkCreateSchema, biBookmarkUpdateSchema, biIdSchema } from "@/lib/bi/filter-schema";
import {
  createBiBookmark,
  deleteBiBookmark,
  listBiBookmarks,
  updateBiBookmark,
} from "@/lib/bi/persistence";
import { addAuditLog } from "@/lib/repository";
import { formatRetryAfterPtBr } from "@/lib/retry-after";
import { firstError } from "@/lib/validators";

export const dynamic = "force-dynamic";

const MAX_BI_BODY_BYTES = 64 * 1024;

async function readIdFromRequest(request: Request): Promise<{ ok: true; id: string } | { ok: false; response: Response }> {
  const body = await readJsonLimited<unknown>(request, 4096);
  if (body.ok) {
    const parsed = biIdSchema.safeParse(body.data);
    if (parsed.success) return { ok: true, id: parsed.data.id };
    return {
      ok: false,
      response: apiError(firstError(parsed.error), 422, "VALIDATION_ERROR"),
    };
  }
  const url = new URL(request.url);
  const parsedQuery = biIdSchema.safeParse({ id: url.searchParams.get("id") ?? "" });
  if (parsedQuery.success) return { ok: true, id: parsedQuery.data.id };
  return { ok: false, response: apiError("Dados inválidos.", 400, "INVALID_BODY") };
}

export async function GET() {
  const auth = await requireApiUser();
  if (auth.response) return auth.response;

  const limit = await rateLimit(`bi-read:${auth.user.id}`, 120, 60 * 1000);
  if (!limit.success) {
    return rateLimitError(
      limit,
      `Limite de consultas do Estúdio BI atingido. Aguarde ${formatRetryAfterPtBr(limit.retryAfterSeconds)}.`,
      "RATE_LIMITED",
    );
  }
  try {
    const bookmarks = await listBiBookmarks(auth.user.id);
    return json({ ok: true, bookmarks });
  } catch (error) {
    logFailure("error", "bi.bookmarks.get_failed", error);
    return apiError("Não foi possível carregar os bookmarks.", 500, "INTERNAL_ERROR");
  }
}

export async function POST(request: Request) {
  const guard = await guardRequest(request);
  if (guard) return guard;
  const auth = await requireApiUser();
  if (auth.response) return auth.response;

  const limit = await rateLimit(`bi-write:${auth.user.id}`, 60, 5 * 60 * 1000);
  if (!limit.success) {
    return rateLimitError(
      limit,
      `Limite de operações do Estúdio BI atingido. Aguarde ${formatRetryAfterPtBr(limit.retryAfterSeconds)}.`,
      "RATE_LIMITED",
    );
  }

  const body = await readJsonLimited(request, MAX_BI_BODY_BYTES);
  if (!body.ok) return apiError(body.message, body.status, body.code);
  const parsed = biBookmarkCreateSchema.safeParse(body.data);
  if (!parsed.success) return apiError(firstError(parsed.error), 422, "VALIDATION_ERROR");

  try {
    const bookmark = await createBiBookmark(auth.user.id, parsed.data);
    if (!bookmark) {
      return apiError("Painel selecionado não encontrado.", 404, "WORKSPACE_NOT_FOUND");
    }
    await addAuditLog({
      userId: auth.user.id,
      action: "bi.bookmark_created",
      ipHash: clientIpHash(request),
      metadata: {
        bookmarkId: bookmark.id,
        workspaceId: bookmark.workspaceId,
        hasCameraPreset: bookmark.cameraPreset !== null,
      },
    });
    return json({ ok: true, bookmark }, { status: 201 });
  } catch (error) {
    logFailure("error", "bi.bookmarks.create_failed", error);
    return apiError("Não foi possível salvar o bookmark.", 500, "INTERNAL_ERROR");
  }
}

export async function PATCH(request: Request) {
  const guard = await guardRequest(request);
  if (guard) return guard;
  const auth = await requireApiUser();
  if (auth.response) return auth.response;

  const limit = await rateLimit(`bi-write:${auth.user.id}`, 60, 5 * 60 * 1000);
  if (!limit.success) {
    return rateLimitError(
      limit,
      `Limite de operações do Estúdio BI atingido. Aguarde ${formatRetryAfterPtBr(limit.retryAfterSeconds)}.`,
      "RATE_LIMITED",
    );
  }

  const body = await readJsonLimited(request, MAX_BI_BODY_BYTES);
  if (!body.ok) return apiError(body.message, body.status, body.code);
  const parsed = biBookmarkUpdateSchema.safeParse(body.data);
  if (!parsed.success) return apiError(firstError(parsed.error), 422, "VALIDATION_ERROR");

  try {
    const bookmark = await updateBiBookmark(auth.user.id, parsed.data);
    if (!bookmark) return apiError("Bookmark não encontrado.", 404, "NOT_FOUND");
    await addAuditLog({
      userId: auth.user.id,
      action: "bi.bookmark_updated",
      ipHash: clientIpHash(request),
      metadata: {
        bookmarkId: bookmark.id,
        nameChanged: parsed.data.name !== undefined,
        filtersChanged: parsed.data.filters !== undefined,
        cameraChanged: parsed.data.cameraPreset !== undefined,
        workspaceChanged: parsed.data.workspaceId !== undefined,
      },
    });
    return json({ ok: true, bookmark });
  } catch (error) {
    logFailure("error", "bi.bookmarks.update_failed", error);
    return apiError("Não foi possível atualizar o bookmark.", 500, "INTERNAL_ERROR");
  }
}

export async function DELETE(request: Request) {
  const guard = await guardRequest(request);
  if (guard) return guard;
  const auth = await requireApiUser();
  if (auth.response) return auth.response;

  const limit = await rateLimit(`bi-write:${auth.user.id}`, 60, 5 * 60 * 1000);
  if (!limit.success) {
    return rateLimitError(
      limit,
      `Limite de operações do Estúdio BI atingido. Aguarde ${formatRetryAfterPtBr(limit.retryAfterSeconds)}.`,
      "RATE_LIMITED",
    );
  }

  const idResult = await readIdFromRequest(request);
  if (!idResult.ok) return idResult.response;

  try {
    const deleted = await deleteBiBookmark(auth.user.id, idResult.id);
    if (!deleted) return apiError("Bookmark não encontrado.", 404, "NOT_FOUND");
    await addAuditLog({
      userId: auth.user.id,
      action: "bi.bookmark_deleted",
      ipHash: clientIpHash(request),
      metadata: { bookmarkId: idResult.id },
    });
    return json({ ok: true });
  } catch (error) {
    logFailure("error", "bi.bookmarks.delete_failed", error);
    return apiError("Não foi possível excluir o bookmark.", 500, "INTERNAL_ERROR");
  }
}
