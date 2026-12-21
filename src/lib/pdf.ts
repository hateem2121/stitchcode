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
  type VectorPrintPageGeometry,
} from "./vectorPrint";

export interface PDFExportOptions extends VectorPrintOptions {
  /**
   * Optional synchronous zlib stream compressor (e.g. `zlibSync` from `fflate`).
   * When provided, object 5 is written with `/Filter /FlateDecode`.
   */
  compressStream?: (rawStream: Uint8Array<ArrayBuffer>) => Uint8Array;
}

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

/** `%PDF-1.4\n` followed by the 4-byte binary comment `%\xE2\xE3\xCF\xD3\n`. */
const PDF_HEADER_BYTES = new Uint8Array([
  0x25, 0x50, 0x44, 0x46, 0x2d, 0x31, 0x2e, 0x34, 0x0a,
  0x25, 0xe2, 0xe3, 0xcf, 0xd3, 0x0a,
]);

function assemblePDF(
  streamBytes: Uint8Array,
  geometry: VectorPrintPageGeometry,
  compressed: boolean,
): Uint8Array<ArrayBuffer> {
  const { pageW, pageH, originX, trimBottom, trimW, trimTop } = geometry;

  const headObjects: Uint8Array[] = [
    toLatin1Bytes(`1 0 obj\n<< /Type /Catalog /Pages 2 0 R >>\nendobj\n`),
    toLatin1Bytes(`2 0 obj\n<< /Type /Pages /Kids [3 0 R] /Count 1 >>\nendobj\n`),
    toLatin1Bytes(
      `3 0 obj\n<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${p(pageW)} ${p(pageH)}] ` +
        `/TrimBox [${p(originX)} ${p(trimBottom)} ${p(originX + trimW)} ${p(trimTop)}] ` +
        `/Resources << /Font << /F1 4 0 R >> >> /Contents 5 0 R >>\nendobj\n`,
    ),
    toLatin1Bytes(
      `4 0 obj\n<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold /Encoding /WinAnsiEncoding >>\nendobj\n`,
    ),
  ];

  const obj5Head = toLatin1Bytes(
    compressed
      ? `5 0 obj\n<< /Filter /FlateDecode /Length ${streamBytes.byteLength} >>\nstream\n`
      : `5 0 obj\n<< /Length ${streamBytes.byteLength} >>\nstream\n`,
  );
  const obj5Tail = toLatin1Bytes(compressed ? `\nendstream\nendobj\n` : `endstream\nendobj\n`);

  const offsets: number[] = [0];
  let offset = PDF_HEADER_BYTES.byteLength;
  for (const obj of headObjects) {
    offsets.push(offset);
    offset += obj.byteLength;
  }
  offsets.push(offset);
  offset += obj5Head.byteLength + streamBytes.byteLength + obj5Tail.byteLength;

  const xrefPos = offset;
  const objCount = headObjects.length + 1;
  let xref = `xref\n0 ${objCount + 1}\n0000000000 65535 f \n`;
  for (let i = 1; i < offsets.length; i++) {
    xref += `${String(offsets[i]).padStart(10, "0")} 00000 n \n`;
  }
  xref += `trailer\n<< /Size ${objCount + 1} /Root 1 0 R >>\nstartxref\n${xrefPos}\n%%EOF\n`;
  const trailerBytes = toLatin1Bytes(xref);

  const out = new Uint8Array(offset + trailerBytes.byteLength);
  let pos = 0;
  out.set(PDF_HEADER_BYTES, pos);
  pos += PDF_HEADER_BYTES.byteLength;
  for (const obj of headObjects) {
    out.set(obj, pos);
    pos += obj.byteLength;
  }
  out.set(obj5Head, pos);
  pos += obj5Head.byteLength;
  out.set(streamBytes, pos);
  pos += streamBytes.byteLength;
  out.set(obj5Tail, pos);
  pos += obj5Tail.byteLength;
  out.set(trailerBytes, pos);

  return out;
}

async function compressDeflateNative(
  data: Uint8Array<ArrayBuffer>,
): Promise<Uint8Array<ArrayBuffer> | null> {
  if (typeof CompressionStream === "undefined") return null;
  try {
    const cs = new CompressionStream("deflate");
    const writer = cs.writable.getWriter();
    const writePromise = writer.write(data).then(() => writer.close());
    const reader = cs.readable.getReader();
    const chunks: Uint8Array[] = [];
    let totalLen = 0;
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      chunks.push(value);
      totalLen += value.byteLength;
    }
    await writePromise;
    const out = new Uint8Array(totalLen);
    let pos = 0;
    for (const chunk of chunks) {
      out.set(chunk, pos);
      pos += chunk.byteLength;
    }
    return out;
  } catch {
    return null;
  }
}

export function renderPDF(
  m: QRMatrix,
  o: QRRenderOptions,
  pdfOpts: PDFExportOptions,
): Uint8Array<ArrayBuffer> {
  const { stream, geometry } = buildVectorPrintStream(
    m,
    o,
    pdfOpts,
    PDF_DIALECT,
    { strip: stripUnsupportedPdfChars, sanitize: sanitizePdfText },
  );
  const rawStream = toLatin1Bytes(stream);
  if (pdfOpts.compressStream) {
    const compressed = pdfOpts.compressStream(rawStream);
    return assemblePDF(compressed, geometry, true);
  }
  return assemblePDF(rawStream, geometry, false);
}

/**
 * Asynchronous PDF 1.4 writer that compresses the content stream with native
 * `CompressionStream("deflate")` (`/Filter /FlateDecode`), falling back cleanly
 * to an uncompressed stream when `CompressionStream` is unavailable.
 */
export async function renderPDFCompressed(
  m: QRMatrix,
  o: QRRenderOptions,
  pdfOpts: VectorPrintOptions,
): Promise<Uint8Array<ArrayBuffer>> {
  const { stream, geometry } = buildVectorPrintStream(
    m,
    o,
    pdfOpts,
    PDF_DIALECT,
    { strip: stripUnsupportedPdfChars, sanitize: sanitizePdfText },
  );
  const rawStream = toLatin1Bytes(stream);
  const compressed = await compressDeflateNative(rawStream);
  return assemblePDF(compressed ?? rawStream, geometry, compressed !== null);
}
