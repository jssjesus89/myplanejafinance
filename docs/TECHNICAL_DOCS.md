# Documentação Técnica — Consultor Financeiro

> Documento vivo. Partes geradas por `scripts/generate-docs.ts` são marcadas com
> `<!-- BEGIN GENERATED -->

<!-- Gerado automaticamente por scripts/generate-docs.ts em 2026-12-18. -->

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
| Duração da sessão | 15 dias |
| Validade da senha | 15 dias |
| Histórico de senhas | 3 últimas |
| Tentativas de login | 5 antes do bloqueio |
| Bloqueio temporário | 15 minutos |
| Códigos de recuperação | 10 de uso único gerados no cadastro |
| Validade de tokens de e-mail (legado) | 24 horas |
| Hash de senha | bcrypt custo 12 |
| Criptografia de campos | AES-256-GCM |
| Cookie de sessão | HttpOnly, Secure, SameSite=Strict |

### Modelos do banco

Modelos: `User`, `EmailToken`, `PasswordHistory`, `RecoveryCode`, `Category`, `Transaction`, `Account`, `Debt`, `RecurringExpense`, `RefundPocket`, `MerchantRule`, `ImportBatch`, `Investment`, `MonthlySnapshot`, `CreditCardStatement`, `Payslip`, `PayslipItem`, `PayslipLoan`, `AuditLog`.

Enums: `EmailTokenPurpose`, `CategoryKind`, `TransactionType`, `ReimbursementStatus`, `TransactionScope`, `ImportSource`, `ImportDocumentType`, `DebtKind`, `PaymentMethod`, `PayslipKind`, `PayslipItemKind`, `InvestmentKind`.

<!-- END GENERATED -->`. Não edite esses blocos manualmente.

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
| Gráficos | Recharts 2.15 |
| Banco | PostgreSQL (Neon/Supabase) + Prisma 6.19 |
| Autenticação | JWT com `jose`, bcryptjs custo 12, TOTP próprio |
| Recuperação de senha | Códigos de recuperação (SHA-256) + TOTP, sem provedor de e-mail |
| Dados remotos | AwesomeAPI (câmbio), BCB (Selic/CDI), SWR |
| Parsers | Papaparse, SheetJS (`xlsx`), `pdfjs-dist` espacial, parser OFX próprio, `tesseract.js` (OCR) |
| IA | Gemini 2.5 Flash (`@google/genai`, opcional via `GEMINI_API_KEY`) |
| Deploy | Vercel + GitHub Actions |

## 3. Arquitetura

```text
Navegador
├── Leitura e sanitização local (CSV/OFX/PDF/OCR)
├── Parsers por tipo de documento + reconciliação local
├── Pré-visualização + selo de privacidade
└── Envio apenas do payload limpo
        │ HTTPS + cookie SameSite=Strict
        ▼
Next.js (Vercel)
├── Middleware de sessão
├── Route Handlers /api/*
├── Validação Zod + guardRequest (CSRF)
├── Repositório (Prisma ou demo em memória)
└── Integrações externas (AwesomeAPI, BCB)
        │
        ▼
PostgreSQL (Neon/Supabase)
```

### Estrutura de diretórios

```text
src/
  app/
    (auth)/            login, cadastro, recuperação, renovação
    (app)/             dashboard, transações, importar, parecer, reembolsos,
                       câmbio, investimentos, simulador, configurações, manual
    api/               route handlers
  components/
    ui/                primitivos shadcn-style
    charts/            gráficos Recharts
  lib/
    auth/              sessão, senha, tokens, TOTP, rate limit, e-mail
    finance/           motor financeiro e classificador de dívidas
    import/            parsers client-side, OCR e reconciliação
    repository.ts      camada de dados (Prisma + demo)
prisma/
  schema.prisma
  seed.ts
docs/
scripts/
```

## 4. Modelo de dados

### Entidades

- **User** — credenciais, 2FA, versão de sessão. O campo `emailVerified` é mantido por
  compatibilidade, mas não bloqueia o acesso.
- **EmailToken** — token + OTP legado, mantido para compatibilidade; não participa mais da
  recuperação de senha.
- **RecoveryCode** — 10 códigos de uso único gerados no cadastro. Apenas o hash SHA-256 com escopo
  do usuário é persistido; `usedAt` marca o consumo atômico.
- **PasswordHistory** — hashes das últimas senhas.
- **Category** — categorias por usuário (13 padrão, incluindo **Outras Receitas** `slug: "outras-receitas"`,
  `kind: "INCOME"`, cor `#10b981`, e **Outros** `slug: "outros"`, `kind: "EXPENSE"`, cor `#94a3b8`, +
  customizadas). O campo `keywords String[] @default([])` armazena palavras-chave personalizadas
  (normalizadas, únicas, até 20 termos de 2–40 caracteres) usadas na classificação automática das
  importações. Categorias padrão não podem ser excluídas; categorias customizadas excluídas transferem
  transações e regras para **Outras Receitas** (quando `INCOME`) ou **Outros** (quando `EXPENSE`).
