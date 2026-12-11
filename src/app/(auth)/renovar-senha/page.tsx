import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { getAuthStatus } from "@/lib/auth/session";
import { passwordAgeDays } from "@/lib/finance";
import { RenewPasswordForm } from "./renew-form";

export const metadata: Metadata = { title: "Renovar senha" };

export default async function RenewPasswordPage({
  searchParams,
}: {
  searchParams: Promise<{ expired?: string }>;
}) {
  const auth = await getAuthStatus();

  if (auth.status === "unauthenticated") {
    redirect("/login?next=/renovar-senha");
  }
  if (auth.status === "unverified") {
    redirect(`/verificar-email?email=${encodeURIComponent(auth.user.email)}`);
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
