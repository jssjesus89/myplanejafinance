"use client";

import * as React from "react";
import { Banknote, Building2, Play, RotateCcw, ShieldCheck } from "lucide-react";
import { Button } from "@/components/ui/button";
import { ChartCard } from "@/components/charts/studio/chart-card";
import { useStudioFormat } from "@/components/charts/studio/use-studio-format";
import type { InsightsCorporateFloat } from "@/lib/finance/chart-dtos";
import { cn } from "@/lib/utils";

const NODE_COLORS = {
  personal: "#059669",
  workPending: "#d97706",
  workReceived: "#2563eb",
  pocket: "#0f766e",
} as const;

type FlowId = keyof typeof NODE_COLORS;

/**
 * 3. Ponte do "Float Corporativo" — SVG puro (Sankey minimalista) mostrando
 * Vida Pessoal x Trabalho/Reembolsos, Efeito Máscara e simulação local de
 * reembolsos pagos hoje.
 */
export function CorporateFloatBridge({ data }: { data: InsightsCorporateFloat }) {
  const fmt = useStudioFormat();
  const { t } = fmt;
  const [simulated, setSimulated] = React.useState(false);

  const pending = simulated ? 0 : data.pending;
  const pocket = simulated ? data.pocketBalance + data.pending : data.pocketBalance;
  const effectMask = simulated ? 0 : data.effectMaskAmount;

  const nodes: Array<{ id: FlowId; value: number; icon: React.ElementType }> = [
    { id: "personal", value: data.personalExpenses, icon: Banknote },
    { id: "workPending", value: pending, icon: Building2 },
    { id: "workReceived", value: data.received, icon: Building2 },
    { id: "pocket", value: pocket, icon: ShieldCheck },
  ];
  const maxValue = Math.max(1, ...nodes.map((node) => node.value));

  const label = (id: FlowId) => t(`insights.float.node.${id}`);
  const summary = t("insights.float.summary", {
    personal: fmt.money(data.personalExpenses),
    pending: fmt.money(pending),
    mask: fmt.money(effectMask),
  });

  const table = {
    columns: [t("insights.table.flow"), t("insights.table.value"), t("insights.table.share")],
    rows: [
      [label("personal"), fmt.money(data.personalExpenses), fmt.share(data.personalSharePercent)],
      [label("workPending"), fmt.money(pending), fmt.share(100 - data.personalSharePercent)],
      [label("workReceived"), fmt.money(data.received), fmt.share(data.personalSharePercent > 0 ? (data.received / Math.max(data.totalExpenses, 0.01)) * 100 : 0)],
      [label("pocket"), fmt.money(pocket), "—"],
      [t("insights.float.maskLabel"), fmt.money(effectMask), fmt.share(simulated ? 0 : data.effectMaskSharePercent)],
    ],
  };

  return (
    <ChartCard
      id="corporateFloat"
      title={t("insights.float.title")}
      description={t("insights.float.description")}
      summary={summary}
      processing="server"
      table={table}
      actions={
        <Button
          type="button"
          size="sm"
          variant={simulated ? "default" : "outline"}
          className="h-8 gap-1.5 text-[11px]"
          onClick={() => setSimulated((value) => !value)}
          data-testid="corporate-float-simulate"
          aria-pressed={simulated}
        >
          {simulated ? <RotateCcw className="size-3.5" aria-hidden="true" /> : <Play className="size-3.5" aria-hidden="true" />}
          {simulated ? t("insights.float.simulated") : t("insights.float.simulate")}
        </Button>
      }
    >
      <div data-testid="corporate-float-bridge" className="space-y-3">
        <div className="overflow-x-auto">
          <svg
            data-export-svg
            viewBox="0 0 720 260"
            className="h-auto min-w-[560px] w-full"
            role="group"
            aria-label={summary}
          >
            <defs>
              <marker id="float-arrow" markerWidth="8" markerHeight="8" refX="6" refY="4" orient="auto">
                <path d="M0,0 L8,4 L0,8 z" fill="#64748b" />
              </marker>
            </defs>
            <rect x="0" y="0" width="720" height="260" fill="transparent" />
            {nodes.map((node, index) => {
              const y = 20 + index * 58;
              const width = Math.max(6, (node.value / maxValue) * 270);
              const Icon = node.icon;
              return (
                <g key={node.id} data-testid={`float-node-${node.id}`}>
                  <text x="8" y={y + 15} fontSize="10" fontWeight="600" fill="hsl(var(--foreground))">
                    {label(node.id)}
                  </text>
                  <rect
                    x="150"
                    y={y}
                    width={width}
                    height="26"
                    rx="8"
                    fill={NODE_COLORS[node.id]}
                    fillOpacity="0.86"
                    className="transition-all duration-700 motion-reduce:transition-none"
                  />
                  <text x={150 + width + 8} y={y + 17} fontSize="10" fontWeight="700" fill="hsl(var(--muted-foreground))">
                    {fmt.money(node.value)}
                  </text>
                  <Icon x="126" y={y + 7} width="12" height="12" color={NODE_COLORS[node.id]} aria-hidden="true" />
                  {index < nodes.length - 1 ? (
                    <line
                      x1="150"
                      y1={y + 30}
                      x2="150"
                      y2={y + 52}
                      stroke="#94a3b8"
                      strokeWidth="1.2"
                      strokeDasharray="3 3"
                      markerEnd="url(#float-arrow)"
                    />
                  ) : null}
                </g>
              );
            })}
            <g transform="translate(500, 24)">
              <rect
                width="204"
                height="132"
                rx="14"
                fill="#fffbeb"
                stroke="#f59e0b"
                strokeOpacity="0.4"
              />
              <text x="14" y="24" fontSize="10" fontWeight="700" fill="#92400e">
                {t("insights.float.maskTitle")}
              </text>
              <text x="14" y="52" fontSize="20" fontWeight="700" fill="#b45309" data-testid="corporate-float-mask">
                {fmt.money(effectMask)}
              </text>
              <text x="14" y="70" fontSize="9" fill="#92400e">
                {t("insights.float.maskShare", { share: fmt.share(simulated ? 0 : data.effectMaskSharePercent) })}
              </text>
              <text x="14" y="94" fontSize="9" fill="#78350f">
                {t("insights.float.overdraft")}: {fmt.money(data.overdraftUsed)}
              </text>
              <text x="14" y="110" fontSize="9" fill="#78350f">
                {t("insights.float.invoice")}: {fmt.money(data.cardInvoice)}
              </text>
            </g>
          </svg>
        </div>
        <p
          className={cn(
            "rounded-lg border px-3 py-2 text-[11px]",
            simulated
              ? "border-emerald-500/30 bg-emerald-500/10 text-emerald-800 dark:text-emerald-200"
              : "border-border bg-muted/30 text-muted-foreground",
          )}
        >
          {simulated ? t("insights.float.simulatedNote") : t("insights.float.maskHint")}
        </p>
      </div>
    </ChartCard>
  );
}
