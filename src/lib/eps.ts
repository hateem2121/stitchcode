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
import {
  buildDrawPlan,
  computeFrameLayout,
  hexToRgb,
  SVG_HALFTONE_OVERLAP,
  type DrawCommand,
  type QRMatrix,
  type QRRenderOptions,
} from "./qr";
import { sanitizePdfText, stripUnsupportedPdfChars } from "./pdf";

export interface EPSExportOptions {
  /** Target physical trim width in millimetres (clamped to 20–300 mm). */
  widthMm: number;
  /** Draw registration crop marks & 3 mm bleed around the trim box. */
  cropMarks: boolean;
}

const MM_TO_PT = 72 / 25.4;
const BLEED_MM = 3;
const BEZIER_K = 0.55228475;

const p = (n: number) => (Math.round(n * 1000) / 1000).toString();

function rgbOps(hex: string): string {
  const [r, g, b] = hexToRgb(hex);
  return `${p(r / 255)} ${p(g / 255)} ${p(b / 255)}`;
}

function epsRect(
  x: number,
  yTop: number,
  w: number,
  h: number,
  originX: number,
  trimTop: number,
  s: number,
): string {
  const px = originX + x * s;
  const py = trimTop - (yTop + h) * s;
  return `${p(px)} ${p(py)} ${p(w * s)} ${p(h * s)} re\n`;
}

function epsRoundedRectPath(
  x: number,
  yTop: number,
  w: number,
  h: number,
  r: number,
  originX: number,
  trimTop: number,
  s: number,
): string {
  const rad = Math.min(r, w / 2, h / 2);
  if (rad <= 0) return epsRect(x, yTop, w, h, originX, trimTop, s);
  const x0 = originX + x * s;
  const x1 = originX + (x + w) * s;
  const y1 = trimTop - yTop * s; // top in PostScript Y-up coordinates
  const y0 = trimTop - (yTop + h) * s; // bottom in PostScript Y-up coordinates
  const rr = rad * s;
  const c = rr * BEZIER_K;
  return (
    `${p(x0 + rr)} ${p(y1)} m\n` +
    `${p(x1 - rr)} ${p(y1)} l\n` +
    `${p(x1 - rr + c)} ${p(y1)} ${p(x1)} ${p(y1 - rr + c)} ${p(x1)} ${p(y1 - rr)} c\n` +
    `${p(x1)} ${p(y0 + rr)} l\n` +
    `${p(x1)} ${p(y0 + rr - c)} ${p(x1 - rr + c)} ${p(y0)} ${p(x1 - rr)} ${p(y0)} c\n` +
    `${p(x0 + rr)} ${p(y0)} l\n` +
    `${p(x0 + rr - c)} ${p(y0)} ${p(x0)} ${p(y0 + rr - c)} ${p(x0)} ${p(y0 + rr)} c\n` +
    `${p(x0)} ${p(y1 - rr)} l\n` +
    `${p(x0)} ${p(y1 - rr + c)} ${p(x0 + rr - c)} ${p(y1)} ${p(x0 + rr)} ${p(y1)} c\n` +
    `h\n`
  );
}

function epsCirclePath(
  cx: number,
  cyTop: number,
  r: number,
  originX: number,
  trimTop: number,
  s: number,
): string {
  const x = originX + cx * s;
  const y = trimTop - cyTop * s;
  const rr = r * s;
  const c = rr * BEZIER_K;
  return (
    `${p(x + rr)} ${p(y)} m\n` +
    `${p(x + rr)} ${p(y + c)} ${p(x + c)} ${p(y + rr)} ${p(x)} ${p(y + rr)} c\n` +
    `${p(x - c)} ${p(y + rr)} ${p(x - rr)} ${p(y + c)} ${p(x - rr)} ${p(y)} c\n` +
    `${p(x - rr)} ${p(y - c)} ${p(x - c)} ${p(y - rr)} ${p(x)} ${p(y - rr)} c\n` +
    `${p(x + c)} ${p(y - rr)} ${p(x + rr)} ${p(y - c)} ${p(x + rr)} ${p(y)} c\n` +
    `h\n`
  );
}

