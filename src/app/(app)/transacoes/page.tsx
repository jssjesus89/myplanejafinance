import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { getAuthenticatedUser } from "@/lib/auth/session";
import { getCategories, getTransactions } from "@/lib/repository";
import { TransactionsManager } from "./transactions-manager";

export const metadata: Metadata = { title: "Lançamentos" };
export const dynamic = "force-dynamic";

export default async function TransactionsPage({
  searchParams,
}: {
  searchParams: Promise<{ new?: string }>;
}) {
  const user = await getAuthenticatedUser();
  if (!user) redirect("/login");

  const [transactions, categories, params] = await Promise.all([
    getTransactions(user.id, { limit: 500 }),
    getCategories(user.id),
    searchParams,
  ]);

  return (
    <TransactionsManager
      initialTransactions={transactions}
      categories={categories}
      openNew={params.new === "1"}
    />
  );
}
