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
  SVG_HALFTONE_OVERLAP,
  type DrawCommand,
  type QRMatrix,
  type QRRenderOptions,
} from "./qr";

export type VectorPrintColorSpace = "rgb" | "cmyk";

export interface VectorPrintOptions {
  /** Target physical trim width in millimetres (clamped to 20–300 mm). */
  widthMm: number;
  /** Draw registration crop marks & 3 mm bleed around the trim box. */
  cropMarks: boolean;
  /** Color space for fills and strokes ("rgb" default; "cmyk" emits crisp K-only black 0 0 0 1 k). */
  colorSpace?: VectorPrintColorSpace;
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

/**
 * Converts hex sRGB to press-safe DeviceCMYK operators.
 * Neutral dark inks (e.g. #000000, #1c1c1a) emit pure K-only black (`0 0 0 1`)
 * so commercial presses never print fuzzy 4-plate registration halos.
 */
export function cmykOps(hex: string): string {
  const [r255, g255, b255] = hexToRgb(hex);
  const max255 = Math.max(r255, g255, b255);
  const min255 = Math.min(r255, g255, b255);
  if (min255 >= 253) return "0 0 0 0";
  if (max255 <= 30 && max255 - min255 <= 8) return "0 0 0 1";
  if (max255 - min255 <= 4) return `0 0 0 ${p(1 - max255 / 255)}`;
  const r = r255 / 255;
  const g = g255 / 255;
  const b = b255 / 255;
  const k = 1 - Math.max(r, g, b);
  if (k >= 0.999) return "0 0 0 1";
  const c = (1 - r - k) / (1 - k);
  const m = (1 - g - k) / (1 - k);
  const y = (1 - b - k) / (1 - k);
  return `${p(c)} ${p(m)} ${p(y)} ${p(k)}`;
}

export function fillColorOp(hex: string, colorSpace: VectorPrintColorSpace = "rgb"): string {
  return colorSpace === "cmyk" ? `${cmykOps(hex)} k` : `${rgbOps(hex)} rg`;
}

/** Proportional Helvetica-Bold character width in ems for accurate caption centering. */
export function estimateHelveticaBoldWidthEm(text: string): number {
  let width = 0;
  for (const ch of text) {
    if ("ilI1.,!|:;'` ".includes(ch)) width += 0.29;
    else if ("jftfr()[]{}-".includes(ch)) width += 0.36;
    else if ("WMm@%&".includes(ch)) width += 0.94;
    else if (ch >= "A" && ch <= "Z") width += 0.71;
    else if (ch >= "0" && ch <= "9") width += 0.56;
    else width += 0.58;
  }
  return Math.max(0.62, width);
}

const utf8Encoder = new TextEncoder();

/** Encode a Latin-1 string to raw single-byte `Uint8Array`. */
export function toLatin1Bytes(str: string): Uint8Array<ArrayBuffer> {
  const encoded = utf8Encoder.encode(str);
  if (encoded.length === str.length) return encoded as Uint8Array<ArrayBuffer>;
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
  trimW: number;
  trimH: number;
  s: number;
  bleedPt: number;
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
    trimW,
    trimH,
    s,
    bleedPt,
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
  r: number,
  originX: number,
  trimTop: number,
  s: number,
): string {
  const rad = Math.min(r, w / 2, h / 2);
  if (rad <= 0) return vectorRect(x, yTop, w, h, originX, trimTop, s);
  const x0 = originX + x * s;
  const x1 = originX + (x + w) * s;
  const y1 = trimTop - yTop * s; // top in Y-up coordinates
  const y0 = trimTop - (yTop + h) * s; // bottom in Y-up coordinates
  const rr = rad * s;
  const c = rr * BEZIER_K;
  const sx0 = p(x0);
  const sx1 = p(x1);
  const sy0 = p(y0);
  const sy1 = p(y1);
  const sx0r = p(x0 + rr);
  const sx1r = p(x1 - rr);
  const sy0r = p(y0 + rr);
  const sy1r = p(y1 - rr);
  const sx0c = p(x0 + rr - c);
  const sx1c = p(x1 - rr + c);
  const sy0c = p(y0 + rr - c);
  const sy1c = p(y1 - rr + c);
  return (
    `${sx0r} ${sy1} m\n` +
    `${sx1r} ${sy1} l\n` +
    `${sx1c} ${sy1} ${sx1} ${sy1c} ${sx1} ${sy1r} c\n` +
    `${sx1} ${sy0r} l\n` +
    `${sx1} ${sy0c} ${sx1c} ${sy0} ${sx1r} ${sy0} c\n` +
    `${sx0r} ${sy0} l\n` +
    `${sx0c} ${sy0} ${sx0} ${sy0c} ${sx0} ${sy0r} c\n` +
    `${sx0} ${sy1r} l\n` +
    `${sx0} ${sy1c} ${sx0c} ${sy1} ${sx0r} ${sy1} c\n` +
    `h\n`
  );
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
  const sx = p(x);
  const sy = p(y);
  const sxpr = p(x + rr);
  const sxmr = p(x - rr);
  const sypr = p(y + rr);
  const symr = p(y - rr);
  const sxpc = p(x + c);
  const sxmc = p(x - c);
  const sypc = p(y + c);
  const symc = p(y - c);
  return (
    `${sxpr} ${sy} m\n` +
    `${sxpr} ${sypc} ${sxpc} ${sypr} ${sx} ${sypr} c\n` +
    `${sxmc} ${sypr} ${sxmr} ${sypc} ${sxmr} ${sy} c\n` +
    `${sxmr} ${symc} ${sxmc} ${symr} ${sx} ${symr} c\n` +
    `${sxpc} ${symr} ${sxpr} ${symc} ${sxpr} ${sy} c\n` +
    `h\n`
  );
}

export function vectorCommandPath(
  cmd: Exclude<DrawCommand, { kind: "evenOddFinder" }>,
  originX: number,
  trimTop: number,
  s: number,
  dialect?: Pick<VectorPrintDialect, "emitCircle" | "emitRoundedRect">,
): string {
  if (cmd.kind === "circle") {
    const emit = dialect?.emitCircle ?? vectorCirclePath;
    return emit(cmd.cx, cmd.cy, cmd.r, originX, trimTop, s);
  }
  if (cmd.kind === "roundRect") {
    const emit = dialect?.emitRoundedRect ?? vectorRoundedRectPath;
    return emit(cmd.x, cmd.y, cmd.w, cmd.h, cmd.rx, originX, trimTop, s);
  }
  const overlap = cmd.seam === "halftone" ? SVG_HALFTONE_OVERLAP : 0;
  return vectorRect(cmd.x, cmd.y, cmd.w + overlap, cmd.h + overlap, originX, trimTop, s);
}

export function vectorFinderPath(
  cmd: Extract<DrawCommand, { kind: "evenOddFinder" }>,
  originX: number,
  trimTop: number,
  s: number,
  dialect?: Pick<VectorPrintDialect, "emitRoundedRect">,
): string {
  const emit = dialect?.emitRoundedRect ?? vectorRoundedRectPath;
  const g = cmd.gain / 2;
  return (
    emit(cmd.x + g, cmd.y + g, 7 - cmd.gain, 7 - cmd.gain, cmd.rOuter, originX, trimTop, s) +
    emit(cmd.x + 1 - g, cmd.y + 1 - g, 5 + cmd.gain, 5 + cmd.gain, cmd.rInner, originX, trimTop, s) +
    emit(cmd.x + 2 + g, cmd.y + 2 + g, 3 - cmd.gain, 3 - cmd.gain, cmd.rCore, originX, trimTop, s)
  );
}

export interface VectorPrintCaptionParams {
  caption: string;
  fontPt: number;
  textX: number;
  textY: number;
  inkOp: string;
}

export interface VectorPrintDialect {
  /** Optional prefix emitted before filled paths (`"newpath\n"` for EPS, `""` for PDF). */
  pathPrefix: string;
  /** Optional dialect-specific circle subpath emitter (defaults to cubic Bézier path). */
  emitCircle?: (
    cx: number,
    cyTop: number,
    r: number,
    originX: number,
    trimTop: number,
    s: number,
  ) => string;
  /** Optional dialect-specific rounded-rectangle subpath emitter (defaults to cubic Bézier path). */
  emitRoundedRect?: (
    x: number,
    yTop: number,
    w: number,
    h: number,
    r: number,
    originX: number,
    trimTop: number,
    s: number,
  ) => string;
  /** Format-specific caption font setup and text emission. */
  emitCaption(params: VectorPrintCaptionParams): string;
  /** Format-specific crop-mark stroke setup and per-segment operator syntax. */
  cropMarks: {
    setup: string;
    setupCmyk?: string;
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
  const colorSpace: VectorPrintColorSpace = opts.colorSpace ?? "rgb";

  const frame = computeFrameLayout(o, layout, sanitizer.strip);
  const emitRoundedRect = dialect.emitRoundedRect ?? vectorRoundedRectPath;

  const parts: string[] = [];
  let batchFill: string | null = null;
  let batchRule: "f" | "f*" | null = null;

  const flushBatch = () => {
    if (batchRule !== null) {
      parts.push(`${batchRule}\n`);
      batchFill = null;
      batchRule = null;
    }
  };

  /* 1. QR draw plan (background with optional bleed, modules, finders, logo) */
  for (const cmd of plan.commands) {
    if (cmd.kind === "rect" && cmd.seam === "background") {
      flushBatch();
      parts.push(
        `${fillColorOp(cmd.fill, colorSpace)}\n${dialect.pathPrefix}` +
          `${p(originX - bleedPt)} ${p(trimBottom - bleedPt)} ${p(trimW + bleedPt * 2)} ${p(trimH + bleedPt * 2)} re f\n`,
      );
      continue;
    }
    const rule: "f" | "f*" = cmd.kind === "evenOddFinder" ? "f*" : "f";
    if (batchFill !== cmd.fill || batchRule !== rule) {
      flushBatch();
      batchFill = cmd.fill;
      batchRule = rule;
      parts.push(`${fillColorOp(cmd.fill, colorSpace)}\n${dialect.pathPrefix}`);
    }
    parts.push(
      cmd.kind === "evenOddFinder"
        ? vectorFinderPath(cmd, originX, trimTop, s, dialect)
        : vectorCommandPath(cmd, originX, trimTop, s, dialect),
    );
  }
  flushBatch();

  /* 2. Optional CTA frame & Helvetica-Bold caption */
  if (frame) {
    const { text: caption } = sanitizer.sanitize(frame.caption);

    parts.push(`${fillColorOp(frame.fill, colorSpace)}\n${dialect.pathPrefix}`);
    if (frame.style === "box") {
      if (bleedPt > 0) {
        // Extend box outer edge across 3mm bleed so guillotine cutting leaves zero white slivers
        const bleedMod = bleedPt / s;
        parts.push(
          vectorRect(
            frame.outer.x - bleedMod,
            frame.outer.y - bleedMod,
            frame.outer.w + bleedMod * 2,
            frame.outer.h + bleedMod * 2,
            originX,
            trimTop,
            s,
          ),
          vectorRect(frame.cutout.x, frame.cutout.y, frame.cutout.w, frame.cutout.h, originX, trimTop, s),
          `f*\n`,
        );
      } else {
        parts.push(
          emitRoundedRect(
            frame.outer.x,
            frame.outer.y,
            frame.outer.w,
            frame.outer.h,
            frame.cornerRadius,
            originX,
            trimTop,
            s,
          ),
          vectorRect(frame.cutout.x, frame.cutout.y, frame.cutout.w, frame.cutout.h, originX, trimTop, s),
          `f*\n`,
        );
      }
    } else {
      parts.push(
        emitRoundedRect(
          frame.bar.x,
          frame.bar.y,
          frame.bar.w,
          frame.bar.h,
          frame.cornerRadius,
          originX,
          trimTop,
          s,
        ),
        `f\n`,
      );
    }

    const fontPt = Math.max(1, frame.fontModules * s);
    // Proportional Helvetica-Bold width for accurate visual centering
    const estWidth = estimateHelveticaBoldWidthEm(frame.caption) * fontPt;
    const textX = originX + Math.max(2, (trimW - estWidth) / 2);
    const barCenterY = trimTop - (frame.bar.y + frame.bar.h * 0.5) * s;
    const textY = barCenterY - fontPt * 0.34;

    parts.push(
      dialect.emitCaption({
        caption,
        fontPt,
        textX,
        textY,
        inkOp: fillColorOp(frame.ink, colorSpace),
      }),
    );
  }

  /* 3. Registration crop marks (8 hairline strokes strictly outside bleed) */
  if (opts.cropMarks) {
    const gap = bleedPt + 1.5 * MM_TO_PT;
    const len = 4 * MM_TO_PT;
    const xL = originX;
    const xR = originX + trimW;
    const yB = trimBottom;
    const yT = trimTop;
    const { setup, setupCmyk, linePrefix, strokeOp } = dialect.cropMarks;
    const mark = (x1: number, y1: number, x2: number, y2: number) =>
      `${linePrefix}${p(x1)} ${p(y1)} m ${p(x2)} ${p(y2)} l ${strokeOp}\n`;

    parts.push(
      colorSpace === "cmyk" && setupCmyk ? setupCmyk : setup,
      // Top-left
      mark(xL - gap - len, yT, xL - gap, yT),
      mark(xL, yT + gap, xL, yT + gap + len),
      // Top-right
      mark(xR + gap, yT, xR + gap + len, yT),
      mark(xR, yT + gap, xR, yT + gap + len),
      // Bottom-left
      mark(xL - gap - len, yB, xL - gap, yB),
      mark(xL, yB - gap - len, xL, yB - gap),
      // Bottom-right
      mark(xR + gap, yB, xR + gap + len, yB),
      mark(xR, yB - gap - len, xR, yB - gap),
    );
  }

  return { stream: parts.join(""), geometry, hasFrame: frame !== null };
}
