import { env } from "@/lib/env";

type Bucket = { count: number; resetAt: number };

const globalForRate = globalThis as unknown as { __cfRateBuckets?: Map<string, Bucket> };
const buckets = globalForRate.__cfRateBuckets ?? new Map<string, Bucket>();
globalForRate.__cfRateBuckets = buckets;

export type RateLimitResult = {
  success: boolean;
  remaining: number;
  retryAfterSeconds: number;
  limit: number;
  backend: "redis" | "memory";
};

const INCR_SCRIPT = `
local current = redis.call('INCR', KEYS[1])
if current == 1 then
  redis.call('PEXPIRE', KEYS[1], ARGV[1])
end
local ttl = redis.call('PTTL', KEYS[1])
return {current, ttl}
`;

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

async function redisRateLimit(key: string, limit: number, windowMs: number): Promise<RateLimitResult> {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 1500);

  try {
    const response = await fetch(`${env.upstashUrl.replace(/\/$/, "")}/eval`, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${env.upstashToken}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify([INCR_SCRIPT, 1, `cf:rl:${key}`, String(windowMs)]),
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

/**
 * Rate limit com backend distribuído (Upstash Redis REST) e fallback em memória.
 *
 * Em produção na Vercel, configure `UPSTASH_REDIS_REST_URL` e
 * `UPSTASH_REDIS_REST_TOKEN`. Sem essas variáveis, o contador é local à
 * instância — suficiente para desenvolvimento, mas não para múltiplas réplicas.
 */
export async function rateLimit(
  key: string,
  limit: number,
  windowMs: number,
): Promise<RateLimitResult> {
  // Bypass exclusivo de E2E: evita que a suíte Playwright esgote o limite de
  // login por e-mail. Nunca deve ser definido em produção.
  if (process.env.E2E_DISABLE_RATE_LIMIT === "true") {
    return { success: true, remaining: limit, retryAfterSeconds: 0, limit, backend: "memory" };
  }

  if (env.upstashUrl && env.upstashToken) {
    try {
      return await redisRateLimit(key, limit, windowMs);
    } catch (error) {
      console.warn("[rate-limit] Upstash indisponível, usando memória:", (error as Error).message);
    }
  }
  return memoryRateLimit(key, limit, windowMs);
}

export function rateLimitHeaders(result: RateLimitResult) {
  return {
    "X-RateLimit-Limit": String(result.limit),
    "X-RateLimit-Remaining": String(result.remaining),
    "X-RateLimit-Backend": result.backend,
    ...(result.success ? {} : { "Retry-After": String(result.retryAfterSeconds) }),
  };
}

/** Limpa buckets expirados periodicamente (evita crescimento em dev). */
export function cleanupRateBuckets() {
  const now = Date.now();
  for (const [key, bucket] of buckets.entries()) {
    if (bucket.resetAt <= now) buckets.delete(key);
  }
}
