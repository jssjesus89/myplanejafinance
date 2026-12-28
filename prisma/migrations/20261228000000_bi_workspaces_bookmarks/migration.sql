-- Workspaces e bookmarks do Estúdio BI (idempotente).
-- Persistência mínima: layout (x, y, w, h), widgets visíveis, chaves de filtro
-- validadas e preset de câmera. Nenhum valor monetário, texto livre ou PII.

CREATE TABLE IF NOT EXISTS "BiWorkspace" (
  "id" TEXT NOT NULL,
  "userId" TEXT NOT NULL,
  "name" TEXT NOT NULL,
  "isDefault" BOOLEAN NOT NULL DEFAULT false,
  "layoutJson" JSONB NOT NULL,
  "visibleWidgets" TEXT[] DEFAULT ARRAY[]::TEXT[],
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "BiWorkspace_pkey" PRIMARY KEY ("id")
);

CREATE INDEX IF NOT EXISTS "BiWorkspace_userId_idx" ON "BiWorkspace"("userId");
CREATE INDEX IF NOT EXISTS "BiWorkspace_userId_isDefault_idx" ON "BiWorkspace"("userId", "isDefault");

CREATE TABLE IF NOT EXISTS "BiBookmark" (
  "id" TEXT NOT NULL,
  "userId" TEXT NOT NULL,
  "workspaceId" TEXT,
  "name" TEXT NOT NULL,
  "filtersJson" JSONB NOT NULL,
  "cameraPreset" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "BiBookmark_pkey" PRIMARY KEY ("id")
);

CREATE INDEX IF NOT EXISTS "BiBookmark_userId_idx" ON "BiBookmark"("userId");
CREATE INDEX IF NOT EXISTS "BiBookmark_userId_workspaceId_idx" ON "BiBookmark"("userId", "workspaceId");

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'BiWorkspace_userId_fkey'
  ) THEN
    ALTER TABLE "BiWorkspace"
      ADD CONSTRAINT "BiWorkspace_userId_fkey"
      FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
  END IF;
END $$;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'BiBookmark_userId_fkey'
  ) THEN
    ALTER TABLE "BiBookmark"
      ADD CONSTRAINT "BiBookmark_userId_fkey"
      FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
  END IF;
END $$;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'BiBookmark_workspaceId_fkey'
  ) THEN
    ALTER TABLE "BiBookmark"
      ADD CONSTRAINT "BiBookmark_workspaceId_fkey"
      FOREIGN KEY ("workspaceId") REFERENCES "BiWorkspace"("id") ON DELETE SET NULL ON UPDATE CASCADE;
  END IF;
END $$;
