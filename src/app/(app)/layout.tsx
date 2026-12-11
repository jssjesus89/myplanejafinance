import { redirect } from "next/navigation";
import { getAuthStatus } from "@/lib/auth/session";
import { env } from "@/lib/env";
import { AppShell } from "@/components/app-shell";
import type { AppUser } from "@/lib/types";

export const dynamic = "force-dynamic";

export default async function AppLayout({ children }: { children: React.ReactNode }) {
  const auth = await getAuthStatus();

  if (auth.status === "unauthenticated") {
    redirect("/login");
  }
  if (auth.status === "unverified") {
    redirect(`/verificar-email?email=${encodeURIComponent(auth.user.email)}`);
  }
  if (auth.status === "password_expired") {
    redirect("/renovar-senha?expired=1");
  }

  const user: AppUser = {
    id: auth.user.id,
    firstName: auth.user.firstName,
    email: auth.user.email,
    emailVerified: auth.user.emailVerified,
    passwordUpdatedAt: auth.user.passwordUpdatedAt,
    twoFactorEnabled: auth.user.twoFactorEnabled,
    createdAt: auth.user.createdAt,
  };

  return (
    <AppShell user={user} isDemo={env.demoMode}>
      {children}
    </AppShell>
  );
}
