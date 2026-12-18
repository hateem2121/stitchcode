import { qrcodegen } from "./qrcodegen/qrcodegen";

/* ------------------------------------------------------------------ */
/* Types                                                               */
/* ------------------------------------------------------------------ */

export type ECLevel = "L" | "M" | "Q" | "H";
export type DotStyle = "square" | "rounded" | "dots";
export type CornerStyle = "square" | "rounded";

export interface QRRenderOptions {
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
/* Shared QR draw plan                                                 */
/* ------------------------------------------------------------------ */

type SeamRole = "none" | "background" | "module" | "halftone";

type ShapeDrawCommand =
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
      rx: number;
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
    };

type DrawCommand =
  | ShapeDrawCommand
  | {
      kind: "finder";
      ox: number;
      oy: number;
      rounded: boolean;
      fill: string;
    }
  | {
      kind: "cutoutGroup";
      shapes: Array<Extract<ShapeDrawCommand, { kind: "rect" }>>;
      cutouts: ShapeDrawCommand[];
      fill: string;
    };

interface QRDrawPlan {
  total: number;
  commands: DrawCommand[];
}

let maskSeq = 0;

const DATA_DOT_RADIUS = 0.44;
const DATA_ROUNDED_OFFSET = 0.06;
const DATA_ROUNDED_SIZE = 0.88;
const DATA_ROUNDED_RADIUS = 0.3;

const FINDER_OUTER_RADIUS = 2.3;
const FINDER_INNER_RADIUS = 1.5;
const FINDER_CENTER_RADIUS = 1.05;

const STITCH_DOT_RADIUS = 0.27;
const STITCH_ROUNDED_OFFSET = 0.21;
const STITCH_ROUNDED_SIZE = 0.58;
const STITCH_ROUNDED_RADIUS = 0.17;
const STITCH_SQUARE_OFFSET = 0.19;
const STITCH_SQUARE_SIZE = 0.62;

const SVG_HALFTONE_OVERLAP = 0.02;
const CANVAS_SEAM_OVERLAP_PX = 0.5;

