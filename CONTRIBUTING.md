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

4. Abra o PR com:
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
- [ ] Sem dependências desnecessárias.

## Código de conduta

Seja respeitoso e objetivo. Discorde de ideias, não de pessoas. Não publique dados de terceiros.
