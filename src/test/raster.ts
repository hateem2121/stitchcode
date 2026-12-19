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

/**
 * Software rasterizer for StitchCode's generated SVG (handles <rect> and
 * <path> subpaths of M/h/v/z with nonzero or evenodd fill rules, composited
 * over `substrateBg`). Lets round-trip decode tests scan the ACTUAL SVG output
 * emitted by `renderSVG()` in pure Node/jsdom without a browser engine.
 */
export function svgToImageData(
  svg: string,
  opts: number | { scale?: number; substrateBg?: [number, number, number] } = {},
): ImageData {
  const scale = typeof opts === "number" ? opts : (opts.scale ?? 8);
  const substrate: [number, number, number] =
    typeof opts === "number" ? [255, 255, 255] : (opts.substrateBg ?? [255, 255, 255]);
  const vb = svg.match(/viewBox="0 0 ([0-9.]+) ([0-9.]+)"/);
  if (!vb) throw new Error("svgToImageData: missing viewBox");
  const vw = Number(vb[1]);
  const vh = Number(vb[2]);
  const W = Math.round(vw * scale);
  const H = Math.round(vh * scale);
  const data = new Uint8ClampedArray(W * H * 4);
  for (let i = 0; i < W * H; i++) {
    data[i * 4] = substrate[0];
    data[i * 4 + 1] = substrate[1];
    data[i * 4 + 2] = substrate[2];
    data[i * 4 + 3] = 255;
  }

  const parseColor = (hex: string): [number, number, number] | null => {
    if (!hex || hex === "transparent" || hex === "none") return null;
    const h = hex.replace("#", "").trim();
    const full = h.length === 3 ? h.split("").map((c) => c + c).join("") : h;
    const n = parseInt(full, 16);
    if (Number.isNaN(n) || full.length !== 6) return null;
    return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
  };

  const paintRect = (x: number, y: number, w: number, h: number, rgb: [number, number, number]) => {
    const x0 = Math.max(0, Math.round(x * scale));
    const y0 = Math.max(0, Math.round(y * scale));
    const x1 = Math.min(W, Math.round((x + w) * scale));
    const y1 = Math.min(H, Math.round((y + h) * scale));
    for (let py = y0; py < y1; py++) {
      for (let px = x0; px < x1; px++) {
        const idx = (py * W + px) * 4;
        data[idx] = rgb[0];
        data[idx + 1] = rgb[1];
        data[idx + 2] = rgb[2];
        data[idx + 3] = 255;
      }
    }
  };

  const tokenRe = /<(rect|path)\s+([^>]*?)\/>/g;
  let m: RegExpExecArray | null;
  while ((m = tokenRe.exec(svg)) !== null) {
    const tag = m[1];
    const attrs = m[2];
    const fillMatch = attrs.match(/fill="([^"]+)"/);
    const rgb = parseColor(fillMatch?.[1] ?? "");
    if (!rgb) continue;

    if (tag === "rect") {
      const x = Number(attrs.match(/\bx="([^"]+)"/)?.[1] ?? 0);
      const y = Number(attrs.match(/\by="([^"]+)"/)?.[1] ?? 0);
      const w = Number(attrs.match(/\bwidth="([^"]+)"/)?.[1] ?? 0);
      const h = Number(attrs.match(/\bheight="([^"]+)"/)?.[1] ?? 0);
      paintRect(x, y, w, h, rgb);
    } else if (tag === "path") {
      const d = attrs.match(/\bd="([^"]+)"/)?.[1] ?? "";
      const evenOdd = /fill-rule="evenodd"/.test(attrs);
      const rects: Array<[number, number, number, number]> = [];
      const subRe = /M(-?[0-9.]+)[ ,](-?[0-9.]+)h(-?[0-9.]+)v(-?[0-9.]+)h-?[0-9.]+z/gi;
      let sm: RegExpExecArray | null;
      while ((sm = subRe.exec(d)) !== null) {
        rects.push([Number(sm[1]), Number(sm[2]), Number(sm[3]), Number(sm[4])]);
      }
      if (!evenOdd) {
        for (const [x, y, w, h] of rects) paintRect(x, y, w, h, rgb);
      } else if (rects.length > 0) {
        let minX = Infinity;
        let minY = Infinity;
        let maxX = -Infinity;
        let maxY = -Infinity;
        for (const [x, y, w, h] of rects) {
          minX = Math.min(minX, x);
          minY = Math.min(minY, y);
          maxX = Math.max(maxX, x + w);
          maxY = Math.max(maxY, y + h);
        }
        const x0 = Math.max(0, Math.floor(minX * scale));
        const y0 = Math.max(0, Math.floor(minY * scale));
        const x1 = Math.min(W, Math.ceil(maxX * scale));
        const y1 = Math.min(H, Math.ceil(maxY * scale));
        for (let py = y0; py < y1; py++) {
          const uy = (py + 0.5) / scale;
          for (let px = x0; px < x1; px++) {
            const ux = (px + 0.5) / scale;
            let count = 0;
            for (const [x, y, w, h] of rects) {
              if (ux >= x && ux < x + w && uy >= y && uy < y + h) count++;
            }
            if ((count & 1) === 1) {
              const idx = (py * W + px) * 4;
              data[idx] = rgb[0];
              data[idx + 1] = rgb[1];
              data[idx + 2] = rgb[2];
              data[idx + 3] = 255;
            }
          }
        }
      }
    }
  }

  return new ImageData(data, W, H);
}
