import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { getAuthenticatedUser } from "@/lib/auth/session";
import { getSessionMaxAgeHours } from "@/lib/auth/session-policy";
import { passwordAgeDays } from "@/lib/finance";
import { PASSWORD_MAX_AGE_DAYS } from "@/lib/constants";
import { env } from "@/lib/env";
import { countUnusedRecoveryCodes } from "@/lib/repository";
import { getServerLocale } from "@/lib/i18n/server";
import { getMessages } from "@/lib/i18n/messages";
import { SecurityPanel } from "./security-panel";
import { DuplicatesBanner } from "@/components/transactions/duplicates-banner";

export async function generateMetadata(): Promise<Metadata> {
  const locale = await getServerLocale();
  return { title: getMessages(locale)["meta.settings"] };
}
export const dynamic = "force-dynamic";

export default async function SettingsPage() {
  const user = await getAuthenticatedUser();
  if (!user) redirect("/login");

  const age = passwordAgeDays(user.passwordUpdatedAt);
  const expiresIn = Math.max(0, PASSWORD_MAX_AGE_DAYS - age);
  const recoveryCodesRemaining = await countUnusedRecoveryCodes(user.id);

  return (
    <div className="space-y-4">
      <SecurityPanel
        recoveryCodesRemaining={recoveryCodesRemaining}
        user={{
          firstName: user.firstName,
          email: user.email,
          twoFactorEnabled: user.twoFactorEnabled,
          passwordUpdatedAt: user.passwordUpdatedAt,
          createdAt: user.createdAt,
        }}
        passwordAgeDays={age}
        passwordExpiresInDays={expiresIn}
        sessionMaxAgeHours={getSessionMaxAgeHours()}
        isDemo={env.demoMode}
      />
      <DuplicatesBanner variant="settings" />
    </div>
  );
}
