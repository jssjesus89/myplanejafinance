# Registro de Implementações, Implantações e Configurações — Consultor Financeiro

> **Projeto:** Consultor Financeiro (myplanejafinance) · **Atualizado em:** 30/12/2026 20:40:57 · **Última versão registrada:** 1.13
>
> Arquivo gerado automaticamente por `scripts/operations-log.mjs` a partir de `docs/operations-log.json`. Não edite manualmente: use os comandos `npm run log:*` e versione os dois arquivos juntos.

## Como registrar

```bash
npm run log:implementation -- --title "Título da entrega" --summary "O que foi implementado" --version 1.13 --type feat --status implemented --verify "npm test|passed|537 testes em 56 arquivos"
npm run log:deploy -- --environment production --status ready --version 1.13 --commit 696ec71 --url https://myplanejafinance.vercel.app --note "Deploy validado"
npm run log:config -- --note "Ajuste de configuração sem implementação de código"
npm run log:render   # regenera somente o Markdown a partir do JSON
npm run log:check    # valida integridade e ausência de segredos
```

**Privacidade:** a rotina grava apenas nomes de variáveis do `.env.example`, presença booleana de arquivos `.env*` locais, hashes SHA-256 de arquivos de configuração e metadados públicos. Valores de variáveis, tokens, senhas, chaves e conteúdo de `.env`/`.env.local` nunca são lidos nem gravados.

## Resumo

- **Implementações registradas:** 13
- **Implantações registradas:** 4
- **Snapshots de configuração:** 3
- **Última implementação:** Importação de faturas de cartão 100% local, encargos reais e resumo informativo (30/12/2026 14:18:44)
- **Última implantação:** Produção · Concluída · 30/12/2026 20:40:50

## Última configuração registrada

**Snapshot:** `cfg-20261230-141844` · **Capturado em:** 30/12/2026 14:18:44
**Observação:** Capturado automaticamente na implementação: Importação de faturas de cartão 100% local, encargos reais e resumo informativo
**Versão registrada (docs):** 1.13 · **package.json:** 1.0.0 · **Node:** `>=20.19.0`
**Atualização da documentação:** técnica: 30/12/2026 · manual: 28 de dezembro de 2026

### Variáveis de ambiente (somente nomes)

`ACCOUNT_HASH_PEPPER`, `ALLOW_LOCAL_DEMO_MODE`, `APP_URL`, `AUTH_SECRET`, `DATABASE_URL`, `DEMO_MODE`, `E2E_DISABLE_RATE_LIMIT`, `EMAIL_FROM`, `ENCRYPTION_KEY`, `GEMINI_API_KEY`, `HEALTHCHECK_TOKEN`, `IP_HASH_SALT`, `NEXT_PUBLIC_APP_URL`, `NEXT_PUBLIC_TURNSTILE_SITE_KEY`, `RESEND_API_KEY`, `TURNSTILE_SECRET_KEY`, `UPSTASH_REDIS_REST_TOKEN`, `UPSTASH_REDIS_REST_URL`

Arquivos locais de ambiente presentes (sem leitura de conteúdo): nenhum.

### Schema e migrações Prisma

- **Modelos (23):** `Account`, `AuditLog`, `BiBookmark`, `BiWorkspace`, `Category`, `CreditCardStatement`, `Debt`, `DuplicateDismissal`, `EmailToken`, `ImportBatch`, `Investment`, `LoginFailureLock`, `MerchantRule`, `MonthlySnapshot`, `PasswordHistory`, `Payslip`, `PayslipItem`, `PayslipLoan`, `RecoveryCode`, `RecurringExpense`, `RefundPocket`, `Transaction`, `User`
- **Enums (12):** `CategoryKind`, `DebtKind`, `EmailTokenPurpose`, `ImportDocumentType`, `ImportSource`, `InvestmentKind`, `PaymentMethod`, `PayslipItemKind`, `PayslipKind`, `ReimbursementStatus`, `TransactionScope`, `TransactionType`
- **Migrações (19):** `20261211000000_init`, `20261212000000_recovery_and_totp`, `20261213000000_import_documents`, `20261214000000_debt_import_fields`, `20261215000000_evolution_and_investments`, `20261216000000_credit_card_statements`, `20261217000000_payslips_payment_method`, `20261218000000_default_category_outros`, `20261219000000_category_keywords_income_fallback`, `20261220000000_user_locale`, `20261221000000_transaction_scope`, `20261222000000_login_failure_lock`, `20261223000000_multi_account_anonymous`, `20261224000000_import_diff_detection`, `20261224010000_transaction_manual_type_override`, `20261225000000_duplicate_dismissal`, `20261227000000_transaction_manual_amount_override`, `20261228000000_bi_workspaces_bookmarks`, `20261230000000_credit_card_statement_invoice_summary`

### Vercel, Next.js, middleware e CI

- **Vercel:** framework `nextjs` · build `npm run build` · install `npm ci` · regiões `gru1` · maxDuration `15`
- **Next.js:** reactStrictMode=true · poweredByHeader=false · serverActions.bodySizeLimit=`2mb` · outputFileTracingIncludes=true
- **Cabeçalhos configurados (14):** `Cache-Control: no-cache, no-store, must-revalidate`, `Cache-Control: no-store, max-age=0`, `Content-Type: application/javascript; charset=utf-8`, `Cross-Origin-Opener-Policy: same-origin`, `Cross-Origin-Resource-Policy: same-origin`, `Permissions-Policy: camera=(), microphone=(), geolocation=(), payment=(), usb=()`, `Referrer-Policy: strict-origin-when-cross-origin`, `Service-Worker-Allowed: /`, `Strict-Transport-Security: max-age=63072000; includeSubDomains; preload`, `X-Content-Type-Options: nosniff`, `X-Content-Type-Options: nosniff`, `X-DNS-Prefetch-Control: on`, `X-Frame-Options: DENY`, `X-Permitted-Cross-Domain-Policies: none`
- **Middleware/CSP:** nonce=true · strict-dynamic=true · wasm-unsafe-eval=true · unsafe-eval apenas no ramo dev=presente no código · prefixos protegidos: `/dashboard`, `/transacoes`, `/importar`, `/cambio`, `/investimentos`, `/simulador`, `/reembolsos`, `/configuracoes`, `/manual`
- **CI `.github/workflows/ci.yml`:** CI · jobs: `typecheck`, `lint`, `unit-tests`, `build`, `security-audit`, `e2e` · Node: 20 · runners: ubuntu-latest, ubuntu-24.04
- **CI `.github/workflows/codeql.yml`:** CodeQL · jobs: `analyze` · Node: — · runners: ubuntu-latest
- **Dependabot:** ecossistemas `npm`, `github-actions` · intervalos `weekly`

