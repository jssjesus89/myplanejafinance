import type { Metadata } from "next";
import { LoginForm } from "./login-form";

export const metadata: Metadata = { title: "Entrar" };

export default async function LoginPage({
  searchParams,
}: {
  searchParams: Promise<{ verified?: string; reset?: string; next?: string }>;
}) {
  const params = await searchParams;
  return (
    <LoginForm
      verified={params.verified === "1"}
      reset={params.reset === "1"}
      next={params.next?.startsWith("/") ? params.next : "/dashboard"}
    />
  );
}
