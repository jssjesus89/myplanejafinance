"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  BriefcaseBusiness,
  CalendarDays,
  CreditCard,
  ReceiptText,
  Wallet,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Select } from "@/components/ui/input";
import { DAY_WINDOWS } from "@/lib/finance/periods";
import { cn } from "@/lib/utils";

export type DashboardView = "current" | "card" | "work" | "payslip";

function monthLabel(month: string) {
  const [year, monthNumber] = month.split("-").map(Number);
  return new Intl.DateTimeFormat("pt-BR", { month: "long", year: "numeric" }).format(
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
}: {
  months: string[];
  period: { month?: string; days?: number; range?: string; label: string };
  view?: DashboardView;
}) {
  const router = useRouter();
  const options = months.length > 0 ? months : [period.month ?? ""];

  const periodQuery: Record<string, string | undefined> = period.days
    ? { days: String(period.days) }
    : period.range === "current" || period.range === "last"
      ? { range: period.range }
      : { month: period.month };

  const viewQuery = view === "current" ? undefined : view;
  const go = (next: Record<string, string | undefined>) =>
    router.push(`/dashboard${toQuery({ ...next, view: viewQuery })}`);
  const hrefFor = (target: DashboardView) =>
    `/dashboard${toQuery({
      ...periodQuery,
      view: target === "current" ? undefined : target,
    })}`;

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
          >
            Mês atual
          </Button>
          <Button
            type="button"
            variant={period.range === "last" ? "secondary" : "ghost"}
            size="sm"
            className="h-7 px-2 text-[11px]"
            onClick={() => go({ range: "last" })}
          >
            Último mês
          </Button>
        </div>
        <div className="flex items-center gap-1.5">
          <CalendarDays className="size-3.5 text-muted-foreground" />
          <Select
            value={period.days || period.range ? "" : period.month ?? ""}
            onChange={(event) => {
              if (event.target.value) go({ month: event.target.value });
            }}
            aria-label="Mês de referência"
            className="h-8 w-auto min-w-[150px] text-[11px]"
          >
            <option value="" disabled>
              Mês de referência…
            </option>
            {options.map((month) => (
              <option key={month} value={month}>
                {monthLabel(month)}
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
          aria-label="Janela em dias"
          className={cn("h-8 w-auto min-w-[150px] text-[11px]", !period.days && "text-muted-foreground")}
        >
          <option value="">Janela em dias…</option>
          {DAY_WINDOWS.map((days) => (
            <option key={days} value={days}>
              Últimos {days} dias
            </option>
          ))}
        </Select>
        <span className="text-[11px] text-muted-foreground">{period.label}</span>
      </div>
      <div className="flex flex-wrap items-center gap-2" role="tablist" aria-label="Painéis do dashboard">
        <ViewTab
          href={hrefFor("current")}
          active={view === "current"}
          label="Conta corrente"
          icon={Wallet}
          testId="tab-current"
        />
        <ViewTab
          href={hrefFor("card")}
          active={view === "card"}
          label="Cartão de crédito"
          icon={CreditCard}
          testId="tab-card"
        />
        <ViewTab
          href={hrefFor("work")}
          active={view === "work"}
          label="Despesas de trabalho"
          icon={BriefcaseBusiness}
          testId="tab-work"
        />
        <ViewTab
          href={hrefFor("payslip")}
          active={view === "payslip"}
          label="Holerite"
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
