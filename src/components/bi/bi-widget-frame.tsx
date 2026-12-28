"use client";

import * as React from "react";
import { createPortal } from "react-dom";
import {
  Download,
  EyeOff,
  Image as ImageIcon,
  Maximize2,
  MoreHorizontal,
  Printer,
  Table2,
  X,
} from "lucide-react";
import { Alert } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { ChartPrivacyBadge } from "@/components/charts/studio/chart-privacy-badge";
import { usePrivacy } from "@/components/privacy/privacy-provider";
import { useI18n } from "@/lib/i18n/provider";
import type { BiExportReportId } from "@/lib/finance/chart-dtos";
import type { BiWidgetId } from "@/lib/bi/filter-schema";
import { cn } from "@/lib/utils";
import { useBiFilters } from "./bi-filter-provider";
import { useBiCanvasActions } from "./bi-canvas-context";
import { exportBiCsv, exportBiPng, printBiWidget } from "./bi-export";

class BiWidgetErrorBoundary extends React.Component<
  { children: React.ReactNode; title: string; resetKey?: string },
  { hasError: boolean; message: string }
> {
  constructor(props: { children: React.ReactNode; title: string; resetKey?: string }) {
    super(props);
    this.state = { hasError: false, message: "" };
  }

  static getDerivedStateFromError(error: unknown) {
    return {
      hasError: true,
      message: error instanceof Error ? error.message.slice(0, 160) : "Erro inesperado",
    };
  }

  componentDidUpdate(prevProps: { resetKey?: string }) {
    if (this.state.hasError && prevProps.resetKey !== this.props.resetKey) {
      this.setState({ hasError: false, message: "" });
    }
  }

  render() {
    if (this.state.hasError) {
      return (
        <Alert variant="destructive" className="m-2 text-xs" data-testid="bi-widget-error">
          {this.props.title}: {this.state.message}
        </Alert>
      );
    }
    return this.props.children;
  }
}

export type BiWidgetFrameProps = {
  id: string;
  exportId: BiExportReportId;
  title: string;
  subtitle?: string;
  icon?: React.ReactNode;
  children: React.ReactNode;
  table?: React.ReactNode;
  exportRows?: () => unknown[][];
  exportSubtitle?: string;
  actions?: React.ReactNode;
  onHide?: () => void;
  editHandle?: React.ReactNode;
  className?: string;
  bodyClassName?: string;
  showTableToggle?: boolean;
};

