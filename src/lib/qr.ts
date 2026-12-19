import { qrcodegen } from "./qrcodegen/qrcodegen";

/* ------------------------------------------------------------------ */
/* Types                                                               */
/* ------------------------------------------------------------------ */

export type ECLevel = "L" | "M" | "Q" | "H";
export type DotStyle = "square" | "rounded" | "dots";
export type CornerStyle = "square" | "rounded";
export type FrameStyle = "none" | "bottom" | "top" | "box";

export interface QRRenderOptions {
  ec: ECLevel;
  /** quiet zone, in modules — spec minimum is 4 */
  margin: number;
  fg: string;
  bg: string;
  dotStyle: DotStyle;
  cornerStyle: CornerStyle;
  /**
   * Logo grid: a binary bitmap (1 = dark) of the uploaded mark.
   * - "inlay": grid is logoN×logoN (one bit per module) and *replaces* the
   *   data modules in the centre — level H restores the data underneath.
   * - "stitch": grid is (logoN·logoRes)² — a sub-module halftone. The image
   *   is laid down first, then the *complete* code is drawn over it, so no
   *   data is ever lost at any error-correction level.
   */
  logoGrid: Uint8Array | null;
  /** logo region width in modules */
  logoN: number;
  /** sub-pixels per module in logoGrid (stitch: 3, inlay: 1) */
  logoRes: number;
  logoMode: "stitch" | "inlay";
  /** logo region as fraction of the code width (0.1 – 0.5) */
  logoScale: number;
  /** ISO/IEC 15415:2024 Print Growth compensation: module inset fraction (0–0.12) */
  dotGain?: number;
  /** Optional Print Pro call-to-action frame rendered outside the quiet zone */
  frameStyle?: FrameStyle;
  /** Optional caption rendered inside the frame bar */
  frameText?: string;
}

/**
 * Odd module count for the merged-logo region, centred in the code. Width is
 * capped at 50% → ≤ 25% of the code's area, safely inside level H's ~30%
 * recovery budget (industry guidance caps logos at ≤ 30% of area).
 */
/**
 * Width (in modules) of the logo region for a given fraction of the code.
 *
 * The slider runs the full 10–100% range for both techniques. For inlay the
 * caller passes `safetyMax` from maxSafeInlayN() — the largest region whose
 * worst Reed-Solomon block stays inside its correction budget at the selected
 * EC level — so an inlay can never erase more than the code can restore.
 * Stitch mode erases nothing and needs no cap. Regions are nudged to an odd
 * width so they sit dead-centre.
 */
export function logoRegionModules(codeSize: number, scale: number, safetyMax?: number): number {
  // Hard ceiling: stay clear of the finder + separator areas (8 modules)
  const maxSafeSize = Math.max(5, codeSize - 16);
  let n = Math.max(5, Math.min(Math.round(codeSize * scale), maxSafeSize));
  if (safetyMax !== undefined) n = Math.min(n, Math.max(5, safetyMax));
  return n >= codeSize ? n : n % 2 === 0 ? n + 1 : n;
}

/** How the mark's tones are reduced to modules. */
export type LogoEdge = "crisp" | "dither" | "ordered";

/**
 * Bayer 4×4 ordered-dither threshold map (row-major, 0–15). Ordered dithering
 * compares each pixel to a position-dependent threshold, yielding the stable,
 * graphic halftone-screen look (vs. Floyd–Steinberg's photographic speckle).
 */
const BAYER4 = [0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5];

export interface LogoRasterOptions {
  /**
   * Sub-pixels per module. "Stitch" mode rasterises at 3× the module grid so
   * the halftone is far finer than the code itself; "inlay" works at module
   * resolution (1 bit per module).
   */
  res?: number;
  /** pre-exposure multiplier applied before thresholding (1 = unchanged) */
  brightness?: number;
  /** contrast about the 0.5 midpoint, applied after brightness (1 = unchanged) */
  contrast?: number;
  /**
   * "Wash": mixes luminance toward the stock colour (0 = none, 1 = pure
   * stock). Fading the image toward the field is the single biggest
   * readability lever for full-bleed photo codes — it keeps the modules
   * dominant over busy imagery.
   */
  fade?: number;
}

/**
 * Rasterise an image into an n×n module grid.
 *
 * The whole mark is fitted inside the region (never cropped), composited over
 * the code's background so transparency behaves, reduced to luminance, then
 * binarised. The `edge` mode controls the reduction:
 * - "dither" — Floyd–Steinberg error diffusion (photographic, gradient-aware);
 * - "ordered" — Bayer 4×4 threshold map (stable, graphic halftone-screen);
 * - "crisp" — a hard 1-bit cut at the threshold.
 */
