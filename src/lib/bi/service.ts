/**
 * Serviço server-side do Estúdio BI: busca dados já escopados por `userId`
 * e devolve exclusivamente o DTO estrito `BiDataset` (sem PII/entidades).
 */
import type { Locale } from "@/lib/i18n/config";
import { getServerLocale } from "@/lib/i18n/server";
import { getDashboardData } from "@/lib/repository";
import { buildBiDataset, type BiDataset, type BiMode } from "./dataset";

export type BiDatasetQuery = {
  mode: BiMode;
  now?: Date;
  locale?: Locale;
};

export async function getBiDatasetForUser(
  userId: string,
  options: BiDatasetQuery,
): Promise<BiDataset> {
  const now = options.now ?? new Date();
  const data = await getDashboardData(userId, { now });
  let locale: Locale = options.locale ?? "pt-BR";
  if (!options.locale) {
    try {
      locale = await getServerLocale();
    } catch {
      locale = "pt-BR";
    }
  }
  return buildBiDataset({
    now,
    mode: options.mode,
    locale,
    transactions: data.transactions,
    categories: data.categories,
    accounts: data.accounts,
    debts: data.debts,
  });
}
