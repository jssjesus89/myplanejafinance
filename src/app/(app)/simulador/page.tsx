import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { getAuthenticatedUser } from "@/lib/auth/session";
import { getDebts } from "@/lib/repository";
import { SimulatorPanel } from "./simulator-panel";
import { getServerLocale } from "@/lib/i18n/server";
import { getMessages } from "@/lib/i18n/messages";

export async function generateMetadata(): Promise<Metadata> {
  const locale = await getServerLocale();
  return { title: getMessages(locale)["meta.simulator"] };
}
export const dynamic = "force-dynamic";

export default async function SimulatorPage() {
  const user = await getAuthenticatedUser();
  if (!user) redirect("/login");

  const debts = await getDebts(user.id);

  return <SimulatorPanel debts={debts} />;
}
