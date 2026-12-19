import { NextResponse, type NextRequest } from "next/server";
import { getSessionCookieName } from "@/lib/auth/cookies";
import { getTurnstileSiteKey } from "@/lib/env";

const PROTECTED_PREFIXES = [
  "/dashboard",
  "/transacoes",
  "/importar",
  "/cambio",
  "/investimentos",
  "/simulador",
  "/reembolsos",
  "/configuracoes",
  "/manual",
];

const AUTH_PAGES = ["/login", "/cadastro", "/recuperar-senha", "/redefinir-senha"];

export function buildCsp(nonce: string) {
  const isDev = process.env.NODE_ENV !== "production";
  const turnstileEnabled = Boolean(getTurnstileSiteKey());
  const turnstileOrigins = turnstileEnabled
    ? " https://challenges.cloudflare.com"
    : "";
  return [
    "default-src 'self'",
    // `'wasm-unsafe-eval'` é necessário para compilar o núcleo WASM do OCR
    // self-hosted (tesseract.js) sem habilitar `eval` de JavaScript.
    `script-src 'self' 'nonce-${nonce}' 'strict-dynamic' 'wasm-unsafe-eval'${turnstileOrigins}${
      isDev ? " 'unsafe-eval'" : ""
    }`,
    "style-src 'self' 'unsafe-inline'",
    "img-src 'self' data: blob:",
    "manifest-src 'self'",
    "font-src 'self' data:",
    `connect-src 'self'${turnstileOrigins}${isDev ? " ws: wss:" : ""}`,
    "worker-src 'self' blob:",
    `frame-src 'self'${turnstileOrigins}`,
    "frame-ancestors 'none'",
    "base-uri 'self'",
    "form-action 'self'",
    "object-src 'none'",
  ].join("; ");
}

export function middleware(request: NextRequest) {
  const { pathname, search } = request.nextUrl;
  // Em produção HTTPS o cookie é __Host-cf_session; o legado cf_session é
  // ignorado. Em dev/E2E local (HTTP) mantém o fallback cf_session.
  const hasSession = Boolean(request.cookies.get(getSessionCookieName())?.value);

  const isProtected = PROTECTED_PREFIXES.some(
    (prefix) => pathname === prefix || pathname.startsWith(`${prefix}/`),
  );

  if (isProtected && !hasSession) {
    const url = request.nextUrl.clone();
    url.pathname = "/login";
    url.search = `?next=${encodeURIComponent(pathname + search)}`;
    return NextResponse.redirect(url);
  }

  if (hasSession && AUTH_PAGES.includes(pathname)) {
    const url = request.nextUrl.clone();
    url.pathname = "/dashboard";
    url.search = "";
    return NextResponse.redirect(url);
  }

  // CSP com nonce por requisição: o Next injeta o nonce nos scripts inline.
  const nonce = btoa(crypto.randomUUID());
  const csp = buildCsp(nonce);
  const requestHeaders = new Headers(request.headers);
  requestHeaders.set("x-nonce", nonce);
  requestHeaders.set("Content-Security-Policy", csp);

  const response = NextResponse.next({ request: { headers: requestHeaders } });
  response.headers.set("Content-Security-Policy", csp);
  response.headers.set("X-Request-Id", crypto.randomUUID());
  response.headers.set("X-Frame-Options", "DENY");
  response.headers.set("X-Content-Type-Options", "nosniff");
  response.headers.set("Referrer-Policy", "strict-origin-when-cross-origin");
  response.headers.set("Cross-Origin-Opener-Policy", "same-origin");
  response.headers.set("Cross-Origin-Resource-Policy", "same-origin");
  response.headers.set("X-Permitted-Cross-Domain-Policies", "none");
  return response;
}

export const config = {
  // Ativos públicos do PWA e a página offline ficam fora do middleware (sem
  // redirecionamento de sessão/CSP dinâmico): manifest, SW, ícones e /offline.
  matcher: [
    "/((?!api|_next/static|_next/image|favicon.ico|manifest\\.webmanifest|sw\\.js|icons/|apple-icon(?:/.*)?$|offline(?:/.*)?$|.*\\.(?:svg|png|jpg|jpeg|gif|webp)$).*)",
  ],
};
