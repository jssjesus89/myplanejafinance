import { json } from "@/lib/api";

export const dynamic = "force-dynamic";

/**
 * Health check público minimizado: não expõe modo, versão, banco ou
 * configuração. Diagnóstico detalhado fica em `/api/health/details`.
 */
export async function GET() {
  return json({ status: "ok" });
}
