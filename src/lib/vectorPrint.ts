/**
 * Shared pure-TypeScript print vector pipeline used by `src/lib/eps.ts` and
 * `src/lib/pdf.ts`.
 *
 * Both exporters emit PDF-compatible path and fill operators (`re`, `m`, `l`,
 * `c`, `h`, `f`, `f*`, `rg`), with `src/lib/eps.ts` aliasing them via `scDict`.
 * Only the three format-specific syntax rules (optional `newpath` prefix,
 * caption font/text emission, and crop-mark stroke operators) vary via
 * {@link VectorPrintDialect}.
 */
import {
  buildDrawPlan,
  computeFrameLayout,
  hexToRgb,
  normalizeCornerRadii,
  SVG_HALFTONE_OVERLAP,
  type CornerRadii,
  type DrawCommand,
  type QRMatrix,
  type QRRenderOptions,
} from "./qr";

export interface VectorPrintOptions {
  /** Target physical trim width in millimetres (clamped to 20–300 mm). */
  widthMm: number;
  /** Draw registration crop marks & 3 mm bleed around the trim box. */
  cropMarks: boolean;
}

export const MM_TO_PT = 72 / 25.4;
export const BLEED_MM = 3;
export const BEZIER_K = 0.55228475;

const MIN_PRINT_WIDTH_MM = 20;
const MAX_PRINT_WIDTH_MM = 300;
const DEFAULT_PRINT_WIDTH_MM = 50;

export const p = (n: number): string => (Math.round(n * 1000) / 1000).toString();

export function rgbOps(hex: string): string {
  const [r, g, b] = hexToRgb(hex);
  return `${p(r / 255)} ${p(g / 255)} ${p(b / 255)}`;
}

/** Encode a Latin-1 string to raw single-byte `Uint8Array`. */
export function toLatin1Bytes(str: string): Uint8Array {
  const bytes = new Uint8Array(str.length);
  for (let i = 0; i < str.length; i++) bytes[i] = str.charCodeAt(i) & 0xff;
  return bytes;
}

/**
 * Clamp physical trim width to 20–300 mm without rounding fractional values,
 * falling back to 50 mm for non-finite inputs.
 */
export function clampVectorPrintWidthMm(widthMm: number): number {
  return Math.max(
    MIN_PRINT_WIDTH_MM,
    Math.min(MAX_PRINT_WIDTH_MM, Number.isFinite(widthMm) ? widthMm : DEFAULT_PRINT_WIDTH_MM),
  );
}

export interface VectorPrintPageGeometry {
  widthMm: number;
  trimW: number;
  trimH: number;
  s: number;
  bleedPt: number;
  markPadPt: number;
  outerPad: number;
  pageW: number;
  pageH: number;
  originX: number;
  trimBottom: number;
  trimTop: number;
}

export function computeVectorPrintGeometry(
  layout: { totalW: number; totalH: number },
  opts: VectorPrintOptions,
): VectorPrintPageGeometry {
  const widthMm = clampVectorPrintWidthMm(opts.widthMm);
  const trimW = widthMm * MM_TO_PT;
  const trimH = trimW * (layout.totalH / layout.totalW);
  const s = trimW / layout.totalW; // pt per module

  const bleedPt = opts.cropMarks ? BLEED_MM * MM_TO_PT : 0;
  const markPadPt = opts.cropMarks ? 6 * MM_TO_PT : 0;
  const outerPad = bleedPt + markPadPt;

  const pageW = trimW + outerPad * 2;
  const pageH = trimH + outerPad * 2;
  const originX = outerPad;
  const trimBottom = outerPad;
  const trimTop = outerPad + trimH;

  return {
    widthMm,
    trimW,
    trimH,
    s,
    bleedPt,
    markPadPt,
    outerPad,
    pageW,
    pageH,
    originX,
    trimBottom,
    trimTop,
  };
}

