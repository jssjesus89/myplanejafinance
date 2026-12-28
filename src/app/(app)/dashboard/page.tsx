import Link from "next/link";
import { redirect } from "next/navigation";
import {
  ArrowRight,
  ArrowUpDown,
  BarChart3,
  CalendarDays,
  HandCoins,
  Landmark,
  Plus,
  ReceiptText,
  Scale,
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
  hasRecentLoginFailuresBeforeCurrent,
} from "@/lib/repository";
import { AmountValue, MoneyColorLegend } from "@/components/ui/amount-value";
import {
  PrivacyDeltaText,
  PrivacyTemplate,
  PrivateMoney,
} from "@/components/privacy/private-text";
import {
  buildAccountsConsolidatedReport,
  fromCents,
} from "@/lib/accounts/consolidated";
import {
  buildDashboardDrilldown,
  buildResultComparison,
  parseDashboardDrilldownKey,
} from "@/lib/finance/dashboard-drilldown";
import { getServerLocale } from "@/lib/i18n/server";
import { getMessages } from "@/lib/i18n/messages";
import {
  formatDateForLocale,
  formatPercentForLocale,
  monthFullLabelForLocale,
  monthShortLabelForLocale,
  periodLabelForLocale,
  translate,
  type MessageKey,
} from "@/lib/i18n";
import type { PeriodDelta } from "@/lib/types";
import { monthKey } from "@/lib/utils";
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
import { ConsolidatedAccountsCard } from "./consolidated-accounts-card";
import { CategoryDrilldown } from "./category-drilldown";
import { PayslipPanel } from "./payslip-panel";
import { WorkExpensesPanel } from "./work-expenses-panel";
import { LoginSecurityBanner } from "./login-security-banner";
import { DashboardDrilldownProvider } from "./drilldown/dashboard-drilldown-provider";
import { DashboardDrilldownDrawer } from "./drilldown/dashboard-drilldown-drawer";
import { DrilldownMetricCard } from "./drilldown/drilldown-metric-card";
import { DuplicatesBanner } from "@/components/transactions/duplicates-banner";

export const dynamic = "force-dynamic";

function deltaTone(delta: PeriodDelta, kind: "income" | "expenses") {
  if (Math.abs(delta.absolute) < 0.005) return "text-muted-foreground";
  const positive = kind === "income" ? delta.absolute > 0 : delta.absolute < 0;
  return positive ? "text-emerald-700 dark:text-emerald-400" : "text-rose-700 dark:text-rose-400";
}