export async function logoToGrid(
  src: string,
  n: number,
  threshold: number,
  bg: string,
  edge: LogoEdge,
  opts: LogoRasterOptions = {},
): Promise<Uint8Array> {
  const res = Math.max(1, Math.round(opts.res ?? 1));
  const N = n * res;
  const brightness = opts.brightness ?? 1;
  const contrast = opts.contrast ?? 1;
  const fade = Math.min(0.95, Math.max(0, opts.fade ?? 0));
  /* luminance of the stock the image is composited onto — the wash target */
  const washTarget = bg === "transparent" ? 1 : luminance(bg);
  const img = await loadImage(src);
  const canvas = document.createElement("canvas");
  canvas.width = N;
  canvas.height = N;
  const ctx = canvas.getContext("2d", { willReadFrequently: true })!;
  ctx.fillStyle = bg === "transparent" ? "#ffffff" : bg;
  ctx.fillRect(0, 0, N, N);
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = "high";
  /*
   * Contain-fit: scale to fit, centre, leave field-colour letterboxing.
   * Some browsers (Safari) report 0×0 intrinsic dimensions for SVG images
   * that only carry a viewBox — a zero divisor would produce NaN geometry
   * and silently draw nothing. Fall back to a full-bleed draw (the viewBox
   * still scales correctly) whenever the intrinsic size is unusable.
   */
  const iw = img.naturalWidth || img.width || 0;
  const ih = img.naturalHeight || img.height || 0;
  const s = iw > 0 && ih > 0 ? Math.min(N / iw, N / ih) : NaN;
  if (Number.isFinite(s) && s > 0) {
    const dw = Math.max(1, iw * s);
    const dh = Math.max(1, ih * s);
    ctx.drawImage(img, (N - dw) / 2, (N - dh) / 2, dw, dh);
  } else {
    ctx.drawImage(img, 0, 0, N, N);
  }

  const { data } = ctx.getImageData(0, 0, N, N);
  const lum = new Float32Array(N * N);
  for (let i = 0; i < N * N; i++) {
    let l =
      (0.2126 * data[i * 4] + 0.7152 * data[i * 4 + 1] + 0.0722 * data[i * 4 + 2]) / 255;
    /* brightness first, then contrast about the midpoint (same order as CSS filters) */
    l = (l * brightness - 0.5) * contrast + 0.5;
    /* then wash toward the stock colour so the modules stay dominant */
    if (fade > 0) l = l * (1 - fade) + washTarget * fade;
    lum[i] = l < 0 ? 0 : l > 1 ? 1 : l;
  }

  const grid = new Uint8Array(N * N);
  if (edge === "crisp") {
    for (let i = 0; i < N * N; i++) grid[i] = lum[i] < threshold ? 1 : 0;
    return grid;
  }

  if (edge === "ordered") {
    /* Bayer ordered dither: position-dependent threshold about the midpoint */
    for (let j = 0; j < N; j++) {
      for (let i = 0; i < N; i++) {
        const t = (BAYER4[(j % 4) * 4 + (i % 4)] + 0.5) / 16; // 0.03 … 0.97
        grid[j * N + i] = lum[j * N + i] < threshold + (t - 0.5) ? 1 : 0;
      }
    }
    return grid;
  }

  /* Floyd–Steinberg error diffusion (edge === "dither") */
  for (let j = 0; j < N; j++) {
    for (let i = 0; i < N; i++) {
      const idx = j * N + i;
      const old = lum[idx];
      const dark = old < threshold ? 1 : 0;
      grid[idx] = dark;
      const err = old - (dark ? 0 : 1);
      if (i + 1 < N) lum[idx + 1] += (err * 7) / 16;
      if (j + 1 < N) {
        if (i > 0) lum[idx + N - 1] += (err * 3) / 16;
        lum[idx + N] += (err * 5) / 16;
        if (i + 1 < N) lum[idx + N + 1] += err / 16;
      }
    }
  }
  return grid;
}

/** Fraction of the grid that became dark modules (0–1). Used for diagnostics. */
export function gridDarkFraction(grid: Uint8Array): number {
  if (grid.length === 0) return 0;
  let dark = 0;
  for (let i = 0; i < grid.length; i++) if (grid[i] === 1) dark++;
  return dark / grid.length;
}

export interface QRMatrix {
  version: number;
  size: number;
  data: Uint8Array;
  get(x: number, y: number): boolean;
}

export const EC_INFO: Record<
  ECLevel,
  { label: string; recovery: string; capacity: string; pct: number }
> = {
  L: { label: "Low", recovery: "≈ 7% damage", capacity: "100% capacity", pct: 100 },
  M: { label: "Medium", recovery: "≈ 15% damage", capacity: "≈ 79% capacity", pct: 79 },
  Q: { label: "High", recovery: "≈ 25% damage", capacity: "≈ 58% capacity", pct: 58 },
  H: { label: "Max", recovery: "≈ 30% damage", capacity: "≈ 43% capacity", pct: 43 },
};

/* ------------------------------------------------------------------ */
/* Matrix creation                                                     */
/* ------------------------------------------------------------------ */

const EC_TO_ECC: Record<ECLevel, qrcodegen.QrCode.Ecc> = {
  L: qrcodegen.QrCode.Ecc.LOW,
  M: qrcodegen.QrCode.Ecc.MEDIUM,
  Q: qrcodegen.QrCode.Ecc.QUARTILE,
  H: qrcodegen.QrCode.Ecc.HIGH,
};

/**
 * Encode with the vendored Nayuki qrcodegen reference implementation
 * (ISO 18004-conformant, actively maintained). Also exposes the Reed-Solomon
 * block structure needed by the logo safety gate.
 */
export function createMatrix(text: string, ec: ECLevel): QRMatrix {
  const qr = qrcodegen.QrCode.encodeText(text, EC_TO_ECC[ec]);
  const size = qr.size;
  const data = new Uint8Array(size * size);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      if (qr.getModule(x, y)) data[y * size + x] = 1;
    }
  }
  return {
    version: qr.version,
    size,
    data,
    get: (x, y) => data[y * size + x] === 1,
  };
}

export const byteLength = (text: string): number => new TextEncoder().encode(text).length;

/** Advisory inlay-area thresholds (display guidance only — the hard limit is
 *  the per-Reed-Solomon-block gate in qrSafety.ts). Shared so the style panel
 *  readout and the scan-safety report can never disagree. */
export const INLAY_AREA_SAFE = 0.25;
export const INLAY_AREA_WARN = 0.2;

/* ------------------------------------------------------------------ */
/* Structure maps (finder / alignment / timing)                        */
/* ------------------------------------------------------------------ */

/** ISO/IEC 18004 alignment-pattern center coordinates, versions 1–40. */
const ALIGNMENT: number[][] = [
  [],
  [],
  [6, 18],
  [6, 22],
  [6, 26],
  [6, 30],
  [6, 34],
  [6, 22, 38],
  [6, 24, 42],
  [6, 26, 46],
  [6, 28, 50],
  [6, 30, 54],
  [6, 32, 58],
  [6, 34, 62],
  [6, 26, 46, 66],
  [6, 26, 48, 70],
  [6, 26, 50, 74],
  [6, 30, 54, 78],
  [6, 30, 56, 82],
  [6, 30, 58, 86],
  [6, 34, 62, 90],
  [6, 28, 50, 72, 94],
  [6, 26, 50, 74, 98],
  [6, 30, 54, 78, 102],
  [6, 28, 54, 80, 106],
  [6, 32, 58, 84, 110],
  [6, 30, 58, 86, 114],
  [6, 34, 62, 90, 118],
  [6, 26, 50, 74, 98, 122],
  [6, 30, 54, 78, 102, 126],
  [6, 26, 52, 78, 104, 130],
  [6, 30, 56, 82, 108, 134],
  [6, 34, 60, 86, 112, 138],
  [6, 30, 58, 86, 114, 142],
  [6, 34, 62, 90, 118, 146],
  [6, 30, 54, 78, 102, 126, 150],
  [6, 24, 50, 76, 102, 128, 154],
  [6, 28, 54, 80, 106, 132, 158],
  [6, 32, 58, 84, 110, 136, 162],
  [6, 26, 54, 82, 110, 138, 166],
  [6, 30, 58, 86, 114, 142, 170],
];

