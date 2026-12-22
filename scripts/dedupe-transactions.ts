/**
 * Revisão e eliminação segura de duplicidades de lançamentos (CLI).
 *
 * - Modo padrão `--dry-run` (somente leitura): lista grupos suspeitos por data
 *   + valor + conta anonimizada, recomendação de qual manter e impacto
 *   estimado no mês; nunca imprime PII, nomes de banco ou segredos.
 * - `--apply` exige `--i-understand` e (`--confirm-group=<key>` ou
 *   `--only-high`); usa a mesma transação segura da API (preserva ao menos 1
 *   registro, respeita `expectedUpdatedAt`, cofre blindado e conciliação).
 * - `--print-sql` imprime consultas SELECT somente-leitura para conferência no
 *   Neon (nenhum DELETE cego).
 *
 * Exemplos:
 *   npm run tx:dedupe -- --dry-run --env-file=.env.production.local
 *   npm run tx:dedupe -- --dry-run --month=2026-12 --user=<userId>
 *   npm run tx:dedupe -- --apply --confirm-group=<key> --i-understand --confirm-unlink
 *   npm run tx:dedupe -- --apply --only-high --i-understand
 *   npm run tx:dedupe -- --print-sql
 */
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import type { DuplicateGroupDto, DuplicateScanResult } from "@/lib/repository";

type CliArgs = {
  apply: boolean;
  dryRun: boolean;
  iUnderstand: boolean;
  onlyHigh: boolean;
  confirmGroups: string[];
  userId: string | null;
  month: string | null;
  confirmReversePocket: boolean;
  confirmUnlink: boolean;
  envFile: string | null;
  printSql: boolean;
  help: boolean;
};

function parseArgs(argv: string[]): CliArgs {
  const args: CliArgs = {
    apply: false,
    dryRun: false,
    iUnderstand: false,
    onlyHigh: false,
    confirmGroups: [],
    userId: null,
    month: null,
    confirmReversePocket: false,
    confirmUnlink: false,
    envFile: null,
    printSql: false,
    help: false,
  };
  for (let i = 0; i < argv.length; i += 1) {
    const raw = argv[i]!;
    if (raw === "--dry-run") args.dryRun = true;
    else if (raw === "--apply") args.apply = true;
    else if (raw === "--i-understand") args.iUnderstand = true;
    else if (raw === "--only-high") args.onlyHigh = true;
    else if (raw === "--confirm-reverse-pocket") args.confirmReversePocket = true;
    else if (raw === "--confirm-unlink") args.confirmUnlink = true;
    else if (raw === "--print-sql") args.printSql = true;
    else if (raw === "--help" || raw === "-h") args.help = true;
    else if (raw.startsWith("--confirm-group=")) {
      const value = raw.slice("--confirm-group=".length).trim();
      if (value) args.confirmGroups.push(value);
    } else if (raw === "--confirm-group") {
      const value = String(argv[i + 1] ?? "").trim();
      if (value && !value.startsWith("--")) {
        args.confirmGroups.push(value);
        i += 1;
      }
    } else if (raw.startsWith("--user=")) {
      args.userId = raw.slice("--user=".length).trim() || null;
    } else if (raw === "--user") {
      const value = String(argv[i + 1] ?? "").trim();
      if (value && !value.startsWith("--")) {
        args.userId = value;
        i += 1;
      }
    } else if (raw.startsWith("--month=")) {
      args.month = raw.slice("--month=".length).trim() || null;
    } else if (raw === "--month") {
      const value = String(argv[i + 1] ?? "").trim();
      if (value && !value.startsWith("--")) {
        args.month = value;
        i += 1;
      }
    } else if (raw.startsWith("--env-file=")) {
      args.envFile = raw.slice("--env-file=".length).trim() || null;
    } else if (raw === "--env-file") {
      const value = String(argv[i + 1] ?? "").trim();
      if (value && !value.startsWith("--")) {
        args.envFile = value;
        i += 1;
      }
    }
  }
  if (!args.apply) args.dryRun = true;
  return args;
}

