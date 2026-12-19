import {
  apiError,
  clientIpHash,
  guardRequest,
  json,
  readJson,
  requireApiUser,
} from "@/lib/api";
import { deleteMerchantRule, getMerchantRules, upsertMerchantRule } from "@/lib/repository";
import {
  firstError,
  merchantRuleDeleteSchema,
  merchantRuleSchema,
} from "@/lib/validators";

export const dynamic = "force-dynamic";

export async function GET() {
  const auth = await requireApiUser();
  if (auth.response) return auth.response;
  const rules = await getMerchantRules(auth.user.id);
  return json({ ok: true, rules });
}

export async function POST(request: Request) {
  const guard = await guardRequest(request);
  if (guard) return guard;

  const auth = await requireApiUser();
  if (auth.response) return auth.response;

  const body = await readJson(request);
  if (!body) return apiError("Corpo da requisição inválido.", 400);

  const parsed = merchantRuleSchema.safeParse(body);
  if (!parsed.success) return apiError(firstError(parsed.error), 422, "VALIDATION_ERROR");

  const result = await upsertMerchantRule(auth.user.id, parsed.data, {
    ipHash: clientIpHash(request),
  });
  return json({
    ok: true,
    action: result.action,
    message: "Regra de aprendizado salva.",
  });
}

export async function DELETE(request: Request) {
  const guard = await guardRequest(request);
  if (guard) return guard;

  const auth = await requireApiUser();
  if (auth.response) return auth.response;

  const body = await readJson(request);
  if (!body) return apiError("Corpo da requisição inválido.", 400);

  const parsed = merchantRuleDeleteSchema.safeParse(body);
  if (!parsed.success) return apiError(firstError(parsed.error), 422, "VALIDATION_ERROR");

  const deleted = await deleteMerchantRule(auth.user.id, parsed.data.merchantKey, {
    ipHash: clientIpHash(request),
  });
  return json({ ok: true, deleted, message: "Regra removida." });
}
