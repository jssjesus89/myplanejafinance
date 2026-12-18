import Link from "next/link";
import { ArrowLeft, LockKeyhole, ShieldCheck, Sparkles } from "lucide-react";
import { Logo } from "@/components/logo";
import { LanguageSwitcher } from "@/components/language-switcher";
import { ThemeToggle } from "@/components/theme";
import { getServerLocale } from "@/lib/i18n/server";
import { getMessages } from "@/lib/i18n/messages";
import { translate } from "@/lib/i18n";

export default async function AuthLayout({ children }: { children: React.ReactNode }) {
  const locale = await getServerLocale();
  const messages = getMessages(locale);
  const t = (key: keyof typeof messages, vars?: Record<string, string | number>) =>
    translate(messages, key, vars);
  const features = [
    { icon: LockKeyhole, title: t("auth.layout.feat1.title"), text: t("auth.layout.feat1.text") },
    { icon: Sparkles, title: t("auth.layout.feat2.title"), text: t("auth.layout.feat2.text") },
    { icon: ShieldCheck, title: t("auth.layout.feat3.title"), text: t("auth.layout.feat3.text") },
  ];

  return (
    <div className="grid min-h-screen lg:grid-cols-[1.05fr_1fr]">
      <aside className="relative hidden overflow-hidden bg-slate-950 p-10 text-white lg:flex lg:flex-col lg:justify-between">
        <div className="absolute -left-20 top-1/3 size-96 rounded-full bg-emerald-500/20 blur-[100px]" />
        <div className="absolute -right-20 bottom-0 size-96 rounded-full bg-cyan-500/10 blur-[100px]" />
        <div className="relative">
          <Logo className="text-white" />
        </div>

        <div className="relative max-w-md">
          <span className="inline-flex items-center gap-2 rounded-full border border-white/15 bg-white/5 px-3 py-1 text-[11px] font-medium text-emerald-200">
            <ShieldCheck className="size-3.5" /> {t("auth.layout.badge")}
          </span>
          <h2 className="mt-5 text-3xl font-semibold leading-tight tracking-tight">
            {t("auth.layout.headline")}
          </h2>
          <p className="mt-4 text-sm leading-relaxed text-slate-300">
            {t("auth.layout.description")}
          </p>

          <div className="mt-8 space-y-4">
            {features.map((item) => (
              <div key={item.title} className="flex gap-3">
                <span className="mt-0.5 flex size-8 shrink-0 items-center justify-center rounded-lg border border-white/10 bg-white/5">
                  <item.icon className="size-4 text-emerald-300" />
                </span>
                <div>
                  <p className="text-sm font-medium">{item.title}</p>
                  <p className="text-xs text-slate-400">{item.text}</p>
                </div>
              </div>
            ))}
          </div>
        </div>

        <p className="relative text-[11px] text-slate-500">
          {t("auth.layout.copyright", { year: new Date().getFullYear() })}
        </p>
      </aside>

      <main className="flex flex-col">
        <header className="flex items-center justify-between gap-2 p-6">
          <Link href="/" className="inline-flex items-center gap-2 text-sm text-muted-foreground transition hover:text-foreground">
            <ArrowLeft className="size-4" /> {t("common.backToSite")}
          </Link>
          <div className="flex items-center gap-2">
            <div className="lg:hidden">
              <Logo href="/" />
            </div>
            <LanguageSwitcher testId="auth-language-switcher" />
            <ThemeToggle />
          </div>
        </header>

        <div className="flex flex-1 items-center justify-center px-6 pb-12">
          <div className="w-full max-w-md animate-fade-in">{children}</div>
        </div>

        <footer className="px-6 pb-6 text-center text-[11px] text-muted-foreground lg:hidden">
          {t("auth.layout.footer")}
        </footer>
      </main>
    </div>
  );
}
