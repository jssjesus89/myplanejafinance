-- Override manual do tipo de lançamento (idempotente): protege alterações
-- explícitas do usuário contra reversões automáticas das reconciliações.
ALTER TABLE "Transaction"
  ADD COLUMN IF NOT EXISTS "manualTypeOverride" BOOLEAN NOT NULL DEFAULT false;
