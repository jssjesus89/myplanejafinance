import { logFailure } from "@/lib/logger";
import { z } from "zod";
import { apiError, guardRequest, json, readJson, requireApiUser } from "@/lib/api";
import { AccountPepperUnavailableError } from "@/lib/accounts/privacy";
import { findAccountIdByMatchKey } from "@/lib/repository";
import { firstError } from "@/lib/validators";

export const dynamic = "force-dynamic";

const resolveAccountSchema = z
  .object({
    accountMatchKey: z
      .string()
      .trim()
      .min(4)
      .max(160)
      .regex(/^[a-z0-9:|._-]+$/i, "Token de correspondência inválido."),
  })
  .strict();

/**
 * Resolve o token efêmero (perfil + sufixo de 4 dígitos) para o id de uma
 * conta ativa do usuário, sem expor hash, banco, COMPE/ISPB ou perfil.
 * A resposta contém apenas `{ ok, accountId }` (ou null quando não há match).
 */
export async function POST(request: Request) {
  const guard = await guardRequest(request);
  if (guard) return guard;

  const auth = await requireApiUser();
  if (auth.response) return auth.response;

  const body = await readJson(request);
  if (!body) return apiError("Corpo da requisição inválido.", 400);

  const parsed = resolveAccountSchema.safeParse(body);
  if (!parsed.success) return apiError(firstError(parsed.error), 422, "VALIDATION_ERROR");

  try {
    const match = await findAccountIdByMatchKey(auth.user.id, parsed.data.accountMatchKey);
    return json({ ok: true, accountId: match?.accountId ?? null });
  } catch (error) {
    if (error instanceof AccountPepperUnavailableError) {
      logFailure("error", "accounts.resolve_pepper_unavailable", new Error("unavailable"));
      return apiError(
        "Serviço de importação temporariamente indisponível. Tente novamente em instantes.",
        503,
        "ACCOUNT_PEPPER_UNAVAILABLE",
      );
    }
    throw error;
  }
}
