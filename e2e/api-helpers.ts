import { expect, type APIRequestContext } from "@playwright/test";

export type E2ELocale = "pt-BR" | "en-US";

const TRANSIENT_NETWORK_ERROR = /ECONNRESET|EPIPE|ETIMEDOUT|socket hang up|UND_ERR_SOCKET/i;

/**
 * Atualiza o idioma do usuário via API.
 *
 * O servidor Next.js em produção pode encerrar conexões keep-alive ociosas
 * entre requisições. Repetimos uma única vez apenas em falha transitória de
 * rede (ECONNRESET/EPIPE/ETIMEDOUT), sem mascarar respostas HTTP inválidas.
 */
export async function setLocale(
  api: APIRequestContext,
  origin: string,
  locale: E2ELocale,
): Promise<void> {
  let lastError: unknown;
  for (let attempt = 0; attempt < 2; attempt += 1) {
    try {
      const response = await api.patch("/api/account/locale", {
        headers: { Origin: origin },
        data: { locale },
      });
      expect(response.status()).toBe(200);
      return;
    } catch (error) {
      lastError = error;
      const message = error instanceof Error ? error.message : String(error);
      if (attempt === 1 || !TRANSIENT_NETWORK_ERROR.test(message)) throw error;
      await new Promise((resolve) => setTimeout(resolve, 250));
    }
  }
  throw lastError instanceof Error ? lastError : new Error(String(lastError));
}
