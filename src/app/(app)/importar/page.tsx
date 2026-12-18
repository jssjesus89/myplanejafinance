import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { getAuthenticatedUser } from "@/lib/auth/session";
import { getCategories, getDebts, getMerchantRules } from "@/lib/repository";
import { ImportWizard } from "./import-wizard";
import { getServerLocale } from "@/lib/i18n/server";
import { getMessages } from "@/lib/i18n/messages";

export async function generateMetadata(): Promise<Metadata> {
  const locale = await getServerLocale();
  return { title: getMessages(locale)["meta.import"] };
}
export const dynamic = "force-dynamic";

export default async function ImportPage() {
  const user = await getAuthenticatedUser();
  if (!user) redirect("/login");

  const [categories, merchantRules, debts] = await Promise.all([
    getCategories(user.id),
    getMerchantRules(user.id),
    getDebts(user.id),
  ]);

  return <ImportWizard categories={categories} merchantRules={merchantRules} debts={debts} />;
}