- **Transaction** — lançamentos com dedupe por fingerprint e tipo `INCOME | EXPENSE | REFUND | TRANSFER`.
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
- **Account** — conta corrente e limite de cheque especial.
- **Debt** — dívidas com taxa, parcelas e saldos de quitação. `DebtKind` inclui `REAL_ESTATE`.
  Campos `amortizationSystem` (`PRICE | SAC`), `cetMonthly`, `cetAnnual` e `externalRef` (hash do
  contrato de consignado) alimentam o classificador N1–N4 e a transição de contratos antigos
  (encerrados/refinanciados) para o contrato ativo.
- **RecurringExpense** — despesas recorrentes com nível de alerta.
- **RefundPocket** — cofre blindado de reembolsos; o crédito é revertido atomicamente em
  `prisma.$transaction` (`max(0, saldo - valor)`) quando uma despesa `PROFESSIONAL` `RECEIVED` volta a
  ser `PERSONAL` (individual ou em lote), sempre com `confirmReversePocket: true`.
- **MerchantRule** — aprendizado de categoria e escopo por comerciante (`reimbursable: true` para
  `PROFESSIONAL` e override explícito `reimbursable: false` para `PERSONAL`, impedindo que a heurística
  volte a marcar como profissional um estabelecimento definido como pessoal).
- **ImportBatch** — auditoria de importações com `documentType` e `metadata` (JSONB agregado, incluindo
  `scopeSummary` estrito com apenas contadores/valores numéricos: `personalCount`, `professionalCount`,
  `personalExpenseTotal`, `professionalExpenseTotal`, `professionalIncomeTotal`).
- **CreditCardStatement** — ciclo de fatura por `userId`/`referenceMonth`: abertura, fechamento,
  próximo fechamento, vencimento, total da fatura, compras, encargos, limites e parcelas futuras.
  As compras são vinculadas por `Transaction.statementId`.
- **Investment** — posições da carteira (`CDB`, `TESOURO`, `FUNDO`, `ACOES`, `FII`, `POUPANCA`,
  `CRIPTO`, `OUTRO`) com valor aportado, valor atual e aporte mensal.
- **MonthlySnapshot** — consolidado mensal (`YYYY-MM`) com receitas, despesas, fluxo, poupança,
  dívida, investimentos, patrimônio e meses de reserva; saldos históricos são `null` quando não há
  snapshot, nunca inventados.
- **AuditLog** — eventos sensíveis com IP em hash.

### Importação multi-documentos

- `ImportSource` aceita `MANUAL | CSV | OFX | PDF | IMAGE`.
- `ImportDocumentType` classifica o lote: `BANK_STATEMENT`, `PAYSLIP`, `CREDIT_CARD`,
  `FINANCING_VEHICLE`, `FINANCING_REAL_ESTATE`, `OTHER_EXPENSE`.
- `ImportBatch.metadata` guarda somente números, enums e slugs de categoria, validados por
  `importMetadataSchema` (Zod `strict`, incluindo o bloco estrito `scopeSummary` apenas numérico,
  recalculado no servidor). Nunca armazena texto livre, descrição, estabelecimento ou PII.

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

1. Validação Zod (nome, e-mail, senha forte, aceite dos termos).
2. Hash bcrypt custo 12.
3. Criação do usuário já verificada (a verificação por e-mail foi removida para eliminar custos).
4. Provisionamento das categorias, conta e dívida iniciais.
5. Geração de **10 códigos de recuperação** de uso único (`XXXXX-XXXXX`); somente os hashes SHA-256
   são gravados em `RecoveryCode`.
6. Sessão criada na hora. Antes de liberar o dashboard, a UI exibe um modal obrigatório com os 10
   códigos, botões **Copiar todos** / **Baixar .txt** e o checkbox de confirmação.

### Verificação de e-mail

- Não há bloqueio por e-mail não confirmado.
- O e-mail é usado apenas como identificador de login.
- A proteção compensatória recomendada é senha forte + 2FA TOTP + códigos de recuperação.

### Login

1. Rate limit por e-mail + IP (5 tentativas).
2. **Bloqueio temporário (UTC):** após 5 falhas, `lockedUntil = Date.now() + 15 min`. Enquanto o
   bloqueio está ativo, a API responde `429 ACCOUNT_LOCKED` **sem** validar a senha, **sem** somar
   novas falhas e **sem** estender a janela. Os minutos restantes são calculados com
   `Math.ceil((lockedUntil - now) / 60000)`.
