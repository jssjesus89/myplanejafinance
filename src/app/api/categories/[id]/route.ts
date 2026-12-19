import { apiError, clientIpHash, guardRequest, json, readJson, requireApiUser } from "@/lib/api";
import { addAuditLog, deleteCategory, updateCategory } from "@/lib/repository";
import { revalidateFinancialPaths } from "@/lib/revalidate";
import { categoryUpdateSchema, firstError } from "@/lib/validators";

export const dynamic = "force-dynamic";

export async function PATCH(request: Request, context: { params: Promise<{ id: string }> }) {
  const guard = await guardRequest(request);
  if (guard) return guard;

  const auth = await requireApiUser();
  if (auth.response) return auth.response;

  const { id } = await context.params;
  const body = await readJson(request);
  if (!body) return apiError("Corpo da requisição inválido.", 400);

  const parsed = categoryUpdateSchema.safeParse(body);
  if (!parsed.success) return apiError(firstError(parsed.error), 422, "VALIDATION_ERROR");

  const result = await updateCategory(auth.user.id, id, parsed.data);
  if (!result.ok) {
    if (result.code === "NOT_FOUND") {
      return apiError("Categoria não encontrada.", 404, "NOT_FOUND");
    }
    return apiError("Já existe uma categoria com esse nome.", 409, "DUPLICATE_CATEGORY");
  }

  await addAuditLog({
    userId: auth.user.id,
    action: "category.update",
    ipHash: clientIpHash(request),
    metadata: { id, fields: Object.keys(parsed.data) },
  });
  revalidateFinancialPaths();

  return json({ ok: true, category: result.category });
}

export async function DELETE(request: Request, context: { params: Promise<{ id: string }> }) {
  const guard = await guardRequest(request);
  if (guard) return guard;

  const auth = await requireApiUser();
  if (auth.response) return auth.response;

  const { id } = await context.params;
  const result = await deleteCategory(auth.user.id, id);
  if (!result.ok) {
    if (result.code === "NOT_FOUND") {
      return apiError("Categoria não encontrada.", 404, "NOT_FOUND");
    }
    return apiError(
      "Categorias padrão do sistema não podem ser excluídas.",
      422,
      "DEFAULT_CATEGORY",
    );
  }

  const fallbackName = result.fallbackSlug === "outras-receitas" ? "Outras Receitas" : "Outros";

  await addAuditLog({
    userId: auth.user.id,
    action: "category.delete",
    ipHash: clientIpHash(request),
    metadata: {
      id,
      movedTransactions: result.movedTransactions,
      movedRules: result.movedRules,
      fallbackSlug: result.fallbackSlug,
    },
  });
  revalidateFinancialPaths();

  return json({
    ok: true,
    movedTransactions: result.movedTransactions,
    movedRules: result.movedRules,
    fallbackSlug: result.fallbackSlug,
    fallbackCategoryId: result.fallbackCategoryId,
    fallbackName,
    message: `Categoria excluída. Lançamentos e regras vinculados foram movidos para ${fallbackName}.`,
  });
}
