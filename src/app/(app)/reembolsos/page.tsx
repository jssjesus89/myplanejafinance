import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { getAuthenticatedUser } from "@/lib/auth/session";
import { getDashboardData } from "@/lib/repository";
import { RefundsPanel } from "./refunds-panel";

export const metadata: Metadata = { title: "Reembolsos" };
export const dynamic = "force-dynamic";

export default async function RefundsPage() {
  const user = await getAuthenticatedUser();
  if (!user) redirect("/login");

  const data = await getDashboardData(user.id);
  const reimbursables = data.transactions.filter((tx) => tx.isReimbursable);

  return (
    <RefundsPanel
      initialPocket={data.refundPocket}
      initialTransactions={reimbursables}
      corporateExpenses={data.metrics.corporateExpenses}
      monthlyIncome={data.metrics.monthlyIncome}
    />
  );
}
