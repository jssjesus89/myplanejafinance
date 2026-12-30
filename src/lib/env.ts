export type EnvLike = Record<string, string | undefined>;

const PLACEHOLDER_DATABASE_URL_PART = "usuario:senha@host";

const PLACEHOLDER_SECRET_PATTERNS = [
  /troque-por/i,
  /trocar-por/i,
  /change[-_ ]?me/i,
  /dev[-_]only/i,
  /placeholder/i,
  /example/i,
  /substitua/i,
  /sua[-_ ]chave/i,
  /seu[-_ ]segredo/i,
];

export function isPlaceholderSecret(value: string | undefined | null): boolean {
  const trimmed = (value ?? "").trim();
  if (!trimmed) return true;
  return PLACEHOLDER_SECRET_PATTERNS.some((pattern) => pattern.test(trimmed));
}

function hasMinimumCharacterDiversity(value: string, minimum: number): boolean {
  return new Set(value).size >= minimum;
}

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
export function isExplicitLocalDemoAllowed(source: EnvLike = process.env) {
  return !isVercelProduction(source) && isLocalDemoAllowed(source) && source.DEMO_MODE === "true";
}

/**
 * DEMO_MODE explícito ou fallback local sem banco apenas em dev/test.
 * Em produção (NODE_ENV=production ou VERCEL_ENV=production), o modo demo só
 * é ativo quando explicitamente permitido para E2E local fora da Vercel
 * (DEMO_MODE=true + ALLOW_LOCAL_DEMO_MODE=true).
 */
export function isDemoModeEnabled(source: EnvLike = process.env) {
  const explicit = source.DEMO_MODE === "true";
  if (isProductionRuntime(source)) {
    return explicit && isExplicitLocalDemoAllowed(source);
  }
  return explicit || isPlaceholderDatabaseUrl(readDatabaseUrl(source));
}

/**
 * AVISO: o estado demo é single-tenant e compartilhado em memória entre todos
 * os usuários da instância. Só pode ser usado em dev/test ou em E2E local
 * explícito; nunca em produção Vercel ou deploy próprio sem allowlist.
 */
