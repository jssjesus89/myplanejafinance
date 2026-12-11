import { NextResponse } from "next/server";
import { env } from "@/lib/env";
import { hashIp } from "@/lib/crypto";
import { getAuthStatus } from "@/lib/auth/session";
import type { UserRecord } from "@/lib/repository";

export function json(data: unknown, init?: ResponseInit) {
  return NextResponse.json(data, {
    ...init,
    headers: {
      "Cache-Control": "no-store, max-age=0",
      ...(init?.headers ?? {}),
    },
  });
}

export function apiError(message: string, status = 400, code?: string, extra?: Record<string, unknown>) {
  return json({ ok: false, error: message, code, ...extra }, { status });
}

export function getClientIp(request: Request) {
  const forwarded = request.headers.get("x-forwarded-for");
  if (forwarded) return forwarded.split(",")[0]?.trim() ?? "unknown";
  return request.headers.get("x-real-ip") ?? "unknown";
}

export function clientIpHash(request: Request) {
  return hashIp(getClientIp(request));
}

/**
 * Defesa CSRF em profundidade: SameSite=Strict + validação de Origin em
 * requisições mutantes autenticadas por cookie.
 */
export function isSameOrigin(request: Request) {
  const method = request.method.toUpperCase();
  if (["GET", "HEAD", "OPTIONS"].includes(method)) return true;

  const origin = request.headers.get("origin");
  if (!origin) return false;

  const allowed = new Set<string>();
  try {
    const url = new URL(request.url);
    allowed.add(url.origin);
  } catch {
    /* ignore */
  }
  try {
    allowed.add(new URL(env.appUrl).origin);
  } catch {
    /* ignore */
  }

  return allowed.has(origin);
}

export function guardRequest(request: Request): NextResponse | null {
  if (!isSameOrigin(request)) {
    return apiError("Origem da requisição não permitida.", 403, "CSRF_BLOCKED");
  }
  return null;
}

const MAX_BODY_BYTES = 1_000_000;

export async function readJson<T = Record<string, unknown>>(request: Request): Promise<T | null> {
  const declared = Number(request.headers.get("content-length") ?? 0);
  if (Number.isFinite(declared) && declared > MAX_BODY_BYTES) return null;

  try {
    const text = await request.text();
    // Limite também vale para requisições sem Content-Length (chunked).
    if (text.length > MAX_BODY_BYTES) return null;
    return JSON.parse(text) as T;
  } catch {
    return null;
  }
}

type ApiAuthResult =
  | { user: UserRecord; response?: undefined }
  | { user?: undefined; response: NextResponse };

export async function requireApiUser(): Promise<ApiAuthResult> {
  const auth = await getAuthStatus();
  if (auth.status === "unauthenticated") {
    return { response: apiError("Não autenticado.", 401, "UNAUTHENTICATED") };
  }
  if (auth.status === "unverified") {
    return { response: apiError("Valide seu e-mail antes de acessar.", 403, "EMAIL_UNVERIFIED") };
  }
  if (auth.status === "password_expired") {
    return {
      response: apiError("Sua senha expirou (15 dias). Renove para continuar.", 403, "PASSWORD_EXPIRED", {
        redirect: "/renovar-senha",
      }),
    };
  }
  return { user: auth.user };
}

export function contentSecurityHeaders() {
  return {
    "X-Content-Type-Options": "nosniff",
    "Referrer-Policy": "no-referrer",
  };
}
