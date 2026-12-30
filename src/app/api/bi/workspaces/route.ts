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
import { biIdSchema, biWorkspaceCreateSchema, biWorkspaceUpdateSchema } from "@/lib/bi/filter-schema";
import {
  createBiWorkspace,
  deleteBiWorkspace,
  listBiWorkspaces,
  updateBiWorkspace,
} from "@/lib/bi/persistence";
import { addAuditLog } from "@/lib/repository";
import { formatRetryAfterPtBr } from "@/lib/retry-after";
import { firstError } from "@/lib/validators";

export const dynamic = "force-dynamic";

const MAX_BI_BODY_BYTES = 64 * 1024;

function withCode(error: unknown): string {
  return error instanceof Error ? error.message : "";
}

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
    const workspaces = await listBiWorkspaces(auth.user.id);
    return json({ ok: true, workspaces });
  } catch (error) {
    logFailure("error", "bi.workspaces.get_failed", error);
    return apiError("Não foi possível carregar os painéis salvos.", 500, "INTERNAL_ERROR");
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
  const parsed = biWorkspaceCreateSchema.safeParse(body.data);
  if (!parsed.success) return apiError(firstError(parsed.error), 422, "VALIDATION_ERROR");

  try {
    const workspace = await createBiWorkspace(auth.user.id, parsed.data);
    await addAuditLog({
      userId: auth.user.id,
      action: "bi.workspace_created",
      ipHash: clientIpHash(request),
      metadata: {
        workspaceId: workspace.id,
        isDefault: workspace.isDefault,
        widgetCount: workspace.visibleWidgets.length,
      },
    });
    return json({ ok: true, workspace }, { status: 201 });
  } catch (error) {
    if (withCode(error) === "INVALID_LAYOUT") {
      return apiError("Layout inválido.", 422, "INVALID_LAYOUT");
    }
    logFailure("error", "bi.workspaces.create_failed", error);
    return apiError("Não foi possível salvar o painel.", 500, "INTERNAL_ERROR");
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
  const parsed = biWorkspaceUpdateSchema.safeParse(body.data);
  if (!parsed.success) return apiError(firstError(parsed.error), 422, "VALIDATION_ERROR");

  try {
    const workspace = await updateBiWorkspace(auth.user.id, parsed.data);
    if (!workspace) return apiError("Painel não encontrado.", 404, "NOT_FOUND");
    await addAuditLog({
      userId: auth.user.id,
      action: "bi.workspace_updated",
      ipHash: clientIpHash(request),
      metadata: {
        workspaceId: workspace.id,
        widgetCount: workspace.visibleWidgets.length,
        nameChanged: parsed.data.name !== undefined,
        layoutChanged: parsed.data.layout !== undefined,
        widgetsChanged: parsed.data.visibleWidgets !== undefined,
        isDefault: workspace.isDefault,
      },
    });
    return json({ ok: true, workspace });
  } catch (error) {
    if (withCode(error) === "INVALID_LAYOUT") {
      return apiError("Layout inválido.", 422, "INVALID_LAYOUT");
    }
    logFailure("error", "bi.workspaces.update_failed", error);
    return apiError("Não foi possível atualizar o painel.", 500, "INTERNAL_ERROR");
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
    const deleted = await deleteBiWorkspace(auth.user.id, idResult.id);
    if (!deleted) return apiError("Painel não encontrado.", 404, "NOT_FOUND");
    await addAuditLog({
      userId: auth.user.id,
      action: "bi.workspace_deleted",
      ipHash: clientIpHash(request),
      metadata: { workspaceId: idResult.id },
    });
    return json({ ok: true });
  } catch (error) {
    logFailure("error", "bi.workspaces.delete_failed", error);
    return apiError("Não foi possível excluir o painel.", 500, "INTERNAL_ERROR");
  }
}
