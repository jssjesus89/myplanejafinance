"use client";

import * as React from "react";
import { CalendarHeart, Info } from "lucide-react";
import { ChartCard } from "@/components/charts/studio/chart-card";
import { useStudioFormat } from "@/components/charts/studio/use-studio-format";
import type { InsightsHeartbeat } from "@/lib/finance/chart-dtos";
import { cn } from "@/lib/utils";

type HeartbeatDay = InsightsHeartbeat["days"][number];

const WEEKDAY_KEYS = ["mon", "tue", "wed", "thu", "fri", "sat", "sun"] as const;

function dayType(day: HeartbeatDay): "income" | "expense" | "transfer" | "none" {
  if (day.income >= day.expense && day.income >= day.transfer && day.income > 0) return "income";
  if (day.expense >= day.transfer && day.expense > 0) return "expense";
  if (day.transfer > 0) return "transfer";
  return "none";
}

const TYPE_CLASS: Record<ReturnType<typeof dayType>, string> = {
  income: "bg-emerald-600 dark:bg-emerald-400",
  expense: "bg-rose-600 dark:bg-rose-400",
  transfer: "bg-blue-600 dark:bg-blue-400",
  none: "bg-muted",
};

const TYPE_LABEL_KEY: Record<ReturnType<typeof dayType>, string> = {
  income: "insights.heartbeat.type.income",
  expense: "insights.heartbeat.type.expense",
  transfer: "insights.heartbeat.type.transfer",
  none: "insights.heartbeat.type.none",
};

/**
 * 5. Pulso de Liquidez — heatmap calendário do mês. No Modo Discreto exibe
 * apenas níveis de intensidade 1–5 (Baixo → Alto), sem valores em reais.
 */
