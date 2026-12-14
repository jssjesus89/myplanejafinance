"use client";

import { useRouter } from "next/navigation";
import Link from "next/link";
import { CalendarDays, CreditCard } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Select } from "@/components/ui/input";
import { DAY_WINDOWS } from "@/lib/finance/periods";
import { cn } from "@/lib/utils";

function monthLabel(month: string) {
  const [year, monthNumber] = month.split("-").map(Number);
  return new Intl.DateTimeFormat("pt-BR", { month: "long", year: "numeric" }).format(
    new Date(year, monthNumber - 1, 1, 12),
  );
}

export function BankPeriodFilter({
  months,
  period,
}: {
  months: string[];
  period: { month?: string; days?: number; range?: string; label: string };
}) {
  const router = useRouter();
  const options = months.length > 0 ? months : [period.month ?? ""];

  const go = (query: string) => router.push(`/dashboard?${query}`);

  return (
    <div className="flex flex-col gap-2">
      <div className="flex flex-wrap items-center gap-2">
        <div className="inline-flex rounded-lg border bg-card p-0.5">
          <Button
            type="button"
            variant={period.range === "current" ? "secondary" : "ghost"}
            size="sm"
            className="h-7 px-2 text-[11px]"
            onClick={() => go("range=current")}
          >
            Mês atual
          </Button>
          <Button
            type="button"
            variant={period.range === "last" ? "secondary" : "ghost"}
            size="sm"
            className="h-7 px-2 text-[11px]"
            onClick={() => go("range=last")}
          >
            Último mês
          </Button>
        </div>
        <div className="flex items-center gap-1.5">
          <CalendarDays className="size-3.5 text-muted-foreground" />
          <Select
            value={period.month ?? ""}
            onChange={(event) => go(`month=${event.target.value}`)}
            aria-label="Mês de referência"
            className="h-8 w-auto min-w-[150px] text-[11px]"
          >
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
            if (value) go(`days=${value}`);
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
      <div className="flex flex-wrap items-center gap-2">
        <BadgeSwitch active label="Conta corrente" href="/dashboard" />
        <BadgeSwitch label="Cartão de crédito" href="/cartao" icon />
      </div>
    </div>
  );
}

function BadgeSwitch({
  label,
  href,
  active = false,
  icon = false,
}: {
  label: string;
  href: string;
  active?: boolean;
  icon?: boolean;
}) {
  return (
    <Link
      href={href}
      className={cn(
        "inline-flex items-center gap-1.5 rounded-full border px-3 py-1 text-[11px] transition",
        active
          ? "border-primary bg-primary/10 font-medium text-primary"
          : "border-border text-muted-foreground hover:border-primary/40",
      )}
    >
      {icon ? <CreditCard className="size-3" /> : null}
      {label}
    </Link>
  );
}
