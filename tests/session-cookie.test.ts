import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

type CookieRecord = { value: string; options?: Record<string, unknown> };

const h = vi.hoisted(() => ({
  jar: new Map<string, CookieRecord>(),
}));

vi.mock("next/headers", () => ({
  cookies: async () => ({
    get: (name: string) => {
      const item = h.jar.get(name);
      return item === undefined ? undefined : { name, value: item.value };
    },
    set: (name: string, value: string, options?: Record<string, unknown>) => {
      h.jar.set(name, { value, options });
    },
    delete: (name: string) => {
      h.jar.delete(name);
    },
  }),
  headers: async () => new Headers(),
}));

import {
  HOST_SESSION_COOKIE,
  LEGACY_SESSION_COOKIE,
  SESSION_COOKIE,
  clearSessionCookie,
  getSession,
  setSessionCookie,
  signSession,
} from "@/lib/auth/session";
import { POST as logoutRoute } from "@/app/api/auth/logout/route";
import { getDemoState, resetDemoState } from "@/lib/demo-store";

const ENV_KEYS = [
  "NODE_ENV",
  "VERCEL_ENV",
  "ALLOW_LOCAL_DEMO_MODE",
  "AUTH_SECRET",
  "APP_URL",
  "NEXT_PUBLIC_APP_URL",
  "DEMO_MODE",
  "DATABASE_URL",
] as const;

const saved: Record<string, string | undefined> = {};

function saveEnv() {
  for (const key of ENV_KEYS) saved[key] = process.env[key];
}

function restoreEnv() {
  for (const key of ENV_KEYS) {
    if (saved[key] === undefined) delete process.env[key];
    else (process.env as Record<string, string | undefined>)[key] = saved[key];
  }
}

describe("cookie de sessão __Host-cf_session e fallback local", () => {
  beforeEach(() => {
    saveEnv();
    resetDemoState();
    h.jar.clear();
    process.env.AUTH_SECRET = "test-secret-with-at-least-32-bytes-length!!";
    process.env.APP_URL = "https://myplanejafinance.vercel.app";
    process.env.NEXT_PUBLIC_APP_URL = "https://myplanejafinance.vercel.app";
    delete process.env.ALLOW_LOCAL_DEMO_MODE;
    delete process.env.VERCEL_ENV;
    delete process.env.DEMO_MODE;
    delete process.env.DATABASE_URL;
  });

  afterEach(() => {
    restoreEnv();
  });

  it("em produção grava __Host-cf_session sem Domain e rejeita cookie legado cf_session", async () => {
    (process.env as Record<string, string | undefined>).NODE_ENV = "production";
    process.env.VERCEL_ENV = "production";
    const state = await getDemoState();
    const user = state.users[0]!;
    const token = await signSession(user);

    await setSessionCookie(token);
    const host = h.jar.get(HOST_SESSION_COOKIE);
    expect(host?.value).toBe(token);
    expect(host?.options).toMatchObject({
      httpOnly: true,
      secure: true,
      sameSite: "strict",
      path: "/",
      maxAge: 15 * 24 * 60 * 60,
    });
    expect("domain" in (host?.options ?? {})).toBe(false);
    // Cookie legado é limpo para forçar migração.
    expect(h.jar.get(LEGACY_SESSION_COOKIE)?.options?.maxAge).toBe(0);

    // Sessão válida pelo cookie __Host-.
    h.jar.clear();
    h.jar.set(HOST_SESSION_COOKIE, { value: token });
    const session = await getSession();
    expect(session?.sub).toBe(user.id);

    // Cookie legado NÃO é aceito como credencial em produção.
    h.jar.clear();
    h.jar.set(LEGACY_SESSION_COOKIE, { value: token });
    expect(await getSession()).toBeNull();

    // clearSessionCookie limpa ambos os nomes em produção.
    await clearSessionCookie();
    for (const name of [HOST_SESSION_COOKIE, LEGACY_SESSION_COOKIE]) {
      const cleared = h.jar.get(name);
      expect(cleared?.value).toBe("");
      expect(cleared?.options?.maxAge).toBe(0);
      expect(cleared?.options?.secure).toBe(true);
      expect(cleared?.options?.path).toBe("/");
      expect(cleared?.options?.httpOnly).toBe(true);
      expect(cleared?.options?.sameSite).toBe("strict");
      expect("domain" in (cleared?.options ?? {})).toBe(false);
    }
  });

  it("em dev/E2E local HTTP mantém cf_session sem Secure e aceita o cookie", async () => {
    (process.env as Record<string, string | undefined>).NODE_ENV = "production";
    process.env.ALLOW_LOCAL_DEMO_MODE = "true";
    process.env.NEXT_PUBLIC_APP_URL = "http://localhost:3100";
    process.env.APP_URL = "http://localhost:3100";
    const state = await getDemoState();
    const user = state.users[0]!;
    const token = await signSession(user);

    await setSessionCookie(token);
    const legacy = h.jar.get(LEGACY_SESSION_COOKIE);
    expect(legacy?.value).toBe(token);
    expect(legacy?.options).toMatchObject({
      httpOnly: true,
      secure: false,
      sameSite: "strict",
      path: "/",
      maxAge: 15 * 24 * 60 * 60,
    });
    expect(h.jar.get(HOST_SESSION_COOKIE)).toBeUndefined();
    expect(await getSession()).not.toBeNull();
    expect(SESSION_COOKIE).toBe("cf_session");
  });

  it("logout em produção limpa __Host-cf_session e cf_session", async () => {
    (process.env as Record<string, string | undefined>).NODE_ENV = "production";
    process.env.VERCEL_ENV = "production";
    delete (process.env as Record<string, string | undefined>).ALLOW_LOCAL_DEMO_MODE;
    h.jar.set(HOST_SESSION_COOKIE, { value: "token-a" });
    h.jar.set(LEGACY_SESSION_COOKIE, { value: "token-b" });
    const response = await logoutRoute(
      new Request("https://myplanejafinance.vercel.app/api/auth/logout", {
        method: "POST",
        headers: { origin: "https://myplanejafinance.vercel.app" },
      }),
    );
    expect(response.status).toBe(200);
    expect(h.jar.get(HOST_SESSION_COOKIE)?.options?.maxAge).toBe(0);
    expect(h.jar.get(LEGACY_SESSION_COOKIE)?.options?.maxAge).toBe(0);
    expect(h.jar.get(HOST_SESSION_COOKIE)?.value).toBe("");
    expect(h.jar.get(LEGACY_SESSION_COOKIE)?.value).toBe("");
  });
});
