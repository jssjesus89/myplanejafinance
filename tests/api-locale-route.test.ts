import { beforeEach, describe, expect, it, vi } from "vitest";

const hoisted = vi.hoisted(() => ({
  jar: new Map<string, string>(),
}));

vi.mock("next/headers", () => ({
  cookies: async () => ({
    get: (name: string) => {
      const value = hoisted.jar.get(name);
      return value === undefined ? undefined : { name, value };
    },
    set: (name: string, value: string) => {
      hoisted.jar.set(name, value);
    },
  }),
  headers: async () => new Headers(),
}));

import { PATCH } from "@/app/api/account/locale/route";
import { signSession, SESSION_COOKIE } from "@/lib/auth/session";
import { getDemoState } from "@/lib/demo-store";
import { findUserById, updateUserLocale } from "@/lib/repository";

const ORIGIN = "http://localhost:3000";

function patchRequest(body: unknown, origin: string | null = ORIGIN) {
  const headers: Record<string, string> = { "Content-Type": "application/json" };
  if (origin) headers.Origin = origin;
  return new Request(`${ORIGIN}/api/account/locale`, {
    method: "PATCH",
    headers,
    body: JSON.stringify(body),
  });
}

describe("PATCH /api/account/locale", () => {
  beforeEach(() => {
    hoisted.jar.clear();
  });

  it("exige Origin válido (guardRequest / CSRF)", async () => {
    const response = await PATCH(patchRequest({ locale: "en-US" }, null));
    expect(response.status).toBe(403);
    const payload = (await response.json()) as { ok: boolean; code?: string };
    expect(payload.ok).toBe(false);
    expect(payload.code).toBe("CSRF_BLOCKED");

    const wrongOrigin = await PATCH(patchRequest({ locale: "en-US" }, "https://evil.example"));
    expect(wrongOrigin.status).toBe(403);
  });

  it("exige usuário autenticado (requireApiUser)", async () => {
    const response = await PATCH(patchRequest({ locale: "en-US" }));
    expect(response.status).toBe(401);
    const payload = (await response.json()) as { code?: string };
    expect(payload.code).toBe("UNAUTHENTICATED");
  });

  it("valida body com Zod.strict e rejeita locale não suportado ou campo extra", async () => {
    const state = await getDemoState();
    const user = state.users[0]!;
    hoisted.jar.set(SESSION_COOKIE, await signSession(user));

    const invalidLocale = await PATCH(patchRequest({ locale: "es-ES" }));
    expect(invalidLocale.status).toBe(422);
    expect(((await invalidLocale.json()) as { code?: string }).code).toBe("VALIDATION_ERROR");

    const extraField = await PATCH(patchRequest({ locale: "en-US", extra: 1 }));
    expect(extraField.status).toBe(422);

    const missing = await PATCH(patchRequest({}));
    expect(missing.status).toBe(422);

    const malformedBody = new Request(`${ORIGIN}/api/account/locale`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json", Origin: ORIGIN },
      body: "{not-json",
    });
    const malformed = await PATCH(malformedBody);
    expect(malformed.status).toBe(400);
  });

  it("persiste o idioma do usuário, registra auditoria e define cookie cf_locale", async () => {
    const state = await getDemoState();
    const user = state.users[0]!;
    hoisted.jar.set(SESSION_COOKIE, await signSession(user));

    try {
      const response = await PATCH(patchRequest({ locale: "en-US" }));
      expect(response.status).toBe(200);
      const payload = (await response.json()) as { ok: boolean; locale: string };
      expect(payload.ok).toBe(true);
      expect(payload.locale).toBe("en-US");

      const updated = await findUserById(user.id);
      expect(updated?.locale).toBe("en-US");
      expect(state.auditLogs.some((log) => log.action === "account.locale_update")).toBe(true);

      const setCookie = response.headers.get("set-cookie") ?? "";
      expect(setCookie).toContain("cf_locale=en-US");
      expect(setCookie.toLowerCase()).toContain("samesite=strict");
      expect(setCookie).toContain("Path=/");
      expect(setCookie.toLowerCase()).not.toContain("httponly");

      const backToPt = await PATCH(patchRequest({ locale: "pt-BR" }));
      expect(backToPt.status).toBe(200);
      expect((await findUserById(user.id))?.locale).toBe("pt-BR");
    } finally {
      await updateUserLocale(user.id, "pt-BR");
    }
  });
});
