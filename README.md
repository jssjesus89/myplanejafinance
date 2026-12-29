# Consultor Financeiro

Controle financeiro pessoal, câmbio e gestão de patrimônio com **privacidade por design**. Extratos
bancários são lidos e sanitizados **100% no navegador**; o servidor recebe apenas o payload mínimo,
sem CPF, cartão, conta, agência, IBAN, Pix, endereço ou contrato.

**Site oficial:** [myplanejafinance.vercel.app](https://myplanejafinance.vercel.app) — hospedado na
Vercel, com HTTPS automático e sem custo de domínio/DNS.

![status](https://img.shields.io/badge/status-production--ready-0f766e)
![next](https://img.shields.io/badge/Next.js-15-black)
![license](https://img.shields.io/badge/license-MIT-blue)

## Recursos

- **Autenticação completa** — cadastro com login imediato (sem verificação por e-mail), rate limit,
  sessão JWT de 15 dias, senha com validade de 15 dias, histórico das 3 últimas, 2FA TOTP opcional e
  **10 códigos de recuperação** de uso único.
- **Privacidade (LGPD)** — exportação completa em JSON, exclusão definitiva da conta e encerramento de
  todas as sessões direto em `/configuracoes`, além das páginas públicas de Termos de Uso e Política de
  Privacidade.
- **Dashboard** — patrimônio líquido, dívida total, reembolsos pendentes, fluxo de caixa livre,
  comprometimento da renda e três gráficos.
- **Importação local** — CSV, OFX e PDF processados no navegador, com sanitização por regex, selo de
  privacidade, pré-visualização e deduplicação por fingerprint. Reimportações detectam documentos
  idênticos por hash local, mostram diferenças lado a lado (**Atual × Novo**) e permitem substituição
  assistida com confirmação explícita, preservando curadoria, conciliação e o cofre blindado.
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
| `RESEND_API_KEY` | opcional | Apenas para recuperação de senha por e-mail. Sem chave, esse fluxo fica desativado. |
| `EMAIL_FROM` | opcional | Remetente verificado no Resend, se a recuperação por e-mail for habilitada. |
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
| `npm run log:implementation` | Registra uma implementação (metadados, arquivos alterados, verificações e snapshot de configuração) em `docs/IMPLEMENTATION_LOG.md`/`docs/operations-log.json`. |
| `npm run log:deploy` | Registra uma implantação (ambiente, status, versão, commit, URL e observação). |
| `npm run log:config` | Registra um snapshot de configuração sem implementação de código. |
| `npm run log:render` / `npm run log:check` | Regenera o relatório Markdown a partir do JSON / valida integridade e ausência de segredos no registro. |
| `npm run tx:dedupe` | Revisão/eliminação segura de duplicidades (`--dry-run` padrão, `--print-sql` somente leitura; `--apply` exige `--i-understand` + `--confirm-group`/`--only-high`). |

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
scripts             geração de docs e registro operacional (operations-log.mjs)
docs/IMPLEMENTATION_LOG.md   histórico gerado de implementações, implantações e configurações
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
   `NEXT_PUBLIC_APP_URL=https://myplanejafinance.vercel.app`).
3. Provisione PostgreSQL pelo Marketplace da Vercel (Neon) e mantenha `DEMO_MODE=false`.
4. Rode `npm run db:deploy` para aplicar as migrações. O seed é opcional e usa **dados fictícios**.
5. Publique e use o domínio gratuito `myplanejafinance.vercel.app`; o TLS é emitido automaticamente.
6. Registre a implantação no histórico operacional:
   `npm run log:deploy -- --environment production --status ready --version 1.13 --commit <hash> --url https://myplanejafinance.vercel.app --note "Deploy validado"`.
   Implementações são registradas com `npm run log:implementation -- ...` (veja `.cursorrules` e
   [`docs/IMPLEMENTATION_LOG.md`](docs/IMPLEMENTATION_LOG.md)).

> Sem `DATABASE_URL`, o app entra em modo demonstração com dados em memória. Com banco, o acesso demo
> fica oculto e todas as contas são persistentes.

### Domínio e HTTPS

Não é necessário registrar domínio no Registro.br. A URL `myplanejafinance.vercel.app` já oferece
HTTPS, CSP e todos os recursos do app. Se no futuro quiser um domínio próprio, basta adicioná-lo em
**Project → Settings → Domains** e apontar o DNS para a Vercel; o código usa `NEXT_PUBLIC_APP_URL`
para gerar links e validar `Origin`.

## Documentação

- [Manual do usuário](docs/USER_MANUAL.md)
- [Documentação técnica](docs/TECHNICAL_DOCS.md)
- [Referência gerada](docs/REFERENCE.md)
- [Registro de implementações, implantações e configurações](docs/IMPLEMENTATION_LOG.md)
- [Contribuição](CONTRIBUTING.md)

## Licença

MIT.
