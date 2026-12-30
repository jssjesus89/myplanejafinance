import type { Metadata } from "next";
import Link from "next/link";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { getServerLocale } from "@/lib/i18n/server";
import { getMessages } from "@/lib/i18n/messages";

export async function generateMetadata(): Promise<Metadata> {
  const locale = await getServerLocale();
  const messages = getMessages(locale);
  return {
    title: messages["meta.privacy"],
    description:
      locale === "en-US"
        ? "How Consultor Financeiro processes your personal and financial data (LGPD)."
        : "Como o Consultor Financeiro trata seus dados pessoais e financeiros (LGPD).",
  };
}

const SECTIONS_PT = [
  {
    title: "1. Quais dados tratamos",
    body: [
      "Dados de conta: nome, e-mail, senha (armazenada apenas como hash bcrypt) e preferências de segurança. Falhas de login são guardadas apenas como hash SHA-256 determinístico do e-mail normalizado.",
      "Dados financeiros inseridos por você: lançamentos, categorias, contas, dívidas, recorrências, reembolsos e regras de categorização.",
      "Metadados técnicos: data/hora de acesso, endereço IP pseudonimizado por hash e eventos de auditoria de segurança.",
      "Campos livres (nomes de investimentos, categorias, descrições e observações) não devem receber dados pessoais de terceiros nem do titular (nome completo, CPF, cartão ou conta); observações são criptografadas com AES-256-GCM e os demais campos financeiros ficam em texto claro no banco.",
      "Não solicitamos CPF, cartão, agência, conta, IBAN ou chave Pix. Extratos importados são lidos e sanitizados no seu navegador.",
    ],
  },
  {
    title: "2. Para que usamos",
    body: [
      "Prestar o serviço de controle financeiro, autenticar sua conta e proteger o acesso.",
      "Enviar e-mails transacionais de recuperação de senha, quando esse recurso opcional está habilitado.",
      "Cumprir obrigações legais, prevenir fraudes e manter registros de segurança.",
      "Não vendemos dados, não usamos rastreamento publicitário e não compartilhamos seus dados financeiros.",
      "A classificação assistida por IA externa (Google Gemini) é opcional e fica desativada por padrão; só é acionada com SMART_PARSE_AI_ENABLED=true e GEMINI_API_KEY, enviando apenas texto/linhas sanitizados. Sem opt-in, o processamento é 100% local.",
    ],
  },
  {
    title: "3. Bases legais",
    body: [
      "Execução de contrato (art. 7º, V) para operar a conta e as funcionalidades solicitadas.",
      "Cumprimento de obrigação legal ou regulatória (art. 7º, II) para registros de segurança.",
      "Legítimo interesse (art. 7º, IX) para prevenção a fraudes e melhoria da segurança.",
      "Consentimento (art. 7º, I) quando aplicável, revogável a qualquer momento.",
    ],
  },
  {
    title: "4. Retenção e eliminação",
    body: [
      "Mantemos os dados enquanto sua conta estiver ativa ou pelo prazo necessário para obrigações legais.",
      "Você pode excluir a conta e os dados vinculados a qualquer momento em Configurações → Privacidade e dados (LGPD).",
      "Registros de lockout (LoginFailureLock) contêm apenas o hash SHA-256 do e-mail normalizado, são limpos por TTL de 60 minutos e removidos ao excluir a conta. Sessões JWT têm validade padrão de 24 horas (configurável por SESSION_MAX_AGE_HOURS) e o logout revoga o jti no Upstash Redis.",
      "Registros de auditoria podem ser mantidos de forma pseudonimizada para segurança e defesa de direitos.",
    ],
  },
  {
    title: "5. Seus direitos",
    body: [
      "Confirmação de tratamento, acesso, correção, portabilidade, eliminação e informação sobre compartilhamento.",
      "A exportação completa dos seus dados está disponível em Configurações → Privacidade e dados (LGPD), mediante confirmação da senha atual, proteção CSRF e limite de 5 tentativas/15 min; GET /api/account devolve apenas metadados mínimos do perfil.",
      "Para exercer outros direitos, abra um relato privado em github.com/jssjesus89/myplanejafinance/security/advisories/new.",
    ],
  },
  {
    title: "6. Segurança",
    body: [
      "Senhas com bcrypt custo 12, sessões JWT em cookies HttpOnly/Secure/SameSite=Strict com validade padrão de 24 horas, revogação por jti no logout e 2FA TOTP opcional com confirmação de senha e códigos de recuperação.",
      "Criptografia AES-256-GCM para segredos e campos sensíveis, CSP com nonce, validação de Origin (CSRF) e escopo por usuário (anti-IDOR).",
      "O Modo Discreto é uma proteção visual anti-shoulder surfing: os dados continuam no payload RSC, na rede e no estado em memória (cache SWR), não sendo criptografia. O contentHash é um SHA-256 determinístico calculado no navegador para deduplicação do documento local.",
      "Em caso de incidente relevante, comunicaremos os titulares e a ANPD conforme a LGPD.",
    ],
  },
  {
    title: "7. Contato",
    body: [
      "Encarregado de dados: canal privado em github.com/jssjesus89/myplanejafinance/security/advisories/new.",
      "Esta política pode ser atualizada; a data da última revisão é exibida abaixo.",
    ],
  },
];