### Dependências diretas instaladas

| Pacote | Versão | Grupo |
| --- | --- | --- |
| `@google/genai` | 3.9.0 | produção |
| `@prisma/client` | 6.19.3 | produção |
| `@react-three/drei` | 10.7.9 | produção |
| `@react-three/fiber` | 9.8.2 | produção |
| `@tanstack/react-table` | 9.3.8 | produção |
| `bcryptjs` | 3.0.2 | produção |
| `class-variance-authority` | 0.7.1 | produção |
| `clsx` | 2.1.1 | produção |
| `date-fns` | 4.1.0 | produção |
| `jose` | 5.9.6 | produção |
| `lucide-react` | 0.468.0 | produção |
| `next` | 15.5.29 | produção |
| `next-themes` | 0.4.4 | produção |
| `papaparse` | 5.7.2 | produção |
| `pdfjs-dist` | 4.10.38 | produção |
| `react` | 19.1.0 | produção |
| `react-dom` | 19.1.0 | produção |
| `react-grid-layout` | 3.1.0 | produção |
| `react-markdown` | 9.0.3 | produção |
| `recharts` | 2.15.4 | produção |
| `remark-gfm` | 4.0.0 | produção |
| `resend` | 6.51.2 | produção |
| `swr` | 2.3.0 | produção |
| `tailwind-merge` | 2.6.0 | produção |
| `tesseract.js` | 5.1.1 | produção |
| `three` | 0.188.0 | produção |
| `xlsx` | 0.20.3 | produção |
| `zod` | 4.6.7 | produção |
| `@eslint/js` | 9.39.5 | desenvolvimento |
| `@next/eslint-plugin-next` | 15.5.29 | desenvolvimento |
| `@playwright/test` | 1.56.1 | desenvolvimento |
| `@types/node` | 22.20.8 | desenvolvimento |
| `@types/papaparse` | 5.3.15 | desenvolvimento |
| `@types/react` | 19.0.3 | desenvolvimento |
| `@types/react-dom` | 19.0.2 | desenvolvimento |
| `@types/three` | 0.188.0 | desenvolvimento |
| `autoprefixer` | 10.4.20 | desenvolvimento |
| `eslint` | 9.39.5 | desenvolvimento |
| `eslint-plugin-react-hooks` | 7.1.1 | desenvolvimento |
| `eslint-plugin-security` | 4.2.1 | desenvolvimento |
| `globals` | 17.15.0 | desenvolvimento |
| `marked` | 18.4.1 | desenvolvimento |
| `postcss` | 8.5.35 | desenvolvimento |
| `prisma` | 6.19.3 | desenvolvimento |
| `tailwindcss` | 3.4.19 | desenvolvimento |
| `tsx` | 4.23.15 | desenvolvimento |
| `typescript` | 5.7.2 | desenvolvimento |
| `typescript-eslint` | 8.76.0 | desenvolvimento |
| `vitest` | 4.1.12 | desenvolvimento |

### Scripts npm registrados

- `dev`: `next dev`
- `build`: `prisma generate && next build`
- `start`: `next start`
- `lint`: `eslint .`
- `typecheck`: `tsc --noEmit`
- `test`: `vitest run`
- `test:watch`: `vitest`
- `test:e2e`: `playwright test`
- `db:generate`: `prisma generate`
- `db:push`: `prisma db push`
- `db:migrate`: `prisma migrate dev`
- `db:deploy`: `prisma migrate deploy`
- `db:seed`: `tsx prisma/seed.ts`
- `docs:generate`: `tsx scripts/generate-docs.ts`
- `docs:pdf`: `node scripts/generate-pdf.mjs`
- `docs:tools-pdf`: `node scripts/generate-tools-pdf.mjs`
- `postinstall`: `prisma generate`
- `ocr:vendor`: `node scripts/vendor-ocr.mjs`
- `pwa:icons`: `node scripts/generate-pwa-icons.mjs`
- `auth:unlock`: `tsx scripts/unlock-login.ts`
- `import:clean-metadata`: `tsx scripts/sanitize-import-metadata.ts`
- `tx:dedupe`: `tsx scripts/dedupe-transactions.ts`
- `log:implementation`: `node scripts/operations-log.mjs implementation`
- `log:deploy`: `node scripts/operations-log.mjs deploy`
- `log:config`: `node scripts/operations-log.mjs config`
- `log:render`: `node scripts/operations-log.mjs render`
- `log:check`: `node scripts/operations-log.mjs check`

### Arquivos de configuração (SHA-256)

| Arquivo | Bytes | SHA-256 (16 primeiros) |
| --- | ---: | --- |
| `package.json` | 3165 | `dfbb57b7d644838c` |
| `package-lock.json` | 342872 | `961a3a232f2f63a6` |
| `next.config.mjs` | 1791 | `34f8637affd672ba` |
| `src/middleware.ts` | 3578 | `c84615f1c7869962` |
| `public/sw.js` | 4103 | `12d382b397846765` |
| `vercel.json` | 458 | `6a48233d3e11f9ad` |
| `.env.example` | 4030 | `632a9076eeec7b49` |
| `prisma/schema.prisma` | 19917 | `e1bd317adfbce6af` |
| `tailwind.config.ts` | 3665 | `9a771ad46d2b5e48` |
| `postcss.config.mjs` | 105 | `8c4071497479b4bb` |
| `eslint.config.mjs` | 2339 | `584214ed95aaa147` |
| `tsconfig.json` | 576 | `ea6125dd5a756e3f` |
| `vitest.config.mts` | 421 | `0080b80478c61619` |
| `playwright.config.ts` | 1819 | `da2eb4b221f4b3f5` |
| `.github/dependabot.yml` | 512 | `28a140755d57664d` |
| `.github/workflows/ci.yml` | 3129 | `a874eac455f2f644` |
| `.github/workflows/codeql.yml` | 638 | `f8abfa92834e9be3` |

## Implementações

### 30/12/2026 14:18:44 — Importação de faturas de cartão 100% local, encargos reais e resumo informativo

**ID:** `impl-20261230-141844` · **Versão:** 1.13 · **Tipo:** Funcionalidade · **Status:** Implementado (local)

**Git:** branch `main` · HEAD `cce3750` · árvore com alterações locais · “docs: registra implantação da correção de hidratação e CI (v1.13)” · 27 files changed, 2155 insertions(+), 196 deletions(-)

**Resumo:** Faturas de cartão em PDF com cascata local (Passagem 1 geométrica e Passagem 2 automática com OCR self-hosted), encargos reais isolados da seção própria, prova em 2 níveis BigInt com provas bônus, resumo informativo persistido em CreditCardStatement e isolado das despesas do mês, UI/i18n e migration idempotente.

