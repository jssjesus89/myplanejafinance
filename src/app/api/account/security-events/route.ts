import { clientIpHash, json, requireApiUser } from "@/lib/api";
import { getSecurityEventsForUser } from "@/lib/repository";

export const dynamic = "force-dynamic";

/**
 * Atividade recente de segurança do usuário autenticado.
 * Retorna apenas action, createdAt, success/status e indicador booleano de
 * origem em outro hash de IP — nunca o IP bruto, hash, metadata ou PII.
 */
export async function GET(request: Request) {
  const auth = await requireApiUser();
  if (auth.response) return auth.response;

  const events = await getSecurityEventsForUser(
    auth.user.id,
    clientIpHash(request),
    30,
  );
  return json({ ok: true, events });
}