function epsCommandPath(
  cmd: Exclude<DrawCommand, { kind: "evenOddFinder" }>,
  originX: number,
  trimTop: number,
  s: number,
): string {
  if (cmd.kind === "circle") {
    return epsCirclePath(cmd.cx, cmd.cy, cmd.r, originX, trimTop, s);
  }
  if (cmd.kind === "roundRect") {
    return epsRoundedRectPath(cmd.x, cmd.y, cmd.w, cmd.h, cmd.rx, originX, trimTop, s);
  }
  const overlap = cmd.seam === "halftone" ? SVG_HALFTONE_OVERLAP : 0;
  return epsRect(cmd.x, cmd.y, cmd.w + overlap, cmd.h + overlap, originX, trimTop, s);
}

function epsFinderPath(
  cmd: Extract<DrawCommand, { kind: "evenOddFinder" }>,
  originX: number,
  trimTop: number,
  s: number,
): string {
  const g = cmd.gain / 2;
  return (
    epsRoundedRectPath(cmd.x + g, cmd.y + g, 7 - cmd.gain, 7 - cmd.gain, cmd.rOuter, originX, trimTop, s) +
    epsRoundedRectPath(cmd.x + 1 - g, cmd.y + 1 - g, 5 + cmd.gain, 5 + cmd.gain, cmd.rInner, originX, trimTop, s) +
    epsRoundedRectPath(cmd.x + 2 + g, cmd.y + 2 + g, 3 - cmd.gain, 3 - cmd.gain, cmd.rCore, originX, trimTop, s)
  );
}

/** Encode a Latin-1 string to raw single-byte `Uint8Array`. */
function toLatin1Bytes(str: string): Uint8Array {
  const bytes = new Uint8Array(str.length);
  for (let i = 0; i < str.length; i++) bytes[i] = str.charCodeAt(i) & 0xff;
  return bytes;
}

