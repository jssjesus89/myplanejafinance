# Ferramentas e Recursos — Consultor Financeiro

> **Versão do projeto auditada:** 1.13 · **Auditoria e atualização:** 28/12/2026 · **Escopo:** mapeamento das ferramentas, bibliotecas, protocolos, serviços externos, APIs, recursos de segurança e mecanismos arquiteturais efetivamente utilizados no desenvolvimento do Consultor Financeiro (`myplanejafinance`).

Este documento foi produzido a partir da inspeção direta do repositório (`package.json`, `package-lock.json`, `prisma/schema.prisma`, migrações, `next.config.mjs`, `src/middleware.ts`, `public/sw.js`, workflows do GitHub Actions, módulos de `src/lib/` e `docs/`). As versões citadas são as versões instaladas no `package-lock.json` na data da auditoria. **Nenhum valor de variável de ambiente, segredo, senha, dado bancário ou PII é reproduzido aqui**; apenas nomes de variáveis são mencionados quando indispensáveis.

**Total de ferramentas/recursos mapeados nas sete categorias:** **132** itens.

> **Convenções de leitura:** **[C]** indica execução no navegador (client-side); **[S]** indica execução no servidor (server-side); **[O]** indica recurso opcional; **[OB]** indica obrigatório em produção. Onde não há marcação de execução, o item pertence à stack padrão e segue o runtime descrito na própria finalidade.

## Sumário por categoria

