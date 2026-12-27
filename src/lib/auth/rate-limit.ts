import { getUpstashConfig, isLocalDemoAllowed, isVercelProduction, type EnvLike } from "@/lib/env";
import { retryAfterSecondsFromMs } from "@/lib/retry-after";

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

export const RATE_LIMIT_UNAVAILABLE_RETRY_AFTER_SECONDS = 30;

/**
 * Script Lua atômico (INCR + PEXPIRE + PTTL em uma única chamada EVAL):
 * - cria o contador e aplica `PEXPIRE` na primeira execução;
 * - auto-cura (`self-healing`) chave sem expiração (`PTTL == -1`, ex.: resíduo
 *   de versão antiga/race): aplica `PEXPIRE` com a janela máxima esperada e
 *   devolve o flag `1` para alerta estruturado em log;
 * - retorna `{ current, ttlMs, healed }`.
 */
export const RATE_LIMIT_INCR_SCRIPT = `
local current = redis.call('INCR', KEYS[1])
if current == 1 then
  redis.call('PEXPIRE', KEYS[1], ARGV[1])
end
local ttl = redis.call('PTTL', KEYS[1])
if ttl == -1 then
  redis.call('PEXPIRE', KEYS[1], ARGV[1])
  ttl = tonumber(ARGV[1])
  return {current, ttl, 1}
end
return {current, ttl, 0}
`;

export function redisRateLimitKey(key: string) {
  return `cf:rl:${key}`;
}

/** Apenas o prefixo lógico da chave (sem e-mail/IP/hash) para logs seguros. */
export function rateLimitKeyType(key: string) {
  const prefix = key.split(":")[0];
  return prefix && /^[a-z0-9_-]{1,32}$/i.test(prefix) ? prefix : "unknown";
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
      retryAfterSeconds: retryAfterSecondsFromMs(current.resetAt - now),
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
    // Endpoint raiz do Upstash REST com comando Redis `EVAL`:
    // body = ["EVAL", script, numkeys, key, arg]. O endpoint `/eval` do Upstash
    // não aceita o formato `[script, numkeys, key, arg]` (retorna 400
    // "wrong number of arguments for 'eval' command").
    const response = await fetch(`${config.url.replace(/\/$/, "")}`, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${config.token}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify([
        "EVAL",
        RATE_LIMIT_INCR_SCRIPT,
        "1",
        redisRateLimitKey(key),
        String(windowMs),
      ]),
      cache: "no-store",
      signal: controller.signal,
    });

    if (!response.ok) throw new Error(`Upstash HTTP ${response.status}`);

    const payload = (await response.json()) as {
      result?: [number, number, number?] | null;
      error?: string;
    };
    if (!Array.isArray(payload.result)) throw new Error("Upstash invalid response");

    const count = Number(payload.result[0]);
    const rawTtlMs = Number(payload.result[1]);
    const healed = Number(payload.result[2] ?? 0) === 1;
    if (!Number.isFinite(count) || count < 0) throw new Error("Upstash invalid count");

    const ttlMs = Number.isFinite(rawTtlMs) && rawTtlMs > 0 ? rawTtlMs : windowMs;
    if (healed || rawTtlMs === -1) {
      console.warn(
        JSON.stringify({
          level: "warn",
          event: "rate_limit_ttl_healed",
          keyType: rateLimitKeyType(key),
          windowMs,
          ttlMs,
          selfHealed: healed,
        }),
      );
    }

    const success = count <= limit;
    return {
      success,
      remaining: Math.max(0, limit - count),
      retryAfterSeconds: success ? 0 : retryAfterSecondsFromMs(ttlMs),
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
  // Bypass restrito ao E2E local explicitamente allowlisted; nunca em deploy
  // próprio com NODE_ENV=production nem em produção Vercel.
  return source.E2E_DISABLE_RATE_LIMIT === "true" && isLocalDemoAllowed(source);
}

function failClosedResult(limit: number): RateLimitResult {
  return {
    success: false,
    remaining: 0,
    retryAfterSeconds: RATE_LIMIT_UNAVAILABLE_RETRY_AFTER_SECONDS,
    limit,
    backend: "unavailable",
  };
}

/** Erro seguro para log: nunca inclui URL/token/headers do Upstash. */
function safeRedisError(error: unknown): string {
  if (error instanceof Error) {
    if (error.message.startsWith("Upstash ")) return error.message.slice(0, 80);
    if (error.name === "AbortError") return "timeout";
  }
  return "request_failed";
}

/**
 * Rate limit com Upstash Redis REST (obrigatório/fail-closed em produção) e
 * fallback em memória apenas em desenvolvimento/testes locais.
 *
 * Em produção, indisponibilidade/misconfiguração do Redis retorna
 * `backend: "unavailable"` — os chamadores devem responder HTTP 503
 * (`SERVICE_UNAVAILABLE`), nunca mascará-la como bloqueio de usuário (429).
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
          keyType: rateLimitKeyType(key),
          error: safeRedisError(error),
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
        keyType: rateLimitKeyType(key),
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
    await fetch(`${config.url.replace(/\/$/, "")}`, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${config.token}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify(["DEL", redisRateLimitKey(key)]),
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
