import { guardRequest, json } from "@/lib/api";
import { clearSessionCookie } from "@/lib/auth/session";

export async function POST(request: Request) {
  const guard = await guardRequest(request);
  if (guard) return guard;
  await clearSessionCookie();
  return json({ ok: true, redirect: "/login" });
}
