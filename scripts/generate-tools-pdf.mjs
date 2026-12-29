/**
 * Gera o PDF "Ferramentas e Recursos" a partir de docs/TOOLS_AND_RESOURCES.md.
 *
 *   npm run docs:tools-pdf
 *
 * Reutiliza o mesmo pipeline de scripts/generate-pdf.mjs (`marked` + Playwright
 * Chromium), sem tocar nos PDFs da documentação técnica e do manual do usuário.
 * Saída: docs/Ferramentas e Recursos.pdf (A4 paisagem, 2 colunas).
 */
import { readFile } from "node:fs/promises";
import path from "node:path";
import { marked } from "marked";
import { chromium } from "playwright";

const root = process.cwd();
const docsDir = path.join(root, "docs");
const INPUT_FILE = "TOOLS_AND_RESOURCES.md";
const OUTPUT_FILE = "Ferramentas e Recursos.pdf";

// Largura útil da página A4 paisagem (297mm - 2 × 14mm de margem) em CSS px.
const PAGE_CONTENT_WIDTH_PX = Math.round(((297 - 28) / 25.4) * 96);

const DATE_LABEL = new Intl.DateTimeFormat("pt-BR", {
  day: "2-digit",
  month: "long",
  year: "numeric",
}).format(new Date());

function decodeEntities(value) {
  return value
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&nbsp;/g, " ");
}

function slugify(value) {
  return decodeEntities(value)
    .normalize("NFC")
    .toLowerCase()
    .replace(/<[^>]*>/g, "")
    .replace(/&[a-z]+;/gi, " ")
    .replace(/[^\p{L}\p{N}\s-]/gu, "")
    .trim()
    .replace(/\s+/g, "-")
    .replace(/-+/g, "-");
}

function addHeadingIds(html) {
  const seen = new Map();
  let fallback = 0;
  return html.replace(
    /<h([1-6])([^>]*)>([\s\S]*?)<\/h\1>/g,
    (_match, level, _attrs, inner) => {
      const plain = inner.replace(/<[^>]*>/g, "");
      let id = slugify(plain);
      if (!id) id = `secao-${++fallback}`;
      const count = seen.get(id) ?? 0;
      seen.set(id, count + 1);
      if (count > 0) id = `${id}-${count}`;
      return `<h${level} id="${id}">${inner}</h${level}>`;
    },
  );
}

function auditCounts(markdown) {
  const sections = markdown.split(/^## (\d+)\. /m).slice(1);
  const counts = [];
  for (let i = 0; i < sections.length; i += 2) {
    const category = Number(sections[i]);
    const body = sections[i + 1].split(/\r?\n## /)[0];
    const rows = body
      .split(/\r?\n/)
      .filter(
        (line) =>
          line.startsWith("|") &&
          !line.startsWith("| ---") &&
          !/^\|\s*Ferramenta \/ Recurso\s*\|/.test(line),
      );
    counts[category - 1] = rows.length;
  }

  if (counts.length !== 7 || counts.some((count) => !Number.isFinite(count))) {
    throw new Error("Estrutura inesperada: eram esperadas 7 categorias com tabelas.");
  }

  const total = counts.reduce((sum, count) => sum + count, 0);
  return { counts, total };
}

function validateMarkdown(markdown, { counts, total }) {
  if (/\{\{[A-Z0-9]+\}\}/.test(markdown)) {
    throw new Error("O Markdown ainda contém placeholders de contagem não substituídos.");
  }

  const versionMatch = markdown.match(/Versão do projeto auditada:\*\*\s*([\w.-]+)/);
  const dateMatch = markdown.match(/Auditoria e atualização:\*\*\s*(\d{2}\/\d{2}\/\d{4})/);
  if (!versionMatch || !dateMatch) {
    throw new Error("Cabeçalho de auditoria (versão/data) não encontrado no Markdown.");
  }

  const totalLine = markdown.match(/Total de ferramentas\/recursos mapeados[^\n]*?(\d+)\*\*\s*itens/);
  if (!totalLine || Number(totalLine[1]) !== total) {
    throw new Error(
      `Contagem total divergente: Markdown informa ${totalLine?.[1] ?? "n/d"} e as tabelas somam ${total}.`,
    );
  }

  const summaryCounts = [...markdown.matchAll(/^[1-7]\.\s+\[[^\]]+\]\([^)]+\)\s+—\s+(\d+)\s+itens/gm)].map(
    (match) => Number(match[1]),
  );
  if (
    summaryCounts.length !== 7 ||
    summaryCounts.some((count, index) => count !== counts[index])
  ) {
    throw new Error(
      `Contagem do sumário divergente: sumário=${summaryCounts.join(",")} tabelas=${counts.join(",")}.`,
    );
  }

  return { version: versionMatch[1], auditDate: dateMatch[1] };
}

