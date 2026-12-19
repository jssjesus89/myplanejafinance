"use client";

import * as React from "react";

/**
 * Registra o Service Worker somente em produção (ou com flag explícita
 * NEXT_PUBLIC_ENABLE_SW=true) para não interferir no hot reload do `next dev`.
 */
export function PwaRegister() {
  React.useEffect(() => {
    if (typeof window === "undefined" || !("serviceWorker" in navigator)) return;
    const enabled =
      process.env.NODE_ENV === "production" || process.env.NEXT_PUBLIC_ENABLE_SW === "true";
    if (!enabled) return;

    if (window.location.pathname === "/offline") return;

    let cancelled = false;
    let timer: ReturnType<typeof setTimeout> | null = null;
    let idleId: number | null = null;
    const register = () => {
      if (cancelled) return;
      navigator.serviceWorker
        .register("/sw.js", { scope: "/" })
        .catch((error) => {
          console.warn(
            "[pwa] Falha ao registrar Service Worker:",
            error instanceof Error ? error.message : "desconhecido",
          );
        });
    };

    // Adia o registro para depois da primeira pintura/hidratação: o SW não
    // compete com o carregamento inicial da página nem com interações rápidas.
    const schedule = () => {
      if (cancelled) return;
      if (typeof window.requestIdleCallback === "function") {
        idleId = window.requestIdleCallback(() => register(), { timeout: 2500 });
      } else {
        timer = setTimeout(register, 1200);
      }
    };

    if (document.readyState === "complete") {
      schedule();
    } else {
      window.addEventListener("load", schedule, { once: true });
    }
    return () => {
      cancelled = true;
      window.removeEventListener("load", schedule);
      if (timer) clearTimeout(timer);
      if (idleId !== null && typeof window.cancelIdleCallback === "function") {
        window.cancelIdleCallback(idleId);
      }
    };
  }, []);

  return null;
}
