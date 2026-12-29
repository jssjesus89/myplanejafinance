/**
 * Registro operacional do Consultor Financeiro.
 *
 * Mantém um histórico append-only em `docs/operations-log.json` e gera o
 * relatório legível `docs/IMPLEMENTATION_LOG.md` com:
 * - implementações (título, resumo, arquivos, commit base, verificações);
 * - implantações (ambiente, status, commit, versão, URL, observação);
 * - snapshots de configuração (nomes de variáveis de ambiente, scripts,
 *   dependências, schema/migrações Prisma, CI, Vercel, Next/middleware e
 *   hashes dos arquivos de configuração).
 *
 * Privacidade: nunca lê `.env`/`.env.local` nem grava valores de variáveis de
 * ambiente, tokens, senhas ou chaves. Apenas nomes do `.env.example` e hashes.
 *
 * Uso:
 *   node scripts/operations-log.mjs implementation --title "..." --summary "..." \
 *     --version 1.13 --type feat --status implemented \
 *     --verify "npm test|passed|537 testes em 56 arquivos"
 *   node scripts/operations-log.mjs deploy --environment production --status ready \
 *     --version 1.13 --commit 696ec71 --url https://myplanejafinance.vercel.app
 *   node scripts/operations-log.mjs config --note "Ajuste de configuração"
 *   node scripts/operations-log.mjs history --limit 6
 *   node scripts/operations-log.mjs render
 *   node scripts/operations-log.mjs check
 *
 * Atalhos npm: log:implementation, log:deploy, log:config, log:render, log:check.
 */
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, readFileSync, readdirSync } from "node:fs";
import { readdir, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const JSON_PATH = path.join(ROOT, "docs", "operations-log.json");
const MD_PATH = path.join(ROOT, "docs", "IMPLEMENTATION_LOG.md");
const LOG_REL_PATHS = new Set(["docs/operations-log.json", "docs/IMPLEMENTATION_LOG.md"]);
const PROJECT_NAME = "Consultor Financeiro (myplanejafinance)";
const DEFAULT_PRODUCTION_URL = "https://myplanejafinance.vercel.app";
const SCHEMA_VERSION = 1;

const DATE_TIME_FORMATTER = new Intl.DateTimeFormat("pt-BR", {
  timeZone: "America/Sao_Paulo",
  day: "2-digit",
  month: "2-digit",
  year: "numeric",
  hour: "2-digit",
  minute: "2-digit",
  second: "2-digit",
});

const ID_FORMATTER = new Intl.DateTimeFormat("en-CA", {
  timeZone: "America/Sao_Paulo",
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
  hour: "2-digit",
  minute: "2-digit",
  second: "2-digit",
  hourCycle: "h23",
});

function nowIso() {
  return new Date().toISOString();
}

function formatDateTime(iso) {
  const date = iso ? new Date(iso) : new Date();
  if (Number.isNaN(date.getTime())) return String(iso ?? "");
  return DATE_TIME_FORMATTER.format(date).replace(/,\s*/g, " ");
}

function idStamp(date = new Date()) {
  const parts = Object.fromEntries(
    ID_FORMATTER.formatToParts(date)
      .filter((part) => part.type !== "literal")
      .map((part) => [part.type, part.value]),
  );
  return `${parts.year}${parts.month}${parts.day}-${parts.hour}${parts.minute}${parts.second}`;
}

function relPath(absPath) {
  return path.relative(ROOT, absPath).split(path.sep).join("/");
}

function posixRel(rel) {
  return String(rel).replace(/\\/g, "/");
}

function readUtf8(rel) {
  try {
    return readFileSync(path.join(ROOT, posixRel(rel)), "utf8");
  } catch {
    return null;
  }
}

function sha256(data) {
  return createHash("sha256").update(data).digest("hex");
}

function fileFingerprint(rel) {
  const abs = path.join(ROOT, posixRel(rel));
  if (!existsSync(abs)) return null;
  try {
    const buffer = readFileSync(abs);
    return { sha256: sha256(buffer), bytes: buffer.length };
  } catch {
    return null;
  }
}

function runGit(args, { allowEmpty = true } = {}) {
  try {
    const output = execFileSync("git", args, {
      cwd: ROOT,
      encoding: "utf8",
      stdio: ["ignore", "pipe", "ignore"],
    }).replace(/\s+$/g, "");
    return output;
  } catch {
    if (allowEmpty) return "";
    throw new Error(`Falha ao executar git ${args.join(" ")}`);
  }
}

function uniqueId(prefix, date, items) {
  const base = `${prefix}-${idStamp(date)}`;
  const existing = new Set(items.map((item) => item.id));
  if (!existing.has(base)) return base;
  let suffix = 2;
  while (existing.has(`${base}-${suffix}`)) suffix += 1;
  return `${base}-${suffix}`;
}

function parseArgs(argv) {
  const [command = "help", ...rest] = argv;
  const args = { _: [] };
  for (let index = 0; index < rest.length; index += 1) {
    const token = rest[index];
    if (!token.startsWith("--")) {
      args._.push(token);
      continue;
    }
    const key = token.slice(2);
    const next = rest[index + 1];
    const value = next === undefined || next.startsWith("--") ? true : next;
    if (value !== true) index += 1;
    if (key in args) {
      args[key] = Array.isArray(args[key]) ? [...args[key], value] : [args[key], value];
    } else {
      args[key] = value;
    }
  }
  return { command, args };
}

function listArg(value) {
  if (value === undefined) return [];
  return (Array.isArray(value) ? value : [value]).filter((item) => item !== true);
}

function singleArg(value) {
  if (Array.isArray(value)) return value[value.length - 1];
  return value;
}

function loadLedger() {
  if (!existsSync(JSON_PATH)) {
    const now = nowIso();
    return {
      schemaVersion: SCHEMA_VERSION,
      project: PROJECT_NAME,
      createdAt: now,
      updatedAt: now,
      implementations: [],
      deployments: [],
      configurations: [],
    };
  }
  const parsed = JSON.parse(readFileSync(JSON_PATH, "utf8"));
  return {
    schemaVersion: parsed.schemaVersion ?? SCHEMA_VERSION,
    project: parsed.project ?? PROJECT_NAME,
    createdAt: parsed.createdAt ?? nowIso(),
    updatedAt: parsed.updatedAt ?? nowIso(),
    implementations: Array.isArray(parsed.implementations) ? parsed.implementations : [],
    deployments: Array.isArray(parsed.deployments) ? parsed.deployments : [],
    configurations: Array.isArray(parsed.configurations) ? parsed.configurations : [],
  };
}

function parseNextConfig(text) {
  if (!text) return null;
  const headers = [];
  for (const match of text.matchAll(
    /\{\s*key:\s*"([^"]+)",\s*value:\s*"([^"]+)",?\s*\}/g,
  )) {
    headers.push({ key: match[1], value: match[2] });
  }
  return {
    reactStrictMode: /reactStrictMode:\s*true/.test(text),
    poweredByHeader: /poweredByHeader:\s*false/.test(text) ? false : null,
    serverActionsBodySizeLimit:
      text.match(/bodySizeLimit:\s*"([^"]+)"/)?.[1] ?? null,
    outputFileTracingIncludes: /outputFileTracingIncludes/.test(text),
    headers,
  };
}

