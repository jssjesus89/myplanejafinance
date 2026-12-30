/**
 * Destravamento operacional de login (CLI administrativo, sem rota HTTP pública).
 *
 * Uso:
 *   npm run auth:unlock -- status --email usuario@exemplo.com
 *   npm run auth:unlock -- clear  --email usuario@exemplo.com
 *   (opcional) --env-file .env.production.local
 *
 * Variáveis de ambiente:
 *   DATABASE_URL_UNPOOLED (preferida) ou DATABASE_URL
 *   UPSTASH_REDIS_REST_URL / UPSTASH_REDIS_REST_TOKEN
 *     (fallback: KV_REST_API_URL / KV_REST_API_TOKEN da integração Upstash/Vercel)
 *
 * O comando `status` exibe contador/prazo de bloqueio por par (sem IP bruto),
 * freio global e TTL das chaves de rate limit do e-mail (hasheadas). O comando
 * `clear` remove os registros de LoginFailureLock do e-mail, zera o lockout
 * legado em User e apaga as chaves de rate limit do e-mail no Upstash Redis.
 * Nunca imprime tokens, senhas ou o IP bruto.
 */
import path from "node:path";
import { PrismaClient } from "@prisma/client";
import {
  GLOBAL_LOCK_MS,
  LOGIN_GLOBAL_FAILURE_THRESHOLD,
  LOGIN_GLOBAL_FAILURE_WINDOW_MS,
  LOGIN_HARD_CAP_MS,
  evaluateLockDeadline,
} from "../src/lib/auth/login-lock";
import { redisRateLimitKey } from "../src/lib/auth/rate-limit";
import { hashLoginEmail } from "../src/lib/auth/login-lock-hash";
import {
  loginEmailRateLimitKey,
  normalizeRateLimitEmail,
  resetEmailRateLimitKey,
} from "../src/lib/auth/rate-limit-keys";
import { retryAfterSecondsFromMs } from "../src/lib/retry-after";

type Command = "status" | "clear";

type CliArgs = {
  command: Command;
  email: string;
  envFile?: string;
};

const USAGE = `Uso: npm run auth:unlock -- <status|clear> --email <e-mail> [--env-file <arquivo>]`;

function parseArgs(argv: string[]): CliArgs {
  let command: Command = "status";
  let email = "";
  let envFile: string | undefined;
  let commandSet = false;

  for (let index = 0; index < argv.length; index += 1) {
    const arg = argv[index] ?? "";
    if (arg === "status" || arg === "clear") {
      command = arg;
      commandSet = true;
      continue;
    }
    if (arg === "--status") {
      command = "status";
      commandSet = true;
      continue;
    }
    if (arg === "--clear") {
      command = "clear";
      commandSet = true;
      continue;
    }
    if (arg === "--email" || arg === "--env-file") {
      const value = argv[index + 1];
      if (!value || value.startsWith("--")) throw new Error(`Faltou valor para ${arg}.`);
      if (arg === "--email") email = value;
      else envFile = value;
      index += 1;
      continue;
    }
    if (arg.startsWith("--email=")) {
      email = arg.slice("--email=".length);
      continue;
    }
    if (arg.startsWith("--env-file=")) {
      envFile = arg.slice("--env-file=".length);
      continue;
    }
    if (arg === "--help" || arg === "-h") {
      console.log(USAGE);
      process.exit(0);
    }
    throw new Error(`Argumento desconhecido: ${arg}`);
  }

  void commandSet;
  const normalizedEmail = normalizeRateLimitEmail(email);
  if (!normalizedEmail || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(normalizedEmail)) {
    throw new Error(`Informe um e-mail válido com --email. ${USAGE}`);
  }
  return { command, email: normalizedEmail, envFile };
}

function loadEnvFile(envFile: string | undefined) {
  if (!envFile) return;
  const loader = (process as unknown as { loadEnvFile?: (filePath: string) => void })
    .loadEnvFile;
  if (typeof loader !== "function") {
    throw new Error("Seu Node.js não suporta --env-file; exporte as variáveis manualmente.");
  }
  loader(path.resolve(envFile));
}

type UpstashConfig = { url: string; token: string };

/** `vercel env pull` grava `[SENSITIVE]` para variáveis secretas — trate como ausente. */
function readEnv(name: string): string {
  const value = process.env[name]?.trim() ?? "";
  return value && value !== "[SENSITIVE]" ? value : "";
}

function resolveUpstashConfig(): UpstashConfig | null {
  const url = (
    readEnv("UPSTASH_REDIS_REST_URL") ||
    readEnv("KV_REST_API_URL")
  ).replace(/\/$/, "");
  const token = readEnv("UPSTASH_REDIS_REST_TOKEN") || readEnv("KV_REST_API_TOKEN");
  if (!url || !token) return null;
  return { url, token };
}

