import { getUpstashConfig, isVercelProduction, type EnvLike } from "@/lib/env";
import { logFailure, logWarn } from "@/lib/logger";

type RevokedMap = Map<string, number>;

const globalForRevocation = globalThis as unknown as {
  __cfRevokedSessionJtis?: RevokedMap;
};
const memoryRevoked: RevokedMap =
  globalForRevocation.__cfRevokedSessionJtis ?? new Map<string, number>();
globalForRevocation.__cfRevokedSessionJtis = memoryRevoked;

export function sessionRevocationKey(jti: string) {
  return `cf:sess:revoked:${jti}`;
}

export function isSessionRevocationRequired(source: EnvLike = process.env): boolean {
  return (
    isVercelProduction(source) ||
    (source.NODE_ENV === "production" && source.ALLOW_LOCAL_DEMO_MODE !== "true")
  );
}

async function upstashCommand(
  config: { url: string; token: string },
  command: Array<string | number>,
): Promise<unknown> {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 1500);
  try {
    const response = await fetch(config.url.replace(/\/$/, ""), {
      method: "POST",
      headers: {
        Authorization: `Bearer ${config.token}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify(command),
      cache: "no-store",
      signal: controller.signal,
    });
    if (!response.ok) throw new Error(`Upstash HTTP ${response.status}`);
    const payload = (await response.json()) as { result?: unknown; error?: string };
    if (payload.error) throw new Error("Upstash command error");
    return payload.result;
  } finally {
    clearTimeout(timeout);
  }
}

function pruneMemoryRevocations(now = Date.now()) {
  for (const [jti, expiresAt] of memoryRevoked.entries()) {
    if (expiresAt <= now) memoryRevoked.delete(jti);
  }
}

function rememberRevocation(jti: string, expiresAtMs: number) {
  pruneMemoryRevocations();
  memoryRevoked.set(jti, expiresAtMs);
}

export function clearSessionRevocations() {
  memoryRevoked.clear();
}

/**
 * Verifica se o `jti` foi revogado. Em produção real (Vercel ou self-hosted)
 * usa Upstash Redis e falha fechado (sessão tratada como revogada) se o store
 * estiver indisponível. Em dev/test/E2E local usa memória do processo.
 */
export async function isSessionJtiRevoked(
  jti: string,
  source: EnvLike = process.env,
): Promise<boolean> {
  if (!jti) return false;
  const now = Date.now();
  const memoryExpiry = memoryRevoked.get(jti);
  if (memoryExpiry !== undefined) {
    if (memoryExpiry > now) return true;
    memoryRevoked.delete(jti);
  }

  const config = getUpstashConfig(source);
  const required = isSessionRevocationRequired(source);
  if (config.url && config.token) {
    try {
      const result = await upstashCommand(config, ["GET", sessionRevocationKey(jti)]);
      return result !== null && result !== undefined;
    } catch (error) {
      if (required) {
        logFailure("error", "session.revocation_check_failed", error);
        return true;
      }
      return false;
    }
  }
  if (required) {
    logWarn("session.revocation_store_unavailable", { failClosed: true });
    return true;
  }
  return false;
}

/**
 * Revoga um `jti` até o instante `exp` do JWT. Retorna `false` quando a
 * revogação é obrigatória e não pôde ser persistida (logout fail-closed).
 */
export async function revokeSessionJti(
  jti: string,
  expiresAtSeconds: number | null,
  source: EnvLike = process.env,
): Promise<boolean> {
  if (!jti) return true;
  const nowMs = Date.now();
  const expiresAtMs =
    typeof expiresAtSeconds === "number" && Number.isFinite(expiresAtSeconds)
      ? expiresAtSeconds * 1000
      : null;
  const ttlSeconds =
    expiresAtMs === null ? 0 : Math.floor((expiresAtMs - nowMs) / 1000);
  if (ttlSeconds <= 0) return true;

  const config = getUpstashConfig(source);
  const required = isSessionRevocationRequired(source);
  if (config.url && config.token) {
    try {
      const result = await upstashCommand(config, [
        "SET",
        sessionRevocationKey(jti),
        "1",
        "EX",
        ttlSeconds,
      ]);
      if (result === "OK" || result === true) return true;
      throw new Error("Upstash SET rejected");
    } catch (error) {
      if (required) {
        logFailure("error", "session.revocation_write_failed", error);
        return false;
      }
      rememberRevocation(jti, expiresAtMs!);
      return true;
    }
  }
  if (required) {
    logWarn("session.revocation_store_unavailable", { failClosed: true });
    return false;
  }
  rememberRevocation(jti, expiresAtMs!);
  return true;
}
