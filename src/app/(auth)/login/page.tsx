import type { Metadata } from "next";
import { env } from "@/lib/env";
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
      isDemo={env.demoMode}
      reset={params.reset === "1"}
      next={params.next?.startsWith("/") ? params.next : "/dashboard"}
    />
  );
}
