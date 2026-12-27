import {
  apiError,
  clientIpHash,
  guardRequest,
  json,
  rateLimitError,
  readJson,
  requireApiUser,
} from "@/lib/api";
import { rateLimit } from "@/lib/auth/rate-limit";
import { formatRetryAfterPtBr } from "@/lib/retry-after";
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

  const limit = await rateLimit(`refund-pocket:${auth.user.id}`, 60, 5 * 60 * 1000);
  if (!limit.success) {
    return rateLimitError(
      limit,
      `Limite de ajustes no cofre atingido. Aguarde ${formatRetryAfterPtBr(limit.retryAfterSeconds)}.`,
      "RATE_LIMITED",
    );
  }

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
      changed: delta !== 0,
    },
  });
  return json({ ok: true, balance });
}
