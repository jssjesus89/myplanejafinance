/**
 * Docs-as-Code — gera a referência técnica a partir do código-fonte.
 *
 *   npm run docs:generate
 *
 * Fontes:
 *  - src/lib/constants.ts (categorias, valores de referência, políticas)
 *  - prisma/schema.prisma (modelos)
 *
 * Saídas:
 *  - docs/REFERENCE.md
 *  - bloco gerado em docs/TECHNICAL_DOCS.md
 */
import { readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import {
  DEFAULT_CATEGORIES,
  EMAIL_TOKEN_TTL_HOURS,
  LOGIN_LOCK_MINUTES,
  MAX_LOGIN_ATTEMPTS,
  MONTHLY_REFERENCE,
  PASSWORD_HISTORY_SIZE,
  PASSWORD_MAX_AGE_DAYS,
} from "../src/lib/constants";
import { getSessionMaxAgeHours } from "../src/lib/auth/session-policy";

const root = process.cwd();
const docsDir = path.join(root, "docs");

const brl = (value: number) =>
  new Intl.NumberFormat("pt-BR", { style: "currency", currency: "BRL" }).format(value);
const percent = (value: number, digits = 2) =>
  new Intl.NumberFormat("pt-BR", {
    style: "percent",
    minimumFractionDigits: digits,
    maximumFractionDigits: digits,
  }).format(value);

function categoriesTable() {
  const lines = [
    "| Categoria | Slug | Tipo | Cor |",
    "| --- | --- | --- | --- |",
    ...DEFAULT_CATEGORIES.map(
      (category) => `| ${category.name} | \`${category.slug}\` | ${category.kind ?? "EXPENSE"} | \`${category.color}\` |`,
    ),
  ];
  return lines.join("\n");
}

function referenceTable() {
  const rows: [string, string, string][] = [
    ["Salário líquido", brl(MONTHLY_REFERENCE.salary), "Receita mensal de referência"],
    ["Adiantamento salarial", brl(MONTHLY_REFERENCE.biweeklyAdvance), "Receita quinzenal"],
    ["Cheque especial (saldo)", brl(MONTHLY_REFERENCE.overdraftBalance), "Saldo devedor da conta"],
    ["Limite do cheque especial", brl(MONTHLY_REFERENCE.overdraftLimit), "Crédito disponível"],
    ["Cheque especial (taxa)", percent(MONTHLY_REFERENCE.overdraftMonthlyRate), "Ao mês"],
    ["Parcela do veículo", brl(MONTHLY_REFERENCE.vehicleInstallment), "Financiamento"],
    ["Taxa do veículo", percent(MONTHLY_REFERENCE.vehicleRate), "Ao mês"],
    ["Taxa anual do veículo", percent(MONTHLY_REFERENCE.vehicleRateAnnual), "Ao ano"],
    ["Parcelas pagas", `${MONTHLY_REFERENCE.vehiclePaid}/${MONTHLY_REFERENCE.vehicleTotal}`, "Financiamento do veículo"],
    ["Quitação do veículo", brl(MONTHLY_REFERENCE.vehiclePayoff), "Saldo para quitar hoje"],
    ["Veículo em dia", brl(MONTHLY_REFERENCE.vehicleOnTime), "Saldo mantendo as parcelas"],
    ["Consignado (mín.)", brl(MONTHLY_REFERENCE.payrollMin), "Saldo devedor mínimo"],
    ["Consignado (máx.)", brl(MONTHLY_REFERENCE.payrollMax), "Saldo devedor máximo"],
    ["Fatura do cartão", brl(MONTHLY_REFERENCE.cardInvoice), "Fatura atual"],
    ["Parcelas futuras", brl(MONTHLY_REFERENCE.futureInstallments), "Compromisso futuro"],
    ["Seguros", brl(MONTHLY_REFERENCE.insurance), "Recorrente mensal"],
    ["Doações", brl(MONTHLY_REFERENCE.donations), "Recorrente mensal"],
  ];

  return [
    "| Item | Valor | Observação |",
    "| --- | --- | --- |",
    ...rows.map(([label, value, note]) => `| ${label} | ${value} | ${note} |`),
  ].join("\n");
}

function policiesTable() {
  const rows: [string, string][] = [
    [
      "Duração da sessão",
      `${getSessionMaxAgeHours()} horas (padrão; configurável por SESSION_MAX_AGE_HOURS entre 1 e 168)`,
    ],
    ["Validade da senha", `${PASSWORD_MAX_AGE_DAYS} dias`],
    ["Histórico de senhas", `${PASSWORD_HISTORY_SIZE} últimas`],
    ["Tentativas de login", `${MAX_LOGIN_ATTEMPTS} por (e-mail + dispositivo/IP) antes do bloqueio`],
    [
      "Bloqueio temporário",
      `${LOGIN_LOCK_MINUTES} minutos por (e-mail normalizado + ipHash), sem estender a janela; \`lockedUntil\` corrompido limitado ao hard cap UTC (\`LOGIN_HARD_CAP_MS\`)`,
    ],
    ["Freio secundário global", "15 falhas/60 min por conta → Turnstile (se configurado) ou backoff de 5 min"],
    [
      "Rate limit distribuído",
      "Upstash Redis obrigatório em produção (fail-closed) com `EVAL` atômico no endpoint raiz e auto-cura de chave sem TTL (`PTTL=-1`); indisponibilidade do backend → `503 SERVICE_UNAVAILABLE` (nunca `429`); fallback em memória só em dev/test/E2E local",
    ],
    ["Reset de senha", "5 tentativas/15 min por IP + 5 tentativas/60 min por e-mail normalizado; sucesso zera contadores"],
    ["Proteção anti-bot", "Cloudflare Turnstile opcional (CAPTCHA_FAILED quando configurado)"],
    ["Códigos de recuperação", "10 de uso único gerados no cadastro"],
    ["Validade de tokens de e-mail (legado)", `${EMAIL_TOKEN_TTL_HOURS} horas`],
    ["Hash de senha", "bcrypt custo 12"],
    ["Criptografia de campos", "AES-256-GCM"],
    [
      "Cookie de sessão",
      "`__Host-cf_session` (HttpOnly, Secure, SameSite=Strict, Path=/, sem Domain) em produção; fallback `cf_session` local",
    ],
    ["CSRF", "Origin obrigatório + `Sec-Fetch-Site` (`same-origin`/`none`); `APP_URL`/`NEXT_PUBLIC_APP_URL` unificados"],
    ["Limites de payload", "Importação: 2 MB / 5.000 linhas; smart-parse: 32 KB / 500 linhas; bulk: 500 IDs"],
    [
      "Sanitização client-side",
      "Teto de 500.000 caracteres; CPF/CNPJ (inclusive CNPJ alfanumérico `12.ABC.345/01DE-35`) mascarados, conta CAIXA/multibanco e titular truncado; rubricas de holerite e linhas do smart-parse sanitizadas antes do envio/persistência; anti-ReDoS (< 200 ms em 50 KB); CSV de reembolso imune a Formula Injection (CWE-1236)",
    ],
    [
      "Extratos bancários (multi-banco)",
      "Arquitetura em 4 camadas: adaptadores dedicados (Itaú Uniclass e CAIXA \"Extrato por período\"), catálogo declarativo de 17 perfis (COMPE/ISPB), fallback heurístico universal e smart-parse sanitizado + mapeamento manual; parsing monetário central em `src/lib/money.ts` (BigInt/centavos, rejeita espaços internos e formatos malformados); CAIXA confere saldo corrente linha a linha e só repara valor sem vírgula quando os dígitos coincidem com a movimentação implícita (`538 D` + saldos → `5,38 D`), marcando `balanceVerified=false` + warnings quando não há reparo seguro; checksum global `Saldo Inicial + Entradas − Saídas ≈ Saldo Final` (tolerância R$ 0,02); arquivo bruto nunca sai do navegador",
    ],
    [
      "Parsing monetário e datas civis",
      "Fonte única `src/lib/money.ts` (wrappers `parseAmount`/`parseSignedAmount`/`parseRate`); aceita BRL (`1.234,56`), OFX/Excel com ponto decimal de 1–2 casas (`25.5` → 25,50), sufixos C/D colados; rejeita `5 38 D`, separadores malformados e datas inexistentes (`31/02`); datas civis persistidas ao meio-dia UTC (`T12:00:00.000Z`), comparações de futuro/período por dia em `America/Sao_Paulo` e `addMonths` com clamp de fim de mês",
    ],
    [
      "Segredos, reautenticação e auditoria",
      "`assertProductionSecrets` exige `AUTH_SECRET`/`ENCRYPTION_KEY` (base64 32 bytes)/`ACCOUNT_HASH_PEPPER`/`IP_HASH_SALT` (>= 32 bytes) sem placeholders conhecidos; `hashIp` sem fallback fixo em produção; 2FA `start` recusa conta já ativa (`409 TWO_FACTOR_ALREADY_ENABLED`); `change-password`, exclusão de conta, 2FA, cofre e lotes têm rate limit Upstash fail-closed; bypass E2E restrito a `ALLOW_LOCAL_DEMO_MODE=true` fora da Vercel; `AuditLog` grava apenas flags/contadores (nunca valores individuais, descrições ou PII)",
    ],
    [
      "Multi-conta anonimizada",
      "`Account` 1:N por usuário com `displayAlias` neutro (`Conta 01`, `Conta 02`...), `sortOrder`, `isActive`, `openingBalance`, `lastStatementDate`, `lastBalanceVerified`, `accountFingerprintHash` e `fingerprintKeyVersion`; `Transaction.accountId`/`transferGroupId` e `ImportBatch.accountId`; nenhum nome/COMPE/ISPB/logotipo/cor de instituição é persistido, exibido ou exportado",
    ],
    [
      "Pseudonimização de conta (HMAC)",
      "`HMAC-SHA256(ACCOUNT_HASH_PEPPER, userId + ':' + normalizedKey)` com pepper secreto de servidor `ACCOUNT_HASH_PEPPER` >= 32 bytes obrigatório em produção (fail-closed; nunca SHA-256 simples de código de banco); token efêmero de correspondência (perfil + 4 últimos dígitos) usado só em memória no servidor e nunca persistido/logado",
    ],
    [
      "Persistência de extrato por conta",
      "`balance`, `openingBalance`, `lastStatementDate` e `lastBalanceVerified` atualizados somente na conta alvo; importação retroativa (data de corte mais antiga) não sobrescreve saldo/data atuais; `Account.overdraftLimit` só é sobrescrito quando o extrato informa limite explícito positivo (ausente preserva o valor existente)",
    ],
    [
      "Consolidação de saldos e cheque especial",
      "Saldo consolidado = Σ saldo das contas ativas; saldos positivos = Σ saldo > 0; uso total de cheque especial = Σ |saldo| com saldo < 0 (nunca abate saldo positivo de outra conta); limite total = Σ limites > 0; limite disponível total = Σ max(0, limite + min(0, saldo)) por conta; alerta âmbar quando datas de corte divergem (> 3 dias ou meses distintos)",
    ],
    [
      "Reconciliação entre contas próprias",
      "`reconcileCrossAccountTransfers(userId, options?)` pareia PIX/TED_DOC entre contas próprias **distintas** (`accountId` não vazio e diferente — mesma conta/extrato ou contas ausentes nunca casam) com valor exato (tolerância R$ 0,00) e data ±1 dia; correspondência única converte ambas as pontas em `TRANSFER` com o mesmo `transferGroupId`, badge \"Transferência entre contas próprias\" e reconstrói `MonthlySnapshot`; respeita `manualTypeOverride` nas execuções automáticas e pode reconverter no `POST /api/transactions/reconcile` explícito",
    ],
    [
      "Edição do tipo de lançamento",
      "`PATCH /api/transactions/[id]` aceita `INCOME`/`EXPENSE`/`REFUND`/`TRANSFER` (Zod `.strict()`, manual ou importado) com isolamento `Category.kind` (fallback automático `outras-receitas`/`outros`; categoria explícita incompatível → `422 CATEGORY_KIND_MISMATCH`), `TRANSFER` neutro, `INCOME` nunca `PENDING`, `EXPENSE` profissional `PENDING`; desvinculação de conciliações (`transferGroupId`/`statementId`/`payslipId`/nota salarial) exige `confirmUnlink: true` (`409 CONFIRM_UNLINK_REQUIRED` + `unlinkContext`) e restaura atomicamente a ponta oposta do par; `EXPENSE` `PROFESSIONAL` `RECEIVED` exige `confirmReversePocket: true` (`409 CONFIRM_REVERSE_POCKET_REQUIRED`) com estorno atômico `GREATEST(0, balance - amount)`; recalcula `MonthlySnapshot` e audita `transaction.update` só com flags/contadores",
    ],
    [
      "Override manual do tipo",
      "`Transaction.manualTypeOverride Boolean @default(false)` (migração idempotente `20261224010000_transaction_manual_type_override`) gravado quando o `PATCH` altera o tipo; reconciliações automáticas (`reconcileCrossAccountTransfers`, `reconcilePayslipBankTransactions`, `reconcileExistingUserDuplicates`) e a substituição assistida do diff (`preservesManualType`) respeitam o override e nunca revertem tipo/curadoria; somente `POST /api/transactions/reconcile` (`respectManualOverride: false`) reconverte explicitamente",
    ],
    [
      "Override manual de valor",
      "`Transaction.manualAmountOverride Boolean @default(false)` (migração idempotente `20261227000000_transaction_manual_amount_override`) gravado automaticamente quando o `PATCH /api/transactions/[id]` altera `amount` de lançamento importado (`source !== \"MANUAL\"`), sem possibilidade de supressão por `manualAmountOverride: false`; o parâmetro explícito `manualAmountOverride` marca/desmarca sem alterar o valor (limpeza só é aceita sem mudança de valor) e lançamentos `MANUAL` nunca recebem o indicador; alterações de valor/data recomputam `cleanFingerprint`, reconstroem `MonthlySnapshot` (incluindo o mês de origem esvaziado) e auditam `transaction.update` só com `amountChanged`/`manualAmountOverride` booleanos (sem valores/descrição); `replaceImportedTransaction` limpa o indicador quando o valor do documento muda e preserva quando o valor não muda; diff expõe `preservesManualAmount`, duplicidades priorizam o candidato com valor ajustado manualmente e o selo \"Valor ajustado manualmente\" + alerta no modal aparecem em `/transacoes`, dashboard, drill-down, revisão de duplicidades e diff (pt-BR/en-US)",
    ],
    [
      "Estúdio BI & 3D",
      "Grade dinâmica (`react-grid-layout` 3.1.0 com `useContainerWidth`/`GridLayout`, `validateLayoutInput`, edição travada por padrão, redimensionamento por mouse e teclado, galeria e Modo de Foco), filtros cruzados com URL `bi_*` e `Zod.strict()`, motor puro em centavos `BigInt` (`src/lib/bi/engine.ts`; TRANSFER/REFUND neutros, Waterfall fechando em centavos, Pivot `@tanstack/react-table` 9.3.8, decomposição, Small Multiples, What-If com `simulateAvalanche`, Q&A local determinístico sem IA), gráficos 3D WebGL com `three` 0.188.0 + `@react-three/fiber` 9.8.2 + `@react-three/drei` 10.7.9 carregados via `next/dynamic(ssr:false)` (`frameloop=demand`, presets de câmera, toggle 3D/2D/Tabela, fallback 2D sem WebGL/contextlost, `dispose` explícito, Modo Discreto substitui a cena por painel mascarado e Base-100 normaliza no servidor); modelos `BiWorkspace`/`BiBookmark` (migração `20261228000000_bi_workspaces_bookmarks`) e rotas `/api/bi/workspaces` e `/api/bi/bookmarks` (CSRF, auth, rate limit, 64 KB, anti-IDOR, auditoria sem nomes/filtros/valores; apenas layout x/y/w/h, widgets visíveis, chaves de filtro validadas e preset de câmera); exportação CSV CWE-1236, PNG local e impressão auditadas; zero CDNs/LLMs/texturas externas e CSP preservada (`wasm-unsafe-eval`, sem `unsafe-eval` em produção; `echarts`/`plotly` não instalados)",
    ],
    [
      "Metadados e legado de importação",
      "`ImportBatch.metadata.bank` fechado por Zod `.strict()` com `{ accountId, balanceVerified, openingBalance, parserLayer: DEDICATED|PROFILE|GENERIC|SMART_PARSE|MANUAL }` e agregados numéricos (sem `adapterId`/`profileId`/`bankCode`); `npm run import:clean-metadata` remove identificadores legados de forma idempotente e DTOs de leitura/exportação redigem esses campos",
    ],
    [
      "Detecção de documento já importado (diff)",
      "`contentHash` SHA-256 hex (64 caracteres) calculado no navegador via WebCrypto sobre os bytes locais (ou texto normalizado NFC/LF), opcional em `ImportBatch` com índice `(userId, documentType, contentHash)` (migração idempotente `20261224000000_import_diff_detection`); lookup por `(userId, documentType, contentHash)` e, em `BANK_STATEMENT`, também por `accountId`; motor puro `src/lib/import/diff.ts` com pareamento determinístico 1-para-1 (`UNCHANGED`/`DIFF_FOUND`/`NEW`; `NEW_DOCUMENT`/`IDENTICAL_DOCUMENT`/`DOCUMENT_WITH_DIFFS`) para todos os `ImportDocumentType`; `POST /api/import/preview-diff` read-only com rate limit 30/5 min por usuário, 2 MB/5.000 linhas e zero PII/`userId`/`externalRef`/nome de banco; nunca envia arquivo bruto ou nome do arquivo",
    ],
    [
      "Substituição assistida de lançamentos",
      "`POST /api/import` retrocompatível com `contentHash`, `resolutions` (`KEEP_EXISTING` padrão, `REPLACE` ou `CREATE_NEW`), `expectedUpdatedAt` (optimistic locking → `409 IMPORT_CONFLICT`), `overwriteManualFields` e `confirmReversePocket` em Zod `.strict()`; `REPLACE` atômico (`SELECT ... FOR UPDATE`) preserva categoria/`MerchantRule`/escopo/status de reembolso/conciliação, exige confirmação e ajuste atômico `GREATEST(0, balance - delta)` do `RefundPocket` em despesa `PROFESSIONAL RECEIVED` (`409 CONFIRM_REVERSE_POCKET_REQUIRED`) e bloqueia provisório sobre definitivo (`409 PROVISIONAL_BLOCKED`); `replaceDocumentMetadata` controla o cabeçalho (campos nulos/ausentes nunca sobrescrevem; `overdraftLimit` preservado; retroatividade mantida); `manualAmountOverride` é limpo quando o valor do documento muda e preservado quando o valor não muda; auditoria `import.confirmed` só com `{ documentAlreadyImported, skippedIdenticalCount, replacedCount, keptCount, createdCount, replacedMetadata }`",
    ],
    [
      "Integridade da importação (P0 28/12/2026)",
      "Reconstrução geométrica de PDF em `layout.ts` (`joinRow` por gap real: kerning `max(0,75pt, 0,18×altura)` concatena sem espaço, fallback de largura por altura/texto, normalização de datas `04 /09`, divisa de 2 colunas em `minX−2`); parser monetário estrito (`auditRowAnomalies`: resíduos `,XX`/`R$`/dígitos adjacentes e ausência de `,XX` emitem `amountSuspect`/`needsReview`/`parseWarnings`, sem fallback silencioso para inteiro em `CREDIT_CARD`; `BANK_STATEMENT` também sinaliza); `skippedLines` local apenas em memória com motivos (`DATA_SEM_VALOR`, `VALOR_INVALIDO`, `POSSIVEL_NOISE`, `LINHA_INCOMPLETA`, `DATA_INVALIDA`, `LIMITE_EXCEDIDO`) e card expansível sanitizado; prova de fechamento de fatura em centavos `BigInt` (`credit-card-reconciliation.ts`: `(Σ EXPENSE − Σ REFUND + encargos declarados) − declaredInvoiceTotal`, tolerância máxima de 1 centavo com clamp, `RECONCILED`/`MISMATCH`/`UNVERIFIABLE`, encargos nunca residuais); edição inline de valor via `tryParseMoney` (positivo, até R$ 1.000.000,00, centavos exatos) e de tipo (`INCOME`/`EXPENSE`/`REFUND`/`TRANSFER`) com categoria compatível por `type-change.ts`, fallback e selos/restauração; `manualAmountOverride`/`manualTypeOverride` persistidos em demo/Prisma e respeitados no `POST /api/import` (override manual ignora reconciliação automática) e `preview-diff`; payload Zod `.strict()` só com flags booleanas e `amount` numérico estrito (diagnósticos locais nunca serializados); fail-closed bloqueia valor suspeito/erro/linhas ignoradas suspeitas/divergência > R$ 0,01 até correção ou checkbox consciente; Modo Discreto mascara valores, avisos, trechos, input e prova; auditoria `import.confirmed` só com contadores anônimos",
    ],
    ["Dependências client-side", "SheetJS 0.20.3 (tarball oficial), `pdfjs-dist` com `isEvalSupported: false`, OCR self-hosted em `/ocr/`"],
    ["Modo demonstração", "Fail-closed: `DEMO_MODE=true` proibido em `VERCEL_ENV=production`"],
    [
      "Privacidade visual",
      "Modo Discreto (Ctrl/Cmd+Shift+H + auto-blur por aba/foco/inatividade 3 min) com `privacy.formatMoney`/`formatCompactMoney` aplicado a todos os painéis, tabelas, gráficos, tooltips, relatórios e pré-visualizações (inclusive componentes antes server-side convertidos para client components mascarados); Modo Índice Base 100 normalizado no servidor",
    ],
    [
      "DTOs de visualização",
      "`chart-dtos.ts` com Zod `.strict()`, rótulos sanitizados, sem PII/userId/entidades Prisma no RSC",
    ],
    [
      "Endpoints de insights",
      "`GET /api/insights/charts` (60 req/min, `Cache-Control: private, no-store`, `Vary: Cookie`) e `POST /api/insights/export-audit` (`privacy.report_exported`)",
    ],
    [
      "Exportações de gráficos",
      "CSV anti Formula Injection (`CWE-1236`), SVG sem `<script>`/`<foreignObject>`/`on*`, PNG via SVG sanitizado, watermark Base 100 e selo de impressão",
    ],
    [
      "PWA instalável",
      "`/manifest.webmanifest` nativo (`display: standalone`), ícones opacos `any`/`maskable` 192/512 + `apple-icon.png` 180×180, `public/sw.js` sem cache de `/api/*`/`?_rsc=`/páginas autenticadas, `/offline` estática e `CLEAR_ALL_CACHES` no logout",
    ],
  ];
  return ["| Política | Valor |", "| --- | --- |", ...rows.map(([k, v]) => `| ${k} | ${v} |`)].join("\n");
}

async function prismaModels() {
  const schema = await readFile(path.join(root, "prisma", "schema.prisma"), "utf8");
  const models = Array.from(schema.matchAll(/^model\s+(\w+)\s*\{/gm)).map((match) => match[1]);
  const enums = Array.from(schema.matchAll(/^enum\s+(\w+)\s*\{/gm)).map((match) => match[1]);
  return { models, enums };
}

async function main() {
  const { models, enums } = await prismaModels();
  const generatedAt = new Date().toISOString().slice(0, 10);

  const generated = [
    `<!-- Gerado automaticamente por scripts/generate-docs.ts em ${generatedAt}. -->`,
    "",
    "### Categorias padrão",
    "",
    categoriesTable(),
    "",
    "### Valores financeiros de referência (seed anonimizado)",
    "",
    referenceTable(),
    "",
    "### Políticas de segurança",
    "",
    policiesTable(),
    "",
    "### Modelos do banco",
    "",
    `Modelos: ${models.map((model) => `\`${model}\``).join(", ")}.`,
    "",
    `Enums: ${enums.map((item) => `\`${item}\``).join(", ")}.`,
    "",
  ].join("\n");

  const reference = [
    "# Referência gerada",
    "",
    "> Não edite este arquivo. Ele é produzido por `npm run docs:generate`.",
    "",
    "## Sumário",
    "",
    "- [Categorias padrão](#categorias-padrão)",
    "- [Valores financeiros de referência](#valores-financeiros-de-referência-seed-anonimizado)",
    "- [Políticas de segurança](#políticas-de-segurança)",
    "- [Modelos do banco](#modelos-do-banco)",
    "",
    generated.replace(/^<!--.*-->\n\n/, ""),
  ].join("\n");

  await writeFile(path.join(docsDir, "REFERENCE.md"), reference, "utf8");

  const technicalPath = path.join(docsDir, "TECHNICAL_DOCS.md");
  const technical = await readFile(technicalPath, "utf8");
  // Marcadores em linha própria (o texto explicativo no topo pode citar os
  // marcadores entre crases sem ser confundido com o bloco gerado).
  const beginMatches = technical.match(/^<!-- BEGIN GENERATED -->[ \t]*$/gm) ?? [];
  const endMatches = technical.match(/^<!-- END GENERATED -->[ \t]*$/gm) ?? [];
  const beginMatch = /^<!-- BEGIN GENERATED -->[ \t]*$/m.exec(technical);
  const endMatch = /^<!-- END GENERATED -->[ \t]*$/m.exec(technical);
  const startIndex = beginMatch?.index ?? -1;
  const endIndex = endMatch?.index ?? -1;

  if (
    beginMatches.length !== 1 ||
    endMatches.length !== 1 ||
    startIndex === -1 ||
    endIndex === -1 ||
    endIndex <= startIndex
  ) {
    throw new Error(
      "docs/TECHNICAL_DOCS.md deve conter exatamente um par válido de marcadores BEGIN/END GENERATED em linhas próprias.",
    );
  }

  // Guarda contra regressão: blocos estáticos duplicados/residuais fora dos
  // marcadores (ex.: cópia antiga de políticas/modelos no topo do documento).
  const outsideMarkers = technical.slice(0, startIndex) + technical.slice(endIndex);
  if (/^<!-- Gerado automaticamente por scripts\/generate-docs\.ts\b/m.test(outsideMarkers)) {
    throw new Error(
      "Bloco \"Gerado automaticamente\" encontrado fora dos marcadores em docs/TECHNICAL_DOCS.md; remova a cópia estática duplicada.",
    );
  }
  if (/^### Modelos do banco[ \t]*$/m.test(outsideMarkers)) {
    throw new Error(
      "Título \"Modelos do banco\" encontrado fora dos marcadores em docs/TECHNICAL_DOCS.md; remova o bloco estático residual.",
    );
  }

  const nextTechnical =
    technical.slice(0, startIndex + "<!-- BEGIN GENERATED -->".length) +
    "\n\n" +
    generated +
    "\n" +
    technical.slice(endIndex);

  await writeFile(technicalPath, nextTechnical, "utf8");

  console.log("docs/REFERENCE.md atualizado.");
  console.log(`docs/TECHNICAL_DOCS.md atualizado (${models.length} modelos, ${enums.length} enums).`);
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
