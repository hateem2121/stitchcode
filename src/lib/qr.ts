import { qrcodegen } from "./qrcodegen/qrcodegen";

/* ------------------------------------------------------------------ */
/* Types                                                               */
/* ------------------------------------------------------------------ */

export type ECLevel = "L" | "M" | "Q" | "H";
export type DotStyle =
  | "square"
  | "rounded"
  | "dots"
  | "classy"
  | "diamond"
  | "extra-rounded"
  | "bars";
export type EyeFrameStyle = "square" | "rounded" | "extra-rounded" | "leaf" | "circle";
export type EyeBallStyle = "square" | "rounded" | "dot" | "diamond" | "leaf";
/** @deprecated Legacy coupled finder style; kept for backwards compatibility. */
export type CornerStyle = "square" | "rounded";
export type FrameStyle = "none" | "bottom" | "top" | "box";

/** Per-corner radii in [topLeft, topRight, bottomRight, bottomLeft] order. */
export type CornerRadii = [number, number, number, number];

export interface QRRenderOptions {
  /** quiet zone, in modules — spec minimum is 4 */
  margin: number;
  fg: string;
  bg: string;
  dotStyle: DotStyle;
  /** Independent outer 7×7 finder frame shape (falls back to legacy cornerStyle or "square"). */
  eyeFrameStyle?: EyeFrameStyle;
  /** Independent inner 3×3 finder eye ball shape (falls back to legacy cornerStyle or "square"). */
  eyeBallStyle?: EyeBallStyle;
  /** @deprecated Legacy coupled corner style; mapped to eyeFrameStyle/eyeBallStyle when omitted. */
  cornerStyle?: CornerStyle;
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
  /** ISO/IEC 15415:2024 Print Growth compensation: module inset fraction (0–0.12) */
  dotGain?: number;
  /** Optional Print Pro call-to-action frame rendered outside the quiet zone */
  frameStyle?: FrameStyle;
  /** Optional caption rendered inside the frame bar */
  frameText?: string;
  /** Optional independent frame fill hex colour (defaults to `fg`) */
  frameColor?: string;
  /** Optional independent caption ink hex colour (defaults to automatic `frameCaptionInk`) */
  frameTextColor?: string;
}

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

