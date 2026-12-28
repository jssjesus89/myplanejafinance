"use client";

import * as React from "react";
import GridLayout, { useContainerWidth, verticalCompactor, type Layout } from "react-grid-layout";
import { useI18n } from "@/lib/i18n/provider";
import {
  BI_LAYOUT_COLS,
  createDefaultBiLayouts,
  type BiLayoutItem,
  type BiLayouts,
  type BiWidgetId,
} from "@/lib/bi/filter-schema";
import { validateBiLayouts } from "@/lib/bi/layout-validation";
import { cn } from "@/lib/utils";
import { BiCanvasActionsProvider } from "./bi-canvas-context";
import { BiKpiCard } from "./visuals/bi-kpi-card";
import { BiWaterfallWidget } from "./visuals/bi-waterfall";
import { BiPivotMatrixWidget } from "./visuals/bi-pivot-matrix";
import { BiDecompositionTreeWidget } from "./visuals/bi-decomposition-tree";
import { BiSmallMultiplesWidget } from "./visuals/bi-small-multiples";
import { BiWhatIfWidget } from "./visuals/bi-what-if";
import { BiThreeWidget } from "./three/bi-three-widget";
import { BI_WIDGET_TITLE_KEYS } from "./bi-slicers";

const MOBILE_WIDGET_HEIGHT: Record<BiWidgetId, string> = {
  kpiIncome: "min-h-[196px]",
  kpiExpenses: "min-h-[196px]",
  kpiResult: "min-h-[196px]",
  waterfall: "min-h-[350px]",
  pivot: "min-h-[380px]",
  decomposition: "min-h-[340px]",
  smallMultiples: "min-h-[380px]",
  whatIf: "min-h-[500px]",
  landscape3d: "min-h-[360px]",
  accountFlow3d: "min-h-[360px]",
  debtSurface3d: "min-h-[360px]",
};

function WidgetContent({ id }: { id: BiWidgetId }) {
  switch (id) {
    case "kpiIncome":
      return <BiKpiCard metric="income" />;
    case "kpiExpenses":
      return <BiKpiCard metric="expenses" />;
    case "kpiResult":
      return <BiKpiCard metric="result" />;
    case "waterfall":
      return <BiWaterfallWidget />;
    case "pivot":
      return <BiPivotMatrixWidget />;
    case "decomposition":
      return <BiDecompositionTreeWidget />;
    case "smallMultiples":
      return <BiSmallMultiplesWidget />;
    case "whatIf":
      return <BiWhatIfWidget />;
    case "landscape3d":
      return <BiThreeWidget kind="landscape" />;
    case "accountFlow3d":
      return <BiThreeWidget kind="accountFlow" />;
    case "debtSurface3d":
      return <BiThreeWidget kind="debtSurface" />;
    default:
      return null;
  }
}

function KeyboardResizeControls({
  item,
  cols,
  onResize,
}: {
  item: BiLayoutItem;
  cols: number;
  onResize: (w: number, h: number) => void;
}) {
  const { t } = useI18n();
  const name = t(BI_WIDGET_TITLE_KEYS[item.i]);
  return (
    <div
      className="absolute bottom-1 left-1 z-30 flex items-center gap-1 rounded-lg border bg-card/95 px-1.5 py-1 shadow-md print-hide"
      data-testid={`bi-keyboard-resize-${item.i}`}
    >
      <label className="flex items-center gap-1 text-[9px] text-muted-foreground">
        <span className="sr-only">{t("bi.widget.resizeWidth", { name })}</span>
        <input
          type="range"
          min={2}
          max={cols}
          step={1}
          value={Math.min(item.w, cols)}
          onChange={(event) => onResize(Number(event.target.value), item.h)}
          aria-label={t("bi.widget.resizeWidth", { name })}
          aria-valuetext={`${Math.min(item.w, cols)} / ${cols}`}
          className="h-3 w-14 cursor-ew-resize accent-teal-600"
          data-testid={`bi-resize-w-${item.i}`}
        />
      </label>
      <label className="flex items-center gap-1 text-[9px] text-muted-foreground">
        <span className="sr-only">{t("bi.widget.resizeHeight", { name })}</span>
        <input
          type="range"
          min={3}
          max={14}
          step={1}
          value={Math.min(Math.max(item.h, 3), 14)}
          onChange={(event) => onResize(item.w, Number(event.target.value))}
          aria-label={t("bi.widget.resizeHeight", { name })}
          aria-valuetext={`${Math.min(Math.max(item.h, 3), 14)}`}
          className="h-3 w-14 cursor-ns-resize accent-teal-600"
          data-testid={`bi-resize-h-${item.i}`}
        />
      </label>
    </div>
  );
}

