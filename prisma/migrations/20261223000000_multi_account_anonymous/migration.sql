-- Multi-conta bancaria anonimizada + conciliacao por conta (idempotente).
-- Nenhum nome/COMPE/ISPB de instituicao e persistido: apenas displayAlias neutro
-- e, opcionalmente, HMAC-SHA256 com pepper (accountFingerprintHash).

ALTER TABLE "Account"
  ADD COLUMN IF NOT EXISTS "displayAlias" TEXT NOT NULL DEFAULT 'Conta 01',
  ADD COLUMN IF NOT EXISTS "sortOrder" INTEGER NOT NULL DEFAULT 1,
  ADD COLUMN IF NOT EXISTS "isActive" BOOLEAN NOT NULL DEFAULT true,
  ADD COLUMN IF NOT EXISTS "accountFingerprintHash" TEXT,
  ADD COLUMN IF NOT EXISTS "fingerprintKeyVersion" INTEGER NOT NULL DEFAULT 1,
  ADD COLUMN IF NOT EXISTS "openingBalance" DECIMAL(14,2),
  ADD COLUMN IF NOT EXISTS "lastStatementDate" TIMESTAMP(3),
  ADD COLUMN IF NOT EXISTS "lastBalanceVerified" BOOLEAN;

ALTER TABLE "Transaction"
  ADD COLUMN IF NOT EXISTS "accountId" TEXT,
  ADD COLUMN IF NOT EXISTS "transferGroupId" TEXT;

ALTER TABLE "ImportBatch"
  ADD COLUMN IF NOT EXISTS "accountId" TEXT;

-- Usuarios legados sem nenhuma Account recebem a Conta 01 anonimizada.
INSERT INTO "Account" ("id", "userId", "name", "kind", "displayAlias", "sortOrder", "isActive", "balance", "monthlyRate", "createdAt", "updatedAt")
SELECT
  md5(u."id" || clock_timestamp()::text || random()::text),
  u."id",
  'Conta corrente',
  'checking',
  'Conta 01',
  1,
  true,
  0,
  0.08,
  CURRENT_TIMESTAMP,
  CURRENT_TIMESTAMP
FROM "User" u
WHERE NOT EXISTS (SELECT 1 FROM "Account" a WHERE a."userId" = u."id");

-- Backfill deterministico de alias/sortOrder por usuario (Conta 01, Conta 02, ...).
WITH ranked AS (
  SELECT
    "id",
    ROW_NUMBER() OVER (PARTITION BY "userId" ORDER BY "createdAt" ASC, "id" ASC) AS rn
  FROM "Account"
)
UPDATE "Account" a
SET
  "displayAlias" = 'Conta ' || LPAD(ranked.rn::text, 2, '0'),
  "sortOrder" = ranked.rn,
  "isActive" = COALESCE(a."isActive", true),
  "fingerprintKeyVersion" = COALESCE(a."fingerprintKeyVersion", 1)
FROM ranked
WHERE a."id" = ranked."id";

-- Backfill de accountId em transacoes de extrato legadas. Cartao (statementId,
-- paymentMethod CREDIT_CARD) e holerite (payslipId/paymentMethod PAYROLL) ficam
-- isolados com accountId NULL; MANUAL permanece sem vinculo automatico.
WITH primary_account AS (
  SELECT DISTINCT ON ("userId") "userId", "id"
  FROM "Account"
  ORDER BY "userId", "sortOrder" ASC, "createdAt" ASC, "id" ASC
)
UPDATE "Transaction" t
SET "accountId" = p."id"
FROM primary_account p
WHERE t."accountId" IS NULL
  AND t."userId" = p."userId"
  AND t."source" <> 'MANUAL'
  AND t."statementId" IS NULL
  AND t."payslipId" IS NULL
  AND (t."paymentMethod" IS NULL OR t."paymentMethod" NOT IN ('CREDIT_CARD', 'PAYROLL'));

-- Backfill de accountId em lotes legados de extrato (cartao/holerite isolados).
WITH primary_account AS (
  SELECT DISTINCT ON ("userId") "userId", "id"
  FROM "Account"
  ORDER BY "userId", "sortOrder" ASC, "createdAt" ASC, "id" ASC
)
UPDATE "ImportBatch" b
SET "accountId" = p."id"
FROM primary_account p
WHERE b."accountId" IS NULL
  AND b."userId" = p."userId"
  AND b."documentType" = 'BANK_STATEMENT';

-- Indices idempotentes.
CREATE UNIQUE INDEX IF NOT EXISTS "Account_userId_accountFingerprintHash_key"
  ON "Account"("userId", "accountFingerprintHash");
CREATE INDEX IF NOT EXISTS "Account_userId_idx"
  ON "Account"("userId");
CREATE INDEX IF NOT EXISTS "Account_userId_sortOrder_idx"
  ON "Account"("userId", "sortOrder");
CREATE INDEX IF NOT EXISTS "Transaction_userId_accountId_occurredAt_idx"
  ON "Transaction"("userId", "accountId", "occurredAt");
CREATE INDEX IF NOT EXISTS "Transaction_userId_transferGroupId_idx"
  ON "Transaction"("userId", "transferGroupId");
CREATE INDEX IF NOT EXISTS "ImportBatch_userId_accountId_idx"
  ON "ImportBatch"("userId", "accountId");

-- Foreign keys idempotentes.
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'Transaction_accountId_fkey'
  ) THEN
    ALTER TABLE "Transaction"
      ADD CONSTRAINT "Transaction_accountId_fkey"
      FOREIGN KEY ("accountId") REFERENCES "Account"("id")
      ON DELETE SET NULL ON UPDATE CASCADE;
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'ImportBatch_accountId_fkey'
  ) THEN
    ALTER TABLE "ImportBatch"
      ADD CONSTRAINT "ImportBatch_accountId_fkey"
      FOREIGN KEY ("accountId") REFERENCES "Account"("id")
      ON DELETE SET NULL ON UPDATE CASCADE;
  END IF;
END
$$;
