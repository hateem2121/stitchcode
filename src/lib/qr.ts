import { qrcodegen } from "./qrcodegen/qrcodegen";

/* ------------------------------------------------------------------ */
/* Types                                                               */
/* ------------------------------------------------------------------ */

export type ECLevel = "L" | "M" | "Q" | "H";
export type DotStyle = "square" | "rounded" | "dots";
export type CornerStyle = "square" | "rounded";
export type FgMode = "solid" | "linear" | "radial";

export interface QRRenderOptions {
  ec: ECLevel;
  /** quiet zone, in modules — spec minimum is 4 */
  margin: number;
  fg: string;
  /** foreground fill mode: solid colour, two-stop linear gradient, or radial gradient */
  fgMode?: FgMode;
  /** secondary foreground colour used when fgMode is "linear" or "radial" */
  fg2?: string;
  /** linear gradient angle in degrees (CSS convention: 0 = bottom→top, 90 = left→right, 135 = TL→BR) */
  fgAngle?: number;
  /** when true, corner finder outer frames and inner dots use eyeOuter / eyeInner */
  customEyeColors?: boolean;
  /** outer 7×7 finder frame colour when customEyeColors is enabled */
  eyeOuter?: string;
  /** inner 3×3 finder dot colour when customEyeColors is enabled */
  eyeInner?: string;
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

const FUNC_BIT = 1;
const FINDER_BIT = 2;
const functionalMaskCache = new Map<number, Uint8Array>();

/**
 * Precomputed flat Uint8Array of length size*size cached by version.
 * Bit 0 (FUNC_BIT): any functional pattern (finder, separator, alignment, timing, format, version).
 * Bit 1 (FINDER_BIT): finder + separator region (always a subset of FUNC_BIT).
 */
function getFunctionalMask(version: number, size: number): Uint8Array {
  const cached = functionalMaskCache.get(version);
  if (cached && cached.length === size * size) return cached;
  const mask = new Uint8Array(size * size);
  const centers = alignmentCenters(version);
  for (let y = 0; y < size; y++) {
    const row = y * size;
    for (let x = 0; x < size; x++) {
      if (inFinderRegion(x, y, size)) {
        mask[row + x] = FUNC_BIT | FINDER_BIT;
      } else if (isFunctional(x, y, size, centers)) {
        mask[row + x] = FUNC_BIT;
      }
    }
  }
  functionalMaskCache.set(version, mask);
  return mask;
}

/* ------------------------------------------------------------------ */
/* SVG renderer                                                        */
/* ------------------------------------------------------------------ */

const f = (n: number) => (Math.round(n * 1000) / 1000).toString();

/** Escape dynamic string content for SVG attributes (fg/bg colours etc.). */
const esc = (s: string) =>
  s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

/** Monotonic counter so multiple inline SVGs in one DOM never share a gradient ID. */
let nextGradientId = 0;

function linearGradientCoords(
  ox: number,
  oy: number,
  size: number,
  angleDeg: number,
): { x1: number; y1: number; x2: number; y2: number } {
  const norm = Number.isFinite(angleDeg) ? ((angleDeg % 360) + 360) % 360 : 45;
  const rad = (norm * Math.PI) / 180;
  /* CSS linear-gradient angle convention: 0deg points up (0, -1), 90deg points right (1, 0) */
  const dx = Math.sin(rad);
  const dy = -Math.cos(rad);
  const cx = ox + size / 2;
  const cy = oy + size / 2;
  const half = (size / 2) * (Math.abs(dx) + Math.abs(dy));
  return {
    x1: cx - dx * half,
    y1: cy - dy * half,
    x2: cx + dx * half,
    y2: cy + dy * half,
  };
}

function radialGradientCoords(
  ox: number,
  oy: number,
  size: number,
): { cx: number; cy: number; r: number } {
  return {
    cx: ox + size / 2,
    cy: oy + size / 2,
    r: size * Math.SQRT1_2,
  };
}

const BASE_ROUNDED_SUFFIX =
  "h.28a.3 .3 0 0 1 .3 .3v.28a.3 .3 0 0 1 -.3 .3h-.28a.3 .3 0 0 1 -.3 -.3v-.28a.3 .3 0 0 1 .3 -.3z";
const STITCH_ROUNDED_SUFFIX =
  "h.24a.17 .17 0 0 1 .17 .17v.24a.17 .17 0 0 1 -.17 .17h-.24a.17 .17 0 0 1 -.17 -.17v-.24a.17 .17 0 0 1 .17 -.17z";

function finderSVG(
  ox: number,
  oy: number,
  rounded: boolean,
  outerFill: string,
  innerFill: string,
  bg: string,
): string {
  const ro = rounded ? 2.3 : 0;
  const ri = rounded ? 1.5 : 0;
  const rc = rounded ? 1.05 : 0;
  return (
    `<rect x="${f(ox)}" y="${f(oy)}" width="7" height="7" rx="${ro}" fill="${outerFill}"/>` +
    `<rect x="${f(ox + 1)}" y="${f(oy + 1)}" width="5" height="5" rx="${ri}" fill="${bg}"/>` +
    `<rect x="${f(ox + 2)}" y="${f(oy + 2)}" width="3" height="3" rx="${rc}" fill="${innerFill}"/>`
  );
}

/**
 * Logo pass. Two philosophies:
 *
 * INLAY — the mark's cells replace the data modules (dark cell → dark module,
 * light cell → field). Every functional pattern — finders, separators,
 * alignment, timing, format rings, version blocks and the dark module — is
 * skipped and stays exactly as the encoder wrote it, because those patterns
 * have little or no error correction. Only true data modules are swapped.
 *
 * STITCH — the mark is dithered at `logoRes`× the module grid and laid down
 * first; then the *complete* code is repainted over it: functional patterns
 * as solid squares, and every data module as a centred dot in its own
 * polarity — dark modules in the ink colour, light modules in the field
 * colour. The picture peeks through the gaps of this two-colour lattice,
 * which maximises local contrast in both directions (the same "shrunken
 * module" trick that keeps dithered QR art scannable). Nothing is erased, so
 * the code stays readable at any error-correction level.
 */
function mergedLogoSVG(
  m: QRMatrix,
  o: QRRenderOptions,
  funcMask: Uint8Array,
  mg: number,
  fgFill: string,
  bg: string,
): string {
  if (!o.logoGrid || o.logoN < 3 || o.logoN > m.size) return "";
  if (o.logoMode === "stitch") return stitchLogoSVG(m, o, funcMask, mg, fgFill, bg);
  return inlayLogoSVG(m, o, funcMask, mg, fgFill);
}

function inlayLogoSVG(
  m: QRMatrix,
  o: QRRenderOptions,
  funcMask: Uint8Array,
  mg: number,
  fg: string,
): string {
  const region = o.logoN;
  const grid = o.logoGrid;
  if (!grid || grid.length !== region * region) return "";
  const size = m.size;
  const ox = Math.floor((size - region) / 2);
  const cmds: string[] = [];
  for (let j = 0; j < region; j++) {
    const y = ox + j;
    const py = mg + y;
    const maskRow = y * size;
    const rowOff = j * region;
    let i = 0;
    while (i < region) {
      if (funcMask[maskRow + ox + i] !== 0 || grid[rowOff + i] !== 1) {
        i++;
        continue;
      }
      const start = i;
      i++;
      while (i < region && funcMask[maskRow + ox + i] === 0 && grid[rowOff + i] === 1) {
        i++;
      }
      const len = i - start;
      cmds.push(`M${mg + ox + start} ${py}h${len}v1h-${len}z`);
    }
  }
  return cmds.length > 0 ? `<path d="${cmds.join("")}" fill="${fg}"/>` : "";
}

function stitchLogoSVG(
  m: QRMatrix,
  o: QRRenderOptions,
  funcMask: Uint8Array,
  mg: number,
  fg: string,
  bg: string,
): string {
  const n = o.logoN;
  const res = Math.max(1, Math.round(o.logoRes));
  const N = n * res;
  const grid = o.logoGrid;
  if (!grid || grid.length !== N * N) return "";
  const size = m.size;
  const ox = Math.floor((size - n) / 2);
  const u = 1 / res;
  const hStr = f(u + 0.02); /* slight overlap kills anti-aliasing seams */

  /* pass 1 — the dithered halftone (dark subpixels only; logo region starts clean),
     skipping cells under functional patterns */
  const xCoords = new Array<string>(N);
  const wCoords = new Array<string>(N + 1);
  for (let i = 0; i < N; i++) xCoords[i] = f(mg + ox + i * u);
  for (let len = 1; len <= N; len++) wCoords[len] = f(len * u + 0.02);

  const halftone: string[] = [];
  for (let j = 0; j < N; j++) {
    const my = ox + Math.floor(j / res);
    const maskRow = my * size;
    const rowOff = j * N;
    const ry = xCoords[j];
    let i = 0;
    while (i < N) {
      const mx = ox + Math.floor(i / res);
      if (funcMask[maskRow + mx] !== 0) {
        i = (Math.floor(i / res) + 1) * res;
        continue;
      }
      if (grid[rowOff + i] !== 1) {
        i++;
        continue;
      }
      const start = i;
      i++;
      while (
        i < N &&
        grid[rowOff + i] === 1 &&
        funcMask[maskRow + ox + Math.floor(i / res)] === 0
      ) {
        i++;
      }
      const rw = wCoords[i - start];
      halftone.push(`M${xCoords[start]} ${ry}h${rw}v${hStr}h-${rw}z`);
    }
  }

  /* pass 2 — the complete code over the image */
  const pass2Fg: string[] = [];
  const pass2Bg: string[] = [];
  const transparentBg = o.bg === "transparent";
  const dotStyle = o.dotStyle;
  const xOff = dotStyle === "dots" ? 0.23 : dotStyle === "rounded" ? 0.38 : 0.19;
  const yOff = dotStyle === "dots" ? 0.5 : dotStyle === "rounded" ? 0.21 : 0.19;
  const dotX = new Array<string>(n);
  for (let i = 0; i < n; i++) dotX[i] = f(mg + ox + i + xOff);

  for (let y = ox; y < ox + n; y++) {
    const maskRow = y * size;
    const Y = mg + y;
    const dotY = f(Y + yOff);
    let x = ox;
    while (x < ox + n) {
      const flag = funcMask[maskRow + x];
      if ((flag & FINDER_BIT) !== 0) {
        x++;
        continue;
      }
      if (flag !== 0) {
        /* alignment / timing / format / version stay solid for scan safety.
           Dark functional modules are already drawn in the base pass; repaint
           light functional modules when bg is opaque to clip any 0.02 halftone bleed. */
        if (!transparentBg && !m.get(x, y)) {
          const start = x;
          x++;
          while (
            x < ox + n &&
            funcMask[maskRow + x] === FUNC_BIT &&
            !m.get(x, y)
          ) {
            x++;
          }
          const len = x - start;
          pass2Bg.push(`M${mg + start} ${Y}h${len}v1h-${len}z`);
        } else {
          x++;
        }
        continue;
      }

      /* data modules as centred dots in their own polarity — dark ink dots
         and light field dots — so the code reads as a dense lattice and the
         picture only shows in the gaps */
      const dark = m.get(x, y);
      if (dark || !transparentBg) {
        const dx = dotX[x - ox];
        const target = dark ? pass2Fg : pass2Bg;
        if (dotStyle === "dots") {
          target.push(`M${dx} ${dotY}a.27 .27 0 1 0 .54 0a.27 .27 0 1 0 -.54 0z`);
        } else if (dotStyle === "rounded") {
          target.push(`M${dx} ${dotY}${STITCH_ROUNDED_SUFFIX}`);
        } else {
          target.push(`M${dx} ${dotY}h.62v.62h-.62z`);
        }
      }
      x++;
    }
  }

  let out = "";
  if (halftone.length > 0) out += `<path d="${halftone.join("")}" fill="${fg}"/>`;
  if (pass2Bg.length > 0) out += `<path d="${pass2Bg.join("")}" fill="${bg}"/>`;
  if (pass2Fg.length > 0) out += `<path d="${pass2Fg.join("")}" fill="${fg}"/>`;
  return out;
}

/**
 * Renders a QR matrix to an SVG string. Dynamic attribute content (fg/bg
 * colours, which originate from user input) is escaped via esc(); the two
 * innerHTML sinks (preview card, print sheet) additionally sanitize with
 * DOMPurify as defense-in-depth.
 */
export function renderSVG(m: QRMatrix, o: QRRenderOptions, px = 560): string {
  const size = m.size;
  const funcMask = getFunctionalMask(m.version, size);
  const mg = o.margin;
  const total = size + mg * 2;
  const crisp = o.dotStyle === "square" ? ` shape-rendering="crispEdges"` : "";
  const fg = esc(o.fg);
  const bg = esc(o.bg);

  const fgMode = o.fgMode ?? "solid";
  const fg2 = o.fg2 || o.fg;
  let defs = "";
  let fgFill = fg;

  if (fgMode === "linear") {
    const gradId = `qr-fg-${++nextGradientId}`;
    const { x1, y1, x2, y2 } = linearGradientCoords(mg, mg, size, o.fgAngle ?? 45);
    defs =
      `<defs><linearGradient id="${gradId}" gradientUnits="userSpaceOnUse" ` +
      `x1="${f(x1)}" y1="${f(y1)}" x2="${f(x2)}" y2="${f(y2)}">` +
      `<stop offset="0%" stop-color="${fg}"/>` +
      `<stop offset="100%" stop-color="${esc(fg2)}"/>` +
      `</linearGradient></defs>`;
    fgFill = `url(#${gradId})`;
  } else if (fgMode === "radial") {
    const gradId = `qr-fg-${++nextGradientId}`;
    const { cx, cy, r } = radialGradientCoords(mg, mg, size);
    defs =
      `<defs><radialGradient id="${gradId}" gradientUnits="userSpaceOnUse" ` +
      `cx="${f(cx)}" cy="${f(cy)}" r="${f(r)}">` +
      `<stop offset="0%" stop-color="${fg}"/>` +
      `<stop offset="100%" stop-color="${esc(fg2)}"/>` +
      `</radialGradient></defs>`;
    fgFill = `url(#${gradId})`;
  }

  const logoN = o.logoN;
  const logoRes = Math.max(1, Math.round(o.logoRes));
  const hasLogo =
    o.logoGrid !== null &&
    logoN >= 3 &&
    logoN <= size &&
    (o.logoMode === "stitch"
      ? o.logoGrid.length === logoN * logoRes * (logoN * logoRes)
      : o.logoGrid.length === logoN * logoN);
  const logoOx = hasLogo ? Math.floor((size - logoN) / 2) : -1;
  const logoEnd = hasLogo ? logoOx + logoN : -1;

  const isSquare = o.dotStyle === "square";
  const isDots = o.dotStyle === "dots";
  const basePath: string[] = [];

  for (let y = 0; y < size; y++) {
    const py = y + mg;
    const maskRow = y * size;
    const inLogoY = hasLogo && y >= logoOx && y < logoEnd;
    let x = 0;
    while (x < size) {
      if (!m.get(x, y)) {
        x++;
        continue;
      }
      const flag = funcMask[maskRow + x];
      if ((flag & FINDER_BIT) !== 0) {
        x++;
        continue;
      }
      const isFunc = flag !== 0;
      if (!isFunc && inLogoY && x >= logoOx && x < logoEnd) {
        x++;
        continue;
      }
      if (isFunc || isSquare) {
        const start = x;
        x++;
        while (x < size && m.get(x, y)) {
          const nextFlag = funcMask[maskRow + x];
          if ((nextFlag & FINDER_BIT) !== 0) break;
          const nextFunc = nextFlag !== 0;
          if (!nextFunc && (!isSquare || (inLogoY && x >= logoOx && x < logoEnd))) break;
          x++;
        }
        const len = x - start;
        basePath.push(`M${start + mg} ${py}h${len}v1h-${len}z`);
      } else {
        const px_ = x + mg;
        if (isDots) {
          basePath.push(`M${f(px_ + 0.06)} ${f(py + 0.5)}a.44 .44 0 1 0 .88 0a.44 .44 0 1 0 -.88 0z`);
        } else {
          basePath.push(`M${f(px_ + 0.36)} ${f(py + 0.06)}${BASE_ROUNDED_SUFFIX}`);
        }
        x++;
      }
    }
  }

  let body = defs + `<rect width="${total}" height="${total}" fill="${bg}"/>`;
  if (basePath.length > 0) body += `<path d="${basePath.join("")}" fill="${fgFill}"/>`;

  const roundedCorner = o.cornerStyle === "rounded";
  const eyeOuterFill = o.customEyeColors ? esc(o.eyeOuter || o.fg) : fgFill;
  const eyeInnerFill = o.customEyeColors ? esc(o.eyeInner || o.fg) : fgFill;

  body += finderSVG(mg, mg, roundedCorner, eyeOuterFill, eyeInnerFill, bg);
  body += finderSVG(mg + size - 7, mg, roundedCorner, eyeOuterFill, eyeInnerFill, bg);
  body += finderSVG(mg, mg + size - 7, roundedCorner, eyeOuterFill, eyeInnerFill, bg);

  if (hasLogo) body += mergedLogoSVG(m, o, funcMask, mg, fgFill, bg);

  return (
    `<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" ` +
    `viewBox="0 0 ${total} ${total}" width="${px}" height="${px}"${crisp} role="img" aria-label="QR code">` +
    body +
    `</svg>`
  );
}

/* ------------------------------------------------------------------ */
/* Canvas renderer (high-res PNG export)                               */
/* ------------------------------------------------------------------ */

function rr(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number,
) {
  const rad = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + rad, y);
  ctx.arcTo(x + w, y, x + w, y + h, rad);
  ctx.arcTo(x + w, y + h, x, y + h, rad);
  ctx.arcTo(x, y + h, x, y, rad);
  ctx.arcTo(x, y, x + w, y, rad);
  ctx.closePath();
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
  const total = m.size + o.margin * 2;
  const s = px / total;
  const canvas = document.createElement("canvas");
  canvas.width = px;
  canvas.height = px;
  const ctx = canvas.getContext("2d")!;
  const centers = alignmentCenters(m.version);

