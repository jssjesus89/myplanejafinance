"use client";

import type { BiExportReportId } from "@/lib/finance/chart-dtos";
import {
  PROTECTED_WATERMARK,
  buildSafeCsv,
  sanitizeExportFilename,
} from "@/lib/finance/export-safe";

async function auditBiExport(
  chartId: BiExportReportId,
  format: "CSV" | "PNG" | "PRINT",
  anonymizedIndex: boolean,
): Promise<void> {
  try {
    await fetch("/api/insights/export-audit", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      credentials: "same-origin",
      body: JSON.stringify({ chartId, format, anonymizedIndex }),
    });
  } catch {
    /* auditoria best-effort; o download local nunca é bloqueado */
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

export function exportBiCsv(options: {
  chartId: BiExportReportId;
  filename: string;
  rows: unknown[][];
  anonymizedIndex: boolean;
}): boolean {
  if (options.rows.length < 2) return false;
  const csv = buildSafeCsv(options.rows, { delimiter: ";" });
  const blob = new Blob([csv], { type: "text/csv;charset=utf-8" });
  const safeName = sanitizeExportFilename(options.filename, "bi.csv");
  triggerDownload(blob, safeName.endsWith(".csv") ? safeName : `${safeName}.csv`);
  void auditBiExport(options.chartId, "CSV", options.anonymizedIndex);
  return true;
}

function truncateCell(value: unknown, maxChars: number): string {
  const text = value === null || value === undefined ? "" : String(value);
  return text.length > maxChars ? `${text.slice(0, maxChars - 1)}…` : text;
}

/**
 * Exportação PNG 100% local: desenha um cartão tabular no Canvas (sem
 * bibliotecas/CDN e sem HTML externo). As células já chegam formatadas e
 * mascaradas/em Base-100 quando aplicável.
 */
export async function exportBiPng(options: {
  chartId: BiExportReportId;
  filename: string;
  title: string;
  subtitle?: string;
  rows: unknown[][];
  anonymizedIndex: boolean;
  masked: boolean;
  printedAtLabel: string;
  maskedLabel: string;
  indexLabel: string;
  titleTemplate: string;
}): Promise<boolean> {
  if (options.rows.length < 2) return false;
  const header = options.rows[0] ?? [];
  const body = options.rows.slice(1, 26);
  const width = 1280;
  const rowHeight = 34;
  const height = Math.max(420, 190 + (body.length + 1) * rowHeight);
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext("2d");
  if (!ctx) return false;

  ctx.fillStyle = "#ffffff";
  ctx.fillRect(0, 0, width, height);
  ctx.fillStyle = "#0f766e";
  ctx.fillRect(0, 0, width, 14);
  ctx.fillStyle = "#0f172a";
  ctx.font = "700 30px sans-serif";
  const title = options.titleTemplate.replace("{name}", options.title);
  ctx.fillText(truncateCell(title, 72), 40, 70);
  ctx.fillStyle = "#475569";
  ctx.font = "400 15px sans-serif";
  if (options.subtitle) ctx.fillText(truncateCell(options.subtitle, 130), 40, 100);
  ctx.fillText(options.printedAtLabel, 40, 124);
  ctx.fillStyle = "#0f766e";
  ctx.font = "600 14px sans-serif";
  if (options.masked) {
    ctx.fillText(options.maskedLabel, 40, 150);
  } else if (options.anonymizedIndex) {
    ctx.fillText(options.indexLabel, 40, 150);
  }

  const columns = Math.max(1, header.length);
  const colWidth = (width - 80) / columns;
  const tableTop = 180;
  const drawRow = (cells: unknown[], y: number, isHeader: boolean) => {
    if (isHeader) {
      ctx.fillStyle = "#f1f5f9";
      ctx.fillRect(36, y - 24, width - 72, rowHeight);
    }
    ctx.strokeStyle = "#e2e8f0";
    ctx.beginPath();
    ctx.moveTo(36, y + 10);
    ctx.lineTo(width - 36, y + 10);
    ctx.stroke();
    ctx.fillStyle = isHeader ? "#0f172a" : "#1e293b";
    ctx.font = `${isHeader ? "700" : "400"} 15px sans-serif`;
    for (let index = 0; index < columns; index += 1) {
      const maxChars = Math.max(8, Math.floor(colWidth / 9));
      ctx.fillText(truncateCell(cells[index] ?? "", maxChars), 44 + index * colWidth, y);
    }
  };
  drawRow(header, tableTop, true);
  body.forEach((cells, index) => {
    drawRow(cells, tableTop + (index + 1) * rowHeight, false);
  });
  ctx.fillStyle = "#0f766e";
  ctx.font = "600 13px sans-serif";
  const watermark = options.anonymizedIndex ? PROTECTED_WATERMARK : options.maskedLabel;
  ctx.fillText(truncateCell(watermark, 140), 40, height - 24);

  const blob = await new Promise<Blob | null>((resolve) =>
    canvas.toBlob((value) => resolve(value), "image/png"),
  );
  if (!blob) return false;
  const safeName = sanitizeExportFilename(options.filename, "bi.png");
  triggerDownload(blob, safeName.endsWith(".png") ? safeName : `${safeName}.png`);
  void auditBiExport(options.chartId, "PNG", options.anonymizedIndex);
  return true;
}

export function printBiWidget(chartId: BiExportReportId, anonymizedIndex: boolean): void {
  void auditBiExport(chartId, "PRINT", anonymizedIndex);
  if (typeof window !== "undefined") window.print();
}
