import {
  alignmentCenters,
  computeFrameLayout,
  inFinderRegion,
  isFunctional,
  type FrameStyle,
  type QRMatrix,
} from "../lib/qr";

/**
 * Rasterise a QR matrix straight into RGBA pixels — no canvas involved, so
 * decode round-trip tests run in any environment.
 */
export function matrixToImageData(
  matrix: QRMatrix,
  opts: {
    modulePx?: number;
    quiet?: number;
    fg?: [number, number, number];
    bg?: [number, number, number];
  } = {},
): ImageData {
  const { modulePx = 8, quiet = 4, fg = [28, 28, 26], bg = [255, 255, 255] } = opts;
  const total = (matrix.size + quiet * 2) * modulePx;
  const data = new Uint8ClampedArray(total * total * 4);
  for (let y = 0; y < total; y++) {
    const my = Math.floor(y / modulePx) - quiet;
    for (let x = 0; x < total; x++) {
      const mx = Math.floor(x / modulePx) - quiet;
      const dark =
        mx >= 0 && my >= 0 && mx < matrix.size && my < matrix.size && matrix.get(mx, my);
      const c = dark ? fg : bg;
      const i = (y * total + x) * 4;
      data[i] = c[0];
      data[i + 1] = c[1];
      data[i + 2] = c[2];
      data[i + 3] = 255;
    }
  }
  return new ImageData(data, total, total);
}

/**
 * Rasterise a framed QR code (including border, CTA bar/pill/circle, and
 * optional stitched logo halftone) using the shared computeFrameLayout
 * geometry so decodeQR round-trip tests verify framed scanability in Node.
 */
export function framedMatrixToImageData(
  matrix: QRMatrix,
  frameStyle: FrameStyle,
  frameText: string,
  opts: {
    modulePx?: number;
    quiet?: number;
    fg?: [number, number, number];
    bg?: [number, number, number];
    frameColor?: [number, number, number];
    stitchLogoN?: number;
  } = {},
): ImageData {
  const {
    modulePx = 8,
    quiet = 4,
    fg = [28, 28, 26],
    bg = [255, 255, 255],
    frameColor = [22, 51, 111],
    stitchLogoN = 0,
  } = opts;
  const layout = computeFrameLayout(matrix.size, quiet, frameStyle, frameText);
  const w = Math.max(1, Math.round(layout.outerWidth * modulePx));
  const h = Math.max(1, Math.round(layout.outerHeight * modulePx));
  const data = new Uint8ClampedArray(w * h * 4);
  const centers = alignmentCenters(matrix.version);
  const logoOx = stitchLogoN > 0 ? Math.floor((matrix.size - stitchLogoN) / 2) : -1;

  for (let py = 0; py < h; py++) {
    const uY = py / modulePx;
    for (let px = 0; px < w; px++) {
      const uX = px / modulePx;
      let c: [number, number, number] = bg;

      /* 1. QR matrix + optional stitched logo */
      const qx = uX - layout.qrOriginX - quiet;
      const qy = uY - layout.qrOriginY - quiet;
      if (qx >= 0 && qy >= 0 && qx < matrix.size && qy < matrix.size) {
        const mx = Math.floor(qx);
        const my = Math.floor(qy);
        const inLogo =
          stitchLogoN > 0 &&
          mx >= logoOx &&
          mx < logoOx + stitchLogoN &&
          my >= logoOx &&
          my < logoOx + stitchLogoN &&
          !inFinderRegion(mx, my, matrix.size) &&
          !isFunctional(mx, my, matrix.size, centers);
        if (inLogo) {
          const fx = qx - mx;
          const fy = qy - my;
          const inCenterDot = fx >= 0.19 && fx <= 0.81 && fy >= 0.19 && fy <= 0.81;
          if (inCenterDot) {
            c = matrix.get(mx, my) ? fg : bg;
          } else {
            // Deterministic 3×3 checkerboard halftone pattern
            const sx = Math.floor(fx * 3);
            const sy = Math.floor(fy * 3);
            c = (sx + sy) % 2 === 0 ? fg : bg;
          }
        } else if (matrix.get(mx, my)) {
          c = fg;
        }
      }

      /* 2. Frame border, bar, pill, and circle strictly outside quiet zone */
      if (layout.borderRect) {
        const b = layout.borderRect;
        const half = layout.strokeWidth / 2;
        const inOuter =
          uX >= b.x - half &&
          uX <= b.x + b.w + half &&
          uY >= b.y - half &&
          uY <= b.y + b.h + half;
        const inInner =
          uX > b.x + half &&
          uX < b.x + b.w - half &&
          uY > b.y + half &&
          uY < b.y + b.h - half;
        if (inOuter && !inInner) c = frameColor;
      }
      if (layout.barRect) {
        const b = layout.barRect;
        if (uX >= b.x && uX <= b.x + b.w && uY >= b.y && uY <= b.y + b.h) {
          c = frameColor;
        }
      }
      if (layout.circle) {
        const ci = layout.circle;
        const dist = Math.hypot(uX - ci.cx, uY - ci.cy);
        if (dist >= ci.innerRadius && dist <= ci.outerRadius) {
          c = frameColor;
        }
      }
      if (layout.pillRect) {
        const p = layout.pillRect;
        if (uX >= p.x && uX <= p.x + p.w && uY >= p.y && uY <= p.y + p.h) {
          c = frameColor;
        }
      }

      const i = (py * w + px) * 4;
      data[i] = c[0];
      data[i + 1] = c[1];
      data[i + 2] = c[2];
      data[i + 3] = 255;
    }
  }
  return new ImageData(data, w, h);
}