  ctx.fillStyle = o.bg;
  ctx.fillRect(0, 0, px, px);

  const fgMode = o.fgMode ?? "solid";
  const fg2 = o.fg2 || o.fg;
  let fgFill: string | CanvasGradient = o.fg;
  if (fgMode === "linear") {
    const { x1, y1, x2, y2 } = linearGradientCoords(o.margin * s, o.margin * s, m.size * s, o.fgAngle ?? 45);
    const grad = ctx.createLinearGradient(x1, y1, x2, y2);
    grad.addColorStop(0, o.fg);
    grad.addColorStop(1, fg2);
    fgFill = grad;
  } else if (fgMode === "radial") {
    const { cx, cy, r } = radialGradientCoords(o.margin * s, o.margin * s, m.size * s);
    const grad = ctx.createRadialGradient(cx, cy, 0, cx, cy, r);
    grad.addColorStop(0, o.fg);
    grad.addColorStop(1, fg2);
    fgFill = grad;
  }

  const module = (x: number, y: number, styled: boolean) => {
    const X = (x + o.margin) * s;
    const Y = (y + o.margin) * s;
    ctx.fillStyle = fgFill;
    if (o.dotStyle === "dots" && styled) {
      ctx.beginPath();
      ctx.arc(X + s / 2, Y + s / 2, s * 0.44, 0, Math.PI * 2);
      ctx.fill();
    } else if (o.dotStyle === "rounded" && styled) {
      rr(ctx, X + s * 0.06, Y + s * 0.06, s * 0.88, s * 0.88, s * 0.3);
      ctx.fill();
    } else {
      ctx.fillRect(X, Y, s + 0.5, s + 0.5);
    }
  };

