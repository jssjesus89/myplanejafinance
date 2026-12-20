/**
 * Hash de identidade de documento calculado 100% no navegador (Web Crypto).
 *
 * - SHA-256 hex (64 caracteres) sobre os bytes locais do arquivo ou sobre uma
 *   string normalizada (NFC + quebras de linha LF).
 * - O arquivo bruto e o nome do arquivo nunca são enviados ao servidor; apenas
 *   este digest opaco segue no payload sanitizado.
 * - Também funciona em Node 20+/Vitest (globalThis.crypto.subtle).
 */

export type ContentHashInput = ArrayBuffer | Uint8Array | string;

function toBytes(input: ContentHashInput): Uint8Array {
  if (typeof input === "string") {
    const normalized = input.normalize("NFC").replace(/\r\n?/g, "\n");
    return new TextEncoder().encode(normalized);
  }
  if (input instanceof Uint8Array) return input;
  return new Uint8Array(input);
}

export async function computeContentHash(input: ContentHashInput): Promise<string> {
  const bytes = toBytes(input);
  const subtle = globalThis.crypto?.subtle;
  if (!subtle) {
    throw new Error("Web Crypto indisponível para calcular o hash do documento.");
  }
  const copy = bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer;
  const digest = await subtle.digest("SHA-256", copy);
  return Array.from(new Uint8Array(digest))
    .map((byte) => byte.toString(16).padStart(2, "0"))
    .join("");
}

/** Lê os bytes do File/Blob apenas em memória e devolve o SHA-256 hex. */
export async function computeFileContentHash(file: Blob): Promise<string> {
  const buffer = await file.arrayBuffer();
  return computeContentHash(buffer);
}

export function isContentHash(value: unknown): value is string {
  return typeof value === "string" && /^[0-9a-f]{64}$/.test(value);
}
