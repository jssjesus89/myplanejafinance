import { cookies } from "next/headers";
import { SignJWT, jwtVerify } from "jose";
import { getSessionMaxAgeSeconds } from "@/lib/auth/session-policy";
import {
  isSessionJtiRevoked,
  revokeSessionJti,
} from "@/lib/auth/session-revocation";
import { env } from "@/lib/env";
import { passwordAgeDays } from "@/lib/finance";
import { findUserById, type UserRecord } from "@/lib/repository";
import {
  HOST_SESSION_COOKIE,
  LEGACY_SESSION_COOKIE,
  getSessionCookieClearNames,
  getSessionCookieName,
  getSessionCookieOptions,
  isSecureCookieContext,
} from "@/lib/auth/cookies";

/** Nome legado mantido para compatibilidade de imports/testes. */
export const SESSION_COOKIE = LEGACY_SESSION_COOKIE;
export { HOST_SESSION_COOKIE, LEGACY_SESSION_COOKIE, getSessionCookieName };

export type SessionPayload = {
  sub: string;
  sv: number;
  jti: string;
};

function secretKey() {
  const secret = env.authSecret;
  if (!secret) throw new Error("AUTH_SECRET não configurado.");
  return new TextEncoder().encode(secret);
}

export async function signSession(user: { id: string; sessionVersion: number }) {
  return new SignJWT({ sv: user.sessionVersion, jti: crypto.randomUUID() })
    .setProtectedHeader({ alg: "HS256", typ: "JWT" })
    .setSubject(user.id)
    .setIssuedAt()
    .setExpirationTime(`${getSessionMaxAgeSeconds()}s`)
    .sign(secretKey());
}

type DecodedSession = SessionPayload & { exp: number | null };

async function decodeSessionToken(token: string): Promise<DecodedSession | null> {
  try {
    const { payload } = await jwtVerify(token, secretKey(), { algorithms: ["HS256"] });
    if (!payload.sub) return null;
    return {
      sub: payload.sub,
      sv: Number(payload.sv ?? 0),
      jti: String(payload.jti ?? ""),
      exp: typeof payload.exp === "number" ? payload.exp : null,
    };
  } catch {
    return null;
  }
}

export async function verifySession(token: string): Promise<SessionPayload | null> {
  const decoded = await decodeSessionToken(token);
  if (!decoded) return null;
  if (decoded.jti && (await isSessionJtiRevoked(decoded.jti))) return null;
  return { sub: decoded.sub, sv: decoded.sv, jti: decoded.jti };
}

export async function getSessionToken(): Promise<string | null> {
  const jar = await cookies();
  return jar.get(getSessionCookieName())?.value ?? null;
}

/** Revoga o JWT atual até seu `exp` (logout fail-closed em produção). */
export async function revokeSessionToken(token: string): Promise<boolean> {
  const decoded = await decodeSessionToken(token);
  if (!decoded || !decoded.jti) return true;
  return revokeSessionJti(decoded.jti, decoded.exp);
}

export async function setSessionCookie(token: string) {
  const jar = await cookies();
  const name = getSessionCookieName();
  jar.set(name, token, getSessionCookieOptions());
  // Em produção, remove eventual cookie legado para forçar a migração ao
  // cookie __Host- (com Path=/, sem Domain).
  if (isSecureCookieContext() && name !== LEGACY_SESSION_COOKIE) {
    jar.set(LEGACY_SESSION_COOKIE, "", { ...getSessionCookieOptions(), maxAge: 0 });
  }
}

export async function clearSessionCookie() {
  const jar = await cookies();
  for (const name of getSessionCookieClearNames()) {
    jar.set(name, "", { ...getSessionCookieOptions(), maxAge: 0 });
  }
}

export async function getSession(): Promise<SessionPayload | null> {
  const jar = await cookies();
  // Em produção (cookie __Host-), o cookie legado cf_session é ignorado.
  const token = jar.get(getSessionCookieName())?.value;
  if (!token) return null;
  return verifySession(token);
}

export type AuthStatus =
  | { status: "unauthenticated" }
  | { status: "password_expired"; user: UserRecord }
  | { status: "authenticated"; user: UserRecord };

export async function getAuthStatus(): Promise<AuthStatus> {
  const session = await getSession();
  if (!session) return { status: "unauthenticated" };

  const user = await findUserById(session.sub);
  if (!user) return { status: "unauthenticated" };
  if (user.sessionVersion !== session.sv) return { status: "unauthenticated" };
  if (passwordAgeDays(user.passwordUpdatedAt) >= 15) return { status: "password_expired", user };

  return { status: "authenticated", user };
}

export async function getAuthenticatedUser(): Promise<UserRecord | null> {
  const auth = await getAuthStatus();
  return auth.status === "authenticated" ? auth.user : null;
}
