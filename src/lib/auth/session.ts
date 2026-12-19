import { cookies } from "next/headers";
import { SignJWT, jwtVerify } from "jose";
import { SESSION_MAX_AGE_SECONDS } from "@/lib/constants";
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
    .setExpirationTime(`${SESSION_MAX_AGE_SECONDS}s`)
    .sign(secretKey());
}

export async function verifySession(token: string): Promise<SessionPayload | null> {
  try {
    const { payload } = await jwtVerify(token, secretKey(), { algorithms: ["HS256"] });
    if (!payload.sub) return null;
    return {
      sub: payload.sub,
      sv: Number(payload.sv ?? 0),
      jti: String(payload.jti ?? ""),
    };
  } catch {
    return null;
  }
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
