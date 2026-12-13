/**
 * Reset único dos dados financeiros de um usuário (produção).
 *
 * Uso:
 *   npx tsx scripts/reset-financial-data.ts --email voce@exemplo.com --dry-run
 *   npx tsx scripts/reset-financial-data.ts --email voce@exemplo.com --confirm ZERAR
 *
 * Exige DATABASE_URL de produção. Exporte os dados antes (GET /api/account).
 * O output nunca exibe e-mail completo, DATABASE_URL ou valores financeiros.
 */
import { getPrisma } from "@/lib/prisma";
import { isDemoMode, findUserByEmail, resetFinancialData, addAuditLog } from "@/lib/repository";

function arg(name: string) {
  const index = process.argv.indexOf(name);
  if (index === -1) return null;
  return process.argv[index + 1] ?? null;
}

/** Mascara o e-mail para não expor PII no output. */
function maskEmail(email: string) {
  const [local, domain] = email.split("@");
  const [name, ...rest] = (domain ?? "").split(".");
  return `${local?.slice(0, 1) ?? "?"}***@${name?.slice(0, 1) ?? "?"}***.${rest.join(".") || "?"}`;
}

/** Remove qualquer credencial/conexão de mensagens de erro. */
function safeError(error: unknown) {
  const raw = error instanceof Error ? error.message : "erro desconhecido";
  const databaseUrl = process.env.DATABASE_URL;
  let message = raw;
  if (databaseUrl) message = message.split(databaseUrl).join("[DATABASE_URL]");
  message = message.replace(/postgres(?:ql)?:\/\/\S+/gi, "[DATABASE_URL]");
  return `${error instanceof Error ? error.name : "Error"}: ${message}`;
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

  const maskedEmail = maskEmail(user.email);

  // Apenas contagens: nenhum saldo, dívida ou valor financeiro no output.
  const counts = {
    transactions: await prisma.transaction.count({ where: { userId: user.id } }),
    debts: await prisma.debt.count({ where: { userId: user.id } }),
    recurring: await prisma.recurringExpense.count({ where: { userId: user.id } }),
    importBatches: await prisma.importBatch.count({ where: { userId: user.id } }),
    merchantRules: await prisma.merchantRule.count({ where: { userId: user.id } }),
    investments: await prisma.investment.count({ where: { userId: user.id } }),
    snapshots: await prisma.monthlySnapshot.count({ where: { userId: user.id } }),
    accounts: await prisma.account.count({ where: { userId: user.id } }),
    refundPocketPresent: Boolean(await prisma.refundPocket.findUnique({ where: { userId: user.id } })),
  };

  if (dryRun) {
    console.log(
      JSON.stringify(
        { dryRun: true, email: maskedEmail, counts, note: "Nada foi apagado." },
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
        email: maskedEmail,
        removed: {
          transactions: result.transactions,
          debts: result.debts,
          recurring: result.recurring,
          importBatches: result.importBatches,
          merchantRules: result.merchantRules,
          investments: result.investments,
          snapshots: result.snapshots,
        },
        zeroed: {
          accounts: result.accounts,
          refundPocket: result.refundPocket > 0,
        },
        message: "Dados financeiros zerados. Conta, categorias e segurança preservadas.",
      },
      null,
      2,
    ),
  );
}

main()
  .catch((error) => {
    console.error(`Falha ao executar o reset. ${safeError(error)}`);
    process.exit(1);
  })
  .finally(async () => {
    await getPrisma()?.$disconnect();
  });
