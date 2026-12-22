-- Pares de lançamentos dispensados/marcados como "não é duplicidade" (idempotente).
-- Nenhuma PII/valor é armazenado: apenas ids opacos, código curto de motivo e data.

CREATE TABLE IF NOT EXISTS "DuplicateDismissal" (
  "id" TEXT NOT NULL,
  "userId" TEXT NOT NULL,
  "txIdA" TEXT NOT NULL,
  "txIdB" TEXT NOT NULL,
  "reason" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "DuplicateDismissal_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX IF NOT EXISTS "DuplicateDismissal_userId_txIdA_txIdB_key"
  ON "DuplicateDismissal"("userId", "txIdA", "txIdB");
CREATE INDEX IF NOT EXISTS "DuplicateDismissal_userId_txIdA_idx"
  ON "DuplicateDismissal"("userId", "txIdA");
CREATE INDEX IF NOT EXISTS "DuplicateDismissal_userId_txIdB_idx"
  ON "DuplicateDismissal"("userId", "txIdB");

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'DuplicateDismissal_userId_fkey'
  ) THEN
    ALTER TABLE "DuplicateDismissal"
      ADD CONSTRAINT "DuplicateDismissal_userId_fkey"
      FOREIGN KEY ("userId") REFERENCES "User"("id")
      ON DELETE CASCADE ON UPDATE CASCADE;
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'DuplicateDismissal_txIdA_fkey'
  ) THEN
    ALTER TABLE "DuplicateDismissal"
      ADD CONSTRAINT "DuplicateDismissal_txIdA_fkey"
      FOREIGN KEY ("txIdA") REFERENCES "Transaction"("id")
      ON DELETE CASCADE ON UPDATE CASCADE;
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'DuplicateDismissal_txIdB_fkey'
  ) THEN
    ALTER TABLE "DuplicateDismissal"
      ADD CONSTRAINT "DuplicateDismissal_txIdB_fkey"
      FOREIGN KEY ("txIdB") REFERENCES "Transaction"("id")
      ON DELETE CASCADE ON UPDATE CASCADE;
  END IF;
END
$$;
