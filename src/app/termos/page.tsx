import type { Metadata } from "next";
import Link from "next/link";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";

export const metadata: Metadata = {
  title: "Termos de Uso",
  description: "Condições de uso do Consultor Financeiro.",
};

const sections = [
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

export default function TermsPage() {
  return (
    <main className="container max-w-3xl py-12">
      <div className="mb-8 space-y-2">
        <Link href="/" className="text-xs font-medium text-primary hover:underline">
          ← Voltar ao site
        </Link>
        <h1 className="text-3xl font-semibold tracking-tight">Termos de Uso</h1>
        <p className="text-sm text-muted-foreground">Última revisão: 11 de dezembro de 2026</p>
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
        Veja também a{" "}
        <Link href="/privacidade" className="text-primary hover:underline">
          Política de Privacidade
        </Link>
        .
      </p>
    </main>
  );
}