function coverHtml({ version, auditDate, counts, total }) {
  return `<section class="cover">
    <div class="cover-top">
      <span class="brand">CONSULTOR FINANCEIRO</span>
      <span class="label">TOOLS &amp; RESOURCES</span>
    </div>
    <div class="cover-main">
      <p class="eyebrow">TOOLS &amp; RESOURCES</p>
      <h1>Ferramentas e Recursos</h1>
      <p class="subtitle">Mapa técnico de bibliotecas, protocolos, serviços e mecanismos da versão ${version}</p>
      <p class="description">Inventário auditado do código real: plataforma, dados, segurança, privacidade, visualização/BI/3D, integrações e infraestrutura, com execução client-side/server-side, obrigatoriedade e finalidade de cada recurso.</p>
    </div>
    <div class="cover-meta">
      <div><span>Versão</span><strong>${version}</strong></div>
      <div><span>Auditoria</span><strong>${auditDate}</strong></div>
      <div><span>Itens mapeados</span><strong>${total} em 7 categorias</strong></div>
      <div><span>Ambiente oficial</span><strong>myplanejafinance.vercel.app</strong></div>
    </div>
    <p class="cover-footer">
      Documento gerado a partir de <code>docs/${INPUT_FILE}</code>. Conteúdo público do projeto Consultor Financeiro (${counts.join(" · ")} itens por categoria).
    </p>
  </section>`;
}

