export type EnvLike = Record<string, string | undefined>;

const PLACEHOLDER_DATABASE_URL_PART = "usuario:senha@host";

export function isVercelProduction(source: EnvLike = process.env) {
  return source.VERCEL_ENV === "production";
}

export function isLocalDemoAllowed(source: EnvLike = process.env) {
  return !isVercelProduction(source) && source.ALLOW_LOCAL_DEMO_MODE === "true";
}

export function isProductionRuntime(source: EnvLike = process.env) {
  return isVercelProduction(source) || source.NODE_ENV === "production";
}

export function normalizeOrigin(value: string | null | undefined): string | null {
  if (!value) return null;
  try {
    const url = new URL(value.trim());
    if (url.protocol !== "http:" && url.protocol !== "https:") return null;
    return url.origin;
  } catch {
    return null;
  }
}

/**
 * Origens confiáveis para validação de CSRF/Origin. Unifica `APP_URL` e
 * `NEXT_PUBLIC_APP_URL` (evitando divergência) e inclui a origem da própria
 * requisição (incluindo `x-forwarded-host/proto` em proxies/Vercel).
 */
export function getAllowedOrigins(
  request?: Request | null,
  source: EnvLike = process.env,
): Set<string> {
  const origins = new Set<string>();
  if (request) {
    try {
      origins.add(new URL(request.url).origin);
    } catch {
      /* ignore */
    }
    try {
      const url = new URL(request.url);
      const host = request.headers.get("x-forwarded-host") ?? request.headers.get("host");
      const proto =
        request.headers.get("x-forwarded-proto") ??
        url.protocol.replace(":", "");
      if (host) {
        const origin = normalizeOrigin(`${proto}://${host.split(",")[0]?.trim()}`);
        if (origin) origins.add(origin);
      }
    } catch {
      /* ignore */
    }
  }
  for (const raw of [source.APP_URL, source.NEXT_PUBLIC_APP_URL]) {
    const origin = normalizeOrigin(raw);
    if (origin) origins.add(origin);
  }
  return origins;
}

function readDatabaseUrl(source: EnvLike = process.env) {
  return source.DATABASE_URL?.trim();
}

export function isPlaceholderDatabaseUrl(raw: string | undefined | null) {
  return !raw || raw.includes(PLACEHOLDER_DATABASE_URL_PART);
}

/** DEMO_MODE explícito ou fallback implícito local sem banco configurado. */
export function isDemoModeEnabled(source: EnvLike = process.env) {
  const rawUrl = readDatabaseUrl(source);
  return source.DEMO_MODE === "true" || isPlaceholderDatabaseUrl(rawUrl);
}

export function getAppUrl(source: EnvLike = process.env) {
  const raw = source.APP_URL?.trim() || source.NEXT_PUBLIC_APP_URL?.trim();
  return normalizeOrigin(raw) ?? "http://localhost:3000";
}

export function getTurnstileSiteKey(source: EnvLike = process.env) {
  return source.NEXT_PUBLIC_TURNSTILE_SITE_KEY?.trim() ?? "";
}

export function getTurnstileSecretKey(source: EnvLike = process.env) {
  return source.TURNSTILE_SECRET_KEY?.trim() ?? "";
}

export function getHealthcheckToken(source: EnvLike = process.env) {
  return source.HEALTHCHECK_TOKEN?.trim() ?? "";
}

export function getUpstashConfig(source: EnvLike = process.env) {
  return {
    url: source.UPSTASH_REDIS_REST_URL?.trim() ?? "",
    token: source.UPSTASH_REDIS_REST_TOKEN?.trim() ?? "",
  };
}

function validateProductionUrl(name: string, value: string | undefined) {
  if (!value?.trim()) return;
  const origin = normalizeOrigin(value);
  if (!origin) {
    throw new Error(`${name} inválida. Configure uma URL http(s) válida em produção.`);
  }
  if (new URL(origin).protocol !== "https:") {
    throw new Error(`${name} deve usar HTTPS em produção.`);
  }
}

/**
 * Fail-closed de boot:
 * - Em `VERCEL_ENV === "production"`: proíbe DEMO_MODE/allowlist de E2E,
 *   exige AUTH_SECRET, ENCRYPTION_KEY, DATABASE_URL, Upstash Redis e URL pública
 *   HTTPS válida (`APP_URL`/`NEXT_PUBLIC_APP_URL`).
 * - Em `NODE_ENV === "production"` local (build/E2E na porta 3100): exige
 *   allowlist explícita `ALLOW_LOCAL_DEMO_MODE=true` para DEMO_MODE, que nunca
 *   é aceita quando `VERCEL_ENV === "production"`.
 */