export function alignmentCenters(version: number): Array<[number, number]> {
  const pos = ALIGNMENT[Math.min(version, 40)] ?? [];
  const centers: Array<[number, number]> = [];
  for (const r of pos) {
    for (const c of pos) {
      const overFinder =
        (r === 6 && c === 6) ||
        (r === 6 && c === pos[pos.length - 1]) ||
        (r === pos[pos.length - 1] && c === 6);
      if (!overFinder) centers.push([c, r]);
    }
  }
  return centers;
}

export function inFinderRegion(x: number, y: number, size: number): boolean {
  /* 7×7 finder plus its 1-module light separator ring */
  return (
    (x < 8 && y < 8) ||
    (x >= size - 8 && y < 8) ||
    (x < 8 && y >= size - 8)
  );
}

function inAlignmentRegion(
  x: number,
  y: number,
  centers: Array<[number, number]>,
): boolean {
  return centers.some(([cx, cy]) => Math.abs(x - cx) <= 2 && Math.abs(y - cy) <= 2);
}

/**
 * Version-information blocks — two 3×6 strips present on version 7 and up
 * (size ≥ 45), tucked beside the top-right and bottom-left finders. They
 * carry NO error correction, so a merge that disturbs them kills the code
 * outright; they must always be left exactly as the encoder wrote them.
 */
function inVersionRegion(x: number, y: number, size: number): boolean {
  if (size < 45) return false;
  return (
    (y <= 5 && x >= size - 11 && x <= size - 9) ||
    (x <= 5 && y >= size - 11 && y <= size - 9)
  );
}

/**
 * Format-information rings around the three finders (row/column 8) plus the
 * single fixed dark module at (8, 4·version + 9). Format bits have BCH
 * protection and a second copy, but preserving them costs nothing.
 */
function inFormatRegion(x: number, y: number, size: number): boolean {
  const darkModuleY = size - 8; /* 4·version + 9, since size = 4·version + 17 */
  return (
    (y === 8 && (x <= 8 || x >= size - 8)) ||
    (x === 8 && (y <= 8 || y >= size - 7)) ||
    (x === 8 && y === darkModuleY)
  );
}

/** Functional patterns — always preserved intact, rendered solid.
 * Exported for the per-block logo safety gate (qrSafety.ts). */
export function isFunctional(
  x: number,
  y: number,
  size: number,
  centers: Array<[number, number]>,
): boolean {
  return (
    inFinderRegion(x, y, size) ||
    inAlignmentRegion(x, y, centers) ||
    inVersionRegion(x, y, size) ||
    inFormatRegion(x, y, size) ||
    x === 6 ||
    y === 6
  );
}

/* ------------------------------------------------------------------ */
/* Shared compact geometry helpers (reused by SVG, Canvas & PDF)       */
/* ------------------------------------------------------------------ */

export interface ModuleRun {
  x: number;
  y: number;
  w: number;
}

/** Merge contiguous horizontal runs where `isDark(x, y)` is true. */
export function buildMergedRuns(
  cols: number,
  rows: number,
  isDark: (x: number, y: number) => boolean,
): ModuleRun[] {
  const runs: ModuleRun[] = [];
  for (let y = 0; y < rows; y++) {
    let x = 0;
    while (x < cols) {
      if (!isDark(x, y)) {
        x++;
        continue;
      }
      const start = x;
      while (x < cols && isDark(x, y)) x++;
      runs.push({ x: start, y, w: x - start });
    }
  }
  return runs;
}

/**
 * Exact non-overlapping rectangle subtraction: `[rx, rx+rw]×[ry, ry+rh]` minus
 * `[cx, cx+cw]×[cy, cy+ch]`. Used so transparent Stitch mode punches out light
 * QR data-module centers cleanly across SVG, Canvas, and PDF without masks.
 */
export function subtractRect(
  rx: number,
  ry: number,
  rw: number,
  rh: number,
  cx: number,
  cy: number,
  cw: number,
  ch: number,
): Array<[number, number, number, number]> {
  const rx1 = rx + rw;
  const ry1 = ry + rh;
  const cx1 = cx + cw;
  const cy1 = cy + ch;
  if (rx1 <= cx || rx >= cx1 || ry1 <= cy || ry >= cy1) {
    return [[rx, ry, rw, rh]];
  }
  const out: Array<[number, number, number, number]> = [];
  if (cy > ry) out.push([rx, ry, rw, cy - ry]);
  if (cy1 < ry1) out.push([rx, cy1, rw, ry1 - cy1]);
  const midY0 = Math.max(ry, cy);
  const midY1 = Math.min(ry1, cy1);
  if (midY1 > midY0) {
    if (cx > rx) out.push([rx, midY0, cx - rx, midY1 - midY0]);
    if (cx1 < rx1) out.push([cx1, midY0, rx1 - cx1, midY1 - midY0]);
  }
  return out;
}

export function clampDotGain(dotGain?: number): number {
  if (!dotGain || !Number.isFinite(dotGain)) return 0;
  return Math.max(0, Math.min(0.12, dotGain));
}

