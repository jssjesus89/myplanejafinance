import Link from "next/link";
import { redirect } from "next/navigation";
import {
  ArrowRight,
  ArrowUpDown,
  CalendarDays,
  HandCoins,
  Landmark,
  Plus,
  ReceiptText,
  ShieldCheck,
  UploadCloud,
  Wallet,
} from "lucide-react";
import { getAuthenticatedUser } from "@/lib/auth/session";
import {
  getCreditCardStatementForMonth,
  getCreditCardStatementTransactions,
  getCreditCardStatements,
  getDashboardData,
  getPayslipForMonth,
} from "@/lib/repository";
import { monthFullLabel, monthShortLabel } from "@/lib/finance/history";
import type { PeriodDelta } from "@/lib/types";
import { formatBRL, formatPercent, cn, formatDate, monthKey } from "@/lib/utils";
import { Alert } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Progress } from "@/components/ui/progress";
import { CashflowChart } from "@/components/charts/cashflow-chart";
import { DebtCurveChart } from "@/components/charts/debt-curve-chart";
import { CreditCardPanel } from "../cartao/credit-card-panel";
import { BankPeriodFilter, type DashboardView } from "./bank-period-filter";
import { BankTransactionsTable } from "./bank-transactions-table";
import { CategoryDrilldown } from "./category-drilldown";
import { PayslipPanel } from "./payslip-panel";
import { WorkExpensesPanel } from "./work-expenses-panel";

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

const VIEW_SUBTITLES: Record<DashboardView, string> = {
  current: "Conta corrente, cheque especial e movimentações do período selecionado.",
  card: "Cartão de crédito: fatura, ciclo, limites, categorias e compras detalhadas.",
  work: "Despesas de trabalho, reembolsos e prestação de contas do período selecionado.",
  payslip: "Holerite: vencimentos, descontos com base legal trabalhista, FGTS e indicadores.",
};

function deltaText(delta: PeriodDelta) {
  const sign = delta.absolute > 0 ? "+" : delta.absolute < 0 ? "−" : "";
  const absolute = `${sign}${formatBRL(Math.abs(delta.absolute))}`;
  if (delta.percent === null) {
    return delta.absolute === 0 ? "sem variação" : `${absolute} (sem base no mês anterior)`;
  }
  const percentSign = delta.percent > 0 ? "+" : delta.percent < 0 ? "−" : "";
  return `${absolute} (${percentSign}${formatPercent(Math.abs(delta.percent))})`;
}

function deltaTone(delta: PeriodDelta, kind: "income" | "expenses") {
  if (Math.abs(delta.absolute) < 0.005) return "text-muted-foreground";
  const positive = kind === "income" ? delta.absolute > 0 : delta.absolute < 0;
  return positive ? "text-emerald-600 dark:text-emerald-400" : "text-red-600 dark:text-red-400";
}