function parseMiddleware(text) {
  if (!text) return null;
  const prefixesBlock =
    text.match(/const PROTECTED_PREFIXES\s*=\s*\[([\s\S]*?)\];/)?.[1] ?? "";
  const protectedPrefixes = [...prefixesBlock.matchAll(/"([^"]+)"/g)].map(
    (match) => match[1],
  );
  return {
    nonce: /nonce/i.test(text),
    strictDynamic: /strict-dynamic/.test(text),
    wasmUnsafeEval: /wasm-unsafe-eval/.test(text),
    devUnsafeEvalPresent: /'unsafe-eval'/.test(text),
    protectedPrefixes,
  };
}

function parsePrisma(schemaText) {
  if (!schemaText) return null;
  const models = [...schemaText.matchAll(/^model\s+(\w+)\s*\{/gm)]
    .map((match) => match[1])
    .sort();
  const enums = [...schemaText.matchAll(/^enum\s+(\w+)\s*\{/gm)]
    .map((match) => match[1])
    .sort();
  return { models, enums };
}

async function listMigrations() {
  const dir = path.join(ROOT, "prisma", "migrations");
  if (!existsSync(dir)) return [];
  try {
    const entries = await readdir(dir, { withFileTypes: true });
    return entries
      .filter((entry) => entry.isDirectory())
      .map((entry) => entry.name)
      .sort();
  } catch {
    return [];
  }
}

function parseWorkflow(rel) {
  const text = readUtf8(rel);
  if (text === null) return null;
  const name = text.match(/^name:\s*(.+)$/m)?.[1]?.trim() ?? path.basename(rel);
  const jobs = [];
  let inJobs = false;
  for (const line of text.split(/\r?\n/)) {
    if (/^jobs:\s*$/.test(line)) {
      inJobs = true;
      continue;
    }
    if (inJobs && /^\S/.test(line) && !line.startsWith("#")) {
      inJobs = false;
    }
    if (!inJobs) continue;
    const match = line.match(/^ {2}([A-Za-z0-9_-]+):\s*$/);
    if (match) jobs.push(match[1]);
  }
  return {
    file: posixRel(rel),
    name,
    jobs,
    nodeVersions: [
      ...new Set(
        [...text.matchAll(/node-version:\s*["']?([0-9.x]+)["']?/g)].map(
          (match) => match[1],
        ),
      ),
    ],
    runsOn: [
      ...new Set(
        [...text.matchAll(/runs-on:\s*([^\s#]+)/g)].map((match) => match[1]),
      ),
    ],
  };
}

function workflowFiles() {
  const dir = path.join(ROOT, ".github", "workflows");
  if (!existsSync(dir)) return [];
  try {
    return readdirSyncSafe(dir)
      .filter((name) => /\.(ya?ml)$/i.test(name))
      .sort()
      .map((name) => `.github/workflows/${name}`);
  } catch {
    return [];
  }
}

function readdirSyncSafe(dir) {
  try {
    return readdirSync(dir);
  } catch {
    return [];
  }
}

function directDependencies(packageJson, lock) {
  const installed = (name) =>
    lock?.packages?.[`node_modules/${name}`]?.version ??
    packageJson?.dependencies?.[name] ??
    packageJson?.devDependencies?.[name] ??
    null;
  const map = (source) =>
    Object.fromEntries(
      Object.keys(source ?? {})
        .sort()
        .map((name) => [name, installed(name)]),
    );
  return {
    dependencies: map(packageJson?.dependencies),
    devDependencies: map(packageJson?.devDependencies),
  };
}

function parseDocsVersion() {
  const technical = readUtf8("docs/TECHNICAL_DOCS.md") ?? "";
  const version = technical.match(/\*\*Versão:\*\*\s*([0-9][0-9A-Za-z._-]*)/)?.[1] ?? null;
  const updated = technical.match(/\*\*Atualizado em:\*\*\s*([^·\n]+)/)?.[1]?.trim() ?? null;
  const manual = readUtf8("docs/USER_MANUAL.md") ?? "";
  const manualUpdated =
    manual.match(/>\s*Versão\s+[^\n·]+·\s*Atualizado em\s+([^\n]+)/)?.[1]?.trim() ?? null;
  return { technicalVersion: version, technicalUpdated: updated, manualUpdated };
}

function sanitizeVercelConfig(raw) {
  if (!raw || typeof raw !== "object") return null;
  return {
    framework: raw.framework ?? null,
    buildCommand: raw.buildCommand ?? null,
    installCommand: raw.installCommand ?? null,
    regions: raw.regions ?? [],
    functions: raw.functions ?? null,
    headers: Array.isArray(raw.headers)
      ? raw.headers.map((entry) => ({
          source: entry.source,
          headers: (entry.headers ?? []).map((header) => ({
            key: header.key,
            value: header.value,
          })),
        }))
      : [],
  };
}

async function collectConfigSnapshot(note) {
  const recordedAt = nowIso();
  const packageJson = JSON.parse(readUtf8("package.json") ?? "{}");
  const lock = JSON.parse(readUtf8("package-lock.json") ?? "{}");
  const envExample = readUtf8(".env.example") ?? "";
  const envVariables = [
    ...new Set(
      [...envExample.matchAll(/^\s*#?\s*([A-Z][A-Z0-9_]*)\s*=/gm)].map((match) => match[1]),
    ),
  ].sort();
  const localEnvFilesPresent = [
    ".env",
    ".env.local",
    ".env.development.local",
    ".env.test.local",
    ".env.production.local",
  ].filter((file) => existsSync(path.join(ROOT, file)));

  const workflows = workflowFiles();
  const configFiles = [
    "package.json",
    "package-lock.json",
    "next.config.mjs",
    "src/middleware.ts",
    "public/sw.js",
    "vercel.json",
    ".env.example",
    "prisma/schema.prisma",
    "tailwind.config.ts",
    "postcss.config.mjs",
    "eslint.config.mjs",
    "tsconfig.json",
    "vitest.config.mts",
    "playwright.config.ts",
    ".github/dependabot.yml",
    ...workflows,
  ];
  const files = {};
  for (const file of configFiles) {
    const fingerprint = fileFingerprint(file);
    if (fingerprint) files[file] = fingerprint;
  }

  let vercelRaw = null;
  try {
    vercelRaw = JSON.parse(readUtf8("vercel.json") ?? "null");
  } catch {
    vercelRaw = null;
  }

  const { dependencies, devDependencies } = directDependencies(packageJson, lock);
  const dependabotText = readUtf8(".github/dependabot.yml") ?? "";
  const prisma = parsePrisma(readUtf8("prisma/schema.prisma"));
  const migrations = await listMigrations();
  const docsVersion = parseDocsVersion();

  return {
    id: null,
    recordedAt,
    recordedAtLocal: formatDateTime(recordedAt),
    note: note || "Snapshot de configuração capturado automaticamente.",
    appVersion: packageJson.version ?? null,
    docsVersion: docsVersion.technicalVersion,
    docs: docsVersion,
    engines: packageJson.engines ?? null,
    env: {
      variables: envVariables,
      localFilesPresent: localEnvFilesPresent,
    },
    files,
    dependencies,
    devDependencies,
    scripts: packageJson.scripts ?? {},
    vercel: sanitizeVercelConfig(vercelRaw),
    nextConfig: parseNextConfig(readUtf8("next.config.mjs")),
    middleware: parseMiddleware(readUtf8("src/middleware.ts")),
    prisma: {
      models: prisma?.models ?? [],
      enums: prisma?.enums ?? [],
      migrations,
    },
    ci: {
      workflows: workflows
        .map((rel) => parseWorkflow(rel))
        .filter((item) => item !== null),
      dependabot: dependabotText
        ? {
            ecosystems: [
              ...new Set(
                [...dependabotText.matchAll(/package-ecosystem:\s*([a-z-]+)/g)].map(
                  (match) => match[1],
                ),
              ),
            ],
            schedules: [
              ...new Set(
                [...dependabotText.matchAll(/interval:\s*([a-z-]+)/g)].map(
                  (match) => match[1],
                ),
              ),
            ],
          }
        : null,
    },
  };
}

function addedRemoved(before, after) {
  const left = new Set(before ?? []);
  const right = new Set(after ?? []);
  return {
    added: [...right].filter((item) => !left.has(item)).sort(),
    removed: [...left].filter((item) => !right.has(item)).sort(),
  };
}

function diffVersionMaps(before, after) {
  const result = { added: [], removed: [], changed: [] };
  const left = before ?? {};
  const right = after ?? {};
  for (const name of Object.keys(right).sort()) {
    if (!(name in left)) result.added.push(`${name}@${right[name]}`);
    else if (left[name] !== right[name]) {
      result.changed.push(`${name} ${left[name]} → ${right[name]}`);
    }
  }
  for (const name of Object.keys(left).sort()) {
    if (!(name in right)) result.removed.push(`${name}@${left[name]}`);
  }
  return result;
}

function diffHeaderLists(before, after) {
  const keyOf = (header) => `${header.key}=${header.value}`;
  const left = new Set((before ?? []).map(keyOf));
  const right = new Set((after ?? []).map(keyOf));
  return {
    added: [...right].filter((item) => !left.has(item)),
    removed: [...left].filter((item) => !right.has(item)),
  };
}

function diffSnapshots(previous, current) {
  if (!previous) {
    return {
      baseline: true,
      changed: true,
      summary: ["Linha de base: primeiro snapshot de configuração registrado."],
    };
  }
  const summary = [];
  const diff = {
    baseline: false,
    changed: false,
    summary,
    env: addedRemoved(previous.env?.variables, current.env?.variables),
    localEnvFilesPresent: current.env?.localFilesPresent ?? [],
    filesChanged: [],
    dependencies: diffVersionMaps(previous.dependencies, current.dependencies),
    devDependencies: diffVersionMaps(previous.devDependencies, current.devDependencies),
    scripts: { added: [], removed: [], changed: [] },
    prisma: {
      models: addedRemoved(previous.prisma?.models, current.prisma?.models),
      enums: addedRemoved(previous.prisma?.enums, current.prisma?.enums),
      migrations: addedRemoved(previous.prisma?.migrations, current.prisma?.migrations),
    },
    headers: {
      added: [],
      removed: [],
      nextConfigChanged: [],
      middlewareChanged: [],
      vercelChanged: [],
      ciChanged: [],
    },
  };

  for (const [file, fingerprint] of Object.entries(current.files ?? {})) {
    const before = previous.files?.[file];
    if (!before) {
      diff.filesChanged.push({ file, status: "novo" });
    } else if (before.sha256 !== fingerprint.sha256) {
      diff.filesChanged.push({ file, status: "alterado" });
    }
  }
  for (const file of Object.keys(previous.files ?? {})) {
    if (!(file in (current.files ?? {}))) {
      diff.filesChanged.push({ file, status: "removido" });
    }
  }
  if (diff.filesChanged.length) {
    summary.push(
      `Arquivos de configuração alterados: ${diff.filesChanged
        .map((item) => `${item.file} (${item.status})`)
        .join(", ")}.`,
    );
  }

  if (diff.env.added.length || diff.env.removed.length) {
    summary.push(
      `Variáveis de ambiente: +${diff.env.added.length} adicionada(s), −${diff.env.removed.length} removida(s) (somente nomes).`,
    );
  }
  for (const [label, entry] of [
    ["Dependências", diff.dependencies],
    ["DevDependencies", diff.devDependencies],
  ]) {
    if (entry.added.length || entry.removed.length || entry.changed.length) {
      summary.push(
        `${label}: +${entry.added.length}, −${entry.removed.length}, ${entry.changed.length} versão(ões) alterada(s).`,
      );
    }
  }

  const leftScripts = previous.scripts ?? {};
  const rightScripts = current.scripts ?? {};
  for (const name of Object.keys(rightScripts).sort()) {
    if (!(name in leftScripts)) {
      diff.scripts.added.push(name);
      summary.push(`Script npm adicionado: ${name}.`);
    } else if (leftScripts[name] !== rightScripts[name]) {
      diff.scripts.changed.push(name);
      summary.push(`Script npm alterado: ${name}.`);
    }
  }
  for (const name of Object.keys(leftScripts).sort()) {
    if (!(name in rightScripts)) {
      diff.scripts.removed.push(name);
      summary.push(`Script npm removido: ${name}.`);
    }
  }

  for (const [label, entry] of [
    ["Modelos Prisma", diff.prisma.models],
    ["Enums Prisma", diff.prisma.enums],
    ["Migrações Prisma", diff.prisma.migrations],
  ]) {
    if (entry.added.length || entry.removed.length) {
      summary.push(
        `${label}: +${entry.added.length} adicionado(s), −${entry.removed.length} removido(s).`,
      );
    }
  }

  const nextPrev = previous.nextConfig ?? {};
  const nextCurr = current.nextConfig ?? {};
  for (const key of ["reactStrictMode", "poweredByHeader", "serverActionsBodySizeLimit", "outputFileTracingIncludes"]) {
    if (JSON.stringify(nextPrev[key]) !== JSON.stringify(nextCurr[key])) {
      diff.headers.nextConfigChanged.push(key);
    }
  }
  const headerDiff = diffHeaderLists(nextPrev.headers, nextCurr.headers);
  diff.headers.added = headerDiff.added;
  diff.headers.removed = headerDiff.removed;
  if (diff.headers.nextConfigChanged.length || headerDiff.added.length || headerDiff.removed.length) {
    summary.push("Configuração do Next.js (flags/cabeçalhos) alterada.");
  }

  const middlewarePrev = previous.middleware ?? {};
  const middlewareCurr = current.middleware ?? {};
  for (const key of ["nonce", "strictDynamic", "wasmUnsafeEval", "devUnsafeEvalPresent"]) {
    if (Boolean(middlewarePrev[key]) !== Boolean(middlewareCurr[key])) {
      diff.headers.middlewareChanged.push(key);
    }
  }
  const prefixesDiff = addedRemoved(
    middlewarePrev.protectedPrefixes,
    middlewareCurr.protectedPrefixes,
  );
  if (
    diff.headers.middlewareChanged.length ||
    prefixesDiff.added.length ||
    prefixesDiff.removed.length
  ) {
    summary.push("Configuração do middleware/CSP alterada.");
  }

  const vercelPrev = JSON.stringify(previous.vercel ?? null);
  const vercelCurr = JSON.stringify(current.vercel ?? null);
  if (vercelPrev !== vercelCurr) {
    diff.headers.vercelChanged.push("vercel.json");
    summary.push("Configuração pública da Vercel (vercel.json) alterada.");
  }

  const ciPrev = JSON.stringify(previous.ci ?? null);
  const ciCurr = JSON.stringify(current.ci ?? null);
  if (ciPrev !== ciCurr) {
    diff.headers.ciChanged.push("workflows/dependabot");
    summary.push("Workflows de CI/CodeQL ou Dependabot alterados.");
  }

  if ((previous.docsVersion ?? null) !== (current.docsVersion ?? null)) {
    summary.push(
      `Versão da documentação alterada: ${previous.docsVersion ?? "—"} → ${current.docsVersion ?? "—"}.`,
    );
  }

  diff.changed = summary.length > 0;
  if (!diff.changed) {
    summary.push("Sem alterações de configuração em relação ao snapshot anterior.");
  }
  return diff;
}

function unquoteGitPath(raw) {
  let value = String(raw ?? "").trim();
  if (value.length >= 2 && value.startsWith("'") && value.endsWith("'")) {
    return value.slice(1, -1);
  }
  if (!(value.startsWith('"') && value.endsWith('"'))) return value;
  const inner = value.slice(1, -1);
  const bytes = [];
  const simple = { a: 7, b: 8, f: 12, n: 10, r: 13, t: 9, v: 11, '"': 34, "\\": 92 };
  for (let index = 0; index < inner.length; index += 1) {
    const char = inner[index];
    if (char === "\\" && index + 1 < inner.length) {
      const octal = inner.slice(index + 1, index + 4);
      const next = inner[index + 1];
      if (/^[0-7]{3}$/.test(octal)) {
        bytes.push(parseInt(octal, 8));
        index += 3;
      } else if (next in simple) {
        bytes.push(simple[next]);
        index += 1;
      } else {
        bytes.push(...Buffer.from(next, "utf8"));
        index += 1;
      }
    } else {
      bytes.push(...Buffer.from(char, "utf8"));
    }
  }
  value = Buffer.from(bytes).toString("utf8");
  return value;
}

function parsePorcelainFiles() {
  const output = runGit([
    "-c",
    "core.quotepath=false",
    "status",
    "--porcelain=v1",
    "--untracked-files=all",
  ]);
  const files = { modified: [], added: [], deleted: [], untracked: [] };
  for (const rawLine of output.split(/\r?\n/)) {
    if (!rawLine.trim()) continue;
    const status = rawLine.slice(0, 2);
    let file = rawLine.slice(3).trim();
    if (file.includes(" -> ")) file = file.split(" -> ").pop().trim();
    file = posixRel(unquoteGitPath(file));
    if (LOG_REL_PATHS.has(file)) continue;
    if (status === "??") files.untracked.push(file);
    else if (status.includes("D")) files.deleted.push(file);
    else if (status.includes("A")) files.added.push(file);
    else files.modified.push(file);
  }
  for (const key of Object.keys(files)) files[key].sort();
  return files;
}

function collectGitState() {
  const branch = runGit(["rev-parse", "--abbrev-ref", "HEAD"]) || "(sem branch)";
  const hash = runGit(["rev-parse", "HEAD"]) || null;
  const subject = runGit(["log", "-1", "--format=%s"]) || null;
  const committedAt = runGit(["log", "-1", "--format=%aI"]) || null;
  const files = parsePorcelainFiles();
  const workingTreeDirty =
    files.modified.length + files.added.length + files.deleted.length + files.untracked.length > 0;
  const diffSummary = (runGit(["diff", "HEAD", "--shortstat"]) || "").trim();
  return {
    branch,
    hash,
    short: hash ? hash.slice(0, 7) : null,
    subject,
    committedAt,
    workingTreeDirty,
    diffSummary,
    files,
  };
}

function parseCommitInput(input, fallbackHash) {
  const raw = String(input ?? fallbackHash ?? "").trim();
  if (!raw) return { hash: null, short: null };
  const resolved = runGit(["rev-parse", "--verify", `${raw}^{commit}`]) || raw;
  return { hash: resolved, short: resolved.slice(0, 7) };
}

function classifyHistoryFiles(hash) {
  const output = runGit(["show", "--name-status", "--format=", "--find-renames", hash]);
  const files = { modified: [], added: [], deleted: [], untracked: [] };
  for (const line of output.split(/\r?\n/)) {
    if (!line.trim()) continue;
    const parts = line.split("\t");
    if (parts.length < 2) continue;
    const status = parts[0].trim();
    const file = posixRel(unquoteGitPath(parts[parts.length - 1]));
    if (LOG_REL_PATHS.has(file)) continue;
    if (status.startsWith("A") || status.startsWith("C")) files.added.push(file);
    else if (status.startsWith("D")) files.deleted.push(file);
    else files.modified.push(file);
  }
  for (const key of Object.keys(files)) files[key].sort();
  return files;
}

function verificationArg(value) {
  const [command = "", status = "passed", ...rest] = String(value).split("|");
  return {
    command: command.trim(),
    status: status.trim() || "passed",
    notes: rest.join("|").trim(),
  };
}

function docsFromFiles(files) {
  return [
    ...(files?.modified ?? []),
    ...(files?.added ?? []),
    ...(files?.deleted ?? []),
    ...(files?.untracked ?? []),
  ]
    .filter((file) => file.startsWith("docs/") && !LOG_REL_PATHS.has(file))
    .sort();
}

function mdCell(value) {
  return String(value ?? "")
    .replace(/\|/g, "\\|")
    .replace(/\r?\n/g, "<br>")
    .trim();
}

function mdCode(value) {
  const text = String(value ?? "");
  if (!text) return "";
  const escaped = text.includes("`") ? text.replace(/`/g, "\\`") : text;
  return `\`${escaped}\``;
}

function typeLabel(type) {
  const labels = {
    feat: "Funcionalidade",
    fix: "Correção",
    docs: "Documentação",
    ci: "CI/CD",
    chore: "Manutenção",
    refactor: "Refatoração",
    config: "Configuração",
    test: "Testes",
    security: "Segurança",
  };
  return labels[type] ?? type ?? "—";
}

function implementationStatusLabel(status) {
  const labels = {
    pending: "Pendente de commit/deploy",
    implemented: "Implementado (local)",
    committed: "Commitado",
    deployed: "Implantado",
    "rolled-back": "Revertido",
  };
  return labels[status] ?? status ?? "—";
}

function deployStatusLabel(status) {
  const labels = {
    pending: "Pendente",
    ready: "Pronta/Ready",
    success: "Concluída",
    failed: "Falhou",
    skipped: "Ignorada",
    "rolled-back": "Revertida",
  };
  return labels[status] ?? status ?? "—";
}

function environmentLabel(env) {
  const labels = { production: "Produção", preview: "Preview", local: "Local" };
  return labels[env] ?? env ?? "—";
}

function deploymentSummary(ledger, id) {
  const deployment = ledger.deployments.find((item) => item.id === id);
  if (!deployment) return id;
  return `${environmentLabel(deployment.environment)} · ${deployStatusLabel(deployment.status)} · ${deployment.recordedAtLocal}`;
}

function renderConfigSnapshot(snapshot) {
  if (!snapshot) return ["_Nenhum snapshot de configuração registrado._"];
  const lines = [];
  lines.push(`**Snapshot:** ${mdCode(snapshot.id)} · **Capturado em:** ${snapshot.recordedAtLocal}`);
  if (snapshot.note) lines.push(`**Observação:** ${snapshot.note}`);
  const docs = snapshot.docs ?? {};
  lines.push(
    `**Versão registrada (docs):** ${snapshot.docsVersion ?? "—"} · **package.json:** ${snapshot.appVersion ?? "—"} · **Node:** ${mdCode(snapshot.engines?.node ?? "—")}`,
  );
  if (docs.technicalUpdated || docs.manualUpdated) {
    lines.push(
      `**Atualização da documentação:** técnica: ${docs.technicalUpdated ?? "—"} · manual: ${docs.manualUpdated ?? "—"}`,
    );
  }
  lines.push("");
  lines.push("### Variáveis de ambiente (somente nomes)");
  lines.push("");
  lines.push(
    snapshot.env?.variables?.length
      ? snapshot.env.variables.map(mdCode).join(", ")
      : "_Nenhuma variável declarada em `.env.example`._",
  );
  lines.push("");
  lines.push(
    `Arquivos locais de ambiente presentes (sem leitura de conteúdo): ${
      snapshot.env?.localFilesPresent?.length
        ? snapshot.env.localFilesPresent.map(mdCode).join(", ")
        : "nenhum"
    }.`,
  );
  lines.push("");
  lines.push("### Schema e migrações Prisma");
  lines.push("");
  lines.push(
    `- **Modelos (${snapshot.prisma?.models?.length ?? 0}):** ${
      snapshot.prisma?.models?.map(mdCode).join(", ") || "—"
    }`,
  );
  lines.push(
    `- **Enums (${snapshot.prisma?.enums?.length ?? 0}):** ${
      snapshot.prisma?.enums?.map(mdCode).join(", ") || "—"
    }`,
  );
  lines.push(
    `- **Migrações (${snapshot.prisma?.migrations?.length ?? 0}):** ${
      snapshot.prisma?.migrations?.map(mdCode).join(", ") || "—"
    }`,
  );
  lines.push("");
  lines.push("### Vercel, Next.js, middleware e CI");
  lines.push("");
  const vercel = snapshot.vercel;
  if (vercel) {
    lines.push(
      `- **Vercel:** framework ${mdCode(vercel.framework ?? "—")} · build ${mdCode(vercel.buildCommand ?? "—")} · install ${mdCode(vercel.installCommand ?? "—")} · regiões ${(vercel.regions ?? []).map(mdCode).join(", ") || "—"} · maxDuration ${mdCode(vercel.functions?.["src/app/api/**/route.ts"]?.maxDuration ?? "—")}`,
    );
  }
  const nextConfig = snapshot.nextConfig;
  if (nextConfig) {
    lines.push(
      `- **Next.js:** reactStrictMode=${nextConfig.reactStrictMode} · poweredByHeader=${nextConfig.poweredByHeader} · serverActions.bodySizeLimit=${mdCode(nextConfig.serverActionsBodySizeLimit ?? "—")} · outputFileTracingIncludes=${nextConfig.outputFileTracingIncludes}`,
    );
    const headerList = (nextConfig.headers ?? [])
      .map((header) => `${header.key}: ${header.value}`)
      .sort();
    lines.push(
      `- **Cabeçalhos configurados (${headerList.length}):** ${headerList.map(mdCode).join(", ") || "—"}`,
    );
  }
  const middleware = snapshot.middleware;
  if (middleware) {
    lines.push(
      `- **Middleware/CSP:** nonce=${middleware.nonce} · strict-dynamic=${middleware.strictDynamic} · wasm-unsafe-eval=${middleware.wasmUnsafeEval} · unsafe-eval apenas no ramo dev=${middleware.devUnsafeEvalPresent ? "presente no código" : "ausente"} · prefixos protegidos: ${(middleware.protectedPrefixes ?? []).map(mdCode).join(", ") || "—"}`,
    );
  }
  const workflows = snapshot.ci?.workflows ?? [];
  for (const workflow of workflows) {
    lines.push(
      `- **CI ${mdCode(workflow.file)}:** ${workflow.name ?? "—"} · jobs: ${workflow.jobs.map(mdCode).join(", ") || "—"} · Node: ${workflow.nodeVersions.join(", ") || "—"} · runners: ${workflow.runsOn.join(", ") || "—"}`,
    );
  }
  if (snapshot.ci?.dependabot) {
    lines.push(
      `- **Dependabot:** ecossistemas ${snapshot.ci.dependabot.ecosystems.map(mdCode).join(", ") || "—"} · intervalos ${snapshot.ci.dependabot.schedules.map(mdCode).join(", ") || "—"}`,
    );
  }
  lines.push("");
  lines.push("### Dependências diretas instaladas");
  lines.push("");
  lines.push("| Pacote | Versão | Grupo |");
  lines.push("| --- | --- | --- |");
  for (const [name, version] of Object.entries(snapshot.dependencies ?? {})) {
    lines.push(`| ${mdCode(name)} | ${mdCell(version ?? "—")} | produção |`);
  }
  for (const [name, version] of Object.entries(snapshot.devDependencies ?? {})) {
    lines.push(`| ${mdCode(name)} | ${mdCell(version ?? "—")} | desenvolvimento |`);
  }
  lines.push("");
  lines.push("### Scripts npm registrados");
  lines.push("");
  for (const [name, command] of Object.entries(snapshot.scripts ?? {})) {
    lines.push(`- ${mdCode(name)}: ${mdCode(command)}`);
  }
  lines.push("");
  lines.push("### Arquivos de configuração (SHA-256)");
  lines.push("");
  lines.push("| Arquivo | Bytes | SHA-256 (16 primeiros) |");
  lines.push("| --- | ---: | --- |");
  for (const [file, info] of Object.entries(snapshot.files ?? {})) {
    lines.push(`| ${mdCode(file)} | ${info.bytes} | ${mdCode(String(info.sha256).slice(0, 16))} |`);
  }
  return lines;
}

function renderMarkdown(ledger) {
  const lines = [];
  const latestConfig = ledger.configurations[0] ?? null;
  const latestVersion =
    ledger.implementations.find((entry) => entry.version)?.version ??
    latestConfig?.docsVersion ??
    "—";
  lines.push("# Registro de Implementações, Implantações e Configurações — Consultor Financeiro");
  lines.push("");
  lines.push(
    `> **Projeto:** ${PROJECT_NAME} · **Atualizado em:** ${formatDateTime(ledger.updatedAt)} · **Última versão registrada:** ${latestVersion}`,
  );
  lines.push(">");
  lines.push(
    "> Arquivo gerado automaticamente por `scripts/operations-log.mjs` a partir de `docs/operations-log.json`. Não edite manualmente: use os comandos `npm run log:*` e versione os dois arquivos juntos.",
  );
  lines.push("");
  lines.push("## Como registrar");
  lines.push("");
  lines.push("```bash");
  lines.push(
    'npm run log:implementation -- --title "Título da entrega" --summary "O que foi implementado" --version 1.13 --type feat --status implemented --verify "npm test|passed|537 testes em 56 arquivos"',
  );
  lines.push(
    'npm run log:deploy -- --environment production --status ready --version 1.13 --commit 696ec71 --url https://myplanejafinance.vercel.app --note "Deploy validado"',
  );
  lines.push('npm run log:config -- --note "Ajuste de configuração sem implementação de código"');
  lines.push("npm run log:render   # regenera somente o Markdown a partir do JSON");
  lines.push("npm run log:check    # valida integridade e ausência de segredos");
  lines.push("```");
  lines.push("");
  lines.push(
    "**Privacidade:** a rotina grava apenas nomes de variáveis do `.env.example`, presença booleana de arquivos `.env*` locais, hashes SHA-256 de arquivos de configuração e metadados públicos. Valores de variáveis, tokens, senhas, chaves e conteúdo de `.env`/`.env.local` nunca são lidos nem gravados.",
  );
  lines.push("");
  lines.push("## Resumo");
  lines.push("");
  lines.push(
    `- **Implementações registradas:** ${ledger.implementations.length}`,
  );
  lines.push(`- **Implantações registradas:** ${ledger.deployments.length}`);
  lines.push(`- **Snapshots de configuração:** ${ledger.configurations.length}`);
  lines.push(
    `- **Última implementação:** ${
      ledger.implementations[0]
        ? `${ledger.implementations[0].title} (${formatDateTime(ledger.implementations[0].recordedAt)})`
        : "—"
    }`,
  );
  lines.push(
    `- **Última implantação:** ${
      ledger.deployments[0]
        ? `${environmentLabel(ledger.deployments[0].environment)} · ${deployStatusLabel(ledger.deployments[0].status)} · ${formatDateTime(ledger.deployments[0].recordedAt)}`
        : "—"
    }`,
  );
  lines.push("");

  lines.push("## Última configuração registrada");
  lines.push("");
  lines.push(...renderConfigSnapshot(latestConfig));
  lines.push("");

  lines.push("## Implementações");
  lines.push("");
  if (!ledger.implementations.length) {
    lines.push("_Nenhuma implementação registrada ainda._");
    lines.push("");
  }
  ledger.implementations.forEach((entry) => {
    lines.push(`### ${formatDateTime(entry.recordedAt)} — ${entry.title}`);
    lines.push("");
    const meta = [
      `**ID:** ${mdCode(entry.id)}`,
      `**Versão:** ${entry.version ?? "—"}`,
      `**Tipo:** ${typeLabel(entry.type)}`,
      `**Status:** ${implementationStatusLabel(entry.status)}`,
    ];
    lines.push(meta.join(" · "));
    lines.push("");
    const commit = entry.commit ?? {};
    const commitBits = [];
    if (commit.branch) commitBits.push(`branch ${mdCode(commit.branch)}`);
    if (commit.short || commit.hash) commitBits.push(`HEAD ${mdCode(commit.short ?? commit.hash)}`);
    if (commit.workingTreeDirty) commitBits.push("árvore com alterações locais");
    else if (commit.hash) commitBits.push("árvore limpa");
    if (commit.subject) commitBits.push(`“${commit.subject}”`);
    if (commit.diffSummary) commitBits.push(commit.diffSummary);
    if (commitBits.length) {
      lines.push(`**Git:** ${commitBits.join(" · ")}`);
      lines.push("");
    }
    if (entry.summary) {
      lines.push(`**Resumo:** ${entry.summary}`);
      lines.push("");
    }
    if (entry.details) {
      lines.push(entry.details);
      lines.push("");
    }
    if (entry.verification?.length) {
      lines.push("**Verificações:**");
      lines.push("");
      lines.push("| Comando | Resultado | Observações |");
      lines.push("| --- | --- | --- |");
      for (const check of entry.verification) {
        lines.push(
          `| ${mdCell(mdCode(check.command))} | ${mdCell(check.status)} | ${mdCell(check.notes || "—")} |`,
        );
      }
      lines.push("");
    }
    const files = entry.files ?? {};
    const fileGroups = [
      ["Modificados", files.modified],
      ["Adicionados", files.added],
      ["Removidos", files.deleted],
      ["Não rastreados", files.untracked],
    ].filter(([, list]) => list?.length);
    if (fileGroups.length) {
      lines.push("**Arquivos alterados:**");
      lines.push("");
      for (const [label, list] of fileGroups) {
        lines.push(`- **${label} (${list.length}):** ${list.map(mdCode).join(", ")}`);
      }
      lines.push("");
    }
    if (entry.docsUpdated?.length) {
      lines.push(`**Documentação atualizada:** ${entry.docsUpdated.map(mdCode).join(", ")}`);
      lines.push("");
    }
    if (entry.configSnapshotId) {
      lines.push(
        `**Configuração:** snapshot ${mdCode(entry.configSnapshotId)}${entry.configurationNote ? ` — ${entry.configurationNote}` : ""}`,
      );
      const diff = entry.configDiff ?? null;
      if (diff) {
        lines.push("");
        lines.push("**Mudanças de configuração desde o snapshot anterior:**");
        lines.push("");
        for (const item of diff.summary ?? []) lines.push(`- ${item}`);
        if (diff.env?.added?.length) {
          lines.push(`- **Variáveis adicionadas:** ${diff.env.added.map(mdCode).join(", ")}`);
        }
        if (diff.env?.removed?.length) {
          lines.push(`- **Variáveis removidas:** ${diff.env.removed.map(mdCode).join(", ")}`);
        }
        for (const [label, list] of [
          ["Dependências adicionadas", diff.dependencies?.added],
          ["Dependências removidas", diff.dependencies?.removed],
          ["Dependências alteradas", diff.dependencies?.changed],
        ]) {
          if (list?.length) lines.push(`- **${label}:** ${list.map(mdCode).join(", ")}`);
        }
      }
      lines.push("");
    }
    if (entry.deploymentIds?.length) {
      lines.push(
        `**Implantações vinculadas:** ${entry.deploymentIds
          .map((id) => `${mdCode(id)} (${deploymentSummary(ledger, id)})`)
          .join("; ")}`,
      );
      lines.push("");
    }
  });

  lines.push("## Implantações");
  lines.push("");
  if (!ledger.deployments.length) {
    lines.push("_Nenhuma implantação registrada ainda._");
  } else {
    lines.push("| Data | Ambiente | Status | Versão | Commit | URL | Implementação | Observação |");
    lines.push("| --- | --- | --- | --- | --- | --- | --- | --- |");
    for (const deployment of ledger.deployments) {
      const commit = deployment.commit ?? {};
      lines.push(
        `| ${formatDateTime(deployment.recordedAt)} | ${mdCell(environmentLabel(deployment.environment))} | ${mdCell(deployStatusLabel(deployment.status))} | ${mdCell(deployment.version ?? "—")} | ${mdCell(mdCode(commit.short ?? commit.hash ?? "—"))} | ${mdCell(deployment.url ?? "—")} | ${mdCell(deployment.implementationId ? mdCode(deployment.implementationId) : "—")} | ${mdCell(deployment.note || "—")} |`,
      );
    }
  }
  lines.push("");

  lines.push("## Histórico de configurações");
  lines.push("");
  if (!ledger.configurations.length) {
    lines.push("_Nenhum snapshot de configuração registrado ainda._");
  } else {
    lines.push("| Snapshot | Data | Versão docs | Mudanças vs anterior | Implementação |");
    lines.push("| --- | --- | --- | --- | --- |");
    for (const config of ledger.configurations) {
      const note = config.diff?.baseline
        ? "Linha de base"
        : config.diff?.changed
          ? config.diff.summary.join(" ")
          : "Sem alterações de configuração";
      const related = ledger.implementations.find(
        (entry) => entry.configSnapshotId === config.id,
      );
      lines.push(
        `| ${mdCode(config.id)} | ${formatDateTime(config.recordedAt)} | ${mdCell(config.docsVersion ?? "—")} | ${mdCell(note)} | ${mdCell(related ? related.title : config.note || "—")} |`,
      );
    }
  }
  lines.push("");
  lines.push("---");
  lines.push("");
  lines.push(
    `_Relatório gerado por scripts/operations-log.mjs. Dados estruturados completos em docs/operations-log.json._`,
  );
  lines.push("");
  return lines.join("\n");
}

async function saveLedger(ledger) {
  ledger.updatedAt = nowIso();
  await writeFile(JSON_PATH, `${JSON.stringify(ledger, null, 2)}\n`, "utf8");
  await writeFile(MD_PATH, renderMarkdown(ledger), "utf8");
}

async function cmdImplementation(args) {
  const title = String(singleArg(args.title) ?? "").trim();
  if (!title) {
    throw new Error('Informe --title "Título da implementação".');
  }
  const ledger = loadLedger();
  const now = new Date();
  const recordedAt = now.toISOString();
  const git = collectGitState();

  const snapshot = await collectConfigSnapshot(
    `Capturado automaticamente na implementação: ${title}`,
  );
  snapshot.id = uniqueId("cfg", now, ledger.configurations);
  const previousConfig = ledger.configurations[0] ?? null;
  snapshot.diff = diffSnapshots(previousConfig, snapshot);
  snapshot.recordedAt = recordedAt;
  snapshot.recordedAtLocal = formatDateTime(recordedAt);
  ledger.configurations.unshift(snapshot);

  const version =
    String(singleArg(args.version) ?? snapshot.docsVersion ?? snapshot.appVersion ?? "—");
  const type = String(singleArg(args.type) ?? "feat").trim() || "feat";
  const status =
    String(singleArg(args.status) ?? (git.workingTreeDirty ? "pending" : "implemented")).trim() ||
    "implemented";
  const summary = String(singleArg(args.summary) ?? title).trim();
  const details = String(singleArg(args.details) ?? singleArg(args.note) ?? "").trim();
  const verification = listArg(args.verify).map(verificationArg);

  const commitInput = singleArg(args.commit);
  const commit = {
    hash: git.hash,
    short: git.short,
    branch: git.branch,
    subject: git.subject,
    committedAt: git.committedAt,
    workingTreeDirty: git.workingTreeDirty,
    diffSummary: git.diffSummary,
  };
  if (typeof commitInput === "string" && commitInput.trim()) {
    Object.assign(commit, parseCommitInput(commitInput, git.hash));
  }

  const entry = {
    id: uniqueId("impl", now, ledger.implementations),
    recordedAt,
    recordedAtLocal: formatDateTime(recordedAt),
    title,
    version,
    type,
    status,
    summary,
    details,
    verification,
    files: git.files,
    commit,
    docsUpdated: docsFromFiles(git.files),
    configSnapshotId: snapshot.id,
    configDiff: snapshot.diff,
    deploymentIds: [],
    source: String(singleArg(args.source) ?? "manual"),
  };
  ledger.implementations.unshift(entry);
  await saveLedger(ledger);
  console.log(
    `Implementação registrada: ${entry.id} (${entry.title}) · snapshot ${snapshot.id} · ${entry.files.modified.length + entry.files.added.length + entry.files.deleted.length + entry.files.untracked.length} arquivo(s) alterado(s).`,
  );
  if (snapshot.diff?.changed) {
    console.log(`Configuração: ${snapshot.diff.summary.join(" ")}`);
  }
}

function normalizeCommit(commit) {
  const value = String(commit ?? "").trim();
  if (!value) return { hash: null, short: null };
  const short = /^[0-9a-f]{7,12}$/i.test(value) ? value : value.slice(0, 7);
  return { hash: value, short };
}

async function cmdDeploy(args) {
  const ledger = loadLedger();
  const now = new Date();
  const recordedAt = now.toISOString();
  const git = collectGitState();
  const environment = String(singleArg(args.environment) ?? "production").trim();
  const status = String(singleArg(args.status) ?? "pending").trim();
  const version =
    String(
      singleArg(args.version) ??
        ledger.implementations[0]?.version ??
        ledger.configurations[0]?.docsVersion ??
        "—",
    );
  const urlInput = singleArg(args.url);
  const url =
    typeof urlInput === "string" && urlInput.trim()
      ? urlInput.trim()
      : environment === "production"
        ? DEFAULT_PRODUCTION_URL
        : null;
  const commitInput = singleArg(args.commit) ?? git.short ?? git.hash;
  const commit = normalizeCommit(commitInput);
  if (commit.hash) {
    const resolved = runGit(["rev-parse", "--verify", `${commit.hash}^{commit}`]);
    if (resolved) {
      commit.hash = resolved;
      commit.short = resolved.slice(0, 7);
    }
  }
  const provider =
    String(
      singleArg(args.provider) ??
        (environment === "production" || environment === "preview" ? "Vercel" : "local"),
    );

  const implementationArg = singleArg(args.implementation);
  let implementationId = null;
  if (implementationArg === "none" || implementationArg === false) {
    implementationId = null;
  } else if (typeof implementationArg === "string" && implementationArg.trim()) {
    implementationId = implementationArg.trim();
    if (!ledger.implementations.some((entry) => entry.id === implementationId)) {
      throw new Error(`Implementação não encontrada: ${implementationId}`);
    }
  } else {
    implementationId = ledger.implementations[0]?.id ?? null;
  }

  const deployment = {
    id: uniqueId("dep", now, ledger.deployments),
    recordedAt,
    recordedAtLocal: formatDateTime(recordedAt),
    environment,
    status,
    provider,
    url,
    version,
    commit,
    implementationId,
    note: String(singleArg(args.note) ?? singleArg(args.summary) ?? "").trim(),
    branch: git.branch,
    workingTreeDirty: git.workingTreeDirty,
    source: String(singleArg(args.source) ?? "manual"),
  };
  ledger.deployments.unshift(deployment);
  if (implementationId) {
    const linked = ledger.implementations.find((entry) => entry.id === implementationId);
    if (linked) {
      if (!linked.deploymentIds.includes(deployment.id)) {
        linked.deploymentIds.unshift(deployment.id);
      }
      if (environment === "production" && ["ready", "success"].includes(status)) {
        linked.status = "deployed";
      }
    }
  }
  await saveLedger(ledger);
  console.log(
    `Implantação registrada: ${deployment.id} · ${environmentLabel(environment)} · ${deployStatusLabel(status)} · commit ${commit.short ?? "—"}.`,
  );
}

async function cmdConfig(args) {
  const ledger = loadLedger();
  const now = new Date();
  const recordedAt = now.toISOString();
  const snapshot = await collectConfigSnapshot(
    String(singleArg(args.note) ?? "Snapshot manual de configuração."),
  );
  snapshot.id = uniqueId("cfg", now, ledger.configurations);
  snapshot.recordedAt = recordedAt;
  snapshot.recordedAtLocal = formatDateTime(recordedAt);
  snapshot.diff = diffSnapshots(ledger.configurations[0] ?? null, snapshot);
  ledger.configurations.unshift(snapshot);
  await saveLedger(ledger);
  console.log(
    `Snapshot de configuração registrado: ${snapshot.id} · ${snapshot.diff.changed ? snapshot.diff.summary.join(" ") : "sem alterações"}`,
  );
}

async function cmdHistory(args) {
  const limitRaw = Number(singleArg(args.limit) ?? 6);
  const limit = Number.isFinite(limitRaw) && limitRaw > 0 ? Math.floor(limitRaw) : 6;
  const ledger = loadLedger();
  const output = runGit([
    "log",
    `-n${limit}`,
    "--no-merges",
    "--pretty=format:%H%x1f%h%x1f%aI%x1f%s%x1f%b%x1e",
  ]);
  const existingHashes = new Set(
    ledger.implementations.map((entry) => entry.commit?.hash).filter(Boolean),
  );
  let added = 0;
  const commits = output
    .split("\x1e")
    .map((chunk) => chunk.replace(/^\r?\n/, ""))
    .filter((chunk) => chunk.trim());
  for (const commitChunk of commits) {
    const [hash, short, committedAt, subject, body = ""] = commitChunk.split("\x1f");
    if (!hash || existingHashes.has(hash)) continue;
    const match = subject.match(/^([a-z]+)(?:\([^)]+\))?!?:\s*(.*)$/i);
    const type = (match?.[1] ?? "chore").toLowerCase();
    const title = (match?.[2] ?? subject).trim();
    const versionMatch = subject.match(/\(v(\d+(?:\.\d+)*)\)/i);
    const files = classifyHistoryFiles(hash);
    const entry = {
      id: uniqueId(`impl-hist-${short}`, new Date(committedAt), ledger.implementations),
      recordedAt: new Date(committedAt).toISOString(),
      recordedAtLocal: formatDateTime(committedAt),
      title,
      version: versionMatch?.[1] ?? "—",
      type,
      status: "committed",
      summary: subject,
      details: String(body ?? "").trim(),
      verification: [],
      files,
      commit: {
        hash,
        short,
        branch: "",
        subject,
        committedAt,
        workingTreeDirty: false,
        diffSummary: "",
      },
      docsUpdated: docsFromFiles(files),
      configSnapshotId: null,
      configDiff: null,
      deploymentIds: [],
      source: "git-history",
    };
    ledger.implementations.push(entry);
    existingHashes.add(hash);
    added += 1;
  }
  ledger.implementations.sort((a, b) => String(b.recordedAt).localeCompare(String(a.recordedAt)));
  await saveLedger(ledger);
  console.log(`Histórico Git importado: ${added} commit(s) adicionado(s) (limite ${limit}).`);
}

async function cmdRender() {
  const ledger = loadLedger();
  await saveLedger(ledger);
  console.log(`Relatório regenerado: ${relPath(MD_PATH)} (${ledger.implementations.length} implementações, ${ledger.deployments.length} implantações, ${ledger.configurations.length} snapshots).`);
}

const SECRET_PATTERNS = [
  { label: "connection string com credenciais", regex: /postgres(?:ql)?:\/\/[^\s"'`]+:[^\s"'`@]+@/i },
  { label: "chave privada PEM", regex: /-----BEGIN (?:RSA |EC )?PRIVATE KEY-----/ },
  { label: "chave Google API", regex: /\bAIza[0-9A-Za-z_-]{20,}\b/ },
  { label: "chave OpenAI/Resend-like", regex: /\b(?:sk|re)_[A-Za-z0-9_-]{20,}\b/ },
  { label: "token GitHub", regex: /\bgh[pousr]_[A-Za-z0-9]{20,}\b/ },
  { label: "JWT completo", regex: /\beyJ[A-Za-z0-9_-]{15,}\.[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\b/ },
  { label: "caminho absoluto de usuário", regex: /[A-Za-z]:\\Users\\/i },
];

async function cmdCheck() {
  if (!existsSync(JSON_PATH) || !existsSync(MD_PATH)) {
    throw new Error("Ledger ausente: execute npm run log:render ou registre uma implementação.");
  }
  const ledger = loadLedger();
  const errors = [];
  if (!Array.isArray(ledger.implementations)) errors.push("implementations não é array");
  if (!Array.isArray(ledger.deployments)) errors.push("deployments não é array");
  if (!Array.isArray(ledger.configurations)) errors.push("configurations não é array");
  const unique = (items, label) => {
    const seen = new Set();
    for (const item of items) {
      if (!item.id) errors.push(`${label} sem id`);
      if (seen.has(item.id)) errors.push(`${label} com id duplicado: ${item.id}`);
      seen.add(item.id);
    }
  };
  unique(ledger.implementations, "implementação");
  unique(ledger.deployments, "implantação");
  unique(ledger.configurations, "configuração");
  const configIds = new Set(ledger.configurations.map((item) => item.id));
  const implIds = new Set(ledger.implementations.map((item) => item.id));
  for (const entry of ledger.implementations) {
    if (entry.configSnapshotId && !configIds.has(entry.configSnapshotId)) {
      errors.push(`implementação ${entry.id} referencia snapshot inexistente ${entry.configSnapshotId}`);
    }
    for (const depId of entry.deploymentIds ?? []) {
      if (!ledger.deployments.some((dep) => dep.id === depId)) {
        errors.push(`implementação ${entry.id} referencia implantação inexistente ${depId}`);
      }
    }
  }
  for (const dep of ledger.deployments) {
    if (dep.implementationId && !implIds.has(dep.implementationId)) {
      errors.push(`implantação ${dep.id} referencia implementação inexistente ${dep.implementationId}`);
    }
  }
  const jsonText = readFileSync(JSON_PATH, "utf8");
  const mdText = readFileSync(MD_PATH, "utf8");
  for (const [source, text] of [
    ["operations-log.json", jsonText],
    ["IMPLEMENTATION_LOG.md", mdText],
  ]) {
    for (const pattern of SECRET_PATTERNS) {
      if (pattern.regex.test(text)) {
        errors.push(`${source}: possível segredo detectado (${pattern.label})`);
      }
    }
  }
  if (errors.length) {
    console.error("Falha na validação do registro operacional:");
    for (const error of errors) console.error(`- ${error}`);
    process.exitCode = 1;
    return;
  }
  console.log(
    `Registro operacional válido: ${ledger.implementations.length} implementação(ões), ${ledger.deployments.length} implantação(ões), ${ledger.configurations.length} snapshot(s) de configuração; nenhum segredo detectado.`,
  );
}

function printHelp() {
  console.log(
    [
      "Uso: node scripts/operations-log.mjs <comando> [opções]",
      "",
      "Comandos:",
      "  implementation  --title <texto> [--summary <texto>] [--details <texto>] [--version 1.13]",
      "                  [--type feat|fix|docs|ci|...] [--status pending|implemented|committed|deployed]",
      '                  [--verify "comando|status|observações"]... [--commit <hash>]',
      "  deploy          [--environment production|preview|local] [--status pending|ready|success|failed|skipped|rolled-back]",
      "                  [--version <versão>] [--commit <hash>] [--url <url>] [--provider Vercel]",
      "                  [--implementation <id>|none] [--note <texto>]",
      "  config          [--note <texto>]",
      "  history         [--limit 6]",
      "  render",
      "  check",
    ].join("\n"),
  );
}

async function main() {
  const { command, args } = parseArgs(process.argv.slice(2));
  switch (command) {
    case "implementation":
      await cmdImplementation(args);
      break;
    case "deploy":
      await cmdDeploy(args);
      break;
    case "config":
      await cmdConfig(args);
      break;
    case "history":
      await cmdHistory(args);
      break;
    case "render":
      await cmdRender();
      break;
    case "check":
      await cmdCheck();
      break;
    case "help":
    case "--help":
    case "-h":
      printHelp();
      break;
    default:
      printHelp();
      throw new Error(`Comando desconhecido: ${command}`);
  }
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : error);
  process.exitCode = 1;
});