function pushFinderCommands(
  commands: DrawCommand[],
  ox: number,
  oy: number,
  o: QRRenderOptions,
): void {
  commands.push({
    kind: "finder",
    ox,
    oy,
    rounded: o.cornerStyle === "rounded",
    fill: o.fg,
  });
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
 * colour (or cut out with alpha transparency when bg === "transparent"). The
 * picture peeks through the gaps of this two-colour lattice, which maximises
 * local contrast in both directions (the same "shrunken module" trick that
 * keeps dithered QR art scannable). Nothing is erased, so the code stays
 * readable at any error-correction level.
 */
function pushLogoCommands(
  commands: DrawCommand[],
  m: QRMatrix,
  o: QRRenderOptions,
  funcMask: Uint8Array,
  mg: number,
): void {
  const grid = o.logoGrid;
  if (!grid || o.logoN < 3 || o.logoN > m.size) return;
  const size = m.size;

  if (o.logoMode === "stitch") {
    const n = o.logoN;
    const res = Math.max(1, Math.round(o.logoRes));
    const N = n * res;
    if (grid.length !== N * N) return;
    const ox = Math.floor((size - n) / 2);
    const u = 1 / res;

    /* pass 1 — the dithered halftone (dark subpixels only; logo region starts clean),
       skipping cells under functional patterns and merging horizontal runs */
    const halftone: Array<Extract<ShapeDrawCommand, { kind: "rect" }>> = [];
    for (let j = 0; j < N; j++) {
      const my = ox + Math.floor(j / res);
      const maskRow = my * size;
      const rowOff = j * N;
      const ry = mg + ox + j * u;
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
        halftone.push({
          kind: "rect",
          x: mg + ox + start * u,
          y: ry,
          w: (i - start) * u,
          h: u,
          fill: o.fg,
          seam: "halftone",
        });
      }
    }

    /* pass 2 — the complete code over the image, grouped by polarity so SVG
       emits at most one <path> per colour while preserving exact geometry */
    const pass2Bg: ShapeDrawCommand[] = [];
    const pass2Fg: ShapeDrawCommand[] = [];
    const transparentBg = o.bg === "transparent";

    for (let y = ox; y < ox + n; y++) {
      const maskRow = y * size;
      const Y = mg + y;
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
             light functional modules when bg is opaque to clip halftone bleed. */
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
              x: mg + start,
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

        /* data modules as centred dots in their own polarity — dark ink dots
           and light field dots (or transparent alpha cutouts) — so the code
           reads as a dense lattice and the picture only shows in the gaps */
        const dark = m.get(x, y);
        const X = mg + x;
        const fill = dark ? o.fg : transparentBg ? "#000000" : o.bg;
        const target = dark ? pass2Fg : pass2Bg;
        if (o.dotStyle === "dots") {
          target.push({
            kind: "circle",
            cx: X + 0.5,
            cy: Y + 0.5,
            r: STITCH_DOT_RADIUS,
            fill,
            seam: "none",
          });
        } else if (o.dotStyle === "rounded") {
          target.push({
            kind: "roundRect",
            x: X + STITCH_ROUNDED_OFFSET,
            y: Y + STITCH_ROUNDED_OFFSET,
            w: STITCH_ROUNDED_SIZE,
            h: STITCH_ROUNDED_SIZE,
            rx: STITCH_ROUNDED_RADIUS,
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
        x++;
      }
    }

    if (transparentBg) {
      if (halftone.length > 0 && pass2Bg.length > 0) {
        commands.push({
          kind: "cutoutGroup",
          shapes: halftone,
          cutouts: pass2Bg,
          fill: o.fg,
        });
      } else {
        for (const cmd of halftone) commands.push(cmd);
      }
      for (const cmd of pass2Fg) commands.push(cmd);
      return;
    }

    for (const cmd of halftone) commands.push(cmd);
    for (const cmd of pass2Bg) commands.push(cmd);
    for (const cmd of pass2Fg) commands.push(cmd);
    return;
  }

  /* inlay — replace non-functional data modules in the centred logo region
     (dark cells only, run-length merged; logo region starts clean) */
  const region = o.logoN;
  if (grid.length !== region * region) return;
  const ox = Math.floor((size - region) / 2);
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
      commands.push({
        kind: "rect",
        x: mg + ox + start,
        y: py,
        w: i - start,
        h: 1,
        fill: o.fg,
        seam: "module",
      });
    }
  }
}

/**
 * Computes the complete renderer-agnostic five-stage QR draw plan in
 * module-grid coordinates: background fill, data modules, three finder
 * patterns, inlay replacement, and two-pass stitch halftone compositing.
 */
function buildDrawPlan(m: QRMatrix, o: QRRenderOptions): QRDrawPlan {
  const size = m.size;
  const funcMask = getFunctionalMask(m.version, size);
  const mg = o.margin;
  const total = size + mg * 2;
  const commands: DrawCommand[] =
    o.bg === "transparent"
      ? []
      : [{ kind: "rect", x: 0, y: 0, w: total, h: total, fill: o.bg, seam: "background" }];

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
        commands.push({
          kind: "rect",
          x: start + mg,
          y: py,
          w: x - start,
          h: 1,
          fill: o.fg,
          seam: "module",
        });
      } else {
        const px_ = x + mg;
        if (isDots) {
          commands.push({
            kind: "circle",
            cx: px_ + 0.5,
            cy: py + 0.5,
            r: DATA_DOT_RADIUS,
            fill: o.fg,
            seam: "none",
          });
        } else {
          commands.push({
            kind: "roundRect",
            x: px_ + DATA_ROUNDED_OFFSET,
            y: py + DATA_ROUNDED_OFFSET,
            w: DATA_ROUNDED_SIZE,
            h: DATA_ROUNDED_SIZE,
            rx: DATA_ROUNDED_RADIUS,
            fill: o.fg,
            seam: "none",
          });
        }
        x++;
      }
    }
  }

  pushFinderCommands(commands, mg, mg, o);
  pushFinderCommands(commands, mg + size - 7, mg, o);
  pushFinderCommands(commands, mg, mg + size - 7, o);

  if (hasLogo) pushLogoCommands(commands, m, o, funcMask, mg);

  return { total, commands };
}

