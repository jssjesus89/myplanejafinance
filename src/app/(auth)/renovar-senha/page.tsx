import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { getAuthStatus } from "@/lib/auth/session";
import { passwordAgeDays } from "@/lib/finance";
import { getServerLocale } from "@/lib/i18n/server";
import { getMessages } from "@/lib/i18n/messages";
import { RenewPasswordForm } from "./renew-form";

export async function generateMetadata(): Promise<Metadata> {
  const locale = await getServerLocale();
  return { title: getMessages(locale)["meta.renew"] };
}

export default async function RenewPasswordPage({
  searchParams,
}: {
  searchParams: Promise<{ expired?: string }>;
}) {
  const auth = await getAuthStatus();

  if (auth.status === "unauthenticated") {
    redirect("/login?next=/renovar-senha");
  }

  const params = await searchParams;
  const age = passwordAgeDays(auth.user.passwordUpdatedAt);
  const expired = auth.status === "password_expired" || params.expired === "1";

  return (
    <RenewPasswordForm
      firstName={auth.user.firstName}
      email={auth.user.email}
      passwordAgeDays={age}
      expired={expired}
    />
  );
}
