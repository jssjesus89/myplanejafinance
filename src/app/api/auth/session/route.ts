import { json } from "@/lib/api";
import { getAuthStatus } from "@/lib/auth/session";
import { passwordAgeDays } from "@/lib/finance";
import { PASSWORD_MAX_AGE_DAYS } from "@/lib/constants";

export async function GET() {
  const auth = await getAuthStatus();
  if (auth.status === "unauthenticated") {
    return json({ ok: true, authenticated: false });
  }
  return json({
    ok: true,
    authenticated: auth.status === "authenticated",
    status: auth.status,
    user: {
      id: auth.user.id,
      firstName: auth.user.firstName,
      email: auth.user.email,
      emailVerified: auth.user.emailVerified,
      twoFactorEnabled: auth.user.twoFactorEnabled,
    },
    passwordAgeDays:
      auth.status === "authenticated" ? passwordAgeDays(auth.user.passwordUpdatedAt) : undefined,
    passwordExpiresInDays:
      auth.status === "authenticated"
        ? PASSWORD_MAX_AGE_DAYS - passwordAgeDays(auth.user.passwordUpdatedAt)
        : undefined,
  });
}
