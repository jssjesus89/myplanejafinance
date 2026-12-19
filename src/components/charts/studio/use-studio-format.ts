"use client";

import * as React from "react";
import { usePrivacy } from "@/components/privacy/privacy-provider";
import { useI18n } from "@/lib/i18n/provider";

/**
 * Formatação dos gráficos respeitando Modo Discreto (máscara) e Modo Índice
 * (Base 100 / percentuais) sem jamais expor valores absolutos quando ocultos.
 */
export function useStudioFormat() {
  const privacy = usePrivacy();
  const i18n = useI18n();
  const [reducedMotion, setReducedMotion] = React.useState(false);
  React.useEffect(() => {
    const media = window.matchMedia("(prefers-reduced-motion: reduce)");
    const update = () => setReducedMotion(media.matches);
    update();
    media.addEventListener?.("change", update);
    return () => media.removeEventListener?.("change", update);
  }, []);
  const money = (value: number) =>
    privacy.indexMode ? privacy.formatIndex(value) : privacy.formatMoney(value);
  const compact = (value: number) =>
    privacy.stealth || privacy.indexMode
      ? privacy.stealth
        ? privacy.maskedNumber
        : `${Math.round(value)}`
      : privacy.formatCompactMoney(value);
  const share = (value: number, digits = 1) => privacy.formatShare(value, digits);
  const rate = (percent: number, digits = 2) =>
    privacy.stealth ? privacy.maskedNumber : privacy.formatShare(percent, digits);
  const index = (value: number | null | undefined, digits = 1) =>
    privacy.formatIndex(value, digits);
  return { ...privacy, ...i18n, money, compact, share, rate, index, reducedMotion };
}
