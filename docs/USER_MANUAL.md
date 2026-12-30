# Manual do Usuário — Consultor Financeiro

> Versão 1.13 · Atualizado em 28 de dezembro de 2026
>
> Este manual é a fonte oficial de uso do produto. A página **Manual do usuário** dentro da aplicação
> renderiza exatamente este arquivo.

## Sumário

1. [Visão geral](#1-visão-geral)
2. [Primeiros passos](#2-primeiros-passos)
3. [Segurança e privacidade](#3-segurança-e-privacidade)
4. [Dashboard](#4-dashboard)
5. [Lançamentos](#5-lançamentos)
6. [Importação de extratos](#6-importação-de-extratos)
7. [Reembolsos corporativos](#7-reembolsos-corporativos)
8. [Câmbio e indicadores](#8-câmbio-e-indicadores)
9. [Investimentos](#9-investimentos)
10. [Simulador de amortização](#10-simulador-de-amortização)
11. [Configurações de segurança](#11-configurações-de-segurança)
12. [Perguntas frequentes](#12-perguntas-frequentes)
13. [Solução de problemas](#13-solução-de-problemas)
14. [Parecer do consultor](#14-parecer-do-consultor)
15. [Evolução mensal](#15-evolução-mensal)
16. [Cartão de crédito](#16-cartão-de-crédito)
17. [Holerite e descontos trabalhistas](#17-holerite-e-descontos-trabalhistas)
18. [Detalhamento de gastos por categoria](#18-detalhamento-de-gastos-por-categoria)
19. [Despesas de trabalho e prestação de contas](#19-despesas-de-trabalho-e-prestação-de-contas)
20. [Idioma e cores semânticas](#20-idioma-e-cores-semânticas)
21. [Laboratório Visual e privacidade dos gráficos](#21-laboratório-visual-e-privacidade-dos-gráficos)
22. [Instalar no celular (Android e iPhone)](#22-instalar-no-celular-android-e-iphone)
23. [Duplicidades de lançamentos](#23-duplicidades-de-lançamentos)

---

## 1. Visão geral

O **Consultor Financeiro** organiza a vida financeira pessoal em um único lugar: receitas, despesas,
dívidas, patrimônio, câmbio e investimentos. O diferencial é a **privacidade por design**:

- Extratos são lidos **100% no navegador**. O arquivo original nunca é enviado ao servidor.
- Antes de qualquer envio, CPF, CNPJ, cartão, agência, conta, IBAN, chave Pix, endereço e número de
  contrato são removidos por um motor de sanitização local.
- O servidor recebe apenas o mínimo necessário: data, descrição comercial limpa, valor, parcela,
  categoria e flag de reembolso.

### O que você encontra em cada área

| Área | Para que serve |
| --- | --- |
| Dashboard | Painéis **Conta corrente**, **Cartão de crédito**, **Despesas de trabalho** e **Holerite**, com filtros de período, drill-down de categorias, reembolsos e prestação de contas. |
| Holerite | Vencimentos, descontos com base legal trabalhista, FGTS informativo, bases, consignados e indicadores do último holerite. |
| Cartão de crédito | Fatura, ciclo, limites, categorias e compras detalhadas do cartão. |
| Lançamentos | Cadastro, edição e exclusão de receitas e despesas, reclassificação inline e em lote e painel **Categorias** (cadastrar categorias de Entrada/Receita e Saída/Despesa com cor e palavras-chave, editar e excluir customizadas com fallback **Outras Receitas** ou **Outros**). |
| Importar extrato | Leitura local de extratos, holerites, faturas, financiamentos, boletos e imagens (OCR) com pré-visualização e selo de privacidade. |
| Parecer do consultor | Diagnóstico executivo, mapa de vazamentos, plano de dívidas por CET e investimentos em 3 fases. |
| Evolução mensal | Comparação mês a mês de salários, despesas, dívidas e investimentos, com status e dicas. |
| Reembolsos | Controle do dinheiro corporativo e do cofre blindado de reembolsos. |
| Câmbio | Cotação USD/BRL e EUR/BRL atualizada a cada 30 segundos + calculadora. |
| Investimentos | Sugestões em três fases, comparação de produtos e taxa Selic/CDI. |
| Simulador | Amortização inversa: descubra quanto abater para encurtar uma dívida. |
| Segurança | Senha, 2FA e políticas ativas da conta. |
| Manual | Esta documentação, sempre atualizada com o produto. |

---

## 2. Primeiros passos

### 2.1 Criar a conta

1. Acesse a página inicial e clique em **Criar conta**.
2. Informe nome, e-mail e uma senha forte.
3. Leia e aceite os termos de uso e a política de privacidade (LGPD). Os dois documentos também ficam
   disponíveis publicamente em `/termos` e `/privacidade`.
4. A conta é criada e a sessão é iniciada **na hora**: você entra direto no dashboard, sem confirmação
   por e-mail.
5. Antes de abrir o dashboard, o sistema exibe **10 códigos de recuperação** de uso único. Use
   **Copiar todos** ou **Baixar .txt**, guarde-os em local seguro e marque *“Salvei meus códigos em
   local seguro”*. Sem esse aceite, o dashboard não é liberado.

### 2.2 Sobre a verificação de e-mail

- A verificação por e-mail foi **desativada** para eliminar custos de domínio e envio.
- O e-mail funciona apenas como **identificador de login**; nenhuma mensagem é enviada no cadastro
  nem na recuperação de senha.
- A recuperação é feita por **códigos de recuperação** (gerados no cadastro) ou pelo **código TOTP**
  do aplicativo autenticador, quando o 2FA está ativo.
- Como compensação, use uma senha forte (mínimo de 10 caracteres, com maiúsculas, minúsculas, número e
  símbolo) e **ative o 2FA** em **Segurança** logo após criar a conta.

### 2.3 Entrar

1. Informe e-mail e senha.
2. Se o 2FA estiver ativo, digite o código de 6 dígitos do aplicativo autenticador.
3. A sessão dura **24 horas por padrão** (configurável por `SESSION_MAX_AGE_HOURS`, entre 1 e 168 horas), em cookie reforçado `__Host-cf_session` no ambiente oficial
   (HttpOnly, Secure, SameSite=Strict, Path=/, sem Domain), e é renovada apenas em um novo login.

O bloqueio é feito por **e-mail + dispositivo/IP**: após **5 tentativas inválidas** do mesmo
dispositivo, aquele par fica bloqueado por **15 minutos**, sem impedir que você entre normalmente de
outro dispositivo confiável. O bloqueio expira automaticamente e a mensagem mostra as tentativas
restantes e os minutos reais de espera. Se houver muitas falhas globais contra a sua conta vindas de
vários dispositivos (15 falhas em 60 minutos), o app aplica uma proteção extra: exige a verificação
anti-bot (Cloudflare Turnstile), quando ela estiver ativa no ambiente, ou um bloqueio curto de 5
minutos. Você verá um aviso no Dashboard e o registro em **Segurança → Atividade recente de segurança**
caso alguém tenha tentado entrar na sua conta.

### 2.4 Recuperar a senha esquecida

1. Na tela de login, clique em **Esqueci minha senha**.
2. Escolha uma das abas:
   - **Código de recuperação** — informe o e-mail, um dos 10 códigos salvos no cadastro e a nova senha.
   - **App autenticador (2FA)** — informe o e-mail, o código de 6 dígitos do autenticador e a nova
     senha. Esta opção só aparece para contas com 2FA ativo e não gasta um código de recuperação.
3. A nova senha precisa ser forte e não pode repetir as **3 últimas** senhas.
4. Após a redefinição, todas as sessões antigas são invalidadas e o bloqueio de login é zerado.

> Cada código de recuperação funciona **uma única vez**. Se você ficar sem códigos, entre em
> **Segurança → Códigos de recuperação** e gere novos informando a senha atual.

### 2.5 Renovação obrigatória de senha

A política de segurança exige uma nova senha a cada **15 dias**. Ao completar o prazo:

- O dashboard e todas as APIs ficam bloqueados.
- Você é conduzido à tela **Renovar senha**.
- A nova senha não pode ser igual às **3 últimas** utilizadas.
- Após a troca, todas as sessões antigas são invalidadas.

### 2.6 Ambiente oficial e modo demonstração

O ambiente oficial em `myplanejafinance.vercel.app` opera com banco PostgreSQL e o modo demonstração
**desativado** (`DEMO_MODE=false`). Não existe conta pública de demonstração: crie sua conta pelo
cadastro normal, que já inicia a sessão.

O modo demonstração é um recurso apenas para avaliação local ou auto-hospedada, quando `DATABASE_URL`
não está configurada (ou `DEMO_MODE=true`). Em produção (`VERCEL_ENV=production`) o app **não inicia**
com `DEMO_MODE=true` — a proteção é fail-closed. Nesse caso o app roda com dados em memória e o acesso
demo aparece na tela de login:

- Usuário: `demo@consultor.finance`
- Senha: `Demo@12345`

Reiniciar o servidor restaura os dados de exemplo; nenhuma informação é persistida.

---

## 3. Segurança e privacidade

### 3.1 Proteções da conta

| Controle | Como funciona |
| --- | --- |
| Senha | Hash bcrypt com custo 12; nunca armazenada em texto puro. |
| Histórico | As 3 últimas senhas são comparadas para impedir reutilização. |
| Sessão | JWT assinado em cookie `__Host-cf_session` (`HttpOnly`, `Secure`, `SameSite=Strict`, `Path=/`, sem `Domain`), com 24 horas por padrão (configurável por `SESSION_MAX_AGE_HOURS`) e revogação do `jti` no logout via Upstash Redis (fail-closed em produção). |
| Rate limit | 5 tentativas por (e-mail + dispositivo/IP) com bloqueio de 15 min que expira automaticamente; limites por IP/e-mail e freio global distribuído (Upstash Redis) em produção. |
| Anti-bot | Cloudflare Turnstile opcional no cadastro, recuperação e login após falhas repetidas. |
| E-mail | Apenas identificador de login; sem verificação e sem envio de mensagens. |
| Códigos de recuperação | 10 códigos de uso único gerados no cadastro; hashes SHA-256 no servidor. |
| 2FA | TOTP opcional (Google Authenticator, Authy, 1Password); iniciar/ativar/desativar exige senha atual e o login aplica anti-replay do contador TOTP de 30s. |
| CSRF | Validação de `Origin` + `Sec-Fetch-Site` em todas as requisições mutantes. |
| IDOR | Toda consulta e alteração é escopada pelo usuário autenticado. |
| Criptografia | Campos sensíveis usam AES-256-GCM com chave dedicada. |
| Privacidade local | Parsers, OCR e sanitização rodam no navegador; os arquivos de OCR são servidos pelo próprio site (`/ocr/`), sem CDNs de terceiros. |
| Alertas | Banner no Dashboard e cartão **Atividade recente de segurança** em Configurações registram logins, falhas, senhas, 2FA e exportações. |
| Privacidade visual | **Barra de Privacidade** global com Modo Discreto (`Ctrl+Shift+H` + auto-proteção por aba/foco/inatividade), mascarando valores em todos os painéis, tabelas, gráficos, tooltips, pré-visualizações e relatórios; Modo Índice Base 100, Raio-X de Privacidade e exportações sanitizadas (CWE-1236/SVG). O Modo Discreto é proteção visual (anti-shoulder surfing), não remove dados do payload RSC/estado em memória. |
| Sessão compartilhada | Cache SWR em memória é limpo no logout, logout-all, exclusão de conta e reset financeiro. |

### 3.2 LGPD

- **Minimização:** o servidor não recebe o arquivo do documento nem identificadores bancários; recebe apenas lançamentos limpos e metadados numéricos agregados. As contas são **anonimizadas por design**: você as identifica apenas por rótulos neutros (`Conta 01`, `Conta 02`...), e **nenhum nome, sigla, COMPE/ISPB, logotipo ou cor de instituição** é exibido na interface, nas APIs, no HTML/RSC, nos erros, na auditoria ou nas exportações.
- **Pseudonimização de contas:** quando um extrato reconhecido permite correlacionar a mesma conta, o servidor calcula um `HMAC-SHA256` com segredo de servidor (`ACCOUNT_HASH_PEPPER`, ≥ 32 bytes, obrigatório em produção) sobre o seu identificador de usuário e uma chave normalizada; apenas o hash opaco e a versão da chave ficam no banco. Nunca é usado SHA-256 simples de código de banco. O token efêmero de correspondência (perfil + 4 últimos dígitos) existe somente em memória na requisição e nunca é persistido nem registrado em log.
- **Transparência:** os documentos completos estão em `/termos` e `/privacidade`.
- **Finalidade:** os dados são usados apenas para gerar as análises que você vê.
- **Transparência:** o selo de privacidade mostra exatamente o que foi removido e o que será enviado.
- **Exclusão:** você pode excluir a conta por autoatendimento em **Configurações → Privacidade e dados (LGPD) → Excluir conta**, informando a senha e a palavra de confirmação; os registros vinculados são removidos em cascata e as sessões são encerradas.
- **Auditoria:** eventos sensíveis (login, tentativas falhas, troca/reset de senha, 2FA, regeneração de códigos, logout-all, reset financeiro e exportação) são registrados com IP em hash e visíveis a você em **Atividade recente de segurança**, sem expor o IP bruto.

### 3.2.1 Hardening de privacidade e sessão (30/12/2026)

- **Exportação LGPD com step-up:** o JSON completo é gerado apenas por `POST /api/account/export`, com senha atual no corpo (nunca em URL), CSRF/Origin e rate limit fail-closed de 5 tentativas/15 min; `GET /api/account` devolve apenas metadados mínimos do perfil.
- **2FA com senha atual:** iniciar, ativar e desativar o TOTP exige confirmação da senha; o login rejeita a reutilização do mesmo código TOTP de 30s (anti-replay).
- **Sessão de 24h e logout revogável:** JWT padrão de 24h (configurável por `SESSION_MAX_AGE_HOURS`), logout individual revoga o `jti` no Upstash Redis (fail-closed em produção) e `logout-all` incrementa `sessionVersion`.
- **Bloqueio de login pseudonimizado:** `LoginFailureLock` guarda apenas hash SHA-256 determinístico do e-mail normalizado, com TTL de 60 min e remoção ao excluir a conta.
- **IA externa opt-in:** o smart-parse com Google Gemini fica desativado por padrão; só é acionado com `SMART_PARSE_AI_ENABLED=true` e `GEMINI_API_KEY`, enviando apenas texto/linhas sanitizados (até 14.000 caracteres e 200 linhas estruturadas; o endpoint aceita 32 KB / 500 linhas).
- **Campos livres e privacidade visual:** não informe nome completo, CPF, cartão, conta ou outros dados pessoais em nomes de investimentos, categorias, descrições ou observações; o Modo Discreto é proteção visual e o `contentHash` é SHA-256 determinístico do documento local, usado apenas para deduplicação.

### 3.3 Boas práticas recomendadas

- Use uma senha única e um gerenciador de senhas.
- Ative o 2FA em **Segurança**.
- Guarde os **10 códigos de recuperação do cadastro** em local seguro e offline.
- Gere novos códigos em **Segurança** sempre que suspeitar que foram expostos.
- Evite usar redes públicas para importar extratos.
- Revise os lançamentos marcados como reembolsáveis antes de confirmar.

### 3.4 Zerar dados financeiros

Em **Segurança → Privacidade e dados (LGPD)** existe a opção **Zerar dados financeiros**.

- Apaga lançamentos, dívidas, cofre, despesas recorrentes, lotes de importação, regras de
  comerciante, investimentos e snapshots mensais.
- Zera o saldo das contas e o cofre.
- **Preserva** sua conta, senha, 2FA, códigos de recuperação, categorias e auditoria.
- Exige a senha atual e a confirmação digitada `ZERAR`.
- Exporte seus dados antes: a ação é irreversível.

Use essa opção quando quiser começar do zero e gravar as informações apenas a partir dos documentos
que serão importados.

---

## 4. Dashboard da conta corrente

O Dashboard principal reflete os dados do extrato bancário e do patrimônio:

1. **Saldo consolidado (soma das contas)** — soma dos saldos de todas as contas ativas (`Σ saldo`; verde se positivo, vermelho se negativo). Em mês retroativo, mostra o **Saldo histórico do mês** (saldo consolidado acumulado por conta até o último dia daquele mês) com selo próprio.
2. **Total de saldos positivos** — soma apenas das contas com saldo positivo (`Σ saldo` onde `saldo > 0`).
3. **Uso total de cheque especial** — soma dos saldos negativos por conta (`Σ |saldo|` onde `saldo < 0`). Esse valor **nunca** abate o saldo positivo de outra conta para mascarar cheque especial em uso.
4. **Limite total de cheque especial** — soma dos limites positivos informados por conta (`Σ limite` onde `limite > 0`).
5. **Limite disponível total** — crédito livre calculado individualmente por conta (`Σ max(0, limite + min(0, saldo))`), com o limite total contratado no subtexto. O saldo positivo de uma conta sem limite não compensa o saldo devedor de outra.
6. **Total de entradas** — soma das receitas no período selecionado; em mês retroativo exibe a variação percentual (MoM) em relação ao mês anterior.
7. **Total de saídas** — soma das despesas efetivadas no período + **A Receber (Reembolsos)** no rodapé; em mês retroativo exibe também a variação MoM.
8. **Resultado do período** — `Total de Entradas − Total de Saídas`, com comparativo MoM exibido somente quando existe histórico real do mês anterior.

> **Novidade (v1.9):** **todos os cards são clicáveis** — clique (ou foque com `Tab` e pressione `Enter`/`Space`) para abrir um **Drawer lateral** com o valor detalhado, a prova matemática e a composição por conta ou lançamento. Veja a seção 4.7.

### 4.1 Filtros de período

- **Padrão:** do 1º ao último dia do mês corrente.
- **Mês atual** e **Último mês** (mês anterior completo) como atalhos.
- **Setas `◀` / `▶`:** navegam rapidamente um mês para trás ou para frente; `▶` fica desabilitada quando você já está no mês atual.
- **Botão `Meses anteriores`:** abre um popover de histórico com:
  - **seletor de ano** (`< ano | ano >`) baseado nos anos com dados reais da sua conta;
  - **grade Jan–Dez** com o mês ativo destacado, **micro-indicadores** de documentos disponíveis naquele mês (Extrato, Cartão e Holerite) e um **farol de saúde financeira** colorido (Saudável verde, Atenção âmbar, Crítico vermelho) derivado do consolidado mensal. Meses futuros ficam desabilitados;
  - quando um mês retroativo está ativo, o botão passa a exibir o rótulo destacado do mês (ex.: `Out/2026`).
- **Seletor de mês** para qualquer mês com lançamentos.
- **Janela em dias:** 15, 30, 45, 60, 75, 90, 105, 120, 135, 150, 165 ou 180 dias.
- **Filtro por conta (`?account=all|<id>`):** o seletor **Todas as contas (Consolidado)** / `Conta 01` / `Conta 02`... na barra de filtros restringe a aba **Conta corrente**, os cards, os gráficos, a tabela e o demonstrativo consolidado à conta escolhida; a URL é sincronizada (`?account=all` para consolidado ou `?account=<id>` para uma conta) e o filtro é preservado ao alternar entre as abas e os meses. Contas arquivadas não aparecem no filtro nem nos totais.
- Todos os totais, gráficos e a tabela detalhada são recalculados para o período escolhido.
- Em competência retroativa, o saldo histórico é calculado individualmente por conta (somando as transações daquela conta até o último dia do mês) e consolidado; contas sem movimentação/extrato até aquela data são sinalizadas no demonstrativo.
- Ao escolher um mês retroativo (`?month=YYYY-MM`), aparece no topo do Dashboard a barra **“Visualizando competência retroativa: [Mês/Ano]”** com o botão **Voltar para Mês atual**.
- O mês selecionado é preservado ao alternar entre **Conta corrente**, **Cartão de crédito**, **Despesas de trabalho** e **Holerite**: todas as abas passam a mostrar os dados daquele mês (a fatura do cartão correspondente, as despesas de trabalho do mês, o holerite da competência e os totais/gráficos da conta corrente).

### 4.2 Gráficos

- **Gastos por categoria:** despesas do período selecionado.
- **Receitas vs. despesas:** fluxo mensal do período.
- **Curva da dívida:** projeção do saldo devedor com e sem amortização extra.

### 4.3 Entradas e saídas detalhadas

A tabela abaixo dos gráficos lista todas as entradas, saídas e transferências conciliadas do período,
com filtros rápidos no cabeçalho: **Todas | Conta Corrente (Extrato) | Cartão de Crédito |
Transferências Conciliadas**; filtro **Todas | Entradas | Saídas**, busca por descrição/categoria e
rodapé com **Soma Total das Entradas**, **Soma Total das Saídas** e **Saldo Líquido do Período**
(transferências conciliadas aparecem na tabela, mas não são somadas como despesa ou receita).

- **Badges de conciliação:** lançamentos conciliados exibem um selo claro:
  - `Fatura conciliada (Transferência — não somada nas despesas)` para pagamentos de fatura de cartão;
  - `Adiantamento / Salário conciliado (Transferência — neutro)` para adiantamentos/valores salariais conciliados.
  Os mesmos selos aparecem em **Lançamentos** (`/transacoes`).
- **Conciliar como pagamento de fatura:** nas despesas do extrato pagas por **Boleto**, **Débito
  Automático**, **Pix** ou **TED/DOC**, o botão **“Conciliar como pagamento de fatura”** converte o
  lançamento em transferência, tenta vinculá-lo à fatura compatível e recalcula os totais na hora.

### 4.4 Blocos de apoio

- **Dívidas ativas:** veículo, consignado, fatura de cartão e parcelas futuras.
- **Despesas recorrentes:** seguros, assinaturas e doações, com nível de alerta.
- **Reembolsos:** pendências e valores já recebidos.

### 4.5 Painéis internos e drill-down

Na barra de navegação interna do Dashboard você alterna entre **Conta corrente**, **Cartão de crédito**,
**Despesas de trabalho** e **Holerite** sem perder o filtro de período ativo (`Mês atual`, `Último mês`,
`Meses anteriores`, mês específico ou janela em dias). Em cada aba, o mês selecionado é aplicado
diretamente: a **Conta corrente** mostra totais, gráficos e tabela do mês (com saldo histórico e MoM se
retroativo); **Cartão de crédito** abre automaticamente a fatura cuja competência ou vencimento
corresponde ao mês (ou avisa quando não há fatura naquele mês); **Despesas de trabalho** filtra
despesas corporativas, pendências e reembolsos do mês; **Holerite** busca o demonstrativo da
competência (ou pelo mês da data de pagamento) e mostra um aviso claro quando o mês escolhido não tem
holerite importado.

- No card **Gastos por categoria**, clique em uma fatia, na legenda ou no botão **Detalhar gastos** para
  abrir o detalhamento da categoria com tabela, forma de pagamento, flag editável
  **Pessoal/Profissional** e totalizadores. Veja a seção 18.
- A aba **Despesas de trabalho** consolida gastos corporativos, reembolsos e prestação de contas. Veja a
  seção 19.
- A aba **Holerite** mostra o último demonstrativo importado com receitas, descontos, leis
  trabalhistas e indicadores. Veja a seção 17.

> Todos os valores são recalculados a cada importação ou lançamento. Use o atalho **Cartão de crédito**
> no topo para abrir o painel dedicado da fatura (ou a aba interna de mesmo nome).

### 4.6 Demonstrativo Consolidado por Conta (Anonimizado)

No topo da aba **Conta corrente** (abaixo dos cards consolidados) fica o card **“Demonstrativo
Consolidado por Conta (Anonimizado)”**, que lista cada conta ativa apenas pelo rótulo neutro
(`Conta 01`, `Conta 02`...; `Account 01`, `Account 02` em inglês), **sem ícone, logo ou cor de marca
bancária**. As colunas são:

| Coluna | O que mostra |
| --- | --- |
| **Conta** | Rótulo neutro (`displayAlias`) — nunca nome/sigla/COMPE/ISPB de instituição. |
| **Data de corte** | `lastStatementDate` do último extrato importado para aquela conta (ou “Sem extrato”). |
| **Checksum** | `Verificado` (verde) quando `Saldo Inicial + Entradas − Saídas ≈ Saldo Final` do último extrato da conta (tolerância R$ 0,02) foi validado; `Verificar` (âmbar) caso contrário. |
| **Saldo atual** | Saldo individual da conta (ou saldo histórico individual em mês retroativo). |
| **Cheque especial usado** | `max(0, −saldo)` daquela conta. |
| **Limite disponível** | `max(0, limite + min(0, saldo))` daquela conta (0 quando não há limite informado). |
| **% da liquidez / dívida de conta** | Para contas positivas, participação no total de saldos positivos; para contas negativas, participação no uso total de cheque especial. |

O rodapé fixo **TOTAL CONSOLIDADO** soma as linhas e bate centavo a centavo com os cards superiores
(`Saldo consolidado`, `Uso total de cheque especial` e `Limite disponível total`).

- **Alerta âmbar de defasagem temporal:** quando as contas ativas têm datas de corte diferentes
  (diferença maior que 3 dias, meses distintos ou alguma conta ainda sem extrato), o card exibe o
  aviso **“Saldos com datas de corte distintas — a soma combina posições de datas diferentes”**.
  Confira se os extratos estão atualizados antes de comparar o consolidado.
- **Filtro por conta:** ao escolher uma conta específica no filtro `?account=<id>`, o demonstrativo
  mostra apenas aquela linha e o rodapé passa a refletir o total dela; **Todas as contas (Consolidado)**
  restaura a visão somada.
- **Competência retroativa:** ao selecionar um mês anterior (`?month=YYYY-MM`), cada conta tem seu
  saldo histórico recalculado individualmente até o fechamento do mês; contas sem movimentação/extrato
  até o período exibem a marca **“Sem movimentação/extrato até o período”** e o card mostra a nota de
  competência retroativa.
- **Exportação e privacidade:** **Exportar CSV** gera um arquivo anonimizado (apenas rótulos neutros e
  números) com proteção contra fórmulas maliciosas (`CWE-1236`), e **Imprimir / PDF** usa a impressão do
  navegador sem nome de banco. Ambas registram o evento `privacy.report_exported` na auditoria (sem
  valores financeiros no log). Os valores do demonstrativo respeitam a **Barra de Privacidade** e o
  **Modo Discreto** (`Ctrl/Cmd+Shift+H`), que mascara os montantes no DOM, `aria-label` e `title`.
- **Privacidade por design:** o demonstrativo, as APIs de contas e o HTML/RSC não contêm nome, sigla,
  COMPE/ISPB, logotipo, cor de instituição, `profileId`, `adapterId` dedicado nem hash de fingerprint.

### 4.7 Drill-down dos indicadores em Drawer lateral

Cada card da aba **Conta corrente** (incluindo o 8º card **Resultado do período**) é um botão
clicável com ícone discreto de expansão e a dica *“Clique para ver a composição”*. Ao abrir, um
**Drawer lateral** desliza da direita (520–580 px no desktop; tela cheia no mobile, respeitando as
áreas seguras do PWA) mantendo o fundo visível:

- **Fechar e navegar:** feche pelo botão **X**, clicando fora do painel (overlay) ou pressionando
  `Esc`; o foco volta ao card de origem. No cabeçalho, **Anterior** e **Próximo** percorrem os 8
  indicadores sem fechar o painel (com a posição, ex.: `3 de 8`). `Enter`/`Space` no card também abre.
- **URL compartilhável:** o painel aberto é refletido em `?detalhe=` (`saldo-consolidado`,
  `saldos-positivos`, `cheque-especial`, `entradas`, `saidas`, `limite-total`, `limite-disponivel`,
  `resultado-periodo`) sem sobrescrever `?account=`, `?month=`, `?range=`, `?days=` nem `?view=`;
  valores inválidos são ignorados e um link direto já abre o Drawer correspondente.
- **Saldo consolidado (soma das contas):** total, quantidade de contas ativas e corte mais recente;
  prova matemática `Total de Saldos Positivos + (− Uso Total de Cheque Especial) = Saldo
  Consolidado`; tabela por conta com `Conta 01`, `Conta 02`..., data de corte, Checksum
  (`Verificado`/`Verificar`), saldo, classificação `LIQUIDEZ`/`DÍVIDA` e `%` de participação; banner
  âmbar quando alguma conta está com **Checksum pendente** (`Verificar`) e o alerta de datas de corte
  divergentes; ação para **filtrar o dashboard por aquela conta** (`?account=<id>`). Clicar no nome da
  conta rola até a linha correspondente no **Demonstrativo Consolidado**, destaca-a temporariamente e
  fecha o Drawer apenas no mobile (no desktop ele permanece aberto).
- **Total de saldos positivos:** soma apenas das contas com saldo positivo (nunca abate cheque
  especial de outras contas), barras proporcionais e bloco recolhível de exclusões (contas zeradas ou
  negativas); se nenhuma conta for positiva, mostra *“Nenhuma conta com saldo positivo na data de
  corte”*.
- **Uso total de cheque especial:** soma dos saldos negativos por conta sem abatimento cruzado, barra
  consolidada de uso frente ao **Limite Total**, detalhamento por conta com limite contratado, valor
  utilizado, limite disponível individual (`máx(0, limite + mín(0, saldo))`) e `%`/mini barra; bloco
  de contas que não usam cheque especial ou não têm limite informado; se ninguém estiver usando,
  mostra *“Nenhuma conta utilizando cheque especial neste período”*. Nenhuma taxa de juros ou IOF é
  estimada.
- **Total de entradas:** total do período/filtro ativo, quantidade, subtotais por conta, distribuição
  proporcional por categoria (com as cores das categorias) e por conta, filtros de conta e categoria,
  busca por descrição, ordenação por data/valor (asc/desc) e tabela com data, descrição, conta,
  categoria, forma de pagamento (Pix, Crédito, Débito, Débito Automático, Boleto, TED/DOC, Folha,
  Saque, Outro), escopo (`Pessoal`/`Profissional`), selo de conciliação e valor. Transferências e
  estornos neutros nunca entram na soma: ficam no toggle **“Transferências e estornos neutros — fora
  da soma”**, com selos como *“Transferência entre contas próprias”*, *“Fatura conciliada”* e *“Tipo
  ajustado manualmente”*.
- **Total de saídas:** total, **A receber (reembolsos)** (despesas profissionais pendentes) e
  **Custo líquido real**; abas **Todas | Próprias | Reembolsáveis | A receber** combinadas com os
  mesmos filtros, resumos e ordenação; tabela com status/escopo (`Própria`, `A receber`,
  `Reembolsada`, `Rejeitada`), selo de conciliação e o mesmo toggle de neutros.
- **Limite total de cheque especial** e **Limite disponível total:** tabela por conta com limite
  contratado, utilizado e disponível, `%` de participação e exclusão das contas sem limite informado
  (a fórmula individual do disponível é exibida).
- **Resultado do período:** prova `Entradas − Saídas = Resultado`, composição com atalhos para abrir
  os Drawers de Entradas/Saídas e comparativo com o mês anterior apenas quando há histórico real;
  caso contrário informa que não há histórico para comparar.
- **Exportar CSV:** o botão no rodapé do Drawer registra `privacy.report_exported` na auditoria (sem
  valores financeiros no log) e baixa um CSV seguro contra fórmulas maliciosas (`CWE-1236`) apenas
  com rótulos neutros, sem nome de banco/COMPE/ISPB/fingerprint.
- **Modo Discreto (`Ctrl/Cmd+Shift+H`):** no Drawer inteiro — valores, subtotais, percentuais,
  barras, `aria-label` e `title` — nada em reais ou percentual real permanece no DOM; títulos, dicas
  e tooltips continuam legíveis.
- **Estados:** o conteúdo mostra um esqueleto (`aria-busy`) ao trocar de indicador, estados vazios
  claros (por exemplo, nenhum lançamento encontrado com os filtros atuais) e, em caso de falha de
  renderização ou exportação, uma mensagem com **Tentar novamente**.

---

## 5. Lançamentos

### 5.1 Criar um lançamento

1. Abra **Lançamentos** e clique em **Novo lançamento**.
2. Escolha o tipo: **Receita (Entrada)**, **Despesa (Saída)**, estorno/reembolso recebido ou transferência.
3. Preencha descrição, valor, data e categoria. O dropdown de categorias é filtrado pelo tipo escolhido:
   Receita exibe apenas categorias de Entrada; Despesa/Estorno exibe apenas categorias de Saída. Ao
   alternar o tipo, uma categoria incompatível é limpa automaticamente. Use **+ Nova categoria** ao lado
   do campo para cadastrar uma categoria já pré-configurada com o tipo selecionado e aplicada
   imediatamente ao lançamento.
4. Escolha a **Forma de pagamento** (Pix, Crédito, Débito, Débito Automático, Boleto, TED/DOC, Folha,
   Saque ou Outro) — opcional; importações preenchem automaticamente.
5. Escolha o **Escopo** no componente segmentado **Pessoal | Profissional** (visível para Receita, Despesa
   e Estorno; em Transferência fica desabilitado com **N/A**). Os tooltips explicam o efeito conforme o
   tipo: em **Despesa**, Pessoal entra no orçamento e Profissional vira reembolsável em *Despesas de
   trabalho* como **Pendente**; em **Receita**, Pessoal é salário/renda própria e Profissional é
   reembolso corporativo/receita de trabalho (o app sugere a categoria **Reembolsos Corporativos** para
   vinculá-la a despesas pendentes); em **Estorno**, o escopo é herdado da compra.
6. Se for parcelado, informe parcela atual e total.
7. Salve. Se já existir um lançamento com a **mesma data, mesmo valor e mesma conta anonimizada** (ou
   sem conta/legado), o app **não grava silenciosamente**: abre o alerta **“Possível despesa em
   duplicidade”** (ou “Possível lançamento em duplicidade” nos demais tipos) com a escolha **Não
   lançar** (padrão) ou **Lançar mesmo assim**. Veja a seção 23.

### 5.2 Editar e excluir

- Clique no lançamento para editar.
- Ao alterar **data, valor, conta ou tipo** de um lançamento, o app refaz a checagem de duplicidade e
  pode exibir o mesmo alerta antes de salvar (com a opção **“Não alertar novamente para este par”**).
  Edições que não mudam esses campos (por exemplo, apenas categoria) não disparam o alerta.
- Use o ícone de lixeira para excluir; a ação abre um modal de confirmação e não pode ser desfeita.
- Se o lançamento for uma **despesa Profissional já Recebida** (creditada no cofre), o modal exibe um
  aviso específico: **Excluir e estornar do cofre**. Ao confirmar, o servidor exclui o lançamento e
  debita o valor do cofre de forma atômica (`max(0, saldo - valor)`, nunca negativo), registrando a
  exclusão e o valor estornado na auditoria; ao cancelar, nada é alterado. A exclusão é condicional
  (protegida contra duplo estorno em chamadas simultâneas).
- Lançamentos importados também podem ser corrigidos manualmente; quando o valor é alterado, o
  lançamento passa a exibir o selo **“Valor ajustado manualmente”** (veja a seção 5.9).
- Se você mudar uma despesa **Profissional** já **Recebida** para **Pessoal** (ou alterar o tipo), o app
  abre a confirmação **“Estornar do cofre de reembolsos?”** antes de salvar. Ao confirmar, o valor é
  estornado atomicamente do cofre blindado (`max(0, saldo - valor)`, nunca negativo) e o status de
  reembolso é limpo, com registro em auditoria.

### 5.3 Categorias

As **13 categorias padrão** são:

1. Salário e Proventos (Entrada)
2. Reembolsos Corporativos (Entrada)
3. **Outras Receitas** (`slug: outras-receitas`, cor `#10b981`, entrada — fallback de receitas)
4. Manutenção carro
5. Combustível
6. Deslocamento Uber
7. Refeição
8. Alimentação
9. Viagens e Hospedagem
10. Saúde e Farmácia
11. Seguros, Taxas e Assinaturas
12. Compras e Outros
13. **Outros** (`slug: outros`, cor `#94a3b8`, saída — fallback de despesas)

**Como funciona o fallback automático:**

- **Receitas (Entrada)** sem palavra-chave reconhecida vão para **Outras Receitas** (`outras-receitas`).
- Em **despesas (Saída)**, descrições de **varejo/e-commerce/loja/compra** (ex.: `COMPRA LOJA VIRTUAL`,
  `SHOPEE`, `MERCADO LIVRE`) continuam indo para **Compras e Outros**.
- Lançamentos de **despesa genéricos/avulsos** não identificados (saques, `TARIFA AVULSA`/tarifa
  bancária, Pix/TED/DOC ou transferências sem palavra-chave específica e demais descrições
  desconhecidas) caem em **Outros**.
- **Palavras-chave personalizadas:** cada categoria pode ter até 20 termos próprios (2–40 caracteres).
  Nas próximas importações, descrições que contenham um desses termos são classificadas automaticamente
  na categoria, com prioridade sobre o dicionário padrão (logo após as regras memorizadas de
  estabelecimento).
- **Outras Receitas** e **Outros** são provisionadas automaticamente também para contas já existentes,
  sem precisar recriar a conta.

### 5.4 Cadastrar, editar e excluir categorias (Lançamentos → Categorias)

1. Abra **Lançamentos** e clique na aba **Categorias** (ou no botão **Categorias** no topo da lista).
2. No card **Cadastrar nova categoria** (topo da página):
   - escolha o **Tipo**: **Entrada (Receita)** (seta para cima / verde) ou **Saída (Despesa)** (seta
     para baixo / vermelho);
   - informe o **nome** (1–60 caracteres; não é permitido repetir o nome de outra categoria sua,
     ignorando maiúsculas/minúsculas) — os exemplos do campo mudam conforme o tipo escolhido (ex.:
     *Freelas, Dividendos, Aluguel Recebido* para Entrada; *Educação, Lazer, Pets, Impostos* para Saída);
   - escolha a **cor** na paleta de 12 cores de alto contraste ou digite um código livre `#RRGGBB`; a
     pré-visualização do badge é atualizada ao vivo;
   - opcionalmente, adicione **palavras-chave automáticas** (ex.: `udemy`, `alura`, `curso`) digitando
     o termo e pressionando **Enter** ou **vírgula** (até 20 termos; remova clicando no `×`).
3. Clique em **Cadastrar categoria**. A categoria aparece imediatamente na seção correspondente:
   **Categorias de Entrada / Receitas (INCOME)** ou **Categorias de Saída / Despesas (EXPENSE)**.
4. Cada card exibe badge colorido, tipo (**Entrada**/**Saída**), palavras-chave cadastradas,
   quantidade de lançamentos vinculados e o `slug` interno. As categorias **Outras Receitas** e
   **Outros** aparecem destacadas como fallbacks do sistema.
5. Clique em **Editar** em qualquer categoria para alterar **nome**, **cor** e **palavras-chave**. O
   `slug` e o tipo (Entrada/Saída) são preservados para não quebrar regras e histórico.
6. Categorias **padrão** do sistema (incluindo **Outras Receitas**, **Outros** e **Salário e
   Proventos**) não podem ser excluídas.
7. Em categorias **personalizadas** criadas por você, o botão **Excluir** abre uma confirmação
   informando o destino: **todos os lançamentos e regras de comerciante vinculados são movidos
   automaticamente para Outras Receitas** (se a categoria for de Entrada) ou **para Outros** (se for de
   Saída) antes da exclusão.

### 5.5 Reclassificação rápida da categoria de lançamentos

Você pode trocar a categoria de qualquer lançamento sem abrir o formulário de edição:

- **Onde:** tabela *Entradas e saídas* do Dashboard, tabela de *Compras detalhadas* do Cartão de crédito
  (`/cartao` e aba interna), tabela da aba **Despesas de trabalho**, diálogo **Detalhar gastos** (drill-down
  de *Gastos por categoria*), pré-visualização de **/importar** e tabela de **/transacoes**.
- **Como:** clique no badge colorido da categoria na linha do lançamento. O menu é filtrado pelo tipo
  do lançamento: em **receitas** mostra primeiro as **Categorias de Entrada (Receitas)**; em
  **despesas** mostra primeiro as **Categorias de Saída (Despesas)**. Se precisar, use a opção discreta
  **Mostrar categorias de saída** (ou **Mostrar categorias de entrada**) para ver o outro grupo. A
  alteração é aplicada na hora.
- **+ Nova categoria no seletor:** no rodapé do menu, clique em **+ Nova categoria** para abrir um
  mini-modal já pré-configurado com o tipo do lançamento (Entrada ou Saída). Ao salvar, a nova categoria
  é criada e **aplicada imediatamente** ao lançamento que você estava alterando, sem perder o contexto.
- **Toast de aprendizado:** após alterar, aparece um aviso rápido com:
  - **Memorizar para este estabelecimento** — grava a associação em `MerchantRule` com 1 clique e aplica
    automaticamente nas próximas importações;
  - **Aplicar aos demais iguais (N)** — altera todos os lançamentos do mesmo estabelecimento/tipo no
    período exibido.
- **Drill-down:** ao mudar a categoria de um item no diálogo de detalhamento, o gráfico de rosca, os
  filtros e os subtotais são recalculados imediatamente, sem recarregar a página.
- **Em lote em /transacoes:** marque os checkboxes dos lançamentos desejados; a barra flutuante
  *“Alterar categoria de N lançamentos para [categoria]”* permite escolher a nova categoria (incluindo
  **Outros**) e, opcionalmente, **Memorizar regras** para os estabelecimentos envolvidos. Clique em
  **Aplicar**.
- **Pré-visualização em /importar:** altere a categoria no seletor da linha e use o aviso exibido para
  **Aplicar aos demais iguais** ou **Memorizar para este estabelecimento** antes de enviar.

### 5.6 Regras de comerciante

Ao corrigir a categoria de um lançamento com **Memorizar para este estabelecimento** (ou em lote com
**Memorizar regras**), o sistema aprende a associação pelo nome comercial normalizado. Nas próximas
importações, a regra é aplicada automaticamente. Ajuste ou remova regras em **Lançamentos → Regras**.
A regra também memoriza o **escopo** (`reimbursable: true` para Profissional e override explícito
`reimbursable: false` para Pessoal): um estabelecimento marcado como Pessoal não volta a virar
Profissional pela heurística automática.

### 5.7 Escopo Pessoal x Profissional (receitas, despesas, estornos e transferências)

O escopo é unificado para **receitas (`INCOME`)** e **despesas (`EXPENSE`/`REFUND`)**, mantendo
compatibilidade com o fluxo de reembolsos e com o cofre blindado:

| Tipo | Pessoal | Profissional |
| --- | --- | --- |
| **Despesa (`EXPENSE`)** | Entra no orçamento pessoal; não é reembolsável; status `NONE`. | Reembolsável; status **Pendente** (ou preserva Recebido/Rejeitado); entra em *Despesas de trabalho* (`/dashboard?view=work`) e nos relatórios CSV/PDF de reembolso. |
| **Receita (`INCOME`)** | Salário/renda própria; não reembolsável. | Receita profissional / reembolso corporativo; **nunca** é despesa pendente de reembolso; é priorizada como candidata em *Vincular Reembolso Recebido* (exceto `PAYROLL`). |
| **Estorno (`REFUND`)** | Herda o escopo pessoal, sem pendência. | Herda o escopo profissional, sem poluir o orçamento pessoal. |
| **Transferência (`TRANSFER`)** | Escopo neutro travado (**N/A**, desabilitado). | Escopo neutro travado (**N/A**, desabilitado) — não distorce totais pessoais nem corporativos. |

- **Na tela Lançamentos (`/transacoes`):** a coluna **Escopo** traz o alternador inline
  **Pessoal | Profissional** com atualização otimista (`PATCH /api/transactions/[id]`). Após alternar,
  o toast rápido oferece **Memorizar para este estabelecimento** (`memorizeScopeRule: true`) e
  **Aplicar aos demais iguais (N)** (`PATCH /api/transactions/bulk-scope`). Os filtros rápidos
  **Todas | Pessoal | Profissional** combinam com tipo, categoria, período e busca, e um resumo compacto
  da listagem filtrada mostra, com `AmountValue`: **Receitas Pessoais**, **Receitas Profissionais /
  Reembolsos**, **Despesas Pessoais** e **Despesas Profissionais / Reembolsáveis** (com pendente
  profissional).
- **Seleção múltipla em lote:** a barra flutuante mantém *Alterar categoria* e adiciona **Marcar como:
  Pessoal | Profissional** com o checkbox **Memorizar regras para os estabelecimentos**. Transferências
  selecionadas são ignoradas; se houver despesa profissional já recebida, o app pede confirmação e
  estorna o cofre atomicamente (`max(0, saldo - totalEstornado)`) antes de aplicar o escopo Pessoal.
- **Regra automática unificada:** a mesma função `inferScopeWithReason(...)` é usada no cadastro, nas
  APIs e no wizard, com esta prioridade determinística:
  1. `MerchantRule` do usuário — respeita `reimbursable: true` e o override explícito `reimbursable: false` (estabelecimento marcado como Pessoal não volta a virar Profissional), com isolamento de tipo (regra de saída ignorada em `INCOME` e vice-versa); motivo `merchant_rule`.
  2. Mobilidade/apps — Uber, 99, 99app, táxi, Cabify e InDrive (`deslocamento-uber` ou descrição) → `PROFESSIONAL` com motivo `rideshare_policy`, inclusive dentro da RMSP.
  3. Viagem fora da RMSP — hospedagem, combustível, pedágio, refeição e serviços de viagem (hotel, pousada, posto, restaurante, passagem, aéreo, estacionamento etc.) fora da Região Metropolitana de São Paulo → `PROFESSIONAL` com motivo `travel_outside_rmsp`.
  4. Categoria (`INCOME`) — categoria `reembolsos` ou crédito empresarial compatível (não `PAYROLL`) → sugestão `PROFESSIONAL` com motivo `category_default` e `isReimbursable: false`.
  5. Fallback → `PERSONAL` (`category_default`).
  `TRANSFER` é sempre neutro (`PERSONAL`, `isReimbursable: false`); `REFUND` herda o escopo sem pendência.

### 5.8 Alterar o tipo de um lançamento (Entrada, Saída, Estorno e Transferência)

No modal de edição de **Lançamentos** (`/transacoes`), o campo **Tipo de lançamento** permite trocar
qualquer lançamento — manual ou importado — entre **Entrada** (`INCOME`), **Saída** (`EXPENSE`),
**Estorno** (`REFUND`) e **Transferência** (`TRANSFER`). A troca é segura e respeita a contabilidade:

- **Categoria compatível automática:** ao trocar entre fluxos (por exemplo, Saída → Entrada), o app
  atualiza a lista de categorias e pré-seleciona a categoria fallback correta — **Outras Receitas**
  para Entrada ou **Outros** para Saída/Estorno — mostrando um aviso imediato com a categoria
  aplicada. Se você escolher manualmente uma categoria incompatível e salvar, o servidor recusa com
  mensagem clara (`422`) sem alterar o lançamento. Trocar Saída ↔ Estorno preserva a categoria.
- **Escopo e reembolso:** **Transferência** fica sempre neutra (Pessoal/N/A), **Entrada** nunca vira
  pendência de reembolso e **Saída** Profissional assume o status **Pendente** (padrão). Se você
  alterar o tipo de uma despesa Profissional já **Recebida**, o app mostra o alerta âmbar **“Estornar
  do cofre de reembolsos?”** antes de salvar; ao confirmar, o valor é estornado atomicamente do cofre
  blindado (`max(0, saldo - valor)`, nunca negativo).
- **Lançamentos conciliados automaticamente:** se o lançamento estiver vinculado a uma conciliação —
  **Transferência entre contas próprias**, **Fatura conciliada** (pagamento de fatura) ou
  **Adiantamento / Salário conciliado** (holerite) — o modal explica o motivo do vínculo. Ao escolher
  outro tipo, o botão muda para **“Desvincular e alterar tipo”** e um modal de confirmação explícito
  é exibido. Ao confirmar, o vínculo é removido de forma atômica; no caso de transferência entre
  contas próprias, a outra ponta também é desvinculada e restaurada com o tipo oposto coerente (por
  exemplo, se a ponta editada vira Entrada, a oposta volta a ser Saída) e com categoria compatível
  (fallback automático se necessário), sem registros órfãos. Se você preferir não alterar, use
  **Manter atual** ou cancele.
- **Proteção contra reversões automáticas:** sempre que você altera o tipo, o lançamento recebe o
  selo discreto **“Tipo ajustado manualmente”** e passa a ser respeitado pelas reconciliações
  automáticas (importações futuras não o convertem de volta em Transferência) e pela substituição
  assistida do diff. Apenas a ação explícita de reconciliar novamente pode reconvertê-lo.
- **Cores e idioma:** o valor atualiza imediatamente a cor semântica — verde para Entrada/Estorno,
  vermelho para Saída e azul para Transferência —, as mudanças são recalculadas no Dashboard e na
  Evolução Mensal, e o **Modo Discreto** (`Ctrl/Cmd+Shift+H`) continua mascarando os montantes. Os
  rótulos e mensagens de erro (incluindo `400`, `409` e falhas de rede) são exibidos no idioma ativo
  (Português ou English).

### 5.9 Corrigir manualmente o valor de um lançamento importado

Se um lançamento importado tiver sido gravado com um valor incorreto (por exemplo, um erro de
leitura do arquivo), abra a edição em **Lançamentos** (`/transacoes`) e digite o valor correto. O app
diferencia claramente o valor original do documento do valor corrigido por você:

- **Alerta antes de salvar:** ao alterar o campo **Valor** de um lançamento importado, o modal exibe
  um alerta âmbar informando que, ao salvar, o novo valor será marcado como **valor ajustado
  manualmente** e não como valor importado do documento.
- **Indicador persistente:** depois de salvar, o lançamento recebe o selo **“Valor ajustado
  manualmente”** na lista de Lançamentos, na tabela do Dashboard, no drill-down e na revisão de
  duplicidades. Ao reabrir a edição, o selo aparece no topo do modal junto com um alerta lembrando que
  aquele valor não corresponde ao valor originalmente importado do documento.
- **Recálculo automático:** o Dashboard, a Evolução Mensal e os snapshots do mês são recalculados
  imediatamente com o valor corrigido; se você também mudar a data para outro mês, o mês de origem
  deixa de contabilizar o lançamento.
- **Proteções:** editar outros campos (como descrição ou categoria) não remove o selo. O indicador só
  é limpo quando você o desmarca explicitamente pela API sem alterar o valor, ou quando uma
  reimportação/substituição assistida traz um valor **diferente** do documento (nesse caso o valor do
  documento passa a valer). Se o documento reimportado tiver exatamente o mesmo valor já salvo, o selo
  é preservado. Lançamentos **manuais** (criados por você, não importados) nunca recebem esse selo.
- **API:** o parâmetro `manualAmountOverride` (`true`/`false`) pode ser enviado no
  `PATCH /api/transactions/[id]`; alterar `amount` de um lançamento importado já marca o indicador
  automaticamente e um `manualAmountOverride: false` enviado junto não consegue suprimir essa marcação.
- **Privacidade:** a auditoria registra apenas sinalizadores (`amountChanged` e
  `manualAmountOverride`), nunca o valor ou a descrição do lançamento.

> **Correção antes de importar:** você também pode corrigir o valor e o tipo diretamente na
> pré-visualização sanitizada de `/importar`, antes de enviar. O lançamento já entra com os selos
> **“Valor ajustado manualmente”** e/ou **“Tipo ajustado manualmente”** — veja a seção 6.17.

---

## 6. Importação de extratos e documentos

O importador aceita **seis tipos de documento**. Escolha o tipo correto antes de enviar o arquivo: o
parser e os metadados extraídos mudam conforme o tipo.

### 6.1 Tipos de documento

| Tipo | O que é extraído |
| --- | --- |
| Extrato bancário | Saldos, limite e uso do cheque especial (quando informado), entradas recorrentes e extras, Pix, débitos automáticos, seguros, assinaturas, juros de limite e IOF. Reconhece automaticamente Itaú Uniclass, CAIXA “Extrato por período” e extratos dos principais bancos brasileiros. |
| Folha de pagamento / holerite | Vencimentos e descontos detalhados com base legal, INSS/IRRF, adiantamento (transferência), PLR, férias/1/3/abono, FGTS informativo, bases, consignados, competência x data de pagamento e a **Renda Líquida Real**. |
| Fatura de cartão de crédito | Compras à vista, parcelas `XX/YY`, saldo futuro comprometido, estornos abatidos da compra correspondente, limite/CET e compras parceladas das próximas faturas. |
| Financiamento de veículo | Sistema PRICE/SAC, parcela, CET mensal e anual, parcelas pagas/restantes, saldo presente, saldo a prazo e economia na quitação. |
| Financiamento imobiliário | Os mesmos campos do financiamento de veículo, com foco em saldo presente vs. a prazo. |
| Outras despesas e boletos | Contas de consumo, boletos e recibos categorizados automaticamente. |

### 6.2 Formatos suportados

| Formato | Como é lido |
| --- | --- |
| CSV / TSV | Papaparse no navegador, com detecção robusta de delimitador (`;`, TAB, `,`, `|`), cabeçalho e colunas de débito/crédito. |
| Excel (`.xlsx`, `.xls`, `.xlsm`, `.xlsb`, `.ods`) | SheetJS no navegador, com múltiplas abas, datas seriais, valores `(100,00)`/`100,00-`/`D`/`C` e cabeçalho abaixo de linhas de resumo. |
| OFX | Parser próprio para `STMTTRN`, com direção de crédito/débito. |
| PDF textual | `pdfjs-dist` com **reconstrução espacial**: agrupa texto por coordenadas, detecta 1 ou 2 colunas, reconstrói tabelas de extrato de 7 colunas (Data Mov., Nr. Doc, Histórico/Complemento, Favorecido, CPF/CNPJ, Valor, Saldo), une transações quebradas e infere o ano de datas `DD/MM`. |
| PDF escaneado | OCR local com `tesseract.js` quando o PDF não tem texto selecionável (padrão: 12 páginas, ajustável). |
| Imagem (PNG/JPG/JPEG/WebP) | OCR local com `tesseract.js`, 100% no navegador, usando os assets servidos pelo próprio site em `/ocr/`. |

Limites da importação: arquivo de até **8 MB** no navegador e payload de até **2 MB** e **5.000
linhas** por lote no servidor (o classificador inteligente aceita até **32 KB** de texto e 500
linhas). Uploads acima dos limites recebem `PAYLOAD_TOO_LARGE`; excesso de requisições recebe
`RATE_LIMITED` com indicação de espera.

### 6.3 Leitura inteligente de layout

- **Colunas lado a lado:** faturas com duas colunas de lançamentos são reconstruídas na ordem correta;
  descrições longas da coluna esquerda não invadem as compras da direita.
- **Junção geométrica de fragmentos:** o texto do PDF é reunido pela distância real entre os fragmentos.
  Kerning da mesma palavra/número é colado (`14` + `5,91` → `145,91`, `15` + `,33` → `15,33`,
  `1.234` + `,56` → `1.234,56`, `04` + `/09` → `04/09`), enquanto espaços reais de palavra/coluna viram
  um único espaço. Datas com espaço acidental (`04 /09`) são normalizadas e não descartam a linha.
- **Linhas quebradas:** uma transação dividida em até 4 linhas é unida, mesmo quando o valor aparece
  antes da descrição.
- **Datas sem ano:** em faturas, o ano é inferido pelo vencimento/fechamento do cabeçalho, incluindo a
  virada dezembro/janeiro.
- **Ruído ignorado:** saldo diário acumulado, ficha de compensação, instruções legais, SAC/ouvidoria e
  simulações de parcelamento não entram como lançamentos.
- **Futuros separados:** lançamentos futuros, saídas agendadas e compras das próximas faturas aparecem
  em uma seção própria e não somam como despesa efetivada.
- **Abas de planilha:** quando o arquivo tem mais de uma aba, você escolhe quais importar.
- **Extratos bancários em 4 camadas:** adaptadores dedicados (Itaú Uniclass e CAIXA “Extrato por
  período”), catálogo de perfis dos principais bancos (palavras-chave, COMPE/ISPB), fallback
  heurístico universal (PDF/OCR, CSV/TSV, Excel/ODS e OFX) e smart-parse sanitizado + mapeamento
  manual assistido — detalhados na seção 6.12.
- **Layout, confiança e camada (neutros):** no topo da pré-visualização de extrato você vê apenas
  rótulos neutros por camada — **Extrato reconhecido (padrão dedicado)**, **Extrato reconhecido
  (perfil)**, **Extrato bancário (genérico)** ou **Mapeamento manual** —, a confiança (%) e a camada
  (1–4). O seletor **Layout do extrato (detecção local)** permite forçar **Automático (por confiança)**,
  **Extrato bancário (genérico)** ou **Mapeamento manual**. Nenhum nome, sigla, COMPE/ISPB, logotipo ou
  cor de banco aparece no DOM, nos avisos, nos erros ou no payload; o nome do arquivo também não é
  exibido (apenas “Arquivo local selecionado · N KB”).
- **Selo de saldo:** o app valida localmente `Saldo Inicial + Entradas − Saídas = Saldo Final`
  (tolerância de R$ 0,02) e exibe **Saldo reconciliado**, **Divergência de saldo** (aviso) ou
  **Saldo não verificável** quando o documento não traz dados suficientes. Nos extratos CAIXA, cada
  lançamento também é conferido contra o saldo corrente impresso linha a linha; se um valor sem
  vírgula (ex.: `538 D`) coincidir exatamente com os centavos da movimentação (`R$ 5,38`), ele é
  corrigido e o extrato fica **Saldo reconciliado**; qualquer divergência que não possa ser reparada
  com segurança deixa o selo como **Divergência de saldo** e gera aviso.
- **CAIXA “Extrato por período”:** suporta cabeçalho Cliente/Conta/Data/Mês/Período, seções
  “Lançamentos do dia”/“Lançamentos”, ordem reversa normalizada, “SALDO DIA”, `#PESSOAL`, 7 colunas,
  timestamps com espaçamento variável, sufixos C/D com ou sem `R$`, multipágina/rodapés e OCR ou PDF
  textual/CSV. `DEBITO PRESTACAO HAB` é tratado como débito automático; transferências para o próprio
  titular (inclusive Favorecido truncado) viram Transferência neutra marcada **A revisar**. Valores
  são interpretados em centavos por uma fonte única, que rejeita espaços internos e formatos
  malformados; o `SALDO ANTERIOR` pode aparecer em linha separada (`#PESSOAL` / `R$ 87,51 C`).
- **Seletor obrigatório de conta anonimizada:** todo extrato (`BANK_STATEMENT`) exige a escolha da
  conta de destino antes de confirmar. Quando o token efêmero (perfil + 4 últimos dígitos) casa via
  HMAC com uma conta ativa, o wizard pré-seleciona a conta correspondente (ex.: `Conta 01`) e permite
  trocar; quando não há correspondência confiável (outra conta, layout genérico, smart-parse/mapeamento
  manual ou ausência de sufixo), o envio fica bloqueado até você escolher **“Associar à conta existente
  (Conta 01...)”** ou **“Criar nova conta anonimizada (Conta 02...)”**. Um aviso claro mostra o rótulo
  selecionado: *“Este extrato atualizará apenas o saldo da Conta 01”* (ou *“Uma nova conta anonimizada
  (Conta 02) será criada; este extrato atualizará apenas o saldo dela.”*). As contas usam somente
  rótulos neutros; nenhum nome/código/marca de banco é exibido ou armazenado.
- **Limite de cheque especial:** a atualização é isolada por conta. Se o extrato não informar limite de
  cheque especial (ex.: CAIXA e bancos digitais), o limite já cadastrado naquela conta é preservado; ele
  só é atualizado quando o documento traz um limite explícito positivo.

### 6.4 OCR local

Quando o documento é uma imagem ou um PDF escaneado, o texto é reconhecido por OCR **dentro do
navegador** (tesseract.js em português e inglês). O arquivo original e as imagens renderizadas nunca
saem do dispositivo; apenas o texto reconhecido é usado pelos parsers locais. PDFs escaneados são
renderizados em alta resolução (escala 5, fundo branco) antes do OCR para preservar pontuação de
valores, sufixos `C/D` e colunas de extratos com fonte pequena — o parser CAIXA também tolera pequenos
ruídos de OCR, como hora sem `:` ou separador `—` entre colunas. O limite de páginas do OCR
(padrão 12) pode ser ajustado na tela de importação.

Os componentes do OCR (worker, núcleo WASM e modelos treinados `por`/`eng`) são **self-hosted**:
carregados exclusivamente de `/ocr/` no próprio domínio, com integridade SHA-256 verificada no build
(`npm run ocr:vendor`). Nenhuma requisição é feita a CDNs de terceiros — o navegador só baixa os
modelos da própria aplicação (a primeira utilização pode levar alguns segundos a mais). O `pdfjs-dist`
também roda com worker local e `isEvalSupported: false`.

### 6.5 Fluxo em cinco etapas

1. **Escolher o tipo de documento** — extrato, holerite, fatura, financiamento ou outras despesas.
2. **Selecionar o arquivo** — o arquivo permanece na memória do navegador.
3. **Processar localmente** — o parser (ou o OCR) é executado e os metadados numéricos são calculados.
   Se a heurística reconhecer outro tipo, o app sugere a troca com um clique.
4. **Revisar e sanitizar** — confira receitas, despesas, lançamentos futuros e contratos (o lote é
   limitado a 5.000 linhas e 2 MB; divida arquivos maiores); edite
   categorias e escopo em lote (o seletor em lote agrupa **Entradas** e **Saídas**, e o seletor de cada
   linha mostra apenas categorias compatíveis com o tipo; categorias personalizadas com palavras-chave
   são reconhecidas automaticamente). A coluna **Escopo** exibe o `<ScopeToggle />` (Pessoal |
   Profissional) acompanhado do `<ScopeReasonBadge />` (*Regra memorizada*, *Fora da RMSP*, *Mobilidade /
   apps*, *Categoria* ou *Manual*), com `TRANSFER` travado em **N/A**; ao alterar o escopo de uma linha,
   o aviso local permite **Aplicar aos demais iguais (N)** e **Memorizar regra para este estabelecimento**
   (`POST /api/merchant-rules`), e o aviso de categoria mantém **Aplicar aos demais iguais** e
   **Memorizar para este estabelecimento**. Acima da tabela, os chips **Todas | Pessoal | Profissional |
   A revisar** filtram a pré-visualização — *A revisar* destaca itens ambíguos (mobilidade/apps,
   combustível, refeição, viagem/hotel ou créditos Pix/TED não `PAYROLL` sem regra memorizada) — e o
   seletor **Definir escopo das linhas filtradas: Pessoal | Profissional** aplica o escopo em lote às
   linhas visíveis. A barra de **Resumo ao vivo** atualiza a cada clique com `AmountValue` (Receitas
   Pessoais/Profissionais e Despesas Pessoais/Profissionais) e o selo de privacidade mostra o que foi
   removido. Depois do processamento (e da escolha de conta em extratos), o cartão **Conferência com
   lançamentos já importados** mostra o status e as diferenças lado a lado — veja a seção 6.16.
   Na própria tabela você pode editar o valor e o tipo de cada linha, acompanhar a **prova de fechamento
   da fatura**, revisar as **linhas ignoradas** e confirmar divergências — veja a seção 6.17.
5. **Confirmar** — somente o payload sanitizado (com `scope` por linha; sem nome de arquivo, PII ou
   texto livre) é enviado. O envio fica bloqueado enquanto houver alerta de valor fragmentado não
   revisado, erro de digitação, linha ignorada suspeita ou divergência de fechamento sem confirmação
   consciente (seção 6.17). Se houver créditos `INCOME` `PROFESSIONAL` (não `PAYROLL`) e despesas
   pendentes, o resumo final exibe o botão **Vincular Reembolsos Recebidos** → `/dashboard?view=work`.

### 6.6 O que é removido

- CPF e CNPJ completos **ou parcialmente mascarados** (`***.123.456***`, `***.123.456-**`,
  `###.123.456-##`, `XXX.123.456-XX`, `**.***.***/0001-**`, `XX.XXX.XXX/0001-XX`), raiz de CNPJ de MEI
  e PIS/NIS/PASEP
- Números de cartão (completo ou mascarado `XXXX`) e linha digitável de boleto
- Agência e conta, incluindo contas CAIXA/multibanco após rótulos de conta
  (`DDDD/DDDD.DDDDDDDDDDDD-D` e `DDDD.DDD.DDDDDDDDDD-D`)
- IBAN
- Chaves Pix (e-mail, telefone, CPF, aleatória/UUID)
- Endereços, CEP e telefone
- Nome do titular (detectado no cabeçalho, mesmo sem rótulo), **variantes truncadas** (prefixo de 2+
  tokens significativos, ignorando acentos, caixa e preposições) e nomes de funcionários
- Nomes de terceiros em Pix/TED, preservando empresas e estabelecimentos (em extratos CAIXA, o nome
  comercial de Favorecido só é mantido quando é claramente pessoa jurídica; CPF/CNPJ e nomes de pessoa
  física nunca entram na descrição)
- Matrícula e números de contrato/protocolo
- Homoglyphs de fontes bancárias são normalizados antes da checagem
- Rodapés institucionais (Alô CAIXA, SAC, Ouvidoria) e códigos internos curtos de documento
  (`Nr. Doc`) são descartados localmente e não viram descrição, telefone ou dado enviado

### 6.7 Metadados agregados

Além dos lançamentos, o app calcula metadados **apenas numéricos** por documento (por exemplo: saldo
atual, limite de cheque especial, limite do cartão, CET mensal/anual, saldo a prazo e economia na
quitação). O lote também guarda `scopeSummary` apenas com contadores/valores numéricos
(`personalCount`, `professionalCount`, `personalExpenseTotal`, `professionalExpenseTotal`,
`professionalIncomeTotal`), recalculados no servidor. Em extratos, `metadata.bank` aceita apenas campos
fechados adicionais (`accountId` — id opaco da conta anonimizada —, `balanceVerified`, `openingBalance`
e `parserLayer` com os valores fechados `DEDICATED`, `PROFILE`, `GENERIC`, `SMART_PARSE` ou `MANUAL`,
além dos totais numéricos) — nunca nome de arquivo, titular, conta, CPF/CNPJ, texto livre, `bankCode`,
`profileId`, `adapterId` ou nome de banco. O contrato é estrito (Zod `.strict()`), sem PII. Lotes
antigos que ainda contenham identificadores legados (`bankCode`/`profileId`/`adapterId`) são redigidos
automaticamente na leitura/exportação e podem ser limpos de forma idempotente no banco pela rotina
`npm run import:clean-metadata`, preservando `balanceVerified` e `openingBalance`.

### 6.8 Contratos e dívidas

Em financiamentos, a seção **Contratos e saldos** permite salvar o contrato identificado diretamente
na sua lista de dívidas (ou atualizar um contrato existente). O resultado aparece imediatamente no
Dashboard, na classificação N1–N4 e no Parecer do Consultor.

### 6.9 Reconciliação anti-duplicidade

Quando um lançamento é o **pagamento de uma fatura** ou a **parcela de um financiamento já cadastrado**
em dívidas, ele é marcado como conciliação e gravado como **transferência**. Assim ele não soma como
nova despesa no fluxo de caixa e não distorce o parecer. Você pode revisar a conciliação na
pré-visualização antes de enviar.

**Compras do cartão x pagamento da fatura (extrato ↔ fatura):**

- As compras detalhadas da fatura entram como despesas (`EXPENSE` com forma de pagamento **Crédito**).
  O pagamento da fatura no extrato bancário (descrições como `PAGTO CARTAO`, `PAGAMENTO FATURA`,
  `FATURA CARTAO`, `ITAU UNICLASS`, `INT PAG TIT`, `DEBITO AUTOMATICO CARTAO`, `CARTOES ITAU`,
  `NUBANK`, `BRADESCO CARTOES`, `SANTANDER CARTAO`, `BB CARTAO`, `XP CARTAO`, `C6 CARTAO` etc.) é
  reconhecido automaticamente e convertido em **transferência**, vinculado à fatura correspondente,
  **em qualquer ordem de importação** (extrato antes ou fatura antes).
- O casamento considera faturas com vencimento ou fechamento entre **7 dias antes e 15 dias depois**
  da data do pagamento e aceita: valor igual ao total da fatura (tolerância de **R$ 1,00 ou 2%** para
  encargos/IOF), valor igual à soma das compras já vinculadas ao ciclo ou **pagamento parcial**
  explícito quando já existem compras importadas daquele ciclo.
- O pagamento conciliado nunca é somado novamente às despesas — as compras contam uma única vez e o
  pagamento fica como **Transferência** com o selo `Fatura conciliada (Transferência — não somada nas
  despesas)`, tanto no Dashboard quanto em **Lançamentos**.
- Você também pode forçar a conciliação manualmente em uma despesa do extrato (`Boleto`, `Débito
  Automático`, `Pix` ou `TED/DOC`) pelo botão **“Conciliar como pagamento de fatura”** na tabela do
  Dashboard ou em **Lançamentos**.
- Importações antigas são saneadas automaticamente após cada importação (e sob demanda pelo endpoint
  de reconciliação): pagamentos duplicados são convertidos em transferência e os consolidados mensais
  são recalculados.

### 6.10 Deduplicação e detecção de documento já importado

Cada linha gera uma impressão digital SHA-256 de `data + valor + descrição limpa`. Além disso, o app
calcula **no seu navegador** um hash SHA-256 do conteúdo do arquivo (`contentHash`) — o arquivo e o
nome do arquivo nunca são enviados. O `contentHash` é um SHA-256 determinístico do documento local, usado apenas para deduplicação (não é salgado nem criptográfico). Ao reimportar um documento, o wizard compara o hash e os
lançamentos com o que já foi importado e mostra um dos três status: **Documento novo**, **Documento
idêntico já importado em [data]** ou **Já importado com diferenças**. Reimportar um documento idêntico
não duplica nada e o envio fica bloqueado. Veja a seção 6.16 para revisar diferenças e substituir
lançamentos com segurança.

**Proteção adicional contra duplicidades (v1.10).** Mesmo quando o hash/fingerprint não coincide (por
exemplo, um lote antigo sem `contentHash`, uma descrição ligeiramente diferente ou a reimportação do
mesmo extrato em uma **conta nova**), o wizard sinaliza linhas suspeitas por **data + valor +
instituição/conta anonimizada** — inclusive duplicidades **dentro do próprio arquivo** e transações
legadas **sem conta**. Essas linhas aparecem no banner **“Possível lançamento em duplicidade”** com a
ação padrão **Não lançar**; para lançar mesmo assim é preciso escolher **Lançar mesmo assim** na
linha ou **Descartar todas as duplicidades exatas** para manter o padrão seguro. Veja a seção 23.

### 6.11 Categorização e reembolso automáticos

- O dicionário de palavras-chave classifica a descrição limpa.
- A regra única de escopo/reembolso automático (`inferScopeWithReason`) segue esta prioridade determinística:
  1. `MerchantRule` do usuário — respeita `reimbursable: true` e o override explícito `reimbursable: false` (estabelecimento marcado como Pessoal não volta a virar Profissional), com isolamento de tipo (regra de saída ignorada em `INCOME` e vice-versa); motivo `merchant_rule`.
  2. Mobilidade/apps — Uber, 99, 99app, táxi, Cabify e InDrive (`deslocamento-uber` ou descrição) → `PROFESSIONAL` com motivo `rideshare_policy`, inclusive dentro da RMSP.
  3. Viagem fora da RMSP — hospedagem, combustível, pedágio, refeição e serviços de viagem (hotel, pousada, posto, restaurante, passagem, aéreo, estacionamento etc.) fora da Região Metropolitana de São Paulo → `PROFESSIONAL` com motivo `travel_outside_rmsp`.
  4. Categoria (`INCOME`) — categoria `reembolsos` ou crédito empresarial compatível (não `PAYROLL`) → sugestão `PROFESSIONAL` com motivo `category_default` e `isReimbursable: false`.
  5. Fallback → `PERSONAL` (`category_default`).
  `TRANSFER` é sempre neutro (`PERSONAL`, `isReimbursable: false`); `REFUND` herda o escopo sem pendência.
- No wizard `/importar`, a pré-visualização mostra o motivo da pré-classificação no `<ScopeReasonBadge />`
  e permite revisar itens ambíguos no filtro **A revisar** antes de confirmar; o servidor reaplica as
  mesmas regras por tipo (`INCOME`, `EXPENSE`, `REFUND`, `TRANSFER`) e persiste apenas contadores
  numéricos agregados em `ImportBatch.metadata.scopeSummary`.

### 6.12 Reconhecimento multi-instituição e arquitetura em 4 camadas

O app classifica automaticamente o tipo do documento (extrato, fatura, holerite, financiamento ou
outras despesas) por heurística local. A IA externa é opt-in e fica desativada por padrão: exige
`SMART_PARSE_AI_ENABLED=true` **e** `GEMINI_API_KEY`; quando ambos estão presentes, a classificação
pode usar Gemini com saída estruturada (até 14.000 caracteres e 200 linhas). Em ambos os casos,
somente texto sanitizado é enviado ao servidor.

Para **extrato bancário**, o motor escolhe deterministicamente o adaptador por score de confiança,
em quatro camadas:

1. **Adaptadores dedicados (alta precisão):** **Itaú Uniclass** (regras preservadas de saldo, limite
   da conta/cheque especial, lançamentos agendados, encargos/IOF, seguros, assinaturas e débitos
   automáticos) e **CAIXA — “Extrato por período”** (cabeçalho Cliente/Conta/Data/Mês/Período,
   seções “Lançamentos do dia”/“Lançamentos”, ordem reversa normalizada, “SALDO DIA”, `#PESSOAL`,
   7 colunas, timestamps variáveis, sufixos C/D com ou sem `R$`, multipágina/rodapés, OCR ou PDF
   textual/CSV).
2. **Perfis declarativos de bancos:** Banco do Brasil (001), Santander (033), Banrisul (041), Banco
   Inter (077), CAIXA (104), BTG Pactual (208), Bradesco/Next (237), Nubank (260), PagBank (290),
   Mercado Pago (323), C6 Bank (336), Itaú/Iti (341), PicPay (380), Cora (403), Safra (422), Sicredi
   (748) e Sicoob (756), além de detecção por COMPE (3 dígitos), ISPB (8 dígitos) ou `<BANKID>` em OFX.
3. **Fallback heurístico universal:** qualquer banco/layout em PDF (1–2 colunas ou OCR), CSV/TSV,
   Excel/ODS e OFX, com união de descrições quebradas, detecção automática de ordem
   crescente/decrescente, filtro de linhas de saldo/ruído e warnings de baixa confiança — nunca falha
   em silêncio.
4. **Assistente + mapeamento manual:** quando a camada 3 tem baixa confiança (< 55%) e
   `SMART_PARSE_AI_ENABLED=true` e `GEMINI_API_KEY` estão configurados, uma amostra compacta sanitizada (80 linhas / 30.000 caracteres, dentro do limite de 32 KB / 500 linhas do endpoint) pode ser enviada ao smart-parse; a IA recebe no máximo 14.000 caracteres e 200 linhas estruturadas; sem opt-in ou
   em falha da IA, o fallback heurístico é imediato. Para arquivos tabulares ambíguos
   (CSV/TSV/Excel/ODS), o cartão **Mapeamento manual assistido** permite escolher as colunas de Data,
   Descrição, Valor (ou Crédito/Débito), coluna Tipo D/C opcional, a linha inicial e inverter o sinal
   — tudo no navegador.

No topo da pré-visualização do wizard, você vê o **seletor neutro “Layout do extrato (detecção
local)”** (Automático, Extrato bancário (genérico) ou Mapeamento manual), o **badge neutro por camada**
(*Extrato reconhecido (padrão dedicado)*, *Extrato reconhecido (perfil)*, *Extrato bancário (genérico)*
ou *Mapeamento manual*), a **confiança (%)** e a **camada (1–4)**, o **selo de reconciliação de saldo** e
o **seletor obrigatório de conta anonimizada**. A validação local usa `Saldo Inicial + Entradas −
Saídas ≈ Saldo Final` com tolerância de R$ 0,02; divergências geram apenas um aviso não bloqueante.
Quando o extrato deixa de informar limite, o limite da conta é preservado. Nenhum nome/sigla/COMPE/
ISPB/logotipo/cor de instituição é exibido no wizard, nas APIs ou nas exportações.

**Privacidade e mesma titularidade no extrato CAIXA:** a comparação de titularidade (nome completo,
prefixo de 2+ tokens significativos para Favorecido truncado ou CPF mascarado compatível) ocorre 100%
no navegador. Transferências Pix/TED/DOC entre contas do mesmo titular viram **Transferência** neutra
e recebem a marca **“A revisar: transferência entre contas do mesmo titular”** (também destacada pelo
filtro **A revisar**) para não inflar receitas/despesas. `DEBITO PRESTACAO HAB` e correlatos são
tratados como **Débito Automático** e podem ser reconciliados com uma dívida imobiliária
(`REAL_ESTATE`) já cadastrada. A descrição enviada usa apenas Histórico/Complemento (sem CPF/CNPJ nem
nome de pessoa física); nome de empresa em Favorecido é preservado quando claramente pessoa jurídica.

**Multi-conta anonimizada e limite de cheque especial:** você pode manter várias contas bancárias no
mesmo usuário, cada uma identificada apenas por um rótulo neutro gerado sequencialmente no servidor
(`Conta 01`, `Conta 02`, `Conta 03`...), editável com validação que bloqueia nomes/termos de
instituições bancárias, CPF/CNPJ, fórmulas/URLs e sequências longas de dígitos. O wizard de importação
sempre exige a escolha explícita da conta de destino: quando o token efêmero (perfil + 4 últimos
dígitos, somente em memória) casa via `HMAC-SHA256` com uma conta ativa, a conta é pré-selecionada e
pode ser trocada; caso contrário, você escolhe **“Associar à conta existente (Conta 01...)”** ou
**“Criar nova conta anonimizada (Conta 02...)”**, com o aviso *“Este extrato atualizará apenas o saldo da
Conta 01/02...”*. O token efêmero nunca é persistido nem logado; apenas o hash HMAC opaco e a versão da
chave (`ACCOUNT_HASH_PEPPER` ≥ 32 bytes, obrigatório em produção) ficam no banco. **Nenhum nome, sigla,
COMPE/ISPB, logotipo ou cor de banco** é armazenado, exibido no DOM/RSC/API/erros/auditoria ou
exportado. Quando o extrato não informa limite de cheque especial (ex.: CAIXA e bancos digitais), o
limite já cadastrado naquela conta é preservado; ele só é atualizado quando o documento informa um limite
explícito positivo. Contas podem ser arquivadas (`isActive=false`) sem apagar o histórico, saindo do
consolidado e do filtro até serem reativadas.

### 6.13 Sincronização automática do painel

Ao confirmar a importação, o app atualiza automaticamente o que alimenta o Dashboard:

- **Extrato:** atualiza **somente a conta alvo** selecionada (saldo final, saldo inicial do último
  extrato, data de corte e resultado do checksum) e, somente quando o extrato informa um limite
  explícito positivo, o limite de cheque especial (extratos sem limite, como CAIXA e bancos digitais,
  preservam o limite já cadastrado). Se o extrato importado tiver data de corte mais **antiga** que a já
  salva naquela conta (importação retroativa), o saldo, a abertura, a data de corte e o checksum atuais
  **não** são sobrescritos: as transações são gravadas e os snapshots históricos recalculados. Também
  sincroniza seguros, assinaturas, débitos automáticos e doações recorrentes.
- **Transferências entre contas próprias:** ao final da importação (e ao rodar a conciliação), saídas
  `EXPENSE` e entradas `INCOME` com forma de pagamento `PIX` ou `TED/DOC` em contas **diferentes** do
  mesmo usuário, com **valor exato (tolerância R$ 0,00)** e data a até **±1 dia**, são pareadas quando há
  correspondência única e não ambígua. Ambas as pontas viram `TRANSFER`, recebem o mesmo
  `transferGroupId`, o badge **“Transferência entre contas próprias”** e deixam de inflar
  receitas/despesas; os snapshots mensais são reconstruídos. A conversão só ocorre entre contas
  próprias **distintas** com conta identificada (duas transações da mesma conta ou sem conta nunca são
  pareadas — por isso uma entrada e uma saída PIX do mesmo valor e data no mesmo extrato, como
  R$ 2.000,00 em 07/12, permanecem Entrada e Saída). Se houver mais de um candidato possível, nada é
  convertido (evita casamento incorreto). Se você alterar manualmente o tipo de um lançamento (seção
  5.8), importações e reconciliações automáticas não o revertem; apenas a ação explícita de reconciliar
  novamente pode reconvertê-lo.
- **Holerite:** todas as rubricas de vencimento viram receitas na categoria Salário lançadas na data
  de pagamento, os descontos efetivos viram despesas e o adiantamento quinzenal/salarial/13º vira
  sempre transferência (compensação neutra, nunca despesa). Contratos de consignado são controlados por
  banco + hash do contrato: a folha de férias preserva os contratos ativos e, quando uma nova folha
  mensal deixa de listar um contrato antigo, ele é marcado como encerrado/refinanciado. Créditos
  bancários (`Pix` ou `TED/DOC`) recebidos entre 20 dias antes e 5 dias depois da data de pagamento
  cujo valor coincida (tolerância de R$ 0,05) com o adiantamento, o líquido ou a 1ª parcela/adiantamento
  do 13º (base 1301 ou rubrica) viram transferência para não duplicar receitas — mesmo com a descrição
  sanitizada (`TED RECEBIDA - [CNPJ REMOVIDO]`) e em qualquer ordem de importação.
- **Fatura:** dívida consolidada do cartão com fatura, parcelas futuras, limite e CET. Compras em
  duas colunas (como faturas Itaú) são separadas corretamente.
- **Financiamento:** contrato com saldo presente, saldo a prazo, parcelas, PRICE/SAC e CET.
- **Outras despesas:** lançamentos nas datas originais e recálculo dos snapshots mensais.
- **Pagamento de fatura:** o pagamento da fatura no extrato é convertido em transferência e vinculado
  à fatura correspondente (total, soma das compras ou parcial), em qualquer ordem de importação,
  evitando somar a despesa em dobro. Os consolidados mensais (evolução) são recalculados.

Ao final, você vê um resumo com receitas, despesas, saldo atualizado, contratos e recorrências
sincronizados, além do botão **Ver no Dashboard**.

### 6.14 Holerite detalhado (definitivo x provisório)

- O parser reconhece **Demonstrativo de Pagamento** e **Demonstrativo de Pagamento Provisório**,
  inclusive PDFs com acentos corrompidos pelo ERP (mojibake), reparados no navegador.
- **Competência x caixa:** a `REFERÊNCIA` (ex.: `31/janeiro/2027` → `01/2027`) é guardada como
  competência; os lançamentos usam a `DATA DE PAGAMENTO` (ex.: `30/12/2026`).
- **Rubricas:** vencimentos (`0010 Salário Base`, `1806 Adic Insalubridade Médio`, `0040 PLR`,
  `2760 Férias`, `0590 1/3`, `2730 Abono Pecuniário`, `4780 1/3 Abono`) viram receitas; descontos
  efetivos (`0240 eConsignado`, `3323 Assistência Médica`, `3540 Coparticipação`, `5500 IR Retido`,
  `5560 INSS`, `5580 INSS Férias`, `7520 IR Férias`, `5610 Vale Refeitório`, `5616 Vale Alimentação`)
  viram despesas; o adiantamento quinzenal/salarial/13º (`2821 Adiant Quinzenal` e variações como
  `Adiantamento Quinzenal`, `Adiant. Salarial`, `Adiantamento 13º Salário`) vira **sempre
  transferência neutra**, nunca despesa.
- **Fechamento contábil:** o painel valida e exibe
  `Vencimentos − Descontos Efetivos − Adiantamento Quinzenal = Líquido Recebido no Fechamento` (data
  de caixa).
- **BASE / OUTROS nunca é desconto:** bases de INSS/IR, INSS patronal/RAT e FGTS (`1300`, `1301`,
  `1330`, `1331`) são exibidos apenas como indicadores informativos.
- **Provisório → definitivo:** ao importar o definitivo da mesma competência e tipo (folha mensal ou
  férias), o provisório é substituído automaticamente sem duplicar lançamentos. Um provisório
  importado depois do definitivo é ignorado.
- **Consignados:** o rodapé é lido como Banco + hash do contrato (o número completo nunca sai do
  navegador). O `Valor devedor 0,00` significa apenas que a parcela do mês não deixou saldo em aberto
  naquele mês — ele **nunca zera o saldo total de quitação**. Quando uma nova folha deixa de listar
  contratos antigos (ex.: Banco 908 → Banco 341), eles são encerrados/refinanciados.
- **Privacidade:** nome, matrícula, CNPJ do empregador, banco/agência/conta e contratos completos são
  descartados localmente antes de qualquer envio.

### 6.15 Forma de pagamento automática

O campo `paymentMethod` é inferido por tipo de documento e descrição:

| Origem | Forma de pagamento |
| --- | --- |
| Holerite | `PAYROLL` (Folha) |
| Fatura de cartão | `CREDIT_CARD` (Crédito) |
| Extrato/CSV/Excel/OFX com Pix | `PIX` |
| Compra débito / cartão de débito | `DEBIT_CARD` |
| Débito automático / recorrente | `AUTO_DEBIT` |
| Boleto / pagamento de fatura | `BOLETO` |
| TED / DOC / transferência | `TED_DOC` |
| Saque / caixa eletrônico | `CASH` |
| Demais lançamentos | `OTHER` |

### 6.16 Revisão de diferenças e substituição assistida

Depois que o arquivo é processado localmente (e, no caso de extrato bancário, após você escolher a
conta de destino), o wizard consulta os lançamentos já importados **sem salvar nada** e exibe um
cartão de conferência:

- **Banner de status e contadores** — *Documento novo*, *Documento idêntico já importado em [data]* ou
  *Já importado com diferenças*, seguido de `X novos · Y idênticos (ignorados) · Z com diferenças`.
  Os lançamentos idênticos são ignorados automaticamente.
- **100% idêntico** — se todos os lançamentos já existem e não há diferença de metadados, o app mostra
  o aviso *“100% dos lançamentos são idênticos aos já importados”* com um atalho **Voltar ao Dashboard**
  e mantém o botão de envio desabilitado. Nenhuma duplicação é criada.
- **Painel “Revisar diferenças encontradas”** — para cada lançamento com diferença, o painel mostra
  lado a lado **Atual no sistema × Novo no arquivo** (data, valor, descrição limpa, parcelas, forma de
  pagamento ou campos do contrato de financiamento), a variação (delta) e selos quando há **curadoria
  manual preservada**, **conciliação vinculada preservada**, **valor ajustado manualmente**,
  **impacto no cofre blindado** ou **provisório bloqueado**. Escolha por linha:
  - **Manter atual** (padrão seguro) — preserva o lançamento que já está no sistema;
  - **Substituir** — atualiza data, valor, descrição, parcelas e forma de pagamento, mantendo
    categoria, regra de comerciante, escopo, status de reembolso e vínculos de conciliação que você
    já tinha ajustado. Se o valor do documento for diferente do valor atual, o selo “Valor ajustado
    manualmente” é removido e o valor do documento passa a valer; se o valor não mudar, o selo é
    preservado;
  - **Importar como novo** — adiciona o lançamento do arquivo sem alterar o existente.
  Use **Manter todos os atuais** ou **Substituir todos** para aplicar a mesma decisão ao lote.
- **Alerta de metadados do cabeçalho** — quando saldos, limite de cheque especial, totais/encargos do
  cartão, totais/bases/FGTS do holerite, dados do contrato de financiamento ou totais de outras
  despesas divergem do que está salvo, o app mostra o valor atual e o novo e pergunta se deseja
  atualizar os metadados. Campos não informados no documento nunca sobrescrevem o valor salvo (por
  exemplo, um extrato sem limite de cheque especial preserva o limite atual). Em extratos, a
  importação retroativa continua sem alterar o saldo/data de corte atuais.
- **Cofre blindado** — se você escolher **Substituir** em uma despesa profissional com reembolso já
  recebido e o valor mudar, o app exige marcar a confirmação *“Confirmo o ajuste no cofre blindado”*
  antes de enviar; o saldo do cofre é ajustado automaticamente (nunca fica negativo).
- **Holerite** — um demonstrativo **provisório** nunca sobrescreve o **definitivo** da mesma
  competência (o botão de substituição fica desabilitado e há um selo de bloqueio). Ao importar o
  **definitivo** de uma competência que estava provisória, ele substitui o provisório por padrão. Se
  você substituir uma rubrica mantendo os metadados atuais, os totais/bases já salvos são preservados.
- **Modo Discreto** — pressione `Ctrl+Shift+H` (ou `Cmd+Shift+H` no Mac) para mascarar os valores
  atuais, os novos valores e as variações do painel, útil para revisar em tela compartilhada.

> A comparação é apenas uma conferência: nada é gravado até você clicar em enviar. Escolhas de
> *Manter atual* preservam os lançamentos existentes; apenas as linhas com *Substituir* ou
> *Importar como novo* (e a atualização de metadados, se aceita) alteram os dados.

### 6.17 Integridade da importação, edição inline e prova de fechamento

A partir da revisão de 28/12/2026, a pré-visualização sanitizada impede erros silenciosos de leitura
em faturas e documentos e permite corrigir valor e tipo antes do envio:

- **Valores fragmentados e A revisar:** a reconstrução geométrica do PDF evita separar números da
  mesma palavra/número (por exemplo, `14` + `5,91` vira `145,91`, e não `5,91` com `14` na descrição).
  Se ainda restar um fragmento quebrado (OCR ruim, `15 ,33`, `,33` solto, `R$` residual ou dígitos
  isolados ao lado do valor), a linha não é aceita em silêncio: aparece em vermelho o alerta **“A
  revisar — possível valor fragmentado”**, com o motivo exato, e a linha entra na aba **A revisar**
  (o contador fica visível no chip, ex.: `A revisar (2)`). Em **Fatura de cartão de crédito**, toda
  compra em BRL exige vírgula decimal `,XX`; valores sem centavos também são sinalizados para revisão.
- **Linhas ignoradas / não reconhecidas (N):** toda linha datada que não pôde virar lançamento
  (data sem valor, valor inválido, data inválida, linha incompleta, limite excedido ou possível
  ruído/saldo) aparece em um card expansível com o motivo, a data e um trecho **sanitizado localmente**.
  Esse conteúdo existe apenas na memória do navegador e nunca é enviado ao servidor. Linhas de
  ruído/saldo reconhecidas não bloqueiam; linhas descartadas suspeitas (ou qualquer linha datada sem
  valor/valor inválido) bloqueiam o envio em documentos transacionais até você marcar a confirmação
  consciente.
- **Prova de fechamento da fatura:** para faturas de cartão o app calcula em centavos exatos
  (`BigInt`) `(saídas − estornos + encargos declarados) − total declarado na fatura`. No topo da
  pré-visualização aparece um selo:
  - **Fatura reconciliada** (verde) — diferença zero (ou até R$ 0,01, tolerância máxima de
    arredondamento de IOF), mostrando Total extraído × Total declarado;
  - **Divergência detectada** (vermelho) — mostra Total extraído, Total declarado e a **diferença
    exata** (ex.: `Diferença de R$ 140,33`);
  - **Total da fatura não verificável** (âmbar) — quando o documento não traz um total reconhecível;
    nesse caso o app não exibe “dados limpos” enganoso.
  Encargos só entram quando declarados no documento (o resíduo entre total e compras nunca é
  transformado em encargo). A prova é recalculada em tempo real a cada edição de valor/tipo,
  restauração ou alteração de linhas.
- **Editar o valor inline:** clique no ícone de lápis na coluna **Valor** da linha. Digite o novo
  valor (`145,91`, `1.234,56`, `R$ 145,91` ou `145.91`) e pressione `Enter` (ou clique em confirmar);
  `Escape` cancela. O sinal vem sempre do **Tipo** — valores negativos, zero, vazio, espaços internos,
  formatos ambíguos ou acima de R$ 1.000.000,00 são rejeitados com mensagem inline, e o envio fica
  bloqueado enquanto houver erro de digitação ou edição aberta. Ao confirmar um valor diferente do
  original, a linha exibe o selo **“Valor alterado manualmente”**, o detalhe
  `Original lido: R$ 5,91 → Ajustado: R$ 145,91` e a ação **“Restaurar original”** (que devolve o
  valor lido e eventuais alertas). Um banner no topo e outro próximo ao botão avisam:
  *“X lançamento(s) tiveram o valor ajustado manualmente durante a revisão. Confira antes de confirmar o
  envio.”*
- **Editar o tipo inline:** a coluna **Tipo** agora é um seletor direto com **Entrada** (`+`),
  **Saída** (`−`), **Transferência** (`⇄`) e **Estorno** (`↩`). O sinal, a cor semântica
  (verde/vermelho/azul), o resumo e a prova de fechamento mudam imediatamente. A coluna **Categoria**
  passa a listar apenas categorias compatíveis; se a categoria anterior ficar incompatível, o app
  ajusta automaticamente para **Outras Receitas** (Entrada) ou **Outros** (Saída/Estorno) e avisa na
  própria linha. A linha recebe o selo **“Tipo alterado manualmente”** e a ação **“Restaurar tipo
  original”**. **Transferência** é neutra (não soma como compra), **Estorno** abate compras e uma
  escolha manual de tipo não é sobrescrita por reconciliações automáticas (pagamento de fatura,
  parcelas etc.).
- **Bloqueio fail-closed e confirmação consciente:** o botão de envio fica desabilitado se houver
  linha com valor suspeito ainda não revisado, erro de digitação, linhas ignoradas suspeitas ou
  divergência de fechamento acima de R$ 0,01. Para divergência, é preciso marcar o checkbox
  **“Conferi os valores divergentes e assumo a importação mesmo com diferença de R$ X,XX”**; para
  linhas ignoradas suspeitas sem divergência, a confirmação equivalente é exibida. O checkbox é
  desmarcado automaticamente se a diferença/status mudar. Corrigir os valores até a prova ficar
  **Fatura reconciliada** dispensa a confirmação.
- **Modo Discreto:** com `Ctrl/Cmd+Shift+H` (ou `Cmd+Shift+H` no Mac), todos os valores atuais,
  originais, diferenças, avisos numéricos, trechos de linhas ignoradas, dicas de formato, o campo de
  edição e a prova de fechamento são mascarados (`R$ ••••,••` / `(••••)`).
- **Persistência e privacidade:** ao enviar, `manualAmountOverride` e `manualTypeOverride` (booleanos)
  seguem no payload estrito, sem texto bruto do PDF, linhas ignoradas, PII ou diagnósticos locais; o
  servidor valida formato/teto do valor e grava as flags em demo e PostgreSQL. Ao consultar
  **Lançamentos** (`/transacoes`) e o **Dashboard**, o valor corrigido e o tipo escolhido aparecem com
  os selos persistentes **“Valor ajustado manualmente”** e/ou **“Tipo ajustado manualmente”**. A
  auditoria registra apenas contadores anônimos (quantidade de overrides e se houve divergência
  assumida), nunca valores ou descrições.
- **Faturas de cartão de crédito em PDF (30/12/2026):** a leitura é 100% local (pdf.js e OCR
  self-hosted quando necessário), com leitura geométrica (Passagem 1) e releitura automática local
  (Passagem 2) quando há divergência, valor suspeito ou nenhuma compra reconhecida; o preview indica a
  passagem vencedora. Encargos reais (juros, multa, IOF) são lidos somente da seção **“Encargos
  cobrados nesta fatura”** — simulações de pagamento mínimo/parcelamento são ignoradas —, lançados
  como despesa separada com o selo **“Encargo real da fatura”** (categoria *Seguros, Taxas e
  Assinaturas*) e podem ser desmarcados na coluna de seleção. A prova tem **Nível 1** (compras líquidas
  − estornos = Lançamentos no cartão/atuais) e **Nível 2** (saldo financiado + lançamentos líquidos +
  encargos reais = total desta fatura), além de provas informativas de próximas faturas e limites. O
  bloco **“Resumo informativo (não entra nas despesas do mês)”** e o card do cartão exibem próximas
  faturas, demais faturas, total futuro, limites e última fatura paga/saldo financiado, sem somar esses
  valores às despesas do mês. Desmarcar uma linha recalcula apenas o **Total a importar**; a prova do
  documento original permanece inalterada.

---

## 7. Reembolsos corporativos

### 7.1 Conceito

Despesas de trabalho saem do seu bolso e depois são ressarcidas pela empresa. O módulo separa esse
dinheiro do seu patrimônio pessoal usando o escopo unificado **Pessoal x Profissional**: somente
`EXPENSE` `PROFESSIONAL` entra em *Despesas de trabalho*; `INCOME` `PROFESSIONAL` representa receita
profissional/reembolso corporativo (nunca despesa pendente) e é priorizada como candidata a vínculo.

### 7.2 Cofre blindado

O **cofre** é um saldo separado que só recebe valores de reembolso confirmados. Ele não entra no fluxo
de caixa pessoal até você decidir usá-lo. O crédito é revertido atomicamente quando uma despesa
profissional já recebida é reclassificada como pessoal: `max(0, saldo - valor)`, sem permitir saldo
negativo inconsistente.

### 7.3 Fluxo

1. Marque a despesa como **Profissional** (manual ou automaticamente) — ela entra como **Pendente**.
2. Ao receber o valor, clique em **Confirmar recebimento** (ou vincule um crédito do empregador em
   **Vincular Reembolso Recebido**; créditos `INCOME` `PROFESSIONAL` não `PAYROLL` aparecem primeiro e
   com o selo *Candidata a reembolso corporativo*).
3. O valor é creditado no cofre e o status muda para **Recebido**.
4. Se a empresa recusar, marque como **Rejeitado**.
5. Para reclassificar uma despesa **Recebida** como **Pessoal**, confirme **“Estornar do cofre de
   reembolsos?”**: o PATCH exige `confirmReversePocket: true`, estorna o valor do cofre dentro de uma
   transação atômica, limpa `isReimbursable`/status de reembolso, registra auditoria e revalida os
   painéis. O mesmo vale para a ação em lote **Marcar como: Pessoal** na barra flutuante de
   `/transacoes` (`PATCH /api/transactions/bulk-scope`, com estorno somado `max(0, saldo - total)`).

### 7.4 Ajuste manual do cofre

Use **Ajustar saldo** para corrigir divergências. O valor é registrado e refletido no dashboard.

---

## 8. Câmbio e indicadores

### 8.1 Cotações

- USD/BRL e EUR/BRL via AwesomeAPI.
- Atualização automática a cada **30 segundos** (SWR).
- Em caso de indisponibilidade, o sistema usa uma cotação de referência e sinaliza a origem.

### 8.2 Calculadora

Converta valores entre BRL, USD e EUR nos dois sentidos. O resultado usa a cotação de compra ou venda
conforme a operação escolhida.

### 8.3 Indicadores

- **Selic** e **CDI** são consultados no Banco Central.
- Quando a API está indisponível, valores de referência são exibidos com aviso.
- As taxas mensais são calculadas a partir das anuais para comparação com dívidas e investimentos.

---

## 9. Investimentos

O motor de sugestões trabalha em **três fases**, sempre priorizando segurança e liquidez:

### Fase 1 — Reserva de emergência

- Objetivo: cobrir de 3 a 6 meses de despesas.
- Produtos: Tesouro Selic, CDB de liquidez diária, fundo DI.
- Foco: liquidez e baixo risco.

### Fase 2 — Quitação de dívidas caras

- Compare a taxa da dívida com o retorno líquido do investimento.
- Dívidas acima do CDI costumam compensar quitação antecipada.
- O simulador mostra o efeito de cada aporte.

### Fase 3 — Construção de patrimônio

- Produtos de médio e longo prazo.
- Diversificação entre renda fixa e variável.
- Comparação de rentabilidade mensal e anual.

### Comparação de produtos

Cada produto exibe liquidez, risco, retorno mensal/anual esperado e observação tributária. As
estimativas são educativas e não constituem recomendação de investimento.

### Minhas posições

Na seção **Minhas posições** você registra onde o dinheiro está investido:

1. Informe nome, tipo (CDB, Tesouro, fundo, ações, FII, poupança, cripto ou outro), valor aportado,
   valor atual e aporte mensal.
2. O total da carteira e o valor aportado aparecem no topo.
3. Atualize o valor atual sempre que quiser; a Evolução mensal passa a considerar o saldo.
4. Remova posições encerradas.

As posições alimentam o `investmentBalance` dos snapshots mensais e aparecem nos gráficos de
patrimônio da página **Evolução mensal**.

### Boas práticas e dicas

A página também reúne uma biblioteca de boas práticas: reserva de 3 a 6 meses, quitação de dívidas
caras antes de investir, aportes automáticos, diversificação, custos e tributação, evitar o rotativo,
revisão mensal, rebalanceamento e metas com prazo. As dicas contextuais do seu momento aparecem em
**Evolução mensal**.

---

## 10. Simulador de amortização

### 10.1 Objetivo

Responder: **quanto preciso abater para quitar a dívida em menos tempo?**

### 10.2 Como usar

1. Selecione a dívida (veículo, consignado, cartão etc.).
2. Informe o valor do aporte extra.
3. Escolha entre reduzir prazo ou reduzir parcela.
4. Veja o gráfico com o saldo projetado e a economia de juros.

### 10.3 Amortização inversa

O modo inverso calcula o aporte necessário para atingir um prazo-alvo. Exemplo: quitar o veículo em 12
meses em vez dos 22 restantes.

### 10.4 Premissas

- Juros compostos mensais.
- Parcelas fixas (tabela Price).
- Sem tarifas ou seguros adicionais.
- Resultados são estimativas; confirme com o credor.

---

## 11. Configurações de segurança

Em **Segurança** você encontra:

- Identificador de login (e-mail) e alerta para ativar o 2FA.
- Idade da senha e dias restantes até a expiração.
- Status do 2FA.
- Quantidade de códigos de recuperação ainda disponíveis.
- Informações da sessão.
- **Atividade recente de segurança** (seção 11.5).
- Botão **Auto-proteção do Modo Discreto** (ativa a máscara ao trocar de aba, perder foco ou após 3 minutos de inatividade; seção 21.1).

### 11.1 Alterar senha

1. Informe a senha atual.
2. Digite a nova senha e confirme.
3. O medidor mostra força, entropia e requisitos.
4. Ao salvar, todas as sessões antigas são invalidadas.

### 11.2 Ativar 2FA

1. Informe sua senha atual e clique em **Configurar 2FA**.
2. Copie a chave secreta ou importe a URI no autenticador.
3. Digite o código de 6 dígitos.
4. Confirme (a senha atual é revalidada ao ativar). O 2FA passa a ser exigido no próximo login.

### 11.3 Desativar 2FA

Informe a senha atual e confirme. Recomenda-se manter o 2FA ativo. Desativar o 2FA **não** apaga
seus códigos de recuperação.

### 11.4 Gerar novos códigos de recuperação

1. No cartão **Códigos de recuperação**, confira quantos ainda estão disponíveis.
2. Informe a senha atual e clique em **Gerar novos códigos de recuperação**.
3. Os códigos anteriores não utilizados são invalidados.
4. Copie ou baixe os **10 novos códigos** — eles são exibidos uma única vez.

### 11.5 Atividade recente de segurança e alertas

O cartão **Atividade recente de segurança** lista os últimos eventos da sua conta: logins
bem-sucedidos, tentativas inválidas, login com senha expirada, troca/redefinição de senha, uso de
código de recuperação, ativação/desativação de 2FA, regeneração de códigos, encerramento de todas as
sessões, reset financeiro, exportação LGPD e exclusão de conta. Cada linha mostra data/hora, sucesso ou
falha e um selo **Outro dispositivo/IP** quando o evento veio de um hash de IP diferente do atual — o
endereço IP bruto nunca é exibido. Use **Atualizar** para recarregar.

Quando existem tentativas de login inválidas registradas **antes do seu último login bem-sucedido**, o
Dashboard exibe um banner dispensável **Tentativas de login recentes** com atalho **Ver atividade**.
Se não reconhecer alguma tentativa, altere sua senha e gere novos códigos de recuperação.

---

## 12. Perguntas frequentes

**O arquivo do meu extrato é enviado para algum servidor?**
Não. A leitura e a sanitização acontecem no navegador. Apenas o payload limpo é enviado.

**O que acontece se eu fechar o navegador durante a importação?**
Nada é salvo até a confirmação. Reabra e importe novamente.

**Como funcionam várias contas bancárias?**
Cada conta é identificada apenas por um rótulo neutro (`Conta 01`, `Conta 02`, `Conta 03`...). Ao
importar um extrato, o wizard exige a escolha da conta de destino: se o layout reconhecido permitir
correlacionar a mesma conta (perfil + 4 últimos dígitos), a conta correspondente é pré-selecionada e
você pode trocá-la; caso contrário, escolha **Associar à conta existente (Conta 01...)** ou **Criar
nova conta anonimizada (Conta 02...)**. A importação atualiza somente a conta escolhida. No Dashboard,
o card **Demonstrativo Consolidado por Conta (Anonimizado)** e os cards superiores somam todas as
contas ativas (respeitando o filtro **Todas as contas** / conta específica); o **Uso total de cheque
especial** soma os saldos negativos sem abater saldos positivos de outras contas, e o **Limite
disponível total** é calculado individualmente por conta. Contas podem ser renomeadas (rótulo neutro),
reordenadas ou arquivadas via `PATCH /api/accounts/[id]`, sem apagar o histórico.

**O app mostra o nome ou o código do meu banco?**
Não. Por privacidade por design (LGPD), nenhum nome, sigla, COMPE/ISPB, logotipo, cor de instituição,
`bankCode`, `profileId`, `adapterId` ou hash de conta é exibido na interface, no
HTML/RSC, nas APIs, nos erros, na auditoria ou nas exportações (incluindo CSV e impressão/PDF do
demonstrativo). O wizard usa rótulos neutros por camada (*padrão dedicado*, *perfil*, *genérico*,
*mapeamento manual*). A correspondência de conta usa `HMAC-SHA256` com segredo do servidor
(`ACCOUNT_HASH_PEPPER`), nunca SHA-256 simples de código de banco.

**Importei um extrato mais antigo. Por que o saldo da conta não mudou?**
Trata-se de importação retroativa: quando a data de corte do extrato é mais antiga que a já salva na
conta, o app grava as transações e recalcula os snapshots históricos, mas preserva o saldo atual, o
saldo inicial, a data de corte e o checksum já registrados. Importe o extrato mais recente para
atualizar a posição atual.

**O que significa o alerta âmbar “Saldos com datas de corte distintas”?**
Ele aparece no Demonstrativo Consolidado quando as contas ativas têm `lastStatementDate` diferentes
(mais de 3 dias de diferença, meses distintos ou alguma conta sem extrato). A soma continua disponível,
mas combina posições de datas diferentes — importe os extratos pendentes para alinhar as datas de corte.

**Como exporto o demonstrativo consolidado sem expor dados?**
Use **Exportar CSV** ou **Imprimir / PDF** no card do demonstrativo. O CSV contém apenas rótulos
neutros e números, com proteção anti Formula Injection (`CWE-1236`), e a impressão/PDF não inclui nome
de banco. Ambas registram `privacy.report_exported` na auditoria sem armazenar valores financeiros.
Em **Modo Discreto** (`Ctrl/Cmd+Shift+H`), os montantes exibidos no card e nos cards superiores são
mascarados no DOM, `aria-label` e `title`.

**Por que minha senha expira a cada 15 dias?**
É uma política de segurança do produto. Você pode antecipar a troca a qualquer momento.

**Esqueci minha senha. Como recupero o acesso?**
Use **Esqueci minha senha** na tela de login. Você pode informar um dos 10 códigos de recuperação
salvos no cadastro ou, se o 2FA estiver ativo, o código de 6 dígitos do autenticador. Não é
necessário receber e-mail.

**Perdi meus códigos de recuperação. E agora?**
Se ainda tiver acesso à conta, gere novos códigos em **Segurança → Códigos de recuperação**. Se não
tiver acesso e o 2FA estiver ativo, use o código TOTP do autenticador para redefinir a senha.

**Posso usar o mesmo e-mail em duas contas?**
Não. O e-mail é único por conta.

**Existe conta de demonstração no site oficial?**
Não. O ambiente oficial usa banco de dados e mantém o modo demonstração desativado. O acesso demo só
aparece quando a aplicação é executada localmente com `DEMO_MODE=true`.

**Os valores de investimento são garantidos?**
Não. São estimativas educativas baseadas em taxas de referência.

**Como excluo minha conta?**
Você mesmo pode excluir a conta em **Configurações → Privacidade e dados (LGPD) → Excluir conta**:
informe sua senha atual e digite a palavra de confirmação exibida (`EXCLUIR` em português, `DELETE` em
inglês). A exclusão é imediata e definitiva: os dados vinculados são removidos em cascata e todas as
sessões são encerradas. Exporte seus dados antes, se necessário.

---

## 13. Solução de problemas

| Sintoma | Causa provável | Solução |
| --- | --- | --- |
| Não tenho os códigos de recuperação | Códigos perdidos ou já utilizados | Se o 2FA estiver ativo, redefina pelo código TOTP; caso contrário, contate o administrador. |
| Login bloqueado | 5 tentativas inválidas do mesmo e-mail + dispositivo/IP | O bloqueio de 15 min expira automaticamente. A tela exibe o tempo real restante (segundos, minutos ou horas) e um contador regressivo; o botão é liberado ao zerar. Em incidente real, o administrador pode limpar o bloqueio com `npm run auth:unlock -- clear --email <e-mail>` (veja as notas técnicas). |
| “Senha expirou” | 15 dias desde a última troca | Renove a senha na tela indicada. |
| Importação não encontra transações | Layout de arquivo não reconhecido | Confira o formato, use o **mapeamento manual assistido** para arquivos tabulares, tente CSV exportado pelo banco ou o tipo de documento correto. |
| Cotação indisponível | API externa fora do ar | O sistema usa fallback e sinaliza a origem. |
| PDF sem texto / extrato CAIXA escaneado | Documento escaneado (imagem) | O app aciona o OCR local automaticamente em alta resolução; aguarde a pré-visualização e confira o selo de saldo e a marca **A revisar**. Se persistir, verifique a nitidez ou use CSV/OFX. |
| OCR lento ou impreciso | Muitas páginas ou imagem de baixa qualidade | Reduza o limite de páginas do OCR, use uma foto nítida sem sombras ou prefira o PDF com texto selecionável. |
| Pagamento de fatura duplicado | Conciliação não aplicada | Marque o lançamento como pagamento de fatura para virar transferência. |
| Quero começar do zero | Dados antigos de demonstração ou importações anteriores | Segurança → Privacidade e dados → **Zerar dados financeiros** (senha + `ZERAR`). |
| Botão de importar desabilitado ou aviso “Escolha a conta deste extrato” | Extrato bancário sem conta selecionada (sem correspondência automática por token/HMAC) | Escolha **Associar à conta existente (Conta 01...)** ou **Criar nova conta anonimizada (Conta 02...)** no seletor **Conta deste extrato**. |
| `ACCOUNT_NOT_FOUND` / `ACCOUNT_INACTIVE` | A conta selecionada foi excluída, pertence a outro usuário ou está arquivada | Recarregue `/importar` e escolha uma conta ativa; reative a conta arquivada em Configurações/API de contas antes de importar. |
| `ACCOUNT_PEPPER_UNAVAILABLE` (`503`) ao importar ou resolver conta | `ACCOUNT_HASH_PEPPER` ausente ou com menos de 32 bytes no ambiente de produção (fail-closed) | Administrador: configure `ACCOUNT_HASH_PEPPER` (≥ 32 bytes) no ambiente e refaça o deploy. O app nunca gera hash fraco com SHA-256 simples de código de banco. |
| Alerta âmbar de datas de corte distintas no demonstrativo | Contas ativas com `lastStatementDate` diferentes (> 3 dias, meses distintos ou conta sem extrato) | Importe o extrato mais recente de cada conta para alinhar as datas de corte; o consolidado continua válido, mas combina posições de datas diferentes. |
| Erro de CSRF (`CSRF_BLOCKED`/`CSRF_REJECTED`) | Origem diferente do domínio da aplicação ou `Sec-Fetch-Site` externo | Acesse pelo domínio oficial e recarregue. |
| `RATE_LIMITED` | Muitas requisições em pouco tempo | Aguarde o tempo real indicado em `Retry-After`/`retryAfterSeconds` (segundos, minutos ou horas) e o contador regressivo exibido na tela antes de tentar novamente. |
| `ACCOUNT_LOCKED` | 5 falhas do mesmo e-mail + dispositivo/IP (ou freio global de 5 min) | Aguarde o tempo real informado (ex.: 15 min, ou segundos quando falta pouco); se estiver em outro dispositivo confiável, entre por ele. O bloqueio expira sozinho e não é estendido por novas tentativas durante o bloqueio. |
| Serviço temporariamente indisponível (`503` / `SERVICE_UNAVAILABLE`) | Falha momentânea do backend de proteção contra abuso (rate limit distribuído) | Não é senha errada nem bloqueio de conta: a tela mostra um aviso distinto (“Serviço de autenticação temporariamente indisponível. Tente novamente em instantes.”) e não inicia contador. Tente novamente em instantes. |
| `PAYLOAD_TOO_LARGE` | Importação acima de 2 MB/5.000 linhas ou texto de classificação acima de 32 KB | Divida o arquivo em lotes menores ou reduza o texto. |
| `CAPTCHA_FAILED` | Verificação anti-bot (Turnstile) ausente, expirada ou inválida | Recarregue a página, conclua a verificação e tente novamente. |
| `CONFIRM_REVERSE_POCKET_REQUIRED` | Exclusão/alteração de despesa profissional recebida sem confirmação | Confirme o estorno do cofre no modal exibido pelo app. |

**Notas técnicas (administradores/desenvolvedores):** o health check público `GET /api/health`
retorna apenas `{ "status": "ok" }`; o diagnóstico detalhado fica em `GET /api/health/details`
(`Authorization: Bearer <HEALTHCHECK_TOKEN>` ou sessão autenticada). A rota `reset-password`
(`POST /api/auth/reset-password`) usa rate limit duplo (IP + e-mail). A atividade recente consome
`GET /api/account/security-events`. Em produção, o rate limit distribuído exige Upstash Redis
(fail-closed): se o Redis estiver indisponível ou mal configurado, as rotas de autenticação respondem
`503 SERVICE_UNAVAILABLE` com mensagem própria (nunca `429` de bloqueio). Bloqueios de login expiram
automaticamente (15 min por par e-mail + dispositivo/IP; freio global de 5 min) e o hard cap corrige
registros corrompidos de `lockedUntil`.

**Destravamento operacional de login (sem rota HTTP pública):** em incidente real, o administrador
pode consultar o status e limpar o bloqueio de um e-mail específico com o CLI:

```bash
npm run auth:unlock -- status --email usuario@exemplo.com
npm run auth:unlock -- clear  --email usuario@exemplo.com
```

O comando exige `DATABASE_URL_UNPOOLED` (ou `DATABASE_URL`) e `UPSTASH_REDIS_REST_URL`/
`UPSTASH_REDIS_REST_TOKEN` (fallback `KV_REST_API_URL`/`KV_REST_API_TOKEN`); `--env-file <arquivo>`
carrega um arquivo de variáveis. Ele apaga os registros de `LoginFailureLock` do e-mail, zera o
lockout legado em `User` e remove as chaves de rate limit do e-mail no Upstash sem imprimir tokens,
senhas ou IP bruto. Equivalente SQL seguro:

```sql
DELETE FROM "LoginFailureLock" WHERE email = lower(trim('usuario@exemplo.com'));
UPDATE "User" SET "failedLoginAttempts" = 0, "lockedUntil" = NULL WHERE email = lower(trim('usuario@exemplo.com'));
```

Qualidade: `npm run lint` via `eslint.config.mjs`; CI em `.github/workflows/` (`ci.yml`,
`codeql.yml`) com Dependabot.

---

## 14. Parecer do consultor

A página **Parecer do consultor** (menu **Inteligência → Parecer do consultor**) consolida tudo o que
o app sabe sobre a sua vida financeira em um relatório executivo, gerado pela API `GET /api/advisory`.

### 14.1 As quatro seções

1. **Diagnóstico executivo** — Renda Líquida Real (do holerite, quando importado), fluxo de caixa
   livre, dívida total, patrimônio líquido, despesas pessoais e corporativas, reserva e CDI líquido.
2. **Mapa de vazamentos e alertas** — juros, rotativo e IOF; débitos recorrentes não essenciais;
   alimentação fora e mobilidade; reembolsos pendentes. Cada item traz impacto estimado e ação.
3. **Plano de ação para dívidas** — classificação técnica em níveis e ordem de quitação pelo método
   Avalanche, com CET mensal/anual, spread contra o CDI líquido, saldo presente vs. a prazo,
   comprometimento da renda e juros mensais.
4. **Investimentos em 3 fases** — fase 1 (estancamento e reserva inicial), fase 2 (reserva de 3 a 6
   meses) e fase 3 (diversificação), com produtos, liquidez, risco e rendimento esperado.

### 14.2 Classificação de dívidas por CET

| Nível | Faixa de CET | Exemplos |
| --- | --- | --- |
| N1 — Tóxica / crítica | acima de 5,0% a.m. | Cheque especial, rotativo de cartão. |
| N2 — Onerosa | 1,9% a 5,0% a.m. | Empréstimo pessoal, consignado. |
| N3 — Estrutural | 1,0% a 1,9% a.m. | Financiamento veicular. |
| N4 — Patrimonial | abaixo de 1,0% a.m. | Financiamento imobiliário. |

O parecer compara o CET de cada dívida com o **CDI líquido** (após IR) e mostra o **spread**. Dívidas
com custo acima do CDI líquido são priorizadas. Para dívidas estruturais, o app estima a **amortização
inversa** (quanto aportar para encurtar o contrato e quantos meses/juros economizar).

### 14.3 Investimentos e reserva

- As taxas **Selic** e **CDI** vêm do Banco Central (com fallback quando a API está indisponível).
- A reserva de emergência é dimensionada entre **3 e 6 meses** de despesas.
- A fase ativa depende do seu momento: dívida tóxica → reserva incompleta → diversificação.

### 14.4 Exportação para impressão/PDF

Use o botão **Exportar / imprimir** no topo do parecer. A impressão é limpa: menu, cabeçalho e botões
são ocultados automaticamente, deixando apenas o relatório para salvar em PDF.

> O parecer é conteúdo educacional e informativo gerado a partir dos seus próprios dados. Não
> constitui recomendação individual de investimento (CVM).

---

## 15. Evolução mensal

A página **Evolução mensal** (menu **Inteligência → Evolução mensal**) compara os últimos 12 meses e
responde: o seu resultado financeiro está bom ou ruim?

### 15.1 O que é comparado

- **Receitas:** salários e outras entradas do mês.
- **Despesas:** gastos totais e variação em relação ao mês anterior.
- **Fluxo livre e taxa de poupança:** quanto sobrou e qual percentual da renda foi preservado.
- **Dívidas:** saldo devedor, parcelas e comprometimento da renda.
- **Investimentos:** saldo da carteira e evolução.
- **Patrimônio e reserva:** patrimônio líquido e meses de despesas cobertos pelo cofre.

### 15.2 Status

| Status | Critério resumido |
| --- | --- |
| **Saudável** | Poupança ≥ 20%, fluxo positivo, dívida controlada e investimentos crescendo. |
| **Atenção** | Resultado misto, poupança entre 10% e 20% ou comprometimento entre 30% e 50%. |
| **Crítico** | Fluxo negativo, poupança < 10%, comprometimento > 50% ou dívida crescendo. |

Cada mês mostra os motivos objetivos do status e a média de 3 meses. As comparações de 3 e 12 meses
indicam se renda, despesas e fluxo estão melhorando ou piorando.

### 15.3 Gráficos e tabela

- Receitas × despesas com linha de fluxo livre.
- Dívidas, investimentos e patrimônio (meses sem snapshot aparecem como lacunas, sem valores
  inventados).
- Tabela mês a mês com variação e status colorido.
- Dicas contextuais para o seu momento e biblioteca de boas práticas.

> A Evolução mensal é educativa e usa apenas os seus dados. Não é recomendação individual de
> investimento (CVM).

---

## 16. Cartão de crédito

A página **Cartão de crédito** (menu **Visão geral → Cartão de crédito** ou atalho no topo do
Dashboard) mostra a fatura selecionada e o ciclo completo.

### 16.1 Cards da fatura

- **Valor total da fatura** com subtotal de compras e encargos.
- **Limite usado** e **limite disponível** de o total contratado, com barra de uso.
- **Datas do ciclo:** abertura, fechamento e vencimento.

### 16.2 Faturas e filtros

- Seletor com as **últimas 6 faturas** importadas (fechamento a fechamento).
- Atalhos **Fatura atual** e **Fatura anterior**.
- Gráfico comparativo da evolução das últimas 6 faturas (total da fatura × compras).

### 16.3 Categorias e compras

- **Totais por categoria** com valor e percentual da fatura.
- **Compras detalhadas:** data, estabelecimento, cidade, parcela `XX/YY`, categoria, tag de
  reembolso e valor.
- O rodapé **Total das compras da fatura** bate com a soma das compras do ciclo; os encargos
  completam o valor total.
- O pagamento da fatura no extrato é conciliado como transferência vinculada à fatura e **não soma
  novamente como despesa**; no Dashboard e em Lançamentos ele aparece com o selo
  `Fatura conciliada (Transferência — não somada nas despesas)`.

> O ciclo é persistido por fatura; reimportar o mesmo documento atualiza a fatura existente sem
> duplicar compras. No Dashboard, ao escolher um mês retroativo, a fatura correspondente (por
> competência ou vencimento) é selecionada automaticamente.

---

## 17. Holerite e descontos trabalhistas

Abra **Dashboard → Holerite** (`/dashboard?view=payslip`). Sem filtro de mês, mostra o último
holerite importado; ao escolher um mês retroativo (inclusive por `?month=YYYY-MM`), busca o holerite
daquela competência (ou pelo mês da data de pagamento) e avisa quando não há demonstrativo naquele mês.

### 17.1 Cards

- **Salário bruto (vencimentos):** soma de todas as rubricas de vencimento da competência (entradas `INCOME`).
- **Descontos efetivos:** INSS, IRRF, consignado, assistência médica e vale — soma real das despesas
  (`EXPENSE`), sem incluir o adiantamento e sem somar bases/FGTS.
- **Adiantamento quinzenal (Já pago no dia 15 — Transferência neutra):** valor das rubricas de
  adiantamento (`TRANSFER`), que compensa o crédito do dia 15 no extrato; não é desconto efetivo nem
  renda extra.
- **Líquido recebido no fechamento:** valor líquido pago na data de caixa (`DATA DE PAGAMENTO`). O
  painel exibe o selo de fechamento contábil conferindo
  `Vencimentos − Descontos Efetivos − Adiantamento = Líquido`.
- **FGTS depositado (8% — informativo):** depósito do mês + 13º (quando houver), com a base informada.
- **Carga tributária efetiva (INSS + IRRF %):** percentual de INSS + IRRF sobre os vencimentos.
- **Comprometimento consignável (% da margem legal):** percentual dos vencimentos comprometido com
  consignado, barra de uso e margem legal de 35% disponível.

### 17.2 Tabelas e base legal

- **Receitas / Vencimentos**, **Descontos efetivos e base legal** e **Adiantamento Quinzenal
  (Transferência neutra)** são exibidos em tabelas separadas, com código, descrição, quantidade (quando
  houver), fundamentação legal e valor. O adiantamento traz o selo `Compensação · TRANSFER`, e a
  pré-visualização em **Importar extrato** mostra a mesma separação entre descontos efetivos e
  adiantamento antes de enviar.
- O texto de fundamentação segue as leis trabalhistas e tributárias brasileiras: INSS (Art. 195, II
  da CF/88 e Lei nº 8.212/1991), IRRF (Lei nº 7.713/1988 e Decreto nº 9.580/2018), adiantamento
  (Art. 462 da CLT), consignado (Lei nº 10.820/2003, margem de 35%), saúde/coparticipação (Art. 462
  da CLT, Súmula 342 do TST e ANS), VR/VA/PAT (Lei nº 6.321/1976 e Art. 458, § 2º, III da CLT),
  insalubridade (Arts. 189 e 192 da CLT e NR-15), férias/1/3/abono (Arts. 129, 142 e 143 da CLT e
  Art. 7º, XVII da CF/88) e PLR (Art. 7º, XI da CF/88 e Lei nº 10.101/2000).
- Os **indicadores informativos** mostram FGTS do mês e 13º, bases FGTS/13º/INSS/IR e os contratos de
  consignado detectados (banco, hash do contrato, valores). Veja também a pré-visualização na tela
  **Importar extrato** antes de enviar.

> Um demonstrativo **provisório** exibe o selo laranja e um aviso; ao importar o **definitivo** da
> mesma competência/tipo ele é substituído automaticamente, sem duplicar lançamentos.

---

## 18. Detalhamento de gastos por categoria

No card **Gastos por categoria** do Dashboard:

1. Clique em uma fatia do gráfico, na legenda ou no botão **Detalhar gastos**. O filtro de período
   ativo é preservado.
2. No diálogo, use as categorias no topo para filtrar ou escolher **Todas as categorias**.
3. A tabela exibe **Data**, **Estabelecimento** (sanitizado), **Categoria** (badge clicável para trocar
   a categoria ali mesmo, inclusive para **Outros** ou **Outras Receitas**, recalculando o gráfico de rosca e os subtotais na
   hora), **Forma de pagamento** (`Pix`, `Crédito`, `Débito`, `Débito Automático`, `Boleto`, `TED/DOC`,
   `Folha`, `Saque`), a flag editável **Pessoal/Profissional** e o **Valor**.
4. Clique na flag para alternar instantaneamente entre **Pessoal** e **Profissional**. Marque
   **Memorizar regra para este estabelecimento** antes de alternar para gravar a regra em
   `MerchantRule` e aplicar automaticamente nos próximos lançamentos do mesmo estabelecimento.
5. Os totalizadores no topo e no rodapé mostram **Subtotal Pessoal**, **Subtotal Profissional** e
   **Total da Categoria**, com `Pessoal + Profissional = Total` batendo centavo a centavo com o valor
   da categoria no gráfico.
6. Ao trocar a categoria de um item, o toast permite **Memorizar para este estabelecimento** ou
   **Aplicar aos demais iguais**; o gráfico de rosca por trás do diálogo já reflete a nova distribuição
   ao fechar, sem recarregar a página.

---

## 19. Despesas de trabalho e prestação de contas

Abra **Dashboard → Despesas de trabalho** (`/dashboard?view=work`). A aba é sincronizada com os
filtros de período superiores.

### 19.1 Cards e gráficos

- **Total de despesas de trabalho no período** (lançamentos marcados como `Profissional`).
- **A receber (pendentes)** e **Já reembolsado (cofre)** com o saldo do cofre blindado.
- **% sobre os gastos totais** do período.
- Gráficos por **categoria** e por **forma de pagamento**.

### 19.2 Tabela e ações

- A tabela lista data, estabelecimento, categoria, forma de pagamento, flag **Profissional** (clique
  para reclassificar como **Pessoal**; se a despesa já estiver **Recebida**, o app pede confirmação e
  estorna o valor do cofre atomicamente — `max(0, saldo - valor)` — sem duplo estorno), status do
  reembolso com botão **Confirmar recebimento** e valor. Somente `EXPENSE` `PROFESSIONAL` aparece nesta
  tabela; uma receita `INCOME` `PROFESSIONAL` não entra em *Despesas de trabalho*, mas aparece como
  candidata a vínculo.
- **Confirmar recebimento** marca a despesa como recebida e credita o valor no cofre blindado.
- **Vincular Reembolso Recebido** abre um diálogo para escolher um crédito do empregador identificado
  no extrato (Pix/TED que não seja folha de pagamento; créditos `INCOME` `PROFESSIONAL` são priorizados
  e exibem o selo *Candidata a reembolso corporativo*) e uma ou mais despesas pendentes cujo total não
  exceda o crédito disponível; ao confirmar, as despesas recebem baixa e o valor é creditado no cofre.
- **Exportar Relatório de Reembolso (CSV/PDF)** gera um relatório **anonimizado** (sem nome, e-mail,
  CPF, conta ou identificadores pessoais) para prestação de contas na empresa: baixe o CSV ou gere a
  versão PDF para impressão/salvar como PDF. O relatório inclui data, estabelecimento, categoria,
  forma de pagamento, status, valor e totalizadores (Total, Pendente, Recebido). Por segurança, o CSV
  aplica **proteção automática contra fórmulas de planilha (CSV Formula Injection / CWE-1236)**: se uma
  descrição/estabelecimento começar com `=`, `+`, `-`, `@`, tabulação ou quebra de linha, o texto é
  prefixado com apóstrofo (`'`) para que o Excel/Sheets não execute a fórmula.

---

## 20. Idioma e cores semânticas

### 20.1 Alternar entre Português e English

O aplicativo suporta **Português (`pt-BR`, padrão)** e **Inglês (`en-US`)** sem alterar as URLs.
O seletor **PT | EN** fica disponível:

- no **cabeçalho principal** da aplicação (ao lado do alternador de tema);
- nas **telas de autenticação** (`/login`, `/cadastro`, `/recuperar-senha`, `/renovar-senha`);
- em **Configurações → Idioma da interface** (`/configuracoes`);
- na página inicial pública.

Ao trocar o idioma:

- A interface, navegação, formulários, mensagens de erro, tooltips, gráficos, datas,
  `aria-label`, relatórios exportáveis, metadados e o atributo `<html lang>` são atualizados
  imediatamente, preservando filtros ativos (`?month=AAAA-MM`, `?view=card|work|payslip`) e a sessão.
- A preferência é gravada no cookie `cf_locale` (`SameSite=Strict`, `Secure` em produção, validade de
  1 ano) e, para usuários autenticados, persistida no campo `User.locale` via
  `PATCH /api/account/locale`. Ao entrar novamente, o idioma salvo na conta é aplicado.
- **A moeda contábil continua sendo BRL (R$)**. Trocar para inglês adapta apenas a formatação
  `Intl` (separadores e datas): `R$ 2.501,66` passa a ser exibido como `R$ 2,501.66`. Nenhum valor é
  convertido para USD.
- As **13 categorias padrão** são traduzidas apenas na exibição (pelo `slug`). Categorias
  personalizadas mantêm exatamente o nome escolhido pelo usuário, e o banco continua armazenando os
  nomes originais — a deduplicação, as regras de comerciante e as palavras-chave não são afetadas.
- Em `/manual`, o conteúdo em inglês é renderizado a partir de `docs/USER_MANUAL.en.md`; em
  português, de `docs/USER_MANUAL.md`.

### 20.2 Significado das cores dos valores

Todos os valores monetários seguem uma convenção semântica única em dashboards, tabelas, gráficos,
impressão/PDF e relatórios:

| Cor | Tom (`data-amount-tone`) | Significado | Exemplos |
| --- | --- | --- | --- |
| **Verde** | `in` (sinal `+`) | Entrada, receita ou valor positivo favorável | `INCOME`, `EARNING`, saldo positivo, fluxo livre positivo, reembolso recebido, economia de juros |
| **Vermelho** | `out` (sinal `−`) | Saída, débito, despesa, dívida ativa ou valor negativo | `EXPENSE`, `DEDUCTION`, cheque especial usado, fatura do cartão, saldo devedor, juros/IOF |
| **Azul** | `transfer` (sinal `⇄`) | Transferência ou compensação neutra (não soma em receitas nem despesas) | `TRANSFER`, pagamento de fatura conciliado, adiantamento quinzenal compensado, TED/Pix salarial conciliado |
| **Cinza/slate** | `neutral` (sem sinal) | Valor zerado (`R$ 0,00` / `R$ 0.00`) ou indicador estritamente informativo | `PayslipItemKind.INFO`, bases de INSS/IR, FGTS depositado, limites e valores de referência |
| **Âmbar** | status | Alerta, transição, pendência ou provisoriedade | `Atenção`/`Attention` na Evolução mensal, `Pendente`/`Pending` em reembolsos, `Provisório`/`Provisional` em holerites |

- Cada valor exibe também um **sinal explícito** (`+`, `−` ou `⇄`) e um `aria-label` traduzido
  (por exemplo, `Entrada de R$ 2.501,66` / `Income of R$ 2,501.66`), garantindo acessibilidade para
  pessoas com daltonismo e contraste legível em impressão preto e branco.
- As tabelas financeiras principais trazem a micro-legenda **Entrada / Positivo · Saída / Débito /
  Negativo · Transferência neutra · Zerado / Informativo · Atenção / Pendente / Provisório**
  (`Income / Positive · Expense / Debit / Negative · Neutral transfer · Zero / Informative ·
  Attention / Pending / Provisional`).
- **Exceção preservada:** os badges de categoria e as fatias do gráfico de rosca *Gastos por
  categoria* / *Spending by category* mantêm a cor personalizada de cada categoria (`Category.color`).
  Apenas os valores monetários, sinais, setas e badges de tipo seguem verde/vermelho/azul.
- Em relatórios PDF e no Parecer, `print-color-adjust: exact` preserva as cores na impressão, e os
  sinais `+`, `−` e `⇄` mantêm a leitura em preto e branco.
- O contraste mínimo é **WCAG AA (≥ 4,5:1)** em tema claro e escuro; tons como `emerald-500` não são
  usados como cor de texto sobre fundo branco (o token usa `emerald-700`/`rose-700`/`blue-700` no
  claro e `emerald-400`/`rose-400`/`blue-400` no escuro).

---

## 21. Laboratório Visual e privacidade dos gráficos

Abra **Inteligência → Laboratório Visual** (`/laboratorio`). São **10 visualizações interativas**
construídas com Recharts 2.15 e SVG puro, 100% renderizadas no seu navegador, sem telemetria e sem
CDNs de gráficos/analytics. Os dados chegam ao navegador apenas como DTOs agregados e sanitizados
(números, enums, datas, cores e rótulos sem PII): nunca incluem CPF/CNPJ, conta, agência, nome de
terceiros, `contractRef` ou descrição crua.

> **Aviso educativo (CVM):** todo o conteúdo do Laboratório Visual e do gauge patrimonial é
> educativo e informativo, baseado exclusivamente nos seus dados sanitizados. Não constitui
> recomendação, oferta ou consultoria de investimentos.

### 21.1 Barra de Privacidade Global

No topo de todos os painéis financeiros aparece a **Barra de Privacidade** com:

- **Modo Discreto** (ícone de olho) — também acionado pelo atalho **`Ctrl+Shift+H`** (ou
  **`⌘⇧H`** no Mac).
- **Modo Índice (Base 100)** — compartilhamento seguro.
- Atalho **Exportar meus dados** (abre Configurações → Privacidade e dados/LGPD).

#### Modo Discreto (anti-shoulder surfing)

- Substitui valores monetários por **`R$ ••••,••`** (e números por **`•••`**) em cards, gráficos,
  eixos, tooltips, tabelas e resumos para leitores de tela — o valor real não fica no DOM,
  `aria-label` nem `title`.
- A proporção visual dos gráficos, fatias, barras, cores semânticas e tendências continua visível.
- Em **Configurações** (`/configuracoes`), o botão **Auto-proteção do Modo Discreto** ativa
  automaticamente a máscara ao trocar de aba (`visibilitychange`), perder o foco da janela
  (`blur`) ou após **3 minutos de inatividade**. A preferência é salva localmente apenas como
  booleano (sem dados financeiros).
- No heatmap calendário, o Modo Discreto troca os valores por **níveis de intensidade de 1 a 5**
  (Baixo → Alto).

#### Modo Índice (Base 100)

- Ideal para mostrar um gráfico a um mentor, cônjuge ou consultor **sem revelar salários, gastos ou
  dívidas em reais**.
- Séries temporais são renormalizadas para **índice 100** no primeiro valor válido; composições
  viram **percentuais**; rótulos de contas/estabelecimentos são substituídos por genéricos
  (`Categoria #1`, `Dívida N1 #1`).
- A normalização acontece **no servidor**: a resposta de `/api/insights/charts?mode=index` não contém
  valores absolutos em reais.
- Exportações em SVG/PNG/Impressão recebem a marca d'água
  **“Visualização Protegida • Base 100 • Sem PII”** e o evento `privacy.report_exported` é
  registrado na auditoria (sem valores financeiros, descrições ou PII).

### 21.2 Raio-X de Privacidade e tabela acessível

Cada card de gráfico traz:

- **Ícone de escudo (Raio-X de Privacidade):** abre um popover com **Origem** (dados agregados
  sanitizados do usuário autenticado; em indicadores Selic/CDI, selo `ao vivo (BCB)` ou
  `fallback local`), **Finalidade** (planejamento educativo/diagnóstico pessoal), **Dados excluídos**
  (CPF/CNPJ, conta, agência, contrato, terceiros, e-mail, arquivos brutos), **Processamento**
  (`100% local na memória do navegador` em simulações ou `servidor isolado por userId` no histórico)
  e **Direitos do titular (Art. 18)** com atalhos para Configurações de Privacidade e Exportação JSON.
- **Ver tabela de dados:** equivalente tabular acessível (com cabeçalhos e legenda) para todos os
  gráficos, navegável por teclado e leitor de tela; o resumo do gráfico é exposto em `aria-label`
  dinâmico (mascarado no Modo Discreto).
- **Exportações:** **CSV** (células protegidas contra fórmulas de planilha, `CWE-1236`), **SVG** e
  **PNG** (marcação sanitizada, sem `<script>`, `<foreignObject>` ou atributos `on*`) e
  **Imprimir/PDF** (com selo “Relatório sanitizado — sem identificadores pessoais”).

### 21.3 As 10 visualizações

1. **Vórtice de Vazamentos & “E se eu cortar hoje?”** — bolhas em três anéis de gravidade:
   crítico (juros de limite, rotativo, IOF), oneroso (seguros, assinaturas, recorrentes não
   essenciais) e variável (alimentação fora, mobilidade/apps, compras avulsas). Clique em uma bolha
   ou use os botões **Manter / 50% / Cortar** para simular, apenas em memória, a economia mensal, a
   economia anual composta a CDI líquido e quantos dias a menos no vermelho.
2. **Túnel de Alívio dos Parcelamentos** — projeta 1 a 24 meses de parcelas de cartão e dívidas em
   barras empilhadas + linha de total. Os **penhascos de alívio** (marcadores âmbar) mostram os meses
   em que parcelas terminam e liberam fluxo de caixa. Clique em um mês/barra para abrir o drawer
   lateral com categoria, parcela `XX/YY`, tipo e valor (ou índice/percentual no Modo Índice), sem
   dados pessoais.
3. **Ponte do Float Corporativo — Bolso vs. Empresa** — mostra a anatomia entre despesas pessoais,
   despesas profissionais pendentes/recebidas e o cofre blindado. O cartão destaca o **Efeito
   Máscara** (quanto do saldo negativo/fatura pertence à empresa). O botão **Simular reembolsos pagos
   hoje** anima localmente o deslocamento para o cofre e zera o efeito máscara.
4. **Mapa de Batalha da Dívida: CET × CDI líquido** — matriz de bolhas com CET `% a.m.` no eixo X,
   saldo (ou índice relativo) no eixo Y e tamanho pelo comprometimento da renda; linhas de referência
   do CDI líquido (`CDI × 0,85`) e faixas N1–N4. O comparador **Troca Inteligente vs. Troca Furada**
   mostra o spread e a economia/prejuízo estimado ao trocar duas dívidas selecionadas.
5. **Pulso de Liquidez — Heatmap Calendário** — cada dia do mês mostra entradas (verde), saídas
   (vermelho), transferências neutras (azul) e saídas futuras agendadas (contorno âmbar tracejado).
   Clique em um dia para ver o detalhe; no Modo Discreto exibe apenas níveis 1–5.
6. **Lente Morfológica: Pessoal × Profissional × Total** — seletor **Total | Só Vida Pessoal | Só
   Trabalho** sincronizado à URL (`?scopeView=all|personal|professional`). Ao alternar, os
   indicadores e o gráfico mensal são recalculados, comparando o **orçamento aparente** com o
   **custo de vida pessoal real**; meses sem `MonthlySnapshot` aparecem sinalizados como lacuna, sem
   inventar dados.
7. **Cachoeira Anatômica do Holerite** — Vencimentos → Descontos Efetivos → Adiantamento Quinzenal
   (transferência neutra) → Líquido no fechamento, com barra lateral informativa de FGTS (fora da
   soma) e gauge semicircular da **margem consignável (limite 35%)**. Clique em qualquer bloco para
   ver a fundamentação legal trabalhista (`labor-law.ts`) no idioma ativo, sem matrícula, CPF,
   empregador ou contrato.
8. **Bússola das 3 Fases Patrimoniais** — gauge radial com estágios: Fase 1 (estancar dívida tóxica
   N1 e reserva inicial de 1 mês), Fase 2 (reserva ideal de 3–6 meses e ataque a N2) e Fase 3
   (diversificação/patrimônio). Mostra progresso percentual, **próximo passo matemático** educativo
   e comparação opcional com Selic/CDI públicos do BCB, com selo `ao vivo` ou `fallback`.
9. **Simulador de Cenários “E-Se”** — laboratório **100% local em memória** (banner verde “nada é
   enviado ao servidor”): ajuste aporte extra mensal em dívidas, corte percentual em recorrentes não
   essenciais e em gastos variáveis, e congele novas parcelas do cartão. Compara a **Trajetória
   Atual** (vermelha tracejada) com a **Trajetória Otimizada** (verde) pelo método Avalanche, exibindo
   meses economizados, juros evitados, fluxo liberado e data estimada de liberdade. **Resetar
   simulação** limpa o estado imediatamente; nenhum slider dispara requisição.
10. **Painel de Integridade & Conciliação Contábil** — mostra quantos pagamentos de fatura foram
    conciliados como `TRANSFER`, quantos créditos salariais foram conciliados com o holerite, quantos
    lançamentos estão **A revisar**, meses com `MonthlySnapshot` completo vs lacunas, 2FA ativo,
    último documento sanitizado e contador de PII removida localmente. É um indicador de confiança
    dos dados, sem PII.

### 21.4 Isolamento de sessão

Ao sair da conta, encerrar todas as sessões, excluir a conta ou zerar os dados financeiros, o app
limpa o cache de dados em memória do navegador (SWR), o estado local do Estúdio BI e os cookies de
sessão, evitando que informações financeiras anteriores permaneçam visíveis em dispositivos
compartilhados.

### 21.5 Estúdio BI & 3D (novo na v1.13)

No topo de **Laboratório Visual** (`/laboratorio`, atalho `/laboratorio#bi-studio`) está o **Estúdio BI
& 3D**; o Dashboard ganhou apenas um atalho discreto **Painel Executivo BI** para abri-lo, sem alterar
a aba padrão *Conta corrente*. As 10 visualizações clássicas continuam disponíveis logo abaixo. Tudo
roda no seu navegador/servidor com dados sanitizados e em centavos inteiros (nenhum valor é enviado a
Power BI, CDNs, fontes remotas ou LLMs).

- **Slicers e cross-filtering:** o painel lateral (ou Drawer **Filtros** no celular) tem filtros de
  **Contas anonimizadas** (`Conta 01`, `Conta 02`…), **Categorias** (mantendo a cor original),
  **Período**, **Escopo** (Pessoal/Profissional), **Tipo**, **Somente ajustados manualmente** (inclui
  valores/tipos corrigidos manualmente) e busca sanitizada. Os filtros ativos aparecem em chips no
  topo com **Limpar tudo** e são sincronizados na URL (`bi_*`, sem mexer em `?detalhe=`, `?month=`,
  `?view=` nem `?account=`). Clicar em um título de **Small Multiples** ou em uma barra/prisma 3D
  aplica **cross-filter** em todos os widgets; **Ctrl/Cmd/Shift+clique** acumula valores e clicar de
  novo no mesmo valor limpa. Transferências (`TRANSFER`) e estornos (`REFUND`) são neutros e nunca
  inflam entradas/saídas.
- **KPIs executivos:** cards de **Entradas**, **Saídas** e **Resultado/Fluxo livre** com valor em
  destaque, mini-tendência de 12 meses (sparkline), variação **MoM** (e **YoY** quando há histórico),
  barra bullet contra a média de 6 meses ou a meta de poupança de 20% e selo de ajustes manuais.
- **Waterfall — Ponte de Caixa:** `Saldo inicial → +Entradas → −Saídas fixas → −Saídas variáveis →
  −Encargos/Juros → ±Transferências neutras → Saldo final`, com selo **“Fechamento conferido em
  centavos”** e opção de exibir/ocultar transferências neutras. Use o tooltip rico para ver
  participação, variação e mini-tendência.
- **Matriz Dinâmica (Pivot):** alterne entre **Escopo → Categoria → Conta** e **Ano → Trimestre →
  Mês**, expanda/recolha cada nível, ordene várias colunas com **Shift/Ctrl+clique** no cabeçalho
  (primeira coluna fixa), veja barras de dados e escala de cor sutis, subtotais e total geral. Clique
  em qualquer célula de Entradas/Saídas/Resultado/Lançamentos para abrir o **Drill-through** com os
  lançamentos que compõem o valor (descrição sanitizada, categoria, conta anonimizada, valor e selo
  “Valor ajustado manualmente” quando aplicável; `Esc` fecha).
- **Árvore de Decomposição:** escolha **Explicar saídas** ou **Explicar receitas** e clique nos ramos
  para escolher a próxima dimensão (Escopo, Categoria, Conta, Fixa vs. Variável, Reembolsável).
- **Small Multiples:** grade sincronizada na mesma escala Y comparando a trajetória mensal das
  principais **Categorias** ou **Contas**; o título de cada mini-gráfico funciona como cross-filter.
- **Parâmetros What-If:** sliders de **corte em despesas variáveis (%)**, **aporte extra mensal em
  dívidas** e **variação hipotética de renda (%)** recalculam em tempo real fluxo livre projetado,
  prazo de quitação, juros e curva de amortização (Avalanche), sem alterar nada no banco. É uma
  simulação educativa local — não constitui recomendação de investimento (CVM).
- **Q&A estruturado local:** barra **“Pergunte aos seus dados”** com autocomplete de tokens
  (`tipo:saida`, `categoria:alimentacao`, `conta:"Conta 01"`, `valor:>500`,
  `periodo:ultimos-3-meses`, `escopo:pessoal`, `manual:sim`, `texto:...`). Nenhuma pergunta sai do
  dispositivo/servidor e não há IA externa; tokens inválidos exibem erro em texto e conteúdo malicioso
  é sanitizado.
- **Layout editável e galeria (desktop ≥ 768 px):** o layout fica **travado por padrão**; clique em
  **Editar layout** para arrastar pela alça, redimensionar com o mouse ou pelas alças acessíveis de
  teclado (setas), salvar (automático com debounce ou botão **Salvar layout**) ou **Restaurar padrão**.
  A **Galeria de widgets** oculta/reexibe widgets sem perder as posições salvas. No celular
  (< 768 px) os widgets ficam em **pilha vertical** e arrastar/redimensionar fica desativado.
- **Modo de Foco:** o botão de expandir no cabeçalho (ou no menu do widget) abre o widget em tela
  cheia; `Esc` fecha e devolve o foco ao botão acionador.
- **Bookmarks:** digite um nome e clique em **Salvar bookmark** para guardar o layout atual, os
  filtros validados (contas, categorias, escopo, tipo, meses, somente manuais) e o preset de câmera.
  Clique no bookmark para reaplicá-lo (sobrevive a reload); o lixo exclui. Nunca são salvos busca
  livre, faixas monetárias, valores ou PII.
- **Gráficos 3D analíticos:** **Topografia de Gastos 3D** (Categoria × Mês × Valor/Índice, barras
  chanfradas na cor da categoria; clique aplica cross-filter), **Superfície de Amortização & Juros 3D**
  (CET mensal × Prazo × custo de juros por 100 unidades, com pontos das dívidas atuais e do cenário
  What-If) e **Cubo Comparativo de Fluxo 3D** (Conta anonimizada × Entradas/Saídas/Transferências ×
  valor/índice, nas cores semânticas verde/vermelho/azul). Arraste para orbitar, use a roda para zoom,
  escolha presets **Isométrica/Topo/Frente/Resetar** e alterne em 1 clique **3D | 2D | Tabela** (a
  tabela acessível mostra os mesmos dados em centavos/pontos). Se o dispositivo não tiver WebGL ou o
  contexto for perdido, o app avisa e exibe automaticamente a versão 2D equivalente. No **Modo
  Discreto** a cena 3D é substituída por um painel neutro mascarado, sem valores no Canvas, DOM ou
  `aria-label`; no **Modo Índice (Base 100)** todos os gráficos, tabelas e 3D usam `pts` (nenhum real
  trafega na rede). Zero texturas/HDRIs/CDNs externos.
- **Exportações auditadas:** no menu `…` de cada widget, **Exportar CSV** (sanitizado contra fórmulas
  CWE-1236), **Exportar PNG** (gerado localmente em Canvas, com marca d'água em Base 100/Discreto) e
  **Imprimir** (`@media print` limpo). Todas registram `privacy.report_exported` sem PII/valores. Em
  Modo Discreto ou Índice, nenhum valor em reais é exportado.
- **Privacidade:** workspaces/bookmarks guardam apenas layout (`x, y, w, h`), widgets visíveis, chaves
  de filtro validadas e preset de câmera; auditoria registra apenas ação/IDs opacos/contadores. O
  logout e o reset financeiro limpam também o estado local do BI.

---

## 22. Instalar no celular (Android e iPhone)

O Consultor Financeiro é um **PWA instalável**: você pode adicionar o app à Tela de Início e abri-lo
em **tela cheia (modo standalone)**, com o ícone **Finanças**, mantendo exatamente o mesmo backend,
a mesma autenticação e as mesmas regras de segurança (sessão de 24 horas, 2FA, CSRF, LGPD).

### 22.1 Android (Chrome / Edge)

1. Acesse `https://myplanejafinance.vercel.app` e faça login.
2. Abra **Configurações → Instalar aplicativo**. Se o navegador oferecer a instalação, toque em
   **Instalar app** e confirme.
3. Alternativamente, use o menu do navegador **(⋮) → Instalar app** ou **Adicionar à Tela de
   Início**.
4. O ícone **Finanças** aparece na Tela de Início e abre o app em tela cheia, iniciando em
   `/dashboard` (se você não estiver logado, o fluxo normal direciona para `/login`).

### 22.2 iPhone / iPad (Safari)

1. Abra o site no **Safari** e faça login.
2. Toque em **Compartilhar** (ícone de quadrado com seta).
3. Escolha **Adicionar à Tela de Início**.
4. Toque em **Adicionar**. O app abre em tela cheia com o ícone **Finanças**.

O cartão **Instalar aplicativo** em **Configurações** mostra esse passo a passo visual no iOS e o
status **App instalado neste dispositivo** quando o app já está aberto em modo standalone — sem
popups bloqueando a tela.

### 22.3 Privacidade LGPD e uso offline

- **Zero cache de dados financeiros:** o Service Worker do PWA armazena apenas a página `/offline`
  e os ícones estáticos. Ele **nunca** grava em cache respostas de `/api/*`, payloads RSC
  (`?_rsc=`), páginas autenticadas (Dashboard, Lançamentos, Cartão, Reembolsos, Evolução, Parecer,
  Simulador, Importar, Configurações, Manual), respostas com `Set-Cookie` ou
  `Cache-Control: private`/`no-store`, nem qualquer requisição com `Authorization` ou método
  diferente de `GET`.
- **Página offline:** se você ficar sem internet durante uma navegação, o app exibe uma página
  pública leve com a mensagem **“Você está offline”** e o botão **Tentar novamente** — sem nenhum
  saldo, lançamento ou dado financeiro. Ao reconectar, entre normalmente na sua conta.
- **Logout limpo:** ao sair da conta, encerrar todas as sessões ou excluir a conta, o app envia o
  comando `CLEAR_ALL_CACHES` ao Service Worker e limpa o `CacheStorage` do dispositivo, além dos
  cookies de sessão e do cache de memória.
- **Segurança preservada:** o PWA usa o mesmo CSP estrito com `nonce`/`strict-dynamic`,
  `manifest-src 'self'`, `worker-src 'self' blob:` e `img-src 'self' data: blob:`. O Service Worker é
  registrado somente em produção (ou com flag explícita de testes), sem interferir no
  desenvolvimento.

---

## 23. Duplicidades de lançamentos

O app detecta lançamentos potencialmente duplicados comparando **data civil**, **valor exato em
centavos**, **tipo** e **conta anonimizada** (`Conta 01`, `Conta 02`... ou `Sem conta`). A conta é
sempre um rótulo neutro: nenhum nome de banco, COMPE, ISPB, logo ou dado bancário é usado ou exibido.

### 23.1 O que é considerado duplicidade

- **Alta confiança:** mesma data, mesmo valor, mesmo tipo, **mesma conta** e descrição equivalente.
- **Média / Sem conta:** mesma data e valor com pelo menos um lançamento **sem conta** (legado) ou, na
  mesma conta, descrição divergente (texto truncado, erro de leitura etc.). **Sempre exige sua
  confirmação** — nunca é excluído automaticamente.
- **Colisão sanitizada:** descrições genéricas de anonimização (como `PIX ENVIADO [PESSOA REMOVIDA]`
  ou `[CNPJ REMOVIDO]`) na mesma data, valor e conta. O app exibe o aviso: *“Descrições sanitizadas
  idênticas podem representar pessoas ou destinatários diferentes — confirme antes de excluir.”*
- **Contas diferentes preenchidas** (`Conta 01` ≠ `Conta 02`) **não** bloqueiam lançamentos manuais.
  Na varredura e na importação para uma conta nova, dados idênticos entre contas diferentes aparecem
  como suspeita de confiança média (por exemplo, o mesmo extrato importado em duas contas), apenas
  para revisão humana.
- **Parcelas e cartões:** parcelas diferentes (`01/10` × `02/10`), faturas diferentes ou meses de
  referência distintos nunca são tratados como duplicidade; linhas de holerites diferentes também não.
- **Dentro do mesmo arquivo:** linhas repetidas no lote são sinalizadas como duplicidade intra-arquivo.

### 23.2 Alerta ao lançar ou editar manualmente

Antes de gravar, o app compara o lançamento com os existentes do mesmo dia:

1. O diálogo âmbar **“Possível despesa em duplicidade”** (ou **“Possível lançamento em duplicidade”**)
   mostra lado a lado **Já registrado no sistema** × **Novo lançamento**, com data, descrição
   sanitizada, conta, categoria, forma de pagamento, escopo e valor.
2. A ação padrão e o foco inicial ficam em **Não lançar** — o formulário continua aberto para você
   corrigir o que precisar.
3. Para gravar mesmo assim, clique em **Lançar mesmo assim**. Opcionalmente marque **“Não alertar
   novamente para este par”** para dispensar futuros avisos entre esses dois lançamentos.
4. Ao editar um lançamento, o alerta aparece apenas quando data, valor, conta ou tipo são alterados.

### 23.3 Janela “Revisar duplicidades”

Acesse de três formas:

- Pelo banner **“X possível(is) duplicidade(s) encontrada(s)”** no **Dashboard** e em **Lançamentos**,
  botão **Revisar duplicidades**.
- Pelo botão **Varrer duplicidades** em **Lançamentos** e em **Configurações** (seção **Duplicidades
  de lançamentos**).
- Dentro do modal **Detalhamento de gastos por categoria**, pelo botão **Revisar duplicidades**.

A janela abre em Drawer lateral (tela cheia no celular) com:

- **Resumo do impacto:** valor possivelmente duplicado em centavos (ex.: “R$ 1.183,26 possivelmente
  duplicados em 1 grupo(s)”) e contagem por confiança.
- **Filtros:** **Todas | Alta confiança | Média / Sem conta | Colisão sanitizada | Ignoradas** e botão
  **Varrer novamente**.
- **Cartões por grupo:** cada lançamento candidato mostra data, descrição sanitizada, **Conta**
  (`Conta 01`, `Conta 02` ou `Sem conta`), categoria, forma de pagamento, escopo, origem (Importado/
  Manual + data de criação), selos de conciliação/reembolso/ajuste manual, valor e o selo
  **Recomendado manter**. O app sugere manter, nesta ordem: lançamento conciliado; reembolso já
  recebido/pendente; editado manualmente; com conta vinculada; mais antigo/importado.
- **Escolha e ações:** selecione o rádio do lançamento que deseja **manter** (padrão: recomendado) e
  clique em **Excluir duplicata(s)**; ou clique em **Manter ambas (não é duplicidade)** para mover o
  grupo para **Ignoradas**, onde o botão **Voltar para revisão** o traz de volta.
- **Ação em lote:** **Excluir duplicatas recomendadas (alta confiança)** atua apenas em grupos de alta
  confiança da mesma conta. Grupos médios, colisões sanitizadas, contas diferentes, reembolsos
  recebidos e lançamentos conciliados são sempre ignorados pela ação em lote.
- **Confirmações extras:** se a exclusão remover uma despesa Profissional já recebida, o app pede
  confirmação para estornar o valor do cofre de reembolsos (com trava em zero); se remover um
  lançamento conciliado (fatura, holerite ou transferência entre contas), pede confirmação e restaura
  automaticamente a ponta oposta. O último lançamento do grupo nunca é excluído.
- **Estado vazio positivo:** “Nenhuma duplicidade encontrada nos lançamentos analisados.”

### 23.4 Detalhamento de gastos por categoria

O modal **Detalhamento de gastos por categoria** (Dashboard) ganhou a coluna **Conta** anonimizada
(`Conta 01`, `Conta 02`... ou `Sem conta`). Linhas que pertencem a um grupo suspeito no período
recebem **destaque âmbar** e o selo **Possível duplicidade**, e um banner no topo do modal mostra a
quantidade de lançamentos suspeitos com o atalho **Revisar duplicidades**. Ao excluir uma duplicata
na janela de revisão, os totais, subtotais, pílulas de categoria, linhas e contagem do modal são
atualizados **imediatamente**, sem recarregar a página.

### 23.5 Privacidade e segurança

- Nenhuma descrição sensível, nome de banco, COMPE, ISPB, fingerprint ou vínculo bruto é enviado à
  auditoria; os eventos registram apenas códigos e contadores agregados.
- Com o **Modo Discreto** (`Ctrl/Cmd+Shift+H`) ativo, valores, impactos e deltas da janela ficam
  mascarados no DOM, `title` e `aria-label`.
- **Excluir uma duplicata é definitivo** no app. Em caso de dúvida, use **Manter ambas (não é
  duplicidade)**; você pode reverter essa decisão depois em **Ignoradas → Voltar para revisão**.
- Operadores com acesso ao servidor podem conferir e eliminar duplicidades por linha de comando com
  `npm run tx:dedupe` (por padrão em `--dry-run`, somente leitura), conforme a Documentação Técnica.

---

## Suporte

- Consulte também `docs/TECHNICAL_DOCS.md` para detalhes de arquitetura.
- Abra uma issue no repositório do projeto.
- Em caso de incidente de segurança, abra um relato privado em
  [github.com/jssjesus89/myplanejafinance/security/advisories/new](https://github.com/jssjesus89/myplanejafinance/security/advisories/new)
  ou siga o canal descrito em `SECURITY.md`.
