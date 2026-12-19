/**
 * Sanitização de URLs para Markdown (manual). Permite apenas:
 * - http://, https:// e mailto:
 * - caminhos relativos seguros iniciados por `/` (exceto `//`) ou âncoras `#`
 * Bloqueia esquemas perigosos como javascript:, data: e vbscript:.
 */
export function safeMarkdownUrl(url: string | null | undefined): string | null {
  if (!url) return null;
  const trimmed = url.trim();
  if (!trimmed) return null;
  // Rejeita caracteres de controle usados para ofuscar esquemas.
  if (/[\u0000-\u001f\u007f]/.test(trimmed)) return null;
  if (trimmed.startsWith("#")) return trimmed;
  if (trimmed.startsWith("/") && !trimmed.startsWith("//")) return trimmed;
  if (/^https:\/\//i.test(trimmed) || /^http:\/\//i.test(trimmed)) return trimmed;
  if (/^mailto:/i.test(trimmed)) return trimmed;
  return null;
}

export function isExternalMarkdownUrl(url: string): boolean {
  return /^(https?:)?\/\//i.test(url);
}
