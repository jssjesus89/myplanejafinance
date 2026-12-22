"use client";

import * as React from "react";
import { cn } from "@/lib/utils";

const FOCUSABLE_SELECTOR = [
  "a[href]",
  "button:not([disabled])",
  "textarea:not([disabled])",
  "input:not([disabled])",
  "select:not([disabled])",
  "[tabindex]:not([tabindex='-1'])",
].join(",");

function getFocusable(panel: HTMLElement): HTMLElement[] {
  return Array.from(panel.querySelectorAll<HTMLElement>(FOCUSABLE_SELECTOR)).filter((node) => {
    if (node.hasAttribute("disabled")) return false;
    if (node.getAttribute("aria-hidden") === "true") return false;
    if (node.tabIndex < 0) return false;
    return node.getClientRects().length > 0;
  });
}

/**
 * Drawer lateral acessível (shadcn-style, sem dependência Radix):
 * - `role="dialog"`, `aria-modal="true"`, `aria-label` traduzido sem valores.
 * - Painel direito 520–580px no desktop; tela cheia no mobile com safe areas
 *   (`env(safe-area-inset-top/bottom)` do PWA standalone).
 * - Fecha por botão X, clique no overlay ou `Esc`; focus trap com Tab/Shift+Tab
 *   e restauração do foco ao elemento que abriu.
 * - Bloqueia o scroll do body enquanto aberto e preserva o fundo.
 * - `print-hide`: nunca aparece em exportações visuais/impressão.
 */
export function Drawer({
  open,
  onClose,
  ariaLabel,
  labelledBy,
  describedBy,
  testId = "drawer",
  className,
  children,
}: {
  open: boolean;
  onClose: () => void;
  /** Nome acessível traduzido — nunca inclui valores monetários. */
  ariaLabel: string;
  labelledBy?: string;
  describedBy?: string;
  testId?: string;
  className?: string;
  children: React.ReactNode;
}) {
  const panelRef = React.useRef<HTMLDivElement>(null);
  const restoreFocusRef = React.useRef<HTMLElement | null>(null);
  const onCloseRef = React.useRef(onClose);

  React.useEffect(() => {
    onCloseRef.current = onClose;
  }, [onClose]);

  React.useEffect(() => {
    if (!open) return;
    restoreFocusRef.current =
      document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";

    const panel = panelRef.current;
    const initial =
      panel?.querySelector<HTMLElement>("[data-drawer-initial-focus]") ?? panel ?? null;
    initial?.focus({ preventScroll: true });

    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.preventDefault();
        event.stopPropagation();
        onCloseRef.current();
        return;
      }
      if (event.key !== "Tab") return;
      const currentPanel = panelRef.current;
      if (!currentPanel) return;
      const focusable = getFocusable(currentPanel);
      if (focusable.length === 0) {
        event.preventDefault();
        currentPanel.focus({ preventScroll: true });
        return;
      }
      const first = focusable[0]!;
      const last = focusable[focusable.length - 1]!;
      const activeElement = document.activeElement;
      const inside = activeElement instanceof Node && currentPanel.contains(activeElement);
      if (event.shiftKey) {
        if (!inside || activeElement === first) {
          event.preventDefault();
          last.focus();
        }
      } else if (!inside || activeElement === last) {
        event.preventDefault();
        first.focus();
      }
    };

    document.addEventListener("keydown", onKeyDown, true);
    return () => {
      document.removeEventListener("keydown", onKeyDown, true);
      document.body.style.overflow = previousOverflow;
      const restore = restoreFocusRef.current;
      restoreFocusRef.current = null;
      if (restore && restore.isConnected) {
        restore.focus({ preventScroll: true });
      }
    };
  }, [open]);

  if (!open) return null;

  return (
    <div className="fixed inset-0 z-[70] print-hide" data-state="open" data-testid={`${testId}-root`}>
      <div
        className="absolute inset-0 bg-slate-950/55 backdrop-blur-sm animate-fade-in motion-reduce:animate-none"
        onClick={() => onCloseRef.current()}
        aria-hidden="true"
        data-testid={`${testId}-overlay`}
      />
      <div
        ref={panelRef}
        role="dialog"
        aria-modal="true"
        aria-label={ariaLabel}
        aria-labelledby={labelledBy}
        aria-describedby={describedBy}
        tabIndex={-1}
        data-testid={testId}
        className={cn(
          "absolute inset-y-0 right-0 flex h-full w-full flex-col overflow-hidden border-l bg-card text-card-foreground shadow-2xl outline-none",
          "pt-[env(safe-area-inset-top)] pb-[env(safe-area-inset-bottom)]",
          "animate-drawer-in motion-reduce:animate-none",
          "sm:w-[520px] md:w-[540px] lg:w-[560px] xl:w-[580px] sm:max-w-[600px]",
          "print-hide",
          className,
        )}
      >
        {children}
      </div>
    </div>
  );
}
