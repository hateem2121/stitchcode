import {
  createMatrix,
  logoRegionModules,
  logoToGrid,
  renderSVG,
  type ECLevel,
  type DotStyle,
  type CornerStyle,
  type FgMode,
  type QRRenderOptions,
  type LogoEdge,
} from "./qr";

/**
 * Style state shared between the StylePanel, PreviewPanel and history —
 * kept out of the component files so fast-refresh boundaries stay clean.
 */
export interface StyleState {
  ec: ECLevel;
  /** quiet zone in modules */
  margin: number;
  fg: string;
  /** foreground fill mode: solid colour, two-stop linear gradient, or radial gradient */
  fgMode: FgMode;
  /** secondary gradient stop colour (used in linear/radial modes) */
  fg2: string;
  /** linear gradient angle in degrees (0–360) */
  fgAngle: number;
  /** when true, corner finder eyes use eyeOuter and eyeInner instead of the foreground fill */
  customEyeColors: boolean;
  /** outer 7×7 corner eye frame colour */
  eyeOuter: string;
  /** inner 3×3 corner eye dot colour */
  eyeInner: string;
  bg: string;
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
  /** logo region as a fraction of the code width (0.1 – 0.5) */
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
  exportPx: number;
}

export const DEFAULT_STYLE: StyleState = {
  ec: "Q",
  margin: 4,
  fg: "#1c1c1a",
  fgMode: "solid",
  fg2: "#16336f",
  fgAngle: 45,
  customEyeColors: false,
  eyeOuter: "#1c1c1a",
  eyeInner: "#1c1c1a",
  bg: "#ffffff",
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
  exportPx: 1024,
};

/** Sub-pixels per module for a logo mode ("stitch": 3× halftone, "inlay": 1×). */
export function logoResolution(mode: StyleState["logoMode"]): number {
  return mode === "stitch" ? 3 : 1;
}

/** Map the user-facing style state onto the renderer's options. */
export function toRenderOptions(
  s: StyleState,
  logoGrid: Uint8Array | null,
  logoN: number,
  bgOverride?: string,
): QRRenderOptions {
  return {
    ec: s.ec,
    margin: s.margin,
    fg: s.fg,
    fgMode: s.fgMode ?? DEFAULT_STYLE.fgMode,
    fg2: s.fg2 ?? DEFAULT_STYLE.fg2,
    fgAngle: s.fgAngle ?? DEFAULT_STYLE.fgAngle,
    customEyeColors: s.customEyeColors ?? DEFAULT_STYLE.customEyeColors,
    eyeOuter: s.eyeOuter ?? DEFAULT_STYLE.eyeOuter,
    eyeInner: s.eyeInner ?? DEFAULT_STYLE.eyeInner,
    bg: bgOverride ?? s.bg,
    dotStyle: s.dotStyle,
    cornerStyle: s.cornerStyle,
    logoGrid,
    logoN,
    logoRes: logoResolution(s.logoMode),
    logoMode: s.logoMode,
    logoScale: s.logoScale,
  };
}

/**
 * Create a QR matrix, rasterise any configured logo, and render the styled SVG.
 * Always composites the logo over `style.bg` (e.g. `"#ffffff"`) even when
 * `bgOverride` is `"transparent"`.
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
    logoN = logoRegionModules(m.size, style.logoScale);
    logoGrid = await logoToGrid(
      style.logo,
      logoN,
      style.logoThreshold,
      style.bg,
      style.logoEdge,
      {
        res: logoResolution(style.logoMode),
        brightness: style.logoBrightness,
        contrast: style.logoContrast,
        fade: style.logoFade,
      },
    );
  }
  return renderSVG(m, toRenderOptions(style, logoGrid, logoN, bgOverride), px);
}
