import type { Metadata } from "next";
import { OfflineContent } from "./offline-content";

export const dynamic = "force-static";

export const metadata: Metadata = {
  title: "Offline — Consultor Financeiro",
  description: "Página offline do Consultor Financeiro, sem dados financeiros armazenados.",
  robots: { index: false, follow: false },
};

export default function OfflinePage() {
  return <OfflineContent />;
}