interface LogoRasterOptions {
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

const IMAGE_CACHE_MAX = 8;
const RGBA_CACHE_MAX = 8;

const imageCache = new Map<string, Promise<HTMLImageElement>>();
const rgbaCache = new Map<string, Promise<Uint8ClampedArray>>();

function lruGet<V>(map: Map<string, V>, key: string): V | undefined {
  const val = map.get(key);
  if (val === undefined) return undefined;
  map.delete(key);
  map.set(key, val);
  return val;
}

function lruSet<V>(map: Map<string, V>, key: string, val: V, max: number): void {
  if (map.has(key)) map.delete(key);
  map.set(key, val);
  if (map.size > max) {
    const oldest = map.keys().next().value;
    if (oldest !== undefined) map.delete(oldest);
  }
}

/** Clears the decoded-image and downscaled-RGBA LRU caches (primarily for tests). */
export function clearLogoRasterCaches(): void {
  imageCache.clear();
  rgbaCache.clear();
}

function loadLogoRgba(
  src: string,
  N: number,
  bg: string,
): Promise<Uint8ClampedArray> {
  const key = `${src}\0${N}\0${bg}`;
  const cached = lruGet(rgbaCache, key);
  if (cached) return cached;

  const promise = (async () => {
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
    return data;
  })();

  lruSet(rgbaCache, key, promise, RGBA_CACHE_MAX);
  void promise.catch(() => {
    if (rgbaCache.get(key) === promise) rgbaCache.delete(key);
  });
  return promise;
}

/**
 * Pure binarisation pass over an N×N RGBA pixel buffer. Does not mutate `data`.
 */
export function binarizeLogoRgba(
  data: Uint8ClampedArray,
  N: number,
  threshold: number,
  bg: string,
  edge: LogoEdge,
  opts: Pick<LogoRasterOptions, "brightness" | "contrast" | "fade"> = {},
): Uint8Array {
  const brightness = opts.brightness ?? 1;
  const contrast = opts.contrast ?? 1;
  const fade = Math.min(0.95, Math.max(0, opts.fade ?? 0));
  /* luminance of the stock the image is composited onto — the wash target */
  const washTarget = bg === "transparent" ? 1 : luminance(bg);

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

/**
 * Rasterise an image into an n×n module grid.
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
  const data = await loadLogoRgba(src, N, bg);
  return binarizeLogoRgba(data, N, threshold, bg, edge, opts);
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
  { label: string; recovery: string; capacity: string }
> = {
  L: { label: "Low", recovery: "≈ 7% damage", capacity: "100% capacity" },
  M: { label: "Medium", recovery: "≈ 15% damage", capacity: "≈ 79% capacity" },
  Q: { label: "High", recovery: "≈ 25% damage", capacity: "≈ 58% capacity" },
  H: { label: "Max", recovery: "≈ 30% damage", capacity: "≈ 43% capacity" },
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
 *  the per-Reed-Solomon-block gate in qrSafety.ts). */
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

function inVersionRegion(x: number, y: number, size: number): boolean {
  if (size < 45) return false;
  return (
    (y <= 5 && x >= size - 11 && x <= size - 9) ||
    (x <= 5 && y >= size - 11 && y <= size - 9)
  );
}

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
/* Shared compact geometry helpers (reused by SVG, Canvas & PDF)       */
/* ------------------------------------------------------------------ */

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

interface LayoutMetrics {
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

export interface FrameRect {
  x: number;
  y: number;
  w: number;
  h: number;
}

export interface FrameLayout {
  style: Exclude<FrameStyle, "none">;
  caption: string;
  cornerRadius: number;
  fill: string;
  ink: string;
  outer: FrameRect;
  cutout: FrameRect;
  bar: FrameRect;
  fontModules: number;
  charWidthRatio: number;
  captionX: number;
  captionY: number;
}

const FRAME_CAPTION_CHAR_WIDTH = 0.62;

export function normalizeHexColor(v: string | null | undefined): string | null {
  if (!v) return null;
  const trimmed = v.trim();
  if (!isValidHex(trimmed)) return null;
  const h = trimmed.replace(/^#/, "").toLowerCase();
  return `#${h.length === 3 ? h.split("").map((c) => c + c).join("") : h}`;
}

/**
 * Resolves effective frame fill and caption ink colours, falling back to `fg`
 * and automatic `frameCaptionInk(fill, bg)` when optional overrides are unset
 * or invalid.
 */
export function resolveFrameColors(options: {
  fg: string;
  bg: string;
  frameColor?: string | null;
  frameTextColor?: string | null;
}): { fill: string; ink: string } {
  const fill = normalizeHexColor(options.frameColor) ?? options.fg;
  const ink = normalizeHexColor(options.frameTextColor) ?? frameCaptionInk(fill, options.bg);
  return { fill, ink };
}

/**
 * Shared CTA frame geometry and caption sizing (in module units) used by SVG,
 * Canvas, and PDF renderers. Returns `null` when `frameStyle` is `"none"`.
 */
export function computeFrameLayout(
  o: QRRenderOptions,
  layout: LayoutMetrics,
  captionTransform?: (raw: string) => string,
): FrameLayout | null {
  const style = o.frameStyle ?? "none";
  if (style === "none") return null;
  const rawCaption = (o.frameText ?? "SCAN ME").trim().slice(0, 32) || "SCAN ME";
  const caption = (captionTransform ? captionTransform(rawCaption).trim() : rawCaption) || "SCAN ME";
  const cornerRadius = Math.min(1.4, layout.barH * 0.25);
  const { fill, ink } = resolveFrameColors(o);
  const maxFontModules = layout.barH * 0.54;
  const fitFontModules = (layout.totalW * 0.86) / Math.max(1, caption.length * FRAME_CAPTION_CHAR_WIDTH);
  return {
    style,
    caption,
    cornerRadius,
    fill,
    ink,
    outer: { x: 0, y: 0, w: layout.totalW, h: layout.totalH },
    cutout: { x: layout.pad, y: layout.pad, w: layout.qrTotal, h: layout.qrTotal },
    bar: { x: 0, y: layout.barY, w: layout.totalW, h: layout.barH },
    fontModules: Math.min(maxFontModules, fitFontModules),
    charWidthRatio: FRAME_CAPTION_CHAR_WIDTH,
    captionX: layout.totalW / 2,
    captionY: layout.barY + layout.barH * 0.52,
  };
}

/* ------------------------------------------------------------------ */
/* Shared QR draw plan (1-to-1 SVG + Canvas + PDF parity)              */
/* ------------------------------------------------------------------ */

export type SeamRole = "none" | "background" | "module" | "halftone";

export type DrawCommand =
  | {
      kind: "rect";
      x: number;
      y: number;
      w: number;
      h: number;
      fill: string;
      seam: SeamRole;
    }
  | {
      kind: "roundRect";
      x: number;
      y: number;
      w: number;
      h: number;
      rx: number | CornerRadii;
      fill: string;
      seam: "none";
    }
  | {
      kind: "circle";
      cx: number;
      cy: number;
      r: number;
      fill: string;
      seam: "none";
    }
  | {
      kind: "polygon";
      points: Array<[number, number]>;
      fill: string;
      seam: "none";
    }
  | {
      kind: "evenOddFinder";
      x: number;
      y: number;
      rOuter: number | CornerRadii;
      rInner: number | CornerRadii;
      gain: number;
      fill: string;
    };

export interface QRDrawPlan {
  layout: LayoutMetrics;
  commands: DrawCommand[];
}

/** Resolve independent eye frame and eye ball styles, falling back to legacy cornerStyle. */
export function resolveEyeStyles(
  o: Pick<QRRenderOptions, "eyeFrameStyle" | "eyeBallStyle" | "cornerStyle">,
): { eyeFrameStyle: EyeFrameStyle; eyeBallStyle: EyeBallStyle } {
  const legacy: "square" | "rounded" = o.cornerStyle === "rounded" ? "rounded" : "square";
  return {
    eyeFrameStyle: o.eyeFrameStyle ?? legacy,
    eyeBallStyle: o.eyeBallStyle ?? legacy,
  };
}

/** Clamp uniform or per-corner [tl, tr, br, bl] radii to fit within [w, h] without arc overlap. */
export function normalizeCornerRadii(
  rx: number | CornerRadii,
  w: number,
  h: number,
): CornerRadii {
  let [tl, tr, br, bl] = Array.isArray(rx) ? rx : [rx, rx, rx, rx];
  tl = Math.max(0, tl);
  tr = Math.max(0, tr);
  br = Math.max(0, br);
  bl = Math.max(0, bl);
  const scale = Math.min(
    1,
    tl + tr > 0 ? w / (tl + tr) : 1,
    bl + br > 0 ? w / (bl + br) : 1,
    tl + bl > 0 ? h / (tl + bl) : 1,
    tr + br > 0 ? h / (tr + br) : 1,
  );
  return [tl * scale, tr * scale, br * scale, bl * scale];
}

const DATA_DOT_RADIUS = 0.44;
const DATA_ROUNDED_OFFSET = 0.06;
const DATA_ROUNDED_SIZE = 0.88;
const DATA_ROUNDED_RADIUS = 0.3;
const DATA_DIAMOND_HALF = 0.48;
const DATA_BAR_HEIGHT = 0.84;
const DATA_BAR_END_INSET = 0.06;

const FINDER_OUTER_RADIUS = 2.3;
const FINDER_INNER_RADIUS = 1.5;
const FINDER_EXTRA_OUTER_RADIUS = 2.9;
const FINDER_EXTRA_INNER_RADIUS = 2.0;
const FINDER_LEAF_OUTER_RADIUS = 2.4;
const FINDER_LEAF_INNER_RADIUS = 1.5;
const FINDER_CENTER_RADIUS = 1.05;
const FINDER_LEAF_CENTER_RADIUS = 1.35;

const STITCH_DOT_RADIUS = 0.27;
const STITCH_ROUNDED_SIZE = 0.58;
const STITCH_ROUNDED_RADIUS = 0.17;
const STITCH_SQUARE_OFFSET = 0.19;
const STITCH_SQUARE_SIZE = 0.62;
const STITCH_DIAMOND_HALF = 0.34;
const STITCH_BAR_WIDTH = 0.68;
const STITCH_BAR_HEIGHT = 0.52;

export const SVG_HALFTONE_OVERLAP = 0.02;
const CANVAS_SEAM_OVERLAP_PX = 0.5;

function diamondPoints(cx: number, cy: number, half: number): Array<[number, number]> {
  return [
    [cx, cy - half],
    [cx + half, cy],
    [cx, cy + half],
    [cx - half, cy],
  ];
}

function pushFinderFrameCommand(
  commands: DrawCommand[],
  ox: number,
  oy: number,
  eyeFrameStyle: EyeFrameStyle,
  fill: string,
  gain: number,
): void {
  let rOuter: number | CornerRadii = 0;
  let rInner: number | CornerRadii = 0;

  if (eyeFrameStyle === "rounded") {
    rOuter = FINDER_OUTER_RADIUS;
    rInner = FINDER_INNER_RADIUS;
  } else if (eyeFrameStyle === "extra-rounded") {
    rOuter = FINDER_EXTRA_OUTER_RADIUS;
    rInner = FINDER_EXTRA_INNER_RADIUS;
  } else if (eyeFrameStyle === "leaf") {
    rOuter = [0, FINDER_LEAF_OUTER_RADIUS, 0, FINDER_LEAF_OUTER_RADIUS];
    rInner = [0, FINDER_LEAF_INNER_RADIUS, 0, FINDER_LEAF_INNER_RADIUS];
  } else if (eyeFrameStyle === "circle") {
    rOuter = (7 - gain) / 2;
    rInner = (5 + gain) / 2;
  }

  commands.push({
    kind: "evenOddFinder",
    x: ox,
    y: oy,
    rOuter,
    rInner,
    gain,
    fill,
  });
}

function pushFinderBallCommand(
  commands: DrawCommand[],
  ox: number,
  oy: number,
  eyeBallStyle: EyeBallStyle,
  fill: string,
  gain: number,
): void {
  const g = gain / 2;
  const x = ox + 2 + g;
  const y = oy + 2 + g;
  const side = 3 - gain;
  const cx = ox + 3.5;
  const cy = oy + 3.5;

  if (eyeBallStyle === "dot") {
    commands.push({
      kind: "circle",
      cx,
      cy,
      r: side / 2,
      fill,
      seam: "none",
    });
  } else if (eyeBallStyle === "diamond") {
    commands.push({
      kind: "polygon",
      points: diamondPoints(cx, cy, side / 2),
      fill,
      seam: "none",
    });
  } else if (eyeBallStyle === "rounded") {
    commands.push({
      kind: "roundRect",
      x,
      y,
      w: side,
      h: side,
      rx: FINDER_CENTER_RADIUS,
      fill,
      seam: "none",
    });
  } else if (eyeBallStyle === "leaf") {
    commands.push({
      kind: "roundRect",
      x,
      y,
      w: side,
      h: side,
      rx: [0, FINDER_LEAF_CENTER_RADIUS, 0, FINDER_LEAF_CENTER_RADIUS],
      fill,
      seam: "none",
    });
  } else {
    commands.push({
      kind: "rect",
      x,
      y,
      w: side,
      h: side,
      fill,
      seam: "none",
    });
  }
}

function pushLogoCommands(
  commands: DrawCommand[],
  m: QRMatrix,
  o: QRRenderOptions,
  funcMask: Uint8Array,
  ox0: number,
  oy0: number,
  gain: number,
): void {
  const grid = o.logoGrid;
  if (!grid || o.logoN < 3 || o.logoN > m.size) return;
  const size = m.size;
  const g = gain / 2;

  if (o.logoMode === "stitch") {
    const n = o.logoN;
    const res = Math.max(1, Math.round(o.logoRes));
    const N = n * res;
    if (grid.length !== N * N) return;
    const ox = Math.floor((size - n) / 2);
    const u = 1 / res;
    const transparentBg = o.bg === "transparent";

    /* pass 1 — dithered halftone (dark subpixels only; skipping functional patterns).
       On transparent backgrounds, geometrically punch out the 0.62×0.62 center of
       every light data module so dark halftone ink never clouds it. */
    if (!transparentBg) {
      for (let j = 0; j < N; j++) {
        const my = ox + Math.floor(j / res);
        const maskRow = my * size;
        const rowOff = j * N;
        const ry = oy0 + ox + j * u;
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
          commands.push({
            kind: "rect",
            x: ox0 + ox + start * u,
            y: ry,
            w: (i - start) * u,
            h: u,
            fill: o.fg,
            seam: "halftone",
          });
        }
      }
    } else {
      const pad = SVG_HALFTONE_OVERLAP;
      for (let j = 0; j < N; j++) {
        const my = ox + Math.floor(j / res);
        const maskRow = my * size;
        const rowOff = j * N;
        for (let i = 0; i < N; i++) {
          if (grid[rowOff + i] !== 1) continue;
          const mx = ox + Math.floor(i / res);
          if (funcMask[maskRow + mx] !== 0) continue;
          const rx = ox0 + ox + i * u;
          const ry = oy0 + ox + j * u;
          const rw = u + pad;
          if (!m.get(mx, my)) {
            for (const [px_, py_, pw, ph] of subtractRect(
              rx,
              ry,
              rw,
              rw,
              ox0 + mx + STITCH_SQUARE_OFFSET,
              oy0 + my + STITCH_SQUARE_OFFSET,
              STITCH_SQUARE_SIZE,
              STITCH_SQUARE_SIZE,
            )) {
              commands.push({
                kind: "rect",
                x: px_,
                y: py_,
                w: pw,
                h: ph,
                fill: o.fg,
                seam: "none",
              });
            }
          } else {
            commands.push({
              kind: "rect",
              x: rx,
              y: ry,
              w: rw,
              h: rw,
              fill: o.fg,
              seam: "none",
            });
          }
        }
      }
    }

    /* pass 2 — complete code lattice over the halftone, grouped by polarity */
    const pass2Bg: DrawCommand[] = [];
    const pass2Fg: DrawCommand[] = [];
    const dotSquare = Math.max(0.4, STITCH_SQUARE_SIZE - gain);
    const dotOffset = (1 - dotSquare) / 2;

    for (let y = ox; y < ox + n; y++) {
      const maskRow = y * size;
      const Y = oy0 + y;
      let x = ox;
      while (x < ox + n) {
        const flag = funcMask[maskRow + x];
        if ((flag & FINDER_BIT) !== 0) {
          x++;
          continue;
        }
        if (flag !== 0) {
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
            pass2Bg.push({
              kind: "rect",
              x: ox0 + start,
              y: Y,
              w: x - start,
              h: 1,
              fill: o.bg,
              seam: "module",
            });
          } else {
            x++;
          }
          continue;
        }

        const dark = m.get(x, y);
        if (dark || !transparentBg) {
          const X = ox0 + x;
          const fill = dark ? o.fg : o.bg;
          const target = dark ? pass2Fg : pass2Bg;
          if (o.dotStyle === "dots") {
            target.push({
              kind: "circle",
              cx: X + 0.5,
              cy: Y + 0.5,
              r: Math.max(0.18, STITCH_DOT_RADIUS - (dark ? g : 0)),
              fill,
              seam: "none",
            });
          } else if (o.dotStyle === "rounded") {
            const w = Math.max(0.4, STITCH_ROUNDED_SIZE - (dark ? gain : 0));
            const off = (1 - w) / 2;
            target.push({
              kind: "roundRect",
              x: X + off,
              y: Y + off,
              w,
              h: w,
              rx: STITCH_ROUNDED_RADIUS,
              fill,
              seam: "none",
            });
          } else if (o.dotStyle === "extra-rounded") {
            const w = Math.max(0.4, STITCH_ROUNDED_SIZE - (dark ? gain : 0));
            const off = (1 - w) / 2;
            target.push({
              kind: "roundRect",
              x: X + off,
              y: Y + off,
              w,
              h: w,
              rx: w * 0.45,
              fill,
              seam: "none",
            });
          } else if (o.dotStyle === "classy") {
            const w = Math.max(0.4, STITCH_SQUARE_SIZE - (dark ? gain : 0));
            const off = (1 - w) / 2;
            const r = w * 0.45;
            target.push({
              kind: "roundRect",
              x: X + off,
              y: Y + off,
              w,
              h: w,
              rx: [r, 0, r, 0],
              fill,
              seam: "none",
            });
          } else if (o.dotStyle === "diamond") {
            const half = Math.max(0.22, STITCH_DIAMOND_HALF - (dark ? g : 0));
            target.push({
              kind: "polygon",
              points: diamondPoints(X + 0.5, Y + 0.5, half),
              fill,
              seam: "none",
            });
          } else if (o.dotStyle === "bars") {
            const w = Math.max(0.46, STITCH_BAR_WIDTH - (dark ? gain : 0));
            const h = Math.max(0.36, STITCH_BAR_HEIGHT - (dark ? gain : 0));
            target.push({
              kind: "roundRect",
              x: X + (1 - w) / 2,
              y: Y + (1 - h) / 2,
              w,
              h,
              rx: h / 2,
              fill,
              seam: "none",
            });
          } else if (dark) {
            target.push({
              kind: "rect",
              x: X + dotOffset,
              y: Y + dotOffset,
              w: dotSquare,
              h: dotSquare,
              fill,
              seam: "none",
            });
          } else {
            target.push({
              kind: "rect",
              x: X + STITCH_SQUARE_OFFSET,
              y: Y + STITCH_SQUARE_OFFSET,
              w: STITCH_SQUARE_SIZE,
              h: STITCH_SQUARE_SIZE,
              fill,
              seam: "none",
            });
          }
        }
        x++;
      }
    }

    for (const cmd of pass2Bg) commands.push(cmd);
    for (const cmd of pass2Fg) commands.push(cmd);
    return;
  }

  /* inlay — replace non-functional data modules in the centred logo region */
  const region = o.logoN;
  if (grid.length !== region * region) return;
  const ox = Math.floor((size - region) / 2);
  if (gain === 0) {
    for (let j = 0; j < region; j++) {
      const y = ox + j;
      const py = oy0 + y;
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
        commands.push({
          kind: "rect",
          x: ox0 + ox + start,
          y: py,
          w: i - start,
          h: 1,
          fill: o.fg,
          seam: "module",
        });
      }
    }
  } else {
    const sz = 1 - gain;
    for (let j = 0; j < region; j++) {
      const y = ox + j;
      const maskRow = y * size;
      const rowOff = j * region;
      for (let i = 0; i < region; i++) {
        if (funcMask[maskRow + ox + i] !== 0 || grid[rowOff + i] !== 1) continue;
        commands.push({
          kind: "rect",
          x: ox0 + ox + i + g,
          y: oy0 + y + g,
          w: sz,
          h: sz,
          fill: o.fg,
          seam: "none",
        });
      }
    }
  }
}

/**
 * Computes the complete renderer-agnostic QR draw plan in module-grid
 * coordinates: optional background fill, data/functional modules, three hollow
 * even-odd finder rings, and inlay or two-pass stitch logo compositing.
 */
export function buildDrawPlan(m: QRMatrix, o: QRRenderOptions): QRDrawPlan {
  const size = m.size;
  const funcMask = getFunctionalMask(m.version, size);
  const layout = layoutMetrics(size, o.margin, o.frameStyle ?? "none");
  const ox0 = layout.qrOffsetX;
  const oy0 = layout.qrOffsetY;
  const gain = clampDotGain(o.dotGain);
  const g = gain / 2;
  const commands: DrawCommand[] = [];

  if (o.bg !== "transparent") {
    commands.push({
      kind: "rect",
      x: 0,
      y: 0,
      w: layout.totalW,
      h: layout.totalH,
      fill: o.bg,
      seam: "background",
    });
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
  const isBars = o.dotStyle === "bars";
  const isDiamond = o.dotStyle === "diamond";
  const isClassy = o.dotStyle === "classy";
  const isExtraRounded = o.dotStyle === "extra-rounded";

  const hasConnectedNeighbor = (nx: number, ny: number): boolean => {
    if (nx < 0 || nx >= size || ny < 0 || ny >= size) return false;
    if (!m.get(nx, ny)) return false;
    const nf = funcMask[ny * size + nx];
    if ((nf & FINDER_BIT) !== 0) return false;
    if (nf === 0 && hasLogo && nx >= logoOx && nx < logoEnd && ny >= logoOx && ny < logoEnd) {
      return false;
    }
    return true;
  };

  for (let y = 0; y < size; y++) {
    const py = y + oy0;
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
        if (gain === 0) {
          const start = x;
          x++;
          while (x < size && m.get(x, y)) {
            const nextFlag = funcMask[maskRow + x];
            if ((nextFlag & FINDER_BIT) !== 0) break;
            const nextFunc = nextFlag !== 0;
            if (!nextFunc && (!isSquare || (inLogoY && x >= logoOx && x < logoEnd))) break;
            x++;
          }
          commands.push({
            kind: "rect",
            x: start + ox0,
            y: py,
            w: x - start,
            h: 1,
            fill: o.fg,
            seam: "module",
          });
        } else {
          commands.push({
            kind: "rect",
            x: x + ox0 + g,
            y: py + g,
            w: 1 - gain,
            h: 1 - gain,
            fill: o.fg,
            seam: "none",
          });
          x++;
        }
      } else if (isBars) {
        const start = x;
        x++;
        while (x < size && m.get(x, y)) {
          const nextFlag = funcMask[maskRow + x];
          if (nextFlag !== 0) break;
          if (inLogoY && x >= logoOx && x < logoEnd) break;
          x++;
        }
        const runLen = x - start;
        const h = Math.max(0.65, DATA_BAR_HEIGHT - gain);
        const endInset = DATA_BAR_END_INSET + g;
        const w = Math.max(h, runLen - endInset * 2);
        commands.push({
          kind: "roundRect",
          x: start + ox0 + (runLen - w) / 2,
          y: py + (1 - h) / 2,
          w,
          h,
          rx: h / 2,
          fill: o.fg,
          seam: "none",
        });
      } else {
        const px_ = x + ox0;
        if (isDots) {
          commands.push({
            kind: "circle",
            cx: px_ + 0.5,
            cy: py + 0.5,
            r: Math.max(0.28, DATA_DOT_RADIUS - g),
            fill: o.fg,
            seam: "none",
          });
        } else if (isDiamond) {
          const half = Math.max(0.32, DATA_DIAMOND_HALF - g);
          commands.push({
            kind: "polygon",
            points: diamondPoints(px_ + 0.5, py + 0.5, half),
            fill: o.fg,
            seam: "none",
          });
        } else if (isClassy || isExtraRounded) {
          const top = hasConnectedNeighbor(x, y - 1);
          const right = hasConnectedNeighbor(x + 1, y);
          const bottom = hasConnectedNeighbor(x, y + 1);
          const left = hasConnectedNeighbor(x - 1, y);
          const insetL = left ? 0 : g;
          const insetR = right ? 0 : g;
          const insetT = top ? 0 : g;
          const insetB = bottom ? 0 : g;
          const rw = 1 - insetL - insetR;
          const rh = 1 - insetT - insetB;
          const maxR = Math.min(0.48, rw * 0.48, rh * 0.48);
          const tl = !top && !left ? maxR : 0;
          const tr = isExtraRounded && !top && !right ? maxR : 0;
          const br = !bottom && !right ? maxR : 0;
          const bl = isExtraRounded && !bottom && !left ? maxR : 0;
          if (tl === 0 && tr === 0 && br === 0 && bl === 0) {
            commands.push({
              kind: "rect",
              x: px_ + insetL,
              y: py + insetT,
              w: rw,
              h: rh,
              fill: o.fg,
              seam: gain === 0 ? "module" : "none",
            });
          } else {
            commands.push({
              kind: "roundRect",
              x: px_ + insetL,
              y: py + insetT,
              w: rw,
              h: rh,
              rx: [tl, tr, br, bl],
              fill: o.fg,
              seam: "none",
            });
          }
        } else {
          const w = Math.max(0.65, DATA_ROUNDED_SIZE - gain);
          const off = gain === 0 ? DATA_ROUNDED_OFFSET : (1 - w) / 2;
          commands.push({
            kind: "roundRect",
            x: px_ + off,
            y: py + off,
            w,
            h: w,
            rx: DATA_ROUNDED_RADIUS,
            fill: o.fg,
            seam: "none",
          });
        }
        x++;
      }
    }
  }

