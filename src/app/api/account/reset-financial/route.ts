import { logFailure } from "@/lib/logger";
import {
  apiError,
  clientIpHash,
  guardRequest,
  json,
  rateLimitError,
  readJson,
  requireApiUser,
} from "@/lib/api";
import { rateLimit } from "@/lib/auth/rate-limit";
import { formatRetryAfterPtBr } from "@/lib/retry-after";
import { verifyPassword } from "@/lib/auth/password";
import { syncCurrentSnapshot } from "@/lib/monthly-snapshots";
import { addAuditLog, findUserById, resetFinancialData } from "@/lib/repository";
import { revalidateFinancialPaths } from "@/lib/revalidate";
import { firstError, resetFinancialSchema } from "@/lib/validators";

export const dynamic = "force-dynamic";

/**
 * Zera somente os dados financeiros do usuário (lançamentos, dívidas, cofre,
 * recorrências, lotes, regras, investimentos e snapshots). Preserva conta,
 * segurança, categorias, sessões e auditoria.
 */
export async function POST(request: Request) {
  const guard = await guardRequest(request);
  if (guard) return guard;

  const auth = await requireApiUser();
  if (auth.response) return auth.response;

  const limit = await rateLimit(`reset-financial:${auth.user.id}`, 5, 60 * 60 * 1000);
  if (!limit.success) {
    return rateLimitError(
      limit,
      `Limite de resets atingido. Aguarde ${formatRetryAfterPtBr(limit.retryAfterSeconds)}.`,
      "RATE_LIMITED",
    );
  }

  const body = await readJson(request);
  if (!body) return apiError("Corpo da requisição inválido.", 400);

  const parsed = resetFinancialSchema.safeParse(body);
  if (!parsed.success) return apiError(firstError(parsed.error), 422, "VALIDATION_ERROR");

  const user = await findUserById(auth.user.id);
  if (!user) return apiError("Conta não encontrada.", 404);

  const passwordOk = await verifyPassword(parsed.data.password, user.passwordHash);
  if (!passwordOk) return apiError("Senha incorreta.", 401, "INVALID_PASSWORD");

  try {
    const counts = await resetFinancialData(user.id, {
      includeMerchantRules: parsed.data.includeMerchantRules ?? true,
    });

    await addAuditLog({
      userId: user.id,
      action: "privacy.financial_data_reset",
      ipHash: clientIpHash(request),
      metadata: counts,
    });

    // Cria o snapshot do mês corrente zerado para a evolução já refletir o reset.
    await syncCurrentSnapshot(user.id).catch((error) => {
      logFailure("warn", "account.reset_snapshot_failed", error);
    });
    revalidateFinancialPaths();

    return json({
      ok: true,
      counts,
      message:
        "Dados financeiros zerados. Sua conta, categorias e configurações de segurança foram preservadas.",
    });
  } catch (error) {
    logFailure("error", "account.reset_financial_failed", error);
    return apiError("Não foi possível zerar os dados financeiros agora.", 500, "INTERNAL_ERROR");
  }
}
