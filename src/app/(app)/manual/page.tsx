import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { readFile } from "node:fs/promises";
import path from "node:path";
import { getAuthenticatedUser } from "@/lib/auth/session";
import { ManualViewer } from "./manual-viewer";

export const metadata: Metadata = { title: "Manual do usuário" };
export const dynamic = "force-dynamic";

const FALLBACK = `# Manual indisponível

Não foi possível carregar \`docs/USER_MANUAL.md\` neste ambiente.
Consulte o arquivo no repositório ou a página de documentação técnica.`;

export default async function ManualPage() {
  const user = await getAuthenticatedUser();
  if (!user) redirect("/login");

  let markdown = FALLBACK;
  try {
    markdown = await readFile(path.join(process.cwd(), "docs", "USER_MANUAL.md"), "utf8");
  } catch {
    markdown = FALLBACK;
  }

  return <ManualViewer markdown={markdown} />;
}