  const { eyeFrameStyle, eyeBallStyle } = resolveEyeStyles(o);
  const finderOrigins: Array<[number, number]> = [
    [ox0, oy0],
    [ox0 + size - 7, oy0],
    [ox0, oy0 + size - 7],
  ];
  for (const [fx, fy] of finderOrigins) {
    pushFinderBallCommand(commands, fx, fy, eyeBallStyle, o.fg, gain);
  }
  for (const [fx, fy] of finderOrigins) {
    pushFinderFrameCommand(commands, fx, fy, eyeFrameStyle, o.fg, gain);
  }

  if (hasLogo) pushLogoCommands(commands, m, o, funcMask, ox0, oy0, gain);

  return { layout, commands };
}

/* ------------------------------------------------------------------ */
/* SVG renderer                                                        */
/* ------------------------------------------------------------------ */

const f = (n: number) => (Math.round(n * 1000) / 1000).toString();
const fc = (n: number) => f(n).replace(/^0\./, ".");

/** Escape dynamic string content for SVG attributes (fg/bg colours, captions). */
const esc = (s: string) =>
  s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

function rectPathD(x: number, y: number, w: number, h: number): string {
  const sw = fc(w);
  const sh = fc(h);
  return `M${f(x)} ${f(y)}h${sw}v${sh}h-${sw}z`;
}