export interface LayoutMetrics {
  /** QR matrix + 2×margin (the complete ISO quiet-zone box) */
  qrTotal: number;
  /** full artwork width in module units */
  totalW: number;
  /** full artwork height in module units */
  totalH: number;
  /** X origin of the QR matrix (excluding quiet zone) inside total artwork */
  qrOffsetX: number;
  /** Y origin of the QR matrix (excluding quiet zone) inside total artwork */
  qrOffsetY: number;
  /** Y origin of the CTA caption bar (0 when frameStyle === "none") */
  barY: number;
  /** Height of the CTA caption bar in module units (0 when none) */
  barH: number;
  /** Outer frame stroke / padding for "box" frame in module units */
  pad: number;
}

/**
 * Shared layout geometry (in module units) for SVG, Canvas, and PDF.
 * Every CTA frame sits strictly OUTSIDE `qrTotal` so the 4-module quiet zone
 * around the QR code is never encroached upon.
 */
export function layoutMetrics(
  matrixSize: number,
  margin: number,
  frameStyle: FrameStyle = "none",
): LayoutMetrics {
  const qrTotal = matrixSize + margin * 2;
  if (frameStyle === "none") {
    return {
      qrTotal,
      totalW: qrTotal,
      totalH: qrTotal,
      qrOffsetX: margin,
      qrOffsetY: margin,
      barY: 0,
      barH: 0,
      pad: 0,
    };
  }
  const barH = Math.max(4.5, Math.round(qrTotal * 0.15 * 10) / 10);
  if (frameStyle === "bottom") {
    return {
      qrTotal,
      totalW: qrTotal,
      totalH: qrTotal + barH,
      qrOffsetX: margin,
      qrOffsetY: margin,
      barY: qrTotal,
      barH,
      pad: 0,
    };
  }
  if (frameStyle === "top") {
    return {
      qrTotal,
      totalW: qrTotal,
      totalH: qrTotal + barH,
      qrOffsetX: margin,
      qrOffsetY: barH + margin,
      barY: 0,
      barH,
      pad: 0,
    };
  }
  // "box": crisp outer border surrounding the full quiet zone + integrated bottom bar
  const pad = Math.max(1, Math.round(qrTotal * 0.035 * 10) / 10);
  return {
    qrTotal,
    totalW: qrTotal + pad * 2,
    totalH: qrTotal + pad + barH,
    qrOffsetX: pad + margin,
    qrOffsetY: pad + margin,
    barY: pad + qrTotal,
    barH,
    pad,
  };
}

/** High-contrast caption ink for the solid `fg` frame bar. */
export function frameCaptionInk(fg: string, bg: string): string {
  if (bg !== "transparent" && contrastRatio(fg, bg) >= 4.5) return bg;
  return luminance(fg) < 0.4 ? "#ffffff" : "#1c1c1a";
}

function hasActiveLogo(m: QRMatrix, o: QRRenderOptions): boolean {
  if (!o.logoGrid || o.logoN < 3 || o.logoN > m.size) return false;
  if (o.logoMode === "stitch") {
    const res = Math.max(1, Math.round(o.logoRes));
    const N = o.logoN * res;
    return o.logoGrid.length === N * N;
  }
  return o.logoGrid.length === o.logoN * o.logoN;
}

/* ------------------------------------------------------------------ */
/* SVG renderer                                                        */
/* ------------------------------------------------------------------ */

const f = (n: number) => (Math.round(n * 1000) / 1000).toString();

/** Escape dynamic string content for SVG attributes (fg/bg colours etc.). */
const esc = (s: string) =>
  s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

function rectPathD(x: number, y: number, w: number, h: number): string {
  const sw = f(w);
  const sh = f(h);
  return `M${f(x)} ${f(y)}h${sw}v${sh}h-${sw}z`;
}

function roundedRectPathD(x: number, y: number, w: number, h: number, r: number): string {
  const rad = Math.min(r, w / 2, h / 2);
  if (rad <= 0) return rectPathD(x, y, w, h);
  const sr = f(rad);
  const hw = f(w - 2 * rad);
  const vh = f(h - 2 * rad);
  return (
    `M${f(x + rad)} ${f(y)}` +
    `h${hw}a${sr} ${sr} 0 0 1 ${sr} ${sr}` +
    `v${vh}a${sr} ${sr} 0 0 1 -${sr} ${sr}` +
    `h-${hw}a${sr} ${sr} 0 0 1 -${sr} -${sr}` +
    `v-${vh}a${sr} ${sr} 0 0 1 ${sr} -${sr}z`
  );
}

/** Even-odd compound path for a single 7×7 finder (hollow 5×5 ring + 3×3 core).
 *  Stays genuinely hollow on transparent backgrounds with zero transparent fills. */
function finderSubPathD(ox: number, oy: number, o: QRRenderOptions, gain: number): string {
  const g = gain / 2;
  const r = o.cornerStyle === "rounded";
  const ro = r ? 2.3 : 0;
  const ri = r ? 1.5 : 0;
  const rc = r ? 1.05 : 0;
  return (
    roundedRectPathD(ox + g, oy + g, 7 - gain, 7 - gain, ro) +
    roundedRectPathD(ox + 1 - g, oy + 1 - g, 5 + gain, 5 + gain, ri) +
    roundedRectPathD(ox + 2 + g, oy + 2 + g, 3 - gain, 3 - gain, rc)
  );
}

/**
 * Logo pass. Two philosophies:
 *
 * INLAY — the mark's cells replace the data modules (dark cell → dark module,
 * light cell → field). Functional patterns are never touched.
 *
 * STITCH — the mark is dithered at `logoRes`× the module grid and laid down
 * first; then the *complete* code is repainted over it (dark and light centred
 * lattice dots). On transparent backgrounds, light data-module centers are
 * geometrically punched out of the dark halftone so scannability is preserved
 * without opaque background fills.
 */
function mergedLogoSVG(
  m: QRMatrix,
  o: QRRenderOptions,
  centers: Array<[number, number]>,
  ox0: number,
  oy0: number,
  gain: number,
): string {
  if (!hasActiveLogo(m, o)) return "";
  if (o.logoMode === "stitch") return stitchLogoSVG(m, o, centers, ox0, oy0, gain);
  return inlayLogoSVG(m, o, centers, ox0, oy0, gain);
}

