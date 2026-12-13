import Link from "next/link";
import { redirect } from "next/navigation";
import {
  ArrowRight,
  ArrowUpDown,
  CalendarDays,
  HandCoins,
  Landmark,
  Plus,
  ShieldCheck,
  TriangleAlert,
  UploadCloud,
  Wallet,
} from "lucide-react";
import { getAuthenticatedUser } from "@/lib/auth/session";
import { getDashboardData } from "@/lib/repository";
import { formatBRL, formatPercent, formatDate, cn } from "@/lib/utils";
import { Alert } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Progress } from "@/components/ui/progress";
import { CategoryChart } from "@/components/charts/category-chart";
import { CashflowChart } from "@/components/charts/cashflow-chart";
import { DebtCurveChart } from "@/components/charts/debt-curve-chart";
import { MonthSelector } from "./month-selector";

export const dynamic = "force-dynamic";

function MetricCard({
  title,
  value,
  hint,
  icon: Icon,
  tone = "neutral",
  footer,
  testId,
}: {
  title: string;
  value: string;
  hint: string;
  icon: React.ElementType;
  tone?: "neutral" | "positive" | "negative" | "warning";
  footer?: React.ReactNode;
  testId?: string;
}) {
  const toneClass =
    tone === "positive"
      ? "text-emerald-600 dark:text-emerald-400"
      : tone === "negative"
        ? "text-red-600 dark:text-red-400"
        : tone === "warning"
          ? "text-amber-600 dark:text-amber-400"
          : "text-foreground";

  return (
    <Card className="p-5" data-testid={testId}>
      <div className="flex items-start justify-between gap-2">
        <p className="text-[11px] font-medium uppercase tracking-wider text-muted-foreground">{title}</p>
        <span className="flex size-8 items-center justify-center rounded-lg bg-muted text-muted-foreground">
          <Icon className="size-4" />
        </span>
      </div>
      <p className={cn("mt-3 text-[22px] font-semibold leading-tight tracking-tight", toneClass)}>{value}</p>
      <p className="mt-1 text-[11px] leading-relaxed text-muted-foreground">{hint}</p>
      {footer ? <div className="mt-3">{footer}</div> : null}
    </Card>
  );
}