function roundedRectPathD(
  x: number,
  y: number,
  w: number,
  h: number,
  r: number | CornerRadii,
): string {
  const [tl, tr, br, bl] = normalizeCornerRadii(r, w, h);
  if (tl <= 0 && tr <= 0 && br <= 0 && bl <= 0) return rectPathD(x, y, w, h);
  const topLen = w - tl - tr;
  const rightLen = h - tr - br;
  const bottomLen = w - br - bl;
  const leftLen = h - bl - tl;
  let d = `M${f(x + tl)} ${f(y)}`;
  if (topLen > 0) d += `h${fc(topLen)}`;
  if (tr > 0) {
    const sr = fc(tr);
    d += `a${sr} ${sr} 0 0 1 ${sr} ${sr}`;
  }
  if (rightLen > 0) d += `v${fc(rightLen)}`;
  if (br > 0) {
    const sr = fc(br);
    d += `a${sr} ${sr} 0 0 1 -${sr} ${sr}`;
  }
  if (bottomLen > 0) d += `h-${fc(bottomLen)}`;
  if (bl > 0) {
    const sr = fc(bl);
    d += `a${sr} ${sr} 0 0 1 -${sr} -${sr}`;
  }
  if (leftLen > 0) d += `v-${fc(leftLen)}`;
  if (tl > 0) {
    const sr = fc(tl);
    d += `a${sr} ${sr} 0 0 1 ${sr} -${sr}`;
  }
  return `${d}z`;
}

