import { apiError, guardRequest, json, readJson, requireApiUser } from "@/lib/api";
import { getRefundPocket, setRefundPocket } from "@/lib/repository";
import { firstError, refundPocketSchema } from "@/lib/validators";

export const dynamic = "force-dynamic";

export async function GET() {
  const auth = await requireApiUser();
  if (auth.response) return auth.response;
  const balance = await getRefundPocket(auth.user.id);
  return json({ ok: true, balance });
}

export async function PATCH(request: Request) {
  const guard = guardRequest(request);
  if (guard) return guard;

  const auth = await requireApiUser();
  if (auth.response) return auth.response;

  const body = await readJson(request);
  if (!body) return apiError("Corpo da requisição inválido.", 400);

  const parsed = refundPocketSchema.safeParse(body);
  if (!parsed.success) return apiError(firstError(parsed.error), 422, "VALIDATION_ERROR");

  const balance = await setRefundPocket(auth.user.id, parsed.data.balance);
  return json({ ok: true, balance });
}
