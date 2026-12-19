import { getUpstashConfig, isVercelProduction, type EnvLike } from "@/lib/env";

type Bucket = { count: number; resetAt: number };

const globalForRate = globalThis as unknown as { __cfRateBuckets?: Map<string, Bucket> };
const buckets = globalForRate.__cfRateBuckets ?? new Map<string, Bucket>();
globalForRate.__cfRateBuckets = buckets;

export type RateLimitBackend = "redis" | "memory" | "unavailable";

export type RateLimitResult = {
  success: boolean;
  remaining: number;
  retryAfterSeconds: number;
  limit: number;
  backend: RateLimitBackend;
};

const INCR_SCRIPT = `
local current = redis.call('INCR', KEYS[1])
if current == 1 then
  redis.call('PEXPIRE', KEYS[1], ARGV[1])
end
local ttl = redis.call('PTTL', KEYS[1])
return {current, ttl}
`;

const DELETE_SCRIPT = `
return redis.call('DEL', KEYS[1])
`;

function redisKey(key: string) {
  return `cf:rl:${key}`;
}

function memoryRateLimit(key: string, limit: number, windowMs: number): RateLimitResult {
  const now = Date.now();
  const current = buckets.get(key);

  if (!current || current.resetAt <= now) {
    buckets.set(key, { count: 1, resetAt: now + windowMs });
    return { success: true, remaining: limit - 1, retryAfterSeconds: 0, limit, backend: "memory" };
  }

  if (current.count >= limit) {
    return {
      success: false,
      remaining: 0,
      retryAfterSeconds: Math.max(1, Math.ceil((current.resetAt - now) / 1000)),
      limit,
      backend: "memory",
    };
  }

  current.count += 1;
  return {
    success: true,
    remaining: Math.max(0, limit - current.count),
    retryAfterSeconds: 0,
    limit,
    backend: "memory",
  };
}

async function redisRateLimit(
  config: { url: string; token: string },
  key: string,
  limit: number,
  windowMs: number,
): Promise<RateLimitResult> {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 1500);

  try {
    const response = await fetch(`${config.url.replace(/\/$/, "")}/eval`, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${config.token}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify([INCR_SCRIPT, 1, redisKey(key), String(windowMs)]),
      cache: "no-store",
      signal: controller.signal,
    });

    if (!response.ok) throw new Error(`Upstash ${response.status}`);

    const payload = (await response.json()) as { result?: [number, number] };
    const count = Number(payload.result?.[0] ?? 0);
    const ttlMs = Number(payload.result?.[1] ?? windowMs);
    const retryAfterSeconds =
      count >= limit ? Math.max(1, Math.ceil((ttlMs > 0 ? ttlMs : windowMs) / 1000)) : 0;

    return {
      success: count <= limit,
      remaining: Math.max(0, limit - count),
      retryAfterSeconds,
      limit,
      backend: "redis",
    };
  } finally {
    clearTimeout(timeout);
  }
}

export function isDistributedRateLimitRequired(source: EnvLike = process.env): boolean {
  if (isVercelProduction(source)) return true;
  return source.NODE_ENV === "production" && source.ALLOW_LOCAL_DEMO_MODE !== "true";
}

export function isE2eRateLimitBypassAllowed(source: EnvLike = process.env): boolean {
  return source.E2E_DISABLE_RATE_LIMIT === "true" && !isVercelProduction(source);
}

function failClosedResult(limit: number): RateLimitResult {
  return {
    success: false,
    remaining: 0,
    retryAfterSeconds: 60,
    limit,
    backend: "unavailable",
  };
}

/**
 * Rate limit com Upstash Redis REST (obrigatório/fail-closed em produção) e
 * fallback em memória apenas em desenvolvimento/testes locais.
 */
export async function rateLimit(
  key: string,
  limit: number,
  windowMs: number,
): Promise<RateLimitResult> {
  const source = process.env;
  if (isE2eRateLimitBypassAllowed(source)) {
    return { success: true, remaining: limit, retryAfterSeconds: 0, limit, backend: "memory" };
  }

  const config = getUpstashConfig(source);
  const distributedRequired = isDistributedRateLimitRequired(source);

  if (config.url && config.token) {
    try {
      return await redisRateLimit(config, key, limit, windowMs);
    } catch (error) {
      console.warn(
        JSON.stringify({
          level: "warn",
          event: "rate_limit_redis_failed",
          backend: "redis",
          failClosed: distributedRequired,
          error: error instanceof Error ? error.message : "redis_error",
        }),
      );
      if (distributedRequired) return failClosedResult(limit);
    }
  } else if (distributedRequired) {
    console.error(
      JSON.stringify({
        level: "error",
        event: "rate_limit_unavailable",
        reason: "upstash_not_configured",
        failClosed: true,
      }),
    );
    return failClosedResult(limit);
  }

  return memoryRateLimit(key, limit, windowMs);
}

/** Zera um contador (ex.: após redefinição de senha bem-sucedida). */
export async function resetRateLimit(key: string): Promise<void> {
  buckets.delete(key);
  const config = getUpstashConfig();
  if (!config.url || !config.token) return;
  if (isE2eRateLimitBypassAllowed()) return;
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 1500);
  try {
    await fetch(`${config.url.replace(/\/$/, "")}/eval`, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${config.token}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify([DELETE_SCRIPT, 1, redisKey(key)]),
      cache: "no-store",
      signal: controller.signal,
    });
  } catch {
    /* limpeza best-effort; a janela expira naturalmente */
  } finally {
    clearTimeout(timeout);
  }
}

export function rateLimitHeaders(result: RateLimitResult) {
  return {
    "X-RateLimit-Limit": String(result.limit),
    "X-RateLimit-Remaining": String(result.remaining),
    "X-RateLimit-Backend": result.backend,
    ...(result.success ? {} : { "Retry-After": String(Math.max(1, result.retryAfterSeconds)) }),
  };
}

/** Limpa buckets expirados periodicamente (evita crescimento em dev). */
export function cleanupRateBuckets() {
  const now = Date.now();
  for (const [key, bucket] of buckets.entries()) {
    if (bucket.resetAt <= now) buckets.delete(key);
  }
}

export function clearRateLimitMemory() {
  buckets.clear();
}
