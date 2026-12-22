"use client";

import * as React from "react";
import Link from "next/link";
import { Filter } from "lucide-react";
import { AmountValue } from "@/components/ui/amount-value";
import { Alert } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { usePrivacy } from "@/components/privacy/privacy-provider";
import { fromCents } from "@/lib/accounts/consolidated";
import { useI18n } from "@/lib/i18n/provider";
import { cn } from "@/lib/utils";
import { useDashboardDrilldown } from "./dashboard-drilldown-provider";
import {
  AccountLink,
  ChecksumBadge,
  DetailStat,
  DrawerSectionTitle,
  HeroTotal,
  ShareBar,
  SharePercent,
} from "./drilldown-ui";

const TABLE_CLASS = "w-full min-w-[720px] text-left text-xs";
const THEAD_CLASS = "bg-muted/50 text-[10px] uppercase tracking-wider text-muted-foreground";
const TH_CLASS = "px-3 py-2 font-medium";

function CutoffText({
  date,
  withoutHistory,
  isRetroactive,
}: {
  date: string | null;
  withoutHistory?: boolean;
  isRetroactive?: boolean;
}) {
  const { t, formatDate } = useI18n();
  return (
    <span className="inline-flex flex-col gap-0.5">
      <span className="whitespace-nowrap text-muted-foreground">
        {date ? formatDate(date) : t("dashboard.accounts.noCutoff")}
      </span>
      {isRetroactive && withoutHistory ? (
        <span className="text-[9px] text-amber-700 dark:text-amber-300">
          {t("dashboard.accounts.noHistoryUntilPeriod")}
        </span>
      ) : null}
    </span>
  );
}

function EmptyState({ children, testId = "drilldown-empty" }: { children: React.ReactNode; testId?: string }) {
  return (
    <Alert variant="info" data-testid={testId}>
      {children}
    </Alert>
  );
}

/* -------------------------------------------------------------------------- */
/* A. Saldo Consolidado (Soma das Contas)                                     */
/* -------------------------------------------------------------------------- */

