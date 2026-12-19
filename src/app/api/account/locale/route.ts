import { apiError, clientIpHash, guardRequest, json, readJson, requireApiUser } from "@/lib/api";
import { LOCALE_COOKIE_MAX_AGE, LOCALE_COOKIE_NAME } from "@/lib/i18n/config";
import { addAuditLog, updateUserLocale } from "@/lib/repository";
import { firstError, localeSchema } from "@/lib/validators";

export const dynamic = "force-dynamic";

/** Atualiza a preferência de idioma do usuário autenticado e renova o cookie cf_locale. */
export async function PATCH(request: Request) {
  const guard = await guardRequest(request);
  if (guard) return guard;

  const auth = await requireApiUser();
  if (auth.response) return auth.response;

  const body = await readJson(request);
  if (!body) return apiError("Corpo da requisição inválido.", 400);

  const parsed = localeSchema.safeParse(body);
  if (!parsed.success) return apiError(firstError(parsed.error), 422, "VALIDATION_ERROR");

  const locale = await updateUserLocale(auth.user.id, parsed.data.locale);
  if (!locale) return apiError("Conta não encontrada.", 404, "NOT_FOUND");

  await addAuditLog({
    userId: auth.user.id,
    action: "account.locale_update",
    ipHash: clientIpHash(request),
    metadata: { locale },
  });

  const response = json({ ok: true, locale });
  response.cookies.set(LOCALE_COOKIE_NAME, locale, {
    httpOnly: false,
    secure: process.env.NODE_ENV === "production",
    sameSite: "strict",
    path: "/",
    maxAge: LOCALE_COOKIE_MAX_AGE,
  });
  return response;
}
