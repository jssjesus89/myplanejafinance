# Referência gerada

> Não edite este arquivo. Ele é produzido por `npm run docs:generate`.

## Sumário

- [Categorias padrão](#categorias-padrão)
- [Valores financeiros de referência](#valores-financeiros-de-referência-seed-anonimizado)
- [Políticas de segurança](#políticas-de-segurança)
- [Modelos do banco](#modelos-do-banco)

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
