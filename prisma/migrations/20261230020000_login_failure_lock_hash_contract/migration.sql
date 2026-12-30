-- Fase 2/2 (contract) — executar somente DEPOIS que o código novo estiver
-- publicado em produção. Faz o backfill de eventuais linhas criadas pelo
-- código antigo durante a janela de deploy, torna emailHash NOT NULL, remove
-- os índices legados e elimina a coluna "email" em claro. Idempotente.

DO $$
BEGIN
  IF EXISTS (
    SELECT 1
    FROM information_schema.columns
    WHERE table_schema = current_schema()
      AND table_name = 'LoginFailureLock'
      AND column_name = 'email'
  ) THEN
    EXECUTE $migrate$
      UPDATE "LoginFailureLock"
      SET "emailHash" = encode(sha256(convert_to(lower(btrim("email")), 'UTF8')), 'hex')
      WHERE "emailHash" IS NULL AND "email" IS NOT NULL
    $migrate$;
  END IF;
END $$;

-- Linhas sem hash nem e-mail legado são lockouts órfãos/transitórios.
DELETE FROM "LoginFailureLock" WHERE "emailHash" IS NULL;

ALTER TABLE "LoginFailureLock" ALTER COLUMN "emailHash" SET NOT NULL;

DROP INDEX IF EXISTS "LoginFailureLock_email_ipHash_key";
DROP INDEX IF EXISTS "LoginFailureLock_email_lastFailedAt_idx";
ALTER TABLE "LoginFailureLock" DROP COLUMN IF EXISTS "email";

CREATE UNIQUE INDEX IF NOT EXISTS "LoginFailureLock_emailHash_ipHash_key"
  ON "LoginFailureLock"("emailHash", "ipHash");
CREATE INDEX IF NOT EXISTS "LoginFailureLock_emailHash_lastFailedAt_idx"
  ON "LoginFailureLock"("emailHash", "lastFailedAt");
