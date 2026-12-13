/**
 * Reset único dos dados financeiros de um usuário (produção).
 *
 * Uso:
 *   npx tsx scripts/reset-financial-data.ts --email voce@exemplo.com --dry-run
 *   npx tsx scripts/reset-financial-data.ts --email voce@exemplo.com --confirm ZERAR
 *
 * Exige DATABASE_URL de produção. Exporte os dados antes (GET /api/account).
 */
import { getPrisma } from "@/lib/prisma";
import { isDemoMode, findUserByEmail, resetFinancialData, addAuditLog } from "@/lib/repository";

function arg(name: string) {
  const index = process.argv.indexOf(name);
  if (index === -1) return null;
  return process.argv[index + 1] ?? null;
}

async function main() {
  const email = arg("--email");
  const confirmation = arg("--confirm");
  const dryRun = process.argv.includes("--dry-run");

  if (!email) {
    console.error("Informe --email <email>.");
    process.exit(1);
  }
  if (isDemoMode()) {
    console.error("DATABASE_URL não configurada: este script exige o banco de produção.");
    process.exit(1);
  }
  if (!dryRun && confirmation !== "ZERAR") {
    console.error("Confirmação obrigatória: --confirm ZERAR (ou use --dry-run).");
    process.exit(1);
  }

  const prisma = getPrisma();
  if (!prisma) {
    console.error("Cliente Prisma indisponível. Configure DATABASE_URL.");
    process.exit(1);
  }

  const user = await findUserByEmail(email);
  if (!user) {
    console.error("Conta não encontrada.");
    process.exit(1);
  }

  const counts = {
    transactions: await prisma.transaction.count({ where: { userId: user.id } }),
    debts: await prisma.debt.count({ where: { userId: user.id } }),
    recurring: await prisma.recurringExpense.count({ where: { userId: user.id } }),
    importBatches: await prisma.importBatch.count({ where: { userId: user.id } }),
    merchantRules: await prisma.merchantRule.count({ where: { userId: user.id } }),
    investments: await prisma.investment.count({ where: { userId: user.id } }),
    snapshots: await prisma.monthlySnapshot.count({ where: { userId: user.id } }),
  };

  if (dryRun) {
    console.log(
      JSON.stringify(
        { dryRun: true, email: user.email, counts, note: "Nada foi apagado." },
        null,
        2,
      ),
    );
    return;
  }

  const result = await resetFinancialData(user.id);
  await addAuditLog({
    userId: user.id,
    action: "privacy.financial_data_reset",
    metadata: { ...result, requestedBy: "script" },
  });

  console.log(
    JSON.stringify(
      {
        ok: true,
        email: user.email,
        counts: result,
        message: "Dados financeiros zerados. Conta, categorias e segurança preservadas.",
      },
      null,
      2,
    ),
  );
}

main()
  .catch((error) => {
    console.error(error);
    process.exit(1);
  })
  .finally(async () => {
    await getPrisma()?.$disconnect();
  });