  for (let y = 0; y < m.size; y++) {
    for (let x = 0; x < m.size; x++) {
      if (!m.get(x, y) || inFinderRegion(x, y, m.size)) continue;
      module(x, y, !isFunctional(x, y, m.size, centers));
    }
  }

  const eyeOuterFill: string | CanvasGradient = o.customEyeColors ? (o.eyeOuter || o.fg) : fgFill;
  const eyeInnerFill: string | CanvasGradient = o.customEyeColors ? (o.eyeInner || o.fg) : fgFill;

  const finder = (ox: number, oy: number) => {
    const X = (ox + o.margin) * s;
    const Y = (oy + o.margin) * s;
    const rounded = o.cornerStyle === "rounded";
    ctx.fillStyle = eyeOuterFill;
    rr(ctx, X, Y, 7 * s, 7 * s, rounded ? 2.3 * s : 0);
    ctx.fill();
    ctx.fillStyle = o.bg;
    rr(ctx, X + s, Y + s, 5 * s, 5 * s, rounded ? 1.5 * s : 0);
    ctx.fill();
    ctx.fillStyle = eyeInnerFill;
    rr(ctx, X + 2 * s, Y + 2 * s, 3 * s, 3 * s, rounded ? 1.05 * s : 0);
    ctx.fill();
  };

