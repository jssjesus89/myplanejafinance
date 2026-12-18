import type { Metadata } from "next";
import { ExchangePanel } from "./exchange-panel";
import { getServerLocale } from "@/lib/i18n/server";
import { getMessages } from "@/lib/i18n/messages";

export async function generateMetadata(): Promise<Metadata> {
  const locale = await getServerLocale();
  return { title: getMessages(locale)["meta.exchange"] };
}

export default function ExchangePage() {
  return <ExchangePanel />;
}