function inlayLogoSVG(
  m: QRMatrix,
  o: QRRenderOptions,
  centers: Array<[number, number]>,
  ox0: number,
  oy0: number,
  gain: number,
): string {
  const region = o.logoN;
  const grid = o.logoGrid!;
  const ox = Math.floor((m.size - region) / 2);
  const g = gain / 2;
  let fgD = "";
  let bgD = "";

  if (gain === 0) {
    for (const run of buildMergedRuns(region, region, (i, j) => {
      const x = ox + i;
      const y = ox + j;
      return !isFunctional(x, y, m.size, centers) && grid[j * region + i] === 1;
    })) {
      fgD += rectPathD(ox0 + ox + run.x, oy0 + ox + run.y, run.w, 1);
    }
  } else {
    const s = 1 - gain;
    for (let j = 0; j < region; j++) {
      for (let i = 0; i < region; i++) {
        const x = ox + i;
        const y = ox + j;
        if (isFunctional(x, y, m.size, centers)) continue;
        if (grid[j * region + i] === 1) fgD += rectPathD(ox0 + x + g, oy0 + y + g, s, s);
      }
    }
  }

  if (o.bg !== "transparent") {
    for (const run of buildMergedRuns(region, region, (i, j) => {
      const x = ox + i;
      const y = ox + j;
      return !isFunctional(x, y, m.size, centers) && grid[j * region + i] === 0;
    })) {
      bgD += rectPathD(ox0 + ox + run.x, oy0 + ox + run.y, run.w, 1);
    }
  }

  let out = "";
  if (bgD) out += `<path fill="${esc(o.bg)}" d="${bgD}"/>`;
  if (fgD) out += `<path fill="${esc(o.fg)}" d="${fgD}"/>`;
  return out;
}

function stitchLogoSVG(
  m: QRMatrix,
  o: QRRenderOptions,
  centers: Array<[number, number]>,
  ox0: number,
  oy0: number,
  gain: number,
): string {
  const n = o.logoN;
  const res = Math.max(1, Math.round(o.logoRes));
  const N = n * res;
  const grid = o.logoGrid!;
  const ox = Math.floor((m.size - n) / 2);
  const u = 1 / res;
  const pad = 0.02;
  const transparent = o.bg === "transparent";
  const g = gain / 2;

  let htFgD = "";
  let htBgD = "";

  /* pass 1 — compact dithered halftone, skipping cells under functional patterns */
  if (!transparent) {
    for (const run of buildMergedRuns(N, N, (i, j) => {
      const mx = ox + Math.floor(i / res);
      const my = ox + Math.floor(j / res);
      return !isFunctional(mx, my, m.size, centers) && grid[j * N + i] === 1;
    })) {
      htFgD += rectPathD(ox0 + ox + run.x * u, oy0 + ox + run.y * u, run.w * u + pad, u + pad);
    }
    for (const run of buildMergedRuns(N, N, (i, j) => {
      const mx = ox + Math.floor(i / res);
      const my = ox + Math.floor(j / res);
      return !isFunctional(mx, my, m.size, centers) && grid[j * N + i] === 0;
    })) {
      htBgD += rectPathD(ox0 + ox + run.x * u, oy0 + ox + run.y * u, run.w * u + pad, u + pad);
    }
  } else {
    /* On transparent backgrounds, geometrically punch out the 0.62×0.62 center
       of every light QR data module so dark halftone ink never clouds it. */
    for (let j = 0; j < N; j++) {
      const my = ox + Math.floor(j / res);
      for (let i = 0; i < N; i++) {
        if (grid[j * N + i] !== 1) continue;
        const mx = ox + Math.floor(i / res);
        if (isFunctional(mx, my, m.size, centers)) continue;
        const rx = ox0 + ox + i * u;
        const ry = oy0 + ox + j * u;
        const rw = u + pad;
        if (!m.get(mx, my)) {
          for (const [px_, py_, pw, ph] of subtractRect(
            rx,
            ry,
            rw,
            rw,
            ox0 + mx + 0.19,
            oy0 + my + 0.19,
            0.62,
            0.62,
          )) {
            htFgD += rectPathD(px_, py_, pw, ph);
          }
        } else {
          htFgD += rectPathD(rx, ry, rw, rw);
        }
      }
    }
  }

  /* pass 2 — the complete code lattice over the image */
  let latFgD = "";
  let latBgD = "";
  let dotsFg = "";
  let dotsBg = "";
  const dotSquare = Math.max(0.4, 0.62 - gain);
  const dotOffset = (1 - dotSquare) / 2;

  for (let y = ox; y < ox + n; y++) {
    for (let x = ox; x < ox + n; x++) {
      if (inFinderRegion(x, y, m.size)) continue;
      const X = ox0 + x;
      const Y = oy0 + y;
      const dark = m.get(x, y);
      if (isFunctional(x, y, m.size, centers)) {
        if (dark) latFgD += rectPathD(X + g, Y + g, 1 - gain, 1 - gain);
        else if (!transparent) latBgD += rectPathD(X, Y, 1, 1);
      } else {
        if (!dark && transparent) continue;
        if (o.dotStyle === "dots") {
          const r = Math.max(0.18, 0.27 - (dark ? g : 0));
          const el = `<circle cx="${f(X + 0.5)}" cy="${f(Y + 0.5)}" r="${f(r)}"/>`;
          if (dark) dotsFg += el;
          else dotsBg += el;
        } else if (o.dotStyle === "rounded") {
          const w = Math.max(0.4, 0.58 - (dark ? gain : 0));
          const off = (1 - w) / 2;
          const el = `<rect x="${f(X + off)}" y="${f(Y + off)}" width="${f(w)}" height="${f(w)}" rx="0.17"/>`;
          if (dark) dotsFg += el;
          else dotsBg += el;
        } else {
          if (dark) latFgD += rectPathD(X + dotOffset, Y + dotOffset, dotSquare, dotSquare);
          else latBgD += rectPathD(X + 0.19, Y + 0.19, 0.62, 0.62);
        }
      }
    }
  }

  let out = "";
  if (htBgD) out += `<path fill="${esc(o.bg)}" d="${htBgD}"/>`;
  if (htFgD) out += `<path fill="${esc(o.fg)}" d="${htFgD}"/>`;
  if (latBgD) out += `<path fill="${esc(o.bg)}" d="${latBgD}"/>`;
  if (latFgD) out += `<path fill="${esc(o.fg)}" d="${latFgD}"/>`;
  if (dotsBg) out += `<g fill="${esc(o.bg)}">${dotsBg}</g>`;
  if (dotsFg) out += `<g fill="${esc(o.fg)}">${dotsFg}</g>`;
  return out;
}

