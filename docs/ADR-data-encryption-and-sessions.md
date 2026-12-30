# ADR — Criptografia em repouso, rotação de chaves e sessões por dispositivo

- **Status:** Proposto (análise apenas; nenhuma implementação nesta entrega)
- **Data:** 30/12/2026
- **Escopo:** endurecimento pós-auditoria de privacidade e segurança do Consultor Financeiro

## Contexto

O banco armazena o histórico financeiro em texto claro (transações, faturas, holerites, dívidas,
investimentos e snapshots); apenas observações e o segredo TOTP usam AES-256-GCM. A sessão atual é
um JWT stateless de 24h com revogação individual de `jti` no Upstash Redis e `sessionVersion` para
logout global. Este ADR compara alternativas para os riscos residuais sem alterar o código agora.

## Decisão 1 — Criptografia em repouso dos dados financeiros

### Opção A — Criptografia gerenciada do banco + segregação de credenciais e backups

- **Como funciona:** disco/volume criptografado pelo provedor (Neon/Supabase/Postgres gerenciado),
  credenciais separadas por função (aplicação, migração, leitura analítica), backups cifrados,
  retenção curta e acesso auditado; segredos de aplicação somente em secret manager.
- **Prós:** baixo esforço de código, cobre todos os campos e backups, não quebra filtros, índices,
  deduplicação nem relatórios; reduz risco de vazamento de disco/snapshot.
- **Contras:** não protege contra SQL injection, credencial de aplicação comprometida, dump lógico
  exportado por operador ou acesso privilegiado legítimo; não altera o modelo de confiança dentro
  do processo.
- **Esforço:** baixo/médio (infraestrutura, IAM, política de backup e rotação).
- **Impacto:** nulo na UX, APIs e testes; requer revisão de papéis no provedor e procedimento de
  restauração/descarte.

### Opção B — Criptografia seletiva de campos com blind index HMAC

- **Como funciona:** AES-256-GCM por campo (ex.: descrições/estabelecimentos, valores de holerite,
  notas de dívida, saldos) e blind index HMAC-SHA256 determinístico (com pepper e `keyVersion`) para
  igualdade/deduplicação (`cleanFingerprint`, busca por comerciante), mantendo colunas cifradas fora
  de ordenação/agregação SQL.
- **Prós:** protege mesmo com dump lógico ou credencial de leitura do banco; reduz exposição em
  backups e consultas; permite apagar por criptografia (crypto-shredding) por usuário.
- **Contras:** alto esforço (migração de dados, backfill, migração de consultas/agregações,
  relatórios e BI, índices, testes E2E/unitários); filtros por intervalo/valor e somas precisam
  migrar para aplicação ou colunas derivadas; risco de regressão de performance; perda de
  consultas SQL ad hoc; rotação de chaves exige re-criptografia ou key ring; necessidade de
  blind index para não quebrar unicidade/deduplicação e de atenção a frequency analysis.
- **Esforço:** alto (múltiplas sprints; migração faseada com feature flag e dupla leitura/escrita).
- **Impacto:** médio/alto em APIs internas, BI, exportação LGPD e testes; transparente para o
  usuário final se bem executado.

### Recomendação

Adotar **fase 0 (Opção A) imediatamente**: confirmar criptografia gerenciada, backups cifrados,
mínimos privilégios e segregação de credenciais. Evoluir depois para **Opção B seletiva** apenas nos
campos de maior risco (descrições/estabelecimentos livres, valores de holerite e notas de dívida),
com blind index HMAC e `keyVersion`; não criptografar valores usados em somas/agregações sem um
plano de agregação na aplicação. A decisão de produto deve equilibrar custo de engenharia e ganho
real contra o modelo de ameaça (dump lógico versus comprometimento total do servidor).

## Decisão 2 — Rotação de `AUTH_SECRET`, `ENCRYPTION_KEY`, `ACCOUNT_HASH_PEPPER` e `IP_HASH_SALT`

### Situação atual

- `AUTH_SECRET`: assina JWT; trocar invalida todas as sessões imediatamente (aceitável em incidente,
  mas gera logout global).
- `ENCRYPTION_KEY`: chave única AES-256-GCM sem versão; trocar torna ilegíveis observações e segredos
  TOTP existentes.
- `ACCOUNT_HASH_PEPPER`: HMAC de fingerprint de conta; trocar quebra a correlação com contas já
  importadas até re-hash/reaplicação.
- `IP_HASH_SALT`: HMAC de IP em auditoria/lockout/rate limit; trocar quebra a comparabilidade
  histórica (desejável após incidente), sem perda funcional crítica.

### Opções

