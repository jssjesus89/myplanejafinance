/**
 * Service Worker mínimo do Consultor Financeiro (PWA instalável).
 *
 * Política LGPD — ZERO cache de dados financeiros:
 * - Nunca intercepta/cacheia requisições não-GET, de outra origem, `/api/*`,
 *   payloads RSC (`?_rsc=`), cabeçalho `Authorization`, páginas autenticadas ou
 *   respostas com `Set-Cookie`/`Cache-Control: private`/`no-store`.
 * - Navegação é sempre network-only; apenas em falha de rede devolve `/offline`
 *   (que é pré-cacheada sem nenhum dado do usuário).
 * - Cache Storage contém somente `/offline` e ícones estáticos.
 */

const CACHE_NAME = "cf-static-v1";
const OFFLINE_URL = "/offline";
const PRECACHE_URLS = [
  OFFLINE_URL,
  "/icons/icon-192.png",
  "/icons/icon-512.png",
  "/icons/icon-192-maskable.png",
  "/icons/icon-512-maskable.png",
];

function isBypassedRequest(request, url) {
  if (request.method !== "GET") return true;
  if (url.origin !== self.location.origin) return true;
  if (url.pathname.startsWith("/api/")) return true;
  if (url.searchParams.has("_rsc")) return true;
  if (request.headers.has("authorization")) return true;
  return false;
}

function isStaticIconPath(pathname) {
  return (
    pathname.startsWith("/icons/") ||
    pathname.startsWith("/apple-icon") ||
    pathname === "/favicon.ico"
  );
}

function isCacheableStaticResponse(response) {
  if (!response || !response.ok || response.type !== "basic") return false;
  if (response.headers.has("set-cookie")) return false;
  const cacheControl = (response.headers.get("cache-control") || "").toLowerCase();
  if (cacheControl.includes("private") || cacheControl.includes("no-store")) {
    return false;
  }
  return true;
}

self.addEventListener("install", (event) => {
  event.waitUntil(
    caches
      .open(CACHE_NAME)
      .then((cache) => cache.addAll(PRECACHE_URLS))
      .then(() => self.skipWaiting()),
  );
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) =>
        Promise.all(keys.filter((key) => key !== CACHE_NAME).map((key) => caches.delete(key))),
      )
      .then(() => self.clients.claim()),
  );
});

self.addEventListener("fetch", (event) => {
  const { request } = event;
  const url = new URL(request.url);

  // Bypass total: deixa o navegador ir direto à rede (nunca entra no Cache Storage).
  if (isBypassedRequest(request, url)) return;

  // Navegação: network-only; fallback para /offline somente quando a rede falha.
  if (request.mode === "navigate") {
    event.respondWith(
      fetch(request).catch(async () => {
        const offline = await caches.match(OFFLINE_URL);
        if (offline) return offline;
        return new Response(
          "<!doctype html><html lang=\"pt-BR\"><meta charset=\"utf-8\"><title>Offline</title><body><h1>Sem conexão</h1><p>Verifique sua internet e tente novamente.</p></body></html>",
          {
            status: 503,
            headers: { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "no-store" },
          },
        );
      }),
    );
    return;
  }

  // Ícones estáticos: cache-first (com validação de resposta cacheável).
  if (isStaticIconPath(url.pathname)) {
    event.respondWith(
      caches.match(request).then(async (cached) => {
        if (cached) return cached;
        try {
          const response = await fetch(request);
          if (isCacheableStaticResponse(response)) {
            const cache = await caches.open(CACHE_NAME);
            await cache.put(request, response.clone());
          }
          return response;
        } catch {
          return new Response("", { status: 504, statusText: "Gateway Timeout" });
        }
      }),
    );
    return;
  }

  // Qualquer outro recurso dinâmico (páginas, RSC, chunks): direto na rede.
});

self.addEventListener("message", (event) => {
  const data = event.data;
  if (!data || data.type !== "CLEAR_ALL_CACHES") return;
  if (event.origin !== self.location.origin) return;
  event.waitUntil(
    caches.keys().then((keys) => Promise.all(keys.map((key) => caches.delete(key)))),
  );
});
