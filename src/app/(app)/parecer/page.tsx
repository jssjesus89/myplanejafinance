import type { Metadata } from "next";
import { AdvisoryPanel } from "./advisory-panel";

export const metadata: Metadata = { title: "Parecer do Consultor" };

export default function AdvisoryPage() {
  return <AdvisoryPanel />;
}