export function CashflowHeartbeatMap({ data }: { data: InsightsHeartbeat }) {
  const fmt = useStudioFormat();
  const { t, locale } = fmt;
  const [selectedDate, setSelectedDate] = React.useState<string | null>(null);
  const selected = data.days.find((day) => day.date === selectedDate) ?? null;

  const [year, monthNumber] = data.month.split("-").map(Number);
  const firstWeekday = Number.isFinite(year) && Number.isFinite(monthNumber)
    ? (new Date(Date.UTC(year, monthNumber - 1, 1)).getUTCDay() + 6) % 7
    : 0;
  const cells: Array<HeartbeatDay | null> = [
    ...Array.from({ length: firstWeekday }, () => null),
    ...data.days,
  ];
  const weeks: Array<Array<HeartbeatDay | null>> = [];
  for (let i = 0; i < cells.length; i += 7) {
    const week = cells.slice(i, i + 7);
    while (week.length < 7) week.push(null);
    weeks.push(week);
  }

  const weekdayName = (index: number) => {
    const date = new Date(Date.UTC(2024, 0, 1 + index));
    return new Intl.DateTimeFormat(locale, { weekday: "short", timeZone: "UTC" }).format(date);
  };

  const dayAria = (day: HeartbeatDay) => {
    if (fmt.stealth) {
      return t("insights.heartbeat.dayAriaStealth", {
        day: fmt.formatDate(day.date),
        level: day.level,
      });
    }
    return t("insights.heartbeat.dayAria", {
      day: fmt.formatDate(day.date),
      level: day.level,
      income: fmt.money(day.income),
      expense: fmt.money(day.expense),
      transfer: fmt.money(day.transfer),
    });
  };

  const summary = t("insights.heartbeat.summary", {
    month: fmt.formatMonthLabel(data.month, "long"),
    income: fmt.money(data.monthTotals.income),
    expense: fmt.money(data.monthTotals.expense),
  });

  const table = {
    columns: [
      t("insights.table.date"),
      t("insights.table.level"),
      t("insights.table.income"),
      t("insights.table.expense"),
      t("insights.table.transfer"),
      t("insights.table.situation"),
    ],
    rows: data.days
      .filter((day) => day.level > 0 || day.scheduled)
      .map((day) => [
        fmt.formatDate(day.date),
        day.level,
        fmt.money(day.income),
        fmt.money(day.expense),
        fmt.money(day.transfer),
        day.scheduled
          ? t("insights.heartbeat.scheduled")
          : t(TYPE_LABEL_KEY[dayType(day)] as "insights.heartbeat.type.income"),
      ]),
  };

  return (
    <ChartCard
      id="cashflowHeartbeat"
      title={t("insights.heartbeat.title")}
      description={t("insights.heartbeat.description")}
      summary={summary}
      processing="server"
      table={table}
    >
      <div data-testid="cashflow-heartbeat-map" className="space-y-3">
        <div className="flex items-center justify-between gap-2">
          <p className="flex items-center gap-1.5 text-xs font-semibold">
            <CalendarHeart className="size-3.5 text-primary" aria-hidden="true" />
            {fmt.formatMonthLabel(data.month, "long")}
          </p>
          <div className="flex flex-wrap items-center gap-1 text-[9px] text-muted-foreground">
            <span className="inline-flex items-center gap-1">
              <span className="size-2 rounded-sm bg-emerald-600" aria-hidden="true" />
              {t("insights.heartbeat.type.income")}
            </span>
            <span className="inline-flex items-center gap-1">
              <span className="size-2 rounded-sm bg-rose-600" aria-hidden="true" />
              {t("insights.heartbeat.type.expense")}
            </span>
            <span className="inline-flex items-center gap-1">
              <span className="size-2 rounded-sm bg-blue-600" aria-hidden="true" />
              {t("insights.heartbeat.type.transfer")}
            </span>
            <span className="inline-flex items-center gap-1">
              <span className="size-2 rounded-sm border border-dashed border-amber-500" aria-hidden="true" />
              {t("insights.heartbeat.scheduled")}
            </span>
          </div>
        </div>

        <div className="overflow-x-auto">
          <div className="flex min-w-[300px] gap-1.5">
            <div className="grid grid-rows-7 gap-1 text-[8px] text-muted-foreground">
              {WEEKDAY_KEYS.map((_, index) => (
                <span key={index} className="flex h-5 items-center justify-end pr-0.5 capitalize">
                  {weekdayName(index)}
                </span>
              ))}
            </div>
            <div className="flex gap-1">
              {weeks.map((week, weekIndex) => (
                <div key={weekIndex} className="grid grid-rows-7 gap-1">
                  {week.map((day, dayIndex) => {
                    if (!day) {
                      return <span key={`empty-${weekIndex}-${dayIndex}`} className="size-5 rounded-[5px] bg-transparent" />;
                    }
                    const type = dayType(day);
                    return (
                      <button
                        key={day.date}
                        type="button"
                        onClick={() => setSelectedDate(day.date)}
                        aria-label={dayAria(day)}
                        title={dayAria(day)}
                        aria-pressed={selectedDate === day.date}
                        data-testid={`heartbeat-day-${day.date}`}
                        data-level={day.level}
                        data-scheduled={day.scheduled ? "true" : "false"}
                        className={cn(
                          "flex size-5 items-center justify-center rounded-[5px] text-[8px] font-bold text-white transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring sm:size-6 sm:text-[9px]",
                          TYPE_CLASS[type],
                          day.scheduled && "border border-dashed border-amber-500",
                          selectedDate === day.date && "ring-2 ring-primary ring-offset-1",
                        )}
                        style={{
                          opacity: day.level === 0 ? 0.35 : 0.25 + day.level * 0.15,
                        }}
                      >
                        {fmt.stealth && day.level > 0 ? day.level : ""}
                      </button>
                    );
                  })}
                </div>
              ))}
            </div>
          </div>
        </div>

        {selected ? (
          <div
            data-testid="heartbeat-selected-day"
            className="flex flex-wrap items-center justify-between gap-2 rounded-xl border bg-muted/30 px-3 py-2 text-[11px]"
          >
            <span className="font-medium">{fmt.formatDate(selected.date)}</span>
            <span>
              {t("insights.heartbeat.levelLabel", { level: selected.level })}
              {fmt.stealth ? "" : ` · ${fmt.money(selected.net)}`}
            </span>
            {selected.scheduled ? (
              <span className="rounded-full border border-amber-500/40 bg-amber-500/10 px-2 py-0.5 text-[9px] text-amber-800 dark:text-amber-200">
                {t("insights.heartbeat.scheduled")}
              </span>
            ) : null}
          </div>
        ) : null}

        <div className="flex items-center gap-1.5 rounded-lg border border-border/70 bg-muted/20 px-2.5 py-1.5 text-[10px] text-muted-foreground">
          <Info className="size-3 shrink-0" aria-hidden="true" />
          {fmt.stealth ? t("insights.heartbeat.stealthNote") : t("insights.heartbeat.note")}
        </div>
      </div>
    </ChartCard>
  );
}