export function SaldoConsolidadoDrawer() {
  const { dataset, highlightedAccountId, buildAccountFilterHref } = useDashboardDrilldown();
  const { t, formatDate } = useI18n();
  const { accounts, totals, report } = dataset;
  const consolidated = report.consolidated;
  const totalBalance = fromCents(totals.totalBalanceCents);
  const unverifiedCount = accounts.filter((account) => account.lastBalanceVerified === false).length;
  const newestCutoff = consolidated.newestCutoffDate;
  const filterIconLabel = (alias: string) => t("dashboard.drilldown.filterAccountAria", { alias });

  return (
    <div className="space-y-4">
      <HeroTotal
        label={t("dashboard.metric.consolidatedBalance")}
        value={totalBalance}
        mode="signed"
        showSign
        tone={totalBalance < 0 ? "negative" : totalBalance > 0 ? "positive" : "neutral"}
        testId="drilldown-total"
        hint={
          <span className="flex flex-wrap items-center gap-x-2 gap-y-1">
            <span data-testid="drilldown-account-count">
              {t("dashboard.drilldown.accountCount", { count: totals.accountCount })}
            </span>
            <span aria-hidden="true">·</span>
            <span data-testid="drilldown-latest-cutoff">
              {t("dashboard.drilldown.latestCutoff")}:{" "}
              {newestCutoff ? formatDate(newestCutoff) : t("dashboard.accounts.noCutoff")}
            </span>
            {dataset.isRetroactive ? (
              <Badge variant="outline" className="text-[9px]" data-testid="drilldown-historical-badge">
                {t("dashboard.metric.historicalBadge")}
              </Badge>
            ) : null}
          </span>
        }
      />

      <section
        className="rounded-2xl border bg-muted/20 p-3.5"
        aria-label={t("dashboard.drilldown.formulaTitle")}
        data-testid="drilldown-formula"
      >
        <DrawerSectionTitle>{t("dashboard.drilldown.formulaTitle")}</DrawerSectionTitle>
        <div className="mt-2.5 flex flex-col gap-2 sm:flex-row sm:items-stretch">
          <div className="flex-1 rounded-xl border border-emerald-500/25 bg-emerald-500/5 p-3">
            <p className="text-[10px] font-medium uppercase tracking-wider text-muted-foreground">
              {t("dashboard.drilldown.formulaPositives")}
            </p>
            <AmountValue
              value={fromCents(totals.totalPositiveCents)}
              mode="signed"
              showSign
              className="mt-1 text-sm"
              testId="drilldown-formula-positive"
            />
          </div>
          <span
            className="flex items-center justify-center px-1 text-base font-semibold text-muted-foreground"
            aria-hidden="true"
          >
            +
          </span>
          <div className="flex-1 rounded-xl border border-rose-500/25 bg-rose-500/5 p-3">
            <p className="text-[10px] font-medium uppercase tracking-wider text-muted-foreground">
              {t("dashboard.drilldown.formulaOverdraft")}
            </p>
            <AmountValue
              value={fromCents(-totals.totalOverdraftUsedCents)}
              mode="signed"
              showSign
              className="mt-1 text-sm"
              testId="drilldown-formula-overdraft"
            />
          </div>
          <span
            className="flex items-center justify-center px-1 text-base font-semibold text-muted-foreground"
            aria-hidden="true"
          >
            =
          </span>
          <div className="flex-1 rounded-xl border border-primary/25 bg-primary/5 p-3">
            <p className="text-[10px] font-medium uppercase tracking-wider text-muted-foreground">
              {t("dashboard.drilldown.formulaBalance")}
            </p>
            <AmountValue
              value={totalBalance}
              mode="signed"
              showSign
              className="mt-1 text-sm"
              testId="drilldown-formula-result"
            />
          </div>
        </div>
      </section>

      {unverifiedCount > 0 ? (
        <Alert
          variant="warning"
          title={t("dashboard.drilldown.unverifiedTitle")}
          data-testid="drilldown-unverified-alert"
        >
          {t("dashboard.drilldown.unverifiedText", { count: unverifiedCount })}
        </Alert>
      ) : null}

      {consolidated.hasCutoffDivergence ? (
        <Alert
          variant="warning"
          title={t("dashboard.accounts.cutoffWarningTitle")}
          data-testid="drilldown-cutoff-alert"
        >
          {t("dashboard.accounts.cutoffWarningText")}
        </Alert>
      ) : null}

      {dataset.isRetroactive ? (
        <p className="text-[11px] text-muted-foreground" data-testid="drilldown-retroactive-note">
          {t("dashboard.accounts.retroactiveNote")}
        </p>
      ) : null}

      {accounts.length === 0 ? (
        <EmptyState>{t("dashboard.accounts.empty")}</EmptyState>
      ) : (
        <div className="scroll-thin overflow-x-auto rounded-xl border">
          <table className={TABLE_CLASS} data-testid="drilldown-accounts-table">
            <thead className={THEAD_CLASS}>
              <tr>
                <th className={TH_CLASS}>{t("dashboard.accounts.col.account")}</th>
                <th className={TH_CLASS}>{t("dashboard.accounts.col.cutoff")}</th>
                <th className={TH_CLASS}>{t("dashboard.accounts.col.checksum")}</th>
                <th className={cn(TH_CLASS, "text-right")}>{t("dashboard.accounts.col.balance")}</th>
                <th className={cn(TH_CLASS, "text-right")}>{t("dashboard.drilldown.col.classification")}</th>
                <th className={cn(TH_CLASS, "text-right")}>{t("dashboard.drilldown.col.share")}</th>
              </tr>
            </thead>
            <tbody>
              {accounts.map((account, index) => {
                const share =
                  account.balanceCents >= 0
                    ? account.positiveSharePercent
                    : account.debtSharePercent;
                const isHighlighted = highlightedAccountId === account.id;
                return (
                  <tr
                    key={account.id}
                    className={cn(
                      "border-t transition-colors motion-reduce:transition-none",
                      isHighlighted && "bg-primary/10",
                    )}
                    data-testid={`drilldown-consolidated-row-${index}`}
                    data-highlighted={isHighlighted ? "true" : undefined}
                  >
                    <td className="px-3 py-2.5">
                      <div className="flex items-start justify-between gap-1.5">
                        <span className="min-w-0">
                          <AccountLink
                            accountId={account.id}
                            alias={account.displayAlias}
                            testId={`drilldown-account-link-${index}`}
                          />
                          {account.withoutHistoryUntilPeriod ? (
                            <span className="block text-[9px] text-amber-700 dark:text-amber-300">
                              {t("dashboard.accounts.noHistoryUntilPeriod")}
                            </span>
                          ) : null}
                        </span>
                        <Link
                          href={buildAccountFilterHref(account.id)}
                          aria-label={filterIconLabel(account.displayAlias)}
                          title={filterIconLabel(account.displayAlias)}
                          data-testid={`drilldown-filter-account-${index}`}
                          className="inline-flex size-6 shrink-0 items-center justify-center rounded-md border border-transparent text-muted-foreground transition hover:border-border hover:bg-accent hover:text-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-card motion-reduce:transition-none"
                        >
                          <Filter className="size-3" aria-hidden="true" />
                        </Link>
                      </div>
                    </td>
                    <td className="px-3 py-2.5">
                      <CutoffText
                        date={account.lastStatementDate}
                        withoutHistory={account.withoutHistoryUntilPeriod}
                        isRetroactive={dataset.isRetroactive}
                      />
                    </td>
                    <td className="px-3 py-2.5">
                      <ChecksumBadge
                        verified={account.checksumVerified}
                        testId={`drilldown-account-checksum-${index}`}
                      />
                    </td>
                    <td className="px-3 py-2.5 text-right">
                      <AmountValue
                        value={account.balance}
                        mode="signed"
                        showSign
                        showIcon={false}
                        className="justify-end text-xs"
                        testId={`drilldown-account-balance-${index}`}
                      />
                    </td>
                    <td className="px-3 py-2.5 text-right">
                      <Badge
                        variant={account.classification === "LIQUIDITY" ? "success" : "destructive"}
                        className="text-[9px]"
                        data-testid={`drilldown-account-class-${index}`}
                      >
                        {account.classification === "LIQUIDITY"
                          ? t("dashboard.drilldown.liquidity")
                          : t("dashboard.drilldown.debt")}
                      </Badge>
                    </td>
                    <td className="px-3 py-2.5">
                      <span className="flex flex-col items-end gap-1">
                        <SharePercent
                          value={share}
                          digits={1}
                          testId={`drilldown-account-share-${index}`}
                        />
                        <ShareBar
                          percent={share}
                          tone={account.balanceCents >= 0 ? "in" : "out"}
                          ariaLabel={t("dashboard.drilldown.shareAria", {
                            label: account.displayAlias,
                          })}
                          testId={`drilldown-account-share-bar-${index}`}
                          className="w-20"
                        />
                      </span>
                    </td>
                  </tr>
                );
              })}
            </tbody>
            <tfoot>
              <tr
                className="border-t-2 border-border bg-muted/40 font-semibold"
                data-testid="drilldown-accounts-footer"
              >
                <td className="px-3 py-3" colSpan={3}>
                  {t("dashboard.drilldown.accountsTotal")}
                </td>
                <td className="px-3 py-3 text-right">
                  <AmountValue
                    value={totalBalance}
                    mode="signed"
                    showSign
                    showIcon={false}
                    className="justify-end text-xs"
                    testId="drilldown-accounts-total"
                  />
                </td>
                <td className="px-3 py-3 text-right text-muted-foreground" aria-hidden="true">
                  —
                </td>
                <td className="px-3 py-3 text-right text-[10px] text-muted-foreground" aria-hidden="true">
                  —
                </td>
              </tr>
            </tfoot>
          </table>
        </div>
      )}
    </div>
  );
}

