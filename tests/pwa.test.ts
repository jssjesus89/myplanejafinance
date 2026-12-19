import * as React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import manifest, {
  PWA_BACKGROUND_COLOR,
  PWA_THEME_COLOR,
} from "@/app/manifest";
import { buildCsp } from "@/middleware";
import { MESSAGES } from "@/lib/i18n/messages";
import { OfflineContent } from "@/app/offline/offline-content";

const root = process.cwd();

function readPngInfo(relativePath: string) {
  const full = path.join(root, relativePath);
  expect(fs.existsSync(full), `${relativePath} deve existir`).toBe(true);
  const buffer = fs.readFileSync(full);
  expect(buffer.length, `${relativePath} não pode estar vazio`).toBeGreaterThan(1000);
  const signature = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
  expect(buffer.subarray(0, 8).equals(signature), `${relativePath} deve ser PNG`).toBe(true);
  const width = buffer.readUInt32BE(16);
  const height = buffer.readUInt32BE(20);
  const colorType = buffer[25];
  return { width, height, colorType, size: buffer.length };
}

describe("PWA — manifest nativo", () => {
  it("exporta manifest standalone com nome, cores e ícones any/maskable separados", () => {
    const result = manifest();
    expect(result.name).toBe("Consultor Financeiro");
    expect(result.short_name).toBe("Finanças");
    expect(result.start_url).toBe("/dashboard");
    expect(result.scope).toBe("/");
    expect(result.display).toBe("standalone");
    expect(result.orientation).toBe("portrait-primary");
    expect(result.description).toBeTruthy();
    expect(JSON.stringify(result)).not.toMatch(/@|\d{3}\.\d{3}\.\d{3}-\d{2}/);
    expect(result.background_color).toBe(PWA_BACKGROUND_COLOR);
    expect(result.theme_color).toBe(PWA_THEME_COLOR);
    expect(result.background_color).toBe("#f8fafc");
    expect(result.theme_color).toBe("#0b836b");

    const icons = result.icons ?? [];
    expect(icons).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          src: "/icons/icon-192.png",
          sizes: "192x192",
          type: "image/png",
          purpose: "any",
        }),
        expect.objectContaining({
          src: "/icons/icon-512.png",
          sizes: "512x512",
          type: "image/png",
          purpose: "any",
        }),
        expect.objectContaining({
          src: "/icons/icon-192-maskable.png",
          sizes: "192x192",
          type: "image/png",
          purpose: "maskable",
        }),
        expect.objectContaining({
          src: "/icons/icon-512-maskable.png",
          sizes: "512x512",
          type: "image/png",
          purpose: "maskable",
        }),
      ]),
    );
    // Nunca combinar "any maskable" no mesmo arquivo.
    for (const icon of icons) {
      expect(String(icon.purpose)).not.toMatch(/any\s+maskable|maskable\s+any/);
    }
  });
});

