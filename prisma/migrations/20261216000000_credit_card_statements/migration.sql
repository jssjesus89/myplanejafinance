-- Faturas de cartão: ciclo, limites e vínculo com lançamentos.
ALTER TABLE "Transaction" ADD COLUMN IF NOT EXISTS "paymentMethod" TEXT;
ALTER TABLE "Transaction" ADD COLUMN IF NOT EXISTS "statementId" TEXT;
ALTER TABLE "Transaction" ADD COLUMN IF NOT EXISTS "city" TEXT;

CREATE TABLE IF NOT EXISTS "CreditCardStatement" (
  "id" TEXT NOT NULL,
  "userId" TEXT NOT NULL,
  "referenceMonth" TEXT NOT NULL,
  "openingDate" TIMESTAMP(3) NOT NULL,
  "closingDate" TIMESTAMP(3) NOT NULL,
  "nextClosingDate" TIMESTAMP(3),
  "dueDate" TIMESTAMP(3) NOT NULL,
  "totalInvoiceAmount" DECIMAL(14,2) NOT NULL,
  "totalPurchasesAmount" DECIMAL(14,2) NOT NULL,
  "chargesAmount" DECIMAL(14,2) NOT NULL DEFAULT 0,
  "creditLimitTotal" DECIMAL(14,2),
  "creditLimitUsed" DECIMAL(14,2),
  "creditLimitAvailable" DECIMAL(14,2),
  "futureInstallmentsTotal" DECIMAL(14,2),
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "CreditCardStatement_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX IF NOT EXISTS "CreditCardStatement_userId_referenceMonth_key"
  ON "CreditCardStatement"("userId", "referenceMonth");
CREATE INDEX IF NOT EXISTS "CreditCardStatement_userId_closingDate_idx"
  ON "CreditCardStatement"("userId", "closingDate");
CREATE INDEX IF NOT EXISTS "Transaction_userId_statementId_idx"
  ON "Transaction"("userId", "statementId");

DO $$ BEGIN
  ALTER TABLE "CreditCardStatement" ADD CONSTRAINT "CreditCardStatement_userId_fkey"
    FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  ALTER TABLE "Transaction" ADD CONSTRAINT "Transaction_statementId_fkey"
    FOREIGN KEY ("statementId") REFERENCES "CreditCardStatement"("id") ON DELETE SET NULL ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;
