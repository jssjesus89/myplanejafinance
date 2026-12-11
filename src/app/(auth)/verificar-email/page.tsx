import type { Metadata } from "next";
import { VerifyEmailForm } from "./verify-email-form";

export const metadata: Metadata = { title: "Validar e-mail" };

export default async function VerifyEmailPage({
  searchParams,
}: {
  searchParams: Promise<{ token?: string; email?: string; code?: string; dev?: string }>;
}) {
  const params = await searchParams;
  return (
    <VerifyEmailForm
      token={params.token}
      email={params.email ?? ""}
      initialCode={params.code ?? ""}
      isDev={params.dev === "1"}
    />
  );
}
