import { apiError, clientIpHash, guardRequest, json, readJson, requireApiUser } from "@/lib/api";
import { addAuditLog, createCategory, getCategories } from "@/lib/repository";
import { revalidateFinancialPaths } from "@/lib/revalidate";
import { categoryCreateSchema, firstError } from "@/lib/validators";

export const dynamic = "force-dynamic";

export async function GET() {
  const auth = await requireApiUser();
  if (auth.response) return auth.response;
  const categories = await getCategories(auth.user.id);
  return json({ ok: true, categories });
}

export async function POST(request: Request) {
  const guard = await guardRequest(request);
  if (guard) return guard;

  const auth = await requireApiUser();
  if (auth.response) return auth.response;

  const body = await readJson(request);
  if (!body) return apiError("Corpo da requisição inválido.", 400);

  const parsed = categoryCreateSchema.safeParse(body);
  if (!parsed.success) return apiError(firstError(parsed.error), 422, "VALIDATION_ERROR");

  const result = await createCategory(auth.user.id, {
    name: parsed.data.name,
    kind: parsed.data.kind,
    color: parsed.data.color,
    keywords: parsed.data.keywords,
  });
  if (!result.ok) {
    if (result.code === "NOT_FOUND") {
      return apiError("Conta não encontrada.", 404, "NOT_FOUND");
    }
    return apiError("Já existe uma categoria com esse nome.", 409, "DUPLICATE_CATEGORY");
  }

  await addAuditLog({
    userId: auth.user.id,
    action: "category.create",
    ipHash: clientIpHash(request),
    metadata: {
      id: result.category.id,
      slug: result.category.slug,
      kind: result.category.kind,
      keywords: result.category.keywords.length,
    },
  });
  revalidateFinancialPaths();

  return json({ ok: true, category: result.category }, { status: 201 });
}
