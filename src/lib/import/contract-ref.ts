/**
 * Referência opaca de contrato (hash 64 bits FNV-1a duplo).
 *
 * Executada no navegador durante o parsing local: o número completo do
 * contrato nunca é enviado ao servidor nem persistido. O formato `c<16 hex>`
 * é o mesmo já usado pelos consignados de holerite.
 */
export function digitsContractRef(contract: string): string {
  const digits = String(contract ?? "").replace(/\D/g, "");
  let h1 = 0x811c9dc5;
  let h2 = 0x9e3779b9;
  for (let index = 0; index < digits.length; index++) {
    const code = digits.charCodeAt(index);
    h1 = Math.imul(h1 ^ code, 0x01000193) >>> 0;
    h2 = Math.imul(h2 ^ code, 0x85ebca6b) >>> 0;
  }
  return `c${h1.toString(16).padStart(8, "0")}${h2.toString(16).padStart(8, "0")}`;
}

/**
 * Extrai um identificador de contrato do texto do financiamento e devolve
 * apenas o hash opaco. Sem número reconhecível, retorna `null` (a correlação
 * usa fallback único pelo tipo da dívida).
 */
export function extractFinancingContractRef(text: string): string | null {
  const source = String(text ?? "");
  if (!source) return null;
  const patterns = [
    /(?:n[ºo°]?\s*(?:do\s+)?contrato|contrato\s*(?:n[ºo°]?|n[uú]mero)?|ccb\s*(?:n[ºo°]?|n[uú]mero)?|c[eé]dula\s+de\s+cr[eé]dito[^0-9]{0,24})\s*[:#-]?\s*([0-9][0-9./\s-]{3,29}[0-9])/i,
    /(?:identificador|id)\s+(?:do\s+)?contrato\s*[:#-]?\s*([0-9][0-9./\s-]{3,29}[0-9])/i,
  ];
  for (const pattern of patterns) {
    const match = source.match(pattern);
    if (!match?.[1]) continue;
    const digits = match[1].replace(/\D/g, "");
    if (digits.length >= 4 && digits.length <= 30) {
      return digitsContractRef(digits);
    }
  }
  return null;
}
