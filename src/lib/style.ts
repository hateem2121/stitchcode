import {
  createMatrix,
  logoRegionModules,
  logoToGrid,
  renderCanvas,
  renderSVG,
  type ECLevel,
  type DotStyle,
  type CornerStyle,
  type FrameStyle,
  type QRMatrix,
  type QRRenderOptions,
  type LogoEdge,
} from "./qr";
import { decodeQR } from "./decode";
import { maxSafeInlayN } from "./qrSafety";

export type { FrameStyle };

/**
 * Style state shared between the StylePanel, PreviewPanel and history —
 * kept out of the component files so fast-refresh boundaries stay clean.
 */
export interface StyleState {
  ec: ECLevel;
  /** quiet zone in modules */
  margin: number;
  fg: string;
  bg: string;
  /** when true, exports omit the paper fill (true transparency) */
  transparentBg: boolean;
  dotStyle: DotStyle;
  cornerStyle: CornerStyle;
  /** uploaded mark, as a data URL */
  logo: string | null;
  /**
   * "stitch" — the mark is dithered at 3× the module grid and the complete
   * code is repainted over it (nothing is erased, any EC level works).
   * "inlay" — the mark replaces the data modules (needs level H).
   */
  logoMode: "stitch" | "inlay";
  /** logo region as a fraction of the code width (0.1 – 1.0) */
  logoScale: number;
  /** luminance cutoff — below it, a pixel becomes dark */
  logoThreshold: number;
  /** pre-exposure applied before thresholding (1 = unchanged) */
  logoBrightness: number;
  /** contrast about the midpoint, after brightness (1 = unchanged) */
  logoContrast: number;
  /** wash toward the stock colour, 0–0.6 */
  logoFade: number;
  /**
   * How the mark's tones become modules: "dither" (Floyd–Steinberg,
   * photographic), "ordered" (Bayer halftone-screen, graphic), or "crisp"
   * (hard 1-bit cut).
   */
  logoEdge: LogoEdge;
  /** optional Print Pro call-to-action frame rendered outside the quiet zone */
  frameStyle: FrameStyle;
  /** Print Pro caption inside the frame bar (max 32 chars) */
  frameText: string;
  /** ISO/IEC 15415:2024 Print Growth compensation: module inset fraction (0–0.12) */
  dotGain: number;
  /** target physical width in mm for Print Pro vector PDF exports (20–300) */
  pdfWidthMm: number;
  /** whether Print Pro vector PDF exports include crop marks & 3 mm bleed */
  pdfCropMarks: boolean;
  exportPx: number;
}

export const DEFAULT_STYLE: StyleState = {
  ec: "Q",
  margin: 4,
  fg: "#1c1c1a",
  bg: "#ffffff",
  transparentBg: false,
  dotStyle: "square",
  cornerStyle: "square",
  logo: null,
  logoMode: "stitch",
  logoScale: 0.34,
  logoThreshold: 0.5,
  logoBrightness: 1.5,
  logoContrast: 1.2,
  logoFade: 0.25,
  logoEdge: "dither",
  frameStyle: "none",
  frameText: "SCAN ME",
  dotGain: 0,
  pdfWidthMm: 50,
  pdfCropMarks: true,
  exportPx: 1024,
};

export type LogoStyleFields = Pick<
  StyleState,
  | "logoMode"
  | "logoScale"
  | "logoThreshold"
  | "logoBrightness"
  | "logoContrast"
  | "logoFade"
  | "logoEdge"
>;

/** Default values for logo adjustment controls, reset when a logo is removed. */
export const LOGO_STYLE_DEFAULTS: LogoStyleFields = {
  logoMode: DEFAULT_STYLE.logoMode,
  logoScale: DEFAULT_STYLE.logoScale,
  logoThreshold: DEFAULT_STYLE.logoThreshold,
  logoBrightness: DEFAULT_STYLE.logoBrightness,
  logoContrast: DEFAULT_STYLE.logoContrast,
  logoFade: DEFAULT_STYLE.logoFade,
  logoEdge: DEFAULT_STYLE.logoEdge,
};

const STYLE_KEYS = Object.keys(DEFAULT_STYLE) as Array<keyof StyleState>;

/** Return true when two StyleState objects match across all 21 fields. */
export function stylesEqual(a: StyleState, b: StyleState): boolean {
  return STYLE_KEYS.every((k) => a[k] === b[k]);
}

/** Return true when all 21 StyleState fields match DEFAULT_STYLE. */
export function isDefaultStyle(style: StyleState): boolean {
  return stylesEqual(style, DEFAULT_STYLE);
}

/** Maximum number of past style snapshots kept in the undo stack. */
export const STYLE_HISTORY_MAX = 50;

/** Window (ms) for coalescing rapid updates to the same single field (e.g. slider drags). */
export const STYLE_COALESCE_MS = 350;

