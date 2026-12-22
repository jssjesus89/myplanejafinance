/**
 * Gera os PDFs da documentação técnica e do manual do usuário.
 *
 *   npm run docs:pdf
 *
 * Requisitos: `marked` (dev) e Playwright com Chrome instalado.
 * Saída: docs/Documentacao-Tecnica.pdf e docs/Manual-do-Usuario.pdf
 */
import { readFile } from "node:fs/promises";
import path from "node:path";
import { marked } from "marked";
import { chromium } from "playwright";

const root = process.cwd();
const docsDir = path.join(root, "docs");

const DATE_LABEL = new Intl.DateTimeFormat("pt-BR", {
  day: "2-digit",
  month: "long",
  year: "numeric",
}).format(new Date());

const DOCUMENTS = [
  {
    input: "TECHNICAL_DOCS.md",
    output: "Documentacao-Tecnica.pdf",
    title: "Documentação Técnica",
    label: "TECHNICAL DOCS",
    subtitle: "Arquitetura, segurança, APIs e operação",
    description:
      "Referência completa da aplicação: stack, modelo de dados, autenticação, controles de segurança, contrato das APIs, deploy e operação.",
    version: "1.10",
    autoToc: true,
    transform: extractGeneratedAppendix,
  },
  {
    input: "USER_MANUAL.md",
    output: "Manual-do-Usuario.pdf",
    title: "Manual do Usuário",
    label: "USER GUIDE",
    subtitle: "Guia completo de uso do Consultor Financeiro",
    description:
      "Passo a passo para criar a conta, importar extratos com privacidade, acompanhar indicadores, simular dívidas e proteger o acesso.",
    version: "1.10",
    autoToc: false,
    transform: (markdown) => markdown,
  },
];

function extractGeneratedAppendix(markdown) {
  const lines = markdown.split(/\r?\n/);
  const begin = lines.findIndex((line) => line.includes("<!-- BEGIN GENERATED -->"));
  const end = lines.findIndex((line) => line.includes("<!-- END GENERATED -->"));
  if (begin === -1 || end === -1 || end <= begin) return markdown;

  const generated = lines
    .slice(begin + 1, end)
    .join("\n")
    .replace(/<!--[\s\S]*?-->/g, "")
    .trim();
  const firstSection = lines.findIndex((line, index) => index > end && /^##\s+/.test(line));
  if (firstSection === -1) return markdown;

  return [
    ...lines.slice(0, 1),
    "",
    ...lines.slice(firstSection),
    "",
    "## Apêndice A — Referência gerada",
    "",
    "> Bloco produzido por `scripts/generate-docs.ts`. Não edite manualmente.",
    "",
    generated,
    "",
  ].join("\n");
}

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

function buildToc(html) {
  const items = [];
  const heading = /<h([23])\s+id="([^"]+)"[^>]*>([\s\S]*?)<\/h\1>/g;
  let match;
  while ((match = heading.exec(html))) {
    const text = decodeEntities(match[3].replace(/<[^>]*>/g, "")).trim();
    if (!text) continue;
    items.push({ level: match[1], id: match[2], text });
  }

  return `<section class="toc-page">
    <p class="toc-eyebrow">Navegação</p>
    <h2 class="toc-title">Sumário</h2>
    <ul class="toc-list">
      ${items
        .map(
          (item) =>
            `<li class="toc-h${item.level}"><a href="#${item.id}">${item.text}</a></li>`,
        )
        .join("\n      ")}
    </ul>
  </section>`;
}

