/**
 * Regras do bloqueio temporário de login.
 *
 * Todo cálculo usa milissegundos desde a época (UTC). O banco persiste
 * `lockedUntil` como DateTime; a comparação sempre converte para `Date.now()`,
 * eliminando dependência de fuso horário do processo ou do PostgreSQL.
 */

export const MAX_LOGIN_ATTEMPTS = 5;
export const LOGIN_LOCK_MS = 15 * 60_000;

export type LoginLockState = {
  failedLoginAttempts: number;
  lockedUntil: Date | null;
};

/** `true` somente quando o bloqueio ainda está no futuro. */
export function isLockActive(lockedUntil: Date | null | undefined, now = Date.now()) {
  return Boolean(lockedUntil && lockedUntil.getTime() > now);
}

/** Minutos restantes arredondados para cima (mínimo 1 quando ativo). */
export function lockRemainingMinutes(lockedUntil: Date, now = Date.now()) {
  return Math.max(1, Math.ceil(Math.max(0, lockedUntil.getTime() - now) / 60_000));
}

/**
 * Normaliza um estado possivelmente vencido. Se `lockedUntil <= now`, o
 * bloqueio expira e o contador volta a zero **antes** da nova tentativa.
 */
export function clearExpiredLock(state: LoginLockState, now = Date.now()) {
  if (state.lockedUntil && state.lockedUntil.getTime() <= now) {
    return {
      state: { failedLoginAttempts: 0, lockedUntil: null } satisfies LoginLockState,
      expired: true,
    };
  }
  return { state, expired: false };
}

/** Aplica uma falha de credencial; a 5ª falha cria a janela de 15 minutos. */
export function nextFailureState(state: LoginLockState, now = Date.now()): LoginLockState {
  const attempts = state.failedLoginAttempts + 1;
  return {
    failedLoginAttempts: attempts,
    lockedUntil: attempts >= MAX_LOGIN_ATTEMPTS ? new Date(now + LOGIN_LOCK_MS) : null,
  };
}

/** Mensagem dinâmica com o tempo real restante. */
export function lockMessage(lockedUntil: Date, now = Date.now()) {
  const minutes = lockRemainingMinutes(lockedUntil, now);
  return `Conta temporariamente bloqueada após ${MAX_LOGIN_ATTEMPTS} tentativas. Tente novamente em ${minutes} minuto(s).`;
}
