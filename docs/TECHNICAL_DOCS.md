# Documentação Técnica — Consultor Financeiro

> **Versão:** 1.13 · **Atualizado em:** 30/12/2026
>
> **Hardening de segurança e privacidade (30/12/2026):** sessão JWT padrão de **24 horas** configurável por `SESSION_MAX_AGE_HOURS` (1–168), logout individual com revogação de `jti` no Upstash Redis (fail-closed em produção) e verificação em `verifySession`; TOTP com anti-replay atômico (`consumeTotpCounter`) também no login; exportação LGPD completa movida para `POST /api/account/export` com senha atual no corpo, CSRF, rate limit fail-closed 5/15 min e auditoria (GET `/api/account` só metadados mínimos); 2FA exige senha atual em `start`/`enable`/`disable`; `LoginFailureLock` migrado para `emailHash` SHA-256 determinístico com backfill e remoção da coluna `email`, TTL de 60 min e limpeza no `DELETE /api/account` (migrações idempotentes em duas fases `20261230010000_login_failure_lock_hash` (expand/backfill) e `20261230020000_login_failure_lock_hash_contract` (contract/drop)); logs de erro via `src/lib/logger.ts` sem mensagem crua de exceção; IA externa do smart-parse opt-in (`SMART_PARSE_AI_ENABLED=true` + `GEMINI_API_KEY`, default local; limites reais de 14.000 caracteres/200 linhas na IA e 32 KB/500 linhas no endpoint); avisos de PII em campos livres, `.gitignore` ampliado, scanner `scripts/scan-sensitive-fixtures.mjs` no CI cobrindo `tests/`, `e2e/` e `docs/`; texto explícito de que o Modo Discreto é proteção visual e `contentHash` é SHA-256 determinístico local. Proposta de criptografia em repouso/sessões em `docs/ADR-data-encryption-and-sessions.md`.
>
> **Revisão P0 — Faturas de cartão 100% locais, encargos reais e resumo informativo (30/12/2026):**
> extração local em cascata (`credit-card-cascade.ts`): Passagem 1 geométrica (pdf.js) com reparo de
> kerning em números/datas e detecção robusta de 1/2 colunas; Passagem 2 automática por divergência
> matemática, linha suspeita ou zero compras (estratégias de tolerância/âncora/coluna única e OCR local
> self-hosted via `extractPdfOcr`), com seleção determinística sem piorar leitura válida e indicação da
> passagem vencedora no preview. Encargos reais extraídos exclusivamente da seção “Encargos cobrados
> nesta fatura” (simulações de pagamento mínimo/parcelamento ignoradas), lançados como despesas
> separadas (`statementCharge`, categoria `seguros-taxas-assinaturas`, selo “Encargo real da fatura”)
> e desmarcáveis individualmente sem alterar a prova original. Prova em 2 níveis em centavos `BigInt`
> (`computeCreditCardReconciliation`): Nível 1 (compras líquidas − estornos = Lançamentos no cartão) e
> Nível 2 (saldo financiado + lançamentos líquidos + encargos reais = total desta fatura), além de
> provas bônus informativas de próximas faturas e limites. Novos campos nuláveis em
> `CreditCardStatement` (`declaredPurchasesTotal`, `nextInvoiceAmount`, `otherInvoicesAmount`,
> `previousInvoiceTotal`, `lastPaymentAmount`, `lastPaymentDate`, `financedBalance`, migração
> idempotente `20261230000000_credit_card_statement_invoice_summary`), bloco “Resumo informativo (não
> entra nas despesas do mês)” no wizard e card `/cartao`, i18n pt-BR/en-US. Cobertura: **562 testes
> Vitest em 58 arquivos** e **89 cenários Playwright em 23 arquivos**.
>
> **Correção de hidratação e CI (28/12/2026):** formatação de moeda compacta normalizada entre
> versões de ICU (`src/lib/i18n/compact.ts`, `formatCompactCurrencyForLocale`) para SSR e cliente
> produzirem o mesmo texto (`R$ 1 mil` em vez de `R$ 1,0 mil` no Node 20), eliminando o erro React
> #418 no Laboratório Visual; `resend` atualizado de 4.8.0 para 6.51.2 (cadeia `domutils` removida,
> `npm audit --audit-level=high` limpo); helper E2E `e2e/api-helpers.ts` repete `setLocale` uma vez
> em erro transitório de rede (`ECONNRESET`). Cobertura: **539 testes Vitest em 56 arquivos**.
>
> **Revisão P0 — Integridade rígida na importação (28/12/2026):** reconstrução geométrica de PDFs em
> `src/lib/import/layout.ts` (`joinRow` por gap real com limiar de kerning proporcional à fonte,
> normalização de datas `04 /09` e divisa de 2 colunas em `minX − 2`), parser monetário estrito com
> detecção de resíduos/fragmentos (`amountSuspect`, `needsReview`, `parseWarnings`, sem fallback
> silencioso para inteiro em faturas), `skippedLines` local com card expansível, prova de fechamento de
> fatura em centavos `BigInt` (`credit-card-reconciliation.ts`, tolerância máxima de R$ 0,01 e
> `declaredInvoiceTotal`), edição inline de valor (via `tryParseMoney`) e de tipo
> (`INCOME`/`EXPENSE`/`REFUND`/`TRANSFER`) na pré-visualização com selos e restauração, banner de
> revisão, `manualAmountOverride`/`manualTypeOverride` persistidos em demo e Prisma, bloqueio
> fail-closed com checkbox consciente e auditoria apenas de contadores anônimos. Cobertura: **537 testes
> Vitest em 56 arquivos** e **88 cenários Playwright em 22 arquivos**. Mantém a revisão v1.13 descrita
> abaixo.
>
> **Revisão v1.13 (preservada):** **Estúdio BI &
> 3D** no Laboratório Visual (`/laboratorio#bi-studio`) e atalho discreto no `/dashboard`. Inclui grade
> dinâmica (`react-grid-layout` 3.1.0: `useContainerWidth`, `GridLayout`, `validateLayoutInput`, edição
> travada por padrão, arraste por alça explícita, redimensionamento por mouse/teclado, galeria e Modo de
> Foco), `BiFilterProvider` com filtros cruzados (`Zod.strict()`, URL `bi_*` sem colidir com `?detalhe=`/
> `?month=`/`?view=`/`?account=`) e motor puro em centavos `BigInt` (`src/lib/bi/engine.ts`), KPIs com
> sparkline/MoM/YoY/bullet, Waterfall com prova de fechamento, Matriz dinâmica (`@tanstack/react-table`
> 9.3.8) com drill-through, Árvore de Decomposição, Small Multiples, parâmetros What-If (reuso de
> `simulateAvalanche`), Q&A local determinístico sem IA/LLM (`src/lib/bi/qa-parser.ts`), três gráficos 3D
> WebGL (`three` 0.188.0 + `@react-three/fiber` 9.8.2 + `@react-three/drei` 10.7.9 via
> `next/dynamic(ssr:false)`: Topografia de Gastos, Superfície de Amortização & Juros e Cubo Comparativo
> de Fluxo) com `frameloop="demand"`, presets de câmera, fallback 2D sem WebGL/contextlost, toggle
> 3D/2D/Tabela, `dispose` explícito e Modo Discreto substituindo a cena por painel mascarado; modelos
> `BiWorkspace`/`BiBookmark` (migração idempotente `20261228000000_bi_workspaces_bookmarks`) e rotas
> `/api/bi/workspaces` e `/api/bi/bookmarks` (CSRF, auth, rate limit, 64 KB, anti-IDOR e auditoria sem
> nomes/filtros/valores); exportações CSV CWE-1236, PNG local em Canvas e impressão limpa auditadas;
> tokens visuais “Bento Executive Glass”, `prefers-reduced-motion`, paridade pt-BR/en-US e testes
> Vitest/Playwright dedicados. Mantém a revisão v1.12 descrita a seguir.
>
> **Revisão v1.12 (preservada):** correção manual
> de valores de lançamentos importados com indicador persistente de origem manual. Inclui:
> `Transaction.manualAmountOverride Boolean @default(false)` (migração idempotente
> `20261227000000_transaction_manual_amount_override`), parâmetro `manualAmountOverride` e marcação
> automática ao alterar `amount` de lançamento importado (`source !== "MANUAL"`) via
> `PATCH /api/transactions/[id]` (não suprimível por `false`; limpeza explícita só sem mudança de valor;
> lançamentos `MANUAL` nunca recebem o indicador), alerta dinâmico no modal e selo
> “Valor ajustado manualmente” em `/transacoes`, dashboard, drill-down, revisão de duplicidades e diff
> (`preservesManualAmount`), preservação/limpeza coerente na substituição assistida do diff, prioridade
> manual em duplicidades, auditoria `transaction.update` apenas com flags (`amountChanged`/
> `manualAmountOverride`), reconstrução de `MonthlySnapshot` em edição de valor/data (incluindo zerar o
> fluxo do mês de origem ao mover o lançamento para outro mês) e paridade pt-BR/en-US. Mantém a revisão
> v1.11 descrita a seguir.
>
> **Revisão v1.11 (preservada):** correção P0 de
> integridade contábil (extrato CAIXA `5,38 D` importado como `R$ 538,00`), com parsing monetário
> centralizado em `src/lib/money.ts` (centavos via `BigInt`, rejeição de espaços internos e formatos
> malformados), conferência de saldo corrente linha a linha no adaptador CAIXA (reparo somente quando
> os dígitos coincidem com a movimentação implícita; `balanceVerified=false` + warnings caso contrário),
> recuperação de `SALDO ANTERIOR` multilinha, rejeição de datas civis inexistentes, normalização de
> datas civis ao meio-dia UTC, clamp de `addMonths`/ciclo de fatura, extração de valores sem confundir
> saldo/ano com valor, e correção dos achados CRÍTICO/ALTO da auditoria numérica (Excel `25.5`, fuso,
> estornos de fatura, vazamentos do parecer, `daysLessInDebt`, fator mensal de vazamentos, consignado
> `outstandingReported`, leitura completa do dashboard Prisma). Inclui endurecimento AppSec/LGPD:
> 2FA `start` não rebaixa 2FA ativo, rate limit em reautenticação/exclusão/2FA/lotes/cofre, exigência
> de `IP_HASH_SALT` aleatório e rejeição de placeholders em produção, `hashIp` sem fallback fixo em
> produção, bypass de rate limit restrito ao E2E allowlisted, `AuditLog` sem valores individuais,
> sanitização de rubricas de holerite/CNPJ alfanumérico/linhas do smart-parse e cobertura integral
> do Modo Discreto nos painéis financeiros. Mantém a revisão v1.10 descrita a seguir.
>
> **Revisão v1.10 (preservada):** detecção ativa,
> revisão e eliminação segura de **duplicidades de lançamentos** por data + valor + instituição
> (`accountId` anonimizado): motor puro em centavos inteiros e data civil UTC
> (`src/lib/transactions/duplicates.ts`), modelo `DuplicateDismissal` (migração idempotente
> `20261225000000_duplicate_dismissal`), alerta pré-lançamento em `POST/PATCH /api/transactions`
> (`409 DUPLICATE_DETECTED` com `allowDuplicate`/`dismissDuplicatePairs`), `preview-diff` e
> `POST /api/import` com `SKIP_DUPLICATE` por padrão, rotas `POST /api/transactions/duplicates/scan`
> e `/resolve` (rate limit 20/5 min, resolução atômica com optimistic locking, proteção do
> `RefundPocket` e desvinculação de conciliação), CLI `npm run tx:dedupe`
> (`--dry-run`/`--apply`/`--print-sql`), Drawer **Revisar duplicidades** reutilizando
> `src/components/ui/drawer.tsx`, coluna **Conta** anonimizada + destaque âmbar no modal
> **Detalhamento de gastos por categoria**, paridade pt-BR/en-US, Modo Discreto e auditoria sem PII
> (seção 8). Mantém a revisão v1.9 descrita a seguir.
>
> **Revisão v1.9 (preservada):** drill-down
> interativo em **Drawer lateral** nos 8 cards da aba **Conta corrente** do `/dashboard` e no
> **Demonstrativo Consolidado por Conta (Anonimizado)** — dataset único em centavos
> (`src/lib/finance/dashboard-drilldown.ts`), Drawer acessível (`src/components/ui/drawer.tsx`),
> URL `?detalhe=...` validada, destaque de linha na tabela consolidada, exportação CSV auditada
> (`CWE-1236`), comparativo MoM apenas com histórico real, paridade pt-BR/en-US e Modo Discreto
> integral. Mantém a revisão v1.8 descrita a seguir.
>
> **Revisão v1.8 (preservada):** correção da **edição
> bidirecional do tipo de lançamento** (`INCOME`/Entrada, `EXPENSE`/Saída, `REFUND`/Estorno e
> `TRANSFER`/Transferência) para lançamentos manuais e importados, com consistência contábil,
> desvinculação atômica de conciliações e proteção contra reversões automáticas. Inclui:
> (1) correção do caminho Prisma de `updateTransactionAtomic`, que não executava o `UPDATE` em
> edições comuns (sem transição de `RefundPocket`) quando `transitionCount === null` — causa raiz do
> `PATCH` retornar `200` com o registro inalterado em produção; (2) `PATCH /api/transactions/[id]`
> aceitando transições entre todos os tipos com isolamento `Transaction.type × Category.kind`
> (remapeamento automático para `outras-receitas`/`outros` e `422 CATEGORY_KIND_MISMATCH` para
> categoria explícita incompatível), sincronização de escopo (`TRANSFER` neutro; `INCOME` nunca
> pendente; `EXPENSE` profissional `PENDING`) e confirmação explícita de desvinculação
> (`confirmUnlink: true` → `409 CONFIRM_UNLINK_REQUIRED` com `unlinkContext`); (3) desvinculação
> atômica em `prisma.$transaction` ao sair de `TRANSFER`/lançamento vinculado (limpa
> `transferGroupId`/`statementId`/`payslipId`, remove anotações automáticas e restaura a ponta oposta
> do par `transferGroupId` com o tipo oposto coerente, sem órfãos); (4) proteção atômica do
> `RefundPocket` preservada ao mudar o tipo de `EXPENSE` `PROFESSIONAL` `RECEIVED`
> (`409 CONFIRM_REVERSE_POCKET_REQUIRED` e `GREATEST(0, balance - amount)` com `SELECT ... FOR
> UPDATE`); (5) novo marcador `Transaction.manualTypeOverride Boolean @default(false)` (migração
> idempotente `20261224010000_transaction_manual_type_override`) gravado ao alterar o tipo e
> respeitado por `reconcileCrossAccountTransfers`, `reconcilePayslipBankTransactions`,
> `reconcileExistingUserDuplicates`/`matchCardPaymentToStatement` e pela substituição assistida do
> diff (`preservesManualType` — nunca reverte tipo/curadoria), reconvertido apenas em reconciliação
> explícita do usuário (`POST /api/transactions/reconcile` com `respectManualOverride: false`);
> (6) endurecimento de `reconcileCrossAccountTransfers`: só converte PIX/TED_DOC entre contas
> próprias **distintas** com `accountId` não vazio (nunca mesma conta/extrato, nunca contas
> ausentes), par único não ambíguo, valor exato ±1 dia e sem `manualTypeOverride` — pares
> entrada+saída de mesmo valor/data na mesma conta não viram `TRANSFER`; (7) UI `/transacoes` com
> seletor “Tipo de lançamento” habilitado para importados, aviso explicativo de vínculos de
> conciliação, botão/modal “Desvincular e alterar tipo”, pré-seleção da categoria fallback com aviso,
> alerta âmbar de estorno do cofre, erros traduzidos (pt-BR/en-US), selo “Tipo ajustado manualmente”
> e `<AmountValue />` semântico (`money-in`/`money-out`/`money-transfer`); (8) testes Vitest
> (incluindo regressão do caminho Prisma com cliente simulado) e Playwright (PT/EN) e docs/PDFs
> atualizados. Mantém a detecção de documentos já importados/diff v1.7, o modelo multi-conta
> anonimizado v1.6, o suporte multi-banco em 4 camadas, a sanitização reforçada, o hardening das
> Fases 1 e 2, o **Laboratório Visual** LGPD by design, o PWA instalável e a correção do bloqueio
> eterno de login (Upstash `EVAL` atômico, `503 SERVICE_UNAVAILABLE`, lockout UTC por
> `(email, ipHash)` com hard cap).

> Documento vivo. Partes geradas por `scripts/generate-docs.ts` são marcadas com
> `<!-- BEGIN GENERATED -->` e `<!-- END GENERATED -->`; não edite esse bloco manualmente.

## 1. Visão geral

O Consultor Financeiro é uma aplicação web de controle financeiro pessoal, câmbio e patrimônio com
privacidade por design. O sistema foi construído para operar com o mínimo de dados sensíveis: extratos
são processados no navegador e apenas um payload sanitizado chega ao backend.

### Princípios

1. **Privacidade por padrão** — nenhum upload de arquivo bruto.
2. **Defesa em profundidade** — múltiplas camadas de autenticação, autorização e validação.
3. **Isolamento por usuário** — toda consulta é escopada por `userId`.
4. **Docs-as-Code** — documentação versionada e sincronizada por CI.
5. **Degradação graciosa** — APIs externas têm fallback explícito.

## 2. Stack

| Camada | Tecnologia |
| --- | --- |
| Framework | Next.js 15 (App Router) + React 19 |
| Linguagem | TypeScript 5.7 estrito |
| Estilo | Tailwind CSS 3.4 + componentes shadcn-style |
| Gráficos | Recharts 2.15 + SVG/React puro (sem CDNs/telemetria; `dynamic()` com skeletons e `prefers-reduced-motion`) |
| BI & 3D | `react-grid-layout` 3.1.0 (`useContainerWidth`/`GridLayout` + `validateLayoutInput`), `@tanstack/react-table` 9.3.8, `three` 0.188.0 + `@react-three/fiber` 9.8.2 + `@react-three/drei` 10.7.9 (`next/dynamic(ssr:false)`, WebGL procedural, fallback 2D; `echarts`/`plotly` não instalados; zero CDN) |
| Privacidade visual | `PrivacyShieldBar`, Modo Discreto (máscara/auto-blur), Modo Índice Base 100 server-side, `ChartPrivacyBadge`, DTOs Zod `.strict()` |
| PWA | `src/app/manifest.ts` nativo (`MetadataRoute.Manifest`), `public/sw.js` sem cache financeiro, ícones PNG opacos `any`/`maskable` + `apple-icon.png`, página `/offline` estática, instalação discreta Android/iOS |
| Banco | PostgreSQL (Neon/Supabase) + Prisma 6.19 |
| Autenticação | JWT com `jose` em cookie `__Host-cf_session`, bcryptjs custo 12, TOTP próprio, Turnstile opcional |
| Recuperação de senha | Códigos de recuperação (SHA-256) + TOTP, sem provedor de e-mail |
| Rate limit | Upstash Redis REST **obrigatório em produção** (fail-closed); fallback em memória apenas em dev/test/E2E local |
| Dados remotos | AwesomeAPI (câmbio), BCB (Selic/CDI), SWR |
| Parsers | Papaparse, SheetJS (`xlsx@0.20.3` via tarball oficial `cdn.sheetjs.com`), `pdfjs-dist` espacial com `isEvalSupported: false`, parser OFX próprio, `tesseract.js` 5.1.1 **self-hosted** em `public/ocr/` |
| IA | Gemini 2.5 Flash (`@google/genai`, opt-in explícito via `SMART_PARSE_AI_ENABLED=true` + `GEMINI_API_KEY`; padrão local) |
| Qualidade | ESLint CLI 9 (flat config `eslint.config.mjs`: TypeScript, React Hooks, Next.js e regras de segurança), Vitest 4, Playwright |
| Deploy | Vercel + GitHub Actions (`.github/workflows/ci.yml`, `codeql.yml`) + Dependabot (`.github/dependabot.yml`) |

## 3. Arquitetura

```text
Navegador
├── Leitura e sanitização local (CSV/OFX/PDF/OCR)
├── Assets OCR self-hosted (/ocr/worker.min.js, core WASM, por/eng traineddata)
├── Parsers por tipo de documento + reconciliação local
├── Pré-visualização + selo de privacidade
└── Envio apenas do payload limpo
        │ HTTPS + cookie __Host-cf_session (SameSite=Strict)
        ▼
Next.js (Vercel)
├── Middleware de sessão + CSP por nonce (sem CDNs de OCR/PDF)
├── Route Handlers /api/* (guardRequest async: Origin + Sec-Fetch-Site)
├── Validação Zod estrita + readJsonLimited (limites de payload)
├── Rate limit distribuído fail-closed (Upstash Redis EVAL atômico; falha → 503) + Turnstile opcional
├── Repositório (Prisma ou demo em memória) com cofre atômico
└── Integrações externas (AwesomeAPI, BCB; Turnstile só se configurado)
        │
        ▼
PostgreSQL (Neon/Supabase) — Prisma 6.19
```

Helpers centrais do hardening:

- `src/lib/env.ts` — `assertProductionSecrets(source)` fail-closed, `getAllowedOrigins(request)`
  (unifica `APP_URL` e `NEXT_PUBLIC_APP_URL`), `isDemoModeEnabled`, `getUpstashConfig`,
  `getTurnstileSiteKey/SecretKey`, `getHealthcheckToken`.
- `src/lib/auth/cookies.ts` — nome/atributos do cookie (`__Host-cf_session` em HTTPS/produção,
  `cf_session` em HTTP local/E2E), limpeza dupla em logout/logout-all/exclusão de conta.
- `src/lib/auth/turnstile.ts` — verificação server-side opcional (`siteverify`, timeout 5 s).
- `src/lib/auth/login-lock.ts` — fonte única de verdade UTC para janelas/bloqueios
  (`LOGIN_WINDOW_MS`, `LOGIN_LOCK_MS`, `GLOBAL_LOCK_MS`, `LOGIN_GLOBAL_FAILURE_WINDOW_MS`,
  `LOGIN_HARD_CAP_MS`, `MAX_LOGIN_ATTEMPTS`), `evaluateLockDeadline` (hard cap) e
  `nextPairFailureState` (expiração/reinício de janela).
- `src/lib/retry-after.ts` — conversões explícitas ms→segundos, decomposição/decomposição de duração
  (`< 60 s` segundos, `>= 60 s` minutos, `>= 3600 s` horas e minutos), formatação pt-BR/localizada e
  relógio regressivo da UI.
- `src/lib/accounts/privacy.ts` / `src/lib/accounts/alias.ts` / `src/lib/accounts/consolidated.ts` —
  pseudonimização HMAC-SHA256 de contas com `ACCOUNT_HASH_PEPPER` (fail-closed em produção), validação
  de aliases neutros e fórmulas/CSV do demonstrativo consolidado anonimizado, com somas e rateios em
  centavos inteiros (`toCents`/`fromCents`/`summarizeConsolidatedCents`).
- `src/lib/finance/dashboard-drilldown.ts` — dataset puro do drill-down do Dashboard (fonte única em
  centavos para cards e Drawers: contas, positivos, cheque especial, limites, entradas, saídas,
  A receber, custo líquido real, resultado e lançamentos neutros `TRANSFER`/`REFUND`), chaves fechadas
  com Zod `.strict()` para `?detalhe=`, agrupamentos, comparativo MoM real e CSV seguro por indicador.
  `src/components/ui/drawer.tsx` — Drawer lateral acessível (focus trap, `Esc`/overlay/X, safe areas,
  `print-hide`); componentes client em `src/app/(app)/dashboard/drilldown/` (provider/URL sync, card
  clicável, Drawer e conteúdo por indicador).
- `src/lib/import/account-token.ts` / `src/lib/import/metadata.ts` — token efêmero de correspondência
  de conta (memória do navegador) e contrato fechado/sanitização de `ImportBatch.metadata.bank`.
- `src/lib/auth/rate-limit-keys.ts` — chaves lógicas hasheadas (SHA-256 do e-mail normalizado, hash
  HMAC do IP) usadas por rotas e pelo CLI de destravamento.
- `scripts/unlock-login.ts` (`npm run auth:unlock`) — runbook CLI de status/limpeza de bloqueios por
  e-mail em Postgres + Upstash Redis (sem rota HTTP pública).
- `src/lib/security/audit.ts` e `src/lib/security/events.ts` — auditoria com throttle anti-flood e
  projeção pública dos eventos de segurança (sem IP bruto/PII).
- `src/lib/markdown.ts` — `safeMarkdownUrl` / `isExternalMarkdownUrl` para o `/manual`.
- `src/lib/import/ocr.ts` — `OCR_ASSET_BASE = "/ocr"` e paths locais de worker/core/lang.
- **Extratos bancários multi-banco (4 camadas):** `src/lib/import/statement-engine.ts` (seleção
  determinística por score, override manual e override de mapeamento), `itau-bank-statement.ts`,
  `caixa-bank-statement.ts`, `bank-profiles.ts` (17 perfis + COMPE/ISPB/BANKID),
  `generic-bank-statement.ts` (fallback universal, checksum, ruído, mapeamento manual) e
  `reconstructStatementTable` em `layout.ts` (7 colunas da CAIXA por coordenadas X/Y).
- `GET /api/account/security-events` e cartão **Atividade recente de segurança** em `/configuracoes`.
- **Laboratório Visual (Fases 1 e 2 de visualização):**
  - `src/lib/finance/chart-dtos.ts` — projeção pura + schemas Zod `.strict()` (impede
    over-serialization/PII no RSC Flight payload), sanitização de rótulos e `findSensitiveKeysDeep`.
  - `src/lib/finance/normalize-index.ts` — Base 100 (primeiro valor válido), percentuais/composições,
    tratamento de zero, negativos, `NaN`/`Infinity`/`-0` e preservação de lacunas `null`.
  - `src/lib/finance/scenario-engine.ts` — amortização Price, Avalanche, projeção de parcelas
    (penhascos de alívio), cortes de vazamentos e consistência `Pessoal + Profissional = Total`.
  - `src/lib/finance/export-safe.ts` — sanitização CSV (`CWE-1236`), remoção de `<script>`/
    `<foreignObject>`/atributos `on*`/`javascript:` em SVG, nomes de arquivo e selos/watermark.
  - `src/lib/insights-service.ts` + `src/lib/finance/insights-query.ts` — orquestração server-side
    escopada por `userId` (nunca aceita `userId` na query) e query params estritos.
  - `src/lib/swr-cache.ts` — `clearSwrCache()` (`mutate(() => true, undefined, { revalidate: false })`)
    chamado em logout, logout-all, exclusão de conta e reset financeiro.
  - `src/components/privacy/` — `PrivacyPreferencesProvider` (atalho `Ctrl/Cmd+Shift+H`, auto-blur em
    `visibilitychange`/`blur`/inatividade 3 min, persistência local apenas de booleanos), 
    `PrivacyShieldBar`, `PrivacyAutoBlurPreference`, `PrivateMoney`/`PrivacyTemplate`/`PrivacyDeltaText`.
  - `src/components/charts/studio/` — `ChartCard` (tabela acessível + exportações CSV/SVG/PNG/Print),
    `ChartPrivacyBadge` (Raio-X LGPD), `useStudioFormat`, `export-utils` e as 10 visualizações.
  - `src/app/(app)/laboratorio/` — rota `/laboratorio` com os 10 componentes em `dynamic(..., { ssr: false })`
    e skeletons `aria-busy`; `GET /api/insights/charts` e `POST /api/insights/export-audit`.
- **PWA instalável (Android + iOS, zero cache financeiro):**
  - `src/app/manifest.ts` — `MetadataRoute.Manifest` nativo (`/manifest.webmanifest`): `name`
    "Consultor Financeiro", `short_name` "Finanças", `start_url: "/dashboard"`, `scope: "/"`,
    `display: "standalone"`, `orientation: "portrait-primary"`, `background_color: "#f8fafc"`
    (`--background` claro), `theme_color: "#0b836b"` (`--primary` claro) e 4 ícones com `purpose`
    separado (`any` 192/512 e `maskable` 192/512).
  - `scripts/generate-pwa-icons.mjs` (`npm run pwa:icons`) — gera localmente PNGs opacos RGB
    quadrados (`public/icons/icon-192.png`, `icon-512.png`, `icon-192-maskable.png`,
    `icon-512-maskable.png` e `src/app/apple-icon.png` 180×180); nas variantes maskable o símbolo
    fica centralizado dentro da zona segura circular de 80% de diâmetro (40% de raio).
  - `src/app/layout.tsx` — `viewport` com `themeColor` claro/escuro via `media` e
    `viewportFit: "cover"`, safe areas CSS `env(safe-area-inset-top/bottom)` em `.app-header`,
    `.app-sidebar` e `.app-main`; `metadata.appleWebApp` (`capable`, `title: "Finanças"`,
    `statusBarStyle: "default"`), `formatDetection: { telephone: false }`, `icons.apple` e
    `<PwaRegister />`.
  - `src/components/pwa/install-app-card.tsx` — `<InstallAppCard />` em `/configuracoes`, sem popups
    intrusivos: status instalado (`display-mode: standalone`/`navigator.standalone`), botão
    **Instalar app** via `beforeinstallprompt` (Android/Chrome/Edge) e passo a passo visual no iOS
    Safari (**Compartilhar → Adicionar à Tela de Início → Adicionar**).
  - `src/app/offline/page.tsx` (`force-static`, sem banco/dados financeiros) e `offline-content.tsx`
    — mensagem localizada pelo cookie `cf_locale` (fallback `pt-BR`), botão **Tentar novamente**
    (`window.location.reload()`), selo de privacidade LGPD.
  - `src/lib/pwa-cache.ts` — `clearPwaCaches()` envia `{ type: "CLEAR_ALL_CACHES" }` ao Service Worker
    ativo e limpa o `CacheStorage` em logout, logout-all e exclusão de conta.

### Estrutura de diretórios

```text
src/
  app/
    (auth)/            login, cadastro, recuperação, renovação
    (app)/             dashboard, transações, importar, parecer, reembolsos,
                       câmbio, investimentos, simulador, configurações, manual,
                       laboratorio (Laboratório Visual)
    api/               route handlers (inclui import/preview-diff, insights/charts, insights/export-audit,
                       bi/workspaces e bi/bookmarks)
    manifest.ts        Web App Manifest nativo (/manifest.webmanifest)
    apple-icon.png     ícone iOS 180×180 (convenção App Router)
    offline/           página pública offline estática
  components/
    ui/                primitivos shadcn-style
    charts/            gráficos Recharts + charts/studio/ (10 visualizações e ChartCard)
    bi/                Estúdio BI: provider de filtros, canvas (grid dinâmico), slicers, widget frame,
                       primitivas, exportações e visuals/ (KPIs, Waterfall, Matriz, Decomposição,
                       Small Multiples, What-If, Q&A) + three/ (cenas WebGL + wrapper com fallback 2D)
    privacy/           PrivacyPreferencesProvider, PrivacyShieldBar e textos mascarados
    pwa/               PwaRegister e InstallAppCard
  lib/
    auth/              cookies, sessão, senha, TOTP, rate limit, login-lock, rate-limit-keys, Turnstile, e-mail (legado)
    security/          auditoria com throttle e eventos públicos de segurança
    retry-after.ts     Retry-After em segundos, durações dinâmicas (s/min/h) e relógio regressivo
    finance/           motor financeiro, classificador de dívidas, chart-dtos,
                       normalize-index, scenario-engine, export-safe, insights-query
    import/            parsers client-side, OCR self-hosted, extratos multi-banco em 4 camadas
                       (bank-profiles, statement-engine, caixa/itau/generic-bank-statement),
                       reconciliação, content-hash (SHA-256 local), diff.ts (motor puro server-side
                       de correlação/diff) e diff-resolution.ts (helpers client-safe)
    insights-service.ts orquestração server-side do Laboratório Visual
    bi/                filter-schema (Zod strict + URL + layouts), layout-validation
                       (validateLayoutInput), dataset (DTO estrito + normalização Base-100),
                       engine (agregações BigInt, Pivot, decomposição, What-If), qa-parser
                       (Q&A local determinístico), persistence (BiWorkspace/BiBookmark), service
    swr-cache.ts       limpeza de cache SWR + estado local BI em logout/reset/troca de conta
    pwa-cache.ts       limpeza do CacheStorage + CLEAR_ALL_CACHES no logout
    markdown.ts        sanitização de URLs para o manual
    repository.ts      camada de dados (Prisma + demo)
prisma/
  schema.prisma
  seed.ts
  migrations/          migrações idempotentes (inclui 20261222000000_login_failure_lock,
                       20261224000000_import_diff_detection,
                       20261224010000_transaction_manual_type_override,
                       20261227000000_transaction_manual_amount_override e
                       20261228000000_bi_workspaces_bookmarks)
public/
  sw.js                Service Worker mínimo (zero cache de dados financeiros)
  icons/               icon-192/512.png (any) + icon-192/512-maskable.png
  ocr/                 worker WASM + modelos treinados self-hosted (manifest.json com SHA-256)
.github/
  workflows/ci.yml     typecheck, lint, unit-tests, build, security-audit, e2e
  workflows/codeql.yml análise estática JavaScript/TypeScript
  dependabot.yml       atualizações semanais (npm + github-actions)
docs/
  ci/                  cópias de referência dos workflows/Dependabot
scripts/
  vendor-ocr.mjs       vendoriza/verifica assets OCR (SHA-256)
  unlock-login.ts      CLI administrativo de status/limpeza de bloqueio de login (Postgres + Upstash)
  generate-pwa-icons.mjs gera ícones PWA locais (Playwright/SVG)
  generate-docs.ts     Apêndice A / REFERENCE.md
  generate-pdf.mjs     PDFs oficiais (Playwright)
```

## 4. Modelo de dados

### Entidades

- **User** — credenciais, 2FA, versão de sessão. O campo `emailVerified` é mantido por
  compatibilidade, mas não bloqueia o acesso.
- **LoginFailureLock** — lockout por par `(email normalizado, ipHash)` com `failedAttempts`,
  `lockedUntil` e `lastFailedAt` (`@@unique([email, ipHash])`, índice `(email, lastFailedAt)`).
  A janela de contagem (`LOGIN_WINDOW_MS = 15 min`) e o bloqueio (`LOGIN_LOCK_MS = 15 min`) expiram
  por UTC epoch; bloqueio/janela vencidos são zerados atomicamente antes de nova falha, bloqueios
  ativos não são estendidos e `lockedUntil` acima do hard cap (`LOGIN_HARD_CAP_MS`) é corrigido e
  logado. O IP bruto nunca é persistido — apenas o hash SHA-256 com sal. Migração idempotente
  `20261222000000_login_failure_lock`.
- **EmailToken** — **DEPRECIADO/INATIVO**: token + OTP legado, mantido apenas por compatibilidade de
  migrations. Nenhuma rota pública de recuperação ou reset de senha depende dele (o fluxo usa
  `RecoveryCode` + TOTP).
- **RecoveryCode** — 10 códigos de uso único gerados no cadastro. Apenas o hash SHA-256 com escopo
  do usuário é persistido; `usedAt` marca o consumo atômico.
- **PasswordHistory** — hashes das últimas senhas.
- **Category** — categorias por usuário (13 padrão, incluindo **Outras Receitas** `slug: "outras-receitas"`,
  `kind: "INCOME"`, cor `#10b981`, e **Outros** `slug: "outros"`, `kind: "EXPENSE"`, cor `#94a3b8`, +
  customizadas). O campo `keywords String[] @default([])` armazena palavras-chave personalizadas
  (normalizadas, únicas, até 20 termos de 2–40 caracteres) usadas na classificação automática das
  importações. Categorias padrão não podem ser excluídas; categorias customizadas excluídas transferem
  transações e regras para **Outras Receitas** (quando `INCOME`) ou **Outros** (quando `EXPENSE`).
- **Transaction** — lançamentos com dedupe por fingerprint (`cleanFingerprint`: SHA-256 canônico de
  `data + valor + descrição limpa`, exposto no DTO) e `updatedAt` usado como token de versão do
  optimistic locking no diff de importação, e tipo `INCOME | EXPENSE | REFUND | TRANSFER`.
  O campo `manualTypeOverride Boolean @default(false)` (migração idempotente
  `20261224010000_transaction_manual_type_override`) registra que o usuário alterou o tipo
  manualmente; reconciliações automáticas e a substituição assistida do diff não revertem o tipo
  enquanto o override estiver ativo. O campo `manualAmountOverride Boolean @default(false)` (migração
  idempotente `20261227000000_transaction_manual_amount_override`) registra que o valor de um
  lançamento importado foi corrigido manualmente e não corresponde ao valor originalmente importado do
  documento; lançamentos de origem `MANUAL` nunca recebem o indicador.
  `paymentMethod` é o enum `PIX | CREDIT_CARD | DEBIT_CARD | AUTO_DEBIT | BOLETO | TED_DOC | PAYROLL | CASH | OTHER`;
  `statementId` e `city` vinculam compras de cartão ao ciclo da fatura; `payslipId` vincula rubricas
  de holerite. O escopo explícito é `scope TransactionScope @default(PERSONAL)` (`PERSONAL | PROFESSIONAL`,
  índice `@@index([userId, scope])`; migração idempotente `20261221000000_transaction_scope` com backfill
  `isReimbursable = true` ou categoria `reembolsos` → `PROFESSIONAL`, exceto `TRANSFER` → `PERSONAL`).
  `isReimbursable` é preservado por compatibilidade e sincronizado com `scope`:
  `EXPENSE` `PERSONAL` → `isReimbursable=false`/`NONE`; `EXPENSE` `PROFESSIONAL` → `isReimbursable=true`/
  `PENDING` (preservando `RECEIVED`/`REJECTED`); `INCOME` e `REFUND` → `isReimbursable=false`/`NONE`
  (receita profissional nunca é despesa pendente; estorno herda o escopo); `TRANSFER` é neutro/N/A
  (`scope=PERSONAL`, `isReimbursable=false`, `NONE`). A fonte única no código é `src/lib/finance/scope.ts`
  (`effectiveTransactionScope`, `resolveScopeFields`, `predictScopeUpdate`, `needsPocketReversal`).
  `accountId` (FK opcional para `Account`, `onDelete: SetNull`) vincula a transação à conta anonimizada;
  `transferGroupId` agrupa as duas pontas de uma transferência entre contas próprias (índices
  `([userId, accountId, occurredAt])` e `([userId, transferGroupId])`).
- **Payslip** — holerite por `(userId, referenceMonth, kind)` (`MONTHLY | VACATION`), com
  `referenceLabel`, `isProvisional`, `payDate` (data de caixa), totais de vencimentos/descontos/líquido,
  FGTS do mês e 13º, bases INSS/IR/FGTS e totais de INSS/IRRF/consignado. Um definitivo substitui o
  provisório da mesma competência/tipo sem duplicar lançamentos; um provisório nunca sobrescreve o
  definitivo.
- **PayslipItem** — rubricas (`EARNING | DEDUCTION | TRANSFER | INFO`) com código, descrição, valor,
  quantidade e ordem. Bases e FGTS do bloco `BASE / OUTROS` não entram como desconto.
- **PayslipLoan** — linhas da tabela de consignados: banco, `contractRef` (hash estável de 64 bits do
  contrato, nunca o número completo), valor integral, valor descontado e `outstandingReported`
  (o “Valor devedor” do rodapé, que não zera o saldo de quitação em `Debt`).
- **Account** — **múltiplas contas bancárias anonimizadas por usuário** (1:N). Campos: `name`/`kind`/
  `monthlyRate` legados, `displayAlias` (rótulo neutro gerado sequencialmente no servidor: `Conta 01`,
  `Conta 02`, `Conta 03`...; editável pelo usuário com bloqueio de nomes de bancos, CPF/CNPJ e
  sequências longas de dígitos), `sortOrder`, `isActive` (arquivamento sem apagar histórico),
  `balance`, `overdraftLimit`, `openingBalance`, `lastStatementDate`, `lastBalanceVerified`,
  `accountFingerprintHash` e `fingerprintKeyVersion` (`@@unique([userId, accountFingerprintHash])`).
  Nenhum nome/COMPE/ISPB/logotipo/cor de instituição é persistido. A conta única legada de cada usuário
  vira automaticamente `Conta 01` (`sortOrder: 1`, `isActive: true`) na migração idempotente
  `20261223000000_multi_account_anonymous`.
- **Debt** — dívidas com taxa, parcelas e saldos de quitação. `DebtKind` inclui `REAL_ESTATE`.
  Campos `amortizationSystem` (`PRICE | SAC`), `cetMonthly`, `cetAnnual` e `externalRef` (hash opaco
  do contrato — consignado ou financiamento, formato `^c[0-9a-f]{16}$`, nunca o número completo)
  alimentam o classificador N1–N4, a transição de contratos antigos (encerrados/refinanciados) para o
  contrato ativo e a correlação de reimportações de financiamento (`@@index([userId, externalRef])`;
  `updatedAt` atua como token de versão do contrato no diff).
- **RecurringExpense** — despesas recorrentes com nível de alerta.
- **RefundPocket** — cofre blindado de reembolsos. Todas as mutações são atômicas em
  `prisma.$transaction` com lock de linha (`SELECT ... FOR UPDATE`) e `updateMany` condicional:
  crédito apenas em `PENDING → RECEIVED` (`count === 1`), estorno apenas em `RECEIVED → PERSONAL`/status
  não recebido (`count === 1`) e em `DELETE` de despesa `PROFESSIONAL RECEIVED` com
  `confirmReversePocket: true`. O saldo é atualizado por SQL atômico
  (`balance = balance + delta` / `GREATEST(0, balance - delta)`), nunca por leitura-e-escrita no cliente.
- **MerchantRule** — aprendizado de categoria e escopo por comerciante (`reimbursable: true` para
  `PROFESSIONAL` e override explícito `reimbursable: false` para `PERSONAL`, impedindo que a heurística
  volte a marcar como profissional um estabelecimento definido como pessoal). A regra é isolada por
  tipo: regra de categoria `INCOME` só se aplica a `INCOME`; regra de saída (`EXPENSE`/`REFUND`) só se
  aplica a saídas. O autoaprendizado de importação grava regras apenas para `EXPENSE`; a memorização
  explícita do usuário pode criar regra `INCOME`.
- **ImportBatch** — auditoria de importações com `documentType`, `accountId` (FK opcional para a conta
  alvo; `null` em cartão/holerite) e `metadata` (JSONB agregado, incluindo `scopeSummary` estrito com
  apenas contadores/valores numéricos: `personalCount`, `professionalCount`, `personalExpenseTotal`,
  `professionalExpenseTotal`, `professionalIncomeTotal`). Em extratos, `metadata.bank` é fechado por
  Zod `.strict()`: agregados numéricos + `accountId`, `balanceVerified`, `openingBalance` e
  `parserLayer` (`DEDICATED | PROFILE | GENERIC | SMART_PARSE | MANUAL`); **nunca** persiste
  `adapterId`, `profileId`, `bankCode`, nome de banco ou texto livre. A identidade do documento é
  registrada em `contentHash` (SHA-256 hex opcional de 64 caracteres, calculado no navegador sobre os
  bytes locais — nunca o arquivo ou o nome) com índice `@@index([userId, documentType, contentHash])`;
  o lookup de reimportação é feito por `(userId, documentType, contentHash)` e, em `BANK_STATEMENT`,
  também por `accountId` (a mesma conta anonimizada).
- **CreditCardStatement** - ciclo de fatura por `userId`/`referenceMonth`: abertura, fechamento,
  próximo fechamento, vencimento, total da fatura, compras, encargos, limites e parcelas futuras,
  além do resumo informativo opcional (`declaredPurchasesTotal`, `nextInvoiceAmount`,
  `otherInvoicesAmount`, `previousInvoiceTotal`, `lastPaymentAmount`, `lastPaymentDate`,
  `financedBalance`) que nunca entra nas despesas do mês. As compras são vinculadas por
  `Transaction.statementId`.
- **Investment** — posições da carteira (`CDB`, `TESOURO`, `FUNDO`, `ACOES`, `FII`, `POUPANCA`,
  `CRIPTO`, `OUTRO`) com valor aportado, valor atual e aporte mensal.
- **MonthlySnapshot** — consolidado mensal (`YYYY-MM`) com receitas, despesas, fluxo, poupança,
  dívida, investimentos, patrimônio e meses de reserva; saldos históricos são `null` quando não há
  snapshot, nunca inventados.
- **AuditLog** — eventos sensíveis com IP em hash e metadados não sensíveis (nunca descrição,
  estabelecimento, corpo de requisição ou PII). Alimenta `GET /api/account/security-events` e o cartão
  **Atividade recente de segurança**. Eventos de duplicidade: `transaction.duplicate_detected`,
  `transaction.duplicate_override`, `transaction.duplicate_scan`, `transaction.duplicate_resolved`,
  `transaction.duplicate_dismissed` — sempre apenas códigos e contadores agregados
  (`groupsFound`, `deletedCount`, `dismissedCount`, `duplicateOverride` etc.).
- **DuplicateDismissal** — par de lançamentos marcado pelo usuário como **“Manter ambas (não é
  duplicidade)”** ou confirmado como duplicidade intencional. Campos: `id`, `userId`, `txIdA`,
  `txIdB` (ordenados alfabeticamente, `txIdA < txIdB`), `reason` curto opcional
  (`NOT_DUPLICATE`/`USER_CONFIRMED`) e `createdAt`; `@@unique([userId, txIdA, txIdB])`, índices por
  `(userId, txIdA)` e `(userId, txIdB)` e FKs com `onDelete: Cascade` para `User` e para ambas as
  pontas em `Transaction` (excluir uma transação, resetar os dados ou excluir a conta limpa os pares
  automaticamente). Migração idempotente `20261225000000_duplicate_dismissal`; nenhuma descrição,
  valor ou PII é armazenada. Leituras (varredura/dry-run) usam `to_regclass` como fail-safe caso a
  migração ainda não tenha sido aplicada em produção, sem erro ruidoso nem indisponibilidade.
- **BiWorkspace** — workspace do Estúdio BI (`id`, `userId`, `name` ≤ 40, `isDefault`, `layoutJson`
  validado por Zod `.strict()` + `validateLayoutInput` do `react-grid-layout/core` em cada breakpoint
  `lg`/`md`/`sm`/`xs`, `visibleWidgets String[]`, `createdAt`, `updatedAt`; `@@index([userId])` e
  `@@index([userId, isDefault])`). Persiste somente `i/x/y/w/h` (widgets), nome curto e flag de padrão —
  nunca valores monetários, filtros ou PII.
- **BiBookmark** — bookmark de filtros (`id`, `userId`, `workspaceId?` com `onDelete: SetNull`, `name`
  ≤ 40, `filtersJson` validado por `biPersistedFiltersSchema` estrito, `cameraPreset` em
  `isometric|top|front|reset`, `createdAt`, `updatedAt`; `@@index([userId])` e
  `@@index([userId, workspaceId])`). O JSON persistido contém apenas `accounts[]`, `categories[]`,
  `scopes[]`, `types[]`, `months[]` e `manualOnly` — nunca busca livre, faixa monetária, What-If, nomes
  de bancos ou PII. Migração idempotente `20261228000000_bi_workspaces_bookmarks`; o reset financeiro
  limpa workspaces/bookmarks em paridade demo/Prisma e o logout limpa o cache SWR + estado local do BI.

### Importação multi-documentos

- `ImportSource` aceita `MANUAL | CSV | OFX | PDF | IMAGE`.
- `ImportDocumentType` classifica o lote: `BANK_STATEMENT`, `PAYSLIP`, `CREDIT_CARD`,
  `FINANCING_VEHICLE`, `FINANCING_REAL_ESTATE`, `OTHER_EXPENSE`.
- `ImportBatch.metadata` guarda somente números, enums, slugs fechados e booleanos, validados por
  `importMetadataSchema` (Zod `.strict()`, incluindo o bloco estrito `scopeSummary` apenas numérico,
  recalculado no servidor). No extrato bancário (`metadata.bank`), além dos agregados numéricos,
  aceita apenas os campos fechados opcionais `accountId` (id opaco `^[A-Za-z0-9_-]{1,64}$` ou `null`),
  `balanceVerified` (booleano ou `null`), `openingBalance` (número ou `null`) e `parserLayer`
  (`DEDICATED | PROFILE | GENERIC | SMART_PARSE | MANUAL`). Campos legados `adapterId`, `profileId` e
  `bankCode` são rejeitados pelo `.strict()`, removidos em leitura/exportação e saneados pela rotina
  idempotente `npm run import:clean-metadata`. Nunca armazena texto livre, descrição, estabelecimento,
  nome de arquivo, PII ou identidade de instituição.
- **Multi-conta e retrocompatibilidade:** `Account` é 1:N por usuário (`Conta 01`, `Conta 02`...),
  com `Transaction.accountId`/`transferGroupId` e `ImportBatch.accountId`. A migração
  `20261223000000_multi_account_anonymous` cria `Conta 01` para usuários sem conta, numera as contas
  existentes por usuário (`displayAlias`/`sortOrder`), faz backfill de `Transaction.accountId` apenas
  nas transações de extrato legadas (não-cartão, não-holerite, não-`MANUAL`) e de
  `ImportBatch.accountId` nos lotes `BANK_STATEMENT`, mantendo cartão e holerite isolados. A conta
  única existente vira `Conta 01` sem perda de dados.

### Regras

- `Transaction.cleanFingerprint` é único por usuário na prática (índice composto).
- `Category.slug` é único por usuário.
- `RefundPocket.userId` é único.
- Exclusões em cascata a partir de `User`.

### Row Level Security (opcional, recomendado em Supabase)

Caso use Supabase com acesso direto pelo cliente, aplique RLS:

```sql
alter table "Transaction" enable row level security;
create policy "own transactions" on "Transaction"
  using (auth.uid()::text = "userId")
  with check (auth.uid()::text = "userId");

alter table "Category" enable row level security;
create policy "own categories" on "Category"
  using (auth.uid()::text = "userId")
  with check (auth.uid()::text = "userId");

alter table "Debt" enable row level security;
create policy "own debts" on "Debt"
  using (auth.uid()::text = "userId")
  with check (auth.uid()::text = "userId");
```

> A aplicação acessa o banco apenas pelo servidor. A RLS é uma camada adicional, não substituta do
> escopo por `userId` no repositório.

## 5. Autenticação e sessão

### Cadastro

1. `guardRequest` (CSRF) + rate limit por IP (**5 tentativas / 60 min**; excedente → `429 RATE_LIMITED`
   com `Retry-After`).
2. Validação Zod `.strict()` (nome, e-mail, senha forte, aceite dos termos, `turnstileToken` opcional).
3. Se Turnstile estiver configurado (`NEXT_PUBLIC_TURNSTILE_SITE_KEY` + `TURNSTILE_SECRET_KEY`),
   verifica o token server-side; ausente/inválido → `403 CAPTCHA_FAILED`.
4. Hash bcrypt custo 12.
5. Criação do usuário já verificada (a verificação por e-mail foi removida para eliminar custos).
6. Provisionamento das categorias, conta e dívida iniciais.
7. Geração de **10 códigos de recuperação** de uso único (`XXXXX-XXXXX`); somente os hashes SHA-256
   são gravados em `RecoveryCode`.
8. Sessão criada na hora com o cookie do ambiente (`__Host-cf_session` em produção HTTPS). Antes de
   liberar o dashboard, a UI exibe um modal obrigatório com os 10 códigos, botões **Copiar todos** /
   **Baixar .txt** e o checkbox de confirmação.

### Verificação de e-mail

- Não há bloqueio por e-mail não confirmado.
- O e-mail é usado apenas como identificador de login.
- A proteção compensatória recomendada é senha forte + 2FA TOTP + códigos de recuperação.

### Login

1. Rate limits por IP (**20 / 15 min**, chave com hash HMAC do IP) e por e-mail (**10 / 15 min**,
   SHA-256 do e-mail normalizado) via Upstash Redis, com `429 RATE_LIMITED` + `Retry-After` em
   segundos inteiros e `retryAfterSeconds` no JSON.
2. **Lockout escopado a `(emailNormalizado, ipHash)`** persistido em `LoginFailureLock` (paridade no
   `demo-store`), com constantes canônicas em `src/lib/auth/login-lock.ts` (`LOGIN_WINDOW_MS = 15 min`,
   `LOGIN_LOCK_MS = 15 min`, `MAX_LOGIN_ATTEMPTS = 5`, `LOGIN_HARD_CAP_MS = LOGIN_LOCK_MS`,
   `GLOBAL_LOCK_MS = 5 min`). Toda comparação usa UTC epoch (`Date.now()`), sem dependência de fuso.
   - Antes de validar a senha, `resolveLoginPairFailure` resolve o estado atomicamente: bloqueio
     vencido (`lockedUntil <= now`) zera `failedAttempts = 0`, limpa `lockedUntil = null` e reinicia a
     janela; janela vencida sem bloqueio ativo também zera o contador; bloqueio ativo retorna
     `429 ACCOUNT_LOCKED` **sem** validar bcrypt, **sem** incrementar e **sem** estender `lockedUntil`.
   - **Hard cap:** se `lockedUntil` estiver no futuro além de `LOGIN_HARD_CAP_MS` (registro
     corrompido, ex.: ano 2099), o prazo efetivo é limitado a `now + LOGIN_HARD_CAP_MS`, corrigido no
     banco e registrado em log (`auth.lockout_hard_cap`), nunca travando indefinidamente nem exibindo
     "1 minuto".
   - A 5ª falha do par cria `lockedUntil = now + 15 min` e responde `429 ACCOUNT_LOCKED` com
     `Retry-After` (segundos inteiros), `retryAfterSeconds`, `lockedUntil` e mensagem dinâmica
     coerente: `< 60 s` → segundos; `>= 60 s` → minutos; `>= 3600 s` → horas e minutos
     (`src/lib/retry-after.ts`). Uma falha isolada nunca se soma a outra após a janela expirar.
   - Falhas de outro IP não bloqueiam o dono legítimo (mitiga account lockout DoS).
3. **Freio secundário distribuído por conta:** após **15 falhas globais em 60 min** (somando pares de
   IPs distintos), se Turnstile estiver configurado o login passa a exigi-lo; caso contrário aplica
   backoff curto de **5 min** (`GLOBAL_LOCK_MS`, `429 ACCOUNT_LOCKED` com `retryAfterSeconds` real) e
   audita `security.login_global_throttle`. A janela expira sozinha e nunca é estendida por novas
   tentativas durante o bloqueio.
4. **Turnstile opcional:** exigido em `register` e `reset-password` quando configurado, e em `login`
   após 2 falhas do par `(email, ipHash)` ou 15 falhas globais. Ausente/inválido → `403 CAPTCHA_FAILED`.
   Sem as chaves (dev local / E2E) o controle degrada graciosamente sem bloquear.
5. Verificação bcrypt (com hash dummy para equalização de tempo quando o e-mail não existe).
6. Se 2FA ativo, exige TOTP válido (contador de 30s consumido atomicamente via `consumeTotpCounter` para impedir replay) **ou** um código de recuperação não utilizado.
7. Emite JWT HS256 com `sub`, `sv` (sessionVersion), `jti` e expiração padrão de 24h (`SESSION_MAX_AGE_HOURS`); `verifySession` consulta revogação de `jti` no Upstash Redis (fail-closed em produção) e o logout individual revoga o token até seu `exp`.
8. Cookie de sessão: em produção HTTPS `__Host-cf_session` (`HttpOnly`, `Secure`, `SameSite=Strict`,
   `Path=/`, **sem `Domain`**, `maxAge` padrão de 24h configurável por `SESSION_MAX_AGE_HOURS`); em dev/E2E local HTTP mantém `cf_session` sem
   `Secure`. O cookie legado `cf_session` é ignorado como credencial em produção e limpo no login.
9. Sucesso limpa imediatamente todos os pares do e-mail (`LoginFailureLock`, indexado por `emailHash` SHA-256 determinístico) e o freio global; a resposta inclui `attemptsRemaining` nas falhas (4, 3, 2, 1) e
   `minutesRemaining`/`retryAfterSeconds` no bloqueio.
10. **Tela `/login`:** limpa alertas antigos ao reenviar; em `429` exibe a mensagem real da API
    (pt-BR) ou a mensagem localizada equivalente (en-US, mesmas chaves de duração) e um contador
    regressivo `MM:SS`/`HH:MM:SS` derivado de `retryAfterSeconds`, mantido apenas em memória (nunca em
    `localStorage`/`sessionStorage`), liberando o botão ao zerar; em `503 SERVICE_UNAVAILABLE` exibe
    aviso distinto de indisponibilidade temporária (`login-service-unavailable`) sem contador nem
    bloqueio.

O endpoint de login aceita `totp` (6 dígitos), `recoveryCode`, `turnstileToken` (ou alias
`captchaToken`). Códigos de recuperação são normalizados, comparados por SHA-256 com escopo do usuário
e consumidos de forma atômica (`usedAt`), impedindo reutilização. A UI de `/login` exibe a mensagem
dinâmica localizada (`auth.loginLockedDuration`, `auth.loginRateLimitedDuration`, `auth.loginCountdown`,
`auth.serviceUnavailableTitle`/`auth.serviceUnavailable`, chaves de duração `duration.*`) e limpa
alertas antigos ao reenviar o formulário.

### Recuperação de senha sem e-mail

O fluxo é 100% gratuito e não depende de `RESEND_API_KEY`. A tela `/recuperar-senha` oferece duas
abas:

1. **Código de recuperação** — e-mail + um dos 10 códigos gerados no cadastro + nova senha.
2. **App autenticador (2FA)** — e-mail + código TOTP de 6 dígitos + nova senha. Disponível apenas
   quando `twoFactorEnabled === true`.

O endpoint `POST /api/auth/reset-password` aplica `guardRequest` (CSRF), `Zod.strict()`, Turnstile
quando configurado e **rate limit duplo**:
- **por IP:** 5 tentativas / 15 min;
- **por e-mail normalizado:** 5 falhas / 60 min (bloqueia força bruta distribuída de TOTP/códigos com
  IPs rotativos).

Excedente → `429 RATE_LIMITED` com `Retry-After`. Após redefinição bem-sucedida o contador por e-mail é
zerado via `resetRateLimit` (`DEL` no Redis / remoção do bucket em memória). Regras:

- `recovery_code`: localiza `usedAt: null` pelo hash SHA-256, valida a prova e marca `usedAt`
  atomicamente (`updateMany` com `usedAt: null`), garantindo uso único mesmo em requisições
  concorrentes.
- `totp`: decifra `twoFactorSecret` com AES-256-GCM, valida a janela de 30s e grava
  `totpLastUsedCounter` para impedir replay do mesmo código (anti-replay).
- A prova é validada **antes** da consulta ao histórico de senhas, evitando que um código inválido
  funcione como oráculo para descobrir senhas antigas.
- A nova senha precisa ter 10+ caracteres, maiúscula, minúscula, número e símbolo.
- As **3 últimas senhas** são bloqueadas via `PasswordHistory`.
- O hash é gerado com bcrypt custo 12; `passwordUpdatedAt` é atualizado, `sessionVersion` é
  incrementado (invalida JWTs antigos) e o bloqueio de login é zerado.
- Eventos auditados: `auth.password_reset` e `auth.password_reset_failed`.

### Expiração de senha

- `passwordUpdatedAt` é comparado com a data atual.
- Ao atingir 15 dias, `getAuthStatus` retorna `password_expired`.
- Páginas redirecionam para `/renovar-senha`; APIs retornam `403 PASSWORD_EXPIRED`.
- A troca incrementa `sessionVersion`, invalidando JWTs antigos.

### 2FA TOTP

- Segredo de 20 bytes em base32.
- URI `otpauth://totp/...` compatível com aplicativos padrão.
- Segredo armazenado cifrado com AES-256-GCM.
- Ativação exige código válido; desativação exige senha. `POST /api/auth/2fa` usa `Zod.strict()`,
  `readJsonLimited` e rate limit 10/15 min por usuário; `action: "start"` é recusado com
  `409 TWO_FACTOR_ALREADY_ENABLED` quando o 2FA já está ativo, sem alterar segredo/estado.
- Reautenticações por senha têm rate limit fail-closed por usuário: `POST /api/auth/change-password`
  (5/15 min), `DELETE /api/account` (5/15 min) e `PATCH /api/refunds` (60/5 min), além de
  `PATCH /api/transactions/bulk-scope|bulk-category` (60/5 min) e `DELETE /api/transactions/[id]`
  (240/5 min, payload de corpo limitado a 16 KB).
- O código TOTP também pode redefinir a senha em `/recuperar-senha`, com anti-replay por
  `totpLastUsedCounter`.
- Os **10 códigos de recuperação** são gerados no cadastro e são independentes do 2FA: ativar ou
  desativar o 2FA **não** os apaga.
- O painel `/configuracoes` exibe a quantidade restante e permite **Gerar novos códigos**, exigindo
  a senha atual. A regeneração invalida todos os códigos não utilizados e exibe os 10 novos uma
  única vez.

### Sessões e privacidade (LGPD)

- `POST /api/auth/logout`, `POST /api/auth/logout-all` e `DELETE /api/account` usam
  `clearSessionCookie()`, que em produção limpa **`__Host-cf_session` e o legado `cf_session`**
  (`Max-Age=0`, mesmos atributos `HttpOnly`/`Secure`/`SameSite=Strict`/`Path=/`).
- `POST /api/auth/logout-all` incrementa `sessionVersion`, invalidando todos os JWTs emitidos.
- `GET /api/account` exporta todos os dados do usuário em JSON (`Content-Disposition: attachment`) e
  audita `privacy.account_exported` com IP em hash.
- `DELETE /api/account` exige senha + confirmação literal `EXCLUIR`/`DELETE` e remove a conta em
  cascata; o evento `privacy.account_deleted` é auditado antes da exclusão.
- `GET /api/account/security-events` (`requireApiUser`) retorna os últimos 30 eventos de segurança do
  próprio usuário (`action`, `createdAt`, `success`, `status`, `fromDifferentIp` booleano) — nunca IP
  bruto, hash, metadata ou PII. Alimenta o cartão **Atividade recente de segurança** em
  `/configuracoes`; o Dashboard exibe banner dispensável quando há `auth.login_failed` entre o login
  anterior e o atual (`hasRecentLoginFailuresBeforeCurrent`).

## 6. Segurança

### Cabeçalhos e CSP

Configurados em `next.config.mjs` e `src/middleware.ts` (`buildCsp`, exportado e testável):

- `Content-Security-Policy` gerada por requisição com `nonce`, `strict-dynamic` e
  `'wasm-unsafe-eval'` (exigido para compilar o núcleo WASM do OCR self-hosted sem habilitar `eval` de
  JavaScript); o middleware injeta o nonce no header da requisição para o Next propagar aos scripts
  inline.
- **Sem CDNs de OCR/PDF**: `default-src 'self'`, `img-src 'self' data: blob:`,
  `worker-src 'self' blob:`, `script-src` com `'wasm-unsafe-eval'`, `connect-src 'self'` (acrescido apenas de `ws:`/`wss:` em dev e de
  `https://challenges.cloudflare.com` quando Turnstile estiver configurado). `frame-src 'self'`
  recebe a origem do Turnstile somente quando ativo; `script-src` idem.
- `Strict-Transport-Security` com `preload`.
- `X-Frame-Options: DENY`, `X-Content-Type-Options: nosniff`.
- `Referrer-Policy`, `Permissions-Policy`, `Cross-Origin-Opener-Policy`,
  `Cross-Origin-Resource-Policy` e `X-Permitted-Cross-Domain-Policies`.
- `Cache-Control: no-store` em `/api/*` (inclusive `/api/health`).

### CSRF

- `SameSite=Strict` no cookie de sessão (`__Host-cf_session` em produção).
- `guardRequest` (async) valida em todo método mutante:
  - `Origin` obrigatório e normalizado contra `getAllowedOrigins(request)`, que unifica
    `APP_URL`, `NEXT_PUBLIC_APP_URL` e a origem da própria requisição (incluindo
    `x-forwarded-host/proto`); ausente/divergente → `403 CSRF_BLOCKED`;
  - `Sec-Fetch-Site`, quando presente, só aceita `same-origin` ou `none`; `cross-site` e `same-site`
    → `403 CSRF_REJECTED`.
- Bloqueios registram `security.csrf_rejected` no `AuditLog` (`code`, `method`, `path`, IP em hash;
  throttle de 1/min por chave em produção, sempre em `NODE_ENV=test`).
- Erros de CSRF são bilíngues (`errors.CSRF_BLOCKED`, `errors.CSRF_REJECTED`).

### XSS e Markdown

- React escapa conteúdo por padrão.
- `/manual` renderiza `react-markdown` com **`skipHtml`**, sem `rehype-raw` e com `urlTransform`
  restritivo (`safeMarkdownUrl` em `src/lib/markdown.ts`) permitindo apenas `http:`, `https:`,
  `mailto:`, caminhos relativos seguros (`/...`, exceto `//`) e âncoras (`#`); bloqueia
  `javascript:`, `data:`, `vbscript:`, caracteres de controle e URLs protocol-relative.
- Links externos recebem `target="_blank"` + `rel="noopener noreferrer"`.

### IDOR

- `requireApiUser` resolve o usuário a partir da sessão e registra `authz.denied` (throttled).
- Repositório sempre filtra por `userId`.
- Atualizações e exclusões usam `where: { id, userId }`.
- `GET /api/account/security-events` ignora qualquer parâmetro de usuário e retorna somente o
  `userId` da sessão.

### Senhas

- bcrypt custo 12.
- Requisitos: 10+ caracteres, maiúscula, minúscula, número e símbolo.
- Histórico das 3 últimas.
- Rate limits (IP + e-mail), lockout por par `(email, ipHash)`, freio global e Turnstile opcional.

### Criptografia

- AES-256-GCM para segredos TOTP e notas sensíveis.
- Chave em `ENCRYPTION_KEY` (base64 de 32 bytes).
- IV aleatório por operação; tag de autenticação verificada.

### `DEMO_MODE` fail-closed

`assertProductionSecrets(source)` roda no boot (`src/instrumentation.ts`) e é testável por injeção de
ambiente:

- Em `VERCEL_ENV === "production"` lança erro para: `DEMO_MODE=true`,
  `ALLOW_LOCAL_DEMO_MODE=true`, `E2E_DISABLE_RATE_LIMIT=true`, ausência de
  `AUTH_SECRET`/`ENCRYPTION_KEY`/`DATABASE_URL`/`IP_HASH_SALT`/`ACCOUNT_HASH_PEPPER`/
  `UPSTASH_REDIS_REST_URL`/`UPSTASH_REDIS_REST_TOKEN`, URL pública
  (`APP_URL`/`NEXT_PUBLIC_APP_URL`) ausente, inválida ou não-HTTPS.
- `NODE_ENV === "production"` (inclusive deploy próprio sem Vercel) exige `AUTH_SECRET` e
  `IP_HASH_SALT` aleatórios (`>= 32` bytes e diversidade mínima de caracteres), `ENCRYPTION_KEY`
  em base64 de exatamente 32 bytes e rejeita placeholders conhecidos do `.env.example`
  (`troque-por...`, `example`, `placeholder`, `dev-only`, etc.). `hashIp()` também falha fechado
  em produção se `IP_HASH_SALT` estiver ausente; o fallback `dev-ip-salt` só existe em dev/test.
- Em `NODE_ENV === "production"` local (build/E2E na porta 3100) exige
  `ALLOW_LOCAL_DEMO_MODE=true` para `DEMO_MODE=true` — allowlist **nunca** aceita com
  `VERCEL_ENV=production`. O bypass `E2E_DISABLE_RATE_LIMIT=true` só é aceito nesse E2E local
  allowlisted; em produção própria (`NODE_ENV=production` sem allowlist) é rejeitado no boot e
  ignorado pelo rate limiter.
- Em `development`/`test` o modo demo continua permitido.

### Rate limit distribuído e Turnstile

- `src/lib/auth/rate-limit.ts` usa Upstash Redis REST quando `UPSTASH_REDIS_REST_URL`/`TOKEN` estão
  configurados: `POST` no endpoint raiz com o comando atômico `["EVAL", scriptLua, "1", chave, janelaMs]`.
  O script Lua executa `INCR` + `PEXPIRE` + `PTTL` numa única operação e faz **auto-cura** de chave
  sem expiração (`PTTL == -1`): aplica `PEXPIRE` com a janela máxima esperada, retorna o flag
  `healed=1` e registra o log estruturado `rate_limit_ttl_healed` (apenas `keyType`, sem chave/PII).
  > **Incidente v1.3 (corrigido na v1.4):** a v1.3 chamava `POST /eval` com body
  > `[script, 1, chave, janela]`, formato que o Upstash rejeita com
  > `400 ERR wrong number of arguments for 'eval' command`. O `catch` retornava `failClosedResult`
  > (`retryAfterSeconds: 60`) e as rotas convertiam isso em `429 RATE_LIMITED "Aguarde 1 minuto(s)"`
  > repetidamente por horas, mesmo com o Redis saudável (PING 200) e sem criar chaves. A correção usa
  > o comando `EVAL` no endpoint raiz, `Retry-After` real e `503` para falha de backend.
- Chaves lógicas (`src/lib/auth/rate-limit-keys.ts`) usam SHA-256 do e-mail normalizado
  (`login-email:*`, `reset-email:*`) e hash HMAC do IP (`login-ip:*`, `reset:*`, `register:*`) — nunca
  e-mail/IP bruto no Redis. Sem IP confiável (ex.: teste local sem cabeçalhos), o balde por IP usa
  identidade efêmera (`untrusted-<uuid>` por requisição) para não compartilhar um único balde global
  entre contas; o lockout por par continua isolado por `(email, ipHash)`.
- Extração determinística de IP (`src/lib/api.ts`): `x-vercel-forwarded-for` → primeiro IP **válido**
  de `x-forwarded-for` → `x-real-ip` (ignora valores malformados/`unknown`), aceitando IPv4/IPv6 e
  removendo porta/colchetes.
- Em produção (`VERCEL_ENV=production`, ou `NODE_ENV=production` sem bypass local), Redis ausente ou
  falha de rede/HTTP/timeout (1,5 s) é **fail-closed** (`success: false`, backend `"unavailable"`),
  porém a resposta é **HTTP `503 SERVICE_UNAVAILABLE`** com código `SERVICE_UNAVAILABLE`, header
  `Retry-After`, `retryAfterSeconds` e mensagem própria (`"Serviço de autenticação temporariamente
  indisponível. Tente novamente em instantes."` nas rotas de autenticação) — nunca `429`/senha errada.
  Logs JSON estruturados sem PII: `rate_limit_redis_failed`/`rate_limit_unavailable` (backend) e
  `auth.rate_limited`, `auth.lockout_active`, `auth.lockout_hard_cap`, `auth.limiter_backend_error`
  (rota de login). O fallback em memória fica restrito a dev/test/E2E local
  (`E2E_DISABLE_RATE_LIMIT=true` é proibido em produção).
- Cobertura: login (IP/e-mail), register (5/60 min por IP), reset-password (IP 5/15 min + e-mail
  5/60 min), smart-parse (20/15 min por usuário), reconcile (10/15 min por usuário), import
  (10/5 min), reset-financial (5/h), recovery-codes (5/15 min), insights/charts (60/min).
- `resetRateLimit` usa `["DEL", chave]` no endpoint raiz do Upstash (mesma correção de protocolo).
- Turnstile opcional: verificação server-side via `https://challenges.cloudflare.com/turnstile/v0/siteverify`
  (timeout 5 s); sem chaves configuradas degrada graciosamente.

#### Runbook operacional — destravamento de login (sem rota HTTP pública)

Script CLI `scripts/unlock-login.ts` (`npm run auth:unlock -- ...`), para uso administrativo em
incidente real (não expõe rota HTTP):

```bash
# Status: contador/prazo por par (sem IP bruto), lockout legado, freio global e TTL das chaves Redis
npm run auth:unlock -- status --email usuario@exemplo.com
# (opcional) --env-file .env.production.local

# Limpeza: apaga LoginFailureLock do e-mail, zera User.failedLoginAttempts/lockedUntil e
# remove as chaves cf:rl:login-email:* e cf:rl:reset-email:* no Upstash Redis
npm run auth:unlock -- clear --email usuario@exemplo.com
```

Variáveis necessárias: `DATABASE_URL_UNPOOLED` (ou `DATABASE_URL`) e `UPSTASH_REDIS_REST_URL`/
`UPSTASH_REDIS_REST_TOKEN` (fallback `KV_REST_API_URL`/`KV_REST_API_TOKEN`). Em emergência, o
equivalente SQL seguro (idempotente, apenas para o e-mail normalizado) é:

```sql
DELETE FROM "LoginFailureLock" WHERE email = lower(trim('usuario@exemplo.com'));
UPDATE "User" SET "failedLoginAttempts" = 0, "lockedUntil" = NULL WHERE email = lower(trim('usuario@exemplo.com'));
```

e, no Upstash, apagar as chaves de rate limit do e-mail (o `clear` faz isso via `DEL`, sem imprimir
tokens). Antes de limpar, confirme em `status` que se trata de bloqueio real; o script nunca exibe
senha, token ou IP bruto.

### Limites de payload e anti-ReDoS

- `readJsonLimited(request, maxBytes)` verifica `Content-Length` e o tamanho real em bytes do corpo,
  retornando `413 PAYLOAD_TOO_LARGE`.
- `POST /api/import`: `MAX_IMPORT_BYTES = 2 * 1024 * 1024` (2 MB) e `MAX_IMPORT_ROWS = 5000`;
  acima de 5000 linhas → `400 PAYLOAD_TOO_LARGE`.
  `SMART_PARSE_MAX_ROWS = 500`; a IA externa é opt-in (`SMART_PARSE_AI_ENABLED=true` + `GEMINI_API_KEY`) e recebe no máximo 14.000 caracteres e 200 linhas estruturadas.
  `SMART_PARSE_MAX_ROWS = 500`; excedente → `413 PAYLOAD_TOO_LARGE`.
- `PATCH /api/transactions/bulk-category` e `bulk-scope`: `transactionIds` com `.min(1).max(500)` em
  Zod `.strict()`.
- `src/lib/sanitizer.ts`: teto `MAX_SANITIZE_INPUT_LENGTH = 500_000` antes de qualquer regex; regra de
  telefone com `(?<!\d)` e substituição em passada única; padrões de CPF/CNPJ parcialmente mascarados
  usam `lookbehind`/`lookahead` limitados (`{0,20}`) sem quantificadores aninhados; a regra de
  agência/conta CAIXA/multibanco roda antes das regras genéricas de cartão/conta; a redação dinâmica
  do titular é linear por tokens (sem regex de backtracking). Testes cobrem strings adversariais de
  50 KB em < 200 ms, incluindo os novos padrões mascarados.

### `RefundPocket` atômico e exclusão

- Mutações usam `prisma.$transaction` com `SELECT ... FOR UPDATE` no lançamento (e em lote com
  `ORDER BY ... FOR UPDATE`), `updateMany` condicional pelo estado de origem e débito/crédito apenas
  quando `count === 1`:
  - crédito somente em `PENDING → RECEIVED`;
  - estorno somente em `RECEIVED → PERSONAL`/status não recebido (individual ou lote);
  - saldo via SQL atômico (`balance = balance + delta` ou `GREATEST(0, balance - delta)`).
- `DELETE /api/transactions/[id]` de `EXPENSE` `PROFESSIONAL` `RECEIVED` exige
  `confirmReversePocket=true` (query string e/ou body JSON validado por `deleteTransactionSchema`
  `.strict()`): sem confirmação → `409 CONFIRM_REVERSE_POCKET_REQUIRED` sem excluir nem tocar no
  cofre; com confirmação, `deleteMany` condicional e estorno somente se `deleted.count === 1`.
  `AuditLog` `transaction.delete` recebe `{ id, pocketReversed: boolean }` (sem descrição, PII ou
  valor individual) e `revalidateFinancialPaths()` é chamado. O mesmo vale para `transaction.update`
  (`pocketReversed`/`pocketCredited` booleanos), `transaction.bulk_scope` (`reversedCount`, sem
  `reversedTotal`) e `refund_pocket.adjust` (`direction`/`changed`, sem `delta`).
- UI de `/transacoes` usa modal acessível (`delete-tx-dialog`, `delete-tx-reverse-warning`,
  `delete-tx-cancel`, `delete-tx-confirm`) com aviso e confirmação explícita; os painéis de trabalho e
  reembolsos sincronizam o saldo retornado pelo `PATCH`, sem segundo ajuste via `/api/refunds`.

### CSV Formula Injection (`CWE-1236`)

`buildReimbursementCsv` sanitiza toda célula de texto antes das aspas CSV: se o valor (ou o valor após
whitespace/NBSP inicial) começar com `=`, `+`, `-`, `@`, `\t` ou `\r`, prefixa `'` (apóstrofo simples).
Colunas numéricas/formatadas como número e cabeçalhos/rodapé bilíngues permanecem inalterados.
`buildConsolidatedAccountsCsv` e `buildDashboardDrilldownCsv` (CSV de cada Drawer do dashboard, v1.9)
reutilizam `buildSafeCsv`/`sanitizeCsvText` (`src/lib/finance/export-safe.ts`) com BOM UTF-8 e
delimitador `;`: todas as descrições sanitizadas, aliases, categorias e cabeçalhos passam pela mesma
neutralização anti-fórmula, sem nome de banco/COMPE/ISPB/fingerprint.

### Dependências client-side e OCR self-hosted

- **SheetJS:** `xlsx@0.20.3` instalado do tarball oficial `https://cdn.sheetjs.com/xlsx-0.20.3/xlsx-0.20.3.tgz`
  (fora do registro npm vulnerável). Leituras multi-aba `.xlsx/.xls/.xlsm/.xlsb/.ods`, datas seriais e
  valores negativos permanecem cobertas por testes.
- **`pdfjs-dist`:** `getDocument({ data, isEvalSupported: false })` em `parse.ts` e `ocr.ts`; worker
  local do bundle (nunca CDN).
- **`tesseract.js` self-hosted:** `scripts/vendor-ocr.mjs` copia/baixa com SHA-256 fixado para
  `public/ocr/` (`worker.min.js`, `tesseract-core-simd-lstm.wasm[.js]`, `por.traineddata.gz`,
  `eng.traineddata.gz`, `manifest.json`). `ocr.ts` usa exclusivamente `OCR_ASSET_BASE = "/ocr"` com
  `workerPath`, `corePath`, `langPath`, `workerBlobURL: false` e `gzip: true`; nenhuma requisição de
  OCR sai do domínio.

### Privacidade visual, gráficos e LGPD by design

- **Barra de Privacidade Global (`<PrivacyShieldBar />`)** no topo dos painéis financeiros
  (renderizada no `AppShell`): alterna **Modo Discreto** (ícone de olho / `Ctrl/Cmd+Shift+H`) e
  **Modo Índice (Base 100)**. Preferências persistidas no `localStorage` apenas como booleanos
  (`cf_privacy_stealth_v1`, `cf_privacy_index_v1`, `cf_privacy_autoblur_v1`), sem dados sensíveis.
- **Modo Discreto (anti-shoulder surfing):** `<AmountValue />`, `PrivateMoney`, `PrivacyTemplate`,
  `PrivacyDeltaText`, tooltips (`ChartTooltip`), eixos, tabelas e resumos `aria-label` passam a exibir
  `R$ ••••,••`/`•••` (ou o texto localizado equivalente), sem valor monetário no DOM, `aria-label`,
  `title` ou tooltip. Todos os painéis financeiros (dashboard, cartão, importação/pré-visualização de
  holerite, reembolsos, parecer, evolução, investimentos, câmbio, simulador, transações e relatório
  imprimível de despesas de trabalho) usam `usePrivacy().formatMoney`/`formatCompactMoney` (ou
  `<AmountValue />`); o `PrivacyPreferencesProvider` limpa resíduos de medição do Recharts
  (`#recharts_measurement_span`) que poderiam reter um rótulo em R$ após a ativação. Na importação
  (P0 28/12/2026), o Modo Discreto também mascara detalhe/tooltip de valor original × ajustado, prova de
  fechamento, diferença no checkbox, fragmentos numéricos de `parseWarnings` (`(••••)`), trecho de
  `Linhas ignoradas`, dica/exemplos de formato, erro de formato inválido, placeholder e valor do input
  de edição inline (`type="password"`) e a frase de tolerância de arredondamento; nenhum `R$ <dígito>`
  permanece no card de prova.
- **Auto-proteção:** opção em `/configuracoes` (`privacy-autoblur-toggle`) ativa o Modo Discreto em
  `document.visibilitychange` (`hidden`), `window.blur` e inatividade > 3 minutos.
- **Modo Índice (Base 100):** o servidor já aplica `normalize-index` quando `mode=index` — nenhum
  valor absoluto em reais trafega em `/api/insights/charts?mode=index`. Séries temporais são
  renormalizadas para 100 no primeiro valor válido; composições viram percentuais; rótulos de
  contas/estabelecimentos são substituídos por genéricos (`Categoria #n`, `Dívida N1 #n`). Valores
  negativos preservam sinal; zero/divisão por zero viram `0`/`null`; lacunas permanecem explícitas.
- **Raio-X de Privacidade (`<ChartPrivacyBadge />`):** popover acessível (Escape fecha) em cada card
  informando origem (dados agregados sanitizados ou Selic/CDI público com selo `ao vivo`/`fallback`),
  finalidade educativa, dados excluídos (CPF/CNPJ, conta, agência, contrato, terceiros, arquivo
  bruto), processamento (`100% local` em simulações ou `servidor isolado por userId`) e atalhos para
  Configurações de Privacidade/Exportação JSON (LGPD Art. 6º, VI e Art. 9º; direitos Art. 18).
- **DTOs estritos e RSC:** `src/lib/finance/chart-dtos.ts` projeta somente números, enums, datas
  (`YYYY-MM-DD`/`YYYY-MM`), cores e rótulos sanitizados (até 56 caracteres; PII/identificadores
  removidos). Todos os objetos usam Zod `.strict()` e o RSC passa apenas o DTO validado — nunca
  entidades Prisma, `userId`, e-mail, `contractRef`, descrição crua ou `AuditLog`.
- **Exportações seguras:** `ChartCard` oferece CSV, SVG, PNG e Impressão/PDF, além de tabela
  equivalente acessível (`Ver tabela de dados`, `aria-expanded`/`aria-controls`) e resumo
  `aria-label` dinâmico. CSV aplica `sanitizeCsvText`/`buildSafeCsv` (`CWE-1236`, prefixo `'` em
  `= + - @ \t \r`); SVG remove `<script>`, `<foreignObject>`, `<iframe>/<object>/<embed>`,
  atributos `on*` e URLs `javascript:`/`data:text/html`; PNG desenha apenas o SVG sanitizado em
  `<canvas>`; em Modo Índice os arquivos recebem a marca d'água
  `Visualização Protegida • Base 100 • Sem PII` e a impressão exibe
  `Relatório sanitizado — sem identificadores pessoais`. Toda exportação chama
  `POST /api/insights/export-audit` (`privacy.report_exported`, sem valores/descrições).
- **Cache e sessão:** respostas de API usam `Cache-Control: private, no-store, max-age=0`,
  `Vary: Cookie` e `X-Content-Type-Options: nosniff`; no logout/logout-all/exclusão/reset o
  `clearSwrCache()` limpa o cache SWR em memória (`mutate(() => true, undefined, { revalidate: false })`)
  para evitar vazamento visual em dispositivos compartilhados.
- **10 visualizações** em `src/components/charts/studio/`: `LeakVortexChart` (vórtice de vazamentos
  + simulação local), `InstallmentCliffChart` (túnel de alívio 1–24 meses + drawer), 
  `CorporateFloatBridge` (Sankey SVG puro + Efeito Máscara), `DebtTerrainMatrix` (CET × CDI líquido
  + comparador de troca), `CashflowHeartbeatMap` (heatmap calendário com níveis 1–5 no Modo
  Discreto), `ScopeMorphHeader` (Total/Pessoal/Profissional sincronizado a `?scopeView=`),
  `PayslipWaterfallChart` (cachoeira + fundamentação via `labor-law.ts` + margem consignável 35%),
  `WealthCompassGauge` (3 fases + Selic/CDI público + aviso CVM), `ScenarioSandbox` (simulador
  client-side em memória, zero rede, Price/Avalanche) e `ReconciliationPulseWidget` (saúde de
  conciliação/privacidade sem PII). `prefers-reduced-motion` desativa animações Recharts/CSS;
  nenhum CDN/telemetria é usado.
- **Aviso CVM:** aviso educativo/informativo exibido no laboratório e no gauge patrimonial; nenhuma
  recomendação de investimento é gerada.

### PWA instalável e política de zero cache financeiro (LGPD)

- **Manifest nativo:** `src/app/manifest.ts` publica `/manifest.webmanifest` (estático, público, sem
  redirecionar para `/login`, `display: "standalone"`) e o Next injeta `<link rel="manifest">`.
  Metadados em `src/app/layout.tsx`: `appleWebApp` (título "Finanças", `capable`), `formatDetection`
  com `telephone: false`, `mobile-web-app-capable`/`apple-mobile-web-app-capable` e `theme-color`
  claro/escuro via `Viewport`.
- **Ícones:** `public/icons/icon-192.png` e `icon-512.png` (`any`), `icon-192-maskable.png` e
  `icon-512-maskable.png` (`maskable`, desenho dentro da zona segura de 80% de diâmetro) e
  `src/app/apple-icon.png` 180×180 — todos PNG RGB opacos (sem canal alfa), quadrados, sem cantos
  pré-arredondados, gerados por `scripts/generate-pwa-icons.mjs` (Playwright + SVG inline, sem
  serviço externo).
- **Headers de `sw.js`** em `next.config.mjs`: `Content-Type: application/javascript; charset=utf-8`,
  `Cache-Control: no-cache, no-store, must-revalidate`, `Service-Worker-Allowed: /` e
  `X-Content-Type-Options: nosniff`.
- **Middleware:** `config.matcher` exclui explicitamente `/manifest.webmanifest`, `/sw.js`,
  `/icons/*`, `/apple-icon*`, `/favicon.ico` e `/offline` do fluxo de sessão/CSP dinâmico. A CSP das
  demais rotas preserva `nonce` + `'strict-dynamic'` e inclui `manifest-src 'self'`,
  `worker-src 'self' blob:` e `img-src 'self' data: blob:`.
- **Service Worker (`public/sw.js`, JS puro sem `eval`):**
  - `CACHE_NAME = "cf-static-v1"`; `install` pré-cacheia **somente** `/offline` e os 4 ícones
    `/icons/*`, chamando `skipWaiting()`; `activate` remove caches antigos e chama `clients.claim()`.
  - `fetch` ignora (sem `respondWith`) requisições não-`GET`, cross-origin, `/api/*`, `?_rsc=`,
    `Authorization` e qualquer resposta com `Set-Cookie`/`Cache-Control: private`/`no-store`.
  - Navegação (`request.mode === "navigate"`) é **network-only** (`fetch(event.request)`); apenas em
    falha de rede devolve `/offline` do cache. Nunca grava HTML/RSC/páginas autenticadas
    (`/dashboard`, `/transacoes`, `/cartao`, `/reembolsos`, `/evolucao`, `/parecer`, `/simulador`,
    `/importar`, `/configuracoes`, `/manual`) no Cache Storage.
  - Ícones estáticos (`/icons/*`, `/apple-icon*`, `/favicon.ico`) usam cache-first com validação de
    resposta cacheável; qualquer outro recurso dinâmico passa direto pela rede.
  - `message` aceita `{ type: "CLEAR_ALL_CACHES" }` somente de clientes da mesma origem e apaga todos
    os caches; o cliente chama `clearPwaCaches()` no logout, logout-all e exclusão de conta.
- **Registro:** `PwaRegister` registra `/sw.js` com `scope: "/"` somente quando
  `NODE_ENV === "production"` (ou `NEXT_PUBLIC_ENABLE_SW=true`), evitando interferir no `next dev`.

### Auditoria

Eventos registrados em `AuditLog` (metadados não sensíveis; nunca descrições, nomes, PII, bancos ou
valores individuais — apenas flags, contadores, enums e identificadores opacos; IP sempre em hash
HMAC-SHA256 com `IP_HASH_SALT`):

- Autenticação: `auth.register`, `auth.login_success`, `auth.login_password_expired`,
  `auth.login_failed`, `auth.logout_all`, `auth.password_changed`, `auth.password_reset`,
  `auth.password_reset_failed`, `auth.recovery_code_used`
- Segurança: `security.2fa_enabled`, `security.2fa_disabled`,
  `security.recovery_codes_regenerated`, `security.login_global_throttle`,
  `security.csrf_rejected`, `authz.denied`
- Privacidade/LGPD: `privacy.account_exported`, `privacy.account_deleted`,
  `privacy.financial_data_reset`, `privacy.report_exported` (apenas `chartId`, `format`,
  `anonymizedIndex` — sem valores financeiros/descrições)
- Financeiro: `transaction.create`, `transaction.update`, `transaction.delete`,
  `transaction.bulk_category`, `transaction.bulk_scope`, `import.confirmed`,
  `refund_pocket.adjust` (todos com flags/contadores; `transaction.update` e `transaction.delete`
  usam `pocketReversed`/`pocketCredited` booleanos, `transaction.bulk_scope` usa `reversedCount` e
  `refund_pocket.adjust` usa `direction`/`changed`, sem valores monetários). `import.confirmed` mantém
  o contrato histórico `{ documentAlreadyImported, skippedIdenticalCount, replacedCount, keptCount,
  createdCount, replacedMetadata }` e acrescenta apenas quando relevantes os contadores anônimos
  `manualAmountOverrideCount`, `manualTypeOverrideCount` e `reconciliationMismatchIgnored` (nunca
  linhas ignoradas, descrições, valores ou PII)
- Regras e categorias: `merchant_rule.create`, `merchant_rule.update`, `merchant_rule.delete`,
  `category.create`, `category.update`, `category.delete`, `account.locale_update`

Logs de aplicação usam JSON estruturado em `src/lib/logger.ts`, com redação automática de campos
sensíveis. O envio de eventos de segurança usa `recordSecurityAudit` com throttle anti-flood em
produção.

## 7. Sanitização client-side

O motor em `src/lib/sanitizer.ts` aplica expressões regulares antes de qualquer envio.

| Dado | Estratégia |
| --- | --- |
| Homoglyphs | letras gregas/cirílicas e fullwidth de fontes bancárias → ASCII (`ΡIX` → `PIX`) |
| CPF | `\d{3}\.?\d{3}\.?\d{3}-?\d{2}` → `[CPF REMOVIDO]` |
| CPF parcialmente mascarado | `***.123.456***`, `***.123.456-**`, `###.123.456-##`, `XXX.123.456-XX` → `[CPF REMOVIDO]` |
| CNPJ | `\d{2}\.?\d{3}\.?\d{3}/?\d{4}-?\d{2}` → `[CNPJ REMOVIDO]` |
| CNPJ parcialmente mascarado | `**.***.***/0001-**`, `XX.XXX.XXX/0001-XX` → `[CNPJ REMOVIDO]` |
| Raiz de CNPJ de MEI | `MP*35463560` → `MP` (mantém o nome comercial) |
| Cartão | 13–19 dígitos com separadores → `[CARTAO REMOVIDO]` |
| Cartão mascarado | `4831.XXXX.XXXX.2688` e `**** 2688` → `[CARTAO REMOVIDO]` |
| Linha digitável / boleto | 44–48 dígitos ou linha formatada de 47 → `[BOLETO REMOVIDO]` |
| Agência/Conta CAIXA ou multibanco | após `conta`, `conta corrente/poupança/salário`, `c/c`, `cc`, `ag/conta`: formatos `DDDD/DDDD.DDDDDDDDDDDD-D` e `DDDD.DDD.DDDDDDDDDD-D` → `[AGENCIA/CONTA REMOVIDA]` (antes das regras genéricas de cartão/conta) |
| Agência/Conta | rótulos `ag`, `agência`, `conta`, `c/c` + dígitos → `[AGENCIA/CONTA REMOVIDA]` |
| IBAN | `[A-Z]{2}\d{2}[A-Z0-9]{11,30}` → `[IBAN REMOVIDO]` |
| Pix | e-mail, telefone, CPF/CNPJ e chave aleatória (UUID) → `[CHAVE_PIX_REMOVIDA]` |
| PIS/NIS/PASEP | `pis/nis/pasep` + `\d{3}\.?\d{5}\.?\d{2}-?\d` → `[PIS REMOVIDO]` |
| Matrícula | `matrícula`/`mat.` + identificador → `[MATRICULA REMOVIDA]` |
| Funcionário/titular | rótulo + nome capitalizado → `[NOME REMOVIDO]` |
| Titular dinâmico (completo e truncado) | nome completo detectado no cabeçalho (com ou sem rótulo) e variantes truncadas com prefixo de 2+ tokens significativos consecutivos em ordem, ignorando acentos, caixa e preposições (`de`, `da`, `do`, `dos`, `das`, `e`) → `[TITULAR REMOVIDO]` |
| Terceiros em Pix/TED | nomes de pessoas físicas → `[PESSOA REMOVIDA]`; empresas (`LTDA`, `S.A.`, `ME`, `EPP`, comércios) são preservadas |
| Endereço | logradouro + número → `[ENDERECO REMOVIDO]` |
| CEP/telefone | `\d{5}-?\d{3}` e `9?dddd-dddd` → `[CEP/TELEFONE REMOVIDO]` |
| Contrato | `contrato`, `apólice`, `protocolo` + identificador → `[IDENTIFICADOR REMOVIDO]` |

A ordem das regras importa: identificadores específicos (conta CAIXA/multibanco, CPF/CNPJ mascarados,
boleto, CPF, CNPJ, Pix/UUID, PIS, matrícula, contrato) são aplicados **antes** das regras genéricas de
cartão/conta e de telefone, para que sequências longas ou mascaradas não sejam capturadas
parcialmente por outro padrão. A conta CAIXA/multibanco roda antes das regras genéricas de
cartão/conta para preservar o token completo como `[AGENCIA/CONTA REMOVIDA]`. Códigos internos curtos
de documento (ex.: `Nr. Doc 000000` / `171156`) não casam com as regras de telefone/conta e não são
corrompidos nem usados como descrição no adaptador CAIXA. O pipeline de documento também usa
`redactDocumentText` (sem o limite de 120 caracteres) antes de qualquer chamada externa, inclusive na
amostra compacta do smart-parse assistido.

**Mitigação de ReDoS e teto de entrada:** `boundSanitizeInput` limita qualquer entrada a
`MAX_SANITIZE_INPUT_LENGTH = 500_000` caracteres antes de qualquer regex; todas as regras foram
auditadas para evitar quantificadores aninhados/backtracking catastrófico. As regras de CPF/CNPJ
parcialmente mascarados usam `lookbehind`/`lookahead` limitados (`[\dXx*#.\-\s]{0,20}`) e exigem ao
menos um caractere de máscara; a regra de telefone usa `(?<!\d)`; a redação dinâmica do titular é
token-based e linear (sem regex de backtracking); as substituições são feitas em passada única
(`replaceWithCount`), sem varrer o texto duas vezes. A suíte `tests/security-core.test.ts` valida
strings adversariais de 50 KB (incluindo repetições de máscaras `***.123.456-`, CNPJ mascarado,
conta CAIXA e nome truncado) finalizando em menos de 200 ms, e o teto de 500.000 caracteres.

**Holerites:** o parser em `src/lib/import/payslip.ts` nunca coloca no payload nome do funcionário,
matrícula, CNPJ do empregador, banco/agência/conta salarial nem o número completo do contrato. Saem do
navegador apenas: código e descrição das rubricas, quantidade, valor, kind, datas/competência, totais,
bases/FGTS e, para consignados, o código do banco e o hash `contractRef`. Textos extraídos de PDFs com
mojibake CP437/CP850 (`Sal├írio`, `REFER├èNCIA`, `M├®dio`) são reparados por `repairMojibake` em
`src/lib/import/layout.ts` antes da interpretação. A pré-visualização no wizard exibe o quadro de
receitas, descontos com base legal, indicadores informativos e contratos detectados; o contador
`countPayslipPII` evidencia quantos dados pessoais foram descartados localmente.

### Contrato do payload

```json
{
  "source": "OFX",
  "documentType": "BANK_STATEMENT",
  "targetAccount": { "mode": "EXISTING", "accountId": "cm4conta01anonimizada" },
  "accountMatchKey": "v1|perfil|9876",
  "metadata": {
    "bank": {
      "closingBalance": 5200,
      "overdraftLimit": 5000,
      "overdraftUsed": null,
      "totalIncome": 6000,
      "totalExpenses": 828.9,
      "recurringIncome": 6000,
      "extraIncome": 0,
      "pixTransfers": 628.9,
      "autoDebits": 145.8,
      "insurance": 89.9,
      "subscriptions": 55.9,
      "overdraftInterest": 0,
      "iof": 0,
      "accountId": "cm4conta01anonimizada",
      "parserLayer": "DEDICATED",
      "balanceVerified": true,
      "openingBalance": 28.9
    }
  },
  "rows": [
    {
      "date": "2026-12-01",
      "description": "UBER TRIP",
      "amount": 28.9,
      "type": "EXPENSE",
      "installmentCurrent": null,
      "installmentTotal": null,
      "categorySlug": "deslocamento-uber",
      "scope": "PROFESSIONAL",
      "isReimbursable": true,
      "paymentMethod": "PIX",
      "reconciliationKind": null,
      "source": "OFX"
    }
  ]
}
```

Para holerites, o bloco `metadata.payslip` inclui `referenceMonth`, `referenceLabel`, `payDate`,
`kind`, `isProvisional`, totais, `fgtsMonth`, `fgts13`, `fgtsBase`, `fgts13Base`, `inssBase`,
`irBase`, `inssTotal`, `irrfTotal`, `consignadoTotal`, `items` (rubricas com `code`, `description`,
`amount`, `quantity`, `kind`) e `loans` (`bank`, `contractRef`, `totalAmount`, `discountedAmount`,
`outstandingReported`). Para cartões, `metadata.creditCard` inclui também `declaredInvoiceTotal`
(número ou `null`: total declarado no documento, separado do `invoiceTotal`; `chargesAmount` contém
somente encargos declarados explicitamente, nunca o resíduo entre total e compras). O schema
`importMetadataSchema` é `.strict()` e rejeita campos extras.

Cada linha do payload (`importRowSchema`, `.strict()`) contém `date`, `description`, `amount` (número
estrito, finito, positivo, até `1_000_000`, exatamente representável em centavos — sem coerção de
string), `type` (`INCOME | EXPENSE | REFUND | TRANSFER`), parcelas, `categorySlug`, `scope`,
`isReimbursable`, `paymentMethod`, `reconciliationKind`, `source` e, opcionalmente,
`manualAmountOverride` e `manualTypeOverride` (booleanos). Diagnósticos locais do parser
(`amountSuspect`, `parseWarnings`, `amountFormat`, `hadDecimalSeparator`, `originalAmount`,
`originalType`, `skippedLines`, texto bruto do PDF/OCR) nunca são serializados; o `.strict()` rejeita
campos como `originalRawLine`, `parseWarnings` ou `originalAmount` no payload. O PATCH de lançamentos
(`PATCH /api/transactions/[id]`) continua aceitando `manualAmountOverride?: boolean` conforme v1.12.

No extrato, `metadata.bank` aceita apenas os campos fechados opcionais `accountId` (id opaco da conta),
`balanceVerified` (booleano ou `null`), `openingBalance` (número ou `null`) e `parserLayer`
(`DEDICATED | PROFILE | GENERIC | SMART_PARSE | MANUAL`), além dos agregados numéricos já existentes.
**Não existem** `adapterId`, `profileId`, `bankCode` ou nome de instituição no contrato. A flag
`needsReview` (transferência entre contas do mesmo titular ou valor potencialmente fragmentado),
`amountSuspect`, `parseWarnings`, `reviewKind` e `skippedLines` são apenas de interface/memória local:
marcam **A revisar** ou o card de linhas ignoradas na pré-visualização e não são serializados no
payload; o lançamento em si segue com o `type`/flags explícitos escolhidos e, em transferência do mesmo
titular, como `TRANSFER` neutro (`PERSONAL`, `isReimbursable: false`).

**Desambiguação e token efêmero de conta:** para `BANK_STATEMENT`, o wizard exibe um seletor
obrigatório de conta. O cliente envia `targetAccount: { mode: "EXISTING", accountId }` ou
`{ mode: "NEW" }` e, quando há combinação confiável (Camadas 1/2 + sufixo de 4 dígitos da conta no
texto), envia `accountMatchKey` (≤ 160 chars) **apenas em memória na requisição** para calcular o
`HMAC-SHA256` no servidor; esse token nunca é persistido nem logado. `POST /api/accounts/resolve`
recebe o mesmo token e devolve somente `{ accountId: string | null }` (conta ativa correspondente),
sem hash, perfil, COMPE/ISPB ou banco. Sem correspondência, a confirmação fica bloqueada até o usuário
escolher **“Associar à conta existente (Conta 01...)”** ou **“Criar nova conta anonimizada (Conta 02...)”**.
A interface, os erros, os DTOs e os payloads RSC usam apenas rótulos neutros por camada
(“Extrato reconhecido (padrão dedicado)”, “Extrato reconhecido (perfil)”, “Extrato bancário
(genérico)”, “Mapeamento manual”) — nunca nome, sigla, COMPE/ISPB, logotipo ou cor de instituição.

O endpoint `/api/import` usa Zod `.strict()` e limites estritos: corpo máximo de **2 MB**
(`MAX_IMPORT_BYTES`, checando `Content-Length` e tamanho real antes do parse → `413 PAYLOAD_TOO_LARGE`)
e no máximo **5.000 linhas** por lote (`MAX_IMPORT_ROWS`; excedente → `400 PAYLOAD_TOO_LARGE`), além de
rate limit de 10 importações/5 min por usuário. Qualquer campo extra (arquivo, CPF, conta, nome) é
rejeitado. `metadata` é validado por `importMetadataSchema` — apenas números, enums, slugs fechados,
booleanos e campos de competência/data validados por regex, sem PII.
Cada linha sanitizada aceita `scope` opcional (compatível com `isReimbursable` legado em `EXPENSE`),
aplicado no servidor com as mesmas regras determinísticas de `INCOME`/`EXPENSE`/`REFUND`/`TRANSFER`
antes de gravar: `TRANSFER` é sempre neutro; `INCOME PROFESSIONAL` fica com `isReimbursable=false` e
status `NONE`; `EXPENSE PROFESSIONAL` entra como `PENDING`. O servidor recalcula o resumo agregado e
persiste em `metadata.scopeSummary` somente `personalCount`, `professionalCount`,
`personalExpenseTotal`, `professionalExpenseTotal` e `professionalIncomeTotal` (números; nunca texto
livre, descrição ou estabelecimento). O servidor re-sanitiza a descrição, recalcula o fingerprint e
aplica a reconciliação antes de gravar. Quando `manualTypeOverride: true`, a linha não passa por
`detectReconciliation` nem por `row.reconciliationKind`, preservando o tipo escolhido no preview; as
flags `manualAmountOverride`/`manualTypeOverride` são gravadas em `Transaction` (demo e Prisma) e
protegidas contra reversão por reconciliações automáticas e pela substituição assistida do diff.

### Pipeline de importação (client-side)

```text
arquivo → parseDocument
        → (CSV/TSV | OFX | Excel SheetJS | PDF pdfjs espacial + tabela de 7 colunas | OCR tesseract.js)
        → adaptador do tipo de documento (DocumentAdapter)
          └─ BANK_STATEMENT → statement-engine (seleção determinística em 4 camadas)
             1) dedicados: Itaú Uniclass / CAIXA "Extrato por período"
             2) perfil declarativo (17 bancos, COMPE/ISPB/BANKID)
             3) fallback heurístico estrutural universal
             4) smart-parse sanitizado (se camada 3 < 0,55) + mapeamento manual assistido
        → metadados numéricos agregados + lançamentos futuros separados
        → validação local de saldo (abertura + créditos − débitos ≈ fechamento, tolerância R$ 0,02)
        → sanitização (titular completo/truncado, terceiros, homoglyphs, PII, mascarados, conta CAIXA)
        → token efêmero de conta (perfil + 4 dígitos; em memória) → /api/accounts/resolve
        → pré-visualização + layout/confiança/camada neutros + selo de saldo + seletor obrigatório de conta + contratos
        → POST /api/import (payload limpo + targetAccount + accountMatchKey efêmero)
        → servidor: HMAC da conta, transações com accountId, sync isolado, reconciliação cross-account
```

- `src/lib/import/document.ts` orquestra extração + adaptador por `documentType`. Para
  `BANK_STATEMENT`, injeta no contexto `statementTable` (PDF textual), `rawTables` (CSV/Excel/ODS),
  `source` e `referenceDate`, repassa `adapterId`/`manualMapping` opcionais e devolve
  `statementInfo` (adaptador, camada, confiança, perfil, banco, saldo verificado) e `manualTable`
  (rótulos/colunas para o mapeamento manual) apenas em memória no cliente. A UI consome somente
  rótulos neutros derivados da camada; identificadores internos de perfil/adaptador nunca são
  renderizados no DOM/RSC nem persistidos em `ImportBatch.metadata.bank`.
- `src/lib/import/account-token.ts` constrói o token efêmero de correspondência no navegador
  (`v1|<perfil>|<4 últimos dígitos>`) apenas para Camadas 1/2 com conta reconhecível; Camadas 3/4 ou
  ausência de sufixo retornam `null` (seletor explícito obrigatório). O número completo da conta nunca
  sai do navegador.
- `src/lib/import/adapters.ts` define o contrato `DocumentAdapter` (id, tipo, pistas e parser) e o
  registro extensível. `parseWithAdapter` delega `BANK_STATEMENT` ao motor em camadas
  (`statement-engine.ts`); os demais tipos seguem nos adaptadores próprios.
- `src/lib/import/layout.ts` reconstrói PDFs por coordenadas (X/Y) com junção geométrica por gap real
  (`joinRow`: kerning sem espaço, palavras/colunas com espaço, fallback de largura por altura/texto e
  normalização de datas `04 /09`), detecta 1 ou 2 colunas com divisa em `minX − 2` da coluna direita —
  inclusive duas listas de lançamentos em faturas Itaú —, une transações quebradas em até 4 linhas,
  infere o ano de datas DD/MM pelo cabeçalho e separa lançamentos futuros/agendados. O
  `reconstructStatementTable` reconstrói tabelas de extrato de 7 colunas por âncoras X
  (`Data Mov. | Nr. Doc | Histórico/Complemento | Favorecido | CPF/CNPJ | Valor | Saldo`), anexa
  linhas de continuação da descrição à última transação (até 4) e ignora cabeçalhos/rodapés
  repetidos de multipágina.
- O extrator ignora resumo de fatura, vencimento, boleto/ficha de compensação, encargos, limites e
  linhas contendo apenas valores; lê o **limite total contratado** (não o disponível) em extratos e o
  **total desta fatura** (não o anterior) em cartões, incluindo CET mensal/anual.
- `src/lib/import/parse.ts`: `parseCsv` detecta o delimitador (`;`, TAB, `,`, `|`) pela contagem nas
  primeiras linhas não vazias (evita o PapaParse escolher vírgula por causa de decimais `250,00` em
  CSV `;` com preâmbulo); `parseTabular` reconhece colunas separadas de débito/crédito, sinais à
  direita (`100,00-`), sufixos `C/D`/`E/S`, valores entre parênteses e cabeçalhos com aliases exatos
  antes de inclusão; `extractPdfText`/`parsePdf` retornam `statementTable` quando o layout de 7
  colunas é reconhecido.
- `syncEntitiesFromImport` também converte pagamentos de fatura já lançados no extrato em `TRANSFER`
  quando o valor coincide com a fatura importada, evitando duplicar a despesa.
- `src/lib/import/spreadsheet.ts` lê `.xlsx`, `.xls`, `.xlsm`, `.xlsb` e `.ods` via SheetJS 0.20.3
  (tarball oficial `cdn.sheetjs.com`), com múltiplas abas, datas seriais, valores
  `(100,00)`/`100,00-`/`D`/`C` e cabeçalho abaixo de resumos; também preserva `rawTables` (matrizes
  por aba) em memória para o mapeamento manual assistido.
- `src/lib/import/reconcile.ts` detecta pagamento de fatura/parcela já cadastrada; o lançamento vira
  `TRANSFER` para não duplicar despesa.
- `src/lib/import/payslip.ts` interpreta o layout tabular real (`CONTA QTDE VENCIMENTOS DESCONTOS`),
  separa **competência** (`REFERÊNCIA`, ex.: `31/janeiro/2027` → `2027-01`) da **data de caixa**
  (`DATA DE PAGAMENTO`, ex.: `30/12/2026`), identifica provisório/definitivo e férias/folha mensal,
  encerra a leitura de descontos em `BASE / OUTROS` (bases, INSS patronal, RAT e FGTS viram apenas
  indicadores), lê a tabela de consignados do rodapé e gera linhas `INCOME` (vencimentos, categoria
  `salario`), `EXPENSE` (descontos) e `TRANSFER` (`2821 Adiant Quinzenal`) na data de pagamento.
- `src/lib/finance/labor-law.ts` é o dicionário de fundamentação legal trabalhista/tributária
  (INSS, IRRF, adiantamento, consignado, saúde/coparticipação, VR/VA/PAT, insalubridade, férias/1/3/abono
  e PLR), com texto exato por código/descrição usado no wizard, no dashboard e nos testes.
- `src/lib/finance/payment-method.ts` define o enum/labels de `paymentMethod` e a inferência por
  documento/descrição (`PAYSLIP → PAYROLL`, `CREDIT_CARD → CREDIT_CARD`, extrato → `PIX`, `DEBIT_CARD`,
  `AUTO_DEBIT`, `BOLETO`, `TED_DOC`, `CASH` ou `OTHER`).
- `src/lib/finance/work-expenses.ts` calcula o drill-down de categorias (`buildCategoryDrilldown`,
  com `Subtotal Pessoal + Subtotal Profissional = Total da Categoria`), a consolidação da aba
  “Despesas de trabalho” (`buildWorkExpensesSummary`), créditos candidatos a reembolso e o CSV
  anonimizado (`buildReimbursementCsv`, com sanitização anti Formula Injection `CWE-1236`: prefixo `'`
  em células iniciadas por `= + - @ \t \r` ou após whitespace).
- `src/lib/import/ocr.ts` usa `tesseract.js` (`por+eng`) para imagens e PDFs escaneados, 100% no
  navegador, com limite configurável (padrão: 12 páginas), **self-hosted** em `/ocr/`
  (`OCR_WORKER_PATH`, `OCR_CORE_PATH`, `OCR_LANG_PATH`, `workerBlobURL: false`, `gzip: true`) e
  `pdfjs.getDocument({ isEvalSupported: false })`. PDFs escaneados são renderizados em alta resolução
  (`OCR_PDF_SCALE = 5`, fundo branco explícito e teto `OCR_PDF_MAX_DIMENSION = 4400` px no maior lado)
  antes do OCR, preservando pontuação decimal, sufixos `C/D` e colunas de extratos com fonte pequena.
  Nenhuma requisição sai do domínio.
- `src/lib/import/parse.ts` também usa `pdfjs.getDocument({ data, isEvalSupported: false })` com worker
  local do bundle.
- `src/lib/import/smart-parse.ts` classifica o documento (`AI` ou `heuristic`) e devolve linhas estruturadas; sem `SMART_PARSE_AI_ENABLED=true` + `GEMINI_API_KEY` o fluxo é 100% local. Quando habilitada, a IA recebe apenas texto sanitizado (até 14.000 caracteres e 200 linhas), com rate limit de 20 req/15 min por usuário e limite de payload de 32 KB / 500 linhas no endpoint.
  estruturadas; a IA só recebe texto já sanitizado, limitado no servidor a **32 KB**
  (`SMART_PARSE_MAX_TEXT_LENGTH = 32_768`) e **500 linhas** (`SMART_PARSE_MAX_ROWS`), com rate limit de
  20 req/15 min por usuário. Excedente → `413 PAYLOAD_TOO_LARGE`; limite → `429 RATE_LIMITED` +
  `Retry-After`.
- `syncEntitiesFromImport` sincroniza conta, dívidas e recorrências a partir de `documentType` +
  `metadata` (saldo/limite do extrato, fatura do cartão, financiamento, consignado) e roda em
  transação no Prisma. Em seguida `rebuildMonthlySnapshots` recalcula os meses afetados.
- Após a importação, `revalidateFinancialPaths()` invalida `/dashboard`, `/parecer`, `/evolucao` e
  `/transacoes`; o wizard também limpa o cache SWR e faz `router.refresh()`.

### Integridade rígida da importação, edição inline e prova de fechamento (P0 — 28/12/2026)

**Reconstrução geométrica de PDFs (`src/lib/import/layout.ts`).** `joinRow()` deixou de usar
`.join(" ")` cego: ordena os itens por X, calcula `gap = next.x − (prev.x + larguraEfetiva(prev))` e
compara com um limiar proporcional à altura da fonte (`fontHeight` = mediana das alturas dos itens da
linha; fallback `10`). O limiar de kerning é `max(0,75pt, 0,18 × fontHeight)` com sobreposição tolerada
de `max(1pt, 0,15 × fontHeight)`: dentro da faixa os fragmentos são concatenados sem espaço; acima dela
entra um único espaço (ou preserva-se whitespace explícito do item). Quando `width` está ausente/zero,
a largura é estimada por `glifos × altura × 0,52 + espaços × altura × 0,28`, nunca por zero, evitando
colar colunas diferentes. Isso reconstrói `14` + `5,91` → `145,91`, `15` + `,33` → `15,33`,
`1.234` + `,56` → `1.234,56` e `04` + `/09` → `04/09`.

- `normalizeDateSpacing()` normaliza espaços acidentais de kerning/OCR ao redor de separadores de data
  (`04 /09`, `04/ 09`, `04 / 09 / 2026`), aplicada antes de `splitFutureLines`, `mergeTransactionBlocks`
  e extração; `findDateToken()` prioriza data no início da linha.
- `detectDateColumnSplit()` aceita âncoras de data fragmentadas (`04` + `/09` adjacentes na mesma
  linha) e posiciona a divisa em `minX da coluna direita − 2`, impedindo que descrições longas/valores
  da coluna esquerda contaminem as compras da direita. `groupItemsIntoRows()` associa cada item à linha
  candidata mais próxima dentro da tolerância; `detectColumnSplit()` calcula ocupação por largura
  estimada dos itens, não apenas pelo X inicial.
- `extractRowsFromLines()` registra em `skippedLines` (memória local do navegador, nunca no payload)
  toda linha datada que não virou lançamento, com motivo `DATA_SEM_VALOR`, `VALOR_INVALIDO`,
  `POSSIVEL_NOISE`, `LINHA_INCOMPLETA`, `DATA_INVALIDA`, `LIMITE_EXCEDIDO` ou `OUTRO`. Linhas de
  cabeçalho com taxa/unidade (ex.: `30/07/2030 4.200,00/MÊS` em holerite sintético) entram como `POSSIVEL_NOISE`
  não bloqueante; o bloqueio fail-closed por `skippedLines` suspeitas vale para documentos transacionais
  (não holerite/financiamentos).

**Parser monetário estrito e anomalias (`src/lib/import/parse.ts`, `credit-card.ts`,
`bank-statement.ts`, `smart-parse.ts`).** `auditRowAnomalies()` detecta centavos residuais (`",33"`,
`14,`), `R$` residual, dígitos isolados no fim da descrição adjacentes ao valor (excluindo ano válido,
parcela `XX/YY` e loja/unidade numerada óbvia) e ausência de `,XX` (`format === "integer"` ou
`"grouped-integer"`). Qualquer achado marca `amountSuspect: true`, `needsReview: true`,
`reviewKind: "AMOUNT"` e `parseWarnings` objetivos (sem PII). Em `CREDIT_CARD`, toda compra BRL exige
vírgula decimal e inteiro não é aceito silenciosamente; em `BANK_STATEMENT` a ausência de `,XX` também é
sinalizada para revisão. `parsePdfText`/OCR, `parseTabular`, `parseOfx`, `parseCreditCard`,
`buildBankStatementOutput` e `smart-parse` (heurística e resposta IA) propagam esses campos; o wizard
exibe **“A revisar — possível valor fragmentado”** em vermelho com o motivo exato e coloca a linha em
**A revisar** (contador visível). O card expansível **“Linhas ignoradas / não reconhecidas (N)”**
mostra motivo, data e trecho sanitizado localmente, sem enviar o texto ao servidor.

**Metadados da fatura e prova de fechamento em `BigInt` (`credit-card-reconciliation.ts`).**
`parseCreditCard()` passou a separar `declaredInvoiceTotal` (total efetivamente declarado no documento,
ou `null` quando ausente) de `invoiceTotal`, e `chargesAmount` só recebe encargos declarados
explicitamente (`total de encargos`, `encargos (financiamento`, `encargos cobrados`,
`total de juros e encargos`) — nunca o resíduo `total − compras`. `computeCreditCardReconciliation()`
calcula, em centavos `BigInt` via `src/lib/money.ts`:

```text
comprasLiquidas = Σ EXPENSE − Σ REFUND        (TRANSFER e INCOME excluídos)
diferenca       = (comprasLiquidas + encargosDeclarados) − totalDeclarado
```

O resultado é `RECONCILED` quando `|diferença| <= toleranceCents` (tolerância máxima
`RECONCILIATION_MAX_TOLERANCE_CENTS = 1n`, R$ 0,01, para arredondamento de IOF; padrão `1n` pode ser
reduzido a `0n` e é limitado por clamp), `MISMATCH` acima disso e `UNVERIFIABLE` quando não há total
declarado. O wizard recalcula a prova em tempo real a cada edição de valor/tipo/linha e exibe no topo da
pré-visualização o selo **Fatura reconciliada** (verde), **Divergência detectada** (vermelho, com Total
extraído, Total declarado e `Diferença de R$ X,XX`) ou **Total da fatura não verificável** (âmbar); o
badge de cabeçalho deixa de mostrar “dados limpos” nesses casos. O `declaredInvoiceTotal` é aceito em
`importMetadataSchema.creditCard` (`.strict()`).

**Edição inline de valor e tipo (`src/app/(app)/importar/import-wizard.tsx`).** Cada linha sanitizada
guarda em memória `originalAmount`, `originalType`, `manualAmountOverride`, `manualTypeOverride`,
`amountSuspect`, `parseWarnings`, `originalAmountSuspect`, `originalParseWarnings`,
`originalCategorySlug/Name` e `amountReviewed`; nada disso vira texto livre no payload.

- **Valor:** botão de lápis acessível abre `Input` com `Enter` para confirmar e `Escape` para cancelar;
  a validação usa exclusivamente `tryParseMoney()` (`src/lib/money.ts`), aceitando `145,91`,
  `1.234,56`, `R$ 145,91` e `145.91`, rejeitando negativos (o sinal vem do Tipo), zero, vazio, espaços
  internos, formatos ambíguos, não finitos e valores acima do teto de R$ 1.000.000,00 com mensagem
  inline. Enquanto houver erro/edição aberta o envio fica bloqueado. Ao confirmar, `manualAmountOverride`
  é derivado da comparação `BigInt` de centavos com `originalAmount`; a linha exibe o selo **“Valor
  alterado manualmente”**, o detalhe `Original lido: R$ ... → Ajustado: R$ ...`, ação **“Restaurar
  original”** (que restaura valor e eventuais alertas originais) e banner no topo e próximo ao envio:
  *“X lançamento(s) tiveram o valor ajustado manualmente durante a revisão. Confira antes de confirmar o
  envio.”*
- **Tipo:** o badge estático virou `<select>` acessível com os quatro valores do enum
  `TransactionType` (`INCOME`/Entrada `+`, `EXPENSE`/Saída `−`, `TRANSFER`/Transferência `⇄`,
  `REFUND`/Estorno `↩`), estilizado com os tokens semânticos (`money-in`, `money-out`,
  `money-transfer`). A troca atualiza imediatamente sinal/cor via `<AmountValue />`, recalcula resumo e
  prova de fechamento e usa `categoryKindForTransactionType`/`isCategoryKindCompatible`
  (`src/lib/finance/type-change.ts`) para filtrar categorias compatíveis: categoria incompatível é
  ajustada para fallback (`Outras Receitas` para `INCOME`, `Outros` para `EXPENSE`/`REFUND`, ou sem
  categoria) com aviso na própria linha. Exibe **“Tipo alterado manualmente”** e **“Restaurar tipo
  original”**; ao voltar ao tipo original a categoria original é restaurada quando aplicável. `TRANSFER`
  é neutro (`PERSONAL`, `isReimbursable: false`, seletor de categoria desabilitado); `REFUND` abate
  compras na prova e o total do lote exclui transferências/estornos.
- **Modo Discreto:** além de valores atuais/originais e prova de fechamento (`formatMoney`/`formatCurrency`),
  mascara detalhes/tooltips, fragmentos numéricos em `parseWarnings`, trecho de `Linhas ignoradas`,
  dica/exemplos de formato, erro de formato inválido, placeholder/valor do input de edição
  (`type="password"`), tolerância e o valor da diferença no texto do checkbox; warnings ficam como
  `(••••)` e não há `R$ <dígito>` no card de prova.

**Contrato, persistência e fail-closed.** `importRowSchema` (Zod `.strict()`) aceita apenas os novos
booleanos opcionais `manualAmountOverride` e `manualTypeOverride`, além de `type` validado por
`transactionTypeSchema`; `amount` é número estrito, finito, positivo, até `1_000_000`, representável em
centavos (≤ 2 casas decimais, sem coerção de string). Campos de diagnóstico (`originalAmount`,
`originalRawLine`, `parseWarnings`, `skippedLines`, texto bruto do PDF) são rejeitados pelo `.strict()`
e nunca saem do navegador. No `POST /api/import` e `POST /api/import/preview-diff`, `manualAmountOverride`
e `manualTypeOverride` só são enviados quando verdadeiros; o `preview-diff` usa o valor editado no
`cleanFingerprint`/diff. No servidor, `manualTypeOverride: true` ignora `detectReconciliation` e
`row.reconciliationKind`, preservando o tipo escolhido; `createTransaction` e
`replaceImportedTransaction` gravam/restauram as flags em demo e Prisma (`Transaction.manualTypeOverride`
e `Transaction.manualAmountOverride` já existentes desde v1.8/v1.12 — sem nova migração), protegendo
overrides manuais existentes de substituição automática. O `AuditLog import.confirmed` recebe, apenas
quando relevantes, contadores anônimos `manualAmountOverrideCount`, `manualTypeOverrideCount` e
`reconciliationMismatchIgnored` (nunca valores, descrições, linhas ignoradas ou PII). O envio fica
desabilitado enquanto houver valor suspeito não revisado (`amountAlertCount`), erro/edição aberta,
linhas ignoradas suspeitas em documento transacional ou divergência acima da tolerância; nos dois
últimos casos exige o checkbox **“Conferi os valores divergentes e assumo a importação mesmo com
diferença de R$ X,XX”** (ou confirmação equivalente para linhas ignoradas quando não há divergência),
resetado quando status/diferença/linhas mudam. Os selos persistem em `/transacoes` e no Dashboard como
**“Valor ajustado manualmente”** e **“Tipo ajustado manualmente”** (auditoria existente de
`transaction.update`/`import.confirmed` continua sem PII).

### Arquitetura multi-banco em 4 camadas (BANK_STATEMENT)

A seleção é determinística por score de confiança (0..1), com desempate estável e opção de override
manual no seletor **Adaptador / banco** do wizard (`listBankStatementAdapters`). Também é possível
forçar o mapeamento manual (camada 4). O arquivo bruto, o cabeçalho com titular/conta e a comparação
de titularidade permanecem 100% no navegador.

| Camada | Módulo | Escopo |
| --- | --- | --- |
| 1 — Adaptadores dedicados | `itau-bank-statement.ts`, `caixa-bank-statement.ts` | Layouts consolidados de alta precisão; score mínimo 0,55 |
| 2 — Perfis declarativos | `bank-profiles.ts` + `generic-bank-statement.ts` | 17 bancos/instituições por palavras-chave, COMPE (3 dígitos), ISPB (8 dígitos) e `<BANKID>` OFX |
| 3 — Fallback heurístico universal | `generic-bank-statement.ts` | Qualquer banco/layout em PDF (1–2 colunas/OCR), CSV/TSV, Excel/ODS e OFX |
| 4 — Assistente + mapeamento manual | smart-parse sanitizado + controles no wizard | Baixa confiança da camada 3 e layouts tabulares ambíguos |

**Camada 1 — Itaú Uniclass (regressão preservada).** `itau-bank-statement.ts` envolve
`buildBankStatementOutput` (refatoração de `parseBankStatement`, que permanece disponível e idêntico
para regressão). Preserva saldo em conta, limite da conta utilizado/disponível/total, cheque especial,
lançamentos futuros/agendados, encargos/IOF, seguros, assinaturas e débitos automáticos; os
identificadores internos do adaptador (`adapterId`, `profileId`, `bankCode` — usados apenas em memória
no navegador para detecção e token efêmero) e `statementInfo` (`layer: 1`, confiança) não são
renderizados no DOM/RSC nem persistidos: `metadata.bank` recebe somente `parserLayer`, agregados
numéricos, `balanceVerified`/`openingBalance` e `accountId`. A fixture golden sintética em
`tests/bank-statements.test.ts` compara o resultado ao parser legado e garante ausência de
`adapterId`/`profileId`/`bankCode` em `metadata.bank`.

**Camada 1 — CAIXA “Extrato por período”.** `caixa-bank-statement.ts` calcula score por marcadores
(`Extrato por período`, `Alô CAIXA`, `SAC CAIXA`, `Ouvidoria`, `Lançamentos do dia`, `Período dos
lançamentos`, colunas `Data Mov.`/`Histórico/Complemento`/`Favorecido`/`CPF/CNPJ`/`Valor`/`Saldo`,
`Cliente`+`Conta`, `SALDO ANTERIOR`) sem confundir com Itaú. Regras:

- **Cabeçalho em memória:** `Cliente` vira titular dinâmico (nome completo + prefixo de tokens) para
  sanitização e detecção local de transferência própria; `Conta` (formatos novos
  `DDDD/DDDD.DDDDDDDDDDDD-D` e legados `DDDD.DDD.DDDDDDDD-D`, operações CC/Poupança PF/Caixa Fácil) é
  usada só em memória e descartada; `Data`/`Mês`/`Período dos lançamentos` definem a janela temporal e
  a inferência de ano; `CPF` mascarado do cabeçalho, quando presente, apoia a comparação de
  titularidade.
- **Entradas:** tabela estruturada de 7 colunas vinda do PDF textual (`reconstructStatementTable`) ou
  de CSV/planilha com cabeçalho de 7 colunas (`rawTablesToCaixaTable`), ou texto plano/OCR com quebra
  de linhas (descrição/valores que caem na linha seguinte são anexados à última transação).
- **Seções e ruído:** suporta `# Lançamentos do dia` e `# Lançamentos`, `#PESSOAL`, múltiplas páginas
  e cabeçalhos repetidos; ignora `SALDO DIA` (inclusive `0,00 C`), `SALDO ANTERIOR`, cabeçalhos,
  paginação e rodapés institucionais (`Alô CAIXA`, `SAC CAIXA`, `Ouvidoria`, telefones
  `4004 0104`/`0800 725 7474`, atendimento a pessoas com deficiência).
- **Ordem cronológica:** o extrato pode vir com data mais recente no topo e `SALDO DIA` (00:00:00)
  acima das movimentações; as linhas são ordenadas por `data + hora` (estável pelo índice original)
  antes do cálculo dos saldos e do checksum.
- **Colunas e valores:** `Data Mov.` aceita `DD/MM/YYYY-HH:MM:SS`, `DD/MM/YYYY- HH:MM:SS`,
  `DD/MM/YYYY - HH:MM:SS` e horas reconhecidas pelo OCR com separadores variáveis ou sem `:` (ex.:
  `090000`), salvo em ISO `YYYY-MM-DD`; `Valor`/`Saldo` no padrão pt-BR com sufixo `C`
  (crédito/`INCOME`) ou `D` (débito/`EXPENSE`), com ou sem `R$`. O parser é tolerante a ruído de OCR
  nos tokens ancorados no fim da linha: aceita valor/saldo sem separador decimal/milhar e saldo sem
  sufixo `C/D` (ex.: `1100,00 D 2400C` ou `2.500,00 C 3.500,00`), remove separadores `—`/traços
  inseridos entre colunas e ignora fragmentos numéricos de CPF/CNPJ grudados no `Favorecido` na
  comparação de titularidade; `Nr. Doc` é descartado (nunca vira descrição nem telefone). Quando o
  PDF escaneado é lido por OCR, o aviso legado de “PDF sem camada de texto” é descartado e, se não
  houver lançamentos, o wizard prioriza o aviso acionável do adaptador (ex.: nenhum lançamento CAIXA
  reconhecido, OCR indisponível ou baixa confiança/mapeamento manual).
- **Validação contábil local:** `openingBalance` (`SALDO ANTERIOR`) + soma(créditos) − soma(débitos)
  ≈ `closingBalance` com tolerância de **R$ 0,02** (`validateStatementBalance`); divergência gera
  `balanceVerified: false` e o warning não bloqueante `Divergência de saldo no extrato CAIXA: Saldo
  Anterior + Entradas − Saídas difere do Saldo Final em R$ ...` no wizard (nunca bloqueia a importação).
- **Limite de cheque especial:** ausente no documento ⇒ `overdraftLimit: null` (não assume `0`) e o
  warning de limite ausente é suprimido; a sincronização preserva o limite já cadastrado na conta.
- **Descrição limpa:** baseada em `Histórico/Complemento`, sem CPF/CNPJ e sem nome de pessoa física de
  `Favorecido`; nome comercial de `Favorecido` é preservado e sanitizado apenas quando há indício claro
  de pessoa jurídica (`LTDA`, `S.A.`, `S/A`, `ME`, `EPP`, `EIRELI`, `BANCO`, `PREFEITURA`, comércio etc.).
- **Mesma titularidade (self-transfer):** avaliada localmente antes do descarte por nome normalizado
  (sem acentos/caixa/preposições `de/da/do/dos/das/e`), prefixo de 2+ tokens significativos em ordem
  (Favorecido truncado) ou CPF mascarado compatível. Em `PIX`/`TED`/`DOC`/transferência para o próprio
  titular, a linha é pré-classificada como `TRANSFER` (neutro, `isReimbursable: false`) e marcada
  `needsReview: true` (**A revisar** no wizard), sem inflar receitas/despesas; a flag não é enviada.
- **Prestação habitacional:** `DEBITO PRESTACAO HAB` e correlatos inferem `paymentMethod: AUTO_DEBIT`;
  a descrição preserva `PRESTACAO HAB`, permitindo reconciliação com dívida `REAL_ESTATE` existente
  via `detectReconciliation` (`LOAN_INSTALLMENT` quando o valor/nome é compatível, tolerância de 10% no
  valor ou nome do contrato), mantendo as 13 categorias padrão (fallback `outros` ou categoria
  personalizada do usuário via categorizador).

**Camada 2 — Catálogo declarativo (`bank-profiles.ts`).** Cada perfil tipado declara nome, COMPE,
ISPB (quando conhecido), palavras-chave normalizadas, aliases de colunas, estilos de direção
(`sign`, `suffix-cd`, `separate-columns`, `direction-column`), tokens de saldo/ruído, rótulos de
rodapé e ordem cronológica. Cobertura: Banco do Brasil (001), Santander (033), Banrisul (041), Banco
Inter (077), CAIXA (104), BTG Pactual (208), Bradesco/Next (237), Nubank (260), PagBank (290), Mercado
Pago (323), C6 Bank (336), Itaú/Iti (341), PicPay (380), Cora (403), Safra (422), Sicredi (748) e
Sicoob (756). A detecção local usa palavras-chave e códigos COMPE de 3 dígitos, ISPB de 8 dígitos ou
`<BANKID>` de OFX; o motor genérico interpreta o perfil via aliases mesclados sem código específico.
Novos bancos entram apenas com configuração tipada + fixture sintética.

**Camada 3 — Fallback estrutural universal (`generic-bank-statement.ts`).** Quando nenhum dedicado
(score ≥ 0,55) nem perfil (confiança ≥ 0,5) é selecionado, o parser genérico interpreta PDF (1 ou 2
colunas/OCR), CSV/TSV, Excel/ODS e OFX: datas `DD/MM/YYYY`, `DD/MM/YY`, `DD/MM` (ano do período),
`YYYY-MM-DD` com ou sem hora; descrições (`historico`, `descricao`, `lancamento`, `estabelecimento`,
`complemento`, `detalhe`, `memo`, `titulo` etc.); valor único com sinal/parênteses/sufixo `D`/`C` ou
colunas separadas de crédito/débito (+ coluna `Tipo` `D/C`/`E/S` opcional); até 4 linhas de descrição
ancoradas na data; detecção automática de ordem crescente/decrescente (primeira vs. última data);
filtro de ruído (`saldo anterior`, `saldo atual`, `saldo do dia`, `saldo final`, `saldo parcial`,
`sdo cta`, `subtotal`, `a transportar`, `transportado`, `resumo`, `total`, `sac`, `ouvidoria`, `alo`,
`central de atendimento`, `pagina x de y`); validação de saldo por checksum; e score de confiança com
warnings claros quando há baixa confiança (`< 0,55`) ou divergência de saldo — nunca falha em silêncio.

**Camada 4 — Smart-parse sanitizado + mapeamento manual assistido.** No wizard, quando o extrato cai
na camada 3 com confiança `< 0,55` e não houve override de adaptador nem mapeamento manual, o app
envia ao endpoint existente `POST /api/import/smart-parse` apenas uma amostra compacta (cabeçalho +
primeiras linhas, ≤ 80 linhas) já sanitizada por `redactDocumentText` (≤ 30.000 caracteres, dentro do
limite de 32 KB / 500 linhas do servidor); a IA externa só é acionada com `SMART_PARSE_AI_ENABLED=true` + `GEMINI_API_KEY` e recebe até 14.000 caracteres e 200 linhas; sem opt-in ou em falha, o fallback heurístico é mantido imediatamente. Para arquivos tabulares (CSV/TSV/Excel/ODS) com layout
o fallback heurístico é mantido imediatamente. Para arquivos tabulares (CSV/TSV/Excel/ODS) com layout
inédito/ambíguo, o cartão **Mapeamento manual assistido** exibe seletores de coluna de Data, Descrição,
Valor (ou Crédito/Débito), coluna `Tipo D/C` opcional, linha inicial (1-based), inversão de sinal e
aplicação 100% local (`StatementManualMapping` → camada 4, confiança 100% quando há linhas válidas);
os rótulos das colunas são sanitizados antes de aparecer na tela.

### Multi-conta anonimizada, pseudonimização HMAC e demonstrativo consolidado

**Modelo e pseudonimização.** `Account` passa a ser 1:N por usuário com `displayAlias` neutro
(`Conta 01`, `Conta 02`, `Conta 03`... gerado sequencialmente no servidor), `sortOrder`, `isActive`,
`openingBalance`, `lastStatementDate`, `lastBalanceVerified`, `accountFingerprintHash` e
`fingerprintKeyVersion`. `Transaction` recebe `accountId` e `transferGroupId`; `ImportBatch` recebe
`accountId`. O fingerprint nunca é SHA-256 simples de `bankCode`/3 dígitos (reversível por dicionário):
é `HMAC-SHA256(ACCOUNT_HASH_PEPPER, userId + ":" + normalizedKey)` (hex), calculado em
`src/lib/accounts/privacy.ts` com `ACCOUNT_HASH_PEPPER` de pelo menos 32 bytes, **obrigatório em
produção** (fail-closed no boot via `assertProductionSecrets` e erro controlado
`503 ACCOUNT_PEPPER_UNAVAILABLE` nas rotas de conta/importação); em dev/demo local usa-se a chave
efêmera documentada `DEV_ACCOUNT_HASH_PEPPER`. A versão da chave fica em `fingerprintKeyVersion` para
rotação futura. Aliases editáveis são validados em `src/lib/accounts/alias.ts`: bloqueiam nomes/
termos de instituições (`Itaú`, `CAIXA`, `Nubank`, `Bradesco`, `Santander` etc.), CPF/CNPJ, fórmulas,
URLs e sequências de 5+ dígitos. A rotina `npm run import:clean-metadata`
(`scripts/sanitize-import-metadata.ts`) remove `bankCode`/`profileId`/`adapterId` de lotes legados de
forma idempotente, preservando `balanceVerified`/`openingBalance`; leitura (`getLatestImportSummary`) e
`GET /api/account` também redigem esses campos.

**Resolução e desambiguação na importação.** `resolveImportAccount(userId, input)` em
`src/lib/repository.ts` resolve a conta alvo de `BANK_STATEMENT` nesta ordem: seleção explícita do
wizard (`targetAccount` `EXISTING`/`NEW`), `metadata.bank.accountId`, correspondência por HMAC do token
efêmero `accountMatchKey` (conta ativa), ou fallback legado para a conta primária ativa (ou criação de
`Conta 01`). Contas inexistentes/de outro usuário retornam `422 ACCOUNT_NOT_FOUND`; contas arquivadas
retornam `422 ACCOUNT_INACTIVE`. O wizard sempre exige uma escolha explícita quando não há
correspondência confiável: pré-seleciona a conta casada com opção de troca ou exige **“Associar à conta
existente (Conta 01...)”** / **“Criar nova conta anonimizada (Conta 02...)”**, exibindo o aviso
*“Este extrato atualizará apenas o saldo da Conta 01/02...”*. O token `accountMatchKey` existe somente
em memória na requisição, não é persistido nem logado, e o nome original do arquivo não é exibido no
DOM. Nenhum ponto da UI, RSC, APIs, erros, `AuditLog` ou exportações expõe nome, sigla, COMPE/ISPB,
logotipo ou cor de banco; `statementInfo` interno nunca é renderizado.

**Sincronização isolada por conta (`syncEntitiesFromImport`).** Para `BANK_STATEMENT`, atualiza
`balance`, `openingBalance`, `lastStatementDate` (data de corte derivada da maior data das linhas) e
`lastBalanceVerified` **somente** da `Account` alvo (`accountId`). `overdraftLimit` só é sobrescrito
quando o extrato informa valor numérico positivo explícito; `null`/ausente preserva o limite atual.
Se a data de corte recebida for mais antiga que `lastStatementDate` já salvo (importação retroativa),
`retroactiveStatement=true` e o saldo/abertura/data/checksum atuais **não** são sobrescritos — apenas
as transações são gravadas e os snapshots históricos recalculados. Transações de cartão/holerite
permanecem isoladas (`accountId` nulo).

**Fórmulas consolidadas e alerta de defasagem.** O resumo do topo da aba **Conta corrente** e o objeto
`consolidated` de `GET /api/accounts` consideram apenas contas ativas (`src/lib/accounts/consolidated.ts`):

- **Saldo Consolidado (Soma das Contas):** `Σ balance` das contas ativas.
- **Total de Saldos Positivos:** `Σ balance` onde `balance > 0`.
- **Uso Total de Cheque Especial:** `Σ |balance|` onde `balance < 0` — **jamais** abate saldo positivo
  de outra conta para mascarar cheque especial em uso.
- **Limite Total de Cheque Especial:** `Σ overdraftLimit` onde `overdraftLimit > 0`.
- **Limite Disponível Total:** `Σ max(0, overdraftLimit + min(0, balance))`, calculado individualmente
  por conta (ex.: `5.000,00 − 1.500,00 = 3.500,00`; saldo positivo de conta sem limite não compensa
  outra conta).

O card **“Demonstrativo Consolidado por Conta (Anonimizado)”** lista as contas ativas apenas por
`displayAlias` com colunas Conta | Data de corte | Checksum (`Verificado` / `Verificar`) | Saldo atual |
Cheque especial usado | Limite disponível | `% da liquidez / dívida de conta` e rodapé fixo
`TOTAL CONSOLIDADO` batendo centavo a centavo com os cards superiores. Quando as contas ativas têm
`lastStatementDate` divergentes (> 3 dias ou meses distintos, ou conta sem corte), exibe alerta âmbar:
*“Saldos com datas de corte distintas — a soma combina posições de datas diferentes”*. Em competência
retroativa (`?month=YYYY-MM`), o saldo histórico é calculado individualmente por conta com
`accumulatedBalanceUntil` sobre as transações daquela conta (transações legadas sem `accountId` são
atribuídas à conta primária), somado no consolidado e sinalizando contas sem movimentação/extrato até o
período. O filtro `?account=all|<id>` (em `BankPeriodFilter`) alterna entre **Todas as contas
(Consolidado)** e uma conta específica, filtrando o demonstrativo, o período e a URL de forma
sincronizada. A exportação CSV do demonstrativo usa `buildSafeCsv` (`CWE-1236`) e a impressão/PDF não
contêm nome de banco; ambas auditam `privacy.report_exported` via `POST /api/insights/export-audit`
com `chartId: "accountsConsolidated"` (sem valores no log). Os valores monetários usam
`<AmountValue />`/`<PrivacyTemplate />`/`usePrivacy().formatShare`, compatíveis com o
`PrivacyShieldBar` (Modo Discreto `Ctrl/Cmd+Shift+H` mascara DOM, `aria-label`, `title` e exportação
visual) e com o modo Índice Base 100 do Laboratório Visual.

**Drill-down interativo dos cards (Drawer lateral, v1.9).** A aba **Conta corrente** ganhou um
detalhamento sob demanda sem criar novo endpoint: `page.tsx` (RSC) monta o dataset com
`buildDashboardDrilldown({ report, transactions: data.periodTransactions, categories, periodLabel,
isRetroactive })` e o entrega ao `DashboardDrilldownProvider` (client). Cards, demonstrativo e Drawers
consomem os mesmos totais em centavos inteiros (`DashboardDrilldownTotals`), eliminando divergência de
arredondamento; `summarizeTransactions` (`periods.ts`) também soma em centavos.

- **Chaves e URL:** `DASHBOARD_DRILLDOWN_KEYS` = `saldo-consolidado`, `saldos-positivos`,
  `cheque-especial`, `entradas`, `saidas`, `limite-total`, `limite-disponivel`, `resultado-periodo`
  (`dashboardDrilldownKeySchema`/`dashboardDrilldownQuerySchema` `.strict()`). O Drawer ativo é
  refletido em `?detalhe=` via `URLSearchParams` + `history.replaceState`, preservando `account`,
  `month`, `range`, `days`, `view` e `statement`; valores desconhecidos são ignorados; deep link,
  refresh e `popstate` sincronizam o estado. `BankPeriodFilter` lê o `?detalhe=` vivo no `go()` (com
  fallback no parâmetro do servidor) para não perder o Drawer ao trocar mês/intervalo/conta, e remove
  `detalhe` ao alternar de aba.
- **Cards clicáveis:** cada indicador é um `<button>` nativo com `cursor-pointer`, hover/focus-visible
  claro/escuro, ícone discreto de expansão (`PanelRightOpen`), tooltip localizado
  (`dashboard.drilldown.cardTooltip`), `aria-haspopup="dialog"`, `aria-expanded` e `aria-label`
  traduzido sem valores monetários (seguro no Modo Discreto). `Enter`/`Space` abrem pelo comportamento
  nativo do botão. O 8º card **Resultado do Período** (`Total de Entradas − Total de Saídas`) exibe MoM
  somente quando `periodComparison.hasPreviousData` é real (`buildResultComparison` +
  `PrivacyDeltaText`).
- **Drawer (`src/components/ui/drawer.tsx`):** painel direito 520–580 px no desktop (`sm`→`xl`) e tela
  cheia no mobile com `env(safe-area-inset-top/bottom)`, `role="dialog"`, `aria-modal="true"`,
  `aria-label`/`aria-labelledby` traduzidos sem valores, foco inicial no botão X, focus trap
  `Tab`/`Shift+Tab`, fechamento por `X`, overlay e `Esc`, bloqueio de scroll do body, restauração do
  foco ao card de origem, animação `drawer-in` desligada em `prefers-reduced-motion` e `print-hide`.
  Cabeçalho com **Anterior / Próximo** na ordem fechada (sem fechar o painel) e posição `N de 8`.
  Na troca de indicador, skeleton com `aria-busy`; falhas de renderização caem em error boundary com
  **Tentar novamente**; falhas de exportação mostram alerta com retry; estados vazios são explícitos.
- **Conteúdo por indicador:** (A) **Saldo consolidado** — total, nº de contas ativas, corte mais
  recente, prova matemática `Total de Saldos Positivos + (− Uso Total de Cheque Especial) = Saldo
  Consolidado`, alerta âmbar de Checksum `lastBalanceVerified === false` (`Checksum pendente`), alerta
  de datas de corte divergentes, nota retroativa, tabela por conta com `displayAlias`, corte, Checksum
  (`Verificado`/`Verificar`), `<AmountValue />`, classificação `LIQUIDEZ`/`DÍVIDA`, `%` via
  `usePrivacy().formatShare`, barra proporcional e atalho `?account=<id>` (além do clique que destaca a
  linha); (B) **Saldos positivos** — `Σ balance > 0`, nota de que não abate cheque especial de outras
  contas, lista com barra `%` e bloco recolhível de exclusões (zeradas/negativas) ou vazio
  *“Nenhuma conta com saldo positivo na data de corte”*; (C) **Cheque especial** — `Σ |balance|` com
  `balance < 0` sem abatimento cruzado, barra consolidada de uso frente ao Limite Total, tabela por
  conta (`overdraftLimit`, `usedOverdraft`, `availableOverdraft = max(0, limite + min(0, saldo))`,
  `%`/mini barra individual), bloco de exclusões (não usa/sem limite informado), vazio *“Nenhuma conta
  utilizando cheque especial neste período”* e nenhuma taxa/juros/IOF inventados; (D) **Entradas** —
  total, quantidade, subtotais por conta, distribuição proporcional por categoria (preservando
  `Category.color`) e por conta, filtros de conta/categoria, busca normalizada por descrição
  sanitizada, ordenação data/valor asc/desc, tabela com data, descrição, conta, categoria,
  `paymentMethod` (9 enums), escopo (`scope.ts`), badges de conciliação (`reconciliation-display.ts`)
  e valor verde; (E) **Saídas** — total, **A receber (reembolsos)** (`EXPENSE` + `PROFESSIONAL` +
  `PENDING`) e **Custo Líquido Real** (`Total − A receber`), abas **Todas | Próprias | Reembolsáveis |
  A receber**, mesmos filtros/resumos e tabela com status/escopo (`Própria`, `A receber`,
  `Reembolsada`, `Rejeitada`); (G/H) **Limite total** e **Limite disponível** por conta com
  `overdraftLimit`/`usedOverdraft`/`availableOverdraft` (fórmula individual explícita) e exclusões sem
  limite; (Resultado) prova `Entradas − Saídas = Resultado`, composição com atalhos para Entradas/Saídas
  e comparativo MoM apenas com histórico real. Em (D)/(E), `TRANSFER`/`REFUND` (incluindo pares
  cross-account com `transferGroupId`, fatura conciliada e adiantamento/salário conciliado) nunca entram
  nas somas: ficam num toggle informativo *“Transferências e estornos neutros — fora da soma”* com
  badges de conciliação, motivo e selo `manualTypeOverride` (“Tipo ajustado manualmente”).
- **Destaque na tabela:** clicar numa conta no Drawer chama `highlightAccount` no provider: localiza a
  linha `consolidated-account-row-${index}` do demonstrativo, rola até ela (`scrollIntoView`, respeitando
  `prefers-reduced-motion`), foca a linha (`tabIndex={-1}`) e aplica `data-highlighted="true"` +
  `bg-primary/10` por 2,6 s. No desktop o Drawer permanece aberto; em viewport `< 768px` ele fecha antes
  de rolar (o overlay cobria a tabela).
- **CSV + auditoria:** o botão **Exportar CSV** do Drawer (testid `drilldown-export-csv`) envia
  `POST /api/insights/export-audit` com `{ chartId: "accountsConsolidated", format: "CSV",
  anonymizedIndex: false }` (schema Zod `.strict()` já existente; `AuditLog` sem valores/descrições/PII)
  e baixa o CSV do indicador ativo gerado por `buildDashboardDrilldownCsv` → `buildSafeCsv` (BOM UTF-8,
  delimitador `;`, neutralização anti-fórmula `CWE-1236` em todas as células textuais, sem nome de
  banco/COMPE/ISPB/fingerprint). O nome do arquivo é estático (`detalhamento-<chave>.csv` ou
  `dashboard-drilldown-<chave>.csv` em en-US).
- **Modo Discreto e LGPD:** todo valor monetário usa `<AmountValue />`/`<PrivateMoney>`, percentuais usam
  `usePrivacy().formatShare`, e o componente `ShareBar` remove `width`/`style` e usa
  `privacy.maskedLabel` como `aria-label` quando mascarado — sem percentual real em atributos, `title`
  ou `aria-label`. O DTO `DrilldownTransactionRow` exclui `notes`, `statementId`, `payslipId`,
  `transferGroupId` (exposto só como booleano `crossAccountTransfer`), `merchant`, `cleanFingerprint` e
  descrições passam por `sanitizeDescription` (PII removida, limite 120). Os testes Vitest
  (`tests/dashboard-drilldown.test.ts`, 12 casos) cobrem centavos/fórmulas, exclusões, neutros,
  retroativo via `accumulatedBalanceUntil`, MoM real, CSV CWE-1236/zero-leak, Zod `.strict()` e paridade
  i18n; os 3 cenários Playwright (`e2e/dashboard-drilldown.spec.ts`) cobrem PT/EN, teclado, focus trap,
  URL/`?month=`/`?account=`, filtros, CSV auditado, destaque desktop/mobile e Modo Discreto em
  DOM/`aria-label`/`title`/barras.

**Reconciliação cross-account.** `findCrossAccountTransferPairs` (`src/lib/import/reconcile.ts`) e
`reconcileCrossAccountTransfers(userId, options?)` (`src/lib/repository.ts`, executada automaticamente
após importações e em `POST /api/transactions/reconcile`) cruzam saídas `EXPENSE` com `paymentMethod`
`PIX`/`TED_DOC` de uma conta A com entradas `INCOME` `PIX`/`TED_DOC` de outra conta B ≠ A do mesmo
usuário, mesmo valor exato (tolerância R$ 0,00, comparação em centavos) e data a até ±1 dia. Regras de
segurança (reforçadas na v1.8): ambas as pontas precisam de `accountId` não vazio e **distinto** — o
par nunca casa duas transações da mesma conta/extrato nem transações sem conta comprovada; só
correspondências únicas e não ambíguas (cada ponta com exatamente um candidato) convertem **ambas as
pontas** em `TRANSFER` (`PERSONAL`, `isReimbursable: false`, `NONE`) com o mesmo `transferGroupId`,
anotação neutra *“Transferência entre contas próprias (neutra)”* e badge **“Transferência entre contas
próprias”** (`reconciliation-display.ts`); lançamentos com `manualTypeOverride` são ignorados pelas
reconciliações automáticas. Os `MonthlySnapshot` são reconstruídos e não há duplicação de
receitas/despesas. Um par entrada+saída PIX do mesmo valor/data na mesma conta (ex.: R$ 2.000,00 em
07/12/2026) permanece `INCOME`/`EXPENSE` e não vira `TRANSFER`. As reconciliações existentes Extrato
↔ Fatura e Holerite ↔ Extrato permanecem inalteradas, mas também respeitam `manualTypeOverride`.

**APIs de contas.** `GET /api/accounts` retorna somente
`{ accounts: [{ id, displayAlias, sortOrder, isActive, balance, overdraftLimit, usedOverdraft,
availableOverdraft, openingBalance, lastStatementDate, lastBalanceVerified }], consolidated }` (zero
nome/kind/hash/banco/COMPE/ISPB/perfil/adaptador). `PATCH /api/accounts/[id]` aceita apenas
`{ displayAlias?, sortOrder?, isActive? }` em Zod `.strict()` (com validação de alias neutro), exige
`guardRequest` + `requireApiUser`, aplica escopo por `userId` (404 anti-IDOR), audita
`account.updated` com `{ accountId, changedFields }` (sem valores monetários ou nomes de banco) e
revalida os paths financeiros. `POST /api/accounts/resolve` recebe `{ accountMatchKey }` efêmero e
retorna apenas `{ accountId: string | null }`.

### Detecção de documentos já importados, diff e substituição assistida (v1.7)

**Identidade do documento (Nível 1).** `src/lib/import/content-hash.ts` calcula no navegador o
`contentHash` SHA-256 hex (64 caracteres) via WebCrypto (`crypto.subtle.digest`): sobre os bytes locais
do arquivo (`Blob.arrayBuffer()`, sem upload) ou sobre uma string normalizada (Unicode NFC e
`\r\n`/`\r` → `\n`) em modo texto. O arquivo bruto e o nome nunca saem do dispositivo; apenas o digest
opaco segue como campo opcional `contentHash` (Zod `^[0-9a-f]{64}$`). No servidor, `POST /api/import`
persiste o hash em `ImportBatch.contentHash` (migração idempotente
`20261224000000_import_diff_detection` cria a coluna e o índice `(userId, documentType, contentHash)`) e o
`preview-diff` consulta o lote mais recente do próprio usuário com o mesmo `(documentType,
contentHash)` — em `BANK_STATEMENT`, exigindo também o mesmo `accountId` resolvido (conta existente; em
conta nova `mode: "NEW"` não há hash prévio nem correlação até a criação). Quando o hash coincide, o
documento recebe o aviso “Documento idêntico já importado em [data]” (`documentAlreadyImported: true`,
`previousImportAt`).

**Motor puro de correlação e diff (Nível 2).** `src/lib/import/diff.ts` (sem I/O, sem banco, sem PII)
compara as linhas novas — sanitizadas no cliente e **re-sanitizadas no servidor** — com os lançamentos
existentes correlacionáveis e classifica cada linha em:

- `UNCHANGED` — mesmo lançamento correlacionado sem divergência de origem (mesmo `cleanFingerprint`,
  data, valor, descrição limpa, parcelas e forma de pagamento), ignorado automaticamente;
- `DIFF_FOUND` — mesmo lançamento correlacionado com divergência em `date`, `amount`, `description`,
  `installmentCurrent`, `installmentTotal`, `paymentMethod` ou, em financiamento, nos campos de
  contrato (`payoffBalance`, `onTimeBalance`, `installment`, `totalInstallments`, `paidInstallments`,
  `system`, `cetMonthly`, `cetAnnual`);
- `NEW` — sem correspondência, inserido normalmente.

O pareamento é **global e guloso, determinístico e 1-para-1 por ocorrência** (`pairOneToOne`): cada
linha nova e cada lançamento existente são usados no máximo uma vez, com desempate por ordem de
ocorrência (índice novo, depois índice existente). Duas compras legítimas idênticas no mesmo dia são
pareadas com dois lançamentos distintos (duas `UNCHANGED`), e uma terceira gera `NEW` — a deduplicação
local `seen` do wizard foi removida para não colapsar ocorrências legítimas. A similaridade de
descrições (`descriptionSimilarity`) é determinística: igualdade normalizada (`NFD`, sem acentos,
minúsculas, alfanumérico), contenção (≥ 4 caracteres → ≥ 0,80), Dice de bigramas e Jaccard de tokens,
com limiar `DESCRIPTION_SIMILAR_THRESHOLD = 0.72`; valores são comparados em centavos (`amountsEqual`)
e a janela de data é `DATE_WINDOW_DAYS = 2`.

Regras específicas por tipo (`correlateImportItems`):

| Tipo | Universo de existentes | Regra de correlação |
| --- | --- | --- |
| `BANK_STATEMENT` | Transações da conta alvo (`accountId`), excluindo `paymentMethod` `CREDIT_CARD`/`PAYROLL` | Mesma data + descrição normalizada similar (com ou sem ajuste de valor); ou janela de ±2 dias + valor exato (cobre ajuste de data). |
| `CREDIT_CARD` | Transações `CREDIT_CARD` do ciclo/fatura (`referenceMonth`, `statementId` ou janela `openingDate`–`closingDate`) | Mesmo ciclo + estabelecimento/descrição similar e **mesma parcela** (`installmentCurrent`/`installmentTotal`) — parcela diferente nunca correlaciona. |
| `PAYSLIP` | Transações vinculadas ao `Payslip` existente de `(referenceMonth, kind)` | Código da rubrica (`^\d{4}`) e competência/tipo; descrição idêntica normalizada como fallback. Rubrica provisória sobre definitivo existente recebe `provisionalBlocked` (ver abaixo). |
| `FINANCING_VEHICLE` / `FINANCING_REAL_ESTATE` | Transação de financiamento do usuário | Regra genérica por data/valor/descrição; o contrato é correlacionado por `FinancingMetadata.externalRef` (hash opaco `^c[0-9a-f]{16}$` extraído localmente por `extractFinancingContractRef`/`digitsContractRef` e persistido em `Debt.externalRef`), com fallback apenas quando existe uma única dívida ativa do mesmo tipo (`VEHICLE`/`REAL_ESTATE`), ou vínculo explícito `contracts[].debtId`. |
| `OTHER_EXPENSE` | Transações sem `accountId`/`statementId`/`payslipId` (exceto cartão/folha) | Data/±2 dias + descrição normalizada e valor (regra genérica `correlateLooseItems`). |

Cada item do diff carrega `rowIndex`, `status`, `existingTransactionId`, `expectedUpdatedAt`,
`before`/`after` (snapshots públicos: `date`, `occurredAt`, `description`, `amount`,
`cleanFingerprint`, parcelas, `paymentMethod` e campos de contrato quando aplicável), `diffFields`,
`preservesManualEdits` (categoria/escopo/status divergentes da inferência automática atual — curadoria
manual), `affectsReconciliation` (`TRANSFER` ou vínculo `statementId`/`payslipId`/`transferGroupId`),
`affectsRefundPocket` + `refundPocketImpact` (`previousAmount`, `newAmount`, `delta`,
`currentPocketBalance`, `projectedPocketBalance`) e `provisionalBlocked`. O status do documento
(`resolveImportDocumentStatus`) é `DOCUMENT_WITH_DIFFS` quando há qualquer item `DIFF_FOUND` ou
diferença de metadados; `IDENTICAL_DOCUMENT` quando o hash confere ou há 0 novos e nenhum diff;
`NEW_DOCUMENT` caso contrário. `allUnchangedNoMetadata` indica 100% idêntico sem diff de metadados.

**Diff de metadados do cabeçalho.** `makeMetadataDiffEntry` compara valores numéricos/booleanos/texto
com tolerância (dinheiro em centavos, taxas com 6 casas) e **ignora `after` nulo, ausente, vazio ou
não finito** — um campo não informado no documento nunca sobrescreve o valor salvo (ex.:
`overdraftLimit: null` preserva o limite atual). Campos comparados: banco (`closingBalance` × saldo da
conta, `openingBalance`, `overdraftLimit` só quando > 0, `balanceVerified`); cartão (`invoiceTotal`,
`chargesAmount`, `totalPurchasesAmount`, `futureCommitted`,
`creditLimitTotal`/`creditLimit`/`creditLimitUsed`/`creditLimitAvailable`); holerite (`isProvisional`,
`grossTotal`, `deductionsTotal`, `netTotal`, FGTS do mês/13º, bases FGTS/INSS/IR e totais
INSS/IRRF/consignado); financiamento (os 8 campos do contrato, também anexados ao item principal como
diff de contrato sintético quando a transação não diverge); outras despesas (`total`, `boletos`,
`receipts`). O usuário escolhe atualizar (`replaceDocumentMetadata: true`, default retrocompatível) ou
manter os metadados atuais (`false`), e a importação retroativa de extrato continua sem sobrescrever
saldo/abertura/data/checksum atuais.

**Substituição segura (`replaceImportedTransaction`).** No `POST /api/import`, cada resolução
`DIFF_FOUND` é `KEEP_EXISTING` (default seguro), `REPLACE` ou `CREATE_NEW`. `REPLACE` executa em
`prisma.$transaction` com `SELECT ... FOR UPDATE` no lançamento e:

- atualiza apenas os campos de origem `occurredAt`, `amount`, `description`, `cleanFingerprint`,
  `installmentCurrent`, `installmentTotal` e `paymentMethod`;
- persiste os overrides manuais do preview: `manualAmountOverride: true` mantém o indicador mesmo com
  valor igual/alterado; sem flag explícita, valor diferente do documento limpa o indicador e valor igual
  preserva o existente (lançamento `MANUAL` nunca recebe o selo). `manualTypeOverride: true` do preview
  grava a flag e aplica `type`/curadoria quando o lançamento existente não tem override manual
  (`!existing.manualTypeOverride`); override manual preexistente continua protegido e nunca é revertido;
- preserva `categoryId`, `merchant`, `scope`, `isReimbursable`, `reimbursementStatus` e a conciliação
  (`TRANSFER`, `statementId`, `payslipId`, `transferGroupId`) — `overwriteManualFields: true` (ou
  `manualTypeOverride: true` vindo do preview) permite reaplicar categoria/estabelecimento/escopo/status
  inferidos sem override manual existente, mas nunca altera `type` de ponta conciliada nem o
  escopo/status de despesa profissional já recebida;
- valida `expectedUpdatedAt` (optimistic locking) → `409 IMPORT_CONFLICT` com `reason`
  `EXPECTED_UPDATED_AT_MISMATCH`; `existingTransactionId` divergente do conflito correlacionado →
  `409 IMPORT_CONFLICT` (`EXISTING_TRANSACTION_MISMATCH`/`NOT_FOUND`) sem mutação; `provisionalBlocked`
  com ação ≠ `KEEP_EXISTING` → `409 PROVISIONAL_BLOCKED`; linha inexistente/duplicada na resolução →
  `422 VALIDATION_ERROR`/`409 IMPORT_CONFLICT`;
- se o lançamento é despesa `EXPENSE` de escopo `PROFESSIONAL` com `reimbursementStatus: "RECEIVED"` e
  o valor muda, exige `confirmReversePocket: true`; sem confirmação → `409
  CONFIRM_REVERSE_POCKET_REQUIRED` com o impacto (`previousAmount`, `newAmount`, `delta`,
  `currentPocketBalance`, `projectedPocketBalance`) e nada é alterado. Com a confirmação, o
  `RefundPocket` é ajustado na mesma transação pelo delta (`GREATEST(0, balance - delta)`), com lock de
  linha; o status `RECEIVED` e o escopo `PROFESSIONAL` permanecem.

A pré-validação percorre todas as resoluções antes de qualquer mutação (sem efeitos parciais em caso
de conflito). O preview é sempre **recalculado no servidor** a partir do payload re-sanitizado — o
servidor nunca confia no `before`/`after` do cliente. Após aplicar as resoluções, a rota reexecuta
`syncEntitiesFromImport` (com `updateMetadata: false` quando o usuário recusou metadados, pulando
conta/recorrências/dívidas/cartão), `reconcileExistingUserDuplicates`, `reconcilePayslipBankTransactions`,
`reconcileCrossAccountTransfers`, `rebuildMonthlySnapshots` (quando houve mudança) e
`revalidateFinancialPaths()`.

**Holerite estruturado no diff.** O merge de rubricas é feito por código: `KEEP_EXISTING` mantém a
rubrica salva; `REPLACE` grava a rubrica do documento; `CREATE_NEW` mantém a existente e adiciona a
nova. Um holerite provisório sobre definitivo existente da mesma `(referenceMonth, kind)` tem
`provisionalBlocked: true`, é ignorado por padrão (`keptDefinitive`, comportamento legado) e rejeita
`REPLACE`/`CREATE_NEW` com `409 PROVISIONAL_BLOCKED`. No sentido inverso (definitivo sobre provisório),
o definitivo substitui o provisório por padrão — inclusive rubricas divergentes, que aparecem como
`DIFF_FOUND` com `isProvisional: true → false` no `metadataDiff` e ação padrão `REPLACE` no wizard;
no servidor, resoluções ausentes nesse upgrade equivalem a `REPLACE` (`defaultResolutionForDiffItem`,
em `src/lib/import/diff-resolution.ts` — módulo client-safe separado de `diff.ts` porque este usa
`node:crypto` para os fingerprints no servidor e não pode entrar no bundle do navegador).
`REPLACE` com `replaceDocumentMetadata: false` troca a rubrica mas preserva totais, bases, FGTS,
consignados e loans salvos no `Payslip`. No primeiro import, `createdCount` usa
`payslipResult.imported`; no upgrade provisório → definitivo, as rubricas contam como `replaced`.

**API, limites e auditoria.** `POST /api/import/preview-diff` é estritamente read-only (não cria conta,
não vincula fingerprint, não provisiona categorias/cofre, não persiste lote), usa `guardRequest` +
`requireApiUser`, `readJsonLimited`
(2 MB / 5.000 linhas → `413 PAYLOAD_TOO_LARGE`/`400`), Zod `.strict()` (`importPreviewDiffSchema`, sem
`resolutions`), rate limit 30/5 min por usuário (`429 RATE_LIMITED` com `Retry-After`) e devolve
`{ ok, documentStatus, previousImportAt, documentAlreadyImported, metadataDiff, hasMetadataDiff,
counts, items, allUnchangedNoMetadata, targetAccount, targetAccountIsNew }` — sem `userId`,
`contractRef`/`externalRef`, nome de banco, `bankCode`/`profileId`/`adapterId`, hash de conta ou PII.
A conta é resolvida por `resolvePreviewImportAccount` sem efeitos colaterais (token efêmero
`accountMatchKey` só em memória). `POST /api/import` mantém o rate limit 10/5 min por usuário, aceita
`contentHash`, `resolutions`, `replaceDocumentMetadata` e `confirmReversePocket` em
`importBatchSchema.strict()`, grava `ImportBatch.contentHash` e audita `import.confirmed` com
`{ documentAlreadyImported, skippedIdenticalCount, replacedCount, keptCount, createdCount,
replacedMetadata }` e, quando relevantes, os contadores anônimos `manualAmountOverrideCount`,
`manualTypeOverrideCount` e `reconciliationMismatchIgnored` (números/booleanos, nunca descrições,
valores, linhas ignoradas, IDs ou PII). A resposta inclui
`documentStatus`, `documentAlreadyImported`, `previousImportAt`, `skippedIdenticalCount`,
`replacedCount`, `keptCount`, `createdCount` e `replacedMetadata`.

**Wizard `/importar` e Modo Discreto.** O `contentHash` é calculado em `processFile` antes do parse; o
payload sanitizado é memoizado (`importBasePayload`) e compartilhado entre preview e envio. O efeito de
preview chama `/api/import/preview-diff` somente quando há metadados, linhas e hash e, em
`BANK_STATEMENT`, após a seleção de conta (trocar a conta refaz a chamada); mudanças de
categoria/escopo não refazem a chamada (`previewRequestKey` usa apenas campos de origem). O painel
`import-diff-review-panel.tsx` exibe o banner de status (com data da importação anterior quando
idêntico), os contadores no formato `X novos · Y idênticos (ignorados) · Z com diferenças`, o alerta de
metadados com escolha `Atualizar metadados`/`Manter metadados atuais`, o painel **Revisar diferenças
encontradas** lado a lado **Atual no sistema × Novo no arquivo** com delta via `<AmountValue />`, selos
de curadoria/conciliação/cofre/provisório, ações por linha (`Manter atual` padrão, `Substituir`,
`Importar como novo`) e em lote (`Manter todos os atuais`/`Substituir todos`), além do alerta de
impacto no cofre com checkbox de confirmação obrigatório. Com 100% idêntico sem diff de metadados, o
envio fica desabilitado e o painel exibe o aviso com link para o Dashboard. O payload final envia
`resolutions` de todos os `DIFF_FOUND` (com `existingTransactionId`/`expectedUpdatedAt` em `REPLACE`),
`replaceDocumentMetadata` e `confirmReversePocket` quando aplicável; `409 IMPORT_CONFLICT` dispara nova
consulta de preview. O Modo Discreto (`Ctrl/Cmd+Shift+H`) mascara `before`, `after` e o delta via
`<AmountValue />`/`PrivacyShieldBar` no DOM e no SSR, e todas as strings usam i18n pt-BR/en-US com
paridade estrita (`import.diff.*` e `import.diff.field.*`). O componente `ImportDiffReviewPanel`
continua client-safe e não renderiza `userId`, banco ou PII. A pré-visualização sanitizada compartilha
o mesmo `importBasePayload` com `POST /api/import` e `POST /api/import/preview-diff`: edições inline de
valor/tipo entram em `rows[].amount`/`rows[].type` (e nas flags `manualAmountOverride`/
`manualTypeOverride` quando verdadeiras), alteram `previewRequestKey` e o `cleanFingerprint` do diff,
e disparam novo preview read-only; a prova de fechamento e os resumos são recalculados localmente a
cada alteração/restauração de linha.

**Migração e retrocompatibilidade.** `prisma/migrations/20261224000000_import_diff_detection/migration.sql`
é idempotente (`ALTER TABLE "ImportBatch" ADD COLUMN IF NOT EXISTS "contentHash" TEXT` +
`CREATE INDEX IF NOT EXISTS "ImportBatch_userId_documentType_contentHash_idx"`). Chamadas legadas de
`POST /api/import` sem `contentHash`/`resolutions` mantêm o comportamento anterior: o preview é
recalculado no servidor, `KEEP_EXISTING` é o default (exceto upgrade de holerite provisório →
definitivo, que substitui por padrão) e `replaceDocumentMetadata` default é `true`. Lotes antigos sem
`contentHash` continuam válidos e participam da correlação do Nível 2.

## 8. Categorização automática

`categorize(input)` (`src/lib/categorizer.ts`) recebe `description`, `amount`, `merchantRules`,
`categories` (pool do usuário, com `kind` e `keywords`) e `type` (`INCOME` vs. `EXPENSE`/`REFUND`).

1. Normaliza a descrição (sem acentos, minúscula) e define o fluxo: `INCOME` considera apenas
   categorias `kind === "INCOME"`; `EXPENSE`, `REFUND` ou ausente consideram apenas categorias
   `kind !== "INCOME"`.
2. Consulta `MerchantRule` do usuário (prioridade máxima), **desde que a categoria da regra seja
   compatível com o fluxo** — regras de saída são ignoradas em receitas e regras de receita são
   ignoradas em despesas.
3. Aplica as **palavras-chave personalizadas** das categorias customizadas (`isDefault: false`) do
   usuário, com prioridade logo após o `MerchantRule` e antes do dicionário padrão (ex.: uma categoria
   "Educação e Cursos" com `udemy, alura` vence termos genéricos; uma categoria com `amazon` vence
   "Compras e Outros").
4. Aplica o dicionário de `DEFAULT_CATEGORIES` (13 categorias padrão, incluindo **Outras Receitas** —
   `slug: "outras-receitas"`, `kind: "INCOME"`, cor `#10b981` — e **Outros** — `slug: "outros"`,
   `kind: "EXPENSE"`, cor `#94a3b8`). Categorias padrão antigas sem `keywords` recebem backfill do
   dicionário embutido (`resolvePool`, `ensureDefaultCategories` e migração). Empates de pontuação são
   resolvidos pela palavra-chave mais específica (mais longa): `mercado livre` vence `mercado`,
   `amazon prime` vence `amazon`.
5. Se nada casar (fallback por tipo):
   - **Receitas (`INCOME`)**: **Outras Receitas** (`outras-receitas`);
   - **Despesas (`EXPENSE`/`REFUND`)**: descrições de varejo/e-commerce/loja/compra (`loja`, `shopee`,
     `mercado livre`, `compra`, `pedido`, `online`, `marketplace` etc.) vão para **Compras e Outros**
     (`compras-outros`); lançamentos genéricos/avulsos (saques, `tarifa avulsa`/tarifa bancária,
     Pix/TED/DOC/transferências sem palavra-chave específica e demais descrições não reconhecidas) vão
     para **Outros** (`outros`).
6. Escopo unificado via `inferScopeWithReason(...)` (retorna `{ scope, isReimbursable, reason }`, com `reason` em `merchant_rule | rideshare_policy | travel_outside_rmsp | category_default | manual`), nesta prioridade determinística:
   1. `MerchantRule` do usuário — respeita `reimbursable: true` e o override explícito `reimbursable: false` (estabelecimento marcado como Pessoal não volta a virar Profissional), com isolamento de tipo (regra de saída ignorada em `INCOME` e vice-versa); motivo `merchant_rule`.
   2. Mobilidade/apps — Uber, 99, 99app, táxi, Cabify e InDrive (`deslocamento-uber` ou descrição) → `PROFESSIONAL` com motivo `rideshare_policy`, inclusive dentro da RMSP.
   3. Viagem fora da RMSP — hospedagem, combustível, pedágio, refeição e serviços de viagem (hotel, pousada, posto, restaurante, passagem, aéreo, estacionamento etc.) fora da Região Metropolitana de São Paulo → `PROFESSIONAL` com motivo `travel_outside_rmsp`.
   4. Categoria (`INCOME`) — categoria `reembolsos` ou crédito empresarial compatível (não `PAYROLL`) → sugestão `PROFESSIONAL` com motivo `category_default` e `isReimbursable: false`.
   5. Fallback → `PERSONAL` (`category_default`).
   `TRANSFER` é sempre neutro (`PERSONAL`, `isReimbursable: false`); `REFUND` herda o escopo sem pendência.

### Escopo Pessoal x Profissional (receitas, despesas, estornos e transferências)

O escopo é unificado para `INCOME` e `EXPENSE`/`REFUND` na mesma fonte de verdade (`src/lib/finance/scope.ts` + `inferScopeWithReason` em `src/lib/categorizer.ts`), com `Transaction.scope` persistido e `isReimbursable` sincronizado:

| Tipo | Escopo | `isReimbursable` | `reimbursementStatus` | Efeito |
| --- | --- | --- | --- | --- |
| `EXPENSE` | `PERSONAL` | `false` | `NONE` | Orçamento pessoal |
| `EXPENSE` | `PROFESSIONAL` | `true` | `PENDING` (preserva `RECEIVED`/`REJECTED`) | Entra em *Despesas de trabalho* (`view=work`) e relatórios de reembolso |
| `INCOME` | `PERSONAL` | `false` | `NONE` | Salário/renda própria |
| `INCOME` | `PROFESSIONAL` | `false` | `NONE` | Receita profissional / reembolso corporativo; nunca vira pendência e é priorizada em *Vincular Reembolso Recebido* (não `PAYROLL`) |
| `REFUND` | `PERSONAL` ou `PROFESSIONAL` | `false` | `NONE` | Herda o escopo sem poluir o orçamento pessoal |
| `TRANSFER` | neutro (`PERSONAL`) | `false` | `NONE` | N/A na UI; nunca distorce totais pessoais/corporativos |

- **Componentes de UI (`src/components/transaction-scope.tsx`):** `ScopeToggle` (radiogroup acessível com teclado, Pessoal `User` em slate-700/slate-100 e Profissional `Briefcase` em indigo-700/indigo-50, sem colidir com `money-*` nem `Category.color`; tooltips contextuais para `EXPENSE`, `INCOME`, `REFUND` e `TRANSFER` desabilitado com badge `N/A`), `ScopeReasonBadge` (Regra memorizada / Fora da RMSP / Mobilidade / Categoria / Manual) e `ScopeEditToast`.
- **`/transacoes`:** modal substitui o checkbox *Reembolsável* por `ScopeToggle` (com micro-texto de pendência para `EXPENSE` profissional e sugestão da categoria `reembolsos` para `INCOME` profissional); coluna **Escopo** com toggle inline otimista via `PATCH /api/transactions/[id]` e toast *"Memorizar para este estabelecimento"* (`memorizeScopeRule: true`) + *"Aplicar aos demais iguais (N)"* (`PATCH /api/transactions/bulk-scope`); filtros `Todas | Pessoal | Profissional` combináveis; barra flutuante com **Marcar como: Pessoal | Profissional** + checkbox *"Memorizar regras para os estabelecimentos"*; resumo compacto filtrado com `AmountValue` (Receitas/Despesas Pessoais vs. Profissionais/Reembolsáveis e pendente profissional).
- **`/importar`:** coluna **Escopo** com `ScopeToggle` + `ScopeReasonBadge` em `INCOME`/`EXPENSE`/`REFUND` (TRANSFER N/A), toast local com *Aplicar aos demais iguais (N)* e *Memorizar regra para este estabelecimento* (`POST /api/merchant-rules`), chips `Todas | Pessoal | Profissional | A revisar` (ambíguos: mobilidade/apps, combustível, refeição, viagem/hotel ou créditos Pix/TED não `PAYROLL` sem regra memorizada), seletor **Definir escopo das linhas filtradas: Pessoal | Profissional**, barra de resumo ao vivo com `AmountValue` e, após confirmar, botão **Vincular Reembolsos Recebidos** → `/dashboard?view=work` quando há créditos `INCOME` `PROFESSIONAL` não `PAYROLL` e despesas `PENDING`.
- **Estorno atômico do cofre:** ao alterar uma despesa `PROFESSIONAL` `RECEIVED` para `PERSONAL` (ou mudar o tipo), `PATCH /api/transactions/[id]` e `PATCH /api/transactions/bulk-scope` exigem `confirmReversePocket: true`; sem confirmação respondem `409 CONFIRM_REVERSE_POCKET_REQUIRED` sem alteração parcial. Com confirmação, dentro de `prisma.$transaction`, debitam o `RefundPocket` com `max(0, saldo - valor)` (ou `max(0, saldo - soma)` no lote), limpam `isReimbursable`/`reimbursementStatus`, registram `AuditLog` (`transaction.update`/`transaction.bulk_scope`, apenas metadados não sensíveis) e chamam `revalidateFinancialPaths()`. A UI de `/dashboard?view=work` e o modal de edição pedem confirmação explícita antes de enviar.

### Isolamento contábil entre Entradas e Saídas

- Em `POST /api/import` e no wizard `/importar`, `INCOME` só aceita categoria `kind === "INCOME"`
  (fallback `outras-receitas`/`salario`); `EXPENSE`/`REFUND` só aceitam categorias de saída (fallback
  `outros`); `TRANSFER` fica sem categoria. Um `categorySlug` incompatível enviado na linha é ignorado.
  Regras aprendidas automaticamente (`MerchantRule`) continuam sendo gravadas apenas para `EXPENSE`;
  a memorização explícita do usuário pode criar regra `INCOME` (sempre isolada por tipo na aplicação:
  regra de `INCOME` não afeta saídas e regra de saída não afeta `INCOME`).
- Os canais de importação (`/importar`) agrupam o seletor em lote em `optgroup` Entradas/Saídas e
  filtram o seletor de cada linha pelo tipo do lançamento.
- `CategoryMenu` recebe `transactionType` e exibe primeiro as categorias compatíveis (Entradas/Receitas
  no topo para `INCOME`; Saídas/Despesas no topo para `EXPENSE`), com o toggle discreto
  *"Mostrar categorias de saída"* / *"Mostrar categorias de entrada"* para revelar o outro grupo.
- O modal de lançamento (`/transacoes`) filtra o dropdown de categorias pelo tipo selecionado; em
  criação ou edição, alternar o tipo entre fluxos (`Entrada` ↔ `Saída`/`Estorno`) pré-seleciona a
  categoria fallback (`Outras Receitas` para `INCOME`; `Outros` para `EXPENSE`/`REFUND`) e exibe aviso
  imediato com a categoria aplicada.

### Edição bidirecional do tipo de lançamento (v1.8)

**Contrato da API.** `PATCH /api/transactions/[id]` (`transactionUpdateSchema.strict()`) aceita
`type: "INCOME" | "EXPENSE" | "REFUND" | "TRANSFER"` para qualquer lançamento do usuário (manual ou
importado), além de `confirmUnlink?: boolean` e `confirmReversePocket?: boolean`. O handler mantém
`guardRequest` (CSRF), `requireApiUser`, escopo `where: { id, userId }` (404 anti-IDOR) e responde
`422 VALIDATION_ERROR` para campos extras/tipo inválido, `403 CSRF_BLOCKED`/`CSRF_REJECTED` para
origem inválida e `401 UNAUTHENTICATED` sem sessão.

**Isolamento `Transaction.type × Category.kind`.** Regras puras em `src/lib/finance/type-change.ts`:
`INCOME` exige categoria `kind === "INCOME"`; `EXPENSE`/`REFUND` exigem categoria de saída
(`kind !== "INCOME"`); `TRANSFER` é neutro e aceita qualquer categoria. No PATCH:
- `categoryId` explícito de outro usuário → `422 INVALID_CATEGORY`; `categoryId` explícito com `kind`
  incompatível com o novo tipo → `422 CATEGORY_KIND_MISMATCH` (com `expectedKind`/`categoryKind`),
  sem mutação;
- troca de tipo entre fluxos sem categoria compatível (`categoryId` ausente ou `null`) → remapeamento
  automático para a fallback (`outras-receitas` para `INCOME`; `outros` para `EXPENSE`/`REFUND`) e
  `categoryAutoMapped: true` na resposta, junto de `appliedCategory`/`appliedCategoryId`;
- `EXPENSE` ↔ `REFUND` (mesmo fluxo de saída) preservam a categoria compatível; `TRANSFER` preserva a
  categoria existente (ou limpa quando o payload envia `null`/`INCOME`); limpar categoria (`null`) sem
  troca de fluxo continua permitido.

**Escopo e `RefundPocket`.** O PATCH usa `resolveScopeFields`/`needsPocketReversal`
(`src/lib/finance/scope.ts`): `TRANSFER` → `scope: "PERSONAL"`, `isReimbursable: false`,
`reimbursementStatus: "NONE"`; `INCOME` nunca fica pendente (`NONE`); `REFUND` herda o escopo sem
pendência; `EXPENSE` `PROFESSIONAL` assume `isReimbursable: true`/`PENDING` (preservando
`RECEIVED`/`REJECTED`). Sair de `EXPENSE` `PROFESSIONAL` `RECEIVED` para `INCOME`, `REFUND`,
`TRANSFER` ou `PERSONAL` exige `confirmReversePocket: true` (senão `409
CONFIRM_REVERSE_POCKET_REQUIRED`) e estorna atomicamente o `RefundPocket` com `SELECT ... FOR UPDATE`,
`updateMany` condicional (`count === 1`) e `GREATEST(0, balance - amount)`; a UI exibe o alerta âmbar
antes de enviar. O `PATCH` também persiste `installmentCurrent`, `installmentTotal` e `cleanFingerprint`
recalculado.

**Desvinculação atômica de conciliações.** Vínculos ativos detectados por
`transactionTypeLinkKinds`/`getTransactionUnlinkContext` (`reconciliation-display.ts`/`repository.ts`):
`transferGroupId` (`cross-account`), `statementId` (`card`), `payslipId` ou anotação automática
`SALARY_RECONCILED_NOTE` (`salary`). Alterar `type` de um lançamento com vínculo exige
`confirmUnlink: true`; sem confirmação o servidor responde `409 CONFIRM_UNLINK_REQUIRED` com
`unlinkContext` (`kinds`, `transferGroupId`, `statementId`, `payslipId`, `hasOppositeLeg`,
`oppositeTransactionId`, `oppositeCount`) e nada é alterado. Com confirmação, dentro de
`prisma.$transaction` (com `SELECT ... FOR UPDATE`), a ponta editada tem `transferGroupId`,
`statementId` e `payslipId` limpos e anotações automáticas removidas; se havia `transferGroupId`, a
ponta oposta é desvinculada e restaurada com o tipo oposto coerente (`INCOME`/`REFUND` na editada →
`EXPENSE` na oposta; caso contrário `INCOME`), categoria compatível (mantida quando já compatível;
senão fallback `outras-receitas`/`outros`), escopo `PERSONAL`/`NONE`, sem registros órfãos. A
resposta inclui `unlinkedKinds` e `unlinkedOppositeTransactionId`. A UI oferece o botão **“Desvincular
e alterar tipo”** e um modal de confirmação explícito; o modal de edição também explica o motivo do
vínculo (transferência entre contas próprias, fatura conciliada ou adiantamento/salário conciliado).

**Override manual do tipo (`manualTypeOverride`).** Sempre que o `type` muda em relação ao valor
persistido, o PATCH grava `manualTypeOverride: true` (mudanças de outros campos não alteram a flag).
Reconciliações automáticas (`reconcileCrossAccountTransfers`, `reconcilePayslipBankTransactions`,
`reconcileExistingUserDuplicates`/`reconcileCardPaymentsPrisma`) filtram `manualTypeOverride: false`
por padrão e nunca revertem o tipo ajustado manualmente; a substituição assistida do diff
(`replaceImportedTransaction`) também ignora `overwriteManualFields` quando o override está ativo e o
preview expõe `preservesManualType` (selo “Tipo ajustado manualmente” no painel e nas listas). Somente
a ação explícita `POST /api/transactions/reconcile` passa `{ respectManualOverride: false }` e pode
reconverter, limpando o override ao converter. O selo “Tipo ajustado manualmente” aparece em
`/transacoes` e na tabela do `/dashboard`.

**Override manual de valor (`manualAmountOverride`).** O `PATCH /api/transactions/[id]` aceita
`manualAmountOverride?: boolean` (Zod `.strict()`) e grava `manualAmountOverride: true` automaticamente
sempre que `amount` muda em relação ao persistido em lançamento importado (`source !== "MANUAL"`),
mesmo que o cliente envie `manualAmountOverride: false`. Sem mudança de valor, o parâmetro explícito
marca/desmarca (`false` limpa o indicador apenas quando o valor não mudou); outras edições preservam o
indicador existente e lançamentos `source: "MANUAL"` nunca o recebem. A comparação é feita em centavos
inteiros (`Math.round(valor * 100)`). Em `replaceImportedTransaction` (substituição assistida do diff),
o indicador é limpo quando o valor do documento muda (o valor passa a ser o importado) e preservado
quando o valor não muda; o preview expõe `preservesManualAmount` e o painel do diff exibe o selo “Valor
ajustado manualmente”. Duplicidades tratam `manualAmountOverride: true` como prioridade manual (o DTO
expõe o campo e o drawer de revisão exibe o selo), sem armazenar valores adicionais. No `/transacoes`,
o modal de edição mostra alerta âmbar dinâmico ao alterar o valor de um lançamento importado (“Ao
salvar, o novo valor será marcado como valor ajustado manualmente e não como valor importado do
documento”), badge no topo e alerta informativo quando o valor já está ajustado; o selo “Valor ajustado
manualmente” aparece na lista de lançamentos, na tabela do dashboard, no drill-down e na revisão de
duplicidades. `cleanFingerprint` é recalculado com o novo valor; edições de valor/data reconstroem
`MonthlySnapshot` (a reconstrução também inclui meses que já possuem snapshot, zerando/recalculando o
fluxo do mês de origem quando um lançamento é movido para outro mês); `transaction.update` audita
apenas `amountChanged` e `manualAmountOverride` booleanos, sem descrição, PII ou valores individuais.

**Correção do caminho Prisma.** `updateTransactionAtomic` montava `data` mas só executava
`tx.transaction.updateMany` dentro do ramo de transição de `RefundPocket` ou quando
`transitionCount === 0`; edições comuns (`transitionCount === null`) retornavam `200` sem gravar no
PostgreSQL (o modo demo dos testes não reproduzia). A condição passou a aplicar `data` também quando
`transitionCount === null`; há regressão dedicada com cliente Prisma simulado
(`tests/transaction-type-prisma.test.ts`) cobrindo tipo, campos comuns e desvinculação com ponta
oposta.

**Recálculo, auditoria e UI.** Após alteração de tipo, valor, data (ou transição de cofre), o PATCH
executa `rebuildMonthlySnapshots(userId)` e `revalidateFinancialPaths()`; o `AuditLog
transaction.update` segue apenas com IDs/flags/contadores (`appliedType`, `typeChanged`,
`amountChanged`, `categoryAutoMapped`, `manualTypeOverride`, `manualAmountOverride`, `unlinkedKinds`,
`unlinkedOppositeTransactionId`, flags de cofre — nunca descrição, valores ou PII). Em `/transacoes`, o seletor “Tipo de lançamento” (`Entrada`, `Saída`,
`Estorno`, `Transferência`) fica habilitado também para importados, mostra a categoria fallback
pré-selecionada com aviso imediato, exibe o aviso de vínculo e o modal “Desvincular e alterar tipo”,
bloqueia o envio quando o cofre exige confirmação e traduz erros (`400`/`409`/rede) em pt-BR/en-US;
`<AmountValue />` reflete imediatamente `money-in`/`money-out`/`money-transfer`/`money-neutral` e o
Modo Discreto continua mascarando valores. `POST /api/transactions/reconcile` mantém o rate limit e
passa `respectManualOverride: false`; a ação rápida “Conciliar como pagamento de fatura” continua
funcionando via `PATCH { type: "TRANSFER" }`.

### Detecção, revisão e eliminação segura de duplicidades (v1.10)

**Incidente de referência e causa raiz (`DEBITO PRESTACAO HAB`, 18/12/2026).** No modal
**Detalhamento de gastos por categoria** (competência 12/2026), o lançamento de R$ 1.183,26
aparecia duas vezes, inflando **Pagamento Casa** para R$ 2.366,52 e o total do período para
–R$ 3.679,07 em 22 lançamentos (em vez de R$ 1.183,26 e –R$ 2.495,81 em 21 lançamentos). O
diagnóstico em produção (somente leitura) mostrou que **não** havia duplicidade na mesma conta nem
duas linhas no mesmo PDF: a mesma linha foi importada em **duas contas anonimizadas distintas** —
a original na **Conta 01** (lote PDF de 20/12/2026 sem `contentHash`) e uma cópia na **Conta 02**
(criada em 21/12/2026 e alimentada por um novo lote PDF). Falhas encadeadas: (1) o primeiro lote
não registrou `contentHash`; (2) `findImportBatchByContentHash` ignora a conta quando
`targetAccount: NEW`; (3) `buildImportDiffPreview` para `BANK_STATEMENT` comparava apenas
lançamentos já existentes na conta alvo (vazia na conta nova); (4) não havia verificação de
duplicidade por data + valor + instituição, intra-lote ou cross-account — as duas linhas entraram
como `NEW`. A eliminação segura mantém o registro da Conta 01 e exclui a cópia da Conta 02.

**Motor puro (`src/lib/transactions/duplicates.ts`, client + server, sem I/O).** Opera em
**centavos inteiros** (`moneyToCents`, `centsToAmount`) e **data civil UTC** (`civilDateUTC`,
`YYYY-MM-DD`), imune a fuso (ex.: `2026-12-18T22:30:00-03:00` = `2026-12-19T01:30Z`). Regras:

- **Instituição = `Transaction.accountId`** (exibido só como `Account.displayAlias` neutro;
  nenhum nome/COMPE/ISPB/logo é armazenado ou retornado). Mesmo `accountId` não nulo →
  `EXACT_SAME_ACCOUNT`; um ou ambos `accountId: null` (legado/sem conta) → `LEGACY_OR_UNASSIGNED_ACCOUNT`
  com confiança máxima `MEDIUM` (nunca `HIGH`, sem auto-exclusão); contas distintas preenchidas
  (`Conta 01` ≠ `Conta 02`) → **não** geram bloqueio automático. `detectDuplicateGroups({ includeCrossAccountIdentical: true })`
  (usado por `scan`/CLI e por `preview-diff` quando `targetAccountIsNew`) exibe contas diferentes
  com descrição normalizada idêntica **não genérica** como `MEDIUM DIFFERENT_ACCOUNT_IDENTICAL`,
  apenas para revisão humana (nunca em lote automático).
- **Níveis:** `HIGH` = mesma data + valor em centavos + tipo + mesma conta + descrição normalizada
  idêntica não genérica; `MEDIUM` = mesma data/valor/tipo com legado/sem conta **ou** mesma conta com
  descrição normalizada divergente (truncamento/OCR); `LOW_SANITIZED_COLLISION` = mesma conta/data/valor
  com placeholder genérico de anonimização (`PIX ENVIADO [PESSOA REMOVIDA]`, `PIX RECEBIDO [PESSOA REMOVIDA]`,
  `[CNPJ REMOVIDO]`, `TRANSFERENCIA`), exibindo obrigatoriamente o aviso *“Descrições sanitizadas
  idênticas podem representar pessoas ou destinatários diferentes — confirme antes de excluir.”*.
- **Cartão/parcelas/holerite:** `CREDIT_CARD`/`statementId`/`referenceMonth`/`installmentCurrent`/
  `installmentTotal` precisam ser compatíveis — parcelas `01/10` × `02/10`, faturas diferentes ou
  meses de referência distintos nunca colidem; lançamentos de holerites diferentes (`payslipId`) não
  se comparam. Tipos diferentes nunca colidem (`EXPENSE`, `INCOME`, `TRANSFER`, `REFUND`).
- **Recomendação determinística (`recommendedKeepId`):** 1) vínculo de conciliação ativo
  (`statementId`/`payslipId`/`transferGroupId`); 2) reembolso `RECEIVED` e depois `PENDING`;
  3) `manualTypeOverride`/edição manual (`updatedAt` posterior a `createdAt`); 4) `accountId`
  preenchido sobre `null`; 5) registro mais antigo (`createdAt` menor) e `source: "IMPORT"` sobre
  `"MANUAL"`; desempate final por `id` (justificativa `recommendedKeepReason` exibida na UI).
- **Intra-arquivo:** `detectIntraBatchDuplicates` sinaliza linhas repetidas dentro do próprio lote
  (`isIntraBatchDuplicate` + `intraBatchDuplicateOfRowIndex`), mantendo a primeira ocorrência.
- **Dispensas:** o motor aceita `dismissedPairKeys` (`pairKey(a,b)` ordenado) e só reexibe grupos
  dispensados com `includeDismissed: true`.

**Persistência (`DuplicateDismissal`).** Migração idempotente
`prisma/migrations/20261225000000_duplicate_dismissal/migration.sql` (`CREATE TABLE IF NOT EXISTS`,
índices únicos/parciais e FKs com `ON DELETE CASCADE`). Pares têm `txIdA < txIdB` e unicidade
`(userId, txIdA, txIdB)`; `reason` é código curto (`NOT_DUPLICATE`/`USER_CONFIRMED`). Limpeza em
cascata ao excluir transação/usuário e no reset financeiro (`duplicateDismissal.deleteMany`).

**APIs protegidas.** Todas exigem `guardRequest` (CSRF), `requireApiUser`, `Zod .strict()`, escopo
`where: { userId }` e rate limit distribuído com `Retry-After`.
- `POST /api/transactions` e `PATCH /api/transactions/[id]` (ver seção 9): checagem pré-gravação
  contra os lançamentos do usuário no mesmo dia civil UTC (na edição ignora o próprio `id` e só
  reavalia quando `occurredAt`/`amount`/`accountId`/`type` mudam); sem `allowDuplicate: true`
  respondem `409 DUPLICATE_DETECTED` com `{ matches, confidence }` (matches com `id`, `occurredAt`,
  `amount`, descrição sanitizada, `categoryId`, `paymentMethod`, `scope`, `accountAlias`,
  `isReconciled`, `reimbursementStatus`, `createdAt`, `confidence`, `institutionRule`, `reasons` —
  sem `accountId`, notas, fingerprint ou vínculos brutos). Com `allowDuplicate: true` gravam e
  registram `transaction.duplicate_override`; com `dismissDuplicatePairs: true` criam também os
  `DuplicateDismissal` do novo par (`transaction.duplicate_dismissed`).
- `POST /api/transactions/duplicates/scan` (20 req/5 min): filtros `includeDismissed`, `month`,
  `accountId`, `minConfidence`; devolve `groups` + `summary` (`totalGroups`, `highCount`,
  `mediumCount`, `sanitizedCollisionCount`, `potentialDoubleCountCents`) e `scannedCount`; DTOs sem
  PII, notas, fingerprint, `accountId` bruto ou `transferGroupId`; descrições re-sanitizadas com
  remoção de nomes de bancos/COMPE/ISPB; audita `transaction.duplicate_scan` apenas com contadores.
- `POST /api/transactions/duplicates/resolve` (20 req/5 min, até 50 itens): `KEEP_AND_DELETE_OTHERS`
  (`keepId` + `deleteItems[{ id, expectedUpdatedAt }]` + `confirmReversePocket?`/`confirmUnlink?`),
  `DISMISS_GROUP` e `UNDISMISS_GROUP`. Valida que o `keepId` existe, não está em `deleteItems` e
  que não há ids repetidos (`409 GROUP_INVALID`); optimistic locking por `expectedUpdatedAt`
  (`409 DUPLICATE_CONFLICT` + `conflictingIds`/`expectedUpdatedAt`); item
  `EXPENSE`+`PROFESSIONAL`+`RECEIVED` exige `confirmReversePocket: true` (`409
  CONFIRM_REVERSE_POCKET_REQUIRED` + `pocketImpact`, estorno atômico com lock
  `SELECT ... FOR UPDATE` e `GREATEST(0, balance - amount)`); item com vínculo de conciliação exige
  `confirmUnlink: true` (`409 CONFIRM_UNLINK_REQUIRED` + `unlinkImpact`, restauração da ponta oposta
  do `transferGroupId` como `INCOME`/`EXPENSE` coerente com categoria fallback, limpeza de
  anotações automáticas). Exclusão e estorno rodam em `prisma.$transaction`; após o commit executa
  `reconcileCrossAccountTransfers`, `reconcilePayslipBankTransactions`, `rebuildMonthlySnapshots`
  (sem sobrescrever `Account.balance`) e `revalidateFinancialPaths()`; audita
  `transaction.duplicate_resolved`/`transaction.duplicate_dismissed` só com agregados.
- `POST /api/import/preview-diff` e `POST /api/import` (ver seção 9 e 8.7): o preview sinaliza
  duplicidades por data+valor+instituição mesmo para linhas `NEW` (`isDuplicateSuspect`,
  `duplicateConfidence`, `duplicateInstitutionRule`, `duplicateReasons`, `duplicateMatches`,
  `isIntraBatchDuplicate`, `duplicateSummary`), sem alterar o contrato v1.7/v1.8 de `status`/`counts`;
  no `POST /api/import` toda linha `NEW` suspeita é **`SKIP_DUPLICATE` por padrão**
  (`skippedDuplicateCount`), exigindo `CREATE_NEW` explícito na linha ou `allowDuplicate: true`
  (`duplicateOverrideCount`). O wizard exibe banner âmbar com ações por linha (`Não lançar` padrão |
  `Lançar mesmo assim`) e `Descartar todas as duplicidades exatas`.

**UI e privacidade visual.**
- Alerta pré-lançamento `DuplicateLaunchDialog` (pt-BR/en-US): título **“Possível despesa em
  duplicidade”** (ou “Possível lançamento em duplicidade” para os demais tipos), comparação **Já
  registrado no sistema × Novo lançamento**, pergunta “Deseja lançar esta duplicidade mesmo assim?”,
  botões **Não lançar** (foco inicial/ação padrão) e **Lançar mesmo assim** com checkbox “Não
  alertar novamente para este par”, foco preso (`role="dialog"`, `aria-modal="true"`, Esc/overlay).
- Drawer **Revisar duplicidades** (`src/components/transactions/duplicate-review-drawer.tsx`)
  reutiliza `src/components/ui/drawer.tsx` (foco inicial no `X`, focus trap, `Esc`, restauração de
  foco, tela cheia no mobile, `prefers-reduced-motion`): resumo de impacto em centavos, filtros
  **Todas | Alta confiança | Média / Sem conta | Colisão sanitizada | Ignoradas**, cartões por grupo
  com radio para escolher qual manter (padrão `recommendedKeepId`), selo **Recomendado manter**,
  `Excluir duplicata(s)`, `Manter ambas (não é duplicidade)`, `Voltar para revisão` em Ignoradas,
  confirmação inline para cofre/desvinculação, ação em lote apenas HIGH da mesma conta sem
  `RECEIVED`/conciliado e estado vazio positivo. Acessível pelo banner no `/dashboard` e
  `/transacoes`, botão **Varrer duplicidades** em `/transacoes`, `/configuracoes` e no modal de
  categorias.
- Modal **Detalhamento de gastos por categoria** (`category-drilldown.tsx`): nova coluna **Conta**
  (`Conta 01`, `Conta 02`… ou `Sem conta`), destaque âmbar + selo **Possível duplicidade** para
  linhas suspeitas do período, banner com contagem e atalho **Revisar duplicidades**; exclusão na
  janela remove as linhas localmente e atualiza na hora totais, subtotais, pílulas e contagem sem
  refresh manual.
- **Modo Discreto** (`Ctrl/Cmd+Shift+H`) mascara valores, impactos e deltas via `AmountValue`/
  `privacy.formatMoney` no DOM/`aria-label`/`title`; paridade estrita de chaves `pt-BR`/`en-US`
  (`duplicates.*`, `transactions.duplicate.*`, `import.duplicate.*`, `settings.duplicates.*`,
  `drilldown.accountHeader`/`duplicateBadge`); auditoria sem PII; DTOs/CLI sem nome de banco.

**CLI de eliminação segura (`scripts/dedupe-transactions.ts`, `npm run tx:dedupe`).** Sem rota
HTTP pública. `--dry-run` é o padrão (somente leitura): lista grupos com destaque
(`data`, `valor`, `accountAlias`, `source`, `createdAt`, `updatedAt`, flags de conciliação/reembolso,
`recommendedKeepId`, candidatos e impacto estimado no mês). `--apply` exige `--i-understand` e
(`--confirm-group=<key>` ou `--only-high`); usa a mesma `resolveDuplicateAction` transacional,
bloqueia `RECEIVED`/conciliados sem `--confirm-reverse-pocket`/`--confirm-unlink`, reconstrói
`MonthlySnapshot`, audita `transaction.duplicate_resolved` (`source: "cli"`) e grava snapshot lógico
de auditoria em `os.tmpdir()` (fora do repositório/git). `--print-sql` imprime consultas `SELECT`
somente-leitura para conferência no Neon (sem `DELETE` cego); `--month=YYYY-MM`, `--user=<id>` e
`--env-file=<arquivo>` são opcionais. Exemplo do incidente real:

```bash
npm run tx:dedupe -- --dry-run --month=2026-12 --env-file=.env.production.local
# destaca 2026-12-18:EXPENSE:118326:multi-conta:<hash>
# Pagamento Casa: R$ 2.366,52 → R$ 1.183,26
# Total do período (saídas): – R$ 3.679,07 → – R$ 2.495,81 | 22 → 21 lançamentos
npm run tx:dedupe -- --apply --confirm-group=2026-12-18:EXPENSE:118326:multi-conta:<hash> --i-understand --month=2026-12 --env-file=.env.production.local
```

A consulta de conferência (`npm run tx:dedupe -- --print-sql`) traz três `SELECT`s: lançamentos
suspeitos com alias da conta e flags de vínculo, grupos repetidos na mesma conta (data UTC + valor +
tipo + conta) e grupos repetidos em contas diferentes (possível reimportação em conta duplicada).
Exemplo para o caso real:

```sql
SELECT t."id", (t."occurredAt" AT TIME ZONE 'UTC')::date AS occurred_date,
       t."amount", COALESCE(a."displayAlias", 'Sem conta') AS account_alias,
       t."description", t."source", t."createdAt", t."updatedAt"
FROM "Transaction" t
LEFT JOIN "Account" a ON a."id" = t."accountId"
WHERE t."description" ILIKE '%PRESTACAO HAB%'
ORDER BY t."userId", occurred_date, t."createdAt";
```

**Testes.** `tests/duplicates-engine.test.ts` (motor puro: centavos/UTC, níveis, contas
diferentes, legado, placeholders, cartão/parcelas/holerite, prioridade de recomendação, dispensa,
intra-lote) e `tests/duplicates.test.ts` (POST/PATCH 409 + `allowDuplicate`/dispensa + auditoria,
scan/filtros/privacidade/CSRF/rate limit/Zod, resolução atômica com salvaguardas, caso real
22→21 e –R$ 3.679,07→–R$ 2.495,81, RefundPocket com clamp, desvinculação com restauração da ponta
oposta + snapshots + `Account.balance`, importação cross-account/intra-lote/legado com
`SKIP_DUPLICATE` e override explícito). `e2e/duplicates.spec.ts` cobre alerta manual nas duas
decisões, modal de categorias + drawer com atualização imediata, banner/dispensa persistente/
Ignoradas/Modo Discreto e en-US + mobile 390 px.

### Provisionamento idempotente de categorias

- `provisionUserData` cria as 13 categorias padrão (com `keywords`) para novos usuários
  (`POST /api/auth/register`).
- `ensureDefaultCategories(userId)` / `getCategories(userId)` / `listCategories(userId)` fazem
  `createMany(..., skipDuplicates: true)` apenas das categorias padrão ausentes — contas já existentes
  recebem **Outros** e **Outras Receitas** automaticamente sem perder nome/cor personalizados — e fazem
  backfill de `keywords` nas categorias padrão que ainda estejam sem termos. A migração
  `20261219000000_category_keywords_income_fallback` adiciona `Category.keywords`, faz o backfill do
  dicionário nas categorias padrão existentes e provisiona **Outras Receitas** para todas as contas
  (`INSERT ... WHERE NOT EXISTS ... slug = 'outras-receitas'`).
- `prisma/seed.ts` importa `DEFAULT_CATEGORIES` (13 categorias, incluindo **Outros** e **Outras
  Receitas** com palavras-chave) e garante provisionamento idempotente para o usuário de seed já
  existente.

### Cadastro, edição e gestão de categorias

- `POST /api/categories` (`categoryCreateSchema`, Zod `.strict()`):
  - `name`: string limpa de 1 a 60 caracteres; duplicidade case-insensitive no escopo do usuário →
    409 `DUPLICATE_CATEGORY`;
  - `kind`: enum obrigatório `"INCOME" | "EXPENSE"` (Entrada/Receita vs. Saída/Despesa);
  - `color`: `#RRGGBB` opcional (cor padrão automática `#10b981` para `INCOME` e `#64748b` para
    `EXPENSE`);
  - `keywords`: array opcional de até 20 termos normalizados (sem acentos, minúsculos, únicos, 2–40
    caracteres cada).

  Gera `slug` seguro e único por usuário (`slugify(name)` com sufixo incremental `-2`, `-3`...), marca
  `isDefault: false`, registra `AuditLog` (`category.create`) e chama `revalidateFinancialPaths()`,
  retornando `201` com a categoria criada. Usuário sem vínculo → 404 `NOT_FOUND`.
- `GET /api/categories` lista as categorias do usuário com provisionamento idempotente.
- `PATCH /api/categories/[id]` (`categoryUpdateSchema`, Zod `.strict()`) altera `name` (1–60
  caracteres, sem duplicar nome do mesmo usuário, case-insensitive), `color` (`#RRGGBB`) e/ou
  `keywords` (mesmas regras de normalização), preservando `slug` e `kind`; escopo
  `where: { id, userId }` (IDOR → 404). Conflito de nome → 409 `DUPLICATE_CATEGORY`.
- `DELETE /api/categories/[id]` bloqueia categorias padrão (`isDefault`, incluindo `outros`,
  `outras-receitas` e `salario`) com 422 `DEFAULT_CATEGORY`. Para categorias customizadas, escolhe o
  fallback pelo `kind` e reatribui atomicamente `Transaction` e `MerchantRule` dentro de
  `prisma.$transaction` antes de excluir a categoria:
  - `INCOME` → **Outras Receitas** (`outras-receitas`);
  - `EXPENSE` (ou `BOTH`) → **Outros** (`outros`).

  A resposta inclui `fallbackSlug`, `fallbackCategoryId`, `fallbackName`, `movedTransactions` e
  `movedRules`.
- `POST /api/transactions` e `PATCH /api/transactions/[id]` aceitam `scope?: "PERSONAL" | "PROFESSIONAL"`
  (mantendo compatibilidade com `isReimbursable?: boolean` legado), `memorizeScopeRule?: boolean` e
  `confirmReversePocket?: boolean` em schemas Zod `.strict()`. Com `memorizeScopeRule=true`, criam/atualizam
  `MerchantRule` por `normalizeMerchantKey` preservando a categoria atual e gravando
  `reimbursable: scope === "PROFESSIONAL"` (tanto `true` quanto `false` para `EXPENSE`). `memorizeRule`
  continua disponível para o fluxo de categoria.
- `PATCH /api/transactions/[id]` também aceita `categoryId` e `memorizeRule?: boolean`; com
  `memorizeRule=true` cria/atualiza `MerchantRule` pelo estabelecimento normalizado
  (`normalizeMerchantKey`) com o slug da categoria e o escopo do lançamento. Sempre valida a categoria
  pertencente ao usuário e rejeita campos extras (Zod `.strict()`). Se a edição retirar uma despesa
  `PROFESSIONAL` `RECEIVED` do escopo profissional, exige `confirmReversePocket: true` e aplica o
  estorno atômico do `RefundPocket` (senão `409 CONFIRM_REVERSE_POCKET_REQUIRED`).
- `PATCH /api/transactions/bulk-category` (`bulkCategorySchema` estrito:
  `{ transactionIds: string[], categoryId: string, memorizeRules?: boolean }`) valida a categoria e
  todos os IDs no escopo do usuário (sem atualização parcial se algum ID não pertencer à conta), atualiza
  em lote e, com `memorizeRules=true`, grava uma regra por estabelecimento distinto.
- `PATCH /api/transactions/bulk-scope` (`bulkScopeSchema` estrito:
  `{ transactionIds: string[] (min 1, max 500), scope: "PERSONAL" | "PROFESSIONAL", memorizeRules?: boolean,
  confirmReversePocket?: boolean }`) exige `guardRequest` + `requireApiUser`, valida que **todos** os IDs
  pertencem ao `userId` (IDOR/inexistente → `404 NOT_FOUND` sem atualização parcial), ignora
  `TRANSFER` (neutro/N/A), atualiza dentro de `prisma.$transaction`, exige `confirmReversePocket: true`
  para estornar despesas `PROFESSIONAL` `RECEIVED` em lote (`max(0, saldo - totalEstornado)`), grava
  regras distintas por estabelecimento quando `memorizeRules=true` (`reimbursable: scope === "PROFESSIONAL"`,
  preservando a categoria) e registra `AuditLog` `transaction.bulk_scope` com apenas contadores/escopo.
- Todas as mutações registram `AuditLog` (`category.create`, `category.update`, `category.delete`,
  `transaction.create`, `transaction.update`, `transaction.bulk_category`, `transaction.bulk_scope`) com
  metadados não sensíveis (sem descrição, estabelecimento ou PII) e chamam `revalidateFinancialPaths()`.

### Estúdio BI & 3D (v1.13)

- **Grade dinâmica e experiência executiva:** `/laboratorio#bi-studio` usa `Bento Executive Glass`
  (superfícies translúcidas com contraste AA, `tabular-nums`, sombras em camadas e transições
  desativadas em `prefers-reduced-motion` + `@media print` limpo). O canvas (`bi-canvas.tsx`) usa
  `react-grid-layout` 3.1.0 com `useContainerWidth` + `GridLayout` (sem HOC legado), breakpoints
  `lg` (12 col)/`md` (8 col) no desktop/tablet e pilha vertical em 1 coluna abaixo de 768px (sem
  arrastar/redimensionar no toque). A edição é travada por padrão; o botão **Editar layout** habilita
  alça de arraste explícita (`.bi-drag-handle`), redimensionamento por mouse e por teclado (inputs
  `range` com papel de slider e rótulos acessíveis), salvamento explícito e debounced (1,2 s) no
  `BiWorkspace`, **Restaurar padrão**, galeria para ocultar/exibir widgets sem perder posições e
  **Modo de Foco** em overlay (fecha com `Esc` e devolve o foco ao acionador). O `/dashboard` recebe
  apenas um link discreto **Painel Executivo BI** (`/laboratorio#bi-studio`), sem alterar a aba padrão.
- **Estado global e filtros cruzados:** `BiFilterProvider` + `src/lib/bi/filter-schema.ts` (Zod
  `.strict()`) mantêm `accounts[]`, `categories[]`, `scopes[]`, `types[]`, `months[]`,
  `amountRangeCents`, `search`, `manualOnly`, `crossFilterSource` (dimensão + valores + multi) e
  `whatIf`. A URL usa o prefixo `bi_*` (sem colidir com `?detalhe=`, `?month=`, `?view=`, `?account=`,
  `?mode=`). `toggleCrossFilter(dimension, value, multiSelect)` substitui no clique simples, acumula
  com Ctrl/Cmd/Shift+clique e limpa ao repetir o valor; a barra de chips `BiFilterChips` mostra filtros
  ativos com remoção individual e **Limpar tudo**. Slicers laterais (rail desktop / drawer mobile):
  contas anonimizadas, categorias, período, escopo, tipo, “Somente ajustados manualmente” e busca
  sanitizada.
- **Motor puro em centavos `BigInt`:** `src/lib/bi/engine.ts` consome um único `BiDataset` estrito
  (`src/lib/bi/dataset.ts`, sem `userId`, merchant, notas, descrição crua, nomes de bancos ou
  fingerprints) e gera todos os widgets de forma coerente: totais, KPIs (MoM/YoY/média 6m/tendência
  12m), `Waterfall` (`Saldo Inicial + Entradas − Fixas − Variáveis − Encargos = Saldo Final`, com
  `transfers` neutros e prova `balanced` em centavos), Pivot, decomposição, Small Multiples e What-If.
  `TRANSFER` e `REFUND` são neutros (não inflam receitas/despesas); `manualAmountOverride` e
  `manualTypeOverride` são preservados (slicer manual + selo de ajuste no drill-through e contador nos
  widgets). Nenhuma soma monetária usa float: `money.ts` (`moneyToCentsBigInt`, `centsBigIntToNumber`,
  `parseMoneyToCentsBigInt`) e `BigInt` são usados até a borda de formatação.
- **Ferramentas analíticas:** KPIs executivos com `<AmountValue />`/`BiMoney`, sparkline SVG,
  variação MoM/YoY e barra bullet; **Waterfall** com Recharts + tooltip rico e toggle de transferências;
  **Matriz Dinâmica (Pivot)** com `@tanstack/react-table` 9.3.8 (`tableFeatures`, sorting multi-coluna
  com Shift/Ctrl, primeira coluna fixa, data bars, escala de cor, subtotais/total geral e drill-through
  em Drawer com lista filtrada de lançamentos); **Árvore de Decomposição** interativa (Escopo,
  Categoria, Conta, Fixa vs. Variável, Reembolsável); **Small Multiples** sincronizados na mesma escala
  Y (por categoria ou conta anonimizada, com cross-filter no título); **What-If** local (corte de
  despesas variáveis, aporte extra em dívidas e variação de renda, reutilizando `simulateAvalanche` sem
  alterar o banco, com aviso educativo CVM); **Q&A local determinístico** (`qa-parser.ts`) com tokens
  (`tipo:saida`, `categoria:alimentacao`, `conta:Conta 01`, `valor:>500`, `periodo:ultimos-3-meses`,
  `escopo:pessoal`, `manual:sim`, `texto:...`), autocomplete e sanitização contra XSS — zero IA/LLM/rede.
- **Gráficos 3D WebGL:** três cenas analíticas (`CashflowLandscape3D` Categoria × Mês × Valor/Índice,
  `DebtSurface3D` CET × Prazo × Juros por 100 unidades com pontos atuais e de cenário, `AccountFlow3D`
  Conta anonimizada × Entradas/Saídas/Transferências × Montante/Índice) usando `three` 0.188.0,
  `@react-three/fiber` 9.8.2 e `@react-three/drei` 10.7.9, sempre carregadas por
  `next/dynamic(..., { ssr: false })` em componente `"use client"`. `frameloop="demand"`, `dpr={[1,2]}`,
  invalidação explícita em hover/filtro/câmera, `OrbitControls` com damping e presets
  `Isométrica/Topo/Frente/Resetar` (sem auto-rotação; animação desligada em `prefers-reduced-motion`),
  iluminação procedural e materiais `meshStandardMaterial` (sem texturas/HDRIs/CDNs externos). A malha
  da superfície tem `BufferGeometry`/`Material` descartados explicitamente no unmount; os demais
  objetos são descartados pelo R3F. Toggle 1-clique **3D | 2D | Tabela** (leitura exata em
  centavos/pontos e acessibilidade). Se WebGL não existir, o contexto for perdido
  (`webglcontextlost`) ou o dispositivo for antigo, o widget cai automaticamente na versão 2D
  equivalente (Recharts) com aviso discreto `bi-webgl-fallback`. No Modo Discreto a cena 3D é
  substituída por um painel neutro mascarado (`privacy.maskedLabel`), sem geometria/rótulos/valores
  monetários no Canvas, DOM ou `aria-label`.
- **CSP, Base-100 e LGPD:** a CSP permanece com `nonce` + `'strict-dynamic'` + `'wasm-unsafe-eval'`
  (nunca `'unsafe-eval'` em produção) e `connect-src 'self'`; o Service Worker continua sem cache de
  `/api/*`/RSC. `GET /api/insights/charts?mode=index` inclui o dataset BI já normalizado no servidor
  (Base 100 = renda do mês corrente; `value` em centésimos de ponto), portanto nenhum valor em reais
  trafega na rede nesse modo; os widgets 2D/3D e tabelas exibem `pts`. Contas aparecem apenas por alias
  neutro (`Conta 01`…) e categorias preservam `Category.color`. Exportações de cada widget (CSV via
  `buildSafeCsv`/CWE-1236, PNG local em Canvas sem bibliotecas externas e impressão via
  `window.print` + `@media print`) registram `privacy.report_exported` com IDs de auditoria
  `biKpi/biWaterfall/biPivot/biDecomposition/biSmallMultiples/biWhatIf/biLandscape3D/biDebtSurface3D/
  biAccountFlow3D`, formato e `anonymizedIndex` (sem valores/PII). `echarts` e `plotly.js` não foram
  instalados; caso ECharts seja adotado no futuro, apenas `6.1.0` (correção CVE-2026-45249) com
  `tooltip.formatter` retornando DOM seguro/sem `innerHTML` cru, e nunca `echarts-gl`.
- **Persistência segura e APIs:** `GET/POST/PATCH/DELETE /api/bi/workspaces` e `/api/bi/bookmarks`
  exigem `guardRequest` (CSRF) + `requireApiUser`, rate limit por usuário (leitura 120/min; escrita
  60/5min), corpo limitado a 64 KB (`readJsonLimited`), `Zod.strict()`, `where: { id, userId }` em
  todas as mutações (404 anti-IDOR; bookmark não vincula workspace de outro usuário →
  `404 WORKSPACE_NOT_FOUND`) e auditoria `bi.workspace_created/updated/deleted` e
  `bi.bookmark_created/updated/deleted` apenas com IDs opacos, contadores/booleanos e preset de câmera
  — nunca nome, filtros, valores ou layout. `validateLayoutInput` normaliza limites por breakpoint e
  rejeita duplicidades/chaves extras via Zod. O reset financeiro limpa workspaces/bookmarks em
  demo/Prisma e o logout limpa SWR + preferências locais do BI (`clearBiClientState`).
- **Testes:** `tests/bi-engine.test.ts` (agregação BigInt/neutros/Waterfall/KPIs/filtros/Pivot/
  decomposição/Small Multiples/What-If puro/índice sem BRL + `findSensitiveKeysDeep`),
  `tests/bi-qa-parser.test.ts` (tokens, sinônimos, rejeição de chaves extras, XSS), `tests/bi-persistence.test.ts`
  (layout `validateLayoutInput`, rotas, CSRF/401/429/413/422, anti-IDOR, auditoria sem PII) e
  `tests/bi-ui-ssr.test.ts` (Modo Discreto/Índice no SSR sem vazamento em DOM/`aria-label`/`title`);
  Playwright `e2e/bi-studio.spec.ts` cobre cross-filter/slicers, Drill-through, Foco/Esc, Q&A, edição
  de layout + bookmark após reload + reset, Modo Índice/Discreto, fallback WebGL 2D + tabela e mobile
  390px sem overflow, sempre com zero requisições externas e zero violações CSP.

### Correção manual de valor e indicador de origem (v1.12)

- **Modelo e migração:** `Transaction.manualAmountOverride Boolean @default(false)` (migração
  idempotente `20261227000000_transaction_manual_amount_override`). O campo indica que o valor de um
  lançamento importado foi ajustado manualmente pelo usuário e não corresponde ao valor originalmente
  importado do documento; lançamentos `source: "MANUAL"` nunca recebem o indicador.
- **API (`PATCH /api/transactions/[id]`):** `manualAmountOverride?: boolean` em Zod `.strict()`. Alterar
  `amount` de lançamento importado marca `manualAmountOverride: true` automaticamente, mesmo com
  `manualAmountOverride: false` explícito. Sem mudança de valor, o parâmetro explícito marca/desmarca
  (`false` só limpa quando o valor não mudou). A resposta devolve `amountChanged` e
  `manualAmountOverride`; `cleanFingerprint` é recalculado; edição de valor/data reconstrói
  `MonthlySnapshot` (inclusive meses com snapshot cujo último lançamento saiu, via união dos meses
  existentes na reconstrução). `AuditLog transaction.update` registra apenas os booleanos
  `amountChanged`/`manualAmountOverride`, sem valores, descrição ou PII.
- **Substituição assistida:** `replaceImportedTransaction` zera `manualAmountOverride` quando o valor
  do documento muda e preserva o indicador quando o valor não muda; o diff expõe
  `preservesManualAmount` (e `manualAmountOverride` nos candidatos existentes) com selo “Valor ajustado
  manualmente” no painel de revisão.
- **Duplicidades:** `manualAmountOverride: true` conta como prioridade manual na recomendação de
  candidato a manter; o DTO (`DuplicateTransactionDto`) expõe o campo e o drawer de revisão exibe o
  selo.
- **UI e i18n:** modal de edição com alerta âmbar dinâmico ao digitar um valor diferente do importado,
  badge no topo e alerta informativo quando o valor já está ajustado; selo “Valor ajustado manualmente”
  na lista de `/transacoes`, tabela do `/dashboard`, drill-down (incluindo neutros) e revisão de
  duplicidades. Textos em pt-BR e en-US; o Modo Discreto continua mascarando os valores.
- **Correção de dados em produção:** registro corrompido pelo incidente CAIXA (lançamento importado de
  28/08/2026 com `R$ 538,00` em vez de `R$ 5,38`) corrigido por procedimento guardado que exige
  `id` + valor atual + data + `source !== "MANUAL"`, grava `amount = 5.38`,
  `manualAmountOverride = true`, recalcula `cleanFingerprint`, atualiza `updatedAt` e executa
  `rebuildMonthlySnapshots(userId)` na mesma transação; validação antes/depois apenas com agregados
  (contagem, saldo da conta e totais do snapshot), sem PII/descrições em logs.

### Correção P0 de integridade monetária e endurecimento (v1.11)

- **Causa raiz comprovada:** o parser antigo removia espaços internos antes de interpretar o valor;
  `5 38 D` (vírgula decimal perdida) virava `538 D` → `R$ 538,00` em vez de `R$ 5,38`. O adaptador
  CAIXA não tinha conferência de saldo corrente linha a linha e o checksum global era apenas aviso.
- **Fonte única:** `src/lib/money.ts` (`tryParseMoney`, `parseAmount`, `parseSignedAmount`,
  `parseMoneyDirection`) interpreta em centavos inteiros via `BigInt`, aceita formatos BRL/OFX/Excel
  (`1.234,56`, `25.5`, `500,00C`), rejeita espaços internos, separadores malformados e overflow;
  `parseAmount` de `finance.ts`/`utils.safeNumber` e o scanner de `parse.ts` delegam para ele.
- **CAIXA linha a linha:** `caixa-bank-statement.ts` usa o parser central, recupera OCR explícito
  (`5, 38 D`, `538 D`/`5 38 D`) apenas quando a cadeia `saldo anterior + crédito − débito = saldo
  impresso` confirma os dígitos como centavos, e marca `balanceVerified=false` + warning quando a
  divergência não é reparável. `SALDO ANTERIOR` multilinha (`SALDO ANTERIOR`/`#PESSOAL`/`R$ 87,51 C`)
  é lido; layout 7 colunas usa centro `width/2` e o cabeçalho `Lançamentos` não rouba a coluna
  `Histórico`.
- **Datas e extração:** `parseDate`/`parseDateWithReference` rejeitam datas inexistentes
  (`31/02`, `2026-13-01`); datas civis são normalizadas para meio-dia UTC; `isFutureTransaction`,
  períodos e snapshots comparam dias em `America/Sao_Paulo`; `addMonths` e ciclo de fatura fazem clamp
  de fim de mês; linhas de PDF priorizam o primeiro token monetário forte (valor) e ignoram datas/anos
  em rótulos; sufixo C/D colado é centralizado no parser.
- **Auditoria numérica:** Excel numérico `25.5` aceito; estornos de fatura abatem a compra
  correspondente (linha e totais); Parecer separa saldo positivo/cheque especial por conta e não
  duplica assinaturas sincronizadas; `daysLessInDebt` usa queima diária sem `/30` duplicado;
  vazamentos normalizam períodos > 30 dias; consignado usa `outstandingReported` e preserva saldo
  quando `0,00`; dashboard Prisma lê todas as transações (sem corte em 2.000).
- **AppSec/LGPD:** ver seções 5, 6, 7, 12 e 14; destaques: `IP_HASH_SALT` obrigatório, placeholders
  rejeitados, 2FA `start` recusa conta já ativa, rate limits em reautenticação/exclusão/2FA/lotes/cofre,
  `AuditLog` sem valores individuais, sanitização de rubricas/CNPJ alfanumérico/smart-parse e Modo
  Discreto nos painéis financeiros. A migração de dados de produção do registro corrompido foi
  autorizada após dry-run e aprovação explícita do responsável e é aplicada de forma guardada (ver
  seção v1.12), com validação antes/depois sem PII.

## 9. APIs

| Método | Rota | Descrição |
| --- | --- | --- |
| POST | `/api/auth/register` | Rate limit 5/60 min por IP, Turnstile opcional, cria conta, provisiona dados, gera 10 códigos de recuperação e inicia sessão (`201`). |
| POST | `/api/auth/login` | Rate limits IP/e-mail (chaves hash), lockout por `(email, ipHash)` (5/15 min, expiração atômica e hard cap), freio global (15/60 min, backoff 5 min), Turnstile opcional após 2 falhas; `429 ACCOUNT_LOCKED`/`429 RATE_LIMITED` com `Retry-After` em segundos + `retryAfterSeconds` no JSON e mensagem dinâmica (s/min/h); `503 SERVICE_UNAVAILABLE` se o backend de rate limit falhar; cookie `__Host-cf_session` em produção. |
| POST | `/api/auth/logout` | Encerra sessão limpando `__Host-cf_session` e o legado `cf_session` em produção. |
| POST | `/api/auth/logout-all` | Invalida todas as sessões do usuário e limpa ambos os cookies. |
| GET | `/api/auth/session` | Estado da sessão e idade da senha. |
| POST | `/api/auth/reset-password` | Redefine com código de recuperação **ou** TOTP; rate limit duplo (IP 5/15 min + e-mail normalizado 5/60 min), Turnstile opcional, `Retry-After`, limpa contador de falhas no sucesso. |
| POST | `/api/auth/recovery-codes` | Regenera os 10 códigos (exige senha atual). |
| POST | `/api/auth/change-password` | Troca autenticada. |
| GET/POST | `/api/auth/2fa` | Status/contagem e `start`, `enable`, `disable`. |
| GET | `/api/account/security-events` | `requireApiUser`; últimos 30 eventos de segurança do próprio usuário (`action`, `createdAt`, `success`, `status`, `fromDifferentIp`) sem IP bruto/PII; anti-IDOR por `userId`. |
| GET/DELETE | `/api/account` | Exportação LGPD (audita `privacy.account_exported`) e exclusão definitiva (limpa ambos os cookies de sessão). |
| POST | `/api/account/reset-financial` | Zera os dados financeiros do usuário (senha + `ZERAR`/`RESET`) preservando conta, categorias e segurança; rate limit 5/h com `Retry-After`. |
| GET/POST | `/api/transactions` | Lista e cria lançamentos (`accountId?` validado por `userId`/`isActive`, `scope?`, `isReimbursable?`, `memorizeScopeRule?`, `confirmReversePocket?`, `allowDuplicate?`, `dismissDuplicatePairs?`; Zod `.strict()`). Antes de gravar executa a checagem de duplicidade por data + valor + tipo + instituição (`accountId`): mesma conta/sem conta (legado `MEDIUM`) retorna `409 DUPLICATE_DETECTED` com `{ matches, confidence }` sanitizados/anonimizados sem `allowDuplicate: true`; com `allowDuplicate: true` grava, audita `transaction.duplicate_override` (`duplicateOverride: true`) e, se `dismissDuplicatePairs: true`, cria `DuplicateDismissal` entre o novo lançamento e cada match (`transaction.duplicate_dismissed`). Contas diferentes preenchidas não bloqueiam. |
| PATCH | `/api/transactions/[id]` | Atualiza qualquer lançamento do usuário (manual ou importado; Zod `.strict()`): aceita `type` (`INCOME`/`EXPENSE`/`REFUND`/`TRANSFER`) com isolamento `Category.kind` (fallback automático `outras-receitas`/`outros`; categoria explícita incompatível → `422 CATEGORY_KIND_MISMATCH`), `scope?`, `isReimbursable?`, `categoryId`, `accountId?`, `memorizeRule?`, `memorizeScopeRule?`, `confirmUnlink?`, `confirmReversePocket?`, `manualAmountOverride?` (`boolean`; alterar `amount` de lançamento importado marca automaticamente `manualAmountOverride: true`, não suprimível por `false`; sem mudança de valor o parâmetro marca/desmarca e `source: "MANUAL"` nunca recebe o indicador), `allowDuplicate?` e `dismissDuplicatePairs?`. Ao alterar `occurredAt`/`amount`/`accountId`/`type` reavalia duplicidades ignorando o próprio `id` e pares dispensados (`409 DUPLICATE_DETECTED` sem `allowDuplicate: true`; confirmação grava `transaction.duplicate_override` e dispensa opcional). Mudar o tipo de lançamento vinculado (`transferGroupId`/`statementId`/`payslipId`/nota salarial) sem `confirmUnlink: true` → `409 CONFIRM_UNLINK_REQUIRED` com `unlinkContext`; com confirmação, desvincula atomicamente (inclusive a ponta oposta do par `transferGroupId`, restaurada com o tipo oposto coerente) e grava `manualTypeOverride: true`. Crédito/estorno do `RefundPocket` é atômico (lock + update condicional `count === 1`); `EXPENSE` `PROFESSIONAL` `RECEIVED` → outro tipo/escopo exige `confirmReversePocket: true` (`409 CONFIRM_REVERSE_POCKET_REQUIRED`, `GREATEST(0, balance - amount)`). Recalcula `MonthlySnapshot` (tipo, valor, data ou transição de cofre; mês de origem esvaziado também é atualizado), revalida paths e audita `transaction.update` só com flags/contadores (`amountChanged`/`manualAmountOverride` booleanos, sem valores/descrição). Retorna `transaction`, `appliedCategory`, `appliedCategoryId`, `categoryAutoMapped`, `typeChanged`, `amountChanged`, `manualTypeOverride`, `manualAmountOverride`, `unlinkedKinds`, `unlinkedOppositeTransactionId`, `pocketReversed`, `pocketCredited`, `pocketBalance`. |
| DELETE | `/api/transactions/[id]` | Exclui lançamento. Para `EXPENSE` `PROFESSIONAL` `RECEIVED` exige `confirmReversePocket=true` (query string e/ou body JSON `{ confirmReversePocket: boolean }` validado por Zod `.strict()`): sem confirmação → `409 CONFIRM_REVERSE_POCKET_REQUIRED`; com confirmação estorna `max(0, saldo - valor)` atomicamente, audita `transaction.delete` (`id`, `pocketReversed: boolean` — sem valor individual), retorna `reversedPocketAmount`/`pocketBalance` na resposta HTTP e chama `revalidateFinancialPaths()`. |
| PATCH | `/api/transactions/bulk-category` | Reclassifica vários lançamentos de uma vez (`transactionIds` min 1 / **max 500**, `categoryId`, `memorizeRules?`) com escopo por `userId`. |
| PATCH | `/api/transactions/bulk-scope` | Atualiza escopo Pessoal/Profissional em lote (`transactionIds` min 1 / **max 500**, `scope`, `memorizeRules?`, `confirmReversePocket?`; Zod `.strict()`), ignora `TRANSFER`, valida todos os IDs por `userId` sem atualização parcial, estorna o cofre atomicamente apenas para transições efetivas (`RECEIVED → NONE`, sem double reversal), grava regras distintas e audita `transaction.bulk_scope`. |
| POST | `/api/transactions/reconcile` | Saneamento retroativo idempotente e explícito (`reconcileExistingUserDuplicates` + `reconcileCrossAccountTransfers` com `{ respectManualOverride: false }`) com rate limit 10/15 min por usuário (`429 RATE_LIMITED` + `Retry-After`); converte pagamentos de fatura e PIX/TED_DOC únicos entre contas próprias **distintas** em `TRANSFER` (mesmo com `manualTypeOverride`, limpando o override), reconstrói snapshots e audita `transaction.reconcile` com `crossAccountPairs`. |
| POST | `/api/transactions/duplicates/scan` | `guardRequest` + `requireApiUser` + `Zod .strict()` `{ includeDismissed?, month? (YYYY-MM), accountId?, minConfidence? }` + rate limit **20 req / 5 min** por usuário. Varredura completa (inclusive grupos entre contas diferentes com descrição idêntica não genérica, como `MEDIUM DIFFERENT_ACCOUNT_IDENTICAL`) e devolve `{ ok, groups, summary: { totalGroups, highCount, mediumCount, sanitizedCollisionCount, potentialDoubleCountCents }, scannedCount }`. DTOs anonimizados: `accountAlias` (`Conta 01`/`null`), descrição re-sanitizada (nomes de banco/COMPE/ISPB removidos), sem `accountId` bruto, notas, `cleanFingerprint`, `transferGroupId` ou nomes de bancos; auditado como `transaction.duplicate_scan` apenas com contadores. |
| POST | `/api/transactions/duplicates/resolve` | `guardRequest` + `requireApiUser` + `duplicateResolveSchema` (`Zod .strict()` discriminated union, até 50 itens/lote) + rate limit **20 req / 5 min** por usuário. Ações: `KEEP_AND_DELETE_OTHERS` (`keepId`, `deleteItems: [{ id, expectedUpdatedAt }]`, `confirmReversePocket?`, `confirmUnlink?`), `DISMISS_GROUP` (`transactionIds` ≥ 2, `reason?`) e `UNDISMISS_GROUP` (`transactionIds` ≥ 2). Exclusão em `prisma.$transaction` com `SELECT ... FOR UPDATE`: nunca exclui o `keepId` nem ids repetidos (`409 GROUP_INVALID`), valida `expectedUpdatedAt` (`409 DUPLICATE_CONFLICT` com `conflictingIds`/`expectedUpdatedAt`), exige `confirmReversePocket: true` para `EXPENSE` `PROFESSIONAL` `RECEIVED` (`409 CONFIRM_REVERSE_POCKET_REQUIRED` com `pocketImpact`, estorno atômico `GREATEST(0, balance - amount)`) e `confirmUnlink: true` para itens com `statementId`/`payslipId`/`transferGroupId` (`409 CONFIRM_UNLINK_REQUIRED` com `unlinkImpact`; restaura a ponta oposta). Após o commit executa `reconcileCrossAccountTransfers`, `reconcilePayslipBankTransactions`, `rebuildMonthlySnapshots` (sem alterar `Account.balance`) e `revalidateFinancialPaths()`; audita `transaction.duplicate_resolved`/`transaction.duplicate_dismissed` apenas com códigos/contadores. |
| GET | `/api/accounts` | `requireApiUser`; lista contas anonimizadas somente com `{ id, displayAlias, sortOrder, isActive, balance, overdraftLimit, usedOverdraft, availableOverdraft, openingBalance, lastStatementDate, lastBalanceVerified }` + `consolidated` (Σ saldo ativo, positivos, uso total de cheque especial sem abater positivos, limite total e disponível por conta, defasagem de datas de corte); zero nome/COMPE/ISPB/hash/perfil/adaptador/banco. |
| PATCH | `/api/accounts/[id]` | `guardRequest` + `requireApiUser` + Zod `.strict()` `{ displayAlias?, sortOrder?, isActive? }`; alias neutro validado (bloqueia nome de banco, CPF/CNPJ e 5+ dígitos); escopo por `userId` (404 anti-IDOR); audita `account.updated` com `{ accountId, changedFields }` sem valores/nomes de banco e revalida paths financeiros. |
| POST | `/api/accounts/resolve` | `guardRequest` + `requireApiUser` + Zod `.strict()` `{ accountMatchKey }` efêmero (≤ 160 chars); calcula HMAC-SHA256 com `ACCOUNT_HASH_PEPPER` e devolve apenas `{ ok, accountId: string \| null }`; `503 ACCOUNT_PEPPER_UNAVAILABLE` se o pepper faltar em produção. |
| GET/POST | `/api/categories` | Lista (com provisionamento idempotente de `outros`/`outras-receitas` e backfill de keywords) e cria categorias (`name`, `kind` obrigatório `INCOME`/`EXPENSE`, `color?`, `keywords?`; 409 `DUPLICATE_CATEGORY` em duplicidade). |
| PATCH/DELETE | `/api/categories/[id]` | Edita nome/cor/palavras-chave preservando slug e tipo; exclui apenas categorias customizadas migrando transações e regras para `Outras Receitas` (INCOME) ou `Outros` (EXPENSE). |
| POST | `/api/import` | Recebe lote sanitizado multi-documento (`documentType`, `metadata` estrito com `scopeSummary` numérico e, em extratos, `metadata.bank` fechado com `accountId`/`balanceVerified`/`openingBalance`/`parserLayer`, `targetAccount` `EXISTING`/`NEW`, `accountMatchKey` efêmero, `contracts`, `contentHash?` SHA-256 hex, `rows` com `scope?` por linha, `resolutions?` `{ rowIndex, action: KEEP_EXISTING/REPLACE/CREATE_NEW, existingTransactionId?, expectedUpdatedAt?, overwriteManualFields? }`, `replaceDocumentMetadata?`, `confirmReversePocket?`, `allowDuplicate?` — Zod `.strict()`). Recalcula o diff no servidor (`buildImportDiffPreview`), aplica `KEEP_EXISTING` por padrão/`CREATE_NEW`/`REPLACE` atômico (`replaceImportedTransaction` com `SELECT ... FOR UPDATE`, preservação de curadoria/escopo/status/conciliação, optimistic locking por `expectedUpdatedAt` → `409 IMPORT_CONFLICT`, `409 PROVISIONAL_BLOCKED`, `409 CONFIRM_REVERSE_POCKET_REQUIRED` com ajuste atômico `GREATEST(0, balance - delta)` do `RefundPocket`), **linhas `NEW` suspeitas de duplicidade por data + valor + instituição (`isDuplicateSuspect`) nunca são inseridas silenciosamente**: o padrão seguro é `SKIP_DUPLICATE` (`skippedDuplicateCount`) e exigem `CREATE_NEW` na linha ou `allowDuplicate: true` (`duplicateOverrideCount`); `REPLACE` em linha `NEW` suspeita → `409 IMPORT_CONFLICT` (`ROW_NOT_CORRELATED`), grava `ImportBatch.contentHash` e audita `import.confirmed` só com contadores numéricos/booleanos (`documentAlreadyImported`, `skippedIdenticalCount`, `replacedCount`, `keptCount`, `createdCount`, `replacedMetadata`), além de `transaction.duplicate_detected` (contadores `groupsFound`/`highCount`/`mediumCount`/`sanitizedCollisionCount`/`intraBatchCount`/`skippedDuplicateCount`/`duplicateOverrideCount`) e `transaction.duplicate_override` (`duplicateOverride: true`, `createdCount`) quando aplicável. A resposta inclui `skippedDuplicateCount` e `duplicateOverrideCount`. Resolve a conta anonimizada via HMAC/`ACCOUNT_HASH_PEPPER`, atualiza somente a conta alvo (retroatividade não sobrescreve saldo/data; `overdraftLimit` só com limite positivo explícito), reconcilia e persiste apenas metadados fechados sem identidade de banco. Limites: **2 MB** (`413 PAYLOAD_TOO_LARGE`) e **5.000 linhas** (`400 PAYLOAD_TOO_LARGE`); rate limit 10/5 min com `Retry-After`; `503 ACCOUNT_PEPPER_UNAVAILABLE` se o pepper faltar em produção. |
| POST | `/api/import/preview-diff` | Comparação **read-only** do documento com lançamentos já importados (`guardRequest` + `requireApiUser`, Zod `.strict()` `importPreviewDiffSchema` — mesmo payload-base de `/api/import` sem `resolutions`, `contentHash?`, `targetAccount?`/`accountMatchKey?` efêmero). Re-sanitiza as descrições, consulta `ImportBatch` por `(userId, documentType, contentHash)` (+ `accountId` em `BANK_STATEMENT`), correlaciona 1-para-1 (`src/lib/import/diff.ts`) e devolve `{ ok, documentStatus, previousImportAt, documentAlreadyImported, metadataDiff, hasMetadataDiff, counts, items (before/after, diffFields, expectedUpdatedAt, flags de curadoria/conciliação/cofre, isDuplicateSuspect, duplicateConfidence, duplicateInstitutionRule, duplicateReasons, duplicateMatches anonimizados, isIntraBatchDuplicate, intraBatchDuplicateOfRowIndex), duplicateSummary, allUnchangedNoMetadata, targetAccount, targetAccountIsNew }`, com `documentStatus` em `NEW_DOCUMENT`/`IDENTICAL_DOCUMENT`/`DOCUMENT_WITH_DIFFS`, sem persistir nada e sem PII/`userId`/`externalRef`/nome de banco. A detecção de duplicidades por data + valor + instituição (`src/lib/transactions/duplicates.ts`) marca linhas `NEW` mesmo quando o fingerprint/descrição divergem, cobrindo legado/sem conta (`MEDIUM`), mesma conta com descrição divergente (`MEDIUM`), colisão de placeholder sanitizado (`LOW_SANITIZED_COLLISION`), duplicidade intra-arquivo (`isIntraBatchDuplicate`) e, ao criar conta nova (`targetAccount: NEW`), reimportação cross-account idêntica (`MEDIUM DIFFERENT_ACCOUNT_IDENTICAL`) — evitando a recorrência do caso real de conta duplicada; contas diferentes preenchidas continuam sem bloqueio no lançamento manual. Limites: **2 MB** / **5.000 linhas**; rate limit 30/5 min por usuário (`429 RATE_LIMITED` + `Retry-After`); `503 ACCOUNT_PEPPER_UNAVAILABLE` se o pepper faltar em produção. |
| POST | `/api/import/smart-parse` | Classifica texto/linhas sanitizados via Gemini 2.5 Flash ou heurística. Limites: **32 KB** de texto e **500 linhas** (`413 PAYLOAD_TOO_LARGE`); rate limit 20/15 min por usuário (`429 RATE_LIMITED` + `Retry-After`). |
| GET/PATCH | `/api/refunds` | Lê/ajusta manualmente o cofre de reembolsos; ajustes auditam `refund_pocket.adjust` (direção e delta, sem PII). |
| GET/POST/DELETE | `/api/merchant-rules` | Lista, cria/atualiza (`merchant_rule.create`/`merchant_rule.update`) e remove (`DELETE` com `{ merchantKey }` em Zod `.strict()`, audita `merchant_rule.delete`) regras de categorização/escopo. |
| GET | `/api/rates` | Câmbio USD/EUR. |
| GET | `/api/indicators` | Selic/CDI. |
| GET/POST | `/api/investments` | Motor de três fases + carteira de posições (lista e cadastro). |
| PATCH/DELETE | `/api/investments/[id]` | Atualiza ou remove uma posição da carteira. |
| GET | `/api/evolution` | Evolução mensal: série, comparações MoM/3m/12m, status e dicas. |
| GET | `/api/advisory` | Parecer do consultor: diagnóstico, vazamentos, plano de dívidas e investimentos. |
| GET | `/api/health` | Health público minimizado: retorna somente `{ "status": "ok" }` (HTTP 200, `Cache-Control: no-store`), sem `mode`, `version` ou status de banco. |
| GET | `/api/health/details` | Diagnóstico protegido: `Authorization: Bearer <HEALTHCHECK_TOKEN>` (comparação com `crypto.timingSafeEqual` sobre SHA-256) **ou** sessão autenticada. Retorna `{ status, mode, version, db: { configured } }`; sem credencial → `401 UNAUTHENTICATED`. |
| GET | `/api/insights/charts` | `requireApiUser` + rate limit **60 req/min por usuário** + query Zod `.strict()` (`month`, `range=current|last`, `days` 1–365, `scopeView=all|personal|professional`, `mode=nominal|index`; rejeita `userId` e extras com `422`). Retorna `InsightsDataset` estrito (DTOs agregados sanitizados) e `bi` (`BiDataset` estrito do Estúdio BI, sem PII/descrições cruas/merchant). Em `mode=index` tanto os gráficos clássicos quanto o dataset BI são normalizados Base 100 no servidor — nenhum valor absoluto em reais trafega na resposta. Headers: `Cache-Control: private, no-store, max-age=0`, `Vary: Cookie`, `X-Content-Type-Options: nosniff`. `429 RATE_LIMITED` + `Retry-After` ao exceder. |
| POST | `/api/insights/export-audit` | `guardRequest` (CSRF `Origin` + `Sec-Fetch-Site`) + `requireApiUser` + Zod `.strict()` `{ chartId: enum(10 gráficos + "accountsConsolidated" + IDs BI `biKpi`/`biWaterfall`/`biPivot`/`biDecomposition`/`biSmallMultiples`/`biWhatIf`/`biLandscape3D`/`biDebtSurface3D`/`biAccountFlow3D`), format: "CSV"\|"PNG"\|"SVG"\|"PRINT", anonymizedIndex: boolean }`. Grava `AuditLog` `privacy.report_exported` com IP em hash e apenas esses três metadados (sem valores financeiros/descrições/PII); usado também pela exportação CSV/PNG/impressão do demonstrativo consolidado e dos widgets BI. |
| GET/POST/PATCH/DELETE | `/api/bi/workspaces` | `requireApiUser` + rate limit (leitura 120/min; escrita 60/5min) + `guardRequest` nas mutações + `readJsonLimited` 64 KB + Zod `.strict()` (`name` ≤ 40, `visibleWidgets` enum único ≥ 1, `layout` `lg/md/sm/xs` com `i/x/y/w/h` validados e normalizados por `validateLayoutInput`; PATCH/DELETE por `id`). Escopo `where: { id, userId }` (404 anti-IDOR); `isDefault` único por usuário; auditoria `bi.workspace_created/updated/deleted` apenas com `workspaceId`, contadores e booleanos (nunca nome/layout/valores). |
| GET/POST/PATCH/DELETE | `/api/bi/bookmarks` | `requireApiUser` + rate limit (leitura 120/min; escrita 60/5min) + `guardRequest` + `readJsonLimited` 64 KB + Zod `.strict()` (`name` ≤ 40, `workspaceId?` pertencente ao usuário ou `404 WORKSPACE_NOT_FOUND`, `filters` apenas `accounts/categories/scopes/types/months/manualOnly`, `cameraPreset` em `isometric|top|front|reset`). Rejeita busca livre, faixa monetária, What-If e chaves extras; auditoria `bi.bookmark_created/updated/deleted` sem nome/filtros/valores. |

Todas as rotas mutantes usam `await guardRequest(request)` (CSRF `Origin` + `Sec-Fetch-Site`) e
`requireApiUser` (autenticação + escopo). Respostas `429` incluem `Retry-After` em segundos inteiros,
`retryAfterSeconds` no JSON e códigos `RATE_LIMITED`/`ACCOUNT_LOCKED`; indisponibilidade do backend de
rate limit retorna `503 SERVICE_UNAVAILABLE` (nunca `429`); payload acima do limite retorna
`413 PAYLOAD_TOO_LARGE`; falha de Turnstile retorna `403 CAPTCHA_FAILED`; origem inválida retorna
`403 CSRF_BLOCKED`/`CSRF_REJECTED`.

## 10. Motor financeiro

### Métricas

- Patrimônio líquido = conta + cofre + investimentos ativos (`Investment.currentValue`) − dívidas ativas.
- Comprometimento = parcelas mensais / renda mensal.
- Fluxo livre = receitas − despesas.
- Taxa de poupança = fluxo livre / receitas.

### Amortização

Tabela Price:

```text
PMT = PV · i / (1 − (1 + i)^−n)
```

A simulação aplica aportes extras e recalcula prazo ou parcela. A amortização inversa resolve o aporte
necessário para atingir um prazo-alvo por busca binária.

### Investimentos

- Fase 1: reserva de emergência (3–6 meses).
- Fase 2: comparação dívida × investimento pelo custo efetivo.
- Fase 3: carteira de longo prazo.
- Taxas mensais derivadas das anuais: `(1 + anual)^(1/12) − 1`.

### Classificador técnico de dívidas

`src/lib/finance/debt-classifier.ts` classifica cada dívida pelo CET (custo efetivo total) mensal:

| Nível | Faixa de CET (a.m.) | Perfil |
| --- | --- | --- |
| N1 | > 5,0% | Tóxica / crítica (cheque especial, rotativo) |
| N2 | 1,9% – 5,0% | Onerosa / sem garantia real (pessoal, consignado) |
| N3 | 1,0% – 1,9% | Estrutural / garantia real (veicular) |
| N4 | < 1,0% | Patrimonial / longo prazo (imobiliário) |

Cada item calcula:

- CET mensal e anual (composto), `(1 + i)^12 − 1`.
- **Spread vs. CDI líquido** (`cet − cdi × 0,85`), mensal e anual.
- Saldo **presente** (quitação) e **a prazo** (total do contrato).
- Comprometimento da renda (`parcela / renda`) e juros mensais (`saldo presente × CET`).
- **Ordem Avalanche** (maior CET primeiro) e **amortização inversa** (aporte extra, meses e juros
  economizados).

`classifyDebts` também sintetiza o cheque especial a partir de `Account.balance < 0` e aceita
`extraDebts` (financiamento importado) sem duplicar contratos já cadastrados.

### Dashboard e visão mensal

- O Dashboard principal aceita `?month=YYYY-MM`, `?range=current|last`, `?days=N` (15, 30, 45,
  60, 75, 90, 105, 120, 135, 150, 165, 180), `?view=current|card|work|payslip` e
  `?account=all|<id>` (filtro de conta anonimizada; `all` = consolidado, padrão). O padrão é o mês
  corrente (1º ao último dia) na aba **Conta corrente**.
- A barra interna de painéis (`BankPeriodFilter`) oferece **Conta corrente**, **Cartão de crédito**,
  **Despesas de trabalho** e **Holerite**, preservando o período ativo (`?month=YYYY-MM`, `?range` ou
  `?days`) e o filtro de conta (`?account=all|<id>`) ao alternar de aba. O seletor
  `dashboard-account-filter` lista **Todas as contas (Consolidado)** e as contas ativas apenas por
  `displayAlias` (`Conta 01`, `Conta 02`...; `Account 01` em en-US), sincronizado com a URL.
- **Seletor de meses retroativos (`Meses anteriores`):** ao lado de **Mês atual** e **Último mês**,
  `BankPeriodFilter` oferece setas **◀** (mês anterior) e **▶** (próximo mês, desabilitada no mês
  corrente) e o botão **Meses anteriores** com popover acessível (`role="dialog"`): seletor de ano
  (`< ano | ano >`) baseado no histórico real do usuário, grade Jan–Dez com destaque do mês ativo,
  micro-indicadores de documentos disponíveis (Extrato / Cartão / Holerite) e farol colorido do
  `MonthlySnapshot` (Saudável verde, Atenção âmbar, Crítico vermelho). Selecionar um mês navega para
  `?month=YYYY-MM`; o botão exibe o rótulo destacado do mês escolhido (ex.: `Out/2026`).
- **Sincronização retroativa nas 4 visões:** `getDashboardData(userId, { month })` resolve o intervalo
  exato do 1º ao último dia via `resolveBankPeriod`, filtra transações/séries/tabela e calcula
  `periodComparison` (variação MoM de entradas/saídas vs. mês anterior por `buildPeriodComparison`),
  `historicalBalance` (saldo acumulado até o fim do mês por `accumulatedBalanceUntil`) e `monthHistory`
  (documentos por mês e farol por `snapshotHealthStatus` em `src/lib/finance/history.ts`). Em
  `view=card`, a fatura é selecionada por `referenceMonth` ou mês de `dueDate`
  (`getCreditCardStatementForMonth`); em `view=payslip`, o holerite é buscado por competência ou mês de
  `payDate` (`getPayslipForMonth`) com fallback claro quando a competência não tem demonstrativo;
  `view=work` filtra despesas corporativas, pendências e reembolsos do mês. Em mês retroativo, o
  Dashboard exibe o banner *"Visualizando competência retroativa: [Mês/Ano]"* com **Voltar para Mês
  atual**, o selo *"Saldo histórico do mês"* no card de saldo e a variação MoM nos cards de entradas e
  saídas. A tabela detalhada usa `periodActivityTransactions` (inclui `TRANSFER`/`REFUND` para exibir
  conciliações), enquanto resumos e gráficos continuam contando apenas `INCOME`/`EXPENSE`.
- **Conta corrente (consolidada por conta):** 8 cards clicáveis — **Saldo consolidado (soma das
  contas ativas)** (saldo histórico consolidado com selo *“Saldo Histórico do Mês”* e MoM quando
  retroativo), **Total de saldos positivos**, **Uso total de cheque especial** (Σ |saldo| das contas
  negativas, sem abater saldos positivos de outras contas), **Limite total de cheque especial** (Σ
  limites positivos), **Limite disponível total** (Σ `max(0, limite + min(0, saldo))` por conta),
  **Total de entradas**, **Total de saídas** (com A Receber de reembolsos do período no rodapé) e
  **Resultado do período** (`Total de Entradas − Total de Saídas`, com MoM só com histórico real) —
  cada um abrindo um **Drawer lateral** (v1.9) com prova matemática, composição por conta/lançamento,
  filtros, CSV seguro/auditado e Modo Discreto (ver seção 7); card **“Demonstrativo Consolidado por
  Conta (Anonimizado)”** com colunas Conta | Data de corte |
  Checksum | Saldo atual | Cheque especial usado | Limite disponível | `% da liquidez / dívida de
  conta`, rodapé `TOTAL CONSOLIDADO`, alerta âmbar de datas de corte divergentes, exportação CSV
  (`CWE-1236`)/impressão e nota de privacidade (ver seção 7); tabela detalhada com filtros
  **Todas | Conta Corrente (Extrato) | Cartão de Crédito | Transferências Conciliadas**, filtro
  Todas/Entradas/Saídas, busca, badges de tipo/conciliação (incluindo **“Transferência entre contas
  próprias”** para pares PIX/TED_DOC reconciliados) e totalizadores. O filtro `?account=<id>` restringe
  transações, período, gráficos e demonstrativo àquela conta; `?account=all` mantém o consolidado.
- **Gastos por categoria (drill-down):** as fatias, a legenda e o botão **Detalhar gastos** abrem um
  diálogo com o período preservado; a tabela mostra data, estabelecimento, categoria, forma de
  pagamento, flag editável `Pessoal`/`Profissional` (PATCH imediato em `/api/transactions/[id]`), opção
  “Memorizar regra para este estabelecimento” (`MerchantRule`) e valor; os subtotais Pessoal +
  Profissional batem com o valor da categoria no gráfico.
- **Despesas de trabalho (`view=work`):** cards de total, pendentes, já reembolsado (cofre) e `%`
  sobre os gastos totais; gráficos por categoria e por forma de pagamento; tabela com alternância
  rápida para Pessoal (quando `RECEIVED`, pede confirmação e estorna o cofre via
  `confirmReversePocket: true`), confirmação de recebimento (credita o cofre), exportação CSV/PDF
  anonimizada e vínculo de créditos do empregador do extrato a despesas pendentes (créditos `INCOME`
  `PROFESSIONAL` priorizados e com selo *Candidata a reembolso corporativo*; apenas `EXPENSE`
  `PROFESSIONAL` aparece na lista de despesas de trabalho).
- **Holerite (`view=payslip`):** cards de **Salário Bruto (Vencimentos)**, **Descontos Efetivos**
  (soma real de `EXPENSE`), **Adiantamento Quinzenal** (*Já pago no dia 15 — Transferência neutra*),
  **Líquido Recebido no Fechamento (Data de caixa)**, FGTS depositado (informativo), carga tributária
  efetiva (INSS + IRRF %) e comprometimento consignável (% da margem legal de 35%); selo de fechamento
  contábil (`Vencimentos − Descontos Efetivos − Adiantamento = Líquido`), tabelas separadas de
  vencimentos, descontos efetivos e adiantamento (Transferência neutra) com a fundamentação legal
  trabalhista (`labor-law.ts`) e indicadores de bases, FGTS e consignados. A pré-visualização de
  `/importar` (`PayslipPreview`) segue a mesma segregação.
- A página `/cartao` e a aba `view=card` exibem a fatura selecionada (últimas 6), ciclo
  abertura→fechamento, vencimento, total da fatura, compras, encargos, limites, categorias, compras
  detalhadas e gráfico comparativo.
- **Reclassificação rápida de categoria:** todas as listagens de lançamentos (tabela do Dashboard,
  compras do Cartão, Despesas de trabalho, drill-down, pré-visualização de `/importar` e `/transacoes`)
  usam `CategoryMenu` (badge clicável com a cor, menu em portal) filtrado pelo tipo do lançamento:
  Entradas/Receitas no topo para `INCOME`, Saídas/Despesas no topo para `EXPENSE`, com toggle discreto
  *"Mostrar categorias de saída"* / *"Mostrar categorias de entrada"*. O rodapé do menu traz
  **“+ Nova categoria”**, que abre `NewCategoryDialog` (`src/components/category-form.tsx`) já
  pré-configurado com o tipo do lançamento; ao salvar (`POST /api/categories`), a categoria é adicionada
  ao menu e aplicada imediatamente ao lançamento via `onSelect` (mesma alteração otimista + toast
  `CategoryEditToast`). A alteração é otimista via `PATCH /api/transactions/[id]` e exibe o toast com
  **“Memorizar para este estabelecimento”** (`POST /api/merchant-rules`) e **“Aplicar aos demais
  iguais”** (`PATCH /api/transactions/bulk-category`). No drill-down, o gráfico de rosca e os subtotais
  são recalculados imediatamente a partir das transações mescladas com o override local; no wizard, a
  pré-visualização permite memorizar a regra antes de importar.
- **Lançamentos → Categorias (`/transacoes?tab=categorias`):** `CategoriesManager` abre com o card
  **“Cadastrar nova categoria”** (`CategoryCreateForm`: tipo segmentado Entrada (Receita)/Saída
  (Despesa) com exemplos dinâmicos, paleta de 12 cores + cor livre `#RRGGBB` + pré-visualização do badge
  e campo de tags de palavras-chave), destaques para os fallbacks **Outras Receitas** e **Outros**, e
  listagens em duas seções (`INCOME` e `EXPENSE`) com badge colorido, tipo, palavras-chave, contador de
  lançamentos vinculados (`getCategoryTransactionCounts`) e ações **Editar** (nome, cor e palavras-chave
  via `PATCH /api/categories/[id]`) e **Excluir** (somente customizadas, com confirmação e fallback por
  tipo via `DELETE /api/categories/[id]`). O modal **Novo lançamento** filtra o dropdown de categorias
  pelo tipo selecionado (limpando a seleção ao alternar Receita/Despesa) e oferece **“+ Nova categoria”**
  ao lado do campo, aplicando a categoria criada diretamente ao formulário. Em `/transacoes`, checkboxes
  por linha abrem a barra flutuante “Alterar categoria de N lançamentos para [categoria]” com opção de
  memorizar regras em lote.
- Toda mutação financeira (importação, lançamentos, categorias, reset, reembolsos e investimentos)
  invalida as rotas do Dashboard, Cartão, Parecer, Evolução e Transações para evitar cache obsoleto.

### Reconciliação bidirecional de fatura de cartão

- `src/lib/import/reconcile.ts` identifica pagamentos de fatura no extrato por padrões normalizados
  (`pagto cartao`, `pagamento fatura`, `fatura cartao`, `itau uniclass`, `int pag tit`,
  `debito automatico cartao`, `cartoes itau`, `nubank`, `bradesco cartoes`, `santander cartao`,
  `bb cartao`, `xp cartao`, `c6 cartao` etc.) quando `type === "EXPENSE"` e
  `paymentMethod !== "CREDIT_CARD"`.
- `matchCardPaymentToStatement` cruza cada pagamento com as `CreditCardStatement` do usuário cujo
  `dueDate` ou `closingDate` esteja na janela de **-7 a +15 dias** de `occurredAt`, aceitando:
  1. coincidência com `totalAmount` da fatura (tolerância de até **R$ 1,00 ou 2%** para encargos/IOF);
  2. coincidência com a soma das compras já vinculadas (`statementId`);
  3. pagamento explícito de fatura quando já existem compras importadas naquele ciclo (`statementId`),
     mesmo que seja parcial (limitado ao total + tolerância).
  O retorno indica `matchedBy: "total" | "linked-sum" | "partial"`.
- `syncEntitiesFromImport` executa a reconciliação após aplicar o plano, em qualquer ordem de
  importação (extrato antes ou fatura antes): converte o pagamento `EXPENSE` em `TRANSFER`, vincula o
  `statementId` da fatura **sem sobrescrever o `statementId` das compras `CREDIT_CARD`**, zera
  reembolso e reconstrói os `MonthlySnapshot` afetados (`rebuildMonthlySnapshots`). Assim as compras
  entram uma única vez como despesa e o pagamento da fatura não é somado (`TRANSFER`). Lançamentos já
  convertidos em `TRANSFER` por dívida de cartão também recebem o vínculo da fatura.
- `reconcileExistingUserDuplicates(userId)` varre as transações existentes do usuário de forma
  idempotente, converte pagamentos de fatura duplicados (`EXPENSE` que casam com `CreditCardStatement`)
  em `TRANSFER` vinculados e reconstrui os snapshots mensais. Executado automaticamente após
  importações e exposto em `POST /api/transactions/reconcile` (`guardRequest` + `requireApiUser`,
  `AuditLog transaction.reconcile` e `revalidateFinancialPaths()`).
- **Ação manual:** despesas do extrato (`BOLETO`, `AUTO_DEBIT`, `PIX`, `TED_DOC`) exibem o botão
  **"Conciliar como pagamento de fatura"** na tabela do Dashboard e em `/transacoes`; ele chama
  `PATCH /api/transactions/[id]` com `{ type: "TRANSFER" }`. O servidor tenta vincular à fatura
  compatível (`findCardStatementMatchForTransaction`, sem exigir padrão de descrição), zera reembolso,
  registra auditoria, reconstrói os snapshots e os totais da tabela são recalculados na hora.
- **Badges:** `Fatura conciliada (Transferência — não somada nas despesas)` para `TRANSFER` vinculado a
  `CreditCardStatement`; `Adiantamento / Salário conciliado (Transferência — neutro)` para `TRANSFER`
  vinculado a `Payslip` ou com nota/marcador de reconciliação salarial
  (`src/lib/reconciliation-display.ts`).

### Adiantamento quinzenal e reconciliação Holerite ↔ Extrato

- `src/lib/finance/payslip.ts` define `ADVANCE_CODES` (`2821` e correlatos `2820`–`2825`) e
  `ADVANCE_DESCRIPTION_PATTERN` (`/adiant(amento|\.)?\s*(quinzenal|salarial|salario|13|decimo)/i`
  sobre descrição normalizada sem acentos). O parser (`explicitKind`) e o repositório
  (`buildPayslipPlan`) garantem que o adiantamento quinzenal/salarial/13º seja **sempre**
  `PayslipItemKind.TRANSFER` (`Transaction.type = "TRANSFER"`), nunca `DEDUCTION`/`EXPENSE`, mesmo que
  o payload chegue com classificação divergente.
- Fechamento contábil validado no parser: `Vencimentos (INCOME) − Descontos Efetivos (EXPENSE) −
  Adiantamento Quinzenal (TRANSFER) === Líquido Recebido no Fechamento`; divergência gera warning e o
  painel/pré-visualização exibem o selo de fechamento (`payslipClosureCheck`/`summarizePayslipItems`).
- `reconcilePayslipBankTransactions` converte créditos `INCOME` do extrato com `paymentMethod` `PIX` ou
  `TED_DOC`, recebidos entre **-20 e +5 dias** da `payDate`, cujo valor coincida em até **R$ 0,05**
  com: (a) o adiantamento quinzenal (rubricas `TRANSFER`), (b) o líquido (`netTotal`) ou (c) a 1ª
  parcela/adiantamento do 13º (base `1301` ou rubrica correspondente). Funciona nas duas ordens
  (holerite antes ou depois do extrato) e mesmo com descrição sanitizada
  (`TED RECEBIDA - [CNPJ REMOVIDO]`). O crédito vira `TRANSFER` com a nota
  `Adiantamento / Salário conciliado (Transferência neutra)`, sem duplicar `INCOME`.
- **Saneamento de snapshots:** `rebuildMonthlySnapshots` passa a atualizar `income`, `expenses`,
  `freeCashFlow` e `savingsRate` de snapshots históricos já existentes quando uma conciliação
  retroativa altera o fluxo do mês, preservando os saldos históricos (`debtBalance`, `debtPayments`,
  `investmentBalance`, `netWorth`, `reserveMonths`).

### Importação e sincronização de entidades

`POST /api/import` persiste as transações e chama `syncEntitiesFromImport`, que:

- **Extrato:** atualiza **somente a conta alvo** (`accountId` resolvido por `targetAccount`,
  `metadata.bank.accountId`, HMAC do token efêmero ou fallback para a conta primária ativa):
  `balance`, `openingBalance`, `lastStatementDate` (maior data das linhas do extrato) e
  `lastBalanceVerified`. `Account.overdraftLimit` só é sobrescrito quando o extrato informa um limite
  explícito positivo (`typeof overdraftLimit === "number" && overdraftLimit > 0`); quando o campo vem
  `null`/ausente (ex.: CAIXA e bancos digitais sem limite no PDF), o limite existente da conta é
  preservado, nunca zerado. **Importação retroativa:** se a data de corte recebida for mais antiga que
  `lastStatementDate` já salvo na conta, `retroactiveStatement=true` e o saldo/abertura/data/checksum
  atuais **não** são sobrescritos; as transações são gravadas e os snapshots históricos recalculados.
  Faz upsert de `RecurringExpense` (seguros, assinaturas, débitos automáticos e doações), calcula
  `totalIncome`/`totalExpenses` e ignora saldo diário e lançamentos futuros. O wizard exige seletor
  explícito de conta anonimizada (pré-seleciona a conta casada por HMAC ou exige “Associar à conta
  existente (Conta 01...)” / “Criar nova conta anonimizada (Conta 02...)” com aviso
  *“Este extrato atualizará apenas o saldo da Conta 01/02...”*); nenhum nome/COMPE/ISPB de banco é
  exibido. Ao final, `reconcileCrossAccountTransfers` pareia PIX/TED_DOC entre contas próprias.
- **Holerite (estruturado):** `importPayslip` persiste `Payslip`, `PayslipItem` e `PayslipLoan` por
  `(userId, referenceMonth, kind)`. Um definitivo substitui o provisório apagando e recriando os
  lançamentos vinculados (`Transaction.payslipId`) sem duplicar; um provisório posterior é ignorado.
  Cada rubrica vira `Transaction` na **data de pagamento** (`INCOME`/`salario` para vencimentos,
  `EXPENSE` para descontos efetivos, `TRANSFER` para adiantamento quinzenal/salarial/13º — sempre
  `TRANSFER`, nunca `EXPENSE`), sempre com `paymentMethod=PAYROLL`.
  Os consignados são controlados por `Debt.externalRef = contractRef`: contratos ativos não listados
  na nova folha mensal são encerrados/refinanciados (`isActive=false`) e o `Valor devedor` informado no rodapé nunca
  zera o saldo de quitação. `reconcilePayslipBankTransactions` converte créditos `PIX`/`TED_DOC` do
  extrato (adiantamento, líquido e 1ª parcela/adiantamento do 13º pela base `1301` ou rubrica) em
  `TRANSFER` para não duplicar receita, em qualquer ordem de importação (holerite antes ou depois do
  extrato), com janela de -20 a +5 dias e tolerância de R$ 0,05.
- **Cartão:** cria/atualiza `CreditCardStatement` (faturas sem duplicar reimportações), vincula compras
  do ciclo por `statementId`/`paymentMethod` (`occurredAt` entre abertura e fechamento), cria/atualiza
  `Debt` consolidada e executa a reconciliação bidirecional Extrato ↔ Fatura (ver seção acima):
  pagamentos `EXPENSE` que casam com a fatura viram `TRANSFER` vinculados ao `statementId` e os
  snapshots mensais afetados são reconstruídos; `reconcileExistingUserDuplicates` é executada ao final
  de cada importação.
- **Financiamentos:** cria/atualiza `Debt` com saldo presente/a prazo, parcelas, PRICE/SAC e CET.
- **Outras despesas:** mantém as transações e recalcula os snapshots mensais.

### Parecer do consultor

`src/lib/advisory.ts` (`buildAdvisoryReport`) monta o relatório consumido por `GET /api/advisory`:

1. **Diagnóstico** — renda líquida real (holerite quando disponível), fluxo livre, dívida total,
   patrimônio, despesas pessoais/corporativas, reserva e meses de cobertura.
2. **Vazamentos** — juros/IOF, recorrentes não essenciais, alimentação/mobilidade e reembolsos
   pendentes, com impacto e ação.
3. **Plano de dívidas** — passos por nível (N1→N4) + classificação completa e Avalanche.
4. **Investimentos em 3 fases** — reserva mínima (1 mês), reserva ideal (6 meses) e diversificação,
   com produtos, liquidez, risco e rendimento esperado.

O parecer usa Selic/CDI reais (fallback quando a API falha) e expõe um bloco `privacy` confirmando que
nenhum documento foi enviado e que o payload é sanitizado. A página `/parecer` inclui exportação limpa
para impressão/PDF via CSS `@media print`.

### Evolução mensal

`src/lib/finance/evolution.ts` calcula a série de até 24 meses consumida por `GET /api/evolution`:

- Receitas, despesas, fluxo livre e taxa de poupança são derivados das transações do mês.
  Somente `INCOME` entra como receita e somente `EXPENSE` como despesa; `TRANSFER` (pagamentos de
  fatura/parcelas reconciliados) e `REFUND` são excluídos para não duplicar valores. Lançamentos
  futuros (`occurredAt > agora`) não entram em snapshots históricos.
- Dívida, investimentos, patrimônio e meses de reserva vêm do `MonthlySnapshot` do mês; o mês
  corrente é calculado ao vivo. Meses sem snapshot permanecem `null` (sem invenção de valores).
- Cada mês recebe um score objetivo e um status `SAUDAVEL`, `ATENCAO` ou `CRITICO`, com motivos
  (poupança, fluxo, variação de renda/despesas, comprometimento e evolução da dívida/investimentos).
- Comparações agregadas de 3 e 12 meses mostram a variação de renda, despesas e fluxo livre.
- `buildFinancialTips` gera dicas contextuais (poupança baixa, comprometimento, dívida tóxica,
  reserva insuficiente, investimentos estagnados) e complementa com a biblioteca de boas práticas.
- A página `/evolucao` exibe cards, gráficos Recharts, tabela comparativa, dicas e estado vazio com
  CTA para importação.

### Snapshots mensais

`src/lib/monthly-snapshots.ts`:

- `syncCurrentSnapshot(userId)` é executado após cada importação bem-sucedida e após o reset.
- `rebuildMonthlySnapshots(userId)` reconstrói meses sem snapshot a partir das transações e atualiza
  apenas o fluxo de caixa (`income`, `expenses`, `freeCashFlow`, `savingsRate`) de meses históricos
  já existentes quando uma conciliação retroativa altera o mês.
- Saldos históricos de dívida, investimentos, patrimônio e reserva nunca são sobrescritos por
  aproximações.

### Reset financeiro

`resetFinancialData(userId)` remove transações, dívidas, recorrências, lotes, regras (opcional),
investimentos e snapshots; zera o cofre e o saldo das contas. Preserva usuário, senha/2FA, códigos de
recuperação, categorias, sessões e auditoria. A API `POST /api/account/reset-financial` exige senha e
`ZERAR`, aplica rate limit e registra `privacy.financial_data_reset` com apenas contagens. O script
`scripts/reset-financial-data.ts` oferece `--dry-run` e `--confirm ZERAR` para execução única em
produção, mascara o e-mail no output e nunca registra `DATABASE_URL` nem valores financeiros.

## 11. Integrações externas

| Serviço | Uso | Fallback |
| --- | --- | --- |
| AwesomeAPI | USD/BRL e EUR/BRL | USD 5,47 / EUR 5,92 |
| BCB SGS 11/12 | Selic e CDI | Selic 15% / CDI 14,9% |
| Cloudflare Turnstile | Verificação anti-bot opcional (`siteverify`) | Desabilitado quando as chaves não estão configuradas; nenhuma requisição é feita |
| Upstash Redis REST | Rate limit distribuído em produção | Fail-closed em produção; fallback em memória apenas em dev/test/E2E local |

A recuperação de senha não usa serviço externo de e-mail: os códigos de recuperação e o TOTP são
validados localmente, sem custo por mensagem. Parse/OCR/PDF/Excel são 100% locais: nenhum CDN de
terceiros é usado em runtime (assets OCR em `/ocr/`).

Chamadas usam `fetch` com `cache: "no-store"` e timeout. O campo `source` indica a origem do dado.

## 12. Variáveis de ambiente

```env
DATABASE_URL=postgresql://...            # obrigatória em produção
AUTH_SECRET=...                          # >= 32 bytes aleatórios, obrigatória em produção (sem placeholder)
ENCRYPTION_KEY=...                       # base64 de exatamente 32 bytes, obrigatória em produção
ACCOUNT_HASH_PEPPER=...                  # >= 32 bytes aleatórios, OBRIGATÓRIA em produção (HMAC das contas)
IP_HASH_SALT=...                         # >= 32 bytes aleatórios, OBRIGATÓRIA em produção (HMAC de IP)
APP_URL=https://myplanejafinance.vercel.app          # unificada com NEXT_PUBLIC_APP_URL
NEXT_PUBLIC_APP_URL=https://myplanejafinance.vercel.app  # HTTPS válida obrigatória em produção
UPSTASH_REDIS_REST_URL=                  # OBRIGATÓRIA em produção (rate limit fail-closed)
UPSTASH_REDIS_REST_TOKEN=                # OBRIGATÓRIA em produção
HEALTHCHECK_TOKEN=                       # opcional: Bearer token de /api/health/details
NEXT_PUBLIC_TURNSTILE_SITE_KEY=          # opcional: Cloudflare Turnstile
TURNSTILE_SECRET_KEY=                    # opcional: Cloudflare Turnstile (server-side)
DEMO_MODE=false                          # proibido true em VERCEL_ENV=production
ALLOW_LOCAL_DEMO_MODE=                   # apenas E2E local; proibido em produção
E2E_DISABLE_RATE_LIMIT=                  # apenas E2E local; proibido em produção
GEMINI_API_KEY=                          # opcional: classificação por Gemini 2.5 Flash
RESEND_API_KEY=                          # opcional/legado (sem uso no fluxo atual)
EMAIL_FROM=                              # opcional/legado
```

`assertProductionSecrets()` (fail-closed) impede o boot quando `VERCEL_ENV=production` sem
`AUTH_SECRET`, `ENCRYPTION_KEY` (base64 de 32 bytes), `DATABASE_URL`, `ACCOUNT_HASH_PEPPER`,
`IP_HASH_SALT` (ambos >= 32 bytes aleatórios e sem placeholders conhecidos),
`UPSTASH_REDIS_REST_URL`/`UPSTASH_REDIS_REST_TOKEN` ou URL pública HTTPS válida
(`APP_URL`/`NEXT_PUBLIC_APP_URL`), e também rejeita `DEMO_MODE=true`, `ALLOW_LOCAL_DEMO_MODE=true` e
`E2E_DISABLE_RATE_LIMIT=true` nesse ambiente. Em qualquer `NODE_ENV=production` (inclusive deploy
próprio sem Vercel), `AUTH_SECRET`/`ENCRYPTION_KEY`/`IP_HASH_SALT` são validados e
`E2E_DISABLE_RATE_LIMIT=true` só é aceito no E2E local com `ALLOW_LOCAL_DEMO_MODE=true`. Sem
`ACCOUNT_HASH_PEPPER` (ou com menos de 32 bytes) em
ambiente de produção, qualquer cálculo de HMAC de conta falha fechado com
`AccountPepperUnavailableError` e as rotas de importação/resolução retornam
`503 ACCOUNT_PEPPER_UNAVAILABLE` — nunca é gerado hash fraco com SHA-256 simples de `bankCode`. Em
dev/demo local, `getAccountHashPepper()` usa a chave efêmera documentada `DEV_ACCOUNT_HASH_PEPPER`
(somente para desenvolvimento/testes). Em produção local
(`NODE_ENV=production` sem `VERCEL_ENV=production`), `DEMO_MODE=true` exige
`ALLOW_LOCAL_DEMO_MODE=true` (usado apenas pelo Playwright na porta 3100).
Sem `DATABASE_URL`, a aplicação só inicia em dev/test ou com a allowlist local acima (dados em memória).
Sem `GEMINI_API_KEY`, o `smart-parse` usa o classificador heurístico universal (sem chamadas externas).
Sem `HEALTHCHECK_TOKEN`, `/api/health/details` só responde a usuário autenticado.
Sem as chaves Turnstile, a proteção anti-bot degrada graciosamente (dev/test/E2E).

## 13. Deploy

### Vercel

1. Importe o repositório `jssjesus89/myplanejafinance`.
2. Configure as variáveis de ambiente obrigatórias (`AUTH_SECRET`, `ENCRYPTION_KEY`, `DATABASE_URL`,
   `ACCOUNT_HASH_PEPPER` >= 32 bytes, `UPSTASH_REDIS_REST_URL`, `UPSTASH_REDIS_REST_TOKEN`,
   `APP_URL`/`NEXT_PUBLIC_APP_URL=https://myplanejafinance.vercel.app`) e opcionais
   (`HEALTHCHECK_TOKEN`, `NEXT_PUBLIC_TURNSTILE_SITE_KEY`, `TURNSTILE_SECRET_KEY`). Gere o pepper com
   `node -e "console.log(require('crypto').randomBytes(48).toString('base64url'))"` e armazene-o como
   segredo; **não** reutilize `AUTH_SECRET`/`ENCRYPTION_KEY` e não troque o pepper sem planejar a
   rotação (`fingerprintKeyVersion`).
3. Provisione PostgreSQL (Neon via Marketplace da Vercel) e mantenha `DEMO_MODE=false`. O boot é
   fail-closed: qualquer ausência acima (incluindo `ACCOUNT_HASH_PEPPER` < 32 bytes) ou
   `DEMO_MODE=true`/`ALLOW_LOCAL_DEMO_MODE=true`/`E2E_DISABLE_RATE_LIMIT=true` em
   `VERCEL_ENV=production` derruba a inicialização.
4. Build command: `npm run build`.
5. **Antes do deploy do código (v1.8 em diante, incluindo v1.13)**, aplique as migrações no banco de produção:
   `npx prisma migrate deploy` (ou `npm run db:deploy`, com `DATABASE_URL` de produção), incluindo
   `20261221000000_transaction_scope`, `20261222000000_login_failure_lock`,
   `20261223000000_multi_account_anonymous` (idempotente: cria `Conta 01` para usuários sem conta,
   numera contas existentes, faz backfill de `Transaction.accountId`/`ImportBatch.accountId` apenas
   em extratos legados e mantém cartão/holerite isolados), `20261224000000_import_diff_detection`
   (aditiva e idempotente: adiciona `ImportBatch.contentHash` e o índice
   `(userId, documentType, contentHash)` usado pelo diff de reimportação) e
   `20261224010000_transaction_manual_type_override` (aditiva e idempotente: adiciona
   `Transaction.manualTypeOverride BOOLEAN NOT NULL DEFAULT false`, usado pelo override manual de
   tipo) e `20261227000000_transaction_manual_amount_override` (aditiva e idempotente: adiciona
   `Transaction.manualAmountOverride BOOLEAN NOT NULL DEFAULT false`, usado pelo indicador de valor
   corrigido manualmente) e `20261228000000_bi_workspaces_bookmarks` (aditiva e idempotente: cria
   `BiWorkspace`, `BiBookmark`, índices por `userId` e FKs com `onDelete: Cascade`/`SetNull`, sem
   valores monetários ou PII).
6. Opcionalmente (recomendado uma vez após o deploy), execute `npm run import:clean-metadata` com
   `DATABASE_URL` de produção para remover `bankCode`/`profileId`/`adapterId` de lotes legados de
   forma idempotente; a leitura (`getLatestImportSummary`) e `GET /api/account` já redigem esses
   campos mesmo antes da limpeza física.
7. O seed é opcional e cria apenas dados fictícios (`npm run db:seed`, exige `SEED_PASSWORD` forte).
8. Confirme `npm audit --audit-level=high` limpo (0 vulnerabilidades) antes do deploy.
9. Registre a implantação no histórico operacional com `npm run log:deploy -- --environment production --status ready --version 1.13 --commit <hash> --note "..."` (ver “Registro operacional”).

`vercel.json` define região, headers e função de health.

### Domínio e HTTPS

Não é necessário registrar domínio no Registro.br. A URL `https://myplanejafinance.vercel.app` é o
endereço oficial: a Vercel já emite e renova o certificado TLS automaticamente.

- Configure `APP_URL` e/ou `NEXT_PUBLIC_APP_URL=https://myplanejafinance.vercel.app` (o helper
  `getAllowedOrigins` unifica ambos na validação de `Origin`; URLs inválidas/não-HTTPS falham no boot
  em produção).
- O domínio antigo `myplanejafinancejua.com.br` não deve permanecer anexado ao projeto.
- Para um domínio próprio no futuro, adicione-o em **Project → Settings → Domains**, crie o DNS
  indicado pela Vercel e atualize `NEXT_PUBLIC_APP_URL`.

### Banco

- Neon: use connection string com `sslmode=require` e pooler.
- Supabase: use a URL do pooler e habilite RLS se expuser o banco.

### CI/CD

O projeto está conectado ao **GitHub App da Vercel**:

- Push em `main` → deploy automático em produção (`https://myplanejafinance.vercel.app`).
- Pull requests e branches → **preview deployments** com URL própria.
- Não é necessário rodar `vercel deploy` manualmente no fluxo normal.
- Fallback manual: `npx vercel deploy --prod`.
- Antes de qualquer deploy que inclua migração, aplique no banco de produção:
  `npx prisma migrate deploy` (com `DATABASE_URL` de produção).

### GitHub Actions e Dependabot

Os workflows estão **ativos em `.github/workflows/`** (com cópias de referência em `docs/ci/`):

- `.github/workflows/ci.yml` — em `push` para `main` e `pull_request`: jobs `typecheck`, `lint`
  (ESLint CLI flat config), `unit-tests` (`npm test`), `build`, `security-audit`
  (`npm audit --audit-level=high` + varredura de segredos acidentalmente versionados) e `e2e`
  (`npx playwright install --with-deps chromium` + `npm run test:e2e`, publicando
  `playwright-report/` e `test-results/` como artifact em falha).
- `.github/workflows/codeql.yml` — CodeQL `javascript-typescript` com `security-extended` em push,
  pull request e agenda semanal.
- `.github/dependabot.yml` — atualizações semanais para `npm` (agrupadas em dev/prod) e
  `github-actions`.

`npm run lint` roda de forma não interativa via `eslint .` usando `eslint.config.mjs` (ESLint 9 flat
config com TypeScript, React Hooks, plugin Next.js e regras de segurança como
`security/detect-eval-with-expression`).

Regra de `DEMO_MODE` no CI/deploy: o job de build fornece `AUTH_SECRET` e `ENCRYPTION_KEY` de CI e não
define `VERCEL_ENV`; o runtime de produção na Vercel (`VERCEL_ENV=production`) é fail-closed para
`DEMO_MODE=true`, `ALLOW_LOCAL_DEMO_MODE=true` e `E2E_DISABLE_RATE_LIMIT=true`. O E2E roda localmente
na porta 3100 com `DEMO_MODE=true` e `ALLOW_LOCAL_DEMO_MODE=true`, allowlist que nunca é aceita em
`VERCEL_ENV=production`.

### Registro operacional (implementações, implantações e configurações)

Toda entrega deve ser registrada por `scripts/operations-log.mjs` (Node ESM sem dependências
externas) em `docs/IMPLEMENTATION_LOG.md` (relatório legível gerado) e `docs/operations-log.json`
(dados estruturados), versionados juntos:

- `npm run log:implementation -- --title "..." --summary "..." --version 1.13 --type feat --status implemented --verify "npm test|passed|..."` — captura automaticamente branch/HEAD, arquivos alterados, verificações informadas e um snapshot de configuração (nomes de variáveis do `.env.example`, presença de `.env*` locais, scripts npm, dependências diretas, modelos/enums/migrações Prisma, Vercel, Next.js, middleware/CSP, workflows de CI/Dependabot e SHA-256 dos arquivos de configuração), com diff em relação ao snapshot anterior.
- `npm run log:deploy -- --environment production --status ready --version 1.13 --commit <hash> --url https://myplanejafinance.vercel.app --note "..."` — registra a implantação e a vincula à implementação mais recente (ou use `--implementation <id>|none`).
- `npm run log:config -- --note "..."` — registra apenas um snapshot de configuração, sem implementação de código.
- `node scripts/operations-log.mjs history --limit 6` — importa commits recentes do Git como linha de base histórica (idempotente por hash).
- `npm run log:render` — regenera `docs/IMPLEMENTATION_LOG.md` a partir do JSON.
- `npm run log:check` — valida integridade referencial, IDs únicos e ausência de segredos ou caminhos absolutos de usuário no registro; deve passar antes do PR.

Privacidade: a rotina **nunca** lê `.env`/`.env.local` nem grava valores de variáveis de ambiente,
tokens, senhas, chaves ou PII. Apenas nomes declarados no `.env.example`, booleanos de presença de
arquivos locais, metadados públicos e hashes SHA-256 de arquivos de configuração são persistidos.
`docs/IMPLEMENTATION_LOG.md` é gerado: não editar manualmente.

## 14. Testes e qualidade

- `npm run typecheck` — TypeScript estrito (`tsc --noEmit`).
- `npm run lint` — ESLint CLI (`eslint .`) com flat config `eslint.config.mjs` (Next.js 15,
  TypeScript 5.7, React Hooks e regras de segurança), não interativo, exit code 0.
- `npm test` — testes unitários/integração com Vitest.
- `npm run test:watch` — Vitest em modo watch.
- `npm run build` — `prisma generate && next build`.
- `npm run test:e2e` — Playwright E2E (sobe o app em `DEMO_MODE=true` na porta 3100 com
  `ALLOW_LOCAL_DEMO_MODE=true` e `E2E_DISABLE_RATE_LIMIT=true`).
- `npm audit --audit-level=high` — 0 vulnerabilidades high/critical (SheetJS 0.20.3 oficial;
  overrides `deepmerge-ts@8.0.2` e `effect@3.22.1`).
- `npm run ocr:vendor` — copia/baixa e verifica SHA-256 dos assets OCR em `public/ocr/`.
- `npm run docs:generate` — regenera `docs/REFERENCE.md` e o Apêndice A de `docs/TECHNICAL_DOCS.md`.
- `npm run docs:pdf` — regenera `docs/Documentacao-Tecnica.pdf` e `docs/Manual-do-Usuario.pdf`
  (Playwright `page.pdf()`, versão 1.13).
- `npm run log:implementation` / `log:deploy` / `log:config` / `log:render` / `log:check` — registro
  operacional versionado de implementações, implantações e configurações (ver seção 13).
- `npm run import:clean-metadata` — limpeza idempotente de `ImportBatch.metadata.bank` legado
  (remove `bankCode`/`profileId`/`adapterId`, preservando `balanceVerified`/`openingBalance`).

### Vitest

```bash
npm test
```

A suíte cobre **537 casos em 56 arquivos** em `tests/`, incluindo os **16 casos de
`import-integrity.test.ts`** (reconstrução geométrica `14+5,91→145,91`, `15+,33→15,33`, `1.234+,56→1.234,56`,
`04+/09→04/09`, duas colunas com 34 compras incluindo `02/09`, `03/09` e 6× `04/09`, datas com espaço
acidental, separação forçada com `amountSuspect/needsReview/parseWarnings`, inteiro sem `,XX` sinalizado,
`skippedLines` com `DATA_SEM_VALOR`/`DATA_INVALIDA`, `parseCreditCard` sem encargos residuais e
`declaredInvoiceTotal: null` → `UNVERIFIABLE`, prova de fechamento em `BigInt` detectando R$ 140,33 e
zerando ao corrigir `5,91→145,91` e `15,00→15,33`, neutralidade de `TRANSFER`/`INCOME` e abatimento de
`REFUND`, tolerância máxima de 1 centavo com clamp, contrato Zod `.strict()` e persistência demo com
preservação de overrides), os **3 casos de `import-integrity-api.test.ts`** (`preview-diff` com valor
editado no `cleanFingerprint`, `POST /api/import` em modo demo persistindo `manualAmountOverride`/
`manualTypeOverride` e auditoria anônima, rejeição `422` de campos extras/flag inválida/tipo fora do
enum/valor sub-centavo) e os **2 casos de `import-integrity-prisma.test.ts`** (cliente Prisma
simulado para `createTransaction` e `replaceImportedTransaction`, incluindo proteção de
`manualTypeOverride` preexistente), além dos **4 casos de
`money.test.ts`** (fonte única monetária em centavos, rejeição de espaços internos, formatos BRL/OFX/Excel
com ponto decimal de 1–2 casas), **4 casos de `caixa-incident.test.ts`** (fixture CAIXA sintética:
`5,38 D` literal e recuperação de `538 D`/`5 38 D`/`5, 38 D` pela cadeia de saldos, divergência não
reparável com `balanceVerified=false` e tabela/CSV), **13 casos de `audit-regressions.test.ts`**
(Excel `25.5`, datas inexistentes, extração valor × saldo/ano, `parseRate` decimal, data manual
`YYYY-MM-DD`, `addMonths`/ciclo de fatura, futuro no dia corrente, Parecer sem duplicar assinaturas,
`daysLessInDebt`, fator mensal 90 dias, consignado `outstandingReported`, estornos de fatura, C/D
colado e ausência de corte de 2.000 no dashboard Prisma), **5 casos de `security-hardening.test.ts`**
(segredos/placeholders/IP_HASH_SALT, bypass E2E, sanitização de CNPJ alfanumérico/rubricas de
holerite, smart-parse sanitizado antes da IA) e os **18 casos de `security-api.test.ts`** (inclui
2FA `start` sem rebaixar 2FA ativo e rate limit), além dos **10 casos de
`duplicates-engine.test.ts`** (motor puro de duplicidades em centavos/data civil UTC, níveis
`HIGH`/`MEDIUM`/`LOW_SANITIZED_COLLISION`, contas diferentes sem bloqueio × revisão cross-account,
legado sem conta, placeholders sanitizados, cartão/parcelas/faturas/holerite, recomendação
determinística incluindo prioridade manual por valor ajustado, agrupamento 3+, dispensa e intra-lote) e os **11 casos de `duplicates.test.ts`**
(POST/PATCH com `409 DUPLICATE_DETECTED`, `allowDuplicate`/`dismissDuplicatePairs`, auditoria sem
PII, scan com filtros e DTO anonimizado sem banco/fingerprint, CSRF/401/Zod strict/rate limit 20/5
min, resolução atômica com último registro/optimistic locking/anti-IDOR, caso real
`DEBITO PRESTACAO HAB` 22→21 e –R$ 3.679,07→–R$ 2.495,81, `RefundPocket` com clamp em zero,
desvinculação com restauração da ponta oposta/snapshots/`Account.balance`, importação
cross-account/intra-lote/legado com `SKIP_DUPLICATE` e override explícito), os **13 casos de
`transaction-type.test.ts`** (caso 07/12/2026 PIX R$ 2.000,00: mesma conta nunca vira TRANSFER e
contas distintas conciliam; helpers puros de tipo/categoria; transições `EXPENSE`/`INCOME`/`REFUND`/
`TRANSFER` com remapeamento de `Category.kind`, escopo e `MonthlySnapshot`; `RefundPocket` com `409
CONFIRM_REVERSE_POCKET_REQUIRED` e clamp em zero; desvinculação `409 CONFIRM_UNLINK_REQUIRED` de
fatura, holerite e par cross-account com restauração da ponta oposta; override manual preservado em
`reconcile*` automático e no `replaceImportedTransaction`/`preservesManualType`; `403` CSRF, `401`,
`404`, `422` categoria incompatível/extras), os **6 casos de `transaction-type-prisma.test.ts`**
(regressão do caminho Prisma com cliente simulado: edição comum de tipo/descrição/categoria grava
`updateMany` quando não há transição de cofre, desvinculação atômica com ponta oposta e bloqueio de
`CONFIRM_UNLINK_REQUIRED` no repositório, além de `manualAmountOverride` automático ao alterar valor
importado, parâmetro explícito e isolamento de lançamento `MANUAL`), os **7 casos de
`manual-amount-override.test.ts`** (marcação automática de valor importado com `false` explícito sem
suprimir, parâmetro explícito/limpeza e preservação em edições comuns, `MANUAL` fora do indicador,
reconstrução de snapshots por valor/data incluindo mês de origem esvaziado, Zod `.strict()`,
`preservesManualAmount` no diff com preservação/limpeza no `replaceImportedTransaction`, merge de
candidato de duplicidade e auditoria sem descrição/valores), os **8 casos de `bi-engine.test.ts`**
(agregação BigInt 0,10+0,20=0,30, neutralidade TRANSFER/REFUND, KPIs MoM/YoY, Waterfall com prova de
fechamento, filtros/cross-filter/manualOnly, Pivot e drill-through, decomposição/Small Multiples,
What-If puro e dataset Base-100 sem valores em reais/PII), os **5 casos de `bi-qa-parser.test.ts`**
(tokens PT/EN, sinônimos, rejeição de chaves extras/valores inválidos e sanitização XSS), os **7 casos
de `bi-persistence.test.ts`** (layout `validateLayoutInput`, CRUD/CSRF/401/413/422/anti-IDOR de
workspaces e bookmarks, filtros persistidos sem busca/faixa/What-If e auditoria sem nomes/valores) e
os **3 casos de `bi-ui-ssr.test.ts`** (Modo Discreto e Modo Índice no SSR sem valores em DOM,
`aria-label` ou `title`), os **17 casos de `import-diff.test.ts`** (hash SHA-256 local determinístico e normalização de texto; correlação pura
1-para-1 de `BANK_STATEMENT`/`CREDIT_CARD`/`PAYSLIP`/`FINANCING_VEHICLE`/`OTHER_EXPENSE` sem colapsar
duas ocorrências legítimas idênticas no mesmo dia; metadados ignorando nulo/ausente e status/counters;
`preview-diff` read-only e reimportação idêntica sem duplicar com `AuditLog import.confirmed` só de
contadores; diffs de valor/data/descrição com `KEEP_EXISTING` default, `REPLACE` preservando curadoria
e `CREATE_NEW`; `RefundPocket` com `409 CONFIRM_REVERSE_POCKET_REQUIRED`, clamp em zero, optimistic
locking e anti-IDOR; holerite provisório bloqueado vs definitivo e upgrade provisório → definitivo
substituindo por padrão com preservação do cabeçalho quando `replaceDocumentMetadata:false`;
`overdraftLimit` nulo, retroatividade e recusa de metadados no extrato; cartão/financiamento/outras
despesas via API; LGPD/Zod `.strict()`/anti-IDOR; paridade i18n e SSR do painel com Modo Discreto),
os **16 casos de `multi-account.test.ts`** (HMAC-SHA256 determinístico por `(userId, chave normalizada)`, isolamento
entre usuários, rejeição de ausência/pepper curto em produção e chave efêmera em dev/demo, criação
sequencial `Conta 01`/`Conta 02`/`Conta 03`, resolução por token efêmero e bloqueio de IDOR/conta
arquivada, importação retroativa sem sobrescrever saldo/abertura/data/checksum, preservação de
`overdraftLimit`, fórmulas consolidadas sem abater saldo positivo no cheque especial, defasagem de
datas de corte, competência retroativa por conta, filtro `Todas as contas`/conta, reconciliação
cross-account PIX/TED_DOC com valor exato/±1 dia/ambiguidade, badge
`Transferência entre contas próprias`, `ImportBatch.metadata.bank` fechado e sanitização
idempotente de legado, DTOs/CSV/demonstrativo sem identidade bancária e CSV `CWE-1236`), os **22
casos de `bank-statements.test.ts`** (regressão golden Itaú Uniclass contra o parser legado, CAIXA
OCR/texto/tabela de 7 colunas/CSV/checksum/titularidade truncada/prestação habitacional, tolerância a
ruídos reais de OCR e renderização em alta resolução, catálogo de
17 perfis + COMPE/ISPB/BANKID, Banco do Brasil/Santander/Inter/Nubank/Bradesco/Next/C6/Sicredi/Sicoob
e demais bancos sintéticos, fallback genérico, baixa confiança acionável e mapeamento manual com
inversão de sinal) e a regressão do incidente de login
(`security-core.test.ts` (29) e `security-api.test.ts` (18)): 1 falha não bloqueia / bloqueia no limite /
não estende durante o bloqueio / desbloqueia ao expirar e zera o contador; falha isolada antiga não
soma após a janela; `Retry-After`/`retryAfterSeconds`/texto coerentes em 45 s, 15 min e 60 min;
falha do Upstash retorna `503 SERVICE_UNAVAILABLE` (nunca `429`) com logs `auth.*` sem PII; `EVAL`
atômico no endpoint raiz + auto-cura `TTL=-1` (`rate_limit_ttl_healed`); hard cap de `lockedUntil`
corrompido; extração determinística de IP e isolamento por `(email, ipHash)` — além de `pwa.test.ts`
(10) — manifest
standalone/ícones `any` e `maskable` separados, verificação física dos PNGs (`180×180`, `192×192`,
`512×512`, RGB opaco), análise estática do `public/sw.js` (bypass de `/api/`, `?_rsc=`, não-`GET`,
`Authorization`, ausência de rotas autenticadas, `CLEAR_ALL_CACHES` same-origin), headers de `sw.js`
em `next.config.mjs`, exclusões/CSP (`manifest-src`, `worker-src`, `img-src`) no `middleware.ts`,
paridade i18n das chaves de instalação/offline e SSR da página offline — além de
`insights-core.test.ts` (24) —
DTOs estritos sem PII/over-serialization, `findSensitiveKeysDeep`, modo índice sem valores absolutos,
`normalize-index` (zero/negativos/`null`/divisão por zero/precisão), motor de cenários
(Price/Avalanche/penhascos/consistência de escopo), sanitização CSV/SVG (`CWE-1236`/anti-XSS),
endpoints `/api/insights/charts` (401, anti-IDOR, `Zod.strict`, headers privados, `mode=index`,
rate limit 60/min com `Retry-After`) e `/api/insights/export-audit` (CSRF `CSRF_BLOCKED`/
`CSRF_REJECTED`, `AuditLog` `privacy.report_exported` sem PII), além de paridade i18n e SSR do
`<AmountValue />`/`PrivacyShieldBar` em Modo Discreto — e os `security-core.test.ts`
(29), `session-cookie.test.ts` (3), `security-api.test.ts` (18) e `refund-pocket-atomic.test.ts` (5) —
`DEMO_MODE` fail-closed, `__Host-cf_session`/fallback/limpeza, `Sec-Fetch-Site`/`CSRF_REJECTED` +
auditoria, `getAllowedOrigins`, CSV Formula Injection (`CWE-1236`), limites de payload (`bulk-category`
> 500 IDs, import > 2 MB/5000 linhas, smart-parse > 32 KB), anti-ReDoS (< 200 ms em 50 KB,
> incluindo padrões mascarados, conta CAIXA e titular truncado),
  concorrência/estorno atômico do `RefundPocket` (duplo crédito/estorno, PATCH + bulk, DELETE com
  `confirmReversePocket`, `409 CONFIRM_REVERSE_POCKET_REQUIRED` e auditoria), `/api/health` minimizado +
  `/api/health/details` com `timingSafeEqual`, hardening de Markdown (`skipHtml`/`urlTransform`),
  rate limit distribuído fail-closed, reset-password com bloqueio duplo IP+e-mail, rate limits de
  register/smart-parse/reconcile, lockout por `(email, ipHash)` com fake timers/Turnstile,
  `security-events` anti-IDOR sem PII, `AuditLog` (`privacy.account_exported`, `transaction.delete`,
  `merchant_rule.*`, `security.csrf_rejected`) e paridade i18n — além de paridade de dicionários i18n, detecção/normalização de locale, categorias padrão x customizadas, métodos de pagamento, códigos de erro de API, `labor-law` bilíngue, matriz de `resolveAmountTone`, renderização SSR de `<AmountValue />` em pt-BR/en-US, schemas bilíngues e `PATCH /api/account/locale` (CSRF, auth, `Zod.strict`, persistência e cookie): remoção de
CPF/CNPJ (inclusive parcialmente mascarados `***.123.456***`, `***.123.456-**`, `###.123.456-##`,
`XXX.123.456-XX`, `**.***.***/0001-**`, `XX.XXX.XXX/0001-XX`)/cartão/conta (inclusive CAIXA/multibanco
`DDDD/DDDD.DDDDDDDDDDDD-D` e `DDDD.DDD.DDDDDDDDDD-D`)/endereço/PIS/matrícula/contrato/chave Pix
aleatória, cartão mascarado, linha digitável de boleto, raiz de CNPJ de MEI, homoglyphs, titular
dinâmico sem rótulo e titular truncado (prefixo de 2+ tokens significativos),
preservação de códigos internos curtos (`Nr. Doc`) e de descrições comerciais, terceiros em Pix/TED,
zero PII no payload/metadata fechados do import, preservação de `Account.overdraftLimit` quando o
extrato não informa limite (CAIXA) versus atualização quando informa (Itaú), parsers de
extrato/holerite/fatura/financiamento/outras despesas, extratos multi-banco (Itaú golden, CAIXA
texto/OCR/tabela/CSV/checksum, perfis COMPE/ISPB/BANKID, fallback genérico, mapeamento manual),
reconstrução espacial de PDFs (1 e 2 colunas, tabela de 7 colunas, linhas quebradas, saldo diário,
datas DD/MM com inferência de ano, lançamentos futuros), leitura de Excel multi-abas
(`.xlsx`/`.xls`, datas seriais), classificação heurística multi-instituição, reconciliação anti-duplicidade, classificador
N1-N4 com spread vs. CDI e Avalanche, geração do parecer com e sem metadados importados, persistência
e atualização de contratos em `Debt`, evolução mensal (série, deltas, status, exclusão de
TRANSFER/REFUND/futuros e dicas), patrimônio com investimentos, proteção contra divisão por zero, reset
financeiro (escopo, idempotência e preservação de categorias/conta), filtros de período (mês atual,
último mês e janelas de 15 a 180 dias), ciclo de fatura de cartão, layouts reais de fatura em duas
colunas e ruído de boleto/resumo, sincronização de conta/dívidas/recorrências após importação,
reconciliação de pagamento de fatura, CRUD de investimentos, categorização por
palavra-chave/regra/fallback, reembolso fora da RMSP, métricas do dashboard, parsing de valores, as fixtures sintéticas de holerites (valores, datas e contratos fictícios: vencimentos, PLR, férias/1/3/abono, INSS/IRRF, adiantamento `TRANSFER`, exclusão de `BASE / OUTROS`, FGTS informativo, provisório ↔ definitivo, competência x data de caixa, reparo de mojibake CP850, dicionário legal trabalhista, saldo de consignado preservado com valor devedor simbólico e transição de contratos sintéticos), reconciliação de
TEDs salariais (adiantamento/líquido/13º base 1301), inferência de `paymentMethod`, drill-down de
categorias com subtotais Pessoal + Profissional, consolidação e CSV anonimizado da aba Despesas de
trabalho, categorias padrão **Outros** e **Outras Receitas** (13 categorias, fallback de categorização
para receitas vs. genéricos/avulsos vs. varejo em Compras e Outros, provisionamento idempotente e
backfill de `keywords`), cadastro de categorias `INCOME`/`EXPENSE` com `keywords` normalizadas, cor
padrão automática por tipo, slug único com sufixo `-2`/`-3`, duplicidade 409, payload inválido/extra
(Zod `.strict()`), CSRF, IDOR, auditoria `category.create` e `revalidateFinancialPaths()`,
categorização por palavras-chave personalizadas (prioridade sobre o dicionário, `MerchantRule`
compatível com o fluxo e fallback `Outras Receitas`/`Outros`), PATCH/DELETE de categorias
(nome/cor/keywords, nome duplicado, payload inválido, CSRF, IDOR, bloqueio de padrão, migração de
transações/regras para **Outras Receitas** em `INCOME` e para **Outros** em `EXPENSE`),
reclassificação individual e em lote de lançamentos com `MerchantRule` e recálculo do Dashboard,
seletor de meses retroativos (`buildMonthHistory`, `snapshotHealthStatus`, `buildPeriodComparison`,
`accumulatedBalanceUntil`, navegação `shiftMonth`/rótulos e `getDashboardData({ month })` alimentando
isoladamente Conta corrente, Despesas de trabalho, Cartão por `referenceMonth`/`dueDate` e Holerite por
competência/`payDate`), reconciliação bidirecional Extrato ↔ Fatura (padrões normalizados, janela
-7/+15 dias, tolerância R$ 1,00/2%, soma das compras vinculadas, pagamento parcial, extrato antes e
fatura antes, virada de mês, diferença de centavos, vínculo de `TRANSFER` já convertido,
`reconcileExistingUserDuplicates` idempotente e reconstrução dos snapshots), adiantamento quinzenal
(`2821` e variações textuais sempre como `TRANSFER`, fechamento contábil
Vencimentos − Descontos Efetivos − Adiantamento = Líquido, blindagem no repositório, crédito
`PIX`/`TED_DOC` sanitizado nas duas ordens, janela -20/+5 dias, tolerância R$ 0,05 e 13º por rubrica ou
base 1301), hash de códigos de recuperação, schemas Zod de cadastro, login, transações, contratos,
investimentos, reset e importação, bloqueio de login com fake timers, geração de 10 códigos, uso único,
TOTP com anti-replay e bloqueio das 3 últimas senhas.

### Playwright

```bash
npx playwright install chromium
npm run test:e2e
```

A suíte sobe o app em modo demo na porta `3100` (`DEMO_MODE=true`, `ALLOW_LOCAL_DEMO_MODE=true`,
`E2E_DISABLE_RATE_LIMIT=true`, `NEXT_PUBLIC_APP_URL=http://localhost:3100`). Em CI, o workflow instala o
Chromium e publica o relatório em caso de falha. São **88 cenários E2E em 22 arquivos**, incluindo os
**2 cenários de `e2e/import-integrity.spec.ts`** (fixture `e2e/fixtures/credit-card-divergent.csv`:
fatura com divergência de R$ 140,33, bloqueio fail-closed, alerta vermelho e contador em **A revisar**,
edição inline de valor com validação/erro e `Enter`, badge **Valor alterado manualmente** + detalhe
`Original lido → Ajustado`, banner, restauração do original, recálculo da prova em tempo real até
**Fatura reconciliada**, Modo Discreto mascarando valor/detalhe/warning/prova, troca inline de tipo
para Estorno/Transferência/Entrada com cor semântica, categoria compatível (`Outras Receitas`),
badge **Tipo alterado manualmente**, checkbox de confirmação com diferença exata, envio e persistência
dos selos em `/transacoes` e no Dashboard; e linha datada sem valor no card **Linhas ignoradas / não
reconhecidas**, bloqueio até o checkbox consciente e liberação após confirmação), o cenário de `e2e/caixa-parsing.spec.ts` (CSV
sintético CAIXA com `538 D` corrigido para `R$ 5,38`, saldo reconciliado e DOM sem PII), 1 de
`e2e/manual-amount-override.spec.ts` (correção de valor de lançamento importado com alerta dinâmico,
selo “Valor ajustado manualmente” persistente na lista/modal/dashboard e preservação após editar a
descrição), 6 de `e2e/bi-studio.spec.ts` (cross-filter/slicers sincronizando KPI/Waterfall/Matriz/3D,
Pivot com drill-through, Modo de Foco com `Esc` restaurando foco, Q&A local, edição de layout por
teclado + bookmark persistente após reload + restaurar padrão, Modo Índice Base-100 sem BRL na
rede/DOM e Modo Discreto mascarando DOM/atributos/3D, toggle 3D|2D|Tabela, presets de câmera, fallback
2D forçado sem WebGL e mobile 390px sem overflow, sempre com zero requisições externas/violações CSP),
9 de
`e2e/security-hardening.spec.ts`, 6 de `e2e/insights-studio.spec.ts`, 5 de `e2e/pwa.spec.ts`, 4 de
`e2e/import-multibank.spec.ts`, 1 de `e2e/multi-account.spec.ts`, 2 de `e2e/import-diff.spec.ts`, 2 de
`e2e/transaction-type.spec.ts`, 4 de `e2e/duplicates.spec.ts` e os demais cenários de autenticação,
categorias, histórico, holerite, escopo, idioma e reset. Os 4 cenários de `e2e/duplicates.spec.ts`
cobrem o alerta pré-lançamento manual (`Não lançar` mantém 1 registro × `Lançar mesmo assim` cria o 2º),
o modal **Detalhamento de gastos por categoria** com coluna **Conta** anonimizada, destaque âmbar e
exclusão no Drawer **Revisar duplicidades** com atualização imediata de totais/pílulas/linhas, o banner
do Dashboard + **Manter ambas (não é duplicidade)** persistindo após reload com aba **Ignoradas**/
**Voltar para revisão** e Modo Discreto, e a paridade en-US + mobile 390 px (coluna `Account`, banner e
Drawer traduzidos, foco inicial no `X`, focus trap/Esc e tela cheia sem banco/COMPE/ISPB/fingerprint). Os 2 cenários de `e2e/transaction-type.spec.ts` cobrem o caso
07/12/2026 (R$ 2.000,00 PIX) conciliado como `TRANSFER` entre Conta 01/Conta 02: edição em
`/transacoes` com aviso de vínculo, botão/modal “Desvincular e alterar tipo”, alteração para Saída e
depois Entrada, categoria fallback automática (`Outros`/`Outras Receitas`), cores semânticas
(`transfer`/`out`/`in`), selo “Tipo ajustado manualmente”, persistência após reload, ponta oposta
restaurada e recálculo no `/dashboard` e na Evolução Mensal; e a paridade en-US (rótulos, avisos,
modal, categoria `Other Income` e selo `Manually adjusted type`). Os 2 cenários de
`e2e/import-diff.spec.ts` cobrem o fluxo assistido em pt-BR (primeira importação como
`Documento novo`; reimportação idêntica com aviso “Documento idêntico já importado em …”, contadores
`0 novos · 2 idênticos (ignorados) · 0 com diferenças`, link para o Dashboard, envio desabilitado e DOM
sem banco/COMPE/ISPB; documento modificado com painel lado a lado `Atual no sistema` × `Novo no
arquivo`, delta e `Manter todos os atuais` devolvendo `keptCount:1`/`skippedIdenticalCount:1`;
`Substituir` gravando o novo valor; e Modo Discreto `Ctrl+Shift+H` mascarando before/after/delta com
`data-masked="true"` e restauração ao alternar) e a paridade en-US do painel/contadores/Modo Discreto.
O cenário de
`e2e/multi-account.spec.ts` importa dois extratos sintéticos em `Conta 01` e `Conta 02` pelo wizard
(com seletor obrigatório de conta, aviso com `displayAlias` e DOM sem nome/sigla/COMPE/ISPB de
banco), confere `GET /api/accounts` com DTO anônimo + `consolidated`, valida no `/dashboard` o
**Demonstrativo Consolidado por Conta (Anonimizado)** (linhas = rodapé `TOTAL CONSOLIDADO` = card de
saldo consolidado), o alerta âmbar de datas de corte divergentes, os cards de saldos positivos/uso
total de cheque especial/limite total/limite disponível, o filtro `Todas as contas (Consolidado)` ↔
`Conta 01` sincronizado com `?account=`, e o **Modo Discreto** (`Ctrl+Shift+H`) mascarando os
montantes no DOM. Os 3 cenários de `e2e/dashboard-drilldown.spec.ts` (v1.9) validam o drill-down em
Drawer: PT desktop (abertura por clique/`Enter`/`Space`, `X`/`Esc`/overlay, *Anterior/Próximo*,
somas linha a linha = card, CSV auditado `accountsConsolidated`/`CWE-1236`, abas/filtros/ordenação de
Entradas e Saídas, toggle de neutros `TRANSFER`, foco restaurado, focus trap e Modo Discreto em
DOM/`aria-label`/`title`/barras), PT com URL (`?detalhe=` preservando `account=all`/`month=`,
retroativo, deep link, `?detalhe=inválido` ignorado, atalho `?account=<id>`, limites, resultado,
MoM só com histórico real, destaque de linha no desktop) e en-US + mobile 390 px (rótulos
traduzidos, Drawer em tela cheia, fechamento ao clicar conta com rolagem/destaque e DOM sem
banco/PII). O arquivo `tests/dashboard-drilldown.test.ts` cobre Vitest em centavos, fórmulas,
exclusões, neutros, retroativo, CSV, Zod e i18n. Os 4 cenários de `e2e/import-multibank.spec.ts` cobrem upload de
fixture sintética Itaú Uniclass com badge neutro (`Extrato reconhecido (padrão dedicado)`)/confiança/
camada 1, saldo não verificável e exigência de escolha de conta; CAIXA “Extrato por período” com
saldo reconciliado/fórmula, seletor obrigatório de conta, filtro **A revisar**, pré-visualização sem
PII e payload de `POST /api/import` sem PII com `metadata.bank` fechado (`parserLayer`/`accountId`,
sem `adapterId`/`profileId`/`bankCode`); fallback genérico camada 3 com selo de saldo e paridade
pt-BR/en-US; layout inédito com mapeamento manual camada 4, confiança 100% e amostra do smart-parse
sanitizada. As fixtures em
`e2e/fixtures/statements/` usam somente dados fictícios. Os 5 cenários de `e2e/pwa.spec.ts`:
`/manifest.webmanifest` público 200/standalone sem redirect; headers de `/sw.js` e ícones/apple-touch-icon
200 `image/png`; `/offline` em desktop/mobile 390×844 pt-BR/en-US sem erros/CSP; Service Worker em
produção cacheando apenas `/offline` + `/icons/*`, nunca `/api/*`/`?_rsc=`/páginas autenticadas, com
logout limpando o `CacheStorage`; `<InstallAppCard />` com botão Android via
`beforeinstallprompt` e passo a passo iOS Safari. Os 6 cenários de `e2e/insights-studio.spec.ts`: renderização dos 10 gráficos
em desktop sem erros de console/CSP e sem requisições externas; Modo Discreto por atalho/botão sem
valores em DOM/`aria-label`/`title` + auto-proteção por blur; Modo Índice com `GET
/api/insights/charts?mode=index` sem valores absolutos + exportação CSV/SVG com auditoria e marca
d'água; lente de escopo, drawer sanitizado, simulador local com zero rede, Raio-X, tabela acessível
e CSV sem fórmula; mobile 390px em en-US/dark sem overflow; logout limpando DOM/cache e encerrando
acesso. Os 9 cenários de `e2e/security-hardening.spec.ts`: exclusão de despesa `PROFESSIONAL RECEIVED` com modal/cancelamento/
estorno no cofre; tentativas inválidas com mensagens dinâmicas + banner do Dashboard + cartão
**Atividade recente de segurança** em pt-BR/en-US; **503 com aviso visual distinto de indisponibilidade
(`login-service-unavailable`) + 429 com contador regressivo real (2 s) liberando o botão sem persistir
storage + login com sucesso após o desbloqueio**; bloqueio `ACCOUNT_LOCKED` em en-US com mensagem
dinâmica, contador `15:00` e botão desabilitado (bloqueio real confirmado via API); `/api/health`
minimizado e `/api/health/details` 401; `/manual` pt/en sem HTML/links perigosos e sem violação de CSP;
`/importar` + OCR sem requisições externas (assets `/ocr/`); CSV com `=HYPERLINK(...)` neutralizado por
`'`; `CSRF_REJECTED` para `Sec-Fetch-Site: cross-site`/`same-site`). Os testes cobrem o cadastro com confirmação dos 10
códigos, a recuperação de senha por código e por TOTP, o ciclo completo de 2FA (start, enable, TOTP,
código de recuperação, reutilização e disable), a importação multi-documento (lote com metadata, rejeição
de texto livre, wizard e seleção de tipo), a sincronização de conta/dívidas e o Dashboard saindo de
`R$ 0,00` após extrato + cartão + financiamento, o seletor de mês, o parecer (quatro seções, exportação
e API), a evolução mensal (página, API e estado vazio), a carteira de investimentos
(criar/atualizar/remover), o reset financeiro (senha + `ZERAR`, preservação da conta e estado vazio) e
o acesso às páginas `/termos` e `/privacidade`. Os testes E2E incluem também o seletor de idioma
(`PT | EN`) em `/login` e no fluxo autenticado (dashboard nas 4 abas, `/transacoes`, `/evolucao`,
`/configuracoes` e `/manual`), persistência de `cf_locale`/`User.locale` após reload, formatação BRL
em `en-US`, tons semânticos `in`/`out`/`transfer`/`neutral`, preservação de `Category.color` nos
badges e retorno completo para `pt-BR`, além da importação de
holerite pelo wizard (PDF local, receitas/descontos/leis trabalhistas, segregação de descontos
efetivos x adiantamento na pré-visualização e visão de holerite), a
substituição provisório → definitivo com reconciliação de TEDs e preservação do consignado, o
drill-down de categorias e a aba **Despesas de trabalho** com confirmação de recebimento, vínculo de
crédito do extrato e exportação CSV anonimizada, além das categorias **Outros**/**Outras Receitas**,
reclassificação inline no Dashboard e no drill-down com recálculo imediato do gráfico e memorização de
regra, edição em lote em Lançamentos, gerenciador de categorias (cadastro de categorias de
Entrada/Receita e Saída/Despesa com seções, cores e palavras-chave; edição de nome/cor/palavras-chave;
exclusão de customizada migrando para Outros/Outras Receitas), o atalho **+ Nova categoria** no
`CategoryMenu` com aplicação imediata ao lançamento, a filtragem por tipo nos seletores e no modal
**Novo lançamento**, a categorização por palavras-chave personalizadas na importação, a memorização de
regra na pré-visualização de `/importar`, o seletor **Meses anteriores** (grade de meses, farol,
micro-indicadores, setas ◀/▶, sincronização das 4 abas do Dashboard e Voltar para Mês atual), a não
duplicidade entre compras do cartão e pagamento da fatura no extrato, os filtros rápidos e badges de
conciliação, a ação manual **Conciliar como pagamento de fatura** e a separação visual de **Descontos
Efetivos** x **Adiantamento Quinzenal (Transferência neutra)** na aba Holerite.

### Cenários críticos a testar

1. Cadastro com login automático → confirmação dos 10 códigos → dashboard.
2. Login demo e persistência de sessão.
3. Expiração de senha em 15 dias.
4. Reutilização das 3 últimas senhas.
5. Rate limit e bloqueio de 15 min com expiração automática.
6. 2FA start/enable/disable e login com código de recuperação.
7. Recuperação de senha por código de uso único e por TOTP (anti-replay).
8. Importação multi-documento com PII e verificação do payload.
9. Reconciliação de fatura/parcela sem duplicar despesa.
10. Deduplicação de reimportação.
11. Classificação N1–N4 e ordem Avalanche no parecer.
12. IDOR em transações de outro usuário.
13. CSRF com Origin inválida.
14. Exportação e exclusão de conta (LGPD).
15. Encerramento de todas as sessões.
16. Extrato CAIXA/multi-banco: detecção, checksum de saldo, mesma titularidade **A revisar** e payload
    sem PII com preservação de `overdraftLimit`.

## 15. Observabilidade

- `/api/health` é público e **minimizado**: retorna somente `{ "status": "ok" }` com
  `Cache-Control: no-store`, sem modo, versão, banco ou configuração.
- `/api/health/details` concentra o diagnóstico: exige `Authorization: Bearer <HEALTHCHECK_TOKEN>`
  (comparado em tempo constante via `crypto.timingSafeEqual` sobre SHA-256) **ou** sessão
  autenticada, retornando `{ status, mode, version, db: { configured } }`; sem credencial → `401`.
- `src/lib/logger.ts` centraliza logs JSON com redação de campos sensíveis; falhas de Redis no rate
  limit e falhas de auditoria geram log JSON estruturado sem PII.
- `global-error.tsx` registra erros de UI com `digest`, sem dados financeiros.
- Eventos estruturados de autenticação/limiter (sem e-mail, IP bruto, chave ou token):
  `auth.rate_limited` (429 de IP/e-mail), `auth.lockout_active` (429 de par ou freio global),
  `auth.lockout_hard_cap` (registro corrompido limitado ao teto), `auth.limiter_backend_error`
  (falha do Upstash → 503), `rate_limit_redis_failed`, `rate_limit_unavailable`,
  `rate_limit_ttl_healed` (auto-cura de `PTTL=-1`) e `security.login_global_throttle`.
- Alertas sugeridos: `security.csrf_rejected`, `security.login_global_throttle`, `auth.login_failed`,
  `auth.limiter_backend_error`, `rate_limit_redis_failed`/`rate_limit_unavailable`,
  `rate_limit_ttl_healed`, `auth.lockout_hard_cap`, erros 5xx e latência de APIs.

## 16. Roadmap técnico

Itens das Fases 1 e 2 concluídos nesta revisão (detalhados nas seções 5–9): `DEMO_MODE` fail-closed,
cookie `__Host-cf_session`, CSRF `Sec-Fetch-Site` + `APP_URL` unificado, anti CSV Formula Injection,
limites/anti-ReDoS, cofre atômico + estorno em `DELETE`, health minimizado, hardening de Markdown/
`pdfjs-dist`/OCR self-hosted/CSP, `xlsx` seguro, rate limit distribuído fail-closed com Redis, lockout
por `(email, ipHash)` + freio global, Turnstile opcional, Atividade recente de segurança, ESLint CLI flat
config, CI/CodeQL/Dependabot e testes/docs/PDFs atualizados.

Concluído também o **Laboratório Visual LGPD by design**: `PrivacyShieldBar`, Modo Discreto com
auto-blur, Modo Índice Base 100 server-side, Raio-X de Privacidade, DTOs estritos `chart-dtos`,
10 visualizações interativas em `charts/studio/`, endpoints `/api/insights/*` com rate limit e cache
privado, exportações seguras CSV/SVG/PNG/Print, limpeza de cache SWR e testes Vitest/E2E dedicados.

Concluído também o **PWA instalável Android/iOS** com manifest nativo, ícones `any`/`maskable` +
`apple-icon.png`, Service Worker mínimo sem cache de dados financeiros, página `/offline`
bilíngue, `<InstallAppCard />` discreto e limpeza de `CacheStorage` no logout.

Concluído também o **suporte multi-banco ao `BANK_STATEMENT`** em 4 camadas: adaptadores dedicados
Itaú Uniclass (regressão zero) e CAIXA “Extrato por período”, catálogo declarativo de 17 perfis
brasileiros (COMPE/ISPB/BANKID), fallback heurístico estrutural universal, smart-parse sanitizado
para baixa confiança e mapeamento manual assistido; sanitização reforçada de PII mascarada/conta
CAIXA/titular truncado com anti-ReDoS; metadados de importação fechados; preservação de
`overdraftLimit` quando ausente; e testes Vitest/E2E com fixtures sintéticas.

Concluído nesta revisão o **modelo multi-conta anonimizado v1.6**: `Account` 1:N com alias neutro e
campos de conciliação por conta; migração idempotente com backfill legado; pseudonimização
`HMAC-SHA256` com `ACCOUNT_HASH_PEPPER` >= 32 bytes fail-closed em produção e token efêmero apenas em
memória; seletor obrigatório de conta no wizard com rótulos neutros (zero nome/sigla/COMPE/ISPB/logo/cor
de banco em UI/API/RSC/erros/auditoria/exportações); `ImportBatch.metadata.bank` fechado sem
`adapterId`/`profileId`/`bankCode` + limpeza idempotente de legado; preservação de `overdraftLimit` e de
saldo/data em importação retroativa; reconciliação cross-account PIX/TED_DOC; fórmulas consolidadas de
saldo/positivos/cheque especial/limites; **Demonstrativo Consolidado por Conta (Anonimizado)** com
rodapé, alerta âmbar de datas de corte divergentes, filtro `?account=all|<id>`, competência retroativa
por conta, CSV `CWE-1236`, impressão/PDF e auditoria `privacy.report_exported`; e testes Vitest/E2E
dedicados.

Concluído nesta revisão o **diff de importação e substituição assistida v1.7**: `contentHash` SHA-256
local persistido em `ImportBatch` (migração idempotente `20261224000000_import_diff_detection`),
motor puro `src/lib/import/diff.ts` com pareamento 1-para-1 e regras por tipo de documento,
`externalRef` opaco de contrato de financiamento em `Debt`, diff de metadados do cabeçalho
(`replaceDocumentMetadata`), endpoints `POST /api/import/preview-diff` (read-only) e `POST /api/import`
retrocompatível (`resolutions`, `expectedUpdatedAt`, `overwriteManualFields`, `confirmReversePocket`),
substituição atômica com optimistic locking e ajuste atômico do `RefundPocket` (`GREATEST(0, balance -
delta)`), auditoria `import.confirmed` apenas com contadores, wizard com banner/contadores/painel lado
a lado/ações em lote/Modo Discreto/i18n e testes Vitest/E2E dedicados.

Concluída nesta revisão a **correção manual de valor com indicador de origem v1.12**:
`Transaction.manualAmountOverride` (migração idempotente `20261227000000_transaction_manual_amount_override`),
parâmetro `manualAmountOverride` no `PATCH /api/transactions/[id]` com marcação automática ao alterar
`amount` de lançamento importado (não suprimível por `false`; limpeza só sem mudança de valor;
lançamentos `MANUAL` nunca recebem o indicador), alerta dinâmico e selo “Valor ajustado manualmente” no
modal/lista/dashboard/drill-down/duplicidades/diff (`preservesManualAmount`), preservação/limpeza
coerente em `replaceImportedTransaction`, prioridade manual em duplicidades, auditoria apenas com flags,
reconstrução de snapshots em edição de valor/data (com atualização do mês de origem esvaziado) e testes
Vitest/E2E dedicados (PT/EN).

Concluída nesta revisão a **edição bidirecional do tipo de lançamento v1.8**: correção do caminho
Prisma de `updateTransactionAtomic` (edições comuns sem transição de cofre agora gravam o `UPDATE`),
`PATCH /api/transactions/[id]` com transições entre todos os tipos, isolamento `Category.kind` com
remapeamento automático para `outras-receitas`/`outros` e `422 CATEGORY_KIND_MISMATCH`, desvinculação
atômica de conciliações (`confirmUnlink`/`409 CONFIRM_UNLINK_REQUIRED`/`unlinkContext`, restauração da
ponta oposta do par `transferGroupId`), proteção atômica do `RefundPocket` preservada, flag
`Transaction.manualTypeOverride` (migração idempotente `20261224010000_transaction_manual_type_override`)
respeitada por reconciliações automáticas e pela substituição assistida do diff (`preservesManualType`),
endurecimento de `reconcileCrossAccountTransfers` (somente contas próprias distintas com `accountId`
não vazio; mesma conta nunca converte), UI `/transacoes` com seletor “Tipo de lançamento”, aviso de
vínculo, modal “Desvincular e alterar tipo”, categoria fallback automática, alerta âmbar do cofre,
erros traduzidos, selo “Tipo ajustado manualmente” e testes Vitest/E2E dedicados (PT/EN).

Próximos passos planejados:

- WebAuthn/passkeys como segundo fator resistente a phishing.
- Checagem de senhas vazadas (HIBP) no cadastro/troca (k-anonymity).
- `RefundPocketLedger` (livro-razão imutável de créditos/estornos) para auditoria financeira completa.
- Reavaliar expiração de sessão/senha (15 dias) com opção de "lembrar dispositivo".
- Opt-in explícito de Gemini (consentimento por usuário) e revisão de privacidade do provedor.
- Rotação gerenciada do `ACCOUNT_HASH_PEPPER` (KMS/Vercel Secrets) usando `fingerprintKeyVersion`.
- Tabela `Session` (revogação individual por dispositivo) e RLS no Neon.
- OpenTelemetry + Sentry com scrubbing de PII.
- Suporte a múltiplas moedas e cartões e integração Open Finance.
- Evoluir o diff de importação com sugestões de correlação aprendidas por estabelecimento (opt-in) e
  trilha auditável de substituições sem PII.

## 17. Limitações conhecidas

- O OCR é executado no navegador (assets self-hosted em `/ocr/`) e depende da qualidade da imagem;
  PDFs escaneados usam as 12 primeiras páginas por padrão (configurável no wizard). O download inicial
  dos modelos `por`/`eng` (~4,3 MB gzip) ocorre uma vez a partir da própria origem.
- A reconstrução espacial cobre a maioria dos layouts de 1 e 2 colunas, mas PDFs com tabelas muito
  irregulares podem exigir revisão manual.
- O parser de financiamento depende de rótulos textuais reconhecíveis no contrato.
- A classificação por IA depende de `GEMINI_API_KEY`; sem ela o fallback heurístico é usado. O texto
  enviado é sanitizado e limitado a 32 KB / 500 linhas.
- Cotações e indicadores dependem de APIs públicas.
- O modo demo não persiste dados e é proibido em `VERCEL_ENV=production`.
- Rate limit distribuído e lockout dependem de Upstash Redis em produção; indisponibilidade ou
  misconfiguração do Redis faz as rotas protegidas falharem fechado com **`503 SERVICE_UNAVAILABLE`**
  (`Retry-After` + mensagem própria "Serviço de autenticação temporariamente indisponível. Tente
  novamente em instantes." nas rotas de autenticação), nunca mascará-la como `429` de bloqueio.
- Extração de IP (`src/lib/api.ts`) prioriza `x-vercel-forwarded-for`, depois o primeiro IP válido de
  `x-forwarded-for` e `x-real-ip`; proxies fora da Vercel devem encaminhar esses cabeçalhos. Sem IP
  confiável, os baldes por IP usam identidade efêmera por requisição (sem balde global compartilhado)
  e o lockout por par permanece isolado por `(email, ipHash)`.
- Bloqueios por par expiram automaticamente em 15 min; o contador na tela `/login` é apenas em
  memória e reinicia a cada carregamento (a fonte de verdade é o backend). Em incidente real, o
  administrador pode usar `npm run auth:unlock -- clear --email <e-mail>` (seção 6).
- Turnstile é opcional; sem as chaves configuradas não há desafio anti-bot (apenas rate limit/lockout).
- Seed usa dados anonimizados de referência; não representa uma pessoa real.
- O Laboratório Visual depende de dados agregados (transações até o limite do dashboard, dívidas
  ativas, recorrências e holerite mais recente). Em modo demo sem holerite importado, a cachoeira do
  holerite exibe estado vazio acessível.
- O Modo Índice (Base 100) é uma renormalização matemática para compartilhamento seguro: percentuais e
  índices não substituem os valores originais para fins contábeis/fiscais. A simulação "E-Se" é
  educativa, roda em memória e não persiste cenários; o `newInstallmentMonthly` considera apenas
  compras parceladas recentes do cartão.
- O Modo Discreto oculta valores no DOM/eixos/tooltips/aria-labels dos componentes compatíveis; valores
  em texto livre previamente importado (descrições/notas) não são renderizados nos gráficos (rótulos
  são sanitizados), mas capturas de tela externas do dispositivo não são bloqueadas pelo navegador.
- A exportação PNG desenha o SVG sanitizado em `<canvas>`; navegadores sem suporte a SVG em canvas
  podem falhar silenciosamente nesse formato (CSV/SVG/Impressão continuam disponíveis).
- O Service Worker é registrado apenas em produção/HTTPS (ou localhost) e não oferece uso offline de
  dados financeiros: a página `/offline` é estática e sem PII; o app instalado exige conexão para
  autenticar e carregar qualquer tela/API. No iOS, a instalação é manual via Safari
  (Compartilhar → Adicionar à Tela de Início), pois o sistema não expõe `beforeinstallprompt`.
- O ícone Apple é servido pela convenção `src/app/apple-icon.png` (rota estática `/apple-icon.png`,
  sem hash de conteúdo no caminho); os ícones Android são servidos de `public/icons/`.
- O modelo multi-conta é **anonimizado por design**: não existe campo de instituição/`bankCode`/
  COMPE/ISPB no schema. A correspondência automática por token efêmero (`accountMatchKey`:
  perfil + 4 últimos dígitos) só ocorre em extratos reconhecidos pelas Camadas 1/2 com sufixo de conta
  identificável; em extratos genéricos (Camada 3), smart-parse/mapeamento manual (Camada 4) ou sem
  sufixo, o wizard exige escolha explícita entre associar a uma conta existente ou criar uma nova
  conta anonimizada. O token efêmero é usado apenas em memória no servidor para o HMAC e nunca é
  persistido nem logado; apenas o hash opaco e `fingerprintKeyVersion` ficam no banco.
- A migração `20261223000000_multi_account_anonymous` é idempotente e faz backfill de
  `Transaction.accountId` apenas em transações de extrato legadas (source ≠ `MANUAL`, `statementId` e
  `payslipId` nulos, `paymentMethod` diferente de `CREDIT_CARD`/`PAYROLL`) e de `ImportBatch.accountId`
  somente em lotes `BANK_STATEMENT`. Cartão e holerite permanecem isolados (`accountId` nulo) e
  transações manuais/legadas sem `accountId` são atribuídas à conta primária no histórico/filtro do
  dashboard.
- A importação retroativa (`lastStatementDate` mais antiga que a data de corte já salva na conta) grava
  as transações e recalcula snapshots históricos, mas **não** sobrescreve saldo, abertura, data de corte
  nem checksum atuais da conta; para atualizar a posição atual, importe o extrato mais recente.
- O alerta âmbar de defasagem temporal compara `lastStatementDate` das contas ativas (> 3 dias ou meses
  distintos, ou conta sem corte) e informa que a soma combina posições de datas diferentes; ele não
  bloqueia a consolidação nem corrige divergências de datas automaticamente.
- A consolidação considera apenas contas ativas; contas arquivadas (`isActive=false`) saem dos totais,
  do demonstrativo e do filtro, mas mantêm histórico e podem ser reativadas via `PATCH /api/accounts/[id]`.
- Extratos que não informam limite de cheque especial (ex.: CAIXA e bancos digitais) mantêm como
  `overdraftLimit: null` no payload e **preservam** o limite já cadastrado na conta; o limite só é
  sobrescrito quando o documento informa valor numérico positivo.
- A validação contábil local (`Saldo Inicial + Entradas − Saídas ≈ Saldo Final`, tolerância de R$ 0,02)
  é um warning não bloqueante: divergências exibem `balanceVerified=false` e alerta no wizard, mas não
  impedem a importação.
- O mapeamento manual assistido da camada 4 opera sobre arquivos tabulares (CSV/TSV/Excel/ODS); PDFs
  e imagens com layout ambíguo dependem dos adaptadores/perfis, do fallback estrutural ou do
  smart-parse sanitizado (quando configurado). A qualidade do OCR em extratos escaneados, incluindo a
  CAIXA, depende da nitidez da imagem e pode exigir revisão manual.
- O smart-parse assistido da camada 4 envia apenas uma amostra compacta sanitizada (≤ 80 linhas,
  ≤ 30.000 caracteres, dentro do limite de 32 KB / 500 linhas do endpoint) quando a camada 3 tem
  confiança `< 0,55`; sem `GEMINI_API_KEY` ou em falha da IA, o classificador heurístico é mantido.
- A identidade do documento (Nível 1) usa o SHA-256 dos bytes locais do arquivo (ou do texto
  normalizado NFC/LF quando a leitura é textual): o mesmo documento re-salvo/exportado com
  codificação, formatação ou compressão diferente pode gerar outro `contentHash` e cair na
  correlação por conteúdo (Nível 2), sem o aviso de “documento idêntico”. O `contentHash` só é
  comparado dentro do mesmo `userId` + `documentType` e, em `BANK_STATEMENT`, da mesma conta.
- A correlação do Nível 2 é heurística determinística (mesma data/descrição similar, janela de ±2
  dias/valor exato, parcela de cartão, código de rubrica, `externalRef` de financiamento): lançamentos
  legítimos muito próximos podem gerar `DIFF_FOUND` em vez de `NEW` e devem ser revisados; o
  pareamento 1-para-1 nunca reutiliza o mesmo lançamento existente para duas linhas e o padrão seguro
  é `KEEP_EXISTING`. Em `FINANCING_*`, os campos do contrato (`payoffBalance`, `onTimeBalance`,
  parcelas, sistema e CET) são atualizados conforme a escolha de metadados
  (`replaceDocumentMetadata`); recusar metadados mantém o contrato salvo mesmo com `REPLACE` da
  parcela.
- `POST /api/import/preview-diff` é read-only e não cria conta nem vincula fingerprint: em
  `BANK_STATEMENT` com `targetAccount.mode = "NEW"`, não há conta/hash prévios, então o documento é
  tratado como novo até a confirmação. O wizard não expõe `overwriteManualFields` (curadoria sempre
  preservada por padrão); `overwriteManualFields: true` fica disponível apenas na API.
- Em holerite estruturado, `replaceDocumentMetadata: false` com `REPLACE` de rubrica preserva o
  cabeçalho salvo (totais, bases, FGTS, consignados e loans) enquanto a rubrica e as transações
  refletem o novo valor — escolha explícita de “manter metadados atuais” que pode deixar o
  fechamento contábil divergente até o próximo documento com metadados aceitos.
- A reimportação de holerite estruturado (`importPayslip`) regrava o `Payslip` e suas transações
  vinculadas de forma atômica por competência/tipo; resoluções por rubrica controlam valores e
  descrições, mas a data de pagamento (`payDate`) é única para todo o demonstrativo.
- A reconciliação cross-account automática continua heurística por valor exato e janela de ±1 dia
  entre contas próprias **distintas** (não há contraparte após a sanitização): pares de PIX/TED de
  mesmo valor em contas diferentes dentro de ±1 dia ainda podem ser convertidos em `TRANSFER`; se o
  usuário discordar, basta alterar o tipo (com `confirmUnlink`) — a flag `manualTypeOverride` impede
  que importações e reconciliações automáticas futuras revertam a escolha. Somente
  `POST /api/transactions/reconcile` (ação explícita) reconverte lançamentos com override.
- Ao desvincular um par `transferGroupId`, o tipo restaurado na ponta oposta é derivado do novo tipo
  da ponta editada (`INCOME`/`REFUND` → `EXPENSE`; caso contrário `INCOME`), pois o tipo original não
  é persistido separadamente após a conversão em `TRANSFER`; escopo profissional anterior da ponta
  oposta não é recuperado (volta como `PERSONAL`/`NONE`) e pode ser reajustado manualmente.
- A remoção automática de anotações de conciliação no desvínculo só ocorre para as anotações
  geradas pelo sistema (“Transferência entre contas próprias (neutra)” e “Adiantamento / Salário
  conciliado (Transferência neutra)”); notas livres digitadas pelo usuário são preservadas.
- Em `TRANSFER`, o PATCH preserva a categoria existente (ou limpa quando o payload envia `null`); a
  troca de fluxo só aplica a categoria fallback automática para `INCOME`/`EXPENSE`/`REFUND`. A
  validação de compatibilidade `Category.kind` no PATCH não altera o contrato de criação
  (`POST /api/transactions`) nem de ações em lote, que mantêm as regras anteriores.

## 18. Internacionalização (i18n) e cores semânticas

### 18.1 Arquitetura i18n (pt-BR padrão + en-US)

- **Sem prefixar URLs**: todas as rotas existentes permanecem inalteradas (`/dashboard`,
  `/transacoes`, `/importar`, `/cartao`, `/reembolsos`, `/cambio`, `/investimentos`, `/simulador`,
  `/parecer`, `/evolucao`, `/configuracoes`, `/manual`, `/login`, `/cadastro`, etc.). O idioma é
  resolvido por cookie e preferência do usuário, preservando o middleware de CSP com nonce dinâmico
  (`src/middleware.ts`) e a validação CSRF (`guardRequest`).
- **Configuração** (`src/lib/i18n/config.ts`): `SUPPORTED_LOCALES = ["pt-BR", "en-US"] as const`,
  `DEFAULT_LOCALE = "pt-BR"`, `LOCALE_COOKIE_NAME = "cf_locale"`,
  `LOCALE_COOKIE_MAX_AGE = 31536000` (1 ano), `normalizeLocale(input)`,
  `detectLocaleFromAcceptLanguage(header)` (respeita q-values), `isSupportedLocale`,
  `localeToHtmlLang` (`en-US` → `en`, `pt-BR` → `pt-BR`) e `localeShortLabel`.
- **Dicionários tipados com paridade estrita** (`src/lib/i18n/messages/pt-BR.ts`,
  `en-US.ts`, `index.ts`): `ptBR` é a fonte canônica; `Messages = { [K in keyof typeof ptBR]: string }`
  e `enUS satisfies Messages`. Chaves planas com interpolação `{nome}`. Cobertura: navegação, auth,
  dashboard (4 abas), drill-down, lançamentos, categorias, regras, importação, reembolsos, câmbio,
  investimentos, simulador, parecer, evolução, configurações, manual, termos/privacidade, nomes das
  13 categorias padrão por slug, métodos de pagamento, tipos/status e códigos de erro de API.
  O teste unitário valida paridade de chaves e ausência de valores vazios.
- **Helper universal** (`src/lib/i18n/index.ts`): `translate`, `formatCurrencyForLocale`
  (`Intl.NumberFormat(locale, { style: "currency", currency: "BRL" })`, com espaçamento normalizado
  `R$ 2.501,66` / `R$ 2,501.66` — a moeda contábil permanece BRL), `formatDateForLocale`,
  `formatMonthLabelForLocale`, `formatPercentForLocale`, `categoryDisplayName`, `paymentMethodDisplayName`,
  `apiErrorMessage`, `monthShortNameForLocale`, `monthLongNameForLocale`, `periodLabelForLocale`.
  Nenhum valor é convertido para USD ao trocar o idioma.
- **Categorias padrão x customizadas**: `categoryDisplayName` traduz apenas categorias padrão por
  `slug` (13 slugs) quando o idioma é `en-US`; categorias com `isDefault === false` preservam o nome
  do usuário. O backend continua armazenando os nomes em português, mantendo `slug`, `Category.keywords`,
  `MerchantRule`, deduplicação SHA-256 (`cleanFingerprint`) e câmbio inalterados.
- **Resolução no servidor** (`src/lib/i18n/server.ts` → `getServerLocale()`): lê `User.locale` se
  autenticado → cookie `cf_locale` → cabeçalho `Accept-Language` → fallback `pt-BR`.
- **Provider e hook** (`src/lib/i18n/provider.tsx`): `LocaleProvider` recebe `locale` e `messages`
  do layout raiz; `useI18n()` expõe `t`, `locale`, `messages`, `setLocale`, `formatCurrency`,
  `formatDate`, `formatMonthLabel`, `formatPercent`, `categoryName` e `paymentMethodLabel`
  (com fallback `pt-BR` fora do provider, útil em testes isolados).
  `setLocale` atualiza o estado, grava o cookie `cf_locale` (`Path=/`, `SameSite=Strict`, `Secure` em
  HTTPS, `Max-Age` 1 ano), envia `PATCH /api/account/locale` (ignorando 401 para visitantes) e chama
  `router.refresh()` para revalidar Server Components (incluindo `<html lang>` e metadados) sem perder
  filtros ativos (`?month=`, `?view=`).
- **Layout raiz e metadados** (`src/app/layout.tsx`): `generateMetadata` dinâmico e
  `<html lang={localeToHtmlLang(locale)}>`; layout autenticado e layout de auth renderizam o
  `LanguageSwitcher` (`PT | EN`, component `src/components/language-switcher.tsx`) no cabeçalho
  principal, nas telas de autenticação, em Configurações e na landing page.
- **Persistência e LGPD**: campo `User.locale String @default("pt-BR")` em `prisma/schema.prisma` e
  migração `prisma/migrations/20261220000000_user_locale/migration.sql`. `AppUser` expõe `locale?`;
  `repository.ts` (`mapPrismaUser`, `updateUserLocale`, `createUser`, `exportUserData`) e o
  `demo-store` mantêm o campo sincronizado. `GET /api/account` inclui `locale` na exportação LGPD.
  No login/cadastro, o cookie `cf_locale` é sincronizado com `User.locale` quando presente.
- **`PATCH /api/account/locale`** (`src/app/api/account/locale/route.ts`): exige `guardRequest`
  (Origin/CSRF), `requireApiUser`, body validado por `Zod.strict({ locale: z.enum(["pt-BR", "en-US"]) })`,
  atualiza `User.locale` com escopo por `userId`, registra `AuditLog` (`account.locale_update`) e
  renova o cookie `cf_locale` (`HttpOnly: false`, `SameSite=Strict`, `Secure` em produção, `Path=/`,
  1 ano).
- **Auth e páginas legais**: login, cadastro, recuperação e renovação de senha usam
  `useI18n`/`apiErrorMessage` e seletor de idioma; `/termos` e `/privacidade` têm conteúdo bilíngue;
  `/manual` renderiza `docs/USER_MANUAL.en.md` em `en-US` e `docs/USER_MANUAL.md` em `pt-BR` via
  `react-markdown` (sem `dangerouslySetInnerHTML`).
- **Módulos puros bilíngues**: `labor-law.ts` (`LABOR_LAW` pt + `LABOR_LAW_EN`, funções aceitam
  `locale` opcional) traduz títulos/explicações mantendo as referências legais brasileiras oficiais;
  `advisory.ts`, `evolution.ts`, `debt-classifier.ts` e `buildInvestmentSuggestion` aceitam `locale`
  (default `pt-BR`, preservando os testes existentes) e as APIs `/api/advisory`, `/api/evolution`,
  `/api/investments` e `/api/import` resolvem o idioma via `getServerLocale()`. O relatório CSV de
  reembolso (`buildReimbursementCsv`) e o PDF de reembolso usam cabeçalhos/rodapé no idioma ativo.
- **Confirmações bilíngues**: `deleteAccountSchema` aceita `EXCLUIR` ou `DELETE`;
  `resetFinancialSchema` aceita `ZERAR` ou `RESET`. Os modais em Configurações exibem a palavra
  esperada no idioma ativo (`confirmWord.delete` / `confirmWord.reset`).
- **Chaves de segurança (Fases 1 e 2)**: erros `errors.CSRF_REJECTED`, `errors.PAYLOAD_TOO_LARGE`,
  `errors.CAPTCHA_FAILED` (além de `CSRF_BLOCKED`, `RATE_LIMITED`, `ACCOUNT_LOCKED`,
  `CONFIRM_REVERSE_POCKET_REQUIRED`, `SERVICE_UNAVAILABLE`); login dinâmico (`auth.loginLockedMinutes`,
  `auth.loginAttemptsRemaining`, `auth.loginRateLimited` e as chaves de duração/contador/503:
  `duration.seconds`/`duration.minutes`/`duration.hours`/`duration.hoursMinutes`,
  `auth.loginLockedDuration`, `auth.loginRateLimitedDuration`, `auth.loginCountdown`,
  `auth.serviceUnavailableTitle`, `auth.serviceUnavailable`); exclusão/estorno (`transactions.deleteTitle`,
  `transactions.deleteReverseTitle`, `transactions.deleteReverseWarning`,
  `transactions.deleteConfirmReverse`, `transactions.deleteConfirmAction`, `transactions.deleteDone`,
  `transactions.deleteReverseDone`); cartão de atividade (`settings.securityEvents.*`, incluindo uma
  chave por ação auditada); banner do Dashboard (`dashboard.securityAlert.*`); textos de políticas
  (`settings.policy.session/rateLimit/csrf.text`). Paridade validada em `tests/security-core.test.ts` e
  `tests/i18n-and-tones.test.ts` (sem chaves vazias, `enUS satisfies Messages`).
- **Laboratório Visual (pt-BR/en-US):** `nav.insights`, `meta.insights`, `privacy.*` (barra de
  privacidade, Modo Discreto/Índice, Raio-X, auto-proteção, unidade de índice/máscaras),
  `amount.aria.masked`, `insights.*` (títulos, descrições, sumários acessíveis, colunas de tabela,
  severidades, decisões, níveis de dívida, fases, tipos de holerite, passo seguinte, estados vazios
  e aviso CVM) e `dashboard.securityAlert.dismiss`. `tests/insights-core.test.ts` valida paridade
  estrita e ausência de valores vazios.
- **PWA (pt-BR/en-US):** `settings.pwa.*` (título, descrição, status instalado, botão
  "Instalar app", dica Android/Chrome/Edge, passo a passo iOS Safari e nota de privacidade LGPD) e
  `offline.*` (status, título, descrição, botão "Tentar novamente" e aviso de privacidade), com
  paridade estrita validada em `tests/pwa.test.ts`.
- **Integridade da importação (pt-BR/en-US):** `import.reconciliation.*` (selos, totais, diferença,
  tolerância, confirmação consciente), `import.row.*` (edição inline, selos de valor/tipo alterados,
  restaurar original, categoria ajustada, aviso de valor fragmentado), `import.amount.*` (dicas e erros
  de formato, incluindo variantes mascaradas no Modo Discreto) e `import.skipped.*` (título do card,
  descrição e rótulos de cada motivo), mantendo paridade estrita entre os dicionários.

### 18.2 Tokens semânticos e fonte única de verdade

- **`src/lib/finance/amount-tone.ts`**: `resolveAmountTone({ value, transactionType?,
  payslipItemKind?, mode? })` com precedência determinística:
  1. `mode === "informative"` ou `payslipItemKind === "INFO"` → `neutral`;
  2. `transactionType === "TRANSFER"` ou `payslipItemKind === "TRANSFER"` → `transfer`;
  3. `|value| < 0.005` → `neutral`;
  4. `mode === "debt"` → `value > 0 ? "out" : "neutral"`;
  5. `INCOME`/`REFUND`/`EARNING` → `in`;
  6. `EXPENSE`/`DEDUCTION` → `out`;
  7. fallback `mode === "signed"`: `> 0` `in`, `< 0` `out`, `0` `neutral`.
  Também exporta `amountTonePrefix` (`+`, `−`, `⇄`, vazio) e
  `FINANCE_CHART_COLORS = { income: "#059669", expense: "#dc2626", transfer: "#2563eb", neutral: "#64748b" }`.
- **Tokens visuais** (`src/app/globals.css` e `tailwind.config.ts`):
  - `.money-in` (`emerald-700` / dark `emerald-400`, print `#065f46`), superfície
    `.money-surface-in` (`emerald-50`/`emerald-200`); `money-in` no Tailwind `#047857`.
  - `.money-out` (`rose-700` / dark `rose-400`, print `#991b1b`), superfície `.money-surface-out`;
    `money-out` `#be123c`.
  - `.money-transfer` (`blue-700` / dark `blue-400`, print `#1e40af`), superfície
    `.money-surface-transfer`; `money-transfer` `#1d4ed8`.
  - `.money-neutral` (`slate-600` / dark `slate-400`, print `#334155`), superfície
    `.money-surface-neutral`; `money-neutral` `#475569`.
  - `@media print` aplica `print-color-adjust: exact` em `html`/`body` e cores de impressão com
    contraste; os sinais `+`, `−`, `⇄` preservam a leitura em preto e branco. Cores de texto usam
    tons 700 no tema claro para atender WCAG AA (≥ 4.5:1).
- **Componentes** (`src/components/ui/amount-value.tsx`):
  - `<AmountValue value transactionType? payslipItemKind? mode? showIcon? showSign? locale? />`
    formata em BRL via `Intl.NumberFormat(locale, { style: "currency", currency: "BRL" })`, aplica
    `money-{tone}`, `tabular-nums font-semibold whitespace-nowrap`, define
    `data-amount-tone="in|out|transfer|neutral"`, exibe sinal explícito (`+`, `−`, `⇄`) e
    `aria-label`/tooltip traduzidos (`Entrada de ...` / `Income of ...`,
    `Transferência neutra de ...` / `Neutral transfer of ...`), com ícones opcionais `lucide-react`
    (`ArrowUpRight`, `ArrowDownRight`, `ArrowLeftRight`) para acessibilidade.
  - `<AmountTypeBadge type />` exibe o tipo traduzido com cor semântica.
  - `<MoneyColorLegend />` exibe a micro-legenda traduzida no topo de tabelas financeiras
    (`dashboard-money-legend`, `ledger-money-legend`, `card-money-legend`, `work-money-legend`,
    `refunds-money-legend`, `payslip-money-legend`, etc.).
- **Aplicação**: dashboards (conta corrente, cartão, despesas de trabalho, holerite), drill-down de
  categorias, lançamentos, importação/pré-visualização, reembolsos, evolução mensal, parecer,
  investimentos, simulador, câmbio, configurações e relatórios CSV/PDF. A **exceção preservada** é o
  gráfico de rosca *Gastos por categoria* e os badges de categoria, que mantêm `Category.color`;
  apenas valores, sinais, setas e badges de tipo seguem a convenção semântica.
- **Gráficos Recharts**: `chart-tooltip.tsx` compartilhado formata valores no locale ativo com cor
  semântica e sinal; `cashflow-chart` (verde/vermelho), `debt-curve-chart` e `amortization-chart`
  (saldo sem aporte em vermelho, cenário acelerado em verde), `card-statements-chart`,
  `evolution-charts` (fluxo livre e transferências em azul) e `category-chart` (mantém as cores das
  fatias e usa `AmountValue` nos valores/centro/legenda). Eixos mensais usam os nomes localizados de
  mês (`monthShortNameForLocale`).
- **Testes**: `tests/i18n-and-tones.test.ts` (paridade de dicionários, normalize/Accept-Language,
  categorias padrão vs. customizadas, métodos de pagamento, códigos de erro, `labor-law` bilíngue,
  matriz de `resolveAmountTone`, renderização SSR de `<AmountValue />` em pt-BR/en-US, schemas
  bilíngues) e `tests/api-locale-route.test.ts` (CSRF, autenticação, `Zod.strict`, persistência,
  auditoria e cookie). A configuração do Vitest usa `oxc: { jsx: { runtime: "automatic" } }` para
  permitir o render SSR de componentes TSX nos testes unitários.

<!-- BEGIN GENERATED -->

<!-- Gerado automaticamente por scripts/generate-docs.ts em 2026-12-30. -->

### Categorias padrão

| Categoria | Slug | Tipo | Cor |
| --- | --- | --- | --- |
| Salário e Proventos | `salario` | INCOME | `#16a34a` |
| Reembolsos Corporativos | `reembolsos` | INCOME | `#0d9488` |
| Outras Receitas | `outras-receitas` | INCOME | `#10b981` |
| Manutenção carro | `manutencao-carro` | EXPENSE | `#f97316` |
| Combustível | `combustivel` | EXPENSE | `#eab308` |
| Deslocamento Uber | `deslocamento-uber` | EXPENSE | `#0ea5e9` |
| Refeição | `refeicao` | EXPENSE | `#ec4899` |
| Alimentação | `alimentacao` | EXPENSE | `#22c55e` |
| Viagens e Hospedagem | `viagens-hospedagem` | EXPENSE | `#8b5cf6` |
| Saúde e Farmácia | `saude-farmacia` | EXPENSE | `#10b981` |
| Seguros, Taxas e Assinaturas | `seguros-taxas-assinaturas` | EXPENSE | `#64748b` |
| Compras e Outros | `compras-outros` | EXPENSE | `#a855f7` |
| Outros | `outros` | EXPENSE | `#94a3b8` |

### Valores financeiros de referência (seed anonimizado)

| Item | Valor | Observação |
| --- | --- | --- |
| Salário líquido | R$ 5.929,94 | Receita mensal de referência |
| Adiantamento salarial | R$ 2.501,66 | Receita quinzenal |
| Cheque especial (saldo) | -R$ 4.222,06 | Saldo devedor da conta |
| Limite do cheque especial | R$ 14.220,00 | Crédito disponível |
| Cheque especial (taxa) | 8,00% | Ao mês |
| Parcela do veículo | R$ 1.390,06 | Financiamento |
| Taxa do veículo | 1,71% | Ao mês |
| Taxa anual do veículo | 22,56% | Ao ano |
| Parcelas pagas | 38/60 | Financiamento do veículo |
| Quitação do veículo | R$ 25.637,87 | Saldo para quitar hoje |
| Veículo em dia | R$ 30.581,32 | Saldo mantendo as parcelas |
| Consignado (mín.) | R$ 21.067,15 | Saldo devedor mínimo |
| Consignado (máx.) | R$ 27.510,48 | Saldo devedor máximo |
| Fatura do cartão | R$ 3.894,54 | Fatura atual |
| Parcelas futuras | R$ 1.397,44 | Compromisso futuro |
| Seguros | R$ 249,39 | Recorrente mensal |
| Doações | R$ 175,00 | Recorrente mensal |

### Políticas de segurança

| Política | Valor |
| --- | --- |
| Duração da sessão | 24 horas (padrão; configurável por SESSION_MAX_AGE_HOURS entre 1 e 168) |
| Validade da senha | 15 dias |
| Histórico de senhas | 3 últimas |
| Tentativas de login | 5 por (e-mail + dispositivo/IP) antes do bloqueio |
| Bloqueio temporário | 15 minutos por (e-mail normalizado + ipHash), sem estender a janela; `lockedUntil` corrompido limitado ao hard cap UTC (`LOGIN_HARD_CAP_MS`) |
| Freio secundário global | 15 falhas/60 min por conta → Turnstile (se configurado) ou backoff de 5 min |
| Rate limit distribuído | Upstash Redis obrigatório em produção (fail-closed) com `EVAL` atômico no endpoint raiz e auto-cura de chave sem TTL (`PTTL=-1`); indisponibilidade do backend → `503 SERVICE_UNAVAILABLE` (nunca `429`); fallback em memória só em dev/test/E2E local |
| Reset de senha | 5 tentativas/15 min por IP + 5 tentativas/60 min por e-mail normalizado; sucesso zera contadores |
| Proteção anti-bot | Cloudflare Turnstile opcional (CAPTCHA_FAILED quando configurado) |
| Códigos de recuperação | 10 de uso único gerados no cadastro |
| Validade de tokens de e-mail (legado) | 24 horas |
| Hash de senha | bcrypt custo 12 |
| Criptografia de campos | AES-256-GCM |
| Cookie de sessão | `__Host-cf_session` (HttpOnly, Secure, SameSite=Strict, Path=/, sem Domain) em produção; fallback `cf_session` local |
| CSRF | Origin obrigatório + `Sec-Fetch-Site` (`same-origin`/`none`); `APP_URL`/`NEXT_PUBLIC_APP_URL` unificados |
| Limites de payload | Importação: 2 MB / 5.000 linhas; smart-parse: 32 KB / 500 linhas; bulk: 500 IDs |
| Sanitização client-side | Teto de 500.000 caracteres; CPF/CNPJ (inclusive CNPJ alfanumérico `12.ABC.345/01DE-35`) mascarados, conta CAIXA/multibanco e titular truncado; rubricas de holerite e linhas do smart-parse sanitizadas antes do envio/persistência; anti-ReDoS (< 200 ms em 50 KB); CSV de reembolso imune a Formula Injection (CWE-1236) |
| Extratos bancários (multi-banco) | Arquitetura em 4 camadas: adaptadores dedicados (Itaú Uniclass e CAIXA "Extrato por período"), catálogo declarativo de 17 perfis (COMPE/ISPB), fallback heurístico universal e smart-parse sanitizado + mapeamento manual; parsing monetário central em `src/lib/money.ts` (BigInt/centavos, rejeita espaços internos e formatos malformados); CAIXA confere saldo corrente linha a linha e só repara valor sem vírgula quando os dígitos coincidem com a movimentação implícita (`538 D` + saldos → `5,38 D`), marcando `balanceVerified=false` + warnings quando não há reparo seguro; checksum global `Saldo Inicial + Entradas − Saídas ≈ Saldo Final` (tolerância R$ 0,02); arquivo bruto nunca sai do navegador |
| Parsing monetário e datas civis | Fonte única `src/lib/money.ts` (wrappers `parseAmount`/`parseSignedAmount`/`parseRate`); aceita BRL (`1.234,56`), OFX/Excel com ponto decimal de 1–2 casas (`25.5` → 25,50), sufixos C/D colados; rejeita `5 38 D`, separadores malformados e datas inexistentes (`31/02`); datas civis persistidas ao meio-dia UTC (`T12:00:00.000Z`), comparações de futuro/período por dia em `America/Sao_Paulo` e `addMonths` com clamp de fim de mês |
| Segredos, reautenticação e auditoria | `assertProductionSecrets` exige `AUTH_SECRET`/`ENCRYPTION_KEY` (base64 32 bytes)/`ACCOUNT_HASH_PEPPER`/`IP_HASH_SALT` (>= 32 bytes) sem placeholders conhecidos; `hashIp` sem fallback fixo em produção; 2FA `start` recusa conta já ativa (`409 TWO_FACTOR_ALREADY_ENABLED`); `change-password`, exclusão de conta, 2FA, cofre e lotes têm rate limit Upstash fail-closed; bypass E2E restrito a `ALLOW_LOCAL_DEMO_MODE=true` fora da Vercel; `AuditLog` grava apenas flags/contadores (nunca valores individuais, descrições ou PII) |
| Multi-conta anonimizada | `Account` 1:N por usuário com `displayAlias` neutro (`Conta 01`, `Conta 02`...), `sortOrder`, `isActive`, `openingBalance`, `lastStatementDate`, `lastBalanceVerified`, `accountFingerprintHash` e `fingerprintKeyVersion`; `Transaction.accountId`/`transferGroupId` e `ImportBatch.accountId`; nenhum nome/COMPE/ISPB/logotipo/cor de instituição é persistido, exibido ou exportado |
| Pseudonimização de conta (HMAC) | `HMAC-SHA256(ACCOUNT_HASH_PEPPER, userId + ':' + normalizedKey)` com pepper secreto de servidor `ACCOUNT_HASH_PEPPER` >= 32 bytes obrigatório em produção (fail-closed; nunca SHA-256 simples de código de banco); token efêmero de correspondência (perfil + 4 últimos dígitos) usado só em memória no servidor e nunca persistido/logado |
| Persistência de extrato por conta | `balance`, `openingBalance`, `lastStatementDate` e `lastBalanceVerified` atualizados somente na conta alvo; importação retroativa (data de corte mais antiga) não sobrescreve saldo/data atuais; `Account.overdraftLimit` só é sobrescrito quando o extrato informa limite explícito positivo (ausente preserva o valor existente) |
| Consolidação de saldos e cheque especial | Saldo consolidado = Σ saldo das contas ativas; saldos positivos = Σ saldo > 0; uso total de cheque especial = Σ |saldo| com saldo < 0 (nunca abate saldo positivo de outra conta); limite total = Σ limites > 0; limite disponível total = Σ max(0, limite + min(0, saldo)) por conta; alerta âmbar quando datas de corte divergem (> 3 dias ou meses distintos) |
| Reconciliação entre contas próprias | `reconcileCrossAccountTransfers(userId, options?)` pareia PIX/TED_DOC entre contas próprias **distintas** (`accountId` não vazio e diferente — mesma conta/extrato ou contas ausentes nunca casam) com valor exato (tolerância R$ 0,00) e data ±1 dia; correspondência única converte ambas as pontas em `TRANSFER` com o mesmo `transferGroupId`, badge "Transferência entre contas próprias" e reconstrói `MonthlySnapshot`; respeita `manualTypeOverride` nas execuções automáticas e pode reconverter no `POST /api/transactions/reconcile` explícito |
| Edição do tipo de lançamento | `PATCH /api/transactions/[id]` aceita `INCOME`/`EXPENSE`/`REFUND`/`TRANSFER` (Zod `.strict()`, manual ou importado) com isolamento `Category.kind` (fallback automático `outras-receitas`/`outros`; categoria explícita incompatível → `422 CATEGORY_KIND_MISMATCH`), `TRANSFER` neutro, `INCOME` nunca `PENDING`, `EXPENSE` profissional `PENDING`; desvinculação de conciliações (`transferGroupId`/`statementId`/`payslipId`/nota salarial) exige `confirmUnlink: true` (`409 CONFIRM_UNLINK_REQUIRED` + `unlinkContext`) e restaura atomicamente a ponta oposta do par; `EXPENSE` `PROFESSIONAL` `RECEIVED` exige `confirmReversePocket: true` (`409 CONFIRM_REVERSE_POCKET_REQUIRED`) com estorno atômico `GREATEST(0, balance - amount)`; recalcula `MonthlySnapshot` e audita `transaction.update` só com flags/contadores |
| Override manual do tipo | `Transaction.manualTypeOverride Boolean @default(false)` (migração idempotente `20261224010000_transaction_manual_type_override`) gravado quando o `PATCH` altera o tipo; reconciliações automáticas (`reconcileCrossAccountTransfers`, `reconcilePayslipBankTransactions`, `reconcileExistingUserDuplicates`) e a substituição assistida do diff (`preservesManualType`) respeitam o override e nunca revertem tipo/curadoria; somente `POST /api/transactions/reconcile` (`respectManualOverride: false`) reconverte explicitamente |
| Override manual de valor | `Transaction.manualAmountOverride Boolean @default(false)` (migração idempotente `20261227000000_transaction_manual_amount_override`) gravado automaticamente quando o `PATCH /api/transactions/[id]` altera `amount` de lançamento importado (`source !== "MANUAL"`), sem possibilidade de supressão por `manualAmountOverride: false`; o parâmetro explícito `manualAmountOverride` marca/desmarca sem alterar o valor (limpeza só é aceita sem mudança de valor) e lançamentos `MANUAL` nunca recebem o indicador; alterações de valor/data recomputam `cleanFingerprint`, reconstroem `MonthlySnapshot` (incluindo o mês de origem esvaziado) e auditam `transaction.update` só com `amountChanged`/`manualAmountOverride` booleanos (sem valores/descrição); `replaceImportedTransaction` limpa o indicador quando o valor do documento muda e preserva quando o valor não muda; diff expõe `preservesManualAmount`, duplicidades priorizam o candidato com valor ajustado manualmente e o selo "Valor ajustado manualmente" + alerta no modal aparecem em `/transacoes`, dashboard, drill-down, revisão de duplicidades e diff (pt-BR/en-US) |
| Estúdio BI & 3D | Grade dinâmica (`react-grid-layout` 3.1.0 com `useContainerWidth`/`GridLayout`, `validateLayoutInput`, edição travada por padrão, redimensionamento por mouse e teclado, galeria e Modo de Foco), filtros cruzados com URL `bi_*` e `Zod.strict()`, motor puro em centavos `BigInt` (`src/lib/bi/engine.ts`; TRANSFER/REFUND neutros, Waterfall fechando em centavos, Pivot `@tanstack/react-table` 9.3.8, decomposição, Small Multiples, What-If com `simulateAvalanche`, Q&A local determinístico sem IA), gráficos 3D WebGL com `three` 0.188.0 + `@react-three/fiber` 9.8.2 + `@react-three/drei` 10.7.9 carregados via `next/dynamic(ssr:false)` (`frameloop=demand`, presets de câmera, toggle 3D/2D/Tabela, fallback 2D sem WebGL/contextlost, `dispose` explícito, Modo Discreto substitui a cena por painel mascarado e Base-100 normaliza no servidor); modelos `BiWorkspace`/`BiBookmark` (migração `20261228000000_bi_workspaces_bookmarks`) e rotas `/api/bi/workspaces` e `/api/bi/bookmarks` (CSRF, auth, rate limit, 64 KB, anti-IDOR, auditoria sem nomes/filtros/valores; apenas layout x/y/w/h, widgets visíveis, chaves de filtro validadas e preset de câmera); exportação CSV CWE-1236, PNG local e impressão auditadas; zero CDNs/LLMs/texturas externas e CSP preservada (`wasm-unsafe-eval`, sem `unsafe-eval` em produção; `echarts`/`plotly` não instalados) |
| Metadados e legado de importação | `ImportBatch.metadata.bank` fechado por Zod `.strict()` com `{ accountId, balanceVerified, openingBalance, parserLayer: DEDICATED|PROFILE|GENERIC|SMART_PARSE|MANUAL }` e agregados numéricos (sem `adapterId`/`profileId`/`bankCode`); `npm run import:clean-metadata` remove identificadores legados de forma idempotente e DTOs de leitura/exportação redigem esses campos |
| Detecção de documento já importado (diff) | `contentHash` SHA-256 hex (64 caracteres) calculado no navegador via WebCrypto sobre os bytes locais (ou texto normalizado NFC/LF), opcional em `ImportBatch` com índice `(userId, documentType, contentHash)` (migração idempotente `20261224000000_import_diff_detection`); lookup por `(userId, documentType, contentHash)` e, em `BANK_STATEMENT`, também por `accountId`; motor puro `src/lib/import/diff.ts` com pareamento determinístico 1-para-1 (`UNCHANGED`/`DIFF_FOUND`/`NEW`; `NEW_DOCUMENT`/`IDENTICAL_DOCUMENT`/`DOCUMENT_WITH_DIFFS`) para todos os `ImportDocumentType`; `POST /api/import/preview-diff` read-only com rate limit 30/5 min por usuário, 2 MB/5.000 linhas e zero PII/`userId`/`externalRef`/nome de banco; nunca envia arquivo bruto ou nome do arquivo |
| Substituição assistida de lançamentos | `POST /api/import` retrocompatível com `contentHash`, `resolutions` (`KEEP_EXISTING` padrão, `REPLACE` ou `CREATE_NEW`), `expectedUpdatedAt` (optimistic locking → `409 IMPORT_CONFLICT`), `overwriteManualFields` e `confirmReversePocket` em Zod `.strict()`; `REPLACE` atômico (`SELECT ... FOR UPDATE`) preserva categoria/`MerchantRule`/escopo/status de reembolso/conciliação, exige confirmação e ajuste atômico `GREATEST(0, balance - delta)` do `RefundPocket` em despesa `PROFESSIONAL RECEIVED` (`409 CONFIRM_REVERSE_POCKET_REQUIRED`) e bloqueia provisório sobre definitivo (`409 PROVISIONAL_BLOCKED`); `replaceDocumentMetadata` controla o cabeçalho (campos nulos/ausentes nunca sobrescrevem; `overdraftLimit` preservado; retroatividade mantida); `manualAmountOverride` é limpo quando o valor do documento muda e preservado quando o valor não muda; auditoria `import.confirmed` só com `{ documentAlreadyImported, skippedIdenticalCount, replacedCount, keptCount, createdCount, replacedMetadata }` |
| Integridade da importação (P0 28/12/2026) | Reconstrução geométrica de PDF em `layout.ts` (`joinRow` por gap real: kerning `max(0,75pt, 0,18×altura)` concatena sem espaço, fallback de largura por altura/texto, normalização de datas `04 /09`, divisa de 2 colunas em `minX−2`); parser monetário estrito (`auditRowAnomalies`: resíduos `,XX`/`R$`/dígitos adjacentes e ausência de `,XX` emitem `amountSuspect`/`needsReview`/`parseWarnings`, sem fallback silencioso para inteiro em `CREDIT_CARD`; `BANK_STATEMENT` também sinaliza); `skippedLines` local apenas em memória com motivos (`DATA_SEM_VALOR`, `VALOR_INVALIDO`, `POSSIVEL_NOISE`, `LINHA_INCOMPLETA`, `DATA_INVALIDA`, `LIMITE_EXCEDIDO`) e card expansível sanitizado; prova de fechamento de fatura em centavos `BigInt` (`credit-card-reconciliation.ts`: `(Σ EXPENSE − Σ REFUND + encargos declarados) − declaredInvoiceTotal`, tolerância máxima de 1 centavo com clamp, `RECONCILED`/`MISMATCH`/`UNVERIFIABLE`, encargos nunca residuais); edição inline de valor via `tryParseMoney` (positivo, até R$ 1.000.000,00, centavos exatos) e de tipo (`INCOME`/`EXPENSE`/`REFUND`/`TRANSFER`) com categoria compatível por `type-change.ts`, fallback e selos/restauração; `manualAmountOverride`/`manualTypeOverride` persistidos em demo/Prisma e respeitados no `POST /api/import` (override manual ignora reconciliação automática) e `preview-diff`; payload Zod `.strict()` só com flags booleanas e `amount` numérico estrito (diagnósticos locais nunca serializados); fail-closed bloqueia valor suspeito/erro/linhas ignoradas suspeitas/divergência > R$ 0,01 até correção ou checkbox consciente; Modo Discreto mascara valores, avisos, trechos, input e prova; auditoria `import.confirmed` só com contadores anônimos |
| Dependências client-side | SheetJS 0.20.3 (tarball oficial), `pdfjs-dist` com `isEvalSupported: false`, OCR self-hosted em `/ocr/` |
| Modo demonstração | Fail-closed: `DEMO_MODE=true` proibido em `VERCEL_ENV=production` |
| Privacidade visual | Modo Discreto (Ctrl/Cmd+Shift+H + auto-blur por aba/foco/inatividade 3 min) com `privacy.formatMoney`/`formatCompactMoney` aplicado a todos os painéis, tabelas, gráficos, tooltips, relatórios e pré-visualizações (inclusive componentes antes server-side convertidos para client components mascarados); Modo Índice Base 100 normalizado no servidor |
| DTOs de visualização | `chart-dtos.ts` com Zod `.strict()`, rótulos sanitizados, sem PII/userId/entidades Prisma no RSC |
| Endpoints de insights | `GET /api/insights/charts` (60 req/min, `Cache-Control: private, no-store`, `Vary: Cookie`) e `POST /api/insights/export-audit` (`privacy.report_exported`) |
| Exportações de gráficos | CSV anti Formula Injection (`CWE-1236`), SVG sem `<script>`/`<foreignObject>`/`on*`, PNG via SVG sanitizado, watermark Base 100 e selo de impressão |
| PWA instalável | `/manifest.webmanifest` nativo (`display: standalone`), ícones opacos `any`/`maskable` 192/512 + `apple-icon.png` 180×180, `public/sw.js` sem cache de `/api/*`/`?_rsc=`/páginas autenticadas, `/offline` estática e `CLEAR_ALL_CACHES` no logout |

### Modelos do banco

Modelos: `User`, `LoginFailureLock`, `EmailToken`, `PasswordHistory`, `RecoveryCode`, `Category`, `Transaction`, `Account`, `Debt`, `RecurringExpense`, `RefundPocket`, `MerchantRule`, `ImportBatch`, `Investment`, `MonthlySnapshot`, `CreditCardStatement`, `Payslip`, `PayslipItem`, `PayslipLoan`, `AuditLog`, `DuplicateDismissal`, `BiWorkspace`, `BiBookmark`.

Enums: `EmailTokenPurpose`, `CategoryKind`, `TransactionType`, `ReimbursementStatus`, `TransactionScope`, `ImportSource`, `ImportDocumentType`, `DebtKind`, `PaymentMethod`, `PayslipKind`, `PayslipItemKind`, `InvestmentKind`.

<!-- END GENERATED -->