function coverHtml(doc, filename) {
  return `<section class="cover">
    <div class="cover-top">
      <span class="brand">CONSULTOR FINANCEIRO</span>
      <span class="label">${doc.label}</span>
    </div>
    <div class="cover-main">
      <p class="eyebrow">${doc.label}</p>
      <h1>${doc.title}</h1>
      <p class="subtitle">${doc.subtitle}</p>
      <p class="description">${doc.description}</p>
    </div>
    <div class="cover-meta">
      <div><span>Versão</span><strong>${doc.version}</strong></div>
      <div><span>Atualização</span><strong>${DATE_LABEL}</strong></div>
      <div><span>Ambiente oficial</span><strong>myplanejafinance.vercel.app</strong></div>
    </div>
    <p class="cover-footer">
      Documento gerado a partir de <code>docs/${filename}</code>. Conteúdo público do projeto Consultor Financeiro.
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
      font-size: 10.5pt;
      line-height: 1.6;
    }
    a { color: var(--teal); text-decoration: none; }
    strong { font-weight: 650; }

    .cover {
      min-height: 245mm;
      display: flex;
      flex-direction: column;
      justify-content: space-between;
      padding: 4mm 0 2mm;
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
    .cover-main { margin-top: 28mm; }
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
      font-size: 34pt;
      letter-spacing: -0.035em;
      line-height: 1.03;
      margin: 0 0 4mm;
    }
    .subtitle {
      color: var(--slate);
      font-size: 15pt;
      line-height: 1.35;
      margin: 0 0 7mm;
      max-width: 145mm;
    }
    .description {
      color: var(--slate);
      font-size: 11pt;
      line-height: 1.65;
      margin: 0;
      max-width: 138mm;
    }
    .cover-meta {
      border-bottom: 1px solid var(--line);
      border-top: 1px solid var(--line);
      display: grid;
      gap: 4mm;
      grid-template-columns: 0.8fr 1fr 1.6fr;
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
    }
    .cover-footer code { font-size: 7.8pt; }

    .toc-page { break-after: page; padding-top: 2mm; }
    .toc-eyebrow {
      color: var(--teal);
      font-size: 8pt;
      font-weight: 750;
      letter-spacing: 0.18em;
      margin: 0 0 2mm;
      text-transform: uppercase;
    }
    .toc-title {
      border-bottom: 2px solid var(--teal);
      color: var(--navy);
      font-size: 22pt;
      letter-spacing: -0.02em;
      margin: 0 0 6mm;
      padding-bottom: 3mm;
    }
    .toc-list {
      column-count: 2;
      column-gap: 12mm;
      list-style: none;
      margin: 0;
      padding: 0;
    }
    .toc-list li {
      break-inside: avoid;
      font-size: 9.2pt;
      line-height: 1.45;
      margin: 0 0 2.2mm;
    }
    .toc-list li::before {
      color: var(--teal);
      content: "›";
      font-weight: 700;
      margin-right: 1.6mm;
    }
    .toc-list a { color: var(--navy); }
    .toc-list .toc-h3 {
      color: var(--slate);
      font-size: 8.5pt;
      margin-left: 4mm;
    }
    .toc-list .toc-h3 a { color: var(--slate); }

    .content h2 {
      break-after: avoid;
      break-before: auto;
      break-inside: avoid;
      border-bottom: 2px solid var(--teal);
      color: var(--navy);
      font-size: 19pt;
      letter-spacing: -0.025em;
      line-height: 1.2;
      margin: 9mm 0 5mm;
      padding-bottom: 3mm;
    }
    .content h2:first-of-type { margin-top: 0; }
    .content h3 {
      break-after: avoid;
      color: var(--teal);
      font-size: 12.5pt;
      letter-spacing: -0.01em;
      margin: 7mm 0 2.5mm;
    }
    .content h4 { color: var(--navy); font-size: 11pt; margin: 5mm 0 2mm; }
    .content p {
      hyphens: auto;
      margin: 0 0 3.4mm;
      text-align: justify;
    }
    .content ul, .content ol { margin: 0 0 4mm; padding-left: 6mm; }
    .content li { margin-bottom: 1.4mm; }
    .content li > p { margin-bottom: 1.5mm; }

    .content table {
      border-collapse: collapse;
      font-size: 8.7pt;
      line-height: 1.45;
      margin: 3mm 0 6mm;
      width: 100%;
    }
    .content thead { display: table-header-group; }
    .content th {
      background: #eef6f5;
      border: 1px solid var(--line);
      color: var(--navy);
      font-weight: 650;
      padding: 2mm 2.4mm;
      text-align: left;
    }
    .content td {
      border: 1px solid var(--line);
      padding: 2mm 2.4mm;
      vertical-align: top;
      word-break: break-word;
    }
    .content tbody tr:nth-child(even) td { background: var(--surface); }
    .content tr { break-inside: avoid; }

    .content code {
      background: #f1f5f9;
      border: 1px solid var(--line);
      border-radius: 3px;
      font-family: "Cascadia Code", "Consolas", monospace;
      font-size: 8.6pt;
      padding: 0.2mm 1mm;
    }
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
      margin: 4mm 0;
      padding: 3mm 4mm;
    }
    .content blockquote p:last-child { margin-bottom: 0; }
    .content hr { border: 0; border-top: 1px solid var(--line); margin: 6mm 0; }
    .content img { max-width: 100%; }

    @media print {
      .cover, .toc-page, .content h2, .content h3, .content pre, .content blockquote, .content tr {
        break-inside: avoid;
      }
    }
  `;
}

async function renderDocument(browser, doc) {
  const inputPath = path.join(docsDir, doc.input);
  const outputPath = path.join(docsDir, doc.output);
  const markdown = doc.transform(await readFile(inputPath, "utf8"));

  // O título já aparece na capa.
  const bodyMarkdown = markdown.replace(/^#\s+.+\r?\n/, "");
  let html = marked.parse(bodyMarkdown, { gfm: true, breaks: false });
  html = addHeadingIds(html);

  const toc = doc.autoToc ? buildToc(html) : "";

  const page = await browser.newPage();
  await page.setContent(
    `<!doctype html>
    <html lang="pt-BR">
      <head>
        <meta charset="utf-8" />
        <title>${doc.title} — Consultor Financeiro</title>
        <style>${styles()}</style>
      </head>
      <body>
        ${coverHtml(doc, doc.input)}
        ${toc}
        <main class="content">${html}</main>
      </body>
    </html>`,
    { waitUntil: "load" },
  );
  await page.emulateMedia({ media: "print" });
  await page.pdf({
    path: outputPath,
    format: "A4",
    printBackground: true,
    displayHeaderFooter: true,
    headerTemplate: `<div style="width:100%;padding:0 16mm;font-family:'Segoe UI',sans-serif;font-size:7.2px;color:#94a3b8;display:flex;justify-content:space-between;">
      <span>${doc.title} — Consultor Financeiro</span><span>myplanejafinance.vercel.app</span>
    </div>`,
    footerTemplate: `<div style="width:100%;padding:0 16mm;font-family:'Segoe UI',sans-serif;font-size:7.2px;color:#94a3b8;display:flex;justify-content:space-between;">
      <span>Gerado em ${DATE_LABEL}</span><span>Página <span class="pageNumber"></span> de <span class="totalPages"></span></span>
    </div>`,
    margin: { top: "20mm", bottom: "18mm", left: "16mm", right: "16mm" },
    outline: true,
    tagged: true,
  });
  await page.close();
  console.log(`${doc.output} gerado (${inputPath}).`);
}

async function main() {
  let browser;
  try {
    browser = await chromium.launch({ channel: "chrome" });
  } catch {
    browser = await chromium.launch();
  }
  try {
    for (const doc of DOCUMENTS) {
      await renderDocument(browser, doc);
    }
  } finally {
    await browser.close();
  }
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
