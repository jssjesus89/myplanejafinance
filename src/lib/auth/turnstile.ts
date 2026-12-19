import {
  getTurnstileSecretKey,
  getTurnstileSiteKey,
  type EnvLike,
} from "@/lib/env";

const TURNSTILE_VERIFY_URL = "https://challenges.cloudflare.com/turnstile/v0/siteverify";

export function isTurnstileConfigured(source: EnvLike = process.env): boolean {
  return Boolean(getTurnstileSiteKey(source) && getTurnstileSecretKey(source));
}

export type TurnstileVerifyResult = { ok: boolean; skipped?: boolean };

/**
 * Verificação server-side opcional do Cloudflare Turnstile. Quando as chaves
 * não estão configuradas (dev local / E2E), degrada graciosamente sem bloquear.
 * Quando configurado, token ausente/inválido ou falha de rede rejeitam.
 */
export async function verifyTurnstileToken(
  token: string | null | undefined,
  options?: {
    remoteIp?: string;
    env?: EnvLike;
    fetchImpl?: typeof fetch;
  },
): Promise<TurnstileVerifyResult> {
  const source = options?.env ?? process.env;
  const secret = getTurnstileSecretKey(source);
  if (!secret) return { ok: true, skipped: true };
  const normalized = typeof token === "string" ? token.trim() : "";
  if (!normalized || normalized.length < 4 || normalized.length > 4096) {
    return { ok: false };
  }
  const body = new URLSearchParams({ secret, response: normalized });
  if (options?.remoteIp && options.remoteIp !== "unknown") {
    body.set("remoteip", options.remoteIp);
  }
  const fetchImpl = options?.fetchImpl ?? fetch;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 5000);
  try {
    const response = await fetchImpl(TURNSTILE_VERIFY_URL, {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body,
      cache: "no-store",
      signal: controller.signal,
    });
    if (!response.ok) return { ok: false };
    const payload = (await response.json().catch(() => ({}))) as { success?: boolean };
    return { ok: payload.success === true };
  } catch {
    return { ok: false };
  } finally {
    clearTimeout(timer);
  }
}