function loadEnvFile(filePath: string) {
  const resolved = path.resolve(filePath);
  if (!fs.existsSync(resolved)) {
    throw new Error("Arquivo de ambiente não encontrado.");
  }
  for (const line of fs.readFileSync(resolved, "utf8").split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith("#")) continue;
    const match = trimmed.match(/^([A-Za-z_][A-Za-z0-9_]*)=(.*)$/);
    if (!match) continue;
    let value = match[2]!.trim();
    if (
      (value.startsWith('"') && value.endsWith('"')) ||
      (value.startsWith("'") && value.endsWith("'"))
    ) {
      value = value.slice(1, -1);
    }
    if (!(match[1]! in process.env)) process.env[match[1]!] = value;
  }
}

const READ_ONLY_SQL = `-- 1) Conferência dos lançamentos suspeitos (ex.: DEBITO PRESTACAO HAB)
SELECT
  t."userId",
  (t."occurredAt" AT TIME ZONE 'UTC')::date AS occurred_date,
  t."type",
  t."amount",
  COALESCE(a."displayAlias", 'Sem conta') AS account_alias,
  t."description",
  t."source",
  t."paymentMethod",
  t."scope",
  t."reimbursementStatus",
  (t."statementId" IS NOT NULL) AS has_statement,
  (t."payslipId" IS NOT NULL) AS has_payslip,
  (t."transferGroupId" IS NOT NULL) AS has_transfer_group,
  t."id",
  t."createdAt",
  t."updatedAt"
FROM "Transaction" t
LEFT JOIN "Account" a ON a."id" = t."accountId"
WHERE t."description" ILIKE '%PRESTACAO HAB%'
ORDER BY t."userId", occurred_date, t."amount", t."createdAt";

-- 2) Grupos duplicados na mesma conta (data UTC + valor + tipo + conta)
SELECT
  t."userId",
  (t."occurredAt" AT TIME ZONE 'UTC')::date AS occurred_date,
  t."type",
  t."amount",
  COALESCE(a."displayAlias", 'Sem conta') AS account_alias,
  COUNT(*) AS copies,
  ARRAY_AGG(t."id" ORDER BY t."createdAt") AS ids,
  ARRAY_AGG(t."source" ORDER BY t."createdAt") AS sources
FROM "Transaction" t
LEFT JOIN "Account" a ON a."id" = t."accountId"
GROUP BY t."userId", occurred_date, t."type", t."amount", COALESCE(a."displayAlias", 'Sem conta')
HAVING COUNT(*) > 1
ORDER BY occurred_date DESC, t."amount" DESC;

-- 3) Mesma data/valor/tipo em contas diferentes (possível reimportação em conta duplicada)
SELECT
  t."userId",
  (t."occurredAt" AT TIME ZONE 'UTC')::date AS occurred_date,
  t."type",
  t."amount",
  COUNT(*) AS copies,
  COUNT(DISTINCT t."accountId") AS accounts,
  ARRAY_AGG(DISTINCT COALESCE(a."displayAlias", 'Sem conta')) AS account_aliases
FROM "Transaction" t
LEFT JOIN "Account" a ON a."id" = t."accountId"
GROUP BY t."userId", occurred_date, t."type", t."amount"
HAVING COUNT(*) > 1 AND COUNT(DISTINCT COALESCE(t."accountId", t."id")) > 1
ORDER BY occurred_date DESC, t."amount" DESC;`;

