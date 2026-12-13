-- Persistência de contratos importados na tabela Debt.
-- Campos opcionais usados pelo classificador técnico N1–N4.
ALTER TABLE "Debt" ADD COLUMN IF NOT EXISTS "amortizationSystem" TEXT;
ALTER TABLE "Debt" ADD COLUMN IF NOT EXISTS "cetMonthly" DECIMAL(7, 6);
ALTER TABLE "Debt" ADD COLUMN IF NOT EXISTS "cetAnnual" DECIMAL(9, 6);