async function upstashCommand<T>(
  config: UpstashConfig,
  command: Array<string | number>,
): Promise<T> {
  const response = await fetch(config.url, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${config.token}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify(command),
    cache: "no-store",
  });
  if (!response.ok) throw new Error(`Upstash HTTP ${response.status}`);
  const payload = (await response.json()) as { result?: T; error?: string };
  if (payload.error) throw new Error(`Upstash: ${payload.error}`);
  return payload.result as T;
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  loadEnvFile(args.envFile);

  const databaseUrl = readEnv("DATABASE_URL_UNPOOLED") || readEnv("DATABASE_URL");
  if (!databaseUrl) {
    throw new Error(
      "DATABASE_URL_UNPOOLED/DATABASE_URL ausente. Exporte as variáveis ou use --env-file.",
    );
  }

  const upstash = resolveUpstashConfig();
  if (args.command === "clear" && !upstash) {
    throw new Error(
      "Credenciais Upstash ausentes (UPSTASH_REDIS_REST_URL/TOKEN ou KV_REST_API_URL/TOKEN). Nada foi alterado.",
    );
  }

  const prisma = new PrismaClient({
    datasources: { db: { url: databaseUrl } },
  });

  try {
    const normalizedEmail = args.email;
    const emailHash = hashLoginEmail(normalizedEmail);
    const now = Date.now();
    const redisKeys = [
      redisRateLimitKey(loginEmailRateLimitKey(normalizedEmail)),
      redisRateLimitKey(resetEmailRateLimitKey(normalizedEmail)),
    ];

    if (args.command === "clear") {
      const deletedLocks = await prisma.loginFailureLock.deleteMany({
        where: { emailHash },
      });
      const updatedUsers = await prisma.user.updateMany({
        where: { email: normalizedEmail },
        data: { failedLoginAttempts: 0, lockedUntil: null },
      });
      console.log(`[Postgres] LoginFailureLock removidos: ${deletedLocks.count}`);
      console.log(`[Postgres] User (legado) limpos: ${updatedUsers.count}`);
      for (const key of redisKeys) {
        const removed = await upstashCommand<number>(upstash!, ["DEL", key]);
        console.log(`[Redis] ${key} removida=${removed === 1 ? "sim" : "não existia"}`);
      }
      console.log("Bloqueio de login limpo com sucesso (Postgres + Redis).");
      return;
    }

    console.log(`E-mail (hash SHA-256): ${emailHash.slice(0, 16)}…`);
    console.log("[Postgres] LoginFailureLock:");
    const locks = await prisma.loginFailureLock.findMany({
      where: { emailHash },
      orderBy: { lastFailedAt: "desc" },
    });
    if (locks.length === 0) {
      console.log("  (nenhum registro)");
    }
    for (const row of locks) {
      const evaluation = row.lockedUntil
        ? evaluateLockDeadline(row.lockedUntil, now, LOGIN_HARD_CAP_MS)
        : null;
      let estado = "sem bloqueio";
      if (evaluation?.active) {
        estado = `bloqueado (${retryAfterSecondsFromMs(evaluation.remainingMs)}s restantes${
          evaluation.hardCapApplied ? ", hard cap aplicado" : ""
        })`;
      } else if (row.lockedUntil) {
        estado = "bloqueio expirado";
      }
      console.log(
        `  - ipHash=${row.ipHash.slice(0, 8)}… tentativas=${row.failedAttempts} ` +
          `lockedUntil=${row.lockedUntil ? row.lockedUntil.toISOString() : "-"} ` +
          `lastFailedAt=${row.lastFailedAt.toISOString()} estado=${estado}`,
      );
    }

    const user = await prisma.user.findUnique({
      where: { email: normalizedEmail },
      select: { failedLoginAttempts: true, lockedUntil: true },
    });
    if (user) {
      console.log(
        `[Postgres] User (legado): failedLoginAttempts=${user.failedLoginAttempts} ` +
          `lockedUntil=${user.lockedUntil ? user.lockedUntil.toISOString() : "-"}`,
      );
    } else {
      console.log("[Postgres] User (legado): e-mail não encontrado na tabela User.");
    }

    const cutoff = new Date(now - LOGIN_GLOBAL_FAILURE_WINDOW_MS);
    const aggregate = await prisma.loginFailureLock.aggregate({
      where: {
        emailHash,
        lastFailedAt: { gte: cutoff },
        failedAttempts: { gt: 0 },
      },
      _sum: { failedAttempts: true },
      _max: { lastFailedAt: true },
    });
    const globalCount = aggregate._sum.failedAttempts ?? 0;
    let globalStatus = `sem freio global (${globalCount}/${LOGIN_GLOBAL_FAILURE_THRESHOLD} falhas na janela)`;
    if (globalCount >= LOGIN_GLOBAL_FAILURE_THRESHOLD && aggregate._max.lastFailedAt) {
      const brakeUntilMs = aggregate._max.lastFailedAt.getTime() + GLOBAL_LOCK_MS;
      globalStatus =
        brakeUntilMs > now
          ? `freio global ativo (${retryAfterSecondsFromMs(
              Math.min(brakeUntilMs - now, GLOBAL_LOCK_MS),
            )}s restantes; ${globalCount} falhas)`
          : `freio global expirado (${globalCount} falhas na janela)`;
    }
    console.log(`[Postgres] Freio global: ${globalStatus}`);

    if (!upstash) {
      console.log(
        "[Redis] credenciais ausentes (defina UPSTASH_REDIS_REST_URL/TOKEN ou KV_REST_API_URL/TOKEN); TTL não consultado.",
      );
      return;
    }
    for (const key of redisKeys) {
      const value = await upstashCommand<string | null>(upstash, ["GET", key]);
      const pttl = await upstashCommand<number>(upstash, ["PTTL", key]);
      const ttlLabel =
        pttl === -2
          ? "chave ausente"
          : pttl === -1
            ? "SEM EXPIRAÇÃO (TTL=-1 — estado anormal)"
            : `${pttl}ms`;
      console.log(`[Redis] ${key} contador=${value ?? "(ausente)"} PTTL=${ttlLabel}`);
    }
  } finally {
    await prisma.$disconnect();
  }
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : error);
  process.exit(1);
});
