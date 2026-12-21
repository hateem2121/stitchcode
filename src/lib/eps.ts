/**
 * Pure-TypeScript, zero-dependency vector EPS 3.0 writer for print-shop & RIP exports.
 *
 * Mirrors `renderPDF` in `src/lib/pdf.ts` using the shared `buildDrawPlan` and
 * `computeFrameLayout` geometry from `src/lib/qr.ts`:
 * - Standard `%!PS-Adobe-3.0 EPSF-3.0` header with integer `%%BoundingBox` and
 *   floating-point `%%HiResBoundingBox` in PostScript points (1 mm = 72 / 25.4 pt)
 * - Optional 3 mm bleed + 8 hairline registration crop marks
 * - RGB color fills, merged module runs, circular and rounded dots, even-odd
 *   hollow finder rings (`eofill`), Stitch/Inlay logo layers, ISO/IEC 15415:2024
 *   dot-gain inset, and optional CTA frame with ISOLatin1-encoded Helvetica-Bold
 *   captions sanitized via `sanitizePdfText`.
 */
import type { QRMatrix, QRRenderOptions } from "./qr";
import { sanitizePdfText, stripUnsupportedPdfChars } from "./pdf";
import {
  buildVectorPrintStream,
  p,
  toLatin1Bytes,
  type VectorPrintDialect,
  type VectorPrintOptions,
} from "./vectorPrint";

export type EPSExportOptions = VectorPrintOptions;

const EPS_DIALECT: VectorPrintDialect = {
  pathPrefix: "newpath\n",
  emitCaption({ caption, fontPt, textX, textY, inkRgb }) {
    return (
      `/Helvetica-Bold findfont\n` +
      `dup length dict begin\n` +
      `  { 1 index /FID ne { def } { pop pop } ifelse } forall\n` +
      `  /Encoding ISOLatin1Encoding def\n` +
      `  currentdict\n` +
      `end\n` +
      `/Helvetica-Bold-Latin1 exch definefont pop\n` +
      `/Helvetica-Bold-Latin1 findfont ${p(fontPt)} scalefont setfont\n` +
      `${inkRgb} rg\n` +
      `${p(textX)} ${p(textY)} m (${caption}) show\n`
    );
  },
  cropMarks: {
    setup: `0 0 0 rg 0.25 setlinewidth\n`,
    linePrefix: `newpath `,
    strokeOp: `stroke`,
  },
};

export function renderEPS(
  m: QRMatrix,
  o: QRRenderOptions,
  epsOpts: EPSExportOptions,
): Uint8Array<ArrayBuffer> {
  const { stream: body, geometry, hasFrame } = buildVectorPrintStream(
    m,
    o,
    epsOpts,
    EPS_DIALECT,
    { strip: stripUnsupportedPdfChars, sanitize: sanitizePdfText },
  );

  const { pageW, pageH } = geometry;
  const bboxW = Math.ceil(pageW);
  const bboxH = Math.ceil(pageH);
  const fontResource = hasFrame ? `%%DocumentNeededResources: font Helvetica-Bold\n` : "";

  const eps =
    `%!PS-Adobe-3.0 EPSF-3.0\n` +
    `%%Creator: StitchCode QR Studio\n` +
    `%%Title: StitchCode QR Code\n` +
    `%%BoundingBox: 0 0 ${bboxW} ${bboxH}\n` +
    `%%HiResBoundingBox: 0 0 ${p(pageW)} ${p(pageH)}\n` +
    `%%LanguageLevel: 2\n` +
    fontResource +
    `%%EndComments\n` +
    `%%BeginProlog\n` +
    `/scDict 10 dict def\n` +
    `scDict begin\n` +
    `/re { 4 2 roll moveto 1 index 0 rlineto 0 exch rlineto neg 0 rlineto closepath } bind def\n` +
    `/m { moveto } bind def\n` +
    `/l { lineto } bind def\n` +
    `/c { curveto } bind def\n` +
    `/h { closepath } bind def\n` +
    `/f { fill } bind def\n` +
    `/f* { eofill } bind def\n` +
    `/rg { setrgbcolor } bind def\n` +
    `end\n` +
    `%%EndProlog\n` +
    `gsave\n` +
    `scDict begin\n` +
    body +
    `end\n` +
    `grestore\n` +
    `%%Trailer\n` +
    `%%EOF\n`;

  return toLatin1Bytes(eps);
}
