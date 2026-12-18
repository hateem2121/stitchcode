import type { QRMatrix } from "../lib/qr";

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
      const evenOdd = /fill-rule="evenodd"/.test(attrs);
      let cmd: RegExpExecArray | null;
      rectCmdRe.lastIndex = 0;
      if (evenOdd) {
        const boxes: Array<[number, number, number, number]> = [];
        let minX = width;
        let minY = width;
        let maxX = 0;
        let maxY = 0;
        while ((cmd = rectCmdRe.exec(d)) !== null) {
          const x = Number(cmd[1]);
          const y = Number(cmd[2]);
          const w = Number(cmd[3]);
          const h = Number(cmd[4]);
          const x0 = Math.max(0, Math.round(x * pxPerModule));
          const y0 = Math.max(0, Math.round(y * pxPerModule));
          const x1 = Math.min(width, Math.round((x + w) * pxPerModule));
          const y1 = Math.min(width, Math.round((y + h) * pxPerModule));
          boxes.push([x0, y0, x1, y1]);
          if (x0 < minX) minX = x0;
          if (y0 < minY) minY = y0;
          if (x1 > maxX) maxX = x1;
          if (y1 > maxY) maxY = y1;
        }
        for (let py = minY; py < maxY; py++) {
          for (let px = minX; px < maxX; px++) {
            let parity = 0;
            for (const [x0, y0, x1, y1] of boxes) {
              if (px >= x0 && px < x1 && py >= y0 && py < y1) parity ^= 1;
            }
            if (parity === 1) {
              const idx = (py * width + px) * 4;
              data[idx] = rgb[0];
              data[idx + 1] = rgb[1];
              data[idx + 2] = rgb[2];
              data[idx + 3] = 255;
            }
          }
        }
      } else {
        while ((cmd = rectCmdRe.exec(d)) !== null) {
          fillRect(Number(cmd[1]), Number(cmd[2]), Number(cmd[3]), Number(cmd[4]), rgb);
        }
      }
    }
  }

  return new ImageData(data, width, width);
}
