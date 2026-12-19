import { createHash, timingSafeEqual } from "node:crypto";
import { apiError, json } from "@/lib/api";
import { getAuthStatus } from "@/lib/auth/session";
import { env, getHealthcheckToken } from "@/lib/env";

export const dynamic = "force-dynamic";

function safeTokenEquals(provided: string, expected: string) {
  const a = createHash("sha256").update(provided, "utf8").digest();
  const b = createHash("sha256").update(expected, "utf8").digest();
  return timingSafeEqual(a, b) && provided.length === expected.length;
}

function detailsPayload() {
  return {
    status: "ok",
    mode: env.demoMode ? "demo" : "production",
    version: "1.0.0",
    db: {
      configured: Boolean(env.databaseUrl) && !env.demoMode,
    },
  };
}

export async function GET(request: Request) {
  const expectedToken = getHealthcheckToken();
  if (expectedToken) {
    const header = request.headers.get("authorization") ?? "";
    const match = /^Bearer\s+(.+)$/i.exec(header.trim());
    const provided = match?.[1]?.trim() ?? "";
    if (provided && safeTokenEquals(provided, expectedToken)) {
      return json(detailsPayload());
    }
  }

  // Alternativa: usuário autenticado (sessão válida).
  try {
    const auth = await getAuthStatus();
    if (auth.status === "authenticated") {
      return json(detailsPayload());
    }
  } catch {
    /* sem contexto de requisição */
  }

  return apiError("Não autorizado.", 401, "UNAUTHENTICATED");
}
