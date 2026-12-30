import { PAYSLIP_SYNTH_PRIMARY } from "../../tests/fixtures/payslips";

/**
 * Gera em memória um PDF sintético de holerite (uma página, texto ASCII/Latin-1)
 * a partir da fixture 100% fictícia. Nenhum dado real é utilizado.
 */
export function buildSyntheticPayslipPdf(text: string = PAYSLIP_SYNTH_PRIMARY): Buffer {
  const lines = text.split(/\r?\n/).filter((line) => line.trim().length > 0);
  const escapeText = (value: string) =>
    value.replace(/\\/g, "\\\\").replace(/\(/g, "\\(").replace(/\)/g, "\\)");
  const contentLines = lines
    .map((line, index) => {
      const y = 802 - index * 14;
      return `BT /F1 8.5 Tf 1 0 0 1 36 ${y} Tm (${escapeText(line)}) Tj ET`;
    })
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
