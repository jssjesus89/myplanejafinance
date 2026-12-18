import type { Metadata, Viewport } from "next";
import { headers } from "next/headers";
import "./globals.css";
import { ThemeProvider } from "@/components/theme";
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
    icons: {
      icon: [{ url: "/favicon.svg", type: "image/svg+xml" }],
    },
  };
}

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
  const locale = await getServerLocale();
  const messages = getMessages(locale);

  return (
    <html lang={localeToHtmlLang(locale)} suppressHydrationWarning>
      <body>
        <LocaleProvider locale={locale} messages={messages}>
          <ThemeProvider nonce={nonce}>{children}</ThemeProvider>
        </LocaleProvider>
      </body>
    </html>
  );
}
