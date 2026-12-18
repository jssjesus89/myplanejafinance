import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { readFile } from "node:fs/promises";
import path from "node:path";
import { getAuthenticatedUser } from "@/lib/auth/session";
import { getServerLocale } from "@/lib/i18n/server";
import { getMessages } from "@/lib/i18n/messages";
import { ManualViewer } from "./manual-viewer";

export async function generateMetadata(): Promise<Metadata> {
  const locale = await getServerLocale();
  return { title: getMessages(locale)["meta.manual"] };
}
export const dynamic = "force-dynamic";

const FALLBACK_PT = `# Manual indisponível

Não foi possível carregar \`docs/USER_MANUAL.md\` neste ambiente.
Consulte o arquivo no repositório ou a página de documentação técnica.`;

const FALLBACK_EN = `# Manual unavailable

Could not load \`docs/USER_MANUAL.en.md\` in this environment.
Check the file in the repository or the technical documentation page.`;

export default async function ManualPage() {
  const user = await getAuthenticatedUser();
  if (!user) redirect("/login");
  const locale = await getServerLocale();
  const fileName = locale === "en-US" ? "USER_MANUAL.en.md" : "USER_MANUAL.md";

  let markdown = locale === "en-US" ? FALLBACK_EN : FALLBACK_PT;
  try {
    markdown = await readFile(path.join(process.cwd(), "docs", fileName), "utf8");
  } catch {
    markdown = locale === "en-US" ? FALLBACK_EN : FALLBACK_PT;
  }

  return <ManualViewer markdown={markdown} fileName={fileName} />;
}
