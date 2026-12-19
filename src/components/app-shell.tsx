"use client";

import * as React from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import {
  BookOpen,
  Calculator,
  CalendarRange,
  ChevronRight,
  ClipboardList,
  CreditCard,
  HandCoins,
  LayoutDashboard,
  LogOut,
  Menu,
  RefreshCw,
  ReceiptText,
  Settings,
  ShieldCheck,
  Sparkles,
  TrendingUp,
  UploadCloud,
  X,
} from "lucide-react";
import { Logo } from "@/components/logo";
import { PrivacyPreferencesProvider } from "@/components/privacy/privacy-provider";
import { PrivacyShieldBar } from "@/components/privacy/privacy-shield-bar";
import { clearSwrCache } from "@/lib/swr-cache";
import { clearPwaCaches } from "@/lib/pwa-cache";
import { LanguageSwitcher } from "@/components/language-switcher";
import { ThemeToggle } from "@/components/theme";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { useI18n } from "@/lib/i18n/provider";
import type { MessageKey } from "@/lib/i18n";
import { cn, initials } from "@/lib/utils";
import type { AppUser } from "@/lib/types";

const navigation: Array<{
  labelKey: MessageKey;
  items: Array<{ href: string; labelKey: MessageKey; icon: React.ElementType }>;
}> = [
  {
    labelKey: "nav.group.overview",
    items: [
      { href: "/dashboard", labelKey: "nav.dashboard", icon: LayoutDashboard },
      { href: "/cartao", labelKey: "nav.card", icon: CreditCard },
    ],
  },
  {
    labelKey: "nav.group.operation",
    items: [
      { href: "/transacoes", labelKey: "nav.transactions", icon: ReceiptText },
      { href: "/importar", labelKey: "nav.import", icon: UploadCloud },
      { href: "/reembolsos", labelKey: "nav.refunds", icon: HandCoins },
    ],
  },
  {
    labelKey: "nav.group.intelligence",
    items: [
      { href: "/laboratorio", labelKey: "nav.insights", icon: Sparkles },
      { href: "/parecer", labelKey: "nav.advisory", icon: ClipboardList },
      { href: "/evolucao", labelKey: "nav.evolution", icon: CalendarRange },
      { href: "/cambio", labelKey: "nav.exchange", icon: RefreshCw },
      { href: "/investimentos", labelKey: "nav.investments", icon: TrendingUp },
      { href: "/simulador", labelKey: "nav.simulator", icon: Calculator },
    ],
  },
  {
    labelKey: "nav.group.account",
    items: [
      { href: "/manual", labelKey: "nav.manual", icon: BookOpen },
      { href: "/configuracoes", labelKey: "nav.settings", icon: Settings },
    ],
  },
];