const SECTIONS_EN = [
  {
    title: "1. Data we process",
    body: [
      "Account data: name, email, password (stored only as a bcrypt hash) and security preferences. Login failures are stored only as a deterministic SHA-256 hash of the normalized email.",
      "Financial data you enter: transactions, categories, accounts, debts, recurring entries, reimbursements and classification rules.",
      "Technical metadata: access date/time, IP address pseudonymized by hash and security audit events.",
      "Free-text fields (investment names, categories, descriptions and notes) must not contain personal data of third parties or the account holder (full name, CPF, card or account); notes are encrypted with AES-256-GCM while other financial fields remain plaintext in the database.",
      "We never request CPF, card, branch, account, IBAN or Pix keys. Imported statements are read and sanitized in your browser.",
    ],
  },
  {
    title: "2. How we use it",
    body: [
      "Provide the financial control service, authenticate your account and protect access.",
      "Send transactional password recovery emails when that optional feature is enabled.",
      "Comply with legal obligations, prevent fraud and maintain security records.",
      "We do not sell data, do not use advertising tracking and do not share your financial data.",
      "External AI-assisted classification (Google Gemini) is optional and disabled by default; it only runs with SMART_PARSE_AI_ENABLED=true and GEMINI_API_KEY, sending only sanitized text/rows. Without opt-in, processing is 100% local.",
    ],
  },
  {
    title: "3. Legal bases",
    body: [
      "Performance of contract (Art. 7, V) to operate the account and requested features.",
      "Compliance with legal or regulatory obligations (Art. 7, II) for security records.",
      "Legitimate interest (Art. 7, IX) for fraud prevention and security improvement.",
      "Consent (Art. 7, I) where applicable, revocable at any time.",
    ],
  },
  {
    title: "4. Retention and deletion",
    body: [
      "We keep data while your account is active or for the period required by legal obligations.",
      "You can delete your account and linked data at any time in Settings → Privacy and data (LGPD).",
      "Lockout records (LoginFailureLock) contain only the SHA-256 hash of the normalized email, are purged by a 60-minute TTL and removed on account deletion. JWT sessions default to 24 hours (configurable via SESSION_MAX_AGE_HOURS), and logout revokes the jti in Upstash Redis.",
      "Audit records may be kept in pseudonymized form for security and defense of rights.",
    ],
  },
  {
    title: "5. Your rights",
    body: [
      "Confirmation of processing, access, correction, portability, deletion and information about sharing.",
      "Complete export of your data is available in Settings → Privacy and data (LGPD), requiring current-password confirmation, CSRF protection and a 5-attempt/15-min rate limit; GET /api/account returns only minimal profile metadata.",
      "To exercise other rights, open a private report at github.com/jssjesus89/myplanejafinance/security/advisories/new.",
    ],
  },
  {
    title: "6. Security",
    body: [
      "Passwords hashed with bcrypt cost 12, JWT sessions in HttpOnly/Secure/SameSite=Strict cookies defaulting to 24 hours, per-jti logout revocation and optional TOTP 2FA with password confirmation and recovery codes.",
      "AES-256-GCM encryption for secrets and sensitive fields, nonce-based CSP, Origin validation (CSRF) and per-user scoping (anti-IDOR).",
      "Stealth Mode is a visual anti-shoulder-surfing protection: data remains in the RSC payload, network and in-memory state (SWR cache) and is not encryption. contentHash is a deterministic SHA-256 computed in the browser for local document deduplication.",
      "In case of a relevant incident, we will notify data subjects and ANPD according to the LGPD.",
    ],
  },
  {
    title: "7. Contact",
    body: [
      "Data protection officer: private channel at github.com/jssjesus89/myplanejafinance/security/advisories/new.",
      "This policy may be updated; the last review date is shown below.",
    ],
  },
];

export default async function PrivacyPage() {
  const locale = await getServerLocale();
  const messages = getMessages(locale);
  const t = (key: keyof typeof messages) => messages[key];
  const sections = locale === "en-US" ? SECTIONS_EN : SECTIONS_PT;

  return (
    <main className="container max-w-3xl py-12">
      <div className="mb-8 space-y-2">
        <Link href="/" className="text-xs font-medium text-primary hover:underline">
          {t("legal.backToSite")}
        </Link>
        <h1 className="text-3xl font-semibold tracking-tight">{t("legal.privacyTitle")}</h1>
        <p className="text-sm text-muted-foreground">{t("legal.privacyReview")}</p>
      </div>

      <div className="space-y-4">
        {sections.map((section) => (
          <Card key={section.title}>
            <CardHeader>
              <CardTitle className="text-base">{section.title}</CardTitle>
            </CardHeader>
            <CardContent className="space-y-2 text-sm leading-relaxed text-muted-foreground">
              {section.body.map((paragraph) => (
                <p key={paragraph}>{paragraph}</p>
              ))}
            </CardContent>
          </Card>
        ))}
      </div>

      <p className="mt-8 text-xs text-muted-foreground">
        {t("legal.seeAlsoTerms")}{" "}
        <Link href="/termos" className="text-primary hover:underline">
          {t("legal.seeAlsoTermsLink")}
        </Link>
        .
      </p>
    </main>
  );
}
