import type { Metadata } from "next";
import { emailConfigured } from "@/lib/auth/email";
import { ForgotPasswordForm } from "./forgot-form";

export const metadata: Metadata = { title: "Recuperar senha" };

export default function ForgotPasswordPage() {
  return <ForgotPasswordForm emailEnabled={emailConfigured()} />;
}
