import type { Metadata } from "next";
import { ResetPasswordForm } from "./reset-form";

export const metadata: Metadata = { title: "Redefinir senha" };

export default async function ResetPasswordPage({
  searchParams,
}: {
  searchParams: Promise<{ token?: string; email?: string; code?: string; dev?: string }>;
}) {
  const params = await searchParams;
  return (
    <ResetPasswordForm
      token={params.token}
      email={params.email ?? ""}
      initialCode={params.code ?? ""}
      isDev={params.dev === "1"}
    />
  );
}
