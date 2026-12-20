/**
 * Limpeza idempotente de metadados legados de importação.
 *
 * Remove `bankCode`, `profileId` e `adapterId` de `ImportBatch.metadata.bank`
 * (preservando `balanceVerified`/`openingBalance` e demais agregados) em todos
 * os lotes existentes. Nunca imprime valores de metadados/PII.
 *
 *   npm run import:clean-metadata
 */
import { getPrisma } from "../src/lib/prisma";
import {
  metadataHasLegacyBankIdentifiers,
  sanitizeLegacyImportMetadata,
} from "../src/lib/import/metadata";

export async function sanitizeLegacyImportBatches(): Promise<{ scanned: number; updated: number }> {
  const prisma = getPrisma();
  if (!prisma) {
    console.log("DATABASE_URL ausente: nenhum lote Prisma para limpar (modo local/demo).");
    return { scanned: 0, updated: 0 };
  }
  const batches = await prisma.importBatch.findMany({
    select: { id: true, metadata: true },
  });
  let updated = 0;
  for (const batch of batches) {
    if (!metadataHasLegacyBankIdentifiers(batch.metadata)) continue;
    const sanitized = sanitizeLegacyImportMetadata(batch.metadata);
    await prisma.importBatch.update({
      where: { id: batch.id },
      data: { metadata: (sanitized ?? undefined) as any },
    });
    updated += 1;
  }
  console.log(
    `Metadados de importação saneados: ${updated} lote(s) atualizado(s) de ${batches.length} analisado(s).`,
  );
  return { scanned: batches.length, updated };
}

sanitizeLegacyImportBatches()
  .then(() => process.exit(0))
  .catch((error) => {
    console.error("Falha ao sanear metadados de importação:", error instanceof Error ? error.message : error);
    process.exit(1);
  });