- Extração 100% local em cascata (credit-card-cascade.ts): Passagem 1 pdf.js com reparo de kerning em números/datas e split de colunas; Passagem 2 automática por divergência > R$ 0,01, linha suspeita ou zero compras, com estratégias de tolerância/âncora/coluna única e OCR local extractPdfOcr; seleção determinística sem piorar leitura válida e passagem vencedora exposta no preview.
- Encargos reais lidos somente da seção Encargos

**Verificações:**

| Comando | Resultado | Observações |
| --- | --- | --- |
| `npx prisma validate` | passed | schema Prisma válido com DATABASE_URL dummy local |
| `npm run typecheck` | passed | tsc --noEmit sem erros |
| `npm run lint` | passed | 0 erros e 3 avisos pré-existentes |
| `npm test` | passed | 562 testes em 58 arquivos |
| `npm run build` | passed | build de produção Next.js 15.5.29 concluído |
| `npx playwright test` | passed | 89 cenários em 23 arquivos no build de produção |
| `npm run docs:pdf` | passed | Documentacao-Tecnica.pdf e Manual-do-Usuario.pdf regenerados |
| `Validação local com 7 PDFs reais (script temporário fora do repo)` | passed | faturas A-G: Passagem 1, Nível 1/Nível 2 OK, 0 erros de console, sem PDF/PII no repositório |

**Arquivos alterados:**

- **Modificados (25):** `docs/Documentacao-Tecnica.pdf`, `docs/Manual-do-Usuario.pdf`, `docs/TECHNICAL_DOCS.md`, `docs/USER_MANUAL.en.md`, `docs/USER_MANUAL.md`, `prisma/schema.prisma`, `src/app/(app)/cartao/credit-card-panel.tsx`, `src/app/(app)/importar/import-diff-review-panel.tsx`, `src/app/(app)/importar/import-wizard.tsx`, `src/app/api/import/route.ts`, `src/lib/i18n/messages/en-US.ts`, `src/lib/i18n/messages/pt-BR.ts`, `src/lib/import/credit-card-reconciliation.ts`, `src/lib/import/credit-card.ts`, `src/lib/import/document.ts`, `src/lib/import/layout.ts`, `src/lib/import/metadata.ts`, `src/lib/import/parse.ts`, `src/lib/import/types.ts`, `src/lib/repository.ts`, `src/lib/types.ts`, `src/lib/validators.ts`, `tests/dashboard-history.test.ts`, `tests/import-diff.test.ts`, `tests/import-parsers.test.ts`
- **Não rastreados (7):** `e2e/credit-card-invoice.spec.ts`, `e2e/fixtures/synthetic-invoice-pdf.ts`, `prisma/migrations/20261230000000_credit_card_statement_invoice_summary/migration.sql`, `src/lib/import/credit-card-cascade.ts`, `tests/credit-card-invoices.test.ts`, `tests/credit-card-persistence.test.ts`, `tests/fixtures/credit-card-legacy-kerning.anonymized.json`

**Documentação atualizada:** `docs/Documentacao-Tecnica.pdf`, `docs/Manual-do-Usuario.pdf`, `docs/TECHNICAL_DOCS.md`, `docs/USER_MANUAL.en.md`, `docs/USER_MANUAL.md`

**Configuração:** snapshot `cfg-20261230-141844`

**Mudanças de configuração desde o snapshot anterior:**

- Arquivos de configuração alterados: prisma/schema.prisma (alterado).
- Migrações Prisma: +1 adicionado(s), −0 removido(s).

### 28/12/2026 22:33:08 — registra implantação da correção de hidratação e CI (v1.13)

**ID:** `impl-hist-cce3750-20261228-223308` · **Versão:** 1.13 · **Tipo:** Documentação · **Status:** Commitado

**Git:** HEAD `cce3750` · árvore limpa · “docs: registra implantação da correção de hidratação e CI (v1.13)”

**Resumo:** docs: registra implantação da correção de hidratação e CI (v1.13)

### 28/12/2026 22:25:23 — corrige hidratação do Laboratório Visual e falhas de CI (v1.13)

**ID:** `impl-hist-eb57982-20261228-222523` · **Versão:** 1.13 · **Tipo:** Correção · **Status:** Commitado

**Git:** HEAD `eb57982` · árvore limpa · “fix: corrige hidratação do Laboratório Visual e falhas de CI (v1.13)”

**Resumo:** fix: corrige hidratação do Laboratório Visual e falhas de CI (v1.13)

- Normaliza a formatação de moeda compacta entre versões de ICU (Node 20 x Chromium), eliminando o erro React #418 no SSR do Laboratório Visual (Estúdio BI & 3D).
- Atualiza resend de 4.8.0 para 6.51.2 e remove a cadeia vulnerável domutils/htmlparser2; npm audit --audit-level=high volta a 0 vulnerabilidades.
- Centraliza o helper E2E setLocale com retry em erro transitório de rede (ECONNRESET) nos 11 specs.
- Atualiza documentação técnica, de segurança, catálogo de ferramentas e PDFs; registra implementação/snapshot no histórico operacional.

**Arquivos alterados:**

- **Modificados (22):** `SECURITY.md`, `docs/Documentacao-Tecnica.pdf`, `docs/Ferramentas e Recursos.pdf`, `docs/TECHNICAL_DOCS.md`, `docs/TOOLS_AND_RESOURCES.md`, `e2e/bi-studio.spec.ts`, `e2e/dashboard-drilldown.spec.ts`, `e2e/duplicates.spec.ts`, `e2e/import-diff.spec.ts`, `e2e/import-integrity.spec.ts`, `e2e/import-multibank.spec.ts`, `e2e/insights-studio.spec.ts`, `e2e/manual-amount-override.spec.ts`, `e2e/multi-account.spec.ts`, `e2e/security-hardening.spec.ts`, `e2e/transaction-type.spec.ts`, `package-lock.json`, `package.json`, `src/components/privacy/privacy-provider.tsx`, `src/lib/i18n/index.ts`, `src/lib/utils.ts`, `tests/i18n-and-tones.test.ts`
- **Adicionados (2):** `e2e/api-helpers.ts`, `src/lib/i18n/compact.ts`

**Documentação atualizada:** `docs/Documentacao-Tecnica.pdf`, `docs/Ferramentas e Recursos.pdf`, `docs/TECHNICAL_DOCS.md`, `docs/TOOLS_AND_RESOURCES.md`

### 28/12/2026 22:25:13 — Corrige hidratação do Laboratório Visual, auditoria npm e flake E2E

