-- Importador multi-documentos: imagem/OCR, tipo de documento e metadados agregados.
ALTER TYPE "ImportSource" ADD VALUE IF NOT EXISTS 'IMAGE';
ALTER TYPE "DebtKind" ADD VALUE IF NOT EXISTS 'REAL_ESTATE';

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_type WHERE typname = 'ImportDocumentType') THEN
    CREATE TYPE "ImportDocumentType" AS ENUM (
      'BANK_STATEMENT',
      'PAYSLIP',
      'CREDIT_CARD',
      'FINANCING_VEHICLE',
      'FINANCING_REAL_ESTATE',
      'OTHER_EXPENSE'
    );
  END IF;
END $$;

ALTER TABLE "ImportBatch" ADD COLUMN IF NOT EXISTS "documentType" "ImportDocumentType";
ALTER TABLE "ImportBatch" ADD COLUMN IF NOT EXISTS "metadata" JSONB;
