-- Indicador de valor corrigido manualmente em lançamento importado (idempotente).
-- Não armazena valores/descrições adicionais; apenas a origem manual do ajuste.
ALTER TABLE "Transaction"
  ADD COLUMN IF NOT EXISTS "manualAmountOverride" BOOLEAN NOT NULL DEFAULT false;