/* -------------------------------------------------------------------------- */
/* B. Total de Saldos Positivos                                               */
/* -------------------------------------------------------------------------- */

export function SaldosPositivosDrawer() {
  const { dataset } = useDashboardDrilldown();
  const { t } = useI18n();
  const { accounts, totals } = dataset;
  const included = accounts.filter((account) => account.balanceCents > 0);
  const zeroed = accounts.filter((account) => account.balanceCents === 0);
  const negative = accounts.filter((account) => account.balanceCents < 0);
  const excluded = [...zeroed, ...negative];
  const totalPositive = fromCents(totals.totalPositiveCents);

  return (
    <div className="space-y-4">
      <HeroTotal
        label={t("dashboard.metric.positiveBalances")}
        value={totalPositive}
        mode="signed"
        showSign
        tone={totalPositive > 0 ? "positive" : "neutral"}
        testId="drilldown-total"
        hint={
          <span className="flex flex-col gap-0.5">
            <span>{t("dashboard.metric.positiveBalancesHint")}</span>
            <span data-testid="drilldown-positive-count">
              {t("dashboard.drilldown.positiveIncluded", { count: included.length })}
            </span>
          </span>
        }
      />

      {included.length === 0 ? (
        <EmptyState>{t("dashboard.drilldown.positiveEmpty")}</EmptyState>
      ) : (
        <div className="scroll-thin overflow-x-auto rounded-xl border">
          <table className={TABLE_CLASS} data-testid="drilldown-positive-table">
            <thead className={THEAD_CLASS}>
              <tr>
                <th className={TH_CLASS}>{t("dashboard.accounts.col.account")}</th>
                <th className={TH_CLASS}>{t("dashboard.accounts.col.cutoff")}</th>
                <th className={TH_CLASS}>{t("dashboard.accounts.col.checksum")}</th>
                <th className={cn(TH_CLASS, "text-right")}>
                  {t("dashboard.drilldown.col.positiveBalance")}
                </th>
                <th className={cn(TH_CLASS, "text-right")}>
                  {t("dashboard.drilldown.col.positiveShare")}
                </th>
              </tr>
            </thead>
            <tbody>
              {included.map((account, index) => (
                <tr
                  key={account.id}
                  className="border-t"
                  data-testid={`drilldown-positive-row-${index}`}
                >
                  <td className="px-3 py-2.5">
                    <AccountLink
                      accountId={account.id}
                      alias={account.displayAlias}
                      testId={`drilldown-positive-account-${index}`}
                    />
                  </td>
                  <td className="px-3 py-2.5">
                    <CutoffText
                      date={account.lastStatementDate}
                      withoutHistory={account.withoutHistoryUntilPeriod}
                      isRetroactive={dataset.isRetroactive}
                    />
                  </td>
                  <td className="px-3 py-2.5">
                    <ChecksumBadge
                      verified={account.checksumVerified}
                      testId={`drilldown-positive-checksum-${index}`}
                    />
                  </td>
                  <td className="px-3 py-2.5 text-right">
                    <AmountValue
                      value={account.balance}
                      mode="signed"
                      showSign
                      showIcon={false}
                      className="justify-end text-xs"
                      testId={`drilldown-positive-balance-${index}`}
                    />
                  </td>
                  <td className="px-3 py-2.5">
                    <span className="flex flex-col items-end gap-1">
                      <SharePercent
                        value={account.positiveSharePercent}
                        digits={1}
                        testId={`drilldown-positive-share-${index}`}
                      />
                      <ShareBar
                        percent={account.positiveSharePercent}
                        tone="in"
                        ariaLabel={t("dashboard.drilldown.shareAria", {
                          label: account.displayAlias,
                        })}
                        testId={`drilldown-positive-share-bar-${index}`}
                        className="w-24"
                      />
                    </span>
                  </td>
                </tr>
              ))}
            </tbody>
            <tfoot>
              <tr className="border-t-2 border-border bg-muted/40 font-semibold">
                <td className="px-3 py-3" colSpan={3}>
                  {t("dashboard.metric.positiveBalances")}
                </td>
                <td className="px-3 py-3 text-right">
                  <AmountValue
                    value={totalPositive}
                    mode="signed"
                    showSign
                    showIcon={false}
                    className="justify-end text-xs"
                    testId="drilldown-positive-total"
                  />
                </td>
                <td className="px-3 py-3 text-right text-[10px] text-muted-foreground">
                  {t("dashboard.drilldown.col.positiveShare")}
                </td>
              </tr>
            </tfoot>
          </table>
        </div>
      )}

      <details
        className="rounded-xl border bg-muted/20 p-3"
        data-testid="drilldown-exclusions"
      >
        <summary
          className="cursor-pointer text-xs font-medium text-foreground/90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-card"
          data-testid="drilldown-exclusions-summary"
        >
          {excluded.length === 0
            ? t("dashboard.drilldown.positiveAllIncluded")
            : t("dashboard.drilldown.positiveExcludedSummary", {
                zero: zeroed.length,
                negative: negative.length,
              })}
        </summary>
        {excluded.length > 0 ? (
          <ul className="mt-2.5 space-y-2">
            {excluded.map((account) => (
              <li
                key={account.id}
                className="flex flex-wrap items-center justify-between gap-2 rounded-lg border bg-card/60 px-2.5 py-2 text-[11px]"
              >
                <span className="flex flex-col gap-0.5">
                  <AccountLink accountId={account.id} alias={account.displayAlias} />
                  <span className="text-[10px] text-muted-foreground">
                    {account.balanceCents === 0
                      ? t("dashboard.drilldown.positiveExcludedZero")
                      : t("dashboard.drilldown.positiveExcludedNegative")}
                  </span>
                </span>
                <AmountValue
                  value={account.balance}
                  mode="signed"
                  showSign={account.balanceCents !== 0}
                  showIcon={false}
                  className="text-[11px]"
                />
              </li>
            ))}
          </ul>
        ) : null}
      </details>
    </div>
  );
}

