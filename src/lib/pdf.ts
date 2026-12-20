/**
 * Pure-TypeScript, zero-dependency vector PDF 1.4 writer for print-shop exports.
 *
 * Emits crisp vector geometry matching `renderSVG` / `renderCanvas`:
 * - Exact physical dimensions in millimetres (1 mm = 72 / 25.4 pt)
 * - Optional bleed (default 3 mm) + 8 hairline registration crop marks
 * - Merged module runs, Bézier circles/rounded corners, even-odd hollow finder
 *   rings (`f*`), Stitch/Inlay layers, ISO/IEC 15415:2024 dot-gain inset, and
 *   optional CTA frame with WinAnsi-sanitized Helvetica-Bold captions.
 */
import type { QRMatrix, QRRenderOptions } from "./qr";
import {
  buildVectorPrintStream,
  p,
  toLatin1Bytes,
  type VectorPrintDialect,
  type VectorPrintOptions,
} from "./vectorPrint";

function isWinAnsiPrintable(ch: string): boolean {
  const cp = ch.codePointAt(0) ?? 0;
  return (cp >= 0x20 && cp <= 0x7e) || (cp >= 0xa0 && cp <= 0xff);
}

export function stripUnsupportedPdfChars(raw: string): string {
  let out = "";
  for (const ch of raw) {
    if (isWinAnsiPrintable(ch)) out += ch;
  }
  return out;
}

/**
 * Sanitizes text for PDF 1.4 Type 1 `/WinAnsiEncoding` strings and escapes
 * PDF string delimiters `(`, `)`, and `\`. Characters outside Latin-1
 * printable range (`0x20–0x7E`, `0xA0–0xFF`) are dropped cleanly and flagged.
 */
export function sanitizePdfText(raw: string): {
  text: string;
  charCount: number;
  hadUnsupportedChars: boolean;
} {
  let out = "";
  let charCount = 0;
  let hadUnsupportedChars = false;
  for (const ch of raw) {
    if (!isWinAnsiPrintable(ch)) {
      hadUnsupportedChars = true;
      continue;
    }
    charCount++;
    if (ch === "\\" || ch === "(" || ch === ")") out += `\\${ch}`;
    else out += ch;
  }
  return { text: out, charCount, hadUnsupportedChars };
}

const PDF_DIALECT: VectorPrintDialect = {
  pathPrefix: "",
  emitCaption({ caption, fontPt, textX, textY, inkRgb }) {
    return `BT\n${inkRgb} rg\n/F1 ${p(fontPt)} Tf\n${p(textX)} ${p(textY)} Td\n(${caption}) Tj\nET\n`;
  },
  cropMarks: {
    setup: `0 0 0 RG 0.25 w\n`,
    linePrefix: ``,
    strokeOp: `S`,
  },
};

export function renderPDF(
  m: QRMatrix,
  o: QRRenderOptions,
  pdfOpts: VectorPrintOptions,
): Uint8Array<ArrayBuffer> {
  const { stream, geometry } = buildVectorPrintStream(
    m,
    o,
    pdfOpts,
    PDF_DIALECT,
    { strip: stripUnsupportedPdfChars, sanitize: sanitizePdfText },
  );
  const { pageW, pageH, originX, trimBottom, trimW, trimTop } = geometry;

  /* Assemble valid PDF 1.4 with exact byte offsets */
  const objects: string[] = [
    `1 0 obj\n<< /Type /Catalog /Pages 2 0 R >>\nendobj\n`,
    `2 0 obj\n<< /Type /Pages /Kids [3 0 R] /Count 1 >>\nendobj\n`,
    `3 0 obj\n<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${p(pageW)} ${p(pageH)}] ` +
      `/TrimBox [${p(originX)} ${p(trimBottom)} ${p(originX + trimW)} ${p(trimTop)}] ` +
      `/Resources << /Font << /F1 4 0 R >> >> /Contents 5 0 R >>\nendobj\n`,
    `4 0 obj\n<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold /Encoding /WinAnsiEncoding >>\nendobj\n`,
    `5 0 obj\n<< /Length ${stream.length} >>\nstream\n${stream}endstream\nendobj\n`,
  ];

  let pdf = "%PDF-1.4\n%\xE2\xE3\xCF\xD3\n";
  const offsets: number[] = [0];
  for (const obj of objects) {
    offsets.push(pdf.length);
    pdf += obj;
  }
  const xrefPos = pdf.length;
  pdf += `xref\n0 ${objects.length + 1}\n`;
  pdf += `0000000000 65535 f \n`;
  for (let i = 1; i < offsets.length; i++) {
    pdf += `${String(offsets[i]).padStart(10, "0")} 00000 n \n`;
  }
  pdf += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xrefPos}\n%%EOF\n`;

  return toLatin1Bytes(pdf);
}
