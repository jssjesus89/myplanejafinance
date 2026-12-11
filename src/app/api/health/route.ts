import { json } from "@/lib/api";
import { env } from "@/lib/env";

export async function GET() {
  return json({
    ok: true,
    service: "consultor-financeiro",
    version: "1.0.0",
    demoMode: env.demoMode,
    databaseConfigured: Boolean(env.databaseUrl) && !env.demoMode,
    emailConfigured: Boolean(env.resendApiKey),
    timestamp: new Date().toISOString(),
  });
}