function helpText() {
  console.log(
    [
      "Uso: npm run tx:dedupe -- [opções]",
      "",
      "Opções:",
      "  --dry-run                 Somente leitura (padrão). Lista grupos, recomendação e impacto.",
      "  --apply                   Aplica exclusões seguras (exige --i-understand).",
      "  --confirm-group=<key>     Aplica apenas o grupo informado (pode repetir; key do dry-run).",
      "  --only-high               Aplica apenas grupos HIGH da mesma conta, sem RECEIVED/conciliados.",
      "  --i-understand            Confirmação explícita obrigatória para --apply.",
      "  --confirm-reverse-pocket  Permite excluir despesa PROFESSIONAL RECEIVED estornando o cofre.",
      "  --confirm-unlink          Permite excluir item conciliado (desfaz vínculo/ponta oposta).",
      "  --user=<userId>           Restringe a um usuário (id opaco).",
      "  --month=YYYY-MM           Competência do impacto estimado (padrão: mês atual).",
      "  --env-file=<arquivo>      Carrega variáveis de ambiente de um arquivo (ex.: .env.production.local).",
      "  --print-sql               Imprime consultas SELECT somente-leitura para conferência no Neon.",
      "",
      "Segurança: nunca imprime PII/nomes de banco; o snapshot de rollback é gravado fora do repositório.",
    ].join("\n"),
  );
}

function formatBRL(cents: number): string {
  return new Intl.NumberFormat("pt-BR", { style: "currency", currency: "BRL" }).format(
    (Number.isFinite(cents) ? cents : 0) / 100,
  );
}