function polygonPathD(points: Array<[number, number]>): string {
  if (points.length === 0) return "";
  let d = `M${f(points[0][0])} ${f(points[0][1])}`;
  for (let i = 1; i < points.length; i++) {
    d += `L${f(points[i][0])} ${f(points[i][1])}`;
  }
  return `${d}z`;
}

function finderPathD(cmd: Extract<DrawCommand, { kind: "evenOddFinder" }>): string {
  const g = cmd.gain / 2;
  return (
    roundedRectPathD(cmd.x + g, cmd.y + g, 7 - cmd.gain, 7 - cmd.gain, cmd.rOuter) +
    roundedRectPathD(cmd.x + 1 - g, cmd.y + 1 - g, 5 + cmd.gain, 5 + cmd.gain, cmd.rInner)
  );
}

function commandToPathData(cmd: Exclude<DrawCommand, { kind: "evenOddFinder" }>): string {
  if (cmd.kind === "circle") {
    const r = fc(cmd.r);
    const d = fc(cmd.r * 2);
    return `M${f(cmd.cx - cmd.r)} ${f(cmd.cy)}a${r} ${r} 0 1 0 ${d} 0a${r} ${r} 0 1 0 -${d} 0z`;
  }
  if (cmd.kind === "roundRect") {
    return roundedRectPathD(cmd.x, cmd.y, cmd.w, cmd.h, cmd.rx);
  }
  if (cmd.kind === "polygon") {
    return polygonPathD(cmd.points);
  }
  const overlap = cmd.seam === "halftone" ? SVG_HALFTONE_OVERLAP : 0;
  return rectPathD(cmd.x, cmd.y, cmd.w + overlap, cmd.h + overlap);
}

