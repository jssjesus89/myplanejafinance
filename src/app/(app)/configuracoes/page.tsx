import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { getAuthenticatedUser } from "@/lib/auth/session";
import { passwordAgeDays } from "@/lib/finance";
import { PASSWORD_MAX_AGE_DAYS } from "@/lib/constants";
import { env } from "@/lib/env";
import { countUnusedRecoveryCodes } from "@/lib/repository";
import { SecurityPanel } from "./security-panel";

export const metadata: Metadata = { title: "Segurança" };
export const dynamic = "force-dynamic";

export default async function SettingsPage() {
  const user = await getAuthenticatedUser();
  if (!user) redirect("/login");

  const age = passwordAgeDays(user.passwordUpdatedAt);
  const expiresIn = Math.max(0, PASSWORD_MAX_AGE_DAYS - age);
  const recoveryCodesRemaining = await countUnusedRecoveryCodes(user.id);

  return (
    <SecurityPanel
      recoveryCodesRemaining={recoveryCodesRemaining}
      user={{
        firstName: user.firstName,
        email: user.email,
        emailVerified: Boolean(user.emailVerified),
        twoFactorEnabled: user.twoFactorEnabled,
        passwordUpdatedAt: user.passwordUpdatedAt,
        createdAt: user.createdAt,
      }}
      passwordAgeDays={age}
      passwordExpiresInDays={expiresIn}
      isDemo={env.demoMode}
    />
  );
}
