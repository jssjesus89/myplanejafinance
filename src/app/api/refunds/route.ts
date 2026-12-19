import {
  apiError,
  clientIpHash,
  guardRequest,
  json,
  readJson,
  requireApiUser,
} from "@/lib/api";
import { addAuditLog, getRefundPocket, setRefundPocket } from "@/lib/repository";
import { firstError, refundPocketSchema } from "@/lib/validators";

export const dynamic = "force-dynamic";

export async function GET() {
  const auth = await requireApiUser();
  if (auth.response) return auth.response;
  const balance = await getRefundPocket(auth.user.id);
  return json({ ok: true, balance });
}

export async function PATCH(request: Request) {
  const guard = await guardRequest(request);
  if (guard) return guard;

  const auth = await requireApiUser();
  if (auth.response) return auth.response;

  const body = await readJson(request);
  if (!body) return apiError("Corpo da requisição inválido.", 400);

  const parsed = refundPocketSchema.safeParse(body);
  if (!parsed.success) return apiError(firstError(parsed.error), 422, "VALIDATION_ERROR");

  const previous = await getRefundPocket(auth.user.id);
  const balance = await setRefundPocket(auth.user.id, parsed.data.balance);
  const delta = Number((balance - previous).toFixed(2));
  await addAuditLog({
    userId: auth.user.id,
    action: "refund_pocket.adjust",
    ipHash: clientIpHash(request),
    metadata: {
      direction: delta > 0 ? "increase" : delta < 0 ? "decrease" : "same",
      delta: Math.abs(delta),
    },
  });
  return json({ ok: true, balance });
}
