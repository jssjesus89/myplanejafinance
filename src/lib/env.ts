const rawUrl = process.env.DATABASE_URL?.trim();

export const env = {
  appUrl: process.env.NEXT_PUBLIC_APP_URL ?? "http://localhost:3000",
  databaseUrl: rawUrl,
  authSecret:
    process.env.AUTH_SECRET ??
    (process.env.NODE_ENV === "production" ? "" : "dev-only-secret-change-me-please-32-bytes"),
  encryptionKey: process.env.ENCRYPTION_KEY ?? "",
  resendApiKey: process.env.RESEND_API_KEY ?? "",
  emailFrom: process.env.EMAIL_FROM ?? "Consultor Financeiro <nao-responda@localhost>",
  demoMode:
    process.env.DEMO_MODE === "true" ||
    !rawUrl ||
    rawUrl.includes("usuario:senha@host"),
  upstashUrl: process.env.UPSTASH_REDIS_REST_URL ?? "",
  upstashToken: process.env.UPSTASH_REDIS_REST_TOKEN ?? "",
  geminiApiKey: process.env.GEMINI_API_KEY ?? "",
};

export function assertProductionSecrets() {
  if (process.env.NODE_ENV !== "production") return;
  if (!env.authSecret || env.authSecret.length < 32) {
    throw new Error("AUTH_SECRET ausente ou curto. Configure um segredo de >= 32 bytes.");
  }
  if (!env.encryptionKey) {
    throw new Error("ENCRYPTION_KEY ausente. Configure uma chave AES-256-GCM em base64.");
  }
}
