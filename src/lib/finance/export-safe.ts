/**
 * Sanitização de exportações (CSV, SVG, PNG e impressão).
 *
 * - CSV Formula Injection (CWE-1236): células iniciadas por `=`, `+`, `-`, `@`,
 *   `\t` ou `\r` (ou após whitespace inicial) recebem prefixo `'`.
 * - SVG XSS: remove `<script>`, `<foreignObject>`, `<iframe>/<object>/<embed>`,
 *   atributos `on*` e URLs `javascript:`/`data:text/html`.
 */

const FORMULA_PREFIX = /^[=+\-@\t\r]/;
const FORMULA_AFTER_SPACE = /^[=+\-@]/;

/** Sanitiza uma célula textual contra interpretação de fórmulas por planilhas. */
export function sanitizeCsvText(value: unknown): string {
  const raw = value === null || value === undefined ? "" : String(value);
  if (!raw) return "";
  const stripped = raw.replace(/^[\s\u00a0]+/, "");
  if (FORMULA_PREFIX.test(raw) || FORMULA_AFTER_SPACE.test(stripped)) {
    return `'${raw}`;
  }
  return raw;
}

/** Escapa uma célula CSV (aspas duplas, quebras de linha e delimitador). */
export function escapeCsvCell(value: unknown): string {
  const safe = typeof value === "number" ? (Number.isFinite(value) ? String(value) : "") : sanitizeCsvText(value);
  return `"${safe.replace(/"/g, '""')}"`;
}

/** Gera CSV completo com sanitização anti-fórmula em todas as células de texto. */
export function buildSafeCsv(
  rows: unknown[][],
  options?: { delimiter?: string; bom?: boolean },
): string {
  const delimiter = options?.delimiter ?? ";";
  const lines = rows.map((row) =>
    row
      .map((cell) => {
        if (typeof cell === "number") {
          return Number.isFinite(cell) ? String(Math.abs(cell) < 1e-12 ? 0 : cell) : "";
        }
        if (typeof cell === "boolean") return cell ? "true" : "false";
        return escapeCsvCell(cell);
      })
      .join(delimiter),
  );
  return `${options?.bom === false ? "" : "\ufeff"}${lines.join("\r\n")}`;
}

/**
 * Remove vetores de XSS de um SVG serializado. Mantém apenas marcação gráfica
 * (tags e atributos seguros). Nunca confia em HTML externo.
 */
export function sanitizeSvgString(svg: string): string {
  let safe = String(svg ?? "");
  // Remove blocos perigosos completos (inclusive conteúdo interno).
  safe = safe.replace(/<\s*(script|foreignObject|iframe|object|embed)\b[\s\S]*?<\s*\/\s*\1\s*>/gi, "");
  // Remove tags perigosas autocontidas ou sem fechamento.
  safe = safe.replace(/<\s*\/?\s*(script|foreignObject|iframe|object|embed)\b[^>]*>/gi, "");
  // Remove atributos de evento (onclick, onload, onerror etc.), com ou sem aspas.
  safe = safe.replace(/\s+on[a-z]+\s*=\s*(?:"[^"]*"|'[^']*'|[^\s>]+)/gi, "");
  safe = safe.replace(/\s+on[a-z]+\s*=\s*[^\s>]+/gi, "");
  // Remove URLs perigosas em href/xlink:href/src.
  safe = safe.replace(
    /\b(href|xlink:href|src)\s*=\s*(?:"\s*(?:javascript|vbscript|data\s*:\s*text\/html)[^"]*"|'\s*(?:javascript|vbscript|data\s*:\s*text\/html)[^']*'|[^\s>]*)/gi,
    (match, attr: string) => {
      if (/javascript|vbscript|data\s*:\s*text\/html/i.test(match)) return `${attr}=""`;
      return match;
    },
  );
  // Remove comentários e CDATA que poderiam esconder payloads.
  safe = safe.replace(/<!--[\s\S]*?-->/g, "");
  safe = safe.replace(/<!\[CDATA\[[\s\S]*?\]\]>/g, "");
  return safe.trim();
}

/** Valida que o SVG resultante é seguro para download/render local. */
export function isSafeSvg(svg: string): boolean {
  const lower = String(svg ?? "").toLowerCase();
  if (!lower.includes("<svg")) return false;
  if (/<\s*(script|foreignobject|iframe|object|embed)\b/.test(lower)) return false;
  if (/\son[a-z]+\s*=/.test(lower)) return false;
  if (/javascript:|vbscript:|data\s*:\s*text\/html/.test(lower)) return false;
  return true;
}

/** Sanitiza um nome de arquivo de exportação (sem caminho nem caracteres de controle). */
export function sanitizeExportFilename(name: string, fallback = "relatorio"): string {
  const cleaned = String(name ?? "")
    .replace(/[\u0000-\u001f\u007f<>:"/\\|?*]+/g, "-")
    .replace(/\s+/g, "-")
    .replace(/-+/g, "-")
    .replace(/^[-.]+|[-.]+$/g, "")
    .slice(0, 80);
  return cleaned || fallback;
}

export const PROTECTED_WATERMARK = "Visualização Protegida • Base 100 • Sem PII";
export const PRINT_SANITIZED_SEAL = "Relatório sanitizado — sem identificadores pessoais";