function parseHexColor(color: string): [number, number, number] | null {
  if (color === "transparent" || color === "none") return null;
  let h = color.replace("#", "").trim();
  if (h.length === 3) h = h[0] + h[0] + h[1] + h[1] + h[2] + h[2];
  const n = parseInt(h, 16);
  if (Number.isNaN(n) || h.length !== 6) return null;
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

/**
 * Rasterise an axis-aligned SVG produced by `renderSVG` (square dotStyle)
 * into RGBA pixels in document order so stitched SVGs can be decoded end-to-end
 * in jsdom without a native canvas SVG backend.
 */
export function svgToImageData(svg: string, pxPerModule = 6): ImageData {
  const vbMatch = svg.match(/viewBox="0 0 (\d+(?:\.\d+)?) (\d+(?:\.\d+)?)"/);
  if (!vbMatch) throw new Error("SVG missing viewBox");
  const totalModules = Number(vbMatch[1]);
  const width = Math.round(totalModules * pxPerModule);
  const data = new Uint8ClampedArray(width * width * 4);

  const fillRect = (x: number, y: number, w: number, h: number, rgb: [number, number, number]) => {
    const x0 = Math.max(0, Math.round(x * pxPerModule));
    const y0 = Math.max(0, Math.round(y * pxPerModule));
    const x1 = Math.min(width, Math.round((x + w) * pxPerModule));
    const y1 = Math.min(width, Math.round((y + h) * pxPerModule));
    for (let py = y0; py < y1; py++) {
      let idx = (py * width + x0) * 4;
      for (let px = x0; px < x1; px++) {
        data[idx] = rgb[0];
        data[idx + 1] = rgb[1];
        data[idx + 2] = rgb[2];
        data[idx + 3] = 255;
        idx += 4;
      }
    }
  };

  const tagRe = /<(rect|path)\b([^>]*)\/>/g;
  const rectCmdRe = /M(-?\d*\.?\d+) (-?\d*\.?\d+)h(-?\d*\.?\d+)v(-?\d*\.?\d+)h-?\d*\.?\d+z/g;

  let m: RegExpExecArray | null;
  while ((m = tagRe.exec(svg)) !== null) {
    const [, tag, attrs] = m;
    const fillMatch = attrs.match(/fill="([^"]+)"/);
    if (!fillMatch) continue;
    const rgb = parseHexColor(fillMatch[1]);
    if (!rgb) continue;

    if (tag === "rect") {
      const x = Number(attrs.match(/\bx="([^"]+)"/)?.[1] ?? 0);
      const y = Number(attrs.match(/\by="([^"]+)"/)?.[1] ?? 0);
      const w = Number(attrs.match(/\bwidth="([^"]+)"/)?.[1] ?? 0);
      const h = Number(attrs.match(/\bheight="([^"]+)"/)?.[1] ?? 0);
      fillRect(x, y, w, h, rgb);
    } else {
      const dMatch = attrs.match(/\bd="([^"]+)"/);
      if (!dMatch) continue;
      const d = dMatch[1];
      let cmd: RegExpExecArray | null;
      rectCmdRe.lastIndex = 0;
      while ((cmd = rectCmdRe.exec(d)) !== null) {
        fillRect(Number(cmd[1]), Number(cmd[2]), Number(cmd[3]), Number(cmd[4]), rgb);
      }
    }
  }

  return new ImageData(data, width, width);
}
