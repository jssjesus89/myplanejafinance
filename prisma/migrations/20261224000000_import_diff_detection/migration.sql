-- Detecção de documentos já importados (SHA-256 local) e diff assistido (idempotente).
-- O hash é calculado no navegador sobre o conteúdo normalizado/bytes locais;
-- nenhum arquivo bruto, nome de arquivo ou PII é persistido neste campo.
ALTER TABLE "ImportBatch"
  ADD COLUMN IF NOT EXISTS "contentHash" TEXT;

CREATE INDEX IF NOT EXISTS "ImportBatch_userId_documentType_contentHash_idx"
  ON "ImportBatch"("userId", "documentType", "contentHash");
