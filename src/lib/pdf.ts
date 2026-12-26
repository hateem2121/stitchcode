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
  MM_TO_PT,
  p,
  toLatin1Bytes,
  type VectorPrintColorSpace,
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

import { sanitizePdfText, stripUnsupportedPdfChars } from "./pdfText";
export { sanitizePdfText, stripUnsupportedPdfChars };

const PDF_DIALECT: VectorPrintDialect = {
  pathPrefix: "",
  emitCaption({ caption, fontPt, textX, textY, inkOp }) {
    return `BT\n${inkOp}\n/F1 ${p(fontPt)} Tf\n${p(textX)} ${p(textY)} Td\n(${caption}) Tj\nET\n`;
  },
  cropMarks: {
    setup: `0 0 0 RG 0.25 w\n`,
    setupCmyk: `0 0 0 1 K 0.25 w\n`,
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
  const { pageW, pageH, originX, trimBottom, trimW, trimTop, bleedPt } = geometry;
  const bleedBox =
    bleedPt > 0
      ? `/BleedBox [${p(originX - bleedPt)} ${p(trimBottom - bleedPt)} ${p(originX + trimW + bleedPt)} ${p(trimTop + bleedPt)}] `
      : "";

  const headObjects: Uint8Array[] = [
    toLatin1Bytes(`1 0 obj\n<< /Type /Catalog /Pages 2 0 R >>\nendobj\n`),
    toLatin1Bytes(`2 0 obj\n<< /Type /Pages /Kids [3 0 R] /Count 1 >>\nendobj\n`),
    toLatin1Bytes(
      `3 0 obj\n<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${p(pageW)} ${p(pageH)}] ` +
        bleedBox +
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

export interface NUpPDFOptions {
  /** Target physical width of each QR label in mm. */
  widthMm: number;
  /** Sheet stock size ("a4" = 210x297mm, "letter" = 215.9x279.4mm). */
  paper?: "a4" | "letter";
  /** Gutter between labels in mm (default 6 mm). */
  gapMm?: number;
  /** Margin around sheet edges in mm (default 12 mm). */
  marginMm?: number;
  /** Color space ("cmyk" recommended for press sheets). */
  colorSpace?: VectorPrintColorSpace;
}

export interface NUpPDFResult {
  bytes: Uint8Array<ArrayBuffer>;
  cols: number;
  rows: number;
  count: number;
}

/**
 * Generates an N-up gang-sheet PDF imposition (A4 or US Letter) repeating a single
 * QR artwork at exact physical millimetre dimensions with guillotine trim ticks.
 */
export async function renderNUpPDF(
  m: QRMatrix,
  o: QRRenderOptions,
  opts: NUpPDFOptions,
): Promise<NUpPDFResult> {
  const paper = opts.paper ?? "a4";
  const pageMmW = paper === "letter" ? 215.9 : 210;
  const pageMmH = paper === "letter" ? 279.4 : 297;
  const marginMm = Math.max(8, opts.marginMm ?? 12);
  const gapMm = Math.max(2, opts.gapMm ?? 6);
  const colorSpace: VectorPrintColorSpace = opts.colorSpace ?? "cmyk";

  const { stream: cellStream, geometry: cellGeo } = buildVectorPrintStream(
    m,
    o,
    { widthMm: opts.widthMm, cropMarks: false, colorSpace },
    PDF_DIALECT,
    { strip: stripUnsupportedPdfChars, sanitize: sanitizePdfText },
  );

  const pageW = pageMmW * MM_TO_PT;
  const pageH = pageMmH * MM_TO_PT;
  const marginPt = marginMm * MM_TO_PT;
  const gapPt = gapMm * MM_TO_PT;
  const headerH = 10 * MM_TO_PT;

  const availW = Math.max(cellGeo.trimW, pageW - marginPt * 2);
  const availH = Math.max(cellGeo.trimH, pageH - marginPt * 2 - headerH);
  const cols = Math.max(1, Math.floor((availW + gapPt) / (cellGeo.trimW + gapPt)));
  const rows = Math.max(1, Math.floor((availH + gapPt) / (cellGeo.trimH + gapPt)));
  const gridW = cols * cellGeo.trimW + (cols - 1) * gapPt;
  const gridH = rows * cellGeo.trimH + (rows - 1) * gapPt;
  const startX = (pageW - gridW) / 2;
  const startTop = pageH - marginPt - headerH - (availH - gridH) / 2;

  const parts: string[] = [];
  // Sheet header metadata
  const inkOp = colorSpace === "cmyk" ? "0 0 0 1 k" : "0 0 0 rg";
  const strokeOp = colorSpace === "cmyk" ? "0 0 0 1 K 0.25 w" : "0 0 0 RG 0.25 w";
  const headerText = sanitizePdfText(
    `RUN STITCHCODE  |  ${cols * rows}-UP (${cols}x${rows})  |  ${Math.round(opts.widthMm)} mm  |  ${paper.toUpperCase()}  |  ${colorSpace === "cmyk" ? "CMYK K-ONLY" : "RGB"}`,
  ).text;
  parts.push(
    `BT\n${inkOp}\n/F1 8 Tf\n${p(marginPt)} ${p(pageH - marginPt - 6)} Td\n(${headerText}) Tj\nET\n`,
  );

  const tick = 2.5 * MM_TO_PT;
  const tickGap = 1 * MM_TO_PT;

  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      const tx = startX + c * (cellGeo.trimW + gapPt);
      const ty = startTop - (r + 1) * cellGeo.trimH - r * gapPt;
      parts.push(`q\n1 0 0 1 ${p(tx)} ${p(ty)} cm\n${cellStream}Q\n`);
      // Corner trim hairlines per tile
      const x0 = tx;
      const x1 = tx + cellGeo.trimW;
      const y0 = ty;
      const y1 = ty + cellGeo.trimH;
      parts.push(
        `${strokeOp}\n` +
          `${p(x0 - tickGap - tick)} ${p(y1)} m ${p(x0 - tickGap)} ${p(y1)} l S\n` +
          `${p(x0)} ${p(y1 + tickGap)} m ${p(x0)} ${p(y1 + tickGap + tick)} l S\n` +
          `${p(x1 + tickGap)} ${p(y1)} m ${p(x1 + tickGap + tick)} ${p(y1)} l S\n` +
          `${p(x1)} ${p(y1 + tickGap)} m ${p(x1)} ${p(y1 + tickGap + tick)} l S\n` +
          `${p(x0 - tickGap - tick)} ${p(y0)} m ${p(x0 - tickGap)} ${p(y0)} l S\n` +
          `${p(x0)} ${p(y0 - tickGap - tick)} m ${p(x0)} ${p(y0 - tickGap)} l S\n` +
          `${p(x1 + tickGap)} ${p(y0)} m ${p(x1 + tickGap + tick)} ${p(y0)} l S\n` +
          `${p(x1)} ${p(y0 - tickGap - tick)} m ${p(x1)} ${p(y0 - tickGap)} l S\n`,
      );
    }
  }

  const rawStream = toLatin1Bytes(parts.join(""));
  const compressed = await compressDeflateNative(rawStream);
  const sheetGeo: VectorPrintPageGeometry = {
    trimW: pageW,
    trimH: pageH,
    s: cellGeo.s,
    bleedPt: 0,
    pageW,
    pageH,
    originX: 0,
    trimBottom: 0,
    trimTop: pageH,
  };
  return {
    bytes: assemblePDF(compressed ?? rawStream, sheetGeo, compressed !== null),
    cols,
    rows,
    count: cols * rows,
  };
}
