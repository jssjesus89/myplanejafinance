"use client";

import * as React from "react";
import { Badge } from "@/components/ui/badge";
import { ChartCard } from "@/components/charts/studio/chart-card";
import { useStudioFormat } from "@/components/charts/studio/use-studio-format";
import type { InsightsPayslip } from "@/lib/finance/chart-dtos";
import { laborLawDictionary, type LaborLawKey } from "@/lib/finance/labor-law";

type BlockKey = "gross" | "deductions" | "advance" | "net" | "fgts" | "consignado";

const BLOCK_COLOR: Record<BlockKey, string> = {
  gross: "#059669",
  deductions: "#dc2626",
  advance: "#2563eb",
  net: "#0f766e",
  fgts: "#94a3b8",
  consignado: "#d97706",
};

/**
 * 7. Cachoeira Anatômica do Holerite: Vencimentos → Descontos → Adiantamento
 * (TRANSFER neutro) → Líquido; clique abre fundamentação legal (labor-law).
 */
export function PayslipWaterfallChart({ data }: { data: InsightsPayslip }) {
  const fmt = useStudioFormat();
  const { t, locale } = fmt;
  const [selectedBlock, setSelectedBlock] = React.useState<BlockKey | null>(null);

  if (!data.available) {
    return (
      <ChartCard
        id="payslipWaterfall"
        title={t("insights.payslip.title")}
        description={t("insights.payslip.description")}
        summary={t("insights.payslip.empty")}
        processing="server"
        table={{
          columns: [t("insights.table.block"), t("insights.table.value")],
          rows: [],
        }}
      >
        <p className="flex h-52 items-center justify-center text-sm text-muted-foreground" data-testid="payslip-waterfall-empty">
          {t("insights.payslip.empty")}
        </p>
      </ChartCard>
    );
  }

  const lawDictionary = laborLawDictionary(locale) as Partial<Record<LaborLawKey, {
    title: string;
    legalBasis: string;
    explanation: string;
  }>>;

  const blocks: Array<{
    key: BlockKey;
    label: string;
    value: number;
    signed: number;
    lawKeys: LaborLawKey[];
  }> = [
    {
      key: "gross",
      label: t("insights.payslip.gross"),
      value: data.grossTotal,
      signed: data.grossTotal,
      lawKeys: ["BASE_SALARY"],
    },
    {
      key: "deductions",
      label: t("insights.payslip.deductions"),
      value: data.deductionsTotal,
      signed: -data.deductionsTotal,
      lawKeys: (() => {
        const keys = Array.from(
          new Set(
            data.items
              .filter((item) => item.kind === "DEDUCTION" && item.lawKey)
              .map((item) => item.lawKey as LaborLawKey),
          ),
        );
        return keys.length > 0 ? keys : (["INSS", "IRRF"] as LaborLawKey[]);
      })(),
    },
    {
      key: "advance",
      label: t("insights.payslip.advance"),
      value: data.advanceTotal,
      signed: -data.advanceTotal,
      lawKeys: ["ADVANCE"],
    },
    {
      key: "net",
      label: t("insights.payslip.net"),
      value: data.netTotal,
      signed: data.netTotal,
      lawKeys: ["BASE_SALARY"],
    },
    {
      key: "fgts",
      label: t("insights.payslip.fgts"),
      value: data.fgtsMonth,
      signed: data.fgtsMonth,
      lawKeys: ["FGTS"],
    },
    {
      key: "consignado",
      label: t("insights.payslip.consignado"),
      value: data.consignadoTotal,
      signed: data.consignadoTotal,
      lawKeys: ["CONSIGNADO"],
    },
  ];

  const scaleMax = Math.max(1, data.grossTotal, data.netTotal, data.fgtsMonth, data.consignadoTotal);
  const baselineY = 168;
  const maxHeight = 128;
  const heightOf = (value: number) => Math.max(value > 0 ? 3 : 0, (value / scaleMax) * maxHeight);

  let running = 0;
  const geometry = blocks.slice(0, 4).map((block, index) => {
    const x = 20 + index * 84;
    if (block.key === "gross") {
      running = data.grossTotal;
      const h = heightOf(data.grossTotal);
      return { ...block, x, y: baselineY - h, height: h, floating: false };
    }
    if (block.key === "deductions" || block.key === "advance") {
      const start = running;
      const end = Math.max(0, running - block.value);
      running = end;
      const yTop = baselineY - heightOf(start);
      const yBottom = baselineY - heightOf(end);
      return { ...block, x, y: yTop, height: Math.max(2, yBottom - yTop), floating: true };
    }
    // net
    const h = heightOf(data.netTotal);
    return { ...block, x, y: baselineY - h, height: h, floating: false };
  });
  const fgtsBlock = blocks.find((block) => block.key === "fgts")!;
  const fgtsX = 20 + 4 * 84;
  const fgtsH = heightOf(data.fgtsMonth);
  const consignadoX = fgtsX;

  const selected = selectedBlock ? blocks.find((block) => block.key === selectedBlock) ?? null : null;
  const selectedLaws = selected
    ? selected.lawKeys
        .map((key) => lawDictionary[key])
        .filter((item): item is { title: string; legalBasis: string; explanation: string } => Boolean(item))
    : [];

  const summary = t("insights.payslip.summary", {
    gross: fmt.money(data.grossTotal),
    deductions: fmt.money(data.deductionsTotal),
    advance: fmt.money(data.advanceTotal),
    net: fmt.money(data.netTotal),
  });

  const table = {
    columns: [
      t("insights.table.block"),
      t("insights.table.type"),
      t("insights.table.value"),
      t("insights.table.legalBasis"),
    ],
    rows: [
      ...blocks.map((block) => [
        block.label,
        t(`insights.payslip.kind.${block.key}`),
        fmt.money(block.value),
        block.lawKeys
          .map((key) => lawDictionary[key]?.legalBasis ?? t("insights.payslip.generalLaw"))
          .join(" · "),
      ]),
      ...data.items.slice(0, 40).map((item) => [
        item.label,
        t(`insights.payslip.itemKind.${item.kind}`),
        fmt.money(item.amount),
        item.lawKey
          ? lawDictionary[item.lawKey]?.legalBasis ?? t("insights.payslip.generalLaw")
          : t("insights.payslip.generalLaw"),
      ]),
    ],
  };

  return (
    <ChartCard
      id="payslipWaterfall"
      title={t("insights.payslip.title")}
      description={t("insights.payslip.description")}
      summary={summary}
      processing="server"
      table={table}
    >
      <div data-testid="payslip-waterfall-chart" className="space-y-3">
        <div className="flex flex-wrap items-center gap-2">
          {data.referenceMonth ? (
            <Badge variant="outline">{fmt.formatMonthLabel(data.referenceMonth, "long")}</Badge>
          ) : null}
          {data.isProvisional ? (
            <Badge variant="warning">{t("insights.payslip.provisional")}</Badge>
          ) : (
            <Badge variant="success">{t("insights.payslip.definitive")}</Badge>
          )}
        </div>

        <div className="overflow-x-auto">
          <svg
            data-export-svg
            viewBox="0 0 520 220"
            className="h-auto w-full min-w-[460px]"
            role="group"
            aria-label={summary}
          >
            <line x1="10" y1={baselineY} x2="510" y2={baselineY} stroke="hsl(var(--border))" />
            {geometry.map((block) => (
              <g
                key={block.key}
                role="button"
                tabIndex={0}
                aria-label={`${block.label}: ${fmt.money(block.value)}`}
                data-testid={`payslip-block-${block.key}`}
                className="cursor-pointer focus-visible:outline-none"
                onClick={() => setSelectedBlock(block.key)}
                onKeyDown={(event) => {
                  if (event.key === "Enter" || event.key === " ") {
                    event.preventDefault();
                    setSelectedBlock(block.key);
                  }
                }}
              >
                <rect
                  x={block.x}
                  y={block.y}
                  width="60"
                  height={block.height}
                  rx="5"
                  fill={BLOCK_COLOR[block.key]}
                  fillOpacity={selectedBlock === block.key ? 1 : 0.82}
                  stroke={selectedBlock === block.key ? "#0f172a" : "transparent"}
                  strokeWidth="1.5"
                />
                <text x={block.x + 30} y={baselineY + 13} textAnchor="middle" fontSize="8" fill="hsl(var(--muted-foreground))">
                  {block.label}
                </text>
                <text x={block.x + 30} y={Math.max(10, block.y - 4)} textAnchor="middle" fontSize="8" fontWeight="700" fill="hsl(var(--foreground))">
                  {fmt.money(block.value)}
                </text>
              </g>
            ))}

            {/* FGTS: barra lateral informativa, fora da soma (cinza neutro) */}
            <g
              role="button"
              tabIndex={0}
              aria-label={`${fgtsBlock.label}: ${fmt.money(data.fgtsMonth)}`}
              data-testid="payslip-block-fgts"
              className="cursor-pointer"
              onClick={() => setSelectedBlock("fgts")}
              onKeyDown={(event) => {
                if (event.key === "Enter" || event.key === " ") {
                  event.preventDefault();
                  setSelectedBlock("fgts");
                }
              }}
            >
              <rect
                x={fgtsX}
                y={baselineY - fgtsH}
                width="32"
                height={fgtsH}
                rx="4"
                fill={BLOCK_COLOR.fgts}
                fillOpacity="0.6"
                stroke={BLOCK_COLOR.fgts}
                strokeDasharray="3 2"
              />
              <text x={fgtsX + 16} y={baselineY + 13} textAnchor="middle" fontSize="7.5" fill="hsl(var(--muted-foreground))">
                FGTS
              </text>
              <text x={fgtsX + 16} y={Math.max(10, baselineY - fgtsH - 4)} textAnchor="middle" fontSize="7.5" fill="hsl(var(--muted-foreground))">
                {fmt.money(data.fgtsMonth)}
              </text>
            </g>

            {/* Margem consignável: gauge semicircular (limite 35%) */}
            <g transform="translate(420, 84)" data-testid="payslip-margin-gauge">
              <path
                d="M -34 4 A 34 34 0 0 1 34 4"
                fill="none"
                stroke="hsl(var(--border))"
                strokeWidth="8"
                strokeLinecap="round"
              />
              <path
                d="M -34 4 A 34 34 0 0 1 34 4"
                fill="none"
                stroke={data.consignadoUsedPercent > data.consignadoLimitPercent * 0.8 ? "#d97706" : "#0f766e"}
                strokeWidth="8"
                strokeLinecap="round"
                pathLength="100"
                strokeDasharray={`${Math.min(100, (data.consignadoUsedPercent / Math.max(data.consignadoLimitPercent, 1)) * 100)} 100`}
              />
              <text x="0" y="-2" textAnchor="middle" fontSize="10" fontWeight="700" fill="hsl(var(--foreground))">
                {fmt.share(data.consignadoUsedPercent)}
              </text>
              <text x="0" y="10" textAnchor="middle" fontSize="7" fill="hsl(var(--muted-foreground))">
                {t("insights.payslip.marginLimit", { limit: data.consignadoLimitPercent })}
              </text>
              <text x="0" y="-18" textAnchor="middle" fontSize="7" fill="hsl(var(--muted-foreground))">
                {t("insights.payslip.marginTitle")}
              </text>
            </g>
          </svg>
        </div>

        <div className="flex flex-wrap gap-1.5">
          {blocks.map((block) => (
            <button
              key={block.key}
              type="button"
              onClick={() => setSelectedBlock(block.key)}
              data-testid={`payslip-block-button-${block.key}`}
              className="rounded-md border bg-background px-2 py-1 text-[10px] text-muted-foreground transition hover:bg-accent"
            >
              {block.label}
            </button>
          ))}
        </div>

        {selected ? (
          <div
            role="dialog"
            aria-label={t("insights.payslip.legalTitle")}
            data-testid="payslip-legal-popover"
            className="rounded-xl border border-primary/25 bg-primary/5 p-3 text-[11px]"
          >
            <div className="flex items-start justify-between gap-2">
              <p className="font-semibold">{selected.label}</p>
              <button
                type="button"
                onClick={() => setSelectedBlock(null)}
                className="text-[10px] font-medium text-primary underline-offset-4 hover:underline"
              >
                {t("insights.actions.close")}
              </button>
            </div>
            <p className="mt-1 text-muted-foreground">
              {t("insights.payslip.legalNote")}
            </p>
            <div className="mt-2 space-y-2">
              {selectedLaws.length > 0 ? (
                selectedLaws.map((law) => (
                  <div key={law.title} className="rounded-lg border bg-background/70 p-2">
                    <p className="font-semibold">{law.title}</p>
                    <p className="text-[10px] text-primary">{law.legalBasis}</p>
                    <p className="mt-0.5 text-[10px] leading-relaxed text-muted-foreground">
                      {law.explanation}
                    </p>
                  </div>
                ))
              ) : (
                <p className="text-[10px] text-muted-foreground">{t("insights.payslip.generalLaw")}</p>
              )}
            </div>
          </div>
        ) : null}

        <p className="text-[10px] text-muted-foreground">
          {t("insights.payslip.sideNote", { fgts: fmt.money(data.fgtsMonth) })}
        </p>
        {/* Mantém referência usada no cálculo de posicionamento do gauge. */}
        <span className="sr-only">{consignadoX}</span>
      </div>
    </ChartCard>
  );
}
