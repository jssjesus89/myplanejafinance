"use client";

import * as React from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  BriefcaseBusiness,
  CalendarDays,
  CreditCard,
  Landmark,
  ReceiptText,
  Wallet,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Select } from "@/components/ui/input";
import { DAY_WINDOWS } from "@/lib/finance/periods";
import { parseDashboardDrilldownKey } from "@/lib/finance/dashboard-drilldown";
import { shiftMonth } from "@/lib/finance/history";
import { monthLongNameForLocale, monthShortLabelForLocale, monthShortNameForLocale, periodLabelForLocale } from "@/lib/i18n";
import { useI18n } from "@/lib/i18n/provider";
import type { DashboardMonthHistory, SnapshotHealthStatus } from "@/lib/types";
import { cn, monthKey } from "@/lib/utils";

export type DashboardView = "current" | "card" | "work" | "payslip";

const STATUS_DOT: Record<SnapshotHealthStatus, string> = {
  SAUDAVEL: "bg-emerald-500",
  ATENCAO: "bg-amber-500",
  CRITICO: "bg-red-500",
};

function formatMonthOptionLabel(month: string, locale: "pt-BR" | "en-US") {
  const [year, monthNumber] = month.split("-").map(Number);
  return new Intl.DateTimeFormat(locale, { month: "long", year: "numeric" }).format(
    new Date(year, monthNumber - 1, 1, 12),
  );
}

function toQuery(params: Record<string, string | undefined>) {
  const search = new URLSearchParams();
  for (const [key, value] of Object.entries(params)) {
    if (value) search.set(key, value);
  }
  const query = search.toString();
  return query ? `?${query}` : "";
}

