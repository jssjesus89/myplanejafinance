import { NextResponse } from "next/server";
import { headers } from "next/headers";
import { getAllowedOrigins, normalizeOrigin } from "@/lib/env";
import { hashIp } from "@/lib/crypto";
import { getAuthStatus } from "@/lib/auth/session";
import { recordSecurityAudit } from "@/lib/security/audit";
import type { RateLimitResult } from "@/lib/auth/rate-limit";
import type { UserRecord } from "@/lib/repository";

export function json(data: unknown, init?: ResponseInit) {
  return NextResponse.json(data, {
    ...init,
    headers: {
      // Respostas financeiras/autenticadas nunca podem ser cacheadas por
      // proxies/CDNs nem variar entre sessões (isolamento por cookie).
      "Cache-Control": "private, no-store, max-age=0",
      Vary: "Cookie",
      "X-Content-Type-Options": "nosniff",
      ...(init?.headers ?? {}),
    },
  });
}

export function apiError(
  message: string,
  status = 400,
  code?: string,
  extra?: Record<string, unknown>,
  responseHeaders?: Record<string, string>,
) {
  return json(
    { ok: false, error: message, code, ...extra },
    { status, ...(responseHeaders ? { headers: responseHeaders } : {}) },
  );
}

export function rateLimitError(
  result: RateLimitResult,
  message: string,
  code: "RATE_LIMITED" | "ACCOUNT_LOCKED" = "RATE_LIMITED",
  extra?: Record<string, unknown>,
) {
  const retryAfter = Math.max(1, result.retryAfterSeconds);
  return apiError(
    message,
    429,
    code,
    {
      retryAfter,
      minutesRemaining: Math.max(1, Math.ceil(retryAfter / 60)),
      ...(extra ?? {}),
    },
    {
      "Retry-After": String(retryAfter),
      "X-RateLimit-Limit": String(result.limit),
      "X-RateLimit-Remaining": "0",
    },
  );
}

export function getClientIp(request: Request) {
  const forwarded = request.headers.get("x-forwarded-for");
  if (forwarded) return forwarded.split(",")[0]?.trim() ?? "unknown";
  return request.headers.get("x-real-ip") ?? "unknown";
}

export function clientIpHash(request: Request) {
  return hashIp(getClientIp(request));
}

export type CsrfEvaluation =
  | { ok: true }
  | { ok: false; code: "CSRF_BLOCKED" | "CSRF_REJECTED"; message: string };

/**
 * Defesa CSRF em profundidade:
 * - `Origin` obrigatório e pertencente às origens confiáveis (inclui
 *   `APP_URL`/`NEXT_PUBLIC_APP_URL` unificadas via `getAllowedOrigins`).
 * - `Sec-Fetch-Site`, quando presente, só aceita `same-origin` ou `none`
 *   (`cross-site`/`same-site` → 403 CSRF_REJECTED).
 */
export function evaluateCsrf(request: Request): CsrfEvaluation {
  const method = request.method.toUpperCase();
  if (["GET", "HEAD", "OPTIONS"].includes(method)) return { ok: true };

  const fetchSite = request.headers.get("sec-fetch-site")?.trim().toLowerCase();
  if (fetchSite && fetchSite !== "same-origin" && fetchSite !== "none") {
    return {
      ok: false,
      code: "CSRF_REJECTED",
      message: "Requisição bloqueada pela política de origem (Sec-Fetch-Site).",
    };
  }

  const origin = request.headers.get("origin");
  if (!origin) {
    return {
      ok: false,
      code: "CSRF_BLOCKED",
      message: "Origem da requisição não permitida.",
    };
  }
  const normalized = normalizeOrigin(origin);
  const allowed = getAllowedOrigins(request);
  if (!normalized || !allowed.has(normalized)) {
    return {
      ok: false,
      code: "CSRF_BLOCKED",
      message: "Origem da requisição não permitida.",
    };
  }
  return { ok: true };
}

export function isSameOrigin(request: Request) {
  return evaluateCsrf(request).ok;
}

function safePathFromRequest(request: Request) {
  try {
    return new URL(request.url).pathname;
  } catch {
    return "unknown";
  }
}

export async function guardRequest(request: Request): Promise<NextResponse | null> {
  const result = evaluateCsrf(request);
  if (result.ok) return null;
  const ipHash = clientIpHash(request);
  await recordSecurityAudit({
    action: "security.csrf_rejected",
    ipHash,
    metadata: {
      code: result.code,
      method: request.method.toUpperCase(),
      path: safePathFromRequest(request),
    },
    throttleKey: `security.csrf_rejected:${ipHash}:${result.code}`,
  });
  return apiError(result.message, 403, result.code);
}

export const MAX_BODY_BYTES = 1_000_000;

export type ReadJsonLimitedResult<T> =
  | { ok: true; data: T }
  | { ok: false; status: 400 | 413; code: "INVALID_BODY" | "PAYLOAD_TOO_LARGE"; message: string };

function byteLength(text: string) {
  return new TextEncoder().encode(text).length;
}

export async function readJsonLimited<T = Record<string, unknown>>(
  request: Request,
  maxBytes = MAX_BODY_BYTES,
): Promise<ReadJsonLimitedResult<T>> {
  const declared = Number(request.headers.get("content-length") ?? 0);
  if (Number.isFinite(declared) && declared > maxBytes) {
    return {
      ok: false,
      status: 413,
      code: "PAYLOAD_TOO_LARGE",
      message: "Payload excede o limite permitido.",
    };
  }
  try {
    const text = await request.text();
    if (byteLength(text) > maxBytes) {
      return {
        ok: false,
        status: 413,
        code: "PAYLOAD_TOO_LARGE",
        message: "Payload excede o limite permitido.",
      };
    }
    return { ok: true, data: JSON.parse(text) as T };
  } catch {
    return {
      ok: false,
      status: 400,
      code: "INVALID_BODY",
      message: "Corpo da requisição inválido.",
    };
  }
}

export async function readJson<T = Record<string, unknown>>(request: Request): Promise<T | null> {
  const result = await readJsonLimited<T>(request, MAX_BODY_BYTES);
  return result.ok ? result.data : null;
}

type ApiAuthResult =
  | { user: UserRecord; response?: undefined }
  | { user?: undefined; response: NextResponse };

async function requestIpHashFromHeaders(): Promise<string> {
  try {
    const store = await headers();
    const forwarded = store.get("x-forwarded-for");
    const ip = forwarded?.split(",")[0]?.trim() || store.get("x-real-ip") || "unknown";
    return hashIp(ip);
  } catch {
    return hashIp("unknown");
  }
}

export async function requireApiUser(): Promise<ApiAuthResult> {
  const auth = await getAuthStatus();
  if (auth.status === "unauthenticated") {
    const ipHash = await requestIpHashFromHeaders();
    await recordSecurityAudit({
      action: "authz.denied",
      ipHash,
      metadata: { reason: "unauthenticated" },
      throttleKey: `authz.denied:${ipHash}`,
    });
    return { response: apiError("Não autenticado.", 401, "UNAUTHENTICATED") };
  }
  if (auth.status === "password_expired") {
    const ipHash = await requestIpHashFromHeaders();
    await recordSecurityAudit({
      action: "authz.denied",
      userId: auth.user.id,
      ipHash,
      metadata: { reason: "password_expired" },
      throttleKey: `authz.denied:${auth.user.id}:${ipHash}`,
    });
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