**ID:** `impl-20261228-222513` · **Versão:** 1.13 · **Tipo:** Correção · **Status:** Implantado

**Git:** branch `main` · HEAD `59519a3` · árvore com alterações locais · “docs: registra implantação da v1.13 em produção” · 22 files changed, 104 insertions(+), 326 deletions(-)

**Resumo:** Normaliza a moeda compacta entre Node 20 e Chromium (elimina erro React #418 no Estúdio BI), atualiza resend para 6.51.2 (npm audit limpo) e centraliza helper E2E de locale com retry em erro transitório de rede.

**Hidratação do Laboratório Visual:** `src/lib/i18n/compact.ts` (`formatCompactCurrencyForLocale`/`normalizeCompactCurrency`) normaliza a saída de moeda compacta entre versões de ICU (Node 20 x Chromium), removendo zeros decimais redundantes (`R$ 1,0 mil` → `R$ 1 mil`) e padronizando espaços. `src/components/privacy/privacy-provider.tsx` e `src/lib/utils.ts` passaram a usar o helper, eliminando o erro React #418 no SSR do Estúdio BI & 3D (small multiples e demais formatadores compactos). Testes unitários adicionados em `tests/i18n-and-tones.test.ts`, incluindo casos sintéticos do ICU do Node 20. Cobertura: **539 testes Vitest em 56 arquivos**.

**Security-audit:** `resend` atualizado de `^4.8.0` para `^6.51.2` (dependências `postal-mime`/`standardwebhooks`), removendo a cadeia vulnerável `@react-email/render` → `html-to-text` → `htmlparser2` → `domutils`. `npm audit --audit-level=high` agora retorna 0 vulnerabilidades. `SECURITY.md`, `docs/TOOLS_AND_RESOURCES.md` e `docs/Ferramentas e Recursos.pdf` atualizados.

**E2E:** helper compartilhado `e2e/api-helpers.ts` com `setLocale` e retry único apenas para erros transitórios de rede (`ECONNRESET`/`EPIPE`/`ETIMEDOUT`), adotado pelos 11 specs; evita o flake de conexão keep-alive no `bi-studio` sem mascarar respostas HTTP inválidas.

**Documentação:** nota de revisão em `docs/TECHNICAL_DOCS.md` e PDFs técnico e de ferramentas regenerados.

**Verificações:**

| Comando | Resultado | Observações |
| --- | --- | --- |
| `npm test` | passed | 539 testes em 56 arquivos (Vitest) |
| `npm run typecheck` | passed | tsc --noEmit sem erros |
| `npm run lint` | passed | 0 erros e 3 avisos preexistentes (react-hooks/exhaustive-deps) |
| `npm run build` | passed | prisma generate + next build; 23/23 páginas geradas |
| `npm audit --audit-level=high` | passed | 0 vulnerabilidades após resend 6.51.2 |
| `npx playwright test e2e/insights-studio.spec.ts e2e/bi-studio.spec.ts` | passed | 12/12 testes com servidor de produção em Node 20 (mesmo ICU do CI) |
| `npx playwright test` | flaky | 87/88 na execução completa local; único flake (foco no slider do bi-studio) passou isoladamente em 16,9s; CI executa a suíte completa com retry |

**Arquivos alterados:**

- **Modificados (22):** `SECURITY.md`, `docs/Documentacao-Tecnica.pdf`, `docs/Ferramentas e Recursos.pdf`, `docs/TECHNICAL_DOCS.md`, `docs/TOOLS_AND_RESOURCES.md`, `e2e/bi-studio.spec.ts`, `e2e/dashboard-drilldown.spec.ts`, `e2e/duplicates.spec.ts`, `e2e/import-diff.spec.ts`, `e2e/import-integrity.spec.ts`, `e2e/import-multibank.spec.ts`, `e2e/insights-studio.spec.ts`, `e2e/manual-amount-override.spec.ts`, `e2e/multi-account.spec.ts`, `e2e/security-hardening.spec.ts`, `e2e/transaction-type.spec.ts`, `package-lock.json`, `package.json`, `src/components/privacy/privacy-provider.tsx`, `src/lib/i18n/index.ts`, `src/lib/utils.ts`, `tests/i18n-and-tones.test.ts`
- **Não rastreados (2):** `e2e/api-helpers.ts`, `src/lib/i18n/compact.ts`

**Documentação atualizada:** `docs/Documentacao-Tecnica.pdf`, `docs/Ferramentas e Recursos.pdf`, `docs/TECHNICAL_DOCS.md`, `docs/TOOLS_AND_RESOURCES.md`

**Configuração:** snapshot `cfg-20261228-222513`

**Mudanças de configuração desde o snapshot anterior:**

- Arquivos de configuração alterados: package.json (alterado), package-lock.json (alterado).
- Dependências: +0, −0, 1 versão(ões) alterada(s).
- **Dependências alteradas:** `resend 4.8.0 → 6.51.2`

**Implantações vinculadas:** `dep-20261228-223300` (Produção · Concluída · 28/12/2026 22:33:00)

### 28/12/2026 21:07:05 — adiciona integridade P0 na importação e registro operacional (v1.13)

**ID:** `impl-hist-00ab5ef-20261228-210705` · **Versão:** 1.13 · **Tipo:** Funcionalidade · **Status:** Commitado

**Git:** HEAD `00ab5ef` · árvore limpa · “feat: adiciona integridade P0 na importação e registro operacional (v1.13)”

**Resumo:** feat: adiciona integridade P0 na importação e registro operacional (v1.13)

- Reconstrói a importação com prova de fechamento em centavos, edição inline na pré-visualização e bloqueio fail-closed.
- Atualiza documentação técnica, manual, referência e PDFs (v1.13), incluindo a seção de registro operacional.
- Cria a rotina versionada de registros de implementação, implantação e configuração (scripts log:* e regras em .cursorrules, CONTRIBUTING.md e README.md).
- Registra o histórico recente e a linha de base v1.13 em docs/IMPLEMENTATION_LOG.md e docs/operations-log.json.

**Arquivos alterados:**

- **Modificados (25):** `.cursorrules`, `CONTRIBUTING.md`, `README.md`, `docs/Documentacao-Tecnica.pdf`, `docs/Manual-do-Usuario.pdf`, `docs/REFERENCE.md`, `docs/TECHNICAL_DOCS.md`, `docs/USER_MANUAL.en.md`, `docs/USER_MANUAL.md`, `package.json`, `scripts/generate-docs.ts`, `src/app/(app)/importar/import-wizard.tsx`, `src/app/api/import/preview-diff/route.ts`, `src/app/api/import/route.ts`, `src/lib/i18n/messages/en-US.ts`, `src/lib/i18n/messages/pt-BR.ts`, `src/lib/import/bank-statement.ts`, `src/lib/import/credit-card.ts`, `src/lib/import/layout.ts`, `src/lib/import/parse.ts`, `src/lib/import/smart-parse.ts`, `src/lib/import/types.ts`, `src/lib/repository.ts`, `src/lib/types.ts`, `src/lib/validators.ts`
- **Adicionados (7):** `e2e/fixtures/credit-card-divergent.csv`, `e2e/import-integrity.spec.ts`, `scripts/operations-log.mjs`, `src/lib/import/credit-card-reconciliation.ts`, `tests/import-integrity-api.test.ts`, `tests/import-integrity-prisma.test.ts`, `tests/import-integrity.test.ts`

**Documentação atualizada:** `docs/Documentacao-Tecnica.pdf`, `docs/Manual-do-Usuario.pdf`, `docs/REFERENCE.md`, `docs/TECHNICAL_DOCS.md`, `docs/USER_MANUAL.en.md`, `docs/USER_MANUAL.md`

### 28/12/2026 21:06:56 — adiciona catalogo de ferramentas e recursos (v1.13)

**ID:** `impl-hist-76b8a47-20261228-210656` · **Versão:** 1.13 · **Tipo:** Documentação · **Status:** Commitado

**Git:** HEAD `76b8a47` · árvore limpa · “docs: adiciona catalogo de ferramentas e recursos (v1.13)”

**Resumo:** docs: adiciona catalogo de ferramentas e recursos (v1.13)

**Arquivos alterados:**

- **Adicionados (4):** `docs/Ferramentas e Recursos — Consultor Financeiro (v1.13) - Lista Gemini.pdf`, `docs/Ferramentas e Recursos.pdf`, `docs/TOOLS_AND_RESOURCES.md`, `scripts/generate-tools-pdf.mjs`

**Documentação atualizada:** `docs/Ferramentas e Recursos — Consultor Financeiro (v1.13) - Lista Gemini.pdf`, `docs/Ferramentas e Recursos.pdf`, `docs/TOOLS_AND_RESOURCES.md`

### 28/12/2026 19:56:41 — Integridade rígida na importação (P0), documentação v1.13 e rotina de registro operacional

**ID:** `impl-20261228-195641` · **Versão:** 1.13 · **Tipo:** Funcionalidade · **Status:** Implantado

**Git:** branch `main` · HEAD `696ec71` · árvore com alterações locais · “feat: adiciona Estúdio BI & 3D com painéis dinâmicos e gráficos WebGL (v1.13)” · 25 files changed, 2268 insertions(+), 203 deletions(-)

**Resumo:** Reconstrói a importação com prova de fechamento em centavos, edição inline e bloqueio fail-closed; atualiza documentação e PDFs (v1.13) e cria a rotina versionada de registros de implementação, implantação e configuração.

**Importação P0 (integridade):** reconstrução geométrica em `src/lib/import/layout.ts`, parser monetário estrito em `parse.ts`/`credit-card.ts`/`bank-statement.ts`/`smart-parse.ts`, prova de fechamento de fatura em centavos `BigInt` em `credit-card-reconciliation.ts` (tolerância máxima de R$ 0,01), `skippedLines` local, edição inline de valor e tipo na pré-visualização com selos e restauração, persistência de `manualAmountOverride`/`manualTypeOverride` em demo e Prisma, bloqueio fail-closed com checkbox consciente, auditoria apenas de contadores anônimos e Modo Discreto ampliado.

**Documentação v1.13 (28/12/2026):** `docs/TECHNICAL_DOCS.md` (seção P0, contrato, auditoria, testes e registro operacional), `docs/USER_MANUAL.md` e `docs/USER_MANUAL.en.md` (seção 6.17 e ajustes de importação), `docs/REFERENCE.md`, política em `scripts/generate-docs.ts` e PDFs `Documentacao-Tecnica.pdf` e `Manual-do-Usuario.pdf` regenerados.

**Rotina de registro operacional:** `scripts/operations-log.mjs` (Node ESM sem dependências) com comandos `implementation`, `deploy`, `config`, `history`, `render` e `check`; scripts npm `log:implementation`, `log:deploy`, `log:config`, `log:render` e `log:check`; regras em `.cursorrules`, `CONTRIBUTING.md` e `README.md`. Captura automática de branch/HEAD, arquivos alterados e snapshot seguro de configuração (nomes de variáveis do `.env.example`, presença de `.env*` locais, scripts, dependências, Prisma/migrações, CI, Vercel, Next/middleware e hashes SHA-256), sem ler `.env`/`.env.local` nem gravar segredos/PII.

**Estado do working tree:** inclui artefatos não rastreados preservados de tarefa anterior de documentação (`docs/TOOLS_AND_RESOURCES.md`, PDFs de Ferramentas e Recursos e `scripts/generate-tools-pdf.mjs`), sem alteração nesta entrega. Commit, push e deploy das alterações locais permanecem pendentes.

**Verificações:**

| Comando | Resultado | Observações |
| --- | --- | --- |
| `npm test` | passed | 537 testes em 56 arquivos (Vitest; reexecutado em 28/12/2026) |
| `npm run typecheck` | passed | tsc --noEmit sem erros (reexecutado em 28/12/2026) |
| `npm run lint` | passed | 0 erros e 3 avisos preexistentes (react-hooks/exhaustive-deps) |
| `npm run build` | passed | prisma generate + next build; 23/23 páginas geradas |
| `npm run test:e2e` | passed | 88 cenários Playwright em 22 arquivos (execução P0 de 28/12/2026; sem alteração de código de app depois) |
| `npm run docs:pdf` | passed | Documentacao-Tecnica.pdf e Manual-do-Usuario.pdf regenerados (v1.13) |

**Arquivos alterados:**

- **Modificados (25):** `.cursorrules`, `CONTRIBUTING.md`, `README.md`, `docs/Documentacao-Tecnica.pdf`, `docs/Manual-do-Usuario.pdf`, `docs/REFERENCE.md`, `docs/TECHNICAL_DOCS.md`, `docs/USER_MANUAL.en.md`, `docs/USER_MANUAL.md`, `package.json`, `scripts/generate-docs.ts`, `src/app/(app)/importar/import-wizard.tsx`, `src/app/api/import/preview-diff/route.ts`, `src/app/api/import/route.ts`, `src/lib/i18n/messages/en-US.ts`, `src/lib/i18n/messages/pt-BR.ts`, `src/lib/import/bank-statement.ts`, `src/lib/import/credit-card.ts`, `src/lib/import/layout.ts`, `src/lib/import/parse.ts`, `src/lib/import/smart-parse.ts`, `src/lib/import/types.ts`, `src/lib/repository.ts`, `src/lib/types.ts`, `src/lib/validators.ts`
- **Não rastreados (11):** `docs/Ferramentas e Recursos — Consultor Financeiro (v1.13) - Lista Gemini.pdf`, `docs/Ferramentas e Recursos.pdf`, `docs/TOOLS_AND_RESOURCES.md`, `e2e/fixtures/credit-card-divergent.csv`, `e2e/import-integrity.spec.ts`, `scripts/generate-tools-pdf.mjs`, `scripts/operations-log.mjs`, `src/lib/import/credit-card-reconciliation.ts`, `tests/import-integrity-api.test.ts`, `tests/import-integrity-prisma.test.ts`, `tests/import-integrity.test.ts`

**Documentação atualizada:** `docs/Documentacao-Tecnica.pdf`, `docs/Ferramentas e Recursos — Consultor Financeiro (v1.13) - Lista Gemini.pdf`, `docs/Ferramentas e Recursos.pdf`, `docs/Manual-do-Usuario.pdf`, `docs/REFERENCE.md`, `docs/TECHNICAL_DOCS.md`, `docs/TOOLS_AND_RESOURCES.md`, `docs/USER_MANUAL.en.md`, `docs/USER_MANUAL.md`

**Configuração:** snapshot `cfg-20261228-195641`

**Mudanças de configuração desde o snapshot anterior:**

- Linha de base: primeiro snapshot de configuração registrado.

**Implantações vinculadas:** `dep-20261228-211607` (Produção · Concluída · 28/12/2026 21:16:07)

### 27/12/2026 21:52:20 — adiciona Estúdio BI & 3D com painéis dinâmicos e gráficos WebGL (v1.13)

**ID:** `impl-hist-696ec71-20261227-215220` · **Versão:** 1.13 · **Tipo:** Funcionalidade · **Status:** Commitado

**Git:** HEAD `696ec71` · árvore limpa · “feat: adiciona Estúdio BI & 3D com painéis dinâmicos e gráficos WebGL (v1.13)”

**Resumo:** feat: adiciona Estúdio BI & 3D com painéis dinâmicos e gráficos WebGL (v1.13)

**Arquivos alterados:**

- **Modificados (30):** `docs/Documentacao-Tecnica.pdf`, `docs/Manual-do-Usuario.pdf`, `docs/REFERENCE.md`, `docs/TECHNICAL_DOCS.md`, `docs/USER_MANUAL.en.md`, `docs/USER_MANUAL.md`, `e2e/insights-studio.spec.ts`, `e2e/language-and-colors.spec.ts`, `e2e/payslip-work.spec.ts`, `e2e/scope-unified.spec.ts`, `e2e/security-hardening.spec.ts`, `package-lock.json`, `package.json`, `prisma/schema.prisma`, `scripts/generate-docs.ts`, `scripts/generate-pdf.mjs`, `src/app/(app)/dashboard/page.tsx`, `src/app/(app)/laboratorio/insights-studio.tsx`, `src/app/(app)/laboratorio/page.tsx`, `src/app/(app)/transacoes/transactions-manager.tsx`, `src/app/api/insights/charts/route.ts`, `src/app/globals.css`, `src/lib/demo-data.ts`, `src/lib/finance/chart-dtos.ts`, `src/lib/i18n/messages/en-US.ts`, `src/lib/i18n/messages/pt-BR.ts`, `src/lib/money.ts`, `src/lib/repository.ts`, `src/lib/swr-cache.ts`, `tailwind.config.ts`
- **Adicionados (36):** `e2e/bi-studio.spec.ts`, `prisma/migrations/20261228000000_bi_workspaces_bookmarks/migration.sql`, `src/app/api/bi/bookmarks/route.ts`, `src/app/api/bi/workspaces/route.ts`, `src/components/bi/bi-canvas-context.tsx`, `src/components/bi/bi-canvas.tsx`, `src/components/bi/bi-export.ts`, `src/components/bi/bi-filter-provider.tsx`, `src/components/bi/bi-primitives.tsx`, `src/components/bi/bi-slicers.tsx`, `src/components/bi/bi-studio.tsx`, `src/components/bi/bi-widget-frame.tsx`, `src/components/bi/three/account-flow-scene.tsx`, `src/components/bi/three/bi-three-widget.tsx`, `src/components/bi/three/cashflow-landscape-scene.tsx`, `src/components/bi/three/debt-surface-scene.tsx`, `src/components/bi/three/scene-rig.tsx`, `src/components/bi/visuals/bi-decomposition-tree.tsx`, `src/components/bi/visuals/bi-kpi-card.tsx`, `src/components/bi/visuals/bi-pivot-matrix.tsx`, `src/components/bi/visuals/bi-qa-bar.tsx`, `src/components/bi/visuals/bi-small-multiples.tsx`, `src/components/bi/visuals/bi-waterfall.tsx`, `src/components/bi/visuals/bi-what-if.tsx`, `src/lib/bi/client-state.ts`, `src/lib/bi/dataset.ts`, `src/lib/bi/engine.ts`, `src/lib/bi/filter-schema.ts`, `src/lib/bi/layout-validation.ts`, `src/lib/bi/persistence.ts`, `src/lib/bi/qa-parser.ts`, `src/lib/bi/service.ts`, `tests/bi-engine.test.ts`, `tests/bi-persistence.test.ts`, `tests/bi-qa-parser.test.ts`, `tests/bi-ui-ssr.test.ts`

**Documentação atualizada:** `docs/Documentacao-Tecnica.pdf`, `docs/Manual-do-Usuario.pdf`, `docs/REFERENCE.md`, `docs/TECHNICAL_DOCS.md`, `docs/USER_MANUAL.en.md`, `docs/USER_MANUAL.md`

### 27/12/2026 18:47:55 — permite corrigir valores manualmente com indicador de origem (v1.12)

**ID:** `impl-hist-80ac754-20261227-184755` · **Versão:** 1.12 · **Tipo:** Funcionalidade · **Status:** Commitado

**Git:** HEAD `80ac754` · árvore limpa · “feat: permite corrigir valores manualmente com indicador de origem (v1.12)”

**Resumo:** feat: permite corrigir valores manualmente com indicador de origem (v1.12)

**Arquivos alterados:**

- **Modificados (27):** `docs/Documentacao-Tecnica.pdf`, `docs/Manual-do-Usuario.pdf`, `docs/REFERENCE.md`, `docs/TECHNICAL_DOCS.md`, `docs/USER_MANUAL.en.md`, `docs/USER_MANUAL.md`, `prisma/schema.prisma`, `scripts/generate-docs.ts`, `scripts/generate-pdf.mjs`, `src/app/(app)/dashboard/bank-transactions-table.tsx`, `src/app/(app)/dashboard/drilldown/drilldown-transactions.tsx`, `src/app/(app)/importar/import-diff-review-panel.tsx`, `src/app/(app)/transacoes/transactions-manager.tsx`, `src/app/api/transactions/[id]/route.ts`, `src/components/transactions/duplicate-review-drawer.tsx`, `src/lib/finance/dashboard-drilldown.ts`, `src/lib/i18n/messages/en-US.ts`, `src/lib/i18n/messages/pt-BR.ts`, `src/lib/import/diff.ts`, `src/lib/monthly-snapshots.ts`, `src/lib/repository.ts`, `src/lib/transactions/duplicates.ts`, `src/lib/types.ts`, `src/lib/validators.ts`, `tests/duplicates-engine.test.ts`, `tests/import-diff.test.ts`, `tests/transaction-type-prisma.test.ts`
- **Adicionados (3):** `e2e/manual-amount-override.spec.ts`, `prisma/migrations/20261227000000_transaction_manual_amount_override/migration.sql`, `tests/manual-amount-override.test.ts`

**Documentação atualizada:** `docs/Documentacao-Tecnica.pdf`, `docs/Manual-do-Usuario.pdf`, `docs/REFERENCE.md`, `docs/TECHNICAL_DOCS.md`, `docs/USER_MANUAL.en.md`, `docs/USER_MANUAL.md`

### 27/12/2026 17:29:22 — corrige incidente CAIXA 5,38 D e endurece seguranca/privacidade (v1.11)

**ID:** `impl-hist-44d1fa1-20261227-172922` · **Versão:** 1.11 · **Tipo:** Correção · **Status:** Commitado

**Git:** HEAD `44d1fa1` · árvore limpa · “fix: corrige incidente CAIXA 5,38 D e endurece seguranca/privacidade (v1.11)”

**Resumo:** fix: corrige incidente CAIXA 5,38 D e endurece seguranca/privacidade (v1.11)

**Arquivos alterados:**

- **Modificados (66):** `.env.example`, `docs/Documentacao-Tecnica.pdf`, `docs/Manual-do-Usuario.pdf`, `docs/REFERENCE.md`, `docs/TECHNICAL_DOCS.md`, `docs/USER_MANUAL.en.md`, `docs/USER_MANUAL.md`, `playwright.config.ts`, `scripts/generate-docs.ts`, `scripts/generate-pdf.mjs`, `src/app/(app)/cambio/exchange-panel.tsx`, `src/app/(app)/cartao/credit-card-panel.tsx`, `src/app/(app)/configuracoes/security-panel.tsx`, `src/app/(app)/dashboard/category-drilldown.tsx`, `src/app/(app)/dashboard/payslip-panel.tsx`, `src/app/(app)/dashboard/work-expenses-panel.tsx`, `src/app/(app)/evolucao/evolution-panel.tsx`, `src/app/(app)/importar/import-wizard.tsx`, `src/app/(app)/importar/payslip-preview.tsx`, `src/app/(app)/investimentos/investments-panel.tsx`, `src/app/(app)/laboratorio/insights-studio.tsx`, `src/app/(app)/parecer/advisory-panel.tsx`, `src/app/(app)/reembolsos/refunds-panel.tsx`, `src/app/(app)/simulador/amortization-chart.tsx`, `src/app/(app)/simulador/simulator-panel.tsx`, `src/app/(app)/transacoes/categories-manager.tsx`, `src/app/(app)/transacoes/transactions-manager.tsx`, `src/app/api/account/route.ts`, `src/app/api/auth/2fa/route.ts`, `src/app/api/auth/change-password/route.ts`, `src/app/api/import/preview-diff/route.ts`, `src/app/api/import/route.ts`, `src/app/api/refunds/route.ts`, `src/app/api/transactions/[id]/route.ts`, `src/app/api/transactions/bulk-category/route.ts`, `src/app/api/transactions/bulk-scope/route.ts`, `src/lib/advisory.ts`, `src/lib/auth/rate-limit.ts`, `src/lib/crypto.ts`, `src/lib/env.ts`, `src/lib/finance.ts`, `src/lib/finance/chart-dtos.ts`, `src/lib/finance/evolution.ts`, `src/lib/finance/history.ts`, `src/lib/finance/periods.ts`, `src/lib/finance/scenario-engine.ts`, `src/lib/i18n/messages/en-US.ts`, `src/lib/i18n/messages/pt-BR.ts`, `src/lib/import/caixa-bank-statement.ts`, `src/lib/import/credit-card.ts`, `src/lib/import/generic-bank-statement.ts`, `src/lib/import/layout.ts`, `src/lib/import/metadata.ts`, `src/lib/import/parse.ts`, `src/lib/import/payslip.ts`, `src/lib/import/smart-parse.ts`, `src/lib/import/spreadsheet.ts`, `src/lib/repository.ts`, `src/lib/sanitizer.ts`, `src/lib/utils.ts`, `src/lib/validators.ts`, `tests/multi-account.test.ts`, `tests/refund-pocket-atomic.test.ts`, `tests/scope-api.test.ts`, `tests/security-api.test.ts`, `tests/security-core.test.ts`
- **Adicionados (8):** `e2e/caixa-parsing.spec.ts`, `e2e/fixtures/statements/caixa-corrompido-sintetico.csv`, `src/lib/date.ts`, `src/lib/money.ts`, `tests/audit-regressions.test.ts`, `tests/caixa-incident.test.ts`, `tests/money.test.ts`, `tests/security-hardening.test.ts`

**Documentação atualizada:** `docs/Documentacao-Tecnica.pdf`, `docs/Manual-do-Usuario.pdf`, `docs/REFERENCE.md`, `docs/TECHNICAL_DOCS.md`, `docs/USER_MANUAL.en.md`, `docs/USER_MANUAL.md`

### 22/12/2026 16:52:23 — detecta, revisa e elimina duplicidades de lançamentos com segurança (v1.10)

**ID:** `impl-hist-8abc89e-20261222-165223` · **Versão:** 1.10 · **Tipo:** Funcionalidade · **Status:** Commitado

**Git:** HEAD `8abc89e` · árvore limpa · “feat: detecta, revisa e elimina duplicidades de lançamentos com segurança (v1.10)”

**Resumo:** feat: detecta, revisa e elimina duplicidades de lançamentos com segurança (v1.10)

Motor puro em centavos/data UTC, DuplicateDismissal (migração 20261225000000), 409 DUPLICATE_DETECTED com allowDuplicate, SKIP_DUPLICATE na importação, APIs scan/resolve atômicas, drawer Revisar duplicidades, coluna Conta no drill-down, CLI tx:dedupe e testes/docs.

**Arquivos alterados:**

- **Modificados (30):** `README.md`, `docs/Documentacao-Tecnica.pdf`, `docs/Manual-do-Usuario.pdf`, `docs/REFERENCE.md`, `docs/TECHNICAL_DOCS.md`, `docs/USER_MANUAL.en.md`, `docs/USER_MANUAL.md`, `package.json`, `prisma/schema.prisma`, `scripts/generate-pdf.mjs`, `src/app/(app)/configuracoes/page.tsx`, `src/app/(app)/dashboard/category-drilldown.tsx`, `src/app/(app)/dashboard/page.tsx`, `src/app/(app)/importar/import-diff-review-panel.tsx`, `src/app/(app)/importar/import-wizard.tsx`, `src/app/(app)/transacoes/page.tsx`, `src/app/(app)/transacoes/transactions-manager.tsx`, `src/app/api/import/route.ts`, `src/app/api/transactions/[id]/route.ts`, `src/app/api/transactions/route.ts`, `src/lib/demo-data.ts`, `src/lib/i18n/messages/en-US.ts`, `src/lib/i18n/messages/pt-BR.ts`, `src/lib/import/diff.ts`, `src/lib/repository.ts`, `src/lib/validators.ts`, `tests/categories.test.ts`, `tests/import-diff.test.ts`, `tests/refund-pocket-atomic.test.ts`, `tests/transaction-type.test.ts`
- **Adicionados (11):** `e2e/duplicates.spec.ts`, `prisma/migrations/20261225000000_duplicate_dismissal/migration.sql`, `scripts/dedupe-transactions.ts`, `src/app/api/transactions/duplicates/resolve/route.ts`, `src/app/api/transactions/duplicates/scan/route.ts`, `src/components/transactions/duplicate-launch-dialog.tsx`, `src/components/transactions/duplicate-review-drawer.tsx`, `src/components/transactions/duplicates-banner.tsx`, `src/lib/transactions/duplicates.ts`, `tests/duplicates-engine.test.ts`, `tests/duplicates.test.ts`

**Documentação atualizada:** `docs/Documentacao-Tecnica.pdf`, `docs/Manual-do-Usuario.pdf`, `docs/REFERENCE.md`, `docs/TECHNICAL_DOCS.md`, `docs/USER_MANUAL.en.md`, `docs/USER_MANUAL.md`

### 22/12/2026 12:09:14 — ignora placeholder do .env.example no scan de segredos

**ID:** `impl-hist-bc3a70d-20261222-120914` · **Versão:** — · **Tipo:** CI/CD · **Status:** Commitado

**Git:** HEAD `bc3a70d` · árvore limpa · “ci: ignora placeholder do .env.example no scan de segredos”

**Resumo:** ci: ignora placeholder do .env.example no scan de segredos

**Arquivos alterados:**

- **Modificados (2):** `.github/workflows/ci.yml`, `docs/ci/ci.yml`

**Documentação atualizada:** `docs/ci/ci.yml`

### 22/12/2026 12:01:48 — atualiza papaparse para 5.7.2 e fixa e2e em ubuntu-24.04

**ID:** `impl-hist-64b677d-20261222-120148` · **Versão:** — · **Tipo:** CI/CD · **Status:** Commitado

**Git:** HEAD `64b677d` · árvore limpa · “ci: atualiza papaparse para 5.7.2 e fixa e2e em ubuntu-24.04”

**Resumo:** ci: atualiza papaparse para 5.7.2 e fixa e2e em ubuntu-24.04

**Arquivos alterados:**

- **Modificados (4):** `.github/workflows/ci.yml`, `docs/ci/ci.yml`, `package-lock.json`, `package.json`

**Documentação atualizada:** `docs/ci/ci.yml`

## Implantações

| Data | Ambiente | Status | Versão | Commit | URL | Implementação | Observação |
| --- | --- | --- | --- | --- | --- | --- | --- |
| 30/12/2026 20:40:50 | Produção | Concluída | 1.13 | `ceb8e36` | https://myplanejafinance.vercel.app | — | Deploy automático Vercel via push em main (commit ceb8e36). Migrations aplicadas em duas fases: expand (faturas + LoginFailureLock hash) antes do deploy e contract após o deploy; prisma migrate status 21/21 aplicadas. Produção validada: /api/health 200, /privacidade e /login com novo build (24h/LoginFailureLock), /api/account 401 sem sessão. |
| 28/12/2026 22:33:00 | Produção | Concluída | 1.13 | `eb57982` | https://myplanejafinance.vercel.app | `impl-20261228-222513` | Deploy automático Vercel via push em main; produção validada (health 200 e nova build). CI 52425038593 verde: typecheck, lint, unit-tests (539), build, security-audit (0 vulnerabilidades) e e2e (88/88 em 3,9 min). |
| 28/12/2026 21:16:07 | Produção | Concluída | 1.13 | `00ab5ef` | https://myplanejafinance.vercel.app | `impl-20261228-195641` | Deploy automático Vercel via push em main; produção validada (health 200 e nova build). CI: typecheck, lint, unit-tests e build OK; e2e (2 testes pré-existentes em insights-studio) e security-audit (resend/domutils) falharam como no commit base 696ec71. |
| 28/12/2026 19:56:43 | Produção | Pronta/Ready | 1.13 | `696ec71` | https://myplanejafinance.vercel.app | — | Linha de base v1.13 publicada em produção; confirmar no painel Vercel. |

## Histórico de configurações

| Snapshot | Data | Versão docs | Mudanças vs anterior | Implementação |
| --- | --- | --- | --- | --- |
| `cfg-20261230-141844` | 30/12/2026 14:18:44 | 1.13 | Arquivos de configuração alterados: prisma/schema.prisma (alterado). Migrações Prisma: +1 adicionado(s), −0 removido(s). | Importação de faturas de cartão 100% local, encargos reais e resumo informativo |
| `cfg-20261228-222513` | 28/12/2026 22:25:13 | 1.13 | Arquivos de configuração alterados: package.json (alterado), package-lock.json (alterado). Dependências: +0, −0, 1 versão(ões) alterada(s). | Corrige hidratação do Laboratório Visual, auditoria npm e flake E2E |
| `cfg-20261228-195641` | 28/12/2026 19:56:41 | 1.13 | Linha de base | Integridade rígida na importação (P0), documentação v1.13 e rotina de registro operacional |

---

_Relatório gerado por scripts/operations-log.mjs. Dados estruturados completos em docs/operations-log.json._
