-- Evolução mensal e carteira de investimentos.
DO $$ BEGIN
  CREATE TYPE "InvestmentKind" AS ENUM ('CDB', 'TESOURO', 'FUNDO', 'ACOES', 'FII', 'POUPANCA', 'CRIPTO', 'OUTRO');
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

CREATE TABLE IF NOT EXISTS "Investment" (
  "id" TEXT NOT NULL,
  "userId" TEXT NOT NULL,
  "name" TEXT NOT NULL,
  "kind" "InvestmentKind" NOT NULL,
  "principal" DECIMAL(14,2) NOT NULL,
  "currentValue" DECIMAL(14,2) NOT NULL,
  "monthlyContribution" DECIMAL(14,2) NOT NULL DEFAULT 0,
  "startedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "isActive" BOOLEAN NOT NULL DEFAULT true,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "Investment_pkey" PRIMARY KEY ("id")
);

CREATE TABLE IF NOT EXISTS "MonthlySnapshot" (
  "id" TEXT NOT NULL,
  "userId" TEXT NOT NULL,
  "month" TEXT NOT NULL,
  "income" DECIMAL(14,2) NOT NULL,
  "expenses" DECIMAL(14,2) NOT NULL,
  "freeCashFlow" DECIMAL(14,2) NOT NULL,
  "savingsRate" DECIMAL(7,6) NOT NULL,
  "debtBalance" DECIMAL(14,2),
  "debtPayments" DECIMAL(14,2),
  "investmentBalance" DECIMAL(14,2),
  "netWorth" DECIMAL(14,2),
  "reserveMonths" DECIMAL(7,2),
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "MonthlySnapshot_pkey" PRIMARY KEY ("id")
);

CREATE INDEX IF NOT EXISTS "Investment_userId_isActive_idx" ON "Investment"("userId", "isActive");
CREATE UNIQUE INDEX IF NOT EXISTS "MonthlySnapshot_userId_month_key" ON "MonthlySnapshot"("userId", "month");
CREATE INDEX IF NOT EXISTS "MonthlySnapshot_userId_month_idx" ON "MonthlySnapshot"("userId", "month");

DO $$ BEGIN
  ALTER TABLE "Investment" ADD CONSTRAINT "Investment_userId_fkey"
    FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  ALTER TABLE "MonthlySnapshot" ADD CONSTRAINT "MonthlySnapshot_userId_fkey"
    FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;