3. **Expiração automática:** na primeira tentativa após `now >= lockedUntil`, o contador
   (`failedLoginAttempts`) é zerado e `lockedUntil` é limpo antes da validação da senha.
4. Verificação bcrypt.
5. Se 2FA ativo, exige TOTP válido **ou** um código de recuperação não utilizado.
6. Emite JWT HS256 com `sub`, `sv` (sessionVersion) e `jti`.
7. Cookie `cf_session`: `HttpOnly`, `Secure` em produção, `SameSite=Strict`, `maxAge` 15 dias.
8. Em caso de sucesso (login ou redefinição de senha), o contador de falhas e o bloqueio são
   zerados.

O endpoint de login aceita `totp` (6 dígitos) ou `recoveryCode`. Códigos de recuperação são
normalizados, comparados por SHA-256 com escopo do usuário e consumidos de forma atômica
(`usedAt`), impedindo reutilização. A UI de `/login` exibe a mensagem dinâmica devolvida pela API e
limpa alertas antigos ao reenviar o formulário.

### Recuperação de senha sem e-mail

O fluxo é 100% gratuito e não depende de `RESEND_API_KEY`. A tela `/recuperar-senha` oferece duas
abas:

1. **Código de recuperação** — e-mail + um dos 10 códigos gerados no cadastro + nova senha.
2. **App autenticador (2FA)** — e-mail + código TOTP de 6 dígitos + nova senha. Disponível apenas
   quando `twoFactorEnabled === true`.

O endpoint `POST /api/auth/reset-password` aplica `guardRequest` (CSRF), `Zod.strict()` e rate
limit de **5 tentativas / 15 min** por IP (com auto-reset da janela). Regras:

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
- Ativação exige código válido; desativação exige senha.
- O código TOTP também pode redefinir a senha em `/recuperar-senha`, com anti-replay por
  `totpLastUsedCounter`.
- Os **10 códigos de recuperação** são gerados no cadastro e são independentes do 2FA: ativar ou
  desativar o 2FA **não** os apaga.
- O painel `/configuracoes` exibe a quantidade restante e permite **Gerar novos códigos**, exigindo
  a senha atual. A regeneração invalida todos os códigos não utilizados e exibe os 10 novos uma
  única vez.

### Sessões e privacidade (LGPD)

- `POST /api/auth/logout-all` incrementa `sessionVersion`, invalidando todos os JWTs emitidos.
- `GET /api/account` exporta todos os dados do usuário em JSON (`Content-Disposition: attachment`).
- `DELETE /api/account` exige senha + confirmação literal `EXCLUIR` e remove a conta em cascata.
- O evento `privacy.account_deleted` é auditado antes da exclusão.

## 6. Segurança

### Cabeçalhos

Configurados em `next.config.mjs` e `src/middleware.ts`:

- `Content-Security-Policy` gerada por requisição com `nonce` e `strict-dynamic`; o middleware
  injeta o nonce no header da requisição para o Next propagar aos scripts inline.
- `Strict-Transport-Security` com `preload`.
- `X-Frame-Options: DENY`, `X-Content-Type-Options: nosniff`.
- `Referrer-Policy`, `Permissions-Policy`, `Cross-Origin-Opener-Policy`,
  `Cross-Origin-Resource-Policy` e `X-Permitted-Cross-Domain-Policies`.
- `Cache-Control: no-store` em `/api/*`.

### CSRF

- `SameSite=Strict` no cookie de sessão.
- `guardRequest` valida `Origin` contra a origem da requisição e `APP_URL` em todo método mutante.
- Requisições sem `Origin` são rejeitadas.

### XSS

- React escapa conteúdo por padrão.
- Markdown do manual é renderizado com `react-markdown` (sem `dangerouslySetInnerHTML`).
- Nenhum HTML arbitrário do usuário é injetado.

### IDOR

- `requireApiUser` resolve o usuário a partir da sessão.
- Repositório sempre filtra por `userId`.
- Atualizações e exclusões usam `where: { id, userId }`.

### Senhas

- bcrypt custo 12.
- Requisitos: 10+ caracteres, maiúscula, minúscula, número e símbolo.
- Histórico das 3 últimas.
- Rate limit e bloqueio temporário.

### Criptografia

- AES-256-GCM para segredos TOTP e notas sensíveis.
- Chave em `ENCRYPTION_KEY` (base64 de 32 bytes).
- IV aleatório por operação; tag de autenticação verificada.

### Auditoria

Eventos registrados em `AuditLog`:

- `auth.login_success`, `auth.login_failed`
- `auth.password_changed`, `auth.password_reset`, `auth.password_reset_failed`
- `auth.recovery_code_used`, `auth.logout_all`
- `security.2fa_enabled`, `security.2fa_disabled`, `security.recovery_codes_regenerated`
- `privacy.account_deleted`
- `import.confirmed`