export function BankPeriodFilter({
  months,
  period,
  view = "current",
  monthHistory = [],
  currentMonth,
  accounts = [],
  selectedAccountId = null,
  accountParam,
  detailParam,
}: {
  months: string[];
  period: { month?: string; days?: number; range?: string; label: string };
  view?: DashboardView;
  monthHistory?: DashboardMonthHistory[];
  currentMonth?: string;
  accounts?: Array<{ id: string; displayAlias?: string; isActive?: boolean }>;
  selectedAccountId?: string | null;
  accountParam?: string;
  /** `?detalhe=` ativo (validado no servidor) preservado ao trocar filtros. */
  detailParam?: string;
}) {
  const router = useRouter();
  const { t, locale } = useI18n();
  const todayMonth = currentMonth ?? monthKey(new Date());
  const statusLabel: Record<SnapshotHealthStatus, string> = {
    SAUDAVEL: t("snapshotStatus.SAUDAVEL"),
    ATENCAO: t("snapshotStatus.ATENCAO"),
    CRITICO: t("snapshotStatus.CRITICO"),
  };
  const activeMonth = period.month ?? todayMonth;
  const options = months.length > 0 ? months : [period.month ?? todayMonth];

  const [open, setOpen] = React.useState(false);
  const [year, setYear] = React.useState<number>(() => Number(activeMonth.slice(0, 4)) || Number(todayMonth.slice(0, 4)));
  const historyRef = React.useRef<HTMLDivElement>(null);

  React.useEffect(() => {
    if (!open) return;
    const handlePointer = (event: MouseEvent | TouchEvent) => {
      const target = event.target as Node;
      if (historyRef.current?.contains(target)) return;
      setOpen(false);
    };
    const handleKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") setOpen(false);
    };
    document.addEventListener("mousedown", handlePointer);
    document.addEventListener("touchstart", handlePointer);
    document.addEventListener("keydown", handleKey);
    return () => {
      document.removeEventListener("mousedown", handlePointer);
      document.removeEventListener("touchstart", handlePointer);
      document.removeEventListener("keydown", handleKey);
    };
  }, [open]);

  const historyByMonth = React.useMemo(() => {
    const map = new Map<string, DashboardMonthHistory>();
    for (const item of monthHistory) map.set(item.month, item);
    return map;
  }, [monthHistory]);

  const years = React.useMemo(() => {
    const set = new Set<number>([
      Number(todayMonth.slice(0, 4)),
      Number(activeMonth.slice(0, 4)),
    ]);
    for (const item of monthHistory) {
      const value = Number(item.month.slice(0, 4));
      if (Number.isFinite(value)) set.add(value);
    }
    for (const month of months) {
      const value = Number(String(month).slice(0, 4));
      if (Number.isFinite(value)) set.add(value);
    }
    return Array.from(set)
      .filter((value) => Number.isFinite(value))
      .sort((a, b) => a - b);
  }, [monthHistory, months, todayMonth, activeMonth]);

  const minYear = years[0] ?? Number(todayMonth.slice(0, 4));
  const maxYear = years[years.length - 1] ?? minYear;

  const moveYear = (direction: -1 | 1) => {
    const index = years.indexOf(year);
    if (index >= 0) {
      const next = years[index + direction];
      if (next !== undefined) setYear(next);
      return;
    }
    setYear((current) => Math.min(maxYear, Math.max(minYear, current + direction)));
  };

  const periodQuery: Record<string, string | undefined> = period.days
    ? { days: String(period.days) }
    : period.range === "current" || period.range === "last"
      ? { range: period.range }
      : { month: period.month };

  const viewQuery = view === "current" ? undefined : view;
  const accountQuery: Record<string, string | undefined> = accountParam
    ? { account: accountParam }
    : {};
  const go = (next: Record<string, string | undefined>) => {
    // Lê o `?detalhe=` vivo da URL (replaceState do Drawer) com fallback no
    // parâmetro do servidor: trocar mês/conta/intervalo/aba atual nunca perde
    // o Drawer aberto nem sobrescreve os demais filtros.
    const liveDetail =
      typeof window !== "undefined"
        ? parseDashboardDrilldownKey(new URLSearchParams(window.location.search).get("detalhe"))
        : null;
    const detail = liveDetail ?? parseDashboardDrilldownKey(detailParam);
    router.push(
      `/dashboard${toQuery({
        ...accountQuery,
        ...next,
        view: viewQuery,
        ...(detail ? { detalhe: detail } : {}),
      })}`,
    );
  };
  const hrefFor = (target: DashboardView) =>
    `/dashboard${toQuery({
      ...accountQuery,
      ...periodQuery,
      view: target === "current" ? undefined : target,
    })}`;
  const activeAccountOptions = accounts.filter((account) => account.isActive !== false);

  const historyActive = Boolean(
    !period.days && period.month && period.range !== "last" && activeMonth < todayMonth,
  );
  const previousMonth = shiftMonth(activeMonth, -1);
  const nextMonth = shiftMonth(activeMonth, 1);
  const canGoNext = activeMonth < todayMonth;

  const toggleHistory = () => {
    setYear(Number(activeMonth.slice(0, 4)) || Number(todayMonth.slice(0, 4)));
    setOpen((current) => !current);
  };

  return (
    <div className="flex flex-col gap-2">
      <div className="flex flex-wrap items-center gap-2">
        <div className="inline-flex rounded-lg border bg-card p-0.5">
          <Button
            type="button"
            variant={period.range === "current" ? "secondary" : "ghost"}
            size="sm"
            className="h-7 px-2 text-[11px]"
            onClick={() => go({ range: "current" })}
            data-testid="bank-period-current"
          >
            {t("period.current")}
          </Button>
          <Button
            type="button"
            variant={period.range === "last" ? "secondary" : "ghost"}
            size="sm"
            className="h-7 px-2 text-[11px]"
            onClick={() => go({ range: "last" })}
            data-testid="bank-period-last"
          >
            {t("period.last")}
          </Button>
        </div>

        <div className="inline-flex items-center gap-1 rounded-lg border bg-card p-0.5">
          <Button
            type="button"
            variant="ghost"
            size="sm"
            className="h-7 w-7 p-0 text-[11px]"
            aria-label={t("period.prevAria")}
            title={t("period.prevTitle")}
            data-testid="bank-period-prev"
            onClick={() => go({ month: previousMonth })}
          >
            ◀
          </Button>
          <Button
            type="button"
            variant="ghost"
            size="sm"
            className="h-7 w-7 p-0 text-[11px]"
            aria-label={t("period.nextAria")}
            title={canGoNext ? t("period.nextTitle") : t("period.nextDisabledTitle")}
            data-testid="bank-period-next"
            disabled={!canGoNext}
            onClick={() => {
              if (canGoNext) go({ month: nextMonth });
            }}
          >
            ▶
          </Button>
        </div>

        <div className="relative" ref={historyRef}>
          <Button
            type="button"
            variant={historyActive ? "secondary" : "outline"}
            size="sm"
            className={cn(
              "h-7 gap-1.5 px-2 text-[11px]",
              historyActive && "border-primary/50 text-primary",
            )}
            aria-haspopup="dialog"
            aria-expanded={open}
            data-testid="bank-period-history-button"
            onClick={toggleHistory}
          >
            <CalendarDays className="size-3.5" />
            <span>{t("period.previous")}</span>
            {historyActive ? (
              <span
                className="rounded-full bg-primary/15 px-1.5 text-[10px] font-semibold"
                data-testid="bank-period-active-month"
              >
                {monthShortLabelForLocale(activeMonth, locale)}
              </span>
            ) : null}
          </Button>

          {open ? (
            <div
              role="dialog"
              aria-label={t("period.historyDialog")}
              data-testid="bank-period-history-popover"
              className="absolute left-0 top-full z-50 mt-2 w-[min(340px,calc(100vw-2rem))] rounded-2xl border bg-card p-3 shadow-2xl sm:left-auto sm:right-0"
            >
              <div className="flex items-center justify-between gap-2">
                <p className="text-xs font-semibold">{t("period.historyTitle")}</p>
                <span className="text-[10px] text-muted-foreground">{t("period.historySubtitle")}</span>
              </div>

              <div className="mt-2 flex items-center justify-center gap-1.5">
                <button
                  type="button"
                  aria-label={t("period.yearPrev")}
                  title={t("period.yearPrevTitle")}
                  data-testid="bank-period-year-prev"
                  disabled={year <= minYear}
                  onClick={() => moveYear(-1)}
                  className="flex size-7 items-center justify-center rounded-md border text-xs transition hover:bg-accent disabled:cursor-not-allowed disabled:opacity-40"
                >
                  {"<"}
                </button>
                <div className="flex items-center gap-1">
                  {years.map((option) => (
                    <button
                      key={option}
                      type="button"
                      aria-pressed={option === year}
                      data-testid={`bank-period-year-${option}`}
                      onClick={() => setYear(option)}
                      className={cn(
                        "rounded-md px-2 py-1 text-xs font-semibold transition",
                        option === year
                          ? "bg-primary/10 text-primary"
                          : "text-muted-foreground hover:bg-accent",
                      )}
                    >
                      {option}
                    </button>
                  ))}
                </div>
                <button
                  type="button"
                  aria-label={t("period.yearNext")}
                  title={t("period.yearNextTitle")}
                  data-testid="bank-period-year-next"
                  disabled={year >= maxYear}
                  onClick={() => moveYear(1)}
                  className="flex size-7 items-center justify-center rounded-md border text-xs transition hover:bg-accent disabled:cursor-not-allowed disabled:opacity-40"
                >
                  {">"}
                </button>
              </div>

              <div className="mt-3 grid grid-cols-4 gap-1.5">
                {Array.from({ length: 12 }, (_, index) => index + 1).map((monthNumber) => {
                  const name = monthLongNameForLocale(monthNumber, locale);
                  const key = `${year}-${String(monthNumber).padStart(2, "0")}`;
                  const item = historyByMonth.get(key);
                  const isFuture = key > todayMonth;
                  const isActiveMonth = period.month === key;
                  return (
                    <button
                      key={key}
                      type="button"
                      disabled={isFuture}
                      aria-label={t("period.monthAria", {
                        short: monthShortNameForLocale(monthNumber, locale),
                        year,
                        name,
                      })}
                      aria-pressed={isActiveMonth}
                      data-testid={`bank-period-month-${key}`}
                      data-active={isActiveMonth ? "true" : "false"}
                      onClick={() => {
                        if (isFuture) return;
                        setOpen(false);
                        go({ month: key });
                      }}
                      className={cn(
                        "flex flex-col gap-1 rounded-lg border px-2 py-1.5 text-left text-[11px] transition",
                        isActiveMonth
                          ? "border-primary bg-primary/10 font-semibold text-primary"
                          : "border-border hover:border-primary/40 hover:bg-accent",
                        isFuture && "cursor-not-allowed border-dashed opacity-40 hover:bg-transparent",
                      )}
                    >
                      <span className="flex w-full items-center justify-between gap-1">
                        <span>{monthShortNameForLocale(monthNumber, locale)}</span>
                        <span
                          data-testid={`month-status-${key}`}
                          data-status={item?.status ?? "SEM_DADOS"}
                          title={
                            item?.status
                              ? t(item.hasSnapshot ? "period.healthTitleSnapshot" : "period.healthTitle", {
                                  status: statusLabel[item.status],
                                })
                              : t("period.healthNoSnapshot")
                          }
                          aria-label={
                            item?.status
                              ? t("period.healthAria", { status: statusLabel[item.status] })
                              : t("period.healthNone")
                          }
                          className={cn(
                            "size-2 shrink-0 rounded-full",
                            item?.status ? STATUS_DOT[item.status] : "bg-muted-foreground/30",
                          )}
                        />
                      </span>
                      <span className="flex items-center gap-1">
                        <span
                          data-testid={`month-bank-${key}`}
                          data-available={item?.hasBank ? "true" : "false"}
                          title={item?.hasBank ? t("period.bankAvailable") : t("period.bankMissing")}
                          aria-label={item?.hasBank ? t("period.bankAvailable") : t("period.bankMissing")}
                          className={cn(
                            "inline-flex size-4 items-center justify-center rounded",
                            item?.hasBank
                              ? "bg-sky-500/15 text-sky-600 dark:text-sky-300"
                              : "text-muted-foreground/30",
                          )}
                        >
                          <Landmark className="size-2.5" />
                        </span>
                        <span
                          data-testid={`month-card-${key}`}
                          data-available={item?.hasCard ? "true" : "false"}
                          title={item?.hasCard ? t("period.cardAvailable") : t("period.cardMissing")}
                          aria-label={item?.hasCard ? t("period.cardAvailable") : t("period.cardMissing")}
                          className={cn(
                            "inline-flex size-4 items-center justify-center rounded",
                            item?.hasCard
                              ? "bg-violet-500/15 text-violet-600 dark:text-violet-300"
                              : "text-muted-foreground/30",
                          )}
                        >
                          <CreditCard className="size-2.5" />
                        </span>
                        <span
                          data-testid={`month-payslip-${key}`}
                          data-available={item?.hasPayslip ? "true" : "false"}
                          title={item?.hasPayslip ? t("period.payslipAvailable") : t("period.payslipMissing")}
                          aria-label={item?.hasPayslip ? t("period.payslipAvailable") : t("period.payslipMissing")}
                          className={cn(
                            "inline-flex size-4 items-center justify-center rounded",
                            item?.hasPayslip
                              ? "bg-emerald-500/15 text-emerald-600 dark:text-emerald-300"
                              : "text-muted-foreground/30",
                          )}
                        >
                          <ReceiptText className="size-2.5" />
                        </span>
                      </span>
                    </button>
                  );
                })}
              </div>

              <div className="mt-3 flex flex-wrap items-center gap-x-3 gap-y-1 border-t pt-2 text-[9px] text-muted-foreground">
                <span className="inline-flex items-center gap-1">
                  <Landmark className="size-2.5 text-sky-600" /> {t("period.bank")}
                </span>
                <span className="inline-flex items-center gap-1">
                  <CreditCard className="size-2.5 text-violet-600" /> {t("period.card")}
                </span>
                <span className="inline-flex items-center gap-1">
                  <ReceiptText className="size-2.5 text-emerald-600" /> {t("period.payslip")}
                </span>
                <span className="inline-flex items-center gap-1">
                  <span className="size-2 rounded-full bg-emerald-500" /> {t("snapshotStatus.SAUDAVEL")}
                </span>
                <span className="inline-flex items-center gap-1">
                  <span className="size-2 rounded-full bg-amber-500" /> {t("snapshotStatus.ATENCAO")}
                </span>
                <span className="inline-flex items-center gap-1">
                  <span className="size-2 rounded-full bg-red-500" /> {t("snapshotStatus.CRITICO")}
                </span>
              </div>
            </div>
          ) : null}
        </div>

        <div className="flex items-center gap-1.5">
          <CalendarDays className="size-3.5 text-muted-foreground" />
          <Select
            value={period.days || period.range ? "" : period.month ?? ""}
            onChange={(event) => {
              if (event.target.value) go({ month: event.target.value });
            }}
            aria-label={t("period.monthReference")}
            className="h-8 w-auto min-w-[150px] text-[11px]"
          >
            <option value="" disabled>
              {t("period.monthPlaceholder")}
            </option>
            {options.map((month) => (
              <option key={month} value={month}>
                {formatMonthOptionLabel(month, locale)}
              </option>
            ))}
          </Select>
        </div>
        <Select
          value={period.days ? String(period.days) : ""}
          onChange={(event) => {
            const value = event.target.value;
            if (value) go({ days: value });
          }}
          aria-label={t("period.daysWindow")}
          className={cn("h-8 w-auto min-w-[150px] text-[11px]", !period.days && "text-muted-foreground")}
        >
          <option value="">{t("period.daysPlaceholder")}</option>
          {DAY_WINDOWS.map((days) => (
            <option key={days} value={days}>
              {t("period.lastDays", { days })}
            </option>
          ))}
        </Select>
        <span className="text-[11px] text-muted-foreground" data-testid="bank-period-label">
          {periodLabelForLocale(period, locale) || period.label}
        </span>
        {accounts.length > 0 ? (
          <div className="flex items-center gap-1.5">
            <Wallet className="size-3.5 text-muted-foreground" />
            <Select
              value={selectedAccountId ?? "all"}
              onChange={(event) => {
                const value = event.target.value;
                go({
                  ...periodQuery,
                  account: value === "all" ? "all" : value,
                });
              }}
              aria-label={t("dashboard.accounts.filterLabel")}
              data-testid="dashboard-account-filter"
              className="h-8 w-auto min-w-[160px] text-[11px]"
            >
              <option value="all">{t("dashboard.accounts.filterAll")}</option>
              {activeAccountOptions.map((account) => (
                <option key={account.id} value={account.id}>
                  {account.displayAlias ?? "Conta 01"}
                </option>
              ))}
            </Select>
          </div>
        ) : null}
      </div>
      <div className="flex flex-wrap items-center gap-2" role="tablist" aria-label={t("period.tablist")}>
        <ViewTab
          href={hrefFor("current")}
          active={view === "current"}
          label={t("dashboard.tab.current")}
          icon={Wallet}
          testId="tab-current"
        />
        <ViewTab
          href={hrefFor("card")}
          active={view === "card"}
          label={t("dashboard.tab.card")}
          icon={CreditCard}
          testId="tab-card"
        />
        <ViewTab
          href={hrefFor("work")}
          active={view === "work"}
          label={t("dashboard.tab.work")}
          icon={BriefcaseBusiness}
          testId="tab-work"
        />
        <ViewTab
          href={hrefFor("payslip")}
          active={view === "payslip"}
          label={t("dashboard.tab.payslip")}
          icon={ReceiptText}
          testId="tab-payslip"
        />
      </div>
    </div>
  );
}

function ViewTab({
  label,
  href,
  active = false,
  icon: Icon,
  testId,
}: {
  label: string;
  href: string;
  active?: boolean;
  icon?: React.ElementType;
  testId?: string;
}) {
  return (
    <Link
      href={href}
      role="tab"
      aria-selected={active}
      data-testid={testId}
      className={cn(
        "inline-flex items-center gap-1.5 rounded-full border px-3 py-1 text-[11px] transition",
        active
          ? "border-primary bg-primary/10 font-medium text-primary"
          : "border-border text-muted-foreground hover:border-primary/40",
      )}
    >
      {Icon ? <Icon className="size-3" /> : null}
      {label}
    </Link>
  );
}