function frameSVG(o: QRRenderOptions, layout: LayoutMetrics): string {
  const style = o.frameStyle ?? "none";
  if (style === "none") return "";
  const caption = (o.frameText ?? "SCAN ME").trim().slice(0, 32) || "SCAN ME";
  const fg = esc(o.fg);
  const ink = esc(frameCaptionInk(o.fg, o.bg));
  const r = Math.min(1.4, layout.barH * 0.25);
  let out = "";

  if (style === "box") {
    // Even-odd outer border around the full quiet zone + solid bottom caption bar
    const borderD =
      roundedRectPathD(0, 0, layout.totalW, layout.totalH, r) +
      rectPathD(layout.pad, layout.pad, layout.qrTotal, layout.qrTotal);
    out += `<path fill="${fg}" fill-rule="evenodd" d="${borderD}"/>`;
  } else {
    out += `<path fill="${fg}" d="${roundedRectPathD(0, layout.barY, layout.totalW, layout.barH, r)}"/>`;
  }

  const maxFontSize = layout.barH * 0.54;
  const estCharW = 0.62;
  const fitSize = (layout.totalW * 0.86) / Math.max(1, caption.length * estCharW);
  const fontSize = Math.max(1.2, Math.min(maxFontSize, fitSize));
  const textY = layout.barY + layout.barH * 0.52;
  out +=
    `<text x="${f(layout.totalW / 2)}" y="${f(textY)}" ` +
    `fill="${ink}" text-anchor="middle" dominant-baseline="central" ` +
    `font-family="Inter, system-ui, -apple-system, Helvetica, Arial, sans-serif" ` +
    `font-weight="800" font-size="${f(fontSize)}" letter-spacing="${f(fontSize * 0.12)}">` +
    `${esc(caption)}</text>`;
  return out;
}

/**
 * Renders a QR matrix to a compact SVG string using merged `<path>` runs and
 * hollow even-odd finder rings. Dynamic attribute content (fg/bg colours,
 * caption text) is escaped via esc(); innerHTML sinks additionally sanitize
 * with DOMPurify.
 */
export function renderSVG(m: QRMatrix, o: QRRenderOptions, px = 560): string {
  const centers = alignmentCenters(m.version);
  const layout = layoutMetrics(m.size, o.margin, o.frameStyle ?? "none");
  const ox0 = layout.qrOffsetX;
  const oy0 = layout.qrOffsetY;
  const gain = clampDotGain(o.dotGain);
  const g = gain / 2;
  const crisp = o.dotStyle === "square" ? ` shape-rendering="crispEdges"` : "";
  const logoActive = hasActiveLogo(m, o);
  const logoOx = logoActive ? Math.floor((m.size - o.logoN) / 2) : -1;
  const inLogoData = (x: number, y: number) =>
    logoActive &&
    x >= logoOx &&
    x < logoOx + o.logoN &&
    y >= logoOx &&
    y < logoOx + o.logoN &&
    !isFunctional(x, y, m.size, centers);

  let body =
    o.bg === "transparent"
      ? ""
      : `<rect width="${f(layout.totalW)}" height="${f(layout.totalH)}" fill="${esc(o.bg)}"/>`;

  let squareD = "";
  let styledEls = "";

  if (o.dotStyle === "square") {
    if (gain === 0) {
      for (const run of buildMergedRuns(
        m.size,
        m.size,
        (x, y) => m.get(x, y) && !inFinderRegion(x, y, m.size) && !inLogoData(x, y),
      )) {
        squareD += rectPathD(ox0 + run.x, oy0 + run.y, run.w, 1);
      }
    } else {
      const s = 1 - gain;
      for (let y = 0; y < m.size; y++) {
        for (let x = 0; x < m.size; x++) {
          if (!m.get(x, y) || inFinderRegion(x, y, m.size) || inLogoData(x, y)) continue;
          squareD += rectPathD(ox0 + x + g, oy0 + y + g, s, s);
        }
      }
    }
  } else {
    /* Functional modules stay solid squares; data modules use dots/rounded. */
    if (gain === 0) {
      for (const run of buildMergedRuns(
        m.size,
        m.size,
        (x, y) =>
          m.get(x, y) && !inFinderRegion(x, y, m.size) && isFunctional(x, y, m.size, centers),
      )) {
        squareD += rectPathD(ox0 + run.x, oy0 + run.y, run.w, 1);
      }
    } else {
      const s = 1 - gain;
      for (let y = 0; y < m.size; y++) {
        for (let x = 0; x < m.size; x++) {
          if (!m.get(x, y) || inFinderRegion(x, y, m.size) || !isFunctional(x, y, m.size, centers)) continue;
          squareD += rectPathD(ox0 + x + g, oy0 + y + g, s, s);
        }
      }
    }
    for (let y = 0; y < m.size; y++) {
      for (let x = 0; x < m.size; x++) {
        if (!m.get(x, y) || inFinderRegion(x, y, m.size) || isFunctional(x, y, m.size, centers) || inLogoData(x, y)) {
          continue;
        }
        const px_ = x + ox0;
        const py_ = y + oy0;
        if (o.dotStyle === "dots") {
          const r = Math.max(0.28, 0.44 - g);
          styledEls += `<circle cx="${f(px_ + 0.5)}" cy="${f(py_ + 0.5)}" r="${f(r)}"/>`;
        } else {
          const w = Math.max(0.65, 0.88 - gain);
          const off = (1 - w) / 2;
          styledEls += `<rect x="${f(px_ + off)}" y="${f(py_ + off)}" width="${f(w)}" height="${f(w)}" rx="0.3"/>`;
        }
      }
    }
  }

  if (squareD) body += `<path fill="${esc(o.fg)}" d="${squareD}"/>`;
  if (styledEls) body += `<g fill="${esc(o.fg)}">${styledEls}</g>`;

  /* All 3 finder patterns in a single even-odd hollow path */
  const findersD =
    finderSubPathD(ox0, oy0, o, gain) +
    finderSubPathD(ox0 + m.size - 7, oy0, o, gain) +
    finderSubPathD(ox0, oy0 + m.size - 7, o, gain);
  body += `<path fill="${esc(o.fg)}" fill-rule="evenodd" d="${findersD}"/>`;

  body += mergedLogoSVG(m, o, centers, ox0, oy0, gain);
  body += frameSVG(o, layout);

  const outH = Math.round((px * layout.totalH) / layout.totalW);
  return (
    `<svg xmlns="http://www.w3.org/2000/svg" ` +
    `viewBox="0 0 ${f(layout.totalW)} ${f(layout.totalH)}" width="${px}" height="${outH}"${crisp} role="img" aria-label="QR code">` +
    body +
    `</svg>`
  );
}

