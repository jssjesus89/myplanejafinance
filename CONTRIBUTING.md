# Contribuindo

Obrigado por contribuir com o Consultor Financeiro. Este projeto lida com dados financeiros, então
segurança e privacidade vêm antes de velocidade.

## Antes de começar

1. Leia [`docs/TECHNICAL_DOCS.md`](docs/TECHNICAL_DOCS.md) e [`.cursorrules`](.cursorrules).
2. Abra uma issue descrevendo o problema ou a proposta.
3. Para vulnerabilidades, **não** abra issue pública: siga [`SECURITY.md`](SECURITY.md).

## Fluxo

```bash
git checkout -b feat/minha-melhoria
npm install
npm run dev
```

1. Faça mudanças pequenas e focadas.
2. Atualize testes e documentação.
3. Rode as verificações:

```bash
npm run typecheck
npm run build
npm run docs:generate   # se alterou constantes/schema
```

4. Registre a entrega no histórico operacional (obrigatório; nunca inclua segredos ou PII):

```bash
npm run log:implementation -- --title "Título da entrega" --summary "O que foi implementado" --version 1.13 --type feat --status implemented --verify "npm run typecheck|passed|" --verify "npm test|passed|"
npm run log:check
# Após publicar, registre a implantação:
npm run log:deploy -- --environment production --status ready --version 1.13 --commit <hash> --url https://myplanejafinance.vercel.app --note "Deploy validado"
```

O relatório legível fica em `docs/IMPLEMENTATION_LOG.md` e os dados estruturados em
`docs/operations-log.json`, versionados junto ao código. A rotina captura arquivos alterados e um
snapshot das configurações (somente nomes de variáveis e hashes, sem valores de `.env*`).

5. Abra o PR com:
   - contexto do problema;
   - o que mudou;
   - como testar;
   - impacto em segurança/privacidade.

## Padrões

- TypeScript estrito, sem `any` novo.
- Textos em português do Brasil.
- Componentes de UI em `src/components/ui`.
- Regras de negócio em `src/lib`.
- Nunca commitar segredos, `.env.local` ou dados reais.
- Nunca enviar arquivo de extrato ao servidor.

## Commits

Use mensagens no imperativo e em português:

```text
adiciona validação de OTP no reenvio
corrige arredondamento da amortização
atualiza manual de reembolsos
```

## Checklist de PR

- [ ] `npm run typecheck` passa.
- [ ] `npm run build` passa.
- [ ] Nenhum dado sensível em logs, testes ou fixtures.
- [ ] Consultas filtram por `userId`.
- [ ] Rotas mutantes usam `guardRequest` + `requireApiUser`.
- [ ] Documentação atualizada.
- [ ] Registro operacional atualizado (`docs/IMPLEMENTATION_LOG.md` e `docs/operations-log.json`) e `npm run log:check` passa.
- [ ] Sem dependências desnecessárias.

## Código de conduta

Seja respeitoso e objetivo. Discorde de ideias, não de pessoas. Não publique dados de terceiros.