export interface StyleHistoryState {
  past: StyleState[];
  present: StyleState;
  future: StyleState[];
  /** Single field modified by the previous push (used for slider coalescing). */
  lastField: keyof StyleState | null;
  /** Timestamp (ms) of the previous push. */
  lastPushAt: number | null;
}

export type StyleHistoryAction =
  | {
      type: "push";
      next: StyleState | ((prev: StyleState) => StyleState);
      now?: number;
      /** Set to false to force a distinct history entry without coalescing. */
      coalesce?: boolean;
    }
  | { type: "undo" }
  | { type: "redo" }
  | { type: "reset" };

export function createStyleHistory(initial: StyleState = DEFAULT_STYLE): StyleHistoryState {
  return {
    past: [],
    present: initial,
    future: [],
    lastField: null,
    lastPushAt: null,
  };
}

/** Bounded pure reducer for style undo/redo/reset with rapid single-field coalescing. */
export function styleHistoryReducer(
  state: StyleHistoryState,
  action: StyleHistoryAction,
): StyleHistoryState {
  switch (action.type) {
    case "push": {
      const next =
        typeof action.next === "function" ? action.next(state.present) : action.next;
      if (stylesEqual(state.present, next)) return state;

      const changedFields = STYLE_KEYS.filter((k) => state.present[k] !== next[k]);
      const singleField = changedFields.length === 1 ? changedFields[0] : null;
      const now = action.now ?? Date.now();
      const canCoalesce =
        action.coalesce !== false &&
        singleField !== null &&
        state.past.length > 0 &&
        state.lastField === singleField &&
        state.lastPushAt !== null &&
        now - state.lastPushAt <= STYLE_COALESCE_MS;

      if (canCoalesce) {
        return {
          ...state,
          present: next,
          future: [],
          lastField: singleField,
          lastPushAt: now,
        };
      }

      return {
        past: [...state.past, state.present].slice(-STYLE_HISTORY_MAX),
        present: next,
        future: [],
        lastField: action.coalesce === false ? null : singleField,
        lastPushAt: action.coalesce === false ? null : now,
      };
    }

    case "undo": {
      if (state.past.length === 0) return state;
      const previous = state.past[state.past.length - 1];
      return {
        past: state.past.slice(0, -1),
        present: previous,
        future: [state.present, ...state.future].slice(0, STYLE_HISTORY_MAX),
        lastField: null,
        lastPushAt: null,
      };
    }

    case "redo": {
      if (state.future.length === 0) return state;
      const next = state.future[0];
      return {
        past: [...state.past, state.present].slice(-STYLE_HISTORY_MAX),
        present: next,
        future: state.future.slice(1),
        lastField: null,
        lastPushAt: null,
      };
    }

    case "reset": {
      if (isDefaultStyle(state.present)) return state;
      return {
        past: [...state.past, state.present].slice(-STYLE_HISTORY_MAX),
        present: DEFAULT_STYLE,
        future: [],
        lastField: null,
        lastPushAt: null,
      };
    }
  }
}

/** Minimum ISO 18004 quiet zone (in modules) enforced on all exports. */
export const MIN_EXPORT_MARGIN = 4;

/** Sub-pixels per module for a logo mode ("stitch": 3× halftone, "inlay": 1×). */
export function logoResolution(mode: StyleState["logoMode"]): number {
  return mode === "stitch" ? 3 : 1;
}

export interface LogoRegion {
  /** Final logo region width in modules (clamped to maxSafeInlayN in inlay mode). */
  n: number;
  /** Unclamped logo region width in modules before inlay safety clamping. */
  unclampedN: number;
  /** True when inlay mode clamped `n` below `unclampedN` to stay within the RS budget. */
  clamped: boolean;
  /** Sub-pixels per module (`3` for stitch, `1` for inlay). */
  res: number;
}

/**
 * Compute the logo region size, inlay-safety clamping state, and raster
 * resolution for a matrix and logo mode.
 */
export function resolveLogoRegion(
  matrix: QRMatrix,
  mode: StyleState["logoMode"],
  scale: number,
  ec: ECLevel,
): LogoRegion {
  const unclampedN = logoRegionModules(matrix.size, scale);
  const safeMax = mode === "inlay" ? maxSafeInlayN(matrix, ec) : undefined;
  const n = mode === "inlay" ? logoRegionModules(matrix.size, scale, safeMax) : unclampedN;
  return {
    n,
    unclampedN,
    clamped: mode === "inlay" && n < unclampedN,
    res: logoResolution(mode),
  };
}

export interface LogoRasterizeParams {
  mode: StyleState["logoMode"];
  threshold: number;
  bg: string;
  transparentBg?: boolean;
  edge: LogoEdge;
  brightness: number;
  contrast: number;
  fade: number;
}

