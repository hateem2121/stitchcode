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
import { sanitizePdfText, stripUnsupportedPdfChars } from "./pdfText";
import {
  buildVectorPrintStream,
  p,
  toLatin1Bytes,
  vectorRect,
  type VectorPrintDialect,
  type VectorPrintOptions,
} from "./vectorPrint";

export type EPSExportOptions = VectorPrintOptions;

const EPS_DIALECT: VectorPrintDialect = {
  pathPrefix: "newpath\n",
  emitCircle(cx, cyTop, r, originX, trimTop, s) {
    const x = originX + cx * s;
    const y = trimTop - cyTop * s;
    const rr = r * s;
    return `${p(x)} ${p(y)} ${p(rr)} ci\n`;
  },
  emitRoundedRect(x, yTop, w, h, r, originX, trimTop, s) {
    const rad = Math.min(r, w / 2, h / 2);
    if (rad <= 0) return vectorRect(x, yTop, w, h, originX, trimTop, s);
    const px = originX + x * s;
    const py = trimTop - (yTop + h) * s;
    return `${p(px)} ${p(py)} ${p(w * s)} ${p(h * s)} ${p(rad * s)} rr\n`;
  },
  emitCaption({ caption, fontPt, textX, textY, inkOp }) {
    return (
      `/Helvetica-Bold findfont\n` +
      `dup length dict begin\n` +
      `  { 1 index /FID ne { def } { pop pop } ifelse } forall\n` +
      `  /Encoding ISOLatin1Encoding def\n` +
      `  currentdict\n` +
      `end\n` +
      `/Helvetica-Bold-Latin1 exch definefont pop\n` +
      `/Helvetica-Bold-Latin1 findfont ${p(fontPt)} scalefont setfont\n` +
      `${inkOp}\n` +
      `${p(textX)} ${p(textY)} m (${caption}) show\n`
    );
  },
  cropMarks: {
    setup: `0 0 0 rg 0.25 setlinewidth\n`,
    setupCmyk: `0 0 0 1 k 0.25 setlinewidth\n`,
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
    `/scDict 16 dict def\n` +
    `scDict begin\n` +
    `/re { 4 2 roll moveto 1 index 0 rlineto 0 exch rlineto neg 0 rlineto closepath } bind def\n` +
    `/ci { 2 index 1 index add 2 index moveto 0 360 arc closepath } bind def\n` +
    `/rr { /_r exch def 2 index add /_y1 exch def 2 index add /_x1 exch def /_y exch def /_x exch def _x _r add _y moveto _x1 _y _x1 _y1 _r arct _x1 _y1 _x _y1 _r arct _x _y1 _x _y _r arct _x _y _x1 _y _r arct closepath } bind def\n` +
    `/m { moveto } bind def\n` +
    `/l { lineto } bind def\n` +
    `/c { curveto } bind def\n` +
    `/h { closepath } bind def\n` +
    `/f { fill } bind def\n` +
    `/f* { eofill } bind def\n` +
    `/rg { setrgbcolor } bind def\n` +
    `/k { setcmykcolor } bind def\n` +
    `end\n` +
    `%%EndProlog\n` +
    `/scSave save def\n` +
    `gsave\n` +
    `scDict begin\n` +
    body +
    `end\n` +
    `grestore\n` +
    `scSave restore\n` +
    `%%Trailer\n` +
    `%%EOF\n`;

  return toLatin1Bytes(eps);
}
