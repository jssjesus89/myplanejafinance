import type { Metadata } from "next";
import Link from "next/link";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";

export const metadata: Metadata = {
  title: "Política de Privacidade",
  description: "Como o Consultor Financeiro trata seus dados pessoais e financeiros (LGPD).",
};

const sections = [
  {
    title: "1. Quais dados tratamos",
    body: [
      "Dados de conta: nome, e-mail, senha (armazenada apenas como hash bcrypt) e preferências de segurança.",
      "Dados financeiros inseridos por você: lançamentos, categorias, contas, dívidas, recorrências, reembolsos e regras de categorização.",
      "Metadados técnicos: data/hora de acesso, endereço IP pseudonimizado por hash e eventos de auditoria de segurança.",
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
      "Registros de auditoria podem ser mantidos de forma pseudonimizada para segurança e defesa de direitos.",
    ],
  },
  {
    title: "5. Seus direitos",
    body: [
      "Confirmação de tratamento, acesso, correção, portabilidade, eliminação e informação sobre compartilhamento.",
      "A exportação completa dos seus dados está disponível em Configurações → Privacidade e dados (LGPD).",
      "Para exercer outros direitos, abra um relato privado em github.com/jssjesus89/myplanejafinance/security/advisories/new.",
    ],
  },
  {
    title: "6. Segurança",
    body: [
      "Senhas com bcrypt custo 12, sessões JWT em cookies HttpOnly/Secure/SameSite=Strict e 2FA TOTP opcional com códigos de recuperação.",
      "Criptografia AES-256-GCM para segredos e campos sensíveis, CSP com nonce, validação de Origin (CSRF) e escopo por usuário (anti-IDOR).",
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

export default function PrivacyPage() {
  return (
    <main className="container max-w-3xl py-12">
      <div className="mb-8 space-y-2">
        <Link href="/" className="text-xs font-medium text-primary hover:underline">
          ← Voltar ao site
        </Link>
        <h1 className="text-3xl font-semibold tracking-tight">Política de Privacidade</h1>
        <p className="text-sm text-muted-foreground">
          Última revisão: 11 de dezembro de 2026 · Lei nº 13.709/2018 (LGPD)
        </p>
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
        Veja também os <Link href="/termos" className="text-primary hover:underline">Termos de Uso</Link>.
      </p>
    </main>
  );
}