export default async function DashboardPage({
  searchParams,
}: {
  searchParams?: Promise<{ month?: string }>;
}) {
  const user = await getAuthenticatedUser();
  if (!user) redirect("/login");

  const params = (await searchParams) ?? {};
  const data = await getDashboardData(user.id, { month: params.month });
  const { metrics, series, debts, recurring, refundPocket } = data;
  const checking = data.accounts.find((a) => a.kind === "checking") ?? data.accounts[0];
  const otherDebts = debts.filter((d) => d.kind !== "OVERDRAFT");
  const pending = data.transactions.filter(
    (t) => t.isReimbursable && t.reimbursementStatus === "PENDING",
  );
  const phase1 = metrics.freeCashFlow <= 0 || metrics.incomeCommitment >= 0.5;
  const overdraftUsage =
    checking?.overdraftLimit && checking.balance < 0
      ? Math.min(100, (Math.abs(checking.balance) / checking.overdraftLimit) * 100)
      : 0;
  const referenceLabel = new Intl.DateTimeFormat("pt-BR", {
    month: "long",
    year: "numeric",
  }).format(new Date(`${data.referenceMonth}-01T12:00:00`));

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <div className="flex items-center gap-2 text-[11px] font-medium uppercase tracking-[0.18em] text-muted-foreground">
            <CalendarDays className="size-3.5" />
            <MonthSelector months={data.availableMonths} value={data.referenceMonth} />
          </div>
          <h1 className="mt-1 text-2xl font-semibold tracking-tight sm:text-3xl">
            Olá, {user.firstName}
          </h1>
          <p className="mt-1 text-sm text-muted-foreground">
            Sua posição financeira consolidada e as prioridades do mês.
          </p>
        </div>
        <div className="flex gap-2">
          <Button asChild variant="outline">
            <Link href="/importar">
              <UploadCloud className="size-4" /> Importar
            </Link>
          </Button>
          <Button asChild>
            <Link href="/transacoes?new=1">
              <Plus className="size-4" /> Novo lançamento
            </Link>
          </Button>
        </div>
      </div>

      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-5">
        <MetricCard
          title="Saldo líquido real"
          value={formatBRL(metrics.netWorth)}
          hint="Conta + cofre + investimentos − dívidas ativas"
          icon={Wallet}
          tone={metrics.netWorth >= 0 ? "positive" : "negative"}
          testId="metric-net-worth"
        />
        <MetricCard
          title="Saldo devedor total"
          value={formatBRL(metrics.totalDebt)}
          hint={`Cheque especial + ${otherDebts.length} contratos ativos`}
          icon={Landmark}
          tone="negative"
          testId="metric-total-debt"
        />
        <MetricCard
          title="A receber (reembolsos)"
          value={formatBRL(metrics.reimbursementsPending)}
          hint={`${pending.length} lançamento(s) corporativo(s) pendente(s)`}
          icon={HandCoins}
          tone="positive"
          testId="metric-reimbursements"
        />
        <MetricCard
          title="Fluxo de caixa livre"
          value={formatBRL(metrics.freeCashFlow)}
          hint={`Receitas ${formatBRL(metrics.monthlyIncome)} − despesas ${formatBRL(metrics.monthlyExpenses)}`}
          icon={ArrowUpDown}
          tone={metrics.freeCashFlow >= 0 ? "positive" : "negative"}
          testId="metric-free-cash-flow"
        />
        <MetricCard
          title="Comprometimento de renda"
          value={formatPercent(metrics.incomeCommitment)}
          hint="Parcelas + recorrentes sobre a renda mensal"
          icon={TriangleAlert}
          tone={metrics.incomeCommitment >= 0.5 ? "warning" : "positive"}
          testId="metric-commitment"
          footer={
            <div className="space-y-1.5">
              <Progress
                value={Math.min(100, metrics.incomeCommitment * 100)}
                indicatorClassName={
                  metrics.incomeCommitment >= 0.5
                    ? "bg-amber-500"
                    : metrics.incomeCommitment >= 0.35
                      ? "bg-yellow-500"
                      : "bg-emerald-500"
                }
              />
              <p className="text-[10px] text-muted-foreground">
                {metrics.incomeCommitment >= 0.5 ? "Acima do limite saudável (50%)" : "Dentro da faixa saudável"}
              </p>
            </div>
          }
        />
      </div>

      {phase1 ? (
        <Alert variant="warning" title="Fase 1 — saneamento prioritário">
          <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
            <p>
              Seu fluxo livre está negativo ou o comprometimento de renda passou de 50%. O custo do
              cheque especial (~8% a.m.) e do consignado supera o CDI líquido: amortizar dívida é o
              melhor “investimento” agora.
            </p>
            <Button asChild size="sm" variant="outline" className="shrink-0">
              <Link href="/investimentos">
                Ver plano <ArrowRight className="size-3.5" />
              </Link>
            </Button>
          </div>
        </Alert>
      ) : (
        <Alert variant="success" title="Fluxo positivo">
          Avalie a Fase 2: completar a reserva de emergência com liquidez diária antes de diversificar.
        </Alert>
      )}

      <div className="grid gap-4 lg:grid-cols-[.95fr_1.55fr]">
        <Card>
          <CardHeader className="flex-row items-start justify-between space-y-0">
            <div>
              <CardTitle>Gastos por categoria</CardTitle>
              <CardDescription>Despesas do mês selecionado</CardDescription>
            </div>
            <Badge variant="outline">{referenceLabel}</Badge>
          </CardHeader>
          <CardContent>
            <CategoryChart data={series.byCategory} />
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="flex-row items-start justify-between space-y-0">
            <div>
              <CardTitle>Receitas vs. despesas</CardTitle>
              <CardDescription>Últimos 6 meses · despesas de trabalho destacadas</CardDescription>
            </div>
            <Badge variant="outline">
              <ShieldCheck className="size-3" /> dados anonimizados
            </Badge>
          </CardHeader>
          <CardContent>
            <CashflowChart data={series.cashflow} />
          </CardContent>
        </Card>
      </div>

      <div className="grid gap-4 lg:grid-cols-[1.55fr_.95fr]">
        <Card>
          <CardHeader className="flex-row items-start justify-between space-y-0">
            <div>
              <CardTitle>Curva de redução de dívidas</CardTitle>
              <CardDescription>
                Projeção de 36 meses · cenário acelerado com R$ 500/mês adicionais
              </CardDescription>
            </div>
            <Button asChild size="sm" variant="ghost">
              <Link href="/simulador">
                Simular <ArrowRight className="size-3.5" />
              </Link>
            </Button>
          </CardHeader>
          <CardContent>
            <DebtCurveChart data={series.debtCurve} />
          </CardContent>
        </Card>

        <div className="space-y-4">
          <Card>
            <CardHeader className="pb-3">
              <CardTitle>Cheque especial</CardTitle>
              <CardDescription>Alerta de juros rotativos ~8% a.m.</CardDescription>
            </CardHeader>
            <CardContent className="space-y-3">
              <div className="flex items-end justify-between">
                <div>
                  <p className="text-[10px] uppercase tracking-wider text-muted-foreground">Saldo em conta</p>
                  <p className={cn("text-lg font-semibold", (checking?.balance ?? 0) < 0 ? "text-red-600 dark:text-red-400" : "text-emerald-600")}>
                    {formatBRL(checking?.balance ?? 0)}
                  </p>
                </div>
                <p className="text-[10px] text-muted-foreground">
                  Limite {formatBRL(checking?.overdraftLimit ?? 0)}
                </p>
              </div>
              <Progress
                value={overdraftUsage}
                indicatorClassName={overdraftUsage > 70 ? "bg-red-500" : overdraftUsage > 40 ? "bg-amber-500" : "bg-emerald-500"}
              />
              <p className="text-[10px] text-muted-foreground">
                {formatPercent(overdraftUsage / 100)} do limite utilizado · custo aproximado de{" "}
                {formatBRL(Math.abs(Math.min(0, checking?.balance ?? 0)) * 0.08)}/mês em juros.
              </p>
            </CardContent>
          </Card>

          <Card>
            <CardHeader className="flex-row items-center justify-between space-y-0 pb-3">
              <div>
                <CardTitle>Contratos ativos</CardTitle>
                <CardDescription>Saldo de quitação</CardDescription>
              </div>
              <Badge variant="destructive">{otherDebts.length}</Badge>
            </CardHeader>
            <CardContent className="space-y-3.5">
              {otherDebts.map((debt) => {
                const progress =
                  debt.totalInstallments && debt.totalInstallments > 0
                    ? (debt.paidInstallments / debt.totalInstallments) * 100
                    : 0;
                return (
                  <div key={debt.id} className="space-y-1.5">
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <p className="truncate text-xs font-medium">{debt.name}</p>
                        <p className="text-[10px] text-muted-foreground">
                          {formatPercent(debt.monthlyRate)} a.m.
                          {debt.totalInstallments
                            ? ` · ${debt.paidInstallments}/${debt.totalInstallments} parcelas`
                            : " · fatura aberta"}
                        </p>
                      </div>
                      <p className="shrink-0 text-xs font-semibold">
                        {formatBRL(debt.payoffBalance ?? debt.outstandingBalance)}
                      </p>
                    </div>
                    {debt.totalInstallments ? <Progress value={progress} className="h-1.5" /> : null}
                  </div>
                );
              })}
            </CardContent>
          </Card>
        </div>
      </div>

      <div className="grid gap-4 lg:grid-cols-[1.55fr_.95fr]">
        <Card>
          <CardHeader className="flex-row items-center justify-between space-y-0">
            <div>
              <CardTitle>Lançamentos recentes</CardTitle>
              <CardDescription>Últimos registros do template editável</CardDescription>
            </div>
            <Button asChild size="sm" variant="ghost">
              <Link href="/transacoes">
                Ver todos <ArrowRight className="size-3.5" />
              </Link>
            </Button>
          </CardHeader>
          <CardContent>
            <div className="scroll-thin -mx-2 overflow-x-auto">
              <table className="w-full min-w-[560px] text-left text-xs">
                <thead>
                  <tr className="border-b text-[10px] uppercase tracking-wider text-muted-foreground">
                    <th className="px-2 py-2 font-medium">Data</th>
                    <th className="px-2 py-2 font-medium">Descrição</th>
                    <th className="px-2 py-2 font-medium">Categoria</th>
                    <th className="px-2 py-2 text-right font-medium">Valor</th>
                    <th className="px-2 py-2 font-medium">Status</th>
                  </tr>
                </thead>
                <tbody>
                  {data.transactions.slice(0, 7).map((tx) => (
                    <tr key={tx.id} className="border-b border-border/60 last:border-0">
                      <td className="whitespace-nowrap px-2 py-2.5 text-muted-foreground">{formatDate(tx.occurredAt)}</td>
                      <td className="max-w-[220px] truncate px-2 py-2.5 font-medium">{tx.description}</td>
                      <td className="whitespace-nowrap px-2 py-2.5">
                        <span className="inline-flex items-center gap-1.5 text-muted-foreground">
                          <span
                            className="size-2 rounded-full"
                            style={{ backgroundColor: tx.category?.color ?? "#94a3b8" }}
                          />
                          {tx.category?.name ?? "Sem categoria"}
                        </span>
                      </td>
                      <td
                        className={cn(
                          "whitespace-nowrap px-2 py-2.5 text-right font-semibold",
                          tx.type === "INCOME" ? "text-emerald-600 dark:text-emerald-400" : "text-foreground",
                        )}
                      >
                        {tx.type === "INCOME" ? "+" : "−"} {formatBRL(tx.amount)}
                      </td>
                      <td className="whitespace-nowrap px-2 py-2.5">
                        {tx.isReimbursable ? (
                          <Badge variant={tx.reimbursementStatus === "PENDING" ? "warning" : "success"} className="text-[9px]">
                            {tx.reimbursementStatus === "PENDING" ? "reembolsável" : "recebido"}
                          </Badge>
                        ) : (
                          <span className="text-[10px] text-muted-foreground">—</span>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </CardContent>
        </Card>

        <div className="space-y-4">
          <Card>
            <CardHeader className="flex-row items-center justify-between space-y-0 pb-3">
              <div>
                <CardTitle>Despesas recorrentes</CardTitle>
                <CardDescription>Alertas de corte</CardDescription>
              </div>
              <Badge variant="warning">
                {formatBRL(recurring.reduce((acc, r) => acc + r.amount, 0))}/mês
              </Badge>
            </CardHeader>
            <CardContent className="space-y-3">
              {recurring.map((item) => (
                <div key={item.id} className="flex items-center justify-between gap-2 rounded-lg border bg-muted/30 px-3 py-2.5">
                  <div>
                    <p className="text-xs font-medium">{item.name}</p>
                    <p className="text-[10px] text-muted-foreground">
                      {item.alertLevel === "cut" ? "Candidata a corte" : "Revisar necessidade"}
                    </p>
                  </div>
                  <div className="text-right">
                    <p className="text-xs font-semibold">{formatBRL(item.amount)}</p>
                    <Badge variant={item.alertLevel === "cut" ? "destructive" : "warning"} className="mt-0.5 text-[9px]">
                      {item.alertLevel}
                    </Badge>
                  </div>
                </div>
              ))}
            </CardContent>
          </Card>

          <Card>
            <CardHeader className="flex-row items-center justify-between space-y-0 pb-3">
              <div>
                <CardTitle>Reembolsos pendentes</CardTitle>
                <CardDescription>Cofre blindado</CardDescription>
              </div>
              <Badge variant="success">{formatBRL(refundPocket)}</Badge>
            </CardHeader>
            <CardContent className="space-y-2.5">
              {pending.slice(0, 4).map((tx) => (
                <div key={tx.id} className="flex items-center justify-between gap-2 text-xs">
                  <span className="min-w-0 truncate text-muted-foreground">{tx.description}</span>
                  <span className="shrink-0 font-medium">{formatBRL(tx.amount)}</span>
                </div>
              ))}
              {pending.length === 0 ? (
                <p className="text-xs text-muted-foreground">Nenhum reembolso pendente.</p>
              ) : null}
              <Button asChild variant="outline" size="sm" className="mt-1 w-full">
                <Link href="/reembolsos">Gerenciar reembolsos</Link>
              </Button>
            </CardContent>
          </Card>
        </div>
      </div>
    </div>
  );
}