function frameSVG(o: QRRenderOptions, layout: LayoutMetrics): string {
  const frame = computeFrameLayout(o, layout);
  if (!frame) return "";
  const fg = esc(frame.fill);
  const ink = esc(frame.ink);
  let out = "";

  if (frame.style === "box") {
    const borderD =
      roundedRectPathD(frame.outer.x, frame.outer.y, frame.outer.w, frame.outer.h, frame.cornerRadius) +
      rectPathD(frame.cutout.x, frame.cutout.y, frame.cutout.w, frame.cutout.h);
    out += `<path fill="${fg}" fill-rule="evenodd" d="${borderD}"/>`;
  } else {
    out += `<path fill="${fg}" d="${roundedRectPathD(frame.bar.x, frame.bar.y, frame.bar.w, frame.bar.h, frame.cornerRadius)}"/>`;
  }

  const fontSize = Math.max(1.2, frame.fontModules);
  out +=
    `<text x="${f(frame.captionX)}" y="${f(frame.captionY)}" ` +
    `fill="${ink}" text-anchor="middle" dominant-baseline="central" ` +
    `font-family="Inter, system-ui, -apple-system, Helvetica, Arial, sans-serif" ` +
    `font-weight="800" font-size="${f(fontSize)}" letter-spacing="${f(fontSize * 0.12)}">` +
    `${esc(frame.caption)}</text>`;
  return out;
}

