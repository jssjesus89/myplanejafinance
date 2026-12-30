import Link from "next/link";
import {
  ArrowRight,
  BarChart3,
  CheckCircle2,
  Database,
  FileLock2,
  Fingerprint,
  Gauge,
  KeyRound,
  LockKeyhole,
  RefreshCw,
  ShieldCheck,
  Sparkles,
  TrendingUp,
  Wallet,
} from "lucide-react";
import { Logo } from "@/components/logo";
import { LanguageSwitcher } from "@/components/language-switcher";
import { env } from "@/lib/env";
import { ThemeToggle } from "@/components/theme";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { getServerLocale } from "@/lib/i18n/server";
import { getMessages } from "@/lib/i18n/messages";
import { formatCurrencyForLocale, translate } from "@/lib/i18n";

const COPY = {
  "pt-BR": {
    nav: { features: "Recursos", security: "Segurança", investments: "Investimentos", manual: "Manual" },
    signIn: "Entrar",
    createAccount: "Criar conta",
    heroBadge: "Privacidade por design · LGPD",
    heroTitle1: "Clareza financeira real.",
    heroTitle2: "Sem entregar seus dados.",
    heroTextA: "Controle despesas, reembolsos corporativos, dívidas e investimentos em um só lugar. A importação de extratos acontece ",
    heroStrong: "100% no seu navegador",
    heroTextB: " — CPF, conta e cartão são mascarados antes de qualquer envio.",
    startNow: "Começar agora",
    exploreDemo: "Explorar conta demo",
    check1: "Sem upload de arquivos",
    check2: "Sessão de 24 horas",
    check3: "Selic/CDI via BCB",
    demoOverview: "visão geral · dezembro",
    demo: "demo",
    netBalance: "Saldo líquido real",
    sanitationPhase: "fase de saneamento",
    receivableCorporate: "A receber (corporativo)",
    uberTripPending: "Uber + viagem · pendentes",
    spendingByCategory: "Gastos por categoria",
    currentMonth: "mês atual",
    categories: ["Alimentação", "Refeição", "Combustível", "Manutenção carro"],
    featuresKicker: "Plataforma completa",
    featuresTitle: "Do extrato à decisão, sem planilhas frágeis",
    featuresSubtitle:
      "Uma experiência executiva para organizar a vida financeira com segurança de nível bancário.",
    features: [
      {
        title: "Dashboard executivo",
        text: "Saldo líquido real, dívida total, fluxo livre e comprometimento de renda em uma única visão.",
      },
      {
        title: "Categorização automática",
        text: "Motor por palavras-chave e aprendizado por estabelecimento, com flag de reembolso corporativo.",
      },
      {
        title: "Importação zero-document",
        text: "CSV, OFX e PDF processados no navegador. Nenhum arquivo bruto toca o servidor.",
      },
      {
        title: "Câmbio em tempo real",
        text: "Dólar e euro com atualização a cada 30s, variação, horário e calculadora integrada.",
      },
      {
        title: "Motor de investimentos",
        text: "Fases dinâmicas usando Selic/CDI do Banco Central e o custo real das suas dívidas.",
      },
      {
        title: "Amortização inversa",
        text: "Simule antecipar parcelas finais e veja juros economizados, meses reduzidos e curva da dívida.",
      },
    ],
    securityBadge: "Segurança em profundidade",
    securityTitle: "Seu extrato não precisa sair do seu dispositivo",
    securityText:
      "O arquivo original de CSV, OFX ou PDF é lido por Web Workers no navegador. Antes de qualquer requisição, um motor de redação remove CPF, CNPJ, agência, conta, cartão, chaves Pix, endereço e identificadores de contrato.",
    securityBullets: [
      "Payload mínimo: data, descrição limpa, valor, parcela, categoria e flag de reembolso.",
      "Selo de sanitização exibido na pré-visualização antes do envio.",
      "Rate limiting, bloqueio após 5 tentativas e logs de auditoria pseudonimizados.",
    ],
    securityReadManual: "Ler o manual de importação",
    security: [
      { title: "2FA TOTP", text: "Senha forte, autenticação em dois fatores e 10 códigos de recuperação de uso único." },
      {
        title: "Senha expira em 15 dias",
        text: "Renovação obrigatória com histórico das 3 últimas senhas e bloqueio de reutilização.",
      },
      {
        title: "Sessão de 24 horas",
        text: "JWT em cookie HttpOnly, Secure e SameSite=Strict, com invalidação por versão de sessão.",
      },
      { title: "AES-256-GCM", text: "Campos sensíveis criptografados em repouso. Hash de senha com bcrypt custo 12." },
      { title: "RLS no PostgreSQL", text: "Isolamento por usuário no banco, com Prisma e políticas de Row-Level Security." },
      { title: "LGPD por design", text: "Minimização de dados, logs pseudonimizados e nenhum dado bancário armazenado." },
    ],
    phasesKicker: "Motor inteligente",
    phasesTitle: "A recomendação certa para cada fase",
    phasesText:
      "O sistema compara o custo efetivo das dívidas com o CDI líquido e decide matematicamente onde cada real deve ir.",
    phases: [
      {
        phase: "Fase 1",
        title: "Saneamento prioritário",
        text: "Cheque especial (~8% a.m.) e consignado acima do CDI líquido: amortizar vence investir.",
        active: true,
      },
      {
        phase: "Fase 2",
        title: "Reserva de emergência",
        text: "Tesouro Selic, CDB de liquidez diária e Fundo DI até completar 6 meses de despesas.",
        active: false,
      },
      {
        phase: "Fase 3",
        title: "Diversificação",
        text: "LCI/LCA isentas, Tesouro IPCA+ e ETFs/FIIs com o colchão protegido.",
        active: false,
      },
    ],
    active: "ativa",
    ctaTitle: "Pronto para enxergar sua vida financeira com clareza?",
    ctaText: "Crie sua conta e comece com um template editável — sem CPF, conta ou cartão.",
    demoAccount: "Conta de demonstração:",
    password: "senha",
    createFree: "Criar conta gratuita",
    viewManual: "Ver manual",
    footerText:
      "Projeto de referência em segurança, LGPD e Docs-as-Code. Nenhum dado pessoal ou bancário real é utilizado nos seeds.",
    privacy: "Privacidade",
    terms: "Termos",
  },
  "en-US": {
    nav: { features: "Features", security: "Security", investments: "Investments", manual: "Manual" },
    signIn: "Sign in",
    createAccount: "Create account",
    heroBadge: "Privacy by design · LGPD",
    heroTitle1: "Real financial clarity.",
    heroTitle2: "Without giving away your data.",
    heroTextA:
      "Control expenses, corporate reimbursements, debts and investments in one place. Statement import happens ",
    heroStrong: "100% in your browser",
    heroTextB: " — CPF, account and card are masked before anything is sent.",
    startNow: "Get started",
    exploreDemo: "Explore demo account",
    check1: "No file uploads",
    check2: "24-hour session",
    check3: "Selic/CDI via BCB",
    demoOverview: "overview · December",
    demo: "demo",
    netBalance: "Real net balance",
    sanitationPhase: "cleanup phase",
    receivableCorporate: "Receivable (corporate)",
    uberTripPending: "Uber + trip · pending",
    spendingByCategory: "Spending by category",
    currentMonth: "current month",
    categories: ["Groceries & Food", "Meals", "Fuel", "Car Maintenance"],
    featuresKicker: "Complete platform",
    featuresTitle: "From statement to decision, without fragile spreadsheets",
    featuresSubtitle:
      "An executive experience to organize your financial life with bank-grade security.",
    features: [
      {
        title: "Executive dashboard",
        text: "Real net balance, total debt, free cash flow and income commitment in a single view.",
      },
      {
        title: "Automatic categorization",
        text: "Keyword engine and merchant-based learning, with a corporate reimbursement flag.",
      },
      {
        title: "Zero-document import",
        text: "CSV, OFX and PDF processed in the browser. No raw file ever touches the server.",
      },
      {
        title: "Real-time exchange",
        text: "US dollar and euro refreshed every 30s, variation, time and integrated calculator.",
      },
      {
        title: "Investment engine",
        text: "Dynamic phases using Central Bank Selic/CDI and the real cost of your debts.",
      },
      {
        title: "Reverse amortization",
        text: "Simulate prepaying final installments and see interest saved, months reduced and the debt curve.",
      },
    ],
    securityBadge: "Defense in depth",
    securityTitle: "Your statement does not need to leave your device",
    securityText:
      "The original CSV, OFX or PDF file is read by Web Workers in the browser. Before any request, a redaction engine removes CPF, CNPJ, branch, account, card, Pix keys, address and contract identifiers.",
    securityBullets: [
      "Minimal payload: date, clean description, amount, installment, category and reimbursement flag.",
      "Sanitization seal shown in the preview before sending.",
      "Rate limiting, lock after 5 attempts and pseudonymized audit logs.",
    ],
    securityReadManual: "Read the import manual",
    security: [
      { title: "2FA TOTP", text: "Strong password, two-factor authentication and 10 single-use recovery codes." },
      {
        title: "Password expires in 15 days",
        text: "Mandatory renewal with history of the last 3 passwords and reuse blocking.",
      },
      {
        title: "24-hour session",
        text: "JWT in HttpOnly, Secure and SameSite=Strict cookie, with invalidation by session version.",
      },
      { title: "AES-256-GCM", text: "Sensitive fields encrypted at rest. Password hash with bcrypt cost 12." },
      { title: "RLS on PostgreSQL", text: "Per-user isolation in the database, with Prisma and Row-Level Security policies." },
      { title: "LGPD by design", text: "Data minimization, pseudonymized logs and no banking data stored." },
    ],
    phasesKicker: "Intelligent engine",
    phasesTitle: "The right recommendation for each phase",
    phasesText:
      "The system compares the effective cost of debts with net CDI and mathematically decides where each real should go.",
    phases: [
      {
        phase: "Phase 1",
        title: "Priority cleanup",
        text: "Overdraft (~8% per month) and payroll loans above net CDI: amortizing beats investing.",
        active: true,
      },
      {
        phase: "Phase 2",
        title: "Emergency reserve",
        text: "Tesouro Selic, daily-liquidity CDB and DI Fund until completing 6 months of expenses.",
        active: false,
      },
      {
        phase: "Phase 3",
        title: "Diversification",
        text: "Tax-exempt LCI/LCA, Tesouro IPCA+ and ETFs/FIIs with the cushion protected.",
        active: false,
      },
    ],
    active: "active",
    ctaTitle: "Ready to see your financial life with clarity?",
    ctaText: "Create your account and start with an editable template — no CPF, account or card.",
    demoAccount: "Demo account:",
    password: "password",
    createFree: "Create free account",
    viewManual: "View manual",
    footerText:
      "Reference project in security, LGPD and Docs-as-Code. No real personal or banking data is used in the seeds.",
    privacy: "Privacy",
    terms: "Terms",
  },
} as const;

