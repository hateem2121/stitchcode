import {
  createMatrix,
  logoRegionModules,
  logoToGrid,
  renderCanvas,
  renderSVG,
  type ECLevel,
  type DotStyle,
  type EyeFrameStyle,
  type EyeBallStyle,
  type CornerStyle,
  type FrameStyle,
  type QRMatrix,
  type QRRenderOptions,
  type LogoEdge,
} from "./qr";
import { decodeQR } from "./decode";
import { maxSafeInlayN } from "./qrSafety";
import {
  MIN_EXPORT_MARGIN,
  MIN_EXPORT_PX,
  MAX_EXPORT_PX,
  MIN_PRINT_WIDTH_MM,
  MAX_PRINT_WIDTH_MM,
} from "./capabilities";

export type { FrameStyle };
export {
  MIN_EXPORT_MARGIN,
  MIN_EXPORT_PX,
  MAX_EXPORT_PX,
  MIN_PRINT_WIDTH_MM,
  MAX_PRINT_WIDTH_MM,
};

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
  eyeFrameStyle: EyeFrameStyle;
  eyeBallStyle: EyeBallStyle;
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
  /** optional independent frame fill hex colour (null = match code foreground) */
  frameColor: string | null;
  /** optional independent caption ink hex colour (null = automatic high-contrast ink) */
  frameTextColor: string | null;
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
  eyeFrameStyle: "square",
  eyeBallStyle: "square",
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
  frameColor: null,
  frameTextColor: null,
  dotGain: 0,
  pdfWidthMm: 50,
  pdfCropMarks: true,
  exportPx: 1024,
};

const VALID_DOT_STYLES = new Set<DotStyle>([
  "square",
  "rounded",
  "dots",
  "classy",
  "diamond",
  "extra-rounded",
  "bars",
]);
const VALID_EYE_FRAME_STYLES = new Set<EyeFrameStyle>([
  "square",
  "rounded",
  "extra-rounded",
  "leaf",
  "circle",
]);
const VALID_EYE_BALL_STYLES = new Set<EyeBallStyle>([
  "square",
  "rounded",
  "dot",
  "diamond",
  "leaf",
]);

export type LegacyStyleInput = Partial<StyleState> & { cornerStyle?: CornerStyle };

/**
 * Hydrate and normalize a partial or legacy StyleState object.
 * Legacy v1.4.0 builds that stored only `cornerStyle` map cleanly onto both
 * `eyeFrameStyle` and `eyeBallStyle`, and the deprecated key is stripped.
 */
export function normalizeStyleState(raw: LegacyStyleInput | null | undefined): StyleState {
  if (!raw || typeof raw !== "object") return { ...DEFAULT_STYLE };
  const { cornerStyle, ...rest } = raw;
  const legacyEye: "square" | "rounded" = cornerStyle === "rounded" ? "rounded" : "square";

  const dotStyle: DotStyle =
    typeof rest.dotStyle === "string" && VALID_DOT_STYLES.has(rest.dotStyle as DotStyle)
      ? (rest.dotStyle as DotStyle)
      : DEFAULT_STYLE.dotStyle;

  const eyeFrameStyle: EyeFrameStyle =
    typeof rest.eyeFrameStyle === "string" &&
    VALID_EYE_FRAME_STYLES.has(rest.eyeFrameStyle as EyeFrameStyle)
      ? (rest.eyeFrameStyle as EyeFrameStyle)
      : cornerStyle !== undefined
        ? legacyEye
        : DEFAULT_STYLE.eyeFrameStyle;

  const eyeBallStyle: EyeBallStyle =
    typeof rest.eyeBallStyle === "string" &&
    VALID_EYE_BALL_STYLES.has(rest.eyeBallStyle as EyeBallStyle)
      ? (rest.eyeBallStyle as EyeBallStyle)
      : cornerStyle !== undefined
        ? legacyEye
        : DEFAULT_STYLE.eyeBallStyle;

  return {
    ...DEFAULT_STYLE,
    ...rest,
    dotStyle,
    eyeFrameStyle,
    eyeBallStyle,
  };
}

/** Clamp an export pixel width to the safe 128–4096 px range. */
export function clampExportPx(px: number): number {
  if (!Number.isFinite(px)) return DEFAULT_STYLE.exportPx;
  return Math.max(MIN_EXPORT_PX, Math.min(MAX_EXPORT_PX, Math.round(px)));
}

/** Clamp a physical print width to the 20–300 mm range. */
export function clampPrintWidthMm(mm: number): number {
  if (!Number.isFinite(mm)) return DEFAULT_STYLE.pdfWidthMm;
  return Math.max(MIN_PRINT_WIDTH_MM, Math.min(MAX_PRINT_WIDTH_MM, Math.round(mm)));
}

/** Sub-pixels per module for a logo mode ("stitch": 3× halftone, "inlay": 1×). */
export function logoResolution(mode: StyleState["logoMode"]): number {
  return mode === "stitch" ? 3 : 1;
}

export interface LogoRegion {
  /** Final logo region width in modules (clamped to maxSafeInlayN in inlay mode). */
  n: number;
  /** True when inlay mode clamped `n` to stay within the RS budget. */
  clamped: boolean;
}

/**
 * Compute the logo region size and inlay-safety clamping state for a matrix
 * and logo mode.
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
    clamped: mode === "inlay" && n < unclampedN,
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
    eyeFrameStyle: s.eyeFrameStyle,
    eyeBallStyle: s.eyeBallStyle,
    logoGrid,
    logoN,
    logoRes: logoResolution(s.logoMode),
    logoMode: s.logoMode,
    dotGain: s.dotGain,
    frameStyle: s.frameStyle,
    frameText: s.frameText,
    ...(s.frameColor ? { frameColor: s.frameColor } : {}),
    ...(s.frameTextColor ? { frameTextColor: s.frameTextColor } : {}),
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