IPs são armazenados como hash SHA-256 com sal do servidor. Logs de aplicação usam JSON
estruturado em `src/lib/logger.ts`, com redação automática de campos sensíveis.

## 7. Sanitização client-side

O motor em `src/lib/sanitizer.ts` aplica expressões regulares antes de qualquer envio.

| Dado | Estratégia |
| --- | --- |
| Homoglyphs | letras gregas/cirílicas e fullwidth de fontes bancárias → ASCII (`ΡIX` → `PIX`) |
| CPF | `\d{3}\.?\d{3}\.?\d{3}-?\d{2}` → `[CPF REMOVIDO]` |
| CNPJ | `\d{2}\.?\d{3}\.?\d{3}/?\d{4}-?\d{2}` → `[CNPJ REMOVIDO]` |
| Raiz de CNPJ de MEI | `MP*35463560` → `MP` (mantém o nome comercial) |
| Cartão | 13–19 dígitos com separadores → `[CARTAO REMOVIDO]` |
| Cartão mascarado | `4831.XXXX.XXXX.2688` e `**** 2688` → `[CARTAO REMOVIDO]` |
| Linha digitável / boleto | 44–48 dígitos ou linha formatada de 47 → `[BOLETO REMOVIDO]` |
| Agência/Conta | rótulos `ag`, `agência`, `conta`, `c/c` + dígitos → `[AGENCIA/CONTA REMOVIDA]` |
| IBAN | `[A-Z]{2}\d{2}[A-Z0-9]{11,30}` → `[IBAN REMOVIDO]` |
| Pix | e-mail, telefone, CPF/CNPJ e chave aleatória (UUID) → `[CHAVE_PIX_REMOVIDA]` |
| PIS/NIS/PASEP | `pis/nis/pasep` + `\d{3}\.?\d{5}\.?\d{2}-?\d` → `[PIS REMOVIDO]` |
| Matrícula | `matrícula`/`mat.` + identificador → `[MATRICULA REMOVIDA]` |
| Funcionário/titular | rótulo + nome capitalizado → `[NOME REMOVIDO]` |
| Titular dinâmico | nome completo detectado no cabeçalho (com ou sem rótulo) → `[TITULAR REMOVIDO]` em todas as ocorrências |
| Terceiros em Pix/TED | nomes de pessoas físicas → `[PESSOA REMOVIDA]`; empresas (`LTDA`, `S.A.`, `ME`, `EPP`, comércios) são preservadas |
| Endereço | logradouro + número → `[ENDERECO REMOVIDO]` |
| CEP/telefone | `\d{5}-?\d{3}` e `9?dddd-dddd` → `[CEP/TELEFONE REMOVIDO]` |
| Contrato | `contrato`, `apólice`, `protocolo` + identificador → `[IDENTIFICADOR REMOVIDO]` |