const FEATURE_ICONS = [Gauge, BarChart3, FileLock2, TrendingUp, Wallet, RefreshCw];
const SECURITY_ICONS = [ShieldCheck, KeyRound, Fingerprint, LockKeyhole, Database, ShieldCheck];

export default async function LandingPage() {
  const locale = await getServerLocale();
  const messages = getMessages(locale);
  const copy = COPY[locale];
  const money = (value: number) => formatCurrencyForLocale(value, locale);
  const sensitiveNotice = translate(messages, "import.sensitiveNotice");
  const demoCategories = [
    { label: copy.categories[0], value: 968, color: "bg-emerald-500", pct: 82 },
    { label: copy.categories[1], value: 562, color: "bg-pink-500", pct: 48 },
    { label: copy.categories[2], value: 486, color: "bg-amber-500", pct: 41 },
    { label: copy.categories[3], value: 348, color: "bg-orange-500", pct: 30 },
  ];

  return (
    <div className="relative min-h-screen overflow-x-hidden">
      <div className="pointer-events-none absolute inset-x-0 top-0 h-[640px] bg-gradient-to-b from-emerald-500/8 via-transparent to-transparent" />
      <div className="grid-pattern pointer-events-none absolute inset-x-0 top-0 h-[520px] opacity-60" />

      <header className="sticky top-0 z-40 border-b border-border/60 bg-background/80 backdrop-blur-xl">
        <div className="container flex h-16 items-center justify-between">
          <Logo />
          <nav className="hidden items-center gap-7 text-sm text-muted-foreground md:flex">
            <a href="#recursos" className="transition hover:text-foreground">{copy.nav.features}</a>
            <a href="#seguranca" className="transition hover:text-foreground">{copy.nav.security}</a>
            <a href="#fases" className="transition hover:text-foreground">{copy.nav.investments}</a>
            <Link href="/manual" className="transition hover:text-foreground">{copy.nav.manual}</Link>
          </nav>
          <div className="flex items-center gap-2">
            <LanguageSwitcher testId="landing-language-switcher" />
            <ThemeToggle />
            <Button asChild variant="ghost" className="hidden sm:inline-flex">
              <Link href="/login">{copy.signIn}</Link>
            </Button>
            <Button asChild>
              <Link href="/cadastro">
                {copy.createAccount} <ArrowRight className="size-4" />
              </Link>
            </Button>
          </div>
        </div>
      </header>

      <main>
        <section className="container relative pb-16 pt-16 sm:pt-24">
          <div className="grid items-center gap-12 lg:grid-cols-[1.05fr_.95fr]">
            <div className="animate-fade-in">
              <Badge variant="success" className="mb-5 gap-1.5 px-3 py-1">
                <ShieldCheck className="size-3.5" />
                {copy.heroBadge}
              </Badge>
              <h1 className="text-balance text-4xl font-semibold leading-[1.08] tracking-tight sm:text-5xl lg:text-6xl">
                {copy.heroTitle1}
                <span className="text-gradient block">{copy.heroTitle2}</span>
              </h1>
              <p className="mt-6 max-w-xl text-pretty text-base leading-relaxed text-muted-foreground sm:text-lg">
                {copy.heroTextA}
                <strong className="text-foreground">{copy.heroStrong}</strong>
                {copy.heroTextB}
              </p>

              <div className="mt-8 flex flex-col gap-3 sm:flex-row">
                <Button asChild size="lg">
                  <Link href="/cadastro">
                    {copy.startNow} <ArrowRight className="size-4" />
                  </Link>
                </Button>
                <Button asChild size="lg" variant="outline">
                  <Link href="/login">
                    <Sparkles className="size-4" /> {copy.exploreDemo}
                  </Link>
                </Button>
              </div>

              <div className="mt-8 flex flex-wrap items-center gap-x-6 gap-y-3 text-xs text-muted-foreground">
                <span className="inline-flex items-center gap-1.5">
                  <CheckCircle2 className="size-3.5 text-emerald-500" /> {copy.check1}
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <CheckCircle2 className="size-3.5 text-emerald-500" /> {copy.check2}
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <CheckCircle2 className="size-3.5 text-emerald-500" /> {copy.check3}
                </span>
              </div>
            </div>

            <div className="relative animate-fade-in animation-delay-200">
              <div className="absolute -inset-6 -z-10 rounded-[2rem] bg-gradient-to-tr from-emerald-500/20 via-teal-500/10 to-cyan-500/20 blur-2xl" />
              <Card className="overflow-hidden border-border/80 shadow-glow">
                <div className="flex items-center justify-between border-b bg-muted/40 px-5 py-3">
                  <div className="flex items-center gap-2">
                    <span className="size-2.5 rounded-full bg-red-400/80" />
                    <span className="size-2.5 rounded-full bg-amber-400/80" />
                    <span className="size-2.5 rounded-full bg-emerald-400/80" />
                  </div>
                  <span className="text-[11px] font-medium text-muted-foreground">{copy.demoOverview}</span>
                  <Badge variant="outline" className="text-[10px]">{copy.demo}</Badge>
                </div>

                <div className="space-y-5 p-5">
                  <div className="grid grid-cols-2 gap-3">
                    <div className="rounded-xl border bg-gradient-to-br from-slate-900 to-slate-800 p-4 text-white dark:from-slate-950 dark:to-slate-900">
                      <p className="text-[11px] text-slate-300">{copy.netBalance}</p>
                      <p className="mt-1 text-xl font-semibold tracking-tight tabular-nums">{money(-59451.91)}</p>
                      <p className="mt-2 inline-flex items-center gap-1 text-[10px] text-amber-300">
                        <span className="size-1.5 rounded-full bg-amber-300" /> {copy.sanitationPhase}
                      </p>
                    </div>
                    <div className="rounded-xl border bg-card p-4">
                      <p className="text-[11px] text-muted-foreground">{copy.receivableCorporate}</p>
                      <p className="mt-1 text-xl font-semibold tracking-tight tabular-nums text-emerald-700 dark:text-emerald-400">
                        {money(1052)}
                      </p>
                      <p className="mt-2 text-[10px] text-muted-foreground">{copy.uberTripPending}</p>
                    </div>
                  </div>

                  <div className="rounded-xl border bg-card p-4">
                    <div className="mb-3 flex items-center justify-between">
                      <p className="text-xs font-semibold">{copy.spendingByCategory}</p>
                      <span className="text-[10px] text-muted-foreground">{copy.currentMonth}</span>
                    </div>
                    <div className="space-y-2.5">
                      {demoCategories.map((item) => (
                        <div key={item.label}>
                          <div className="mb-1 flex justify-between text-[11px]">
                            <span className="text-muted-foreground">{item.label}</span>
                            <span className="font-medium tabular-nums">{money(item.value)}</span>
                          </div>
                          <div className="h-1.5 overflow-hidden rounded-full bg-muted">
                            <div className={`h-full rounded-full ${item.color}`} style={{ width: `${item.pct}%` }} />
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>

                  <div className="flex items-start gap-2 rounded-xl border border-emerald-500/25 bg-emerald-500/5 p-3">
                    <ShieldCheck className="mt-0.5 size-4 shrink-0 text-emerald-600 dark:text-emerald-400" />
                    <p className="text-[10px] leading-relaxed text-emerald-800 dark:text-emerald-200">
                      {sensitiveNotice}
                    </p>
                  </div>
                </div>
              </Card>

              <div className="absolute -bottom-5 -left-4 hidden rounded-xl border bg-card px-4 py-3 shadow-soft sm:block">
                <p className="text-[10px] uppercase tracking-wider text-muted-foreground">USD · 30s</p>
                <p className="text-sm font-semibold tabular-nums">
                  {money(5.47)}{" "}
                  <span className="text-[11px] font-medium text-emerald-700 dark:text-emerald-400">+0.12%</span>
                </p>
              </div>
            </div>
          </div>
        </section>

        <section id="recursos" className="border-y bg-muted/25 py-16 sm:py-20">
          <div className="container">
            <div className="mx-auto max-w-2xl text-center">
              <p className="text-xs font-semibold uppercase tracking-[0.2em] text-primary">{copy.featuresKicker}</p>
              <h2 className="mt-3 text-3xl font-semibold tracking-tight sm:text-4xl">
                {copy.featuresTitle}
              </h2>
              <p className="mt-4 text-muted-foreground">{copy.featuresSubtitle}</p>
            </div>
            <div className="mt-12 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
              {copy.features.map((feature, index) => {
                const Icon = FEATURE_ICONS[index] ?? Gauge;
                return (
                  <Card key={feature.title} className="group p-6 transition hover:-translate-y-0.5 hover:shadow-glow">
                    <span className="mb-4 inline-flex size-10 items-center justify-center rounded-xl bg-primary/10 text-primary">
                      <Icon className="size-5" />
                    </span>
                    <h3 className="text-sm font-semibold">{feature.title}</h3>
                    <p className="mt-2 text-sm leading-relaxed text-muted-foreground">{feature.text}</p>
                  </Card>
                );
              })}
            </div>
          </div>
        </section>

        <section id="seguranca" className="py-16 sm:py-24">
          <div className="container grid gap-12 lg:grid-cols-[.9fr_1.1fr] lg:items-center">
            <div>
              <Badge variant="outline" className="mb-4">
                <ShieldCheck className="size-3.5" /> {copy.securityBadge}
              </Badge>
              <h2 className="text-3xl font-semibold tracking-tight sm:text-4xl">
                {copy.securityTitle}
              </h2>
              <p className="mt-4 text-muted-foreground">{copy.securityText}</p>
              <div className="mt-6 space-y-3">
                {copy.securityBullets.map((item) => (
                  <div key={item} className="flex items-start gap-2.5 text-sm">
                    <CheckCircle2 className="mt-0.5 size-4 shrink-0 text-emerald-500" />
                    <span className="text-muted-foreground">{item}</span>
                  </div>
                ))}
              </div>
              <Button asChild variant="outline" className="mt-7">
                <Link href="/manual#importacao">
                  {copy.securityReadManual} <ArrowRight className="size-4" />
                </Link>
              </Button>
            </div>

            <div className="grid gap-3 sm:grid-cols-2">
              {copy.security.map((item, index) => {
                const Icon = SECURITY_ICONS[index] ?? ShieldCheck;
                return (
                  <Card key={item.title} className="p-5">
                    <Icon className="mb-3 size-5 text-primary" />
                    <h3 className="text-sm font-semibold">{item.title}</h3>
                    <p className="mt-1.5 text-xs leading-relaxed text-muted-foreground">{item.text}</p>
                  </Card>
                );
              })}
            </div>
          </div>
        </section>

        <section id="fases" className="border-y bg-slate-950 py-16 text-white sm:py-24 dark:bg-slate-950/60">
          <div className="container">
            <div className="mx-auto max-w-2xl text-center">
              <p className="text-xs font-semibold uppercase tracking-[0.2em] text-emerald-300">{copy.phasesKicker}</p>
              <h2 className="mt-3 text-3xl font-semibold tracking-tight sm:text-4xl">
                {copy.phasesTitle}
              </h2>
              <p className="mt-4 text-slate-300">{copy.phasesText}</p>
            </div>
            <div className="mt-12 grid gap-4 md:grid-cols-3">
              {copy.phases.map((item) => (
                <div
                  key={item.phase}
                  className={`rounded-2xl border p-6 ${
                    item.active
                      ? "border-emerald-400/40 bg-emerald-400/10"
                      : "border-white/10 bg-white/[0.03]"
                  }`}
                >
                  <div className="flex items-center justify-between">
                    <span className="text-[11px] font-semibold uppercase tracking-wider text-emerald-300">{item.phase}</span>
                    {item.active ? <Badge className="bg-emerald-400/15 text-emerald-200">{copy.active}</Badge> : null}
                  </div>
                  <h3 className="mt-3 text-lg font-semibold">{item.title}</h3>
                  <p className="mt-2 text-sm leading-relaxed text-slate-300">{item.text}</p>
                </div>
              ))}
            </div>
          </div>
        </section>

        <section className="py-16 sm:py-24">
          <div className="container">
            <Card className="relative overflow-hidden border-primary/20 bg-gradient-to-br from-primary/10 via-card to-card p-8 sm:p-12">
              <div className="absolute right-0 top-0 size-64 rounded-full bg-primary/10 blur-3xl" />
              <div className="relative flex flex-col items-start justify-between gap-8 lg:flex-row lg:items-center">
                <div className="max-w-2xl">
                  <h2 className="text-2xl font-semibold tracking-tight sm:text-3xl">
                    {copy.ctaTitle}
                  </h2>
                  <p className="mt-3 text-muted-foreground">{copy.ctaText}</p>
                  {env.demoMode ? (
                    <p className="mt-4 text-xs text-muted-foreground">
                      {copy.demoAccount}{" "}
                      <code className="rounded bg-muted px-1.5 py-0.5">demo@consultor.finance</code> ·{" "}
                      {copy.password}{" "}
                      <code className="rounded bg-muted px-1.5 py-0.5">Demo@12345</code>
                    </p>
                  ) : null}
                </div>
                <div className="flex w-full flex-col gap-3 sm:w-auto sm:flex-row">
                  <Button asChild size="lg">
                    <Link href="/cadastro">{copy.createFree}</Link>
                  </Button>
                  <Button asChild size="lg" variant="outline">
                    <Link href="/manual">{copy.viewManual}</Link>
                  </Button>
                </div>
              </div>
            </Card>
          </div>
        </section>
      </main>

      <footer className="border-t py-10">
        <div className="container flex flex-col items-center justify-between gap-6 sm:flex-row">
          <Logo />
          <p className="max-w-md text-center text-xs text-muted-foreground sm:text-left">
            {copy.footerText}
          </p>
          <div className="flex items-center gap-4 text-xs text-muted-foreground">
            <Link href="/manual" className="hover:text-foreground">{copy.nav.manual}</Link>
            <Link href="/privacidade" className="hover:text-foreground">{copy.privacy}</Link>
            <Link href="/termos" className="hover:text-foreground">{copy.terms}</Link>
            <Link href="/login" className="hover:text-foreground">{copy.signIn}</Link>
            <ThemeToggle />
          </div>
        </div>
      </footer>
    </div>
  );
}
