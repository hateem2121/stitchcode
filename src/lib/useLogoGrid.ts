import { useEffect, useRef, useState } from "react";
import {
  gridDarkFraction,
  loadImage,
  type ECLevel,
  type LogoEdge,
  type LogoMode,
  type QRMatrix,
} from "./qr";
import { assessInlaySafety, type InlaySafety } from "./qrSafety";
import { rasterizeLogoGrid, resolveLogoRegion } from "./style";

export interface LogoGridState {
  grid: Uint8Array | null;
  /** region width in modules */
  n: number;
  /** sub-pixels per module inside `grid` (stitch: 3, inlay: 1) */
  res: number;
  /** diagnostic message when the mark can't produce a usable merge */
  warning: string | null;
  /** per-Reed-Solomon-block assessment in inlay mode, or null for stitch/idle */
  inlaySafety: InlaySafety | null;
  /** true when inlay scale was capped by maxSafeInlayN to stay scannable */
  clamped: boolean;
}

export interface LogoGridParams {
  scale: number;
  threshold: number;
  edge: LogoEdge;
  bg: string;
  mode: LogoMode;
  /** error-correction level of the code being merged into */
  ec: ECLevel;
  brightness: number;
  contrast: number;
  /** wash toward the stock colour, 0–1 */
  fade: number;
}

const IDLE: LogoGridState = {
  grid: null,
  n: 0,
  res: 1,
  warning: null,
  inlaySafety: null,
  clamped: false,
};
const INVALID_FORMAT: LogoGridState = {
  grid: null,
  n: 0,
  res: 1,
  warning: "Invalid logo format — please use a valid image URL or data URI.",
  inlaySafety: null,
  clamped: false,
};

/**
 * Rasterises the uploaded logo into a binary grid sized to the current code.
 * "Stitch" mode rasterises at 3× the module grid (sub-module halftone);
 * "inlay" works at module resolution and clamps to the per-Reed-Solomon-block
 * safe ceiling (`maxSafeInlayN`).
 */
export function useLogoGrid(
  logo: string | null,
  matrix: QRMatrix | null,
  p: LogoGridParams,
): LogoGridState {
  const [state, setState] = useState<LogoGridState>(IDLE);
  const reqId = useRef(0);
  const { scale, threshold, edge, bg, mode, ec, brightness, contrast, fade } = p;

  const missing = !logo || !matrix;
  const invalid = !!logo && !logo.startsWith("data:") && !logo.startsWith("http");

  // Render-phase resets: guarded by stable references, so they settle immediately.
  if (missing && state !== IDLE) setState(IDLE);
  if (!missing && invalid && state !== INVALID_FORMAT) setState(INVALID_FORMAT);

  useEffect(() => {
    if (missing || invalid) {
      reqId.current++;
      return;
    }
    let cancelled = false;
    const logoUrl: string = logo;
    const m: QRMatrix = matrix;
    const id = ++reqId.current;
    const run = () => {
      if (cancelled || reqId.current !== id) return;
      /* Inlay and Color badge erase data modules, so the region is clamped to
         what the worst Reed-Solomon block can still correct at this EC level.
         Stitch erases nothing and keeps the full range. */
      const { n, clamped, res } = resolveLogoRegion(m, mode, scale, ec);
      const inlaySafety = mode === "inlay" || mode === "badge" ? assessInlaySafety(m, ec, n) : null;

      if (mode === "badge") {
        loadImage(logoUrl)
          .then(() => {
            if (cancelled || reqId.current !== id) return;
            setState({
              grid: null,
              n,
              res,
              inlaySafety,
              clamped,
              warning:
                inlaySafety && !inlaySafety.ok
                  ? `Color badge ${inlaySafety.reason} — switch to Behind the code or turn Safety up to H.`
                  : null,
            });
          })
          .catch(() => {
            if (!cancelled && reqId.current === id)
              setState({
                ...IDLE,
                warning: "Couldn't read that image file — try a different PNG or SVG.",
              });
          });
        return;
      }

      rasterizeLogoGrid(logoUrl, n, {
        mode,
        threshold,
        bg,
        edge,
        brightness,
        contrast,
        fade,
      })
        .then((grid) => {
          if (cancelled || reqId.current !== id) return;
          const dark = gridDarkFraction(grid);
          const areaPct = Math.round(((n * n) / (m.size * m.size)) * 100);
          setState({
            grid,
            n,
            res,
            inlaySafety,
            clamped,
            warning:
              dark < 0.02
                ? "We can barely see your picture — it's almost white! Try a darker picture, or slide 'How dark' up."
                : mode === "inlay" && inlaySafety && !inlaySafety.ok
                  ? `Inlay ${inlaySafety.reason} — switch to Stitch mode or turn Safety up to H.`
                  : areaPct > 60
                    ? "Large picture — prints best at 5cm or larger for reliable scanning."
                    : null,
          });
        })
        .catch(() => {
          if (!cancelled && reqId.current === id)
            setState({
              ...IDLE,
              warning: "Couldn't read that image file — try a different PNG or SVG.",
            });
        });
    };

    if (typeof requestAnimationFrame === "function" && typeof cancelAnimationFrame === "function") {
      const rafId = requestAnimationFrame(run);
      return () => {
        cancelled = true;
        cancelAnimationFrame(rafId);
      };
    }

    const timerId = setTimeout(run, 16);
    return () => {
      cancelled = true;
      clearTimeout(timerId);
    };
  }, [logo, matrix, missing, invalid, scale, threshold, edge, bg, mode, ec, brightness, contrast, fade]);

  if (missing) return IDLE;
  if (invalid) return INVALID_FORMAT;
  return state;
}
