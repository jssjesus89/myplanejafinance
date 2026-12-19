import type { MetadataRoute } from "next";

/**
 * Cores extraídas da paleta real em `src/app/globals.css`:
 * - `--background` (tema claro): hsl(210 40% 98%) = #f8fafc
 * - `--primary` (tema claro): hsl(168 84% 28%) = #0b836b
 */
export const PWA_BACKGROUND_COLOR = "#f8fafc";
export const PWA_THEME_COLOR = "#0b836b";

export default function manifest(): MetadataRoute.Manifest {
  return {
    name: "Consultor Financeiro",
    short_name: "Finanças",
    description:
      "Controle financeiro pessoal com privacidade por design (LGPD), câmbio, investimentos e laboratório visual.",
    lang: "pt-BR",
    dir: "ltr",
    start_url: "/dashboard",
    scope: "/",
    display: "standalone",
    orientation: "portrait-primary",
    background_color: PWA_BACKGROUND_COLOR,
    theme_color: PWA_THEME_COLOR,
    categories: ["finance", "productivity"],
    icons: [
      {
        src: "/icons/icon-192.png",
        sizes: "192x192",
        type: "image/png",
        purpose: "any",
      },
      {
        src: "/icons/icon-512.png",
        sizes: "512x512",
        type: "image/png",
        purpose: "any",
      },
      {
        src: "/icons/icon-192-maskable.png",
        sizes: "192x192",
        type: "image/png",
        purpose: "maskable",
      },
      {
        src: "/icons/icon-512-maskable.png",
        sizes: "512x512",
        type: "image/png",
        purpose: "maskable",
      },
    ],
  };
}
