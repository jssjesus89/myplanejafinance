-- Lockout por par (email normalizado, ipHash) — idempotente.
-- Substitui o bloqueio global da conta no login, mitigando account lockout DoS.
CREATE TABLE IF NOT EXISTS "LoginFailureLock" (
  "id" TEXT NOT NULL,
  "email" TEXT NOT NULL,
  "ipHash" TEXT NOT NULL,
  "failedAttempts" INTEGER NOT NULL DEFAULT 0,
  "lockedUntil" TIMESTAMP(3),
  "lastFailedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "LoginFailureLock_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX IF NOT EXISTS "LoginFailureLock_email_ipHash_key"
  ON "LoginFailureLock"("email", "ipHash");

CREATE INDEX IF NOT EXISTS "LoginFailureLock_email_lastFailedAt_idx"
  ON "LoginFailureLock"("email", "lastFailedAt");
