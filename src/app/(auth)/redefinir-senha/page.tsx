import type { Metadata } from "next";
import { redirect } from "next/navigation";

export const metadata: Metadata = { title: "Recuperar senha" };

/** Compatibilidade: o fluxo antigo por token de e-mail foi substituído. */
export default function ResetPasswordPage() {
  redirect("/recuperar-senha");
}