/**
 * Renders a QR matrix to a compact SVG string using merged `<path>` runs and
 * hollow even-odd finder rings. Dynamic attribute content (fg/bg colours,
 * captions) is escaped via esc(); innerHTML sinks additionally sanitize with
 * DOMPurify as defense-in-depth.
 */
export function renderSVG(m: QRMatrix, o: QRRenderOptions, px = 560): string {
  const plan = buildDrawPlan(m, o);
  const { layout } = plan;
  const { eyeFrameStyle, eyeBallStyle } = resolveEyeStyles(o);
  const crisp =
    o.dotStyle === "square" && eyeFrameStyle === "square" && eyeBallStyle === "square"
      ? ` shape-rendering="crispEdges"`
      : "";
  const parts: string[] = [];
  let batchFill: string | null = null;
  let batchCmds: string[] = [];

  const flushBatch = () => {
    if (batchCmds.length > 0 && batchFill !== null) {
      parts.push(`<path d="${batchCmds.join("")}" fill="${esc(batchFill)}"/>`);
      batchCmds = [];
      batchFill = null;
    }
  };

  for (const cmd of plan.commands) {
    if (cmd.kind === "rect" && cmd.seam === "background") {
      flushBatch();
      parts.push(`<rect width="${f(cmd.w)}" height="${f(cmd.h)}" fill="${esc(cmd.fill)}"/>`);
      continue;
    }
    if (cmd.kind === "evenOddFinder") {
      flushBatch();
      parts.push(`<path d="${finderPathD(cmd)}" fill="${esc(cmd.fill)}" fill-rule="evenodd"/>`);
      continue;
    }

    if (batchFill !== cmd.fill) {
      flushBatch();
      batchFill = cmd.fill;
    }
    batchCmds.push(commandToPathData(cmd));
  }
  flushBatch();

  const frame = frameSVG(o, layout);
  if (frame) parts.push(frame);

  const outH = Math.round((px * layout.totalH) / layout.totalW);
  return (
    `<svg xmlns="http://www.w3.org/2000/svg" ` +
    `viewBox="0 0 ${f(layout.totalW)} ${f(layout.totalH)}" width="${px}" height="${outH}"${crisp} role="img" aria-label="QR code">` +
    parts.join("") +
    `</svg>`
  );
}