/* ------------------------------------------------------------------ */
/* Canvas renderer (high-res PNG export)                               */
/* ------------------------------------------------------------------ */

function rrSubPath(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number,
) {
  const rad = Math.min(r, w / 2, h / 2);
  ctx.moveTo(x + rad, y);
  ctx.arcTo(x + w, y, x + w, y + h, rad);
  ctx.arcTo(x + w, y + h, x, y + h, rad);
  ctx.arcTo(x, y + h, x, y, rad);
  ctx.arcTo(x, y, x + w, y, rad);
  ctx.closePath();
}

function rr(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number,
) {
  ctx.beginPath();
  rrSubPath(ctx, x, y, w, h, r);
}

function loadImage(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = reject;
    img.src = src;
  });
}

export async function renderCanvas(
  m: QRMatrix,
  o: QRRenderOptions,
  px: number,
): Promise<HTMLCanvasElement> {
  const layout = layoutMetrics(m.size, o.margin, o.frameStyle ?? "none");
  const ox0 = layout.qrOffsetX;
  const oy0 = layout.qrOffsetY;
  const s = px / layout.totalW;
  const outH = Math.round(layout.totalH * s);
  const gain = clampDotGain(o.dotGain);
  const g = gain / 2;
  const transparent = o.bg === "transparent";
  const canvas = document.createElement("canvas");
  canvas.width = px;
  canvas.height = outH;
  const ctx = canvas.getContext("2d")!;
  const centers = alignmentCenters(m.version);
  const logoActive = hasActiveLogo(m, o);
  const logoOx = logoActive ? Math.floor((m.size - o.logoN) / 2) : -1;
  const inLogoData = (x: number, y: number) =>
    logoActive &&
    x >= logoOx &&
    x < logoOx + o.logoN &&
    y >= logoOx &&
    y < logoOx + o.logoN &&
    !isFunctional(x, y, m.size, centers);

  if (!transparent) {
    ctx.fillStyle = o.bg;
    ctx.fillRect(0, 0, px, outH);
  }

  const module = (x: number, y: number, styled: boolean) => {
    const X = (x + ox0) * s;
    const Y = (y + oy0) * s;
    ctx.fillStyle = o.fg;
    if (o.dotStyle === "dots" && styled) {
      ctx.beginPath();
      ctx.arc(X + s / 2, Y + s / 2, s * Math.max(0.28, 0.44 - g), 0, Math.PI * 2);
      ctx.fill();
    } else if (o.dotStyle === "rounded" && styled) {
      const w = Math.max(0.65, 0.88 - gain);
      const off = (1 - w) / 2;
      rr(ctx, X + s * off, Y + s * off, s * w, s * w, s * 0.3);
      ctx.fill();
    } else if (gain > 0) {
      ctx.fillRect(X + g * s, Y + g * s, (1 - gain) * s, (1 - gain) * s);
    } else {
      ctx.fillRect(X, Y, s + 0.5, s + 0.5);
    }
  };

  for (let y = 0; y < m.size; y++) {
    for (let x = 0; x < m.size; x++) {
      if (!m.get(x, y) || inFinderRegion(x, y, m.size) || inLogoData(x, y)) continue;
      module(x, y, !isFunctional(x, y, m.size, centers));
    }
  }

  const finder = (ox: number, oy: number) => {
    const X = (ox + ox0) * s;
    const Y = (oy + oy0) * s;
    const rounded = o.cornerStyle === "rounded";
    ctx.fillStyle = o.fg;
    ctx.beginPath();
    rrSubPath(ctx, X + g * s, Y + g * s, (7 - gain) * s, (7 - gain) * s, rounded ? 2.3 * s : 0);
    rrSubPath(ctx, X + (1 - g) * s, Y + (1 - g) * s, (5 + gain) * s, (5 + gain) * s, rounded ? 1.5 * s : 0);
    rrSubPath(ctx, X + (2 + g) * s, Y + (2 + g) * s, (3 - gain) * s, (3 - gain) * s, rounded ? 1.05 * s : 0);
    ctx.fill("evenodd");
  };

  finder(0, 0);
  finder(m.size - 7, 0);
  finder(0, m.size - 7);

  /* logo — inlay replaces data modules; stitch lays a halftone down and
     repaints the complete code over it */
  if (logoActive) {
    if (o.logoMode === "stitch") {
      const n = o.logoN;
      const res = Math.max(1, Math.round(o.logoRes));
      const N = n * res;
      const grid = o.logoGrid!;
      const ox = Math.floor((m.size - n) / 2);
      const u = 1 / res;
      const pad = 0.02;
      for (let j = 0; j < N; j++) {
        const my = ox + Math.floor(j / res);
        for (let i = 0; i < N; i++) {
          const mx = ox + Math.floor(i / res);
          if (isFunctional(mx, my, m.size, centers)) continue;
          const dark = grid[j * N + i] === 1;
          if (!dark && transparent) continue;
          const rx = ox0 + ox + i * u;
          const ry = oy0 + ox + j * u;
          const rw = u + pad;
          ctx.fillStyle = dark ? o.fg : o.bg;
          if (dark && transparent && !m.get(mx, my)) {
            for (const [px_, py_, pw, ph] of subtractRect(
              rx,
              ry,
              rw,
              rw,
              ox0 + mx + 0.19,
              oy0 + my + 0.19,
              0.62,
              0.62,
            )) {
              ctx.fillRect(px_ * s, py_ * s, pw * s, ph * s);
            }
          } else {
            ctx.fillRect(rx * s, ry * s, rw * s, rw * s);
          }
        }
      }
      const dotSquare = Math.max(0.4, 0.62 - gain);
      const dotOffset = (1 - dotSquare) / 2;
      for (let y = ox; y < ox + n; y++) {
        for (let x = ox; x < ox + n; x++) {
          if (inFinderRegion(x, y, m.size)) continue;
          const X = (x + ox0) * s;
          const Y = (y + oy0) * s;
          const dark = m.get(x, y);
          if (isFunctional(x, y, m.size, centers)) {
            if (!dark && transparent) continue;
            ctx.fillStyle = dark ? o.fg : o.bg;
            if (dark && gain > 0) ctx.fillRect(X + g * s, Y + g * s, (1 - gain) * s, (1 - gain) * s);
            else ctx.fillRect(X, Y, s + 0.5, s + 0.5);
          } else {
            if (!dark && transparent) continue;
            ctx.fillStyle = dark ? o.fg : o.bg;
            if (o.dotStyle === "dots") {
              ctx.beginPath();
              ctx.arc(X + s / 2, Y + s / 2, s * Math.max(0.18, 0.27 - (dark ? g : 0)), 0, Math.PI * 2);
              ctx.fill();
            } else if (o.dotStyle === "rounded") {
              const w = Math.max(0.4, 0.58 - (dark ? gain : 0));
              const off = (1 - w) / 2;
              rr(ctx, X + s * off, Y + s * off, s * w, s * w, s * 0.17);
              ctx.fill();
            } else if (dark) {
              ctx.fillRect(X + s * dotOffset, Y + s * dotOffset, s * dotSquare, s * dotSquare);
            } else {
              ctx.fillRect(X + s * 0.19, Y + s * 0.19, s * 0.62, s * 0.62);
            }
          }
        }
      }
    } else {
      const region = o.logoN;
      const grid = o.logoGrid!;
      const ox = Math.floor((m.size - region) / 2);
      for (let j = 0; j < region; j++) {
        for (let i = 0; i < region; i++) {
          const x = ox + i;
          const y = ox + j;
          if (isFunctional(x, y, m.size, centers)) continue;
          const dark = grid[j * region + i] === 1;
          if (!dark && transparent) continue;
          ctx.fillStyle = dark ? o.fg : o.bg;
          if (dark && gain > 0) {
            ctx.fillRect((x + ox0 + g) * s, (y + oy0 + g) * s, (1 - gain) * s, (1 - gain) * s);
          } else {
            ctx.fillRect((x + ox0) * s, (y + oy0) * s, s + 0.5, s + 0.5);
          }
        }
      }
    }
  }

  /* Optional Print Pro CTA frame strictly outside the quiet zone */
  const frameStyle = o.frameStyle ?? "none";
  if (frameStyle !== "none") {
    const caption = (o.frameText ?? "SCAN ME").trim().slice(0, 32) || "SCAN ME";
    const r = Math.min(1.4, layout.barH * 0.25) * s;
    ctx.fillStyle = o.fg;
    if (frameStyle === "box") {
      ctx.beginPath();
      rrSubPath(ctx, 0, 0, layout.totalW * s, layout.totalH * s, r);
      rrSubPath(ctx, layout.pad * s, layout.pad * s, layout.qrTotal * s, layout.qrTotal * s, 0);
      ctx.fill("evenodd");
    } else {
      rr(ctx, 0, layout.barY * s, layout.totalW * s, layout.barH * s, r);
      ctx.fill();
    }
    const maxFontPx = layout.barH * 0.54 * s;
    const fitPx = (layout.totalW * 0.86 * s) / Math.max(1, caption.length * 0.62);
    const fontPx = Math.max(10, Math.min(maxFontPx, fitPx));
    ctx.fillStyle = frameCaptionInk(o.fg, o.bg);
    ctx.font = `800 ${fontPx.toFixed(1)}px Inter, system-ui, -apple-system, Helvetica, Arial, sans-serif`;
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText(caption, (layout.totalW / 2) * s, (layout.barY + layout.barH * 0.52) * s);
  }

  return canvas;
}

