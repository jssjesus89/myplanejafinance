"use client";

import type { ChartId } from "@/lib/finance/chart-dtos";
import {
  PROTECTED_WATERMARK,
  buildSafeCsv,
  isSafeSvg,
  sanitizeExportFilename,
  sanitizeSvgString,
} from "@/lib/finance/export-safe";

export type ExportFormat = "CSV" | "PNG" | "SVG" | "PRINT";

async function auditExport(chartId: ChartId, format: ExportFormat, anonymizedIndex: boolean) {
  try {
    await fetch("/api/insights/export-audit", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      credentials: "same-origin",
      body: JSON.stringify({ chartId, format, anonymizedIndex }),
    });
  } catch {
    /* auditoria best-effort; nunca bloqueia o download local */
  }
}

function triggerDownload(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = filename;
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export function downloadSafeCsv(options: {
  chartId: ChartId;
  filename: string;
  rows: unknown[][];
  anonymizedIndex: boolean;
}) {
  const csv = buildSafeCsv(options.rows, { delimiter: ";" });
  const blob = new Blob([csv], { type: "text/csv;charset=utf-8" });
  const safeName = sanitizeExportFilename(options.filename, "grafico.csv");
  triggerDownload(blob, safeName.endsWith(".csv") ? safeName : `${safeName}.csv`);
  void auditExport(options.chartId, "CSV", options.anonymizedIndex);
}

function findChartSvg(container: HTMLElement | null): SVGSVGElement | null {
  if (!container) return null;
  const explicit = container.querySelector<SVGSVGElement>("[data-export-svg]");
  if (explicit) return explicit;
  const recharts = container.querySelector<SVGSVGElement>("svg.recharts-surface");
  if (recharts) return recharts;
  // Fallback: maior SVG da área do gráfico (evita ícones lucide pequenos).
  const candidates = Array.from(container.querySelectorAll<SVGSVGElement>("svg"));
  if (candidates.length === 0) return null;
  return candidates.reduce((best, current) => {
    const bestArea = best.getBoundingClientRect().width * best.getBoundingClientRect().height;
    const currentArea = current.getBoundingClientRect().width * current.getBoundingClientRect().height;
    return currentArea > bestArea ? current : best;
  });
}

function serializeSafeSvg(svg: SVGSVGElement, watermark: string | null): string {
  const clone = svg.cloneNode(true) as SVGSVGElement;
  const rect = svg.getBoundingClientRect();
  const width = Math.max(320, Math.round(rect.width || 720));
  const height = Math.max(180, Math.round(rect.height || 360));
  clone.setAttribute("xmlns", "http://www.w3.org/2000/svg");
  clone.setAttribute("width", String(width));
  clone.setAttribute("height", String(height));
  if (!clone.getAttribute("viewBox")) {
    clone.setAttribute("viewBox", `0 0 ${width} ${height}`);
  }
  const ns = "http://www.w3.org/2000/svg";
  const background = document.createElementNS(ns, "rect");
  background.setAttribute("width", "100%");
  background.setAttribute("height", "100%");
  background.setAttribute("fill", "#ffffff");
  clone.insertBefore(background, clone.firstChild);

  if (watermark) {
    const text = document.createElementNS(ns, "text");
    text.setAttribute("x", "16");
    text.setAttribute("y", String(height - 12));
    text.setAttribute("font-size", "11");
    text.setAttribute("font-family", "sans-serif");
    text.setAttribute("fill", "#0f766e");
    text.textContent = watermark;
    clone.appendChild(text);
  }
  const serialized = new XMLSerializer().serializeToString(clone);
  const safe = sanitizeSvgString(serialized);
  return safe;
}

export function downloadSafeSvg(options: {
  chartId: ChartId;
  filename: string;
  container: HTMLElement | null;
  anonymizedIndex: boolean;
}) {
  const svg = findChartSvg(options.container);
  if (!svg) return;
  const watermark = options.anonymizedIndex ? PROTECTED_WATERMARK : null;
  const safe = serializeSafeSvg(svg, watermark);
  if (!isSafeSvg(safe)) return;
  const blob = new Blob([safe], { type: "image/svg+xml;charset=utf-8" });
  const safeName = sanitizeExportFilename(options.filename, "grafico.svg");
  triggerDownload(blob, safeName.endsWith(".svg") ? safeName : `${safeName}.svg`);
  void auditExport(options.chartId, "SVG", options.anonymizedIndex);
}

export async function downloadSafePng(options: {
  chartId: ChartId;
  filename: string;
  container: HTMLElement | null;
  anonymizedIndex: boolean;
}): Promise<boolean> {
  const svg = findChartSvg(options.container);
  if (!svg) return false;
  const watermark = options.anonymizedIndex ? PROTECTED_WATERMARK : null;
  const safe = serializeSafeSvg(svg, watermark);
  if (!isSafeSvg(safe)) return false;
  const svgBlob = new Blob([safe], { type: "image/svg+xml;charset=utf-8" });
  const url = URL.createObjectURL(svgBlob);
  try {
    const image = new Image();
    image.decoding = "sync";
    await new Promise<void>((resolve, reject) => {
      image.onload = () => resolve();
      image.onerror = () => reject(new Error("svg_load_failed"));
      image.src = url;
    });
    const width = Math.max(640, image.naturalWidth || 960);
    const height = Math.max(360, image.naturalHeight || 540);
    const canvas = document.createElement("canvas");
    canvas.width = width;
    canvas.height = height;
    const context = canvas.getContext("2d");
    if (!context) return false;
    context.fillStyle = "#ffffff";
    context.fillRect(0, 0, width, height);
    // Desenha apenas o SVG sanitizado (sem HTML externo).
    context.drawImage(image, 0, 0, width, height);
    const pngBlob = await new Promise<Blob | null>((resolve) =>
      canvas.toBlob((blob) => resolve(blob), "image/png"),
    );
    if (!pngBlob) return false;
    const safeName = sanitizeExportFilename(options.filename, "grafico.png");
    triggerDownload(pngBlob, safeName.endsWith(".png") ? safeName : `${safeName}.png`);
    void auditExport(options.chartId, "PNG", options.anonymizedIndex);
    return true;
  } catch {
    return false;
  } finally {
    URL.revokeObjectURL(url);
  }
}

export function printSafeReport(chartId: ChartId, anonymizedIndex: boolean) {
  void auditExport(chartId, "PRINT", anonymizedIndex);
  if (typeof window !== "undefined") window.print();
}