A ordem das regras importa: identificadores específicos (boleto, CPF, CNPJ, Pix/UUID, PIS, matrícula,
contrato) são aplicados **antes** da regra genérica de telefone, para que sequências longas não sejam
capturadas pelo padrão de telefone. O pipeline de documento também usa `redactDocumentText` (sem o
limite de 120 caracteres) antes de qualquer chamada externa.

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
  "metadata": {
    "bank": {
      "closingBalance": -1234.56,
      "overdraftLimit": 5000,
      "overdraftUsed": 1234.56,
      "recurringIncome": 6000,
      "extraIncome": 0,
      "pixTransfers": 6200,
      "autoDebits": 145.8,
      "insurance": 89.9,
      "subscriptions": 55.9,
      "overdraftInterest": 130,
      "iof": 2.5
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
`outstandingReported`). O schema `importMetadataSchema` é `.strict()` e rejeita campos extras.

O endpoint `/api/import` usa Zod `.strict()`: qualquer campo extra (arquivo, CPF, conta, nome) é
rejeitado. `metadata` é validado por `importMetadataSchema` — apenas números, enums e slugs, sem PII.
Cada linha sanitizada aceita `scope` opcional (compatível com `isReimbursable` legado em `EXPENSE`),
aplicado no servidor com as mesmas regras determinísticas de `INCOME`/`EXPENSE`/`REFUND`/`TRANSFER`
antes de gravar: `TRANSFER` é sempre neutro; `INCOME PROFESSIONAL` fica com `isReimbursable=false` e
status `NONE`; `EXPENSE PROFESSIONAL` entra como `PENDING`. O servidor recalcula o resumo agregado e
persiste em `metadata.scopeSummary` somente `personalCount`, `professionalCount`,
`personalExpenseTotal`, `professionalExpenseTotal` e `professionalIncomeTotal` (números; nunca texto
livre, descrição ou estabelecimento). O servidor re-sanitiza a descrição, recalcula o fingerprint e
aplica a reconciliação antes de gravar.

### Pipeline de importação (client-side)

```text
arquivo → parseDocument
        → (CSV/TSV | OFX | Excel SheetJS | PDF pdfjs espacial | OCR tesseract.js)
        → adaptador do tipo de documento (DocumentAdapter)
        → metadados numéricos agregados + lançamentos futuros separados
        → sanitização (titular, terceiros, homoglyphs, PII)
        → pré-visualização + reconciliação local + contratos
        → POST /api/import (payload limpo)
        → (opcional) POST /api/import/smart-parse para classificação por IA
```

- `src/lib/import/document.ts` orquestra extração + adaptador por `documentType`.
- `src/lib/import/adapters.ts` define o contrato `DocumentAdapter` (id, tipo, pistas e parser) e o
  registro extensível. Novos bancos/layouts entram como um novo adaptador.
- `src/lib/import/layout.ts` reconstrói PDFs por coordenadas (X/Y), detecta 1 ou 2 colunas —
  inclusive duas listas de lançamentos em faturas Itaú —, une transações quebradas em até 4 linhas,
  infere o ano de datas DD/MM pelo cabeçalho e separa lançamentos futuros/agendados.
- O extrator ignora resumo de fatura, vencimento, boleto/ficha de compensação, encargos, limites e
  linhas contendo apenas valores; lê o **limite total contratado** (não o disponível) em extratos e o
  **total desta fatura** (não o anterior) em cartões, incluindo CET mensal/anual.
- `syncEntitiesFromImport` também converte pagamentos de fatura já lançados no extrato em `TRANSFER`
  quando o valor coincide com a fatura importada, evitando duplicar a despesa.
- `src/lib/import/spreadsheet.ts` lê `.xlsx`, `.xls`, `.xlsm`, `.xlsb` e `.ods` via SheetJS, com
  múltiplas abas, datas seriais, valores `(100,00)`/`100,00-`/`D`/`C` e cabeçalho abaixo de resumos.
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
  anonimizado (`buildReimbursementCsv`).
- `src/lib/import/ocr.ts` usa `tesseract.js` (`por+eng`) para imagens e PDFs escaneados, 100% no
  navegador, com limite configurável (padrão: 12 páginas).
- `src/lib/import/smart-parse.ts` classifica o documento (`AI` ou `heuristic`) e devolve linhas
  estruturadas; a IA só recebe texto já sanitizado.
- `syncEntitiesFromImport` sincroniza conta, dívidas e recorrências a partir de `documentType` +
  `metadata` (saldo/limite do extrato, fatura do cartão, financiamento, consignado) e roda em
  transação no Prisma. Em seguida `rebuildMonthlySnapshots` recalcula os meses afetados.
- Após a importação, `revalidateFinancialPaths()` invalida `/dashboard`, `/parecer`, `/evolucao` e
  `/transacoes`; o wizard também limpa o cache SWR e faz `router.refresh()`.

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
  Regras aprendidas automaticamente (`MerchantRule`) continuam sendo gravadas apenas para `EXPENSE`.
- Os canais de importação (`/importar`) agrupam o seletor em lote em `optgroup` Entradas/Saídas e
  filtram o seletor de cada linha pelo tipo do lançamento.
- `CategoryMenu` recebe `transactionType` e exibe primeiro as categorias compatíveis (Entradas/Receitas
  no topo para `INCOME`; Saídas/Despesas no topo para `EXPENSE`), com o toggle discreto
  *"Mostrar categorias de saída"* / *"Mostrar categorias de entrada"* para revelar o outro grupo.
- O modal **Novo lançamento** (`/transacoes`) filtra o dropdown de categorias pelo tipo selecionado e
  limpa a categoria atual quando ela se torna incompatível ao alternar entre Receita e Despesa.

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

## 9. APIs

| Método | Rota | Descrição |
| --- | --- | --- |
| POST | `/api/auth/register` | Cria conta, provisiona dados, gera 10 códigos de recuperação e inicia sessão. |
| POST | `/api/auth/login` | Autentica e cria sessão (TOTP ou código de recuperação). |
| POST | `/api/auth/logout` | Encerra sessão. |
| POST | `/api/auth/logout-all` | Invalida todas as sessões do usuário. |
| GET | `/api/auth/session` | Estado da sessão e idade da senha. |
| POST | `/api/auth/reset-password` | Redefine com código de recuperação **ou** TOTP. |
| POST | `/api/auth/recovery-codes` | Regenera os 10 códigos (exige senha atual). |
| POST | `/api/auth/change-password` | Troca autenticada. |
| GET/POST | `/api/auth/2fa` | Status/contagem e `start`, `enable`, `disable`. |
| GET/DELETE | `/api/account` | Exportação (LGPD) e exclusão definitiva. |
| POST | `/api/account/reset-financial` | Zera os dados financeiros do usuário (senha + `ZERAR`) preservando conta, categorias e segurança. |
| GET/POST | `/api/transactions` | Lista e cria lançamentos (`scope?`, `isReimbursable?`, `memorizeScopeRule?`, `confirmReversePocket?`; Zod `.strict()`). |
| PATCH/DELETE | `/api/transactions/[id]` | Atualiza (inclui `scope?`, `isReimbursable?`, `memorizeScopeRule?`, `confirmReversePocket?`, `categoryId`, `memorizeRule?` e `type: "TRANSFER"` para conciliar pagamento de fatura com vínculo automático à `CreditCardStatement` e reconstrução dos snapshots; `PROFESSIONAL` `RECEIVED` → `PERSONAL` exige `confirmReversePocket: true` para estorno atômico do `RefundPocket`) e exclui. |
| PATCH | `/api/transactions/bulk-category` | Reclassifica vários lançamentos de uma vez (`transactionIds`, `categoryId`, `memorizeRules?`) com escopo por `userId`. |
| PATCH | `/api/transactions/bulk-scope` | Atualiza escopo Pessoal/Profissional em lote (`transactionIds`, `scope`, `memorizeRules?`, `confirmReversePocket?`; Zod `.strict()`), ignora `TRANSFER`, valida todos os IDs por `userId` sem atualização parcial, estorna o cofre atomicamente quando confirmado, grava regras distintas e audita `transaction.bulk_scope`. |
| POST | `/api/transactions/reconcile` | Saneamento retroativo idempotente (`reconcileExistingUserDuplicates`): converte pagamentos de fatura `EXPENSE` que casam com `CreditCardStatement` em `TRANSFER` vinculados e reconstrói os `MonthlySnapshot`; exige `guardRequest` + `requireApiUser`. |
| GET/POST | `/api/categories` | Lista (com provisionamento idempotente de `outros`/`outras-receitas` e backfill de keywords) e cria categorias (`name`, `kind` obrigatório `INCOME`/`EXPENSE`, `color?`, `keywords?`; 409 `DUPLICATE_CATEGORY` em duplicidade). |
| PATCH/DELETE | `/api/categories/[id]` | Edita nome/cor/palavras-chave preservando slug e tipo; exclui apenas categorias customizadas migrando transações e regras para `Outras Receitas` (INCOME) ou `Outros` (EXPENSE). |
| POST | `/api/import` | Recebe lote sanitizado multi-documento (`documentType`, `metadata` estrito com `scopeSummary` numérico, `contracts`, `rows` com `scope?` por linha) com reconciliação, normalização de escopo no servidor e persistência de dívidas; sem texto livre/PII em `ImportBatch.metadata`. |
| POST | `/api/import/smart-parse` | Classifica texto/linhas sanitizados (`BANK_STATEMENT`, `PAYSLIP`, `CREDIT_CARD`, financiamentos ou `OTHER_EXPENSE`) via Gemini 2.5 Flash ou heurística. |
| GET | `/api/refunds` | Cofre de reembolsos. |
| GET/POST | `/api/merchant-rules` | Regras de categorização. |
| GET | `/api/rates` | Câmbio USD/EUR. |
| GET | `/api/indicators` | Selic/CDI. |
| GET/POST | `/api/investments` | Motor de três fases + carteira de posições (lista e cadastro). |
| PATCH/DELETE | `/api/investments/[id]` | Atualiza ou remove uma posição da carteira. |
| GET | `/api/evolution` | Evolução mensal: série, comparações MoM/3m/12m, status e dicas. |
| GET | `/api/advisory` | Parecer do consultor: diagnóstico, vazamentos, plano de dívidas e investimentos. |
| GET | `/api/health` | Saúde e modo de operação. |

Todas as rotas mutantes usam `guardRequest` (CSRF) e `requireApiUser` (autenticação + escopo).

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
  60, 75, 90, 105, 120, 135, 150, 165, 180) e `?view=current|card|work|payslip`. O padrão é o mês
  corrente (1º ao último dia) na aba **Conta corrente**.
