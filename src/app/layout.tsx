import type { Metadata, Viewport } from "next";
import { headers } from "next/headers";
import "./globals.css";
import { ThemeProvider } from "@/components/theme";
import { PwaRegister } from "@/components/pwa/pwa-register";
import { LocaleProvider } from "@/lib/i18n/provider";
import { getServerLocale } from "@/lib/i18n/server";
import { localeToHtmlLang } from "@/lib/i18n/config";
import { getMessages } from "@/lib/i18n/messages";

export async function generateMetadata(): Promise<Metadata> {
  const locale = await getServerLocale();
  const messages = getMessages(locale);
  return {
    title: {
      default: messages["meta.title.default"],
      template: messages["meta.title.template"],
    },
    description: messages["meta.description"],
    applicationName: messages["common.appName"],
    keywords: messages["meta.keywords"].split(","),
    robots: { index: false, follow: false },
    appleWebApp: {
      capable: true,
      title: "Finanças",
      statusBarStyle: "default",
    },
    formatDetection: { telephone: false },
    other: {
      "apple-mobile-web-app-capable": "yes",
    },
    icons: {
      icon: [
        { url: "/favicon.svg", type: "image/svg+xml" },
        { url: "/icons/icon-192.png", sizes: "192x192", type: "image/png" },
        { url: "/icons/icon-512.png", sizes: "512x512", type: "image/png" },
      ],
      apple: [{ url: "/apple-icon.png", sizes: "180x180", type: "image/png" }],
    },
  };
}

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  viewportFit: "cover",
  themeColor: [
    { media: "(prefers-color-scheme: light)", color: "#f8fafc" },
    { media: "(prefers-color-scheme: dark)", color: "#090e1a" },
  ],
};

export default async function RootLayout({ children }: { children: React.ReactNode }) {
  const nonce = (await headers()).get("x-nonce") ?? undefined;
  const locale = await getServerLocale();
  const messages = getMessages(locale);

  return (
    <html lang={localeToHtmlLang(locale)} suppressHydrationWarning>
      <body>
        <PwaRegister />
        <LocaleProvider locale={locale} messages={messages}>
          <ThemeProvider nonce={nonce}>{children}</ThemeProvider>
        </LocaleProvider>
      </body>
    </html>
  );
}
