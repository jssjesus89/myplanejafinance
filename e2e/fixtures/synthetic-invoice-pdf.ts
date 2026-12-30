/**
 * Gera em memória um PDF sintético e 100% anonimizado de fatura de cartão
 * (texto ASCII, uma página) para validar o pipeline local pdf.js + wizard.
 * Nenhum dado real ou PII é usado.
 */
export function buildSyntheticCreditCardInvoicePdf(): Buffer {
  const lines: Array<[number, string]> = [
    [800, "Total da fatura anterior 100,00"],
    [785, "Pagamento efetuado em 03/06/2026 -100,00"],
    [770, "Saldo financiado 0,00"],
    [755, "Lancamentos atuais 250,00"],
    [740, "Total desta fatura 260,50"],
    [720, "Postagem: 26/06/2026"],
    [705, "Vencimento: 03/07/2026"],
    [690, "Previsao prox. Fechamento: 27/07/2026"],
    [665, "Encargos cobrados nesta fatura"],
    [650, "Juros do rotativo 1,00 % 10,50"],
    [635, "Juros de mora 1,00 % 0,00"],
    [620, "Multa por atraso 2,00 % 0,00"],
    [605, "IOF de financiamento 0,00"],
    [590, "Total de encargos em R$ 10,50"],
    [575, "Novo teto de juros do cartao de credito"],
    [550, "Lancamentos: compras e saques"],
    [535, "DATA ESTABELECIMENTO VALOR EM R$"],
    [520, "01/06 COMPRA SINTETICA MERCADO 150,00"],
    [505, "02/06 LOJA EXEMPLO SINTETICA 100,00"],
    [480, "Compras parceladas - proximas faturas"],
    [465, "DATA ESTABELECIMENTO VALOR EM R$"],
    [450, "03/06 PARCELA SINTETICA 50,00"],
    [430, "Proxima fatura 50,00"],
    [415, "Demais faturas 20,00"],
    [400, "Total para proximas faturas 70,00"],
    [380, "Limite total de credito 1.000,00"],
    [365, "Limite total utilizado 320,00"],
    [350, "Limite disponivel 680,00"],
  ];
  const escapeText = (text: string) =>
    text.replace(/\\/g, "\\\\").replace(/\(/g, "\\(").replace(/\)/g, "\\)");
  const contentLines = lines
    .map(([y, text]) => `BT /F1 9 Tf 1 0 0 1 50 ${y} Tm (${escapeText(text)}) Tj ET`)
    .join("\n");
  const contentLength = Buffer.byteLength(contentLines, "latin1");
  const objects = [
    "<< /Type /Catalog /Pages 2 0 R >>",
    "<< /Type /Pages /Kids [3 0 R] /Count 1 >>",
    "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Resources << /Font << /F1 5 0 R >> >> /Contents 4 0 R >>",
    `<< /Length ${contentLength} >>\nstream\n${contentLines}\nendstream`,
    "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>",
  ];
  let pdf = "%PDF-1.4\n";
  const offsets: number[] = [];
  objects.forEach((object, index) => {
    offsets.push(Buffer.byteLength(pdf, "latin1"));
    pdf += `${index + 1} 0 obj\n${object}\nendobj\n`;
  });
  const xrefOffset = Buffer.byteLength(pdf, "latin1");
  pdf += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`;
  for (const offset of offsets) {
    pdf += `${String(offset).padStart(10, "0")} 00000 n \n`;
  }
  pdf += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xrefOffset}\n%%EOF\n`;
  return Buffer.from(pdf, "latin1");
}
