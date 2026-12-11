import { apiError, guardRequest, json, readJson, requireApiUser } from "@/lib/api";
import { createCategory, getCategories } from "@/lib/repository";
import { categorySchema, firstError } from "@/lib/validators";

export const dynamic = "force-dynamic";

export async function GET() {
  const auth = await requireApiUser();
  if (auth.response) return auth.response;
  const categories = await getCategories(auth.user.id);
  return json({ ok: true, categories });
}

export async function POST(request: Request) {
  const guard = guardRequest(request);
  if (guard) return guard;

  const auth = await requireApiUser();
  if (auth.response) return auth.response;

  const body = await readJson(request);
  if (!body) return apiError("Corpo da requisição inválido.", 400);

  const parsed = categorySchema.safeParse(body);
  if (!parsed.success) return apiError(firstError(parsed.error), 422, "VALIDATION_ERROR");

  const category = await createCategory(auth.user.id, parsed.data);
  return json({ ok: true, category }, { status: 201 });
}
