import { apiError, guardRequest, json } from "@/lib/api";
import {
  clearSessionCookie,
  getSessionToken,
  revokeSessionToken,
} from "@/lib/auth/session";

export async function POST(request: Request) {
  const guard = await guardRequest(request);
  if (guard) return guard;

  const token = await getSessionToken();
  if (token) {
    const revoked = await revokeSessionToken(token);
    if (!revoked) {
      return apiError(
        "Não foi possível encerrar a sessão com segurança agora. Tente novamente.",
        503,
        "SERVICE_UNAVAILABLE",
      );
    }
  }
  await clearSessionCookie();
  return json({ ok: true, redirect: "/login" });
}