export function AppShell({
  user,
  isDemo,
  children,
}: {
  user: AppUser;
  isDemo: boolean;
  children: React.ReactNode;
}) {
  const pathname = usePathname();
  const router = useRouter();
  const { t } = useI18n();
  const [mobileOpen, setMobileOpen] = React.useState(false);
  const [loggingOut, setLoggingOut] = React.useState(false);

  React.useEffect(() => {
    setMobileOpen(false);
  }, [pathname]);

  const logout = async () => {
    setLoggingOut(true);
    try {
      await fetch("/api/auth/logout", { method: "POST" });
      // Isolamento de sessão em dispositivos compartilhados: nenhum dado
      // financeiro anterior permanece no cache SWR/DOM após o logout.
      clearSwrCache();
      await clearPwaCaches();
      router.replace("/login");
      router.refresh();
    } finally {
      setLoggingOut(false);
    }
  };

  const sidebar = (
    <div className="flex h-full flex-col">
      <div className="flex h-16 items-center justify-between border-b px-5">
        <Logo href="/dashboard" />
        <button
          type="button"
          onClick={() => setMobileOpen(false)}
          className="rounded-lg p-1.5 text-muted-foreground hover:bg-accent lg:hidden"
          aria-label={t("common.closeMenu")}
        >
          <X className="size-4" />
        </button>
      </div>

      {isDemo ? (
        <div className="mx-4 mt-4 rounded-xl border border-amber-500/25 bg-amber-500/8 px-3 py-2 text-[10px] leading-relaxed text-amber-800 dark:text-amber-200">
          <strong className="font-semibold">{t("common.demoNoticeTitle")}</strong>{" "}
          {t("common.demoNoticeText")}{" "}
          <code className="rounded bg-amber-500/10 px-1">DATABASE_URL</code>{" "}
          {t("common.demoNoticeTextEnd")}
        </div>
      ) : null}

      <nav className="scroll-thin flex-1 space-y-6 overflow-y-auto p-4">
        {navigation.map((group) => (
          <div key={group.labelKey}>
            <p className="mb-1.5 px-3 text-[10px] font-semibold uppercase tracking-[0.16em] text-muted-foreground/70">
              {t(group.labelKey)}
            </p>
            <div className="space-y-0.5">
              {group.items.map((item) => {
                const active = pathname === item.href || pathname.startsWith(`${item.href}/`);
                return (
                  <Link
                    key={item.href}
                    href={item.href}
                    className={cn(
                      "group flex items-center gap-3 rounded-lg px-3 py-2 text-sm transition",
                      active
                        ? "bg-primary/10 font-medium text-primary"
                        : "text-muted-foreground hover:bg-accent hover:text-foreground",
                    )}
                  >
                    <item.icon className={cn("size-4", active ? "text-primary" : "text-muted-foreground/80")} />
                    <span className="flex-1">{t(item.labelKey)}</span>
                    {active ? <ChevronRight className="size-3.5 opacity-60" /> : null}
                  </Link>
                );
              })}
            </div>
          </div>
        ))}
      </nav>

      <div className="border-t p-4">
        <div className="mb-3 flex items-center gap-2 rounded-xl border bg-muted/40 p-2.5">
          <span className="flex size-9 shrink-0 items-center justify-center rounded-full bg-primary text-xs font-semibold text-primary-foreground">
            {initials(user.firstName)}
          </span>
          <div className="min-w-0 flex-1">
            <p className="truncate text-xs font-medium">{user.firstName}</p>
            <p className="truncate text-[10px] text-muted-foreground">{user.email}</p>
          </div>
          <Badge variant="success" className="px-1.5 py-0 text-[9px]">
            <ShieldCheck className="size-2.5" /> on
          </Badge>
        </div>
        <Button
          variant="outline"
          size="sm"
          className="w-full justify-start text-muted-foreground"
          onClick={logout}
          disabled={loggingOut}
        >
          <LogOut className="size-3.5" /> {loggingOut ? t("common.loggingOut") : t("common.logout")}
        </Button>
        <p className="mt-3 text-center text-[9px] leading-relaxed text-muted-foreground/70">
          {t("common.sessionNote")}
        </p>
      </div>
    </div>
  );

  return (
    <PrivacyPreferencesProvider>
      <div className="app-shell min-h-screen bg-muted/25">
      <aside className="app-sidebar fixed inset-y-0 left-0 z-40 hidden w-64 border-r bg-card lg:block">
        {sidebar}
      </aside>

      {mobileOpen ? (
        <div className="fixed inset-0 z-50 lg:hidden">
          <div className="absolute inset-0 bg-slate-950/50 backdrop-blur-sm" onClick={() => setMobileOpen(false)} />
          <aside className="app-sidebar absolute inset-y-0 left-0 w-72 animate-fade-in border-r bg-card">
            {sidebar}
          </aside>
        </div>
      ) : null}

      <div className="app-content lg:pl-64">
        <header className="app-header sticky top-0 z-30 flex h-16 items-center justify-between gap-3 border-b bg-background/80 px-4 backdrop-blur-xl sm:px-6">
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => setMobileOpen(true)}
              className="inline-flex size-9 items-center justify-center rounded-lg border bg-background text-muted-foreground lg:hidden"
              aria-label={t("common.openMenu")}
            >
              <Menu className="size-4" />
            </button>
            <div className="hidden items-center gap-1.5 text-xs text-muted-foreground sm:flex">
              <ShieldCheck className="size-3.5 text-emerald-600" />
              {t("common.safeEnvironment")} · <span className="font-medium text-foreground">{t("common.lgpd")}</span>
            </div>
          </div>
          <div className="flex items-center gap-2">
            {isDemo ? <Badge variant="warning" className="hidden sm:inline-flex">{t("common.demo")}</Badge> : null}
            <LanguageSwitcher testId="app-language-switcher" />
            <Link
              href="/configuracoes"
              className="hidden text-xs text-muted-foreground transition hover:text-foreground xl:block"
            >
              {user.email}
            </Link>
            <ThemeToggle />
          </div>
        </header>

        <main className="app-main mx-auto w-full max-w-[1400px] px-4 py-6 sm:px-6 lg:px-8 lg:py-8">
          <PrivacyShieldBar />
          {children}
        </main>
      </div>
      </div>
    </PrivacyPreferencesProvider>
  );
}
