import Link from "next/link";
import { ArrowLeft, LockKeyhole, ShieldCheck, Sparkles } from "lucide-react";
import { Logo } from "@/components/logo";
import { ThemeToggle } from "@/components/theme";

export default function AuthLayout({ children }: { children: React.ReactNode }) {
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
            <ShieldCheck className="size-3.5" /> Segurança de nível bancário
          </span>
          <h2 className="mt-5 text-3xl font-semibold leading-tight tracking-tight">
            Sua vida financeira com clareza — e seus dados sob controle.
          </h2>
          <p className="mt-4 text-sm leading-relaxed text-slate-300">
            Validação de e-mail obrigatória, sessão de 15 dias, senha com renovação periódica e
            criptografia AES-256-GCM. Nenhum dado bancário é armazenado.
          </p>

          <div className="mt-8 space-y-4">
            {[
              { icon: LockKeyhole, title: "Cookie HttpOnly + SameSite=Strict", text: "Sessão blindada contra XSS e CSRF." },
              { icon: Sparkles, title: "Importação zero-document", text: "CPF, conta e cartão mascarados no navegador." },
              { icon: ShieldCheck, title: "LGPD por design", text: "Minimização de dados e logs pseudonimizados." },
            ].map((item) => (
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
          © {new Date().getFullYear()} Consultor Financeiro · Projeto de referência em AppSec e LGPD.
        </p>
      </aside>

      <main className="flex flex-col">
        <header className="flex items-center justify-between p-6">
          <Link href="/" className="inline-flex items-center gap-2 text-sm text-muted-foreground transition hover:text-foreground">
            <ArrowLeft className="size-4" /> Voltar ao site
          </Link>
          <div className="flex items-center gap-2">
            <div className="lg:hidden">
              <Logo href="/" />
            </div>
            <ThemeToggle />
          </div>
        </header>

        <div className="flex flex-1 items-center justify-center px-6 pb-12">
          <div className="w-full max-w-md animate-fade-in">{children}</div>
        </div>

        <footer className="px-6 pb-6 text-center text-[11px] text-muted-foreground lg:hidden">
          Segurança por design · LGPD · Docs-as-Code
        </footer>
      </main>
    </div>
  );
}