/* ------------------------------------------------------------------ */
/* Colour science (WCAG 2.2 contrast)                                  */
/* ------------------------------------------------------------------ */

export function hexToRgb(hex: string): [number, number, number] {
  let h = hex.replace("#", "").trim();
  if (h.length === 3) h = h.split("").map((c) => c + c).join("");
  const n = parseInt(h, 16);
  if (Number.isNaN(n) || h.length !== 6) return [0, 0, 0];
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

export function isValidHex(v: string): boolean {
  return /^#?([0-9a-f]{3}|[0-9a-f]{6})$/i.test(v.trim());
}

function channelLum(c: number): number {
  const s = c / 255;
  return s <= 0.03928 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4);
}

export function luminance(hex: string): number {
  const [r, g, b] = hexToRgb(hex);
  return 0.2126 * channelLum(r) + 0.7152 * channelLum(g) + 0.0722 * channelLum(b);
}

export function contrastRatio(a: string, b: string): number {
  const l1 = luminance(a);
  const l2 = luminance(b);
  const [hi, lo] = l1 > l2 ? [l1, l2] : [l2, l1];
  return (hi + 0.05) / (lo + 0.05);
}

/* ------------------------------------------------------------------ */
/* Export helpers                                                      */
/* ------------------------------------------------------------------ */

export function downloadBlob(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 4000);
}

export function canvasToBlob(canvas: HTMLCanvasElement): Promise<Blob> {
  return new Promise((resolve, reject) => {
    canvas.toBlob((b) => (b ? resolve(b) : reject(new Error("PNG encode failed"))), "image/png");
  });
}
