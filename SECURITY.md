# Política de Segurança

## Reportando vulnerabilidades

Envie um e-mail para `security@myplanejafinance.com.br` com:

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
| Senhas | bcrypt custo 12, histórico de 3, validade de 15 dias |
| Sessão | JWT HS256 em cookie HttpOnly/Secure/SameSite=Strict, 15 dias |
| 2FA | TOTP com segredo cifrado em AES-256-GCM + 10 códigos de recuperação de uso único |
| Rate limit | 5 tentativas de login + bloqueio temporário; Upstash distribuído quando configurado |
| CSRF | SameSite=Strict + validação de Origin |
| XSS | React escaping, CSP com nonce por requisição + `strict-dynamic`, sem HTML do usuário |
| IDOR | Escopo por `userId` em todas as consultas |
| Privacidade | Parsing e sanitização no navegador; sem upload do extrato |
| LGPD | Exportação em JSON, exclusão definitiva e encerramento global de sessões |
| Transporte | HSTS com preload, HTTPS obrigatório, COOP/CORP |
| Auditoria | Eventos sensíveis com IP em hash e logs JSON com redação |
| Entrada | Limite de 1 MB por corpo JSON e validação Zod estrita |

## Advisories de dependências (aceitos)

`npm audit` mantém avisos que **não têm correção sem upgrade major**:

| Pacote | Severidade | Exposição | Mitigação |
| --- | --- | --- | --- |
| `prisma` / `@prisma/config` / `deepmerge-ts` / `effect` | alta | CLI de build/migração; não executado em runtime | Executado apenas em CI/deploy confiável; upgrade planejado para Prisma 7 |
| `postcss` (interno do Next) | alta | processamento de CSS no build; nenhum CSS do usuário | Upgrade planejado para Next 16 |
| `zod` 3.x | alta | validação de entrada em runtime | Corpos limitados a 1 MB, arrays com `max()` e schemas `.strict()` |

Upgrades diretos já aplicados: `resend@4.8.0`, `tsx@4.23.15`, `postcss@8.5.23`.
Os advisories de Prisma/Next serão resolvidos em uma janela de upgrade major com regressão completa.

## Divulgação responsável

Após a correção, publicamos um resumo técnico sem dados do reporter. Créditos são opcionais.
