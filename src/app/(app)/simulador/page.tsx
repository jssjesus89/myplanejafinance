import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { getAuthenticatedUser } from "@/lib/auth/session";
import { getDebts } from "@/lib/repository";
import { SimulatorPanel } from "./simulator-panel";

export const metadata: Metadata = { title: "Simulador de amortização" };
export const dynamic = "force-dynamic";

export default async function SimulatorPage() {
  const user = await getAuthenticatedUser();
  if (!user) redirect("/login");

  const debts = await getDebts(user.id);

  return <SimulatorPanel debts={debts} />;
}
