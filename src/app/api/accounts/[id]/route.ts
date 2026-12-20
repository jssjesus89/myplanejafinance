import { apiError, clientIpHash, guardRequest, json, readJson, requireApiUser } from "@/lib/api";
import { addAuditLog, updateAccountForUser } from "@/lib/repository";
import { revalidateFinancialPaths } from "@/lib/revalidate";
import { accountUpdateSchema, firstError } from "@/lib/validators";

export const dynamic = "force-dynamic";

/**
 * Renomeia o rótulo neutro (`displayAlias`), ajusta `sortOrder` ou arquiva
 * (`isActive: false`) uma conta do próprio usuário. Auditoria `account.updated`
 * sem valores monetários nem nomes de banco.
 */
export async function PATCH(
  request: Request,
  context: { params: Promise<{ id: string }> },
) {
  const guard = await guardRequest(request);
  if (guard) return guard;

  const auth = await requireApiUser();
  if (auth.response) return auth.response;

  const body = await readJson(request);
  if (!body) return apiError("Corpo da requisição inválido.", 400);

  const parsed = accountUpdateSchema.safeParse(body);
  if (!parsed.success) return apiError(firstError(parsed.error), 422, "VALIDATION_ERROR");

  const { id } = await context.params;
  if (!id || id.length > 64) {
    return apiError("Conta não encontrada.", 404, "ACCOUNT_NOT_FOUND");
  }

  const account = await updateAccountForUser(auth.user.id, id, parsed.data);
  if (!account) return apiError("Conta não encontrada.", 404, "ACCOUNT_NOT_FOUND");

  await addAuditLog({
    userId: auth.user.id,
    action: "account.updated",
    ipHash: clientIpHash(request),
    metadata: {
      accountId: account.id,
      changedFields: Object.keys(parsed.data).sort(),
    },
  });
  revalidateFinancialPaths();

  return json({ ok: true, account });
}
