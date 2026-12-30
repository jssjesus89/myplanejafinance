-- Migration idempotente e retrocompatível: resumo informativo da fatura de
-- cartão (próximas faturas, limites, pagamento anterior e saldo financiado).
-- Todos os campos são opcionais; registros antigos permanecem válidos com NULL
-- e esses valores nunca participam das despesas do mês.
ALTER TABLE "CreditCardStatement"
  ADD COLUMN IF NOT EXISTS "declaredPurchasesTotal" DECIMAL(14,2),
  ADD COLUMN IF NOT EXISTS "nextInvoiceAmount" DECIMAL(14,2),
  ADD COLUMN IF NOT EXISTS "otherInvoicesAmount" DECIMAL(14,2),
  ADD COLUMN IF NOT EXISTS "previousInvoiceTotal" DECIMAL(14,2),
  ADD COLUMN IF NOT EXISTS "lastPaymentAmount" DECIMAL(14,2),
  ADD COLUMN IF NOT EXISTS "lastPaymentDate" TIMESTAMP(3),
  ADD COLUMN IF NOT EXISTS "financedBalance" DECIMAL(14,2);
