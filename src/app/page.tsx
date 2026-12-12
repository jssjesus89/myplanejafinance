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
  LineChart,
  LockKeyhole,
  RefreshCw,
  ShieldCheck,
  Sparkles,
  TrendingUp,
  Wallet,
} from "lucide-react";
import { Logo } from "@/components/logo";
import { env } from "@/lib/env";
import { ThemeToggle } from "@/components/theme";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { formatBRL } from "@/lib/utils";
import { SENSITIVE_REDACTION_NOTICE } from "@/lib/constants";

const features = [
  {
    icon: Gauge,
    title: "Dashboard executivo",
    text: "Saldo líquido real, dívida total, fluxo livre e comprometimento de renda em uma única visão.",
  },
  {
    icon: BarChart3,
    title: "Categorização automática",
    text: "Motor por palavras-chave e aprendizado por estabelecimento, com flag de reembolso corporativo.",
  },
  {
    icon: FileLock2,
    title: "Importação zero-document",
    text: "CSV, OFX e PDF processados no navegador. Nenhum arquivo bruto toca o servidor.",
  },
  {
    icon: TrendingUp,
    title: "Câmbio em tempo real",
    text: "Dólar e euro com atualização a cada 30s, variação, horário e calculadora integrada.",
  },
  {
    icon: Wallet,
    title: "Motor de investimentos",
    text: "Fases dinâmicas usando Selic/CDI do Banco Central e o custo real das suas dívidas.",
  },
  {
    icon: RefreshCw,
    title: "Amortização inversa",
    text: "Simule antecipar parcelas finais e veja juros economizados, meses reduzidos e curva da dívida.",
  },
];

const security = [
  {
    icon: ShieldCheck,
    title: "2FA TOTP",
    text: "Senha forte, autenticação em dois fatores e 10 códigos de recuperação de uso único.",
  },
  {
    icon: KeyRound,
    title: "Senha expira em 15 dias",
    text: "Renovação obrigatória com histórico das 3 últimas senhas e bloqueio de reutilização.",
  },
  {
    icon: Fingerprint,
    title: "Sessão de 15 dias",
    text: "JWT em cookie HttpOnly, Secure e SameSite=Strict, com invalidação por versão de sessão.",
  },
  {
    icon: LockKeyhole,
    title: "AES-256-GCM",
    text: "Campos sensíveis criptografados em repouso. Hash de senha com bcrypt custo 12.",
  },
  {
    icon: Database,
    title: "RLS no PostgreSQL",
    text: "Isolamento por usuário no banco, com Prisma e políticas de Row-Level Security.",
  },
  {
    icon: ShieldCheck,
    title: "LGPD por design",
    text: "Minimização de dados, logs pseudonimizados e nenhum dado bancário armazenado.",
  },
];

