-- Fase 1/2 (expand) — compatível com o código antigo durante o deploy.
-- Adiciona emailHash, faz backfill dos registros existentes, relaxa email para
-- nullable (novas linhas do código novo não enviam email) e cria os índices
-- novos. A coluna legada "email" e seus índices permanecem até a fase 2.

ALTER TABLE "LoginFailureLock" ADD COLUMN IF NOT EXISTS "emailHash" TEXT;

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
    ALTER TABLE "LoginFailureLock" ALTER COLUMN "email" DROP NOT NULL;
  END IF;
END $$;

CREATE UNIQUE INDEX IF NOT EXISTS "LoginFailureLock_emailHash_ipHash_key"
  ON "LoginFailureLock"("emailHash", "ipHash");
CREATE INDEX IF NOT EXISTS "LoginFailureLock_emailHash_lastFailedAt_idx"
  ON "LoginFailureLock"("emailHash", "lastFailedAt");