- A barra interna de painéis (`BankPeriodFilter`) oferece **Conta corrente**, **Cartão de crédito**,
  **Despesas de trabalho** e **Holerite**, preservando o período ativo (`?month=YYYY-MM`, `?range` ou
  `?days`) ao alternar de aba.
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
- **Conta corrente:** cards de saldo atualizado do banco (ou saldo histórico do mês com selo e variação
  MoM quando retroativo), cheque especial utilizado, limite disponível (com total contratado), total de
  entradas e total de saídas (com A Receber de reembolsos do período no rodapé); tabela detalhada com
  filtros **Todas | Conta Corrente (Extrato) | Cartão de Crédito | Transferências Conciliadas**, filtro
  Todas/Entradas/Saídas, busca, badges de tipo/conciliação e totalizadores.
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

- **Extrato:** atualiza `Account.balance` e `Account.overdraftLimit` (com utilizado/disponível) e faz
  upsert de `RecurringExpense` (seguros, assinaturas, débitos automáticos e doações). Calcula
  `totalIncome`/`totalExpenses` e ignora saldo diário e lançamentos futuros.
- **Holerite (estruturado):** `importPayslip` persiste `Payslip`, `PayslipItem` e `PayslipLoan` por
  `(userId, referenceMonth, kind)`. Um definitivo substitui o provisório apagando e recriando os
  lançamentos vinculados (`Transaction.payslipId`) sem duplicar; um provisório posterior é ignorado.
  Cada rubrica vira `Transaction` na **data de pagamento** (`INCOME`/`salario` para vencimentos,
  `EXPENSE` para descontos efetivos, `TRANSFER` para adiantamento quinzenal/salarial/13º — sempre
  `TRANSFER`, nunca `EXPENSE`), sempre com `paymentMethod=PAYROLL`.
  Os consignados são controlados por `Debt.externalRef = contractRef`: contratos ativos não listados
  na nova folha mensal são encerrados/refinanciados (`isActive=false`) e o `Valor devedor 0,00` nunca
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

