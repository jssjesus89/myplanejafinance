/**
 * Vendoriza os assets do OCR local (tesseract.js) em `public/ocr/`.
 *
 * - Nenhuma requisição de OCR sai do domínio em runtime (`/ocr/...` self-hosted).
 * - Integridade SHA-256 fixada abaixo para worker, core WASM e modelos
 *   treinados `por`/`eng` (tesseract.js-data 4.0.0_best_int, gzip).
 * - Se os arquivos já existirem em `public/ocr/` com o hash correto, o script
 *   não baixa nada (idempotente e seguro para CI offline).
 * - Se um arquivo faltar e o download falhar, o script falha com instrução
 *   clara de como obter manualmente o asset oficial.
 *
 * Uso: `npm run ocr:vendor`
 */
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";

const root = process.cwd();
const outDir = path.join(root, "public", "ocr");
mkdirSync(outDir, { recursive: true });

const sha256 = (buffer) => createHash("sha256").update(buffer).digest("hex");

const ASSETS = [
  {
    name: "worker.min.js",
    local: "node_modules/tesseract.js/dist/worker.min.js",
    sha256: "aca1229639fc9907d86f96e825955a2b7c5716d17f3bc3acd71f9c7ab66181fc",
  },
  {
    name: "tesseract-core-simd-lstm.wasm.js",
    local: "node_modules/tesseract.js-core/tesseract-core-simd-lstm.wasm.js",
    sha256: "ce20eda9533cbed1e6c2b4276fbae1e0adc61b6754b5513084be601787b457cf",
  },
  {
    name: "tesseract-core-simd-lstm.wasm",
    local: "node_modules/tesseract.js-core/tesseract-core-simd-lstm.wasm",
    sha256: "66b601224a0c4a8977bc9d92dd39841189f9ca22cc4122fcd7208cdb0961eeef",
  },
  {
    name: "por.traineddata.gz",
    url: "https://cdn.jsdelivr.net/npm/@tesseract.js-data/por/4.0.0_best_int/por.traineddata.gz",
    sha256: "dacebc1386ddaaf8389f81094236cca0d690897cde693d48cbdaa881c86e2b4c",
  },
  {
    name: "eng.traineddata.gz",
    url: "https://cdn.jsdelivr.net/npm/@tesseract.js-data/eng/4.0.0_best_int/eng.traineddata.gz",
    sha256: "45b4cb346724ac1774f1c36f42f182b887bcdb28ebe63e6fff90ac41f3fcff91",
  },
];

async function download(url) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 120_000);
  try {
    const response = await fetch(url, { signal: controller.signal, cache: "no-store" });
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    return Buffer.from(await response.arrayBuffer());
  } finally {
    clearTimeout(timer);
  }
}

async function main() {
  for (const asset of ASSETS) {
    const target = path.join(outDir, asset.name);
    if (existsSync(target)) {
      const existing = readFileSync(target);
      if (sha256(existing) === asset.sha256) {
        console.log(`[ocr] ok (existente) ${asset.name}`);
        continue;
      }
      console.warn(`[ocr] hash divergente para ${asset.name}; será substituído.`);
    }

    if (asset.local) {
      const source = path.join(root, asset.local);
      if (!existsSync(source)) {
        throw new Error(
          `[ocr] Asset local ausente: ${asset.local}. Rode "npm install" antes de "npm run ocr:vendor".`,
        );
      }
      const buffer = readFileSync(source);
      const digest = sha256(buffer);
      if (digest !== asset.sha256) {
        throw new Error(
          `[ocr] Hash SHA-256 inesperado para ${asset.local}: ${digest}. Verifique a versão instalada do tesseract.js.`,
        );
      }
      writeFileSync(target, buffer);
      console.log(`[ocr] copiado ${asset.local} -> public/ocr/${asset.name}`);
      continue;
    }

    try {
      const buffer = await download(asset.url);
      const digest = sha256(buffer);
      if (digest !== asset.sha256) {
        throw new Error(`hash SHA-256 divergente (${digest})`);
      }
      writeFileSync(target, buffer);
      console.log(`[ocr] baixado e verificado public/ocr/${asset.name}`);
    } catch (error) {
      throw new Error(
        `[ocr] Falha ao obter ${asset.name} (${asset.url}): ${
          error instanceof Error ? error.message : String(error)
        }. Baixe manualmente o arquivo oficial e salve em public/ocr/${asset.name} com SHA-256 ${asset.sha256}.`,
      );
    }
  }

  const manifest = {
    generatedBy: "scripts/vendor-ocr.mjs",
    source: "tesseract.js@5.1.1 + tesseract.js-core@5.1.1 + @tesseract.js-data 4.0.0_best_int",
    assets: ASSETS.map((asset) => ({ name: asset.name, sha256: asset.sha256 })),
  };
  writeFileSync(path.join(outDir, "manifest.json"), `${JSON.stringify(manifest, null, 2)}\n`);
  console.log(`[ocr] ${ASSETS.length} assets verificados em public/ocr/`);
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : error);
  process.exit(1);
});
