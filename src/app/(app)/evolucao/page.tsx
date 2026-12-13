import type { Metadata } from "next";
import { EvolutionPanel } from "./evolution-panel";

export const metadata: Metadata = { title: "Evolução mensal" };

export default function EvolutionPage() {
  return <EvolutionPanel />;
}