function monthKeyOf(date: Date) {
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}`;
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  if (args.help) {
    helpText();
    return;
  }
  if (args.printSql) {
    console.log(READ_ONLY_SQL);
    return;
  }
  if (args.envFile) {
    try {
      loadEnvFile(args.envFile);
    } catch (error) {
      console.error(error instanceof Error ? error.message : "Falha ao carregar --env-file.");
      process.exit(1);
    }
  }
  if (args.apply) {
    if (!args.iUnderstand) {
      console.error("Confirmação obrigatória: use --i-understand junto com --apply.");
      process.exit(1);
    }
    if (args.confirmGroups.length === 0 && !args.onlyHigh) {
      console.error("Informe --confirm-group=<key> ou --only-high para aplicar.");
      process.exit(1);
    }
  }

  const repo = await import("@/lib/repository");
  const monthly = await import("@/lib/monthly-snapshots");
  const { getPrisma } = await import("@/lib/prisma");
  const { getDemoState } = await import("@/lib/demo-store");

  const now = new Date();
  const impactMonth = args.month ?? monthKeyOf(now);
  if (!/^\d{4}-\d{2}$/.test(impactMonth)) {
    console.error("--month deve usar o formato YYYY-MM.");
    process.exit(1);
  }

  let userIds: string[];
  if (repo.isDemoMode()) {
    const state = await getDemoState();
    userIds = state.users.map((user) => user.id);
  } else {
    const prisma = getPrisma();
    if (!prisma) {
      console.error("Cliente Prisma indisponível. Configure DATABASE_URL (ou use --env-file).");
      process.exit(1);
    }
    const users = await prisma.user.findMany({ select: { id: true } });
    userIds = users.map((user) => user.id);
  }
  if (args.userId) userIds = userIds.filter((id) => id === args.userId);
  if (userIds.length === 0) {
    console.error(
      args.userId
        ? "Usuário não encontrado."
        : "Nenhum usuário encontrado (configure DATABASE_URL ou use --env-file).",
    );
    process.exit(1);
  }

  const scans = new Map<string, DuplicateScanResult>();
  for (const userId of userIds) {
    scans.set(userId, await repo.scanDuplicateGroups(userId, { includeDismissed: false }));
  }

  if (!args.apply) {
    console.log(
      `Revisão de duplicidades — modo DRY-RUN (somente leitura) — ${new Date().toISOString()}`,
    );
    let totalGroups = 0;
    const allDeleteIds = new Set<string>();
    const impactByUser = new Map<
      string,
      {
        beforeCategory: Map<string, number>;
        beforeTotal: number;
        beforeCount: number;
        afterCategory: Map<string, number>;
        afterTotal: number;
        afterCount: number;
        affectedRows: number;
      }
    >();

    for (const userId of userIds) {
      const scan = scans.get(userId)!;
      const activeGroups = scan.groups.filter((group) => !group.dismissed);
      totalGroups += activeGroups.length;
      if (activeGroups.length === 0) continue;
      console.log(`\nUsuário ${userId}: ${activeGroups.length} grupo(s) suspeito(s)`);

      // Impacto estimado: todos os grupos ativos, removendo os candidatos a
      // exclusão (mantendo o recomendado) no mês selecionado.
      let dashboard: Awaited<ReturnType<typeof repo.getDashboardData>> | null = null;
      try {
        dashboard = await repo.getDashboardData(userId, { month: impactMonth, now });
      } catch {
        dashboard = null;
      }
      const deleteIdsForUser = new Set(
        activeGroups.flatMap((group) => group.deleteCandidateIds),
      );
      for (const id of deleteIdsForUser) allDeleteIds.add(id);

      for (const [groupIndex, group] of activeGroups.entries()) {
        const keep = group.items.find((item) => item.id === group.recommendedKeepId);
        console.log(
          `\n[${groupIndex + 1}] ${group.key} | ${group.occurredDate} | ${group.type} | ${formatBRL(group.amountCents)} | confiança=${group.confidence} | instituição=${group.institutionRule}`,
        );
        console.log(
          `    descrição (sanitizada): ${keep?.description ?? "—"}`,
        );
        console.log(
          `    manter recomendado: ${group.recommendedKeepId} (${group.recommendedKeepReason}) | possível duplicidade: ${formatBRL(group.potentialDuplicateCountCents)}`,
        );
        for (const item of group.items) {
          const flags = [
            item.isRecommendedKeep ? "MANTER_RECOMENDADO" : "CANDIDATO_EXCLUSAO",
            item.isReconciled ? `CONCILIADO(${item.linkKinds.join("+") || "sim"})` : null,
            item.isReceivedProfessional || item.reimbursementStatus === "RECEIVED"
              ? "REEMBOLSO_RECEBIDO"
              : item.reimbursementStatus === "PENDING"
                ? "REEMBOLSO_PENDENTE"
                : null,
            item.manualTypeOverride ? "OVERRIDE_MANUAL" : null,
          ].filter(Boolean);
          console.log(
            `      - ${item.id} | conta=${item.accountAlias ?? "Sem conta"} | origem=${item.source} | criado=${item.createdAt} | atualizado=${item.updatedAt} | ${formatBRL(repo.duplicateMoneyToCents(item.amount))} | ${flags.join(", ")}`,
          );
        }
      }

      if (dashboard) {
        const periodExpenses = dashboard.periodTransactions.filter(
          (tx) => tx.type === "EXPENSE",
        );
        const categoryById = new Map(dashboard.categories.map((category) => [category.id, category.name]));
        const beforeCategory = new Map<string, number>();
        let beforeTotal = 0;
        for (const tx of periodExpenses) {
          const cents = repo.duplicateMoneyToCents(tx.amount);
          beforeTotal += cents;
          const key = tx.categoryId ? categoryById.get(tx.categoryId) ?? "Sem categoria" : "Sem categoria";
          beforeCategory.set(key, (beforeCategory.get(key) ?? 0) + cents);
        }
        const affected = periodExpenses.filter((tx) => deleteIdsForUser.has(tx.id));
        const afterCategory = new Map(beforeCategory);
        let afterTotal = beforeTotal;
        for (const tx of affected) {
          const cents = repo.duplicateMoneyToCents(tx.amount);
          afterTotal -= cents;
          const key = tx.categoryId ? categoryById.get(tx.categoryId) ?? "Sem categoria" : "Sem categoria";
          afterCategory.set(key, (afterCategory.get(key) ?? 0) - cents);
        }
        impactByUser.set(userId, {
          beforeCategory,
          afterCategory,
          beforeTotal,
          afterTotal,
          beforeCount: periodExpenses.length,
          afterCount: periodExpenses.length - affected.length,
          affectedRows: affected.length,
        });
        console.log(`\n    Impacto estimado em ${impactMonth} (se excluir todos os candidatos recomendados):`);
        for (const [categoryName, after] of afterCategory) {
          const before = beforeCategory.get(categoryName) ?? 0;
          if (before !== after) {
            console.log(
              `      ${categoryName}: ${formatBRL(before)} → ${formatBRL(after)}`,
            );
          }
        }
        console.log(
          `      Total do período (saídas): – ${formatBRL(beforeTotal)} → – ${formatBRL(afterTotal)}`,
        );
        console.log(
          `      Lançamentos no período: ${impactByUser.get(userId)!.beforeCount} → ${impactByUser.get(userId)!.afterCount}`,
        );
      }
    }

    if (totalGroups === 0) {
      console.log("Nenhuma duplicidade suspeita encontrada nos lançamentos analisados.");
    } else {
      console.log(
        `\nResumo: ${totalGroups} grupo(s) suspeito(s); nenhuma alteração foi feita (dry-run).`,
      );
      console.log(
        "Para aplicar com segurança: npm run tx:dedupe -- --apply --confirm-group=<key> --i-understand (ou --only-high).",
      );
    }
    console.log("\nSQL somente-leitura de conferência: npm run tx:dedupe -- --print-sql");
    return;
  }

  // ----------------------------- APPLY -------------------------------------
  const eligibleForHigh = (group: DuplicateGroupDto) => {
    if (group.dismissed || group.confidence !== "HIGH") return false;
    if (group.institutionRule !== "EXACT_SAME_ACCOUNT") return false;
    const deleteItems = group.items.filter((item) => item.id !== group.recommendedKeepId);
    if (deleteItems.length === 0) return false;
    return group.items.every(
      (item) =>
        item.reimbursementStatus !== "RECEIVED" &&
        !item.isReceivedProfessional &&
        !item.isReconciled &&
        item.linkKinds.length === 0,
    );
  };

  const selectedByUser = new Map<string, DuplicateGroupDto[]>();
  for (const userId of userIds) {
    const scan = scans.get(userId)!;
    const active = scan.groups.filter((group) => !group.dismissed);
    const selected = active.filter((group) => {
      const byKey = args.confirmGroups.includes(group.key);
      const byHigh = args.onlyHigh && eligibleForHigh(group);
      return byKey || byHigh;
    });
    selectedByUser.set(userId, selected);
  }
  const totalSelected = Array.from(selectedByUser.values()).reduce(
    (acc, groups) => acc + groups.length,
    0,
  );
  if (totalSelected === 0) {
    console.log("Nenhum grupo selecionado para aplicar (chaves não encontradas ou nenhum HIGH elegível).");
    process.exit(1);
  }

  const snapshotGroups: unknown[] = [];
  let deletedTotal = 0;
  let failedGroups = 0;
  for (const userId of userIds) {
    const selected = selectedByUser.get(userId) ?? [];
    if (selected.length === 0) continue;
    console.log(`\nAplicando ${selected.length} grupo(s) do usuário ${userId}...`);
    let userDeleted = 0;
    let userGroupsProcessed = 0;
    for (const group of selected) {
      const deleteItems = group.items
        .filter((item) => item.id !== group.recommendedKeepId)
        .map((item) => ({ id: item.id, expectedUpdatedAt: item.updatedAt }));
      if (deleteItems.length === 0) continue;
      const toDelete = group.items.filter((item) => item.id !== group.recommendedKeepId);
      const needsPocket = toDelete.some(
        (item) => item.isReceivedProfessional || item.reimbursementStatus === "RECEIVED",
      );
      const needsUnlink = toDelete.some((item) => item.isReconciled || item.linkKinds.length > 0);
      if (needsPocket && !args.confirmReversePocket) {
        console.error(`  [BLOQUEADO] ${group.key}: contém reembolso recebido; use --confirm-reverse-pocket.`);
        failedGroups += 1;
        continue;
      }
      if (needsUnlink && !args.confirmUnlink) {
        console.error(`  [BLOQUEADO] ${group.key}: contém vínculo de conciliação; use --confirm-unlink.`);
        failedGroups += 1;
        continue;
      }
      snapshotGroups.push({
        userId,
        key: group.key,
        occurredDate: group.occurredDate,
        type: group.type,
        amount: group.amount,
        keepId: group.recommendedKeepId,
        keepReason: group.recommendedKeepReason,
        items: group.items.map((item) => ({
          id: item.id,
          occurredAt: item.occurredAt,
          amount: item.amount,
          description: item.description,
          categoryId: item.categoryId,
          paymentMethod: item.paymentMethod,
          scope: item.scope,
          accountAlias: item.accountAlias,
          source: item.source,
          statementId: null,
          payslipId: null,
          expectedUpdatedAt: item.updatedAt,
          isRecommendedKeep: item.isRecommendedKeep,
          isReconciled: item.isReconciled,
          linkKinds: item.linkKinds,
          reimbursementStatus: item.reimbursementStatus,
        })),
      });
      const result = await repo.resolveDuplicateAction(userId, {
        action: "KEEP_AND_DELETE_OTHERS",
        keepId: group.recommendedKeepId,
        deleteItems,
        confirmReversePocket: args.confirmReversePocket,
        confirmUnlink: args.confirmUnlink,
      });
      if (!result.ok) {
        console.error(`  [FALHA] ${group.key}: ${result.code}`);
        failedGroups += 1;
        continue;
      }
      if (result.action !== "KEEP_AND_DELETE_OTHERS") continue;
      userDeleted += result.deletedCount;
      userGroupsProcessed += 1;
      console.log(
        `  [OK] ${group.key}: ${result.deletedCount} exclusão(ões); preservado ${group.recommendedKeepId}; cofre estornado=${result.reversedPocketAmount > 0}; vínculos desfeitos=${result.unlinkedOppositeIds.length}.`,
      );
    }
    if (userGroupsProcessed > 0) {
      await monthly.rebuildMonthlySnapshots(userId);
      await repo.addAuditLog({
        userId,
        action: "transaction.duplicate_resolved",
        metadata: {
          source: "cli",
          deletedCount: userDeleted,
          groupsProcessed: userGroupsProcessed,
          keepPreserved: true,
          snapshotsRebuilt: true,
        },
      });
      deletedTotal += userDeleted;
    }
  }

  if (snapshotGroups.length > 0) {
    const snapshotPath = path.join(
      os.tmpdir(),
      `consultor-financeiro-dedupe-snapshot-${Date.now()}.json`,
    );
    fs.writeFileSync(
      snapshotPath,
      JSON.stringify(
        {
          generatedAt: new Date().toISOString(),
          note: "Snapshot lógico local (fora do repositório/git). Contém apenas DTOs anonimizados; nenhum segredo/PII.",
          groups: snapshotGroups,
        },
        null,
        2,
      ),
      "utf8",
    );
    console.log(`\nSnapshot lógico de auditoria gravado em: ${snapshotPath}`);
  }
  console.log(
    `\nConcluído: ${deletedTotal} lançamento(s) excluído(s); ${failedGroups} grupo(s) bloqueado(s)/com falha.`,
  );
  if (failedGroups > 0) process.exitCode = 1;
}

main().catch((error) => {
  const message = error instanceof Error ? error.message : String(error);
  const sanitized = message
    .replace(/postgres(?:ql)?:\/\/\S+/gi, "[DATABASE_URL]")
    .replace(/\b[A-Za-z0-9_-]{24,}\b/g, "[REDACTED]");
  console.error("Falha ao executar tx:dedupe:", sanitized);
  process.exit(1);
});
