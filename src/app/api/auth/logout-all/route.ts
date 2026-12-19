import { apiError, clientIpHash, guardRequest, json, requireApiUser } from "@/lib/api";
import { clearSessionCookie } from "@/lib/auth/session";
import { addAuditLog, bumpSessionVersion } from "@/lib/repository";

export async function POST(request: Request) {
  const guard = await guardRequest(request);
  if (guard) return guard;

  const auth = await requireApiUser();
  if (auth.response) return auth.response;

  const version = await bumpSessionVersion(auth.user.id);
  if (!version) return apiError("Conta não encontrada.", 404);

  await addAuditLog({
    userId: auth.user.id,
    action: "auth.logout_all",
    ipHash: clientIpHash(request),
  });
  await clearSessionCookie();

  return json({
    ok: true,
    message: "Todas as sessões foram encerradas. Entre novamente para continuar.",
    redirect: "/login",
  });
}