export default async function DashboardPage({
  searchParams,
}: {
  searchParams?: Promise<{ month?: string; range?: string; days?: string; view?: string; statement?: string }>;
}) {
  const user = await getAuthenticatedUser();
  if (!user) redirect("/login");

  const params = (await searchParams) ?? {};
  const days = Number(params.days);
  const now = new Date();
  const currentMonth = monthKey(now);
  const view: DashboardView =
    params.view === "card" || params.view === "work" || params.view === "payslip"
      ? params.view
      : "current";
  const data = await getDashboardData(user.id, {
    month: params.month,
    range: params.range === "current" || params.range === "last" ? params.range : undefined,
    days: Number.isFinite(days) && days > 0 ? days : undefined,
    now,
  });
  const {
    metrics,
    series,
    debts,
    recurring,
    refundPocket,
    periodSummary,
    period,
    monthHistory,
    isRetroactive,
    historicalBalance,
    periodComparison,
  } = data;
  const checking = data.accounts.find((a) => a.kind === "checking") ?? data.accounts[0];
  const otherDebts = debts.filter((d) => d.kind !== "OVERDRAFT");
  const pending = data.transactions.filter(
    (t) => t.isReimbursable && t.reimbursementStatus === "PENDING",
  );
  const periodPendingReimbursements = data.periodTransactions
    .filter(
      (transaction) =>
        transaction.type === "EXPENSE" &&
        transaction.isReimbursable &&
        transaction.reimbursementStatus === "PENDING",
    )
    .reduce((acc, transaction) => acc + transaction.amount, 0);
  const displayBalance =
    isRetroactive && historicalBalance !== null ? historicalBalance : checking?.balance ?? 0;
  const overdraftUsed = Math.max(0, -displayBalance);
  const overdraftLimit = checking?.overdraftLimit ?? 0;
  const overdraftAvailable = Math.max(0, overdraftLimit - overdraftUsed);
  const phase1 = periodSummary.net <= 0 || metrics.incomeCommitment >= 0.5;
  const overdraftUsage =
    overdraftLimit > 0 ? Math.min(100, (overdraftUsed / overdraftLimit) * 100) : 0;
  const explicitPeriod = Boolean(params.month || params.range === "last");

  let cardPanel: React.ReactNode = null;
  if (view === "card") {
    const statements = await getCreditCardStatements(user.id, 24);
    const statementInList = period.month
      ? statements.find(
          (statement) =>
            statement.referenceMonth === period.month || monthKey(statement.dueDate) === period.month,
        )
      : undefined;
    const matchingMonth =
      statementInList ??
      (period.month && explicitPeriod
        ? await getCreditCardStatementForMonth(user.id, period.month)
        : null);
    const selected = explicitPeriod
      ? matchingMonth ?? null
      : matchingMonth ??
        statements.find((statement) => statement.id === params.statement) ??
        statements[0] ??
        null;
    const transactions = selected
      ? await getCreditCardStatementTransactions(user.id, selected)
      : [];
    const emptyMessage =
      explicitPeriod && period.month && !selected
        ? `Nenhuma fatura de cartão importada para ${monthFullLabel(period.month)}. Navegue por outro mês ou importe a fatura desta competência.`
        : undefined;
    cardPanel = (
      <CreditCardPanel
        statements={statements}
        selected={selected}
        transactions={transactions}
        categories={data.categories}
        emptyMessage={emptyMessage}
        periodMonth={period.month ?? null}
      />
    );
  }

  let payslipPanel: React.ReactNode = null;
  if (view === "payslip") {
    const matching = period.month ? await getPayslipForMonth(user.id, period.month) : null;
    const payslip = explicitPeriod ? matching : matching ?? data.latestPayslip;
    const emptyMessage =
      explicitPeriod && period.month && !payslip
        ? `Nenhum holerite importado para ${monthFullLabel(period.month)}. Navegue pelos meses ou importe o holerite desta competência.`
        : undefined;
    payslipPanel = <PayslipPanel payslip={payslip} emptyMessage={emptyMessage} />;
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-4 lg:flex-row lg:items-end lg:justify-between">
        <div>
          <div className="flex flex-wrap items-center gap-2 text-[11px] font-medium uppercase tracking-[0.18em] text-muted-foreground">
            <CalendarDays className="size-3.5" />
            {period.label}
          </div>
          <h1 className="mt-1 text-2xl font-semibold tracking-tight sm:text-3xl">
            Olá, {user.firstName}
          </h1>
          <p className="mt-1 text-sm text-muted-foreground">{VIEW_SUBTITLES[view]}</p>
        </div>
        <div className="flex flex-col items-start gap-2 lg:items-end">
          <BankPeriodFilter
            months={data.availableMonths}
            period={period}
            view={view}
            monthHistory={monthHistory}
            currentMonth={currentMonth}
          />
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
      </div>

      {isRetroactive && period.month ? (
        <Alert variant="info" data-testid="retroactive-banner">
          <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
            <p>
              Visualizando competência retroativa:{" "}
              <strong data-testid="retroactive-period-label">{monthFullLabel(period.month)}</strong>{" "}
              <span className="text-[11px] opacity-80">({monthShortLabel(period.month)})</span>
            </p>
            <Button
              asChild
              size="sm"
              variant="outline"
              className="shrink-0"
              data-testid="retroactive-back-current"
            >
              <Link href={`/dashboard${view === "current" ? "" : `?view=${view}`}`}>
                Voltar para Mês atual
              </Link>
            </Button>
          </div>
        </Alert>
      ) : null}

      {view === "card" ? cardPanel : null}

      {view === "work" ? (
        <WorkExpensesPanel
          periodTransactions={data.periodTransactions}
          allTransactions={data.transactions}
          refundPocket={refundPocket}
          periodLabel={period.label}
          categories={data.categories}
        />
      ) : null}

      {view === "payslip" ? payslipPanel : null}

      {view === "current" ? (
        <>
          <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-5">
            <MetricCard
              title={isRetroactive ? "Saldo histórico do mês" : "Saldo atualizado do banco"}
              value={formatBRL(displayBalance)}
              hint={
                isRetroactive
                  ? `Saldo acumulado até ${formatDate(`${period.end}T12:00:00`)}`
                  : "Saldo em conta após a última importação"
              }
              icon={Wallet}
              tone={displayBalance >= 0 ? "positive" : "negative"}
              testId="metric-account-balance"
              footer={
                isRetroactive ? (
                  <Badge variant="outline" className="text-[9px]" data-testid="historical-balance-badge">
                    Saldo histórico do mês
                  </Badge>
                ) : undefined
              }
            />
            <MetricCard
              title="Cheque especial utilizado"
              value={formatBRL(overdraftUsed)}
              hint={`${formatPercent(overdraftUsage / 100)} do limite total`}
              icon={Landmark}
              tone={overdraftUsed > 0 ? "negative" : "positive"}
              testId="metric-overdraft-used"
            />
            <MetricCard
              title="Limite disponível"
              value={formatBRL(overdraftAvailable)}
              hint={`Limite total contratado: ${formatBRL(overdraftLimit)}`}
              icon={ShieldCheck}
              tone="positive"
              testId="metric-overdraft-available"
            />
            <MetricCard
              title="Total de entradas"
              value={formatBRL(periodSummary.income)}
              hint={`Entradas no período · ${period.label}`}
              icon={ArrowUpDown}
              tone="positive"
              testId="metric-period-income"
              footer={
                isRetroactive && periodComparison ? (
                  <p className="text-[10px] text-muted-foreground" data-testid="metric-period-income-mom">
                    vs. mês anterior ({monthShortLabel(periodComparison.previousMonth)}):{" "}
                    <strong className={deltaTone(periodComparison.income, "income")}>
                      {deltaText(periodComparison.income)}
                    </strong>
                  </p>
                ) : undefined
              }
            />
            <MetricCard
              title="Total de saídas"
              value={formatBRL(periodSummary.expenses)}
              hint={`Saídas no período · ${period.label}`}
              icon={HandCoins}
              tone={periodSummary.expenses > 0 ? "negative" : "neutral"}
              testId="metric-period-expenses"
              footer={
                <div className="space-y-1">
                  {isRetroactive && periodComparison ? (
                    <p className="text-[10px] text-muted-foreground" data-testid="metric-period-expenses-mom">
                      vs. mês anterior ({monthShortLabel(periodComparison.previousMonth)}):{" "}
                      <strong className={deltaTone(periodComparison.expenses, "expenses")}>
                        {deltaText(periodComparison.expenses)}
                      </strong>
                    </p>
                  ) : null}
                  <p className="text-[10px] text-muted-foreground">
                    A receber (reembolsos): <strong>{formatBRL(periodPendingReimbursements)}</strong>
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
                  <CardDescription>Despesas do período selecionado</CardDescription>
                </div>
                <Badge variant="outline">{period.label}</Badge>
              </CardHeader>
              <CardContent>
                <CategoryDrilldown
                  periodTransactions={data.periodTransactions}
                  periodLabel={period.label}
                  categories={data.categories}
                />
              </CardContent>
            </Card>

            <Card>
              <CardHeader className="flex-row items-start justify-between space-y-0">
                <div>
                  <CardTitle>Receitas vs. despesas</CardTitle>
                  <CardDescription>Fluxo mensal do período · despesas de trabalho destacadas</CardDescription>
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
                      <p className="text-[10px] uppercase tracking-wider text-muted-foreground">
                        {isRetroactive ? "Saldo histórico do mês" : "Saldo em conta"}
                      </p>
                      <p className={cn("text-lg font-semibold", displayBalance < 0 ? "text-red-600 dark:text-red-400" : "text-emerald-600")}>
                        {formatBRL(displayBalance)}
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
                    {formatBRL(Math.abs(Math.min(0, displayBalance)) * 0.08)}/mês em juros.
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
                  <CardTitle>Entradas e saídas do período</CardTitle>
                  <CardDescription>
                    {period.label} · detalhamento com filtros e totais
                  </CardDescription>
                </div>
                <Button asChild size="sm" variant="ghost">
                  <Link href="/transacoes">
                    Ver todos <ArrowRight className="size-3.5" />
                  </Link>
                </Button>
              </CardHeader>
              <CardContent>
                <BankTransactionsTable
                  transactions={data.periodTransactions}
                  categories={data.categories}
                />
              </CardContent>
            </Card>

            <div className="space-y-4">
              {data.latestPayslip ? (
                <Card>
                  <CardHeader className="flex-row items-center justify-between space-y-0 pb-3">
                    <div>
                      <CardTitle className="flex items-center gap-1.5">
                        <ReceiptText className="size-4 text-primary" /> Último holerite
                      </CardTitle>
                      <CardDescription>
                        Competência {data.latestPayslip.referenceLabel ?? data.latestPayslip.referenceMonth}
                        {data.latestPayslip.isProvisional ? " · provisório" : " · definitivo"}
                      </CardDescription>
                    </div>
                    <Badge variant={data.latestPayslip.isProvisional ? "warning" : "success"}>
                      {formatBRL(data.latestPayslip.netTotal)}
                    </Badge>
                  </CardHeader>
                  <CardContent className="space-y-2">
                    <div className="flex items-center justify-between text-xs">
                      <span className="text-muted-foreground">Vencimentos</span>
                      <span className="font-medium">{formatBRL(data.latestPayslip.grossTotal)}</span>
                    </div>
                    <div className="flex items-center justify-between text-xs">
                      <span className="text-muted-foreground">Descontos</span>
                      <span className="font-medium">{formatBRL(data.latestPayslip.deductionsTotal)}</span>
                    </div>
                    <Button asChild variant="outline" size="sm" className="mt-1 w-full">
                      <Link
                        href={
                          isRetroactive && period.month
                            ? `/dashboard?view=payslip&month=${period.month}`
                            : "/dashboard?view=payslip"
                        }
                      >
                        Ver holerite detalhado
                      </Link>
                    </Button>
                  </CardContent>
                </Card>
              ) : null}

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
        </>
      ) : null}
    </div>
  );
}
