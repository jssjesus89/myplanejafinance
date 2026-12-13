import { categorize } from "@/lib/categorizer";
import { normalizeImportText } from "@/lib/import/parse";
import type { DocumentMetadata, ParserContext, ParserOutput, RawRow } from "@/lib/import/types";

const BOLETO_HINTS = ["boleto", "conta de", "concessionaria", "tributo", "iptu", "ipva", "condominio"];
const RECEIPT_HINTS = ["recibo", "comprovante", "nota fiscal", "cupom"];

export function parseOtherExpense(context: ParserContext): ParserOutput {
  const rows: RawRow[] = [];
  const byCategory: Record<string, number> = {};
  let boletos = 0;
  let receipts = 0;
  let total = 0;

  for (const row of context.rows) {
    const description = normalizeImportText(row.description);
    const categorization = categorize({ description: row.description, amount: row.amount });
    byCategory[categorization.categorySlug] =
      (byCategory[categorization.categorySlug] ?? 0) + row.amount;
    total += row.amount;

    if (BOLETO_HINTS.some((hint) => description.includes(hint))) boletos += row.amount;
    if (RECEIPT_HINTS.some((hint) => description.includes(hint))) receipts += row.amount;

    rows.push({ ...row, direction: "debit", kind: "CHARGE" });
  }

  const metadata: DocumentMetadata = {
    documentType: "OTHER_EXPENSE",
    other: {
      total: Number(total.toFixed(2)),
      boletos: Number(boletos.toFixed(2)),
      receipts: Number(receipts.toFixed(2)),
      byCategory: Object.fromEntries(
        Object.entries(byCategory).map(([key, value]) => [key, Number(value.toFixed(2))]),
      ),
    },
    totals: {
      total: Number(total.toFixed(2)),
      income: 0,
      expenses: Number(total.toFixed(2)),
      reimbursable: 0,
      installments: 0,
    },
  };

  return { rows, metadata, warnings: [] };
}