export function vectorRect(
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

export function vectorRoundedRectPath(
  x: number,
  yTop: number,
  w: number,
  h: number,
  r: number | CornerRadii,
  originX: number,
  trimTop: number,
  s: number,
): string {
  const [tl, tr, br, bl] = normalizeCornerRadii(r, w, h);
  if (tl <= 0 && tr <= 0 && br <= 0 && bl <= 0) {
    return vectorRect(x, yTop, w, h, originX, trimTop, s);
  }
  const x0 = originX + x * s;
  const x1 = originX + (x + w) * s;
  const y1 = trimTop - yTop * s; // top in Y-up coordinates
  const y0 = trimTop - (yTop + h) * s; // bottom in Y-up coordinates
  const rtl = tl * s;
  const rtr = tr * s;
  const rbr = br * s;
  const rbl = bl * s;

  let out = `${p(x0 + rtl)} ${p(y1)} m\n`;
  if (x1 - rtr > x0 + rtl) {
    out += `${p(x1 - rtr)} ${p(y1)} l\n`;
  }
  if (rtr > 0) {
    const c = rtr * BEZIER_K;
    out += `${p(x1 - rtr + c)} ${p(y1)} ${p(x1)} ${p(y1 - rtr + c)} ${p(x1)} ${p(y1 - rtr)} c\n`;
  }
  if (y1 - rtr > y0 + rbr) {
    out += `${p(x1)} ${p(y0 + rbr)} l\n`;
  }
  if (rbr > 0) {
    const c = rbr * BEZIER_K;
    out += `${p(x1)} ${p(y0 + rbr - c)} ${p(x1 - rbr + c)} ${p(y0)} ${p(x1 - rbr)} ${p(y0)} c\n`;
  }
  if (x1 - rbr > x0 + rbl) {
    out += `${p(x0 + rbl)} ${p(y0)} l\n`;
  }
  if (rbl > 0) {
    const c = rbl * BEZIER_K;
    out += `${p(x0 + rbl - c)} ${p(y0)} ${p(x0)} ${p(y0 + rbl - c)} ${p(x0)} ${p(y0 + rbl)} c\n`;
  }
  if (y1 - rtl > y0 + rbl) {
    out += `${p(x0)} ${p(y1 - rtl)} l\n`;
  }
  if (rtl > 0) {
    const c = rtl * BEZIER_K;
    out += `${p(x0)} ${p(y1 - rtl + c)} ${p(x0 + rtl - c)} ${p(y1)} ${p(x0 + rtl)} ${p(y1)} c\n`;
  }
  return `${out}h\n`;
}

export function vectorPolygonPath(
  points: Array<[number, number]>,
  originX: number,
  trimTop: number,
  s: number,
): string {
  if (points.length === 0) return "";
  let out = `${p(originX + points[0][0] * s)} ${p(trimTop - points[0][1] * s)} m\n`;
  for (let i = 1; i < points.length; i++) {
    out += `${p(originX + points[i][0] * s)} ${p(trimTop - points[i][1] * s)} l\n`;
  }
  return `${out}h\n`;
}

export function vectorCirclePath(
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

export function vectorCommandPath(
  cmd: Exclude<DrawCommand, { kind: "evenOddFinder" }>,
  originX: number,
  trimTop: number,
  s: number,
): string {
  if (cmd.kind === "circle") {
    return vectorCirclePath(cmd.cx, cmd.cy, cmd.r, originX, trimTop, s);
  }
  if (cmd.kind === "roundRect") {
    return vectorRoundedRectPath(cmd.x, cmd.y, cmd.w, cmd.h, cmd.rx, originX, trimTop, s);
  }
  if (cmd.kind === "polygon") {
    return vectorPolygonPath(cmd.points, originX, trimTop, s);
  }
  const overlap = cmd.seam === "halftone" ? SVG_HALFTONE_OVERLAP : 0;
  return vectorRect(cmd.x, cmd.y, cmd.w + overlap, cmd.h + overlap, originX, trimTop, s);
}

export function vectorFinderPath(
  cmd: Extract<DrawCommand, { kind: "evenOddFinder" }>,
  originX: number,
  trimTop: number,
  s: number,
): string {
  const g = cmd.gain / 2;
  return (
    vectorRoundedRectPath(cmd.x + g, cmd.y + g, 7 - cmd.gain, 7 - cmd.gain, cmd.rOuter, originX, trimTop, s) +
    vectorRoundedRectPath(cmd.x + 1 - g, cmd.y + 1 - g, 5 + cmd.gain, 5 + cmd.gain, cmd.rInner, originX, trimTop, s)
  );
}

export interface VectorPrintCaptionParams {
  caption: string;
  fontPt: number;
  textX: number;
  textY: number;
  inkRgb: string;
}

export interface VectorPrintDialect {
  /** Optional prefix emitted before filled paths (`"newpath\n"` for EPS, `""` for PDF). */
  pathPrefix: string;
  /** Format-specific caption font setup and text emission. */
  emitCaption(params: VectorPrintCaptionParams): string;
  /** Format-specific crop-mark stroke setup and per-segment operator syntax. */
  cropMarks: {
    setup: string;
    linePrefix: string;
    strokeOp: string;
  };
}

export interface VectorPrintCaptionSanitizer {
  strip(raw: string): string;
  sanitize(raw: string): { text: string; charCount: number };
}

export interface VectorPrintStreamResult {
  stream: string;
  geometry: VectorPrintPageGeometry;
  hasFrame: boolean;
}

export function buildVectorPrintStream(
  m: QRMatrix,
  o: QRRenderOptions,
  opts: VectorPrintOptions,
  dialect: VectorPrintDialect,
  sanitizer: VectorPrintCaptionSanitizer,
): VectorPrintStreamResult {
  const plan = buildDrawPlan(m, o);
  const { layout } = plan;
  const geometry = computeVectorPrintGeometry(layout, opts);
  const { trimW, trimH, s, bleedPt, originX, trimBottom, trimTop } = geometry;

  const frame = computeFrameLayout(o, layout, sanitizer.strip);

  let stream = "";
  let batchFill: string | null = null;
  let batchRule: "f" | "f*" | null = null;
  let batchOps: string[] = [];

  const flushBatch = () => {
    if (batchOps.length > 0 && batchFill !== null && batchRule !== null) {
      stream += `${rgbOps(batchFill)} rg\n${dialect.pathPrefix}${batchOps.join("")}${batchRule}\n`;
      batchOps = [];
      batchFill = null;
      batchRule = null;
    }
  };

  /* 1. QR draw plan (background with optional bleed, modules, finders, logo) */
  for (const cmd of plan.commands) {
    if (cmd.kind === "rect" && cmd.seam === "background") {
      flushBatch();
      stream += `${rgbOps(cmd.fill)} rg\n${dialect.pathPrefix}`;
      stream += `${p(originX - bleedPt)} ${p(trimBottom - bleedPt)} ${p(trimW + bleedPt * 2)} ${p(trimH + bleedPt * 2)} re f\n`;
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
        ? vectorFinderPath(cmd, originX, trimTop, s)
        : vectorCommandPath(cmd, originX, trimTop, s),
    );
  }
  flushBatch();

  /* 2. Optional CTA frame & Helvetica-Bold caption */
  if (frame) {
    const { text: caption, charCount } = sanitizer.sanitize(frame.caption);

    stream += `${rgbOps(frame.fill)} rg\n${dialect.pathPrefix}`;
    if (frame.style === "box") {
      stream +=
        vectorRoundedRectPath(
          frame.outer.x,
          frame.outer.y,
          frame.outer.w,
          frame.outer.h,
          frame.cornerRadius,
          originX,
          trimTop,
          s,
        ) +
        vectorRect(frame.cutout.x, frame.cutout.y, frame.cutout.w, frame.cutout.h, originX, trimTop, s) +
        `f*\n`;
    } else {
      stream +=
        vectorRoundedRectPath(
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
    // Approximate centered X using Helvetica-Bold average character width (~0.62 em)
    const estWidth = visibleLen * fontPt * frame.charWidthRatio;
    const textX = originX + Math.max(2, (trimW - estWidth) / 2);
    const barCenterY = trimTop - (frame.bar.y + frame.bar.h * 0.5) * s;
    const textY = barCenterY - fontPt * 0.34;

    stream += dialect.emitCaption({
      caption,
      fontPt,
      textX,
      textY,
      inkRgb: rgbOps(frame.ink),
    });
  }

  /* 3. Registration crop marks (8 hairline strokes strictly outside bleed) */
  if (opts.cropMarks) {
    const gap = bleedPt + 1.5 * MM_TO_PT;
    const len = 4 * MM_TO_PT;
    const xL = originX;
    const xR = originX + trimW;
    const yB = trimBottom;
    const yT = trimTop;
    const { setup, linePrefix, strokeOp } = dialect.cropMarks;
    const mark = (x1: number, y1: number, x2: number, y2: number) =>
      `${linePrefix}${p(x1)} ${p(y1)} m ${p(x2)} ${p(y2)} l ${strokeOp}\n`;

    stream += setup;
    // Top-left
    stream += mark(xL - gap - len, yT, xL - gap, yT);
    stream += mark(xL, yT + gap, xL, yT + gap + len);
    // Top-right
    stream += mark(xR + gap, yT, xR + gap + len, yT);
    stream += mark(xR, yT + gap, xR, yT + gap + len);
    // Bottom-left
    stream += mark(xL - gap - len, yB, xL - gap, yB);
    stream += mark(xL, yB - gap - len, xL, yB - gap);
    // Bottom-right
    stream += mark(xR + gap, yB, xR + gap + len, yB);
    stream += mark(xR, yB - gap - len, xR, yB - gap);
  }

  return { stream, geometry, hasFrame: frame !== null };
}
