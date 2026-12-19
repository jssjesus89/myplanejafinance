import { isVercelProduction, type EnvLike } from "@/lib/env";

type ThrottleState = { lastAt: number };

const globalForAudit = globalThis as unknown as {
  __cfSecurityAuditThrottle?: Map<string, ThrottleState>;
};
const throttle = globalForAudit.__cfSecurityAuditThrottle ?? new Map<string, ThrottleState>();
globalForAudit.__cfSecurityAuditThrottle = throttle;

const DEFAULT_THROTTLE_MS = 60_000;

/**
 * Evita flooding de AuditLog/logs em produção (1 evento por chave/minuto).
 * Em testes (`NODE_ENV=test`) não aplica throttle para asserções determinísticas.
 */
export function shouldEmitSecurityEvent(
  key: string,
  source: EnvLike = process.env,
  now = Date.now(),
): boolean {
  if (source.NODE_ENV === "test") return true;
  const windowMs = isVercelProduction(source) ? DEFAULT_THROTTLE_MS : 0;
  if (windowMs <= 0) return true;
  const current = throttle.get(key);
  if (current && now - current.lastAt < windowMs) return false;
  throttle.set(key, { lastAt: now });
  return true;
}

export function resetSecurityAuditThrottle() {
  throttle.clear();
}

/**
 * Registra evento de segurança no AuditLog (metadados não sensíveis, IP em
 * hash) com fallback de log estruturado redigido. Nunca lança para não
 * derrubar a resposta de segurança.
 */
export async function recordSecurityAudit(input: {
  action: string;
  ipHash?: string | null;
  userId?: string | null;
  metadata?: Record<string, unknown>;
  throttleKey?: string;
}): Promise<void> {
  const key = input.throttleKey ?? `${input.action}:${input.ipHash ?? "anon"}`;
  if (!shouldEmitSecurityEvent(key)) return;
  const metadata = input.metadata ?? {};
  try {
    const { addAuditLog } = await import("@/lib/repository");
    await addAuditLog({
      userId: input.userId ?? null,
      action: input.action,
      ipHash: input.ipHash ?? null,
      metadata,
    });
  } catch (error) {
    console.warn(
      JSON.stringify({
        level: "warn",
        event: input.action,
        ipHash: input.ipHash ?? null,
        metadata,
        error: error instanceof Error ? error.message : "audit_failed",
      }),
    );
  }
}
