"use client";

/**
 * Limpa todos os caches do Cache Storage e notifica o Service Worker ativo
 * (`CLEAR_ALL_CACHES`). Deve ser chamado em logout, logout-all e exclusão de
 * conta para não deixar resíduos no dispositivo compartilhado.
 */
export async function clearPwaCaches(): Promise<void> {
  if (typeof window === "undefined") return;
  try {
    if ("serviceWorker" in navigator) {
      const registrations = await navigator.serviceWorker.getRegistrations();
      await Promise.all(
        registrations.map(async (registration) => {
          for (const worker of [registration.active, registration.waiting, registration.installing]) {
            try {
              worker?.postMessage({ type: "CLEAR_ALL_CACHES" });
            } catch {
              /* worker indisponível */
            }
          }
        }),
      );
    }
  } catch {
    /* service worker indisponível */
  }
  try {
    if ("caches" in window) {
      const keys = await caches.keys();
      await Promise.all(keys.map((key) => caches.delete(key)));
    }
  } catch {
    /* Cache Storage indisponível */
  }
}