/**
 * Rasterise a logo image into a binary grid using consistent background,
 * mode resolution, brightness, contrast, and fade options.
 */
export function rasterizeLogoGrid(
  logo: string,
  n: number,
  params: LogoRasterizeParams,
): Promise<Uint8Array> {
  const logoBg = params.transparentBg ? "transparent" : params.bg;
  return logoToGrid(logo, n, params.threshold, logoBg, params.edge, {
    res: logoResolution(params.mode),
    brightness: params.brightness,
    contrast: params.contrast,
    fade: params.fade,
  });
}

/** Enforce the ISO 18004 4-module quiet-zone floor on an export margin. */
export function exportMargin(margin: number): number {
  return Math.max(MIN_EXPORT_MARGIN, margin);
}

/** Map the user-facing style state onto the renderer's options. */
export function toRenderOptions(
  s: StyleState,
  logoGrid: Uint8Array | null,
  logoN: number,
  bgOverride?: string,
): QRRenderOptions {
  return {
    margin: s.margin,
    fg: s.fg,
    bg: bgOverride ?? (s.transparentBg ? "transparent" : s.bg),
    dotStyle: s.dotStyle,
    cornerStyle: s.cornerStyle,
    logoGrid,
    logoN,
    logoRes: logoResolution(s.logoMode),
    logoMode: s.logoMode,
    dotGain: s.dotGain,
    frameStyle: s.frameStyle,
    frameText: s.frameText,
  };
}

/**
 * Map style state onto renderer options for exports (PNG/SVG/PDF/print sheet),
 * guaranteeing at least the 4-module ISO 18004 quiet zone.
 */
export function toExportRenderOptions(
  s: StyleState,
  logoGrid: Uint8Array | null,
  logoN: number,
  bgOverride?: string,
): QRRenderOptions {
  const opts = toRenderOptions(s, logoGrid, logoN, bgOverride);
  return { ...opts, margin: exportMargin(opts.margin) };
}

export type DecodeVerificationResult =
  | { status: "pass"; ms: number }
  | { status: "fail" }
  | { status: "error" };

export interface VerifyQRCanvasDecodeOptions {
  px: number;
  /** Background colour used when `renderOpts.bg === "transparent"`. */
  fallbackBg: string;
}

/**
 * Render a QR matrix to an offscreen canvas and verify it decodes back to the
 * expected payload. Composites transparent backgrounds over `fallbackBg` so
 * contrast is tested realistically. Returns `"error"` (never false `"fail"`)
 * when the 2D context is unavailable or rendering/decoding throws.
 */
export async function verifyQRCanvasDecode(
  matrix: QRMatrix,
  renderOpts: QRRenderOptions,
  expectedPayload: string,
  { px, fallbackBg }: VerifyQRCanvasDecodeOptions,
): Promise<DecodeVerificationResult> {
  try {
    const scanOpts =
      renderOpts.bg === "transparent" ? { ...renderOpts, bg: fallbackBg } : renderOpts;
    const canvas = await renderCanvas(matrix, scanOpts, px);
    const ctx = canvas.getContext("2d");
    if (!ctx) return { status: "error" };
    const imageData = ctx.getImageData(0, 0, canvas.width, canvas.height);
    const t0 = performance.now();
    const decoded = await decodeQR(imageData);
    return decoded === expectedPayload
      ? { status: "pass", ms: Math.max(1, Math.round(performance.now() - t0)) }
      : { status: "fail" };
  } catch {
    // DecodeUnavailableError (or canvas error) surfaces honestly as "error", never false "fail"
    return { status: "error" };
  }
}

/**
 * Create a QR matrix, rasterise any configured logo, and render the styled SVG.
 * Composites the logo over `"transparent"` when `style.transparentBg` is true,
 * otherwise over `style.bg` (e.g. `"#ffffff"`) even when `bgOverride` is `"transparent"`.
 */
export async function renderStyledSVG(
  payload: string,
  style: StyleState,
  px: number,
  bgOverride?: string,
): Promise<string> {
  const m = createMatrix(payload, style.ec);
  let logoGrid: Uint8Array | null = null;
  let logoN = 0;
  if (style.logo) {
    logoN = resolveLogoRegion(m, style.logoMode, style.logoScale, style.ec).n;
    logoGrid = await rasterizeLogoGrid(style.logo, logoN, {
      mode: style.logoMode,
      threshold: style.logoThreshold,
      bg: style.bg,
      transparentBg: style.transparentBg,
      edge: style.logoEdge,
      brightness: style.logoBrightness,
      contrast: style.logoContrast,
      fade: style.logoFade,
    });
  }
  return renderSVG(m, toRenderOptions(style, logoGrid, logoN, bgOverride), px);
}
