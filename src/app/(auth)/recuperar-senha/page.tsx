import type { Metadata } from "next";
import { getServerLocale } from "@/lib/i18n/server";
import { getMessages } from "@/lib/i18n/messages";
import { RecoveryForm } from "./forgot-form";

export async function generateMetadata(): Promise<Metadata> {
  const locale = await getServerLocale();
  return { title: getMessages(locale)["meta.forgot"] };
}

export default function ForgotPasswordPage() {
  return <RecoveryForm turnstileSiteKey={process.env.NEXT_PUBLIC_TURNSTILE_SITE_KEY ?? ""} />;
}
