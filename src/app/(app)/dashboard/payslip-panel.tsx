import Link from "next/link";
import {
  ArrowLeftRight,
  BadgeCheck,
  CalendarClock,
  FileWarning,
  Landmark,
  ReceiptText,
  Scale,
  UploadCloud,
  Wallet,
} from "lucide-react";
import { Alert } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Progress } from "@/components/ui/progress";
import { AmountValue, MoneyColorLegend } from "@/components/ui/amount-value";
import { getLaborLawForRubric } from "@/lib/finance/labor-law";
import {
  payslipClosureCheck,
  summarizePayslipItems,
} from "@/lib/finance/payslip";
import { getServerLocale } from "@/lib/i18n/server";
import { getMessages } from "@/lib/i18n/messages";
import {
  formatCurrencyForLocale,
  formatDateForLocale,
  formatPercentForLocale,
  translate,
  type MessageKey,
} from "@/lib/i18n";
import type { Payslip, PayslipItem } from "@/lib/types";
import { cn } from "@/lib/utils";

const round2 = (value: number) => Number(value.toFixed(2));

function formatIsoDate(value: string, locale: "pt-BR" | "en-US") {
  const match = value.match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (!match) return value;
  return formatDateForLocale(new Date(`${match[1]}-${match[2]}-${match[3]}T12:00:00`), locale, {
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
  });
}

function sumByLaw(items: PayslipItem[], lawKey: string, locale: "pt-BR" | "en-US") {
  return round2(
    items
      .filter((item) => getLaborLawForRubric(item, locale)?.key === lawKey)
      .reduce((acc, item) => acc + item.amount, 0),
  );
}

