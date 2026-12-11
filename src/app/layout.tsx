import type { Metadata, Viewport } from "next";
import { headers } from "next/headers";
import "./globals.css";
import { ThemeProvider } from "@/components/theme";

export const metadata: Metadata = {
  title: {
    default: "Consultor Financeiro — Controle, câmbio e patrimônio",
    template: "%s · Consultor Financeiro",
  },
  description:
    "Aplicação de controle financeiro pessoal, câmbio em tempo real e gestão de patrimônio com privacidade por design (LGPD).",
  applicationName: "Consultor Financeiro",
  keywords: ["finanças pessoais", "investimentos", "câmbio", "LGPD", "patrimônio"],
  robots: { index: false, follow: false },
  icons: {
    icon: [{ url: "/favicon.svg", type: "image/svg+xml" }],
  },
};

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  themeColor: [
    { media: "(prefers-color-scheme: light)", color: "#f8fafc" },
    { media: "(prefers-color-scheme: dark)", color: "#0b1220" },
  ],
};

export default async function RootLayout({ children }: { children: React.ReactNode }) {
  const nonce = (await headers()).get("x-nonce") ?? undefined;

  return (
    <html lang="pt-BR" suppressHydrationWarning>
      <body>
        <ThemeProvider nonce={nonce}>{children}</ThemeProvider>
      </body>
    </html>
  );
}
