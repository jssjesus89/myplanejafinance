import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { getServerLocale } from "@/lib/i18n/server";
import { getMessages } from "@/lib/i18n/messages";

export async function generateMetadata(): Promise<Metadata> {
  const locale = await getServerLocale();
  return { title: getMessages(locale)["meta.forgot"] };
}

/** Compatibilidade: o fluxo antigo por token de e-mail foi substituído. */
export default function ResetPasswordPage() {
  redirect("/recuperar-senha");
}
