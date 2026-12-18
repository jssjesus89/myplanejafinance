import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { getAuthenticatedUser } from "@/lib/auth/session";
import { getDashboardData } from "@/lib/repository";
import { RefundsPanel } from "./refunds-panel";
import { getServerLocale } from "@/lib/i18n/server";
import { getMessages } from "@/lib/i18n/messages";

export async function generateMetadata(): Promise<Metadata> {
  const locale = await getServerLocale();
  return { title: getMessages(locale)["meta.refunds"] };
}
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