A recuperação de senha não usa serviço externo de e-mail: os códigos de recuperação e o TOTP são
validados localmente, sem custo por mensagem.

Chamadas usam `fetch` com `cache: "no-store"` e timeout. O campo `source` indica a origem do dado.

## 12. Variáveis de ambiente

```env
DATABASE_URL=postgresql://...
AUTH_SECRET=...            # >= 32 bytes
ENCRYPTION_KEY=...         # base64 de 32 bytes
NEXT_PUBLIC_APP_URL=https://myplanejafinance.vercel.app
DEMO_MODE=false
UPSTASH_REDIS_REST_URL=    # opcional para rate limit distribuído
UPSTASH_REDIS_REST_TOKEN=
GEMINI_API_KEY=            # opcional: classificação por Gemini 2.5 Flash
```

`assertProductionSecrets()` impede o boot em produção sem `AUTH_SECRET` e `ENCRYPTION_KEY`.
Sem `DATABASE_URL`, a aplicação só inicia com `DEMO_MODE=true` (dados em memória).
Sem `GEMINI_API_KEY`, o `smart-parse` usa o classificador heurístico universal (sem chamadas externas).

## 13. Deploy

### Vercel

1. Importe o repositório `jssjesus89/myplanejafinance`.
2. Configure as variáveis de ambiente (`AUTH_SECRET`, `ENCRYPTION_KEY`,
   `NEXT_PUBLIC_APP_URL=https://myplanejafinance.vercel.app`).
3. Provisione PostgreSQL (Neon via Marketplace da Vercel) e mantenha `DEMO_MODE=false`.
4. Build command: `npm run build`.
5. Aplique as migrações: `npm run db:deploy` (job separado ou local).
6. O seed é opcional e cria apenas dados fictícios (`npm run db:seed`, exige `SEED_PASSWORD` forte).

`vercel.json` define região, headers e função de health.

### Domínio e HTTPS

Não é necessário registrar domínio no Registro.br. A URL `https://myplanejafinance.vercel.app` é o
endereço oficial: a Vercel já emite e renova o certificado TLS automaticamente.

- Configure `NEXT_PUBLIC_APP_URL=https://myplanejafinance.vercel.app` para links e validação de `Origin`.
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

Os workflows em `docs/ci/` permanecem como **checks opcionais** (typecheck, testes, build, audit e
Playwright). Eles não são necessários para o deploy automático e podem ser ativados copiando para
`.github/workflows/` com um token que tenha o escopo `workflow`.

## 14. Testes e qualidade

- `npm run typecheck` — TypeScript estrito.
- `npm test` — testes unitários com Vitest (sanitizador, importadores, reconciliação, classificador,
  parecer, evolução mensal, reset financeiro, investimentos, categorizador, motor financeiro,
  bloqueio de login e recuperação de senha).
- `npm run test:watch` — Vitest em modo watch.
- `npm run build` — build de produção.
- `npm run test:e2e` — Playwright E2E (login, proteção de rotas, importação multi-documento, parecer,
  evolução mensal, investimentos, reset financeiro, CSRF, cadastro com códigos de recuperação, reset
  por código/TOTP, ciclo 2FA e páginas legais).
- `npm run lint` — **pendente**: `next lint` está depreciado e exige configuração interativa. A
  migração para ESLint CLI (`eslint.config.mjs`) está no roadmap; até lá, não é gate obrigatório.

### Vitest

```bash
npm test
```