export function BiWidgetFrame({
  id,
  exportId,
  title,
  subtitle,
  icon,
  children,
  table,
  exportRows,
  exportSubtitle,
  actions,
  onHide,
  editHandle,
  className,
  bodyClassName,
  showTableToggle = true,
}: BiWidgetFrameProps) {
  const { t } = useI18n();
  const privacy = usePrivacy();
  const { filters, model } = useBiFilters();
  const canvasActions = useBiCanvasActions();
  const effectiveHide =
    onHide ??
    (canvasActions.onHideWidget
      ? () => canvasActions.onHideWidget?.(id as BiWidgetId)
      : undefined);
  const [focused, setFocused] = React.useState(false);
  const [showTable, setShowTable] = React.useState(false);
  const [menuOpen, setMenuOpen] = React.useState(false);
  const [exportingPng, setExportingPng] = React.useState(false);
  const focusTriggerRef = React.useRef<HTMLButtonElement>(null);
  const overlayCloseRef = React.useRef<HTMLButtonElement>(null);
  const bodyRef = React.useRef<HTMLDivElement>(null);
  const menuRef = React.useRef<HTMLDivElement>(null);
  const titleId = `bi-widget-title-${id}`;

  const closeFocus = React.useCallback(() => {
    setFocused(false);
    window.requestAnimationFrame(() => focusTriggerRef.current?.focus());
  }, []);

  React.useEffect(() => {
    if (!focused) return;
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    overlayCloseRef.current?.focus();
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.preventDefault();
        closeFocus();
      }
    };
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("keydown", onKeyDown);
      document.body.style.overflow = previousOverflow;
    };
  }, [focused, closeFocus]);

  React.useEffect(() => {
    if (!menuOpen) return;
    const onPointerDown = (event: MouseEvent) => {
      if (!menuRef.current?.contains(event.target as Node)) setMenuOpen(false);
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") setMenuOpen(false);
    };
    document.addEventListener("mousedown", onPointerDown);
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("mousedown", onPointerDown);
      document.removeEventListener("keydown", onKeyDown);
    };
  }, [menuOpen]);

  const anonymizedIndex = privacy.indexMode;
  const masked = privacy.stealth;

  const handleCsv = () => {
    const rows = exportRows?.() ?? [];
    exportBiCsv({
      chartId: exportId,
      filename: `consultor-bi-${id}${anonymizedIndex ? "-base100" : masked ? "-masked" : ""}.csv`,
      rows,
      anonymizedIndex,
    });
    setMenuOpen(false);
  };

  const handlePng = async () => {
    const rows = exportRows?.() ?? [];
    setExportingPng(true);
    try {
      await exportBiPng({
        chartId: exportId,
        filename: `consultor-bi-${id}${anonymizedIndex ? "-base100" : masked ? "-masked" : ""}.png`,
        title,
        subtitle: exportSubtitle ?? subtitle,
        rows,
        anonymizedIndex,
        masked,
        printedAtLabel: t("bi.export.printedAt", {
          date: new Intl.DateTimeFormat(undefined, { dateStyle: "short", timeStyle: "short" }).format(new Date()),
        }),
        maskedLabel: t("bi.export.masked"),
        indexLabel: t("bi.export.index"),
        titleTemplate: t("bi.export.pngTitle"),
      });
    } finally {
      setExportingPng(false);
      setMenuOpen(false);
    }
  };

  const handlePrint = () => {
    printBiWidget(exportId, anonymizedIndex);
    setMenuOpen(false);
  };

  const renderBody = () => {
    if (showTableToggle && showTable && table) {
      return <div className="scroll-thin h-full w-full overflow-auto p-1">{table}</div>;
    }
    return children;
  };

  const header = (inOverlay: boolean) => (
    <div className="flex items-start justify-between gap-2 border-b border-border/50 px-3 pb-2 pt-2.5">
      <div className="flex min-w-0 items-start gap-2">
        {editHandle}
        <div className="min-w-0">
          <h3 id={titleId} className="flex flex-wrap items-center gap-1.5 text-sm font-semibold tracking-tight">
            {icon ? <span className="text-primary" aria-hidden="true">{icon}</span> : null}
            <span className="truncate">{title}</span>
            {anonymizedIndex ? (
              <Badge variant="secondary" className="text-[9px]" data-testid={`bi-index-pill-${id}`}>
                {t("privacy.bar.indexActive")}
              </Badge>
            ) : null}
            {privacy.stealth ? (
              <Badge variant="warning" className="text-[9px]">
                {t("privacy.bar.stealthActive")}
              </Badge>
            ) : null}
            {filters.crossFilterSource ? (
              <Badge variant="outline" className="text-[9px]" data-testid={`bi-crossfilter-badge-${id}`}>
                {t("bi.widget.crossFiltered")}
              </Badge>
            ) : null}
            {model.totals.manualCount > 0 && !privacy.stealth ? (
              <Badge
                variant="warning"
                className="text-[9px]"
                data-testid={`bi-manual-count-badge-${id}`}
                title={t("bi.drillThrough.manualBadge")}
              >
                {t("bi.widget.manualCount", { count: model.totals.manualCount })}
              </Badge>
            ) : null}
          </h3>
          {subtitle ? (
            <p className="mt-0.5 line-clamp-2 text-[10px] leading-relaxed text-muted-foreground">
              {subtitle}
            </p>
          ) : null}
        </div>
      </div>
      <div className="print-hide flex shrink-0 items-center gap-0.5">
        {actions}
        {showTableToggle && table ? (
          <Button
            type="button"
            size="icon"
            variant={showTable ? "secondary" : "ghost"}
            className="size-7"
            onClick={() => setShowTable((value) => !value)}
            aria-pressed={showTable}
            aria-label={t("bi.widget.table")}
            title={t("bi.widget.table")}
            data-testid={`bi-widget-table-toggle-${id}`}
          >
            <Table2 className="size-3.5" aria-hidden="true" />
          </Button>
        ) : null}
        <ChartPrivacyBadge chartId={`bi-${id}`} processing="local" />
        <div className="relative" ref={menuRef}>
          <Button
            type="button"
            size="icon"
            variant="ghost"
            className="size-7"
            onClick={() => setMenuOpen((value) => !value)}
            aria-expanded={menuOpen}
            aria-haspopup="menu"
            aria-label={t("bi.widget.actions", { name: title })}
            data-testid={`bi-widget-menu-${id}`}
          >
            <MoreHorizontal className="size-3.5" aria-hidden="true" />
          </Button>
          {menuOpen ? (
            <div
              role="menu"
              className="absolute right-0 top-8 z-50 w-48 rounded-xl border bg-popover p-1 text-xs text-popover-foreground shadow-xl"
              data-testid={`bi-widget-menu-list-${id}`}
            >
              <button
                type="button"
                role="menuitem"
                className="flex w-full items-center gap-2 rounded-lg px-2 py-1.5 text-left hover:bg-accent disabled:opacity-50"
                onClick={handleCsv}
                disabled={!exportRows}
                data-testid={`bi-export-csv-${id}`}
              >
                <Download className="size-3.5" aria-hidden="true" /> {t("bi.widget.exportCsv")}
              </button>
              <button
                type="button"
                role="menuitem"
                className="flex w-full items-center gap-2 rounded-lg px-2 py-1.5 text-left hover:bg-accent disabled:opacity-50"
                onClick={() => void handlePng()}
                disabled={!exportRows || exportingPng}
                data-testid={`bi-export-png-${id}`}
              >
                <ImageIcon className="size-3.5" aria-hidden="true" /> {t("bi.widget.exportPng")}
              </button>
              <button
                type="button"
                role="menuitem"
                className="flex w-full items-center gap-2 rounded-lg px-2 py-1.5 text-left hover:bg-accent"
                onClick={handlePrint}
                data-testid={`bi-export-print-${id}`}
              >
                <Printer className="size-3.5" aria-hidden="true" /> {t("bi.widget.print")}
              </button>
              {!inOverlay && !focused ? (
                <button
                  type="button"
                  role="menuitem"
                  className="flex w-full items-center gap-2 rounded-lg px-2 py-1.5 text-left hover:bg-accent"
                  onClick={() => {
                    setMenuOpen(false);
                    setFocused(true);
                  }}
                  data-testid={`bi-focus-${id}`}
                >
                  <Maximize2 className="size-3.5" aria-hidden="true" /> {t("bi.widget.focus")}
                </button>
              ) : null}
              {!inOverlay && effectiveHide ? (
                <button
                  type="button"
                  role="menuitem"
                  className="flex w-full items-center gap-2 rounded-lg px-2 py-1.5 text-left hover:bg-accent"
                  onClick={() => {
                    setMenuOpen(false);
                    effectiveHide();
                  }}
                  data-testid={`bi-hide-${id}`}
                >
                  <EyeOff className="size-3.5" aria-hidden="true" /> {t("bi.widget.hide")}
                </button>
              ) : null}
            </div>
          ) : null}
        </div>
        {!inOverlay ? (
          <Button
            ref={focusTriggerRef}
            type="button"
            size="icon"
            variant="ghost"
            className="size-7"
            onClick={() => setFocused(true)}
            aria-label={t("bi.widget.focus")}
            title={t("bi.widget.focus")}
            data-testid={`bi-focus-button-${id}`}
          >
            <Maximize2 className="size-3.5" aria-hidden="true" />
          </Button>
        ) : null}
      </div>
    </div>
  );

  const body = (
    <BiWidgetErrorBoundary title={title} resetKey={`${id}:${anonymizedIndex}:${privacy.stealth}`}>
      <div ref={bodyRef} className={cn("scroll-thin relative min-h-0 flex-1 overflow-auto p-2.5", bodyClassName)}>
        {renderBody()}
      </div>
    </BiWidgetErrorBoundary>
  );

  return (
    <>
      <Card
        data-testid={`bi-widget-${id}`}
        data-bi-widget={id}
        data-bi-index={anonymizedIndex ? "true" : "false"}
        data-bi-stealth={privacy.stealth ? "true" : "false"}
        className={cn(
          "bento-card print-card flex h-full min-h-0 flex-col overflow-visible rounded-2xl border-border/60 bg-card/90 shadow-soft backdrop-blur-sm",
          className,
        )}
      >
        {header(false)}
        {focused ? (
          <div className="flex min-h-0 flex-1 items-center justify-center p-3 text-[11px] text-muted-foreground">
            {t("bi.widget.focus")}…
          </div>
        ) : (
          body
        )}
      </Card>

      {focused && typeof document !== "undefined"
        ? createPortal(
            <div
              role="dialog"
              aria-modal="true"
              aria-labelledby={titleId}
              data-testid="bi-focus-overlay"
              className="fixed inset-0 z-[80] flex flex-col bg-background/95 p-2 backdrop-blur-md sm:p-6"
            >
              <div className="mx-auto flex h-full min-h-0 w-full max-w-[1600px] flex-col overflow-hidden rounded-2xl border border-border/70 bg-card shadow-2xl">
                <div className="flex items-center justify-between border-b border-border/60 px-4 py-2.5">
                  <div className="min-w-0">
                    <p className="truncate text-base font-semibold">{title}</p>
                    {subtitle ? (
                      <p className="truncate text-[11px] text-muted-foreground">{subtitle}</p>
                    ) : null}
                  </div>
                  <div className="flex items-center gap-1.5">
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      onClick={closeFocus}
                      data-testid="bi-focus-close"
                    >
                      <X className="size-3.5" aria-hidden="true" />
                      {t("bi.widget.exitFocus")}
                    </Button>
                    <Button
                      ref={overlayCloseRef}
                      type="button"
                      size="icon"
                      variant="ghost"
                      onClick={closeFocus}
                      aria-label={t("bi.widget.exitFocus")}
                    >
                      <X className="size-4" aria-hidden="true" />
                    </Button>
                  </div>
                </div>
                <div className="scroll-thin relative min-h-0 flex-1 overflow-auto p-3">
                  <BiWidgetErrorBoundary title={title} resetKey={`${id}:overlay`}>
                    {renderBody()}
                  </BiWidgetErrorBoundary>
                </div>
              </div>
            </div>,
            document.body,
          )
        : null}
    </>
  );
}