/* -------------------------------------------------------------------------- */
/* C. Uso Total de Cheque Especial                                            */
/* -------------------------------------------------------------------------- */

function usageTone(percent: number): "in" | "amber" | "out" {
  if (percent > 70) return "out";
  if (percent > 40) return "amber";
  return "in";
}

export function ChequeEspecialDrawer() {
  const { dataset } = useDashboardDrilldown();
  const { t } = useI18n();
  const privacy = usePrivacy();
  const { accounts, totals } = dataset;
  const using = accounts.filter((account) => account.balanceCents < 0);
  const unused = accounts.filter((account) => account.balanceCents >= 0);
  const noLimitUsing = using.filter((account) => !account.hasOverdraftLimit);
  const usedTotal = fromCents(totals.totalOverdraftUsedCents);
  const limitTotal = fromCents(totals.totalOverdraftLimitCents);
  const availableTotal = fromCents(totals.totalOverdraftAvailableCents);
  const consolidatedUsagePercent =
    totals.totalOverdraftLimitCents > 0
      ? (totals.totalOverdraftUsedCents / totals.totalOverdraftLimitCents) * 100
      : 0;

  return (
    <div className="space-y-4">
      <HeroTotal
        label={t("dashboard.metric.overdraftUsedTotal")}
        value={usedTotal}
        mode="debt"
        showSign
        tone={usedTotal > 0 ? "negative" : "positive"}
        testId="drilldown-total"
        hint={
          <span className="flex flex-col gap-0.5">
            <span>{t("dashboard.metric.overdraftUsedTotalHint")}</span>
            <span className="text-[10px]">
              {t("dashboard.drilldown.overdraftConsumed", {
                percent: privacy.formatShare(consolidatedUsagePercent, 1),
              })}
            </span>
          </span>
        }
      />

      <section
        className="space-y-3 rounded-2xl border bg-muted/20 p-3.5"
        data-testid="drilldown-overdraft-progress"
      >
        <div className="flex items-center justify-between gap-2 text-[11px]">
          <span className="font-medium text-foreground/90">
            {t("dashboard.metric.overdraftUsedTotal")}
          </span>
          <span
            className="font-semibold tabular-nums text-muted-foreground"
            data-testid="drilldown-overdraft-usage"
          >
            {t("dashboard.drilldown.overdraftConsumed", {
              percent: privacy.formatShare(consolidatedUsagePercent, 1),
            })}
          </span>
        </div>
        <ShareBar
          percent={consolidatedUsagePercent}
          tone={usageTone(consolidatedUsagePercent)}
          ariaLabel={t("dashboard.drilldown.shareAria", {
            label: t("dashboard.metric.overdraftUsedTotal"),
          })}
          testId="drilldown-overdraft-usage-bar"
        />
        <div className="grid gap-2 sm:grid-cols-3">
          <DetailStat label={t("dashboard.metric.overdraftLimitTotal")} testId="drilldown-overdraft-limit-stat">
            <AmountValue
              value={limitTotal}
              mode="signed"
              showSign={false}
              showIcon={false}
              className="text-xs"
              testId="drilldown-overdraft-limit-total"
            />
          </DetailStat>
          <DetailStat
            label={t("dashboard.metric.overdraftUsedTotal")}
            tone="negative"
            testId="drilldown-overdraft-used-stat"
          >
            <AmountValue
              value={usedTotal}
              mode="debt"
              showSign={usedTotal > 0}
              showIcon={false}
              className="text-xs"
              testId="drilldown-overdraft-used-total"
            />
          </DetailStat>
          <DetailStat label={t("dashboard.metric.limitAvailableTotal")} testId="drilldown-overdraft-available-stat">
            <AmountValue
              value={availableTotal}
              mode="signed"
              showSign={false}
              showIcon={false}
              className="text-xs"
              testId="drilldown-overdraft-available-total"
            />
          </DetailStat>
        </div>
      </section>

      {using.length === 0 ? (
        <EmptyState>{t("dashboard.drilldown.overdraftEmpty")}</EmptyState>
      ) : (
        <div className="scroll-thin overflow-x-auto rounded-xl border">
          <table className="w-full min-w-[840px] text-left text-xs" data-testid="drilldown-overdraft-table">
            <thead className={THEAD_CLASS}>
              <tr>
                <th className={TH_CLASS}>{t("dashboard.accounts.col.account")}</th>
                <th className={TH_CLASS}>{t("dashboard.accounts.col.cutoff")}</th>
                <th className={TH_CLASS}>{t("dashboard.accounts.col.checksum")}</th>
                <th className={cn(TH_CLASS, "text-right")}>{t("dashboard.drilldown.col.limit")}</th>
                <th className={cn(TH_CLASS, "text-right")}>{t("dashboard.drilldown.col.used")}</th>
                <th className={cn(TH_CLASS, "text-right")}>{t("dashboard.drilldown.col.available")}</th>
                <th className={cn(TH_CLASS, "text-right")}>{t("dashboard.drilldown.col.usage")}</th>
              </tr>
            </thead>
            <tbody>
              {using.map((account, index) => (
                <tr key={account.id} className="border-t" data-testid={`drilldown-overdraft-row-${index}`}>
                  <td className="px-3 py-2.5">
                    <AccountLink
                      accountId={account.id}
                      alias={account.displayAlias}
                      testId={`drilldown-overdraft-account-${index}`}
                    />
                  </td>
                  <td className="px-3 py-2.5">
                    <CutoffText
                      date={account.lastStatementDate}
                      withoutHistory={account.withoutHistoryUntilPeriod}
                      isRetroactive={dataset.isRetroactive}
                    />
                  </td>
                  <td className="px-3 py-2.5">
                    <ChecksumBadge
                      verified={account.checksumVerified}
                      testId={`drilldown-overdraft-checksum-${index}`}
                    />
                  </td>
                  <td className="px-3 py-2.5 text-right">
                    {account.hasOverdraftLimit ? (
                      <AmountValue
                        value={account.overdraftLimit ?? 0}
                        mode="signed"
                        showSign={false}
                        showIcon={false}
                        className="justify-end text-xs"
                        testId={`drilldown-overdraft-limit-${index}`}
                      />
                    ) : (
                      <span className="text-[10px] text-muted-foreground">
                        {t("dashboard.drilldown.overdraftNoLimit")}
                      </span>
                    )}
                  </td>
                  <td className="px-3 py-2.5 text-right">
                    <AmountValue
                      value={account.usedOverdraft}
                      mode="debt"
                      showSign={account.usedOverdraft > 0}
                      showIcon={false}
                      className="justify-end text-xs"
                      testId={`drilldown-overdraft-used-${index}`}
                    />
                  </td>
                  <td className="px-3 py-2.5 text-right">
                    <AmountValue
                      value={account.availableOverdraft}
                      mode="signed"
                      showSign={false}
                      showIcon={false}
                      className="justify-end text-xs"
                      testId={`drilldown-overdraft-available-${index}`}
                    />
                  </td>
                  <td className="px-3 py-2.5">
                    {account.hasOverdraftLimit && account.overdraftUsagePercent !== null ? (
                      <span className="flex flex-col items-end gap-1">
                        <SharePercent
                          value={account.overdraftUsagePercent}
                          digits={1}
                          testId={`drilldown-overdraft-usage-${index}`}
                        />
                        <ShareBar
                          percent={account.overdraftUsagePercent}
                          tone={usageTone(account.overdraftUsagePercent)}
                          ariaLabel={t("dashboard.drilldown.shareAria", {
                            label: account.displayAlias,
                          })}
                          testId={`drilldown-overdraft-bar-${index}`}
                          className="w-20"
                        />
                      </span>
                    ) : (
                      <span className="block text-right text-[10px] text-muted-foreground">
                        {t("dashboard.drilldown.overdraftNoLimit")}
                      </span>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
            <tfoot>
              <tr className="border-t-2 border-border bg-muted/40 font-semibold">
                <td className="px-3 py-3" colSpan={3}>
                  {t("dashboard.metric.overdraftUsedTotal")}
                </td>
                <td className="px-3 py-3 text-right">
                  <AmountValue
                    value={limitTotal}
                    mode="signed"
                    showSign={false}
                    showIcon={false}
                    className="justify-end text-xs"
                    testId="drilldown-overdraft-footer-limit"
                  />
                </td>
                <td className="px-3 py-3 text-right">
                  <AmountValue
                    value={usedTotal}
                    mode="debt"
                    showSign={usedTotal > 0}
                    showIcon={false}
                    className="justify-end text-xs"
                    testId="drilldown-overdraft-footer-used"
                  />
                </td>
                <td className="px-3 py-3 text-right">
                  <AmountValue
                    value={availableTotal}
                    mode="signed"
                    showSign={false}
                    showIcon={false}
                    className="justify-end text-xs"
                    testId="drilldown-overdraft-footer-available"
                  />
                </td>
                <td className="px-3 py-3 text-right text-[10px] text-muted-foreground">
                  {privacy.formatShare(consolidatedUsagePercent, 1)}
                </td>
              </tr>
            </tfoot>
          </table>
        </div>
      )}

      <details className="rounded-xl border bg-muted/20 p-3" data-testid="drilldown-overdraft-exclusions">
        <summary className="cursor-pointer text-xs font-medium text-foreground/90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-card">
          {t("dashboard.drilldown.overdraftExcludedSummary", {
            unused: unused.length,
            noLimit: noLimitUsing.length,
          })}
        </summary>
        <div className="mt-2.5 space-y-2">
          {unused.map((account) => (
            <div
              key={`unused-${account.id}`}
              className="flex flex-wrap items-center justify-between gap-2 rounded-lg border bg-card/60 px-2.5 py-2 text-[11px]"
            >
              <span className="flex flex-col gap-0.5">
                <AccountLink accountId={account.id} alias={account.displayAlias} />
                <span className="text-[10px] text-muted-foreground">
                  {t("dashboard.drilldown.overdraftExcludedUnused")}
                </span>
              </span>
              <AmountValue
                value={account.balance}
                mode="signed"
                showSign={false}
                showIcon={false}
                className="text-[11px]"
              />
            </div>
          ))}
          {noLimitUsing.map((account) => (
            <div
              key={`nolimit-${account.id}`}
              className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-amber-500/30 bg-amber-500/5 px-2.5 py-2 text-[11px]"
            >
              <span className="flex flex-col gap-0.5">
                <AccountLink accountId={account.id} alias={account.displayAlias} />
                <span className="text-[10px] text-amber-800 dark:text-amber-200">
                  {t("dashboard.drilldown.overdraftExcludedNoLimit")}
                </span>
              </span>
              <AmountValue
                value={account.balance}
                mode="signed"
                showSign
                showIcon={false}
                className="text-[11px]"
              />
            </div>
          ))}
        </div>
      </details>
    </div>
  );
}

/* -------------------------------------------------------------------------- */
/* G/H. Limite Total e Limite Disponível de Cheque Especial                   */
/* -------------------------------------------------------------------------- */

export function LimitsDrawer({ variant }: { variant: "limit" | "available" }) {
  const { dataset } = useDashboardDrilldown();
  const { t } = useI18n();
  const { accounts, totals } = dataset;
  const withLimit = accounts.filter((account) => account.hasOverdraftLimit);
  const withoutLimit = accounts.filter((account) => !account.hasOverdraftLimit);
  const limitTotal = fromCents(totals.totalOverdraftLimitCents);
  const usedTotal = fromCents(totals.totalOverdraftUsedCents);
  const availableTotal = fromCents(totals.totalOverdraftAvailableCents);
  const isLimit = variant === "limit";
  const heroValue = isLimit ? limitTotal : availableTotal;
  const shareHeader = isLimit
    ? t("dashboard.drilldown.col.limitShare")
    : t("dashboard.drilldown.col.availableShare");

  return (
    <div className="space-y-4">
      <HeroTotal
        label={isLimit ? t("dashboard.metric.overdraftLimitTotal") : t("dashboard.metric.limitAvailableTotal")}
        value={heroValue}
        mode="signed"
        showSign={!isLimit}
        tone={isLimit ? (heroValue > 0 ? "positive" : "neutral") : "positive"}
        testId="drilldown-total"
        hint={
          <span className="flex flex-col gap-0.5">
            <span>
              {isLimit
                ? t("dashboard.drilldown.limitTotalNote")
                : t("dashboard.drilldown.limitAvailableNote")}
            </span>
            <span className="text-[10px]">
              {t("dashboard.drilldown.accountCount", { count: withLimit.length })}
            </span>
          </span>
        }
      />

      <div className="grid gap-2 sm:grid-cols-3">
        <DetailStat label={t("dashboard.metric.overdraftLimitTotal")} testId="drilldown-limits-summary-limit">
          <AmountValue
            value={limitTotal}
            mode="signed"
            showSign={false}
            showIcon={false}
            className="text-xs"
            testId="drilldown-limits-total-limit"
          />
        </DetailStat>
        <DetailStat label={t("dashboard.metric.overdraftUsedTotal")} tone="negative" testId="drilldown-limits-summary-used">
          <AmountValue
            value={usedTotal}
            mode="debt"
            showSign={usedTotal > 0}
            showIcon={false}
            className="text-xs"
            testId="drilldown-limits-total-used"
          />
        </DetailStat>
        <DetailStat label={t("dashboard.metric.limitAvailableTotal")} testId="drilldown-limits-summary-available">
          <AmountValue
            value={availableTotal}
            mode="signed"
            showSign={false}
            showIcon={false}
            className="text-xs"
            testId="drilldown-limits-total-available"
          />
        </DetailStat>
      </div>

      {withLimit.length === 0 ? (
        <EmptyState>{t("dashboard.drilldown.limitEmpty")}</EmptyState>
      ) : (
        <div className="scroll-thin overflow-x-auto rounded-xl border">
          <table className="w-full min-w-[860px] text-left text-xs" data-testid="drilldown-limits-table">
            <thead className={THEAD_CLASS}>
              <tr>
                <th className={TH_CLASS}>{t("dashboard.accounts.col.account")}</th>
                <th className={TH_CLASS}>{t("dashboard.accounts.col.cutoff")}</th>
                <th className={TH_CLASS}>{t("dashboard.accounts.col.checksum")}</th>
                <th className={cn(TH_CLASS, "text-right")}>{t("dashboard.drilldown.col.limit")}</th>
                <th className={cn(TH_CLASS, "text-right")}>{t("dashboard.drilldown.col.used")}</th>
                <th className={cn(TH_CLASS, "text-right")}>{t("dashboard.drilldown.col.available")}</th>
                <th className={cn(TH_CLASS, "text-right")}>{shareHeader}</th>
              </tr>
            </thead>
            <tbody>
              {withLimit.map((account, index) => {
                const share = isLimit
                  ? account.limitSharePercent
                  : account.availableSharePercent;
                return (
                  <tr key={account.id} className="border-t" data-testid={`drilldown-limit-row-${index}`}>
                    <td className="px-3 py-2.5">
                      <AccountLink
                        accountId={account.id}
                        alias={account.displayAlias}
                        testId={`drilldown-limit-account-${index}`}
                      />
                    </td>
                    <td className="px-3 py-2.5">
                      <CutoffText
                        date={account.lastStatementDate}
                        withoutHistory={account.withoutHistoryUntilPeriod}
                        isRetroactive={dataset.isRetroactive}
                      />
                    </td>
                    <td className="px-3 py-2.5">
                      <ChecksumBadge
                        verified={account.checksumVerified}
                        testId={`drilldown-limit-checksum-${index}`}
                      />
                    </td>
                    <td className="px-3 py-2.5 text-right">
                      <AmountValue
                        value={account.overdraftLimit ?? 0}
                        mode="signed"
                        showSign={false}
                        showIcon={false}
                        className="justify-end text-xs"
                        testId={`drilldown-limit-row-limit-${index}`}
                      />
                    </td>
                    <td className="px-3 py-2.5 text-right">
                      <AmountValue
                        value={account.usedOverdraft}
                        mode="debt"
                        showSign={account.usedOverdraft > 0}
                        showIcon={false}
                        className="justify-end text-xs"
                        testId={`drilldown-limit-row-used-${index}`}
                      />
                    </td>
                    <td className="px-3 py-2.5 text-right">
                      <AmountValue
                        value={account.availableOverdraft}
                        mode="signed"
                        showSign={false}
                        showIcon={false}
                        className="justify-end text-xs"
                        testId={`drilldown-limit-row-available-${index}`}
                      />
                    </td>
                    <td className="px-3 py-2.5">
                      <span className="flex flex-col items-end gap-1">
                        <SharePercent
                          value={share}
                          digits={1}
                          testId={`drilldown-limit-row-share-${index}`}
                        />
                        <ShareBar
                          percent={share}
                          tone={isLimit ? "primary" : account.availableOverdraftCents > 0 ? "in" : "out"}
                          ariaLabel={t("dashboard.drilldown.shareAria", {
                            label: account.displayAlias,
                          })}
                          testId={`drilldown-limit-row-bar-${index}`}
                          className="w-20"
                        />
                      </span>
                    </td>
                  </tr>
                );
              })}
            </tbody>
            <tfoot>
              <tr className="border-t-2 border-border bg-muted/40 font-semibold">
                <td className="px-3 py-3" colSpan={3}>
                  {isLimit
                    ? t("dashboard.metric.overdraftLimitTotal")
                    : t("dashboard.metric.limitAvailableTotal")}
                </td>
                <td className="px-3 py-3 text-right">
                  <AmountValue
                    value={limitTotal}
                    mode="signed"
                    showSign={false}
                    showIcon={false}
                    className="justify-end text-xs"
                    testId="drilldown-limits-footer-limit"
                  />
                </td>
                <td className="px-3 py-3" aria-hidden="true" />
                <td className="px-3 py-3 text-right">
                  <AmountValue
                    value={availableTotal}
                    mode="signed"
                    showSign={false}
                    showIcon={false}
                    className="justify-end text-xs"
                    testId="drilldown-limits-footer-available"
                  />
                </td>
                <td className="px-3 py-3 text-right text-[10px] text-muted-foreground">
                  {t("dashboard.drilldown.col.share")}
                </td>
              </tr>
            </tfoot>
          </table>
        </div>
      )}

      <details className="rounded-xl border bg-muted/20 p-3" data-testid="drilldown-limit-exclusions">
        <summary className="cursor-pointer text-xs font-medium text-foreground/90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-card">
          {t("dashboard.drilldown.limitExcludedSummary", { count: withoutLimit.length })}
        </summary>
        {withoutLimit.length > 0 ? (
          <ul className="mt-2.5 space-y-2">
            {withoutLimit.map((account) => (
              <li
                key={account.id}
                className="flex flex-wrap items-center justify-between gap-2 rounded-lg border bg-card/60 px-2.5 py-2 text-[11px]"
              >
                <span className="flex flex-col gap-0.5">
                  <AccountLink accountId={account.id} alias={account.displayAlias} />
                  <span className="text-[10px] text-muted-foreground">
                    {t("dashboard.drilldown.overdraftNoLimit")}
                  </span>
                </span>
                <AmountValue
                  value={account.balance}
                  mode="signed"
                  showSign={false}
                  showIcon={false}
                  className="text-[11px]"
                />
              </li>
            ))}
          </ul>
        ) : null}
      </details>
    </div>
  );
}
