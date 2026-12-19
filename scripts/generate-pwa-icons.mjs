/**
 * Gera localmente os ícones PWA (Android + iOS) a partir de SVG inline,
 * usando Playwright (Chrome local com fallback para Chromium).
 *
 * - Fundo 100% opaco (#0b836b = --primary light de src/app/globals.css)
 * - Sem cantos pré-arredondados (o sistema aplica a própria máscara)
 * - Variantes maskable mantêm o símbolo centralizado dentro da zona segura
 *   circular de 80% de diâmetro (40% de raio) — k=0.82 deixa margem extra.
 *
 * Uso: npm run pwa:icons
 */
import { mkdir, readFile } from "node:fs/promises";
import path from "node:path";
import { chromium } from "@playwright/test";

const root = process.cwd();
const BRAND = "#0b836b";

function iconSvg({ size, variant }) {
  // Símbolo desenhado em coordenadas locais 0..360 com centro em (180,180).
  // any: k=1.08 (margem ~11%); maskable: k=0.82 (círculo de raio ~30%, bem
  // dentro do limite de 40% de raio exigido pela spec).
  const k = variant === "maskable" ? 0.82 : 1.08;
  const scale = (size / 512) * k;
  const translate = size / 2;
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}" viewBox="0 0 ${size} ${size}" role="img" aria-label="Consultor Financeiro">
  <rect width="${size}" height="${size}" fill="${BRAND}"/>
  <circle cx="${translate}" cy="${translate}" r="${size * 0.46}" fill="#0a7762" opacity="0.55"/>
  <g transform="translate(${translate} ${translate}) scale(${scale}) translate(-180 -180)">
    <rect x="52" y="228" width="52" height="84" rx="14" fill="#ffffff" fill-opacity="0.62"/>
    <rect x="128" y="176" width="52" height="136" rx="14" fill="#ffffff" fill-opacity="0.82"/>
    <rect x="204" y="112" width="52" height="200" rx="14" fill="#ffffff"/>
    <path d="M70 166 L150 114 L206 132 L294 58" fill="none" stroke="#ffffff" stroke-width="20" stroke-linecap="round" stroke-linejoin="round"/>
    <path d="M254 58 L294 58 L294 98" fill="none" stroke="#ffffff" stroke-width="20" stroke-linecap="round" stroke-linejoin="round"/>
  </g>
</svg>`;
}

function pngDimensions(buffer) {
  const signature = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
  if (!buffer.subarray(0, 8).equals(signature)) {
    throw new Error("Arquivo gerado não é um PNG válido.");
  }
  return {
    width: buffer.readUInt32BE(16),
    height: buffer.readUInt32BE(20),
  };
}

const ICONS = [
  { out: "public/icons/icon-192.png", size: 192, variant: "any" },
  { out: "public/icons/icon-512.png", size: 512, variant: "any" },
  { out: "public/icons/icon-192-maskable.png", size: 192, variant: "maskable" },
  { out: "public/icons/icon-512-maskable.png", size: 512, variant: "maskable" },
  { out: "src/app/apple-icon.png", size: 180, variant: "any" },
];

async function launchBrowser() {
  try {
    return await chromium.launch({ channel: "chrome" });
  } catch {
    return await chromium.launch();
  }
}

async function main() {
  await mkdir(path.join(root, "public", "icons"), { recursive: true });
  await mkdir(path.join(root, "src", "app"), { recursive: true });
  const browser = await launchBrowser();
  try {
    for (const icon of ICONS) {
      const context = await browser.newContext({
        viewport: { width: icon.size, height: icon.size },
        deviceScaleFactor: 1,
      });
      const page = await context.newPage();
      const html = `<!doctype html>
<html><head><meta charset="utf-8" />
<style>
  html, body { margin: 0; padding: 0; width: ${icon.size}px; height: ${icon.size}px; background: ${BRAND}; overflow: hidden; }
  svg { display: block; width: ${icon.size}px; height: ${icon.size}px; }
</style></head>
<body>${iconSvg(icon)}</body></html>`;
      await page.setContent(html, { waitUntil: "load" });
      const target = path.join(root, icon.out);
      await page.screenshot({
        path: target,
        type: "png",
        clip: { x: 0, y: 0, width: icon.size, height: icon.size },
      });
      await context.close();

      const buffer = await readFile(target);
      const dims = pngDimensions(buffer);
      if (dims.width !== icon.size || dims.height !== icon.size) {
        throw new Error(
          `${icon.out}: dimensões ${dims.width}x${dims.height} != ${icon.size}x${icon.size}`,
        );
      }
      console.log(`[pwa] ${icon.out} (${dims.width}x${dims.height}, ${buffer.length} bytes)`);
    }
  } finally {
    await browser.close();
  }
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : error);
  process.exit(1);
});