/* ------------------------------------------------------------------ */
/* SVG renderer                                                        */
/* ------------------------------------------------------------------ */

const f = (n: number) => (Math.round(n * 1000) / 1000).toString();
const fc = (n: number) => f(n).replace(/^0\./, ".");

/** Escape dynamic string content for SVG attributes (fg/bg colours etc.). */
const esc = (s: string) =>
  s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

function roundedRectPath(x: number, y: number, w: number, h: number, r: number): string {
  const rad = Math.min(r, w / 2, h / 2);
  if (rad <= 0) {
    return `M${f(x)} ${f(y)}h${f(w)}v${f(h)}h${f(-w)}z`;
  }
  return (
    `M${f(x + rad)} ${f(y)}` +
    `H${f(x + w - rad)}` +
    `A${f(rad)} ${f(rad)} 0 0 1 ${f(x + w)} ${f(y + rad)}` +
    `V${f(y + h - rad)}` +
    `A${f(rad)} ${f(rad)} 0 0 1 ${f(x + w - rad)} ${f(y + h)}` +
    `H${f(x + rad)}` +
    `A${f(rad)} ${f(rad)} 0 0 1 ${f(x)} ${f(y + h - rad)}` +
    `V${f(y + rad)}` +
    `A${f(rad)} ${f(rad)} 0 0 1 ${f(x + rad)} ${f(y)}z`
  );
}

function commandToPathData(cmd: ShapeDrawCommand): string {
  if (cmd.kind === "circle") {
    const r = fc(cmd.r);
    const d = fc(cmd.r * 2);
    return `M${f(cmd.cx - cmd.r)} ${f(cmd.cy)}a${r} ${r} 0 1 0 ${d} 0a${r} ${r} 0 1 0 -${d} 0z`;
  }
  if (cmd.kind === "roundRect") {
    const rx = fc(cmd.rx);
    const sw = fc(cmd.w - cmd.rx * 2);
    const sh = fc(cmd.h - cmd.rx * 2);
    return (
      `M${f(cmd.x + cmd.rx)} ${f(cmd.y)}` +
      `h${sw}a${rx} ${rx} 0 0 1 ${rx} ${rx}` +
      `v${sh}a${rx} ${rx} 0 0 1 -${rx} ${rx}` +
      `h-${sw}a${rx} ${rx} 0 0 1 -${rx} -${rx}` +
      `v-${sh}a${rx} ${rx} 0 0 1 ${rx} -${rx}z`
    );
  }
  const overlap = cmd.seam === "halftone" ? SVG_HALFTONE_OVERLAP : 0;
  const w = fc(cmd.w + overlap);
  const h = fc(cmd.h + overlap);
  return `M${f(cmd.x)} ${f(cmd.y)}h${w}v${h}h-${w}z`;
}

/**
 * Renders a QR matrix to an SVG string. Dynamic attribute content (fg/bg
 * colours, which originate from user input) is escaped via esc(); the two
 * innerHTML sinks (preview card, print sheet) additionally sanitize with
 * DOMPurify as defense-in-depth.
 */
