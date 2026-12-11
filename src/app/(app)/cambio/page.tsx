import type { Metadata } from "next";
import { ExchangePanel } from "./exchange-panel";

export const metadata: Metadata = { title: "Câmbio" };

export default function ExchangePage() {
  return <ExchangePanel />;
}
