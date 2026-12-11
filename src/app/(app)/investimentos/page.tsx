import type { Metadata } from "next";
import { InvestmentsPanel } from "./investments-panel";

export const metadata: Metadata = { title: "Investimentos" };

export default function InvestmentsPage() {
  return <InvestmentsPanel />;
}
