import { formatRetryAfterPtBr, retryAfterSecondsFromMs } from "@/lib/retry-after";

/**
 * Fonte única de verdade para janelas, bloqueios e expiração do login.
 *
 * Todo cálculo usa milissegundos desde a época (UTC). O banco persiste
 * `lockedUntil` como DateTime; a comparação sempre converte para `Date.now()`,
 * eliminando dependência de fuso horário do processo ou do PostgreSQL.
 *
 * Convenção de unidades: constantes de duração usam sufixo `_MS`; conversões
 * para segundos passam exclusivamente por `retryAfterSecondsFromMs`.
 */

export const MS_PER_MINUTE = 60_000;

/** Limite de falhas por par (email, ipHash) antes do bloqueio. */
export const MAX_LOGIN_ATTEMPTS = 5;
export const LOGIN_ATTEMPTS_LIMIT = MAX_LOGIN_ATTEMPTS;
/** Janela em que falhas do par são contabilizadas (15 min). */
export const LOGIN_WINDOW_MS = 15 * MS_PER_MINUTE;
/** Duração do bloqueio do par (email, ipHash). */
export const LOGIN_LOCK_MS = 15 * MS_PER_MINUTE;
/** Janela do freio global por conta (15 falhas em 60 min). */
export const LOGIN_GLOBAL_FAILURE_WINDOW_MS = 60 * MS_PER_MINUTE;
export const LOGIN_GLOBAL_FAILURE_THRESHOLD = 15;
/** Duração do freio global (backoff curto) por conta. */
export const GLOBAL_LOCK_MS = 5 * MS_PER_MINUTE;
/** Compatibilidade com o nome anterior do freio global. */
export const LOGIN_GLOBAL_BACKOFF_MS = GLOBAL_LOCK_MS;
/**
 * Teto máximo absoluto aplicado a `lockedUntil` de par: registros corrompidos
 * (ex.: ano 2099) são limitados à duração configurada e corrigidos no banco,
 * nunca bloqueando indefinidamente nem exibindo tempo irreal.
 */
export const LOGIN_HARD_CAP_MS = LOGIN_LOCK_MS;
/**
 * TTL de retenção dos registros de LoginFailureLock. Após a janela global de
 * 60 minutos sem novas falhas e sem bloqueio ativo, o registro é removido.
 */
export const LOGIN_FAILURE_LOCK_TTL_MS = 60 * MS_PER_MINUTE;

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
  return Math.max(1, Math.ceil(Math.max(0, lockedUntil.getTime() - now) / MS_PER_MINUTE));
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

export type LockDeadlineEvaluation = {
  active: boolean;
  /** Tempo restante efetivo (já limitado pelo hard cap). */
  remainingMs: number;
  /** Prazo efetivo calculado a partir de `now` (nunca além do hard cap). */
  effectiveLockedUntil: Date;
  hardCapApplied: boolean;
  /** Tempo restante bruto lido do registro (para diagnóstico/log). */
  rawRemainingMs: number;
};

/**
 * Avalia um prazo de bloqueio com teto absoluto. Se o registro estiver no
 * futuro além de `hardCapMs` (dado corrompido), o prazo efetivo é limitado a
 * `now + hardCapMs` e sinalizado para correção/log.
 */
export function evaluateLockDeadline(
  lockedUntil: Date,
  now: number,
  hardCapMs: number,
): LockDeadlineEvaluation {
  const rawRemainingMs = lockedUntil.getTime() - now;
  if (!Number.isFinite(rawRemainingMs) || rawRemainingMs <= 0) {
    return {
      active: false,
      remainingMs: 0,
      effectiveLockedUntil: lockedUntil,
      hardCapApplied: false,
      rawRemainingMs: Math.max(0, Number.isFinite(rawRemainingMs) ? rawRemainingMs : 0),
    };
  }
  const safeCap = Math.max(1, hardCapMs);
  const hardCapApplied = rawRemainingMs > safeCap;
  const remainingMs = hardCapApplied ? safeCap : rawRemainingMs;
  return {
    active: true,
    remainingMs,
    effectiveLockedUntil: new Date(now + remainingMs),
    hardCapApplied,
    rawRemainingMs,
  };
}

