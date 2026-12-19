/** Eventos de segurança expostos no painel "Atividade recente de segurança". */
export const SECURITY_EVENT_ACTIONS = [
  "auth.login_success",
  "auth.login_password_expired",
  "auth.login_failed",
  "auth.password_changed",
  "auth.password_reset",
  "auth.password_reset_failed",
  "auth.recovery_code_used",
  "auth.logout_all",
  "auth.register",
  "security.2fa_enabled",
  "security.2fa_disabled",
  "security.recovery_codes_regenerated",
  "security.login_global_throttle",
  "privacy.financial_data_reset",
  "privacy.account_exported",
  "privacy.account_deleted",
] as const;

export type SecurityEventAction = (typeof SECURITY_EVENT_ACTIONS)[number];

export type SecurityEventPublic = {
  action: SecurityEventAction;
  createdAt: string;
  success: boolean;
  status: "success" | "failure";
  fromDifferentIp: boolean;
};

export function isSecurityFailureAction(action: string): boolean {
  return (
    action.endsWith("_failed") ||
    action === "authz.denied" ||
    action === "security.csrf_rejected" ||
    action === "security.login_global_throttle"
  );
}

export function toPublicSecurityEvent(
  row: { action: string; createdAt: string; ipHash?: string | null },
  currentIpHash?: string | null,
): SecurityEventPublic | null {
  if (!(SECURITY_EVENT_ACTIONS as readonly string[]).includes(row.action)) return null;
  const failed = isSecurityFailureAction(row.action);
  return {
    action: row.action as SecurityEventAction,
    createdAt: row.createdAt,
    success: !failed,
    status: failed ? "failure" : "success",
    fromDifferentIp: Boolean(row.ipHash && currentIpHash && row.ipHash !== currentIpHash),
  };
}

/**
 * Detecta falhas de login ocorridas entre o login bem-sucedido anterior e o
 * login atual (eventos em ordem decrescente de data).
 */
export function hasLoginFailuresBetweenLogins(
  events: Array<{ action: string }>,
): boolean {
  let foundCurrentBoundary = false;
  for (const event of events) {
    const isBoundary =
      event.action === "auth.login_success" || event.action === "auth.register";
    if (!foundCurrentBoundary) {
      if (isBoundary) foundCurrentBoundary = true;
      continue;
    }
    if (event.action === "auth.login_failed") return true;
    if (isBoundary) break;
  }
  return false;
}
