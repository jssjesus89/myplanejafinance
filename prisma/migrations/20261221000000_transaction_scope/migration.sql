-- Escopo explícito Pessoal x Profissional por lançamento (idempotente).
-- Backfill: isReimbursable = true OU categoria "reembolsos" -> PROFESSIONAL;
-- demais (incluindo TRANSFER neutro/N/A) -> PERSONAL.
DO $$
BEGIN
  CREATE TYPE "TransactionScope" AS ENUM ('PERSONAL', 'PROFESSIONAL');
EXCEPTION
  WHEN duplicate_object THEN NULL;
END
$$;

ALTER TABLE "Transaction"
  ADD COLUMN IF NOT EXISTS "scope" "TransactionScope" NOT NULL DEFAULT 'PERSONAL';

UPDATE "Transaction" AS t
SET "scope" = 'PROFESSIONAL'
WHERE t."type" <> 'TRANSFER'
  AND (
    t."isReimbursable" = true
    OR EXISTS (
      SELECT 1
      FROM "Category" AS c
      WHERE c."id" = t."categoryId"
        AND c."slug" = 'reembolsos'
    )
  );

CREATE INDEX IF NOT EXISTS "Transaction_userId_scope_idx"
  ON "Transaction" ("userId", "scope");