/** `true` quando a janela deslizante de contagem de falhas expirou. */
export function isLoginWindowExpired(
  lastFailedAt: Date | string | null | undefined,
  now = Date.now(),
  windowMs = LOGIN_WINDOW_MS,
): boolean {
  if (!lastFailedAt) return true;
  const ms =
    typeof lastFailedAt === "string" ? new Date(lastFailedAt).getTime() : lastFailedAt.getTime();
  if (!Number.isFinite(ms)) return true;
  return now - ms >= windowMs;
}

/** `true` quando o registro expirou pelo TTL e não possui bloqueio ativo. */
export function isStaleLoginFailureLock(
  entry: { lastFailedAt: Date | string; lockedUntil: Date | string | null },
  now = Date.now(),
): boolean {
  const last =
    typeof entry.lastFailedAt === "string"
      ? new Date(entry.lastFailedAt).getTime()
      : entry.lastFailedAt.getTime();
  if (!Number.isFinite(last) || now - last < LOGIN_FAILURE_LOCK_TTL_MS) return false;
  if (!entry.lockedUntil) return true;
  const locked =
    typeof entry.lockedUntil === "string"
      ? new Date(entry.lockedUntil).getTime()
      : entry.lockedUntil.getTime();
  return !Number.isFinite(locked) || locked <= now;
}

export type LoginPairState = {
  failedAttempts: number;
  lockedUntil: Date | null;
  lastFailedAt: Date | null;
};

export type LoginPairFailureTransition = {
  attempts: number;
  lockedUntil: Date | null;
  newlyLocked: boolean;
  /** Bloqueio ativo já existente: não incrementa nem estende o prazo. */
  activeLock: boolean;
  resetReason: "none" | "expired_lock" | "expired_window";
};

/**
 * Aplica uma falha ao par (email, ipHash) com as regras de expiração:
 * - bloqueio ativo (`lockedUntil > now`): retorna o estado sem alterar nada;
 * - bloqueio vencido (`lockedUntil <= now`): zera o contador e reinicia a janela;
 * - janela vencida sem bloqueio ativo: zera o contador antes de somar a falha;
 * - caso contrário soma 1 e, ao atingir o limite, cria bloqueio `now + LOGIN_LOCK_MS`.
 */
export function nextPairFailureState(
  state: LoginPairState,
  now = Date.now(),
): LoginPairFailureTransition {
  const lockedUntil = state.lockedUntil;
  if (lockedUntil && lockedUntil.getTime() > now) {
    return {
      attempts: state.failedAttempts,
      lockedUntil,
      newlyLocked: false,
      activeLock: true,
      resetReason: "none",
    };
  }
  let baseAttempts = state.failedAttempts;
  let resetReason: LoginPairFailureTransition["resetReason"] = "none";
  if (lockedUntil && lockedUntil.getTime() <= now) {
    baseAttempts = 0;
    resetReason = "expired_lock";
  } else if (baseAttempts > 0 && isLoginWindowExpired(state.lastFailedAt, now, LOGIN_WINDOW_MS)) {
    baseAttempts = 0;
    resetReason = "expired_window";
  }
  const attempts = baseAttempts + 1;
  const nextLockedUntil =
    attempts >= MAX_LOGIN_ATTEMPTS ? new Date(now + LOGIN_LOCK_MS) : null;
  return {
    attempts,
    lockedUntil: nextLockedUntil,
    newlyLocked: Boolean(nextLockedUntil),
    activeLock: false,
    resetReason,
  };
}

/** Mensagem dinâmica coerente com o tempo real restante (pt-BR). */
export function lockMessageFromSeconds(retryAfterSeconds: number) {
  return `Conta temporariamente bloqueada. Tente novamente em ${formatRetryAfterPtBr(retryAfterSeconds)}.`;
}

export function lockMessage(lockedUntil: Date, now = Date.now()) {
  const evaluation = evaluateLockDeadline(lockedUntil, now, LOGIN_HARD_CAP_MS);
  const seconds = retryAfterSecondsFromMs(evaluation.remainingMs);
  return lockMessageFromSeconds(seconds);
}
