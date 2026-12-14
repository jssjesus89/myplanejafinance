-- Holerites detalhados, dicionário trabalhista e forma de pagamento tipada.
CREATE TYPE "PaymentMethod" AS ENUM (
  'PIX',
  'CREDIT_CARD',
  'DEBIT_CARD',
  'AUTO_DEBIT',
  'BOLETO',
  'TED_DOC',
  'PAYROLL',
  'CASH',
  'OTHER'
);

CREATE TYPE "PayslipKind" AS ENUM ('MONTHLY', 'VACATION');
CREATE TYPE "PayslipItemKind" AS ENUM ('EARNING', 'DEDUCTION', 'TRANSFER', 'INFO');

ALTER TABLE "Transaction" ADD COLUMN IF NOT EXISTS "payslipId" TEXT;
ALTER TABLE "Debt" ADD COLUMN IF NOT EXISTS "externalRef" TEXT;

-- Converte a coluna legada paymentMethod (TEXT) para o enum tipado,
-- preservando os valores já usados (ex.: CREDIT_CARD).
ALTER TABLE "Transaction"
  ALTER COLUMN "paymentMethod" TYPE "PaymentMethod"
  USING (
    CASE "paymentMethod"
      WHEN 'PIX' THEN 'PIX'
      WHEN 'CREDIT_CARD' THEN 'CREDIT_CARD'
      WHEN 'DEBIT_CARD' THEN 'DEBIT_CARD'
      WHEN 'DEBIT' THEN 'DEBIT_CARD'
      WHEN 'AUTO_DEBIT' THEN 'AUTO_DEBIT'
      WHEN 'BOLETO' THEN 'BOLETO'
      WHEN 'TED_DOC' THEN 'TED_DOC'
      WHEN 'TRANSFER' THEN 'TED_DOC'
      WHEN 'PAYROLL' THEN 'PAYROLL'
      WHEN 'CASH' THEN 'CASH'
      WHEN 'OTHER' THEN 'OTHER'
      ELSE NULL
    END
  )::"PaymentMethod";

CREATE INDEX IF NOT EXISTS "Transaction_userId_payslipId_idx"
  ON "Transaction"("userId", "payslipId");
CREATE INDEX IF NOT EXISTS "Debt_userId_externalRef_idx"
  ON "Debt"("userId", "externalRef");

CREATE TABLE IF NOT EXISTS "Payslip" (
  "id" TEXT NOT NULL,
  "userId" TEXT NOT NULL,
  "referenceMonth" TEXT NOT NULL,
  "referenceLabel" TEXT,
  "kind" "PayslipKind" NOT NULL DEFAULT 'MONTHLY',
  "isProvisional" BOOLEAN NOT NULL DEFAULT false,
  "payDate" TIMESTAMP(3) NOT NULL,
  "grossTotal" DECIMAL(14,2) NOT NULL,
  "deductionsTotal" DECIMAL(14,2) NOT NULL,
  "netTotal" DECIMAL(14,2) NOT NULL,
  "fgtsMonth" DECIMAL(14,2),
  "fgts13" DECIMAL(14,2),
  "fgtsBase" DECIMAL(14,2),
  "fgts13Base" DECIMAL(14,2),
  "inssBase" DECIMAL(14,2),
  "irBase" DECIMAL(14,2),
  "inssTotal" DECIMAL(14,2),
  "irrfTotal" DECIMAL(14,2),
  "consignadoTotal" DECIMAL(14,2),
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "Payslip_pkey" PRIMARY KEY ("id")
);

CREATE TABLE IF NOT EXISTS "PayslipItem" (
  "id" TEXT NOT NULL,
  "payslipId" TEXT NOT NULL,
  "code" TEXT NOT NULL,
  "description" TEXT NOT NULL,
  "amount" DECIMAL(14,2) NOT NULL,
  "quantity" DECIMAL(12,4),
  "kind" "PayslipItemKind" NOT NULL,
  "sortOrder" INTEGER NOT NULL DEFAULT 0,
  CONSTRAINT "PayslipItem_pkey" PRIMARY KEY ("id")
);

CREATE TABLE IF NOT EXISTS "PayslipLoan" (
  "id" TEXT NOT NULL,
  "payslipId" TEXT NOT NULL,
  "bank" TEXT NOT NULL,
  "contractRef" TEXT NOT NULL,
  "totalAmount" DECIMAL(14,2) NOT NULL,
  "discountedAmount" DECIMAL(14,2) NOT NULL,
  "outstandingReported" DECIMAL(14,2) NOT NULL DEFAULT 0,
  CONSTRAINT "PayslipLoan_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX IF NOT EXISTS "Payslip_userId_referenceMonth_kind_key"
  ON "Payslip"("userId", "referenceMonth", "kind");
CREATE INDEX IF NOT EXISTS "Payslip_userId_payDate_idx"
  ON "Payslip"("userId", "payDate");
CREATE INDEX IF NOT EXISTS "PayslipItem_payslipId_idx"
  ON "PayslipItem"("payslipId");
CREATE INDEX IF NOT EXISTS "PayslipLoan_payslipId_idx"
  ON "PayslipLoan"("payslipId");
CREATE INDEX IF NOT EXISTS "PayslipLoan_contractRef_idx"
  ON "PayslipLoan"("contractRef");

DO $$ BEGIN
  ALTER TABLE "Payslip" ADD CONSTRAINT "Payslip_userId_fkey"
    FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  ALTER TABLE "PayslipItem" ADD CONSTRAINT "PayslipItem_payslipId_fkey"
    FOREIGN KEY ("payslipId") REFERENCES "Payslip"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  ALTER TABLE "PayslipLoan" ADD CONSTRAINT "PayslipLoan_payslipId_fkey"
    FOREIGN KEY ("payslipId") REFERENCES "Payslip"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  ALTER TABLE "Transaction" ADD CONSTRAINT "Transaction_payslipId_fkey"
    FOREIGN KEY ("payslipId") REFERENCES "Payslip"("id") ON DELETE SET NULL ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;