export function assertProductionSecrets(source: EnvLike = process.env) {
  const vercelProd = isVercelProduction(source);
  const nodeProd = source.NODE_ENV === "production";
  if (!vercelProd && !nodeProd) return;

  const localDemoAllowed = isLocalDemoAllowed(source);

  if (vercelProd && source.ALLOW_LOCAL_DEMO_MODE === "true") {
    throw new Error("ALLOW_LOCAL_DEMO_MODE não é aceito em produção (VERCEL_ENV=production).");
  }

  if (source.DEMO_MODE === "true" && (vercelProd || !localDemoAllowed)) {
    throw new Error(
      vercelProd
        ? "DEMO_MODE=true é proibido em produção (VERCEL_ENV=production)."
        : "DEMO_MODE=true exige ALLOW_LOCAL_DEMO_MODE=true apenas no ambiente local/E2E.",
    );
  }

  if (nodeProd) {
    if (!source.AUTH_SECRET || source.AUTH_SECRET.length < 32) {
      throw new Error("AUTH_SECRET ausente ou curto. Configure um segredo de >= 32 bytes.");
    }
    if (!source.ENCRYPTION_KEY) {
      throw new Error("ENCRYPTION_KEY ausente. Configure uma chave AES-256-GCM em base64.");
    }
  }

  if (!vercelProd) return;

  if (source.E2E_DISABLE_RATE_LIMIT === "true") {
    throw new Error("E2E_DISABLE_RATE_LIMIT é proibido em produção.");
  }
  if (isDemoModeEnabled(source)) {
    throw new Error("Modo demonstração não é permitido em produção. Configure DATABASE_URL.");
  }
  if (isPlaceholderDatabaseUrl(readDatabaseUrl(source))) {
    throw new Error("DATABASE_URL é obrigatória em produção.");
  }
  const accountPepper = source.ACCOUNT_HASH_PEPPER?.trim() ?? "";
  if (!accountPepper || Buffer.byteLength(accountPepper, "utf8") < 32) {
    throw new Error(
      "ACCOUNT_HASH_PEPPER obrigatória em produção (>= 32 bytes) para pseudonimização HMAC das contas.",
    );
  }
  const upstash = getUpstashConfig(source);
  if (!upstash.url || !upstash.token) {
    throw new Error(
      "UPSTASH_REDIS_REST_URL e UPSTASH_REDIS_REST_TOKEN são obrigatórios em produção.",
    );
  }
  const upstashOrigin = normalizeOrigin(upstash.url);
  if (!upstashOrigin) {
    throw new Error("UPSTASH_REDIS_REST_URL inválida.");
  }
  const appUrlRaw = source.APP_URL?.trim() || source.NEXT_PUBLIC_APP_URL?.trim();
  if (!appUrlRaw) {
    throw new Error("APP_URL ou NEXT_PUBLIC_APP_URL é obrigatória em produção.");
  }
  validateProductionUrl("APP_URL", source.APP_URL);
  validateProductionUrl("NEXT_PUBLIC_APP_URL", source.NEXT_PUBLIC_APP_URL);
}

export const env = {
  get appUrl() {
    return getAppUrl();
  },
  get databaseUrl() {
    return readDatabaseUrl();
  },
  get authSecret() {
    return (
      process.env.AUTH_SECRET ??
      (process.env.NODE_ENV === "production" ? "" : "dev-only-secret-change-me-please-32-bytes")
    );
  },
  get encryptionKey() {
    return process.env.ENCRYPTION_KEY ?? "";
  },
  get resendApiKey() {
    return process.env.RESEND_API_KEY ?? "";
  },
  get emailFrom() {
    return process.env.EMAIL_FROM ?? "Consultor Financeiro <nao-responda@localhost>";
  },
  get demoMode() {
    return isDemoModeEnabled();
  },
  get upstashUrl() {
    return getUpstashConfig().url;
  },
  get upstashToken() {
    return getUpstashConfig().token;
  },
  get geminiApiKey() {
    return process.env.GEMINI_API_KEY ?? "";
  },
};