1. [Plataforma Base, UI e i18n](#1-plataforma-base-ui-e-i18n) — 25 itens
2. [Banco de Dados e Persistência](#2-banco-de-dados-e-persistência) — 14 itens
3. [Autenticação, Segurança e Criptografia](#3-autenticação-segurança-e-criptografia) — 23 itens
4. [Privacidade, Sanitização e Parsers](#4-privacidade-sanitização-e-parsers) — 22 itens
5. [Visualização, BI e 3D](#5-visualização-bi-e-3d) — 17 itens
6. [Integrações Externas e IA](#6-integrações-externas-e-ia) — 6 itens
7. [Infraestrutura, CI/CD, Testes e Documentação](#7-infraestrutura-cicd-testes-e-documentação) — 25 itens

---

## 1. Plataforma Base, UI e i18n

| Ferramenta / Recurso | Finalidade no Desenvolvimento |
| --- | --- |
| Next.js 15.5.29 (App Router, React Server Components, Route Handlers, Middleware, Metadata API, `next/dynamic`) | Usado Next.js 15.5.29 para estruturar as páginas e layouts server/client, as rotas de API, o middleware de segurança e o carregamento lazy de gráficos e cenas 3D com `next/dynamic(..., { ssr: false })`. |
| React 19.1.0 + React DOM 19.1.0 | Usado React 19.1.0 e React DOM 19.1.0 para construir a interface declarativa com componentes funcionais, estado, efeitos, portais (`createPortal`) e hidratação no navegador. |
| TypeScript 5.7.2 (modo estrito) | Usado TypeScript 5.7.2 para tipar componentes, contratos de API, DTOs, motores financeiros e scripts, com verificação `tsc --noEmit` no CI. |
| Node.js 20 (CI e runtime dos scripts) | Usado Node.js 20 no GitHub Actions e no runtime do Next.js/scripts para executar build, testes, Prisma, tarefas operacionais e geração de documentação. |
| Tailwind CSS 3.4.19 | Usado Tailwind CSS 3.4.19 para estilização utilitária, design tokens de cores/espaçamento e os temas claro/escuro do produto. |
| PostCSS 8.5.35 + Autoprefixer 10.4.20 | Usados PostCSS e Autoprefixer para processar o CSS do Tailwind e adicionar prefixos de compatibilidade entre navegadores. |
| clsx 2.1.1 + tailwind-merge 2.6.0 | Usados clsx e tailwind-merge no helper `cn()` para compor classes condicionais e resolver conflitos de utilitários Tailwind. |
| class-variance-authority 0.7.1 | Usada class-variance-authority para definir variantes tipadas de componentes como botões, badges e cartões. |
| lucide-react 0.468.0 | Usado lucide-react para ícones SVG locais e acessíveis em toda a interface, sem requisições a fontes ou CDNs de ícones. |
| next-themes 0.4.4 | Usado next-themes para alternar e persistir os temas claro/escuro/sistema com integração ao Next.js. |
| Portais React (`createPortal` do `react-dom` 19.1.0) | Usados portais React para renderizar o Modo de Foco dos widgets BI, o Drill-through e diálogos/drawers acima da árvore principal sem perder o contexto de estado. |
| Sistema i18n próprio (`src/lib/i18n`, cookie `cf_locale` + `User.locale`) | Usado o sistema i18n próprio para adicionar português (`pt-BR`) e inglês (`en-US`), com dicionários de chaves em paridade estrita, detecção por `Accept-Language` e formatação localizada. |
| APIs nativas `Intl` (`Intl.NumberFormat`, `Intl.DateTimeFormat`) | Usadas as APIs `Intl` para formatar moeda BRL, percentuais, números e datas em `pt-BR`/`en-US`, incluindo recortes por `America/Sao_Paulo`. |
| Identidade visual Bento Executive Glass (`src/app/globals.css`, `tailwind.config.ts`) | Usados tokens CSS, superfícies translúcidas, sombras em camadas, bordas sutis e `tabular-nums` para o acabamento visual executivo com contraste WCAG AA. |
| Tokens semânticos de valores (`.money-in`, `.money-out`, `.money-transfer`, `.money-neutral`) | Usados os tokens semânticos de cor junto de `AmountValue` e `FINANCE_CHART_COLORS` para manter verde/entrada, vermelho/saída, azul/transferência e cinza/neutro em telas e gráficos. |
| `prefers-reduced-motion` (CSS e `matchMedia`) | Usado `prefers-reduced-motion` para desativar animações, damping e transições conforme a preferência de acessibilidade do usuário. |
| `@media print` (folha de estilos de impressão) | Usada a regra `@media print` para gerar relatórios e widgets com impressão limpa, sem menu, exportações ou animações de layout. |
| Fontes locais do sistema (sem CDN de fontes) | Usada a pilha de fontes locais do sistema operacional para tipografia legível sem baixar fontes de terceiros. |
| PWA Web App Manifest (`src/app/manifest.ts`, `MetadataRoute.Manifest`) | Usado o Manifest nativo do Next.js para declarar nome, ícones `any`/`maskable`, cores, `display: standalone` e instalação do PWA. |
| Service Worker (`public/sw.js`) | Usado um Service Worker mínimo para pré-cachear apenas `/offline` e ícones estáticos, com navegação network-only e zero cache de dados financeiros. |
| Cache Storage API + `clearPwaCaches()` (`src/lib/pwa-cache.ts`) | Usada a Cache Storage API para limpar caches no logout/reset e enviar `CLEAR_ALL_CACHES` ao Service Worker. |
| `InstallAppCard` + evento `beforeinstallprompt` | Usado o card de instalação PWA para oferecer instalação no Android/Chrome e instruções passo a passo no iOS sem popups intrusivos. |
| `localStorage` (preferências `cf_privacy_*` e `cf_bi_ui_v1`) | Usado `localStorage` apenas para preferências visuais não financeiras (Modo Discreto, Modo Índice, auto-blur e preferências de UI do BI), limpas no logout. |
| `history.replaceState` (sincronização de URL `bi_*`) | Usado `history.replaceState` para sincronizar filtros e cross-filters do BI na URL sem recarregar a página nem colidir com `?month=`, `?view=`, `?account=` ou `?detalhe=`. |
| React Strict Mode + `poweredByHeader: false` (`next.config.mjs`) | Usados React Strict Mode e a remoção do header `X-Powered-By` para detecção de efeitos colaterais e redução de fingerprinting do servidor. |

## 2. Banco de Dados e Persistência

| Ferramenta / Recurso | Finalidade no Desenvolvimento |
| --- | --- |
| PostgreSQL (Neon em produção; compatível com Supabase) | Usado PostgreSQL como banco relacional principal para usuários, lançamentos, contas, dívidas, investimentos, faturas, holerites, snapshots, auditoria e workspaces BI, com `DATABASE_URL` obrigatória em produção. |
| `@prisma/client` 6.19.3 | Usado `@prisma/client` 6.19.3 para acesso tipado ao PostgreSQL, consultas escopadas por `userId`, transações interativas e mapeamento dos registros para o domínio. |
| Prisma CLI 6.19.3 (`prisma` / `prisma generate` / `prisma migrate deploy`) | Usado o Prisma CLI para gerar o client, versionar o schema e aplicar migrações idempotentes em produção (`npm run db:deploy`). |
| `prisma/schema.prisma` (23 modelos e 12 enums) | Usado o schema Prisma para modelar `User`, `Transaction`, `Account`, `Category`, `Debt`, `ImportBatch`, `AuditLog`, `MonthlySnapshot`, `Payslip`, `BiWorkspace`, `BiBookmark` e demais entidades do sistema. |
| 18 migrações SQL versionadas (`20261211000000_init` a `20261228000000_bi_workspaces_bookmarks`) | Usadas migrações SQL versionadas e aplicadas via `prisma migrate deploy` para evoluir o esquema de forma incremental, com guardas idempotentes nas migrações recentes de override manual de valor e BI/3D. |
| Transações interativas Prisma (`$transaction`) + `SELECT ... FOR UPDATE` + `updateMany` condicional | Usados transações e locks pessimistas/condicionais para proteger saldos, cofres de reembolso, conciliações, exclusões e reconciliações sob concorrência. |
| Colunas `Decimal(14, 2)`, `Decimal(7, 6)` e `Decimal(9, 6)` | Usados tipos `Decimal` no PostgreSQL para armazenar valores monetários e taxas sem perda de precisão de ponto flutuante. |
| Índices compostos, restrições únicas e chaves estrangeiras (`@@index`, `@@unique`, `onDelete: Cascade/SetNull`) | Usados índices e constraints para performance por usuário, unicidade de regras e isolamento referencial com limpeza em cascata ou `SET NULL`. |
| Campos `Json`/`JSONB` validados por Zod (`ImportBatch.metadata`, `AuditLog.metadata`, `BiWorkspace.layoutJson`, `BiBookmark.filtersJson`) | Usados campos JSON controlados por schemas `.strict()` para metadados de importação, auditoria sem PII, layout de widgets e filtros de bookmarks. |
| Camada de repositório (`src/lib/repository.ts`, `src/lib/bi/persistence.ts`) | Usada a camada de repositório para isolar Prisma do restante da aplicação e manter paridade entre o modo produção (PostgreSQL) e o modo demonstração em memória. |
| Modo demonstração em memória (`src/lib/demo-data.ts`, `src/lib/demo-store.ts`, `DEMO_MODE`) | Usado o modo demo com dados sintéticos em memória para desenvolvimento local, Vitest e Playwright, com bloqueio fail-closed quando `VERCEL_ENV=production`. |
| `prisma/seed.ts` (`npm run db:seed`) | Usado o script de seed para provisionar dados financeiros fictícios, categorias padrão e usuário de demonstração sem PII real. |
| Snapshots mensais (`MonthlySnapshot` + `src/lib/monthly-snapshots.ts`) | Usados snapshots mensais e `rebuildMonthlySnapshots`/`syncCurrentSnapshot` para consolidar fluxo de caixa, dívidas, patrimônio e séries históricas após mutações financeiras. |
| Política de reset financeiro (`resetFinancialData`, `scripts/reset-financial-data.ts`) | Usada a rotina de reset para limpar dados financeiros, workspaces e bookmarks preservando conta, categorias e segurança, com auditoria `privacy.financial_data_reset`. |

## 3. Autenticação, Segurança e Criptografia

| Ferramenta / Recurso | Finalidade no Desenvolvimento |
| --- | --- |
| JWT HS256 com `jose` 5.9.6 (`src/lib/auth/session.ts`) | Usado `jose` 5.9.6 para assinar e verificar JWT HS256 de sessão (`sub`, `sv`, `jti`, expiração de 15 dias) com `AUTH_SECRET` obrigatório em produção. |
| Cookies de sessão `__Host-cf_session` (HttpOnly, Secure, SameSite=Strict, Path=/) e fallback local `cf_session` | Usados cookies seguros de sessão para transporte do JWT, com fallback restrito ao ambiente local/E2E em HTTP e rejeição do cookie legado em produção. |
| `bcryptjs` 3.0.2 (custo 12) + `PasswordHistory` | Usado `bcryptjs` 3.0.2 para gerar hashes de senha com custo 12 e verificar reutilização de senhas contra o histórico. |
| Política de força de senha própria (`src/lib/password-strength.ts`) | Usada a avaliação própria de força de senha para orientar o usuário e aplicar requisitos mínimos no cadastro e troca de senha. |
| Versionamento de sessão (`sessionVersion`), `jti` e expiração de senha em 15 dias | Usados `sessionVersion` e `jti` para invalidar sessões antigas em troca/reset de senha e logout-all, além da expiração periódica de senha. |
| TOTP 2FA próprio (RFC 6238, HMAC-SHA1, 6 dígitos, janela de 30 s, anti-replay `totpLastUsedCounter`) | Usado TOTP 2FA próprio (`src/lib/auth/totp.ts`) para adicionar login em dois fatores resistente a replay, sem dependência de serviço externo. |
| AES-256-GCM (`node:crypto`, IV 12 bytes + authTag 16 bytes) | Usado AES-256-GCM para criptografar em repouso segredos TOTP e notas sensíveis com a chave `ENCRYPTION_KEY` de 32 bytes. |
| Códigos de recuperação (10 códigos de uso único, hash SHA-256 com escopo por usuário) | Usados códigos de recuperação de alta entropia com hash SHA-256 e consumo atômico para recuperar a conta sem provedor de e-mail. |
| Primitivas `node:crypto` (`randomBytes`, `randomInt`, `createHash`, `createHmac`, `timingSafeEqual`) | Usadas as primitivas criptográficas nativas para tokens aleatórios, OTPs, fingerprints, HMACs e comparações em tempo constante. |
| Guarda CSRF `guardRequest` (`Origin` + `Sec-Fetch-Site`) em `src/lib/api.ts` | Usado `guardRequest` para bloquear requisições mutantes sem `Origin` confiável ou com `Sec-Fetch-Site` cross-site/same-site. |
| Rate limiting por chave e janela (`src/lib/auth/rate-limit.ts`, script Lua `EVAL`) | Usado rate limiting por usuário/IP/chave de ação com janela, `Retry-After` e backend Redis atômico, protegendo login, cadastro, reset, importação e APIs. |
| Lockout de login por `(email, ipHash)` + freio global (`LoginFailureLock`, `src/lib/auth/login-lock.ts`) | Usado lockout UTC por par e backoff global para conter força bruta e credential stuffing sem bloquear a conta indefinidamente. |
| CSRF + `requireApiUser` + escopo `where: { id, userId }` nas rotas | Usados `requireApiUser` e filtros por `userId` em todas as consultas e mutações para autenticação e proteção anti-IDOR. |
| Content Security Policy com nonce por requisição + `strict-dynamic` + `wasm-unsafe-eval` (`src/middleware.ts`) | Usada CSP com nonce dinâmico e `wasm-unsafe-eval` para mitigar XSS e permitir o OCR WASM self-hosted sem liberar `unsafe-eval` em produção. |
| Cabeçalhos HTTP de segurança (`next.config.mjs` + middleware) | Usados HSTS, `X-Frame-Options: DENY`, `X-Content-Type-Options: nosniff`, `Referrer-Policy`, `Permissions-Policy`, COOP, CORP, `X-Permitted-Cross-Domain-Policies` e `X-Request-Id` para hardening do navegador. |
| Zod 4.6.7 (`.strict()`) | Usado Zod 4.6.7 para validar payloads, query strings, schemas de DTO, layouts e filtros BI, rejeitando campos extras e tipos inválidos. |
| `readJsonLimited` e limites de corpo (1 MB padrão, 64 KB BI, 2 MB Server Actions) | Usados limites de payload para reduzir risco de DoS e garantir que JSONs enormes sejam rejeitados com `413 PAYLOAD_TOO_LARGE`. |
| HMAC-SHA256 + `IP_HASH_SALT` (`hashIp`) | Usado `hashIp` com HMAC-SHA256 e salt obrigatório para pseudonimizar IPs em auditoria, lockout e rate limit sem armazenar IP bruto. |
| HMAC-SHA256 + `ACCOUNT_HASH_PEPPER` (`src/lib/import/account-token.ts`) | Usado HMAC-SHA256 com pepper secreto para pseudonimizar contas bancárias e permitir reconciliação sem identificar instituição/conta. |
| `AuditLog` com redação, throttle e eventos de segurança (`src/lib/security/audit.ts`, `events.ts`) | Usado `AuditLog` para registrar ações sensíveis apenas com IDs opacos, flags e contadores, com throttle de eventos e redação de dados sensíveis. |
| Validação fail-closed de segredos no boot (`assertProductionSecrets`, `src/lib/env.ts`) | Usada a validação de ambiente para exigir segredos fortes/aleatórios, rejeitar placeholders e derrubar o boot em produção quando requisitos obrigatórios faltam. |
| Bloqueio de `DEMO_MODE`, `ALLOW_LOCAL_DEMO_MODE` e `E2E_DISABLE_RATE_LIMIT` em produção | Usadas travas de ambiente para impedir modo demo, allowlist local e bypass de rate limit quando `VERCEL_ENV=production`. |
| `public/.well-known/security.txt` (RFC 9116) | Usado `security.txt` para publicar o canal de reporte de vulnerabilidades, política de privacidade e expiração do aviso. |

## 4. Privacidade, Sanitização e Parsers

| Ferramenta / Recurso | Finalidade no Desenvolvimento |
| --- | --- |
| Sanitizador próprio (`src/lib/sanitizer.ts`) | Usado o sanitizador próprio com regras de PII, homoglyphs, limite de entrada e anti-ReDoS para remover CPF/CNPJ, cartão, IBAN, e-mail, nomes de terceiros e ruído bancário antes de qualquer persistência. |
| `PrivacyPreferencesProvider` + `PrivacyShieldBar` + Modo Discreto (`Ctrl/Cmd+Shift+H`) **[C]** | Usados os componentes de privacidade visual para mascarar valores, eixos, tooltips, tabelas, `aria-label` e `title`, com auto-blur por aba/foco/inatividade de 3 minutos. |
| Modo Índice Base-100 no servidor (`src/lib/finance/normalize-index.ts`, `GET /api/insights/charts?mode=index`) **[S]** | Usado o Modo Índice para normalizar séries e valores em Base 100 no servidor, permitindo compartilhar gráficos sem trafegar valores absolutos em BRL. |
| `AmountValue`, `PrivateMoney`, `PrivacyTemplate`, `PrivateDeltaText` e `private-text.tsx` | Usados os componentes de valor mascarado para exibir BRL/variações com tons semânticos e estado oculto consistente em SSR e client-side. |
| `ChartPrivacyBadge` (Raio-X de Privacidade LGPD) | Usado o selo Raio-X para explicar origem, finalidade, dados excluídos, processamento local/servidor e direitos do titular em cada visualização. |
| PapaParse 5.7.2 **[C]** | Usado PapaParse no navegador para interpretar CSV/TSV localmente (detecção de delimitador, cabeçalhos e linhas) sem enviar o arquivo bruto ao servidor. |
| SheetJS `xlsx` 0.20.3 (tarball oficial, **[C]**) | Usado SheetJS no navegador para ler planilhas `.xlsx`, `.xls`, `.xlsm`, `.xlsb`, `.ods`, `.csv` e `.tsv`, incluindo datas seriais, sem upload do arquivo. |
| `pdfjs-dist` 4.10.38 **[C]** | Usado `pdfjs-dist` com Web Worker local e `isEvalSupported: false` para extrair texto e coordenadas de PDFs no navegador, preservando o layout para os parsers. |
| Tesseract.js 5.1.1 **[C]** (worker/WASM/modelos self-hosted em `/ocr/`) | Usado Tesseract.js no navegador para OCR local de PDFs escaneados e imagens (`por+eng`, WASM SIMD LSTM), com assets servidos pela própria origem em `/ocr/`. |
| `scripts/vendor-ocr.mjs` + `public/ocr/manifest.json` | Usado o script de vendorização para baixar/verificar por SHA-256 o worker, WASM e modelos de idioma do OCR, mantendo os assets self-hosted e versionados localmente. |
| Web Crypto API (`crypto.subtle.digest("SHA-256")`, `src/lib/import/content-hash.ts`) **[C]** | Usada a Web Crypto API no navegador para calcular o `contentHash` SHA-256 do conteúdo do arquivo e detectar reimportações idênticas sem enviar o binário. |
| Motor de parsing local (`parseCsv`, `parseOfx`, `parsePdf`, `parsePdfText`, `src/lib/import/document.ts`) **[C]** | Usados os parsers próprios para normalizar CSV/OFX/PDF/OCR e extrair data, descrição, valor, direção e parcelas localmente no navegador antes do payload sanitizado. |
| Adaptadores bancários em 4 camadas (CAIXA, Itaú Uniclass, catálogo de 17 perfis e fallback heurístico) | Usados adaptadores dedicados, perfis declarativos por COMPE/ISPB e heurísticas de layout para reconhecer extratos de múltiplos bancos com conferência de saldos. |
| Parsers especializados (`credit-card.ts`, `payslip.ts`, `financing.ts`, `other-expense.ts`, `reconcile.ts`, `diff.ts`) | Usados parsers de domínio para faturas de cartão, holerites, financiamentos, outras despesas e motores puros de diff/reconciliação de importação. |
| Motor monetário `src/lib/money.ts` (`BigInt`, centavos inteiros) | Usado o motor monetário central para interpretar formatos BRL/OFX/Excel, rejeitar formatos malformados, converter para centavos com `BigInt` e evitar erros de ponto flutuante. |
| Motor de datas civis `src/lib/date.ts` (`America/Sao_Paulo`, meio-dia UTC) | Usado o motor de datas para normalizar datas civis, validar datas inexistentes, aplicar clamp de meses/ciclo de fatura e manter coerência de fuso no Brasil. |
| Sanitização de exportações `src/lib/finance/export-safe.ts` (`buildSafeCsv`, `sanitizeCsvText`, `sanitizeSvgString`, `sanitizeExportFilename`) | Usada a camada de exportação segura para neutralizar injeção de fórmulas CSV (CWE-1236), vetores XSS em SVG, nomes de arquivo perigosos e aplicar marca d'água em Base 100. |
| `react-markdown` 9.0.3 + `remark-gfm` 4.0.0 + `src/lib/markdown.ts` | Usados `react-markdown` e `remark-gfm` para renderizar o manual em Markdown com GFM e sanitização de URLs (`safeMarkdownUrl`), sem `dangerouslySetInnerHTML`. |
| `log` estruturado com redação (`src/lib/logger.ts`) | Usado o logger JSON com redação de chaves sensíveis (`password`, `token`, `secret`, `cookie`, `cpf`, `cnpj`, `iban`, `pix` etc.) para logs sem PII. |
| `clearSwrCache()` + `clearBiClientState()` (isolamento de sessão) **[C]** | Usada a limpeza de cache SWR e estado local do BI em logout/logout-all/reset/exclusão para evitar vazamento visual entre sessões no mesmo dispositivo. |
| `robots.txt` (`Disallow: /`) | Usado `robots.txt` para desencorajar indexação de páginas autenticadas por buscadores. |
| Metadados de importação controlados (`src/lib/import/metadata.ts` + `npm run import:clean-metadata`) | Usados schemas e script de limpeza para manter `ImportBatch.metadata` fechado e remover identificadores legados de banco sem PII. |

## 5. Visualização, BI e 3D

| Ferramenta / Recurso | Finalidade no Desenvolvimento |
| --- | --- |
| Recharts 2.15.4 | Usado Recharts 2.15.4 para os gráficos 2D das 10 visualizações clássicas, KPIs, Waterfall, Small Multiples, What-If, dashboard, evolução e fallback 2D dos widgets 3D. |
| SVG e React puro (`src/components/charts/studio/*`, sparklines, gauges e tabelas acessíveis) | Usados SVG e React puro para visualizações customizadas (mapas, gauges, sparklines, waterfalls e figuras acessíveis) com controle total de privacidade e responsividade. |
| `three` 0.188.0 | Usado Three.js 0.188.0 para renderizar as três cenas 3D WebGL procedurais (Topografia de Gastos, Superfície de Amortização e Cubo de Fluxo) sem texturas ou HDRIs externos. |
| `@react-three/fiber` 9.8.2 | Usado React Three Fiber 9.8.2 (compatível com React 19) para integrar as cenas Three.js ao React com `frameloop="demand"`, `dpr={[1,2]}` e invalidação explícita. |
| `@react-three/drei` 10.7.9 | Usado Drei 10.7.9 para `OrbitControls` (órbita/zoom com damping) e `RoundedBox` (barras chanfradas) nas cenas 3D, sem assets remotos. |
| `react-grid-layout` 3.1.0 | Usado `react-grid-layout` 3.1.0 com `useContainerWidth`, `GridLayout` e `validateLayoutInput` para o painel dinâmico do BI com arraste, redimensionamento, breakpoints e layout travado por padrão. |
| `@tanstack/react-table` 9.3.8 | Usado TanStack Table 9.3.8 para a Matriz Dinâmica (Pivot) headless com `tableFeatures`, ordenação múltipla, renderização acessível e integração com drill-through. |
| SWR 2.3.0 | Usado SWR 2.3.0 para busca, cache em memória e revalidação de dados do Laboratório Visual, BI, câmbio, evolução, importação e investimentos no cliente. |
| Motor BI `src/lib/bi/engine.ts` | Usado o motor BI puro em centavos `BigInt` para agregar KPIs, Waterfall, Pivot, árvore de decomposição, Small Multiples e projeções What-If de todos os widgets a partir de um único dataset. |
| Esquemas BI `src/lib/bi/filter-schema.ts` + `src/lib/bi/layout-validation.ts` | Usados Zod `.strict()` e `validateLayoutInput` para validar filtros cruzados, URL `bi_*`, layouts responsivos e payloads de workspaces/bookmarks. |
| Q&A local determinístico (`src/lib/bi/qa-parser.ts`) | Usado o parser local de perguntas para transformar tokens (`tipo:`, `categoria:`, `conta:`, `valor:`, `periodo:`, `escopo:`, `manual:`) em filtros validados, sem IA ou rede. |
| DTOs de visualização (`src/lib/finance/chart-dtos.ts`) | Usados DTOs Zod `.strict()` sanitizados para transportar apenas números, enums, datas, cores e rótulos sem PII entre servidor e gráficos. |
| Motor de drill-down e consolidado (`src/lib/finance/dashboard-drilldown.ts`, `src/lib/accounts/consolidated.ts`) | Usados os motores de drill-down e consolidado em centavos para alimentar os 8 cards do dashboard, drawers, tabelas e exportações anonimizadas. |
| Motores financeiros próprios (`src/lib/finance.ts`, `src/lib/advisory.ts`, `src/lib/finance/evolution.ts`, `history.ts`, `periods.ts`, `scenario-engine.ts`) | Usados os motores financeiros próprios para métricas, parecer, evolução, períodos e simulações (`simulateDebtPayoff`, `simulateAvalanche`, cenários e vazamentos) no servidor e no cliente. |
| `src/lib/finance/amount-tone.ts` (`FINANCE_CHART_COLORS`) | Usada a paleta semântica compartilhada para manter as cores de entrada, saída, transferência e neutro consistentes entre `AmountValue`, gráficos e cenas 3D. |
| Canvas 2D API (`src/components/bi/bi-export.ts`) | Usada a Canvas API para gerar PNG local dos widgets BI com marca d'água em Base 100/Modo Discreto, sem bibliotecas ou serviços de imagem externos. |
| Fallback WebGL → 2D + `webglcontextlost` (`src/components/bi/three/bi-three-widget.tsx`) | Usado o mecanismo de detecção de WebGL e perda de contexto para trocar automaticamente a cena 3D pela versão 2D equivalente com aviso discreto e tabela acessível. |

## 6. Integrações Externas e IA

| Ferramenta / Recurso | Finalidade no Desenvolvimento |
| --- | --- |
| AwesomeAPI (`https://economia.awesomeapi.com.br/json/last/USD-BRL,EUR-BRL`) **[S]** | Usada a AwesomeAPI para obter cotações USD/BRL e EUR/BRL em `getRates`, com cache de 25 s, timeout de 6 s e fallback local quando a API falha. |
| Banco Central do Brasil — SGS (`https://api.bcb.gov.br/dados/serie/bcdata.sgs.{11,12}/dados/ultimos/1`) **[S]** | Usada a API SGS do BCB para obter Selic (série 11) e CDI (série 12) em `getIndicators`, com cache de 30 min e fallback local. |
| Google Gemini 2.5 Flash (`@google/genai` 3.9.0) **[O] [S]** | Usado Google Gemini 2.5 Flash, somente quando `GEMINI_API_KEY` está configurada, para classificar layouts de documentos previamente sanitizados em `/api/import/smart-parse`, com prompt restrito, `responseMimeType: application/json`, temperatura 0,1 e fallback heurístico em falha. |
| Cloudflare Turnstile (validação `siteverify`) **[O] [S]** | Usado Cloudflare Turnstile (`challenges.cloudflare.com/turnstile/v0/siteverify`), quando `NEXT_PUBLIC_TURNSTILE_SITE_KEY` e `TURNSTILE_SECRET_KEY` estão configuradas, para verificação anti-bot no cadastro, redefinição de senha e login após falhas, com degradação graciosa sem chaves. |
| Upstash Redis REST (`UPSTASH_REDIS_REST_URL` + `UPSTASH_REDIS_REST_TOKEN`) **[OB] [S]** | Usado Upstash Redis REST como backend obrigatório de rate limit distribuído em produção, com script Lua atômico e comportamento fail-closed se indisponível. |
| Resend 6.51.2 (`RESEND_API_KEY` + `EMAIL_FROM`) **[O] [S] legado** | Usado Resend 6.51.2 apenas no módulo legado de e-mail transacional (`src/lib/auth/email.ts`), sem rota pública dependente; a recuperação atual usa códigos de recuperação + TOTP. |

## 7. Infraestrutura, CI/CD, Testes e Documentação

| Ferramenta / Recurso | Finalidade no Desenvolvimento |
| --- | --- |
| Vercel (framework Next.js, região `gru1`, `vercel.json`) | Usada a Vercel para hospedar o Next.js em produção com `npm ci`, `npm run build`, funções de API com `maxDuration` de 15 s, região `gru1` e variáveis de ambiente gerenciadas como Secrets. |
| npm + `package-lock.json` | Usados npm e lockfile para instalação determinística (`npm ci`) em CI e Vercel, com versões fixadas das dependências diretas e transitivas. |
| GitHub Actions — `.github/workflows/ci.yml` | Usado GitHub Actions para executar em cada push/PR os jobs `typecheck`, `lint`, `unit-tests`, `build`, `security-audit` e `e2e`. |
| `actions/checkout@v4` + `actions/setup-node@v4` (Node 20, cache npm) | Usadas as actions oficiais de checkout e setup do Node.js 20 com cache do npm para preparar os jobs do CI. |
| `actions/upload-artifact@v4` | Usada a action de upload de artefatos para publicar `playwright-report/` e `test-results/` em caso de falha do E2E. |
| GitHub CodeQL (`github/codeql-action/init@v3` + `analyze@v3`, `javascript-typescript`, `security-extended`) | Usado CodeQL para análise estática de segurança em JavaScript/TypeScript em push, pull request e agenda semanal. |
| Dependabot (`.github/dependabot.yml`) | Usado Dependabot para atualizações semanais agrupadas de dependências npm e GitHub Actions. |
| `npm audit --audit-level=high` + varredura de segredos por `git grep` | Usada a auditoria de dependências e a varredura de segredos acidentalmente versionados no job `security-audit` do CI. |
| Vitest 4.1.12 | Usado Vitest 4.1.12 para a suíte unitária/integração em Node (53 arquivos, 516 casos na versão 1.13). |
| `@playwright/test` 1.56.1 | Usado Playwright 1.56.1 para a suíte E2E em Chromium (86 cenários em 21 arquivos na versão 1.13), com `webServer` local em `DEMO_MODE=true`, traces em retry e relatório HTML. |
| ESLint 9.39.5 (flat config `eslint.config.mjs`) | Usado ESLint 9.39.5 para análise estática de código e regras de qualidade em todo o repositório. |
| `@eslint/js` 9.39.5 + `typescript-eslint` 8.76.0 | Usados `@eslint/js` e `typescript-eslint` para regras recomendadas de JavaScript e TypeScript no lint. |
| `@next/eslint-plugin-next` 15.5.29 | Usado o plugin ESLint do Next.js para regras específicas de App Router, imagens, links e boas práticas Next. |
| `eslint-plugin-react-hooks` 7.1.1 + `eslint-plugin-security` 4.2.1 | Usados os plugins de React Hooks e segurança para validar regras de hooks e padrões inseguros (eval, Buffer, etc.). |
| `globals` 17.15.0 | Usado `globals` para declarar ambientes `browser` e `node` na configuração do ESLint. |
| Pacotes de tipos (`@types/node` 22.20.8, `@types/react` 19.0.3, `@types/react-dom` 19.0.2, `@types/papaparse` 5.3.15, `@types/three` 0.188.0) | Usados os pacotes de tipagem para cobrir APIs Node, React, PapaParse e Three.js em TypeScript estrito. |
| `tsx` 4.23.15 | Usado `tsx` para executar scripts TypeScript (`prisma/seed.ts`, `scripts/generate-docs.ts`, CLI de unlock, dedupe, reset e limpeza de metadados). |
| `marked` 18.4.1 | Usado `marked` para converter o Markdown da documentação em HTML no pipeline de geração dos PDFs (`scripts/generate-pdf.mjs` e `scripts/generate-tools-pdf.mjs`), com GFM habilitado. |
| Pipeline Playwright de PDF e ícones (`scripts/generate-pdf.mjs`, `scripts/generate-tools-pdf.mjs`, `scripts/generate-pwa-icons.mjs`) | Usado o Playwright Chromium para gerar os PDFs oficiais com capa, sumário, cabeçalho/rodapé e paginação (incluindo este documento em A4 paisagem com tabelas), além de ícones PWA locais. |
| Docs-as-Code (`docs/TECHNICAL_DOCS.md`, `docs/USER_MANUAL.md`, `docs/REFERENCE.md`, `docs/TOOLS_AND_RESOURCES.md`, `scripts/generate-docs.ts`) | Usado o fluxo Docs-as-Code para manter documentação técnica, manual do usuário, referência gerada, inventário de ferramentas e PDFs versionados junto ao código. |
| `npm run auth:unlock` (`scripts/unlock-login.ts`) | Usado o CLI administrativo para consultar/limpar bloqueios de login (Postgres + Upstash) sem expor IP bruto ou tokens. |
| `npm run tx:dedupe` (`scripts/dedupe-transactions.ts`) | Usado o CLI de deduplicação para dry-run, aplicação e impressão de SQL de limpeza de duplicidades com auditoria. |
| `npm run ocr:vendor` (`scripts/vendor-ocr.mjs`) | Usado o script de vendorização de OCR para baixar e verificar por SHA-256 worker, WASM e modelos de idioma self-hosted. |
| `npm run pwa:icons` (`scripts/generate-pwa-icons.mjs`) | Usado o script de ícones PWA para gerar os PNGs `any`/`maskable` e `apple-icon` localmente com Playwright e SVG. |
| `scripts/sanitize-import-metadata.ts` (`npm run import:clean-metadata`) | Usado o script de limpeza para remover identificadores legados (`bankCode`, `profileId`, `adapterId`) de `ImportBatch.metadata` de forma idempotente. |

---

## Notas de auditoria, privacidade e limites

- **Fonte de verdade:** versões extraídas de `package.json` e `package-lock.json`; schema e migrações de `prisma/schema.prisma` e `prisma/migrations/`; headers e rewrites de `next.config.mjs`, `src/middleware.ts` e `vercel.json`; workflows de `.github/workflows/`; implementação real em `src/lib/`, `src/components/`, `src/app/` e `scripts/`.
- **Dependência instalada sem uso atual:** `date-fns@4.1.0` consta em `package.json`/`package-lock.json`, porém não é importada por `src/`, `scripts/`, `tests/` nem `e2e/` na versão 1.13; por isso **não** foi listada como ferramenta em uso neste documento.
- **Zero segredos:** nenhum valor de variável de ambiente, chave, token, senha, connection string, dado bancário ou PII foi incluído; apenas nomes de variáveis (`DATABASE_URL`, `AUTH_SECRET`, `ENCRYPTION_KEY`, `IP_HASH_SALT`, `ACCOUNT_HASH_PEPPER`, `UPSTASH_REDIS_REST_URL`/`TOKEN`, `APP_URL`/`NEXT_PUBLIC_APP_URL`, `HEALTHCHECK_TOKEN`, `NEXT_PUBLIC_TURNSTILE_SITE_KEY`/`TURNSTILE_SECRET_KEY`, `GEMINI_API_KEY`, `RESEND_API_KEY`/`EMAIL_FROM`, `DEMO_MODE`, `ALLOW_LOCAL_DEMO_MODE`, `E2E_DISABLE_RATE_LIMIT`).
- **Zero CDN externo para recursos visuais:** gráficos 2D usam Recharts/SVG puro, 3D usa Three.js/R3F/Drei com iluminação procedural e materiais locais sem texturas/HDRIs, fontes são do sistema e o OCR é self-hosted em `/ocr/`. `echarts`, `echarts-gl` e `plotly.js-dist-min` não estão instalados.
- **Service Worker e privacidade:** `public/sw.js` nunca intercepta/cacheia `/api/*`, payloads RSC (`?_rsc=`), requisições não-GET, cabeçalho `Authorization`, páginas autenticadas nem respostas `private`/`no-store`; o Cache Storage contém apenas `/offline` e ícones estáticos. Logout/reset limpam Cache Storage, cache SWR e preferências locais do BI.
- **Obrigatório × opcional:** PostgreSQL (`DATABASE_URL`), `AUTH_SECRET`, `ENCRYPTION_KEY`, `IP_HASH_SALT`, `ACCOUNT_HASH_PEPPER`, Upstash Redis REST, `APP_URL`/`NEXT_PUBLIC_APP_URL` são obrigatórios em produção; Google Gemini, Cloudflare Turnstile e Resend são opcionais (Resend é legado e não há rota pública dependente). `DEMO_MODE` é proibido em produção.
- **Portas e execução:** `npm run build` executa `prisma generate && next build`; o pipeline E2E sobe o app em `DEMO_MODE=true` na porta 3100 com allowlist local; o CI fixa Node.js 20 e Ubuntu 24.04 para o Playwright.
- **Auditoria de segurança:** o CI executa `npm audit --audit-level=high`; o resultado pontual de vulnerabilidades deve ser consultado no job `security-audit` do GitHub Actions, pois advisories de dependências transitivas podem mudar sem alteração do código.