export function renderEPS(
  m: QRMatrix,
  o: QRRenderOptions,
  epsOpts: EPSExportOptions,
): Uint8Array {
  const widthMm = Math.max(20, Math.min(300, Number.isFinite(epsOpts.widthMm) ? epsOpts.widthMm : 50));
  const plan = buildDrawPlan(m, o);
  const { layout } = plan;
  const trimW = widthMm * MM_TO_PT;
  const trimH = trimW * (layout.totalH / layout.totalW);
  const s = trimW / layout.totalW; // pt per module

  const bleedPt = epsOpts.cropMarks ? BLEED_MM * MM_TO_PT : 0;
  const markPadPt = epsOpts.cropMarks ? 6 * MM_TO_PT : 0;
  const outerPad = bleedPt + markPadPt;

  const pageW = trimW + outerPad * 2;
  const pageH = trimH + outerPad * 2;
  const originX = outerPad;
  const trimBottom = outerPad;
  const trimTop = outerPad + trimH;

  const frame = computeFrameLayout(o, layout, stripUnsupportedPdfChars);

  let body = "";
  let batchFill: string | null = null;
  let batchRule: "f" | "f*" | null = null;
  let batchOps: string[] = [];

  const flushBatch = () => {
    if (batchOps.length > 0 && batchFill !== null && batchRule !== null) {
      body += `${rgbOps(batchFill)} rg\nnewpath\n${batchOps.join("")}${batchRule}\n`;
      batchOps = [];
      batchFill = null;
      batchRule = null;
    }
  };

  /* 1. QR draw plan (background with optional bleed, modules, finders, logo) */
  for (const cmd of plan.commands) {
    if (cmd.kind === "rect" && cmd.seam === "background") {
      flushBatch();
      body += `${rgbOps(cmd.fill)} rg\nnewpath\n`;
      body += `${p(originX - bleedPt)} ${p(trimBottom - bleedPt)} ${p(trimW + bleedPt * 2)} ${p(trimH + bleedPt * 2)} re f\n`;
      continue;
    }
    const rule: "f" | "f*" = cmd.kind === "evenOddFinder" ? "f*" : "f";
    if (batchFill !== cmd.fill || batchRule !== rule) {
      flushBatch();
      batchFill = cmd.fill;
      batchRule = rule;
    }
    batchOps.push(
      cmd.kind === "evenOddFinder"
        ? epsFinderPath(cmd, originX, trimTop, s)
        : epsCommandPath(cmd, originX, trimTop, s),
    );
  }
  flushBatch();

  /* 2. Optional CTA frame & ISOLatin1 Helvetica-Bold caption */
  if (frame) {
    const { text: caption, charCount } = sanitizePdfText(frame.caption);

    body += `${rgbOps(frame.fill)} rg\nnewpath\n`;
    if (frame.style === "box") {
      body +=
        epsRoundedRectPath(
          frame.outer.x,
          frame.outer.y,
          frame.outer.w,
          frame.outer.h,
          frame.cornerRadius,
          originX,
          trimTop,
          s,
        ) +
        epsRect(frame.cutout.x, frame.cutout.y, frame.cutout.w, frame.cutout.h, originX, trimTop, s) +
        `f*\n`;
    } else {
      body +=
        epsRoundedRectPath(
          frame.bar.x,
          frame.bar.y,
          frame.bar.w,
          frame.bar.h,
          frame.cornerRadius,
          originX,
          trimTop,
          s,
        ) + `f\n`;
    }

    const visibleLen = Math.max(1, charCount);
    const fontPt = Math.max(1, frame.fontModules * s);
    const estWidth = visibleLen * fontPt * frame.charWidthRatio;
    const textX = originX + Math.max(2, (trimW - estWidth) / 2);
    const barCenterY = trimTop - (frame.bar.y + frame.bar.h * 0.5) * s;
    const textY = barCenterY - fontPt * 0.34;

    body +=
      `/Helvetica-Bold findfont\n` +
      `dup length dict begin\n` +
      `  { 1 index /FID ne { def } { pop pop } ifelse } forall\n` +
      `  /Encoding ISOLatin1Encoding def\n` +
      `  currentdict\n` +
      `end\n` +
      `/Helvetica-Bold-Latin1 exch definefont pop\n` +
      `/Helvetica-Bold-Latin1 findfont ${p(fontPt)} scalefont setfont\n` +
      `${rgbOps(frame.ink)} rg\n` +
      `${p(textX)} ${p(textY)} m (${caption}) show\n`;
  }

  /* 3. Registration crop marks (8 hairline strokes strictly outside bleed) */
  if (epsOpts.cropMarks) {
    const gap = bleedPt + 1.5 * MM_TO_PT;
    const len = 4 * MM_TO_PT;
    const xL = originX;
    const xR = originX + trimW;
    const yB = trimBottom;
    const yT = trimTop;
    body += `0 0 0 rg 0.25 setlinewidth\n`;
    // Top-left
    body += `newpath ${p(xL - gap - len)} ${p(yT)} m ${p(xL - gap)} ${p(yT)} l stroke\n`;
    body += `newpath ${p(xL)} ${p(yT + gap)} m ${p(xL)} ${p(yT + gap + len)} l stroke\n`;
    // Top-right
    body += `newpath ${p(xR + gap)} ${p(yT)} m ${p(xR + gap + len)} ${p(yT)} l stroke\n`;
    body += `newpath ${p(xR)} ${p(yT + gap)} m ${p(xR)} ${p(yT + gap + len)} l stroke\n`;
    // Bottom-left
    body += `newpath ${p(xL - gap - len)} ${p(yB)} m ${p(xL - gap)} ${p(yB)} l stroke\n`;
    body += `newpath ${p(xL)} ${p(yB - gap - len)} m ${p(xL)} ${p(yB - gap)} l stroke\n`;
    // Bottom-right
    body += `newpath ${p(xR + gap)} ${p(yB)} m ${p(xR + gap + len)} ${p(yB)} l stroke\n`;
    body += `newpath ${p(xR)} ${p(yB - gap - len)} m ${p(xR)} ${p(yB - gap)} l stroke\n`;
  }

  const bboxW = Math.ceil(pageW);
  const bboxH = Math.ceil(pageH);
  const fontResource = frame ? `%%DocumentNeededResources: font Helvetica-Bold\n` : "";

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