export async function PayslipPanel({
  payslip,
  emptyMessage,
}: {
  payslip: Payslip | null;
  emptyMessage?: string;
}) {
  const locale = await getServerLocale();
  const messages = getMessages(locale);
  const t = (key: MessageKey, vars?: Record<string, string | number>) =>
    translate(messages, key, vars);
  const money = (value: number) => formatCurrencyForLocale(value, locale);
  const percent = (value: number, digits = 1) => formatPercentForLocale(value, locale, digits);

  if (!payslip) {
    return (
      <Card data-testid="payslip-empty">
        <CardContent className="flex flex-col items-center gap-3 p-10 text-center">
          <span className="flex size-12 items-center justify-center rounded-2xl bg-primary/10 text-primary">
            <Wallet className="size-6" />
          </span>
          <div>
            <p className="font-semibold">
              {emptyMessage ? t("payslip.emptyCompetenceTitle") : t("payslip.emptyTitle")}
            </p>
            <p className="mt-1 text-sm text-muted-foreground" data-testid="payslip-empty-message">
              {emptyMessage ?? t("payslip.emptyMessage")}
            </p>
          </div>
          <Button asChild>
            <Link href="/importar">
              {t("payslip.import")} <ReceiptText className="size-4" />
            </Link>
          </Button>
        </CardContent>
      </Card>
    );
  }

  const earnings = payslip.items.filter((item) => item.kind === "EARNING");
  const deductionItems = payslip.items.filter((item) => item.kind === "DEDUCTION");
  const transferItems = payslip.items.filter((item) => item.kind === "TRANSFER");
  const hasItems = payslip.items.length > 0;
  const summary = summarizePayslipItems(payslip.items);

  const gross = payslip.grossTotal;
  const effectiveDeductions = hasItems ? summary.effectiveDeductions : payslip.deductionsTotal;
  const advanceTotal = hasItems ? summary.advanceTotal : 0;
  const net = payslip.netTotal;
  const closure = hasItems
    ? payslipClosureCheck({
        grossTotal: gross,
        effectiveDeductions,
        advanceTotal,
        netTotal: net,
      })
    : null;
  const inssTotal = payslip.inssTotal ?? sumByLaw(deductionItems, "INSS", locale);
  const irrfTotal = payslip.irrfTotal ?? sumByLaw(deductionItems, "IRRF", locale);
  const taxLoad = gross > 0 ? (inssTotal + irrfTotal) / gross : 0;
  const consignado = payslip.consignadoTotal ?? 0;
  const consignadoShare = gross > 0 ? consignado / gross : 0;
  const legalMargin = 0.35;
  const marginAvailable = round2(Math.max(0, gross * legalMargin - consignado));
  const marginUsage =
    legalMargin > 0 ? Math.min(100, Math.max(0, (consignadoShare / legalMargin) * 100)) : 0;
  const fgtsMonth = payslip.fgtsMonth ?? 0;
  const fgts13 = payslip.fgts13 ?? 0;
  const fgtsTotal = round2(fgtsMonth + fgts13);
  const isProvisional = payslip.isProvisional;
  const isVacation = payslip.kind === "VACATION";
  const competence = payslip.referenceLabel ?? payslip.referenceMonth;
  const payDate = formatIsoDate(payslip.payDate, locale);
  const vacationKind = t("payslip.vacationKind");
  const monthlyKind = t("payslip.monthlyKind");

  return (
    <div className="space-y-4" data-testid="payslip-panel">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <div className="flex flex-wrap items-center gap-2">
            <h2 className="text-xl font-semibold tracking-tight">{t("payslip.title")}</h2>
            <Badge variant={isProvisional ? "warning" : "success"} data-testid="payslip-panel-status">
              {isProvisional ? (
                <>
                  <FileWarning className="size-3" /> {t("payslipStatus.provisional")}
                </>
              ) : (
                <>
                  <BadgeCheck className="size-3" /> {t("payslipStatus.definitive")}
                </>
              )}
            </Badge>
            <Badge variant="outline">{isVacation ? t("payslip.vacation") : t("payslip.monthly")}</Badge>
          </div>
          <p className="mt-1 text-sm text-muted-foreground">
            {t("payslip.competence")} <strong className="text-foreground">{competence}</strong> ·{" "}
            {t("payslip.paymentDate")} <strong className="text-foreground">{payDate}</strong> ·{" "}
            {t("payslip.flightNote")}
          </p>
        </div>
        <Button asChild variant="outline" size="sm">
          <Link href="/importar">
            <UploadCloud className="size-4" /> {t("payslip.importAnother")}
          </Link>
        </Button>
      </div>

      <MoneyColorLegend testId="payslip-money-legend" />

      {isProvisional ? (
        <Alert variant="warning" title={t("payslip.provisionalTitle")}>
          {t("payslip.provisionalText", {
            month: payslip.referenceMonth,
            kind: isVacation ? vacationKind : monthlyKind,
          })}
        </Alert>
      ) : null}

      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <Card className="p-5" data-testid="payslip-gross">
          <div className="flex items-center gap-2 text-[10px] uppercase tracking-wider text-muted-foreground">
            <Wallet className="size-3.5 text-emerald-600" /> {t("payslip.gross")}
          </div>
          <AmountValue
            value={gross}
            payslipItemKind="EARNING"
            locale={locale}
            className="mt-1.5 text-xl"
          />
          <p className="text-[10px] text-muted-foreground">
            {t("payslip.grossHint", { count: earnings.length, competence })}
          </p>
        </Card>

        <Card className="p-5" data-testid="payslip-deductions">
          <div className="flex items-center gap-2 text-[10px] uppercase tracking-wider text-muted-foreground">
            <ReceiptText className="size-3.5 text-red-600" /> {t("payslip.deductions")}
          </div>
          <AmountValue
            value={effectiveDeductions}
            payslipItemKind="DEDUCTION"
            locale={locale}
            className="mt-1.5 text-xl"
          />
          <p className="text-[10px] text-muted-foreground">{t("payslip.deductionsHint")}</p>
        </Card>

        <Card className="border-blue-500/30 bg-blue-500/5 p-5" data-testid="payslip-advance">
          <div className="flex items-center gap-2 text-[10px] uppercase tracking-wider text-muted-foreground">
            <ArrowLeftRight className="size-3.5 text-blue-600" /> {t("payslip.advance")}
          </div>
          <AmountValue
            value={advanceTotal}
            payslipItemKind="TRANSFER"
            locale={locale}
            className="mt-1.5 text-xl"
          />
          <p className="text-[10px] text-muted-foreground">{t("payslip.advanceHint")}</p>
        </Card>

        <Card className="p-5" data-testid="payslip-net">
          <div className="flex items-center gap-2 text-[10px] uppercase tracking-wider text-muted-foreground">
            <BadgeCheck className="size-3.5 text-primary" /> {t("payslip.net")}
          </div>
          <AmountValue
            value={net}
            payslipItemKind="EARNING"
            locale={locale}
            className="mt-1.5 text-xl"
          />
          <p className="text-[10px] text-muted-foreground">
            {t("payslip.netHint", { date: payDate })}
          </p>
        </Card>
      </div>

      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
        <Card className="p-5" data-testid="payslip-fgts">
          <div className="flex items-center gap-2 text-[10px] uppercase tracking-wider text-muted-foreground">
            <Landmark className="size-3.5 text-slate-500" /> {t("payslip.fgts")}
          </div>
          <AmountValue
            value={fgtsTotal}
            payslipItemKind="INFO"
            locale={locale}
            className="mt-1.5 text-xl"
          />
          <p className="text-[10px] text-muted-foreground">
            {t("payslip.fgtsHint", {
              monthValue: money(fgtsMonth),
              thirteenth: fgts13 > 0 ? t("payslip.fgtsThirteenth", { value: money(fgts13) }) : "",
              base:
                payslip.fgtsBase != null
                  ? t("payslip.fgtsBase", { value: money(payslip.fgtsBase) })
                  : "",
            })}
          </p>
        </Card>

        <Card className="p-5" data-testid="payslip-tax-load">
          <div className="flex items-center gap-2 text-[10px] uppercase tracking-wider text-muted-foreground">
            <Scale className="size-3.5 text-amber-500" /> {t("payslip.taxLoad")}
          </div>
          <p className="mt-1.5 text-xl font-semibold tabular-nums">{percent(taxLoad)}</p>
          <p className="text-[10px] text-muted-foreground">
            {t("payslip.taxLoadHint", {
              inss: money(inssTotal),
              irrf: money(irrfTotal),
              gross: money(gross),
            })}
          </p>
        </Card>

        <Card className="p-5" data-testid="payslip-consignado">
          <div className="flex items-center gap-2 text-[10px] uppercase tracking-wider text-muted-foreground">
            <Wallet className="size-3.5 text-blue-600" /> {t("payslip.consignado")}
          </div>
          <p className="mt-1.5 text-xl font-semibold tabular-nums">{percent(consignadoShare)}</p>
          <Progress
            value={marginUsage}
            className="mt-2 h-1.5"
            indicatorClassName={
              consignadoShare > legalMargin
                ? "bg-red-500"
                : marginUsage > 70
                  ? "bg-amber-500"
                  : "bg-emerald-500"
            }
          />
          <p className="mt-1 text-[10px] text-muted-foreground">
            {t("payslip.consignadoHint", {
              value: money(consignado),
              available: money(marginAvailable),
              usedPercent: percent(consignadoShare / legalMargin),
            })}
          </p>
        </Card>
      </div>

      {closure ? (
        <div
          data-testid="payslip-closure"
          className={cn(
            "flex flex-wrap items-center gap-2 rounded-xl border px-3 py-2 text-[11px]",
            closure.balanced
              ? "border-emerald-500/30 bg-emerald-500/5 text-emerald-800 dark:text-emerald-200"
              : "border-amber-500/30 bg-amber-500/5 text-amber-800 dark:text-amber-200",
          )}
        >
          <BadgeCheck className="size-3.5 shrink-0" />
          <span>
            {t("payslip.closure", {
              gross: money(gross),
              deductions: money(effectiveDeductions),
              advance: money(advanceTotal),
              expected: money(round2(gross - effectiveDeductions - advanceTotal)),
            })}{" "}
            {closure.balanced
              ? t("payslip.closureOk")
              : t("payslip.closureDiff", {
                  diff: money(Math.abs(closure.difference)),
                  net: money(net),
                })}
          </span>
        </div>
      ) : null}

      <div className="grid gap-4 xl:grid-cols-2">
        <Card>
          <CardHeader className="pb-2">
            <CardTitle className="flex items-center gap-2 text-base">
              <CalendarClock className="size-4 text-emerald-600" /> {t("payslip.earningsTitle")}
            </CardTitle>
            <CardDescription>{t("payslip.earningsDesc", { date: payDate })}</CardDescription>
          </CardHeader>
          <CardContent>
            <div className="scroll-thin overflow-x-auto rounded-xl border">
              <table className="w-full min-w-[680px] text-left text-xs">
                <thead className="bg-muted/60">
                  <tr className="text-[10px] uppercase tracking-wider text-muted-foreground">
                    <th className="px-3 py-2.5 font-medium">{t("payslip.code")}</th>
                    <th className="px-3 py-2.5 font-medium">{t("common.description")}</th>
                    <th className="px-3 py-2.5 text-right font-medium">{t("payslip.quantity")}</th>
                    <th className="px-3 py-2.5 font-medium">{t("payslip.legalBasis")}</th>
                    <th className="px-3 py-2.5 text-right font-medium">{t("common.value")}</th>
                  </tr>
                </thead>
                <tbody>
                  {earnings.map((item) => {
                    const law = getLaborLawForRubric(item, locale);
                    return (
                      <tr key={`${item.code}-${item.description}`} className="border-t" data-testid={`payslip-row-${item.code}`}>
                        <td className="px-3 py-2.5 font-mono text-muted-foreground">{item.code}</td>
                        <td className="px-3 py-2.5 font-medium">{item.description}</td>
                        <td className="px-3 py-2.5 text-right text-muted-foreground">
                          {item.quantity != null ? item.quantity : "—"}
                        </td>
                        <td className="max-w-[280px] px-3 py-2.5 text-[10px] leading-snug text-muted-foreground">
                          {law ? (
                            <span title={law.explanation}>{law.explanation}</span>
                          ) : (
                            "—"
                          )}
                        </td>
                        <td className="whitespace-nowrap px-3 py-2.5 text-right">
                          <AmountValue
                            value={item.amount}
                            payslipItemKind="EARNING"
                            locale={locale}
                            className="justify-end text-xs"
                          />
                        </td>
                      </tr>
                    );
                  })}
                  {earnings.length === 0 ? (
                    <tr>
                      <td colSpan={5} className="px-3 py-8 text-center text-muted-foreground">
                        {t("payslip.noEarnings")}
                      </td>
                    </tr>
                  ) : null}
                </tbody>
                <tfoot className="bg-muted/40">
                  <tr className="border-t text-[11px]">
                    <td colSpan={4} className="px-3 py-2.5 font-medium">
                      {t("payslip.totalEarningsFooter")}
                    </td>
                    <td className="px-3 py-2.5 text-right">
                      <AmountValue
                        value={gross}
                        payslipItemKind="EARNING"
                        locale={locale}
                        className="justify-end text-xs"
                      />
                    </td>
                  </tr>
                </tfoot>
              </table>
            </div>
          </CardContent>
        </Card>

        <div className="space-y-4">
          <Card data-testid="payslip-deductions-card">
            <CardHeader className="pb-2">
              <CardTitle className="flex items-center gap-2 text-base">
                <ReceiptText className="size-4 text-red-600" /> {t("payslip.deductionsCardTitle")}
              </CardTitle>
              <CardDescription>{t("payslip.deductionsCardDesc")}</CardDescription>
            </CardHeader>
            <CardContent>
              <div className="scroll-thin overflow-x-auto rounded-xl border">
                <table className="w-full min-w-[680px] text-left text-xs">
                  <thead className="bg-muted/60">
                    <tr className="text-[10px] uppercase tracking-wider text-muted-foreground">
                      <th className="px-3 py-2.5 font-medium">{t("payslip.code")}</th>
                      <th className="px-3 py-2.5 font-medium">{t("common.description")}</th>
                      <th className="px-3 py-2.5 font-medium">{t("payslip.legalBasis")}</th>
                      <th className="px-3 py-2.5 text-right font-medium">{t("common.value")}</th>
                    </tr>
                  </thead>
                  <tbody>
                    {deductionItems.map((item) => {
                      const law = getLaborLawForRubric(item, locale);
                      return (
                        <tr key={`${item.code}-${item.description}`} className="border-t align-top" data-testid={`payslip-row-${item.code}`}>
                          <td className="px-3 py-2.5 font-mono text-muted-foreground">{item.code}</td>
                          <td className="px-3 py-2.5">
                            <div className="flex flex-wrap items-center gap-1 font-medium">
                              <span>{item.description}</span>
                            </div>
                            {law ? (
                              <p className="mt-0.5 text-[10px] font-medium text-primary/80" title={law.legalBasis}>
                                {law.title}
                              </p>
                            ) : null}
                          </td>
                          <td className="max-w-[280px] px-3 py-2.5 text-[10px] leading-snug text-muted-foreground">
                            {law ? <span title={law.explanation}>{law.explanation}</span> : "—"}
                          </td>
                          <td className="whitespace-nowrap px-3 py-2.5 text-right">
                            <AmountValue
                              value={item.amount}
                              payslipItemKind="DEDUCTION"
                              locale={locale}
                              className="justify-end text-xs"
                            />
                          </td>
                        </tr>
                      );
                    })}
                    {deductionItems.length === 0 ? (
                      <tr>
                        <td colSpan={4} className="px-3 py-8 text-center text-muted-foreground">
                          {t("payslip.noDeductions")}
                        </td>
                      </tr>
                    ) : null}
                  </tbody>
                  <tfoot className="bg-muted/40">
                    <tr className="border-t text-[11px]">
                      <td colSpan={3} className="px-3 py-2.5 font-medium">
                        {t("payslip.effectiveTotal")}
                      </td>
                      <td className="px-3 py-2.5 text-right" data-testid="payslip-effective-deductions-total">
                        <AmountValue
                          value={effectiveDeductions}
                          payslipItemKind="DEDUCTION"
                          locale={locale}
                          className="justify-end text-xs"
                        />
                      </td>
                    </tr>
                  </tfoot>
                </table>
              </div>
            </CardContent>
          </Card>

          <Card className="border-blue-500/30" data-testid="payslip-advance-card">
            <CardHeader className="pb-2">
              <CardTitle className="flex items-center gap-2 text-base">
                <ArrowLeftRight className="size-4 text-blue-600" /> {t("payslip.advanceCardTitle")}
              </CardTitle>
              <CardDescription>{t("payslip.advanceCardDesc")}</CardDescription>
            </CardHeader>
            <CardContent>
              <div className="scroll-thin overflow-x-auto rounded-xl border">
                <table className="w-full min-w-[680px] text-left text-xs">
                  <thead className="bg-muted/60">
                    <tr className="text-[10px] uppercase tracking-wider text-muted-foreground">
                      <th className="px-3 py-2.5 font-medium">{t("payslip.code")}</th>
                      <th className="px-3 py-2.5 font-medium">{t("common.description")}</th>
                      <th className="px-3 py-2.5 font-medium">{t("payslip.legalBasis")}</th>
                      <th className="px-3 py-2.5 text-right font-medium">{t("common.value")}</th>
                    </tr>
                  </thead>
                  <tbody>
                    {transferItems.map((item) => {
                      const law = getLaborLawForRubric(item, locale);
                      return (
                        <tr key={`${item.code}-${item.description}`} className="border-t align-top" data-testid={`payslip-row-${item.code}`}>
                          <td className="px-3 py-2.5 font-mono text-muted-foreground">{item.code}</td>
                          <td className="px-3 py-2.5">
                            <div className="flex flex-wrap items-center gap-1 font-medium">
                              <span>{item.description}</span>
                              <Badge variant="secondary" className="text-[9px]">
                                {t("payslip.compensationBadge")}
                              </Badge>
                            </div>
                            {law ? (
                              <p className="mt-0.5 text-[10px] font-medium text-primary/80" title={law.legalBasis}>
                                {law.title}
                              </p>
                            ) : null}
                          </td>
                          <td className="max-w-[280px] px-3 py-2.5 text-[10px] leading-snug text-muted-foreground">
                            {law ? <span title={law.explanation}>{law.explanation}</span> : "—"}
                          </td>
                          <td className="whitespace-nowrap px-3 py-2.5 text-right">
                            <AmountValue
                              value={item.amount}
                              payslipItemKind="TRANSFER"
                              locale={locale}
                              className="justify-end text-xs"
                            />
                          </td>
                        </tr>
                      );
                    })}
                    {transferItems.length === 0 ? (
                      <tr>
                        <td colSpan={4} className="px-3 py-6 text-center text-muted-foreground">
                          {t("payslip.noAdvance")}
                        </td>
                      </tr>
                    ) : null}
                  </tbody>
                  <tfoot className="bg-muted/40">
                    <tr className="border-t text-[11px]">
                      <td colSpan={3} className="px-3 py-2.5 font-medium">
                        {t("payslip.advanceTotal")}
                      </td>
                      <td className="px-3 py-2.5 text-right" data-testid="payslip-advance-total">
                        <AmountValue
                          value={advanceTotal}
                          payslipItemKind="TRANSFER"
                          locale={locale}
                          className="justify-end text-xs"
                        />
                      </td>
                    </tr>
                    <tr className="border-t text-[10px] text-muted-foreground">
                      <td colSpan={3} className="px-3 py-2 font-medium">
                        {t("payslip.totalRetentions")}
                      </td>
                      <td className="px-3 py-2 text-right">
                        <AmountValue
                          value={payslip.deductionsTotal}
                          mode="informative"
                          locale={locale}
                          className="justify-end text-[10px]"
                        />
                      </td>
                    </tr>
                  </tfoot>
                </table>
              </div>
            </CardContent>
          </Card>
        </div>
      </div>

      <Card data-testid="payslip-indicators">
        <CardHeader className="pb-2">
          <CardTitle className="flex items-center gap-2 text-base">
            <Scale className="size-4 text-primary" /> {t("payslip.indicatorsTitle")}
          </CardTitle>
          <CardDescription>{t("payslip.indicatorsDesc")}</CardDescription>
        </CardHeader>
        <CardContent className="space-y-3">
          <div className="grid gap-2 sm:grid-cols-3 lg:grid-cols-6">
            {[
              { label: t("payslip.indicators.fgtsMonth"), value: payslip.fgtsMonth },
              { label: t("payslip.indicators.fgts13"), value: payslip.fgts13 },
              { label: t("payslip.indicators.fgtsBase"), value: payslip.fgtsBase },
              { label: t("payslip.indicators.fgts13Base"), value: payslip.fgts13Base },
              { label: t("payslip.indicators.inssBase"), value: payslip.inssBase },
              { label: t("payslip.indicators.irBase"), value: payslip.irBase },
            ].map((indicator) => (
              <div key={indicator.label} className="rounded-xl border bg-muted/20 p-3">
                <p className="text-[9px] uppercase tracking-wider text-muted-foreground">
                  {indicator.label}
                </p>
                <div className="mt-1 text-sm font-semibold">
                  {indicator.value != null ? (
                    <AmountValue
                      value={indicator.value}
                      payslipItemKind="INFO"
                      locale={locale}
                      className="text-sm"
                    />
                  ) : (
                    "—"
                  )}
                </div>
              </div>
            ))}
          </div>

          <div className="rounded-xl border p-3">
            <p className="text-xs font-semibold">{t("payslip.loansTitle")}</p>
            {payslip.loans.length > 0 ? (
              <div className="mt-2 overflow-x-auto">
                <table className="w-full min-w-[520px] text-left text-[11px]">
                  <thead className="text-[10px] uppercase tracking-wider text-muted-foreground">
                    <tr>
                      <th className="py-1.5 font-medium">{t("payslip.loansBank")}</th>
                      <th className="py-1.5 font-medium">{t("payslip.loansContract")}</th>
                      <th className="py-1.5 text-right font-medium">{t("payslip.loansTotal")}</th>
                      <th className="py-1.5 text-right font-medium">{t("payslip.loansDiscounted")}</th>
                      <th className="py-1.5 text-right font-medium">{t("payslip.loansOutstanding")}</th>
                    </tr>
                  </thead>
                  <tbody>
                    {payslip.loans.map((loan) => (
                      <tr key={`${loan.bank}-${loan.contractRef}`} className="border-t">
                        <td className="py-2 font-medium">{t("payslip.bankName", { bank: loan.bank })}</td>
                        <td className="py-2 font-mono text-[10px] text-muted-foreground">
                          {loan.contractRef}
                        </td>
                        <td className="py-2 text-right">
                          <AmountValue
                            value={loan.totalAmount}
                            mode="informative"
                            locale={locale}
                            className="justify-end text-[11px]"
                          />
                        </td>
                        <td className="py-2 text-right">
                          <AmountValue
                            value={loan.discountedAmount}
                            payslipItemKind="DEDUCTION"
                            locale={locale}
                            className="justify-end text-[11px]"
                          />
                        </td>
                        <td className="py-2 text-right">
                          <AmountValue
                            value={loan.outstandingReported}
                            mode="debt"
                            locale={locale}
                            className="justify-end text-[10px]"
                          />
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ) : (
              <p className="mt-1 text-[11px] text-muted-foreground">
                {isVacation ? t("payslip.loansEmptyVacation") : t("payslip.loansEmpty")}
              </p>
            )}
            <p className="mt-2 text-[10px] leading-snug text-muted-foreground">
              {t("payslip.loansNote")}
            </p>
          </div>
        </CardContent>
      </Card>
    </div>
  );
}
