import { cookies } from "next/headers";
import { SignJWT, jwtVerify } from "jose";
import { SESSION_MAX_AGE_SECONDS } from "@/lib/constants";
import { env } from "@/lib/env";
import { passwordAgeDays } from "@/lib/finance";
import { findUserById, type UserRecord } from "@/lib/repository";

export const SESSION_COOKIE = "cf_session";

export type SessionPayload = {
  sub: string;
  sv: number;
  ev: boolean;
  jti: string;
};

function secretKey() {
  const secret = env.authSecret;
  if (!secret) throw new Error("AUTH_SECRET não configurado.");
  return new TextEncoder().encode(secret);
}

export async function signSession(user: { id: string; sessionVersion: number; emailVerified: string | null }) {
  return new SignJWT({ sv: user.sessionVersion, ev: Boolean(user.emailVerified), jti: crypto.randomUUID() })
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
      ev: Boolean(payload.ev),
      jti: String(payload.jti ?? ""),
    };
  } catch {
    return null;
  }
}

export async function setSessionCookie(token: string) {
  const jar = await cookies();
  jar.set(SESSION_COOKIE, token, {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "strict",
    path: "/",
    maxAge: SESSION_MAX_AGE_SECONDS,
  });
}

export async function clearSessionCookie() {
  const jar = await cookies();
  jar.set(SESSION_COOKIE, "", {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "strict",
    path: "/",
    maxAge: 0,
  });
}

export async function getSession(): Promise<SessionPayload | null> {
  const jar = await cookies();
  const token = jar.get(SESSION_COOKIE)?.value;
  if (!token) return null;
  return verifySession(token);
}

export type AuthStatus =
  | { status: "unauthenticated" }
  | { status: "unverified"; user: UserRecord }
  | { status: "password_expired"; user: UserRecord }
  | { status: "authenticated"; user: UserRecord };

export async function getAuthStatus(): Promise<AuthStatus> {
  const session = await getSession();
  if (!session) return { status: "unauthenticated" };

  const user = await findUserById(session.sub);
  if (!user) return { status: "unauthenticated" };
  if (user.sessionVersion !== session.sv) return { status: "unauthenticated" };
  if (!user.emailVerified) return { status: "unverified", user };
  if (passwordAgeDays(user.passwordUpdatedAt) >= 15) return { status: "password_expired", user };

  return { status: "authenticated", user };
}

export async function getAuthenticatedUser(): Promise<UserRecord | null> {
  const auth = await getAuthStatus();
  return auth.status === "authenticated" ? auth.user : null;
}