  finder(0, 0);
  finder(m.size - 7, 0);
  finder(0, m.size - 7);

  /* logo — inlay replaces data modules; stitch lays a halftone down and
     repaints the complete code over it */
  if (o.logoGrid && o.logoN >= 3 && o.logoN <= m.size) {
    if (o.logoMode === "stitch") {
      const n = o.logoN;
      const res = Math.max(1, Math.round(o.logoRes));
      const N = n * res;
      if (o.logoGrid.length === N * N) {
        const ox = Math.floor((m.size - n) / 2);
        const u = s / res;
        const w = u + 0.5;
        for (let j = 0; j < N; j++) {
          for (let i = 0; i < N; i++) {
            const mx = ox + Math.floor(i / res);
            const my = ox + Math.floor(j / res);
            if (isFunctional(mx, my, m.size, centers)) continue;
            ctx.fillStyle = o.logoGrid[j * N + i] === 1 ? fgFill : o.bg;
            ctx.fillRect((ox + i / res + o.margin) * s, (ox + j / res + o.margin) * s, w, w);
          }
        }
        for (let y = ox; y < ox + n; y++) {
          for (let x = ox; x < ox + n; x++) {
            if (inFinderRegion(x, y, m.size)) continue;
            const X = (x + o.margin) * s;
            const Y = (y + o.margin) * s;
            if (isFunctional(x, y, m.size, centers)) {
              ctx.fillStyle = m.get(x, y) ? fgFill : o.bg;
              ctx.fillRect(X, Y, s + 0.5, s + 0.5);
            } else {
              /* dark ink dots AND light field dots — the two-colour lattice */
              const dark = m.get(x, y);
              if (!dark && o.bg === "transparent") continue;
              ctx.fillStyle = dark ? fgFill : o.bg;
              if (o.dotStyle === "dots") {
                ctx.beginPath();
                ctx.arc(X + s / 2, Y + s / 2, s * 0.27, 0, Math.PI * 2);
                ctx.fill();
              } else if (o.dotStyle === "rounded") {
                rr(ctx, X + s * 0.21, Y + s * 0.21, s * 0.58, s * 0.58, s * 0.17);
                ctx.fill();
              } else {
                ctx.fillRect(X + s * 0.19, Y + s * 0.19, s * 0.62, s * 0.62);
              }
            }
          }
        }
      }
    } else {
      const region = o.logoN;
      if (o.logoGrid.length === region * region) {
        const ox = Math.floor((m.size - region) / 2);
        for (let j = 0; j < region; j++) {
          for (let i = 0; i < region; i++) {
            const x = ox + i;
            const y = ox + j;
            /* only true data modules may be swapped — functional patterns stay intact */
            if (isFunctional(x, y, m.size, centers)) continue;
            const dark = o.logoGrid[j * region + i] === 1;
            ctx.fillStyle = dark ? fgFill : o.bg;
            ctx.fillRect((x + o.margin) * s, (y + o.margin) * s, s + 0.5, s + 0.5);
          }
        }
      }
    }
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

export interface ForegroundColorSpec {
  fg: string;
  fgMode?: FgMode;
  fg2?: string;
  customEyeColors?: boolean;
  eyeOuter?: string;
  eyeInner?: string;
}

/**
 * Returns every active foreground colour used by the current style:
 * primary `fg`, secondary `fg2` in gradient modes, and `eyeOuter` + `eyeInner`
 * when custom corner eye colours are enabled.
 */
export function activeForegroundColors(spec: ForegroundColorSpec): string[] {
  const colors = [spec.fg];
  if (spec.fgMode === "linear" || spec.fgMode === "radial") {
    if (spec.fg2) colors.push(spec.fg2);
  }
  if (spec.customEyeColors) {
    if (spec.eyeOuter) colors.push(spec.eyeOuter);
    if (spec.eyeInner) colors.push(spec.eyeInner);
  }
  return colors;
}

/**
 * Worst-case (minimum) WCAG contrast ratio across every active foreground
 * colour against the target background or substrate.
 */
export function minForegroundContrast(spec: ForegroundColorSpec, bg: string): number {
  const colors = activeForegroundColors(spec);
  let min = Infinity;
  for (const c of colors) {
    const r = contrastRatio(c, bg);
    if (r < min) min = r;
  }
  return min === Infinity ? 0 : min;
}

/**
 * True only when every active foreground colour is darker than the target
 * background (normal dark-on-light QR polarity).
 */
export function hasDarkOnLightPolarity(spec: ForegroundColorSpec, bg: string): boolean {
  const bgLum = luminance(bg);
  return activeForegroundColors(spec).every((c) => luminance(c) < bgLum);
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
