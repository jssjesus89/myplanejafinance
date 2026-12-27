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
import { clearSessionCookie } from "@/lib/auth/session";
import {
  addAuditLog,
  deleteUserAccount,
  exportUserData,
  findUserById,
} from "@/lib/repository";
import { deleteAccountSchema, firstError } from "@/lib/validators";

export const dynamic = "force-dynamic";

/** Exportação completa dos dados do usuário (LGPD, art. 18). */
export async function GET(request: Request) {
  const auth = await requireApiUser();
  if (auth.response) return auth.response;

  try {
    const data = await exportUserData(auth.user.id);
    await addAuditLog({
      userId: auth.user.id,
      action: "privacy.account_exported",
      ipHash: clientIpHash(request),
      metadata: { formatVersion: 3, selfService: true },
    });
    const stamp = new Date().toISOString().slice(0, 10);
    return json(data, {
      headers: {
        "Content-Disposition": `attachment; filename="consultor-financeiro-dados-${stamp}.json"`,
      },
    });
  } catch (error) {
    console.error("[account.export]", error);
    return apiError("Não foi possível exportar os dados agora.", 500, "EXPORT_FAILED");
  }
}

/** Exclusão definitiva da conta, com confirmação por senha e palavra-chave. */
export async function DELETE(request: Request) {
  const guard = await guardRequest(request);
  if (guard) return guard;

  const auth = await requireApiUser();
  if (auth.response) return auth.response;

  const limit = await rateLimit(`account-delete:${auth.user.id}`, 5, 15 * 60 * 1000);
  if (!limit.success) {
    return rateLimitError(
      limit,
      `Muitas tentativas de exclusão de conta. Aguarde ${formatRetryAfterPtBr(limit.retryAfterSeconds)}.`,
      "RATE_LIMITED",
    );
  }

  const body = await readJson(request);
  if (!body) return apiError("Corpo da requisição inválido.", 400);

  const parsed = deleteAccountSchema.safeParse(body);
  if (!parsed.success) return apiError(firstError(parsed.error), 422, "VALIDATION_ERROR");

  const user = await findUserById(auth.user.id);
  if (!user) return apiError("Conta não encontrada.", 404);

  const passwordOk = await verifyPassword(parsed.data.password, user.passwordHash);
  if (!passwordOk) return apiError("Senha incorreta.", 401, "INVALID_PASSWORD");

  await addAuditLog({
    userId: user.id,
    action: "privacy.account_deleted",
    ipHash: clientIpHash(request),
    metadata: { requestedBy: "self" },
  });
  await deleteUserAccount(user.id);
  await clearSessionCookie();

  return json({
    ok: true,
    message: "Conta e dados vinculados foram excluídos definitivamente.",
    redirect: "/",
  });
}