export function BiCanvas({
  visibleWidgets,
  layouts,
  editMode,
  onLayoutChange,
  onHideWidget,
}: {
  visibleWidgets: BiWidgetId[];
  layouts: BiLayouts;
  editMode: boolean;
  onLayoutChange: (breakpoint: "lg" | "md", layout: BiLayoutItem[]) => void;
  onHideWidget: (id: BiWidgetId) => void;
}) {
  const { t } = useI18n();
  const { width, containerRef, mounted } = useContainerWidth({ initialWidth: 1280 });
  const [mobileViewport, setMobileViewport] = React.useState(false);
  React.useEffect(() => {
    const media = window.matchMedia("(max-width: 767px)");
    const update = () => setMobileViewport(media.matches);
    update();
    media.addEventListener?.("change", update);
    return () => media.removeEventListener?.("change", update);
  }, []);
  const isMobile = mobileViewport;
  const breakpoint: "lg" | "md" = width >= 1024 ? "lg" : "md";
  const cols = BI_LAYOUT_COLS[breakpoint];
  const visibleSet = React.useMemo(() => new Set<string>(visibleWidgets), [visibleWidgets]);
  // Ref otimista: teclas repetidas na alça de redimensionamento não podem
  // sobrescrever uma à outra antes do próximo render do React.
  const layoutsRef = React.useRef(layouts);
  React.useEffect(() => {
    layoutsRef.current = layouts;
  }, [layouts]);

  const activeLayout = React.useMemo<Layout>(() => {
    const items = layouts[breakpoint].filter((item) => visibleSet.has(item.i));
    return items.map((item) => ({ ...item, w: Math.min(item.w, cols) }));
  }, [breakpoint, cols, layouts, visibleSet]);

  const handleGridChange = React.useCallback(
    (nextLayout: Layout) => {
      if (!editMode) return;
      const changed: BiLayoutItem[] = nextLayout
        .filter((item) => visibleSet.has(item.i as BiWidgetId))
        .map((item) => ({
          i: item.i as BiWidgetId,
          x: Math.max(0, Math.min(Math.round(item.x), Math.max(0, cols - 1))),
          y: Math.max(0, Math.round(item.y)),
          w: Math.max(1, Math.min(Math.round(item.w), cols)),
          h: Math.max(2, Math.min(Math.round(item.h), 30)),
        }));
      const current = layoutsRef.current[breakpoint];
      const merged = current.map((item) => changed.find((entry) => entry.i === item.i) ?? item);
      for (const item of changed) {
        if (!merged.some((entry) => entry.i === item.i)) merged.push(item);
      }
      layoutsRef.current = { ...layoutsRef.current, [breakpoint]: merged };
      onLayoutChange(breakpoint, merged);
    },
    [breakpoint, cols, editMode, onLayoutChange, visibleSet],
  );

  const resizeVisibleWidget = React.useCallback(
    (widgetId: BiWidgetId, nextW: number, nextH: number) => {
      if (!editMode) return;
      const merged = layoutsRef.current[breakpoint].map((item) =>
        item.i === widgetId
          ? {
              ...item,
              w: Math.max(1, Math.min(Math.round(nextW), cols)),
              h: Math.max(2, Math.min(Math.round(nextH), 30)),
            }
          : item,
      );
      layoutsRef.current = { ...layoutsRef.current, [breakpoint]: merged };
      onLayoutChange(breakpoint, merged);
    },
    [breakpoint, cols, editMode, onLayoutChange],
  );

  const renderWidget = (widgetId: BiWidgetId) => (
    <WidgetContent id={widgetId} />
  );

  // Mobile (< 768px): pilha vertical limpa em 1 coluna, sem drag/resize.
  if (isMobile) {
    const sorted = [...layouts.lg]
      .filter((item) => visibleSet.has(item.i))
      .sort((a, b) => a.y - b.y || a.x - b.x);
    return (
      <BiCanvasActionsProvider value={{ onHideWidget }}>
        <div ref={containerRef} className="min-w-0" data-testid="bi-canvas-mobile" data-layout-mode="stack">
          <div className="flex flex-col gap-3">
            {sorted.map((item) => (
              <div
                key={item.i}
                className={cn("min-w-0 w-full", MOBILE_WIDGET_HEIGHT[item.i])}
                data-testid={`bi-mobile-item-${item.i}`}
              >
                <div className="relative h-full min-w-0">{renderWidget(item.i)}</div>
              </div>
            ))}
          </div>
          <p className="mt-2 text-[10px] text-muted-foreground print-hide">{t("bi.slicer.mobileNote")}</p>
        </div>
      </BiCanvasActionsProvider>
    );
  }

  return (
    <BiCanvasActionsProvider value={{ onHideWidget }}>
    <div ref={containerRef} className="min-w-0" data-testid="bi-canvas" data-layout-mode="grid">
      {!mounted ? (
        <div className="grid gap-3 sm:grid-cols-3" aria-busy="true">
          {visibleWidgets.slice(0, 6).map((id) => (
            <div key={id} className="h-40 animate-pulse rounded-2xl bg-muted/60 motion-reduce:animate-none" />
          ))}
        </div>
      ) : (
        <GridLayout
          width={width}
          layout={activeLayout}
          gridConfig={{
            cols,
            rowHeight: 40,
            margin: [12, 12],
            containerPadding: [0, 0],
            maxRows: 400,
          }}
          dragConfig={{
            enabled: editMode,
            handle: ".bi-drag-handle",
            cancel: ".bi-no-drag",
            threshold: 3,
          }}
          resizeConfig={{ enabled: editMode, handles: ["se"] }}
          compactor={verticalCompactor}
          onLayoutChange={handleGridChange}
          className={cn("bi-grid min-h-[240px]", editMode && "bi-grid-editing")}
          data-testid="bi-grid"
        >
          {visibleWidgets.map((widgetId) => {
            const layoutItem =
              activeLayout.find((item) => item.i === widgetId) ?? {
                i: widgetId,
                x: 0,
                y: 0,
                w: 4,
                h: 6,
              };
            return (
              <div
                key={widgetId}
                data-testid={`bi-grid-item-${widgetId}`}
                data-grid-w={layoutItem.w}
                data-grid-h={layoutItem.h}
                className="h-full min-w-0"
              >
                <div className="relative h-full min-w-0">
                  {renderWidget(widgetId)}
                  {editMode ? (
                    <KeyboardResizeControls
                      item={{
                        i: widgetId,
                        x: layoutItem.x,
                        y: layoutItem.y,
                        w: layoutItem.w,
                        h: layoutItem.h,
                      }}
                      cols={cols}
                      onResize={(w, h) => resizeVisibleWidget(widgetId, w, h)}
                    />
                  ) : null}
                </div>
              </div>
            );
          })}
        </GridLayout>
      )}
      {editMode ? (
        <p className="mt-2 text-[10px] text-muted-foreground print-hide">{t("bi.canvas.keyboardHint")}</p>
      ) : null}
    </div>
    </BiCanvasActionsProvider>
  );
}

/** Valida e normaliza layouts ao carregar do servidor (fallback seguro). */
export function normalizeLayoutsClient(input: unknown): BiLayouts {
  return validateBiLayouts(input) ?? createDefaultBiLayouts();
}