function styles() {
  return `
    :root {
      --navy: #0f172a;
      --teal: #0f766e;
      --teal-soft: #ccfbf1;
      --slate: #475569;
      --muted: #64748b;
      --line: #e2e8f0;
      --surface: #f8fafc;
    }
    * { box-sizing: border-box; }
    html { -webkit-print-color-adjust: exact; print-color-adjust: exact; }
    body {
      margin: 0;
      font-family: "Segoe UI", "Inter", system-ui, -apple-system, sans-serif;
      color: var(--navy);
      font-size: 10pt;
      line-height: 1.55;
    }
    a { color: var(--teal); text-decoration: none; }
    strong { font-weight: 650; }

    .cover {
      min-height: 165mm;
      display: flex;
      flex-direction: column;
      justify-content: space-between;
      padding: 0;
      break-after: page;
    }
    .cover-top {
      display: flex;
      align-items: center;
      justify-content: space-between;
      border-bottom: 2px solid var(--teal);
      padding-bottom: 3mm;
    }
    .brand {
      color: var(--teal);
      font-size: 8.5pt;
      font-weight: 750;
      letter-spacing: 0.16em;
    }
    .label {
      border: 1px solid var(--line);
      border-radius: 999px;
      color: var(--muted);
      font-size: 7.5pt;
      letter-spacing: 0.14em;
      padding: 1.4mm 3mm;
    }
    .cover-main { margin-top: 14mm; max-width: 225mm; }
    .eyebrow {
      color: var(--teal);
      font-size: 8.5pt;
      font-weight: 750;
      letter-spacing: 0.2em;
      margin: 0 0 3mm;
      text-transform: uppercase;
    }
    .cover h1 {
      color: var(--navy);
      font-size: 38pt;
      letter-spacing: -0.035em;
      line-height: 1.03;
      margin: 0 0 4mm;
    }
    .subtitle {
      color: var(--slate);
      font-size: 15pt;
      line-height: 1.35;
      margin: 0 0 6mm;
      max-width: 190mm;
    }
    .description {
      color: var(--slate);
      font-size: 10.5pt;
      line-height: 1.6;
      margin: 0;
      max-width: 205mm;
    }
    .cover-meta {
      border-bottom: 1px solid var(--line);
      border-top: 1px solid var(--line);
      display: grid;
      gap: 4mm;
      grid-template-columns: 0.55fr 0.95fr 1.1fr 1.75fr;
      padding: 4mm 0;
    }
    .cover-meta span {
      color: var(--muted);
      display: block;
      font-size: 7pt;
      letter-spacing: 0.1em;
      margin-bottom: 1mm;
      text-transform: uppercase;
    }
    .cover-meta strong { font-size: 9.2pt; font-weight: 650; }
    .cover-footer {
      color: var(--muted);
      font-size: 7.8pt;
      margin: 0;
      max-width: 240mm;
    }
    .cover-footer code { font-size: 7.8pt; }

    .content { min-width: 0; }
    .content h2 {
      break-after: avoid;
      break-before: page;
      break-inside: avoid;
      border-bottom: 2px solid var(--teal);
      color: var(--navy);
      font-size: 17.5pt;
      letter-spacing: -0.02em;
      line-height: 1.2;
      margin: 0 0 4.5mm;
      padding-bottom: 2.6mm;
    }
    .content h2:first-of-type { break-before: auto; }
    .content h3 {
      break-after: avoid;
      color: var(--teal);
      font-size: 12pt;
      letter-spacing: -0.01em;
      margin: 6mm 0 2.5mm;
    }
    .content p {
      hyphens: auto;
      margin: 0 0 3mm;
      max-width: 245mm;
      text-align: justify;
    }
    .content ul, .content ol { margin: 0 0 4mm; max-width: 245mm; padding-left: 6mm; }
    .content li { margin-bottom: 1.2mm; }
    .content li > p { margin-bottom: 1.5mm; }

    .content h2[id="sumário-por-categoria"] + ol {
      counter-reset: category;
      list-style: none;
      margin: 2mm 0 0;
      max-width: 245mm;
      padding: 0;
    }
    .content h2[id="sumário-por-categoria"] + ol li {
      border-bottom: 1px solid var(--line);
      color: var(--muted);
      counter-increment: category;
      font-size: 10.3pt;
      line-height: 1.4;
      margin: 0;
      padding: 2.5mm 1mm 2.5mm 12mm;
      position: relative;
    }
    .content h2[id="sumário-por-categoria"] + ol li::before {
      color: var(--teal);
      content: "0" counter(category);
      font-size: 8.8pt;
      font-weight: 750;
      left: 0;
      letter-spacing: 0.08em;
      position: absolute;
      top: 2.9mm;
    }
    .content h2[id="sumário-por-categoria"] + ol li a {
      color: var(--navy);
      font-weight: 600;
    }

    .content table {
      border-collapse: collapse;
      font-size: 8.8pt;
      line-height: 1.42;
      margin: 2.5mm 0 4mm;
      table-layout: fixed;
      width: 100%;
    }
    .content thead { display: table-header-group; }
    .content th {
      background: #eef6f5;
      border: 1px solid var(--line);
      color: var(--navy);
      font-size: 8.9pt;
      font-weight: 650;
      padding: 1.9mm 2.2mm;
      text-align: left;
    }
    .content td {
      border: 1px solid var(--line);
      hyphens: auto;
      overflow-wrap: anywhere;
      padding: 1.9mm 2.2mm;
      vertical-align: top;
      word-break: break-word;
    }
    .content th:nth-child(1), .content td:nth-child(1) { width: 31%; }
    .content th:nth-child(2), .content td:nth-child(2) { width: 69%; }
    .content tbody tr:nth-child(even) td { background: var(--surface); }
    .content tr { break-inside: avoid; }

    .content code {
      background: #f1f5f9;
      border: 1px solid var(--line);
      border-radius: 3px;
      font-family: "Cascadia Code", "Consolas", monospace;
      font-size: 8.4pt;
      overflow-wrap: anywhere;
      padding: 0.2mm 1mm;
    }
    .content td code { font-size: 8.1pt; }
    .content pre {
      background: var(--navy);
      border-radius: 6px;
      break-inside: avoid;
      color: #e2e8f0;
      font-size: 8.1pt;
      line-height: 1.5;
      margin: 3mm 0 6mm;
      padding: 4mm;
      white-space: pre-wrap;
      word-break: break-word;
    }
    .content pre code {
      background: none;
      border: 0;
      color: inherit;
      font-size: inherit;
      padding: 0;
    }
    .content blockquote {
      background: #f0fdfa;
      border-left: 3px solid var(--teal);
      break-inside: avoid;
      color: #134e4a;
      font-size: 9.4pt;
      margin: 3.5mm 0;
      max-width: 245mm;
      padding: 2.8mm 4mm;
    }
    .content blockquote p:last-child { margin-bottom: 0; }
    .content hr { display: none; }
    .content img { max-width: 100%; }

    @media print {
      .cover, .content blockquote, .content tr { break-inside: avoid; }
    }
  `;
}

