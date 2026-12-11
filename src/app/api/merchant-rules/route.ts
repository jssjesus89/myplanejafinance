import { apiError, guardRequest, json, readJson, requireApiUser } from "@/lib/api";
import { getMerchantRules, upsertMerchantRule } from "@/lib/repository";
import { firstError, merchantRuleSchema } from "@/lib/validators";

export const dynamic = "force-dynamic";

export async function GET() {
  const auth = await requireApiUser();
  if (auth.response) return auth.response;
  const rules = await getMerchantRules(auth.user.id);
  return json({ ok: true, rules });
}

export async function POST(request: Request) {
  const guard = guardRequest(request);
  if (guard) return guard;

  const auth = await requireApiUser();
  if (auth.response) return auth.response;

  const body = await readJson(request);
  if (!body) return apiError("Corpo da requisição inválido.", 400);

  const parsed = merchantRuleSchema.safeParse(body);
  if (!parsed.success) return apiError(firstError(parsed.error), 422, "VALIDATION_ERROR");

  await upsertMerchantRule(auth.user.id, parsed.data);
  return json({ ok: true, message: "Regra de aprendizado salva." });
}