export function assertSharedDemoScope(source: EnvLike = process.env) {
  if (!isDemoModeEnabled(source)) return;
  if (!isProductionRuntime(source)) return;
  if (!isExplicitLocalDemoAllowed(source)) {
    throw new Error(
      "Modo demo compartilhado (single-tenant) permitido apenas em dev/test ou E2E local explícito (DEMO_MODE=true + ALLOW_LOCAL_DEMO_MODE=true, fora de VERCEL_ENV=production).",
    );
  }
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

/**
 * IA externa no smart-parse é opt-in explícito: exige a flag true E
 * GEMINI_API_KEY. Ausente/false mantém o fluxo 100% local por heurística.
 */
export function isSmartParseAiEnabled(source: EnvLike = process.env) {
  return source.SMART_PARSE_AI_ENABLED === "true";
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
 * - Em qualquer `NODE_ENV === "production"` (Vercel ou self-hosted):
 *   exige AUTH_SECRET, ENCRYPTION_KEY e IP_HASH_SALT válidos.
 * - Em produção real (Vercel ou self-hosted sem allowlist local): proíbe demo,
 *   exige DATABASE_URL, ACCOUNT_HASH_PEPPER, Upstash Redis e URL pública HTTPS.
 * - Exceção única: E2E local explícito com DEMO_MODE=true +
 *   ALLOW_LOCAL_DEMO_MODE=true fora de `VERCEL_ENV === "production"`, que
 *   dispensa banco/pepper/Upstash e mantém o estado demo single-tenant.
 */
export function assertProductionSecrets(source: EnvLike = process.env) {
  const vercelProd = isVercelProduction(source);
  const nodeProd = source.NODE_ENV === "production";
  if (!vercelProd && !nodeProd) return;

  const localDemoAllowed = isLocalDemoAllowed(source);
  const explicitDemo = source.DEMO_MODE === "true";

  if (vercelProd && source.ALLOW_LOCAL_DEMO_MODE === "true") {
    throw new Error("ALLOW_LOCAL_DEMO_MODE não é aceito em produção (VERCEL_ENV=production).");
  }

  if (explicitDemo && (vercelProd || !localDemoAllowed)) {
    throw new Error(
      vercelProd
        ? "DEMO_MODE=true é proibido em produção (VERCEL_ENV=production)."
        : "DEMO_MODE=true exige ALLOW_LOCAL_DEMO_MODE=true apenas no ambiente local/E2E.",
    );
  }

  // Segredos criptográficos são obrigatórios em qualquer NODE_ENV=production,
  // inclusive em deploy próprio (self-hosted) e no E2E local allowlisted.
  if (nodeProd) {
    const authSecret = source.AUTH_SECRET?.trim() ?? "";
    if (authSecret.length < 32 || isPlaceholderSecret(authSecret)) {
      throw new Error(
        "AUTH_SECRET ausente, curto ou placeholder. Configure um segredo aleatório de >= 32 bytes.",
      );
    }
    if (!hasMinimumCharacterDiversity(authSecret, 8)) {
      throw new Error("AUTH_SECRET com entropia insuficiente. Gere um segredo aleatório.");
    }
    const encryptionKey = source.ENCRYPTION_KEY?.trim() ?? "";
    if (isPlaceholderSecret(encryptionKey)) {
      throw new Error("ENCRYPTION_KEY ausente ou placeholder. Configure uma chave AES-256-GCM em base64.");
    }
    let decodedKeyLength = 0;
    try {
      decodedKeyLength = Buffer.from(encryptionKey, "base64").length;
    } catch {
      decodedKeyLength = 0;
    }
    if (decodedKeyLength !== 32) {
      throw new Error("ENCRYPTION_KEY inválida: esperada chave base64 de exatamente 32 bytes.");
    }
    const ipHashSalt = source.IP_HASH_SALT?.trim() ?? "";
    if (
      ipHashSalt.length < 32 ||
      isPlaceholderSecret(ipHashSalt) ||
      !hasMinimumCharacterDiversity(ipHashSalt, 8)
    ) {
      throw new Error(
        "IP_HASH_SALT obrigatória em produção (>= 32 bytes aleatórios) para pseudonimização de IP.",
      );
    }
  }

  // Bypass de rate limit só é aceito no E2E local explicitamente allowlisted
  // (nunca em produção Vercel nem em deploy próprio com NODE_ENV=production).
  if (
    source.E2E_DISABLE_RATE_LIMIT === "true" &&
    !(localDemoAllowed && !vercelProd)
  ) {
    throw new Error("E2E_DISABLE_RATE_LIMIT é proibido em produção.");
  }

  // Único caminho de produção que dispensa banco/pepper/Upstash: E2E local
  // explícito (DEMO_MODE=true + ALLOW_LOCAL_DEMO_MODE=true, fora da Vercel).
  if (isExplicitLocalDemoAllowed(source)) return;

  // Produção real: Vercel ou deploy próprio com NODE_ENV=production sem allowlist.
  if (isDemoModeEnabled(source)) {
    throw new Error(
      "Modo demonstração não é permitido em produção. Configure DATABASE_URL.",
    );
  }
  if (isPlaceholderDatabaseUrl(readDatabaseUrl(source))) {
    throw new Error("DATABASE_URL é obrigatória em produção.");
  }
  const accountPepper = source.ACCOUNT_HASH_PEPPER?.trim() ?? "";
  if (
    Buffer.byteLength(accountPepper, "utf8") < 32 ||
    isPlaceholderSecret(accountPepper) ||
    !hasMinimumCharacterDiversity(accountPepper, 8)
  ) {
    throw new Error(
      "ACCOUNT_HASH_PEPPER obrigatória em produção (>= 32 bytes aleatórios) para pseudonimização HMAC das contas.",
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
    const enabled = isDemoModeEnabled();
    if (enabled) assertSharedDemoScope();
    return enabled;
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
  get smartParseAiEnabled() {
    return isSmartParseAiEnabled();
  },
};