export function renderSVG(m: QRMatrix, o: QRRenderOptions, px = 560): string {
  const plan = buildDrawPlan(m, o);
  const crisp = o.dotStyle === "square" ? ` shape-rendering="crispEdges"` : "";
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
    if (cmd.kind === "finder") {
      flushBatch();
      const ro = cmd.rounded ? FINDER_OUTER_RADIUS : 0;
      const ri = cmd.rounded ? FINDER_INNER_RADIUS : 0;
      const rc = cmd.rounded ? FINDER_CENTER_RADIUS : 0;
      const d =
        roundedRectPath(cmd.ox, cmd.oy, 7, 7, ro) +
        roundedRectPath(cmd.ox + 1, cmd.oy + 1, 5, 5, ri) +
        roundedRectPath(cmd.ox + 2, cmd.oy + 2, 3, 3, rc);
      parts.push(`<path d="${d}" fill="${esc(cmd.fill)}" fill-rule="evenodd"/>`);
      continue;
    }
    if (cmd.kind === "cutoutGroup") {
      flushBatch();
      const maskId = `sc-mask-${++maskSeq}`;
      const halftonePath = cmd.shapes.map(commandToPathData).join("");
      const cutoutPath = cmd.cutouts.map(commandToPathData).join("");
      parts.push(
        `<defs><mask id="${maskId}" maskUnits="userSpaceOnUse">` +
          `<rect x="0" y="0" width="${plan.total}" height="${plan.total}" fill="#ffffff"/>` +
          `<path d="${cutoutPath}" fill="#000000"/>` +
          `</mask></defs>` +
          `<g mask="url(#${maskId})"><path d="${halftonePath}" fill="${esc(cmd.fill)}"/></g>`,
      );
      continue;
    }

    if (batchFill !== cmd.fill) {
      flushBatch();
      batchFill = cmd.fill;
    }
    batchCmds.push(commandToPathData(cmd));
  }
  flushBatch();

  return (
    `<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" ` +
    `viewBox="0 0 ${plan.total} ${plan.total}" width="${px}" height="${px}"${crisp} role="img" aria-label="QR code">` +
    parts.join("") +
    `</svg>`
  );
}

/* ------------------------------------------------------------------ */
/* Canvas renderer (high-res PNG export)                               */
/* ------------------------------------------------------------------ */

function rrSubpath(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number,
) {
  const rad = Math.min(r, w / 2, h / 2);
  if (rad <= 0) {
    ctx.rect(x, y, w, h);
    return;
  }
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
  rrSubpath(ctx, x, y, w, h, r);
}

function loadImage(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = reject;
    img.src = src;
  });
}

function drawCommandCanvas(
  ctx: CanvasRenderingContext2D,
  cmd: DrawCommand,
  s: number,
  px: number,
): void {
  if (cmd.kind === "finder") {
    const X = cmd.ox * s;
    const Y = cmd.oy * s;
    ctx.fillStyle = cmd.fill;
    ctx.beginPath();
    rrSubpath(ctx, X, Y, 7 * s, 7 * s, cmd.rounded ? FINDER_OUTER_RADIUS * s : 0);
    rrSubpath(ctx, X + s, Y + s, 5 * s, 5 * s, cmd.rounded ? FINDER_INNER_RADIUS * s : 0);
    rrSubpath(ctx, X + 2 * s, Y + 2 * s, 3 * s, 3 * s, cmd.rounded ? FINDER_CENTER_RADIUS * s : 0);
    ctx.fill("evenodd");
    return;
  }
  if (cmd.kind === "cutoutGroup") {
    for (const shape of cmd.shapes) {
      drawCommandCanvas(ctx, shape, s, px);
    }
    ctx.save();
    ctx.globalCompositeOperation = "destination-out";
    for (const cutout of cmd.cutouts) {
      drawCommandCanvas(ctx, cutout, s, px);
    }
    ctx.restore();
    return;
  }
  ctx.fillStyle = cmd.fill;
  if (cmd.kind === "circle") {
    ctx.beginPath();
    ctx.arc(cmd.cx * s, cmd.cy * s, cmd.r * s, 0, Math.PI * 2);
    ctx.fill();
    return;
  }
  if (cmd.kind === "roundRect") {
    rr(ctx, cmd.x * s, cmd.y * s, cmd.w * s, cmd.h * s, cmd.rx * s);
    ctx.fill();
    return;
  }
  if (cmd.seam === "background") {
    ctx.fillRect(0, 0, px, px);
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
  const s = px / plan.total;
  const canvas = document.createElement("canvas");
  canvas.width = px;
  canvas.height = px;
  const ctx = canvas.getContext("2d")!;

  for (const cmd of plan.commands) {
    drawCommandCanvas(ctx, cmd, s, px);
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
