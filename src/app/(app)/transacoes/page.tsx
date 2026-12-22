import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { getAuthenticatedUser } from "@/lib/auth/session";
import {
  getCategories,
  getCategoryTransactionCounts,
  getTransactions,
} from "@/lib/repository";
import { getServerLocale } from "@/lib/i18n/server";
import { getMessages } from "@/lib/i18n/messages";
import { cn } from "@/lib/utils";
import { CategoriesManager } from "./categories-manager";
import { TransactionsManager } from "./transactions-manager";
import { DuplicatesBanner } from "@/components/transactions/duplicates-banner";

export async function generateMetadata(): Promise<Metadata> {
  const locale = await getServerLocale();
  return { title: getMessages(locale)["meta.transactions"] };
}
export const dynamic = "force-dynamic";

export default async function TransactionsPage({
  searchParams,
}: {
  searchParams: Promise<{ new?: string; tab?: string }>;
}) {
  const user = await getAuthenticatedUser();
  if (!user) redirect("/login");

  const locale = await getServerLocale();
  const messages = getMessages(locale);

  const [transactions, categories, categoryCounts, params] = await Promise.all([
    getTransactions(user.id, { limit: 500 }),
    getCategories(user.id),
    getCategoryTransactionCounts(user.id),
    searchParams,
  ]);

  const tab = params.tab === "categorias" ? "categorias" : "lancamentos";

  return (
    <div className="space-y-4">
      <nav
        aria-label={messages["transactions.navAria"]}
        className="inline-flex rounded-lg border bg-card p-0.5"
      >
        <Link
          href="/transacoes"
          data-testid="tab-lancamentos"
          className={cn(
            "rounded-md px-3 py-1.5 text-xs font-medium transition",
            tab === "lancamentos"
              ? "bg-primary text-primary-foreground shadow-sm"
              : "text-muted-foreground hover:text-foreground",
          )}
        >
          {messages["transactions.tab.transactions"]}
        </Link>
        <Link
          href="/transacoes?tab=categorias"
          data-testid="tab-categorias"
          className={cn(
            "rounded-md px-3 py-1.5 text-xs font-medium transition",
            tab === "categorias"
              ? "bg-primary text-primary-foreground shadow-sm"
              : "text-muted-foreground hover:text-foreground",
          )}
        >
          {messages["transactions.tab.categories"]}
        </Link>
      </nav>

      {tab === "categorias" ? (
        <CategoriesManager
          initialCategories={categories}
          initialCounts={categoryCounts}
        />
      ) : (
        <>
          <DuplicatesBanner variant="transactions" />
          <TransactionsManager
            initialTransactions={transactions}
            categories={categories}
            openNew={params.new === "1"}
          />
        </>
      )}
    </div>
  );
}