- **A — Rotação big-bang com janela de manutenção:** gerar novos segredos, migrar/limpar dados
  dependentes e reiniciar. Simples, porém causa logout global, perda de leituras criptografadas
  antigas se não houver re-criptografia e quebra de fingerprints.
- **B — Key ring versionado (recomendado):**
  - Prefixar ciphertexts com `vN:` e manter `ENCRYPTION_KEYS` (mapa versão→chave) com chave primária
    para novas escritas e chaves anteriores apenas para leitura; rotina de re-criptografia
    incremental (`v1`→`v2`) com métrica de progresso.
  - Para `AUTH_SECRET`, aceitar `AUTH_SECRET` atual + `AUTH_SECRET_PREVIOUS` opcional na verificação
    por uma janela curta (ou aceitar logout global planejado, mais simples e seguro).
  - Para `ACCOUNT_HASH_PEPPER`, manter `keyVersion` no fingerprint e pepper anterior durante a
    transição, procurando match nas duas versões até re-hash/backfill; mesma lógica para
    `IP_HASH_SALT` se comparabilidade histórica for necessária.
- **Esforço:** médio (key ring, migração de formato `vN:`, rotina de re-criptografia, testes de
  compatibilidade e runbook de incidente).
- **Impacto:** baixo na UX se a janela de compatibilidade for usada; maior complexidade operacional
  e de segredos (múltiplas chaves ativas por tempo limitado).

### Recomendação

Implementar key ring versionado com `keyVersion` para `ENCRYPTION_KEY`, `ACCOUNT_HASH_PEPPER` e
`IP_HASH_SALT`, documentando rotação programada e rotação de emergência. Para `AUTH_SECRET`, aceitar
`AUTH_SECRET_PREVIOUS` por janela curta ou executar logout global planejado. Nunca versionar chaves;
usar secret manager e registrar apenas `keyVersion`/data de rotação na auditoria.

## Decisão 3 — Tabela `Session` por dispositivo versus JWT + Upstash

### Opção A — Manter JWT + Upstash `jti` (estado atual endurecido)

- **Como funciona:** JWT de 24h com `jti`; logout grava `cf:sess:revoked:<jti>` no Upstash com TTL
  restante; `verifySession` consulta revogação; `logout-all` incrementa `sessionVersion`.
- **Prós:** sem migração de schema; baixa latência (uma consulta Redis por requisição autenticada);
  já cobre revogação individual e global; pouco esforço adicional.
- **Contras:** não lista sessões ativas/dispositivos sem infraestrutura extra; Redis é dependência
  crítica (fail-closed derruba autenticação se indisponível); sem histórico de últimos acessos por
  dispositivo; `jti` não rotaciona durante a sessão.

### Opção B — Tabela `Session` por dispositivo

- **Como funciona:** nova tabela Prisma `Session` (`id`, `userId`, `jtiHash`, `createdAt`,
  `lastSeenAt`, `expiresAt`, `revokedAt`, `userAgentHash`, `ipHash`) com JWT contendo `sid`/`jti`;
  cada requisição valida sessão no banco (ou cache Redis com invalidação); UI lista dispositivos e
  permite revogar individualmente; limpeza por TTL/cron.
- **Prós:** auditoria de sessões ativas, revogação seletiva por dispositivo, rotação de token,
  detecção de dispositivo novo e base para alertas; remove dependência exclusiva do Redis para
  revogação; alinhado a requisitos de portabilidade/transparência LGPD.
- **Contras:** migração Prisma e backfill não aplicável a JWT já emitidos (serão convertidos no
  próximo login ou expiram em 24h); aumento de latência/escrita no banco ou necessidade de cache;
  mais superfície de testes e retenção (limpeza de sessões expiradas).
- **Esforço:** médio (migração + repositório + cache + UI + testes + E2E).
- **Impacto:** baixo para o usuário (sessões atuais expiram em 24h); ganho operacional e de resposta
  a incidentes.

### Recomendação

Manter a Opção A no curto prazo (já implementada) e planejar a Opção B como evolução de médio prazo,
especialmente se surgir requisito de listar/revogar sessões por dispositivo ou de auditoria de
dispositivos. Qualquer implementação futura deve preservar `Cache-Control: no-store`, cookies
`__Host-` e o princípio de menor retenção (hash de IP/user-agent, nunca o valor bruto).

## Consequências e pendências

- Nenhuma alteração de schema, criptografia de campos ou tabela `Session` foi feita nesta entrega;
  este documento é apenas proposta para revisão.
- Requer decisão de produto/segurança sobre orçamento, prioridade e provedor de KMS/secret manager.
- Itens manuais permanecem fora do código: backup/limpeza de histórico Git, rotação de segredos se
  houver suspeita, revisão de variáveis na hospedagem e descarte de build local `.next`.