A suíte cobre 234 casos em `tests/` (28 arquivos), incluindo paridade de dicionários i18n, detecção/normalização de locale, categorias padrão x customizadas, métodos de pagamento, códigos de erro de API, `labor-law` bilíngue, matriz de `resolveAmountTone`, renderização SSR de `<AmountValue />` em pt-BR/en-US, schemas bilíngues e `PATCH /api/account/locale` (CSRF, auth, `Zod.strict`, persistência e cookie): remoção de
CPF/CNPJ/cartão/conta/endereço/PIS/matrícula/contrato/chave Pix aleatória, cartão mascarado, linha
digitável de boleto, raiz de CNPJ de MEI, homoglyphs, titular dinâmico sem rótulo e terceiros em
Pix/TED, preservação de descrições comerciais, parsers de extrato/holerite/fatura/financiamento/outras
despesas, reconstrução espacial de PDFs (1 e 2 colunas, linhas quebradas, saldo diário, datas DD/MM
com inferência de ano, lançamentos futuros), leitura de Excel multi-abas (`.xlsx`/`.xls`, datas
seriais), classificação heurística multi-instituição, reconciliação anti-duplicidade, classificador
N1-N4 com spread vs. CDI e Avalanche, geração do parecer com e sem metadados importados, persistência
e atualização de contratos em `Debt`, evolução mensal (série, deltas, status, exclusão de
TRANSFER/REFUND/futuros e dicas), patrimônio com investimentos, proteção contra divisão por zero, reset
financeiro (escopo, idempotência e preservação de categorias/conta), filtros de período (mês atual,
último mês e janelas de 15 a 180 dias), ciclo de fatura de cartão, layouts reais de fatura em duas
colunas e ruído de boleto/resumo, sincronização de conta/dívidas/recorrências após importação,
reconciliação de pagamento de fatura, CRUD de investimentos, categorização por
palavra-chave/regra/fallback, reembolso fora da RMSP, métricas do dashboard, parsing de valores, os 7
holerites reais (Jul–Dez/2026 + Férias Jan/2027: vencimentos, PLR, férias/1/3/abono, INSS/IRRF,
adiantamento `TRANSFER`, exclusão de `BASE / OUTROS`, FGTS informativo, provisório → definitivo,
competência x data de caixa, reparo de mojibake CP850, dicionário legal trabalhista, saldo de
consignado preservado com `Valor devedor 0,00` e transição de contratos 908 → 341), reconciliação de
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

A suíte sobe o app em modo demo na porta `3100` (`DEMO_MODE=true`). Em CI, o workflow instala o
Chromium e publica o relatório em caso de falha. Os testes cobrem o cadastro com confirmação dos 10
códigos, a recuperação de senha por código e por TOTP, o ciclo completo de 2FA (start, enable, TOTP,
código de recuperação, reutilização e disable), a importação multi-documento (lote com metadata, rejeição
de texto livre, wizard e seleção de tipo), a sincronização de conta/dívidas e o Dashboard saindo de
`R$ 0,00` após extrato + cartão + financiamento, o seletor de mês, o parecer (quatro seções, exportação
e API), a evolução mensal (página, API e estado vazio), a carteira de investimentos
(criar/atualizar/remover), o reset financeiro (senha + `ZERAR`, preservação da conta e estado vazio) e
o acesso às páginas `/termos` e `/privacidade`. Os 39 testes E2E incluem também o seletor de idioma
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

## 15. Observabilidade

- `/api/health` retorna status, modo (demo/produção) e versão.
- `src/lib/logger.ts` centraliza logs JSON com redação de campos sensíveis.
- `global-error.tsx` registra erros de UI com `digest`, sem dados financeiros.
- Alertas sugeridos: falhas de login, erros 5xx, latência de APIs externas.

## 16. Roadmap técnico

- Adicionar WebAuthn/passkeys.
- OpenTelemetry + Sentry.
- Suporte a múltiplas moedas e cartões.
- Integração Open Finance para importação automática.
- Banco gerenciado (Neon/Supabase) com migrações versionadas.

## 17. Limitações conhecidas

- O OCR é executado no navegador e depende da qualidade da imagem; PDFs escaneados usam as 12
  primeiras páginas por padrão (configurável no wizard).
- A reconstrução espacial cobre a maioria dos layouts de 1 e 2 colunas, mas PDFs com tabelas muito
  irregulares podem exigir revisão manual.
- O parser de financiamento depende de rótulos textuais reconhecíveis no contrato.
- A classificação por IA depende de `GEMINI_API_KEY`; sem ela o fallback heurístico é usado.
- Cotações e indicadores dependem de APIs públicas.
- O modo demo não persiste dados.
- Seed usa dados anonimizados de referência; não representa uma pessoa real.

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
<!-- END GENERATED -->
