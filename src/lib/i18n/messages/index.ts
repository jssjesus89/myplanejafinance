import type { Locale } from "@/lib/i18n/config";
import { ptBR, type Messages } from "./pt-BR";
import { enUS } from "./en-US";

export type { Messages };

export const MESSAGES: Record<Locale, Messages> = {
  "pt-BR": ptBR,
  "en-US": enUS,
};

export function getMessages(locale: Locale): Messages {
  return MESSAGES[locale] ?? MESSAGES["pt-BR"];
}
