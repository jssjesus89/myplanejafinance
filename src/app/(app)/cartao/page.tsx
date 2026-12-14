import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { getAuthenticatedUser } from "@/lib/auth/session";
import {
  getCategories,
  getCreditCardStatementTransactions,
  getCreditCardStatements,
} from "@/lib/repository";
import { CreditCardPanel } from "./credit-card-panel";

export const metadata: Metadata = { title: "Cartão de crédito" };
export const dynamic = "force-dynamic";

export default async function CreditCardPage({
  searchParams,
}: {
  searchParams?: Promise<{ statement?: string }>;
}) {
  const user = await getAuthenticatedUser();
  if (!user) redirect("/login");

  const params = (await searchParams) ?? {};
  const [statements, categories] = await Promise.all([
    getCreditCardStatements(user.id, 6),
    getCategories(user.id),
  ]);
  const selected =
    statements.find((statement) => statement.id === params.statement) ?? statements[0] ?? null;
  const transactions = selected
    ? await getCreditCardStatementTransactions(user.id, selected)
    : [];

  return (
    <CreditCardPanel
      statements={statements}
      selected={selected}
      transactions={transactions}
      categories={categories}
    />
  );
}
