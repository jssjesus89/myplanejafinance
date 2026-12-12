# Consultor Financeiro

Controle financeiro pessoal, câmbio e gestão de patrimônio com **privacidade por design**. Extratos
bancários são lidos e sanitizados **100% no navegador**; o servidor recebe apenas o payload mínimo,
sem CPF, cartão, conta, agência, IBAN, Pix, endereço ou contrato.

**Site oficial:** [myplanejafinancejua.com.br](https://myplanejafinancejua.com.br) (DNS pendente de registro)
**Ambiente publicado:** [myplanejafinance.vercel.app](https://myplanejafinance.vercel.app)

![status](https://img.shields.io/badge/status-production--ready-0f766e)
![next](https://img.shields.io/badge/Next.js-15-black)
![license](https://img.shields.io/badge/license-MIT-blue)

## Recursos

- **Autenticação completa** — cadastro, verificação por e-mail (24h), login com rate limit, sessão JWT
  de 15 dias, senha com validade de 15 dias, histórico das 3 últimas, 2FA TOTP opcional e **10 códigos
  de recuperação** de uso único.
- **Privacidade (LGPD)** — exportação completa em JSON, exclusão definitiva da conta e encerramento de
  todas as sessões direto em `/configuracoes`, além das páginas públicas de Termos de Uso e Política de
  Privacidade.
- **Dashboard** — patrimônio líquido, dívida total, reembolsos pendentes, fluxo de caixa livre,
  comprometimento da renda e três gráficos.
- **Importação local** — CSV, OFX e PDF processados no navegador, com sanitização por regex, selo de
  privacidade, pré-visualização e deduplicação por fingerprint.
- **Categorização automática** — 9 categorias principais, dicionário de palavras-chave e regras por
  comerciante. Uber fora da RMSP é marcado como reembolsável.
- **Reembolsos** — cofre blindado e ciclo pendente → recebido/rejeitado.
- **Câmbio** — USD/BRL e EUR/BRL a cada 30s + calculadora.
- **Investimentos** — Selic/CDI via BCB, motor de três fases e comparação de produtos.
- **Simulador** — amortização inversa com gráfico e economia de juros.
- **Docs-as-Code** — manual renderizado em `/manual`, documentação técnica e geração automática.

## Stack

Next.js 15 (App Router) · React 19 · TypeScript · Tailwind CSS · Recharts · Prisma 6 · PostgreSQL
(Neon/Supabase) · `jose` + bcryptjs · Resend · Upstash (opcional) · Papaparse · pdfjs-dist · Vitest ·
Playwright.

## Quickstart

```bash
git clone https://github.com/jssjesus89/myplanejafinance.git
cd myplanejafinance
npm install
cp .env.example .env.local
npm run dev
```

Sem `DATABASE_URL`, a aplicação inicia em **modo demonstração** com dados em memória:

- E-mail: `demo@consultor.finance`
- Senha: `Demo@12345`

> O modo demo é um sandbox compartilhado: os dados não persistem e são reiniciados a cada cold start
> ou após excluir a conta.

### Com banco real

```bash
# 1. Configure DATABASE_URL, AUTH_SECRET e ENCRYPTION_KEY em .env.local
npm run db:deploy
npm run db:seed
npm run dev
```

## Variáveis de ambiente

| Variável | Obrigatória | Descrição |
| --- | --- | --- |
| `DATABASE_URL` | produção | Connection string PostgreSQL. |
| `AUTH_SECRET` | produção | Segredo JWT com 32+ bytes. |
| `ENCRYPTION_KEY` | produção | Chave AES-256-GCM em base64. |
| `RESEND_API_KEY` | produção | Envio de e-mails. |
| `EMAIL_FROM` | produção | Remetente verificado no Resend. |
| `NEXT_PUBLIC_APP_URL` | recomendada | URL pública (usada no CSRF e links). |
| `DEMO_MODE` | opcional | `true` força o modo em memória. |
| `UPSTASH_REDIS_REST_URL/TOKEN` | opcional | Rate limit distribuído. |

Gere segredos com:

```bash
node -e "console.log(require('crypto').randomBytes(32).toString('base64'))"
```

## Scripts

| Comando | Descrição |
| --- | --- |
| `npm run dev` | Servidor de desenvolvimento. |
| `npm run build` | Prisma generate + build de produção. |
| `npm run start` | Servidor de produção. |
| `npm run typecheck` | TypeScript estrito. |
| `npm test` | Testes unitários com Vitest. |
| `npm run test:watch` | Vitest em modo watch. |
| `npm run lint` | ESLint do Next. |
| `npm run db:push` | Sincroniza o schema (desenvolvimento). |
| `npm run db:migrate` | Cria migração de desenvolvimento. |
| `npm run db:deploy` | Aplica migrações em produção. |
| `npm run db:seed` | Seed anonimizado de referência. |
| `npm run test:e2e` | Testes E2E com Playwright. |
| `npm run docs:generate` | Gera `docs/REFERENCE.md` e atualiza a doc técnica. |

## Estrutura

```text
src/app/(auth)      fluxo de autenticação
src/app/(app)       área autenticada
src/app/api         route handlers
src/components      UI, gráficos e shell
src/lib/auth        sessão, senha, tokens, TOTP, e-mail
src/lib/import      parsers client-side
src/lib            domínio financeiro e repositório
prisma              schema + seed
docs                manual e documentação técnica
tests               testes unitários (Vitest)
e2e                 testes de ponta a ponta (Playwright)
scripts             geração de docs
```

## Segurança

- Cookies `HttpOnly`, `Secure`, `SameSite=Strict`.
- CSP com nonce por requisição + `strict-dynamic`, HSTS, `X-Frame-Options: DENY`, `nosniff`,
  COOP/CORP e `Permissions-Policy`.
- Validação de `Origin` em métodos mutantes (CSRF).
- Escopo por `userId` em todas as consultas (anti-IDOR).
- bcrypt custo 12 + histórico das 3 últimas senhas.
- AES-256-GCM para segredos e notas sensíveis.
- Rate limit distribuído com Upstash e fallback em memória + bloqueio temporário.
- Códigos de recuperação 2FA de uso único (SHA-256 escopado).
- Auditoria de eventos sensíveis com IP em hash e logs JSON com redação.

Detalhes em [`docs/TECHNICAL_DOCS.md`](docs/TECHNICAL_DOCS.md) e política em [`SECURITY.md`](SECURITY.md).

## Deploy na Vercel

Ambiente publicado: [myplanejafinance.vercel.app](https://myplanejafinance.vercel.app).

1. Importe o repositório `jssjesus89/myplanejafinance` na Vercel.
2. Configure as variáveis de produção (`AUTH_SECRET`, `ENCRYPTION_KEY`,
   `NEXT_PUBLIC_APP_URL=https://myplanejafinancejua.com.br`, `EMAIL_FROM`).
3. Sem banco, defina `DEMO_MODE=true` — o app funciona, mas **não persiste dados**.
4. Com banco, rode `npm run db:deploy` e `npm run db:seed` uma vez.
5. Aponte o domínio e force HTTPS.

### DNS do domínio

Domínio já adicionado ao projeto na Vercel. Como `myplanejafinancejua.com.br` ainda não está
registrado no Registro.br, é necessário:

1. Registrar o domínio em [registro.br](https://registro.br) (ou transferir a titularidade).
2. No painel de DNS do Registro.br, criar:

| Tipo | Nome | Valor |
| --- | --- | --- |
| `A` | `@` | `216.198.79.1` |
| `A` | `@` | `64.29.17.1` |
| `CNAME` | `www` | `923d027a08408a5f.vercel-dns-017.com` |

3. Rodar `npx vercel domains verify myplanejafinancejua.com.br` (ou aguardar a verificação automática).
4. A Vercel emite e renova o certificado TLS automaticamente após a propagação.

Alternativa: delegar o domínio aos nameservers `ns1.vercel-dns.com` e `ns2.vercel-dns.com`.

## Documentação

- [Manual do usuário](docs/USER_MANUAL.md)
- [Documentação técnica](docs/TECHNICAL_DOCS.md)
- [Referência gerada](docs/REFERENCE.md)
- [Contribuição](CONTRIBUTING.md)

## Licença

MIT.
