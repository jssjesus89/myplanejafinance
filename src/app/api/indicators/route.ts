import { json } from "@/lib/api";
import { getIndicators } from "@/lib/market";

export const dynamic = "force-dynamic";

export async function GET() {
  const indicators = await getIndicators();
  return json({ ok: true, ...indicators });
}
