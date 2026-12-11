import { Resend } from "resend";
import { env } from "@/lib/env";

function escapeHtml(value: string) {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function layout(title: string, body: string) {
  return `<!doctype html>
<html lang="pt-BR"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"></head>
<body style="margin:0;background:#f1f5f9;font-family:ui-sans-serif,system-ui,-apple-system,Segoe UI,sans-serif;color:#0f172a">
  <table width="100%" cellpadding="0" cellspacing="0" style="padding:32px 16px"><tr><td align="center">
    <table width="100%" style="max-width:560px;background:#ffffff;border-radius:16px;border:1px solid #e2e8f0;overflow:hidden">
      <tr><td style="padding:24px 28px;background:#0f172a;color:#ffffff">
        <strong style="font-size:16px;letter-spacing:.02em">Consultor Financeiro</strong>
      </td></tr>
      <tr><td style="padding:28px">
        <h1 style="margin:0 0 12px;font-size:20px">${escapeHtml(title)}</h1>
        ${body}
        <p style="margin-top:28px;font-size:12px;color:#64748b">Se você não reconhece esta ação, ignore este e-mail e altere sua senha imediatamente.</p>
      </td></tr>
      <tr><td style="padding:16px 28px;background:#f8fafc;color:#64748b;font-size:12px">
        Segurança por design · Nenhum dado bancário é armazenado.
      </td></tr>
    </table>
  </td></tr></table>
</body></html>`;
}

function link(path: string, token: string) {
  const base = env.appUrl.replace(/\/$/, "");
  return `${base}${path}?token=${encodeURIComponent(token)}`;
}

type Delivery = { delivered: boolean; devToken?: string; devOtp?: string };

async function deliver(to: string, subject: string, html: string, dev: { token: string; otp: string }): Promise<Delivery> {
  if (!env.resendApiKey) {
    console.info(
      `[email:dev] ${subject} → ${to}\n  token: ${dev.token}\n  otp: ${dev.otp}\n  (configure RESEND_API_KEY para envio real)`,
    );
    return {
      delivered: false,
      ...(process.env.NODE_ENV !== "production" ? { devToken: dev.token, devOtp: dev.otp } : {}),
    };
  }
  const resend = new Resend(env.resendApiKey);
  const { error } = await resend.emails.send({
    from: env.emailFrom,
    to,
    subject,
    html,
  });
  if (error) {
    console.error("[email] falha no envio:", error.message);
    return { delivered: false };
  }
  return { delivered: true };
}

export async function sendVerificationEmail(params: {
  to: string;
  firstName: string;
  token: string;
  otp: string;
}) {
  const url = link("/verificar-email", params.token);
  const html = layout(
    `Confirme seu e-mail, ${escapeHtml(params.firstName)}`,
    `<p style="font-size:14px;line-height:1.6">Sua conta está criada, mas permanece <strong>bloqueada</strong> até a confirmação do e-mail. O link expira em 24 horas.</p>
     <p style="text-align:center;margin:28px 0"><a href="${url}" style="background:#0f172a;color:#fff;text-decoration:none;padding:12px 22px;border-radius:10px;font-weight:600;font-size:14px">Confirmar e-mail</a></p>
     <p style="font-size:13px;color:#475569">Ou use o código de 6 dígitos:</p>
     <p style="font-size:26px;letter-spacing:8px;font-weight:700;margin:8px 0 0">${params.otp}</p>`,
  );
  return deliver(params.to, "Confirme seu e-mail — Consultor Financeiro", html, params);
}

export async function sendPasswordResetEmail(params: {
  to: string;
  firstName: string;
  token: string;
  otp: string;
}) {
  const url = link("/redefinir-senha", params.token);
  const html = layout(
    "Redefinição de senha",
    `<p style="font-size:14px;line-height:1.6">Recebemos uma solicitação para redefinir sua senha, ${escapeHtml(params.firstName)}. O link é de uso único e expira em 24 horas.</p>
     <p style="text-align:center;margin:28px 0"><a href="${url}" style="background:#0f172a;color:#fff;text-decoration:none;padding:12px 22px;border-radius:10px;font-weight:600;font-size:14px">Criar nova senha</a></p>
     <p style="font-size:13px;color:#475569">Código alternativo: <strong style="letter-spacing:4px">${params.otp}</strong></p>`,
  );
  return deliver(params.to, "Redefinição de senha — Consultor Financeiro", html, params);
}

export async function sendSecurityAlertEmail(params: {
  to: string;
  firstName: string;
  message: string;
}) {
  const html = layout(
    "Alerta de segurança",
    `<p style="font-size:14px;line-height:1.6">${escapeHtml(params.message)}</p>
     <p style="font-size:14px;line-height:1.6">Se não foi você, redefina sua senha imediatamente.</p>`,
  );
  return deliver(params.to, "Alerta de segurança — Consultor Financeiro", html, { token: "", otp: "" });
}

export function emailConfigured() {
  return Boolean(env.resendApiKey);
}
