import type { Metadata } from "next";
import { LoginForm } from "./login-form";

export const metadata: Metadata = { title: "Entrar" };

export default async function LoginPage({
  searchParams,
}: {
  searchParams: Promise<{ reset?: string; next?: string }>;
}) {
  const params = await searchParams;
  return (
    <LoginForm
      reset={params.reset === "1"}
      next={params.next?.startsWith("/") ? params.next : "/dashboard"}
    />
  );
}
