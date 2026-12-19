"use client";

import { Cell, Pie, PieChart, ResponsiveContainer, Tooltip } from "recharts";
import { AmountValue } from "@/components/ui/amount-value";
import { usePrivacy } from "@/components/privacy/privacy-provider";
import { useI18n } from "@/lib/i18n/provider";

type Slice = { name: string; value: number; color: string };

function ChartTooltip({
  active,
  payload,
}: {
  active?: boolean;
  payload?: Array<{ payload: Slice }>;
}) {
  const { formatCurrency } = useI18n();
  const privacy = usePrivacy();
  if (!active || !payload?.length) return null;
  const slice = payload[0].payload;
  return (
    <div className="rounded-lg border bg-card px-3 py-2 text-xs shadow-soft">
      <p className="font-medium">{slice.name}</p>
      <p className="mt-0.5 inline-flex items-center gap-1 font-semibold tabular-nums money-out">
        <span aria-hidden="true">−</span>
        {privacy.maskAmounts ? privacy.maskedValue : formatCurrency(Math.abs(slice.value))}
      </p>
    </div>
  );
}

export function CategoryChart({
  data,
  onSelect,
}: {
  data: Slice[];
  /** Quando informado, fatias e legenda ficam clicáveis (drill-down). */
  onSelect?: (name: string) => void;
}) {
  const { t, formatPercent } = useI18n();
  const total = data.reduce((acc, item) => acc + item.value, 0);

  if (!data.length) {
    return (
      <div className="flex h-56 items-center justify-center text-sm text-muted-foreground">
        {t("chart.category.empty")}
      </div>
    );
  }

  return (
    <div className="grid items-center gap-4 sm:grid-cols-[1fr_1.1fr]">
      <div className="relative h-56">
        <ResponsiveContainer width="100%" height="100%">
          <PieChart>
            <Pie
              data={data}
              dataKey="value"
              nameKey="name"
              innerRadius={62}
              outerRadius={90}
              paddingAngle={2}
              strokeWidth={0}
              className={onSelect ? "cursor-pointer" : undefined}
              onClick={(_entry, index) => {
                const slice = data[index];
                if (slice && onSelect) onSelect(slice.name);
              }}
            >
              {data.map((entry) => (
                <Cell
                  key={entry.name}
                  fill={entry.color}
                  style={onSelect ? { cursor: "pointer" } : undefined}
                />
              ))}
            </Pie>
            <Tooltip content={<ChartTooltip />} />
          </PieChart>
        </ResponsiveContainer>
        <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center gap-0.5">
          <span className="text-[10px] uppercase tracking-wider text-muted-foreground">
            {t("common.total")}
          </span>
          <AmountValue value={total} transactionType="EXPENSE" className="text-lg tracking-tight" />
        </div>
      </div>

      <ul className="space-y-1.5">
        {data.slice(0, 6).map((item) => {
          const content = (
            <>
              <span
                className="size-2.5 shrink-0 rounded-full"
                style={{ backgroundColor: item.color }}
              />
              <span className="min-w-0 flex-1 truncate text-muted-foreground">{item.name}</span>
              <AmountValue value={item.value} transactionType="EXPENSE" className="text-xs" />
              <span className="w-10 text-right text-[10px] text-muted-foreground">
                {total > 0 ? formatPercent(item.value / total, 0) : "0%"}
              </span>
            </>
          );
          return (
            <li key={item.name}>
              {onSelect ? (
                <button
                  type="button"
                  onClick={() => onSelect(item.name)}
                  data-testid={`category-legend-${item.name}`}
                  className="flex w-full items-center gap-2 rounded-md px-1 py-0.5 text-left text-xs transition hover:bg-accent"
                >
                  {content}
                </button>
              ) : (
                <div className="flex items-center gap-2 px-1 py-0.5 text-xs">{content}</div>
              )}
            </li>
          );
        })}
      </ul>
    </div>
  );
}
