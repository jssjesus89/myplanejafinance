import { logFailure } from "@/lib/logger";
import {
  apiError,
  clientIpHash,
  guardRequest,
  json,
  readJson,
  requireApiUser,
} from "@/lib/api";
import { addAuditLog, deleteInvestment, updateInvestment } from "@/lib/repository";
import { revalidateFinancialPaths } from "@/lib/revalidate";
import { firstError, investmentUpdateSchema } from "@/lib/validators";

export const dynamic = "force-dynamic";

type Params = { params: Promise<{ id: string }> };

/** Atualiza uma posição de investimento existente (escopo por usuário). */
export async function PATCH(request: Request, { params }: Params) {
  const guard = await guardRequest(request);
  if (guard) return guard;

  const auth = await requireApiUser();
  if (auth.response) return auth.response;

  const { id } = await params;
  const body = await readJson(request);
  if (!body) return apiError("Corpo da requisição inválido.", 400);

  const parsed = investmentUpdateSchema.safeParse(body);
  if (!parsed.success) return apiError(firstError(parsed.error), 422, "VALIDATION_ERROR");
  if (Object.keys(parsed.data).length === 0) {
    return apiError("Nenhum campo para atualizar.", 422, "VALIDATION_ERROR");
  }

  try {
    const investment = await updateInvestment(auth.user.id, id, parsed.data);
    if (!investment) return apiError("Posição não encontrada.", 404, "NOT_FOUND");
    await addAuditLog({
      userId: auth.user.id,
      action: "investment.updated",
      ipHash: clientIpHash(request),
      metadata: { kind: investment.kind },
    });
    revalidateFinancialPaths();
    return json({ ok: true, investment });
  } catch (error) {
    logFailure("error", "investments.update_failed", error);
    return apiError("Não foi possível atualizar a posição agora.", 500, "INTERNAL_ERROR");
  }
}

/** Remove uma posição de investimento existente. */
export async function DELETE(request: Request, { params }: Params) {
  const guard = await guardRequest(request);
  if (guard) return guard;

  const auth = await requireApiUser();
  if (auth.response) return auth.response;

  const { id } = await params;
  try {
    const removed = await deleteInvestment(auth.user.id, id);
    if (!removed) return apiError("Posição não encontrada.", 404, "NOT_FOUND");
    await addAuditLog({
      userId: auth.user.id,
      action: "investment.deleted",
      ipHash: clientIpHash(request),
    });
    revalidateFinancialPaths();
    return json({ ok: true });
  } catch (error) {
    logFailure("error", "investments.delete_failed", error);
    return apiError("Não foi possível remover a posição agora.", 500, "INTERNAL_ERROR");
  }
}
