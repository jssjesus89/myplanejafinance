"use client";

import {
  ArrowLeftRight,
  BadgeCheck,
  CalendarClock,
  FileWarning,
  Landmark,
  Scale,
  Wallet,
} from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { AmountValue, MoneyColorLegend } from "@/components/ui/amount-value";
import { getLaborLawForRubric } from "@/lib/finance/labor-law";
import { payslipClosureCheck, summarizePayslipItems } from "@/lib/finance/payslip";
import { useI18n } from "@/lib/i18n/provider";
import { usePrivacy } from "@/components/privacy/privacy-provider";
import type { PayslipMetadata, PayslipRubricItem } from "@/lib/import/types";

export function PayslipPreview({ payslip }: { payslip: PayslipMetadata }) {
  const { t, locale, formatDate } = useI18n();
  const { formatMoney: formatCurrency } = usePrivacy();
  const items = payslip.items ?? [];
  if (items.length === 0) return null;

  const isoDate = (value: string | null | undefined) => {
    if (!value) return t("import.payslipPreview.notIdentified");
    const match = value.match(/^(\d{4})-(\d{2})-(\d{2})/);
    if (!match) return value;
    return formatDate(new Date(`${match[1]}-${match[2]}-${match[3]}T12:00:00`), {
      day: "2-digit",
      month: "2-digit",
      year: "numeric",
    });
  };

  const earnings = items.filter((item) => item.kind === "EARNING");
  const deductionItems = items.filter((item) => item.kind === "DEDUCTION");
  const transferItems = items.filter((item) => item.kind === "TRANSFER");
  const summary = summarizePayslipItems(items);
  const gross = payslip.grossTotal ?? summary.earnings;
  const effectiveDeductions = summary.effectiveDeductions;
  const advanceTotal = summary.advanceTotal;
  const net = payslip.netTotal ?? gross - effectiveDeductions - advanceTotal;
  const closure = payslipClosureCheck({
    grossTotal: gross,
    effectiveDeductions,
    advanceTotal,
    netTotal: net,
  });
  const loans = payslip.loans ?? [];
  const isProvisional = Boolean(payslip.isProvisional);
  const isVacation = payslip.kind === "VACATION";

  const indicators: Array<{ label: string; value: number | null | undefined; hint?: string }> = [
    {
      label: t("payslip.indicators.fgtsMonth"),
      value: payslip.fgtsMonth,
      hint: t("import.payslipPreview.fgtsMonthHint"),
    },
    {
      label: t("payslip.indicators.fgts13"),
      value: payslip.fgts13,
      hint: t("import.payslipPreview.fgts13Hint"),
    },
    {
      label: t("payslip.indicators.fgtsBase"),
      value: payslip.fgtsBase,
    },
    {
      label: t("payslip.indicators.fgts13Base"),
      value: payslip.fgts13Base,
      hint: t("import.payslipPreview.fgts13BaseHint"),
    },
    {
      label: t("payslip.indicators.inssBase"),
      value: payslip.inssBase,
    },
    {
      label: t("payslip.indicators.irBase"),
      value: payslip.irBase,
    },
  ];

  const renderRubricRows = (list: PayslipRubricItem[]) =>
    list.map((item) => {
      const law = getLaborLawForRubric(item, locale);
      const isTransfer = item.kind === "TRANSFER";
      return (
        <tr key={`${item.code}-${item.description}`} className="border-t align-top">
          <td className="px-3 py-2 font-mono text-muted-foreground">{item.code}</td>
          <td className="px-3 py-2">
            <div className="flex flex-wrap items-center gap-1 font-medium">
              <span>{item.description}</span>
              {isTransfer ? (
                <Badge variant="secondary" className="text-[9px]">
                  {t("payslip.compensationBadge")}
                </Badge>
              ) : null}
            </div>
            {law ? (
              <p
                className="mt-0.5 text-[10px] leading-snug text-muted-foreground"
                title={law.explanation}
                data-testid={`payslip-law-${item.code}`}
              >
                {law.explanation}
              </p>
            ) : null}
          </td>
          <td className="whitespace-nowrap px-3 py-2 text-right">
            <AmountValue
              value={item.amount}
              payslipItemKind={isTransfer ? "TRANSFER" : "DEDUCTION"}
              className="justify-end text-[11px]"
            />
          </td>
        </tr>
      );
    });

  return (
    <Card className="border-primary/30" data-testid="payslip-preview">
      <CardHeader className="pb-3">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <CardTitle className="flex flex-wrap items-center gap-2 text-base">
              <Wallet className="size-4 text-primary" /> {t("import.payslipPreview.title")}
              <Badge variant={isProvisional ? "warning" : "success"} data-testid="payslip-status-badge">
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
            </CardTitle>
            <CardDescription>{t("import.payslipPreview.desc")}</CardDescription>
          </div>
          <div className="grid gap-1 text-right text-[11px] text-muted-foreground">
            <span className="inline-flex items-center justify-end gap-1">
              <CalendarClock className="size-3" /> {t("import.payslipPreview.competence")}{" "}
              <strong className="text-foreground">{payslip.referenceLabel ?? payslip.referenceMonth}</strong>
            </span>
            <span>
              {t("import.payslipPreview.payDate")}{" "}
              <strong className="text-foreground">{isoDate(payslip.payDate)}</strong>
            </span>
          </div>
        </div>
      </CardHeader>
      <CardContent className="space-y-4">
        <MoneyColorLegend testId="payslip-preview-money-legend" />
        <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-5">
          <div className="rounded-xl border bg-muted/20 p-3">
            <p className="text-[10px] uppercase tracking-wider text-muted-foreground">
              {t("import.payslipPreview.gross")}
            </p>
            <AmountValue
              value={gross}
              payslipItemKind="EARNING"
              className="mt-1 text-sm"
            />
          </div>
          <div
            className="rounded-xl border bg-muted/20 p-3"
            data-testid="payslip-preview-deductions-effective"
          >
            <p className="text-[10px] uppercase tracking-wider text-muted-foreground">
              {t("import.payslipPreview.effective")}
            </p>
            <AmountValue
              value={effectiveDeductions}
              payslipItemKind="DEDUCTION"
              className="mt-1 text-sm"
            />
            <p className="text-[9px] text-muted-foreground">
              {t("import.payslipPreview.effectiveHint")}
            </p>
          </div>
          <div
            className="rounded-xl border border-blue-500/30 bg-blue-500/5 p-3"
            data-testid="payslip-preview-advance"
          >
            <p className="flex items-center gap-1 text-[10px] uppercase tracking-wider text-muted-foreground">
              <ArrowLeftRight className="size-3" /> {t("import.payslipPreview.advance")}
            </p>
            <AmountValue
              value={advanceTotal}
              payslipItemKind="TRANSFER"
              className="mt-1 text-sm"
            />
            <p className="text-[9px] text-muted-foreground">
              {t("import.payslipPreview.advanceHint")}
            </p>
          </div>
          <div className="rounded-xl border bg-muted/20 p-3">
            <p className="text-[10px] uppercase tracking-wider text-muted-foreground">
              {t("import.payslipPreview.net")}
            </p>
            <AmountValue value={net} payslipItemKind="EARNING" className="mt-1 text-sm" />
          </div>
          <div className="rounded-xl border bg-muted/20 p-3">
            <p className="text-[10px] uppercase tracking-wider text-muted-foreground">
              {t("import.payslipPreview.realIncome")}
            </p>
            <AmountValue
              value={payslip.netRealIncome ?? 0}
              transactionType="INCOME"
              className="mt-1 text-sm"
            />
          </div>
        </div>

        <div
          className={
            closure.balanced
              ? "rounded-xl border border-emerald-500/30 bg-emerald-500/5 px-3 py-2 text-[11px] text-emerald-800 dark:text-emerald-200"
              : "rounded-xl border border-amber-500/30 bg-amber-500/5 px-3 py-2 text-[11px] text-amber-800 dark:text-amber-200"
          }
          data-testid="payslip-preview-closure"
        >
          {t("import.payslipPreview.closure", {
            gross: formatCurrency(gross),
            deductions: formatCurrency(effectiveDeductions),
            advance: formatCurrency(advanceTotal),
            expected: formatCurrency(gross - effectiveDeductions - advanceTotal),
          })}{" "}
          {closure.balanced
            ? t("import.payslipPreview.closureOk")
            : t("import.payslipPreview.closureDiff", {
                diff: formatCurrency(Math.abs(closure.difference)),
              })}
        </div>

        <div className="grid gap-4 xl:grid-cols-2">
          <div className="overflow-hidden rounded-xl border">
            <div className="border-b bg-emerald-500/5 px-3 py-2">
              <p className="text-xs font-semibold">{t("import.payslipPreview.earnings")}</p>
              <p className="text-[10px] text-muted-foreground">
                {t("import.payslipPreview.earningsDesc", { date: isoDate(payslip.payDate) })}
              </p>
            </div>
            <table className="w-full text-left text-[11px]">
              <thead className="bg-muted/40 text-[10px] uppercase tracking-wider text-muted-foreground">
                <tr>
                  <th className="px-3 py-2 font-medium">{t("payslip.code")}</th>
                  <th className="px-3 py-2 font-medium">{t("common.description")}</th>
                  <th className="px-3 py-2 text-right font-medium">{t("payslip.quantity")}</th>
                  <th className="px-3 py-2 text-right font-medium">{t("common.value")}</th>
                </tr>
              </thead>
              <tbody>
                {earnings.map((item) => {
                  const law = getLaborLawForRubric(item, locale);
                  return (
                    <tr key={`${item.code}-${item.description}`} className="border-t">
                      <td className="px-3 py-2 font-mono text-muted-foreground">{item.code}</td>
                      <td className="px-3 py-2">
                        <p className="font-medium">{item.description}</p>
                        {law ? (
                          <p
                            className="text-[10px] leading-snug text-muted-foreground"
                            title={law.explanation}
                          >
                            {law.legalBasis}
                          </p>
                        ) : null}
                      </td>
                      <td className="px-3 py-2 text-right text-muted-foreground">
                        {item.quantity != null ? item.quantity : "—"}
                      </td>
                      <td className="whitespace-nowrap px-3 py-2 text-right">
                        <AmountValue
                          value={item.amount}
                          payslipItemKind="EARNING"
                          className="justify-end text-[11px]"
                        />
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>

          <div className="space-y-4">
            <div className="overflow-hidden rounded-xl border">
              <div className="border-b bg-red-500/5 px-3 py-2">
                <p className="text-xs font-semibold">{t("import.payslipPreview.deductions")}</p>
                <p className="text-[10px] text-muted-foreground">
                  {t("import.payslipPreview.deductionsDesc")}
                </p>
              </div>
              <div className="scroll-thin max-h-[300px] overflow-auto">
                <table className="w-full text-left text-[11px]">
                  <thead className="sticky top-0 bg-muted/90 text-[10px] uppercase tracking-wider text-muted-foreground backdrop-blur">
                    <tr>
                      <th className="px-3 py-2 font-medium">{t("payslip.code")}</th>
                      <th className="px-3 py-2 font-medium">
                        {t("import.payslipPreview.descriptionLegal")}
                      </th>
                      <th className="px-3 py-2 text-right font-medium">{t("common.value")}</th>
                    </tr>
                  </thead>
                  <tbody>
                    {renderRubricRows(deductionItems)}
                    {deductionItems.length === 0 ? (
                      <tr>
                        <td colSpan={3} className="px-3 py-6 text-center text-muted-foreground">
                          {t("payslip.noDeductions")}
                        </td>
                      </tr>
                    ) : null}
                  </tbody>
                  <tfoot className="bg-muted/40">
                    <tr className="border-t text-[11px]">
                      <td colSpan={2} className="px-3 py-2 font-medium">
                        {t("payslip.effectiveTotal")}
                      </td>
                      <td className="px-3 py-2 text-right">
                        <AmountValue
                          value={effectiveDeductions}
                          payslipItemKind="DEDUCTION"
                          className="justify-end text-[11px]"
                        />
                      </td>
                    </tr>
                  </tfoot>
                </table>
              </div>
            </div>

            <div className="overflow-hidden rounded-xl border border-blue-500/30">
              <div className="border-b bg-blue-500/5 px-3 py-2">
                <p className="flex items-center gap-1.5 text-xs font-semibold">
                  <ArrowLeftRight className="size-3.5 text-blue-600" /> {t("import.payslipPreview.advanceCard")}
                </p>
                <p className="text-[10px] text-muted-foreground">
                  {t("import.payslipPreview.advanceCardDesc")}
                </p>
              </div>
              <div className="scroll-thin max-h-[260px] overflow-auto">
                <table className="w-full text-left text-[11px]">
                  <thead className="sticky top-0 bg-muted/90 text-[10px] uppercase tracking-wider text-muted-foreground backdrop-blur">
                    <tr>
                      <th className="px-3 py-2 font-medium">{t("payslip.code")}</th>
                      <th className="px-3 py-2 font-medium">
                        {t("import.payslipPreview.descriptionLegal")}
                      </th>
                      <th className="px-3 py-2 text-right font-medium">{t("common.value")}</th>
                    </tr>
                  </thead>
                  <tbody>
                    {renderRubricRows(transferItems)}
                    {transferItems.length === 0 ? (
                      <tr>
                        <td colSpan={3} className="px-3 py-5 text-center text-muted-foreground">
                          {t("payslip.noAdvance")}
                        </td>
                      </tr>
                    ) : null}
                  </tbody>
                  <tfoot className="bg-muted/40">
                    <tr className="border-t text-[11px]">
                      <td colSpan={2} className="px-3 py-2 font-medium">
                        {t("payslip.advanceTotal")}
                      </td>
                      <td className="px-3 py-2 text-right">
                        <AmountValue
                          value={advanceTotal}
                          payslipItemKind="TRANSFER"
                          className="justify-end text-[11px]"
                        />
                      </td>
                    </tr>
                  </tfoot>
                </table>
              </div>
            </div>
          </div>
        </div>

        <div className="rounded-xl border bg-muted/20 p-3">
          <p className="flex items-center gap-1.5 text-xs font-semibold">
            <Scale className="size-3.5 text-primary" /> {t("import.payslipPreview.indicators")}
          </p>
          <div className="mt-2 grid gap-2 sm:grid-cols-3 lg:grid-cols-6">
            {indicators.map((indicator) => (
              <div key={indicator.label} className="rounded-lg border bg-background/60 p-2">
                <p className="text-[9px] uppercase tracking-wider text-muted-foreground">
                  {indicator.label}
                </p>
                <div className="text-xs font-semibold">
                  {indicator.value != null ? (
                    <AmountValue
                      value={indicator.value}
                      payslipItemKind="INFO"
                      className="text-xs"
                    />
                  ) : (
                    "—"
                  )}
                </div>
                {indicator.hint ? (
                  <p className="text-[9px] text-muted-foreground">{indicator.hint}</p>
                ) : null}
              </div>
            ))}
          </div>
          <div className="mt-3 rounded-lg border bg-background/60 p-3">
            <p className="flex items-center gap-1.5 text-[11px] font-semibold">
              <Landmark className="size-3.5 text-primary" /> {t("import.payslipPreview.loans")}
            </p>
            {loans.length > 0 ? (
              <ul className="mt-1.5 space-y-1 text-[11px]">
                {loans.map((loan) => (
                  <li key={`${loan.bank}-${loan.contractRef}`} className="flex flex-wrap gap-x-3 gap-y-0.5">
                    <span className="font-medium">{t("payslip.bankName", { bank: loan.bank })}</span>
                    <span className="font-mono text-[10px] text-muted-foreground">
                      {t("import.payslipPreview.contract", { ref: loan.contractRef })}
                    </span>
                    <span>
                      {t("import.payslipPreview.full", { value: formatCurrency(loan.totalAmount) })}
                    </span>
                    <span>
                      {t("import.payslipPreview.discounted", {
                        value: formatCurrency(loan.discountedAmount),
                      })}
                    </span>
                    <span className="text-muted-foreground">
                      {t("import.payslipPreview.outstandingReported", {
                        value: formatCurrency(loan.outstandingReported),
                      })}
                    </span>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="mt-1 text-[11px] text-muted-foreground">
                {isVacation ? t("payslip.loansEmptyVacation") : t("payslip.loansEmpty")}
              </p>
            )}
            <p className="mt-2 text-[10px] leading-snug text-muted-foreground">
              {t("import.payslipPreview.loansNote")}
            </p>
          </div>
        </div>
      </CardContent>
    </Card>
  );
}