export default function LandingPage() {
  return (
    <div className="relative min-h-screen overflow-x-hidden">
      <div className="pointer-events-none absolute inset-x-0 top-0 h-[640px] bg-gradient-to-b from-emerald-500/8 via-transparent to-transparent" />
      <div className="grid-pattern pointer-events-none absolute inset-x-0 top-0 h-[520px] opacity-60" />

      <header className="sticky top-0 z-40 border-b border-border/60 bg-background/80 backdrop-blur-xl">
        <div className="container flex h-16 items-center justify-between">
          <Logo />
          <nav className="hidden items-center gap-7 text-sm text-muted-foreground md:flex">
            <a href="#recursos" className="transition hover:text-foreground">Recursos</a>
            <a href="#seguranca" className="transition hover:text-foreground">Segurança</a>
            <a href="#fases" className="transition hover:text-foreground">Investimentos</a>
            <Link href="/manual" className="transition hover:text-foreground">Manual</Link>
          </nav>
          <div className="flex items-center gap-2">
            <ThemeToggle />
            <Button asChild variant="ghost" className="hidden sm:inline-flex">
              <Link href="/login">Entrar</Link>
            </Button>
            <Button asChild>
              <Link href="/cadastro">
                Criar conta <ArrowRight className="size-4" />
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
                Privacidade por design · LGPD
              </Badge>
              <h1 className="text-balance text-4xl font-semibold leading-[1.08] tracking-tight sm:text-5xl lg:text-6xl">
                Clareza financeira real.
                <span className="text-gradient block">Sem entregar seus dados.</span>
              </h1>
              <p className="mt-6 max-w-xl text-pretty text-base leading-relaxed text-muted-foreground sm:text-lg">
                Controle despesas, reembolsos corporativos, dívidas e investimentos em um só lugar.
                A importação de extratos acontece <strong className="text-foreground">100% no seu navegador</strong> —
                CPF, conta e cartão são mascarados antes de qualquer envio.
              </p>

              <div className="mt-8 flex flex-col gap-3 sm:flex-row">
                <Button asChild size="lg">
                  <Link href="/cadastro">
                    Começar agora <ArrowRight className="size-4" />
                  </Link>
                </Button>
                <Button asChild size="lg" variant="outline">
                  <Link href="/login">
                    <Sparkles className="size-4" /> Explorar conta demo
                  </Link>
                </Button>
              </div>

              <div className="mt-8 flex flex-wrap items-center gap-x-6 gap-y-3 text-xs text-muted-foreground">
                <span className="inline-flex items-center gap-1.5">
                  <CheckCircle2 className="size-3.5 text-emerald-500" /> Sem upload de arquivos
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <CheckCircle2 className="size-3.5 text-emerald-500" /> Sessão de 15 dias
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <CheckCircle2 className="size-3.5 text-emerald-500" /> Selic/CDI via BCB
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
                  <span className="text-[11px] font-medium text-muted-foreground">visão geral · dezembro</span>
                  <Badge variant="outline" className="text-[10px]">demo</Badge>
                </div>

                <div className="space-y-5 p-5">
                  <div className="grid grid-cols-2 gap-3">
                    <div className="rounded-xl border bg-gradient-to-br from-slate-900 to-slate-800 p-4 text-white dark:from-slate-950 dark:to-slate-900">
                      <p className="text-[11px] text-slate-300">Saldo líquido real</p>
                      <p className="mt-1 text-xl font-semibold tracking-tight">{formatBRL(-59451.91)}</p>
                      <p className="mt-2 inline-flex items-center gap-1 text-[10px] text-amber-300">
                        <span className="size-1.5 rounded-full bg-amber-300" /> fase de saneamento
                      </p>
                    </div>
                    <div className="rounded-xl border bg-card p-4">
                      <p className="text-[11px] text-muted-foreground">A receber (corporativo)</p>
                      <p className="mt-1 text-xl font-semibold tracking-tight text-emerald-600 dark:text-emerald-400">
                        {formatBRL(1052)}
                      </p>
                      <p className="mt-2 text-[10px] text-muted-foreground">Uber + viagem · pendentes</p>
                    </div>
                  </div>

                  <div className="rounded-xl border bg-card p-4">
                    <div className="mb-3 flex items-center justify-between">
                      <p className="text-xs font-semibold">Gastos por categoria</p>
                      <span className="text-[10px] text-muted-foreground">mês atual</span>
                    </div>
                    <div className="space-y-2.5">
                      {[
                        { label: "Alimentação", value: 968, color: "bg-emerald-500", pct: 82 },
                        { label: "Refeição", value: 562, color: "bg-pink-500", pct: 48 },
                        { label: "Combustível", value: 486, color: "bg-amber-500", pct: 41 },
                        { label: "Manutenção carro", value: 348, color: "bg-orange-500", pct: 30 },
                      ].map((item) => (
                        <div key={item.label}>
                          <div className="mb-1 flex justify-between text-[11px]">
                            <span className="text-muted-foreground">{item.label}</span>
                            <span className="font-medium">{formatBRL(item.value)}</span>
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
                      {SENSITIVE_REDACTION_NOTICE}
                    </p>
                  </div>
                </div>
              </Card>

              <div className="absolute -bottom-5 -left-4 hidden rounded-xl border bg-card px-4 py-3 shadow-soft sm:block">
                <p className="text-[10px] uppercase tracking-wider text-muted-foreground">USD · 30s</p>
                <p className="text-sm font-semibold">R$ 5,47 <span className="text-[11px] font-medium text-emerald-600">+0,12%</span></p>
              </div>
            </div>
          </div>
        </section>

        <section id="recursos" className="border-y bg-muted/25 py-16 sm:py-20">
          <div className="container">
            <div className="mx-auto max-w-2xl text-center">
              <p className="text-xs font-semibold uppercase tracking-[0.2em] text-primary">Plataforma completa</p>
              <h2 className="mt-3 text-3xl font-semibold tracking-tight sm:text-4xl">
                Do extrato à decisão, sem planilhas frágeis
              </h2>
              <p className="mt-4 text-muted-foreground">
                Uma experiência executiva para organizar a vida financeira com segurança de nível bancário.
              </p>
            </div>
            <div className="mt-12 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
              {features.map((feature) => (
                <Card key={feature.title} className="group p-6 transition hover:-translate-y-0.5 hover:shadow-glow">
                  <span className="mb-4 inline-flex size-10 items-center justify-center rounded-xl bg-primary/10 text-primary">
                    <feature.icon className="size-5" />
                  </span>
                  <h3 className="text-sm font-semibold">{feature.title}</h3>
                  <p className="mt-2 text-sm leading-relaxed text-muted-foreground">{feature.text}</p>
                </Card>
              ))}
            </div>
          </div>
        </section>

        <section id="seguranca" className="py-16 sm:py-24">
          <div className="container grid gap-12 lg:grid-cols-[.9fr_1.1fr] lg:items-center">
            <div>
              <Badge variant="outline" className="mb-4">
                <ShieldCheck className="size-3.5" /> Segurança em profundidade
              </Badge>
              <h2 className="text-3xl font-semibold tracking-tight sm:text-4xl">
                Seu extrato não precisa sair do seu dispositivo
              </h2>
              <p className="mt-4 text-muted-foreground">
                O arquivo original de CSV, OFX ou PDF é lido por Web Workers no navegador. Antes de qualquer
                requisição, um motor de redação remove CPF, CNPJ, agência, conta, cartão, chaves Pix, endereço
                e identificadores de contrato.
              </p>
              <div className="mt-6 space-y-3">
                {[
                  "Payload mínimo: data, descrição limpa, valor, parcela, categoria e flag de reembolso.",
                  "Selo de sanitização exibido na pré-visualização antes do envio.",
                  "Rate limiting, bloqueio após 5 tentativas e logs de auditoria pseudonimizados.",
                ].map((item) => (
                  <div key={item} className="flex items-start gap-2.5 text-sm">
                    <CheckCircle2 className="mt-0.5 size-4 shrink-0 text-emerald-500" />
                    <span className="text-muted-foreground">{item}</span>
                  </div>
                ))}
              </div>
              <Button asChild variant="outline" className="mt-7">
                <Link href="/manual#importacao">Ler o manual de importação <ArrowRight className="size-4" /></Link>
              </Button>
            </div>

            <div className="grid gap-3 sm:grid-cols-2">
              {security.map((item) => (
                <Card key={item.title} className="p-5">
                  <item.icon className="mb-3 size-5 text-primary" />
                  <h3 className="text-sm font-semibold">{item.title}</h3>
                  <p className="mt-1.5 text-xs leading-relaxed text-muted-foreground">{item.text}</p>
                </Card>
              ))}
            </div>
          </div>
        </section>

        <section id="fases" className="border-y bg-slate-950 py-16 text-white sm:py-24 dark:bg-slate-950/60">
          <div className="container">
            <div className="mx-auto max-w-2xl text-center">
              <p className="text-xs font-semibold uppercase tracking-[0.2em] text-emerald-300">Motor inteligente</p>
              <h2 className="mt-3 text-3xl font-semibold tracking-tight sm:text-4xl">
                A recomendação certa para cada fase
              </h2>
              <p className="mt-4 text-slate-300">
                O sistema compara o custo efetivo das dívidas com o CDI líquido e decide matematicamente
                onde cada real deve ir.
              </p>
            </div>
            <div className="mt-12 grid gap-4 md:grid-cols-3">
              {[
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
              ].map((item) => (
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
                    {item.active ? <Badge className="bg-emerald-400/15 text-emerald-200">ativa</Badge> : null}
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
                    Pronto para enxergar sua vida financeira com clareza?
                  </h2>
                  <p className="mt-3 text-muted-foreground">
                    Crie sua conta e comece com um template editável — sem CPF, conta ou cartão.
                  </p>
                  {env.demoMode ? (
                    <p className="mt-4 text-xs text-muted-foreground">
                      Conta de demonstração: <code className="rounded bg-muted px-1.5 py-0.5">demo@consultor.finance</code>{" "}
                      · senha <code className="rounded bg-muted px-1.5 py-0.5">Demo@12345</code>
                    </p>
                  ) : null}
                </div>
                <div className="flex w-full flex-col gap-3 sm:w-auto sm:flex-row">
                  <Button asChild size="lg">
                    <Link href="/cadastro">Criar conta gratuita</Link>
                  </Button>
                  <Button asChild size="lg" variant="outline">
                    <Link href="/manual">Ver manual</Link>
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
            Projeto de referência em segurança, LGPD e Docs-as-Code. Nenhum dado pessoal ou bancário real
            é utilizado nos seeds.
          </p>
          <div className="flex items-center gap-4 text-xs text-muted-foreground">
            <Link href="/manual" className="hover:text-foreground">Manual</Link>
            <Link href="/privacidade" className="hover:text-foreground">Privacidade</Link>
            <Link href="/termos" className="hover:text-foreground">Termos</Link>
            <Link href="/login" className="hover:text-foreground">Entrar</Link>
            <ThemeToggle />
          </div>
        </div>
      </footer>
    </div>
  );
}