export default async function DashboardPage({
  searchParams,
}: {
  searchParams?: Promise<{
    month?: string;
    range?: string;
    days?: string;
    view?: string;
    statement?: string;
    account?: string;
    detalhe?: string;
  }>;
}) {
  const user = await getAuthenticatedUser();
  if (!user) redirect("/login");

  const locale = await getServerLocale();
  const messages = getMessages(locale);
  const t = (key: MessageKey, vars?: Record<string, string | number>) => translate(messages, key, vars);
  const percent = (value: number, digits = 1) => formatPercentForLocale(value, locale, digits);
  const localDate = (value: string | Date) => formatDateForLocale(value, locale);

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
    account: params.account && params.account !== "all" ? params.account : null,
  });
  const {
    metrics,
    series,
    debts,
    recurring,
    refundPocket,
    period,
    monthHistory,
    isRetroactive,
    periodComparison,
    accountsConsolidated,
    selectedAccountId,
  } = data;
  const initialDetail = parseDashboardDrilldownKey(params.detalhe);
  const initialQuery: Record<string, string> = {};
  for (const key of ["account", "month", "range", "days", "view", "statement"] as const) {
    const value = params[key];
    if (typeof value === "string" && value) initialQuery[key] = value;
  }
  const otherDebts = debts.filter((d) => d.kind !== "OVERDRAFT");
  const pending = data.transactions.filter(
    (t) => t.isReimbursable && t.reimbursementStatus === "PENDING",
  );
  const explicitPeriod = Boolean(params.month || params.range === "last");
  const periodLabelLocalized = periodLabelForLocale(period, locale) || period.label;

  // Fonte única em centavos: cards, demonstrativo e Drawers leem o mesmo dataset.
  const consolidatedReport =
    accountsConsolidated ?? buildAccountsConsolidatedReport(data.accounts);
  const drilldown = buildDashboardDrilldown({
    report: consolidatedReport,
    transactions: data.periodTransactions,
    categories: data.categories,
    periodLabel: periodLabelLocalized,
    isRetroactive,
  });
  const totals = drilldown.totals;
  const displayBalance = fromCents(totals.totalBalanceCents);
  const positiveBalances = fromCents(totals.totalPositiveCents);
  const overdraftUsed = fromCents(totals.totalOverdraftUsedCents);
  const overdraftLimit = fromCents(totals.totalOverdraftLimitCents);
  const overdraftAvailable = fromCents(totals.totalOverdraftAvailableCents);
  const totalIncome = fromCents(totals.totalIncomeCents);
  const totalExpenses = fromCents(totals.totalExpensesCents);
  const receivable = fromCents(totals.receivableCents);
  const periodResult = fromCents(totals.resultCents);
  const overdraftUsageRatio =
    totals.totalOverdraftLimitCents > 0
      ? totals.totalOverdraftUsedCents / totals.totalOverdraftLimitCents
      : 0;
  const overdraftUsage = Math.min(100, overdraftUsageRatio * 100);
  const resultComparison = buildResultComparison(periodComparison);
  const resultDelta: PeriodDelta | null = resultComparison
    ? {
        previous: fromCents(resultComparison.previousCents),
        absolute: fromCents(resultComparison.absoluteCents),
        percent: resultComparison.percent,
      }
    : null;
  const phase1 = periodResult <= 0 || metrics.incomeCommitment >= 0.5;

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
        ? t("card.emptyMessageMonth", { month: monthFullLabelForLocale(period.month, locale) })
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
        ? t("payslip.emptyCompetenceMessage", { month: monthFullLabelForLocale(period.month, locale) })
        : undefined;
    payslipPanel = <PayslipPanel payslip={payslip} emptyMessage={emptyMessage} />;
  }

  const hasLoginFailuresAlert = await hasRecentLoginFailuresBeforeCurrent(user.id);

  return (
    <div className="space-y-6">
      <LoginSecurityBanner show={hasLoginFailuresAlert} />
      <div className="flex flex-col gap-4 lg:flex-row lg:items-end lg:justify-between">
        <div>
          <div className="flex flex-wrap items-center gap-2 text-[11px] font-medium uppercase tracking-[0.18em] text-muted-foreground">
            <CalendarDays className="size-3.5" />
            {periodLabelLocalized}
          </div>
          <h1 className="mt-1 text-2xl font-semibold tracking-tight sm:text-3xl">
            {t("dashboard.greeting", { name: user.firstName })}
          </h1>
          <p className="mt-1 text-sm text-muted-foreground">{t(`dashboard.subtitle.${view}` as MessageKey)}</p>
        </div>
        <div className="flex flex-col items-start gap-2 lg:items-end">
          <BankPeriodFilter
            months={data.availableMonths}
            period={period}
            view={view}
            monthHistory={monthHistory}
            currentMonth={currentMonth}
            accounts={data.accounts}
            selectedAccountId={selectedAccountId ?? null}
            accountParam={
              params.account === "all" ? "all" : selectedAccountId ?? undefined
            }
            detailParam={initialDetail ?? undefined}
          />
          <div className="flex flex-wrap gap-2">
            <Button asChild variant="ghost" className="text-muted-foreground" data-testid="dashboard-bi-link">
              <Link href="/laboratorio#bi-studio">
                <BarChart3 className="size-4" /> {t("dashboard.biPanel")}
              </Link>
            </Button>
            <Button asChild variant="outline">
              <Link href="/importar">
                <UploadCloud className="size-4" /> {t("dashboard.import")}
              </Link>
            </Button>
            <Button asChild>
              <Link href="/transacoes?new=1">
                <Plus className="size-4" /> {t("dashboard.newTransaction")}
              </Link>
            </Button>
          </div>
        </div>
      </div>

      {isRetroactive && period.month ? (
        <Alert variant="info" data-testid="retroactive-banner">
          <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
            <p>
              {t("dashboard.retroactiveBanner")}{" "}
              <strong data-testid="retroactive-period-label">{monthFullLabelForLocale(period.month, locale)}</strong>{" "}
              <span className="text-[11px] opacity-80">({monthShortLabelForLocale(period.month, locale)})</span>
            </p>
            <Button
              asChild
              size="sm"
              variant="outline"
              className="shrink-0"
              data-testid="retroactive-back-current"
            >
              <Link href={`/dashboard${view === "current" ? "" : `?view=${view}`}`}>
                {t("dashboard.backToCurrent")}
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
          periodLabel={periodLabelLocalized}
          categories={data.categories}
        />
      ) : null}

      {view === "payslip" ? payslipPanel : null}

      {view === "current" ? (
        <>
          <DuplicatesBanner variant="dashboard" />
          <DashboardDrilldownProvider
            dataset={drilldown}
            initialDetail={initialDetail}
            initialQuery={initialQuery}
            periodComparison={periodComparison}
          >
            <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
              <DrilldownMetricCard
                detail="saldo-consolidado"
                title={t("dashboard.metric.consolidatedBalance")}
                amount={{ value: displayBalance, mode: "signed", showSign: true }}
                hint={
                  isRetroactive
                    ? t("dashboard.metric.balanceHistoricalHint", { date: localDate(`${period.end}T12:00:00`) })
                    : t("dashboard.metric.consolidatedBalanceHint", {
                        count: totals.accountCount,
                      })
                }
                icon={<Wallet className="size-4" aria-hidden="true" />}
                tone={displayBalance >= 0 ? "positive" : "negative"}
                testId="metric-account-balance"
                footer={
                  isRetroactive ? (
                    <span
                      className="inline-flex items-center rounded-full border px-2.5 py-0.5 text-[9px] font-medium text-foreground"
                      data-testid="historical-balance-badge"
                    >
                      {t("dashboard.metric.historicalBadge")}
                    </span>
                  ) : undefined
                }
              />
              <DrilldownMetricCard
                detail="saldos-positivos"
                title={t("dashboard.metric.positiveBalances")}
                amount={{ value: positiveBalances, mode: "signed", showSign: true }}
                hint={t("dashboard.metric.positiveBalancesHint")}
                icon={<Wallet className="size-4" aria-hidden="true" />}
                tone={positiveBalances > 0 ? "positive" : "neutral"}
                testId="metric-positive-balances"
              />
              <DrilldownMetricCard
                detail="cheque-especial"
                title={t("dashboard.metric.overdraftUsedTotal")}
                amount={{ value: overdraftUsed, mode: "debt", showSign: true }}
                hint={
                  <PrivacyTemplate
                    messageKey="dashboard.metric.overdraftHint"
                    vars={{ percent: { kind: "percentRatio", value: overdraftUsageRatio, digits: 1 } }}
                  />
                }
                icon={<Landmark className="size-4" aria-hidden="true" />}
                tone={overdraftUsed > 0 ? "negative" : "positive"}
                testId="metric-overdraft-used"
              />
              <DrilldownMetricCard
                detail="limite-total"
                title={t("dashboard.metric.overdraftLimitTotal")}
                amount={{ value: overdraftLimit, mode: "signed", showSign: false }}
                hint={t("dashboard.metric.overdraftLimitHint")}
                icon={<ShieldCheck className="size-4" aria-hidden="true" />}
                tone={overdraftLimit > 0 ? "positive" : "neutral"}
                testId="metric-overdraft-limit"
              />
              <DrilldownMetricCard
                detail="limite-disponivel"
                title={t("dashboard.metric.limitAvailableTotal")}
                amount={{ value: overdraftAvailable, mode: "signed", showSign: true }}
                hint={
                  <PrivacyTemplate
                    messageKey="dashboard.metric.limitHint"
                    vars={{ value: { kind: "money", value: overdraftLimit } }}
                  />
                }
                icon={<ShieldCheck className="size-4" aria-hidden="true" />}
                tone="positive"
                testId="metric-overdraft-available"
              />
              <DrilldownMetricCard
                detail="entradas"
                title={t("dashboard.metric.totalIncome")}
                amount={{ value: totalIncome, transactionType: "INCOME", showSign: true }}
                hint={t("dashboard.metric.incomeHint", { period: periodLabelLocalized })}
                icon={<ArrowUpDown className="size-4" aria-hidden="true" />}
                tone="positive"
                testId="metric-period-income"
                footer={
                  isRetroactive && periodComparison ? (
                    <span
                      className="block text-[10px] text-muted-foreground"
                      data-testid="metric-period-income-mom"
                    >
                      {t("dashboard.metric.mom", { month: monthShortLabelForLocale(periodComparison.previousMonth, locale) })}{" "}
                      <strong className={deltaTone(periodComparison.income, "income")}>
                        <PrivacyDeltaText delta={periodComparison.income} kind="income" />
                      </strong>
                    </span>
                  ) : undefined
                }
              />
              <DrilldownMetricCard
                detail="saidas"
                title={t("dashboard.metric.totalExpenses")}
                amount={{ value: totalExpenses, transactionType: "EXPENSE", showSign: true }}
                hint={t("dashboard.metric.expensesHint", { period: periodLabelLocalized })}
                icon={<HandCoins className="size-4" aria-hidden="true" />}
                tone={totalExpenses > 0 ? "negative" : "neutral"}
                testId="metric-period-expenses"
                footer={
                  <span className="block space-y-1">
                    {isRetroactive && periodComparison ? (
                      <span
                        className="block text-[10px] text-muted-foreground"
                        data-testid="metric-period-expenses-mom"
                      >
                        {t("dashboard.metric.mom", { month: monthShortLabelForLocale(periodComparison.previousMonth, locale) })}{" "}
                        <strong className={deltaTone(periodComparison.expenses, "expenses")}>
                          <PrivacyDeltaText delta={periodComparison.expenses} kind="expenses" />
                        </strong>
                      </span>
                    ) : null}
                    <span className="block text-[10px] text-muted-foreground">
                      {t("dashboard.metric.receivable")}{" "}
                      <strong>
                        <PrivateMoney value={receivable} transactionType="EXPENSE" />
                      </strong>
                    </span>
                  </span>
                }
              />
              <DrilldownMetricCard
                detail="resultado-periodo"
                title={t("dashboard.metric.periodResult")}
                amount={{ value: periodResult, mode: "signed", showSign: true }}
                hint={t("dashboard.metric.periodResultHint")}
                icon={<Scale className="size-4" aria-hidden="true" />}
                tone={periodResult > 0 ? "positive" : periodResult < 0 ? "negative" : "neutral"}
                testId="metric-period-result"
                footer={
                  resultDelta && periodComparison ? (
                    <span
                      className="block text-[10px] text-muted-foreground"
                      data-testid="metric-period-result-mom"
                    >
                      {t("dashboard.metric.mom", { month: monthShortLabelForLocale(periodComparison.previousMonth, locale) })}{" "}
                      <strong className={deltaTone(resultDelta, "income")}>
                        <PrivacyDeltaText delta={resultDelta} kind="income" />
                      </strong>
                    </span>
                  ) : undefined
                }
              />
            </div>

            <ConsolidatedAccountsCard
              report={consolidatedReport}
              periodLabel={periodLabelLocalized}
              isRetroactive={isRetroactive}
            />
            <DashboardDrilldownDrawer />
          </DashboardDrilldownProvider>

          {phase1 ? (
            <Alert variant="warning" title={t("dashboard.phase1.title")}>
              <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
                <p>
                  {t("dashboard.phase1.text")}
                </p>
                <Button asChild size="sm" variant="outline" className="shrink-0">
                  <Link href="/investimentos">
                    {t("dashboard.phase1.cta")} <ArrowRight className="size-3.5" />
                  </Link>
                </Button>
              </div>
            </Alert>
          ) : (
            <Alert variant="success" title={t("dashboard.phase2.title")}>
              {t("dashboard.phase2.text")}
            </Alert>
          )}

          <div className="grid gap-4 lg:grid-cols-[.95fr_1.55fr]">
            <Card>
              <CardHeader className="flex-row items-start justify-between space-y-0">
                <div>
                  <CardTitle>{t("dashboard.chart.spendingTitle")}</CardTitle>
                  <CardDescription>{t("dashboard.chart.spendingDesc")}</CardDescription>
                </div>
                <Badge variant="outline">{periodLabelLocalized}</Badge>
              </CardHeader>
              <CardContent>
                <CategoryDrilldown
                  periodTransactions={data.periodTransactions}
                  periodLabel={periodLabelLocalized}
                  categories={data.categories}
                  periodMonth={period.month ?? period.end.slice(0, 7)}
                  accountAliases={Object.fromEntries(
                    consolidatedReport.accounts.map((account) => [account.id, account.displayAlias]),
                  )}
                />
              </CardContent>
            </Card>

            <Card>
              <CardHeader className="flex-row items-start justify-between space-y-0">
                <div>
                  <CardTitle>{t("dashboard.chart.cashflowTitle")}</CardTitle>
                  <CardDescription>{t("dashboard.chart.cashflowDesc")}</CardDescription>
                </div>
                <Badge variant="outline">
                  <ShieldCheck className="size-3" /> {t("dashboard.chart.anonymized")}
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
                  <CardTitle>{t("dashboard.chart.debtTitle")}</CardTitle>
                  <CardDescription>
                    {t("dashboard.chart.debtDesc")}
                  </CardDescription>
                </div>
                <Button asChild size="sm" variant="ghost">
                  <Link href="/simulador">
                    {t("dashboard.chart.simulate")} <ArrowRight className="size-3.5" />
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
                  <CardTitle>{t("dashboard.overdraft.title")}</CardTitle>
                  <CardDescription>{t("dashboard.overdraft.desc")}</CardDescription>
                </CardHeader>
                <CardContent className="space-y-3">
                  <div className="flex items-end justify-between">
                    <div>
                      <p className="text-[10px] uppercase tracking-wider text-muted-foreground">
                        {isRetroactive ? t("dashboard.overdraft.balanceHistorical") : t("dashboard.overdraft.balance")}
                      </p>
                      <AmountValue value={displayBalance} mode="signed" showSign={false} className="text-lg" />
                    </div>
                    <p className="text-[10px] text-muted-foreground">
                      <PrivacyTemplate
                        messageKey="dashboard.overdraft.limit"
                        vars={{ value: { kind: "money", value: overdraftLimit } }}
                      />
                    </p>
                  </div>
                  <Progress
                    value={overdraftUsage}
                    indicatorClassName={overdraftUsage > 70 ? "bg-red-500" : overdraftUsage > 40 ? "bg-amber-500" : "bg-emerald-500"}
                  />
                  <p className="text-[10px] text-muted-foreground">
                    <PrivacyTemplate
                      messageKey="dashboard.overdraft.note"
                      vars={{
                        percent: { kind: "percentRatio", value: overdraftUsage / 100, digits: 0 },
                        cost: {
                          kind: "money",
                          value: Math.abs(Math.min(0, displayBalance)) * 0.08,
                        },
                      }}
                    />
                  </p>
                </CardContent>
              </Card>

              <Card>
                <CardHeader className="flex-row items-center justify-between space-y-0 pb-3">
                  <div>
                    <CardTitle>{t("dashboard.contracts.title")}</CardTitle>
                    <CardDescription>{t("dashboard.contracts.desc")}</CardDescription>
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
                              {percent(debt.monthlyRate)} a.m.
                              {debt.totalInstallments
                                ? ` · ${t("dashboard.contracts.installments", { paid: debt.paidInstallments, total: debt.totalInstallments })}`
                                : ` · ${t("dashboard.contracts.openInvoice")}`}
                            </p>
                          </div>
                          <p className="shrink-0 text-xs font-semibold">
                            <AmountValue value={debt.payoffBalance ?? debt.outstandingBalance} mode="debt" className="text-xs" />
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
                  <CardTitle>{t("dashboard.entries.title")}</CardTitle>
                  <CardDescription>
                    {t("dashboard.entries.desc", { period: periodLabelLocalized })}
                  </CardDescription>
                </div>
                <Button asChild size="sm" variant="ghost">
                  <Link href="/transacoes">
                    {t("dashboard.entries.viewAll")} <ArrowRight className="size-3.5" />
                  </Link>
                </Button>
              </CardHeader>
              <CardContent>
                <MoneyColorLegend className="mb-2" testId="dashboard-money-legend" />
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
                        <ReceiptText className="size-4 text-primary" /> {t("dashboard.latestPayslip.title")}
                      </CardTitle>
                      <CardDescription>
                        {t("dashboard.latestPayslip.competence", { label: data.latestPayslip.referenceLabel ?? data.latestPayslip.referenceMonth })}
                        {data.latestPayslip.isProvisional ? ` · ${t("payslipStatus.provisional")}` : ` · ${t("payslipStatus.definitive")}`}
                      </CardDescription>
                    </div>
                    <Badge variant={data.latestPayslip.isProvisional ? "warning" : "success"}>
                      <PrivateMoney value={data.latestPayslip.netTotal} transactionType="INCOME" />
                    </Badge>
                  </CardHeader>
                  <CardContent className="space-y-2">
                    <div className="flex items-center justify-between text-xs">
                      <span className="text-muted-foreground">{t("dashboard.latestPayslip.earnings")}</span>
                      <AmountValue value={data.latestPayslip.grossTotal} payslipItemKind="EARNING" className="text-xs" />
                    </div>
                    <div className="flex items-center justify-between text-xs">
                      <span className="text-muted-foreground">{t("dashboard.latestPayslip.deductions")}</span>
                      <AmountValue value={data.latestPayslip.deductionsTotal} payslipItemKind="DEDUCTION" className="text-xs" />
                    </div>
                    <Button asChild variant="outline" size="sm" className="mt-1 w-full">
                      <Link
                        href={
                          isRetroactive && period.month
                            ? `/dashboard?view=payslip&month=${period.month}`
                            : "/dashboard?view=payslip"
                        }
                      >
                        {t("dashboard.latestPayslip.view")}
                      </Link>
                    </Button>
                  </CardContent>
                </Card>
              ) : null}

              <Card>
                <CardHeader className="flex-row items-center justify-between space-y-0 pb-3">
                  <div>
                    <CardTitle>{t("dashboard.recurring.title")}</CardTitle>
                    <CardDescription>{t("dashboard.recurring.desc")}</CardDescription>
                  </div>
                  <Badge variant="warning">
                    <PrivacyTemplate
                      messageKey="dashboard.recurring.month"
                      vars={{
                        value: {
                          kind: "money",
                          value: recurring.reduce((acc, r) => acc + r.amount, 0),
                        },
                      }}
                    />
                  </Badge>
                </CardHeader>
                <CardContent className="space-y-3">
                  {recurring.map((item) => (
                    <div key={item.id} className="flex items-center justify-between gap-2 rounded-lg border bg-muted/30 px-3 py-2.5">
                      <div>
                        <p className="text-xs font-medium">{item.name}</p>
                        <p className="text-[10px] text-muted-foreground">
                          {item.alertLevel === "cut" ? t("dashboard.recurring.cut") : t("dashboard.recurring.review")}
                        </p>
                      </div>
                      <div className="text-right">
                        <AmountValue value={item.amount} transactionType="EXPENSE" className="text-xs" />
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
                    <CardTitle>{t("dashboard.pending.title")}</CardTitle>
                    <CardDescription>{t("dashboard.pending.desc")}</CardDescription>
                  </div>
                  <Badge variant="success">
                    <PrivateMoney value={refundPocket} transactionType="INCOME" />
                  </Badge>
                </CardHeader>
                <CardContent className="space-y-2.5">
                  {pending.slice(0, 4).map((tx) => (
                    <div key={tx.id} className="flex items-center justify-between gap-2 text-xs">
                      <span className="min-w-0 truncate text-muted-foreground">{tx.description}</span>
                      <AmountValue value={tx.amount} transactionType="EXPENSE" className="shrink-0 text-xs" />
                    </div>
                  ))}
                  {pending.length === 0 ? (
                    <p className="text-xs text-muted-foreground">{t("dashboard.pending.empty")}</p>
                  ) : null}
                  <Button asChild variant="outline" size="sm" className="mt-1 w-full">
                    <Link href="/reembolsos">{t("dashboard.pending.manage")}</Link>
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