async function assertNoHorizontalOverflow(page) {
  const issues = await page.evaluate(() => {
    const viewportWidth = document.documentElement.clientWidth;
    const problems = [];
    for (const element of document.querySelectorAll("body *")) {
      const rect = element.getBoundingClientRect();
      if (rect.width === 0 && rect.height === 0) continue;
      if (rect.right > viewportWidth + 1.5 || rect.left < -1.5) {
        problems.push(
          `${element.tagName.toLowerCase()}${element.className ? `.${String(element.className).split(" ")[0]}` : ""} right=${Math.round(rect.right)} left=${Math.round(rect.left)} viewport=${viewportWidth}`,
        );
      }
      if (
        element instanceof HTMLElement &&
        element.clientWidth > 0 &&
        element.scrollWidth > element.clientWidth + 2 &&
        ["TD", "TH", "P", "LI", "CODE", "A", "STRONG", "BLOCKQUOTE"].includes(element.tagName)
      ) {
        problems.push(
          `${element.tagName.toLowerCase()} scrollWidth=${element.scrollWidth} clientWidth=${element.clientWidth}`,
        );
      }
    }
    return problems.slice(0, 10);
  });
  if (issues.length > 0) {
    throw new Error(`Overflow horizontal detectado antes de gerar o PDF:\n- ${issues.join("\n- ")}`);
  }
}

async function main() {
  const inputPath = path.join(docsDir, INPUT_FILE);
  const outputPath = path.join(docsDir, OUTPUT_FILE);
  const markdown = await readFile(inputPath, "utf8");

  const counts = auditCounts(markdown);
  const { version, auditDate } = validateMarkdown(markdown, counts);

  // O título principal aparece na capa; o restante vira o conteúdo executivo.
  const bodyMarkdown = markdown.replace(/^#\s+.+\r?\n/, "");
  let html = marked.parse(bodyMarkdown, { gfm: true, breaks: false });
  html = addHeadingIds(html);

  let browser;
  try {
    browser = await chromium.launch({ channel: "chrome" });
  } catch {
    browser = await chromium.launch();
  }

  try {
    const page = await browser.newPage();
    await page.setViewportSize({ width: PAGE_CONTENT_WIDTH_PX, height: 720 });
    await page.setContent(
      `<!doctype html>
      <html lang="pt-BR">
        <head>
          <meta charset="utf-8" />
          <title>Ferramentas e Recursos - Consultor Financeiro (v${version})</title>
          <style>${styles()}</style>
        </head>
        <body>
          ${coverHtml({ version, auditDate, counts: counts.counts, total: counts.total })}
          <main class="content">${html}</main>
        </body>
      </html>`,
      { waitUntil: "load" },
    );
    await page.emulateMedia({ media: "print" });
    await assertNoHorizontalOverflow(page);

    await page.pdf({
      path: outputPath,
      format: "A4",
      landscape: true,
      printBackground: true,
      displayHeaderFooter: true,
      headerTemplate: `<div style="width:100%;padding:0 14mm;font-family:'Segoe UI',sans-serif;font-size:7.2px;color:#94a3b8;display:flex;justify-content:space-between;">
        <span>Ferramentas e Recursos - Consultor Financeiro</span><span>v${version} · myplanejafinance.vercel.app</span>
      </div>`,
      footerTemplate: `<div style="width:100%;padding:0 14mm;font-family:'Segoe UI',sans-serif;font-size:7.2px;color:#94a3b8;display:flex;justify-content:space-between;">
        <span>Gerado em ${DATE_LABEL}</span><span>Página <span class="pageNumber"></span> de <span class="totalPages"></span></span>
      </div>`,
      margin: { top: "16mm", bottom: "14mm", left: "14mm", right: "14mm" },
      outline: true,
      tagged: true,
    });
    await page.close();
    console.log(
      `${OUTPUT_FILE} gerado (${inputPath}) — v${version}, auditoria ${auditDate}, ${counts.total} itens em 7 categorias (${counts.counts.join("/")}).`,
    );
  } finally {
    await browser.close();
  }
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