describe("PWA — ícones físicos (Android + iOS)", () => {
  it("gera PNGs opacos com dimensões exatas", () => {
    const expected: Array<[string, number]> = [
      ["public/icons/icon-192.png", 192],
      ["public/icons/icon-512.png", 512],
      ["public/icons/icon-192-maskable.png", 192],
      ["public/icons/icon-512-maskable.png", 512],
      ["src/app/apple-icon.png", 180],
    ];
    for (const [file, size] of expected) {
      const info = readPngInfo(file);
      expect(info.width, file).toBe(size);
      expect(info.height, file).toBe(size);
      // PNG color type 2 = RGB sem canal alfa → fundo opaco garantido.
      expect(info.colorType, `${file} deve ser opaco (RGB sem alfa)`).toBe(2);
    }
    // Variantes maskable têm desenho/renderização distintos dos ícones "any".
    const anySize = fs.statSync(path.join(root, "public/icons/icon-512.png")).size;
    const maskableSize = fs.statSync(path.join(root, "public/icons/icon-512-maskable.png")).size;
    expect(anySize).not.toBe(maskableSize);
  });

  it("script de geração local é reprodutível e não depende de serviço externo", () => {
    const script = fs.readFileSync(path.join(root, "scripts/generate-pwa-icons.mjs"), "utf8");
    expect(script).toContain("node:fs/promises");
    expect(script).toContain("playwright");
    // O único URL aceito é o namespace XML do SVG (não é chamada de rede).
    expect(script.replace(/http:\/\/www\.w3\.org\/2000\/svg/g, "")).not.toMatch(/https?:\/\//i);
    const pkg = JSON.parse(fs.readFileSync(path.join(root, "package.json"), "utf8")) as {
      scripts: Record<string, string>;
    };
    expect(pkg.scripts["pwa:icons"]).toBe("node scripts/generate-pwa-icons.mjs");
  });
});

describe("PWA — Service Worker mínimo e zero cache financeiro", () => {
  const sw = fs.readFileSync(path.join(root, "public/sw.js"), "utf8");

  it("versiona cache, pré-cacheia apenas /offline + /icons/* e ativa skipWaiting/claim", () => {
    expect(sw).toContain('const CACHE_NAME = "cf-static-v1"');
    expect(sw).toContain('const OFFLINE_URL = "/offline"');
    for (const icon of [
      "/icons/icon-192.png",
      "/icons/icon-512.png",
      "/icons/icon-192-maskable.png",
      "/icons/icon-512-maskable.png",
    ]) {
      expect(sw).toContain(icon);
    }
    expect(sw).toContain("self.skipWaiting()");
    expect(sw).toContain("self.clients.claim()");
    expect(sw).toContain('keys.filter((key) => key !== CACHE_NAME)');
  });

  it("ignora não-GET, cross-origin, /api/*, ?_rsc=, Authorization e Set-Cookie/private/no-store", () => {
    expect(sw).toContain('request.method !== "GET"');
    expect(sw).toContain("url.origin !== self.location.origin");
    expect(sw).toContain('url.pathname.startsWith("/api/")');
    expect(sw).toContain('url.searchParams.has("_rsc")');
    expect(sw).toContain('request.headers.has("authorization")');
    expect(sw).toContain("set-cookie");
    expect(sw).toContain("no-store");
    expect(sw).toContain("private");
  });

  it("navegação é network-only com fallback /offline e nunca grava HTML dinâmico", () => {
    const navStart = sw.indexOf('request.mode === "navigate"');
    const iconStart = sw.indexOf("isStaticIconPath(url.pathname)");
    expect(navStart).toBeGreaterThan(-1);
    expect(iconStart).toBeGreaterThan(navStart);
    const navigationBlock = sw.slice(navStart, iconStart);
    expect(navigationBlock).toContain("fetch(request)");
    expect(navigationBlock).toContain("caches.match(OFFLINE_URL)");
    expect(navigationBlock).not.toContain("cache.put");
    expect(navigationBlock).not.toContain("cache.add");
  });

  it("não referencia rotas autenticadas e trata CLEAR_ALL_CACHES apenas da mesma origem", () => {
    for (const route of [
      "/dashboard",
      "/transacoes",
      "/cartao",
      "/reembolsos",
      "/evolucao",
      "/parecer",
      "/simulador",
      "/importar",
      "/configuracoes",
      "/manual",
    ]) {
      expect(sw, `SW não deve citar ${route}`).not.toContain(route);
    }
    expect(sw).toContain('data.type !== "CLEAR_ALL_CACHES"');
    expect(sw).toContain("event.origin !== self.location.origin");
    expect(sw).toContain("caches.keys()");
    expect(sw).not.toMatch(/\beval\s*\(/);
  });

  it("recebe headers críticos no next.config e mantém CSP com manifest-src/worker-src/img-src", () => {
    const config = fs.readFileSync(path.join(root, "next.config.mjs"), "utf8");
    expect(config).toContain('source: "/sw.js"');
    expect(config).toContain("application/javascript; charset=utf-8");
    expect(config).toContain("no-cache, no-store, must-revalidate");
    expect(config).toContain('"Service-Worker-Allowed", value: "/"');
    expect(config).toContain('"X-Content-Type-Options", value: "nosniff"');

    const middleware = fs.readFileSync(path.join(root, "src/middleware.ts"), "utf8");
    for (const exclusion of [
      "manifest\\\\.webmanifest",
      "sw\\\\.js",
      "icons/",
      "apple-icon",
      "offline",
    ]) {
      expect(middleware).toContain(exclusion);
    }
    const csp = buildCsp("nonce-teste");
    expect(csp).toContain("manifest-src 'self'");
    expect(csp).toContain("worker-src 'self' blob:");
    expect(csp).toContain("img-src 'self' data: blob:");
    expect(csp).toContain("'nonce-nonce-teste'");
    expect(csp).toContain("'strict-dynamic'");
  });
});

describe("PWA — i18n e página offline", () => {
  it("mantém paridade PT/EN nas novas chaves de instalação e offline", () => {
    const pt = MESSAGES["pt-BR"] as Record<string, string>;
    const en = MESSAGES["en-US"] as Record<string, string>;
    expect(Object.keys(pt).sort()).toEqual(Object.keys(en).sort());
    const keys = [
      "settings.pwa.title",
      "settings.pwa.description",
      "settings.pwa.installed",
      "settings.pwa.installedHint",
      "settings.pwa.installButton",
      "settings.pwa.androidHint",
      "settings.pwa.iosTitle",
      "settings.pwa.iosStep1",
      "settings.pwa.iosStep2",
      "settings.pwa.iosStep3",
      "settings.pwa.privacyNote",
      "offline.status",
      "offline.title",
      "offline.description",
      "offline.retry",
      "offline.privacy",
    ];
    for (const key of keys) {
      expect(pt[key], `pt-BR:${key}`).toBeTruthy();
      expect(en[key], `en-US:${key}`).toBeTruthy();
    }
    expect(pt["offline.retry"]).toBe("Tentar novamente");
    expect(en["offline.retry"]).toBe("Try again");
    expect(en["settings.pwa.installButton"]).toBe("Install app");
  });

  it("renderiza a página offline sem dados financeiros e com botão Tentar novamente", () => {
    const html = renderToStaticMarkup(React.createElement(OfflineContent));
    expect(html).toContain('data-testid="offline-page"');
    expect(html).toContain("Você está offline");
    expect(html).toContain("Tentar novamente");
    expect(html).toContain('data-testid="offline-retry"');
    expect(html).not.toMatch(/R\$\s*\d/);
    expect(html).not.toMatch(/\/dashboard|\/transacoes|saldo|extrato/i);
  });
});
