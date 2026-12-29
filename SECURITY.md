# Política de Segurança

## Reportando vulnerabilidades

Abra um relato privado em
[github.com/jssjesus89/myplanejafinance/security/advisories/new](https://github.com/jssjesus89/myplanejafinance/security/advisories/new)
com:

- descrição do problema;
- passos para reproduzir;
- impacto estimado;
- versão/commit afetado;
- sugestão de correção, se houver.

Não abra issue pública. O retorno inicial ocorre em até 72 horas. Pedimos que não explore a falha além
do necessário para demonstrá-la.

## Escopo

- Autenticação e sessão.
- Sanitização client-side.
- APIs e autorização por usuário.
- Criptografia de campos sensíveis.
- Cabeçalhos e políticas de segurança.
- Dependências.

## Fora de escopo

- Engenharia social.
- Ataques de negação de serviço volumétricos.
- Vulnerabilidades em serviços de terceiros (reporte ao fornecedor).
- Versões sem suporte.

## Controles implementados

| Controle | Implementação |
| --- | --- |
| Senhas | bcrypt custo 12, histórico das 3 últimas, validade de 15 dias |
| Sessão | JWT HS256 em cookie `__Host-cf_session` (`HttpOnly`, `Secure`, `SameSite=Strict`, `Path=/`, sem `Domain`, 15 dias) em produção HTTPS; fallback `cf_session` sem `Secure` apenas em HTTP local/E2E. O cookie legado é ignorado em produção e limpo em logout/logout-all/exclusão de conta |
| 2FA | TOTP com segredo cifrado em AES-256-GCM + 10 códigos de recuperação de uso único |
| Lockout de login | 5 falhas/15 min por par `(email normalizado, ipHash)` persistido em `LoginFailureLock` (fonte única UTC em `login-lock.ts`: janela/bloqueio expiram atomicamente antes da checagem, bloqueio ativo não incrementa nem estende, hard cap corrige `lockedUntil` corrompido e loga `auth.lockout_hard_cap`); freio global de 15 falhas/60 min (Turnstile ou backoff de 5 min). `Retry-After`/`retryAfterSeconds` em segundos reais e mensagem dinâmica (segundos/minutos/horas); CLI administrativo `npm run auth:unlock` para status/limpeza |
| Rate limit | Upstash Redis obrigatório em produção (fail-closed se ausente/falhar, backend `"unavailable"` → HTTP **`503 SERVICE_UNAVAILABLE`**, nunca `429`); script Lua atômico via `EVAL` no endpoint raiz (`POST /`, não `/eval`) com `INCR`+`PEXPIRE`+auto-cura de `PTTL=-1` (`rate_limit_ttl_healed`); fallback em memória só em dev/test/E2E local. Chaves de e-mail/IP hasheadas (SHA-256/HMAC). Extração de IP: `x-vercel-forwarded-for` → 1º IP válido de `x-forwarded-for` → `x-real-ip`; sem IP confiável, balde efêmero por requisição. Cobertura em login, register (5/60 min IP), reset-password (IP 5/15 min + e-mail 5/60 min), smart-parse (20/15 min), reconcile (10/15 min), import, reset-financial, recovery-codes e insights. Respostas `429` incluem `Retry-After` em segundos e `retryAfterSeconds`; logs `auth.rate_limited`/`auth.lockout_active`/`auth.limiter_backend_error` sem PII |
| Anti-bot | Cloudflare Turnstile opcional (server-side `siteverify`); obrigatório em register/reset quando configurado e em login após 2 falhas do par ou 15 globais; ausente/inválido → `403 CAPTCHA_FAILED` |
| Verificação por e-mail | Desativada para eliminar custos; compensada por senha forte, 2FA TOTP e códigos de recuperação. `EmailToken` é legado/inativo |
| CSRF | `SameSite=Strict` + `Origin` obrigatório contra `APP_URL`/`NEXT_PUBLIC_APP_URL` unificados (`getAllowedOrigins`) + `Sec-Fetch-Site` (`same-origin`/`none`; demais → `403 CSRF_REJECTED`); bloqueios auditados em `security.csrf_rejected` |
| XSS | React escaping, CSP com nonce por requisição + `strict-dynamic`, sem HTML do usuário; `/manual` com `react-markdown` `skipHtml` e `urlTransform` restrito (`http`, `https`, `mailto`, `/`, `#`), links externos com `rel="noopener noreferrer"` |
| CSP | Sem CDNs de OCR/PDF: `default-src 'self'`, `worker-src 'self' blob:`, `img-src 'self' data: blob:`, `connect-src 'self'` (+ Turnstile apenas se configurado) |
| IDOR | Escopo por `userId` em todas as consultas; `security-events` sempre do usuário da sessão |
| Privacidade | Parsing e sanitização no navegador; OCR self-hosted em `/ocr/` (worker, WASM e modelos `por`/`eng` com SHA-256 fixado) sem CDNs de terceiros; `pdfjs-dist` com `isEvalSupported: false`; SheetJS `xlsx@0.20.3` do tarball oficial |
| LGPD | Exportação em JSON (audita `privacy.account_exported`), exclusão definitiva em autoatendimento e encerramento global de sessões |
| RefundPocket | Mutações atômicas com lock de linha e update condicional (`count === 1`); crédito só em `PENDING→RECEIVED`, estorno só em `RECEIVED→PERSONAL`/não recebido; saldo por SQL atômico (`GREATEST(0, ...)`); `DELETE` de despesa profissional recebida exige `confirmReversePocket=true` (`409 CONFIRM_REVERSE_POCKET_REQUIRED`) |
| CSV | `buildReimbursementCsv` mitiga Formula Injection (`CWE-1236`) prefixando `'` em células iniciadas por `= + - @ \t \r` (ou após whitespace) |
| Transporte | HSTS com preload, HTTPS obrigatório, COOP/CORP |
| Auditoria | Eventos sensíveis com IP em hash SHA-256 e metadados não sensíveis; `security.csrf_rejected`, `authz.denied` com throttle anti-flood; painel de Atividade recente de segurança sem IP bruto |
| Entrada | `readJsonLimited`: 1 MB padrão; importação 2 MB / 5.000 linhas; smart-parse 32 KB / 500 linhas; `bulk-category`/`bulk-scope` máximo 500 IDs; `sanitizer.ts` com teto de 500.000 caracteres e anti-ReDoS |
| Health | `/api/health` público retorna somente `{ "status": "ok" }` (`no-store`); detalhes em `/api/health/details` protegido por `HEALTHCHECK_TOKEN` (`timingSafeEqual`) ou sessão |
| Modo demo | Fail-closed: `assertProductionSecrets()` derruba o boot com `DEMO_MODE=true`, `ALLOW_LOCAL_DEMO_MODE=true` ou `E2E_DISABLE_RATE_LIMIT=true` em `VERCEL_ENV=production`, e exige Redis/URL HTTPS/segredos/banco |
| CI/CD | `.github/workflows/ci.yml` (typecheck, lint ESLint CLI, unit-tests, build, security-audit, e2e), CodeQL (`.github/workflows/codeql.yml`) e Dependabot semanal (`.github/dependabot.yml`) |
| Privacidade visual / LGPD | `<PrivacyShieldBar />` com Modo Discreto (`Ctrl/Cmd+Shift+H` + auto-blur por aba/foco/inatividade 3 min), Modo Índice Base 100 normalizado no servidor (sem valores absolutos em `/api/insights/charts?mode=index`), `<ChartPrivacyBadge />` (Raio-X LGPD), DTOs estritos Zod `.strict()` em `chart-dtos.ts` sem PII/userId/entidades Prisma no RSC |
| Gráficos e exportações | Recharts 2.15 + SVG puro sem CDNs/telemetria; CSV anti Formula Injection (`CWE-1236`); SVG sem `<script>`/`<foreignObject>`/`on*`/`javascript:`; PNG a partir do SVG sanitizado; watermark Base 100 e selo de impressão; `POST /api/insights/export-audit` registra `privacy.report_exported` sem valores/PII |
| Sessão compartilhada | `clearSwrCache()` (`mutate(() => true, undefined, { revalidate: false })`) em logout, logout-all, exclusão de conta e reset financeiro; respostas de API com `Cache-Control: private, no-store, max-age=0`, `Vary: Cookie`, `nosniff` |
| Endpoints de visualização | `GET /api/insights/charts` com `requireApiUser`, escopo por `userId` (nunca aceita `userId`/extras — Zod `.strict()` → `422`), rate limit 60 req/min por usuário com `Retry-After`; `POST /api/insights/export-audit` com `guardRequest` (`CSRF_BLOCKED`/`CSRF_REJECTED`) |
| PWA instalável (LGPD) | `src/app/manifest.ts` nativo (`display: standalone`); ícones PNG opacos `any`/`maskable` (`public/icons/*`) + `apple-icon.png` 180×180; `public/sw.js` puro sem `eval`, pré-cache somente de `/offline` + `/icons/*`, navegação network-only com fallback `/offline`, bypass total de `/api/*`, `?_rsc=`, não-`GET`, `Authorization`, `Set-Cookie` e `private`/`no-store`; nunca grava páginas autenticadas no Cache Storage. Headers de `/sw.js` com `Service-Worker-Allowed: /` e `Cache-Control: no-cache, no-store, must-revalidate`; `middleware.ts` exclui manifest/sw/icons/apple-icon/favicon/offline e CSP inclui `manifest-src 'self'`, `worker-src 'self' blob:`, `img-src 'self' data: blob:`. Logout/logout-all/exclusão de conta enviam `CLEAR_ALL_CACHES` e limpam `CacheStorage`; registro do SW apenas em produção |

## Advisories de dependências

`npm audit --audit-level=high` está **limpo (0 vulnerabilidades)**. Correções aplicadas:

- `xlsx@0.20.3` instalado do tarball oficial `https://cdn.sheetjs.com/xlsx-0.20.3/xlsx-0.20.3.tgz`
  (substitui a versão vulnerável do registro npm; advisories de prototype pollution e ReDoS).
- `overrides` para `deepmerge-ts@8.0.2` e `effect@3.22.1` (corrige advisories altos do Prisma CLI;
  build, geração e migrações validados com Prisma 6.19.3).
- `vitest@4.1.12`, `zod@4.6.7`, `postcss@8.5.23` (via override) e `@types/node@22.20.8`.
- ESLint 9 + flat config (`eslint.config.mjs`) com `eslint-plugin-security`.

Upgrades diretos: `resend@6.51.2` (corrige advisories de `domutils`/`htmlparser2` na cadeia do
módulo legado de e-mail) e `tsx@4.23.15`.

## Divulgação responsável

Após a correção, publicamos um resumo técnico sem dados do reporter. Créditos são opcionais.
