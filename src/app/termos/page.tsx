import type { Metadata } from "next";
import Link from "next/link";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { getServerLocale } from "@/lib/i18n/server";
import { getMessages } from "@/lib/i18n/messages";

export async function generateMetadata(): Promise<Metadata> {
  const locale = await getServerLocale();
  const messages = getMessages(locale);
  return {
    title: messages["meta.terms"],
    description:
      locale === "en-US"
        ? "Terms of use for Consultor Financeiro."
        : "Condições de uso do Consultor Financeiro.",
  };
}

const SECTIONS_PT = [
  {
    title: "1. Objeto",
    body: [
      "O Consultor Financeiro é uma aplicação de controle financeiro pessoal, câmbio e gestão de patrimônio.",
      "O serviço tem finalidade educacional e organizacional. Não constitui recomendação de investimento, consultoria financeira regulada ou promessa de rentabilidade.",
    ],
  },
  {
    title: "2. Conta e segurança",
    body: [
      "Você é responsável por manter a confidencialidade da senha, dos códigos 2FA e dos códigos de recuperação.",
      "É proibido compartilhar a conta, tentar acessar dados de terceiros ou contornar os controles de segurança.",
      "Podemos encerrar sessões, bloquear tentativas suspeitas e exigir a renovação de senha para proteger a conta.",
    ],
  },
  {
    title: "3. Uso aceitável",
    body: [
      "Use o serviço apenas para dados próprios ou para os quais você tenha autorização.",
      "Não envie conteúdo ilícito, malware ou dados de terceiros sem base legal.",
      "A importação de extratos ocorre no navegador; ainda assim, você deve revisar o arquivo antes de confirmar.",
    ],
  },
  {
    title: "4. Disponibilidade e limitações",
    body: [
      "O serviço pode passar por manutenção, indisponibilidade ou mudanças de funcionalidades.",
      "Cotações, indicadores e cálculos dependem de fontes públicas e podem apresentar atrasos ou imprecisões.",
      "O modo demonstração usa dados em memória e não persiste informações entre reinícios.",
    ],
  },
  {
    title: "5. Propriedade intelectual",
    body: [
      "O código-fonte é disponibilizado sob a licença MIT no repositório do projeto.",
      "Marca, identidade visual e textos próprios não podem ser usados de forma que sugira endosso sem autorização.",
    ],
  },
  {
    title: "6. Privacidade",
    body: [
      "O tratamento de dados pessoais segue a Política de Privacidade e a LGPD.",
      "Você pode exportar ou excluir seus dados em Configurações → Privacidade e dados (LGPD).",
    ],
  },
  {
    title: "7. Limitação de responsabilidade",
    body: [
      "Na máxima extensão permitida pela lei, não nos responsabilizamos por decisões financeiras tomadas com base nas informações do serviço.",
      "Você deve conferir extratos, taxas e condições diretamente nas instituições financeiras.",
    ],
  },
  {
    title: "8. Contato",
    body: [
      "Dúvidas sobre estes termos: abra uma issue em github.com/jssjesus89/myplanejafinance/issues.",
      "Estes termos podem ser atualizados; a data da última revisão é exibida abaixo.",
    ],
  },
];

const SECTIONS_EN = [
  {
    title: "1. Purpose",
    body: [
      "Consultor Financeiro is a personal finance, foreign exchange and wealth management application.",
      "The service is educational and organizational. It does not constitute investment advice, regulated financial advisory or a promise of returns.",
    ],
  },
  {
    title: "2. Account and security",
    body: [
      "You are responsible for keeping your password, 2FA codes and recovery codes confidential.",
      "Sharing your account, attempting to access third-party data or bypassing security controls is prohibited.",
      "We may end sessions, block suspicious attempts and require password renewal to protect the account.",
    ],
  },
  {
    title: "3. Acceptable use",
    body: [
      "Use the service only for your own data or data you are authorized to process.",
      "Do not submit unlawful content, malware or third-party data without a legal basis.",
      "Statement import runs in your browser; you should still review the file before confirming.",
    ],
  },
  {
    title: "4. Availability and limitations",
    body: [
      "The service may undergo maintenance, downtime or feature changes.",
      "Quotes, indicators and calculations rely on public sources and may be delayed or inaccurate.",
      "Demo mode uses in-memory data and does not persist information across restarts.",
    ],
  },
  {
    title: "5. Intellectual property",
    body: [
      "The source code is available under the MIT license in the project repository.",
      "Brand, visual identity and original texts may not be used in a way that suggests endorsement without authorization.",
    ],
  },
  {
    title: "6. Privacy",
    body: [
      "Personal data processing follows the Privacy Policy and the LGPD.",
      "You can export or delete your data in Settings → Privacy and data (LGPD).",
    ],
  },
  {
    title: "7. Limitation of liability",
    body: [
      "To the maximum extent permitted by law, we are not liable for financial decisions made based on information from the service.",
      "You must verify statements, fees and conditions directly with financial institutions.",
    ],
  },
  {
    title: "8. Contact",
    body: [
      "Questions about these terms: open an issue at github.com/jssjesus89/myplanejafinance/issues.",
      "These terms may be updated; the last review date is shown below.",
    ],
  },
];

export default async function TermsPage() {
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
        <h1 className="text-3xl font-semibold tracking-tight">{t("legal.termsTitle")}</h1>
        <p className="text-sm text-muted-foreground">{t("legal.termsReview")}</p>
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
        {t("legal.seeAlsoPrivacy")}{" "}
        <Link href="/privacidade" className="text-primary hover:underline">
          {t("legal.seeAlsoPrivacyLink")}
        </Link>
        .
      </p>
    </main>
  );
}
