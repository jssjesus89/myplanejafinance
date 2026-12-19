import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { getAuthenticatedUser } from "@/lib/auth/session";
import { knownQueryRecord, insightsQuerySchema } from "@/lib/finance/insights-query";
import { getInsightsDatasetForUser } from "@/lib/insights-service";
import { getServerLocale } from "@/lib/i18n/server";
import { getMessages } from "@/lib/i18n/messages";
import { InsightsStudio } from "./insights-studio";

export async function generateMetadata(): Promise<Metadata> {
  const locale = await getServerLocale();
  return { title: getMessages(locale)["meta.insights"] };
}

export const dynamic = "force-dynamic";

export default async function InsightsLabPage({
  searchParams,
}: {
  searchParams?: Promise<Record<string, string | string[] | undefined>>;
}) {
  const user = await getAuthenticatedUser();
  if (!user) redirect("/login");

  const params = await searchParams;
  const parsedQuery = insightsQuerySchema.safeParse(knownQueryRecord(params));
  const query = parsedQuery.success
    ? parsedQuery.data
    : { scopeView: "all" as const, mode: "nominal" as const };

  let initialDataset = null;
  let loadError = false;
  try {
    initialDataset = await getInsightsDatasetForUser(user.id, {
      month: query.month,
      range: query.range,
      days: query.days,
      scopeView: query.scopeView,
      mode: query.mode,
    });
  } catch (error) {
    console.error("[laboratorio]", error);
    loadError = true;
  }

  // Apenas o DTO estrito (sem entidades Prisma/PII) cruza a fronteira RSC.
  return (
    <InsightsStudio
      initialDataset={initialDataset}
      initialLoadError={loadError}
      initialQuery={{
        month: query.month ?? null,
        range: query.range ?? null,
        days: query.days ?? null,
        scopeView: query.scopeView,
        mode: query.mode,
      }}
    />
  );
}
