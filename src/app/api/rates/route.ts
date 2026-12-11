import { json } from "@/lib/api";
import { getRates } from "@/lib/market";

export const dynamic = "force-dynamic";

export async function GET() {
  const rates = await getRates();
  return json({ ok: true, ...rates });
}