/* ------------------------------------------------------------------ */
/* Canvas renderer (high-res PNG export)                               */
/* ------------------------------------------------------------------ */

function loadImage(src: string): Promise<HTMLImageElement> {
  const cached = lruGet(imageCache, src);
  if (cached) return cached;

  let failed = false;
  const promise = new Promise<HTMLImageElement>((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = (err) => {
      failed = true;
      if (imageCache.get(src) === promise) imageCache.delete(src);
      reject(err);
    };
    img.src = src;
  });
  if (!failed) lruSet(imageCache, src, promise, IMAGE_CACHE_MAX);
  return promise;
}

function scaleCornerRadii(rx: number | CornerRadii, s: number): number | CornerRadii {
  return Array.isArray(rx) ? [rx[0] * s, rx[1] * s, rx[2] * s, rx[3] * s] : rx * s;
}

function drawCommandCanvas(
  ctx: CanvasRenderingContext2D,
  cmd: DrawCommand,
  s: number,
  px: number,
  outH: number,
): void {
  ctx.fillStyle = cmd.fill;
  if (cmd.kind === "evenOddFinder") {
    const g = cmd.gain / 2;
    ctx.beginPath();
    ctx.roundRect(
      (cmd.x + g) * s,
      (cmd.y + g) * s,
      (7 - cmd.gain) * s,
      (7 - cmd.gain) * s,
      scaleCornerRadii(cmd.rOuter, s),
    );
    ctx.roundRect(
      (cmd.x + 1 - g) * s,
      (cmd.y + 1 - g) * s,
      (5 + cmd.gain) * s,
      (5 + cmd.gain) * s,
      scaleCornerRadii(cmd.rInner, s),
    );
    ctx.fill("evenodd");
    return;
  }
  if (cmd.kind === "circle") {
    ctx.beginPath();
    ctx.arc(cmd.cx * s, cmd.cy * s, cmd.r * s, 0, Math.PI * 2);
    ctx.fill();
    return;
  }
  if (cmd.kind === "roundRect") {
    ctx.beginPath();
    ctx.roundRect(cmd.x * s, cmd.y * s, cmd.w * s, cmd.h * s, scaleCornerRadii(cmd.rx, s));
    ctx.fill();
    return;
  }
  if (cmd.kind === "polygon") {
    if (cmd.points.length === 0) return;
    ctx.beginPath();
    ctx.moveTo(cmd.points[0][0] * s, cmd.points[0][1] * s);
    for (let i = 1; i < cmd.points.length; i++) {
      ctx.lineTo(cmd.points[i][0] * s, cmd.points[i][1] * s);
    }
    ctx.closePath();
    ctx.fill();
    return;
  }
  if (cmd.seam === "background") {
    ctx.fillRect(0, 0, px, outH);
    return;
  }
  const overlap =
    cmd.seam === "module" || cmd.seam === "halftone" ? CANVAS_SEAM_OVERLAP_PX : 0;
  ctx.fillRect(cmd.x * s, cmd.y * s, cmd.w * s + overlap, cmd.h * s + overlap);
}

export async function renderCanvas(
  m: QRMatrix,
  o: QRRenderOptions,
  px: number,
): Promise<HTMLCanvasElement> {
  const plan = buildDrawPlan(m, o);
  const { layout } = plan;
  const s = px / layout.totalW;
  const outH = Math.round(layout.totalH * s);
  const canvas = document.createElement("canvas");
  canvas.width = px;
  canvas.height = outH;
  const ctx = canvas.getContext("2d")!;

  for (const cmd of plan.commands) {
    drawCommandCanvas(ctx, cmd, s, px, outH);
  }

  /* Optional Print Pro CTA frame strictly outside the quiet zone */
  const frame = computeFrameLayout(o, layout);
  if (frame) {
    const r = frame.cornerRadius * s;
    ctx.fillStyle = frame.fill;
    if (frame.style === "box") {
      ctx.beginPath();
      ctx.roundRect(frame.outer.x * s, frame.outer.y * s, frame.outer.w * s, frame.outer.h * s, r);
      ctx.roundRect(frame.cutout.x * s, frame.cutout.y * s, frame.cutout.w * s, frame.cutout.h * s, 0);
      ctx.fill("evenodd");
    } else {
      ctx.beginPath();
      ctx.roundRect(frame.bar.x * s, frame.bar.y * s, frame.bar.w * s, frame.bar.h * s, r);
      ctx.fill();
    }
    const fontPx = Math.max(10, frame.fontModules * s);
    ctx.fillStyle = frame.ink;
    ctx.font = `800 ${fontPx.toFixed(1)}px Inter, system-ui, -apple-system, Helvetica, Arial, sans-serif`;
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText(frame.caption, frame.captionX * s, frame.captionY * s);
  }

  return canvas;
}

/* ------------------------------------------------------------------ */
/* Colour science (WCAG 2.2 contrast)                                  */
/* ------------------------------------------------------------------ */

export function hexToRgb(hex: string): [number, number, number] {
  const normalized = normalizeHexColor(hex);
  if (!normalized) return [0, 0, 0];
  const n = parseInt(normalized.slice(1), 16);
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
